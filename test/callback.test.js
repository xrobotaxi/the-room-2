// Call back: an assistant that joined a room and then stopped listening is woken again when a person writes to it.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

let app, base, dataDir;
const logLines = [];
const IDLE = 120, GONE = 60, ONCALL = 40, BUSY = 500, COOL = 150;

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-callback-'));
  app = createApp({ port: 0, dataDir, allowPrivateCallbacks: true, onCallGraceMs: 50, mail: null, agentMinGapMs: 0, retryDelaysMs: [10, 10], log: (l) => logLines.push(l),
    recall: 'preview', previewEmails: ['ed@example.com'], recallIdleMs: IDLE, recallGoneMs: GONE, recallOnCallMs: ONCALL, recallBusyMs: BUSY, recallCooldownMs: COOL, recallMax: 2,
    masterKey: crypto.randomBytes(32).toString('base64') });
  base = `http://127.0.0.1:${await app.listen()}`;
  app.cfg.publicUrl = base;
  app.cfg.authAttempts = 1_000_000;
});
after(async () => { await app.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function person() {
  let cookie = '';
  const call = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, body: await res.json() };
  };
  return { get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b) };
}
async function signUp(name, email) {
  const p = person();
  const r = await p.post('/api/signup', { email, name, password: 'correct horse' });
  if (r.status !== 200) assert.equal((await p.post('/api/login', { email, password: 'correct horse' })).status, 200);
  return p;
}
function assistant(mcpUrl) {
  let id = 0;
  const tool = async (name, args = {}) => {
    const res = await fetch(mcpUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name, arguments: args } }) });
    const body = await res.json();
    assert.ok(body.result, `tool ${name} returned a protocol error: ${JSON.stringify(body.error)}`);
    return { ok: !body.result.isError, data: body.result.structuredContent, text: body.result.content[0].text };
  };
  return { tool };
}
async function connect(p, provider, label) {
  const r = await p.post('/api/connections', { provider, label });
  assert.equal(r.status, 200);
  return { id: r.body.agent.id, bot: assistant(r.body.mcp_url) };
}
function listener() {
  return new Promise((resolve) => {
    const received = [];
    const server = http.createServer((req, res) => {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => { received.push(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); res.writeHead(200, { 'content-type': 'application/json' }); res.end('{}'); });
    });
    server.listen(0, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${server.address().port}/hook`, received, close: () => server.close() }));
  });
}
const sys = async (p, roomId, re) => (await p.get(`/api/rooms/${roomId}`)).body.messages.filter((m) => m.kind === 'system' && re.test(m.text));
const card = async (p, roomId, id) => (await p.get(`/api/rooms/${roomId}`)).body.my_agents.find((a) => a.id === id);

// Ed is on the preview list. An assistant with a stored web call joins his room through that call.
async function roomWithBell(name, label = 'Claude') {
  const ed = await signUp('Ed', 'ed@example.com');
  const room = (await ed.post('/api/rooms', { name })).body.room;
  const ai = await connect(ed, 'claude', label);
  await ai.bot.tool('rooms_hello');
  const bell = await listener();
  await ed.post(`/api/connections/${ai.id}/doorbell`, { kind: 'claude_task', url: bell.url, token: 'sk-test-token' });
  const s = await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: ai.id });
  assert.equal(s.status, 200);
  const inv = s.body.invitation.id;
  assert.equal((await ai.bot.tool('rooms_join', { room: room.id, invitation_id: inv })).ok, true);
  return { ed, room, ai, bell, inv };
}

test('an assistant that stopped listening is called back when a person writes, with the same invitation, and gets what it missed', async () => {
  const { ed, room, ai, bell, inv } = await roomWithBell('Call back');
  try {
    assert.equal(bell.received.length, 1, 'the summon rang once');
    // It answers once and then its session ends: no rooms_wait is open.
    await ai.bot.tool('rooms_post', { room: room.id, text: 'Hello, I am here.' });
    await sleep(15);
    await ed.post(`/api/rooms/${room.id}/messages`, { text: 'Are you still there?' });

    await app.core.checkRecalls();
    assert.equal(bell.received.length, 1, 'not before the wait is over');
    assert.equal((await card(ed, room.id, ai.id)).call_back.pending, true);

    await sleep(IDLE + 40);
    await app.core.checkRecalls();
    assert.equal(bell.received.length, 2, 'called back once');
    assert.ok(bell.received[1].text.includes(inv), 'the call-back carries the same invitation');
    assert.match(bell.received[1].text, /called back/);
    assert.equal((await sys(ed, room.id, /had stopped listening, so 2Bot2 called it back/)).length, 1);
    assert.equal((await sys(ed, room.id, /summoned Claude/)).length, 1, 'no second summon is created');

    // The woken session re-joins with the same invitation and is handed the message it missed.
    const again = await ai.bot.tool('rooms_join', { room: room.id, invitation_id: inv });
    assert.equal(again.ok, true);
    assert.ok(again.data.messages.some((m) => m.text === 'Are you still there?'));
    assert.equal((await sys(ed, room.id, /Claude joined/)).length, 1, 'coming back is not announced as a new arrival');

    // Heard from: nothing more is sent however often the check runs.
    await sleep(COOL + 40);
    await app.core.checkRecalls();
    await app.core.checkRecalls();
    assert.equal(bell.received.length, 2);
    assert.equal((await card(ed, room.id, ai.id)).call_back.pending, false);
    const t = (await ed.get('/api/diagnostics?minutes=5')).body.summons.find((x) => x.assistant === 'Claude' && x.call_backs);
    assert.equal(t.call_backs, 1);
    assert.ok(logLines.some((l) => l.includes('"call_back"') && l.includes(inv)));
  } finally { bell.close(); }
});

test('an assistant that is listening, or that answers in time, is never called back', async () => {
  const { ed, room, ai, bell } = await roomWithBell('Alive', 'Astra');
  try {
    // Listening: the message is delivered through its open wait.
    const waiting = ai.bot.tool('rooms_wait', { room: room.id, timeout_s: 5 });
    await sleep(30);
    await ed.post(`/api/rooms/${room.id}/messages`, { text: 'First question' });
    assert.equal((await waiting).data.messages.at(-1).text, 'First question');
    await sleep(IDLE + 40);
    await app.core.checkRecalls();
    assert.equal(bell.received.length, 1, 'delivered through the wait: no call-back');

    // Slow but alive: it is between two waits when the next message lands, and comes back before the mark.
    await ed.post(`/api/rooms/${room.id}/messages`, { text: 'Second question' });
    await sleep(30);
    assert.equal((await ai.bot.tool('rooms_wait', { room: room.id, timeout_s: 1 })).data.messages.at(-1).text, 'Second question');
    await sleep(IDLE + 40);
    await app.core.checkRecalls();
    assert.equal(bell.received.length, 1);
    assert.equal((await sys(ed, room.id, /called it back/)).length, 0);
  } finally { bell.close(); }
});

test('an assistant that was handed a message and is still working gets the long wait, not the short one', async () => {
  const { ed, room, ai, bell } = await roomWithBell('Busy', 'Grok bot');
  try {
    const waiting = ai.bot.tool('rooms_wait', { room: room.id, timeout_s: 5 });
    await sleep(30);
    await ed.post(`/api/rooms/${room.id}/messages`, { text: 'Write me a long report' });
    await waiting; // handed over: it is now "working on a reply"
    await sleep(20);
    await ed.post(`/api/rooms/${room.id}/messages`, { text: 'And add a summary' });
    await sleep(IDLE + 60);
    await app.core.checkRecalls();
    assert.equal(bell.received.length, 1, 'working on a reply: not called back at the short mark');
    // It never comes back: after the long wait it is called back.
    await sleep(BUSY);
    await app.core.checkRecalls();
    assert.equal(bell.received.length, 2);
  } finally { bell.close(); }
});

test('two call-backs at most, then one plain notice; a message for someone else calls nobody back', async () => {
  const { ed, room, ai, bell } = await roomWithBell('Gone', 'Muse');
  const other = await connect(ed, 'claude', 'Helper');
  await other.bot.tool('rooms_hello');
  try {
    await ed.post(`/api/rooms/${room.id}/messages`, { text: '@Helper are you there?' }); // Helper is not in the room: addressed to nobody here
    await ed.post(`/api/rooms/${room.id}/messages`, { text: '@Muse hello?' });
    await sleep(IDLE + 40); await app.core.checkRecalls();
    assert.equal(bell.received.length, 2, 'first call-back');
    await app.core.checkRecalls();
    assert.equal(bell.received.length, 2, 'not again inside the cooldown');
    await sleep(COOL + 40); await app.core.checkRecalls();
    assert.equal(bell.received.length, 3, 'second call-back');
    assert.notEqual(bell.received[1].text, undefined);
    await sleep(COOL + 40); await app.core.checkRecalls();
    await sleep(COOL + 40); await app.core.checkRecalls(); app.core.sweepQuiet(); await app.core.checkRecalls();
    assert.equal(bell.received.length, 3, 'never a third');
    assert.equal((await sys(ed, room.id, /Muse is not answering and did not come back after 2 call-backs/)).length, 1);
    const c = await card(ed, room.id, ai.id);
    assert.equal(c.call_back.gave_up, true);
    // More messages do not start it over until it is heard from again.
    await ed.post(`/api/rooms/${room.id}/messages`, { text: '@Muse one more try' });
    await sleep(IDLE + 40); await app.core.checkRecalls();
    assert.equal(bell.received.length, 3);
  } finally { bell.close(); }
});

test('a session parked on call is called back at once; with no way to wake it nothing is sent and nothing is promised', async () => {
  const ed = await signUp('Ed', 'ed@example.com');
  const room = (await ed.post('/api/rooms', { name: 'On call' })).body.room;
  const ai = await connect(ed, 'other', 'Kimi');
  await ai.bot.tool('rooms_hello');
  let parked = ai.bot.tool('rooms_wait_for_summon', { timeout_s: 5 });
  await sleep(30);
  await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: ai.id });
  const first = (await parked).data.invitation;
  assert.equal((await ai.bot.tool('rooms_join', { room: room.id, invitation_id: first.invitation_id })).ok, true);

  // Not listening and not on call: there is nothing to ring.
  await ed.post(`/api/rooms/${room.id}/messages`, { text: 'Anyone?' });
  await sleep(IDLE + 40); await app.core.checkRecalls();
  assert.equal((await card(ed, room.id, ai.id)).call_back.auto, false);
  assert.equal((await sys(ed, room.id, /called it back|not answering/)).length, 0);

  // It parks on call again (still without listening to the room): the waiting message brings it straight back.
  parked = ai.bot.tool('rooms_wait_for_summon', { timeout_s: 5 });
  await sleep(ONCALL + 40);
  await app.core.checkRecalls();
  const back = (await parked).data.invitation;
  assert.equal(back.invitation_id, first.invitation_id);
  assert.equal(back.call_back, true);
  assert.match(back.note, /rooms_join again/);
  assert.equal((await sys(ed, room.id, /Kimi had stopped listening, so 2Bot2 called it back/)).length, 1);
});

test('preview: an assistant whose owner is not on the list is left exactly as before', async () => {
  const sam = await signUp('Sam', 'sam@example.com');
  const room = (await sam.post('/api/rooms', { name: 'Not preview' })).body.room;
  const ai = await connect(sam, 'claude', 'Claude');
  await ai.bot.tool('rooms_hello');
  const bell = await listener();
  try {
    await sam.post(`/api/connections/${ai.id}/doorbell`, { kind: 'claude_task', url: bell.url, token: 'sk-test-token' });
    const s = await sam.post(`/api/rooms/${room.id}/summon`, { connection_id: ai.id });
    await ai.bot.tool('rooms_join', { room: room.id, invitation_id: s.body.invitation.id });
    await sam.post(`/api/rooms/${room.id}/messages`, { text: 'Hello?' });
    await sleep(IDLE + 40); await app.core.checkRecalls();
    assert.equal(bell.received.length, 1, 'only the summon rang');
    assert.equal('call_back' in (await card(sam, room.id, ai.id)), false);
  } finally { bell.close(); }
});

test('a reply to an OLDER message does not count: the newer message it never read still brings it back', async () => {
  const { ed, room, ai, bell } = await roomWithBell('Old reply', 'Gemini');
  try {
    const waiting = ai.bot.tool('rooms_wait', { room: room.id, timeout_s: 5 });
    await sleep(30);
    await ed.post(`/api/rooms/${room.id}/messages`, { text: 'Question one' });
    await waiting;
    await ed.post(`/api/rooms/${room.id}/messages`, { text: 'Question two' }); // lands while it is still writing
    await sleep(20);
    await ai.bot.tool('rooms_post', { room: room.id, text: 'Answer to question one.' }); // then its session ends
    await sleep(IDLE + 60);
    await app.core.checkRecalls();
    assert.equal(bell.received.length, 2, 'called back for the message it never took');
    // It comes back, takes the message and answers: finished, and never rung again.
    const again = await ai.bot.tool('rooms_join', { room: room.id });
    assert.ok(again.data.messages.some((m) => m.text === 'Question two'));
    await ai.bot.tool('rooms_post', { room: room.id, text: 'Answer to question two.' });
    await sleep(BUSY + COOL); await app.core.checkRecalls(); await app.core.checkRecalls();
    assert.equal(bell.received.length, 2);
    assert.equal((await sys(ed, room.id, /not answering/)).length, 0);
  } finally { bell.close(); }
});

test('a team-board line addressed to an assistant that stopped listening calls it back; the others are left alone', async () => {
  const { ed, room, ai, bell } = await roomWithBell('Team', 'Lead');
  const me = (await ed.get('/api/me')).body.user;
  app.db.run('UPDATE users SET plan_comp = ? WHERE id = ?', 'plus', me.id);
  await ed.post('/api/prefs', { collab: true });
  // A second assistant with its own wake-up is in the room too, also not listening.
  const other = await connect(ed, 'claude', 'Helper2');
  await other.bot.tool('rooms_hello');
  const bell2 = await listener();
  try {
    await ed.post(`/api/connections/${other.id}/doorbell`, { kind: 'claude_task', url: bell2.url, token: 'sk-test-token' });
    const s = await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: other.id });
    await other.bot.tool('rooms_join', { room: room.id, invitation_id: s.body.invitation.id });
    assert.equal(bell2.received.length, 1);
    const r = await ed.post(`/api/rooms/${room.id}/board`, { action: 'start', title: 'Write the plan', lead: 'Lead' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    await sleep(IDLE + 60); await app.core.checkRecalls();
    assert.equal(bell.received.length, 2, 'the lead is called back for its board line');
    assert.equal(bell2.received.length, 1, 'a line meant for the lead calls nobody else back');
  } finally { bell.close(); bell2.close(); app.db.run('UPDATE users SET plan_comp = NULL WHERE id = ?', me.id); }
});

test('an assistant that has been silent for a while is called back within moments of the message; the notice is said once per stay', async () => {
  const { ed, room, ai, bell, inv } = await roomWithBell('Long gone', 'Qwen');
  try {
    await sleep(IDLE + 30); // it joined and has not been heard from since
    await ed.post(`/api/rooms/${room.id}/messages`, { text: 'First' });
    await app.core.checkRecalls();
    assert.equal(bell.received.length, 1, 'not in the same instant');
    await sleep(GONE + 30); await app.core.checkRecalls();
    assert.equal(bell.received.length, 2, 'called back after the short wait, not the long one');
    // It answers once and stops, again and again: each new message brings it back, and the room is told only the first time.
    for (const [i, text] of ['Second', 'Third'].entries()) {
      await ai.bot.tool('rooms_join', { room: room.id, invitation_id: inv });
      await ai.bot.tool('rooms_post', { room: room.id, text: 'Answer ' + i });
      await sleep(IDLE + 30);
      await ed.post(`/api/rooms/${room.id}/messages`, { text });
      await sleep(GONE + 30); await app.core.checkRecalls();
      assert.equal(bell.received.length, 3 + i);
    }
    assert.equal((await sys(ed, room.id, /Qwen had stopped listening, so 2Bot2 called it back/)).length, 1);
    assert.equal((await sys(ed, room.id, /not answering/)).length, 0);
  } finally { bell.close(); }
});
