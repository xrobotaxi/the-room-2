// Analytics. Two reports, both built from counts and times only: no message text ever leaves the database here.
//
//   roomReport  how the AIs in ONE room worked together, for that room's owner: who spoke, how fast, how evenly,
//               how the team tasks went (done, passed the check first time, sent back), and which apps were used.
//   toolReport  how 2Bot2's own tools are doing across the whole site, for the site's owners only (ADMIN_EMAILS):
//               each connected-app tool and each room tool with its calls, failures and common errors, plus
//               Super Collab, Smart Roles, AI in charge and scheduled work. This is for tuning the tools.
//
// What is measured follows what multi-agent research measures: whether the task got done, what each agent contributed,
// how much talk it took per finished task, how evenly the work was spread, and how often a checker sent work back.

const median = (xs) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);
// 0 = everyone spoke the same amount, 1 = one AI did all the talking.
function gini(xs) {
  const s = xs.filter((x) => x >= 0).sort((a, b) => a - b), n = s.length, sum = s.reduce((a, b) => a + b, 0);
  if (n < 2 || !sum) return null;
  let acc = 0; s.forEach((x, i) => { acc += (2 * (i + 1) - n - 1) * x; });
  return Math.round((acc / (n * sum)) * 100) / 100;
}
const words = (t) => (String(t || '').trim().match(/\S+/g) || []).length;
const REPLY_WINDOW_MS = 10 * 60_000; // a reply later than this is not counted as a reply to that message

