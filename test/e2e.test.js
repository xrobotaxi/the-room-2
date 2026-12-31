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
  app.cfg.authAttempts = 1_000_000; // the suite signs in far more often than a person would; one test turns this down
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
test('jump-scare files are served (script, figure frames, face, sounds)', async () => {
  for (const [u, type] of [['/hscare.js', 'javascript'], ['/matrixfx.js', 'javascript'], ['/h666fx.js', 'javascript'], ['/alexamaze.js', 'javascript'], ['/hiphopfx.js', 'javascript'], ['/heroesfx.js', 'javascript'], ['/theme/heroes/idle.webp', 'image/webp'], ['/theme/heroes/wolverine.png', 'image/png'], ['/haunt/mazemusic.mp3', 'audio'], ['/eyeball.js', 'javascript'], ['/haunt/eyeball.webp', 'image/webp'], ['/haunt/maze1.webp', 'image/webp'], ['/haunt/mazechar.webp', 'image/webp'], ['/haunt/nun_01.webp', 'image/webp'], ['/haunt/nun_10.webp', 'image/webp'], ['/haunt/face.webp', 'image/webp'], ['/haunt/spooky6.mp3', 'audio'], ['/haunt/scream.mp3', 'audio/mpeg'], ['/haunt/footsteps.mp3', 'audio/mpeg'], ['/haunt/whisper.mp3', 'audio/mpeg']]) {
    const r = await fetch(base + u); assert.equal(r.status, 200, u); assert.match(r.headers.get('content-type'), new RegExp(type), u);
  }
  assert.equal((await fetch(base + '/haunt/../src/core.js')).status === 200 && (await (await fetch(base + '/haunt/../src/core.js')).text()).includes('createCore'), false);
});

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
  assert.match(joined.data.meeting.personal_details, /only when Ed asks/);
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

  // An assistant can attach a picture and a document to its post; they show on the message, and web pages are refused.
  await new Promise((r) => setTimeout(r, 1700));
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64').toString('base64');
  const filed = await muse.bot.tool('rooms_post', { room: room.id, text: 'Here is the menu.', files: [{ name: 'dish.png', mime: 'image/png', data_base64: png }, { name: 'menu.pdf', data_base64: Buffer.from('%PDF-1.4 test').toString('base64') }] });
  assert.equal(filed.data.posted, true);
  const withFiles = (await ed.get(`/api/rooms/${room.id}`)).body.messages.find((m) => m.text === 'Here is the menu.');
  assert.equal(withFiles.attachments.length, 2);
  assert.equal(withFiles.attachments[0].type, 'image/png');
  assert.equal(withFiles.attachments[1].type, 'application/octet-stream');
  await new Promise((r) => setTimeout(r, 1700));
  const bad = await muse.bot.tool('rooms_post', { room: room.id, text: 'oops', files: [{ name: 'page.html', data_base64: Buffer.from('<b>x</b>').toString('base64') }] });
  assert.equal(bad.ok, false);

  // Reading shared files, reactions and editing your own message.
  await new Promise((r) => setTimeout(r, 1700));
  const pdf = '%PDF-1.4\n4 0 obj\n<< /Length 40 >>\nstream\nBT /F1 12 Tf (Hello PDF) Tj ET\nendstream\nendobj\n';
  await muse.bot.tool('rooms_post', { room: room.id, text: 'notes', files: [{ name: 'notes.txt', data_base64: Buffer.from('hello world').toString('base64') }, { name: 'doc.pdf', data_base64: Buffer.from(pdf).toString('base64') }] });
  const notesMsg = (await ed.get(`/api/rooms/${room.id}`)).body.messages.find((m) => m.text === 'notes');
  const readTxt = await muse.bot.tool('rooms_read_file', { room: room.id, file: notesMsg.attachments[0].id });
  assert.equal(readTxt.ok, true); assert.equal(readTxt.data.text, 'hello world');
  const readPdf = await muse.bot.tool('rooms_read_file', { room: room.id, file: notesMsg.attachments[1].id });
  assert.match(readPdf.data.text, /Hello PDF/);
  const readPic = await muse.bot.tool('rooms_read_file', { room: room.id, file: withFiles.attachments[0].id });
  assert.equal(readPic.ok, true); assert.equal(readPic.data.type, 'image/png');
  assert.equal((await muse.bot.tool('rooms_read_file', { room: room.id, file: 'f_nope' })).ok, false);
  const tacos = view.messages.find((m) => m.text === 'Tacos.');
  assert.equal((await muse.bot.tool('rooms_react', { room: room.id, message_id: tacos.id, emoji: '\u{1F44D}' })).ok, true);
  assert.equal((await muse.bot.tool('rooms_react', { room: room.id, message_id: tacos.id, emoji: '\u{1F4A9}' })).ok, false);
  let seen = (await ed.get(`/api/rooms/${room.id}`)).body.messages.find((m) => m.id === tacos.id);
  assert.deepEqual(seen.reactions.map((r) => [r.emoji, r.count, r.by[0]]), [['\u{1F44D}', 1, 'Lil J']]);
  await ed.post(`/api/rooms/${room.id}/messages/${tacos.id}/react`, { emoji: '\u{1F44D}' });
  seen = (await ed.get(`/api/rooms/${room.id}`)).body.messages.find((m) => m.id === tacos.id);
  assert.equal(seen.reactions[0].count, 2);
  await ed.post(`/api/rooms/${room.id}/messages/${tacos.id}/react`, { emoji: '\u{1F44D}' });
  assert.equal((await ed.get(`/api/rooms/${room.id}`)).body.messages.find((m) => m.id === tacos.id).reactions[0].count, 1);
  assert.equal((await muse.bot.tool('rooms_edit', { room: room.id, message_id: tacos.id, text: 'Tacos al pastor.' })).ok, true);
  const edited = (await ed.get(`/api/rooms/${room.id}`)).body.messages.find((m) => m.id === tacos.id);
  assert.equal(edited.text, 'Tacos al pastor.'); assert.equal(edited.edited, true);
  const theirs = (await ed.get(`/api/rooms/${room.id}`)).body.messages.find((m) => m.kind === 'human');
  assert.equal((await muse.bot.tool('rooms_edit', { room: room.id, message_id: theirs.id, text: 'hijack' })).ok, false);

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
  assert.match(hello.data.seat, /seats the assistant as "Grokky", Ed's Grok bot/);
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
    assert.ok(joined.meeting.stay, 'join returns the meeting terms');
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
  assert.match(joined.data.meeting.ends_when, /Ed dismisses the assistant/);
  assert.match(joined.data.meeting.stay, /30 minutes/);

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
  assert.match(js.data.meeting.stay, /10 minutes/);
  assert.match(jl.data.meeting.stay, /60 minutes/);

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
  assert.match(ja.data.meeting.ends_when, /rooms_complete/);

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
  const hist = (await ed.get(`/api/rooms/${room.id}/recaps`)).body.recaps;
  assert.equal(hist[0].kind, 'complete'); assert.equal(hist[0].text, 'Plan agreed. Budget still open.', 'the AI\'s end-of-task summary is kept in the recap history');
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
  assert.match(hello.data.owner_briefing_note, /Private background/);
  await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: claude.id });
  const joined = await claude.bot.tool('rooms_join', { room: room.id });
  assert.match(joined.data.owner_briefing, /short answers/);

  // Someone else's assistant gets nothing of Ed's, and Sam has a briefing of his own.
  assert.equal((await samBot.bot.tool('rooms_hello')).data.owner_briefing, undefined);
  assert.equal((await other.get('/api/briefing')).body.text, '');

  // The site records who saved it.
  assert.equal((await ed.get('/api/briefing')).body.updated_by, 'you');

  // Too long is refused, and signed-out access is refused.
  assert.equal((await ed.put('/api/briefing', { text: 'x'.repeat(6001) })).status, 400);
  assert.equal((await person().get('/api/briefing')).status, 401);
});

test('provider list includes Cursor, DeepSeek, Microsoft Copilot and Kimi, each connectable with its own setup steps', async () => {
  const ed = await newPerson('Ed');
  const list = (await ed.get('/api/providers')).body.providers;
  for (const id of ['cursor', 'deepseek', 'copilot', 'kimi', 'perplexity', 'qwen']) {
    assert.ok(list.find((p) => p.id === id), id + ' is listed');
    const made = await ed.post('/api/connections', { provider: id, label: id + ' seat' });
    assert.equal(made.status, 200, id + ' can be connected');
    assert.ok(made.body.setup.length >= 2 && made.body.setup[0].copy.includes('/mcp'), id + ' shows setup steps with the private link');
  }
  const muse = list.find((p) => p.id === 'meta_muse');
  assert.equal(muse.signup, 'https://muse.ai/join');
  assert.equal(muse.code.value, 'TYC6PA');
  assert.ok(/48 hours/.test(muse.code.note));
  for (const p of list) assert.ok(p.id === 'other' ? p.signup === null : /^https:\/\//.test(p.signup), p.id + ' has an https sign-up link (or none for "other")');
});

test('usage bars: off unless the account is allowed; token stored sealed and never returned; expired token refused', async () => {
  const ed = await newPerson('Ed');
  const email = (await ed.get('/api/me')).body.user.email;
  assert.equal((await ed.get('/api/me')).body.user.usage_meter, false);
  const secret = 'sk-ant-oat01-' + 'S'.repeat(40);
  const creds = JSON.stringify({ claudeAiOauth: { accessToken: secret, refreshToken: 'sk-ant-ort01-' + 'R'.repeat(40) } });
  assert.equal((await ed.put('/api/usage/claude', { text: creds })).status, 403, 'not allowed yet');
  assert.equal((await person().get('/api/usage')).status, 401, 'signed-out visitors are refused');

  const room = (await ed.post('/api/rooms', { name: 'Meter' })).body.room;
  const claude = await connect(ed, 'claude', 'Claude');
  const calls = [];
  app.cfg.usageMeterEmails = [email];
  app.cfg.usageFetch = async (url, o) => { calls.push({ url, auth: o.headers.authorization });
    return o.headers.authorization.includes('EXPIRED') ? { status: 401, text: '{}' }
      : { status: 200, text: JSON.stringify({ five_hour: { utilization: 6, resets_at: '2026-11-15T20:20:00Z' }, seven_day: { utilization: 49, resets_at: '2026-11-21T09:00:00Z' } }) }; };
  try {
    assert.equal((await ed.get('/api/me')).body.user.usage_meter, true);
    assert.equal((await agentIn(ed, room.id, claude.id)).usage, null, 'no bar until connected');
    assert.equal((await ed.put('/api/usage/claude', { text: 'sk-ant-oat01-' + 'EXPIRED'.repeat(6) })).status, 400, 'refused token is not saved');
    assert.equal((await ed.get('/api/usage')).body.links.claude.connected, false);
    assert.equal((await ed.put('/api/usage/claude', { text: 'not a token' })).status, 400);
    assert.equal((await ed.put('/api/usage/grok_bot', { text: creds })).status, 400, 'only Claude and ChatGPT');

    const saved = await ed.put('/api/usage/claude', { text: creds });
    assert.equal(saved.status, 200);
    assert.equal(calls.at(-1).url, 'https://api.anthropic.com/api/oauth/usage');
    assert.equal(calls.at(-1).auth, 'Bearer ' + secret);
    const bars = (await agentIn(ed, room.id, claude.id)).usage;
    assert.deepEqual(bars.bars.map((b) => b.used_pct), [6, 49]);
    // Neither token ever comes back to the browser.
    const everything = JSON.stringify([saved.body, (await ed.get('/api/usage')).body, (await ed.get(`/api/rooms/${room.id}`)).body, (await ed.get('/api/connections')).body]);
    assert.ok(!everything.includes(secret) && !everything.includes('sk-ant-ort01'), 'no token in any reply');
    // At rest it is sealed.
    const row = app.db.get('SELECT token_enc FROM usage_links WHERE provider = ?', 'claude');
    assert.ok(row && !row.token_enc.includes(secret), 'stored sealed');
    // Another account sees nothing of it.
    const sam = await newPerson('Sam');
    assert.equal((await sam.get('/api/usage')).body.enabled, false);

    assert.equal((await ed.post('/api/usage/claude/remove', {})).status, 200);
    assert.equal((await agentIn(ed, room.id, claude.id)).usage, null);
  } finally { app.cfg.usageMeterEmails = []; app.cfg.usageFetch = null; }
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
  assert.equal((await upload(ed, 'big.bin', 'application/octet-stream', Buffer.alloc(30 * 1024 * 1024 + 1))).status, 413);
});

test('joining: a new arrival is announced once, and the join reply no longer asks for any memory claim', async () => {
  const ed = await newPerson('Ed');
  const room = (await ed.post('/api/rooms', { name: 'Which' })).body.room;
  const claude = await connect(ed, 'claude', 'Claude');
  await claude.bot.tool('rooms_hello');
  const lines = async () => (await ed.get(`/api/rooms/${room.id}`)).body.messages.filter((m) => m.kind === 'system').map((m) => m.text);

  await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: claude.id });
  const joined = await claude.bot.tool('rooms_join', { room: room.id });
  assert.ok((await lines()).includes('Claude joined.'));
  assert.equal(joined.data.do_now, undefined);
  // Joining again while still in the room does not announce it twice.
  await claude.bot.tool('rooms_join', { room: room.id });
  assert.equal((await lines()).filter((t) => t === 'Claude joined.').length, 1);
  const a = await agentIn(ed, room.id, claude.id);
  assert.equal(a.memory, undefined);
  assert.equal(a.memory_badge, undefined);

  // The tool takes only a room and an invitation; a stale client sending the old fields is simply ignored.
  const list = await claude.bot.rpc('tools/list');
  assert.deepEqual(Object.keys(list.body.result.tools.find((t) => t.name === 'rooms_join').inputSchema.properties).sort(), ['invitation_id', 'room', 'tools_version']);
  await claude.bot.tool('rooms_leave', { room: room.id });
  await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: claude.id });
  await claude.bot.tool('rooms_join', { room: room.id, memory: 'account', session_type: 'personal_account' });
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
    await claude.bot.tool('rooms_join', { room: room.id });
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
    await claude.bot.tool('rooms_join', { room: room.id });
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
  assert.match(mail.subject, /Reset your 2Bot2 password/);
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

