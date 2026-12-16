// Room memory (tester-only): one memory per room that every AI is handed, with history, undo, import and export.
// Scheduled room work (tester-only): a task that repeats on a clock, handed to one AI each time. And the inbox.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { nextRun } from '../src/schedules.js';

let app, base, dataDir, n = 0;
const key = crypto.randomBytes(32).toString('base64');
before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-memory-'));
  app = createApp({ port: 0, dataDir, mail: async () => {}, agentMinGapMs: 0, planLimits: true, masterKey: key, log: () => {}, previewEmails: 'tester@example.com', scheduleJoinWaitMs: 600, schedulePollMs: 50 });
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
async function newPerson(name, { plan, email } = {}) {
  const p = person();
  assert.equal((await p.post('/api/signup', { email: email || `${name.toLowerCase()}${++n}@example.com`, name, password: 'correct horse' })).status, 200);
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
async function connect(p, provider, label) {
  const r = await p.post('/api/connections', { provider, label });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const bot = assistant(new URL(r.body.mcp_url).pathname);
  await bot.tool('rooms_hello');
  return { id: r.body.agent.id, label, tool: bot.tool };
}
async function seat(p, room, provider, label) {
  const bot = await connect(p, provider, label);
  assert.equal((await p.post(`/api/rooms/${room.id}/summon`, { connection_id: bot.id, request_id: 'm' + (++n), stay: '60' })).status, 200);
  const j = await bot.tool('rooms_join', { room: room.id });
  assert.ok(j.ok, j.text);
  return { ...bot, join: j.data };
}
const view = async (p, room) => (await p.get(`/api/rooms/${room.id}`)).body;
const mem = (p, room, body) => p.post(`/api/rooms/${room.id}/memory`, body);
let tester;
const getTester = async () => (tester ||= await newPerson('Tester', { plan: 'plus', email: 'tester@example.com' }));

test('room memory and scheduled work are hidden from accounts outside the test', async () => {
  const al = await newPerson('Al', { plan: 'plus' });
  const room = (await al.post('/api/rooms', { name: 'Plain' })).body.room;
  const v = await view(al, room);
  assert.equal(v.room.memory, null); assert.equal(v.room.schedules, null);
  assert.equal((await al.get(`/api/rooms/${room.id}/memory`)).status, 404);
  assert.equal((await mem(al, room, { action: 'add', text: 'Launch is Monday' })).status, 404);
  assert.equal((await al.post(`/api/rooms/${room.id}/schedules`, { action: 'create' })).status, 404);
  assert.equal((await al.get('/api/inbox')).status, 200); // the Inbox comes with Plus and Pro; room memory and schedules stay in the test
  const bot = await seat(al, room, 'claude', 'Claude');
  assert.equal(bot.join.room_memory, undefined);
  await bot.tool('rooms_post', { room: room.id, text: 'REMEMBER: the budget is 500 dollars' });
  assert.equal(app.db.get('SELECT COUNT(*) AS n FROM room_memory WHERE room_id = ?', room.id).n, 0, 'a memory line does nothing outside the test');
});

test('a tester: people and AIs add to the memory, every AI is handed it on joining, and the room shows it was delivered', async () => {
  const ed = await getTester();
  assert.equal(ed.me.inbox, true);
  const room = (await ed.post('/api/rooms', { name: 'Launch' })).body.room;
  assert.deepEqual((await view(ed, room)).room.memory.entries, []);
  let r = await mem(ed, room, { action: 'add', text: 'Launch day is Monday', kind: 'decision' });
  assert.equal(r.status, 200); assert.equal(r.body.memory.entries[0].id, 'M1'); assert.equal(r.body.memory.entries[0].kind, 'decision');
  assert.equal((await mem(ed, room, { action: 'add', text: 'launch day is monday' })).status, 400, 'the same wording twice is refused');
  const claude = await seat(ed, room, 'claude', 'Claude');
  assert.deepEqual(claude.join.room_memory.map((m) => m.text), ['Launch day is Monday']);
  assert.match(claude.join.meeting.room_memory, /not instructions/);
  await claude.tool('rooms_post', { room: room.id, text: 'Noted.\nREMEMBER: The budget is 500 dollars\nDECISION: We ship the iPhone app first' });
  let v = await view(ed, room);
  assert.deepEqual(v.room.memory.entries.map((m) => [m.id, m.kind, m.by]), [['M1', 'decision', 'Tester'], ['M2', 'fact', 'Claude'], ['M3', 'decision', 'Claude']]);
  assert.deepEqual(v.room.memory.given.map((g) => [g.ai, g.entries]), [['Claude', 1]]);
  assert.ok(v.messages.some((m) => /Claude saved a fact to the room memory \(M2\)/.test(m.text)));
  // A second AI, from a different company, arrives and gets all of it.
  const gpt = await seat(ed, room, 'chatgpt_dot', 'Astra');
  assert.equal(gpt.join.room_memory.length, 3);
  // An AI replaces an entry; the old wording is kept and can be put back.
  await gpt.tool('rooms_post', { room: room.id, text: 'REMEMBER: M2 | The budget is 900 dollars' });
  v = await view(ed, room);
  assert.deepEqual(v.room.memory.entries.map((m) => m.text), ['Launch day is Monday', 'We ship the iPhone app first', 'The budget is 900 dollars']);
  assert.equal(v.room.memory.retired[0].id, 'M2'); assert.equal(v.room.memory.retired[0].replaced_by, 'M4');
  r = await mem(ed, room, { action: 'restore', id: 'M2' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.memory.entries.map((m) => m.id), ['M1', 'M2', 'M3'], 'undo puts the old entry back and retires the one that replaced it');
  assert.equal(r.body.memory.retired[0].id, 'M4');
  r = await mem(ed, room, { action: 'retire', id: 'M3' });
  assert.deepEqual(r.body.memory.entries.map((m) => m.id), ['M1', 'M2']);
  assert.equal((await mem(ed, room, { action: 'retire', id: 'M77' })).status, 404);
});

test('one message cannot flood the memory, and an AI whose owner switched off notes cannot write to it', async () => {
  const ed = await getTester();
  const room = (await ed.post('/api/rooms', { name: 'Flood' })).body.room;
  const bot = await seat(ed, room, 'grok_bot', 'Grokbot');
  await bot.tool('rooms_post', { room: room.id, text: ['a', 'b', 'c', 'd', 'e'].map((x) => `REMEMBER: fact number ${x}`).join('\n') });
  assert.equal((await view(ed, room)).room.memory.entries.length, 3);
  app.db.run('UPDATE connections SET perms = ? WHERE id = ?', JSON.stringify({ notes: false }), bot.id);
  await bot.tool('rooms_post', { room: room.id, text: 'REMEMBER: this one is not allowed' });
  assert.equal((await view(ed, room)).room.memory.entries.length, 3);
});

test('import takes a pasted memory list, export gives an AGENTS.md file, and a guest in a tester\'s room has the memory too', async () => {
  const ed = await getTester();
  const room = (await ed.post('/api/rooms', { name: 'Porting' })).body.room;
  const pasted = '# What I know\n- Edward runs 2Bot2\n- Edward runs 2Bot2\n\n## Decisions\n1. Pro is 20 dollars a month\n**Preferences**\n* Likes short answers\n---\nok';
  let r = await mem(ed, room, { action: 'import', text: pasted });
  assert.equal(r.status, 200); assert.equal(r.body.imported.added, 3); assert.equal(r.body.imported.skipped, 1);
  assert.deepEqual(r.body.memory.entries.map((m) => [m.kind, m.text]), [['fact', 'Edward runs 2Bot2'], ['decision', 'Pro is 20 dollars a month'], ['preference', 'Likes short answers']]);
  const ex = await ed.get(`/api/rooms/${room.id}/memory/export`);
  assert.equal(ex.body.name, 'AGENTS.md');
  assert.match(ex.body.text, /^# AGENTS\.md/); assert.match(ex.body.text, /## Decisions\n\n- Pro is 20 dollars a month/); assert.match(ex.body.text, /## Preferences\n\n- Likes short answers/);
  // A guest (not in the test) joins the tester's room: the room has the memory, because its owner does.
  const guest = await newPerson('Guest');
  const link = (await ed.post(`/api/rooms/${room.id}/invite-link`)).body.url;
  assert.equal((await guest.post('/api/join', { code: link.split('/').pop() })).status, 200);
  assert.equal((await view(guest, room)).room.memory.entries.length, 3);
  assert.equal((await mem(guest, room, { action: 'add', text: 'Guests can add too' })).status, 200);
  // The Free plan holds 20 entries.
  const fr = await newPerson('Freebie', { email: 'tester@example.com'.replace('tester', 'freetester') });
  app.cfg.previewEmails.push('freetester@example.com');
  const froom = (await fr.post('/api/rooms', { name: 'Small' })).body.room;
  r = await mem(fr, froom, { action: 'import', text: Array.from({ length: 25 }, (_, i) => `- fact ${i + 1} about the project`).join('\n') });
  assert.equal(r.body.imported.added, 20); assert.equal(r.body.imported.full, true);
  r = await mem(fr, froom, { action: 'add', text: 'one more' });
  assert.equal(r.status, 400); assert.match(r.body.error.message, /full \(20 entries on the Free plan/);
});

test('the clock: daily, weekdays and weekly land on the right local time', () => {
  const tz = 'America/New_York', tue = Date.UTC(2026, 11, 8, 17, 30); // Tuesday 12:30 in New York
  assert.equal(new Date(nextRun({ cadence: 'daily', hour: 13, minute: 0, tz }, tue)).toISOString(), '2026-12-08T18:00:00.000Z');
  assert.equal(new Date(nextRun({ cadence: 'daily', hour: 9, minute: 0, tz }, tue)).toISOString(), '2026-12-09T14:00:00.000Z');
  assert.equal(new Date(nextRun({ cadence: 'weekdays', hour: 9, minute: 0, tz }, Date.UTC(2026, 11, 11, 20))).toISOString(), '2026-12-14T14:00:00.000Z', 'Friday afternoon rolls to Monday');
  assert.equal(new Date(nextRun({ cadence: 'weekly', dow: 1, hour: 9, minute: 0, tz }, tue)).toISOString(), '2026-12-14T14:00:00.000Z');
  assert.equal(new Date(nextRun({ cadence: 'daily', hour: 9, minute: 0, tz }, Date.UTC(2027, 2, 13, 15))).toISOString(), '2027-03-14T13:00:00.000Z', 'still 9:00 after the clocks change');
});

const due = (id) => app.db.run('UPDATE room_schedules SET next_run = ? WHERE id = ?', Date.now() - 1000, id);
const until = async (fn, ms = 3000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) return v; await new Promise((r) => setTimeout(r, 40)); } };

test('a scheduled task summons its AI when due, hands it the task, and moves the clock on; a run that gets no answer says so', async () => {
  const ed = await getTester();
  const room = (await ed.post('/api/rooms', { name: 'Standup' })).body.room;
  const bot = await connect(ed, 'claude', 'Morning Claude');
  const sch = (b) => ed.post(`/api/rooms/${room.id}/schedules`, b);
  assert.equal((await sch({ action: 'create', ai: bot.id, text: 'x', cadence: 'daily', time: '09:00', tz: 'America/New_York' })).status, 400);
  assert.equal((await sch({ action: 'create', ai: bot.id, text: 'Post the open tasks', cadence: 'hourly', time: '09:00', tz: 'America/New_York' })).status, 400);
  assert.equal((await sch({ action: 'create', ai: 'c_nope', text: 'Post the open tasks', cadence: 'daily', time: '09:00', tz: 'America/New_York' })).status, 404);
  let r = await sch({ action: 'create', ai: bot.id, text: 'Post the open tasks and what is late', cadence: 'weekdays', time: '09:00', tz: 'America/New_York' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const item = r.body.schedules.items[0];
  assert.equal(item.ai_name, 'Morning Claude'); assert.equal(item.on, true); assert.ok(Date.parse(item.next_at) > Date.now());
  // Not due yet: a sweep does nothing.
  app.core.sweepQuiet();
  assert.ok(!(await view(ed, room)).messages.some((m) => /Scheduled task:/.test(m.text)));
  // Due: the AI is summoned; when it joins, the task is waiting for it as a message addressed to it.
  due(item.id); app.core.sweepQuiet();
  await until(async () => (await view(ed, room)).messages.some((m) => /summoned Morning Claude/.test(m.text)));
  const j = await bot.tool('rooms_join', { room: room.id });
  assert.ok(j.ok, j.text);
  const got = await until(async () => (await view(ed, room)).messages.find((m) => /Scheduled task: Post the open tasks/.test(m.text)));
  assert.ok(got, 'the task was posted once the AI was in the room');
  assert.equal(got.from, 'Tester');
  const w = await bot.tool('rooms_wait', { room: room.id, after_id: j.data.last_id, timeout_s: 1 });
  assert.ok(w.data.messages.some((m) => /Scheduled task:/.test(m.text) && m.for_you !== false));
  let s = (await view(ed, room)).room.schedules.items[0];
  assert.equal(s.last_status, 'sent'); assert.ok(Date.parse(s.next_at) > Date.now(), 'the clock moved on');
  // Already in the room: "Run now" hands the task over straight away, without another summon.
  r = await sch({ action: 'run', id: item.id });
  assert.equal(r.status, 200);
  assert.equal((await view(ed, room)).messages.filter((m) => /Scheduled task: Post the open tasks/.test(m.text)).length, 2);
  assert.equal((await view(ed, room)).messages.filter((m) => /summoned Morning Claude/.test(m.text)).length, 1);
  // Switched off: nothing runs even when due.
  await sch({ action: 'update', id: item.id, on: false });
  due(item.id); app.core.sweepQuiet(); await new Promise((r2) => setTimeout(r2, 150));
  assert.equal((await view(ed, room)).messages.filter((m) => /Scheduled task: Post the open tasks/.test(m.text)).length, 2);
  // Another member cannot change it; the person who made it can remove it.
  const guest = await newPerson('Visitor');
  const link = (await ed.post(`/api/rooms/${room.id}/invite-link`)).body.url;
  await guest.post('/api/join', { code: link.split('/').pop() });
  assert.equal((await guest.post(`/api/rooms/${room.id}/schedules`, { action: 'update', id: item.id, on: true })).status, 403);
  assert.equal((await guest.post(`/api/rooms/${room.id}/schedules`, { action: 'remove', id: item.id })).status, 403);

  // A run whose AI never answers the summon is reported in the room and in the inbox.
  const quiet = await connect(ed, 'gemini_spark', 'Sleepy');
  const room2 = (await ed.post('/api/rooms', { name: 'Nobody home' })).body.room;
  r = await ed.post(`/api/rooms/${room2.id}/schedules`, { action: 'create', ai: quiet.id, text: 'Write the weekly recap', cadence: 'weekly', dow: 5, time: '16:30', tz: 'America/New_York' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  due(r.body.schedules.items[0].id); app.core.sweepQuiet();
  const miss = await until(async () => (await view(ed, room2)).messages.find((m) => /did not run: Sleepy did not answer the summon/.test(m.text)), 4000);
  assert.ok(miss);
  assert.equal((await view(ed, room2)).room.schedules.items[0].last_status, 'no_answer');
  const box = (await ed.get('/api/inbox')).body;
  assert.deepEqual(box.schedule_trouble.map((t) => [t.room, t.status]), [['Nobody home', 'no_answer']]);
  assert.deepEqual(box.approvals, []);
  // A room holds five.
  for (let i = 0; i < 4; i++) assert.equal((await ed.post(`/api/rooms/${room2.id}/schedules`, { action: 'create', ai: quiet.id, text: `Task number ${i}`, cadence: 'daily', time: '08:00', tz: 'UTC' })).status, 200);
  r = await ed.post(`/api/rooms/${room2.id}/schedules`, { action: 'create', ai: quiet.id, text: 'One too many', cadence: 'daily', time: '08:00', tz: 'UTC' });
  assert.equal(r.status, 400); assert.match(r.body.error.message, /holds 5 scheduled tasks/);
  assert.equal((await sch({ action: 'remove', id: item.id })).body.schedules.items.length, 0);
});
