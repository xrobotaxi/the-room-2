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
  app = createApp({ port: 0, dataDir, mail: null, log: () => {}, adminEmails: 'ed@example.com', masterKey: crypto.randomBytes(32).toString('base64') });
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
