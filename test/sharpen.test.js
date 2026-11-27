// Sharpen my idea: one AI asks up to three questions before the room answers. One round, one asker, always skippable.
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
before(async () => { dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-sharpen-')); await boot(); });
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


const sys = async (p, room) => (await msgs(p, room)).filter((m) => m.kind === 'system');
const sharpen = async (p, room) => (await p.get(`/api/rooms/${room.id}`)).body.room.sharpen;
const send = (p, room, text, on = true) => p.post(`/api/rooms/${room.id}/messages`, { text, ...(on ? { sharpen: true } : {}) });

test('one AI asks first, the person answers, then the AIs answer; nobody answers before that', async () => {
  const ed = await newPerson('SharpEd', 'plus');
  const room = (await ed.post('/api/rooms', { name: 'Sharp' })).body.room;
  const claude = await seat(ed, room, 'claude', 'Claude'), gemini = await seat(ed, room, 'gemini_spark', 'Gemini');
  for (const b of [claude, gemini]) await b.tool('rooms_read', { room: room.id });

  // Unticked, the room behaves exactly as before.
  let r = await send(ed, room, 'Hello there', false);
  assert.equal(r.status, 200); assert.equal(r.body.message.to_ids, null); assert.equal(await sharpen(ed, room), null);
  for (const b of [claude, gemini]) await b.tool('rooms_read', { room: room.id });

  // Ticked: the message wakes nobody, and only the asker is asked for questions.
  const idle = gemini.tool('rooms_wait', { room: room.id, timeout_s: 1 }), woken = claude.tool('rooms_wait', { room: room.id, timeout_s: 5 });
  r = await send(ed, room, 'Write a tagline for my shop');
  assert.deepEqual(r.body.message.to_ids, ['-']);
  assert.deepEqual(await sharpen(ed, room), { stage: 'asking', asker: 'Claude', by: 'SharpEd', mine: true });
  assert.equal((await idle).data.timed_out, true, 'the other AI is not woken');
  const got = (await woken).data.messages.filter((m) => m.for_you !== false);
  assert.equal(got.length, 1); assert.match(got[0].text, /Sharpen my idea is on.*Claude: do not answer it yet.*up to 3 short questions/s);
  // A second ticked message while a round is going does not start another round.
  const other = await newPerson('Guest', 'plus');
  assert.notEqual((await other.post(`/api/rooms/${room.id}/sharpen`, { action: 'skip' })).status, 200, 'members only');

  assert.ok((await claude.tool('rooms_post', { room: room.id, text: '1. Who is it for? A) locals B) tourists\n2. Funny or serious?' })).ok);
  assert.equal((await sharpen(ed, room)).stage, 'waiting');
  // The person's next message is the answers. It wakes nobody by itself; the room then asks the AIs to answer.
  r = await send(ed, room, 'B, and funny', false);
  assert.deepEqual(r.body.message.to_ids, ['-']);
  assert.equal(await sharpen(ed, room), null);
  let last = (await sys(ed, room)).at(-1);
  assert.match(last.text, /SharpEd answered Claude's questions\. Now answer SharpEd's request with those answers in mind: "Write a tagline for my shop" Do not ask more questions/);
  assert.match(last.text, /Claude: start with one line, "Goal: \.\.\."/);
  assert.deepEqual(last.to.sort(), ['Claude', 'Gemini']);
  // The answers came in, so a plain follow-up is a plain message again: no second round, ever.
  await claude.tool('rooms_post', { room: room.id, text: 'Goal: a funny tagline for tourists. "Come for the map, stay for the fudge."' });
  r = await send(ed, room, 'Nice one', false);
  assert.equal(r.body.message.to_ids, null);
});

test('"Just answer it" skips the questions, by button or by typing it', async () => {
  const ed = await newPerson('SkipEd', 'plus');
  const room = (await ed.post('/api/rooms', { name: 'Skip' })).body.room;
  const claude = await seat(ed, room, 'claude', 'Claude');
  await send(ed, room, 'Plan my week');
  assert.equal((await ed.post(`/api/rooms/${room.id}/sharpen`, { action: 'skip' })).status, 200);
  assert.equal(await sharpen(ed, room), null);
  let last = (await sys(ed, room)).at(-1);
  assert.match(last.text, /SkipEd chose "Just answer it"\. Answer the request now: "Plan my week"/); assert.deepEqual(last.to, ['Claude']);
  assert.equal((await ed.post(`/api/rooms/${room.id}/sharpen`, { action: 'skip' })).status, 400, 'nothing left to skip');

  await send(ed, room, 'Plan my month');
  await claude.tool('rooms_post', { room: room.id, text: 'Work or personal?' });
  await send(ed, room, 'just answer it', false);
  last = (await sys(ed, room)).at(-1);
  assert.match(last.text, /chose "Just answer it".*"Plan my month"/); assert.equal(await sharpen(ed, room), null);
});

test('a clear message gets no questions; a silent asker does not hold the room up; a named AI is the asker', async () => {
  const ed = await newPerson('ClearEd', 'plus');
  const room = (await ed.post('/api/rooms', { name: 'Clear' })).body.room;
  const claude = await seat(ed, room, 'claude', 'Claude'), gemini = await seat(ed, room, 'gemini_spark', 'Gemini');

  // CLEAR on the first line, then the answer: the answer is posted without that line, and only the other AI is asked to answer too.
  await send(ed, room, 'What is 2 + 2?');
  let r = await claude.tool('rooms_post', { room: room.id, text: 'CLEAR\nIt is 4.' });
  assert.ok(r.ok);
  assert.equal((await msgs(ed, room)).filter((m) => m.kind === 'agent').at(-1).text, 'It is 4.');
  let last = (await sys(ed, room)).at(-1);
  assert.match(last.text, /Claude had no questions for ClearEd's request\. Answer it now: "What is 2 \+ 2\?"/); assert.deepEqual(last.to, ['Gemini']);
  assert.equal(await sharpen(ed, room), null);

  // CLEAR and nothing else: nothing is posted, and everyone is asked to answer.
  await send(ed, room, 'What is 3 + 3?');
  r = await claude.tool('rooms_post', { room: room.id, text: 'CLEAR' });
  assert.equal(r.data.posted, false);
  last = (await sys(ed, room)).at(-1);
  assert.deepEqual(last.to.sort(), ['Claude', 'Gemini']);

  // The asker says nothing for two minutes: the room stops waiting and everyone answers.
  await send(ed, room, 'Name my boat');
  app.db.run('UPDATE sharpen SET created = created - 121000 WHERE room_id = ?', room.id);
  app.core.sweepQuiet();
  last = (await sys(ed, room)).at(-1);
  assert.match(last.text, /Claude did not come back with questions, so answer ClearEd's request now: "Name my boat"/);
  assert.equal(await sharpen(ed, room), null);

  // Naming an AI makes it the asker, and only it answers afterwards.
  await send(ed, room, '@Gemini name my cat');
  assert.equal((await sharpen(ed, room)).asker, 'Gemini');
  await gemini.tool('rooms_post', { room: room.id, text: 'Boy or girl cat?' });
  // Questions nobody answers are dropped after 20 minutes, so a much later message is not mistaken for the answers.
  app.db.run('UPDATE sharpen SET asked = asked - 21 * 60000 WHERE room_id = ?', room.id);
  app.core.sweepQuiet();
  assert.equal(await sharpen(ed, room), null);
  assert.equal((await send(ed, room, 'Anyone there?', false)).body.message.to_ids, null);

  await send(ed, room, '@Gemini name my dog');
  await gemini.tool('rooms_post', { room: room.id, text: 'Big or small dog?' });
  await send(ed, room, 'Small', false);
  assert.deepEqual((await sys(ed, room)).at(-1).to, ['Gemini']);

  // With no AI in the room there is nobody to ask, so the message is just a message.
  const empty = (await ed.post('/api/rooms', { name: 'Empty' })).body.room;
  assert.equal((await send(ed, empty, 'Hello?')).body.message.to_ids, null);
  assert.equal(await sharpen(ed, empty), null);
});

test('an API AI asks, then answers: two replies for the whole thing, one when the message is already clear', async () => {
  const ed = await newPerson('ApiSharp', 'pro');
  app.cfg.proKeys = { openai: 'sk-o', anthropic: '', google: '', xai: '' };
  const prompts = [];
  const say = (text) => ({ status: 200, text: JSON.stringify({ choices: [{ message: { content: text } }], content: [{ type: 'text', text }] }) });
  app.cfg.apiFetch = async (url, o) => {
    const last = JSON.parse(String(o?.body || '')).messages.at(-1).content.split('2Bot2: ').at(-1); prompts.push(last);
    if (/Sharpen my idea is on/.test(last)) return say(/2 \+ 2/.test(last) ? 'CLEAR\nIt is 4.' : '1. Who reads it? A) customers B) staff\n2. How long?');
    if (/answered .* questions/.test(last)) return say('Goal: a short note for customers.\nHere it is.');
    return say('Noted.');
  };
  await ed.post('/api/pro-ais', { vendors: ['openai'] });
  const ai = (await ed.get('/api/connections')).body.agents.find((a) => a.api?.supplied);
  const room = (await ed.post('/api/rooms', { name: 'ApiSharp' })).body.room;
  await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: ai.id, request_id: 's' + ai.id, stay: '60' });
  const waitFor = async (fn, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 40)); } return false; };
  const fromAi = async () => (await msgs(ed, room)).filter((m) => m.kind === 'agent').map((m) => m.text);
  assert.ok(await waitFor(async () => (await fromAi()).length === 1), 'the hello');

  await send(ed, room, 'Write a note about the new opening hours');
  assert.ok(await waitFor(async () => (await sharpen(ed, room))?.stage === 'waiting'));
  assert.match((await fromAi()).at(-1), /Who reads it\?/);
  await send(ed, room, 'A, three lines', false);
  assert.ok(await waitFor(async () => /^Goal: a short note for customers/.test((await fromAi()).at(-1))));
  assert.equal(prompts.length, 2, 'one reply for the questions, one for the answer');

  await send(ed, room, 'What is 2 + 2?');
  assert.ok(await waitFor(async () => (await fromAi()).at(-1) === 'It is 4.'));
  assert.equal(await sharpen(ed, room), null);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(prompts.length, 3, 'a clear message costs one reply, the same as without the box');
});

test('a quiet room: only a message that calls on an AI starts a round, and the AI it names may ask', async () => {
  const ed = await newPerson('QuietEd', 'plus');
  const room = (await ed.post('/api/rooms', { name: 'Hush' })).body.room;
  const claude = await seat(ed, room, 'claude', 'Claude');
  await claude.tool('rooms_post', { room: room.id, text: 'Hello, Claude here.' });
  assert.equal((await ed.post(`/api/rooms/${room.id}/quiet`, { on: true })).status, 200);
  assert.equal((await send(ed, room, 'Thinking out loud')).body.message.to_ids, null, 'nobody would answer it, so nobody asks about it');
  assert.equal(await sharpen(ed, room), null);
  await send(ed, room, '@Claude write a toast');
  assert.equal((await sharpen(ed, room)).asker, 'Claude');
  const r = await claude.tool('rooms_post', { room: room.id, text: 'Wedding or birthday?' });
  assert.ok(r.ok, r.text);
  assert.equal((await sharpen(ed, room)).stage, 'waiting');
});
