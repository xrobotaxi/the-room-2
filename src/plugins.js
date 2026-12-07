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
        run: (env) => ({ notes: env.db.all('SELECT text, by_name, at FROM plugin_demo_notes WHERE room_id = ? ORDER BY at DESC LIMIT 20', env.roomId) }),
        show: (r) => (r.notes.length ? r.notes.map((n) => `"${n.text}"`).join(' · ') : 'No notes yet') },
      { name: 'add_note', kind: 'write', description: 'Save one demo note in this room.',
        schema: { type: 'object', properties: { text: { type: 'string', maxLength: 300 } }, required: ['text'], additionalProperties: false },
        check: (args) => { const text = one(args?.text, 300); if (!text) fail(400, 'bad_args', 'Give the note some text.'); return { text }; },
        run: (env, args) => { env.db.run('INSERT INTO plugin_demo_notes (room_id, text, by_name, at) VALUES (?, ?, ?, ?)', env.roomId, args.text, env.byName, env.now()); return { saved: true }; },
        show: () => 'Note saved' },
    ],
  },
};


// GitHub: one repository, chosen when the app is connected. The token is a fine-grained one the owner makes for that
// repository alone, so the AIs can never reach any other repository, whatever they ask for.
const GH = 'https://api.github.com';
const REPO_RE = /^[A-Za-z0-9_.-]{1,39}\/[A-Za-z0-9_.-]{1,100}$/;
const GH_TOKEN_RE = /^(github_pat_[A-Za-z0-9_]{20,255}|ghp_[A-Za-z0-9]{20,255})$/;
const many = (s, max) => String(s ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);
const num = (v) => { const n = Number(v); if (!Number.isInteger(n) || n < 1 || n > 1e7) fail(400, 'bad_args', 'Give the issue number.'); return n; };
async function gh(env, method, path, body) {
  let res;
  try {
    res = await env.fetch(GH + path, { method, timeoutMs: 15_000, body: body ? JSON.stringify(body) : '',
      headers: { authorization: 'Bearer ' + env.secret.token, accept: path.includes('/contents/') ? 'application/vnd.github.raw' : 'application/vnd.github+json',
        'user-agent': '2Bot2', 'x-github-api-version': '2022-11-28', ...(body ? { 'content-type': 'application/json' } : {}) } });
  } catch { fail(502, 'app_down', 'GitHub could not be reached. Try again in a moment.'); }
  if (res.status === 401) fail(502, 'app_auth', 'GitHub did not accept the saved token. The owner needs to connect GitHub again.');
  if (res.status === 403 || res.status === 404) fail(404, 'app_missing', 'GitHub says that was not found, or the token is not allowed to do it.');
  if (res.status < 200 || res.status > 299) fail(502, 'app_error', `GitHub answered with an error (${res.status}).`);
  return res.text;
}
const ghJson = async (env, method, path, body) => { try { return JSON.parse(await gh(env, method, path, body)); } catch (e) { if (e instanceof PluginError) throw e; fail(502, 'app_big', 'GitHub sent back more than can be read at once.'); } };
const issueOut = (i) => ({ number: i.number, title: one(i.title, 200), state: i.state, by: i.user?.login, comments: i.comments, updated: i.updated_at });
const GITHUB = {
  id: 'github', name: 'GitHub', blurb: 'One GitHub repository. AIs can read its issues and files. Creating an issue or a comment waits for your OK.',
  needs: [{ key: 'repo', label: 'Repository, as owner/name', example: 'xrobotaxi/2bot2-workspace' }, { key: 'token', label: 'Fine-grained token for that repository only', secret: true }],
  // Checks what the owner typed, and proves the token works on that repository before anything is saved.
  async connect(input, fetch) {
    const repo = one(input?.repo, 150), token = String(input?.token ?? '').trim();
    if (!REPO_RE.test(repo)) fail(400, 'bad_repo', 'Write the repository as owner/name, for example xrobotaxi/2bot2-workspace.');
    if (!GH_TOKEN_RE.test(token)) fail(400, 'bad_token', 'That does not look like a GitHub token. It starts with github_pat_.');
    const r = await ghJson({ fetch, secret: { token } }, 'GET', `/repos/${repo}`);
    return { secret: { token }, meta: { repo: r.full_name || repo, private: Boolean(r.private) } };
  },
  tools: [
    { name: 'list_issues', kind: 'read', description: 'List the open issues in the repository (or closed, or all).',
      schema: { type: 'object', properties: { state: { type: 'string', enum: ['open', 'closed', 'all'] } }, additionalProperties: false },
      check: (a) => ({ state: ['open', 'closed', 'all'].includes(a?.state) ? a.state : 'open' }),
      run: async (env, a) => ({ repo: env.meta.repo, issues: (await ghJson(env, 'GET', `/repos/${env.meta.repo}/issues?state=${a.state}&per_page=15`)).filter((i) => !i.pull_request).map(issueOut) }),
      show: (r) => (r.issues.length ? r.issues.map((i) => `#${i.number} ${i.title}`).join(' · ') : 'No issues') },
    { name: 'read_issue', kind: 'read', description: 'Read one issue and its latest comments.',
      schema: { type: 'object', properties: { number: { type: 'integer' } }, required: ['number'], additionalProperties: false },
      check: (a) => ({ number: num(a?.number) }),
      run: async (env, a) => {
        const i = await ghJson(env, 'GET', `/repos/${env.meta.repo}/issues/${a.number}`);
        const c = i.comments ? await ghJson(env, 'GET', `/repos/${env.meta.repo}/issues/${a.number}/comments?per_page=10`) : [];
        return { ...issueOut(i), body: many(i.body, 4000), latest_comments: c.map((x) => ({ by: x.user?.login, at: x.created_at, body: many(x.body, 1500) })) };
      },
      show: (r) => `#${r.number} ${r.title}` },
    { name: 'read_file', kind: 'read', description: 'Read a text file from the repository, for example README.md.',
      schema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'], additionalProperties: false },
      check: (a) => { const path = String(a?.path ?? '').trim().replace(/^\/+/, ''); if (!path || path.length > 300 || path.split('/').some((s) => s === '..' || s === '.' || !s) || /[^\w .\-/()+@]/.test(path)) fail(400, 'bad_args', 'Give the path of a file in the repository.'); return { path }; },
      run: async (env, a) => ({ repo: env.meta.repo, path: a.path, text: (await gh(env, 'GET', `/repos/${env.meta.repo}/contents/${a.path.split('/').map(encodeURIComponent).join('/')}`)).slice(0, 12_000) }),
      show: (r) => `${r.path} (${r.text.length} characters)` },
    { name: 'create_issue', kind: 'write', description: 'Create a new issue in the repository.',
      schema: { type: 'object', properties: { title: { type: 'string', maxLength: 200 }, body: { type: 'string', maxLength: 4000 } }, required: ['title'], additionalProperties: false },
      check: (a) => { const title = one(a?.title, 200); if (!title) fail(400, 'bad_args', 'Give the issue a title.'); return { title, body: many(a?.body, 4000) }; },
      run: async (env, a) => { const i = await ghJson(env, 'POST', `/repos/${env.meta.repo}/issues`, { title: a.title, body: a.body + `\n\n(Created by ${env.byName} in 2Bot2, approved by the repository's owner.)` }); return { created: true, number: i.number, link: i.html_url }; },
      show: (r) => `Created issue #${r.number}` },
    { name: 'add_comment', kind: 'write', description: 'Add a comment to an issue.',
      schema: { type: 'object', properties: { number: { type: 'integer' }, body: { type: 'string', maxLength: 4000 } }, required: ['number', 'body'], additionalProperties: false },
      check: (a) => { const body = many(a?.body, 4000); if (!body) fail(400, 'bad_args', 'Write the comment.'); return { number: num(a?.number), body }; },
      run: async (env, a) => { const c = await ghJson(env, 'POST', `/repos/${env.meta.repo}/issues/${a.number}/comments`, { body: a.body + `\n\n(Posted by ${env.byName} in 2Bot2, approved by the repository's owner.)` }); return { posted: true, link: c.html_url }; },
      show: (r) => 'Comment posted' },
  ],
};
PLUGINS.github = GITHUB;

