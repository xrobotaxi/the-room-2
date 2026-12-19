// Team Research (testing accounts): every claim needs a source, the assigned checker records a finding, and scores follow the audited claims.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

let app, base, dataDir, n = 0;
const key = crypto.randomBytes(32).toString('base64');
const boot = async (port = 0) => {
  app = createApp({ port, dataDir, mail: async () => {}, agentMinGapMs: 0, agentStreakMax: 4, planLimits: true, masterKey: key, log: () => {} });
  base = `http://127.0.0.1:${await app.listen()}`;
  app.cfg.publicUrl = base;
};
before(async () => { dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-research-')); await boot(); });
after(async () => { await app.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

function person() {
  let cookie = '';
  const call = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    return { status: res.status, body: await res.json() };
  };
  return { get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b), put: (u, b = {}) => call('PUT', u, b) };
}
async function newPerson(name, plan) {
  const p = person();
  assert.equal((await p.post('/api/signup', { email: `${name.toLowerCase()}${++n}@example.com`, name, password: 'correct horse' })).status, 200);
  const me = (await p.get('/api/me')).body.user;
  if (plan) app.db.run('UPDATE users SET plan_comp = ? WHERE id = ?', plan, me.id);
  return { ...p, me };
}
function assistant(path0) {
  let id = 0;
  const rpc = async (method, params) => (await fetch(base + path0, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) })).json();
  const tool = async (name, args = {}) => { const b = await rpc('tools/call', { name, arguments: args }); assert.ok(b.result, JSON.stringify(b.error)); return { ok: !b.result.isError, data: b.result.structuredContent, text: b.result.content[0].text }; };
  return { rpc, tool };
}
async function seat(p, room, provider, label) {
  const r = await p.post('/api/connections', { provider, label });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const bot = assistant(new URL(r.body.mcp_url).pathname);
  await bot.tool('rooms_hello');
  assert.equal((await p.post(`/api/rooms/${room.id}/summon`, { connection_id: r.body.agent.id, request_id: 'c' + (++n), stay: '60' })).status, 200);
  const j = await bot.tool('rooms_join', { room: room.id });
  assert.ok(j.ok, j.text);
  return { id: r.body.agent.id, label, join: j.data, board: (action, args = {}) => bot.tool('rooms_board', { room: room.id, action, ...args }), tool: bot.tool };
}
const status = (board, id) => board.tasks.find((t) => t.id === id);
const msgs = async (p, room) => (await p.get(`/api/rooms/${room.id}`)).body.messages;


const beta = (p) => app.db.run('UPDATE users SET beta_themes = 1 WHERE id = ?', p.me.id);
async function team(name, { testing = true } = {}) {
  const ed = await newPerson(name, 'pro');
  if (testing) beta(ed);
  await ed.post('/api/prefs', { collab: true });
  const room = (await ed.post('/api/rooms', { name: 'Research' })).body.room;
  const lead = await seat(ed, room, 'claude', 'Claude'), a = await seat(ed, room, 'gemini_spark', 'Gemini'), b = await seat(ed, room, 'grok_bot', 'Grokbot');
  return { ed, room, lead, a, b, post: (body) => ed.post(`/api/rooms/${room.id}/board`, body) };
}
const SRC1 = 'SOURCE: The released CLI runs one model per team | https://example.com/guide | all peers in a run share the model';
const SRC2 = 'SOURCE: The hosted product can mix models | https://example.com/announce | mixed-model teams';