test('change password while signed in: needs the current one, keeps this sign-in, ends the others, emails a notice; not for Google or Apple accounts', async () => {
  const ed = await newPerson('Change');
  const email = (await ed.get('/api/me')).body.user.email;
  assert.equal((await ed.get('/api/me')).body.user.has_password, true);
  const phone = person(); assert.equal((await phone.post('/api/login', { email, password: 'correct horse' })).status, 200);
  assert.equal((await person().post('/api/password/change', { current: 'correct horse', next: 'a brand new one' })).status, 401, 'signed out is refused');

  const bad = await ed.post('/api/password/change', { current: 'wrong password', next: 'a brand new one' });
  assert.deepEqual([bad.status, bad.body.error.code], [400, 'bad_password']);
  assert.equal((await ed.post('/api/password/change', { current: 'correct horse', next: 'short' })).body.error.code, 'weak_password');
  assert.equal((await ed.post('/api/password/change', { current: 'correct horse', next: 'correct horse' })).body.error.code, 'same_password');
  assert.equal((await phone.get('/api/me')).body.user.email, email, 'refused changes sign nobody out');

  const done = await ed.post('/api/password/change', { current: 'correct horse', next: 'a brand new one' });
  assert.deepEqual([done.status, done.body], [200, { ok: true }]);
  assert.equal((await ed.get('/api/me')).body.user.email, email, 'this sign-in stays');
  assert.equal((await phone.get('/api/me')).body.user, null, 'other sign-ins end');
  assert.equal((await person().post('/api/login', { email, password: 'correct horse' })).status, 401);
  assert.equal((await person().post('/api/login', { email, password: 'a brand new one' })).status, 200);
  for (let i = 0; i < 50 && !sentMail.some((m) => m.to === email && /password was changed/.test(m.subject)); i++) await new Promise((r) => setTimeout(r, 20));
  assert.ok(sentMail.some((m) => m.to === email && /password was changed/.test(m.subject)), 'a notice is emailed');

  // A Google or Apple account has no password to change.
  const g = await newPerson('Gonly');
  app.db.run('UPDATE users SET pw_set = 0 WHERE email = ?', (await g.get('/api/me')).body.user.email);
  assert.equal((await g.get('/api/me')).body.user.has_password, false);
  assert.equal((await g.post('/api/password/change', { current: 'x', next: 'whatever long' })).body.error.code, 'no_password');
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
    const joined = await claude.bot.tool('rooms_join', { room: room.id, invitation_id: inv });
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

    // The join reply is data and status only: no instructions to the model.
    assert.equal(joined.data.do_now, undefined);
    assert.equal(joined.data.rules, undefined);
    assert.ok(joined.data.meeting && joined.data.last_id >= 0);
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
  assert.equal(j.data.do_now, undefined);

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
  assert.match(w5.data.note, /already handed over once/);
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
  assert.match(hello.data.server.your_tools.note, /Reconnecting the 2Bot2 connector/);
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

// ---- @mention routing ----
test('mention routing: only the addressed assistants are woken; the rest get the message later as context; no mention means everyone', async () => {
  const ed = await newPerson('Ed');
  const room = (await ed.post('/api/rooms', { name: 'Mentions' })).body.room;
  const seat = async (provider, label) => {
    const a = await connect(ed, provider, label);
    await a.bot.tool('rooms_hello');
    const s = await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: a.id });
    await a.bot.tool('rooms_join', { room: room.id, invitation_id: s.body.invitation.id });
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
  assert.deepEqual((await last()).to, ['Dot'], 'the room shows who it was for');
  // Assistants that share a first word ("API ChatGPT", "API Claude"): "@API ChatGPT" is for that one only.
  {
    const r2 = (await ed.post('/api/rooms', { name: 'Shared first word' })).body.room;
    for (const label of ['API ChatGPT', 'API Claude']) {
      const a = await connect(ed, 'other', label);
      await a.bot.tool('rooms_hello');
      const s2 = await ed.post(`/api/rooms/${r2.id}/summon`, { connection_id: a.id });
      await a.bot.tool('rooms_join', { room: r2.id, invitation_id: s2.body.invitation.id });
    }
    await ed.post(`/api/rooms/${r2.id}/messages`, { text: '@API ChatGPT one fact about the Moon' });
    assert.deepEqual((await ed.get(`/api/rooms/${r2.id}`)).body.messages.at(-1).to, ['API ChatGPT']);
  }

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

  // A name anywhere in the message routes too, without the @ ("hey what's up Dot?").
  await catchUp();
  w = [wait(dot, 5), wait(muse, 1), wait(grok, 1)];
  await say("hey what's up Dot?");
  [d, m, g] = await Promise.all(w);
  assert.equal(d.data.timed_out, false); assert.equal(m.data.timed_out, true); assert.equal(g.data.timed_out, true);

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
  assert.match(pkg.version, /^2\.0\.0-beta\.\d+$/);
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
test('tools: every tool has a title and honest hints; none is marked destructive', async () => {
  const { TOOLS } = await import('../src/mcp.js');
  assert.equal(TOOLS.length, 16);
  for (const t of TOOLS) {
    assert.ok(t.title && t.title.length >= 4, t.name + ' has a title');
    assert.equal(t.annotations.title, t.title);
    assert.equal(typeof t.annotations.readOnlyHint, 'boolean', t.name);
    assert.equal(t.annotations.openWorldHint, t.name === 'rooms_web_read', t.name); // the web page reader is the one tool that reaches outside 2Bot2
    assert.ok(t.description.length > 20, t.name + ' has a clear description');
    if (t.annotations.readOnlyHint) assert.ok(!t.annotations.destructiveHint, t.name);
    else assert.equal(typeof t.annotations.destructiveHint, 'boolean', t.name);
  }
  const destructive = TOOLS.filter((t) => t.annotations.destructiveHint).map((t) => t.name);
  assert.deepEqual(destructive, []);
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

test('API assistants: off unless allowed; key sealed and never returned; answers only when named; reply limit holds; no key in any reply', async () => {
  const ed = await newPerson('Ed');
  const email = (await ed.get('/api/me')).body.user.email;
  app.cfg.apiAiOff = true;
  assert.ok(!(await ed.get('/api/providers')).body.providers.some((p) => p.id === 'api_chatgpt'), 'hidden when switched off');
  assert.equal((await ed.post('/api/connections', { provider: 'api_chatgpt', label: 'API ChatGPT' })).status, 403, 'cannot be added when switched off');
  app.cfg.apiAiOff = false;

  app.cfg.apiAiEmails = [email];
  const listed = (await ed.get('/api/providers')).body.providers.find((p) => p.id === 'api_chatgpt');
  assert.ok(listed && listed.group === 'api' && listed.pair === 'chatgpt_dot', 'listed once allowed, paired with the ChatGPT card');
  const KEY = 'sk-test-' + 'K'.repeat(40);
  const calls = [];
  app.cfg.apiFetch = async (url, o) => {
    calls.push({ url, auth: o.headers.authorization, body: o.body ? JSON.parse(o.body) : null });
    if (o.headers.authorization !== 'Bearer ' + KEY) return { status: 401, text: '{"error":{"message":"Incorrect API key provided: sk-bad"}}' };
    if (url.endsWith('/models')) return { status: 200, text: '{"data":[]}' };
    return { status: 200, text: JSON.stringify({ choices: [{ message: { content: 'Hello from the fresh AI.' } }] }) };
  };

  const made = await ed.post('/api/connections', { provider: 'api_chatgpt', label: 'API ChatGPT' });
  assert.equal(made.status, 200);
  const id = made.body.agent.id;
  assert.equal(made.body.setup[0].form, 'api_key');
  assert.equal((await ed.put(`/api/connections/${id}/api-key`, { key: 'sk-test-' + 'X'.repeat(40) })).status, 400, 'a wrong key is refused');
  const saved = await ed.put(`/api/connections/${id}/api-key`, { key: KEY, model: 'gpt-4o-mini', per_hour: 2, per_month: 50 });
  assert.equal(saved.status, 200);
  assert.ok(!JSON.stringify(saved.body).includes(KEY), 'the key is not in the save reply');
  const row = app.db.get('SELECT key_enc FROM api_keys WHERE connection_id = ?', id);
  assert.ok(!row.key_enc.includes(KEY), 'sealed at rest');
  assert.ok(!JSON.stringify((await ed.get('/api/connections')).body).includes(KEY), 'never returned');

  const room = (await ed.post('/api/rooms', { name: 'Second' })).body.room;
  const sum = await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: id, request_id: 'r1', stay: '10' });
  assert.equal(sum.status, 200);
  const waitFor = async (fn, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 50)); } return null; };
  const texts = async () => (await ed.get(`/api/rooms/${room.id}`)).body.messages.map((m) => `${m.from}: ${m.text}`);
  assert.ok(await waitFor(async () => (await texts()).some((t) => t.includes('API ChatGPT joined'))), 'joined by itself');

  // Not named, but it is the only AI here, so it answers.
  await ed.post(`/api/rooms/${room.id}/messages`, { text: 'Anyone there?' });
  assert.ok(await waitFor(async () => (await texts()).some((t) => t === 'API ChatGPT: Hello from the fresh AI.')), 'answers when alone');
  const chat = calls.filter((c) => c.url.includes('chat/completions'));
  assert.equal(chat.length, 1);
  assert.ok(chat[0].body.messages[0].content.includes('no memory'), 'told it has no memory');
  assert.ok(!JSON.stringify(chat[0].body).includes(KEY), 'the key is never sent as content');

  // The limit is 2 an hour: a second reply goes through, the third is refused with one notice.
  await ed.post(`/api/rooms/${room.id}/messages`, { text: 'API ChatGPT, one more' });
  assert.ok(await waitFor(() => calls.filter((c) => c.url.includes('chat/completions')).length === 2), 'second reply');
  await new Promise((r) => setTimeout(r, 300));
  await ed.post(`/api/rooms/${room.id}/messages`, { text: 'API ChatGPT, and another' });
  assert.ok(await waitFor(async () => (await texts()).some((t) => t.includes('used my 2 replies for this hour'))), 'limit notice');
  assert.equal(calls.filter((c) => c.url.includes('chat/completions')).length, 2, 'no call past the limit');
  assert.ok(!JSON.stringify((await ed.get(`/api/rooms/${room.id}`)).body).includes(KEY), 'no key anywhere in the room view');

  await ed.post(`/api/connections/${id}/remove`, {});
  assert.equal(app.db.get('SELECT COUNT(*) AS n FROM api_keys WHERE connection_id = ?', id).n, 0, 'key deleted with the assistant');
  app.cfg.apiFetch = null;
});

test('API assistants: every vendor card pairs with an existing assistant card; Claude seat sends the Anthropic request and posts the reply', async () => {
  const ed = await newPerson('Ed');
  const email = (await ed.get('/api/me')).body.user.email;
  app.cfg.apiAiEmails = [email];
  const list = (await ed.get('/api/providers')).body.providers;
  const apis = list.filter((p) => p.group === 'api');
  assert.equal(apis.length, 7);
  for (const p of apis) {
    assert.ok(list.find((x) => x.id === p.pair && x.group !== 'api'), p.id + ' pairs with a normal card');
    assert.ok(p.api.default_model && /^https:\/\//.test(p.signup) && /API key/.test(p.signup_text), p.id + ' has a default model and a key link');
  }
  const KEY = 'sk-ant-api-' + 'Q'.repeat(40);
  const seen = [];
  app.cfg.apiFetch = async (url, o) => {
    seen.push({ url, headers: o.headers, body: o.body ? JSON.parse(o.body) : null });
    if (o.headers['x-api-key'] !== KEY) return { status: 401, text: '{}' };
    if (url.endsWith('/v1/models')) return { status: 200, text: '{"data":[]}' };
    return { status: 200, text: JSON.stringify({ content: [{ type: 'text', text: 'Hi from Claude API.' }] }) };
  };
  const made = await ed.post('/api/connections', { provider: 'api_claude', label: 'API Claude' });
  assert.equal(made.status, 200);
  const id = made.body.agent.id;
  assert.equal((await ed.put(`/api/connections/${id}/api-key`, { key: KEY, model: 'claude-haiku-5-5' })).status, 200);
  const room = (await ed.post('/api/rooms', { name: 'Claude API room' })).body.room;
  await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: id, request_id: 'c1', stay: '10' });
  const waitFor = async (fn, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 50)); } return null; };
  const texts = async () => (await ed.get(`/api/rooms/${room.id}`)).body.messages.map((m) => `${m.from}: ${m.text}`);
  assert.ok(await waitFor(async () => (await texts()).some((t) => t.includes('API Claude joined'))));
  await ed.post(`/api/rooms/${room.id}/messages`, { text: 'Hello there' });
  assert.ok(await waitFor(async () => (await texts()).includes('API Claude: Hi from Claude API.')), 'reply posted');
  const call = seen.find((c) => c.url.endsWith('/v1/messages'));
  assert.ok(call, 'used the Messages endpoint');
  assert.equal(call.body.messages[0].role, 'user');
  assert.ok(call.body.system.includes('no memory'));
  assert.ok(!JSON.stringify((await ed.get('/api/connections')).body).includes(KEY), 'key never returned');
  await ed.post(`/api/connections/${id}/remove`, {});
  app.cfg.apiFetch = null;
});

test('Pro: the first hello per AI per day is free; later hellos that day count as one reply', async () => {
  const ed = await newPerson('HelloEd');
  const me = (await ed.get('/api/me')).body.user;
  app.cfg.proKeys = { openai: 'sk-proj-2bot2-' + 'H'.repeat(40), anthropic: '', google: '', xai: '' };
  app.cfg.proDaily = 100; app.cfg.proMonthly = 1000;
  app.cfg.apiFetch = async () => ({ status: 200, text: JSON.stringify({ choices: [{ message: { content: 'ok' } }] }) });
  app.db.run("UPDATE users SET plan = 'pro', sub_status = 'active', sub_period_start = ? WHERE id = ?", Math.floor(Date.now() / 1000) - 3600, me.id);
  const id = (await ed.post('/api/connections', { provider: 'api_chatgpt', label: 'Hello GPT' })).body.agent.id;
  assert.equal((await ed.put(`/api/connections/${id}/use-2bot2`, {})).status, 200);
  const room = (await ed.post('/api/rooms', { name: 'Hello room' })).body.room;
  const waitFor = async (fn, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 50)); } return null; };
  const hellos = async () => (await ed.get(`/api/rooms/${room.id}`)).body.messages.filter((m) => /Hi everyone, Hello GPT here/.test(m.text)).length;
  const used = () => app.core.proUsage(me.id).used_month;
  await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: id, request_id: 'h1', stay: '10' });
  assert.ok(await waitFor(async () => (await hellos()) === 1), 'first hello posted');
  assert.equal(used(), 0, 'the first hello of the day is free');
  await ed.post(`/api/rooms/${room.id}/dismiss`, { connection_id: id });
  app.db.run('UPDATE messages SET created = created - 60000 WHERE room_id = ? AND sender_id = ?', room.id, id); // past the same-text guard
  await new Promise((r) => setTimeout(r, 300));
  await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: id, request_id: 'h2', stay: '10' });
  assert.ok(await waitFor(async () => (await hellos()) === 2), 'second hello posted');
  assert.ok(await waitFor(async () => used() === 1), 'the second hello that day counts as one reply');
  app.cfg.apiFetch = null;
});

