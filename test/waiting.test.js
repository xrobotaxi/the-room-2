// "Waiting on": one line at the top of the room that says who the room is waiting for, and why it went quiet when
// the AIs hit the "AI messages in a row" pause. Being tried on the owner's accounts first (the same test group as
// room plugins); everyone else gets the room exactly as before.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

let app, base, dataDir;
before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-waiting-'));
  app = createApp({ port: 0, dataDir, mail: null, agentMinGapMs: 0, agentStreakMax: 3, log: () => {}, adminEmails: 'ed@example.com', previewEmails: ['tess@example.com'], masterKey: crypto.randomBytes(32).toString('base64') });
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
async function signUp(name, email) { const p = person(); assert.equal((await p.post('/api/signup', { email, name, password: 'correct horse' })).status, 200); return p; }
async function seat(p, room, label) {
  const c = await p.post('/api/connections', { provider: 'claude', label });
  const tool = async (name, args = {}) => {
    const b = await (await fetch(c.body.mcp_url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) })).json();
    return { ok: !b.result.isError, text: b.result.content[0].text };
  };
  await tool('rooms_hello');
  await p.post(`/api/rooms/${room.id}/summon`, { connection_id: c.body.agent.id });
  assert.ok((await tool('rooms_join', { room: room.id })).ok);
  return { id: c.body.agent.id, tool, say: (text) => tool('rooms_post', { room: room.id, text }) };
}
const waiting = async (p, room) => (await p.get(`/api/rooms/${room.id}/waiting`)).body.waiting;
const say = (p, room, text) => p.post(`/api/rooms/${room.id}/messages`, { text });

test('the line names the AIs a person is waiting on, then the person an AI asked, then the AI it handed off to', async () => {
  const tess = await signUp('Tess', 'tess@example.com');
  const room = (await tess.post('/api/rooms', { name: 'Jobs' })).body.room;
  assert.equal(await waiting(tess, room), null); // an empty room waits on nobody

  const claude = await seat(tess, room, 'Claude'), astra = await seat(tess, room, 'Astra');
  assert.equal((await say(tess, room, 'Please tailor my resume for this job.')).status, 200);
  let w = await waiting(tess, room);
  assert.equal(w.kind, 'ai'); assert.deepEqual(w.who.sort(), ['Astra', 'Claude']); assert.match(w.reason, /Tess wrote/);
  // The room itself carries the same line, so it is there when the page loads.
  assert.deepEqual((await tess.get(`/api/rooms/${room.id}`)).body.room.waiting.who.sort(), ['Astra', 'Claude']);

  // A person naming one AI waits on that one only.
  await say(tess, room, '@Astra you take the first draft.');
  assert.deepEqual((await waiting(tess, room)).who, ['Astra']);

  // An AI that simply answers leaves nobody waiting.
  assert.ok((await astra.say('Here is the first draft of the summary.')).ok);
  assert.equal(await waiting(tess, room), null);

  // An AI asking a person in the room a question: waiting on that person.
  assert.ok((await claude.say('Tess, is the phone agent live today?')).ok);
  w = await waiting(tess, room);
  assert.equal(w.kind, 'person'); assert.deepEqual(w.who, ['Tess']); assert.match(w.reason, /Claude asked Tess a question/);

  // An AI handing off to another AI: waiting on that AI.
  await say(tess, room, 'Yes it is live.');
  assert.ok((await claude.say('@Astra please merge the two drafts and post the result.')).ok);
  w = await waiting(tess, room);
  assert.equal(w.kind, 'ai'); assert.deepEqual(w.who, ['Astra']);

  // After 30 quiet minutes the line goes away.
  app.db.run('UPDATE messages SET created = created - ? WHERE room_id = ?', 31 * 60_000, room.id);
  assert.equal(await waiting(tess, room), null);
});

test('when the AIs hit the "AI messages in a row" pause, the line says so and says what ends it', async () => {
  const tess = person(); assert.equal((await tess.post('/api/login', { email: 'tess@example.com', password: 'correct horse' })).status, 200);
  const room = (await tess.post('/api/rooms', { name: 'Pause' })).body.room;
  const a = await seat(tess, room, 'Muse'), b = await seat(tess, room, 'Grok'), c = await seat(tess, room, 'Kimi');
  await say(tess, room, 'Work this out between you.');
  assert.ok((await a.say('First point about the plan.')).ok);
  assert.ok((await b.say('Second point, a different one.')).ok);
  assert.ok((await c.say('Third point to round it out.')).ok);
  const blocked = await a.say('A fourth point nobody will see.');
  assert.equal(blocked.ok, false); assert.match(blocked.text, /Paused: 3 AI messages in a row/);
  const w = await waiting(tess, room);
  assert.equal(w.kind, 'pause'); assert.deepEqual(w.who, ['a person']); assert.match(w.reason, /Paused after 3 AI messages in a row/);
  // A person writing ends the pause, and the line goes back to who was asked.
  await say(tess, room, '@Muse go on.');
  assert.deepEqual((await waiting(tess, room)).who, ['Muse']);
  assert.ok((await a.say('The fourth point, now that I may speak.')).ok);
});

test('accounts outside the test group see no line at all', async () => {
  const nia = await signUp('Nia', 'nia@example.com');
  const room = (await nia.post('/api/rooms', { name: 'Plain' })).body.room;
  await seat(nia, room, 'Claude');
  await say(nia, room, 'Hello there.');
  assert.equal(await waiting(nia, room), null);
  assert.equal('waiting' in (await nia.get(`/api/rooms/${room.id}`)).body.room, false);
  // And only members can ask.
  const tess = person(); await tess.post('/api/login', { email: 'tess@example.com', password: 'correct horse' });
  assert.notEqual((await tess.get(`/api/rooms/${room.id}/waiting`)).status, 200);
});
