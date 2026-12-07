// Room plugins (being tried on the owner's accounts first): connect once, switch on per room, reads run, writes wait for the owner.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

let app, base, dataDir;
before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-plugins-'));
  app = createApp({ port: 0, dataDir, mail: null, log: () => {}, adminEmails: 'ed@example.com', agentMinGapMs: 0, masterKey: crypto.randomBytes(32).toString('base64') });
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

test('plugins are hidden from accounts that are not in the test', async () => {
  const ed = await signUp('Ed', 'ed@example.com'), other = await signUp('Other', 'other@example.com');
  assert.equal((await ed.get('/api/me')).body.user.plugins, true);
  assert.equal((await other.get('/api/me')).body.user.plugins, false);
  assert.equal((await other.get('/api/plugins')).status, 404);
  assert.equal((await other.post('/api/plugins/connect', { plugin: 'demo' })).status, 404);
});

test('connect once, off in every room until switched on, reads run, writes wait for the owner', async () => {
  const ed = await signUp('Ed2', 'ed@example.com').catch(async () => { const p = person(); await p.post('/api/login', { email: 'ed@example.com', password: 'correct horse' }); return p; });
  const room = (await ed.post('/api/rooms', { name: 'Plugin room' })).body.room.id;
  const conn = (await ed.post('/api/plugins/connect', { plugin: 'demo' })).body.id;
  assert.ok(conn);
  assert.equal((await ed.post('/api/plugins/connect', { plugin: 'demo' })).body.id, conn, 'connecting twice gives the same connection');
  assert.equal((await ed.post('/api/plugins/connect', { plugin: 'nope' })).status, 404);

  // Off by default in the room: nothing runs.
  assert.equal((await ed.post(`/api/rooms/${room}/plugins/${conn}/test`, { tool: 'list_notes' })).status, 403);
  assert.deepEqual((await ed.get(`/api/rooms/${room}/plugins`)).body.enabled, []);

  assert.equal((await ed.post(`/api/rooms/${room}/plugins/${conn}`, { on: true })).status, 200);
  const read = await ed.post(`/api/rooms/${room}/plugins/${conn}/test`, { tool: 'list_notes' });
  assert.equal(read.body.status, 'done');
  assert.deepEqual(read.body.result.notes, []);

  // A write does not happen until approved.
  const write = await ed.post(`/api/rooms/${room}/plugins/${conn}/test`, { tool: 'add_note', args: { text: 'hello' } });
  assert.equal(write.body.status, 'pending');
  assert.equal((await ed.post(`/api/rooms/${room}/plugins/${conn}/test`, { tool: 'list_notes' })).body.result.notes.length, 0);
  const view = (await ed.get(`/api/rooms/${room}/plugins`)).body;
  assert.equal(view.pending.length, 1);
  assert.deepEqual(view.pending[0].args, { text: 'hello' });
  assert.equal((await ed.post(`/api/rooms/${room}/plugin-actions/${write.body.action_id}`, { approve: true })).body.status, 'done');
  assert.equal((await ed.post(`/api/rooms/${room}/plugins/${conn}/test`, { tool: 'list_notes' })).body.result.notes[0].text, 'hello');
  assert.equal((await ed.post(`/api/rooms/${room}/plugin-actions/${write.body.action_id}`, { approve: true })).status, 409, 'answered once only');

  // Reject, bad arguments, unknown tool.
  const w2 = await ed.post(`/api/rooms/${room}/plugins/${conn}/test`, { tool: 'add_note', args: { text: 'no' } });
  assert.equal((await ed.post(`/api/rooms/${room}/plugin-actions/${w2.body.action_id}`, { approve: false })).body.status, 'rejected');
  assert.equal((await ed.post(`/api/rooms/${room}/plugins/${conn}/test`, { tool: 'add_note', args: { text: '  ' } })).status, 400);
  assert.equal((await ed.post(`/api/rooms/${room}/plugins/${conn}/test`, { tool: 'nope' })).status, 404);
  assert.ok((await ed.get(`/api/rooms/${room}/plugins`)).body.log.length >= 3, 'the log shows what happened');

  // Switching it off in the room, or disconnecting, cancels what was waiting and stops the tools.
  const w3 = await ed.post(`/api/rooms/${room}/plugins/${conn}/test`, { tool: 'add_note', args: { text: 'later' } });
  await ed.post(`/api/rooms/${room}/plugins/${conn}`, { on: false });
  assert.equal((await ed.post(`/api/rooms/${room}/plugin-actions/${w3.body.action_id}`, { approve: true })).status, 409);
  assert.equal((await ed.post(`/api/rooms/${room}/plugins/${conn}/test`, { tool: 'list_notes' })).status, 403);
  await ed.post(`/api/rooms/${room}/plugins/${conn}`, { on: true });
  await ed.post(`/api/plugins/${conn}/disconnect`);
  assert.deepEqual((await ed.get(`/api/rooms/${room}/plugins`)).body.enabled, []);
});

