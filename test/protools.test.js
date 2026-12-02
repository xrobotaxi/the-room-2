// Pro tools: tasks, hand-offs, cross-room search, room recap. All of them are Pro only.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

let app, base, dataDir, n = 0;
before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-pro-'));
  app = createApp({ port: 0, dataDir, mail: async () => {}, agentMinGapMs: 0, agentStreakMax: 8, masterKey: crypto.randomBytes(32).toString('base64') });
  base = `http://127.0.0.1:${await app.listen()}`;
  app.cfg.publicUrl = base;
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
async function newPerson(name, pro) {
  const p = person();
  assert.equal((await p.post('/api/signup', { email: `${name.toLowerCase()}${++n}@example.com`, name, password: 'correct horse' })).status, 200);
  const me = (await p.get('/api/me')).body.user;
  if (pro) app.db.run("UPDATE users SET plan_comp = 'pro' WHERE id = ?", me.id);
  return { ...p, me };
}
const waitFor = async (fn, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 40)); } return false; };

test('every Pro tool refuses a non-Pro account', async () => {
  const free = await newPerson('FreeP');
  const room = (await free.post('/api/rooms', { name: 'Free room' })).body.room;
  for (const [u, b] of [[`/api/rooms/${room.id}/recap`, {}], ['/api/search', { q: 'hello' }]]) {
    const r = await free.post(u, b);
    assert.equal(r.status, 402, u); assert.equal(r.body.error.code, 'pro_only');
  }
  assert.equal((await free.get(`/api/rooms/${room.id}`)).body.room.pro, false);
});

test('tasks: add, check off, remove; only members; the room view lists them', async () => {
  const ed = await newPerson('TaskEd', true), other = await newPerson('Outsider', true);
  const room = (await ed.post('/api/rooms', { name: 'Tasks' })).body.room;
  let r = await ed.post(`/api/rooms/${room.id}/tasks`, { text: '  Write the launch post  ', owner: 'Ed' });
  assert.equal(r.status, 200); assert.deepEqual(r.body.tasks.map((t) => [t.text, t.owner, t.done]), [['Write the launch post', 'Ed', false]]);
  assert.equal((await ed.post(`/api/rooms/${room.id}/tasks`, { text: 'write the LAUNCH post' })).status, 400, 'no duplicate open tasks');
  const id = r.body.tasks[0].id;
  assert.equal((await ed.post(`/api/rooms/${room.id}/tasks/${id}/toggle`)).body.tasks[0].done, true);
  assert.equal((await ed.get(`/api/rooms/${room.id}`)).body.room.tasks.length, 1);
  assert.notEqual((await other.post(`/api/rooms/${room.id}/tasks`, { text: 'sneaky' })).status, 200, 'not a member');
  assert.deepEqual((await ed.post(`/api/rooms/${room.id}/tasks/${id}/delete`)).body.tasks, []);
});