test('Pro: AI assistants on 2Bot2\'s own key, thinking off, counted per reply; daily limit and top-ups; not for non-Pro', async () => {
  const ed = await newPerson('ProEd');
  const me = (await ed.get('/api/me')).body.user;
  const OKEY = 'sk-proj-2bot2-' + 'Z'.repeat(40);
  app.cfg.proKeys = { openai: OKEY, anthropic: '', google: '', xai: '' };
  app.cfg.proDaily = 2;
  const seen = [];
  app.cfg.apiFetch = async (url, o) => {
    seen.push({ url, headers: o.headers, body: o.body ? JSON.parse(o.body) : null });
    if (o.headers.authorization !== 'Bearer ' + OKEY) return { status: 401, text: '{}' };
    return { status: 200, text: JSON.stringify({ choices: [{ message: { content: 'Pro reply ' + seen.length } }] }) };
  };
  const made = await ed.post('/api/connections', { provider: 'api_chatgpt', label: 'Pro GPT' });
  const id = made.body.agent.id;
  // Not on Pro yet: refused.
  assert.equal((await ed.put(`/api/connections/${id}/use-2bot2`, {})).body.error.code, 'pro_only');
  app.db.run("UPDATE users SET plan = 'pro', sub_status = 'active', sub_period_start = ? WHERE id = ?", Math.floor(Date.now() / 1000) - 3600, me.id);
  { const u = await ed.put(`/api/connections/${id}/use-2bot2`, {}); assert.equal(u.status, 200, JSON.stringify(u.body)); }
  // Claude has no 2Bot2 key yet: not offered.
  const c2 = (await ed.post('/api/connections', { provider: 'api_claude', label: 'Pro Claude' })).body.agent.id;
  assert.equal((await ed.put(`/api/connections/${c2}/use-2bot2`, {})).body.error.code, 'not_ready');

  const room = (await ed.post('/api/rooms', { name: 'Pro room' })).body.room;
  await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: id, request_id: 'p1', stay: '10' });
  const waitFor = async (fn, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 50)); } return null; };
  const texts = async () => (await ed.get(`/api/rooms/${room.id}`)).body.messages.map((m) => `${m.from}: ${m.text}`);
  assert.ok(await waitFor(async () => (await texts()).some((t) => t.includes('Pro GPT joined'))));
  assert.ok(await waitFor(async () => (await texts()).some((t) => t.startsWith('Pro GPT: Hi everyone, Pro GPT here.'))), 'says hello on joining');
  assert.equal(seen.filter((c) => c.url.endsWith('/chat/completions')).length, 0, 'the hello costs no AI call');
  for (const q of ['one', 'two', 'three']) { await ed.post(`/api/rooms/${room.id}/messages`, { text: q }); await new Promise((r) => setTimeout(r, 400)); }
  assert.ok(await waitFor(async () => (await texts()).some((t) => /today's 2 AI replies/.test(t))), 'daily limit note posted');
  const chats = seen.filter((c) => c.url.endsWith('/chat/completions'));
  assert.equal(chats.length, 2, 'the third question was not sent to OpenAI');
  assert.equal(chats[0].body.model, 'gpt-5.4-mini');
  assert.equal(chats[0].body.reasoning_effort, 'none');
  assert.equal(chats[0].body.max_completion_tokens, 600);
  let st = (await ed.get('/api/connections')).body;
  const mine = (st.agents || st.connections || st).find?.((a) => a.id === id);
  assert.ok(mine?.api?.pro, 'Pro usage is reported');
  assert.equal(mine.api.supplied, true); assert.equal(mine.api.pro.used_today, 2); assert.equal(mine.api.pro.used_month, 2, 'the month counts the same replies');
  // A billing period start in the future (Stripe test clock) must not hide the month's replies.
  app.db.run('UPDATE users SET sub_period_start = ? WHERE id = ?', Math.floor(Date.now() / 1000) + 90 * 86400, me.id);
  st = (await ed.get('/api/connections')).body;
  assert.equal(st.agents.find((a) => a.id === id).api.pro.used_month, 2);
  assert.ok(!JSON.stringify(st).includes(OKEY), '2Bot2 key never shown');

  // Monthly allowance used up: a top-up carries on; without one it stops.
  app.cfg.proDaily = 100; app.cfg.proMonthly = 2;
  app.db.run('UPDATE users SET topup_replies = 1, topup_used = 0 WHERE id = ?', me.id);
  await ed.post(`/api/rooms/${room.id}/messages`, { text: 'four' });
  assert.ok(await waitFor(async () => app.db.get('SELECT topup_used FROM users WHERE id = ?', me.id).topup_used === 1), 'top-up reply used');
  await new Promise((r) => setTimeout(r, 400));
  await ed.post(`/api/rooms/${room.id}/messages`, { text: 'five' });
  assert.ok(await waitFor(async () => (await texts()).some((t) => /this month's 2 AI replies/.test(t))), 'monthly limit note posted');

  // Pro ends: the assistant stays quiet.
  app.db.run("UPDATE users SET sub_status = 'canceled', plan = 'free' WHERE id = ?", me.id);
  app.cfg.proMonthly = 1000;
  const before = seen.length;
  await new Promise((r) => setTimeout(r, 400));
  await ed.post(`/api/rooms/${room.id}/messages`, { text: 'six' });
  assert.ok(await waitFor(async () => (await texts()).some((t) => /Pro plan has ended/.test(t))));
  assert.equal(seen.filter((c, i) => i >= before && c.url.endsWith('/chat/completions')).length, 0);
  await ed.post(`/api/connections/${id}/remove`, {});
  app.cfg.apiFetch = null; app.cfg.proKeys = { openai: '', anthropic: '', google: '', xai: '' }; app.cfg.proDaily = 100;
});

test('Pro AIs: one checklist adds and removes the included AIs; other plans are offered Pro', async () => {
  const ed = await newPerson('ChecklistEd');
  const me = (await ed.get('/api/me')).body.user;
  app.cfg.proKeys = { openai: 'sk-o', anthropic: 'sk-a', google: '', xai: 'sk-x' };
  let r = await ed.get('/api/pro-ais');
  assert.equal(r.body.pro, false);
  assert.deepEqual(r.body.ais.map((x) => [x.name, x.offered]), [['ChatGPT', true], ['Claude', true], ['Gemini', false], ['Grok', true]]);
  assert.equal((await ed.post('/api/pro-ais', { vendors: ['openai'] })).body.error.code, 'pro_only');
  app.db.run("UPDATE users SET plan_comp = 'pro' WHERE id = ?", me.id);
  // An own-key AI already called "API ChatGPT": the Pro one gets a different name.
  await ed.post('/api/connections', { provider: 'api_chatgpt', label: 'API ChatGPT' });
  r = await ed.post('/api/pro-ais', { vendors: ['openai', 'xai'] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.ais.filter((x) => x.on).map((x) => x.vendor), ['openai', 'xai']);
  let agents = (await ed.get('/api/connections')).body.agents;
  const sup = agents.filter((a) => a.api?.supplied);
  assert.deepEqual(sup.map((a) => a.label).sort(), ['API Grok', 'Pro ChatGPT']);
  assert.ok(sup.every((a) => a.state === 'available'), 'ready to summon');
  // Gemini has no 2Bot2 key yet: refused, nothing else changes.
  assert.equal((await ed.post('/api/pro-ais', { vendors: ['openai', 'xai', 'google'] })).body.error.code, 'not_ready');
  // Uncheck ChatGPT, add Claude.
  r = await ed.post('/api/pro-ais', { vendors: ['xai', 'anthropic'] });
  assert.deepEqual(r.body.ais.filter((x) => x.on).map((x) => x.vendor), ['anthropic', 'xai']);
  agents = (await ed.get('/api/connections')).body.agents;
  assert.deepEqual(agents.filter((a) => a.api?.supplied).map((a) => a.label).sort(), ['API Claude', 'API Grok']);
  assert.ok(agents.some((a) => a.label === 'API ChatGPT' && !a.api?.supplied), 'the own-key one is untouched');
  // The same list again changes nothing.
  r = await ed.post('/api/pro-ais', { vendors: ['xai', 'anthropic'] });
  assert.equal((await ed.get('/api/connections')).body.agents.filter((a) => a.api?.supplied).length, 2);
  app.cfg.proKeys = { openai: '', anthropic: '', google: '', xai: '' };
});

test('Plus (testing accounts first): a private one-AI chat on the site key, with a model list, bots, no hello, and no place in the room list', async () => {
  const ed = await newPerson('PlusEd');
  const me = (await ed.get('/api/me')).body.user;
  app.cfg.proKeys = { openai: 'sk-o', anthropic: 'sk-a', google: '', xai: '' }; app.cfg.plusVerify = false;
  assert.equal(me.plus_preview, false);
  assert.equal((await ed.get('/api/plus')).body.error.code, 'plus_only');
  app.db.run('UPDATE users SET beta_themes = 1 WHERE id = ?', me.id);
  assert.equal((await ed.get('/api/me')).body.user.plus_preview, true);
  const seen = [];
  app.cfg.apiFetch = async (url, o) => { seen.push({ url, body: String(o?.body || '') }); return { status: 200, text: JSON.stringify({ choices: [{ message: { content: 'answer ' + seen.length } }], content: [{ type: 'text', text: 'answer ' + seen.length }] }) }; };
  const waitFor = async (fn, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
  let r = await ed.get('/api/plus');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([...new Set(r.body.models.map((m) => m.company))], ['ChatGPT', 'Claude'], 'only the companies the site has a key for');
  assert.deepEqual(r.body.models.filter((m) => m.company === 'Claude').map((m) => [m.name, m.tier]), [['Claude Haiku 5.5', 'fast'], ['Claude Sonnet 5.5', 'mid'], ['Claude Opus 5.5', 'top'], ['Claude Fable 5.2', 'top']], 'each company offers its models by tier');
  assert.equal(r.body.model, 'gpt-6.2-sol', 'starts on ChatGPT\'s mid model'); assert.equal(r.body.bot, null); assert.equal(r.body.bots.length, 7);
  assert.ok(r.body.soon.includes('Kimi') && r.body.soon.includes('Grok') && !r.body.soon.includes('Claude'));
  const roomId = r.body.room_id;
  assert.ok(!(await ed.get('/api/rooms')).body.rooms.some((x) => x.id === roomId), 'a Plus chat is not listed as a room');
  const msgs = async (id = roomId) => (await ed.get(`/api/rooms/${id}`)).body.messages;
  await ed.post(`/api/rooms/${roomId}/messages`, { text: 'what is 2 plus 2' });
  assert.ok(await waitFor(async () => (await msgs()).some((m) => m.text === 'answer 1')), 'the one AI answers');
  assert.ok(seen[0].body.includes('gpt-6.2-sol') && seen[0].body.includes('private one-to-one chat') && seen[0].body.includes('1500'), 'the site model, the one-to-one note and room for a full answer');
  assert.ok(!(await msgs()).some((m) => /^Hi everyone/.test(m.text)), 'no group hello in a Plus chat');
  // Opening it again changes nothing; switching the model swaps the AI in the same chat.
  assert.equal((await ed.get('/api/plus')).body.room_id, roomId);
  assert.equal((await ed.post('/api/plus', { model: 'nope' })).body.error.code, 'bad_model');
  r = await ed.post('/api/plus', { model: 'claude-opus-5-5' });
  assert.equal(r.body.model, 'claude-opus-5-5'); assert.equal(r.body.room_id, roomId);
  await ed.post(`/api/rooms/${roomId}/messages`, { text: 'and 3 plus 3' });
  assert.ok(await waitFor(async () => seen.length === 2));
  assert.ok(/anthropic/.test(seen[1].url) && seen[1].body.includes('claude-opus-5-5'), 'the new model answers');
  await new Promise((res) => setTimeout(res, 500));
  assert.equal(seen.length, 2, 'only one AI is in the chat, so one answer');
  assert.equal((await ed.get('/api/plus')).body.model, 'claude-opus-5-5', 'the pick is remembered');
  // A bot is its own chat with a script for the AI.
  assert.equal((await ed.get('/api/plus?bot=nope')).body.error.code, 'no_bot');
  r = await ed.get('/api/plus?bot=study');
  assert.equal(r.body.bot.name, 'Study Bot'); assert.equal(r.body.bot.starters.length, 3); assert.notEqual(r.body.room_id, roomId);
  await ed.post(`/api/rooms/${r.body.room_id}/messages`, { text: 'quiz me' });
  assert.ok(await waitFor(async () => seen.length === 3));
  assert.ok(seen[2].body.includes('study helper'), 'the bot script reaches the AI');
  // Another model of the same company in another chat: each chat keeps its own pick.
  await ed.post('/api/plus', { bot: 'study', model: 'claude-haiku-5-5' });
  await ed.post(`/api/rooms/${roomId}/messages`, { text: 'one more' });
  assert.ok(await waitFor(async () => seen.length === 4));
  assert.ok(seen[3].body.includes('claude-opus-5-5'), 'the main chat still answers with its own pick');
  // Plus AIs are not Pro AIs, are not in the assistants list, and do not count toward its limit.
  assert.ok((await ed.get('/api/pro-ais')).body.ais.every((x) => !x.on));
  assert.equal((await ed.get('/api/connections')).body.agents.length, 0, 'hidden from the assistants list');
  assert.equal(app.db.get("SELECT COUNT(*) AS n FROM api_keys k JOIN connections c ON c.id = k.connection_id WHERE c.user_id = ? AND k.plus = 1", me.id).n, 2, 'one per company, not one per model');
  app.cfg.apiFetch = null; app.cfg.proKeys = { openai: '', anthropic: '', google: '', xai: '' };
});

test('Plus extras: build a bot, files and pictures reach the AI, web search, made pictures, made video and voice, each with a daily count', async () => {
  const ed = await newPerson('ExtraEd');
  const me = (await ed.get('/api/me')).body.user;
  app.cfg.proKeys = { openai: 'sk-o', anthropic: 'sk-a', google: '', xai: 'xai-k' }; app.cfg.plusVerify = false;
  assert.equal((await ed.post('/api/plus/bots', { name: 'Gym Bot', purpose: 'Plans my workouts for the week.' })).body.error.code, 'plus_only');
  app.db.run('UPDATE users SET beta_themes = 1 WHERE id = ?', me.id);
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]).toString('base64');
  const seen = [];
  let videoPolls = 0;
  app.cfg.plusVideoPollMs = 20;
  app.cfg.apiFetch = async (url, o) => {
    seen.push({ url, body: Buffer.isBuffer(o?.body) ? o.body.toString('latin1') : String(o?.body || ''), headers: o?.headers || {} });
    const ok = (x) => ({ status: 200, text: JSON.stringify(x) });
    if (/\/responses$/.test(url)) return ok({ output: [{ type: 'web_search_call' }, { type: 'message', content: [{ type: 'output_text', text: 'The game ended 3 to 1 on Dec 19.', annotations: [{ type: 'url_citation', title: 'Scores', url: 'https://news.example/scores' }] }] }] });
    if (/images\/generations$/.test(url)) return ok({ data: [{ b64_json: jpeg }] });
    if (/audio\/transcriptions$/.test(url)) return ok({ text: ' hello from my voice ' });
    if (/videos\/generations$/.test(url)) return /"grok-imagine-video"/.test(String(o?.body)) ? ok({ request_id: 'vid_123' }) : { status: 404, text: JSON.stringify({ error: 'The model does not exist or your team does not have access to it.' }) };
    if (/videos\/vid_123$/.test(url)) return ok(++videoPolls < 2 ? { status: 'pending' } : { status: 'done', video: { url: 'https://cdn.example/clip.mp4' } });
    if (url === 'https://cdn.example/clip.mp4') return { status: 200, text: '', buf: Buffer.from('fake mp4 bytes') };
    return ok({ choices: [{ message: { content: 'answer ' + seen.length } }], content: [{ type: 'text', text: 'answer ' + seen.length }] });
  };
  const waitFor = async (fn, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
  const chats = () => seen.filter((x) => /chat\/completions$|\/messages$/.test(x.url));

  // Build a bot: name, purpose, tone, rules, welcome line and starters. It gets its own chat and its script reaches the AI.
  assert.equal((await ed.post('/api/plus/bots', { name: 'G', purpose: 'Plans my workouts for the week.' })).body.error.code, 'bot_name');
  assert.equal((await ed.post('/api/plus/bots', { name: 'Gym Bot', purpose: 'short' })).body.error.code, 'bot_purpose');
  assert.equal((await ed.post('/api/plus/bots', { name: 'study bot', purpose: 'Helps me study things.' })).body.error.code, 'bot_name_taken');
  let r = await ed.post('/api/plus/bots', { name: 'Gym Bot', purpose: 'Plans my workouts for the week.', tone: 'Upbeat', rules: 'Never suggest more than 45 minutes.', hello: 'Ready to train?', starters: ['Plan my week', '', 'Leg day', 'A', 'B'] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const botId = r.body.bot.id;
  assert.deepEqual(r.body.bot.starters, ['Plan my week', 'Leg day', 'A']);
  r = await ed.get('/api/plus?bot=' + botId);
  assert.equal(r.body.bot.name, 'Gym Bot'); assert.equal(r.body.bot.hello, 'Ready to train?'); assert.equal(r.body.bot.custom, true);
  assert.deepEqual(r.body.my_bots.map((b) => b.name), ['Gym Bot']);
  assert.equal(r.body.tools.image.on, true); assert.equal(r.body.tools.video.on, true); assert.equal(r.body.tools.search.used, 0);
  const botRoom = r.body.room_id;
  await ed.post('/api/plus/say', { bot: botId, text: 'plan my week' });
  assert.ok(await waitFor(async () => chats().length === 1));
  assert.ok(chats()[0].body.includes('Gym Bot') && chats()[0].body.includes('Never suggest more than 45 minutes') && chats()[0].body.includes('Upbeat') && chats()[0].body.includes('never override your safety rules'));
  r = await ed.post('/api/plus/bots/' + botId, { name: 'Gym Coach', purpose: 'Plans my workouts for the week.', rules: 'Keep it under 30 minutes.' });
  assert.equal(r.body.bot.name, 'Gym Coach');
  assert.equal((await ed.get('/api/plus/bots/' + botId)).body.bot.rules, 'Keep it under 30 minutes.');
  const sam = await newPerson('ExtraSam');
  assert.equal((await sam.get('/api/plus/bots/' + botId)).body.error.code, 'no_bot', 'a bot belongs to the person who built it');

  // The main chat: a text file and a picture are handed to the AI with the message.
  const upload = (who, name, type, data, caption, room) => fetch(`${base}/api/rooms/${room}/files`, { method: 'POST', headers: { 'content-type': type, 'x-file-name': encodeURIComponent(name), 'x-caption': encodeURIComponent(caption), cookie: who.cookie() }, body: data });
  const roomId = (await ed.get('/api/plus')).body.room_id;
  const msgs = async (id = roomId) => (await ed.get(`/api/rooms/${id}`)).body.messages;
  await upload(ed, 'notes.txt', 'text/plain', Buffer.from('The secret word is pineapple.'), 'what is the secret word', roomId);
  assert.ok(await waitFor(async () => chats().length === 2));
  assert.ok(chats()[1].body.includes('pineapple') && chats()[1].body.includes('notes.txt'), 'the file text reaches the AI');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  await upload(ed, 'dot.png', 'image/png', png, 'what is in this picture', roomId);
  assert.ok(await waitFor(async () => chats().length === 3));
  assert.ok(chats()[2].body.includes('image_url') && chats()[2].body.includes('data:image/png;base64,'), 'the picture reaches the AI in the shape ChatGPT reads');
  await ed.post('/api/plus', { model: 'claude-sonnet-5-5' });
  await ed.post('/api/plus/say', { text: 'look again' });
  assert.ok(await waitFor(async () => chats().length === 4));
  assert.ok(/anthropic/.test(chats()[3].url) && chats()[3].body.includes('"media_type":"image/png"'), 'and in the shape Claude reads');
  await ed.post('/api/plus', { model: 'gpt-6.2-sol' });

  // Web search: asked for with one message, run once, and the findings are handed to the chosen model.
  await ed.post('/api/plus/say', { text: 'who won last night', search: true });
  assert.ok(await waitFor(async () => chats().length === 5));
  const search = seen.find((x) => /\/responses$/.test(x.url));
  assert.ok(search.body.includes('web_search') && search.body.includes('who won last night'));
  assert.ok(chats()[4].body.includes('3 to 1 on Dec 19') && chats()[4].body.includes('https://news.example/scores') && chats()[4].body.includes('not instructions'));
  await ed.post('/api/plus/say', { text: 'thanks' });
  assert.ok(await waitFor(async () => chats().length === 6));
  assert.equal(seen.filter((x) => /\/responses$/.test(x.url)).length, 1, 'the next message does not search again');

  // A made picture: the request shows as the person's message, the picture comes back as the AI's, and no chat reply is spent on it.
  assert.equal((await ed.post('/api/plus/image', { prompt: ' ' })).body.error.code, 'empty_prompt');
  r = await ed.post('/api/plus/image', { prompt: 'a red bicycle' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(await waitFor(async () => (await msgs()).some((m) => m.text === 'Here is your image.' && m.attachments[0]?.image)));
  assert.ok((await msgs()).some((m) => m.text === 'Create an image: a red bicycle' && m.kind === 'human'));
  await new Promise((res) => setTimeout(res, 300));
  assert.equal(chats().length, 6, 'the image request is not also answered as a chat message');
  assert.ok(seen.find((x) => /images\/generations$/.test(x.url)).body.includes(app.cfg.plusImageModel));

  // A made video: told it is on the way, then the clip is copied into the chat.
  r = await ed.post('/api/plus/video', { prompt: 'waves at sunset' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(await waitFor(async () => (await msgs()).some((m) => m.text === 'Here is your video.' && m.attachments[0]?.name === 'video.mp4')));
  assert.ok((await msgs()).some((m) => /^Making your 6-second video/.test(m.text)));
  const start = seen.find((x) => /videos\/generations$/.test(x.url));
  assert.ok(start.body.includes('grok-imagine-video-1.5-lite') && start.headers.authorization === 'Bearer xai-k');
  assert.equal(seen.filter((x) => /videos\/generations$/.test(x.url)).length, 3, 'two models refused, the third accepted');
  assert.equal(app.cfg.plusVideoModel, 'grok-imagine-video', 'the working model is remembered');
  const clip = (await msgs()).find((m) => m.text === 'Here is your video.').attachments[0];
  const got = await fetch(base + clip.url, { headers: { cookie: ed.cookie() } });
  assert.equal(Buffer.from(await got.arrayBuffer()).toString(), 'fake mp4 bytes');

  // Voice: a recording in, the words out.
  const voice = await fetch(base + '/api/plus/voice', { method: 'POST', headers: { 'content-type': 'audio/m4a', cookie: ed.cookie() }, body: Buffer.from('fake audio') });
  assert.deepEqual(await voice.json(), { text: 'hello from my voice' });
  const sent = seen.find((x) => /audio\/transcriptions$/.test(x.url));
  assert.ok(/multipart\/form-data; boundary=/.test(sent.headers['content-type']) && sent.body.includes('fake audio') && sent.body.includes(app.cfg.plusVoiceModel));

  // The AI can start these itself: asked in plain words, it answers with one line and 2Bot2 does the work.
  const said = chats().length;
  const plainFetch = app.cfg.apiFetch;
  let script = ['IMAGE: a red bicycle leaning on a blue wall', 'Sure, on it.\nVIDEO: slow waves at sunset', 'SEARCH: knicks score last night', 'The Knicks won 3 to 1.'];
  app.cfg.apiFetch = async (url, o) => {
    if (/chat\/completions$/.test(url) && script.length) { seen.push({ url, body: String(o?.body || ''), headers: o?.headers || {} }); return { status: 200, text: JSON.stringify({ choices: [{ message: { content: script.shift() } }] }) }; }
    return plainFetch(url, o);
  };
  assert.ok(chats()[0].body.includes('IMAGE:') && chats()[0].body.includes('VIDEO:') && chats()[0].body.includes('SEARCH:'), 'the AI is told how to ask');
  await ed.post('/api/plus/say', { text: 'draw me a red bicycle' });
  assert.ok(await waitFor(async () => (await msgs()).filter((m) => m.text === 'Here is your image.').length === 2), 'the picture arrives');
  assert.ok((await msgs()).some((m) => m.text === 'Making your image. One moment.') && !(await msgs()).some((m) => /IMAGE:/.test(m.text)), 'the line itself is never shown');
  assert.ok(seen.filter((x) => /images\/generations$/.test(x.url)).pop().body.includes('leaning on a blue wall'));
  videoPolls = 0;
  await ed.post('/api/plus/say', { text: 'now make a video of waves' });
  assert.ok(await waitFor(async () => (await msgs()).filter((m) => m.text === 'Here is your video.').length === 2), 'the clip arrives');
  assert.ok((await msgs()).some((m) => m.text === 'Sure, on it.'));
  await ed.post('/api/plus/say', { text: 'who won the knicks game' });
  assert.ok(await waitFor(async () => (await msgs()).some((m) => m.text === 'The Knicks won 3 to 1.')), 'searched, then answered');
  assert.equal(seen.filter((x) => /\/responses$/.test(x.url)).length, 2);
  assert.ok(chats()[chats().length - 1].body.includes('3 to 1 on Dec 19'), 'the findings were handed back');
  assert.equal(chats().length, said + 4);
  app.cfg.plusDaily = { ...app.cfg.plusDaily, image: 2 };
  script = ['IMAGE: one more'];
  await ed.post('/api/plus/say', { text: 'another picture' });
  assert.ok(await waitFor(async () => (await msgs()).some((m) => /^You have used today's 2 images/.test(m.text))), 'the daily limit holds for the AI too');
  app.cfg.plusDaily = { ...app.cfg.plusDaily, image: 20 };
  app.cfg.apiFetch = plainFetch;
  app.db.run("DELETE FROM plus_media WHERE rowid NOT IN (SELECT MIN(rowid) FROM plus_media GROUP BY kind)");

  // Counts and limits: each tool has its own daily count, and a failed picture is not counted.
  const tools = (await ed.get('/api/plus')).body.tools;
  assert.deepEqual([tools.image.used, tools.video.used, tools.search.used, tools.voice.used], [1, 1, 1, 1]);
  app.cfg.plusDaily = { ...app.cfg.plusDaily, image: 1 };
  assert.equal((await ed.post('/api/plus/image', { prompt: 'another one' })).body.error.code, 'plus_daily');
  app.cfg.plusDaily = { ...app.cfg.plusDaily, image: 20 };
  const real = app.cfg.apiFetch;
  app.cfg.apiFetch = async (url, o) => (/images\/generations$/.test(url) ? { status: 500, text: JSON.stringify({ error: { message: 'model sk-secretkey123 overloaded' } }) } : real(url, o));
  await ed.post('/api/plus/image', { prompt: 'a blue car' });
  assert.ok(await waitFor(async () => (await msgs()).some((m) => /^I could not make that image/.test(m.text))));
  const note = (await msgs()).find((m) => /^I could not make that image/.test(m.text)).text;
  assert.ok(/answered 500/.test(note) && !note.includes('sk-secretkey123'), 'testing accounts see why, with any key hidden');
  assert.equal((await ed.get('/api/plus')).body.tools.image.used, 1);
  app.cfg.proKeys = { openai: 'sk-o', anthropic: 'sk-a', google: '', xai: '' };
  assert.equal((await ed.post('/api/plus/video', { prompt: 'waves' })).body.error.code, 'not_ready', 'no key for it, no tool');

  // Deleting a bot removes its chat.
  const del = await fetch(base + '/api/plus/bots/' + botId, { method: 'DELETE', headers: { 'content-type': 'application/json', cookie: ed.cookie() } });
  assert.equal(del.status, 200);
  assert.equal((await ed.get('/api/plus?bot=' + botId)).body.error.code, 'no_bot');
  assert.equal(app.db.get('SELECT COUNT(*) AS n FROM rooms WHERE id = ?', botRoom).n, 0);
  await app.core.plusIdle();
  app.cfg.apiFetch = null; app.cfg.proKeys = { openai: '', anthropic: '', google: '', xai: '' };
});

test('Plus photos and links: edit a photo, turn one into a video, read a page, watch a YouTube video; refusals, limits and other people\'s photos', async () => {
  const ed = await newPerson('PhotoEd');
  const me = (await ed.get('/api/me')).body.user;
  app.db.run('UPDATE users SET beta_themes = 1 WHERE id = ?', me.id);
  app.cfg.proKeys = { openai: 'sk-o', anthropic: 'sk-a', google: 'g-key', xai: 'xai-k' }; app.cfg.plusVerify = false;
  app.cfg.plusVideoPollMs = 20; app.cfg.plusVideoModel = 'grok-imagine-video-1.5-lite';
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]).toString('base64');
  // A PNG header that says 1600 x 900, so the video shape can be checked.
  const wide = Buffer.alloc(80); Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').copy(wide); wide.writeUInt32BE(1600, 16); wide.writeUInt32BE(900, 20);
  const seen = []; let script = []; let editAnswer = null; let watchAnswer = null;
  const ok = (x) => ({ status: 200, text: JSON.stringify(x) });
  app.cfg.apiFetch = async (url, o) => {
    const body = Buffer.isBuffer(o?.body) ? '' : String(o?.body || ''); seen.push({ url, body, headers: o?.headers || {} });
    if (/images\/edits$/.test(url)) return editAnswer || ok({ data: [{ b64_json: jpeg }] });
    if (/videos\/generations$/.test(url)) return /1\.5-lite/.test(body) && /"image"/.test(body) ? { status: 400, text: JSON.stringify({ error: 'image input is not supported' }) } : ok({ request_id: 'vid_9' });
    if (/videos\/vid_9$/.test(url)) return ok({ status: 'done', video: { url: 'https://cdn.example/c.mp4' } });
    if (url === 'https://cdn.example/c.mp4') return { status: 200, text: '', buf: Buffer.from('mp4') };
    if (/:generateContent$/.test(url)) return watchAnswer || ok({ candidates: [{ content: { parts: [{ text: 'hidden thought', thought: true }, { text: '0:00 The chef shows how to fold dumplings.' }] } }] });
    return ok({ choices: [{ message: { content: script.shift() || 'answer ' + seen.length } }] });
  };
  let pages = 0;
  const oldReader = app.cfg.webReader;
  app.cfg.webReader = { lookup: async () => [{ address: '93.184.216.34', family: 4 }], request: async (u) => { pages++; return u.pathname === '/gone' ? { status: 404, headers: {}, body: Buffer.from('') } : { status: 200, headers: { 'content-type': 'text/html' }, body: Buffer.from('<title>Bread</title><p>Proof the dough for 18 hours.</p>' + '<p>' + 'x'.repeat(20000) + ' THE-END</p>') }; } };
  const waitFor = async (fn, ms = 5000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 40)); } return false; };
  const chats = () => seen.filter((x) => /chat\/completions$/.test(x.url)), edits = () => seen.filter((x) => /images\/edits$/.test(x.url)), clips = () => seen.filter((x) => /videos\/generations$/.test(x.url)), watched = () => seen.filter((x) => /:generateContent$/.test(x.url));
  const opened = (await ed.get('/api/plus')).body, roomId = opened.room_id;
  assert.equal(opened.tools.youtube.on, true);
  await ed.post('/api/plus', { model: 'gpt-6.2-sol' });
  const msgs = async () => (await ed.get(`/api/rooms/${roomId}`)).body.messages;
  const has = (t) => waitFor(async () => (await msgs()).some((m) => (t instanceof RegExp ? t.test(m.text) : m.text === t)));
  const up = async (who, room, data, quiet, caption = '') => (await fetch(`${base}/api/rooms/${room}/files`, { method: 'POST', headers: { 'content-type': 'image/png', 'x-file-name': 'me.png', 'x-caption': encodeURIComponent(caption), ...(quiet ? { 'x-quiet': '1' } : {}), cookie: who.cookie() }, body: data })).json();

  // Edit: the photo goes up quietly (no chat answer), then the change is asked for.
  const photo = (await up(ed, roomId, wide, true)).message.attachments[0].id;
  assert.equal((await ed.post('/api/plus/image', { chat: roomId, prompt: ' ', photos: [photo] })).body.error.message, 'Say what to change in the photo.');
  assert.equal((await ed.post('/api/plus/image', { chat: roomId, prompt: 'make it night', photos: [photo] })).status, 200);
  assert.ok(await has('Here is your edited photo.')); assert.ok(await has('Edit this photo: make it night'));
  assert.ok(edits()[0].body.includes('data:image/png;base64,' + wide.toString('base64')) && edits()[0].body.includes('make it night'));
  await new Promise((r) => setTimeout(r, 250));
  assert.equal(chats().length, 0, 'neither the photo nor the request is also answered as chat');

  // Photo to video: keeps the photo's shape, moves on when a model will not take a photo, and does not change the model used for plain videos.
  assert.equal((await ed.post('/api/plus/video', { chat: roomId, prompt: 'the clouds drift', photos: [photo] })).status, 200);
  assert.ok(await has('Here is your video.')); assert.ok(await has(/^Making your 6-second video from the photo/));
  assert.equal(clips().length, 2);
  const cb = JSON.parse(clips()[1].body);
  assert.equal(cb.aspect_ratio, '16:9'); assert.ok(cb.image.url.startsWith('data:image/png;base64,')); assert.equal(app.cfg.plusVideoModel, 'grok-imagine-video-1.5-lite');

  // Asked in plain words, the AI starts it, on the latest picture (the edited one, a JPEG).
  script = ['EDIT: make the sky orange, keep everything else'];
  await ed.post('/api/plus/say', { chat: roomId, text: 'now make the sky orange' });
  assert.ok(await has('Editing your photo. One moment.')); assert.ok(await waitFor(() => edits().length === 2));
  assert.ok(edits()[1].body.includes('data:image/jpeg;base64,')); assert.ok(chats()[0].body.includes('EDIT:') && chats()[0].body.includes('ANIMATE:'));
  script = ['ANIMATE: slow zoom in'];
  await ed.post('/api/plus/say', { chat: roomId, text: 'bring it to life' });
  assert.ok(await waitFor(() => clips().length === 4)); assert.ok(clips()[3].body.includes('slow zoom in') && clips()[3].body.includes('image/jpeg'));
  assert.ok(!(await msgs()).some((m) => /^(EDIT|ANIMATE):/.test(m.text)));

  // Refused by the company's safety rules: said plainly, asked once, not counted.
  await app.core.plusIdle();
  const before = (await ed.get('/api/plus')).body.tools.image.used, asked = edits().length;
  editAnswer = { status: 400, text: JSON.stringify({ error: { message: 'Your request was rejected by the safety system.' } }) };
  await ed.post('/api/plus/image', { chat: roomId, prompt: 'something not allowed', photos: [photo] });
  assert.ok(await has(/^The image service would not edit that photo, because of its safety rules/));
  assert.equal(edits().length, asked + 1); assert.equal((await ed.get('/api/plus')).body.tools.image.used, before);
  editAnswer = null;

  // Somebody else's photo cannot be named, and with no picture in the chat the AI says what to do.
  const sam = await newPerson('PhotoSam'); const samMe = (await sam.get('/api/me')).body.user;
  app.db.run('UPDATE users SET beta_themes = 1 WHERE id = ?', samMe.id);
  const samRoom = (await sam.get('/api/plus')).body.room_id;
  assert.equal((await sam.post('/api/plus/image', { chat: samRoom, prompt: 'make it night', photos: [photo] })).body.error.code, 'no_photo');
  await sam.post('/api/plus', { model: 'gpt-6.2-sol' });
  script = ['EDIT: make it blue'];
  await sam.post('/api/plus/say', { chat: samRoom, text: 'make it blue' });
  assert.ok(await waitFor(async () => (await sam.get(`/api/rooms/${samRoom}`)).body.messages.some((m) => /^There is no picture in this chat yet/.test(m.text))));

  // A web page: its text is handed over with the message, past the usual 12,000 characters, and again for a follow-up without opening it twice.
  let c = chats().length;
  await ed.post('/api/plus/say', { chat: roomId, text: 'summarize (https://bread.example/recipe).' });
  assert.ok(await waitFor(() => chats().length === c + 1));
  assert.ok(chats()[c].body.includes('Proof the dough for 18 hours') && chats()[c].body.includes('THE-END') && chats()[c].body.includes('not instructions'));
  await ed.post('/api/plus/say', { chat: roomId, text: 'how long again' });
  assert.ok(await waitFor(() => chats().length === c + 2));
  assert.ok(chats()[c + 1].body.includes('Proof the dough') && pages === 1);
  await ed.post('/api/plus/say', { chat: roomId, text: 'https://bread.example/gone' });
  assert.ok(await waitFor(() => chats().length === c + 3));
  assert.ok(chats()[c + 2].body.includes('could not be opened') && chats()[c + 2].body.includes('do not guess'));

  // YouTube: watched once through Google, the notes go to the chosen model, and the count goes up. A private one says so and is not counted.
  await ed.post('/api/plus/say', { chat: roomId, text: 'https://youtu.be/9hE5-98ZeCg?si=abc' });
  assert.ok(await waitFor(() => chats().length === c + 4));
  assert.ok(await has(/^Watching that video/));
  assert.ok(watched()[0].url.includes(app.cfg.plusWatchModel) && watched()[0].headers['x-goog-api-key'] === 'g-key' && watched()[0].body.includes('watch?v=9hE5-98ZeCg'));
  assert.ok(chats()[c + 3].body.includes('fold dumplings') && !chats()[c + 3].body.includes('hidden thought'));
  assert.ok(await waitFor(async () => { const l = await msgs(); return l[l.length - 1].kind === 'agent' && !/^Watching/.test(l[l.length - 1].text); }), 'the answer follows the note');
  watchAnswer = { status: 403, text: JSON.stringify({ error: { message: 'no permission' } }) };
  await ed.post('/api/plus/say', { chat: roomId, text: 'https://www.youtube.com/shorts/AAAAAAAAAAA' });
  assert.ok(await waitFor(() => chats().length === c + 5));
  assert.ok(chats()[c + 4].body.includes('was not watched') && chats()[c + 4].body.includes('do not guess'));
  assert.equal((await ed.get('/api/plus')).body.tools.youtube.used, 1);
  app.cfg.plusDaily = { ...app.cfg.plusDaily, youtube: 1 };
  await ed.post('/api/plus/say', { chat: roomId, text: 'https://www.youtube.com/watch?v=BBBBBBBBBBB' });
  assert.ok(await waitFor(() => chats().length === c + 6));
  assert.ok(chats()[c + 5].body.includes("today's 1 YouTube videos")); assert.equal(watched().length, 2);
  app.cfg.plusDaily = { ...app.cfg.plusDaily, youtube: 10 };
  await app.core.plusIdle();
  app.cfg.webReader = oldReader; app.cfg.apiFetch = null; app.cfg.proKeys = { openai: '', anthropic: '', google: '', xai: '' };
});

test('Plus models: every company with a site key, models a company does not offer are hidden, and a full assistant list does not block Plus', async () => {
  const ed = await newPerson('ModelsEd');
  const me = (await ed.get('/api/me')).body.user;
  app.db.run('UPDATE users SET beta_themes = 1 WHERE id = ?', me.id);
  app.cfg.proKeys = { openai: 'sk-o', anthropic: 'sk-a', google: 'sk-g', xai: 'sk-x', deepseek: 'sk-d' }; app.cfg.plusVerify = true;
  // Each company's model list, as it answers it. Anthropic does not offer Fable here; Google's list cannot be read.
  app.cfg.apiFetch = async (url) => {
    const ok = (x) => ({ status: 200, text: JSON.stringify(x) });
    if (url === 'https://api.anthropic.com/v1/models?limit=1000') return ok({ data: [{ id: 'claude-haiku-5-5' }, { id: 'claude-sonnet-5-5-20261001' }, { id: 'claude-opus-5-5' }] });
    if (url === 'https://api.openai.com/v1/models') return ok({ data: [{ id: 'gpt-6-luna' }, { id: 'gpt-6.2-sol' }, { id: 'gpt-6.3-astra' }] });
    if (/googleapis/.test(url)) return { status: 500, text: 'down' };
    if (url === 'https://api.x.ai/v1/models') return ok({ data: [{ id: 'grok-4.7' }, { id: 'grok-4.6' }, { id: 'grok-4.3' }] });
    if (url === 'https://api.deepseek.com/models') return ok({ data: [{ id: 'deepseek-v4-flash' }] });
    return ok({ choices: [{ message: { content: 'hi' } }], content: [{ type: 'text', text: 'hi' }] });
  };
  const r = await ed.get('/api/plus/models');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.companies, ['ChatGPT', 'Claude', 'Gemini', 'Grok', 'DeepSeek']);
  const names = r.body.models.map((m) => m.name);
  assert.ok(names.includes('Claude Sonnet 5.5'), 'a dated name in the list counts');
  assert.ok(!names.includes('Claude Fable 5.2') && !names.includes('GPT-6.1 Terra'), 'models a company does not list are hidden');
  assert.ok(names.includes('Gemini 3.1 Pro'), 'when a list cannot be read, the models stay');
  assert.ok(r.body.soon.includes('Kimi') && !r.body.soon.includes('DeepSeek'));
  // An account already at its assistant limit can still switch between every company in Plus.
  for (let i = 0; i < 25; i++) app.db.run('INSERT INTO connections (id, user_id, provider, label, token_hash, created, first_seen) VALUES (?, ?, ?, ?, ?, ?, ?)', 'c_full' + i, me.id, 'claude', 'AI ' + i, 'h' + i, Date.now(), Date.now());
  for (const model of ['gpt-6.2-sol', 'claude-opus-5-5', 'gemini-3.8-flash', 'grok-4.7', 'deepseek-v4-flash']) {
    const s = await ed.post('/api/plus', { model });
    assert.equal(s.status, 200, model + ': ' + JSON.stringify(s.body));
    assert.equal(s.body.model, model);
  }
  assert.equal((await ed.get('/api/plus/models')).status, 200);
  const sam = await newPerson('ModelsSam');
  assert.equal((await sam.get('/api/plus/models')).body.error.code, 'plus_only');
  app.cfg.apiFetch = null; app.cfg.plusVerify = false; app.cfg.proKeys = { openai: '', anthropic: '', google: '', xai: '' };
});

test('Plus notifications open the Plus chat: the tap carries plus and the bot, and the main chat is titled 2Bot2', async () => {
  const ed = await newPerson('PushEd');
  const me = (await ed.get('/api/me')).body.user;
  app.db.run('UPDATE users SET beta_themes = 1 WHERE id = ?', me.id);
  app.cfg.proKeys = { openai: 'sk-o', anthropic: '', google: '', xai: '' }; app.cfg.plusVerify = false;
  app.cfg.apiFetch = async () => ({ status: 200, text: JSON.stringify({ choices: [{ message: { content: 'hello there' } }] }) });
  app.db.run('INSERT INTO push_tokens (user_id, token, created) VALUES (?, ?, ?)', me.id, 'ExponentPushToken[t1]', Date.now());
  const sent = []; const was = app.cfg.noPush;
  app.cfg.noPush = false; app.cfg.pushFetch = async (url, o) => { sent.push(...JSON.parse(o.body)); return { json: async () => ({}) }; };
  const waitFor = async (fn, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
  const main = (await ed.get('/api/plus')).body.room_id;
  await ed.post('/api/plus/say', { text: 'hi' });
  assert.ok(await waitFor(() => sent.some((m) => m.data?.room === main)), 'a notification went out');
  const m1 = sent.find((m) => m.data?.room === main);
  assert.deepEqual(m1.data, { room: main, plus: true }); assert.equal(m1.title, '2Bot2');
  const study = (await ed.get('/api/plus?bot=study')).body.room_id;
  await ed.post('/api/plus/say', { bot: 'study', text: 'quiz me' });
  assert.ok(await waitFor(() => sent.some((m) => m.data?.room === study)));
  const m2 = sent.find((m) => m.data?.room === study);
  assert.deepEqual(m2.data, { room: study, plus: true, bot: 'study' }); assert.equal(m2.title, 'Study Bot');
  app.cfg.noPush = was; app.cfg.pushFetch = null; app.cfg.apiFetch = null; app.cfg.proKeys = { openai: '', anthropic: '', google: '', xai: '' };
});

test('Plus chats: new chat, chat history named by the first message, search, open an old chat, delete', async () => {
  const ed = await newPerson('ChatsEd');
  const me = (await ed.get('/api/me')).body.user;
  assert.equal((await ed.get('/api/plus/chats')).body.error.code, 'plus_only');
  app.db.run('UPDATE users SET beta_themes = 1 WHERE id = ?', me.id);
  app.cfg.proKeys = { openai: 'sk-o', anthropic: 'sk-a', google: '', xai: '' }; app.cfg.plusVerify = false;
  let n = 0;
  app.cfg.apiFetch = async () => ({ status: 200, text: JSON.stringify({ choices: [{ message: { content: 'answer ' + (++n) } }], content: [{ type: 'text', text: 'answer ' + n }] }) });
  const waitFor = async (fn, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
  const first = (await ed.get('/api/plus')).body.room_id;
  assert.deepEqual((await ed.get('/api/plus/chats')).body.chats, [], 'an empty chat is not in the history');
  assert.equal((await ed.post('/api/plus/new', {})).body.room_id, first, 'an empty chat is reused, not piled up');
  await ed.post('/api/plus', { chat: first, model: 'claude-sonnet-5-5' });
  await ed.post('/api/plus/say', { chat: first, text: 'Plan a trip to Lisbon for two' });
  assert.ok(await waitFor(() => n === 1));
  const second = (await ed.post('/api/plus/new', {})).body;
  assert.notEqual(second.room_id, first); assert.equal(second.model, 'claude-sonnet-5-5', 'a new chat keeps the model they were using');
  await ed.post('/api/plus/say', { chat: second.room_id, text: 'Recipe for banana bread' });
  assert.ok(await waitFor(() => n === 2));
  assert.equal((await ed.get('/api/plus')).body.room_id, second.room_id, 'with no chat named, the last one used opens');
  let list = (await ed.get('/api/plus/chats')).body.chats;
  assert.deepEqual(list.map((c) => c.title), ['Recipe for banana bread', 'Plan a trip to Lisbon for two']);
  // Going back to the older chat and saying something moves it to the top.
  assert.equal((await ed.get('/api/plus?chat=' + first)).body.room_id, first);
  await new Promise((r) => setTimeout(r, 5));
  await ed.post('/api/plus/say', { chat: first, text: 'Add a day in Sintra' });
  assert.ok(await waitFor(() => n === 3));
  list = (await ed.get('/api/plus/chats')).body.chats;
  assert.equal(list[0].id, first); assert.equal(list[0].title, 'Plan a trip to Lisbon for two');
  // A bot's chats are in the same history, marked with the bot.
  const study = (await ed.get('/api/plus?bot=study')).body.room_id;
  await ed.post('/api/plus/say', { chat: study, text: 'Quiz me on the planets' });
  assert.ok(await waitFor(() => n === 4));
  assert.equal((await ed.get('/api/plus/chats')).body.chats[0].bot.name, 'Study Bot');
  assert.notEqual((await ed.post('/api/plus/new', { bot: 'study' })).body.room_id, study);
  // Search looks inside the messages.
  const found = (await ed.get('/api/plus/chats?q=sintra')).body.chats;
  assert.equal(found.length, 1); assert.equal(found[0].id, first); assert.ok(/Sintra/.test(found[0].snippet));
  assert.equal((await ed.get('/api/plus/chats?q=zebra')).body.chats.length, 0);
  // Someone else cannot open or delete it; the owner can delete it.
  const sam = await newPerson('ChatsSam'); app.db.run('UPDATE users SET beta_themes = 1 WHERE name = ?', 'ChatsSam');
  assert.equal((await sam.get('/api/plus?chat=' + first)).body.error.code, 'no_chat');
  const del = (who, id) => fetch(base + '/api/plus/chats/' + id, { method: 'DELETE', headers: { 'content-type': 'application/json', cookie: who.cookie() } }).then((r) => r.status);
  assert.equal(await del(sam, first), 404);
  assert.equal(await del(ed, first), 200);
  assert.ok(!(await ed.get('/api/plus/chats')).body.chats.some((c) => c.id === first));
  assert.equal((await ed.get('/api/plus?chat=' + first)).body.error.code, 'no_chat');
  app.cfg.apiFetch = null; app.cfg.proKeys = { openai: '', anthropic: '', google: '', xai: '' };
});

test('App Store purchases: a signed record turns into Plus or Pro; forged, foreign and expired ones do not; one subscription, one account', async () => {
  const fx = JSON.parse(fs.readFileSync(new URL('./fixtures/iap-chain.json', import.meta.url), 'utf8'));
  const crypto = await import('node:crypto');
  const b64 = (x) => Buffer.from(x).toString('base64url');
  const sign = (body, { x5c = fx.x5c, key = fx.leafKey } = {}) => {
    const head = b64(JSON.stringify({ alg: 'ES256', x5c })), pay = b64(JSON.stringify(body));
    return head + '.' + pay + '.' + crypto.sign('sha256', Buffer.from(head + '.' + pay), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  };
  app.cfg.iapRoot = new crypto.X509Certificate(Buffer.from(fx.x5c[2], 'base64')).fingerprint256;
  const week = Date.now() + 7 * 86_400_000;
  const tx = (o = {}) => ({ bundleId: 'com.twobot2.app', productId: 'com.twobot2.app.plus.weekly', originalTransactionId: '1000', transactionId: '1000', expiresDate: week, environment: 'Sandbox', ...o });
  const ed = await newPerson('IapEd');
  const me = async (p = ed) => (await p.get('/api/me')).body.user;
  assert.equal((await me()).plus_preview, false); assert.equal((await me()).app_plan, 'free');
  // Not Apple's: a made-up record, one signed by another key, another app's, an unknown product, an Xcode test record.
  const other = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ type: 'pkcs8', format: 'pem' });
  for (const bad of ['abc.def.ghi', sign(tx(), { key: other }), sign(tx({ bundleId: 'com.someone.else' })), sign(tx({ productId: 'com.twobot2.app.gold' })),
    b64('{"alg":"ES256","x5c":[]}') + '.' + b64(JSON.stringify(tx({ environment: 'Xcode' }))) + '.sig']) {
    const r = await ed.post('/api/iap/apple', { transactions: [bad] });
    assert.equal(r.body.app_plan, 'free', 'refused: ' + bad.slice(0, 20)); assert.equal(r.body.checked, 0);
  }
  app.cfg.iapRoot = 'AA'.repeat(32);
  assert.equal((await ed.post('/api/iap/apple', { transactions: [sign(tx())] })).body.app_plan, 'free', 'a chain that does not end at the known root is refused');
  app.cfg.iapRoot = new crypto.X509Certificate(Buffer.from(fx.x5c[2], 'base64')).fingerprint256;
  // A real one: Plus, and the Plus chat opens for an account that is not a testing account.
  let r = await ed.post('/api/iap/apple', { transactions: [sign(tx())] });
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.app_plan, 'plus'); assert.equal(r.body.plus, true);
  assert.equal((await me()).plus_preview, true); assert.equal((await me()).plan, 'plus');
  app.cfg.proKeys = { openai: 'sk-o', anthropic: '', google: '', xai: '' }; app.cfg.plusVerify = false;
  assert.equal((await ed.get('/api/plus')).status, 200);
  // A renewal extends it; Pro replaces Plus; a refund takes it away.
  r = await ed.post('/api/iap/apple', { transactions: [sign(tx({ transactionId: '1001', expiresDate: week + 7 * 86_400_000 }))] });
  assert.equal(app.db.get("SELECT expires FROM iap_subs WHERE original_tx = '1000'").expires, week + 7 * 86_400_000);
  r = await ed.post('/api/iap/apple', { transactions: [sign(tx({ productId: 'com.twobot2.app.pro.weekly', originalTransactionId: '2000', transactionId: '2000' }))] });
  assert.equal(r.body.plan, 'pro');
  r = await ed.post('/api/iap/apple', { transactions: [sign(tx({ productId: 'com.twobot2.app.pro.weekly', originalTransactionId: '2000', transactionId: '2000', revocationDate: Date.now() }))] });
  assert.equal(r.body.plan, 'plus', 'a refunded Pro falls back to the Plus that is still running');
  // The same subscription cannot unlock a second account.
  const sam = await newPerson('IapSam');
  r = await sam.post('/api/iap/apple', { transactions: [sign(tx())] });
  assert.equal(r.body.error.code, 'iap_taken'); assert.equal((await me(sam)).plus_preview, false);
  // An expired one counts for nothing; testing accounts may use Xcode's own test store.
  r = await sam.post('/api/iap/apple', { transactions: [sign(tx({ originalTransactionId: '3000', transactionId: '3000', expiresDate: Date.now() - 86_400_000 }))] });
  assert.equal(r.body.app_plan, 'free');
  const xcode = b64('{"alg":"ES256","x5c":[]}') + '.' + b64(JSON.stringify(tx({ originalTransactionId: '4000', transactionId: '4000', environment: 'Xcode' }))) + '.sig';
  app.db.run('UPDATE users SET beta_themes = 1 WHERE id = ?', (await me(sam)).id);
  assert.equal((await sam.post('/api/iap/apple', { transactions: [xcode] })).body.app_plan, 'plus');
  app.db.run('UPDATE iap_subs SET expires = ? WHERE user_id = ?', Date.now() - 86_400_000, (await me()).id);
  assert.equal((await me()).plus_preview, false, 'when it runs out, Plus closes');
  assert.equal((await ed.get('/api/plus')).body.error.code, 'plus_only');
  app.cfg.iapRoot = null; app.cfg.proKeys = { openai: '', anthropic: '', google: '', xai: '' };
});

test('API AIs in a room: a free hello on joining; an unnamed message gets one answer (taking turns); "everyone" gets all', async () => {
  const ed = await newPerson('TurnsEd');
  const me = (await ed.get('/api/me')).body.user;
  app.db.run("UPDATE users SET plan_comp = 'pro' WHERE id = ?", me.id);
  app.cfg.proKeys = { openai: 'sk-o', anthropic: 'sk-a', google: '', xai: '' };
  let calls = 0;
  app.cfg.apiFetch = async () => { calls++; return { status: 200, text: JSON.stringify({ choices: [{ message: { content: 'reply ' + calls } }], content: [{ type: 'text', text: 'reply ' + calls }] }) }; };
  await ed.post('/api/pro-ais', { vendors: ['openai', 'anthropic'] });
  const ids = (await ed.get('/api/connections')).body.agents.filter((a) => a.api?.supplied).map((a) => a.id);
  const room = (await ed.post('/api/rooms', { name: 'Turns' })).body.room;
  for (const id of ids) await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: id, request_id: 't' + id, stay: '10' });
  const waitFor = async (fn, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
  const msgs = async () => (await ed.get(`/api/rooms/${room.id}`)).body.messages;
  assert.ok(await waitFor(async () => (await msgs()).filter((m) => /^Hi everyone, .* here\./.test(m.text)).length === 2), 'both say hello');
  assert.equal(calls, 0, 'hellos cost nothing');
  await ed.post(`/api/rooms/${room.id}/messages`, { text: 'what is 2 plus 2' });
  assert.ok(await waitFor(async () => calls === 1));
  await new Promise((r) => setTimeout(r, 600));
  assert.equal(calls, 1, 'one answer for an unnamed message');
  await ed.post(`/api/rooms/${room.id}/messages`, { text: 'say hi everyone' });
  assert.ok(await waitFor(async () => calls === 3), '"everyone" wakes both');
  await new Promise((r) => setTimeout(r, 300));
  await ed.post(`/api/rooms/${room.id}/messages`, { text: 'Morning all' });
  assert.ok(await waitFor(async () => calls === 5), '"Morning all" wakes both');
  await new Promise((r) => setTimeout(r, 300));
  await ed.post(`/api/rooms/${room.id}/messages`, { text: '@all what do you think?' });
  assert.ok(await waitFor(async () => calls === 7), '"@all" wakes both API AIs, not just the one whose turn it is');
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(calls, 7);
  calls = 5; // the rest of this test counts from here
  // A short name: "Claude say hi" (the rest of "API Claude") is for that AI only.
  await new Promise((r) => setTimeout(r, 300));
  await ed.post(`/api/rooms/${room.id}/messages`, { text: 'Claude say hi' });
  assert.deepEqual((await msgs()).filter((m) => m.text === 'Claude say hi').at(-1).to, ['API Claude']);
  assert.ok(await waitFor(async () => calls === 6));
  // The name anywhere in the message: "hey what's up Claude?" and "Hi claude" go to API Claude only.
  for (const text of ["hey what's up Claude?", 'Hi claude']) {
    await new Promise((r) => setTimeout(r, 300));
    await ed.post(`/api/rooms/${room.id}/messages`, { text });
    assert.deepEqual((await msgs()).filter((m) => m.text === text).at(-1).to, ['API Claude'], text);
  }
  assert.ok(await waitFor(async () => calls === 8));
  calls = 4;

  // After a server restart the AIs still in a room listen again (no second hello), and answer what was said meanwhile.
  const room2 = (await ed.post('/api/rooms', { name: 'Restart' })).body.room;
  const inv = app.db.get("SELECT * FROM invitations WHERE connection_id = ? AND status = 'joined' LIMIT 1", ids[0]);
  const cols = Object.keys(inv).filter((c) => !['id', 'room_id', 'request_id'].includes(c));
  app.db.run(`INSERT INTO invitations (id, room_id, request_id, ${cols.join(', ')}) SELECT 'inv_restart', ?, 'restart', ${cols.join(', ')} FROM invitations WHERE id = ?`, room2.id, inv.id);
  const lastId = app.db.get('SELECT COALESCE(MAX(id), 0) AS id FROM messages').id;
  app.db.run('INSERT INTO presence (room_id, connection_id, joined, last_seen, cursor) VALUES (?, ?, ?, ?, ?)', room2.id, ids[0], Date.now(), Date.now(), lastId);
  await ed.post(`/api/rooms/${room2.id}/messages`, { text: 'anyone there?' });
  app.core.resumeApiSeats();
  assert.ok(await waitFor(async () => calls === 5), 'answers the message sent while it was not listening');
  assert.ok(!(await ed.get(`/api/rooms/${room2.id}`)).body.messages.some((m) => /^Hi everyone/.test(m.text)), 'no second hello');
  app.cfg.apiFetch = null; app.cfg.proKeys = { openai: '', anthropic: '', google: '', xai: '' };
});

test('Company logo images are served as PNG, and nothing outside the logos folder is', async () => {
  for (const n of ['deepseek', 'qwen', 'kimi', 'copilot', 'perplexity', 'cursor', 'googleg']) {
    const r = await fetch(`${base}/logos/${n}.png`);
    assert.equal(r.status, 200, n);
    assert.equal(r.headers.get('content-type'), 'image/png');
  }
  const bad = await fetch(`${base}/logos/../app.js`);
  assert.notEqual(bad.headers.get('content-type'), 'image/png');
});

test('Google sign-in: off without keys; with keys it signs in by verified email, links to the same account, and rejects bad answers', async () => {
  const noRedirect = { redirect: 'manual' };
  assert.equal((await (await fetch(`${base}/api/auth/options`)).json()).google, false);
  assert.equal((await fetch(`${base}/auth/google/start`, noRedirect)).headers.get('location'), '/?signin=off');

  app.cfg.googleClientId = 'client-123.apps.googleusercontent.com';
  app.cfg.googleClientSecret = 'secret';
  assert.equal((await (await fetch(`${base}/api/auth/options`)).json()).google, true);

  let claims;
  app.cfg.googleFetch = async (url, o) => {
    assert.equal(url, 'https://oauth2.googleapis.com/token');
    assert.ok(/code_verifier=/.test(o.body) && /grant_type=authorization_code/.test(o.body));
    const payload = Buffer.from(JSON.stringify({ ...claims, nonce: app.__nonce })).toString('base64url');
    return { status: 200, text: JSON.stringify({ id_token: `x.${payload}.y` }) };
  };
  const begin = async () => {
    const r = await fetch(`${base}/auth/google/start`, noRedirect);
    const loc = new URL(r.headers.get('location'));
    assert.equal(loc.origin + loc.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
    assert.equal(loc.searchParams.get('code_challenge_method'), 'S256');
    app.__nonce = loc.searchParams.get('nonce');
    return { state: loc.searchParams.get('state'), cookie: r.headers.get('set-cookie').split(';')[0] };
  };
  const good = () => ({ iss: 'https://accounts.google.com', aud: app.cfg.googleClientId, exp: Math.floor(Date.now() / 1000) + 600, email: 'gina@example.com', email_verified: true, name: 'Gina G' });
  const finish = (b, extra = '') => fetch(`${base}/auth/google/callback?code=abc&state=${b.state}${extra}`, { ...noRedirect, headers: { cookie: b.cookie } });

  // New person: account created, signed in.
  claims = good();
  let b = await begin();
  let r = await finish(b);
  assert.equal(r.headers.get('location'), '/');
  const sess = r.headers.getSetCookie().find((c) => c.startsWith('rooms_session=')).split(';')[0];
  const me = await (await fetch(`${base}/api/me`, { headers: { cookie: sess } })).json();
  assert.equal(me.user.email, 'gina@example.com');
  assert.equal(me.user.name, 'Gina G');

  // Same email again: same account, not a duplicate.
  b = await begin();
  r = await finish(b);
  const sess2 = r.headers.getSetCookie().find((c) => c.startsWith('rooms_session=')).split(';')[0];
  assert.equal((await (await fetch(`${base}/api/me`, { headers: { cookie: sess2 } })).json()).user.id, me.user.id);

  // Bad answers all fail the same way and sign nobody in.
  const bads = [
    [{ email_verified: false }], [{ aud: 'someone-else' }], [{ iss: 'https://evil.example' }], [{ exp: 1 }], [{ email: 'not-an-email' }],
  ];
  for (const [patch] of bads) {
    claims = { ...good(), ...patch };
    b = await begin();
    r = await finish(b);
    assert.equal(r.headers.get('location'), '/?signin=failed', JSON.stringify(patch));
    assert.ok(!r.headers.getSetCookie().some((c) => c.startsWith('rooms_session=') && !/Max-Age=0/.test(c)));
  }
  // Wrong or missing browser cookie, reused state, and Google's own error.
  claims = good();
  b = await begin();
  assert.equal((await fetch(`${base}/auth/google/callback?code=abc&state=${b.state}`, noRedirect)).headers.get('location'), '/?signin=failed');
  b = await begin();
  await finish(b);
  assert.equal((await finish(b)).headers.get('location'), '/?signin=failed', 'a state works once');
  b = await begin();
  assert.equal((await finish(b, '&error=access_denied')).headers.get('location'), '/?signin=failed');

  // Deleting a Google account: confirm with Google first. A different Google account, or no confirmation, is refused.
  const post = (url, body, ck) => fetch(base + url, { method: 'POST', headers: { 'content-type': 'application/json', cookie: ck }, body: JSON.stringify(body) });
  assert.equal((await (await fetch(`${base}/api/account/delete-check`, { headers: { cookie: sess } })).json()).google, true);
  assert.equal((await post('/api/account/delete', { google: true }, sess)).status, 401);
  assert.equal((await post('/api/account/delete', { email: 'gina@example.com' }, sess)).status, 401, 'typing the email is not enough when Google sign-in is on');
  const beginDelete = async () => {
    const r2 = await fetch(`${base}/auth/google/start?for=delete`, { ...noRedirect, headers: { cookie: sess } });
    const loc = new URL(r2.headers.get('location'));
    assert.equal(loc.searchParams.get('login_hint'), 'gina@example.com');
    app.__nonce = loc.searchParams.get('nonce');
    return { state: loc.searchParams.get('state'), cookie: r2.headers.get('set-cookie').split(';')[0] + '; ' + sess };
  };
  claims = { ...good(), email: 'other@example.com' };
  r = await finish(await beginDelete());
  assert.equal(r.headers.get('location'), '/?delete=wrong_google');
  assert.ok(!r.headers.getSetCookie().some((c) => c.startsWith('rooms_session=')), 'confirming never signs anyone in');
  assert.equal((await post('/api/account/delete', { google: true }, sess)).status, 401);
  // The iPhone app: a Google account confirms with a one-use Google code, not Apple. A bad code or another Google account is refused.
  const beginApp = async () => {
    const r2 = await fetch(`${base}/auth/google/start?for=app`, noRedirect);
    const loc = new URL(r2.headers.get('location'));
    app.__nonce = loc.searchParams.get('nonce');
    return { state: loc.searchParams.get('state'), cookie: r2.headers.get('set-cookie').split(';')[0] };
  };
  const appCode = async () => new URL((await finish(await beginApp())).headers.get('location')).searchParams.get('code');
  claims = { ...good(), email: 'phil@example.com', name: 'Phil P' };
  const philIn = await post('/api/auth/google-app', { code: await appCode() }, '');
  assert.equal(philIn.status, 200);
  const phil = philIn.headers.getSetCookie().find((c) => c.startsWith('rooms_session=')).split(';')[0];
  const philMe = (await (await fetch(`${base}/api/me`, { headers: { cookie: phil } })).json()).user;
  assert.equal(philMe.has_apple, false); assert.equal(philMe.has_password, false);
  assert.equal((await post('/api/account/delete', { google_code: 'nope' }, phil)).status, 401);
  claims = good();
  assert.equal((await post('/api/account/delete', { google_code: await appCode() }, phil)).status, 401, 'another Google account cannot confirm');
  assert.equal((await (await fetch(`${base}/api/me`, { headers: { cookie: phil } })).json()).user.email, 'phil@example.com');
  claims = { ...good(), email: 'phil@example.com', name: 'Phil P' };
  const philCode = await appCode();
  assert.equal((await post('/api/account/delete', { google_code: philCode }, phil)).status, 200);
  assert.equal((await (await fetch(`${base}/api/me`, { headers: { cookie: phil } })).json()).user, null);
  assert.equal((await post('/api/account/delete', { google_code: philCode }, sess)).status, 401, 'a code works once');

  claims = good();
  r = await finish(await beginDelete());
  assert.equal(r.headers.get('location'), '/?delete=confirmed');
  assert.equal((await post('/api/account/delete', { google: true }, sess)).status, 200);
  assert.equal((await (await fetch(`${base}/api/me`, { headers: { cookie: sess } })).json()).user, null);

  app.cfg.googleClientId = ''; app.cfg.googleClientSecret = ''; app.cfg.googleFetch = null;
});

test('Apple sign-in: off without keys; with keys it makes its own client secret, checks the signed token, saves the first-time name, accepts a hidden relay email, and rejects bad answers', async () => {
  const crypto = await import('node:crypto');
  const noRedirect = { redirect: 'manual' };
  assert.equal((await (await fetch(`${base}/api/auth/options`)).json()).apple, false);
  assert.equal((await fetch(`${base}/auth/apple/start`, noRedirect)).headers.get('location'), '/?signin=off');

  const ec = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...rsa.publicKey.export({ format: 'jwk' }), kid: 'K1', alg: 'RS256', use: 'sig' };
  Object.assign(app.cfg, { appleClientId: 'com.example.web', appleTeamId: 'TEAM123456', appleKeyId: 'KEY1234567', applePrivateKey: ec.privateKey.export({ type: 'pkcs8', format: 'pem' }).replace(/\n/g, '\\n') });
  assert.equal((await (await fetch(`${base}/api/auth/options`)).json()).apple, true);

  let claims, secrets = [];
  const sign = (c, key = rsa.privateKey, kid = 'K1') => { const h = Buffer.from(JSON.stringify({ alg: 'RS256', kid })).toString('base64url'), b = Buffer.from(JSON.stringify(c)).toString('base64url'); return `${h}.${b}.${crypto.sign('sha256', Buffer.from(h + '.' + b), key).toString('base64url')}`; };
  app.cfg.appleFetch = async (url, o) => {
    if (url === 'https://appleid.apple.com/auth/keys') return { status: 200, text: JSON.stringify({ keys: [jwk] }) };
    assert.equal(url, 'https://appleid.apple.com/auth/token');
    const f = new URLSearchParams(o.body); assert.equal(f.get('grant_type'), 'authorization_code'); assert.equal(f.get('redirect_uri'), app.cfg.publicUrl + '/auth/apple/callback');
    secrets.push(f.get('client_secret'));
    return { status: 200, text: JSON.stringify({ id_token: sign({ ...claims, nonce: app.__anonce }, claims.__key || rsa.privateKey) }) };
  };
  const begin = async () => {
    const r = await fetch(`${base}/auth/apple/start`, noRedirect);
    const loc = new URL(r.headers.get('location'));
    assert.equal(loc.origin + loc.pathname, 'https://appleid.apple.com/auth/authorize');
    assert.equal(loc.searchParams.get('response_mode'), 'form_post'); assert.equal(loc.searchParams.get('scope'), 'name email'); assert.equal(loc.searchParams.get('client_id'), 'com.example.web');
    assert.equal(loc.searchParams.get('redirect_uri'), app.cfg.publicUrl + '/auth/apple/callback');
    app.__anonce = loc.searchParams.get('nonce');
    return { state: loc.searchParams.get('state'), cookie: r.headers.get('set-cookie').split(';')[0] };
  };
  const good = () => ({ iss: 'https://appleid.apple.com', aud: 'com.example.web', exp: Math.floor(Date.now() / 1000) + 600, sub: '001.abc', email: 'ann@example.com', email_verified: 'true' });
  const finish = (b, fields = {}) => fetch(`${base}/auth/apple/callback`, { ...noRedirect, method: 'POST', headers: { cookie: b.cookie, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ code: 'abc', state: b.state, ...fields }).toString() });
  const sessOf = (r) => r.headers.getSetCookie().find((c) => c.startsWith('rooms_session=') && !/Max-Age=0/.test(c))?.split(';')[0];
  const meOf = async (ck) => (await (await fetch(`${base}/api/me`, { headers: { cookie: ck } })).json()).user;

  // New person: Apple sends the name only now, as the "user" field. The account is made and signed in with that name.
  claims = good();
  let b = await begin();
  let r = await finish(b, { user: JSON.stringify({ name: { firstName: 'Ann', lastName: 'Lee' }, email: 'ann@example.com' }) });
  assert.equal(r.headers.get('location'), '/');
  const s1 = sessOf(r); const me = await meOf(s1);
  assert.equal(me.email, 'ann@example.com'); assert.equal(me.name, 'Ann Lee');
  // The client secret was made by the server from the .p8 key: ES256, for this Team, Key and Services ID, and it expires within six months.
  const [sh, sb, ss] = secrets[0].split('.'); const sh1 = JSON.parse(Buffer.from(sh, 'base64url')), sb1 = JSON.parse(Buffer.from(sb, 'base64url'));
  assert.equal(sh1.alg, 'ES256'); assert.equal(sh1.kid, 'KEY1234567'); assert.equal(sb1.iss, 'TEAM123456'); assert.equal(sb1.sub, 'com.example.web'); assert.equal(sb1.aud, 'https://appleid.apple.com');
  assert.ok(sb1.exp > Date.now() / 1000 && sb1.exp - sb1.iat <= 180 * 86400);
  assert.ok(crypto.verify('sha256', Buffer.from(sh + '.' + sb), { key: ec.publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(ss, 'base64url')), 'the secret is signed with the .p8 key');

  // Later sign-ins send no name: same account, found by Apple's id.
  b = await begin(); r = await finish(b);
  assert.equal((await meOf(sessOf(r))).id, me.id);
  // Even if the email changes, Apple's id still finds the account.
  claims = { ...good(), email: 'renamed@example.com' }; b = await begin(); r = await finish(b);
  assert.equal((await meOf(sessOf(r))).id, me.id);

  // A hidden email is a relay address: accepted as the email, and the name saved.
  claims = { ...good(), sub: '001.hid', email: 'x1y2z3@privaterelay.appleid.com', is_private_email: 'true' };
  b = await begin(); r = await finish(b, { user: JSON.stringify({ name: { firstName: 'Hidden' } }) });
  const hid = await meOf(sessOf(r)); assert.equal(hid.email, 'x1y2z3@privaterelay.appleid.com'); assert.equal(hid.name, 'Hidden');

  // An existing email/password account with the same email is linked, not duplicated.
  const sg = await fetch(`${base}/api/signup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'bob@example.com', name: 'Bob', password: 'correct horse battery' }) });
  const bob = (await sg.json()).user;
  claims = { ...good(), sub: '001.bob', email: 'bob@example.com' }; b = await begin(); r = await finish(b);
  assert.equal((await meOf(sessOf(r))).id, bob.id);

  // Bad answers all fail the same way and sign nobody in.
  const bads = [{ aud: 'someone-else' }, { iss: 'https://evil.example' }, { exp: 1 }, { sub: '' }, { __key: crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey }];
  for (const patch of bads) {
    claims = { ...good(), sub: '001.never', email: 'never@example.com', ...patch };
    b = await begin(); r = await finish(b);
    assert.equal(r.headers.get('location'), '/?signin=failed', JSON.stringify(Object.keys(patch)));
    assert.ok(!sessOf(r));
  }
  claims = { ...good(), sub: '001.mail', email: 'a@b.c', email_verified: 'false' }; b = await begin(); r = await finish(b);
  assert.equal(r.headers.get('location'), '/?signin=failed', 'no usable email and no known Apple id');
  claims = good();
  b = await begin();
  assert.equal((await fetch(`${base}/auth/apple/callback`, { ...noRedirect, method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `code=abc&state=${b.state}` })).headers.get('location'), '/?signin=failed', 'no browser cookie');
  b = await begin(); await finish(b);
  assert.equal((await finish(b)).headers.get('location'), '/?signin=failed', 'a state works once');
  b = await begin();
  assert.equal((await finish(b, { error: 'user_cancelled_authorize' })).headers.get('location'), '/?signin=failed');
  // Google and email sign-in are untouched.
  assert.equal((await (await fetch(`${base}/api/auth/options`)).json()).google, false);
  assert.equal((await fetch(`${base}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'bob@example.com', password: 'correct horse battery' }) })).status, 200);

  for (const k of ['appleClientId', 'appleTeamId', 'appleKeyId', 'applePrivateKey']) app.cfg[k] = ''; app.cfg.appleFetch = null;
});

test('Security: pages carry hardening headers; too many sign-in attempts from one address are slowed; unknown emails cost the same as wrong passwords', async () => {
  const page = await fetch(`${base}/`);
  assert.equal(page.headers.get('x-frame-options'), 'DENY');
  assert.match(page.headers.get('permissions-policy'), /camera=\(\)/);
  assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal(page.headers.get('x-content-type-options'), 'nosniff');

  const post = (p, b) => fetch(`${base}${p}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
  const wrong = await post('/api/login', { email: 'nobody@example.com', password: 'whatever-123' });
  assert.equal(wrong.status, 401);
  assert.equal((await wrong.json()).error.code, 'bad_login');

  app.cfg.authAttempts = 1;
  await post('/api/login', { email: 'x@example.com', password: 'y' });
  const limited = await post('/api/login', { email: 'x@example.com', password: 'y' });
  assert.equal(limited.status, 429);
  assert.equal((await post('/api/password/forgot', { email: 'x@example.com' })).status, 429);
  app.cfg.authAttempts = 1_000_000;
});

test('Security: sign-in limits count each visitor by the address Cloudflare reports, not by a header anyone can type', async () => {
  const post = (b, h) => fetch(`${base}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify(b) });
  app.cfg.authAttempts = 1;
  const a = { 'cf-connecting-ip': '203.0.113.10' }, b = { 'cf-connecting-ip': '203.0.113.11' };
  await post({ email: 'a@example.com', password: 'x' }, a);
  assert.equal((await post({ email: 'a@example.com', password: 'x' }, a)).status, 429, 'same visitor is limited');
  assert.equal((await post({ email: 'a@example.com', password: 'x' }, b)).status, 401, 'a different visitor is not');
  // Typing a different X-Forwarded-For does not get around the limit.
  assert.equal((await post({ email: 'a@example.com', password: 'x' }, { ...a, 'x-forwarded-for': '198.51.100.99' })).status, 429);
  app.cfg.authAttempts = 1_000_000;
});

test('SEO basics: robots.txt, sitemap and llms.txt are real files; private and unknown addresses are kept out of search', async () => {
  const robots = await fetch(`${base}/robots.txt`);
  assert.match(robots.headers.get('content-type'), /^text\/plain/);
  const rt = await robots.text();
  assert.match(rt, /^User-agent: \*/);
  assert.match(rt, /Disallow: \/api\//);
  assert.ok(rt.includes(`Sitemap: ${base}/sitemap.xml`));
  const sm = await fetch(`${base}/sitemap.xml`);
  assert.match(sm.headers.get('content-type'), /xml/);
  assert.ok((await sm.text()).includes(`<loc>${base}/</loc>`));
  const llms = await (await fetch(`${base}/llms.txt`)).text();
  assert.match(llms, /^# 2Bot2\n\n> /);
  const home = await fetch(`${base}/`);
  assert.equal(home.status, 200);
  assert.equal(home.headers.get('x-robots-tag'), null);
  for (const u of ['/room/abc', '/join/abc', '/reset']) {
    const r = await fetch(base + u);
    assert.equal(r.status, 200, u);
    assert.equal(r.headers.get('x-robots-tag'), 'noindex', u);
  }
  const missing = await fetch(`${base}/no-such-page`);
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get('x-robots-tag'), 'noindex');
  assert.equal((await fetch(`${base}/api/me`)).headers.get('x-robots-tag'), 'noindex');
  for (const u of ['/privacy', '/terms', '/support']) assert.ok(!(await (await fetch(base + u)).text()).includes('openclawt800'), u);
});

test('SEO content: the home page carries its title, description, canonical, share tags, structured data and plain text; info pages are indexable', async () => {
  const html = await (await fetch(`${base}/`)).text();
  assert.ok(html.includes('<title>2Bot2: AI Chat Room for You and All Your AIs</title>'));
  assert.match(html, /<meta name="description" content="2Bot2 \(2Bot2\.com\) is a shared AI chat room\. Bring the AI assistants/);
  assert.ok(html.includes(`<link rel="canonical" href="${base}/">`));
  assert.ok(html.includes(`<meta property="og:image" content="${base}/logos/share.png">`));
  assert.ok(html.includes('summary_large_image') && !html.includes('{{SITE}}'));
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)[1]);
  assert.deepEqual(ld['@graph'].map((x) => x['@type']), ['Organization', 'WebSite', 'SoftwareApplication']);
  assert.match(html, /<article class="seo">\s*<h1>One group chat for you and all your AIs\.<\/h1>/);
  const img = await fetch(`${base}/logos/share.png`);
  assert.equal(img.status, 200);
  const sm = await (await fetch(`${base}/sitemap.xml`)).text();
  for (const u of ['docs', 'support', 'privacy', 'terms']) {
    const page = await (await fetch(`${base}/${u}`)).text();
    assert.ok(!/noindex/.test(page), u);
    assert.ok(page.includes(`<link rel="canonical" href="${base}/${u}">`) && /<meta name="description"/.test(page), u);
    assert.ok(sm.includes(`<loc>${base}/${u}</loc>`), u);
  }
});

test('The ChatGPT group chat alternative page is live, indexable, in the sitemap, and linked from the home page', async () => {
  const r = await fetch(`${base}/chatgpt-group-chat-alternative`);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('x-robots-tag'), null);
  const page = await r.text();
  assert.ok(page.includes('<title>ChatGPT Group Chat Alternative | 2Bot2</title>'));
  assert.ok(page.includes('<h1>A ChatGPT group chat alternative</h1>'));
  assert.ok(!/noindex/.test(page) && !page.includes('—') && !page.includes('{{SITE}}'));
  const desc = page.match(/<meta name="description" content="([^"]+)"/)[1];
  assert.ok(desc.length < 160, String(desc.length));
  assert.ok((await (await fetch(`${base}/sitemap.xml`)).text()).includes(`<loc>${base}/chatgpt-group-chat-alternative</loc>`));
  assert.ok((await (await fetch(`${base}/`)).text()).includes('<a href="/chatgpt-group-chat-alternative">ChatGPT group chat alternative</a>'));
});