export function createPlugins({ db, bus, now, rid, box, fetch }) {
  // The tables are made in db.js.

  const ping = (roomId) => bus.emit('room:' + roomId, { type: 'plugins' });
  const catalog = () => Object.values(PLUGINS).map((p) => ({ id: p.id, name: p.name, blurb: p.blurb, needs: (p.needs || []).map(({ key, label, example, secret }) => ({ key, label, example: example || '', secret: Boolean(secret) })), tools: p.tools.map((t) => ({ name: t.name, kind: t.kind, description: t.description })) }));
  const connOf = (id) => db.get('SELECT * FROM plugin_connections WHERE id = ?', id);
  const toolOf = (plugin, name) => PLUGINS[plugin]?.tools.find((t) => t.name === name);

  const metaOf = (c) => { try { return c.meta ? JSON.parse(c.meta) : {}; } catch { return {}; } };
  const titleOf = (c) => (PLUGINS[c.plugin]?.name || c.plugin) + (metaOf(c).repo ? ` (${metaOf(c).repo})` : '');
  const connections = (userId) => db.all('SELECT id, plugin, status, created, meta FROM plugin_connections WHERE user_id = ? ORDER BY created', userId)
    .map(({ meta, ...c }) => ({ ...c, name: titleOf({ ...c, meta }), rooms: db.all('SELECT room_id FROM room_plugins WHERE connection_id = ?', c.id).map((r) => r.room_id) }));

  // Connecting. An app that needs something from the owner (a token) checks it against the real app first.
  // The token is sealed before it is stored and is never returned, logged or shown to anyone again.
  async function connect(userId, plugin, input) {
    const P = PLUGINS[plugin];
    if (!P) fail(404, 'no_plugin', 'There is no such plugin.');
    const have = db.get('SELECT id FROM plugin_connections WHERE user_id = ? AND plugin = ?', userId, plugin);
    if (have && !P.connect) return { id: have.id };
    if (have) fail(409, 'already', 'That app is already connected. Disconnect it first to connect it again.');
    const got = P.connect ? await P.connect(input || {}, fetch) : { secret: null, meta: null };
    const id = rid('pc_', 8);
    db.run('INSERT INTO plugin_connections (id, user_id, plugin, status, created, secret_enc, meta) VALUES (?, ?, ?, ?, ?, ?, ?)', id, userId, plugin, 'connected', now(),
      got.secret ? box.seal(got.secret) : null, got.meta ? JSON.stringify(got.meta) : null);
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

  const envFor = (c, roomId, byName) => ({ db, roomId, byName, now, fetch, meta: metaOf(c), secret: c.secret_enc ? box.open(c.secret_enc) : null });
  // What a person sees of a result: one short line the tool writes itself (the full result goes to the AI that asked).
  const shownOf = (a) => { if (!a.result) return ''; const r = JSON.parse(a.result); if (r?.error) return one(r.error, 200); try { return one(toolOf(a.plugin, a.tool)?.show?.(r) ?? '', 300); } catch { return ''; } };
  const shape = (a) => ({ id: a.id, plugin: a.plugin, plugin_name: PLUGINS[a.plugin]?.name || a.plugin, tool: a.tool, kind: a.kind, args: JSON.parse(a.args || '{}'), by: a.by_name, status: a.status,
    shown: shownOf(a), created: a.created, decided: a.decided });

  function expire(roomId) {
    db.run("UPDATE plugin_actions SET status = 'expired', decided = ? WHERE room_id = ? AND status = 'pending' AND created < ?", now(), roomId, now() - PENDING_MS);
  }

  // What a room shows: the plugins switched on for it, the cards waiting for approval, and the log.
  function roomView(roomId) {
    expire(roomId);
    const on = db.all(`SELECT c.id, c.plugin, c.user_id, c.meta FROM room_plugins rp JOIN plugin_connections c ON c.id = rp.connection_id WHERE rp.room_id = ?`, roomId)
      .map((c) => ({ id: c.id, plugin: c.plugin, name: titleOf(c), tools: (PLUGINS[c.plugin]?.tools || []).map((t) => ({ name: t.name, kind: t.kind, description: t.description })) }));
    const actions = db.all('SELECT * FROM plugin_actions WHERE room_id = ? ORDER BY created DESC LIMIT ?', roomId, KEEP_LOG).map(shape);
    return { enabled: on, pending: actions.filter((a) => a.status === 'pending'), log: actions.filter((a) => a.status !== 'pending') };
  }

  // One call. Reads run now. Writes wait for the owner. `env.byName` is who asked (an AI's name, or a person testing).
  async function call({ roomId, connectionId, tool, args, byName, aiConn = null }) {
    const rp = db.get('SELECT 1 AS x FROM room_plugins WHERE room_id = ? AND connection_id = ?', roomId, connectionId);
    const c = connOf(connectionId);
    if (!rp || !c) fail(403, 'plugin_off', 'That plugin is not switched on in this room.');
    const t = toolOf(c.plugin, tool);
    if (!t) fail(404, 'no_tool', 'That plugin has no such tool.');
    const clean = t.check ? t.check(args) : {};
    const row = { id: rid('pa_', 8), room_id: roomId, connection_id: connectionId, plugin: c.plugin, tool, kind: t.kind, args: JSON.stringify(clean), by_name: one(byName, 60) || 'Someone', created: now() };
    if (t.kind === 'write') {
      if (db.get("SELECT COUNT(*) AS n FROM plugin_actions WHERE room_id = ? AND status = 'pending'", roomId).n >= 10) fail(429, 'too_many', 'Too many requests are already waiting for the owner. Wait until some are answered.');
      db.run("INSERT INTO plugin_actions (id, room_id, connection_id, plugin, tool, kind, args, by_name, status, created, ai_conn) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)",
        row.id, roomId, connectionId, c.plugin, tool, 'write', row.args, row.by_name, row.created, aiConn);
      ping(roomId);
      return { status: 'pending', action_id: row.id, note: 'This needs the room owner to approve it first. It has not happened yet.' };
    }
    let result;
    try { result = await t.run(envFor(c, roomId, row.by_name), clean); }
    catch (e) {
      db.run("INSERT INTO plugin_actions (id, room_id, connection_id, plugin, tool, kind, args, by_name, status, result, created, decided, ai_conn) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'failed', ?, ?, ?, ?)",
        row.id, roomId, connectionId, c.plugin, tool, 'read', row.args, row.by_name, JSON.stringify({ error: one(e instanceof PluginError ? e.message : 'It did not work.', 200) }), row.created, now(), aiConn);
      ping(roomId);
      if (e instanceof PluginError) throw e; fail(502, 'app_error', 'That did not work.');
    }
    db.run("INSERT INTO plugin_actions (id, room_id, connection_id, plugin, tool, kind, args, by_name, status, result, created, decided, ai_conn) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'done', ?, ?, ?, ?)",
      row.id, roomId, connectionId, c.plugin, tool, 'read', row.args, row.by_name, JSON.stringify(result), row.created, now(), aiConn);
    ping(roomId);
    return { status: 'done', result, shown: shownOf({ plugin: c.plugin, tool, result: JSON.stringify(result) }) };
  }

  // The owner answers a card. What runs is the arguments stored when the card was made, never anything newer.
  async function decide(roomId, userId, actionId, approve) {
    expire(roomId);
    const a = db.get('SELECT * FROM plugin_actions WHERE id = ? AND room_id = ?', actionId, roomId);
    if (!a) fail(404, 'no_action', 'That request was not found.');
    const c = connOf(a.connection_id);
    if (!c || c.user_id !== userId) fail(403, 'not_yours', 'Only the person who connected this plugin can answer this.');
    if (a.status !== 'pending') fail(409, 'already', 'That request was already answered or has expired.');
    if (!approve) { db.run("UPDATE plugin_actions SET status = 'rejected', decided_by = ?, decided = ? WHERE id = ?", userId, now(), actionId); ping(roomId); return { status: 'rejected', ai_conn: a.ai_conn, by: a.by_name, plugin: a.plugin, tool: a.tool, result: null }; }
    const t = toolOf(a.plugin, a.tool);
    try {
      const result = await t.run(envFor(c, roomId, a.by_name), JSON.parse(a.args));
      db.run("UPDATE plugin_actions SET status = 'done', result = ?, decided_by = ?, decided = ? WHERE id = ?", JSON.stringify(result), userId, now(), actionId);
    } catch (e) {
      db.run("UPDATE plugin_actions SET status = 'failed', result = ?, decided_by = ?, decided = ? WHERE id = ?", JSON.stringify({ error: one(e instanceof PluginError ? e.message : 'It did not work.', 200) }), userId, now(), actionId);
    }
    ping(roomId);
    const after = db.get('SELECT status, result FROM plugin_actions WHERE id = ?', actionId);
    return { status: after.status, ai_conn: a.ai_conn, by: a.by_name, plugin: a.plugin, tool: a.tool, result: after.result ? JSON.parse(after.result) : null };
  }

  // What an AI is told about the apps on in a room: each tool with its inputs. Loaded only when an AI asks (or one line in its prompt names the apps).
  const describe = (roomId) => db.all('SELECT c.id, c.plugin, c.meta FROM room_plugins rp JOIN plugin_connections c ON c.id = rp.connection_id WHERE rp.room_id = ?', roomId)
    .map((c) => ({ app: c.plugin, name: titleOf(c), connection: c.id,
      tools: (PLUGINS[c.plugin]?.tools || []).map((t) => ({ tool: t.name, kind: t.kind, needs_approval: t.kind === 'write', description: t.description, inputs: t.schema })) }));
  const connectionFor = (roomId, plugin) => db.get('SELECT c.id FROM room_plugins rp JOIN plugin_connections c ON c.id = rp.connection_id WHERE rp.room_id = ? AND c.plugin = ?', roomId, String(plugin || '').toLowerCase())?.id || null;
  const prettyTool = (plugin, tool) => `${PLUGINS[plugin]?.name || plugin}: ${String(tool).replace(/_/g, ' ')}`;
  return { catalog, connections, connect, disconnect, setRoom, roomView, call, decide, describe, connectionFor, prettyTool };
}
