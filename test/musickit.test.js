// Apple Music in the Neon Coast radio: the site makes a short-lived developer token from its MusicKit key, for tester accounts only.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const PEM = privateKey.export({ type: 'pkcs8', format: 'pem' });

async function run(extra, fn) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mk-'));
  const app = createApp({ port: 0, dataDir, mail: null, log: () => {}, adminEmails: 'ed@example.com', masterKey: crypto.randomBytes(32).toString('base64'), ...extra });
  const base = `http://127.0.0.1:${await app.listen()}`; app.cfg.publicUrl = base;
  const person = () => { let cookie = ''; return async (method, url, body) => { const res = await fetch(base + url, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined }); const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0]; return { status: res.status, body: await res.json().catch(() => null) }; }; };
  try { await fn({ person, base }); } finally { await app.close(); fs.rmSync(dataDir, { recursive: true, force: true }); }
}

test('Apple Music token: only tester accounts get it, and only once the key is set up', async () => {
  await run({}, async ({ person }) => {
    const ed = person(); await ed('POST', '/api/signup', { email: 'ed@example.com', name: 'Ed', password: 'correct horse' });
    const other = person(); await other('POST', '/api/signup', { email: 'sam@example.com', name: 'Sam', password: 'correct horse' });
    assert.equal((await ed('GET', '/api/musickit/token')).status, 503, 'tester, key not set yet');
    assert.equal((await other('GET', '/api/musickit/token')).status, 404);
  });
  await run({ appleTeamId: 'TEAM123456', musicKitKeyId: 'KEY1234567', musicKitPrivateKey: PEM.replace(/\n/g, '\\n') }, async ({ person, base }) => {
    const ed = person(); await ed('POST', '/api/signup', { email: 'ed@example.com', name: 'Ed', password: 'correct horse' });
    const other = person(); await other('POST', '/api/signup', { email: 'sam@example.com', name: 'Sam', password: 'correct horse' });
    assert.equal((await other('GET', '/api/musickit/token')).status, 404, 'other accounts never get one');
    const { status, body } = await ed('GET', '/api/musickit/token'); assert.equal(status, 200);
    const [h, b, s] = body.token.split('.');
    assert.deepEqual(JSON.parse(Buffer.from(h, 'base64url')), { alg: 'ES256', kid: 'KEY1234567', typ: 'JWT' });
    const claims = JSON.parse(Buffer.from(b, 'base64url'));
    assert.equal(claims.iss, 'TEAM123456'); assert.ok(claims.exp - claims.iat <= 6 * 30 * 86400);
    assert.ok(crypto.verify('sha256', Buffer.from(h + '.' + b), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')), 'signed by the key');
    assert.ok(!JSON.stringify(body).includes('PRIVATE'), 'the key is never sent');
  });
});

test('Apple Music key: pasted any which way still signs', async () => {
  const { createMusicKit } = await import('../src/musickit.js');
  const body = PEM.replace(/-----[A-Z ]+-----/g, '').replace(/\s+/g, '');
  for (const pasted of [PEM, PEM.replace(/\n/g, '\r\n'), PEM.replace(/\n/g, '\\n'), `"${PEM}"`, '-----BEGIN PRIVATE KEY----- ' + body + ' -----END PRIVATE KEY-----', body]) {
    const tok = createMusicKit({ appleTeamId: 'T', musicKitKeyId: 'K', musicKitPrivateKey: pasted }).developerToken('x');
    const [h, b, s] = tok.split('.');
    assert.ok(crypto.verify('sha256', Buffer.from(h + '.' + b), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')));
  }
});