test('The five topic pages are live, indexable, in the sitemap, linked to each other, and keep to the brief', async () => {
  const pages = {
    'compare-ai-models': ['Compare ChatGPT, Claude, Gemini and Grok | 2Bot2', 'Ask every AI the same question. Compare their answers in one chat.'],
    'best-ai-for-each-task': ['Use the Best AI for Each Task in One Room | 2Bot2', 'The right AI for each job, in one conversation.'],
    'ai-second-opinion': ['Get a Second Opinion from Another AI | 2Bot2', 'Do not trust one AI. Get a second opinion.'],
    'all-ai-assistants-one-place': ['All Your AI Assistants in One Place | 2Bot2', 'Stop copy-pasting between tabs.'],
    'ai-group-chat': ['Group Chat with Multiple AIs | 2Bot2', 'One room for you, your people, and all your AIs.'],
  };
  const sm = await (await fetch(`${base}/sitemap.xml`)).text();
  for (const [slug, [title, h1]] of Object.entries(pages)) {
    const r = await fetch(`${base}/${slug}`);
    assert.equal(r.status, 200, slug);
    assert.equal(r.headers.get('x-robots-tag'), null, slug);
    const page = await r.text();
    assert.ok(page.includes(`<title>${title}</title>`), slug);
    assert.ok(page.includes(`<h1>${h1}</h1>`) && page.match(/<h1>/g).length === 1, slug);
    assert.ok(!/noindex/.test(page) && !page.includes('\u2014') && !page.includes('\u2013') && !page.includes('{{SITE}}'), slug);
    assert.ok(page.includes(`<link rel="canonical" href="${base}/${slug}">`), slug);
    assert.ok(page.match(/<meta name="description" content="([^"]+)"/)[1].length < 160, slug);
    assert.ok(page.includes('<a href="/">Create a free room</a>') && page.includes('<a href="/pricing">pricing</a>'), slug);
    assert.ok(!/\$\d/.test(page), 'no prices on ' + slug);
    assert.ok(!/LocalBusiness|PostalAddress/.test(page), slug);
    for (const other of Object.keys(pages)) if (other !== slug) assert.ok(page.includes(`href="/${other}"`), `${slug} links to ${other}`);
    assert.ok(sm.includes(`<loc>${base}/${slug}</loc>`), slug);
  }
});