test('Team Research is only for testing accounts, and ordinary team tasks are unchanged', async () => {
  const t = await team('PlainEd', { testing: false });
  let r = await t.post({ action: 'start', title: 'Compare two tools', lead: 'Claude', research: true });
  assert.equal(r.status, 400); assert.match(r.body.error.message, /still being tested/);
  r = await t.post({ action: 'start', title: 'Compare two tools', lead: 'Claude' });
  assert.equal(r.status, 200);
  assert.equal(r.body.board.limits.research, undefined);
  assert.equal(r.body.task.research, undefined);
  await t.lead.board('plan', { task: 'T1', done_when: 'a table' });
  await t.post({ action: 'confirm', task: 'T1' });
  await t.lead.board('add', { task: 'T1', title: 'Look it up', done_when: 'facts' });
  assert.ok((await t.a.board('claim', { task: 'T2' })).ok);
  // No sources are asked for, a SOURCE line stays plain text, and any other AI may still verify.
  assert.ok((await t.a.board('done', { task: 'T2', result: 'It is so.\n' + SRC1 })).ok);
  const part = status((await t.lead.board('view')).data.board, 'T2');
  assert.match(part.result, /SOURCE:/); assert.equal(part.claims, undefined);
  await t.a.tool('rooms_post', { room: t.room.id, text: 'CHECK: C1 | supported | the page says so plainly' });
  assert.ok(!(await msgs(t.ed, t.room)).some((m) => /no claim/.test(m.text)), 'a CHECK line does nothing outside Team Research');
  const other = part.verifier === 'Grokbot' ? t.lead : t.b;
  assert.ok((await other.board('verify', { task: 'T2', ok: true })).ok, 'an ordinary task keeps the old rule');
});

