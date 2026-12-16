// Analytics: a room's report for its owner, and the site-wide tool report for the owner accounts only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';

let app, base, dataDir;
test.before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'an-'));
  app = createApp({ port: 0, dataDir, mail: null, log: () => {}, adminEmails: 'ed@example.com', agentMinGapMs: 0, masterKey: crypto.randomBytes(32).toString('base64') });
  base = `http://127.0.0.1:${await app.listen()}`; app.cfg.publicUrl = base;
});
test.after(async () => { await app.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });
function person() {
  let jar = '';
  const call = async (method, p, body) => { const res = await fetch(base + p, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(jar ? { cookie: jar } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const sc = res.headers.get('set-cookie'); if (sc) jar = sc.split(';')[0]; return { status: res.status, body: await res.json().catch(() => ({})) }; };
  return { get: (p) => call('GET', p), post: (p, b = {}) => call('POST', p, b) };
}

test('room analytics count who spoke, how fast, tasks and apps; only the owner account sees them; tool analytics are owner-only', async () => {
  const ed = person(); assert.equal((await ed.post('/api/signup', { email: 'ed@example.com', name: 'Ed', password: 'correct horse' })).status, 200);
  const room = (await ed.post('/api/rooms', { name: 'Lab' })).body.room.id;
  const db = app.db;
  const t0 = Date.now() - 60_000;
  const say = (kind, sid, name, body, at) => db.run('INSERT INTO messages (room_id, sender_kind, sender_id, sender_name, body, created) VALUES (?, ?, ?, ?, ?, ?)', room, kind, sid, name, body, at);
  say('human', 'u1', 'Ed', 'What is the plan?', t0);
  say('agent', 'c1', 'Claude', 'Here is a plan in five words', t0 + 4000);
  say('agent', 'c2', 'Astra', 'I agree', t0 + 9000);
  say('human', 'u1', 'Ed', 'Go', t0 + 20_000);
  say('agent', 'c1', 'Claude', 'Done', t0 + 22_000);
  say('system', null, '2Bot2', 'Claude joined', t0 + 23_000);
  db.run("INSERT INTO team_tasks (id, room_id, num, parent_id, title, status, owner_id, owner_name, verifier_id, verifier_name, rejects, created, updated) VALUES ('t1', ?, 1, NULL, 'Kit', 'claimed', 'c1', 'Claude', NULL, NULL, 0, ?, ?)", room, t0, t0);
  db.run("INSERT INTO team_tasks (id, room_id, num, parent_id, title, status, owner_id, owner_name, verifier_id, verifier_name, rejects, created, updated) VALUES ('t2', ?, 2, 't1', 'Page', 'verified', 'c2', 'Astra', 'c1', 'Claude', 1, ?, ?)", room, t0, t0 + 120_000);
  db.run("INSERT INTO plugin_actions (id, room_id, connection_id, plugin, tool, kind, args, by_name, status, result, created, ai_conn) VALUES ('a1', ?, 'pc1', 'github', 'read_file', 'read', '{}', 'Claude', 'done', '{}', ?, 'c1')", room, t0);
  db.run("INSERT INTO plugin_actions (id, room_id, connection_id, plugin, tool, kind, args, by_name, status, result, created, ai_conn) VALUES ('a2', ?, 'pc1', 'github', 'save_file', 'write', '{}', 'Claude', 'failed', ?, ?, 'c1')", room, JSON.stringify({ error: 'GitHub answered with an error (500).' }), t0);

  const r = (await ed.get(`/api/rooms/${room}/analytics?days=7`)).body;
  assert.equal(r.totals.messages, 5, 'system lines are not counted'); assert.equal(r.totals.from_people, 2); assert.equal(r.totals.from_ais, 3);
  assert.equal(r.totals.answered_pct, 100); assert.equal(r.totals.median_first_reply_s, 3);
  const claude = r.ais.find((a) => a.name === 'Claude'), astra = r.ais.find((a) => a.name === 'Astra');
  assert.equal(claude.messages, 2); assert.equal(claude.share, 67); assert.equal(claude.first_to_answer, 2); assert.equal(claude.checks, 1);
  assert.equal(claude.app_reads, 1); assert.equal(claude.app_failed, 1);
  assert.equal(astra.parts, 1); assert.equal(astra.passed, 1); assert.equal(astra.first_time, 0); assert.equal(astra.sent_back, 1); assert.equal(astra.median_reply_s, 9);
  assert.equal(r.tasks.parts, 1); assert.equal(r.tasks.done_pct, 100); assert.equal(r.tasks.first_time_pct, 0); assert.equal(r.tasks.median_minutes, 2);
  assert.equal(r.apps[0].name, 'GitHub'); assert.equal(r.apps[0].reads, 1); assert.equal(r.apps[0].failed, 1);
  assert.ok(!JSON.stringify(r).includes('five words'), 'no message text in the report');

  const tools = (await ed.get('/api/admin/tool-analytics?days=30')).body;
  const save = tools.apps.tools.find((t) => t.tool === 'save_file');
  assert.equal(save.failed, 1); assert.equal(save.fail_pct, 100); assert.match(tools.apps.errors[0].error, /GitHub: GitHub answered with an error/);
  assert.equal(tools.super_collab.parts, 1); assert.equal(tools.super_collab.sent_back, 1);

  const mine = (await ed.get('/api/admin/tool-analytics?days=30&scope=mine')).body, others = (await ed.get('/api/admin/tool-analytics?days=30&scope=others')).body;
  assert.equal(mine.apps.calls, 2); assert.equal(mine.super_collab.parts, 1); assert.equal(others.apps.calls, 0); assert.equal(others.super_collab.parts, 0);
  db.run("INSERT INTO connections (id, user_id, provider, label, token_hash, last_seen, created) SELECT 'c1', id, 'claude', 'Claude', 'h1', ?, ? FROM users WHERE email = 'ed@example.com'", Date.now(), Date.now());
  db.run("INSERT INTO mcp_calls (at, connection_id, label, tool, outcome, ms) VALUES (?, 'c1', 'Claude', 'rooms_post', 'ok', 20)", Date.now());
  const withAis = (await ed.get('/api/admin/tool-analytics?days=30&scope=mine')).body.ais.find((a) => a.ai === 'Claude');
  assert.equal(withAis.accounts, 1); assert.equal(withAis.messages, 2); assert.equal(withAis.app_calls, 2); assert.match(withAis.top_apps, /GitHub \(2\)/); assert.match(withAis.top_room_tools, /rooms_post \(1\)/);
  assert.equal((await ed.get('/api/admin/tool-analytics?days=30&scope=others')).body.ais.length, 0);
  const nia = person(); await nia.post('/api/signup', { email: 'nia@example.com', name: 'Nia', password: 'correct horse' });
  const hers = (await nia.post('/api/rooms', { name: 'Hers' })).body.room.id;
  const refused = await nia.get(`/api/rooms/${hers}/analytics`);
  assert.equal(refused.status, 402, 'room analytics come with Pro'); assert.match(JSON.stringify(refused.body), /Pro/);
  app.db.run("UPDATE users SET plan_comp = 'plus' WHERE email = 'nia@example.com'"); assert.equal((await nia.get(`/api/rooms/${hers}/analytics`)).status, 402, 'Plus does not have them');
  app.db.run("UPDATE users SET plan_comp = 'pro' WHERE email = 'nia@example.com'"); assert.equal((await nia.get(`/api/rooms/${hers}/analytics`)).status, 200);
  assert.equal((await nia.get('/api/me')).body.user.analytics, true); assert.equal((await nia.get('/api/me')).body.user.admin, false);
  app.db.run("UPDATE users SET plan_comp = NULL WHERE email = 'nia@example.com'"); // back to Free for the counts below
  assert.equal((await nia.get('/api/admin/tool-analytics')).status, 404);
  assert.equal((await nia.get('/api/admin/growth-analytics')).status, 404);
  await nia.post('/api/event', { name: 'plan_pick_plus' }); await nia.post('/api/event', { name: 'anything_else' });
  db.run("INSERT INTO messages (room_id, sender_kind, sender_id, sender_name, body, created) SELECT ?, 'human', id, 'Nia', 'hello', ? FROM users WHERE email = 'nia@example.com'", hers, Date.now());
  const g = (await ed.get('/api/admin/growth-analytics?days=30')).body;
  assert.equal(g.scope, 'others'); assert.equal(g.accounts, 1, 'the owner account is left out by default');
  const stage = (name) => g.funnel.stages.find((x) => x.stage === name).accounts;
  assert.equal(stage('Signed up'), 1); assert.equal(stage('Made a room'), 1); assert.equal(stage('Wrote a message'), 1); assert.equal(stage('Set up an AI'), 0); assert.equal(stage('Got an AI reply'), 0);
  assert.deepEqual(g.paid.picks, { free: 0, plus: 1, pro: 0 }); assert.equal(g.paid.free, 1); assert.equal(g.active.day, 1); assert.equal(g.active.series.length, 30);
  assert.equal(g.retention[0].signed_up, 1);
  const mineG = (await ed.get('/api/admin/growth-analytics?days=30&scope=mine')).body;
  assert.equal(mineG.room_time.sittings, 1, 'one run of messages with a person and an AI'); assert.equal(mineG.room_time.typical_minutes, 1); assert.equal(g.room_time.sittings, 0, 'Nia wrote but no AI answered');
  assert.equal(mineG.room_time.by_week.length, 8); assert.equal(mineG.room_time.newest[0].sittings, 1);
  assert.equal(mineG.accounts, 1); assert.equal(mineG.funnel.stages.find((x) => x.stage === 'Got an AI reply').accounts, 1);
  assert.notEqual((await nia.get(`/api/rooms/${room}/analytics`)).status, 200, 'never another person\'s room');
});
