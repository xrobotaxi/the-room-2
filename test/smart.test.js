// Smart Roles: the work log (which model did what, and how it went) and role picks on the team board. Tester accounts only.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { quality, modelKey } from '../src/smart.js';

let app, base, dataDir, n = 0;
before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-smart-'));
  app = createApp({ port: 0, dataDir, mail: async () => {}, agentMinGapMs: 0, agentStreakMax: 4, planLimits: true, masterKey: crypto.randomBytes(32).toString('base64'), adminEmails: 'boss@example.com', log: () => {} });
  base = `http://127.0.0.1:${await app.listen()}`; app.cfg.publicUrl = base;
});
after(async () => { await app.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

function person() {
  let cookie = '';
  const call = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    return { status: res.status, body: await res.json() };
  };
  return { get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b) };
}
async function newPerson(email) {
  const p = person();
  assert.equal((await p.post('/api/signup', { email, name: email.split('@')[0], password: 'correct horse' })).status, 200);
  const me = (await p.get('/api/me')).body.user;
  app.db.run('UPDATE users SET plan_comp = ? WHERE id = ?', 'plus', me.id);
  await p.post('/api/prefs', { collab: true });
  return { ...p, me };
}
async function seat(p, room, provider, label, model) {
  const r = await p.post('/api/connections', { provider, label });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const path0 = new URL(r.body.mcp_url).pathname; let id = 0;
  const tool = async (name, args = {}) => { const b = await (await fetch(base + path0, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name, arguments: args } }) })).json(); assert.ok(b.result, JSON.stringify(b.error)); return { ok: !b.result.isError, data: b.result.structuredContent, text: b.result.content[0].text }; };
  await tool('rooms_hello', model ? { model } : {});
  assert.equal((await p.post(`/api/rooms/${room.id}/summon`, { connection_id: r.body.agent.id, request_id: 's' + (++n), stay: '60' })).status, 200);
  const j = await tool('rooms_join', { room: room.id });
  assert.ok(j.ok, j.text);
  return { id: r.body.agent.id, label, join: j.data, board: (action, args = {}) => tool('rooms_board', { room: room.id, action, ...args }) };
}
const must = async (p) => { const r = await p; assert.ok(r.ok ?? r.status === 200, r.text || JSON.stringify(r.body)); return r; };

test('quality and model names', () => {
  assert.equal(quality({ outcome: 'verified', sent_back: 0 }), 100); assert.equal(quality({ outcome: 'verified', sent_back: 1 }), 75);
  assert.equal(quality({ outcome: 'verified', sent_back: 5 }), 40); assert.equal(quality({ outcome: 'sent_back', sent_back: 2 }), 20); assert.equal(quality({ outcome: 'review' }), null);
  assert.equal(modelKey(' Claude  Fable 5.2 '), modelKey('claude fable 5.2')); assert.notEqual(modelKey('Claude Fable 5.2'), modelKey('Claude Opus 5.5'));
});

test('other accounts get none of it: no switch, no log, no model question', async () => {
  const sam = await newPerson('sam@example.com');
  app.db.run('UPDATE users SET plan_comp = NULL WHERE email = ?', 'sam@example.com'); // a Free account: Smart Roles comes with Plus and Pro
  const room = (await sam.post('/api/rooms', { name: 'Plain' })).body.room;
  assert.equal((await sam.post(`/api/rooms/${room.id}/smart`, { on: true })).status, 402);
  assert.equal((await sam.get('/api/smart/results')).status, 402);
  const a = await seat(sam, room, 'claude', 'Claude'), b = await seat(sam, room, 'gemini_spark', 'ChatGPT');
  assert.equal(a.join.model_request, undefined); assert.equal(a.join.team_board.smart_roles, undefined);
  await must(sam.post(`/api/rooms/${room.id}/board`, { action: 'start', title: 'Job', lead: 'Claude' }));
  await must(a.board('plan', { task: 'T1', done_when: 'done', plan: 'p' })); await must(sam.post(`/api/rooms/${room.id}/board`, { action: 'confirm', task: 'T1' }));
  await must(a.board('add', { task: 'T1', title: 'Write code', done_when: 'works' })); await must(b.board('claim', { task: 'T2' })); await must(b.board('done', { task: 'T2', result: 'ok' }));
  assert.equal(app.db.get('SELECT COUNT(*) AS n FROM work_log').n, 0);
});