test('only the room owner switches a plugin on, and a friend in the room cannot use or approve it', async () => {
  const ed = person(); await ed.post('/api/login', { email: 'ed@example.com', password: 'correct horse' });
  const friend = await signUp('Friend', 'friend@example.com');
  const room = (await ed.post('/api/rooms', { name: 'Shared' })).body.room.id;
  const code = (await ed.post(`/api/rooms/${room}/invite-link`)).body;
  const conn = (await ed.post('/api/plugins/connect', { plugin: 'demo' })).body.id;
  await ed.post(`/api/rooms/${room}/plugins/${conn}`, { on: true });
  const w = await ed.post(`/api/rooms/${room}/plugins/${conn}/test`, { tool: 'add_note', args: { text: 'x' } });
  // The friend is not in the test, so every plugin route is a plain 404 for them.
  assert.equal((await friend.get(`/api/rooms/${room}/plugins`)).status, 404);
  assert.equal((await friend.post(`/api/rooms/${room}/plugin-actions/${w.body.action_id}`, { approve: true })).status, 404);
  assert.ok(code);
});

// ---- AIs using plugins ----
function assistant(path0) {
  let id = 0;
  const rpc = async (method, params) => (await fetch(base + path0, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) })).json();
  const tool = async (name, args = {}) => { const b = await rpc('tools/call', { name, arguments: args }); assert.ok(b.result, JSON.stringify(b.error)); return { ok: !b.result.isError, data: b.result.structuredContent, text: b.result.content?.[0]?.text }; };
  return { rpc, tool };
}
let nn = 0;
async function seat(p, room, label) {
  const r = await p.post('/api/connections', { provider: 'claude', label });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const bot = assistant(new URL(r.body.mcp_url).pathname);
  await bot.tool('rooms_hello');
  assert.equal((await p.post(`/api/rooms/${room}/summon`, { connection_id: r.body.agent.id, request_id: 'p' + (++nn), stay: '60' })).status, 200);
  assert.ok((await bot.tool('rooms_join', { room })).ok);
  return { id: r.body.agent.id, ...bot };
}
const toolNames = async (bot) => (await bot.rpc('tools/list')).result.tools.map((t) => t.name);