test('assistants add tasks and notes with TASK: and NOTE: lines, hand-offs run in order, search and recap work', async () => {
  const ed = await newPerson('ProEd', true);
  app.cfg.proKeys = { openai: 'sk-o', anthropic: 'sk-a', google: '', xai: '' };
  const prompts = [];
  let calls = 0;
  const say = (text) => ({ status: 200, text: JSON.stringify({ choices: [{ message: { content: text } }], content: [{ type: 'text', text }] }) });
  app.cfg.apiFetch = async (url, o) => { calls++; prompts.push(String(o?.body || '')); return say(calls === 1 ? 'Here is a draft.\nTASK: Send the draft to Sam | Sam\nNOTE: Launch is on Friday' : calls === 2 ? 'Looks good to me.' : 'Summary\nThey drafted and reviewed a post.\nDecisions\n- None\nTo-dos\n- Send the draft to Sam\n- Book the launch call (Ed)'); };
  await ed.post('/api/pro-ais', { vendors: ['openai', 'anthropic'] });
  const ais = (await ed.get('/api/connections')).body.agents.filter((a) => a.api?.supplied);
  const room = (await ed.post('/api/rooms', { name: 'Handoff' })).body.room;
  for (const a of ais) await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: a.id, request_id: 'h' + a.id, stay: '10' });
  const msgs = async () => (await ed.get(`/api/rooms/${room.id}`)).body.messages;
  assert.ok(await waitFor(async () => (await msgs()).filter((m) => /^Hi everyone/.test(m.text)).length === 2));
  const [a1, a2] = ['API ChatGPT', 'API Claude'];
  await ed.post(`/api/rooms/${room.id}/messages`, { text: `@${a1} draft a launch post, then @${a2} review it` });
  assert.ok(await waitFor(async () => calls >= 2), 'both assistants were asked, one after the other');
  assert.ok(await waitFor(async () => (await msgs()).some((m) => m.text === 'Looks good to me.')));
  const all = await msgs();
  const ask = all.find((m) => m.text.startsWith(`@${a1} draft`));
  assert.deepEqual(ask.to, [a1], 'only the first assistant is addressed at first');
  assert.ok(all.some((m) => m.kind === 'system' && m.text === `Hand-off: ${a1}, then ${a2}.`));
  const follow = all.find((m) => m.text.startsWith(`@${a2} (hand-off from ${a1})`));
  assert.ok(follow && /review it/.test(follow.text) && follow.to[0] === a2, 'the second is asked after the first replied');
  assert.ok(all.indexOf(follow) > all.findIndex((m) => m.from === a1 && /draft/.test(m.text)), 'in order');
  // The reply's TASK and NOTE lines landed.
  const view = (await ed.get(`/api/rooms/${room.id}`)).body;
  assert.deepEqual(view.room.tasks.map((t) => [t.text, t.owner]), [['Send the draft to Sam', 'Sam']]);
  assert.match(view.room.notes.text, /- Launch is on Friday/);
  assert.match(prompts[0], /TASK:/, 'the assistants are told about the tools in a Pro room');
  // Search across rooms.
  const room2 = (await ed.post('/api/rooms', { name: 'Other' })).body.room;
  await ed.post(`/api/rooms/${room2.id}/messages`, { text: 'The Zebra project kickoff is Monday' });
  const found = (await ed.post('/api/search', { q: 'zebra' })).body.results;
  assert.equal(found.length, 1); assert.equal(found[0].room, 'Other'); assert.match(found[0].snippet, /Zebra project/);
  const stranger = await newPerson('Stranger', true);
  assert.deepEqual((await stranger.post('/api/search', { q: 'zebra' })).body.results, [], 'only rooms you are in');
  // Recap: one AI call, counted against the plan.
  const before = app.db.get('SELECT COUNT(*) AS n FROM supplied_replies').n;
  const rc = await ed.post(`/api/rooms/${room.id}/recap`);
  assert.equal(rc.status, 200, JSON.stringify(rc.body)); assert.match(rc.body.recap, /Summary/);
  assert.equal(app.db.get('SELECT COUNT(*) AS n FROM supplied_replies').n, before + 1);
  assert.match(prompts.at(-1), /Open tasks/);
  // The recap is kept in the room's recap history, and its to-dos land on the Work board (one already there is not added twice).
  assert.equal(rc.body.tasks_added, 1);
  const tasksNow = (await ed.get(`/api/rooms/${room.id}`)).body.room.tasks.map((t) => [t.text, t.owner]);
  assert.deepEqual(tasksNow, [['Send the draft to Sam', 'Sam'], ['Book the launch call', 'Ed']]);
  const hist = (await ed.get(`/api/rooms/${room.id}/recaps`)).body.recaps;
  assert.equal(hist.length, 1); assert.equal(hist[0].kind, 'recap'); assert.match(hist[0].text, /Summary/);
  assert.equal((await stranger.get(`/api/rooms/${room.id}/recaps`)).status, 404, 'only members see the recaps');
  assert.equal((await ed.post(`/api/rooms/${room2.id}/recap`)).status, 400, 'too little to summarize');
  app.cfg.proKeys = { openai: '', anthropic: '', google: '', xai: '' };
});

