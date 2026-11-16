// Leaving a room, deleting a room, and deleting an account.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

let app, base, dataDir;
before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-acct-'));
  app = createApp({ port: 0, dataDir, allowPrivateCallbacks: true, mail: async () => {}, agentMinGapMs: 0, masterKey: crypto.randomBytes(32).toString('base64') });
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
let n = 0;
async function newPerson(name) {
  const p = person();
  assert.equal((await p.post('/api/signup', { email: `${name.toLowerCase()}${++n}@example.com`, name, password: 'correct horse' })).status, 200);
  return p;
}
const rpc = async (url, method, params) => (await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).status;

test('a member can leave a room; the owner cannot leave but can delete it', async () => {
  const a = await newPerson('Alice'), b = await newPerson('Bob');
  const room = (await a.post('/api/rooms', { name: 'Team' })).body.room;
  const link = (await a.post(`/api/rooms/${room.id}/invite-link`)).body.url;
  assert.equal((await b.post('/api/join', { code: link.split('/join/')[1] })).status, 200);
  assert.equal((await a.post(`/api/rooms/${room.id}/leave`)).status, 409);
  assert.equal((await b.post(`/api/rooms/${room.id}/delete`)).status, 403);
  assert.equal((await b.post(`/api/rooms/${room.id}/leave`)).status, 200);
  assert.equal((await b.get(`/api/rooms/${room.id}`)).status, 404);
  assert.equal((await a.get(`/api/rooms/${room.id}`)).status, 200);
  // Deleting needs the room name typed: nothing, or the wrong name, is refused and the room stays.
  assert.equal((await a.post(`/api/rooms/${room.id}/delete`)).status, 400);
  assert.equal((await a.post(`/api/rooms/${room.id}/delete`, { name: 'team' })).body.error.code, 'confirm_name');
  assert.equal((await a.get(`/api/rooms/${room.id}`)).status, 200);
  assert.equal((await a.post(`/api/rooms/${room.id}/delete`, { name: 'Team' })).status, 200);
  assert.equal((await a.get(`/api/rooms/${room.id}`)).status, 404);
});

test('rooms can be renamed by their owner only; people can edit and delete their own messages only', async () => {
  const a = await newPerson('Ann'), b = await newPerson('Ben');
  const room = (await a.post('/api/rooms', { name: 'Old name' })).body.room;
  const link = (await a.post(`/api/rooms/${room.id}/invite-link`)).body.url;
  await b.post('/api/join', { code: link.split('/join/')[1] });

  assert.equal((await b.post(`/api/rooms/${room.id}/rename`, { name: 'Hijack' })).status, 403);
  assert.equal((await a.post(`/api/rooms/${room.id}/rename`, { name: '   ' })).status, 400);
  assert.equal((await a.post(`/api/rooms/${room.id}/rename`, { name: 'New name' })).body.room.name, 'New name');
  assert.equal((await b.get(`/api/rooms/${room.id}`)).body.room.name, 'New name');
  assert.ok((await a.get('/api/rooms')).body.rooms.some((r) => r.name === 'New name'));

  const mine = (await a.post(`/api/rooms/${room.id}/messages`, { text: 'first draft' })).body.message;
  const theirs = (await b.post(`/api/rooms/${room.id}/messages`, { text: 'from Ben' })).body.message;
  assert.equal(mine.edited, undefined);
  // Someone else's message, a system notice and a made-up id are all refused the same way.
  assert.equal((await a.post(`/api/rooms/${room.id}/messages/${theirs.id}/edit`, { text: 'x' })).status, 404);
  assert.equal((await a.post(`/api/rooms/${room.id}/messages/${theirs.id}/delete`)).status, 404);
  assert.equal((await a.post(`/api/rooms/${room.id}/messages/999999/delete`)).status, 404);
  const sys = (await a.get(`/api/rooms/${room.id}`)).body.messages.find((m) => m.kind === 'system');
  assert.equal((await a.post(`/api/rooms/${room.id}/messages/${sys.id}/delete`)).status, 404);
  assert.equal((await a.post(`/api/rooms/${room.id}/messages/${mine.id}/edit`, { text: '  ' })).status, 400);

  const edited = (await a.post(`/api/rooms/${room.id}/messages/${mine.id}/edit`, { text: 'final text' })).body.message;
  assert.equal(edited.text, 'final text');
  assert.equal(edited.edited, true);
  let msgs = (await b.get(`/api/rooms/${room.id}`)).body.messages;
  assert.equal(msgs.find((m) => m.id === mine.id).text, 'final text');
  assert.equal((await a.post(`/api/rooms/${room.id}/messages/${mine.id}/delete`)).status, 200);
  msgs = (await b.get(`/api/rooms/${room.id}`)).body.messages;
  assert.ok(!msgs.some((m) => m.id === mine.id));
  assert.ok(msgs.some((m) => m.id === theirs.id), 'other messages are untouched');
  // A person who has left the room cannot touch what they wrote there.
  await b.post(`/api/rooms/${room.id}/leave`);
  assert.equal((await b.post(`/api/rooms/${room.id}/messages/${theirs.id}/delete`)).status, 404);
});