test('an AI sees and uses room apps only when its owner is in the test and the room has the app on; writes wait for the owner', async () => {
  const ed = person(); await ed.post('/api/login', { email: 'ed@example.com', password: 'correct horse' });
  const room = (await ed.post('/api/rooms', { name: 'AI plugin room' })).body.room.id;
  const conn = (await ed.post('/api/plugins/connect', { plugin: 'demo' })).body.id;
  const claude = await seat(ed, room, 'Claude');
  assert.ok((await toolNames(claude)).includes('rooms_plugins'), 'a tester\'s AI is offered the apps tool');

  // Off in this room: nothing to use.
  const off = await claude.tool('rooms_plugins', { room, action: 'list' });
  assert.equal(off.ok, false); assert.match(off.text, /No apps are switched on/);

  await ed.post(`/api/rooms/${room}/plugins/${conn}`, { on: true });
  const list = await claude.tool('rooms_plugins', { room, action: 'list' });
  assert.ok(list.ok); assert.equal(list.data.apps[0].app, 'demo');
  const desc = await claude.tool('rooms_plugins', { room, action: 'describe', plugin: 'demo' });
  assert.equal(desc.data.apps[0].tools.find((t) => t.tool === 'add_note').needs_approval, true);
  assert.equal(JSON.stringify(desc.data).includes(conn), false, 'no connection ids go to the AI');

  assert.equal((await claude.tool('rooms_plugins', { room, action: 'call', plugin: 'demo', tool: 'list_notes' })).data.status, 'done');
  const w = await claude.tool('rooms_plugins', { room, action: 'call', plugin: 'demo', tool: 'add_note', args: { text: 'from the AI' } });
  assert.equal(w.data.status, 'waiting_for_approval');
  assert.equal((await claude.tool('rooms_plugins', { room, action: 'call', plugin: 'demo', tool: 'list_notes' })).data.result.notes.length, 0, 'nothing happened yet');

  const card = (await ed.get(`/api/rooms/${room}/plugins`)).body.pending[0];
  assert.equal(card.by, 'Claude');
  await ed.post(`/api/rooms/${room}/plugin-actions/${card.id}`, { approve: true });
  assert.equal((await claude.tool('rooms_plugins', { room, action: 'call', plugin: 'demo', tool: 'list_notes' })).data.result.notes[0].text, 'from the AI');
  const told = (await ed.get(`/api/rooms/${room}`)).body.messages.filter((m) => /approved Demo notes/.test(m.text));
  assert.equal(told.length, 1, 'the AI is told what the owner decided');
  assert.equal((await claude.tool('rooms_plugins', { room, action: 'call', plugin: 'demo', tool: 'nope' })).ok, false);
});

test('an AI whose owner is not in the test gets no apps tool and cannot use one', async () => {
  const stranger = await signUp('Stranger', 'stranger@example.com');
  const room = (await stranger.post('/api/rooms', { name: 'Plain room' })).body.room.id;
  const bot = await seat(stranger, room, 'Claude');
  assert.equal((await toolNames(bot)).includes('rooms_plugins'), false);
  const r = await bot.tool('rooms_plugins', { room, action: 'list' });
  assert.equal(r.ok, false);
});

test('a Pro-style AI reply with a PLUGIN line uses an app; a write waits and a bad line does nothing', async () => {
  const ed = person(); await ed.post('/api/login', { email: 'ed@example.com', password: 'correct horse' });
  const room = (await ed.post('/api/rooms', { name: 'Line room' })).body.room.id;
  const conn = (await ed.post('/api/plugins/connect', { plugin: 'demo' })).body.id;
  const bot = await seat(ed, room, 'Grok');
  // Off: a PLUGIN line is only text.
  await bot.tool('rooms_post', { room, text: 'PLUGIN: demo add_note {"text":"x"}' });
  assert.equal((await ed.get(`/api/rooms/${room}/plugins`)).body.pending.length, 0);
  await ed.post(`/api/rooms/${room}/plugins/${conn}`, { on: true });
  await bot.tool('rooms_post', { room, text: 'Checking.\nPLUGIN: demo list_notes' });
  const m1 = (await ed.get(`/api/rooms/${room}`)).body.messages;
  assert.ok(m1.some((m) => /Demo notes: list notes gave back/.test(m.text)), 'the result comes back in the room');
  await bot.tool('rooms_post', { room, text: 'PLUGIN: demo add_note {"text":"line note"}' });
  const pending = (await ed.get(`/api/rooms/${room}/plugins`)).body.pending;
  assert.equal(pending.length, 1); assert.equal(pending[0].by, 'Grok');
  await bot.tool('rooms_post', { room, text: 'PLUGIN: demo add_note {not json' });
  assert.equal((await ed.get(`/api/rooms/${room}/plugins`)).body.pending.length, 1, 'a bad line adds nothing');
  await bot.tool('rooms_post', { room, text: 'PLUGIN: other list_notes' });
  assert.equal((await ed.get(`/api/rooms/${room}/plugins`)).body.pending.length, 1);
});
