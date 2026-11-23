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
  return { get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b), put: (u, b = {}) => call('PUT', u, b), cookie: () => cookie };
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

test('the room owner can remove a member: they lose access, their assistants leave, old invite links stop working; nobody else can remove people', async () => {
  const a = await newPerson('Ann'), b = await newPerson('Ben'), c = await newPerson('Cam');
  const room = (await a.post('/api/rooms', { name: 'Club' })).body.room;
  const link = (await a.post(`/api/rooms/${room.id}/invite-link`)).body.url;
  const code = link.split('/join/')[1];
  await b.post('/api/join', { code });
  await c.post('/api/join', { code });
  const benId = (await b.get('/api/me')).body.user.id, annId = (await a.get('/api/me')).body.user.id;
  assert.equal((await c.post(`/api/rooms/${room.id}/members/${benId}/remove`)).status, 403, 'a member cannot remove people');
  assert.equal((await a.post(`/api/rooms/${room.id}/members/${annId}/remove`)).status, 400, 'the owner cannot remove themself');
  assert.equal((await a.post(`/api/rooms/${room.id}/members/nobody/remove`)).status, 404);
  const r = await a.post(`/api/rooms/${room.id}/members/${benId}/remove`);
  assert.equal(r.status, 200);
  assert.equal(r.body.invite_links_cancelled, 1);
  assert.equal((await b.get(`/api/rooms/${room.id}`)).status, 404, 'Ben cannot see the room any more');
  assert.equal((await b.post(`/api/rooms/${room.id}/messages`, { text: 'hi' })).status, 404, 'or post in it');
  assert.equal((await b.post('/api/join', { code })).status, 404, 'the old link no longer lets him back in');
  assert.equal((await c.get(`/api/rooms/${room.id}`)).status, 200, 'others stay');
  const msgs = (await a.get(`/api/rooms/${room.id}`)).body.messages.map((m) => m.text);
  assert.ok(msgs.includes('Ann removed Ben from the room.'));
  // A new link works, so the owner can let him back in on purpose.
  const fresh = (await a.post(`/api/rooms/${room.id}/invite-link`)).body.url;
  assert.equal((await b.post('/api/join', { code: fresh.split('/join/')[1] })).status, 200);
});

test('removing someone whose live room feed is open tells their page, closes the feed, and keeps the server running', async () => {
  const a = await newPerson('Ann'), b = await newPerson('Ben');
  const room = (await a.post('/api/rooms', { name: 'Live' })).body.room;
  const link = (await a.post(`/api/rooms/${room.id}/invite-link`)).body.url;
  await b.post('/api/join', { code: link.split('/join/')[1] });
  const benId = (await b.get('/api/me')).body.user.id;
  const ctrl = new AbortController();
  const res = await fetch(`${base}/api/rooms/${room.id}/stream`, { headers: { cookie: b.cookie() }, signal: ctrl.signal });
  assert.equal(res.status, 200);
  const reader = res.body.getReader();
  let text = '';
  const reading = (async () => { for (;;) { const { value, done } = await reader.read(); if (done) return; text += Buffer.from(value).toString(); } })();
  await new Promise((r) => setTimeout(r, 150));
  assert.equal((await a.post(`/api/rooms/${room.id}/members/${benId}/remove`)).status, 200);
  await Promise.race([reading, new Promise((r) => setTimeout(r, 2000))]);
  assert.match(text, /"type":"removed"/);
  ctrl.abort();
  // More activity in the room afterwards must not crash anything.
  assert.equal((await a.post(`/api/rooms/${room.id}/messages`, { text: 'still here' })).status, 200);
  assert.equal((await a.get('/api/me')).status, 200);
});

test('a new account is asked to choose a plan once; only Free can be chosen until paid plans open', async () => {
  const p = await newPerson('Pia');
  let me = (await p.get('/api/me')).body.user;
  assert.equal(me.plan, 'free');
  assert.equal(me.choose_plan, true);
  for (const plan of ['plus', 'pro']) {
    const r = await p.post('/api/plan', { plan });
    assert.equal(r.status, 409);
    assert.equal(r.body.error.code, 'coming_soon');
  }
  assert.equal((await p.post('/api/plan', { plan: 'gold' })).status, 400);
  assert.equal((await p.get('/api/me')).body.user.choose_plan, true);
  const ok = await p.post('/api/plan', { plan: 'free' });
  assert.equal(ok.status, 200);
  me = (await p.get('/api/me')).body.user;
  assert.equal(me.plan, 'free');
  assert.equal(me.choose_plan, false);
  assert.equal((await person().post('/api/plan', { plan: 'free' })).status, 401);
});

test('an account made with Google sign-in can be deleted by typing its email address; a password account still needs its password', async () => {
  const { token } = await app.core.googleSignIn({ email: 'gina@example.com', name: 'Gina' });
  const g = person();
  const call = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json', cookie: `rooms_session=${token}` }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json() };
  };
  void g;
  const check = await call('GET', '/api/account/delete-check');
  assert.equal(check.status, 200, JSON.stringify(check.body));
  assert.equal(check.body.confirm, 'password_or_email');
  assert.equal((await call('POST', '/api/account/delete', { email: 'someone@else.com' })).status, 401);
  for (let i = 0; i < 6; i++) await call('POST', '/api/account/delete', { password: 'guess' + i });
  assert.equal((await call('POST', '/api/account/delete', { email: ' GINA@example.com ' })).status, 200);

  const p = await newPerson('Pat');
  assert.equal((await p.get('/api/account/delete-check')).body.confirm, 'password');
  const me = (await p.get('/api/me')).body.user;
  assert.equal((await p.post('/api/account/delete', { email: me.email })).status, 401);
  assert.equal((await p.post('/api/account/delete', { password: me.email })).status, 401);
  assert.equal((await p.post('/api/account/delete', { password: 'correct horse' })).status, 200);
});

test('a person can change their name; an empty name is refused', async () => {
  const a = await newPerson('Alice');
  assert.equal((await a.put('/api/name', { name: '   ' })).status, 400);
  const r = await a.put('/api/name', { name: '  Alicia  ' });
  assert.equal(r.status, 200); assert.equal(r.body.name, 'Alicia');
  assert.equal((await a.get('/api/me')).body.user.name, 'Alicia');
  assert.equal((await a.put('/api/name', { name: 'x'.repeat(100) })).body.name.length, 60);
});
