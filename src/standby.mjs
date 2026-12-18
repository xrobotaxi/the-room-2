// Optional MCP Tasks 2026-07-28. This wait never starts a model or enters a room.
// https://tasks.extensions.modelcontextprotocol.io/specification/2026-07-28/tasks
// https://code.claude.com/docs/en/mcp
import { rid, sha } from './crypto.js';
const EXT = 'io.modelcontextprotocol/tasks';
const caps = { extensions: { [EXT]: {} } };
const object = v => v && typeof v === 'object' && !Array.isArray(v);
const iso = t => new Date(t).toISOString();
const error = text => ({ resultType: 'complete', isError: true, content: [{ type: 'text', text }] });

export function createStandby({ db, RpcError, now, paused, changed, allowed }) {
  // Avoid creating any pilot data until an allowed owner requests the first wait.
  let ready = !!db.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='claude_standby'");
  function ensureSchema() {
    if (ready) return;
    db.run('SAVEPOINT init_standby');
    try {
      db.run(`CREATE TABLE IF NOT EXISTS claude_standby (
        id TEXT PRIMARY KEY, conn TEXT NOT NULL, owner TEXT NOT NULL, room TEXT NOT NULL,
        created INTEGER NOT NULL, deadline INTEGER NOT NULL, updated INTEGER NOT NULL,
        status TEXT NOT NULL, invitation TEXT UNIQUE, dedupe TEXT NOT NULL UNIQUE)`);
      db.run("CREATE UNIQUE INDEX IF NOT EXISTS standby_single_arm ON claude_standby(conn,room) WHERE status='working'");
      db.run(`CREATE TRIGGER IF NOT EXISTS standby_member AFTER DELETE ON room_members
        WHEN EXISTS (SELECT 1 FROM claude_standby WHERE owner=old.user_id AND room=old.room_id) BEGIN
          UPDATE invitations SET status='cancelled' WHERE id IN (SELECT invitation FROM claude_standby
            WHERE owner=old.user_id AND room=old.room_id) AND via='claude_standby' AND status IN ('pending','delivered');
          DELETE FROM claude_standby WHERE owner=old.user_id AND room=old.room_id; END`);
      db.run(`CREATE TRIGGER IF NOT EXISTS standby_revoke AFTER UPDATE OF revoked,token_hash ON connections
        WHEN EXISTS (SELECT 1 FROM claude_standby WHERE conn=old.id) BEGIN
          DELETE FROM claude_standby WHERE conn=old.id;
          UPDATE invitations SET status='cancelled' WHERE connection_id=old.id AND via='claude_standby' AND status IN ('pending','delivered'); END`);
      db.run('RELEASE init_standby');
      ready = true;
    } catch (e) {
      db.run('ROLLBACK TO init_standby'); db.run('RELEASE init_standby'); throw e;
    }
  }
  const eligible = conn => conn?.provider === 'claude' && !conn.revoked && allowed(conn.user_id) === true;
  const valid = (conn, room) => eligible(conn) && typeof room === 'string' && !paused(conn.id) &&
    db.get(`SELECT 1 FROM connections c JOIN room_members m ON m.user_id=c.user_id
      WHERE c.id=? AND c.user_id=? AND c.revoked IS NULL AND c.token_hash=? AND m.room_id=?`,
      conn.id, conn.user_id, conn.token_hash, room);
  const invalid = () => { throw new RpcError(-32602, 'Invalid request or unknown task'); };
  function check(p) {
    const ext = p?._meta?.['io.modelcontextprotocol/clientCapabilities']?.extensions?.[EXT];
    if (!object(ext) || Object.keys(ext).length)
      throw new RpcError(-32021, 'Missing required client capability', { requiredCapabilities: caps });
  }
  function sweep() {
    if (!ready) return;
    db.run('DELETE FROM claude_standby WHERE deadline<=?', now() - 3_600_000);
    db.run("UPDATE claude_standby SET status='cancelled',updated=deadline WHERE status='working' AND deadline<=?", now());
  }
  function result(r, initial) {
    const out = { resultType: initial ? 'task' : 'complete', taskId: r.id, status: r.status,
      createdAt: iso(r.created), lastUpdatedAt: iso(r.updated), ttlMs: r.deadline - r.created + 3_600_000 };
    if (r.status === 'working') out.pollIntervalMs = 10_000;
    if (!initial && r.status === 'completed')
      out.result = { content: [{ type: 'text', text: JSON.stringify({ invitation_id: r.invitation }) }] };
    return out;
  }
  function arm(conn, p, requestId) {
    if (!eligible(conn)) invalid();
    check(p);
    const a = p.arguments;
    if (!object(a) || Object.keys(a).some(k => !['room', 'wait_minutes'].includes(k))) invalid();
    const { room, wait_minutes: minutes = 15 } = a;
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 480 || !valid(conn, room)) invalid();
    ensureSchema();
    sweep();
    const t = now(), key = sha(JSON.stringify([conn.id, room, requestId, minutes]));
    const existing = db.get('SELECT * FROM claude_standby WHERE dedupe=?', key);
    if (existing) return result(existing, true);
    if (db.get("SELECT 1 FROM invitations WHERE connection_id=? AND room_id=? AND status IN ('pending','delivered') AND expires>?",conn.id,room,t))
      return error('A summon is pending. Check your invitations.');
    const id = rid('st_', 24);
    const insert = db.run(`INSERT OR IGNORE INTO claude_standby
      (id,conn,owner,room,created,deadline,updated,status,dedupe) VALUES(?,?,?,?,?,?,?,'working',?)`,
      id, conn.id, conn.user_id, room, t, t + minutes * 60000, t, key);
    if (!insert.changes) return error('Standby already active for this room.');
    changed(conn.user_id);
    return result(db.get('SELECT * FROM claude_standby WHERE id=?', id), true);
  }
  function task(conn, method, p) {
    if (!ready || !eligible(conn)) invalid();
    check(p);
    if (typeof p?.taskId !== 'string') invalid();
    sweep();
    const r = db.get('SELECT * FROM claude_standby WHERE id=? AND conn=? AND owner=?',p.taskId,conn.id,conn.user_id);
    if (!r || !valid(conn, r.room)) invalid();
    if (method === 'tasks/get') return result(r, false);
    if (method === 'tasks/update' && !object(p.inputResponses)) invalid();
    if (method === 'tasks/cancel' && r.status === 'working') {
      db.run("UPDATE claude_standby SET status='cancelled',updated=? WHERE id=? AND status='working'", now(), r.id);
      changed(conn.user_id);
    }
    return { resultType: 'complete' };
  }
  function deadline(conn, room) {
    return ready && valid(conn, room) && db.get("SELECT deadline FROM claude_standby WHERE conn=? AND room=? AND owner=? AND status='working' AND deadline>?",conn.id, room, conn.user_id, now())?.deadline;
  }
  function deliver(conn, inv) {
    if (!ready || inv.created_by !== conn.user_id || inv.connection_id !== conn.id || !deadline(conn, inv.room_id)) return false;
    db.run('SAVEPOINT reserve_standby');
    try {
      const t = now();
      const hit = db.run(`UPDATE claude_standby SET status='completed', invitation=?, updated=?
        WHERE conn=? AND room=? AND owner=? AND status='working' AND deadline>?`,
        inv.id, t, conn.id, inv.room_id, conn.user_id, t);
      if (hit.changes && !db.run(`UPDATE invitations SET via='claude_standby',status='delivered',t_ring_start=?
        WHERE id=? AND room_id=? AND connection_id=? AND created_by=? AND status='pending' AND expires>?`,
        t, inv.id, inv.room_id, conn.id, conn.user_id, t).changes) invalid();
      db.run('RELEASE reserve_standby');
      return !!hit.changes;
    } catch (e) {
      db.run('ROLLBACK TO reserve_standby'); db.run('RELEASE reserve_standby'); throw e;
    }
  }
  return { caps, eligible, arm, task, deadline, deliver, sweep };
}