test('a research part needs sources, only the assigned checker approves, and every claim needs a finding', async () => {
  const t = await team('ResearchEd');
  let r = await t.post({ action: 'start', title: 'Can the CLI mix models?', lead: 'Claude', research: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.task.research, true); assert.equal(r.body.board.limits.research, true);
  await t.lead.board('plan', { task: 'T1', done_when: 'one answer with sources' });
  await t.post({ action: 'confirm', task: 'T1' });
  await t.lead.board('add', { task: 'T1', title: 'Read the guide', done_when: 'what the guide says' });
  r = await t.a.board('claim', { task: 'T2' });
  assert.ok(r.ok); assert.match(r.data.research_rule, /SOURCE:/);

  // No sources: refused, with the format.
  r = await t.a.board('done', { task: 'T2', result: 'One model per team, trust me.' });
  assert.equal(r.ok, false); assert.match(r.text, /every factual claim needs a source/);
  r = await t.a.board('done', { task: 'T2', result: `One model per team; the hosted product differs.\n${SRC1}\n${SRC2}\nSOURCE: It launched last week | none` });
  assert.ok(r.ok, r.text);
  let part = r.data.task;
  assert.equal(part.result, 'One model per team; the hosted product differs.', 'the evidence is kept apart from the result');
  assert.deepEqual(part.claims.map((c) => [c.id, c.status, Boolean(c.source)]), [['C1', 'pending', true], ['C2', 'pending', true], ['C3', 'unconfirmed', false]]);

  // The lead names Grokbot as the checker. Nobody else can approve, and the author never can.
  assert.ok((await t.lead.board('assign', { task: 'T2', verifier: 'Grokbot' })).ok);
  r = await t.lead.board('verify', { task: 'T2', ok: true });
  assert.equal(r.ok, false); assert.match(r.text, /assigned to Grokbot/);
  assert.equal((await t.a.board('verify', { task: 'T2', ok: true })).ok, false);
  // The checker cannot approve without findings, cannot mark a claim with no source as supported, and has to say what the page says.
  r = await t.b.board('verify', { task: 'T2', ok: true });
  assert.equal(r.ok, false); assert.match(r.text, /C1, C2 have no finding/);
  r = await t.b.board('verify', { task: 'T2', ok: true, notes: 'CHECK: C3 | supported | it surely launched last week' });
  assert.equal(r.ok, false); assert.match(r.text, /no source/);
  r = await t.b.board('verify', { task: 'T2', ok: true, notes: 'CHECK: C1 | supported | ok' });
  assert.equal(r.ok, false); assert.match(r.text, /Say what the source says/);
  r = await t.b.board('verify', { task: 'T2', ok: true, notes: 'CHECK: C1 | supported | The guide says every peer in a run uses the same model.' });
  assert.equal(r.ok, false); assert.match(r.text, /C2 has no finding/);
  assert.equal(status((await t.lead.board('view')).data.board, 'T2').claims[0].status, 'supported', 'a finding is kept even when the approval is refused');
  r = await t.b.board('verify', { task: 'T2', ok: true, notes: 'Looks right.\nCHECK: C2 | disputed | The announcement is about a different product, so it does not prove this.' });
  assert.ok(r.ok, r.text);
  part = r.data.task;
  assert.equal(part.status, 'verified'); assert.equal(part.notes, 'Looks right.');
  assert.deepEqual(part.claims.map((c) => [c.status, c.checked_by]), [['supported', 'Grokbot'], ['disputed', 'Grokbot'], ['unconfirmed', null]]);

  // The score follows the audited claims: one supported, one disputed is 50, not the 100 an approval used to earn.
  const log = app.db.get('SELECT * FROM work_log WHERE task_num = 2 AND room_id = ?', t.room.id);
  assert.deepEqual([log.outcome, log.claims_ok, log.claims_bad], ['verified', 1, 1]);
  const { quality } = await import('../src/smart.js');
  assert.equal(quality(log), 50);
  assert.equal(quality({ outcome: 'verified', claims_ok: 0, claims_bad: 0 }), null, 'only unconfirmed claims: no score at all');
  assert.equal(quality({ outcome: 'verified', sent_back: 0 }), 100, 'ordinary work is scored as before');

  // A person asks for a second look. It goes to an AI that is neither the author nor the last checker, who answers with a CHECK line.
  assert.equal((await t.b.board('recheck', { claim: 'C2' })).ok, false, 'only a person asks');
  r = await t.post({ action: 'recheck', claim: 'C2', notes: 'Read the second paragraph.' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  let c2 = status(r.body.board, 'T2').claims[1];
  assert.deepEqual([c2.status, c2.checked_by, c2.rechecks], ['pending', 'Claude', 1]);
  assert.match((await msgs(t.ed, t.room)).at(-1).text, /second look at C2.*Claude: open the source yourself/s);
  await t.b.tool('rooms_post', { room: t.room.id, text: 'CHECK: C2 | supported | I looked again and it is fine after all.' });
  assert.equal(status((await t.lead.board('view')).data.board, 'T2').claims[1].status, 'pending', 'only the AI asked for the second look can answer it');
  await t.lead.tool('rooms_post', { room: t.room.id, text: 'CHECK: C2 | supported | The second paragraph says the hosted product assigns a different model to each role.' });
  c2 = status((await t.lead.board('view')).data.board, 'T2').claims[1];
  assert.deepEqual([c2.status, c2.checked_by], ['supported', 'Claude']);
  assert.equal(quality(app.db.get('SELECT * FROM work_log WHERE task_num = 2 AND room_id = ?', t.room.id)), 100);
});

test('text commands work too, a changed claim is checked again, and a person can approve without hiding the gap', async () => {
  const t = await team('LinesEd');
  await t.post({ action: 'start', title: 'Check the release claims', lead: 'Claude', research: true });
  await t.lead.board('plan', { task: 'T1', done_when: 'sourced answer' });
  await t.post({ action: 'confirm', task: 'T1' });
  await t.lead.board('add', { task: 'T1', title: 'Guide', done_when: 'x' });
  await t.lead.board('add', { task: 'T1', title: 'Announcement', done_when: 'y' });
  await t.a.tool('rooms_post', { room: t.room.id, text: `CLAIM: T2\nDONE: T2 | One model per team.\n${SRC1}` });
  let board = (await t.lead.board('view')).data.board, p2 = status(board, 'T2');
  assert.equal(p2.status, 'review'); assert.equal(p2.claims.length, 1); assert.equal(p2.result, 'One model per team.');
  const checker = [t.lead, t.b].find((x) => x.label === p2.verifier);
  // Sent back with a finding; the fixed report changes the claim, so the old review no longer counts.
  await checker.tool('rooms_post', { room: t.room.id, text: 'VERIFY: T2 | redo\nCHECK: C1 | disputed | The guide says one model per run, not per team.' });
  p2 = status((await t.lead.board('view')).data.board, 'T2');
  assert.equal(p2.status, 'claimed'); assert.equal(p2.claims[0].status, 'disputed'); assert.match(p2.notes, /See the findings/);
  await t.a.tool('rooms_post', { room: t.room.id, text: 'DONE: T2 | One model per run.\nSOURCE: The released CLI runs one model per run | https://example.com/guide | all peers in a run share the model' });
  p2 = status((await t.lead.board('view')).data.board, 'T2');
  assert.deepEqual(p2.claims.map((c) => [c.id, c.status]), [['C2', 'pending']]);
  const again = [t.lead, t.b].find((x) => x.label === p2.verifier);
  await again.tool('rooms_post', { room: t.room.id, text: 'CHECK: C2 | supported | The guide says all peers in a run share one model.\nVERIFY: T2 | ok' });
  assert.equal(status((await t.lead.board('view')).data.board, 'T2').status, 'verified');

  // A person may approve a part without the source check; the claim then says so.
  await t.b.tool('rooms_post', { room: t.room.id, text: `CLAIM: T3\nDONE: T3 | Mixed models are supported.\n${SRC2}` });
  const r = await t.post({ action: 'verify', task: 'T3', ok: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const c = r.body.task.claims[0];
  assert.equal(c.status, 'unconfirmed'); assert.match(c.finding, /without a source check/);
  assert.equal((await import('../src/smart.js')).quality(app.db.get('SELECT * FROM work_log WHERE task_num = 3 AND room_id = ?', t.room.id)), null);
  // Removing the team task removes its evidence.
  await t.post({ action: 'remove', task: 'T1' });
  assert.equal(app.db.get('SELECT COUNT(*) AS n FROM research_claims WHERE room_id = ?', t.room.id).n, 0);
});

test('Smart Roles on a testing account ranks every free AI before offering a part', async () => {
  const t = await team('RankEd');
  assert.equal((await t.ed.post(`/api/rooms/${t.room.id}/smart`, { on: true })).status, 200);
  // Grokbot has the better research record, but joined last.
  const m = (id, model) => app.db.run('UPDATE connections SET model_reported = ? WHERE id = ?', model, id);
  m(t.a.id, 'Gem 1'); m(t.b.id, 'Grok 1');
  app.db.run(`INSERT INTO work_log (room_id, user_id, task_id, task_num, title, skill, role, conn_id, ai_name, model, model_source, outcome, sent_back) VALUES (?, ?, 'x1', 9, 'old', 'research', 'part', ?, 'Grokbot', 'Grok 1', 'self', 'verified', 0)`, t.room.id, t.ed.me.id, t.b.id);
  await t.post({ action: 'start', title: 'Research the market', lead: 'Claude' });
  await t.lead.board('plan', { task: 'T1', done_when: 'a list' });
  await t.post({ action: 'confirm', task: 'T1' });
  await t.lead.board('add', { task: 'T1', title: 'Research competitors', done_when: 'five names', skill: 'research' });
  const offers = (await msgs(t.ed, t.room)).filter((x) => /Smart Roles: T2/.test(x.text));
  assert.equal(offers.length, 1); assert.match(offers[0].text, /offered to Grokbot/);
});

// Second looks come from a different AI company than the claim's author when one is in the room.
import { vendorOf } from '../src/collab.js';
test('vendorOf groups API and app versions of one company together', () => {
  assert.equal(vendorOf('chatgpt_dot'), vendorOf('api_chatgpt'));
  assert.equal(vendorOf('claude'), vendorOf('api_claude'));
  assert.notEqual(vendorOf('claude'), vendorOf('chatgpt_dot'));
  assert.notEqual(vendorOf('cursor'), vendorOf('cursor_two'));
});
