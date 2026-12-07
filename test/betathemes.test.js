// Testing themes: the owner can open them for one other account. Nothing else changes for that account.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

let app, base, dataDir;
before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-beta-'));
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

test('the owner opens the testing themes for one account; that account gets them, others do not, and the owner alone can change it', async () => {
  const ed = await signUp('Ed', 'ed@example.com'), isaiah = await signUp('Isaiah', 'isaiah@example.com'), other = await signUp('Other', 'other@example.com');
  const id = (await isaiah.get('/api/me')).body.user.id;
  assert.equal((await isaiah.get('/api/me')).body.user.beta, false);

  // Only the owner may change it.
  assert.equal((await other.post(`/api/admin/accounts/${id}/beta`, { on: true })).status, 404);
  assert.equal((await isaiah.get('/api/me')).body.user.beta, false);

  const r = await ed.post(`/api/admin/accounts/${id}/beta`, { on: true });
  assert.equal(r.status, 200);
  assert.equal(r.body.accounts.find((a) => a.id === id).beta_themes, true);
  assert.equal((await isaiah.get('/api/me')).body.user.beta, true);
  assert.equal((await other.get('/api/me')).body.user.beta, false, 'no one else changes');
  assert.equal((await ed.get('/api/me')).body.user.beta, true, 'the owner always has them');

  await ed.post(`/api/admin/accounts/${id}/beta`, { on: false });
  assert.equal((await isaiah.get('/api/me')).body.user.beta, false);
});

test('the owner marks accounts VIP; it is counted, only the owner can set it, and the account itself is unchanged', async () => {
  const ed = person(); const edIn = await ed.post('/api/login', { email: 'ed@example.com', password: 'correct horse' });
  const other = person(); const otherIn = await other.post('/api/login', { email: 'other@example.com', password: 'correct horse' });
  // Signing in answers with the same account details as /api/me, so the phone app knows an admin straight away.
  assert.equal(edIn.body.user.admin, true); assert.equal(otherIn.body.user.admin, false);
  const id = (await other.get('/api/me')).body.user.id;
  assert.equal((await other.post(`/api/admin/accounts/${id}/vip`, { on: true })).status, 404);
  const r = await ed.post(`/api/admin/accounts/${id}/vip`, { on: true });
  assert.equal(r.status, 200); assert.equal(r.body.totals.vip, 1); assert.equal(r.body.accounts.find((a) => a.id === id).vip, true);
  assert.equal((await other.get('/api/me')).body.user.vip, undefined, 'the account is not told');
  assert.equal((await ed.post(`/api/admin/accounts/${id}/vip`, { on: false })).body.totals.vip, 0);
  assert.equal((await ed.post('/api/admin/accounts/u_nope/vip', { on: true })).status, 404);
});