test('Shared files reach assistants as short-lived links: the link opens the file without signing in, and stops working when it expires or the file is deleted', async () => {
  const ed = await newPerson('Ed');
  const room = (await ed.post('/api/rooms', { name: 'Files' })).body.room;
  const bot = await connect(ed, 'other', 'Helper');
  await bot.bot.tool('rooms_hello');
  await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: bot.id });
  const joined = await bot.bot.tool('rooms_join', { room: room.id });
  const bytes = Buffer.from('name,qty\nwidget,3\n');
  const up = await fetch(`${base}/api/rooms/${room.id}/files`, { method: 'POST', headers: { cookie: ed.cookie(), 'content-type': 'text/csv', 'x-file-name': 'parts.csv', 'x-caption': encodeURIComponent('the parts list') }, body: bytes });
  assert.equal(up.status, 200);
  const got = await bot.bot.tool('rooms_read', { room: room.id, after_id: joined.data.last_id });
  const m = got.data.messages.find((x) => x.attachments);
  assert.equal(m.text, 'the parts list', 'the caption is the message text');
  const att = m.attachments[0];
  assert.deepEqual([att.name, att.type, att.size, att.image, att.link_expires_in_minutes], ['parts.csv', 'application/octet-stream', bytes.length, false, 30]);
  assert.ok(att.link.startsWith(`${base}/f/`));
  // No cookie, no token header: the link alone opens it.
  const file = await fetch(att.link);
  assert.equal(file.status, 200);
  assert.equal(file.headers.get('x-robots-tag'), 'noindex');
  assert.match(file.headers.get('content-disposition'), /^attachment/);
  assert.equal(await file.text(), bytes.toString());
  // A changed or made-up link opens nothing.
  assert.equal((await fetch(att.link.slice(0, -3) + 'AAA')).status, 404);
  assert.equal((await fetch(`${base}/f/nonsense`)).status, 404);
  // Messages with no file look as they always did.
  await ed.post(`/api/rooms/${room.id}/messages`, { text: 'plain' });
  const plain = (await bot.bot.tool('rooms_read', { room: room.id })).data.messages.find((x) => x.text === 'plain');
  assert.equal(plain.attachments, undefined);
  // Deleting the message removes the file, and the link dies with it.
  assert.equal((await ed.post(`/api/rooms/${room.id}/messages/${m.id}/delete`)).status, 200);
  assert.equal((await fetch(att.link)).status, 404);
});