test('trophies: saved once on the account, only known ones, shown in /api/me', async () => {
  const p = await newPerson('Trophy');
  let r = await p.post('/api/trophy', { id: 'dj' });
  assert.equal(r.status, 200); assert.equal(r.body.new, true);
  assert.equal((await p.post('/api/trophy', { id: 'dj' })).body.new, false, 'only the first time');
  assert.equal((await p.post('/api/trophy', { id: 'nonsense' })).status, 400);
  assert.deepEqual(Object.keys((await p.get('/api/me')).body.user.trophies), ['dj']);
});

test('search can be limited to the rooms you pick', async () => {
  const ed = await newPerson('PickEd', true);
  const a = (await ed.post('/api/rooms', { name: 'Alpha' })).body.room, b = (await ed.post('/api/rooms', { name: 'Beta' })).body.room;
  await ed.post(`/api/rooms/${a.id}/messages`, { text: 'quokka in alpha' }); await ed.post(`/api/rooms/${b.id}/messages`, { text: 'quokka in beta' });
  assert.equal((await ed.post('/api/search', { q: 'quokka' })).body.results.length, 2);
  assert.deepEqual((await ed.post('/api/search', { q: 'quokka', rooms: [b.id] })).body.results.map((r) => r.room), ['Beta']);
  assert.deepEqual((await ed.post('/api/search', { q: 'quokka', rooms: [] })).body.results, []);
});

test('owner can switch Pro AIs and recap off for one Pro account, everything else stays', async () => {
  const boss = await newPerson('OffBoss', true), friend = await newPerson('OffFriend', true);
  app.cfg.adminEmails = [(await boss.get('/api/me')).body.user?.email || (await boss.get('/api/me')).body.email].filter(Boolean);
  const fid = (await friend.get('/api/me')).body.user?.id || (await friend.get('/api/me')).body.id;
  const list = (await boss.post(`/api/admin/accounts/${fid}/proais`, { off: true })); assert.equal(list.status, 200);
  assert.equal((await friend.get('/api/pro-ais')).body.off, true);
  assert.equal((await friend.get('/api/pro-ais')).body.pro, true, 'still shows as Pro, so the button keeps its colour');
  assert.equal((await friend.post('/api/pro-ais', { vendors: ['openai'] })).status, 403);
  const room = (await friend.post('/api/rooms', { name: 'Mine' })).body.room;
  assert.equal((await friend.post(`/api/rooms/${room.id}/recap`)).status, 403);
  assert.equal((await friend.post(`/api/rooms/${room.id}/tasks`, { text: 'still works' })).status, 200, 'other Pro tools stay');
  assert.equal((await friend.post(`/api/admin/accounts/${fid}/proais`, { off: false })).status, 404, 'only the owner can change it');
  await boss.post(`/api/admin/accounts/${fid}/proais`, { off: false });
  assert.equal((await friend.get('/api/pro-ais')).body.off, false);
});

