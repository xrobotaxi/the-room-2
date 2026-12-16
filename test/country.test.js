// The owner's Accounts page shows the country an account last used the website from. Website only: never the iPhone app.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

let app, base, dataDir;
before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-country-'));
  app = createApp({ port: 0, dataDir, mail: async () => {}, masterKey: crypto.randomBytes(32).toString('base64'), adminEmails: 'boss@example.com', log: () => {} });
  base = `http://127.0.0.1:${await app.listen()}`; app.cfg.publicUrl = base;
});
after(async () => { await app.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

async function person(email) {
  let cookie = '';
  const call = async (method, url, body, extra = {}) => {
    const res = await fetch(base + url, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...extra }, body: body ? JSON.stringify(body) : undefined });
    const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    return { status: res.status, body: await res.json() };
  };
  assert.equal((await call('POST', '/api/signup', { email, name: email.split('@')[0], password: 'correct horse' })).status, 200);
  return { get: (u, extra) => call('GET', u, null, extra) };
}

test('website country: recorded from the host header on the website, never from the app, and only owners see it', async () => {
  const boss = await person('boss@example.com'), ann = await person('ann@example.com'), ian = await person('ian@example.com');
  await ann.get('/api/me', { 'cf-ipcountry': 'ca' });
  await ian.get('/api/me', { 'cf-ipcountry': 'DE', 'x-2bot2-client': 'app' }); // the iPhone app: not recorded
  await boss.get('/api/me', { 'cf-ipcountry': 'XX' }); // unknown: not recorded
  const list = (await boss.get('/api/admin/accounts')).body.accounts;
  const of = (e) => list.find((a) => a.email === e);
  assert.equal(of('ann@example.com').country, 'CA'); assert.ok(of('ann@example.com').country_at);
  assert.equal(of('ian@example.com').country, null); assert.equal(of('boss@example.com').country, null);
  await ann.get('/api/me', { 'cf-ipcountry': '<script>' }); assert.equal((await boss.get('/api/admin/accounts')).body.accounts.find((a) => a.email === 'ann@example.com').country, 'CA', 'junk is ignored');
  await ann.get('/api/me', { 'cf-ipcountry': 'MX' }); assert.equal((await boss.get('/api/admin/accounts')).body.accounts.find((a) => a.email === 'ann@example.com').country, 'MX');
  assert.equal((await ann.get('/api/admin/accounts')).status, 404);
  assert.ok(!JSON.stringify((await ann.get('/api/me')).body).includes('web_country'), 'not sent to the account itself');
});
