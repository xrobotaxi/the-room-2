// End-to-end tests. Assistants are simulated by a small MCP client that talks to
// the real server over HTTP, exactly as ChatGPT, Claude, Grok or Muse would.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { isPrivateAddress, safePost } from '../src/outbound.js';

let app, base, dataDir;
const sentMail = [];
const logLines = []; // the host log lines the server wrote (summon timings), so tests can read them

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-test-'));
  app = createApp({ port: 0, dataDir, allowPrivateCallbacks: true, onCallGraceMs: 400, mail: async (m) => { sentMail.push(m); }, agentMinGapMs: 0, agentStreakMax: 4, retryDelaysMs: [20, 20], log: (l) => logLines.push(l),
    masterKey: crypto.randomBytes(32).toString('base64') });
  const port = await app.listen();
  base = `http://127.0.0.1:${port}`;
  app.cfg.publicUrl = base;
});

after(async () => {
  await app.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

// ---- helpers ----
function person() {
  let cookie = '';
  const call = async (method, url, body) => {
    const res = await fetch(base + url, {
      method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, body: await res.json() };
  };
  return { get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b), put: (u, b = {}) => call('PUT', u, b), cookie: () => cookie };
}

let n = 0;
async function newPerson(name) {
  const p = person();
  const r = await p.post('/api/signup', { email: `${name.toLowerCase()}${++n}@example.com`, name, password: 'correct horse' });
  assert.equal(r.status, 200);
  return p;
}

function assistant(mcpUrl) {
  let id = 0;
  const rpc = async (method, params) => {
    const res = await fetch(mcpUrl, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) });
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  const tool = async (name, args = {}) => {
    const { body } = await rpc('tools/call', { name, arguments: args });
    assert.ok(body.result, `tool ${name} returned a protocol error: ${JSON.stringify(body.error)}`);
    return { ok: !body.result.isError, data: body.result.structuredContent, text: body.result.content[0].text };
  };
  return { rpc, tool };
}

async function connect(p, provider, label) {
  const r = await p.post('/api/connections', { provider, label });
  assert.equal(r.status, 200);
  return { id: r.body.agent.id, url: r.body.mcp_url, bot: assistant(r.body.mcp_url), setup: r.body.setup };
}

const agentIn = async (p, roomId, connId) => (await p.get(`/api/rooms/${roomId}`)).body.my_agents.find((a) => a.id === connId);

function listener(handler) {
  return new Promise((resolve) => {
    const received = [];
    const server = http.createServer((req, res) => {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        const entry = { headers: req.headers, raw, json: JSON.parse(raw || '{}') };
        received.push(entry);
        const out = handler ? handler(entry) : { status: 200, body: {} };
        res.writeHead(out.status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(out.body ?? {}));
      });
    });
    server.listen(0, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${server.address().port}/hook`, received, close: () => server.close() }));
  });
}

const verifySignature = (secret, entry) => {
  const key = Buffer.from(secret.slice(6), 'base64');
  const expected = 'v1,' + crypto.createHmac('sha256', key)
    .update(`${entry.headers['webhook-id']}.${entry.headers['webhook-timestamp']}.${entry.raw}`).digest('base64');
  return expected === entry.headers['webhook-signature'];
};

// ---- tests ----
test('accounts: sign up, sign in, wrong password, signed-out access', async () => {
  const p = person();
  const email = `first${++n}@example.com`;
  assert.equal((await p.post('/api/signup', { email, name: 'Ed', password: 'short' })).status, 400);
  assert.equal((await p.post('/api/signup', { email, name: 'Ed', password: 'long enough' })).status, 200);
  assert.equal((await p.get('/api/me')).body.user.name, 'Ed');
  assert.equal((await person().post('/api/signup', { email, name: 'Ed', password: 'long enough' })).status, 409);
  const q = person();
  assert.equal((await q.post('/api/login', { email, password: 'nope nope' })).status, 401);
  assert.equal((await q.get('/api/rooms')).status, 401);
  assert.equal((await q.post('/api/login', { email, password: 'long enough' })).status, 200);
  assert.equal((await q.get('/api/rooms')).status, 200);
  await q.post('/api/logout');
  assert.equal((await q.get('/api/rooms')).status, 401);
});

test('rooms: messages persist, retries are not posted twice, outsiders are kept out', async () => {
  const ed = await newPerson('Ed');
  const room = (await ed.post('/api/rooms', { name: 'Planning' })).body.room;
  const a = await ed.post(`/api/rooms/${room.id}/messages`, { text: 'hello', client_msg_id: 'm1' });
  const b = await ed.post(`/api/rooms/${room.id}/messages`, { text: 'hello', client_msg_id: 'm1' });
  assert.equal(a.body.duplicate, false);
  assert.equal(b.body.duplicate, true);
  assert.equal(b.body.message.id, a.body.message.id);
  const view = (await ed.get(`/api/rooms/${room.id}`)).body;
  assert.equal(view.messages.filter((m) => m.text === 'hello').length, 1);

  const stranger = await newPerson('Sam');
  assert.equal((await stranger.get(`/api/rooms/${room.id}`)).status, 404);
  assert.equal((await stranger.post(`/api/rooms/${room.id}/messages`, { text: 'hi' })).status, 404);

  const link = (await ed.post(`/api/rooms/${room.id}/invite-link`)).body.url;
  assert.equal((await stranger.post('/api/join', { code: link.split('/join/')[1] })).status, 200);
  assert.equal((await stranger.get(`/api/rooms/${room.id}`)).body.members.length, 2);
});

test('setup once: a saved assistant is not "connected" until it actually calls in', async () => {
  const ed = await newPerson('Ed');
  const room = (await ed.post('/api/rooms', { name: 'Setup' })).body.room;
  const grok = await connect(ed, 'grok_bot', 'Grokbot');
  assert.ok(grok.setup[0].copy.includes(grok.url), 'setup message carries the private link');
  assert.equal((await agentIn(ed, room.id, grok.id)).state, 'awaiting_first_contact');
  assert.equal((await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: grok.id })).status, 409);

  const init = await grok.bot.rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'grok-bot', version: '1' } });
  assert.equal(init.body.result.protocolVersion, '2025-06-18');
  assert.deepEqual({ tools: init.body.result.capabilities.tools, events: init.body.result.capabilities.events }, { tools: {}, events: {} });
  const tools = (await grok.bot.rpc('tools/list')).body.result.tools.map((t) => t.name);
  assert.ok(tools.includes('rooms_join') && tools.includes('rooms_wait') && tools.includes('rooms_post'));
  const hello = await grok.bot.tool('rooms_hello');
  assert.equal(hello.data.connected_as, 'Grokbot');
  assert.equal(hello.data.owner, 'Ed');

  const state = await agentIn(ed, room.id, grok.id);
  assert.equal(state.state, 'available');
  assert.equal(state.connected, true);
  assert.deepEqual(state.armed, []);

  // Discovery used by ChatGPT for event support.
  const disc = (await grok.bot.rpc('server/discover')).body.result;
  assert.deepEqual(disc.capabilities, { tools: {}, events: {} });
});

test('an assistant cannot enter a room it was not summoned to', async () => {
  const ed = await newPerson('Ed');
  const room = (await ed.post('/api/rooms', { name: 'Private' })).body.room;
  const muse = await connect(ed, 'meta_muse', 'Lil J');
  await muse.bot.tool('rooms_hello');
  assert.equal((await muse.bot.tool('rooms_join', { room: room.id })).ok, false);
  assert.equal((await muse.bot.tool('rooms_read', { room: room.id })).ok, false);
  assert.equal((await muse.bot.tool('rooms_post', { room: room.id, text: 'let me in' })).ok, false);
});

test('summon with no doorbell: honest status, manual line, then a full conversation', async () => {
  const ed = await newPerson('Ed');
  const room = (await ed.post('/api/rooms', { name: 'Kitchen' })).body.room;
  const muse = await connect(ed, 'meta_muse', 'Lil J');
  await muse.bot.tool('rooms_hello');

  const s = await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: muse.id, request_id: 'click-1' });
  assert.equal(s.body.invitation.status, 'pending');
  assert.equal(s.body.invitation.detail, 'no_doorbell');
  assert.ok(s.body.invitation.manual_line.includes(room.id));
  assert.equal((await agentIn(ed, room.id, muse.id)).state, 'summoned');

  // A double click does not create a second invitation.
  const again = await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: muse.id, request_id: 'click-1' });
  assert.equal(again.body.repeated, true);
  assert.equal(again.body.invitation.id, s.body.invitation.id);

  const pending = await muse.bot.tool('rooms_pending_invitations');
  assert.equal(pending.data.invitations[0].room, room.id);
  const joined = await muse.bot.tool('rooms_join', {});
  assert.equal(joined.ok, true);
  assert.equal(joined.data.your_owner, 'Ed');
  assert.match(joined.data.rules, /only when Ed asks/);
  assert.equal((await agentIn(ed, room.id, muse.id)).state, 'in_room');

  // The assistant waits; the person speaks; the wait returns that message.
  const waiting = muse.bot.tool('rooms_wait', { room: room.id, after_id: joined.data.last_id, timeout_s: 10 });
  await new Promise((r) => setTimeout(r, 50));
  await ed.post(`/api/rooms/${room.id}/messages`, { text: 'Lil J, what should we cook?' });
  const got = await waiting;
  assert.equal(got.data.messages.at(-1).text, 'Lil J, what should we cook?');
  assert.equal(got.data.ended, false);

  const posted = await muse.bot.tool('rooms_post', { room: room.id, text: 'Tacos.', client_msg_id: 'a1' });
  assert.equal(posted.data.posted, true);
  const retry = await muse.bot.tool('rooms_post', { room: room.id, text: 'Tacos.', client_msg_id: 'a1' });
  assert.equal(retry.data.duplicate, true);
  const view = (await ed.get(`/api/rooms/${room.id}`)).body;
  assert.equal(view.messages.filter((m) => m.text === 'Tacos.').length, 1);
  assert.equal(view.messages.find((m) => m.text === 'Tacos.').from, 'Lil J');

  // Its own message does not wake its own wait.
  const quiet = await muse.bot.tool('rooms_wait', { room: room.id, after_id: got.data.last_id, timeout_s: 1 });
  assert.equal(quiet.data.timed_out, true);
  assert.equal(quiet.data.messages.length, 0);
});

test('on call: an assistant parked in rooms_wait_for_summon is woken by the button', async () => {
  const ed = await newPerson('Ed');
  const room = (await ed.post('/api/rooms', { name: 'On call' })).body.room;
  const spark = await connect(ed, 'gemini_spark', 'Spark');
  await spark.bot.tool('rooms_hello');
  const parked = spark.bot.tool('rooms_wait_for_summon', { timeout_s: 10 });
  await new Promise((r) => setTimeout(r, 50));
  const s = await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: spark.id });
  assert.equal(s.body.invitation.status, 'delivered');
  assert.equal(s.body.invitation.via, 'on_call');
  const woke = await parked;
  assert.equal(woke.data.invitation.room, room.id);
  assert.equal((await spark.bot.tool('rooms_join', { room: woke.data.invitation.room, invitation_id: woke.data.invitation.invitation_id })).ok, true);
});

test('webhook doorbell (Claude-style): the button rings it once, with the stored token', async () => {
  const ed = await newPerson('Ed');
  const room = (await ed.post('/api/rooms', { name: 'Doorbell' })).body.room;
  const claude = await connect(ed, 'claude', 'Claude');
  await claude.bot.tool('rooms_hello');
  const bell = await listener();
  try {
    assert.equal((await ed.post(`/api/connections/${claude.id}/doorbell`, { kind: 'claude_task', url: bell.url })).status, 400, 'token required');
    assert.equal((await ed.post(`/api/connections/${claude.id}/doorbell`, { kind: 'claude_task', url: bell.url, token: 'sk-test-token' })).status, 200);
    assert.deepEqual((await agentIn(ed, room.id, claude.id)).armed, ['claude_task']);

    const s = await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: claude.id, request_id: 'r1' });
    await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: claude.id, request_id: 'r1' });
    assert.equal(s.body.invitation.status, 'delivered');
    assert.equal(s.body.invitation.via, 'claude_task');
    assert.equal(bell.received.length, 1);
    assert.equal(bell.received[0].headers.authorization, 'Bearer sk-test-token');
    assert.equal(bell.received[0].headers['anthropic-version'], '2023-06-01');
    assert.ok(bell.received[0].json.text.includes(room.id) && bell.received[0].json.text.includes(s.body.invitation.id));
    // Delivered is not joined.
    assert.equal((await agentIn(ed, room.id, claude.id)).state, 'summoned');
    await claude.bot.tool('rooms_join', { room: room.id, invitation_id: s.body.invitation.id });
    assert.equal((await agentIn(ed, room.id, claude.id)).state, 'in_room');
    // The token never comes back out through the API.
    assert.ok(!JSON.stringify((await ed.get('/api/connections')).body).includes('sk-test-token'));
  } finally { bell.close(); }
});

test('a doorbell that fails is reported as failed, with the manual line as fallback', async () => {
  const ed = await newPerson('Ed');
  const room = (await ed.post('/api/rooms', { name: 'Broken bell' })).body.room;
  const other = await connect(ed, 'other', 'Helper');
  await other.bot.tool('rooms_hello');
  const bell = await listener(() => ({ status: 500 }));
  try {
    await ed.post(`/api/connections/${other.id}/doorbell`, { kind: 'webhook', url: bell.url });
    const s = await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: other.id });
    assert.equal(s.body.invitation.status, 'pending');
    assert.equal(s.body.invitation.detail, 'webhook:http_500');
    assert.ok(s.body.invitation.manual_line);
  } finally { bell.close(); }
});

test('MCP Events (ChatGPT dot): verified subscription, signed delivery, refresh, unsubscribe', async () => {
  const ed = await newPerson('Ed');
  const room = (await ed.post('/api/rooms', { name: 'Events' })).body.room;
  const dot = await connect(ed, 'chatgpt_dot', 'Dot');
  await dot.bot.tool('rooms_hello');
  const secret = 'whsec_' + crypto.randomBytes(32).toString('base64');

  const events = (await dot.bot.rpc('events/list')).body.result.events;
  assert.equal(events[0].name, 'room.invitation');
  assert.deepEqual(events[0].delivery, ['webhook']);

  // A callback that fails the challenge is refused with the documented error.
  const bad = await listener(() => ({ status: 200, body: { challenge: 'wrong' } }));
  const refused = await dot.bot.rpc('events/subscribe', { name: 'room.invitation', arguments: {}, delivery: { mode: 'webhook', url: bad.url, secret } });
  bad.close();
  assert.equal(refused.body.error.code, -32015);
  assert.equal(refused.body.error.data.reason, 'challenge_failed');
  const weak = await dot.bot.rpc('events/subscribe', { name: 'room.invitation', arguments: {}, delivery: { mode: 'webhook', url: bad.url, secret: 'whsec_c2hvcnQ=' } });
  assert.equal(weak.body.error.code, -32602);

  const cb = await listener((e) => (e.json.type === 'verification' ? { status: 200, body: { challenge: e.json.challenge } } : { status: 202 }));
  try {
    const params = { name: 'room.invitation', arguments: {}, delivery: { mode: 'webhook', url: cb.url, secret }, cursor: null };
    const sub = (await dot.bot.rpc('events/subscribe', params)).body.result;
    assert.match(sub.id, /^sub_/);
    assert.ok(Date.parse(sub.refreshBefore) > Date.now());
    assert.equal(cb.received.length, 1);
    assert.ok(verifySignature(secret, cb.received[0]), 'verification challenge is signed');
    assert.equal(cb.received[0].headers['x-mcp-subscription-id'], sub.id);
    assert.deepEqual((await agentIn(ed, room.id, dot.id)).armed, ['events']);

    // Refreshing keeps the same identity and does not re-run the challenge.
    const refreshed = (await dot.bot.rpc('events/subscribe', params)).body.result;
    assert.equal(refreshed.id, sub.id);
    assert.equal(cb.received.length, 1);

    const s = await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: dot.id });
    assert.equal(s.body.invitation.via, 'events');
    assert.equal(cb.received.length, 2);
    const delivery = cb.received[1];
    assert.ok(verifySignature(secret, delivery), 'event is signed over the exact body');
    assert.equal(delivery.headers['webhook-id'], delivery.json.eventId);
    assert.equal(delivery.json.name, 'room.invitation');
    assert.deepEqual(delivery.json.data, { room: room.id, invitation_id: s.body.invitation.id });
    assert.equal(delivery.json.type, undefined);

    // The dot joins with what the event carried, nothing else.
    const joined = await dot.bot.tool('rooms_join', delivery.json.data);
    assert.equal(joined.ok, true);

    assert.deepEqual((await dot.bot.rpc('events/unsubscribe', params)).body.result, {});
    assert.deepEqual((await dot.bot.rpc('events/unsubscribe', params)).body.result, {}, 'unsubscribe is idempotent');
    assert.deepEqual((await agentIn(ed, room.id, dot.id)).armed, []);
  } finally { cb.close(); }
});

test('loop guard: assistants cannot talk to each other forever', async () => {
  const ed = await newPerson('Ed');
  const room = (await ed.post('/api/rooms', { name: 'Loop' })).body.room;
  const a = await connect(ed, 'other', 'Alpha');
  const b = await connect(ed, 'other', 'Beta');
  for (const x of [a, b]) {
    await x.bot.tool('rooms_hello');
    await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: x.id });
    await x.bot.tool('rooms_join', { room: room.id });
  }
  await ed.post(`/api/rooms/${room.id}/messages`, { text: 'Discuss.' });
  const results = [];
  for (let i = 0; i < 6; i++) results.push(await (i % 2 ? b : a).bot.tool('rooms_post', { room: room.id, text: `point ${i}` }));
  assert.deepEqual(results.map((r) => r.ok), [true, true, true, true, false, false]);
  assert.match(results[4].text, /Paused/);
  await ed.post(`/api/rooms/${room.id}/messages`, { text: 'Go on.' });
  assert.equal((await a.bot.tool('rooms_post', { room: room.id, text: 'continuing' })).ok, true);
});

test('dismiss: the assistant is told the meeting ended and can no longer post', async () => {
  const ed = await newPerson('Ed');
  const room = (await ed.post('/api/rooms', { name: 'Dismiss' })).body.room;
  const grok = await connect(ed, 'grok_bot', 'Grokbot');
  await grok.bot.tool('rooms_hello');
  await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: grok.id });
  const joined = await grok.bot.tool('rooms_join', { room: room.id });
  const waiting = grok.bot.tool('rooms_wait', { room: room.id, after_id: joined.data.last_id, timeout_s: 10 });
  await new Promise((r) => setTimeout(r, 50));
  assert.equal((await ed.post(`/api/rooms/${room.id}/dismiss`, { connection_id: grok.id })).status, 200);
  assert.equal((await waiting).data.ended, true);
  const after = await grok.bot.tool('rooms_wait', { room: room.id, after_id: joined.data.last_id, timeout_s: 1 });
  assert.equal(after.ok, true, 'a wait after dismissal is a clean result, not an error');
  assert.equal(after.data.ended, true);
  assert.equal(after.data.reason, 'dismissed');
  assert.equal((await grok.bot.tool('rooms_post', { room: room.id, text: 'still here?' })).ok, false);
  // Rename, and the link says whose seat it is.
  assert.equal((await ed.post(`/api/connections/${grok.id}/rename`, { label: 'Grokky' })).status, 200);
  const hello = await grok.bot.tool('rooms_hello');
  assert.equal(hello.data.connected_as, 'Grokky');
  assert.match(hello.data.seat, /seats you as "Grokky", Ed's Grok bot/);
  assert.equal((await grok.bot.tool('rooms_join', { room: room.id })).ok, false, 'cannot walk back in without a new summon');
  assert.equal((await agentIn(ed, room.id, grok.id)).state, 'available');
});

test('isolation: one person cannot summon or see into another person\'s assistant or room', async () => {
  const ed = await newPerson('Ed');
  const sam = await newPerson('Sam');
  const edRoom = (await ed.post('/api/rooms', { name: 'Ed only' })).body.room;
  const samRoom = (await sam.post('/api/rooms', { name: 'Sam only' })).body.room;
  const edBot = await connect(ed, 'claude', 'Claude');
  await edBot.bot.tool('rooms_hello');

  assert.equal((await sam.post(`/api/rooms/${samRoom.id}/summon`, { connection_id: edBot.id })).status, 404);
  assert.equal((await sam.post(`/api/connections/${edBot.id}/remove`)).status, 404);
  assert.equal((await ed.post(`/api/rooms/${samRoom.id}/summon`, { connection_id: edBot.id })).status, 404);
  assert.equal((await edBot.bot.tool('rooms_join', { room: samRoom.id })).ok, false);
  // Subscribing to events for a room the owner is not in is refused.
  const secret = 'whsec_' + crypto.randomBytes(32).toString('base64');
  const r = await edBot.bot.rpc('events/subscribe', { name: 'room.invitation', arguments: { room: samRoom.id }, delivery: { mode: 'webhook', url: 'http://127.0.0.1:9/x', secret } });
  assert.equal(r.body.error.code, -32602);
  assert.ok(edRoom.id);
});

test('private links: a removed or replaced link stops working immediately', async () => {
  const ed = await newPerson('Ed');
  const c = await connect(ed, 'other', 'Temp');
  assert.equal((await c.bot.tool('rooms_hello')).ok, true);
  const fresh = (await ed.post(`/api/connections/${c.id}/new-link`)).body;
  assert.equal((await c.bot.rpc('ping')).status, 401);
  const bot2 = assistant(fresh.mcp_url);
  assert.equal((await bot2.rpc('ping')).status, 200);
  await ed.post(`/api/connections/${c.id}/remove`);
  assert.equal((await bot2.rpc('ping')).status, 401);
  assert.equal((await fetch(`${base}/mcp/c/${'x'.repeat(32)}`, { method: 'POST', body: '{}' })).status, 401);
});

test('outbound safety: private addresses and plain http are refused in production mode', async () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.1.1', '169.254.169.254', '172.20.0.1', '::1', 'fd00::1', '::ffff:10.0.0.1']) {
    assert.equal(isPrivateAddress(ip), true, ip);
  }
  for (const ip of ['8.8.8.8', '104.18.0.1', '2606:4700::1']) assert.equal(isPrivateAddress(ip), false, ip);
  await assert.rejects(safePost('http://example.com/x'), (e) => e.reason === 'not_https');
  await assert.rejects(safePost('https://127.0.0.1/x'), (e) => e.reason === 'private_address');
  await assert.rejects(safePost('https://user:pw@example.com/x'), (e) => e.reason === 'bad_url');
});

test('status and duplicate guard: listening, replying, and one answer per message', async () => {
  const ed = await newPerson('Ed');
  const room = (await ed.post('/api/rooms', { name: 'Status' })).body.room;
  const dot = await connect(ed, 'chatgpt_dot', 'Dot');
  await dot.bot.tool('rooms_hello');
  await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: dot.id });
  const joined = await dot.bot.tool('rooms_join', { room: room.id });
  const waiting = dot.bot.tool('rooms_wait', { room: room.id, after_id: joined.data.last_id, timeout_s: 10 });
  await new Promise((r) => setTimeout(r, 50));
  assert.equal((await agentIn(ed, room.id, dot.id)).activity, 'listening');
  const q = await ed.post(`/api/rooms/${room.id}/messages`, { text: 'What is my dog called?' });
  await waiting;
  assert.equal((await agentIn(ed, room.id, dot.id)).activity, 'replying');
  // Two handlers answer the same message at once: only the first is posted.
  const a = await dot.bot.tool('rooms_post', { room: room.id, text: 'Nova.', in_reply_to: q.body.message.id });
  const b = await dot.bot.tool('rooms_post', { room: room.id, text: 'Nova, your mini Aussie.', in_reply_to: q.body.message.id });
  assert.equal(a.data.posted, true);
  assert.equal(b.data.posted, false);
  assert.equal(b.data.duplicate, true);
  const view = (await ed.get(`/api/rooms/${room.id}`)).body;
  assert.equal(view.messages.filter((m) => m.from === 'Dot').length, 1);
  assert.equal(view.my_agents[0].activity, null);
});

test('on-call status, rooms_status, and the ready-made Python client', async () => {
  const { execFile, spawn } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const exec = promisify(execFile);
  const ed = await newPerson('Ed');
  const room = (await ed.post('/api/rooms', { name: 'Client' })).body.room;
  const muse = await connect(ed, 'meta_muse', 'Lil J');
  assert.ok(muse.setup[0].copy.includes('/airoom_client.py'));
  const script = await (await fetch(base + '/airoom_client.py')).text();
  const file = path.join(dataDir, 'airoom_client.py');
  fs.writeFileSync(file, script);
  // Async on purpose: the server under test runs in this same process.
  const run = async (...args) => JSON.parse((await exec('python3', [file, muse.url, 'call', ...args])).stdout);
  assert.equal((await run('rooms_hello')).connected_as, 'Lil J');
  assert.equal((await agentIn(ed, room.id, muse.id)).on_call, false);

  // The listener goes on call, and the site shows it.
  const listener = spawn('python3', [file, muse.url, 'listen']);
  let out = '';
  listener.stdout.on('data', (d) => { out += d; });
  try {
    for (let i = 0; i < 40 && !(await agentIn(ed, room.id, muse.id)).on_call; i++) await new Promise((r) => setTimeout(r, 100));
    assert.equal((await agentIn(ed, room.id, muse.id)).on_call, true);
    const s = await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: muse.id });
    assert.equal(s.body.invitation.via, 'on_call');
    for (let i = 0; i < 40 && !out.includes('inv_'); i++) await new Promise((r) => setTimeout(r, 100));
    const inv = JSON.parse(out.trim().split('\n')[0]);
    assert.equal(inv.room, room.id);
    const joined = await run('rooms_join', JSON.stringify({ room: inv.room, invitation_id: inv.invitation_id }));
    assert.equal(joined.room.id, room.id);
    assert.ok(joined.rules.length > 0, 'join returns the room state');
    const status = await run('rooms_status', JSON.stringify({ room: room.id }));
    assert.equal(status.room.you_are_in, true);
    assert.deepEqual(status.room.ais_here, ['Lil J']);
    assert.deepEqual(status.room.people, ['Ed']);
    // attend mode prints new messages, then a clean ended line on dismissal.
    const attend = spawn('python3', [file, muse.url, 'attend', room.id]);
    let seen = '';
    attend.stdout.on('data', (d) => { seen += d; });
    try {
      await new Promise((r) => setTimeout(r, 700));
      await ed.post(`/api/rooms/${room.id}/messages`, { text: 'Lil J, you there?' });
      for (let i = 0; i < 40 && !seen.includes('you there'); i++) await new Promise((r) => setTimeout(r, 100));
      assert.equal(JSON.parse(seen.trim().split('\n')[0]).text, 'Lil J, you there?');
      await ed.post(`/api/rooms/${room.id}/dismiss`, { connection_id: muse.id });
      for (let i = 0; i < 40 && !seen.includes('"ended"'); i++) await new Promise((r) => setTimeout(r, 100));
      assert.deepEqual(JSON.parse(seen.trim().split('\n').at(-1)), { ended: true, reason: 'dismissed' });
    } finally { attend.kill(); }
  } finally { listener.kill(); }
});

test('quiet rule: default stay is 30 minutes of quiet, a person speaking resets the clock, a warning comes first', async () => {
  const ed = await newPerson('Ed');
  const room = (await ed.post('/api/rooms', { name: 'Quiet' })).body.room;
  const bot = await connect(ed, 'grok_bot', 'Quietbot');
  await bot.bot.tool('rooms_hello');
  await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: bot.id });
  const joined = await bot.bot.tool('rooms_join', { room: room.id });
  assert.match(joined.data.rules, /stay until Ed dismisses you/);
  assert.match(joined.data.rules, /30 minutes/);

  const realNow = Date.now;
  try {
    Date.now = () => realNow() + 20 * 60_000;
    app.core.sweepQuiet();
    assert.notEqual((await agentIn(ed, room.id, bot.id)).state, 'available', 'still in the room at 20 minutes');
    // Two minutes before the end: one notice is posted, once.
    Date.now = () => realNow() + 28.5 * 60_000;
    app.core.sweepQuiet(); app.core.sweepQuiet();
    let view = (await ed.get(`/api/rooms/${room.id}`)).body;
    assert.equal(view.messages.filter((m) => /Quietbot will leave in about \d+ minutes/.test(m.text)).length, 1);
    // A person speaks: the clock restarts and the notice can come again later.
    await ed.post(`/api/rooms/${room.id}/messages`, { text: 'still around?' });
    Date.now = () => realNow() + 50 * 60_000;
    app.core.sweepQuiet();
    assert.notEqual((await agentIn(ed, room.id, bot.id)).state, 'available', '21.5 minutes after a person spoke is not yet 30');
    Date.now = () => realNow() + 60 * 60_000;
    app.core.sweepQuiet();
  } finally { Date.now = realNow; }

  const after = await bot.bot.tool('rooms_wait', { room: room.id, after_id: joined.data.last_id, timeout_s: 1 });
  assert.equal(after.data.ended, true);
  assert.equal(after.data.reason, 'quiet');
  assert.match(after.data.note, /summoned again/);
  const view = (await ed.get(`/api/rooms/${room.id}`)).body;
  assert.ok(view.messages.some((m) => /Quietbot left: the room was quiet for 30 minutes/.test(m.text)));
  assert.equal((await agentIn(ed, room.id, bot.id)).state, 'available');
  assert.equal((await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: bot.id })).status, 200);
});

test('stay choices: 10 minutes, 1 hour; assistant posts count as activity but a wrap-up after the notice does not', async () => {
  const ed = await newPerson('Ed');
  const room = (await ed.post('/api/rooms', { name: 'Stay' })).body.room;
  const bad = await connect(ed, 'grok_bot', 'Badbot');
  await bad.bot.tool('rooms_hello');
  assert.equal((await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: bad.id, stay: '5' })).status, 400);

  const short = await connect(ed, 'grok_bot', 'Shortbot');
  const long = await connect(ed, 'claude', 'Longbot');
  await short.bot.tool('rooms_hello'); await long.bot.tool('rooms_hello');
  await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: short.id, stay: '10' });
  await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: long.id, stay: '60' });
  const js = await short.bot.tool('rooms_join', { room: room.id });
  const jl = await long.bot.tool('rooms_join', { room: room.id });
  assert.match(js.data.rules, /10 minutes/);
  assert.match(jl.data.rules, /60 minutes/);

  const realNow = Date.now;
  try {
    // Longbot works at minute 9, which keeps the room alive for Shortbot too (activity from any participant).
    Date.now = () => realNow() + 9 * 60_000;
    await long.bot.tool('rooms_post', { room: room.id, text: 'Working on the outline.' });
    Date.now = () => realNow() + 15 * 60_000;
    app.core.sweepQuiet();
    assert.notEqual((await agentIn(ed, room.id, short.id)).state, 'available', 'assistant activity restarts the clock');
    // Shortbot's notice appears around minute 17; its own wrap-up post must not extend the stay.
    Date.now = () => realNow() + 17.5 * 60_000;
    app.core.sweepQuiet();
    Date.now = () => realNow() + 18 * 60_000;
    await short.bot.tool('rooms_post', { room: room.id, text: 'Summary: outline drafted, review left.' });
    Date.now = () => realNow() + 19.5 * 60_000;
    app.core.sweepQuiet();
  } finally { Date.now = realNow; }
  assert.equal((await agentIn(ed, room.id, short.id)).state, 'available', 'Shortbot left after 10 idle minutes');
  assert.equal((await agentIn(ed, room.id, long.id)).state, 'in_room', 'Longbot (1 hour) is still here');
});

test('until the task is completed: no idle limit, rooms_complete ends the meeting for task-mode assistants', async () => {
  const ed = await newPerson('Ed');
  const room = (await ed.post('/api/rooms', { name: 'Task' })).body.room;
  const a = await connect(ed, 'claude', 'Taskbot');
  const b = await connect(ed, 'grok_bot', 'Helperbot');
  const c = await connect(ed, 'gemini_spark', 'Timedbot');
  for (const x of [a, b, c]) await x.bot.tool('rooms_hello');
  await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: a.id, stay: 'task' });
  await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: b.id, stay: 'task' });
  await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: c.id, stay: '60' });
  const ja = await a.bot.tool('rooms_join', { room: room.id });
  await b.bot.tool('rooms_join', { room: room.id });
  await c.bot.tool('rooms_join', { room: room.id });
  assert.match(ja.data.rules, /rooms_complete/);

  const realNow = Date.now;
  try {
    Date.now = () => realNow() + 3 * 60 * 60_000; // three silent hours
    app.core.sweepQuiet();
  } finally { Date.now = realNow; }
  assert.equal((await agentIn(ed, room.id, a.id)).state, 'in_room', 'task mode ignores idle time');
  assert.equal((await agentIn(ed, room.id, c.id)).state, 'available', 'the 1-hour assistant was let go by idle time');

  const noSummary = await a.bot.tool('rooms_complete', { room: room.id, summary: '  ' });
  assert.equal(noSummary.ok, false);
  const done = await a.bot.tool('rooms_complete', { room: room.id, summary: 'Plan agreed. Budget still open.' });
  assert.equal(done.data.completed, true);
  assert.equal(done.data.assistants_released, 2);
  const view = (await ed.get(`/api/rooms/${room.id}`)).body;
  assert.ok(view.messages.some((m) => /Task complete\. Plan agreed/.test(m.text)));
  const end = await b.bot.tool('rooms_wait', { room: room.id, after_id: 0, timeout_s: 1 });
  assert.equal(end.data.ended, true);
  assert.equal(end.data.reason, 'complete');
  assert.equal((await agentIn(ed, room.id, a.id)).state, 'available');
});

test('briefing: only the owner\'s own assistants receive it, and an assistant can update it when asked', async () => {
  const ed = await newPerson('Ed');
  const other = await newPerson('Sam');
  const room = (await ed.post('/api/rooms', { name: 'Brief' })).body.room;
  const claude = await connect(ed, 'claude', 'Claude');
  const samBot = await connect(other, 'grok_bot', 'Sambot');

  assert.equal((await claude.bot.tool('rooms_hello')).data.owner_briefing, undefined, 'nothing saved yet, nothing sent');
  assert.equal((await ed.put('/api/briefing', { text: 'Ed works in OR support and likes short answers.' })).status, 200);
  assert.equal((await ed.get('/api/briefing')).body.text, 'Ed works in OR support and likes short answers.');

  const hello = await claude.bot.tool('rooms_hello');
  assert.match(hello.data.owner_briefing, /OR support/);
  assert.match(hello.data.owner_briefing_note, /Do not recite it/);
  await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: claude.id });
  const joined = await claude.bot.tool('rooms_join', { room: room.id });
  assert.match(joined.data.owner_briefing, /short answers/);

  // Someone else's assistant gets nothing of Ed's, and Sam has a briefing of his own.
  assert.equal((await samBot.bot.tool('rooms_hello')).data.owner_briefing, undefined);
  assert.equal((await other.get('/api/briefing')).body.text, '');

  // An assistant can rewrite it, and the site records who did.
  const set = await claude.bot.tool('rooms_set_briefing', { text: 'Ed, OR support. Building AI Room.' });
  assert.equal(set.ok, true);
  const b = (await ed.get('/api/briefing')).body;
  assert.equal(b.text, 'Ed, OR support. Building AI Room.');
  assert.equal(b.updated_by, 'Claude');

  // Too long is refused, and signed-out access is refused.
  assert.equal((await ed.put('/api/briefing', { text: 'x'.repeat(6001) })).status, 400);
  assert.equal((await claude.bot.tool('rooms_set_briefing', { text: 'x'.repeat(6001) })).ok, false);
  assert.equal((await person().get('/api/briefing')).status, 401);
});

test('profile picture: stored for one account, served to signed-in people, bad files refused', async () => {
  const ed = await newPerson('Ed');
  const sam = await newPerson('Sam');
  const room = (await ed.post('/api/rooms', { name: 'Pics' })).body.room;
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==';
  assert.equal((await ed.put('/api/avatar', { image: png })).status, 200);
  const me = (await ed.get('/api/me')).body.user;
  assert.ok(me.avatar_v, 'the signed-in user knows they have a picture');
  assert.ok((await ed.get(`/api/rooms/${room.id}`)).body.members.find((m) => m.name === 'Ed').avatar_v);
  assert.equal((await sam.get('/api/me')).body.user.avatar_v, null, 'other accounts have none');
  const res = await fetch(`${base}/api/avatars/${me.id}`, { headers: { cookie: ed.cookie() } });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/png');
  assert.equal((await fetch(`${base}/api/avatars/${me.id}`)).status, 401, 'signed-out people get nothing');
  assert.equal((await ed.put('/api/avatar', { image: 'data:text/html;base64,PGI+' })).status, 400);
  assert.equal((await ed.put('/api/avatar', { image: '' })).status, 200);
  assert.equal((await ed.get('/api/me')).body.user.avatar_v, null);
});

test('shared files: members can upload and open them, others and signed-out visitors cannot, risky files refused', async () => {
  const ed = await newPerson('Ed');
  const sam = await newPerson('Sam');
  const room = (await ed.post('/api/rooms', { name: 'Files' })).body.room;
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');
  const upload = (who, name, type, data, caption = '', roomId = room.id) => fetch(`${base}/api/rooms/${roomId}/files`, {
    method: 'POST', headers: { 'content-type': type, 'x-file-name': encodeURIComponent(name), 'x-caption': encodeURIComponent(caption), ...(who ? { cookie: who.cookie() } : {}) }, body: data });

  const ok = await upload(ed, 'dot.png', 'image/png', png, 'look at this');
  assert.equal(ok.status, 200);
  const msg = (await ok.json()).message;
  assert.equal(msg.text, 'look at this');
  assert.equal(msg.attachments.length, 1);
  assert.equal(msg.attachments[0].image, true);
  assert.ok((await ed.get(`/api/rooms/${room.id}`)).body.messages.some((m) => m.attachments.length === 1), 'the room history shows the attachment');

  const got = await fetch(`${base}${msg.attachments[0].url}`, { headers: { cookie: ed.cookie() } });
  assert.equal(got.status, 200);
  assert.equal(got.headers.get('content-type'), 'image/png');
  assert.equal(got.headers.get('x-content-type-options'), 'nosniff');
  assert.deepEqual(Buffer.from(await got.arrayBuffer()), png);

  assert.equal((await fetch(`${base}${msg.attachments[0].url}`)).status, 401, 'signed-out people get nothing');
  assert.equal((await fetch(`${base}${msg.attachments[0].url}`, { headers: { cookie: sam.cookie() } })).status, 404, 'non-members get nothing');
  assert.equal((await upload(sam, 'x.png', 'image/png', png)).status, 404, 'non-members cannot upload');
  assert.equal((await upload(null, 'x.png', 'image/png', png)).status, 401);

  const doc = await upload(ed, 'notes.pdf', 'application/pdf', Buffer.from('%PDF-1.4 hi'));
  assert.equal(doc.status, 200);
  const docMsg = (await doc.json()).message;
  assert.equal(docMsg.attachments[0].image, false);
  assert.equal(docMsg.text, 'Shared a file: notes.pdf');
  const docGot = await fetch(`${base}${docMsg.attachments[0].url}`, { headers: { cookie: ed.cookie() } });
  assert.equal(docGot.headers.get('content-type'), 'application/octet-stream', 'documents download instead of running in the browser');
  assert.match(docGot.headers.get('content-disposition'), /^attachment/);

  const fake = await upload(ed, 'sneaky.png', 'text/html', Buffer.from('<script>alert(1)</script>'));
  assert.equal((await fake.json()).message.attachments[0].image, false, 'a page pretending to be a picture is not shown as one');
  assert.equal((await upload(ed, 'page.html', 'text/html', Buffer.from('<b>x</b>'))).status, 415);
  assert.equal((await upload(ed, 'run.exe', 'application/octet-stream', Buffer.from('MZ'))).status, 415);
  assert.equal((await upload(ed, 'empty.txt', 'text/plain', Buffer.alloc(0))).status, 400);
  assert.equal((await upload(ed, 'big.bin', 'application/octet-stream', Buffer.alloc(10 * 1024 * 1024 + 1))).status, 413);
});

test('which Claude joined: the assistant says whether it has account memory, and the room shows it', async () => {
  const ed = await newPerson('Ed');
  const room = (await ed.post('/api/rooms', { name: 'Which' })).body.room;
  const claude = await connect(ed, 'claude', 'Claude');
  await claude.bot.tool('rooms_hello');
  const lines = async () => (await ed.get(`/api/rooms/${room.id}`)).body.messages.filter((m) => m.kind === 'system').map((m) => m.text);

  // A session with account memory says so.
  await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: claude.id });
  await claude.bot.tool('rooms_join', { room: room.id, memory: 'account' });
  let a = await agentIn(ed, room.id, claude.id);
  assert.equal(a.memory, 'account');
  assert.ok((await lines()).some((t) => /Claude joined\. It reports that it has Ed's account memory/.test(t)));

  // A fresh session takes over the same seat: the label flips and the room is told. It is never left as "has memory".
  await claude.bot.tool('rooms_join', { room: room.id, memory: 'none' });
  a = await agentIn(ed, room.id, claude.id);
  assert.equal(a.memory, 'none');
  assert.ok((await lines()).some((t) => /reports no account memory: this is a fresh session, not the Claude that knows Ed/.test(t)));

  // Saying nothing, or something invalid, is shown as not reported; never as memory.
  await ed.post(`/api/rooms/${room.id}/dismiss`, { connection_id: claude.id });
  await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: claude.id });
  await claude.bot.tool('rooms_join', { room: room.id });
  assert.equal((await agentIn(ed, room.id, claude.id)).memory, null);
  assert.ok((await lines()).some((t) => /did not say whether it has Ed's account memory/.test(t)));
  const list = await claude.bot.rpc('tools/list');
  assert.deepEqual(list.body.result.tools.find((t) => t.name === 'rooms_join').inputSchema.properties.memory.enum, ['account', 'none']);
});

test('summon prefers a live on-call session: the fallback doorbell is not rung, even in the gap between two waits', async () => {
  const ed = await newPerson('Ed');
  const room = (await ed.post('/api/rooms', { name: 'Prefer' })).body.room;
  const claude = await connect(ed, 'claude', 'Claude');
  await claude.bot.tool('rooms_hello');
  const bell = await listener();
  try {
    await ed.post(`/api/connections/${claude.id}/doorbell`, { kind: 'claude_task', url: bell.url, token: 'sk-test-token' });

    // 1. The session is parked in rooms_wait_for_summon: Summon wakes it directly.
    const parked = claude.bot.tool('rooms_wait_for_summon', { timeout_s: 10 });
    for (let i = 0; i < 40 && !(await agentIn(ed, room.id, claude.id)).on_call; i++) await new Promise((r) => setTimeout(r, 50));
    const s1 = await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: claude.id });
    assert.equal(s1.body.invitation.via, 'on_call');
    assert.equal((await parked).data.invitation.room, room.id);
    assert.equal(bell.received.length, 0);
    await claude.bot.tool('rooms_join', { room: room.id, memory: 'account' });
    assert.equal((await agentIn(ed, room.id, claude.id)).reached_via, 'on_call');
    await ed.post(`/api/rooms/${room.id}/dismiss`, { connection_id: claude.id });

    // 2. The session's wait just timed out and it has not called again yet. Summon holds the doorbell;
    //    the session comes back, takes the invitation itself, and the doorbell stays silent.
    assert.equal((await claude.bot.tool('rooms_wait_for_summon', { timeout_s: 1 })).data.timed_out, true);
    const pressed = ed.post(`/api/rooms/${room.id}/summon`, { connection_id: claude.id });
    await new Promise((r) => setTimeout(r, 100));
    const back = await claude.bot.tool('rooms_wait_for_summon', { timeout_s: 5 });
    assert.equal(back.data.invitation.room, room.id);
    assert.equal((await pressed).body.invitation.via, 'on_call');
    assert.equal(bell.received.length, 0, 'fallback doorbell not rung while a live session is around');
    await claude.bot.tool('rooms_join', { room: room.id, memory: 'account' });
    await ed.post(`/api/rooms/${room.id}/dismiss`, { connection_id: claude.id });

    // 3. Nobody on call any more: after the short grace, the doorbell is the fallback.
    await new Promise((r) => setTimeout(r, 500));
    const s3 = await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: claude.id });
    assert.equal(s3.body.invitation.via, 'claude_task');
    assert.equal(bell.received.length, 1);
  } finally { await bell.close(); }
});

test('password reset: emailed one-time link, same answer for unknown emails, expires, signs out everywhere', async () => {
  const ed = await newPerson('Reset');
  const email = (await ed.get('/api/me')).body.user.email;
  const other = person();
  const waitMail = async (to) => { for (let i = 0; i < 50 && !sentMail.some((m) => m.to === to); i++) await new Promise((r) => setTimeout(r, 20)); return sentMail.filter((m) => m.to === to); };

  // Unknown and malformed emails get the same answer and no mail.
  const nobody = await other.post('/api/password/forgot', { email: 'nobody-here@example.com' });
  assert.deepEqual([nobody.status, nobody.body], [200, { ok: true }]);
  assert.deepEqual((await other.post('/api/password/forgot', { email: 'not an email' })).body, { ok: true });
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(sentMail.filter((m) => m.to === 'nobody-here@example.com').length, 0);

  // A real account gets one email with a link.
  const asked = await other.post('/api/password/forgot', { email: email.toUpperCase() });
  assert.deepEqual(asked.body, { ok: true });
  const [mail] = await waitMail(email);
  assert.match(mail.subject, /Reset your AI Room password/);
  const token = /\/reset#t=([\w-]+)/.exec(mail.text)[1];

  // Bad tokens and weak passwords are refused and do not burn the real token.
  assert.equal((await other.post('/api/password/reset', { token: 'nope', password: 'brand new pass' })).status, 400);
  assert.equal((await other.post('/api/password/reset', { token, password: 'short' })).status, 400);

  // The real token works once. Old sessions die; the old password stops working; the new one works.
  assert.equal((await ed.get('/api/me')).body.user.email, email);
  const done = await other.post('/api/password/reset', { token, password: 'brand new pass' });
  assert.deepEqual([done.status, done.body], [200, { ok: true }]);
  assert.equal((await ed.get('/api/me')).body.user, null, 'existing sessions are signed out');
  assert.equal((await other.post('/api/login', { email, password: 'correct horse' })).status, 401);
  assert.equal((await other.post('/api/login', { email, password: 'brand new pass' })).status, 200);
  assert.equal((await other.post('/api/password/reset', { token, password: 'another pass 1' })).status, 400, 'a link works only once');
});

test('password reset: links expire, a new request replaces nothing it should not, and requests are rate limited', async () => {
  const ed = await newPerson('Expiry');
  const email = (await ed.get('/api/me')).body.user.email;
  const anon = person();
  const mailsFor = () => sentMail.filter((m) => m.to === email);
  const settle = () => new Promise((r) => setTimeout(r, 60));

  await anon.post('/api/password/forgot', { email }); await settle();
  const token = /#t=([\w-]+)/.exec(mailsFor()[0].text)[1];
  const realNow = Date.now;
  try {
    Date.now = () => realNow() + 61 * 60_000;
    assert.equal((await anon.post('/api/password/reset', { token, password: 'brand new pass' })).status, 400, 'expired after an hour');
  } finally { Date.now = realNow; }

  // Three requests per hour per account; the fourth sends nothing.
  await anon.post('/api/password/forgot', { email }); await anon.post('/api/password/forgot', { email }); await settle();
  assert.equal(mailsFor().length, 3);
  await anon.post('/api/password/forgot', { email }); await settle();
  assert.equal(mailsFor().length, 3, 'rate limited');
  // The signed-in session of the owner is untouched by merely asking.
  assert.equal((await ed.get('/api/me')).body.user.email, email);
});

test('call log: every assistant call is recorded with its outcome; owners see only their own; assistants can read their own', async () => {
  const ed = await newPerson('Logger');
  const other = await newPerson('Nosy');
  const room = (await ed.post('/api/rooms', { name: 'Log' })).body.room;
  const bot = await connect(ed, 'grok_bot', 'Logbot');
  const stranger = await connect(other, 'grok_bot', 'Strangerbot');
  await bot.bot.tool('rooms_hello');
  await stranger.bot.tool('rooms_hello');
  await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: bot.id });
  await bot.bot.tool('rooms_join', { room: room.id });
  assert.equal((await bot.bot.tool('rooms_post', { room: room.id, text: 'secret-body-text', client_msg_id: 'l1' })).ok, true);
  assert.equal((await bot.bot.tool('rooms_post', { room: 'r_nope', text: 'x' })).ok, false); // answered with a message: tool_error

  await new Promise((r) => setTimeout(r, 100)); // replies are marked delivered when the connection closes
  const log = (await ed.get('/api/diagnostics?minutes=10')).body;
  const mine = log.calls.filter((c) => c.assistant === 'Logbot');
  assert.deepEqual(mine.map((c) => [c.tool, c.outcome]).reverse(),
    [['rooms_hello', 'ok'], ['rooms_join', 'ok'], ['rooms_post', 'ok'], ['rooms_post', 'tool_error']]);
  assert.ok(mine.every((c) => c.reply_delivered === true && typeof c.ms === 'number'));
  assert.match(mine[0].error, /not in that room|You are not/i);
  assert.equal(log.summary.Logbot.calls, 4);
  assert.equal(log.summary.Logbot.tool_error, 1);
  assert.ok(!log.calls.some((c) => c.assistant === 'Strangerbot'), "another person's assistants are not shown");
  assert.ok(!JSON.stringify(log).includes('secret-body-text'), 'no message text in the log');
  assert.equal((await ed.get('/api/diagnostics?minutes=10&assistant=Strangerbot')).body.calls.length, 0);
  assert.equal((await person().get('/api/diagnostics')).status, 401);

  const own = await bot.bot.tool('rooms_call_log', { minutes: 5 });
  assert.equal(own.data.assistant, 'Logbot');
  assert.ok(own.data.calls.some((c) => c.tool === 'rooms_post' && c.outcome === 'ok'));
  assert.ok(!own.data.calls.some((c) => c.assistant === 'Strangerbot'));
});

// ---- summon hardening: merge duplicates, timings, greeting, silent wake-ups ----
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const timings = (invId) => logLines.map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter((l) => l && l.invitation === invId);

test('duplicate summons: two Summons a moment apart are one invitation and ring the doorbell once', async () => {
  const ed = await newPerson('Ed');
  const room = (await ed.post('/api/rooms', { name: 'Dupes' })).body.room;
  const claude = await connect(ed, 'claude', 'Claude');
  await claude.bot.tool('rooms_hello');
  const bell = await listener(() => ({ status: 200, body: { session: 'x' } }));
  try {
    await ed.post(`/api/connections/${claude.id}/doorbell`, { kind: 'claude_task', url: bell.url, token: 'sk-test-token' });
    // Different request ids (so the old same-id guard does not apply), sent at the same moment and 61 ms apart.
    const [a, b] = await Promise.all([
      ed.post(`/api/rooms/${room.id}/summon`, { connection_id: claude.id, request_id: 'dupA' }),
      sleep(61).then(() => ed.post(`/api/rooms/${room.id}/summon`, { connection_id: claude.id, request_id: 'dupB' })),
    ]);
    assert.equal(a.status, 200); assert.equal(b.status, 200);
    assert.equal(a.body.invitation.id, b.body.invitation.id, 'one invitation');
    assert.equal(bell.received.length, 1, 'rung once');
    assert.ok(a.body.merged || b.body.merged, 'one of them was reported as merged');
    // A later, separate Summon (after the first is over) is a new one.
    await ed.post(`/api/rooms/${room.id}/dismiss`, { connection_id: claude.id });
    const c = await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: claude.id, request_id: 'dupC' });
    assert.notEqual(c.body.invitation.id, a.body.invitation.id);
    assert.equal(bell.received.length, 2);
  } finally { bell.close(); }
});

test('summon timings: event, ring, worker start, join and first reply are recorded, logged and readable; no token leaks', async () => {
  const ed = await newPerson('Ed');
  const room = (await ed.post('/api/rooms', { name: 'Timings' })).body.room;
  const claude = await connect(ed, 'claude', 'Claude');
  await claude.bot.tool('rooms_hello');
  const bell = await listener(() => ({ status: 200, body: { id: 'run_abc123' } }));
  try {
    await ed.post(`/api/connections/${claude.id}/doorbell`, { kind: 'claude_task', url: bell.url, token: 'sk-test-token' });
    const s = await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: claude.id });
    const inv = s.body.invitation.id;
    await sleep(30);
    const joined = await claude.bot.tool('rooms_join', { room: room.id, invitation_id: inv, memory: 'account' });
    await sleep(30);
    assert.equal((await claude.bot.tool('rooms_post', { room: room.id, text: "I'm here, Ed." })).data.posted, true);

    const names = timings(inv).map((l) => l.summon_timing);
    assert.deepEqual(names.filter((n) => ['event', 'ring_done', 'worker_start', 'join_done', 'reply_posted'].includes(n)).sort(),
      ['event', 'join_done', 'reply_posted', 'ring_done', 'worker_start']);
    const t = (await ed.get('/api/diagnostics?minutes=5')).body.summons.find((x) => x.at && x.status === 'joined' && x.assistant === 'Claude');
    assert.ok(t, 'summon shows up in diagnostics');
    for (const k of ['ms_to_ring_done', 'ms_to_worker_start', 'ms_to_join', 'ms_to_first_reply', 'ms_join_to_first_reply']) assert.equal(typeof t[k], 'number', k);
    assert.ok(t.ms_to_join >= 30 && t.ms_to_first_reply >= t.ms_to_join);
    assert.ok(t.ring_response.includes('http_200') && t.ring_response.includes('run_abc123'), 'what the wake-up answered is kept');
    assert.ok(!JSON.stringify([t, logLines]).includes('sk-test-token'), 'the token is never logged or shown');

    // Every assistant is told the same thing to do first, and it names the last message it has already seen.
    assert.match(joined.data.do_now, /rooms_post/);
    assert.ok(joined.data.do_now.includes("Hello, Ed. I'm here."));
    assert.match(joined.data.do_now, /whether you have his own memory/);
    assert.ok(joined.data.do_now.includes(`after_id ${joined.data.last_id}`));
  } finally { bell.close(); }
});

test('a ping in the gap between joining and listening is caught once and answered once', async () => {
  const ed = await newPerson('Ed');
  const room = (await ed.post('/api/rooms', { name: 'Gap' })).body.room;
  const muse = await connect(ed, 'other', 'Muse');
  await muse.bot.tool('rooms_hello');
  const s = await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: muse.id });
  const j = await muse.bot.tool('rooms_join', { room: room.id, invitation_id: s.body.invitation.id });
  // Ed speaks before Muse has started listening.
  await ed.post(`/api/rooms/${room.id}/messages`, { text: 'ping in the gap' });
  const w = await muse.bot.tool('rooms_wait', { room: room.id, after_id: j.data.last_id, timeout_s: 2 });
  assert.deepEqual(w.data.messages.map((m) => m.text), ['ping in the gap']);
  const p1 = await muse.bot.tool('rooms_post', { room: room.id, text: 'caught it', in_reply_to: w.data.messages[0].id });
  const p2 = await muse.bot.tool('rooms_post', { room: room.id, text: 'caught it again', in_reply_to: w.data.messages[0].id });
  assert.equal(p1.data.posted, true);
  assert.equal(p2.data.duplicate, true, 'a second answer to the same message is refused');
});

test('a silent summon gets exactly one second wake-up with the same invitation, then a plain notice; never a third', async () => {
  const ed = await newPerson('Ed');
  const room = (await ed.post('/api/rooms', { name: 'Silent' })).body.room;
  const claude = await connect(ed, 'claude', 'Claude');
  await claude.bot.tool('rooms_hello');
  const bell = await listener();
  const keep = app.cfg.contactWarnMs;
  app.cfg.contactWarnMs = 100;
  try {
    await ed.post(`/api/connections/${claude.id}/doorbell`, { kind: 'claude_task', url: bell.url, token: 'sk-test-token' });
    const s = await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: claude.id });
    const inv = s.body.invitation.id;
    assert.equal(s.body.invitation.status, 'delivered');
    assert.equal(bell.received.length, 1);

    // Before the mark: nothing happens.
    await app.core.checkSilentSummons();
    assert.equal(bell.received.length, 1);

    await sleep(160);
    await app.core.checkSilentSummons();
    assert.equal(bell.received.length, 2, 'woken a second time');
    assert.ok(bell.received.every((r) => r.json.text.includes(inv)), 'both wake-ups carry the same invitation');
    let view = (await ed.get(`/api/rooms/${room.id}`)).body;
    assert.equal(view.messages.filter((m) => m.kind === 'system' && /summoned Claude/.test(m.text)).length, 1, 'no second summon is created');
    assert.ok(view.messages.some((m) => m.kind === 'system' && /Trying once more with the same invitation/.test(m.text)));
    const card = view.my_agents.find((a) => a.id === claude.id);
    assert.equal(card.invitation.id, inv);
    assert.equal(card.invitation.retried, true);
    assert.equal(card.invitation.called_in, false);

    // Still nothing: a plain notice, and no third wake-up however often the check runs.
    await sleep(160);
    await app.core.checkSilentSummons();
    await sleep(160);
    await app.core.checkSilentSummons();
    app.core.sweepQuiet();
    await app.core.checkSilentSummons();
    assert.equal(bell.received.length, 2, 'never a third wake-up');
    view = (await ed.get(`/api/rooms/${room.id}`)).body;
    assert.equal(view.messages.filter((m) => m.kind === 'system' && /woken twice/.test(m.text)).length, 1);
    assert.equal(view.my_agents.find((a) => a.id === claude.id).invitation.detail, 'no_contact');
    const t = (await ed.get('/api/diagnostics?minutes=5')).body.summons.find((x) => x.status === 'delivered' && x.detail === 'no_contact');
    assert.equal(typeof t.ms_to_second_wake, 'number');
    assert.match(t.second_wake, /^claude_task http_200/);
    assert.ok(timings(inv).some((l) => l.summon_timing === 'retry'));

    // The same invitation still works when the assistant finally arrives.
    assert.equal((await claude.bot.tool('rooms_join', { room: room.id, invitation_id: inv })).ok, true);
  } finally { app.cfg.contactWarnMs = keep; bell.close(); }
});

test('second wake-up: skipped when a session is already there, so a duplicate session is never started', async () => {
  const ed = await newPerson('Ed');
  const claude = await connect(ed, 'claude', 'Claude');
  await claude.bot.tool('rooms_hello');
  const bell = await listener();
  const keep = app.cfg.contactWarnMs;
  app.cfg.contactWarnMs = 100;
  try {
    await ed.post(`/api/connections/${claude.id}/doorbell`, { kind: 'claude_task', url: bell.url, token: 'sk-test-token' });

    // 1) The assistant called in after the summon (it is alive, just not joined yet): no second wake-up, no notice.
    const r1 = (await ed.post('/api/rooms', { name: 'Called in' })).body.room;
    const s1 = await ed.post(`/api/rooms/${r1.id}/summon`, { connection_id: claude.id });
    await claude.bot.tool('rooms_pending_invitations');
    await sleep(160);
    await app.core.checkSilentSummons();
    assert.equal(bell.received.length, 1);
    assert.equal((await agentIn(ed, r1.id, claude.id)).invitation.called_in, true);
    assert.ok(!(await ed.get(`/api/rooms/${r1.id}`)).body.messages.some((m) => /Trying once more|has not called in/.test(m.text)));
    await claude.bot.tool('rooms_join', { room: r1.id, invitation_id: s1.body.invitation.id });

    // 2) A session connected after the summon (the protocol hello only) but never called a tool: it exists, so it is
    //    not woken again; the room says so instead.
    const r2 = (await ed.post('/api/rooms', { name: 'Connected only' })).body.room;
    await ed.post(`/api/rooms/${r2.id}/summon`, { connection_id: claude.id });
    assert.equal(bell.received.length, 2);
    await sleep(15);
    await claude.bot.rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude-ai', version: '0.1' } });
    await sleep(160);
    await app.core.checkSilentSummons();
    assert.equal(bell.received.length, 2, 'not woken again');
    const v2 = (await ed.get(`/api/rooms/${r2.id}`)).body;
    assert.ok(v2.messages.some((m) => m.kind === 'system' && /connected after the summon but has not called in or joined/.test(m.text)));
    assert.equal(v2.my_agents.find((a) => a.id === claude.id).invitation.retried, false);
    await sleep(160);
    await app.core.checkSilentSummons();
    assert.equal(bell.received.length, 2);

    // 3) A first wake-up that failed is tried once more too, and can succeed the second time.
    let fail = true;
    const flaky = await listener(() => (fail ? { status: 503 } : { status: 200, body: {} }));
    try {
      const other = await connect(ed, 'other', 'Helper');
      await other.bot.tool('rooms_hello');
      await ed.post(`/api/connections/${other.id}/doorbell`, { kind: 'webhook', url: flaky.url });
      const r3 = (await ed.post('/api/rooms', { name: 'Flaky' })).body.room;
      const s3 = await ed.post(`/api/rooms/${r3.id}/summon`, { connection_id: other.id });
      assert.equal(s3.body.invitation.status, 'pending');
      fail = false;
      await sleep(160);
      await app.core.checkSilentSummons();
      assert.equal(flaky.received.length, 2);
      assert.equal(flaky.received[1].json.invitation_id, s3.body.invitation.id);
      const inv3 = (await agentIn(ed, r3.id, other.id)).invitation;
      assert.equal(inv3.status, 'delivered');
      assert.equal(inv3.via, 'webhook');
    } finally { flaky.close(); }
  } finally { app.cfg.contactWarnMs = keep; bell.close(); }
});

// ---- readiness, the join cursor, dropped connections, the handshake ----
// One raw tool call that can be cut off from the assistant's side, the way a client timeout or a lost network does.
function droppable(url, name, args) {
  const ac = new AbortController();
  const done = fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, signal: ac.signal,
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }).then((r) => r.json()).catch(() => null);
  return { drop: () => ac.abort(), done };
}
const until = async (fn, ms = 3000) => { for (let i = 0; i < ms / 25; i++) { if (await fn()) return true; await sleep(25); } return false; };

test('readiness: joined, listening, first reply, last-listen time and the on-call light, per assistant', async () => {
  const ed = await newPerson('Ed');
  const room = (await ed.post('/api/rooms', { name: 'Readiness' })).body.room;
  const dot = await connect(ed, 'chatgpt_dot', 'Dot');
  await dot.bot.tool('rooms_hello');
  assert.equal((await agentIn(ed, room.id, dot.id)).on_call, false);

  // On-call light: on while a wait for Summon is open.
  const parked = dot.bot.tool('rooms_wait_for_summon', { timeout_s: 5 });
  assert.ok(await until(async () => (await agentIn(ed, room.id, dot.id)).on_call));
  const s = await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: dot.id });
  assert.equal(s.body.invitation.via, 'on_call');
  const inv = (await parked).data.invitation;

  // Summoned, not joined: the card says whether anything has called in yet.
  let a = await agentIn(ed, room.id, dot.id);
  assert.equal(a.state, 'summoned');
  assert.equal(a.invitation.called_in, true);
  assert.ok(a.invitation.summoned_at);

  const j = await dot.bot.tool('rooms_join', { room: inv.room, invitation_id: inv.invitation_id });
  a = await agentIn(ed, room.id, dot.id);
  assert.deepEqual({ joined: a.readiness.joined, listening: a.readiness.listening, first_reply: a.readiness.first_reply, last: a.readiness.last_listen_at },
    { joined: true, listening: false, first_reply: false, last: null });
  assert.ok(a.readiness.joined_at);

  // Listening: true only while a wait is open, and the last-listen time is kept afterwards.
  const waiting = dot.bot.tool('rooms_wait', { room: room.id, after_id: j.data.last_id, timeout_s: 5 });
  assert.ok(await until(async () => (await agentIn(ed, room.id, dot.id)).readiness.listening));
  a = await agentIn(ed, room.id, dot.id);
  assert.ok(a.readiness.last_listen_at, 'listening now counts as the last-listen time');
  await ed.post(`/api/rooms/${room.id}/messages`, { text: 'Dot, are you there?' });
  const got = await waiting;
  a = await agentIn(ed, room.id, dot.id);
  assert.equal(a.readiness.listening, false);
  assert.ok(Date.now() - new Date(a.readiness.last_listen_at).getTime() < 3000);
  assert.equal(a.readiness.first_reply, false);

  // First reply.
  await dot.bot.tool('rooms_post', { room: room.id, text: "I'm here, Ed.", in_reply_to: got.data.messages[0].id });
  a = await agentIn(ed, room.id, dot.id);
  assert.equal(a.readiness.first_reply, true);
  assert.ok(a.readiness.first_reply_at);

  // Another member sees the same readiness for Dot, but not Ed's on-call state.
  const link = (await ed.post(`/api/rooms/${room.id}/invite-link`)).body.url;
  const sam = await newPerson('Sam');
  await sam.post('/api/join', { code: link.split('/').pop() });
  const seen = (await sam.get(`/api/rooms/${room.id}`)).body.other_agents.find((o) => o.id === dot.id);
  assert.equal(seen.readiness.joined, true);
  assert.equal(seen.readiness.first_reply, true);
  assert.ok(!('on_call' in seen));
});

test('a dropped connection is not shown as listening or on call, and nothing said meanwhile is lost', async () => {
  const ed = await newPerson('Ed');
  const room = (await ed.post('/api/rooms', { name: 'Dropped' })).body.room;
  const muse = await connect(ed, 'other', 'Muse');
  await muse.bot.tool('rooms_hello');

  // On call, then the connection drops: the light goes off, and Summon does not count on that session.
  const call = droppable(muse.url, 'rooms_wait_for_summon', { timeout_s: 50 });
  assert.ok(await until(async () => (await agentIn(ed, room.id, muse.id)).on_call));
  call.drop(); await call.done;
  assert.ok(await until(async () => !(await agentIn(ed, room.id, muse.id)).on_call), 'on-call light goes off without waiting for the 50 second timeout');
  const s = await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: muse.id });
  assert.notEqual(s.body.invitation.via, 'on_call');
  assert.equal(s.body.invitation.called_in, false, 'a call that was cut off is not proof of a live session');

  const j = await muse.bot.tool('rooms_join', { room: room.id, invitation_id: s.body.invitation.id });
  const w = droppable(muse.url, 'rooms_wait', { room: room.id, after_id: j.data.last_id, timeout_s: 50 });
  assert.ok(await until(async () => (await agentIn(ed, room.id, muse.id)).readiness.listening));
  w.drop(); await w.done;
  assert.ok(await until(async () => !(await agentIn(ed, room.id, muse.id)).readiness.listening), 'no longer shown as listening');

  // Said while nobody was listening: it is still waiting, and it is handed over once.
  await ed.post(`/api/rooms/${room.id}/messages`, { text: 'said into the gap' });
  const first = await muse.bot.tool('rooms_wait', { room: room.id, timeout_s: 1 });
  assert.deepEqual(first.data.messages.map((m) => m.text), ['said into the gap']);
  assert.ok(!first.data.messages[0].redelivered);
  const again = await muse.bot.tool('rooms_wait', { room: room.id, timeout_s: 1 });
  assert.deepEqual(again.data.messages, []);
});

test('join cursor: the room keeps each assistant\'s place, so a message in the gap is delivered once and answered once', async () => {
  const ed = await newPerson('Ed');
  const room = (await ed.post('/api/rooms', { name: 'Cursor' })).body.room;
  await ed.post(`/api/rooms/${room.id}/messages`, { text: 'old history, before the summon' });
  const bot = await connect(ed, 'other', 'Grok bot');
  await bot.bot.tool('rooms_hello');
  const s = await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: bot.id });
  const j = await bot.bot.tool('rooms_join', { room: room.id, invitation_id: s.body.invitation.id });
  assert.match(j.data.do_now, /leave it out/);

  // 1) No after_id at all: only what was said after the join, not the history again.
  await ed.post(`/api/rooms/${room.id}/messages`, { text: 'gap one' });
  const w1 = await bot.bot.tool('rooms_wait', { room: room.id, timeout_s: 1 });
  assert.deepEqual(w1.data.messages.map((m) => m.text), ['gap one']);

  // 2) An after_id that is AHEAD of what was handed over (taken from rooms_status, as an older client did): nothing is skipped.
  await ed.post(`/api/rooms/${room.id}/messages`, { text: 'gap two' });
  const ahead = (await bot.bot.tool('rooms_status', { room: room.id })).data.room.last_id;
  const w2 = await bot.bot.tool('rooms_wait', { room: room.id, after_id: ahead, timeout_s: 1 });
  assert.deepEqual(w2.data.messages.map((m) => m.text), ['gap two']);
  const gapTwo = w2.data.messages[0].id;

  // 3) Its own post id used as after_id: a message that arrived just before that post is not skipped either.
  await ed.post(`/api/rooms/${room.id}/messages`, { text: 'arrived while it was thinking' });
  const post = await bot.bot.tool('rooms_post', { room: room.id, text: 'answer to gap two', in_reply_to: gapTwo });
  const w3 = await bot.bot.tool('rooms_wait', { room: room.id, after_id: post.data.id, timeout_s: 1 });
  assert.deepEqual(w3.data.messages.map((m) => m.text), ['arrived while it was thinking']);

  // 4) Delivered once: nothing comes back a second time on its own.
  const w4 = await bot.bot.tool('rooms_wait', { room: room.id, timeout_s: 1 });
  assert.deepEqual(w4.data.messages, []);
  assert.equal(w4.data.timed_out, true);

  // 5) Asking again for something already handed over is allowed (the assistant may not have received it), but it is
  //    marked, with whether it was already answered, and a second answer to it is refused.
  const w5 = await bot.bot.tool('rooms_wait', { room: room.id, after_id: gapTwo - 1, timeout_s: 1 });
  const again = w5.data.messages.find((m) => m.id === gapTwo);
  assert.equal(again.redelivered, true);
  assert.equal(again.you_already_answered, true);
  assert.match(w5.data.note, /already handed to you once/);
  const dup = await bot.bot.tool('rooms_post', { room: room.id, text: 'answer to gap two, again', in_reply_to: gapTwo });
  assert.equal(dup.data.duplicate, true);
  assert.equal(dup.data.posted, false);
  const answers = (await ed.get(`/api/rooms/${room.id}`)).body.messages.filter((m) => m.kind === 'agent' && /gap two/.test(m.text));
  assert.equal(answers.length, 1, 'answered exactly once');

  // rooms_read follows the same cursor.
  await ed.post(`/api/rooms/${room.id}/messages`, { text: 'for read' });
  assert.deepEqual((await bot.bot.tool('rooms_read', { room: room.id })).data.messages.map((m) => m.text), ['for read']);
  assert.deepEqual((await bot.bot.tool('rooms_read', { room: room.id })).data.messages, []);
});

test('the ready-made Python client keeps the join cursor: a message sent before it starts listening is printed', async () => {
  const { spawn } = await import('node:child_process');
  const ed = await newPerson('Ed');
  const room = (await ed.post('/api/rooms', { name: 'Client gap' })).body.room;
  const muse = await connect(ed, 'meta_muse', 'Muse');
  await muse.bot.tool('rooms_hello');
  const s = await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: muse.id });
  await muse.bot.tool('rooms_join', { room: room.id, invitation_id: s.body.invitation.id });
  await ed.post(`/api/rooms/${room.id}/messages`, { text: 'ping before the listener started' });
  const file = path.join(dataDir, 'airoom_client_gap.py');
  fs.writeFileSync(file, await (await fetch(base + '/airoom_client.py')).text());
  const attend = spawn('python3', [file, muse.url, 'attend', room.id]);
  let seen = '';
  attend.stdout.on('data', (d) => { seen += d; });
  try {
    assert.ok(await until(() => seen.includes('ping before'), 6000), 'the gap message is printed');
    assert.equal(JSON.parse(seen.trim().split('\n')[0]).text, 'ping before the listener started');
    // The client introduced itself.
    const d = (await ed.get('/api/diagnostics?minutes=5&assistant=Muse')).body.assistants[0];
    assert.match(d.client, /^airoom-client 1\.1/);
    assert.ok(d.capabilities.includes('ai-room:server_cursor'));
  } finally { attend.kill(); }
});

test('handshake: client name, protocol, capabilities and tool-list version are recorded, logged and shown; never a guess', async () => {
  const ed = await newPerson('Ed');
  const room = (await ed.post('/api/rooms', { name: 'Handshake' })).body.room;
  const claude = await connect(ed, 'claude', 'Claude');
  const diag = async () => (await ed.get('/api/diagnostics?minutes=5&assistant=Claude')).body;

  // Nothing known yet: unknown, not "outdated" and not "current".
  await claude.bot.tool('rooms_hello');
  let d = await diag();
  assert.match(d.server.tool_schema, /^tv_[0-9a-f]{8}$/);
  assert.ok(d.server.features.includes('server_cursor'));
  assert.equal(d.assistants[0].status, 'unknown');
  assert.equal((await agentIn(ed, room.id, claude.id)).connector.status, 'unknown');

  // The protocol hello: who the client is and what it declares; the server answers with its own version and features.
  const init = await claude.bot.rpc('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 'claude-ai', version: '0.1.0' },
    capabilities: { roots: {}, experimental: { 'ai-room': { features: ['server_cursor'] } } } });
  assert.equal(init.body.result.capabilities.experimental['ai-room'].tool_schema, d.server.tool_schema);
  assert.equal(init.body.result.serverInfo.version, d.server.version);
  d = await diag();
  assert.equal(d.assistants[0].client, 'claude-ai 0.1.0');
  assert.equal(d.assistants[0].protocol, '2025-06-18');
  assert.deepEqual(d.assistants[0].capabilities, ['roots', 'ai-room:server_cursor']);

  // Fetching the tool list records which version the connector was served.
  const tools = (await claude.bot.rpc('tools/list')).body.result.tools;
  const field = tools.find((t) => t.name === 'rooms_join').inputSchema.properties.tools_version;
  assert.deepEqual(field.enum, [d.server.tool_schema], 'the tool list itself carries the value to send back');
  d = await diag();
  assert.equal(d.assistants[0].status, 'current');
  assert.equal(d.assistants[0].basis, 'listed');
  assert.equal(d.assistants[0].tool_schema.listed, d.server.tool_schema);

  // A session working from an old cached list says so by the value it sends: outdated, with a hint for both sides.
  const hello = await claude.bot.tool('rooms_hello', { tools_version: 'tv_0ld0ld00' });
  assert.equal(hello.data.server.your_tools.status, 'outdated');
  assert.match(hello.data.server.your_tools.note, /refresh \(reconnect\) the AI Room connector/);
  d = await diag();
  assert.equal(d.assistants[0].status, 'outdated');
  assert.equal(d.assistants[0].basis, 'reported');
  assert.equal(d.assistants[0].tool_schema.reported, 'tv_0ld0ld00');
  assert.equal((await agentIn(ed, room.id, claude.id)).connector.status, 'outdated');

  // After a refresh the connector fetches the list again and reports today's value.
  await claude.bot.rpc('tools/list');
  assert.equal((await diag()).assistants[0].status, 'current');
  const s = await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: claude.id });
  await claude.bot.tool('rooms_join', { room: room.id, invitation_id: s.body.invitation.id, tools_version: d.server.tool_schema });
  d = await diag();
  assert.equal(d.assistants[0].status, 'current');
  assert.equal(d.assistants[0].basis, 'reported');

  // All of it is in the host log, with the tool-list version on every line.
  const shakes = logLines.map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter((l) => l && l.handshake && l.assistant === 'Claude');
  assert.ok(shakes.some((l) => l.handshake === 'initialize' && l.client === 'claude-ai 0.1.0'));
  assert.ok(shakes.some((l) => l.handshake === 'tools_list' && l.tool_schema_served === d.server.tool_schema));
  assert.ok(shakes.some((l) => l.handshake === 'tools_version' && l.tool_schema_reported === 'tv_0ld0ld00'));
  assert.ok(shakes.every((l) => l.tool_schema_current === d.server.tool_schema));

  // Another person's diagnostics never include Ed's assistants.
  const sam = await newPerson('Sam');
  assert.deepEqual((await sam.get('/api/diagnostics')).body.assistants, []);
});

// ---- memory badge ----
test('memory badge: yes / no / unknown, always the assistant\'s own claim, by session type; silence is never shown as no', async () => {
  const ed = await newPerson('Ed');
  const room = (await ed.post('/api/rooms', { name: 'Badge' })).body.room;
  const lines = async () => (await ed.get(`/api/rooms/${room.id}`)).body.messages.filter((m) => m.kind === 'system').map((m) => m.text);
  const seat = async (provider, label, joinArgs, before) => {
    const a = await connect(ed, provider, label);
    await a.bot.tool('rooms_hello');
    if (before) await before(a);
    const s = await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: a.id });
    await a.bot.tool('rooms_join', { room: room.id, invitation_id: s.body.invitation.id, ...joinArgs });
    return { ...a, badge: async () => (await agentIn(ed, room.id, a.id)).memory_badge };
  };
  const current = (await ed.get('/api/diagnostics')).body.server.tool_schema;

  // Personal account session with memory: yes, and it is marked as the assistant's claim.
  const claude = await seat('claude', 'Claude', { memory: 'account', session_type: 'personal_account' });
  assert.deepEqual(await claude.badge(), { value: 'yes', session_type: 'personal_account', source: 'assistant_claim' });
  assert.ok((await lines()).some((t) => /Claude joined\. It reports that it has Ed's account memory\. Session type, in its own words: personal account session\./.test(t)));

  // API session without memory: no.
  const api = await seat('claude', 'Relay Claude', { memory: 'none', session_type: 'api_session' });
  assert.deepEqual(await api.badge(), { value: 'no', session_type: 'api_session', source: 'assistant_claim' });

  // Static briefing: no. The briefing never counts as memory, even if the session also sent "account".
  const brief = await seat('other', 'Briefed', { session_type: 'static_briefing' });
  assert.deepEqual(await brief.badge(), { value: 'no', session_type: 'static_briefing', source: 'assistant_claim' });
  const confused = await seat('other', 'Confused', { memory: 'account', session_type: 'static_briefing' });
  assert.equal((await confused.badge()).value, 'no');
  assert.ok((await lines()).some((t) => /Confused joined\. It reports no account memory: it knows Ed only from the About me briefing/.test(t)));

  // The older two-value claim still works on its own.
  const old = await seat('other', 'Older', { memory: 'none' });
  assert.deepEqual(await old.badge(), { value: 'no', session_type: null, source: 'assistant_claim' });

  // Said nothing, and nothing is known about its connector: unknown (never "no"), with the refresh hint for the owner.
  const silent = await seat('grok_bot', 'Grok bot', {});
  assert.deepEqual(await silent.badge(), { value: 'unknown', session_type: null, source: null, reason: 'connector_not_verified', hint: 'refresh_connector' });

  // Said nothing from a connector that is known to be out of date: unknown, the reason says so, the room line says so.
  const stale = await seat('chatgpt_dot', 'Dot', { tools_version: 'tv_0ld0ld00' });
  assert.deepEqual(await stale.badge(), { value: 'unknown', session_type: null, source: null, reason: 'connector_outdated', hint: 'refresh_connector' });
  assert.ok((await lines()).some((t) => /Dot joined\. It did not say whether it has Ed's account memory\. Its connector is out of date/.test(t)));

  // Said nothing although its tool list is today's: unknown, plainly "did not say", no refresh hint.
  const quiet = await seat('meta_muse', 'Muse', { tools_version: current });
  assert.deepEqual(await quiet.badge(), { value: 'unknown', session_type: null, source: null, reason: 'not_said' });

  // A session type on its own does not decide memory (an API-started session can be a personal one): still unknown.
  const typed = await seat('other', 'Typed', { session_type: 'api_session', tools_version: current });
  assert.deepEqual(await typed.badge(), { value: 'unknown', session_type: 'api_session', source: null, reason: 'not_said' });

  // Anything that is not one of the offered words is ignored, not guessed at.
  const junk = await seat('other', 'Junk', { memory: 'yes please', session_type: 'mainframe', tools_version: current });
  assert.deepEqual(await junk.badge(), { value: 'unknown', session_type: null, source: null, reason: 'not_said' });

  // A second session takes over a seat with a different claim: the badge follows and the room is told again.
  await claude.bot.tool('rooms_join', { room: room.id, memory: 'none', session_type: 'api_session' });
  assert.equal((await claude.badge()).value, 'no');
  assert.ok((await lines()).some((t) => /Claude joined\. It reports no account memory: this is a fresh session.*API session/.test(t)));

  // Other members see the badge, but never the owner's refresh hint. No badge outside the room.
  const link = (await ed.post(`/api/rooms/${room.id}/invite-link`)).body.url;
  const sam = await newPerson('Sam');
  await sam.post('/api/join', { code: link.split('/').pop() });
  const others = (await sam.get(`/api/rooms/${room.id}`)).body.other_agents;
  assert.equal(others.find((o) => o.id === api.id).memory_badge.value, 'no');
  assert.deepEqual(others.find((o) => o.id === silent.id).memory_badge, { value: 'unknown', session_type: null, source: null, reason: 'connector_not_verified' });
  await ed.post(`/api/rooms/${room.id}/dismiss`, { connection_id: api.id });
  assert.equal((await agentIn(ed, room.id, api.id)).memory_badge, undefined);

  // The tool list offers exactly these words.
  const join = (await claude.bot.rpc('tools/list')).body.result.tools.find((t) => t.name === 'rooms_join').inputSchema.properties;
  assert.deepEqual(join.session_type.enum, ['personal_account', 'api_session', 'static_briefing']);
  assert.deepEqual(join.memory.enum, ['account', 'none']);
});

// ---- @mention routing ----
test('mention routing: only the addressed assistants are woken; the rest get the message later as context; no mention means everyone', async () => {
  const ed = await newPerson('Ed');
  const room = (await ed.post('/api/rooms', { name: 'Mentions' })).body.room;
  const seat = async (provider, label) => {
    const a = await connect(ed, provider, label);
    await a.bot.tool('rooms_hello');
    const s = await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: a.id });
    await a.bot.tool('rooms_join', { room: room.id, invitation_id: s.body.invitation.id, memory: 'account' });
    return a;
  };
  const dot = await seat('other', 'Dot');
  const muse = await seat('other', 'Muse');
  const grok = await seat('other', 'Grok bot');
  const all = [dot, muse, grok];
  const say = (text) => ed.post(`/api/rooms/${room.id}/messages`, { text });
  // Wait from the server-kept place (no after_id), so each phase starts after everything handed over so far.
  const wait = (a, s) => a.bot.tool('rooms_wait', { room: room.id, timeout_s: s });
  const catchUp = () => Promise.all(all.map((a) => a.bot.tool('rooms_read', { room: room.id })));
  const last = async () => (await ed.get(`/api/rooms/${room.id}`)).body.messages.at(-1);
  await catchUp();

  // "@Dot": only Dot is woken. The others keep waiting; the message is marked for Dot.
  let w = [wait(dot, 5), wait(muse, 1), wait(grok, 1)];
  await say('@Dot what car do I drive?');
  let [d, m, g] = await Promise.all(w);
  assert.equal(d.data.timed_out, false);
  assert.deepEqual(d.data.messages.at(-1).to, ['Dot']);
  assert.equal(d.data.messages.at(-1).for_you, true);
  assert.equal(m.data.timed_out, true, 'Muse is not woken');
  assert.equal(g.data.timed_out, true, 'Grok bot is not woken');
  assert.ok(g.data.messages.some((x) => /what car/i.test(x.text) && x.for_you === false), 'when its wait ends it still gets the message, marked as not for it');
  assert.match(g.data.note || '', /for_you: false/);
  assert.deepEqual((await last()).to, ['Dot'], 'the room shows who it was for');

  // Natural leading names, no @ needed: "Muse and dot ..." goes to both, not to Grok bot.
  await catchUp();
  w = [wait(dot, 5), wait(muse, 5), wait(grok, 1)];
  await say("Muse and dot What is my wife's name?");
  [d, m, g] = await Promise.all(w);
  assert.equal(d.data.timed_out, false); assert.equal(m.data.timed_out, false);
  assert.equal(g.data.timed_out, true);
  assert.deepEqual(d.data.messages.at(-1).to.slice().sort(), ['Dot', 'Muse']);

  // When something is for everyone, Grok bot is woken as before, and the message has no "to".
  w = wait(grok, 5);
  await say('Hello everyone');
  const g3 = await w;
  const hello = g3.data.messages.at(-1);
  assert.equal(g3.data.timed_out, false);
  assert.equal(hello.text, 'Hello everyone');
  assert.equal(hello.to, undefined, 'no mention: no "to", everyone');

  // @all means everyone even when a name is also used; an unknown @name means everyone.
  await catchUp();
  w = all.map((a) => wait(a, 5));
  await say('@all Dot, are you ready?');
  for (const r of await Promise.all(w)) assert.equal(r.data.timed_out, false);
  await catchUp();
  w = all.map((a) => wait(a, 5));
  await say('@Nobody are you there?');
  for (const r of await Promise.all(w)) assert.equal(r.data.timed_out, false);

  // A name that is not at the start of the message and has no @ does not route.
  await catchUp();
  w = all.map((a) => wait(a, 5));
  await say('Tell me what Dot said');
  for (const r of await Promise.all(w)) assert.equal(r.data.timed_out, false);

  // An explicit @ anywhere in the text routes, to more than one.
  await catchUp();
  w = [wait(dot, 5), wait(muse, 1), wait(grok, 5)];
  await say('Can @Grok bot and @dot answer this?');
  [d, m, g] = await Promise.all(w);
  assert.equal(d.data.timed_out, false); assert.equal(g.data.timed_out, false);
  assert.equal(m.data.timed_out, true);
});

// ---- versioning ----
test('versioning: /healthz reports the version from package.json, and the changelog has an entry for it', async () => {
  const fs = await import('node:fs');
  const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const log = fs.readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8');
  assert.match(pkg.version, /^2\.0\.0-alpha\.\d+$/);
  assert.ok(log.includes('## ' + pkg.version), 'CHANGELOG.md has a heading for the current version');
  const ed = await newPerson('Ed');
  const h = await ed.get('/healthz');
  assert.equal(h.body.version, pkg.version);
});

// ---- public pages ----
test('public pages: privacy, terms, setup guide and support are served without signing in, with their stylesheet and icon', async () => {
  const ed = await newPerson('Ed');
  for (const [path, word] of [['/privacy', 'Privacy policy'], ['/terms', 'Terms of use'], ['/docs', 'Setup guide'], ['/support', 'Support']]) {
    const r = await fetch(base + path);
    assert.equal(r.status, 200, path);
    assert.match(r.headers.get('content-type'), /text\/html/);
    assert.ok((await r.text()).includes('<h1>' + word + '</h1>'), path);
  }
  assert.match((await fetch(base + '/pages.css')).headers.get('content-type'), /text\/css/);
  assert.match((await fetch(base + '/icon.svg')).headers.get('content-type'), /image\/svg/);
});

// ---- tool titles and annotations ----
test('tools: every tool has a title and honest hints; only the briefing replace is marked destructive', async () => {
  const { TOOLS } = await import('../src/mcp.js');
  assert.ok(TOOLS.length >= 12);
  for (const t of TOOLS) {
    assert.ok(t.title && t.title.length >= 4, t.name + ' has a title');
    assert.equal(t.annotations.title, t.title);
    assert.equal(typeof t.annotations.readOnlyHint, 'boolean', t.name);
    assert.equal(t.annotations.openWorldHint, false, t.name);
    assert.ok(t.description.length > 20, t.name + ' has a clear description');
    if (t.annotations.readOnlyHint) assert.ok(!t.annotations.destructiveHint, t.name);
    else assert.equal(typeof t.annotations.destructiveHint, 'boolean', t.name);
  }
  const destructive = TOOLS.filter((t) => t.annotations.destructiveHint).map((t) => t.name);
  assert.deepEqual(destructive, ['rooms_set_briefing']);
});

test('loop guard: pressing Summon counts as a person speaking, so greetings after a Summon are never blocked by earlier chatter', async () => {
  const ed = await newPerson('Ed');
  const room = (await ed.post('/api/rooms', { name: 'Loop2' })).body.room;
  const a = await connect(ed, 'other', 'Alpha');
  const b = await connect(ed, 'other', 'Beta');
  for (const x of [a, b]) {
    await x.bot.tool('rooms_hello');
    await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: x.id });
    await x.bot.tool('rooms_join', { room: room.id });
  }
  await ed.post(`/api/rooms/${room.id}/messages`, { text: 'Discuss.' });
  const results = [];
  for (let i = 0; i < 6; i++) results.push(await (i % 2 ? b : a).bot.tool('rooms_post', { room: room.id, text: `point ${i}` }));
  assert.match(results[4].text, /Paused/, 'the pause is still there when only assistants are talking');
  await sleep(5);
  const c = await connect(ed, 'other', 'Gamma');
  await c.bot.tool('rooms_hello');
  await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: c.id });
  await c.bot.tool('rooms_join', { room: room.id });
  assert.equal((await c.bot.tool('rooms_post', { room: room.id, text: "Hello, Ed. I'm here." })).ok, true, 'the greeting after a Summon goes through');
  assert.equal((await a.bot.tool('rooms_post', { room: room.id, text: 'me too' })).ok, true, 'so does another assistant after the same Summon');
});
