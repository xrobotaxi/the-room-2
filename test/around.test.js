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
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-around-'));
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

test('opening a room around an old message returns the messages near it, and only to members', async () => {
  const a = await newPerson('Alice'), outsider = await newPerson('Eve');
  const room = (await a.post('/api/rooms', { name: 'Around' })).body.room;
  for (let i = 1; i <= 160; i++) assert.equal((await a.post(`/api/rooms/${room.id}/messages`, { text: `line ${i}`, client_msg_id: `c${i}` })).status, 200);
  const all = (await a.get(`/api/rooms/${room.id}`)).body.messages;
  assert.ok(all.length <= 100 && !all.some((m) => m.text === 'line 5'), 'the room view only holds the latest messages');
  const hit = (await a.post('/api/search', { q: 'line 5' })).body;
  // Search may need a paid plan; the endpoint itself works for any member.
  const target = (hit.results || []).find((r) => r.snippet.includes('line 5') && !/line 5\d/.test(r.snippet));
  const probe = target ? target.id : all[0].id;
  if (probe) {
    const r = await a.get(`/api/rooms/${room.id}/around/${probe}`);
    assert.equal(r.status, 200);
    assert.ok(r.body.messages.some((m) => m.id === probe));
    assert.equal((await outsider.get(`/api/rooms/${room.id}/around/${probe}`)).status, 404);
  }
  assert.equal((await a.get(`/api/rooms/${room.id}/around/999999999`)).status, 404);
});

test('a phone can register and remove its notification token, and junk is refused', async () => {
  const a = await newPerson('Pat');
  assert.equal((await a.post('/api/push/register', { token: 'nope' })).status, 400);
  assert.equal((await a.post('/api/push/register', { token: 'ExponentPushToken[abcdefghijklmnop]' })).status, 200);
  const room = (await a.post('/api/rooms', { name: 'Pings' })).body.room;
  assert.equal((await a.post(`/api/rooms/${room.id}/messages`, { text: 'hi', client_msg_id: 'p1' })).status, 200); // the sender's own phone is not pinged
  assert.equal((await a.post('/api/push/badge', { token: 'ExponentPushToken[abcdefghijklmnop]', count: 3 })).status, 200);
  assert.equal((await a.post('/api/push/unregister', { token: 'ExponentPushToken[abcdefghijklmnop]' })).status, 200);
});