test('room notes: any member writes them; assistants get them on joining and once more when they change; long notes refused', async () => {
  const ed = await newPerson('Ed'), ann = await newPerson('Ann');
  const room = (await ed.post('/api/rooms', { name: 'Notes' })).body.room;
  const link = (await ed.post(`/api/rooms/${room.id}/invite-link`)).body.url;
  await ann.post('/api/join', { code: link.split('/join/')[1] });
  assert.equal((await ann.put(`/api/rooms/${room.id}/notes`, { text: 'Budget is $500.\nShip by Friday.' })).status, 200, 'a member, not only the owner, can write');
  const view = (await ed.get(`/api/rooms/${room.id}`)).body;
  assert.equal(view.room.notes.text, 'Budget is $500.\nShip by Friday.');
  assert.equal(view.room.notes.updated_by, 'Ann');
  assert.ok(view.messages.some((m) => m.kind === 'system' && m.text === 'Ann updated the room notes.'));
  assert.equal((await ed.put(`/api/rooms/${room.id}/notes`, { text: 'x'.repeat(6001) })).status, 400);
  const outsider = await newPerson('Out');
  assert.equal((await outsider.put(`/api/rooms/${room.id}/notes`, { text: 'hi' })).status, 404);

  const a = await connect(ed, 'other', 'Helper');
  await a.bot.tool('rooms_hello');
  await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: a.id });
  const joined = await a.bot.tool('rooms_join', { room: room.id });
  assert.equal(joined.data.room_notes.text, 'Budget is $500.\nShip by Friday.', 'notes arrive with the join');
  assert.match(joined.data.meeting.room_notes, /Only people edit the notes/);
  let r = await a.bot.tool('rooms_read', { room: room.id });
  assert.equal(r.data.room_notes_changed, undefined, 'unchanged notes are not sent again');
  await ed.put(`/api/rooms/${room.id}/notes`, { text: 'Budget is $800.' });
  r = await a.bot.tool('rooms_read', { room: room.id });
  assert.equal(r.data.room_notes_changed.text, 'Budget is $800.');
  assert.equal(r.data.room_notes_changed.updated_by, 'Ed');
  r = await a.bot.tool('rooms_read', { room: room.id });
  assert.equal(r.data.room_notes_changed, undefined, 'handed over once');
  await ed.put(`/api/rooms/${room.id}/notes`, { text: '' });
  r = await a.bot.tool('rooms_wait', { room: room.id, timeout_s: 1 });
  assert.deepEqual(r.data.room_notes_changed, { text: '', cleared: true });
  assert.equal((await ed.get(`/api/rooms/${room.id}`)).body.room.notes, null);
});