export function createAnalytics({ db, now, appName = (p) => p, aiName = (p) => p }) {
  const sinceOf = (days) => { const d = Number(days); return d > 0 && d <= 365 ? now() - d * 86_400_000 : 0; };
  const tableThere = (name) => Boolean(db.get("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = ?", name));

  // tzMin: the viewer's offset from UTC in minutes (as JavaScript gives it, negated), so a "day" is their day.
  function roomReport(roomId, days, tzMin = 0) {
    const since = sinceOf(days);
    const off = Math.max(-840, Math.min(840, Number(tzMin) || 0)) * 60_000;
    const perDay = new Map();
    const msgs = db.all("SELECT sender_kind AS kind, sender_id AS sid, sender_name AS name, body, created FROM messages WHERE room_id = ? AND created >= ? AND sender_kind IN ('human', 'agent') ORDER BY id", roomId, since);
    const ais = new Map(); // conn id -> stats
    const ai = (id, name) => { if (!ais.has(id)) ais.set(id, { id, name, messages: 0, words: 0, replies: [], first: 0, parts: 0, passed: 0, first_time: 0, sent_back: 0, checks: 0, app_reads: 0, app_changes: 0, app_failed: 0 }); const a = ais.get(id); if (name) a.name = name; return a; };
    let people = 0, asks = 0, answered = 0, open = null; // open: the person's message the AIs are now answering
    for (const m of msgs) {
      const day = new Date(m.created + off).toISOString().slice(0, 10), d = perDay.get(day) || { day, people: 0, ais: 0 };
      if (m.kind === 'human') d.people++; else d.ais++;
      perDay.set(day, d);
      if (m.kind === 'human') { people++; asks++; open = { at: m.created, seen: new Set() }; continue; }
      const a = ai(m.sid || m.name, m.name); a.messages++; a.words += words(m.body);
      if (open && !open.seen.has(a.id) && m.created - open.at <= REPLY_WINDOW_MS) {
        if (!open.seen.size) { a.first++; answered++; }
        open.seen.add(a.id); a.replies.push((m.created - open.at) / 1000);
      }
    }
    // Team tasks (Super Collab): the parts are the work; a part that was never sent back passed its check the first time.
    const parts = db.all('SELECT owner_id, owner_name, verifier_id, verifier_name, status, rejects, created, updated FROM team_tasks WHERE room_id = ? AND parent_id IS NOT NULL AND created >= ?', roomId, since);
    const teamTasks = db.get('SELECT COUNT(*) AS n FROM team_tasks WHERE room_id = ? AND parent_id IS NULL AND created >= ?', roomId, since).n;
    const mins = [];
    for (const p of parts) {
      if (p.owner_id) { const a = ai(p.owner_id, p.owner_name); a.parts++; a.sent_back += p.rejects || 0; if (p.status === 'verified') { a.passed++; if (!p.rejects) a.first_time++; } }
      if (p.status === 'verified') { mins.push((p.updated - p.created) / 60_000); if (p.verifier_id && ais.has(p.verifier_id)) ais.get(p.verifier_id).checks++; else if (p.verifier_id) ai(p.verifier_id, p.verifier_name).checks++; }
    }
    const done = parts.filter((p) => p.status === 'verified');
    // Connected apps: what the AIs asked the room's apps to do.
    const acts = db.all('SELECT plugin, kind, status, decided_by, ai_conn, by_name FROM plugin_actions WHERE room_id = ? AND created >= ?', roomId, since);
    const apps = new Map();
    for (const x of acts) {
      if (!apps.has(x.plugin)) apps.set(x.plugin, { app: x.plugin, name: appName(x.plugin), reads: 0, changes: 0, failed: 0, waiting: 0, no_ok: 0 });
      const g = apps.get(x.plugin), a = x.ai_conn && ais.has(x.ai_conn) ? ais.get(x.ai_conn) : null;
      if (x.status === 'failed') { g.failed++; if (a) a.app_failed++; }
      else if (x.status === 'pending') g.waiting++;
      else if (x.status === 'done') { if (x.kind === 'write') { g.changes++; if (a) a.app_changes++; if (x.decided_by === 'auto') g.no_ok++; } else { g.reads++; if (a) a.app_reads++; } }
    }
    const aiMsgs = [...ais.values()].reduce((n, a) => n + a.messages, 0);
    const rows = [...ais.values()].filter((a) => a.messages || a.parts || a.checks).map((a) => ({
      name: a.name || 'An AI', messages: a.messages, share: pct(a.messages, aiMsgs), avg_words: a.messages ? Math.round(a.words / a.messages) : 0,
      first_to_answer: a.first, median_reply_s: a.replies.length ? Math.round(median(a.replies)) : null,
      parts: a.parts, passed: a.passed, first_time: a.first_time, sent_back: a.sent_back, checks: a.checks,
      app_reads: a.app_reads, app_changes: a.app_changes, app_failed: a.app_failed,
    })).sort((x, y) => y.messages - x.messages || y.parts - x.parts);
    const g = gini(rows.filter((r) => r.messages).map((r) => r.messages));
    return {
      days: since ? Number(days) : 0, first: msgs[0]?.created || null, last: msgs[msgs.length - 1]?.created || null,
      totals: { messages: msgs.length, from_people: people, from_ais: aiMsgs, ais: rows.filter((r) => r.messages).length,
        asks, answered_pct: pct(answered, asks), median_first_reply_s: (() => { const firsts = []; let o = null; for (const m of msgs) { if (m.kind === 'human') o = m.created; else if (o != null) { if (m.created - o <= REPLY_WINDOW_MS) firsts.push((m.created - o) / 1000); o = null; } } return firsts.length ? Math.round(median(firsts)) : null; })() },
      balance: { gini: g, reading: g == null ? null : g < 0.2 ? 'even' : g < 0.45 ? 'some AIs lead' : 'one or two AIs dominate' },
      tasks: { team_tasks: teamTasks, parts: parts.length, done: done.length, done_pct: pct(done.length, parts.length), first_time: done.filter((p) => !p.rejects).length,
        first_time_pct: pct(done.filter((p) => !p.rejects).length, done.length), sent_back: parts.reduce((n, p) => n + (p.rejects || 0), 0),
        median_minutes: mins.length ? Math.round(median(mins)) : null, messages_per_done: done.length ? Math.round((aiMsgs / done.length) * 10) / 10 : null },
      apps: [...apps.values()].sort((a, b) => (b.reads + b.changes) - (a.reads + a.changes)),
      by_day: [...perDay.values()].slice(-60),
      ais: rows,
    };
  }

  // scope: 'all' (every account), 'mine' (rooms owned by the given accounts) or 'others' (everyone else's rooms).
  function toolReport(days, { scope = 'all', userIds = [] } = {}) {
    const since = sinceOf(days || 30);
    const ids = userIds.filter((x) => /^[A-Za-z0-9_-]+$/.test(String(x))).map((x) => `'${x}'`).join(', ') || "''";
    const pick = scope === 'mine' ? 'IN' : scope === 'others' ? 'NOT IN' : null;
    const roomIs = () => (pick ? ` AND room_id IN (SELECT id FROM rooms WHERE owner_id ${pick} (${ids}))` : '');
    const userIs = (col) => (pick ? ` AND ${col} ${pick} (${ids})` : '');
    const connIs = () => (pick ? ` AND connection_id IN (SELECT id FROM connections WHERE user_id ${pick} (${ids}))` : '');
    // Connected apps, per tool.
    const acts = db.all('SELECT plugin, tool, kind, status, decided_by, result, room_id FROM plugin_actions WHERE created >= ?' + roomIs(), since);
    const tools = new Map(), errors = new Map();
    for (const x of acts) {
      const k = x.plugin + ' ' + x.tool;
      if (!tools.has(k)) tools.set(k, { app: appName(x.plugin), tool: x.tool, kind: x.kind, calls: 0, done: 0, failed: 0, rejected: 0, lapsed: 0, waiting: 0, no_ok: 0, rooms: new Set() });
      const t = tools.get(k); t.calls++; t.rooms.add(x.room_id);
      if (x.status === 'done') { t.done++; if (x.decided_by === 'auto') t.no_ok++; }
      else if (x.status === 'failed') { t.failed++; let e = ''; try { e = JSON.parse(x.result || '{}').error || ''; } catch { /* no text */ } const ek = appName(x.plugin) + ': ' + (e || 'It did not work.'); errors.set(ek, (errors.get(ek) || 0) + 1); }
      else if (x.status === 'rejected') t.rejected++;
      else if (x.status === 'pending') t.waiting++;
      else t.lapsed++; // expired or cancelled: nobody answered in time
    }
    const appTools = [...tools.values()].map(({ rooms, ...t }) => ({ ...t, rooms: rooms.size, fail_pct: pct(t.failed, t.calls) })).sort((a, b) => b.calls - a.calls);
    // The room tools every AI uses (rooms_post, rooms_board...). This log is short and rolling, so it covers recent days only.
    const roomTools = db.all('SELECT tool, COUNT(*) AS calls, SUM(CASE WHEN outcome != ? THEN 1 ELSE 0 END) AS failed, AVG(ms) AS ms FROM mcp_calls WHERE at >= ?' + connIs() + ' GROUP BY tool ORDER BY calls DESC', 'ok', since)
      .map((r) => ({ tool: r.tool, calls: r.calls, failed: r.failed || 0, fail_pct: pct(r.failed || 0, r.calls), avg_ms: Math.round(r.ms || 0) }));
    const roomToolErrors = db.all("SELECT tool, error, COUNT(*) AS n FROM mcp_calls WHERE at >= ? AND outcome != 'ok' AND error IS NOT NULL" + connIs() + ' GROUP BY tool, error ORDER BY n DESC LIMIT 12', since)
      .map((r) => ({ tool: r.tool, error: String(r.error).slice(0, 160), n: r.n }));
    // Super Collab.
    const tt = db.get(`SELECT SUM(CASE WHEN parent_id IS NULL THEN 1 ELSE 0 END) AS tasks, SUM(CASE WHEN parent_id IS NOT NULL THEN 1 ELSE 0 END) AS parts,
      SUM(CASE WHEN parent_id IS NOT NULL AND status = 'verified' THEN 1 ELSE 0 END) AS done, SUM(CASE WHEN parent_id IS NOT NULL AND status = 'verified' AND rejects = 0 THEN 1 ELSE 0 END) AS first_time,
      SUM(CASE WHEN parent_id IS NOT NULL THEN rejects ELSE 0 END) AS sent_back, SUM(nudges) AS nudges, COUNT(DISTINCT room_id) AS rooms FROM team_tasks WHERE created >= ?` + roomIs(), since);
    // Smart Roles: how its picks turned out, by kind of work.
    const smart = db.all(`SELECT skill, COUNT(*) AS n, SUM(CASE WHEN outcome = 'verified' THEN 1 ELSE 0 END) AS done, SUM(CASE WHEN outcome = 'verified' AND sent_back = 0 THEN 1 ELSE 0 END) AS first_time
      FROM work_log WHERE claimed_at >= ?` + roomIs() + ' GROUP BY skill ORDER BY n DESC', since).map((r) => ({ skill: r.skill, tasks: r.n, done: r.done || 0, first_time_pct: pct(r.first_time || 0, r.done || 0) }));
    // Which AIs people connect and what those AIs do: by kind of AI (ChatGPT, Claude...), never by person and never what was said.
    const aiRows = new Map();
    const aiOf = (prov) => { const k = prov || 'unknown'; if (!aiRows.has(k)) aiRows.set(k, { ai: aiName(k), accounts: 0, connected: 0, active: 0, messages: 0, rooms: 0, app_calls: 0, apps: new Map(), room_calls: 0, tools: new Map() }); return aiRows.get(k); };
    for (const r of db.all('SELECT provider, COUNT(*) AS n, COUNT(DISTINCT user_id) AS accounts, SUM(CASE WHEN last_seen >= ? THEN 1 ELSE 0 END) AS active FROM connections WHERE revoked IS NULL' + userIs('user_id') + ' GROUP BY provider', since)) {
      const a = aiOf(r.provider); a.connected = r.n; a.accounts = r.accounts; a.active = r.active || 0; }
    for (const r of db.all(`SELECT c.provider, COUNT(*) AS n, COUNT(DISTINCT m.room_id) AS rooms FROM messages m JOIN connections c ON c.id = m.sender_id
      WHERE m.sender_kind = 'agent' AND m.created >= ?` + userIs('c.user_id') + ' GROUP BY c.provider', since)) { const a = aiOf(r.provider); a.messages = r.n; a.rooms = r.rooms; }
    for (const r of db.all(`SELECT c.provider, a.plugin, COUNT(*) AS n FROM plugin_actions a JOIN connections c ON c.id = a.ai_conn WHERE a.created >= ?` + userIs('c.user_id') + ' GROUP BY c.provider, a.plugin', since)) {
      const a = aiOf(r.provider); a.app_calls += r.n; a.apps.set(appName(r.plugin), r.n); }
    for (const r of db.all('SELECT c.provider, x.tool, COUNT(*) AS n FROM mcp_calls x JOIN connections c ON c.id = x.connection_id WHERE x.at >= ?' + userIs('c.user_id') + ' GROUP BY c.provider, x.tool', since)) {
      const a = aiOf(r.provider); a.room_calls += r.n; a.tools.set(r.tool, r.n); }
    const top = (m, n = 3) => [...m.entries()].sort((x, y) => y[1] - x[1]).slice(0, n).map(([k, v]) => `${k} (${v})`).join(', ');
    const ais = [...aiRows.values()].map(({ apps, tools, ...a }) => ({ ...a, top_apps: top(apps), top_room_tools: top(tools) })).sort((x, y) => y.accounts - x.accounts || y.messages - x.messages);
    const charge = tableThere('room_charge_agreed') ? db.get('SELECT COUNT(*) AS n, COUNT(DISTINCT room_id) AS rooms FROM room_charge_agreed WHERE at >= ?' + userIs('user_id'), since) : { n: 0, rooms: 0 };
    const sched = tableThere('room_schedules') ? db.all('SELECT COALESCE(last_status, ?) AS status, COUNT(*) AS n FROM room_schedules WHERE enabled = 1' + userIs('user_id') + ' GROUP BY 1', 'not run yet') : [];
    return {
      days: Number(days) || 30, scope: pick ? scope : 'all', ais,
      apps: { calls: acts.length, rooms: new Set(acts.map((a) => a.room_id)).size, rooms_with_apps_on: db.get('SELECT COUNT(DISTINCT room_id) AS n FROM room_plugins WHERE 1 = 1' + roomIs()).n, tools: appTools,
        errors: [...errors.entries()].map(([error, n]) => ({ error: error.slice(0, 200), n })).sort((a, b) => b.n - a.n).slice(0, 12) },
      room_tools: { tools: roomTools, errors: roomToolErrors },
      super_collab: { team_tasks: tt.tasks || 0, parts: tt.parts || 0, done: tt.done || 0, done_pct: pct(tt.done || 0, tt.parts || 0), first_time_pct: pct(tt.first_time || 0, tt.done || 0), sent_back: tt.sent_back || 0, nudges: tt.nudges || 0, rooms: tt.rooms || 0 },
      smart_roles: smart,
      ai_in_charge: { times_switched_on: charge.n, rooms: charge.rooms, changes_without_ok: acts.filter((a) => a.decided_by === 'auto').length },
      scheduled_work: sched,
    };
  }

  return { roomReport, toolReport };
}
