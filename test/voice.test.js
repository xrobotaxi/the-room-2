// Voice (testing): a call between the people in a room. It exists only in rooms owned by an owner account or a
// VOICE_TEST_EMAILS account; for everyone else there is nothing to see and nothing to call.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

let app, base, dataDir;
before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-voice-'));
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
  // Opens the room's live stream and collects what arrives.
  const listen = async (roomId) => {
    const ctl = new AbortController(); const got = [];
    const res = await fetch(`${base}/api/rooms/${roomId}/stream`, { headers: { cookie }, signal: ctl.signal });
    const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = '';
    (async () => { try { for (;;) { const { value, done } = await reader.read(); if (done) break; buf += dec.decode(value); let i; while ((i = buf.indexOf('\n\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 2); if (line.startsWith('data: ')) got.push(JSON.parse(line.slice(6))); } } } catch { /* closed */ } })();
    return { got, close: () => ctl.abort() };
  };
  return { get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b), listen };
}
let n = 0;
async function newPerson(name) {
  const p = person();
  const r = await p.post('/api/signup', { email: `${name.toLowerCase()}${++n}@example.com`, name, password: 'correct horse' });
  p.id = r.body.user.id; p.email = r.body.user.email;
  return p;
}
const join = async (owner, guest, roomId) => { const code = (await owner.post(`/api/rooms/${roomId}/invite-link`)).body.url.split('/join/')[1]; assert.equal((await guest.post('/api/join', { code })).status, 200); };
const until = async (fn, ms = 2000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await new Promise((r) => setTimeout(r, 20)); } return false; };

test('voice does not exist in an ordinary room: nothing in the room view, and every voice call is refused', async () => {
  const ann = await newPerson('Ann');
  const room = (await ann.post('/api/rooms', { name: 'Plain' })).body.room;
  assert.equal((await ann.get(`/api/rooms/${room.id}`)).body.room.voice, null);
  for (const a of ['join', 'mute', 'ping', 'signal']) assert.equal((await ann.post(`/api/rooms/${room.id}/voice/${a}`, {})).status, 404, a);
});

test('in the owner\'s room two people can join a call, mute, pass connection notes only to each other, and leave', async () => {
  const ed = await newPerson('Ed'), nep = await newPerson('Nephew'), out = await newPerson('Outsider');
  app.cfg.adminEmails = [ed.email];
  const room = (await ed.post('/api/rooms', { name: 'Voice test' })).body.room;
  await join(ed, nep, room.id);
  const v = (await nep.get(`/api/rooms/${room.id}`)).body.room.voice;
  assert.deepEqual(v.peers, []); assert.ok(Array.isArray(v.ice) && v.ice.length > 0);
  assert.equal((await out.post(`/api/rooms/${room.id}/voice/join`)).status, 404, 'not a member');
  assert.equal((await ed.post(`/api/rooms/${room.id}/voice/signal`, { to: nep.id, data: { sdp: {} } })).status, 409, 'nobody is in the call yet');

  const edEars = await ed.listen(room.id), nepEars = await nep.listen(room.id);
  const j1 = await ed.post(`/api/rooms/${room.id}/voice/join`);
  assert.equal(j1.status, 200); assert.equal(j1.body.peers.length, 1); assert.match(j1.body.sid, /^vs_/);
  const j2 = await nep.post(`/api/rooms/${room.id}/voice/join`);
  assert.deepEqual(j2.body.peers.map((p) => p.name).sort(), ['Ed', 'Nephew']);
  assert.ok(await until(() => edEars.got.some((e) => e.type === 'voice' && e.peers.length === 2)), 'Ed is told Nephew joined');

  assert.equal((await ed.post(`/api/rooms/${room.id}/voice/signal`, { to: nep.id, data: { sdp: { type: 'offer', sdp: 'v=0' } } })).status, 200);
  assert.ok(await until(() => nepEars.got.some((e) => e.type === 'voice_signal' && e.from === ed.id && e.data.sdp.type === 'offer')), 'the note reaches Nephew');
  assert.ok(!edEars.got.some((e) => e.type === 'voice_signal'), 'and nobody else');
  assert.equal((await ed.post(`/api/rooms/${room.id}/voice/signal`, { to: nep.id, data: { blob: 'x'.repeat(20000) } })).status, 400, 'oversized note');
  assert.equal((await ed.post(`/api/rooms/${room.id}/voice/signal`, { to: out.id, data: { candidate: {} } })).status, 409, 'not in the call');

  assert.equal((await nep.post(`/api/rooms/${room.id}/voice/mute`, { muted: true })).body.peers.find((p) => p.id === nep.id).muted, true);
  assert.equal((await ed.post(`/api/rooms/${room.id}/voice/ping`)).body.in_call, true);
  assert.equal((await nep.post(`/api/rooms/${room.id}/voice/leave`)).body.peers.length, 1);
  assert.equal((await nep.post(`/api/rooms/${room.id}/voice/ping`)).body.in_call, false);

  // Someone removed from the room drops out of the call too.
  await nep.post(`/api/rooms/${room.id}/voice/join`);
  await ed.post(`/api/rooms/${room.id}/members/${nep.id}/remove`);
  assert.deepEqual((await ed.post(`/api/rooms/${room.id}/voice/ping`)).body.peers.map((p) => p.name), ['Ed']);
  assert.equal((await nep.post(`/api/rooms/${room.id}/voice/join`)).status, 404);
  edEars.close(); nepEars.close();
  app.cfg.adminEmails = [];
});

test('the same person\'s other rooms stay ordinary for guests: voice follows the room\'s owner, not who is looking', async () => {
  const ed = await newPerson('Ed'), nep = await newPerson('Nephew');
  app.cfg.voiceEmails = [ed.email];
  const his = (await nep.post('/api/rooms', { name: 'Nephew room' })).body.room;
  await join(nep, ed, his.id);
  assert.equal((await ed.get(`/api/rooms/${his.id}`)).body.room.voice, null);
  assert.equal((await ed.post(`/api/rooms/${his.id}/voice/join`)).status, 404);
  const mine = (await ed.post('/api/rooms', { name: 'Ed room' })).body.room;
  assert.ok((await ed.get(`/api/rooms/${mine.id}`)).body.room.voice, 'VOICE_TEST_EMAILS works like the owner list');
  app.cfg.voiceEmails = [];
});

test('ringing: you can ring one person or everyone, the other side is told, and joining, declining or the caller leaving ends it', async () => {
  const ed = await newPerson('Caller'), nep = await newPerson('Callee'), pal = await newPerson('Pal'), out = await newPerson('Out');
  app.cfg.adminEmails = [ed.email];
  const room = (await ed.post('/api/rooms', { name: 'Ring test' })).body.room;
  await join(ed, nep, room.id); await join(ed, pal, room.id);
  const R = (u, a, b = {}) => u.post(`/api/rooms/${room.id}/voice/${a}`, b);
  assert.equal((await R(ed, 'ring', { to: nep.id })).status, 409, 'join the call before ringing');
  await R(ed, 'join');
  const nepEars = await nep.listen(room.id);
  const one = await R(ed, 'ring', { to: nep.id });
  assert.equal(one.status, 200); assert.deepEqual(one.body.rings.map((r) => [r.from, r.to]), [[ed.id, nep.id]]);
  assert.ok(await until(() => nepEars.got.some((e) => e.type === 'voice' && e.rings?.some((r) => r.to === nep.id && r.from === ed.id))), 'the callee is told');
  assert.equal((await R(ed, 'ring', { to: out.id })).status, 409, 'not in the room');
  const all = await R(ed, 'ring', { to: 'all' });
  assert.deepEqual(all.body.rings.map((r) => r.to).sort(), [nep.id, pal.id].sort(), 'everyone else is rung once');
  assert.equal((await R(pal, 'decline', { from: ed.id })).body.rings.map((r) => r.to).join(), nep.id, 'declining removes only that ring');
  await R(nep, 'join');
  assert.equal((await R(nep, 'ping')).body.rings.length, 0, 'joining ends the ring');
  await R(ed, 'ring', { to: pal.id });
  await R(ed, 'leave');
  assert.equal((await R(nep, 'ping')).body.rings.length, 0, 'the caller leaving ends the ring');
  nepEars.close();
});

test('the ring sound is served', async () => {
  const res = await fetch(base + '/sounds/ring.mp3');
  assert.equal(res.status, 200); assert.match(res.headers.get('content-type'), /audio\/mpeg/);
  assert.ok((await res.arrayBuffer()).byteLength > 5000);
});

test('the phone app\'s call screen: a one-time pass signs the web view in as the same session, works once, and the ring buzzes the other phone', async () => {
  const owner = await newPerson('Olive'), guest = await newPerson('Gus'), outsider = await newPerson('Otto');
  app.cfg.adminEmails = [owner.email];
  const pushed = [];
  app.cfg.pushFetch = async (url, init) => { pushed.push(...JSON.parse(init.body)); return { json: async () => ({ data: [] }) }; };
  try {
    const room = (await owner.post('/api/rooms', { name: 'App call' })).body.room;
    await join(owner, guest, room.id);
    // Only a member gets a pass, and only for a room that has calls.
    assert.notEqual((await outsider.post(`/api/rooms/${room.id}/voice/handoff`)).status, 200);
    const plain = (await guest.post('/api/rooms', { name: 'No calls' })).body.room;
    assert.equal((await guest.post(`/api/rooms/${plain.id}/voice/handoff`)).status, 404);

    const h = await guest.post(`/api/rooms/${room.id}/voice/handoff`);
    assert.equal(h.status, 200); assert.match(h.body.url, new RegExp(`^${base}/app-call\\?c=cp_[\\w-]+$`));
    // The web view opens the address with no cookie of its own: it is signed in and sent on to a page with nothing secret in its address.
    const first = await fetch(h.body.url + '&ring=1', { redirect: 'manual' });
    assert.equal(first.status, 302); assert.equal(first.headers.get('location'), `/app-call/${room.id}?ring=1`);
    const viewCookie = first.headers.get('set-cookie').split(';')[0];
    assert.match(viewCookie, /^rooms_session=/); assert.match(first.headers.get('set-cookie'), /HttpOnly/);
    const me = await (await fetch(base + '/api/me', { headers: { cookie: viewCookie } })).json();
    assert.equal(me.user.id, guest.id, 'the web view is the same person as the app');
    const page = await fetch(`${base}/app-call/${room.id}`, { headers: { cookie: viewCookie } });
    assert.equal(page.status, 200); assert.equal(page.headers.get('x-robots-tag'), 'noindex');
    const html = await page.text();
    assert.match(html, /<script src="\/call\.js"><\/script>/); assert.ok(!html.includes('cp_'));
    for (const f of ['/call.js', '/call.css']) assert.equal((await fetch(base + f)).status, 200, f);
    // The pass works once.
    const second = await fetch(h.body.url, { redirect: 'manual' });
    assert.equal(second.status, 410); assert.equal(second.headers.get('set-cookie'), null);
    assert.equal((await fetch(base + '/app-call?c=cp_made_up', { redirect: 'manual' })).status, 410);

    // A ring sends an alert to the phone of the person being called, and to nobody else.
    app.db.run('INSERT INTO push_tokens (token, user_id, created) VALUES (?, ?, ?)', 'ExponentPushToken[guestphone00]', guest.id, Date.now());
    app.db.run('INSERT INTO push_tokens (token, user_id, created) VALUES (?, ?, ?)', 'ExponentPushToken[ownerphone00]', owner.id, Date.now());
    await owner.post(`/api/rooms/${room.id}/voice/join`);
    assert.equal((await owner.post(`/api/rooms/${room.id}/voice/ring`, { to: 'all' })).status, 200);
    assert.ok(await until(() => pushed.length === 1));
    assert.equal(pushed[0].to, 'ExponentPushToken[guestphone00]'); assert.equal(pushed[0].title, 'Olive is calling');
    assert.deepEqual(pushed[0].data, { room: room.id, call: true });
    await owner.post(`/api/rooms/${room.id}/voice/leave`);
  } finally { app.cfg.adminEmails = []; delete app.cfg.pushFetch; }
});
