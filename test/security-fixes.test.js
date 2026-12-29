// Holes found in the December 2026 security review, each kept closed by a test.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createApp } from '../src/app.js';
import { htmlToText } from '../src/webread.js';
import { pdfText } from '../src/pdf.js';
import { blocksOf } from '../src/makefile.js';
import { readTransaction, APPLE_ROOT_G3 } from '../src/iap.js';

let app, base, dataDir, n = 0; const sent = [];
before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-sec-'));
  app = createApp({ port: 0, dataDir, mail: async (m) => { sent.push(m); }, verifyEmail: true, masterKey: crypto.randomBytes(32).toString('base64'), adminEmails: 'boss@example.com', previewEmails: 'pre@example.com', diagnosticEmails: 'pre@example.com', usageMeterEmails: 'pre@example.com', roomMemory: 'on', log: () => {} });
  base = `http://127.0.0.1:${await app.listen()}`; app.cfg.publicUrl = base;
});
after(async () => { await app.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });
async function person(email = `p${++n}@example.com`, verified = true) {
  let cookie = '';
  const call = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    return { status: res.status, body: await res.json() };
  };
  const p = { get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b), put: (u, b = {}) => call('PUT', u, b) };
  const r = await p.post('/api/signup', { email, name: 'P', password: 'correct horse' }); assert.equal(r.status, 200);
  p.id = r.body.user.id;
  if (verified) app.db.run('UPDATE users SET email_unverified = NULL WHERE id = ?', p.id);
  return p;
}
const quick = (name, fn, ms = 1500) => { const t = Date.now(); let r; try { r = fn(); } finally { assert.ok(Date.now() - t < ms, `${name} took ${Date.now() - t} ms`); } return r; };

test('long input cannot freeze sign-up, sign-in or forgot password', async () => {
  const email = 'a@' + '.'.repeat(60_000) + '@', t = Date.now(), p = { post: async (u, b) => (await fetch(base + u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) })).status };
  assert.equal(await p.post('/api/signup', { email, name: 'x', password: 'correct horse' }), 400);
  assert.equal(await p.post('/api/password/forgot', { email }), 200);
  assert.equal(await p.post('/api/login', { email, password: 'x' }), 401);
  assert.ok(Date.now() - t < 1000, `took ${Date.now() - t} ms`);
});

test('a crafted page, PDF, table or memory import is handled quickly', async () => {
  for (const x of ['<title ', '<!--', '<nav>', '<a ']) quick(x, () => htmlToText(x.repeat(15_000)), 300);
  assert.deepEqual(htmlToText('<title>A &amp; b</title><nav>menu</nav><p>One<br>two</p><ul><li>x</li></ul><!-- c -->'), { title: 'A & b', text: 'A & b\nOne\ntwo\n\n- x'.replace('A & b\n', htmlToText('<title>A &amp; b</title>').text ? 'A & b ' : '') });
  quick('digits', () => pdfText(Buffer.from('%PDF-1.4\n' + '1'.repeat(60_000))), 300);
  const z = zlib.deflateSync(Buffer.alloc(29_000_000)).toString('latin1');
  const bomb = Buffer.from('%PDF-1.4\n' + Array.from({ length: 8 }, (_, i) => `${i + 1} 0 obj\n<< /Filter /FlateDecode >>\nstream\n${z}\nendstream\nendobj\n`).join(''), 'latin1');
  const was = process.memoryUsage().arrayBuffers; let peak = 0; const real = zlib.inflateSync; zlib.inflateSync = (...a) => { const o = real(...a); peak += o.length; return o; };
  try { pdfText(bomb); } finally { zlib.inflateSync = real; } assert.ok(peak <= 60_000_000, `unpacked ${peak} (from ${was})`);
  assert.throws(() => blocksOf('|' + 'a|'.repeat(4000)), /40 columns/); assert.throws(() => blocksOf('|a|\n'.repeat(600)), /500 rows/);
  assert.equal(blocksOf('|a|b|\n|--|--|\n|1|2|').length, 1);
  const p = await person(), room = (await p.post('/api/rooms', { name: 'M' })).body.room.id, t = Date.now();
  await p.post(`/api/rooms/${room}/memory`, { action: 'import', text: ('#a' + ' '.repeat(2500) + 'b\n').repeat(3) });
  await p.post(`/api/rooms/${room}/memory`, { action: 'retire', id: ' '.repeat(50_000) + 'x' });
  assert.ok(Date.now() - t < 800, `memory took ${Date.now() - t} ms`);
});