test('the work log records model, version, tools, send-backs and time; Smart Roles then offers work by track record', async () => {
  const ed = await newPerson('boss@example.com');
  const room = (await ed.post('/api/rooms', { name: 'Team' })).body.room;
  const fable = await seat(ed, room, 'claude', 'Claude', 'Claude Fable 5.2');
  const gpt = await seat(ed, room, 'gemini_spark', 'ChatGPT');
  const grok = await seat(ed, room, 'grok_bot', 'Grok', 'Grok 5');
  assert.match(gpt.join.model_request, /Do not guess/); assert.equal(fable.join.model_request, undefined, 'already said its model');
  // Round 1, Smart Roles off: ChatGPT codes and passes first time; Grok codes and is sent back once.
  await must(ed.post(`/api/rooms/${room.id}/board`, { action: 'start', title: 'Build it', lead: 'Claude' }));
  await must(fable.board('plan', { task: 'T1', done_when: 'it runs', plan: 'two parts' })); await must(ed.post(`/api/rooms/${room.id}/board`, { action: 'confirm', task: 'T1' }));
  const added = await must(fable.board('add', { task: 'T1', title: 'Fix the login bug', done_when: 'login works' }));
  assert.equal(added.data.task.kind_of_work, 'coding', 'kind of work is worked out from the title');
  await must(fable.board('add', { task: 'T1', title: 'Piece two', done_when: 'works', skill: 'coding' }));
  await must(gpt.board('claim', { task: 'T2', model: 'GPT-5.5' })); await must(grok.board('claim', { task: 'T3' }));
  await must(gpt.board('done', { task: 'T2', result: 'fixed' })); await must(grok.board('done', { task: 'T3', result: 'done' }));
  assert.equal(app.db.get(`SELECT outcome FROM work_log WHERE ai_name = 'ChatGPT'`).outcome, 'review');
  await must(ed.post(`/api/rooms/${room.id}/board`, { action: 'verify', task: 'T2', ok: true }));
  await must(ed.post(`/api/rooms/${room.id}/board`, { action: 'verify', task: 'T3', ok: false, notes: 'broken' }));
  await must(grok.board('done', { task: 'T3', result: 'fixed now' })); await must(ed.post(`/api/rooms/${room.id}/board`, { action: 'verify', task: 'T3', ok: true }));
  await must(fable.board('done', { task: 'T1', result: 'all together' })); await must(ed.post(`/api/rooms/${room.id}/board`, { action: 'verify', task: 'T1', ok: true }));
  const res = (await ed.get('/api/smart/results')).body;
  const row = (m, k) => res.by_model.find((r) => r.model === m && r.skill === k);
  assert.equal(row('GPT-5.5', 'coding').passed_first_time, 1); assert.equal(row('GPT-5.5', 'coding').model_source, 'self');
  assert.equal(row('Grok 5', 'coding').sent_back, 1); assert.ok(row('GPT-5.5', 'coding').score > row('Grok 5', 'coding').score);
  assert.equal(row('Claude Fable 5.2', 'planning').jobs, 1, 'leading is logged as planning');
  assert.ok(res.recent.every((r) => Array.isArray(r.tools)) && res.recent.some((r) => r.checked_by_kind === 'person'));
  // Round 2, Smart Roles on: the lead is picked (Claude has the only planning record) and the coding part is offered to ChatGPT, not Grok.
  assert.equal((await ed.post(`/api/rooms/${room.id}/smart`, { on: true })).body.smart, true);
  const view = (await ed.get(`/api/rooms/${room.id}`)).body.room.board.smart_roles;
  assert.equal(view.on, true); assert.equal(view.team.find((t) => t.ai === 'ChatGPT').best_at, 'coding'); assert.equal(view.team.find((t) => t.ai === 'ChatGPT').model, 'GPT-5.5');
  await must(ed.post(`/api/rooms/${room.id}/board`, { action: 'start', title: 'Round two' }));
  let msgs = (await ed.get(`/api/rooms/${room.id}`)).body.messages.map((m) => m.text);
  assert.ok(msgs.some((t) => /Smart Roles picked Claude to lead/.test(t)));
  await must(fable.board('plan', { task: 'T4', done_when: 'runs', plan: 'one part' })); await must(ed.post(`/api/rooms/${room.id}/board`, { action: 'confirm', task: 'T4' }));
  await must(fable.board('add', { task: 'T4', title: 'Refactor the api', done_when: 'tests pass' }));
  msgs = (await ed.get(`/api/rooms/${room.id}`)).body.messages.map((m) => m.text);
  assert.ok(msgs.some((t) => /Smart Roles: T5 .* \(coding\) is offered to ChatGPT/.test(t)), msgs.slice(-3).join('\n'));
  // Override: a person can still hand it to anyone.
  await must(ed.post(`/api/rooms/${room.id}/board`, { action: 'assign', task: 'T5', owner: 'Grok' }));
  assert.equal((await ed.get(`/api/rooms/${room.id}`)).body.room.board.tasks.find((t) => t.id === 'T5').owner, 'Grok');
  assert.equal((await ed.post(`/api/rooms/${room.id}/smart`, { on: false })).body.smart, false);
});
