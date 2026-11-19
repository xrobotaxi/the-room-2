// Free-plan limits: 1 room of your own, 3 people per room, 3 of your AI assistants in a room at once, 30 days of history.
// Plus has none of these. Nothing is deleted.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

let app, base, dataDir;
before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-limits-'));
  app = createApp({ port: 0, dataDir, allowPrivateCallbacks: true, mail: async () => {}, agentMinGapMs: 0, masterKey: crypto.randomBytes(32).toString('base64'), planLimits: true });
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
  const r = await p.post('/api/signup', { email: `${name.toLowerCase()}${++n}@example.com`, name, password: 'correct horse' });
  p.id = r.body.user.id;
  return p;
}
const makePlus = (id) => app.db.run("UPDATE users SET plan = 'plus', sub_status = 'active' WHERE id = ?", id);
const inviteCode = async (p, roomId) => (await p.post(`/api/rooms/${roomId}/invite-link`)).body.url.split('/join/')[1];

test('Free: one room of your own; Plus: more', async () => {
  const a = await newPerson('Ann');
  assert.equal((await a.post('/api/rooms', { name: 'One' })).status, 200);
  const second = await a.post('/api/rooms', { name: 'Two' });
  assert.equal(second.status, 403);
  assert.equal(second.body.error.code, 'plan_limit');
  makePlus(a.id);
  assert.equal((await a.post('/api/rooms', { name: 'Two' })).status, 200);
});

test('Free: a room holds 3 people; the people already in it are never removed; Plus owner: no limit', async () => {
  const o = await newPerson('Olga');
  const room = (await o.post('/api/rooms', { name: 'Small' })).body.room;
  const code = await inviteCode(o, room.id);
  const b = await newPerson('Ben'), c = await newPerson('Cy'), d = await newPerson('Di');
  assert.equal((await b.post('/api/join', { code })).status, 200);
  assert.equal((await c.post('/api/join', { code })).status, 200);
  const full = await d.post('/api/join', { code });
  assert.equal(full.status, 403);
  assert.equal(full.body.error.code, 'plan_limit');
  assert.equal((await c.post('/api/join', { code })).status, 200, 'someone already in the room can use the link again');
  makePlus(o.id);
  assert.equal((await d.post('/api/join', { code })).status, 200);
});

test('Free: history older than 30 days is hidden (not deleted) and comes back with Plus', async () => {
  const o = await newPerson('Hal');
  const room = (await o.post('/api/rooms', { name: 'Old' })).body.room;
  await o.post(`/api/rooms/${room.id}/messages`, { text: 'old news' });
  await o.post(`/api/rooms/${room.id}/messages`, { text: 'fresh news' });
  app.db.run("UPDATE messages SET created = ? WHERE room_id = ? AND body = 'old news'", Date.now() - 40 * 86_400_000, room.id);
  let v = (await o.get(`/api/rooms/${room.id}`)).body;
  assert.deepEqual(v.messages.filter((m) => m.kind === 'human').map((m) => m.text), ['fresh news']);
  assert.equal(v.room.history_hidden, true);
  makePlus(o.id);
  v = (await o.get(`/api/rooms/${room.id}`)).body;
  assert.deepEqual(v.messages.filter((m) => m.kind === 'human').map((m) => m.text), ['old news', 'fresh news']);
  assert.equal(v.room.history_hidden, false);
});

test('limits are off unless switched on', async () => {
  app.cfg.planLimits = false;
  const a = await newPerson('Free');
  assert.equal((await a.post('/api/rooms', { name: 'One' })).status, 200);
  assert.equal((await a.post('/api/rooms', { name: 'Two' })).status, 200);
  app.cfg.planLimits = true;
});

test('before billing is public, testing accounts get the limits when Stripe is set up; everyone else does not', async () => {
  app.cfg.planLimits = false;
  app.cfg.stripeSecretKey = 'rk_test_x';
  app.cfg.diagnosticEmails = ['tester9@example.com'];
  const p = person();
  await p.post('/api/signup', { email: 'tester9@example.com', name: 'T', password: 'correct horse' });
  assert.equal((await p.post('/api/rooms', { name: 'One' })).status, 200);
  assert.equal((await p.post('/api/rooms', { name: 'Two' })).body.error.code, 'plan_limit');
  const other = await newPerson('Other');
  assert.equal((await other.post('/api/rooms', { name: 'One' })).status, 200);
  assert.equal((await other.post('/api/rooms', { name: 'Two' })).status, 200);
  app.cfg.stripeSecretKey = ''; app.cfg.diagnosticEmails = []; app.cfg.planLimits = true;
});

test('owner Accounts page: only owner emails can open it; a given plan lifts the Free limits and shows on /api/me', async () => {
  const owner = await newPerson('Owner');
  const oe = (await owner.get('/api/me')).body.user.email;
  const fam = await newPerson('Nephew');
  assert.equal((await owner.get('/api/admin/accounts')).status, 404, 'hidden from everyone until listed');
  app.cfg.adminEmails = [oe];
  assert.equal((await owner.get('/api/me')).body.user.admin, true);
  assert.equal((await fam.get('/api/me')).body.user.admin, false);
  assert.equal((await fam.get('/api/admin/accounts')).status, 404);
  const list = (await owner.get('/api/admin/accounts')).body;
  assert.ok(list.totals.accounts >= 2);
  const row = list.accounts.find((a) => a.id === fam.id);
  assert.equal(row.plan, 'free');
  assert.ok(!JSON.stringify(list).includes('pass_hash'));
  // Give the nephew Plus: no more room limit.
  await fam.post('/api/rooms', { name: 'One' });
  assert.equal((await fam.post('/api/rooms', { name: 'Two' })).status, 403);
  const after = (await owner.post(`/api/admin/accounts/${fam.id}/plan`, { plan: 'plus' })).body;
  assert.equal(after.accounts.find((a) => a.id === fam.id).plan, 'plus');
  assert.equal((await fam.get('/api/me')).body.user.plan, 'plus');
  assert.equal((await fam.post('/api/rooms', { name: 'Two' })).status, 200);
  assert.equal((await fam.post(`/api/admin/accounts/${owner.id}/plan`, { plan: 'pro' })).status, 404, 'non-owners cannot give plans');
  await owner.post(`/api/admin/accounts/${fam.id}/plan`, { plan: 'free' });
  assert.equal((await fam.get('/api/me')).body.user.plan, 'free');
  app.cfg.adminEmails = [];
});