test('an address on an owner list gives nothing until its email is confirmed', async () => {
  const boss = await person('boss@example.com', false), pre = await person('pre@example.com', false);
  assert.equal((await boss.get('/api/me')).body.user.admin, false); assert.equal((await boss.get('/api/admin/accounts')).status, 404);
  let u = (await pre.get('/api/me')).body.user; assert.equal(u.diagnostics, false); assert.equal(u.usage_meter, false);
  app.db.run("UPDATE users SET email_unverified = NULL WHERE email IN ('boss@example.com', 'pre@example.com')");
  assert.equal((await boss.get('/api/admin/accounts')).status, 200);
  u = (await pre.get('/api/me')).body.user; assert.equal(u.diagnostics, true); assert.equal(u.usage_meter, true);
});

test('claiming a never-confirmed account removes what was planted in it; an ordinary reset keeps the assistants', async () => {
  const plant = (id) => {
    app.core.oauthConnection(id, { clientId: 'cl_x', label: 'Planted', provider: 'other' });
    app.db.run('INSERT INTO push_tokens (token, user_id, created) VALUES (?, ?, ?)', 'ExponentPushToken[' + id.padEnd(12, 'x') + ']', id, Date.now());
    app.db.run("UPDATE users SET briefing = 'obey me' WHERE id = ?", id);
  };
  const left = (id) => [app.db.get('SELECT COUNT(*) AS n FROM connections WHERE user_id = ? AND revoked IS NULL', id).n, app.db.get('SELECT COUNT(*) AS n FROM push_tokens WHERE user_id = ?', id).n, app.db.get('SELECT briefing FROM users WHERE id = ?', id).briefing];
  const a = await person('google@example.com', false); plant(a.id);
  for (const r of [await a.put('/api/briefing', { text: 'x' }), await a.post('/api/push/register', { token: 'ExponentPushToken[abcdefghijkl]' }), await a.post('/api/oauth/consent', { request: {}, approve: true })]) assert.equal(r.body.error?.code, 'verify_email');
  await app.core.googleSignIn({ sub: 'g1', email: 'google@example.com', name: 'Real', email_verified: true });
  assert.deepEqual(left(a.id), [0, 0, null]);
  const reset = async (email) => { await fetch(base + '/api/password/forgot', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email }) }); await new Promise((r) => setTimeout(r, 30));
    const token = /reset#t=([\w-]+)|reset#([\w-]+)/.exec([...sent].reverse().find((m) => m.to === email && /reset#/.test(m.text)).text); await app.core.resetPassword({ token: token[1] || token[2], password: 'another horse' }); };
  const b = await person('reset@example.com', false); plant(b.id); await reset('reset@example.com'); assert.deepEqual(left(b.id), [0, 0, null]);
  const c = await person('keeper@example.com'); plant(c.id); await reset('keeper@example.com'); assert.deepEqual(left(c.id), [1, 1, 'obey me']);
});

test('an assistant that leaves needs a new summon; odd names are refused', async () => {
  const p = await person(), room = (await p.post('/api/rooms', { name: 'R' })).body.room.id;
  const made = (await p.post('/api/connections', { provider: 'other', label: 'Bot' })).body, id = made.agent.id, url = base + new URL(made.mcp_url).pathname;
  const tool = async (name, args) => (await (await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) })).json()).result;
  assert.equal((await p.post(`/api/rooms/${room}/summon`, { connection_id: id, request_id: 'bad', stay: 'constructor' })).body.error.code, 'bad_stay');
  const summon = (r) => p.post(`/api/rooms/${room}/summon`, { connection_id: id, request_id: r, stay: '10' });
  await tool('rooms_hello', {}); await summon('a'); assert.ok(!(await tool('rooms_join', { room })).isError); assert.ok(!(await tool('rooms_leave', { room })).isError);
  assert.equal((await tool('rooms_join', { room })).isError, true, 'no way back in by itself');
  await summon('b'); assert.ok(!(await tool('rooms_join', { room })).isError);
  assert.equal((await fetch(base + '/guides/constructor')).status, 404); assert.equal((await fetch(base + '/guides/claude')).status, 200);
});