test('deleting an account needs the password and is refused while other people are in a room you made', async () => {
  const a = await newPerson('Cara'), b = await newPerson('Dan');
  const room = (await a.post('/api/rooms', { name: 'Shared' })).body.room;
  await b.post('/api/join', { code: (await a.post(`/api/rooms/${room.id}/invite-link`)).body.url.split('/join/')[1] });
  const check = (await a.get('/api/account/delete-check')).body;
  assert.equal(check.blockers.length, 1);
  assert.equal(check.blockers[0].name, 'Shared');
  assert.equal((await a.post('/api/account/delete', { password: 'wrong' })).status, 401);
  const blocked = await a.post('/api/account/delete', { password: 'correct horse' });
  assert.equal(blocked.status, 409);
  assert.match(blocked.body.error.message, /Shared/);
  assert.ok((await a.get('/api/me')).body.user); // still signed in, nothing changed
  await b.post(`/api/rooms/${room.id}/leave`);
  assert.equal((await a.get('/api/account/delete-check')).body.blockers.length, 0);
});

test('deleting an account removes its data and anonymizes it in other people\'s rooms', async () => {
  const owner = await newPerson('Erin'), leaver = await newPerson('Finn');
  const shared = (await owner.post('/api/rooms', { name: 'Erin room' })).body.room;
  await leaver.post('/api/join', { code: (await owner.post(`/api/rooms/${shared.id}/invite-link`)).body.url.split('/join/')[1] });
  const mine = (await leaver.post('/api/rooms', { name: 'Finn solo' })).body.room;
  await leaver.post(`/api/rooms/${shared.id}/messages`, { text: 'hello from me' });
  await leaver.post(`/api/rooms/${mine.id}/messages`, { text: 'private note' });
  const conn = (await leaver.post('/api/connections', { provider: 'claude', label: 'FinnBot' })).body;
  assert.equal(await rpc(conn.mcp_url, 'tools/list', {}), 200);
  const before = (await leaver.get('/api/account/delete-check')).body;
  assert.equal(before.rooms_deleted, 1); assert.equal(before.rooms_left, 1); assert.equal(before.assistants, 1);

  const done = await leaver.post('/api/account/delete', { password: 'correct horse' });
  assert.equal(done.status, 200);
  assert.equal((await leaver.get('/api/me')).body.user, null);                      // signed out
  assert.equal((await leaver.post('/api/login', { email: `finn${n}@example.com`, password: 'correct horse' })).status, 401); // account gone
  assert.notEqual(await rpc(conn.mcp_url, 'tools/list', {}), 200);                  // the assistant's private link is dead

  const view = (await owner.get(`/api/rooms/${shared.id}`)).body;
  const said = view.messages.find((m) => m.text === 'hello from me');
  assert.ok(said); assert.equal(said.from, 'Deleted user'); assert.equal(said.sender_id, null);
  assert.ok(!JSON.stringify(view).includes('Finn'), 'no trace of the name is left in the room');
  assert.equal(view.members.length, 1);
  assert.ok((await owner.get('/api/me')).body.user);                                 // others are untouched
});