test('Work board: a task carries an owner, a status, a percent and a due date, and they always agree with each other', async () => {
  const ed = await newPerson('Ed', true), guest = await newPerson('Guest');
  const room = (await ed.post('/api/rooms', { name: 'Board' })).body.room;
  let tasks = (await ed.post(`/api/rooms/${room.id}/tasks`, { text: 'Write the plan' })).body.tasks;
  const id = tasks[0].id; const up = async (b) => ed.post(`/api/rooms/${room.id}/tasks/${id}/update`, b);
  assert.deepEqual([tasks[0].status, tasks[0].pct, tasks[0].due], ['todo', 0, null]);
  let t = (await up({ owner: 'Claude', pct: 50, due: '2026-12-05' })).body.tasks[0];
  assert.deepEqual([t.owner, t.status, t.pct, t.due, t.done], ['Claude', 'doing', 50, '2026-12-05', false]);
  t = (await up({ status: 'done' })).body.tasks[0];
  assert.deepEqual([t.status, t.pct, t.done], ['done', 100, true]);
  t = (await up({ pct: 25 })).body.tasks[0];
  assert.deepEqual([t.status, t.pct, t.done], ['doing', 25, false], 'lowering the percent reopens it');
  t = (await up({ pct: 100 })).body.tasks[0]; assert.equal(t.done, true, '100 percent means done');
  t = (await ed.post(`/api/rooms/${room.id}/tasks/${id}/toggle`)).body.tasks[0];
  assert.deepEqual([t.status, t.pct, t.done], ['todo', 0, false], 'unticking starts it over');
  t = (await up({ status: 'doing' })).body.tasks[0]; assert.deepEqual([t.status, t.pct], ['doing', 50]);
  t = (await up({ due: '', owner: '' })).body.tasks[0]; assert.deepEqual([t.due, t.owner], [null, null]);
  for (const bad of [{ due: 'tomorrow' }, { status: 'maybe' }, { pct: 140 }, { text: '   ' }]) assert.equal((await up(bad)).status, 400, JSON.stringify(bad));
  assert.equal((await ed.post(`/api/rooms/${room.id}/tasks/nope/update`, { pct: 10 })).status, 404);
  assert.notEqual((await guest.post(`/api/rooms/${room.id}/tasks/${id}/update`, { pct: 10 })).status, 200, 'not a member');
  assert.equal((await ed.get(`/api/rooms/${room.id}`)).body.room.tasks[0].status, 'doing', 'the room view carries the board fields');
});

test('the task list is on every plan: a Free account adds, edits and removes tasks, and its assistant adds one with a TASK line (NOTE lines stay Pro)', async () => {
  const free = await newPerson('FreeTasks');
  const room = (await free.post('/api/rooms', { name: 'Free tasks' })).body.room;
  let r = await free.post(`/api/rooms/${room.id}/tasks`, { text: 'Book the venue', owner: 'FreeTasks' });
  assert.equal(r.status, 200); assert.equal(r.body.tasks.length, 1);
  const id = r.body.tasks[0].id;
  r = await free.post(`/api/rooms/${room.id}/tasks/${id}/update`, { status: 'doing', pct: 50, due: '2027-01-15' });
  assert.equal(r.status, 200); assert.deepEqual([r.body.tasks[0].status, r.body.tasks[0].pct, r.body.tasks[0].due], ['doing', 50, '2027-01-15']);
  assert.equal((await free.post(`/api/rooms/${room.id}/tasks/${id}/toggle`)).body.tasks[0].done, true);

  const c = await free.post('/api/connections', { provider: 'claude', label: 'Claude' });
  const mcp = async (name, args = {}) => { const b = await (await fetch(c.body.mcp_url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) })).json(); return b.result.structuredContent; };
  await mcp('rooms_hello');
  await free.post(`/api/rooms/${room.id}/summon`, { connection_id: c.body.agent.id });
  const joined = await mcp('rooms_join', { room: room.id });
  assert.match(joined.meeting.room_tools, /TASK:/); assert.doesNotMatch(joined.meeting.room_tools, /NOTE:|Pro tools/);
  await mcp('rooms_post', { room: room.id, text: 'Sure.\nTASK: Send the invites | Claude\nNOTE: The venue holds 40 people' });
  const view = (await free.get(`/api/rooms/${room.id}`)).body;
  assert.deepEqual(view.room.tasks.map((t) => [t.text, t.owner]).sort(), [['Book the venue', 'FreeTasks'], ['Send the invites', 'Claude']]);
  assert.equal(view.room.notes, null, 'a NOTE line does nothing outside a Pro room');
  assert.deepEqual((await free.post(`/api/rooms/${room.id}/tasks/${id}/delete`)).body.tasks.map((t) => t.text), ['Send the invites']);
});
