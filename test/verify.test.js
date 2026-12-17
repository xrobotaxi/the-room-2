// Email verification for password sign-ups: look around at once, but no rooms, posts, files, joins or AIs until the emailed link is opened.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

let app, base, dataDir; const sent = [];
before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-verify-'));
  app = createApp({ port: 0, dataDir, mail: async (m) => { sent.push(m); }, verifyEmail: true, signupsPerHour: 6, masterKey: crypto.randomBytes(32).toString('base64'), adminEmails: 'boss@example.com', log: () => {} });
  base = `http://127.0.0.1:${await app.listen()}`; app.cfg.publicUrl = base;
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
const tick = () => new Promise((r) => setTimeout(r, 20));
const tokenFor = (email) => /verify#t=([\w-]+)/.exec([...sent].reverse().find((m) => m.to === email && /Confirm your email/.test(m.subject)).text)[1];

test('a new password account must open the emailed link before it can make rooms, post, or connect an AI', async () => {
  const ann = person();
  assert.equal((await ann.post('/api/signup', { email: 'ann@example.com', name: 'Ann', password: 'correct horse' })).status, 200);
  await tick();
  assert.equal(sent.filter((m) => m.to === 'ann@example.com').length, 1);
  assert.equal((await ann.get('/api/me')).body.user.verify_needed, true);
  assert.equal((await ann.get('/api/rooms')).status, 200, 'can look around');
  const no = await ann.post('/api/rooms', { name: 'Mine' });
  assert.equal(no.status, 403); assert.equal(no.body.error.code, 'verify_email'); assert.match(no.body.error.message, /ann@example\.com/);
  assert.equal((await ann.post('/api/connections', { provider: 'claude', label: 'Claude' })).status, 403);
  // wrong and missing tokens
  assert.equal((await person().post('/api/verify', { token: 'nope' })).status, 400);
  assert.equal((await person().post('/api/verify', {})).status, 400);
  // resend: a new email, capped at three an hour
  assert.equal((await ann.post('/api/verify/resend')).status, 200); assert.equal((await ann.post('/api/verify/resend')).status, 200);
  assert.equal((await ann.post('/api/verify/resend')).status, 429);
  await tick(); assert.equal(sent.filter((m) => m.to === 'ann@example.com').length, 3);
  assert.equal((await person().post('/api/verify/resend')).status, 401);
  // the link works once, from any browser, and unlocks the account
  const t = tokenFor('ann@example.com');
  assert.equal((await person().post('/api/verify', { token: t })).status, 200);
  assert.equal((await person().post('/api/verify', { token: t })).status, 400, 'used up');
  assert.equal((await ann.get('/api/me')).body.user.verify_needed, false);
  const room = await ann.post('/api/rooms', { name: 'Mine' }); assert.equal(room.status, 200);
  assert.equal((await ann.post(`/api/rooms/${room.body.room.id}/messages`, { text: 'hello' })).status, 200);
  assert.equal((await ann.post('/api/verify/resend')).body.needed, false);
});

test('Google sign-in to an unconfirmed account hands it to the real owner and locks out the earlier password', async () => {
  const squatter = person();
  assert.equal((await squatter.post('/api/signup', { email: 'vic@example.com', name: 'Not Vic', password: 'squatter pass' })).status, 200);
  const s = await app.core.googleSignIn({ email: 'vic@example.com', name: 'Vic' });
  assert.ok(s.token);
  assert.equal((await squatter.get('/api/me')).body.user ?? null, null, 'the squatter is signed out');
  assert.equal((await person().post('/api/login', { email: 'vic@example.com', password: 'squatter pass' })).status, 401);
  assert.equal(app.db.get("SELECT email_unverified FROM users WHERE email = 'vic@example.com'").email_unverified, null);
});

test('a password reset confirms the address; sign-ups per address are capped', async () => {
  const bo = person();
  assert.equal((await bo.post('/api/signup', { email: 'bo@example.com', name: 'Bo', password: 'correct horse' })).status, 200);
  await bo.post('/api/password/forgot', { email: 'bo@example.com' }); await tick();
  const rt = /reset#t=([\w-]+)/.exec([...sent].reverse().find((m) => m.to === 'bo@example.com' && /Reset/.test(m.subject)).text)[1];
  assert.equal((await person().post('/api/password/reset', { token: rt, password: 'brand new pass' })).status, 200);
  assert.equal(app.db.get("SELECT email_unverified FROM users WHERE email = 'bo@example.com'").email_unverified, null);
  const codes = []; for (let i = 0; i < 6; i++) codes.push((await person().post('/api/signup', { email: `x${i}@example.com`, name: 'X', password: 'correct horse' })).status);
  assert.deepEqual(codes, [200, 200, 200, 429, 429, 429], 'six an hour here: three were used above');
});