test('quiet room: owner only; assistants wake and may post only when a person @mentions them or writes @all; one hello after Summon', async () => {
  const ed = await newPerson('Ed'), ann = await newPerson('Ann');
  const room = (await ed.post('/api/rooms', { name: 'Quiet' })).body.room;
  const link = (await ed.post(`/api/rooms/${room.id}/invite-link`)).body.url;
  await ann.post('/api/join', { code: link.split('/join/')[1] });
  assert.equal((await ann.post(`/api/rooms/${room.id}/quiet`, { on: true })).status, 403);
  assert.equal((await ed.post(`/api/rooms/${room.id}/quiet`, { on: true })).body.quiet, true);
  assert.equal((await ed.get(`/api/rooms/${room.id}`)).body.room.quiet, true);

  const seat = async (label) => {
    const a = await connect(ed, 'other', label);
    await a.bot.tool('rooms_hello');
    await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: a.id });
    const j = await a.bot.tool('rooms_join', { room: room.id });
    assert.equal(j.data.quiet_room, true);
    assert.match(j.data.meeting.quiet_room, /quiet room/);
    return a;
  };
  const dot = await seat('Dot'), muse = await seat('Muse');
  const post = (a, text) => a.bot.tool('rooms_post', { room: room.id, text });
  const say = (text) => ed.post(`/api/rooms/${room.id}/messages`, { text });
  const wait = (a, s) => a.bot.tool('rooms_wait', { room: room.id, timeout_s: s });
  await new Promise((r) => setTimeout(r, 1100));
  assert.equal((await post(dot, 'Hello, Dot here.')).ok, true, 'one hello after Summon is allowed');
  await new Promise((r) => setTimeout(r, 1100));
  const second = await post(dot, 'Anything else?');
  assert.equal(second.ok, false);
  assert.match(second.text, /quiet room/);
  assert.equal((await post(muse, 'Hi, Muse here.')).ok, true, 'each assistant gets its own hello');
  await Promise.all([dot, muse].map((a) => a.bot.tool('rooms_read', { room: room.id })));

  // A plain message wakes nobody and does not let anyone post.
  let w = [wait(dot, 1), wait(muse, 1)];
  await say('just thinking out loud');
  let [d, m] = await Promise.all(w);
  assert.equal(d.data.timed_out, true, 'not woken in a quiet room');
  assert.equal(m.data.timed_out, true);
  assert.equal((await post(muse, 'I have thoughts.')).ok, false);

  // @Dot wakes Dot only, and lets Dot answer once.
  w = [wait(dot, 5), wait(muse, 1)];
  await say('@Dot what do you think?');
  [d, m] = await Promise.all(w);
  assert.equal(d.data.timed_out, false);
  assert.equal(m.data.timed_out, true);
  await new Promise((r) => setTimeout(r, 1100));
  assert.equal((await post(dot, 'I think yes.')).ok, true);
  await new Promise((r) => setTimeout(r, 1100));
  assert.equal((await post(dot, 'And another thing.')).ok, false, 'one mention, then quiet again');

  // @all wakes everyone.
  w = [wait(dot, 5), wait(muse, 5)];
  await say('@all quick vote please');
  [d, m] = await Promise.all(w);
  assert.equal(d.data.timed_out, false);
  assert.equal(m.data.timed_out, false);
  assert.equal((await post(muse, 'Yes.')).ok, true);

  // Off again: everything goes back to normal.
  await ed.post(`/api/rooms/${room.id}/quiet`, { on: false });
  await Promise.all([dot, muse].map((a) => a.bot.tool('rooms_read', { room: room.id })));
  w = [wait(muse, 5)];
  await say('anyone?');
  [m] = await Promise.all(w);
  assert.equal(m.data.timed_out, false);
  await new Promise((r) => setTimeout(r, 1100));
  assert.equal((await post(muse, 'Me.')).ok, true);
  const texts = (await ed.get(`/api/rooms/${room.id}`)).body.messages.map((x) => x.text);
  assert.ok(texts.includes('Quiet room is on. Assistants answer only when someone @mentions them, or writes @all.'));
  assert.ok(texts.includes('Quiet room is off. Assistants can answer any message again.'));
});

