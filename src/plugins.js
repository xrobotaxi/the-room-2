// Room plugins: apps an account connects once, and each room can switch on or off.
// Being tried on the owner's accounts first (see pluginsOn in core.js); nothing here runs for anyone else.
//
// The rules live here, on the server:
//   - a plugin only works in a room when the room's owner has switched it on for that room (off by default);
//   - a read tool runs at once; a write tool never does: it waits as an action card until the owner approves it;
//   - what the owner approves is exactly what runs (the arguments are stored when the card is made);
//   - every call is written to a visible log; no token or secret is ever returned, logged or shown to an AI.
// The first plugin is a harmless demo that only reads and adds notes inside 2Bot2, so the whole path can be tried
// before any real app (Slack, Gmail) is connected.

export class PluginError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
const fail = (status, code, message) => { throw new PluginError(status, code, message); };

const PENDING_MS = 24 * 3600_000; // an action card nobody answered in a day expires
const KEEP_LOG = 40;              // cards and calls shown per room
const one = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

// Every plugin: an id, a name, and tools. A tool has a name, a short description, a JSON Schema for its inputs,
// a kind ('read' or 'write') and a run function. Write the tool once; the AIs' formats are made from this later.
const PLUGINS = {
  demo: {
    id: 'demo', name: 'Demo notes', blurb: 'A practice plugin. It keeps a few notes inside 2Bot2 and never reaches another app.',
    tools: [
      { name: 'list_notes', kind: 'read', description: 'List the demo notes saved in this room.',
        schema: { type: 'object', properties: {}, additionalProperties: false },
        run: (env) => ({ notes: env.db.all('SELECT text, by_name, at FROM plugin_demo_notes WHERE room_id = ? ORDER BY at DESC LIMIT 20', env.roomId) }) },
      { name: 'add_note', kind: 'write', description: 'Save one demo note in this room.',
        schema: { type: 'object', properties: { text: { type: 'string', maxLength: 300 } }, required: ['text'], additionalProperties: false },
        check: (args) => { const text = one(args?.text, 300); if (!text) fail(400, 'bad_args', 'Give the note some text.'); return { text }; },
        run: (env, args) => { env.db.run('INSERT INTO plugin_demo_notes (room_id, text, by_name, at) VALUES (?, ?, ?, ?)', env.roomId, args.text, env.byName, env.now()); return { saved: true }; } },
    ],
  },
};