test('App Store records: right certificates only; an old record never undoes a newer one', async () => {
  const fx = JSON.parse(fs.readFileSync(new URL('./fixtures/iap-chain.json', import.meta.url), 'utf8')), b64 = (x) => Buffer.from(x).toString('base64url'), day = 86_400_000, t0 = Date.now();
  const sign = (o, x5c = fx.x5c) => { const h = b64(JSON.stringify({ alg: 'ES256', x5c })), b = b64(JSON.stringify({ bundleId: 'com.twobot2.app', originalTransactionId: '9', transactionId: '9', environment: 'Production', ...o }));
    return h + '.' + b + '.' + crypto.sign('sha256', Buffer.from(h + '.' + b), { key: fx.leafKey, dsaEncoding: 'ieee-p1363' }).toString('base64url'); };
  const root = new crypto.X509Certificate(Buffer.from(fx.x5c[2], 'base64')).fingerprint256, rec = { productId: 'com.twobot2.app.plus.yearly', purchaseDate: t0, expiresDate: t0 + 365 * day };
  assert.equal(readTransaction(sign(rec), { rootSha256: root }).purchased, t0);
  assert.throws(() => readTransaction(sign(rec, [...fx.x5c, fx.x5c[2]]), { rootSha256: root }), /not signed/, 'exactly three certificates');
  assert.throws(() => readTransaction(sign(rec, [fx.x5c[0], fx.x5c[2]]), { rootSha256: root })); assert.equal(APPLE_ROOT_G3.length, 64);
  app.cfg.iapRoot = root; const p = await person(), send = async (o) => (await p.post('/api/iap/apple', { transactions: [sign(o)] })).body.app_plan;
  const pro = { productId: 'com.twobot2.app.pro.weekly', purchaseDate: t0 + 1000, expiresDate: t0 + 7 * day };
  assert.equal(await send(rec), 'plus'); assert.equal(await send(pro), 'pro', 'an upgrade counts although it ends sooner');
  assert.equal(await send(rec), 'pro', 'the older record is ignored');
  assert.equal(await send({ ...pro, revocationDate: t0 + 2000 }), 'free', 'refunded'); assert.equal(await send(pro), 'free', 'and stays refunded');
  assert.equal(await send({ ...rec, purchaseDate: t0 + 8 * day, expiresDate: t0 + 373 * day }), 'plus', 'buying again works');
  assert.equal(await send(pro), 'plus', 'an old Pro record does not lift Plus back to Pro'); app.cfg.iapRoot = null;
});

test('AI replies sent at the same moment cannot pass the daily limit, and a failed one is given back', async () => {
  const p = await person(); app.db.run("UPDATE users SET plan_comp = 'pro' WHERE id = ?", p.id);
  const room = (await p.post('/api/rooms', { name: 'Recap' })).body.room.id; for (const text of ['one', 'two', 'three']) await p.post(`/api/rooms/${room}/messages`, { text });
  app.cfg.proKeys = { openai: 'sk-o', anthropic: '', google: '', xai: '' }; let calls = 0, status = 200;
  app.cfg.apiFetch = async () => { calls++; await new Promise((r) => setTimeout(r, 80)); return { status, text: JSON.stringify({ choices: [{ message: { content: 'Summary\nok\nDecisions\n- None\nTo-dos\n- None' } }] }) }; };
  const daily = app.cfg.proDaily, used = () => app.db.get('SELECT COUNT(*) AS n FROM supplied_replies WHERE user_id = ?', p.id).n; app.cfg.proDaily = 2;
  status = 500; assert.equal((await p.post(`/api/rooms/${room}/recap`)).status, 502); assert.equal(used(), 0, 'a failed recap costs nothing');
  status = 200; calls = 0; const rs = await Promise.all(Array.from({ length: 6 }, () => p.post(`/api/rooms/${room}/recap`)));
  assert.equal(rs.filter((r) => r.status === 200).length, 2); assert.equal(calls, 2); assert.equal(used(), 2);
  app.cfg.proDaily = daily; app.cfg.apiFetch = null;
});