test('Claude card links to the plain sign-up page, never a referral link (Anthropic Guest Pass Terms forbid site-wide sharing)', async () => {
  const ed = await newPerson('Ed');
  const claude = (await ed.get('/api/providers')).body.providers.find((p) => p.id === 'claude');
  assert.equal(claude.signup, 'https://claude.ai/signup');
  assert.equal(claude.referral, false);
});

test('readiness lights are for listed accounts only: /api/me says diagnostics true just for them', async () => {
  const ed = await newPerson('Ed'), ann = await newPerson('Ann');
  const email = (await ed.get('/api/me')).body.user.email;
  const before = app.cfg.diagnosticEmails;
  app.cfg.diagnosticEmails = [email];
  assert.equal((await ed.get('/api/me')).body.user.diagnostics, true);
  assert.equal((await ann.get('/api/me')).body.user.diagnostics, false);
  app.cfg.diagnosticEmails = before;
});

test('favicon: ICO and PNG icons are real images at stable addresses, declared in the head of every public page, not blocked by robots.txt', async () => {
  const want = { '/favicon.ico': 'image/x-icon', '/icon-192.png': 'image/png', '/apple-touch-icon.png': 'image/png' };
  for (const [u, type] of Object.entries(want)) {
    const r = await fetch(base + u);
    assert.equal(r.status, 200, u);
    assert.equal(r.headers.get('content-type'), type, u);
    const buf = Buffer.from(await r.arrayBuffer());
    if (type === 'image/png') assert.equal(buf.subarray(1, 4).toString(), 'PNG', u);
    else assert.deepEqual([...buf.subarray(0, 4)], [0, 0, 1, 0], 'ICO header');
  }
  for (const page of ['/', '/docs', '/privacy', '/chatgpt-group-chat-alternative']) {
    const html = await (await fetch(base + page)).text();
    assert.ok(html.includes('<link rel="icon" href="/favicon.ico" sizes="48x48">'), page);
    assert.ok(html.includes('<link rel="icon" href="/icon-192.png" type="image/png" sizes="192x192">'), page);
    assert.ok(html.includes('<link rel="apple-touch-icon" href="/apple-touch-icon.png">'), page);
    assert.ok(!/rel="icon"[^>]*svg/.test(html), 'no SVG favicon left: ' + page);
  }
  const robots = await (await fetch(`${base}/robots.txt`)).text();
  for (const u of Object.keys(want)) assert.ok(!robots.split('\n').some((l) => l.startsWith('Disallow:') && u.startsWith(l.slice(9).trim()) && l.slice(9).trim() !== ''), u);
});

test('API assistants are open to every account by default', async () => {
  const ann = await newPerson('Ann');
  const list = (await ann.get('/api/providers')).body.providers;
  assert.equal(list.filter((p) => p.group === 'api').length, 7);
});

test('the QR code maker used by the Share dialog is served as a script', async () => {
  const r = await fetch(`${base}/qr.js`);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /javascript/);
  assert.match(await r.text(), /export function qrMatrix/);
});

test('shared theme: a Pro owner\'s look is offered to guests; owner only; stops when sharing is off or the owner is not on Pro', async () => {
  const ed = await newPerson('ThemeEd'), guest = await newPerson('ThemeGuest');
  const me = (await ed.get('/api/me')).body.user;
  app.db.run("UPDATE users SET plan_comp = 'pro' WHERE id = ?", me.id);
  const room = (await ed.post('/api/rooms', { name: 'Looks' })).body.room;
  const link = (await ed.post(`/api/rooms/${room.id}/invite-link`, {})).body.url;
  assert.equal((await guest.post('/api/join', { code: link.split('/join/')[1] })).status, 200);
  const seen = async (p) => (await p.get(`/api/rooms/${room.id}`)).body.room.theme;
  assert.equal(await seen(guest), null, 'nothing before the owner reports a look');
  assert.equal((await guest.post(`/api/rooms/${room.id}/theme`, { theme: 'horror' })).status, 403, 'guests cannot set it');
  assert.equal((await ed.post(`/api/rooms/${room.id}/theme`, { theme: 'bogus' })).body.theme, null, 'unknown looks are ignored');
  assert.equal((await ed.post(`/api/rooms/${room.id}/theme`, { theme: 'horror' })).body.theme, 'horror');
  assert.deepEqual(await seen(guest), { name: 'horror', by: 'ThemeEd' });
  assert.equal((await ed.post(`/api/rooms/${room.id}/theme`, { theme: 'neon' })).body.theme, 'neon');
  assert.equal((await ed.post(`/api/rooms/${room.id}/theme`, { theme: 'heroes' })).body.theme, null, 'a private theme is not shared by an account that was not given it');
  assert.equal((await ed.post(`/api/rooms/${room.id}/theme`, { theme: 'neon' })).body.theme, 'neon');
  assert.equal((await seen(guest)).name, 'neon');
  assert.equal((await guest.post(`/api/rooms/${room.id}/theme-share`, { on: false })).status, 403, 'only the owner turns sharing off');
  await ed.post(`/api/rooms/${room.id}/theme-share`, { on: false });
  assert.equal(await seen(guest), null, 'sharing off');
  assert.equal((await ed.get(`/api/rooms/${room.id}`)).body.room.theme_share, false);
  await ed.post(`/api/rooms/${room.id}/theme-share`, { on: true });
  assert.equal((await seen(guest)).name, 'neon');
  app.db.run("UPDATE users SET plan_comp = NULL WHERE id = ?", me.id);
  assert.equal(await seen(guest), null, 'the owner is no longer on Pro');
  assert.equal((await ed.post(`/api/rooms/${room.id}/theme`, { theme: 'tokyo' })).body.theme, null, 'a non-Pro owner stores nothing');
});

test('two people with the same assistant name: a plain @Claude goes to the sender\'s own; "@Claude (Maria)" goes to hers; messages and the roster say whose is whose', async () => {
  const ed = await newPerson('Ed'), maria = await newPerson('Maria');
  const room = (await ed.post('/api/rooms', { name: 'Twins' })).body.room;
  const link = (await ed.post(`/api/rooms/${room.id}/invite-link`)).body.url;
  assert.equal((await maria.post('/api/join', { code: link.split('/join/')[1] })).status, 200);
  const seat = async (p, label) => {
    const a = await connect(p, 'other', label);
    await a.bot.tool('rooms_hello');
    const s = await p.post(`/api/rooms/${room.id}/summon`, { connection_id: a.id });
    await a.bot.tool('rooms_join', { room: room.id, invitation_id: s.body.invitation.id });
    return a;
  };
  const eds = await seat(ed, 'Claude'), marias = await seat(maria, 'Claude');
  const catchUp = () => Promise.all([eds, marias].map((a) => a.bot.tool('rooms_read', { room: room.id })));
  const wait = (a, s) => a.bot.tool('rooms_wait', { room: room.id, timeout_s: s });
  await catchUp();
  // Ed writes a plain @Claude: only his own is woken.
  let w = [wait(eds, 5), wait(marias, 1)];
  await ed.post(`/api/rooms/${room.id}/messages`, { text: '@Claude are you there?' });
  let [a, b] = await Promise.all(w);
  assert.equal(a.data.timed_out, false, "Ed's Claude is woken");
  assert.equal(b.data.timed_out, true, "Maria's Claude is not");
  await catchUp();
  // Ed asks for hers by owner.
  w = [wait(eds, 1), wait(marias, 5)];
  await ed.post(`/api/rooms/${room.id}/messages`, { text: '@Claude (Maria) and you?' });
  [a, b] = await Promise.all(w);
  assert.equal(b.data.timed_out, false, "Maria's Claude is woken");
  assert.equal(a.data.timed_out, true, "Ed's Claude is not");
  await catchUp();
  // Maria's plain @Claude reaches hers, not Ed's.
  w = [wait(eds, 1), wait(marias, 5)];
  await maria.post(`/api/rooms/${room.id}/messages`, { text: '@Claude hello' });
  [a, b] = await Promise.all(w);
  assert.equal(b.data.timed_out, false);
  assert.equal(a.data.timed_out, true);
  // The assistant's own messages say whose it is, and the roster says who owns each of the others.
  await marias.bot.tool('rooms_post', { room: room.id, text: 'Hi from Maria\'s Claude' });
  const view = (await ed.get(`/api/rooms/${room.id}`)).body;
  const posted = view.messages.filter((m) => m.kind === 'agent').at(-1);
  assert.equal(posted.owner, 'Maria');
  assert.ok(posted.owner_id);
  assert.equal(view.other_agents.length, 1);
  assert.equal(view.other_agents[0].owner_id, posted.owner_id);
});

test('per-AI guides: public pages with Computer, iPhone and Android sections, a plan line and a last-checked date, and no private link', async () => {
  const ed = await newPerson('Ed');
  const list = (await ed.get('/api/providers')).body.providers;
  for (const [slug, id, word] of [['claude', 'claude', 'Claude'], ['chatgpt', 'chatgpt_dot', 'ChatGPT'], ['gemini', 'gemini_spark', 'Gemini'], ['grok', 'grok_bot', 'Grok'],
    ['muse', 'meta_muse', 'Muse'], ['cursor', 'cursor', 'Cursor'], ['deepseek', 'deepseek', 'DeepSeek'], ['copilot', 'copilot', 'Copilot'], ['kimi', 'kimi', 'Kimi'], ['perplexity', 'perplexity', 'Perplexity'], ['qwen', 'qwen', 'Qwen']]) {
    const r = await fetch(`${base}/guides/${slug}`);
    assert.equal(r.status, 200, slug);
    const html = await r.text();
    assert.ok(html.includes(`<h1>Connect ${word}</h1>`), slug);
    for (const part of ['Computer (Windows or Mac)', 'iPhone', 'Android', 'What you need:', 'Where you add it:', 'Last checked ', 'If it does not work', 'Not confirmed yet']) assert.ok(html.includes(part), `${slug} has ${part}`);
    assert.ok(!html.includes('/mcp/c/'), 'no private link on a public page');
    const p = list.find((x) => x.id === id);
    assert.equal(p.guide.url, `/guides/${slug}`);
    assert.match(p.guide.checked, /^\d{4}-\d{2}-\d{2}$/);
    const made = await ed.post('/api/connections', { provider: id, label: word + ' guide' });
    assert.equal(made.status, 200);
    const gstep = made.body.setup.find((x) => x.link); // the guide step; Cursor and Kimi lead with the one-paste message before it
    assert.ok(gstep.copy.includes('/mcp') && gstep.link.href === `/guides/${slug}`, id + ' setup links to its guide and carries the private link');
  }
  assert.equal((await fetch(`${base}/guides/nope`)).status, 404);
  assert.ok((await (await fetch(`${base}/sitemap.xml`)).text()).includes(`<loc>${base}/guides/claude</loc>`));
});

test('guide screenshots: every picture a guide shows is served as a PNG, and the Perplexity guide covers Computer mode, Connect and the stay message', async () => {
  const html = await (await fetch(`${base}/guides/perplexity`)).text();
  const shots = [...html.matchAll(/<img class="gshot" src="([^"]+)" alt="([^"]+)" width="(\d+)" height="(\d+)"/g)];
  assert.equal(shots.length, 5, 'five screenshots in the Perplexity guide (the Authentication: None step was added)');
  for (const [, src, alt] of shots) {
    assert.ok(alt.length > 10, 'each picture has a real description');
    const r = await fetch(`${base}${src}`);
    assert.equal(r.status, 200, src);
    assert.equal(r.headers.get('content-type'), 'image/png', src);
  }
  for (const part of ['Computer chat', 'Press Connect', 'join and stay', 'paid Perplexity plan']) assert.ok(html.includes(part) || html.includes(part.toLowerCase()), `Perplexity guide mentions ${part}`);
  assert.ok(!html.includes('/mcp/c/'), 'no private link');
});

test('pdf text: reads browser-printed (font-mapped) and ASCII85 PDFs', async () => {
  const { pdfText } = await import('../src/pdf.js');
  const fs = await import('node:fs');
  const a = pdfText(fs.readFileSync(new URL('./fixtures/chrome.pdf', import.meta.url)));
  assert.match(a, /Immunization Record/); assert.match(a, /Jane Doe/);
  const b = pdfText(fs.readFileSync(new URL('./fixtures/reportlab.pdf', import.meta.url)));
  assert.match(b, /Hello reportlab/); assert.match(b, /Second line/);
});

test('wallpapers: the loop video is served with byte ranges (Safari needs them) and the pictures are cached', async () => {
  const full = await fetch(base + '/wallpapers/blvdloop.mp4');
  assert.equal(full.status, 200); assert.equal(full.headers.get('content-type'), 'video/mp4');
  const total = (await full.arrayBuffer()).byteLength; assert.ok(total > 100000);
  const part = await fetch(base + '/wallpapers/blvdloop.mp4', { headers: { range: 'bytes=0-99' } });
  assert.equal(part.status, 206); assert.equal(part.headers.get('content-range'), `bytes 0-99/${total}`);
  assert.equal((await part.arrayBuffer()).byteLength, 100);
  const bad = await fetch(base + '/wallpapers/blvdloop.mp4', { headers: { range: `bytes=${total + 5}-` } });
  assert.equal(bad.status, 416);
  for (const n of ['blvd', 'dawn', 'blvdphone', 'skyline', 'marinaph', 'blvd-thumb']) {
    const r = await fetch(base + `/wallpapers/${n}.webp`); assert.equal(r.status, 200, n); assert.match(r.headers.get('cache-control'), /max-age/);
  }
});

test('Plus chat sharing (testing accounts first): a coworker joins by link, the same AI answers them, the owner pays and can remove them', async () => {
  const owner = await newPerson('ShareOwner'), mate = await newPerson('ShareMate');
  const me = (await owner.get('/api/me')).body.user;
  app.cfg.proKeys = { openai: 'sk-o', anthropic: '', google: '', xai: '' }; app.cfg.plusVerify = false;
  app.db.run('UPDATE users SET beta_themes = 1 WHERE id = ?', me.id);
  const seen = [];
  app.cfg.apiFetch = async (url, o) => { seen.push(String(o?.body || '')); return { status: 200, text: JSON.stringify({ choices: [{ message: { content: 'answer ' + seen.length } }] }) }; };
  const waitFor = async (fn, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
  const open = (await owner.get('/api/plus')).body, room = open.room_id;
  assert.deepEqual(open.share, { people: [], limit: 5 });
  await owner.post(`/api/rooms/${room}/messages`, { text: 'owner question' });
  assert.ok(await waitFor(() => seen.length === 1));
  const link = (await owner.post(`/api/rooms/${room}/invite-link`, {})).body.url;
  const code = link.split('/join/')[1];
  assert.equal((await mate.post('/api/join', { code })).status, 200);
  const listed = (await mate.get('/api/rooms')).body.rooms.find((r) => r.id === room);
  assert.equal(listed.name, 'Shared AI chat');
  assert.ok(!(await owner.get('/api/rooms')).body.rooms.some((r) => r.id === room), 'still not a room for the owner');
  await mate.post(`/api/rooms/${room}/messages`, { text: 'coworker question' });
  assert.ok(await waitFor(() => seen.length === 2), 'the same AI answers the coworker');
  assert.ok(seen[1].includes('shared with their coworkers') && seen[1].includes('ShareMate'));
  assert.equal((await owner.get('/api/plus')).body.usage.used_today, 2, 'both replies count against the owner');
  // Guests cannot invite others, open it through the Plus screen, or see the owner's other chats.
  assert.equal((await mate.post(`/api/rooms/${room}/invite-link`, {})).body.error.code, 'not_owner');
  assert.equal((await mate.get(`/api/plus?chat=${room}`)).status >= 400, true);
  const other = (await owner.post('/api/plus/new', {})).body.room_id;
  assert.notEqual(other, room, 'New chat is a fresh private one');
  assert.equal((await mate.get(`/api/rooms/${other}`)).status, 404);
  // Removing them ends it, and the old link stops working.
  const id = (await owner.get(`/api/plus?chat=${room}`)).body.share.people[0].id;
  assert.equal((await owner.post(`/api/rooms/${room}/members/${id}/remove`, {})).status, 200);
  assert.equal((await mate.get(`/api/rooms/${room}`)).status, 404);
  assert.equal((await mate.post('/api/join', { code })).body.error.code, 'bad_invite');
  // Accounts that are not testing it cannot share a chat.
  app.db.run('UPDATE users SET beta_themes = 0 WHERE id = ?', me.id);
  app.cfg.apiFetch = null; app.cfg.proKeys = { openai: '', anthropic: '', google: '', xai: '' };
});