export function createPlugins({ db, bus, now, rid }) {
  // The tables are made in db.js.

  const ping = (roomId) => bus.emit('room:' + roomId, { type: 'plugins' });
  const catalog = () => Object.values(PLUGINS).map((p) => ({ id: p.id, name: p.name, blurb: p.blurb, tools: p.tools.map((t) => ({ name: t.name, kind: t.kind, description: t.description })) }));
  const connOf = (id) => db.get('SELECT * FROM plugin_connections WHERE id = ?', id);
  const toolOf = (plugin, name) => PLUGINS[plugin]?.tools.find((t) => t.name === name);

  const connections = (userId) => db.all('SELECT id, plugin, status, created FROM plugin_connections WHERE user_id = ? ORDER BY created', userId)
    .map((c) => ({ ...c, name: PLUGINS[c.plugin]?.name || c.plugin, rooms: db.all('SELECT room_id FROM room_plugins WHERE connection_id = ?', c.id).map((r) => r.room_id) }));

  function connect(userId, plugin) {
    if (!PLUGINS[plugin]) fail(404, 'no_plugin', 'There is no such plugin.');
    const have = db.get('SELECT id FROM plugin_connections WHERE user_id = ? AND plugin = ?', userId, plugin);
    if (have) return { id: have.id };
    const id = rid('pc_', 8);
    db.run('INSERT INTO plugin_connections (id, user_id, plugin, status, created) VALUES (?, ?, ?, ?, ?)', id, userId, plugin, 'connected', now());
    return { id };
  }

  // Disconnecting stops the plugin in every room straight away and cancels anything still waiting for approval.
  function disconnect(userId, connectionId) {
    const c = connOf(connectionId);
    if (!c || c.user_id !== userId) fail(404, 'no_connection', 'That connection was not found.');
    const rooms = db.all('SELECT room_id FROM room_plugins WHERE connection_id = ?', connectionId).map((r) => r.room_id);
    db.run("UPDATE plugin_actions SET status = 'cancelled', decided = ? WHERE connection_id = ? AND status = 'pending'", now(), connectionId);
    db.run('DELETE FROM room_plugins WHERE connection_id = ?', connectionId);
    db.run('DELETE FROM plugin_connections WHERE id = ?', connectionId);
    for (const r of rooms) ping(r);
    return { ok: true };
  }

  function setRoom(roomId, userId, connectionId, on) {
    const c = connOf(connectionId);
    if (!c || c.user_id !== userId) fail(404, 'no_connection', 'That connection was not found.');
    if (on) db.run('INSERT OR IGNORE INTO room_plugins (room_id, connection_id, enabled_by, created) VALUES (?, ?, ?, ?)', roomId, connectionId, userId, now());
    else { db.run('DELETE FROM room_plugins WHERE room_id = ? AND connection_id = ?', roomId, connectionId); db.run("UPDATE plugin_actions SET status = 'cancelled', decided = ? WHERE room_id = ? AND connection_id = ? AND status = 'pending'", now(), roomId, connectionId); }
    ping(roomId);
    return { ok: true };
  }

  const shape = (a) => ({ id: a.id, plugin: a.plugin, plugin_name: PLUGINS[a.plugin]?.name || a.plugin, tool: a.tool, kind: a.kind, args: JSON.parse(a.args || '{}'), by: a.by_name, status: a.status,
    result: a.result ? JSON.parse(a.result) : null, created: a.created, decided: a.decided });

  function expire(roomId) {
    db.run("UPDATE plugin_actions SET status = 'expired', decided = ? WHERE room_id = ? AND status = 'pending' AND created < ?", now(), roomId, now() - PENDING_MS);
  }

  // What a room shows: the plugins switched on for it, the cards waiting for approval, and the log.
  function roomView(roomId) {
    expire(roomId);
    const on = db.all(`SELECT c.id, c.plugin, c.user_id FROM room_plugins rp JOIN plugin_connections c ON c.id = rp.connection_id WHERE rp.room_id = ?`, roomId)
      .map((c) => ({ id: c.id, plugin: c.plugin, name: PLUGINS[c.plugin]?.name || c.plugin, tools: (PLUGINS[c.plugin]?.tools || []).map((t) => ({ name: t.name, kind: t.kind, description: t.description })) }));
    const actions = db.all('SELECT * FROM plugin_actions WHERE room_id = ? ORDER BY created DESC LIMIT ?', roomId, KEEP_LOG).map(shape);
    return { enabled: on, pending: actions.filter((a) => a.status === 'pending'), log: actions.filter((a) => a.status !== 'pending') };
  }

  // One call. Reads run now. Writes wait for the owner. `env.byName` is who asked (an AI's name, or a person testing).
  function call({ roomId, connectionId, tool, args, byName, aiConn = null }) {
    const rp = db.get('SELECT 1 AS x FROM room_plugins WHERE room_id = ? AND connection_id = ?', roomId, connectionId);
    const c = connOf(connectionId);
    if (!rp || !c) fail(403, 'plugin_off', 'That plugin is not switched on in this room.');
    const t = toolOf(c.plugin, tool);
    if (!t) fail(404, 'no_tool', 'That plugin has no such tool.');
    const clean = t.check ? t.check(args) : {};
    const row = { id: rid('pa_', 8), room_id: roomId, connection_id: connectionId, plugin: c.plugin, tool, kind: t.kind, args: JSON.stringify(clean), by_name: one(byName, 60) || 'Someone', created: now() };
    if (t.kind === 'write') {
      db.run("INSERT INTO plugin_actions (id, room_id, connection_id, plugin, tool, kind, args, by_name, status, created, ai_conn) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)",
        row.id, roomId, connectionId, c.plugin, tool, 'write', row.args, row.by_name, row.created, aiConn);
      ping(roomId);
      return { status: 'pending', action_id: row.id, note: 'This needs the room owner to approve it first. It has not happened yet.' };
    }
    const result = t.run({ db, roomId, byName: row.by_name, now }, clean);
    db.run("INSERT INTO plugin_actions (id, room_id, connection_id, plugin, tool, kind, args, by_name, status, result, created, decided, ai_conn) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'done', ?, ?, ?, ?)",
      row.id, roomId, connectionId, c.plugin, tool, 'read', row.args, row.by_name, JSON.stringify(result), row.created, now(), aiConn);
    ping(roomId);
    return { status: 'done', result };
  }

  // The owner answers a card. What runs is the arguments stored when the card was made, never anything newer.
  function decide(roomId, userId, actionId, approve) {
    expire(roomId);
    const a = db.get('SELECT * FROM plugin_actions WHERE id = ? AND room_id = ?', actionId, roomId);
    if (!a) fail(404, 'no_action', 'That request was not found.');
    const c = connOf(a.connection_id);
    if (!c || c.user_id !== userId) fail(403, 'not_yours', 'Only the person who connected this plugin can answer this.');
    if (a.status !== 'pending') fail(409, 'already', 'That request was already answered or has expired.');
    if (!approve) { db.run("UPDATE plugin_actions SET status = 'rejected', decided_by = ?, decided = ? WHERE id = ?", userId, now(), actionId); ping(roomId); return { status: 'rejected', ai_conn: a.ai_conn, by: a.by_name, plugin: a.plugin, tool: a.tool, result: null }; }
    const t = toolOf(a.plugin, a.tool);
    try {
      const result = t.run({ db, roomId, byName: a.by_name, now }, JSON.parse(a.args));
      db.run("UPDATE plugin_actions SET status = 'done', result = ?, decided_by = ?, decided = ? WHERE id = ?", JSON.stringify(result), userId, now(), actionId);
    } catch (e) {
      db.run("UPDATE plugin_actions SET status = 'failed', result = ?, decided_by = ?, decided = ? WHERE id = ?", JSON.stringify({ error: one(e.message, 200) }), userId, now(), actionId);
    }
    ping(roomId);
    const after = db.get('SELECT status, result FROM plugin_actions WHERE id = ?', actionId);
    return { status: after.status, ai_conn: a.ai_conn, by: a.by_name, plugin: a.plugin, tool: a.tool, result: after.result ? JSON.parse(after.result) : null };
  }

  // What an AI is told about the apps on in a room: each tool with its inputs. Loaded only when an AI asks (or one line in its prompt names the apps).
  const describe = (roomId) => db.all('SELECT c.id, c.plugin FROM room_plugins rp JOIN plugin_connections c ON c.id = rp.connection_id WHERE rp.room_id = ?', roomId)
    .map((c) => ({ app: c.plugin, name: PLUGINS[c.plugin]?.name || c.plugin, connection: c.id,
      tools: (PLUGINS[c.plugin]?.tools || []).map((t) => ({ tool: t.name, kind: t.kind, needs_approval: t.kind === 'write', description: t.description, inputs: t.schema })) }));
  const connectionFor = (roomId, plugin) => db.get('SELECT c.id FROM room_plugins rp JOIN plugin_connections c ON c.id = rp.connection_id WHERE rp.room_id = ? AND c.plugin = ?', roomId, String(plugin || '').toLowerCase())?.id || null;
  const prettyTool = (plugin, tool) => `${PLUGINS[plugin]?.name || plugin}: ${String(tool).replace(/_/g, ' ')}`;
  return { catalog, connections, connect, disconnect, setRoom, roomView, call, decide, describe, connectionFor, prettyTool };
}
