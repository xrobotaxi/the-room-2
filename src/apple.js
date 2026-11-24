// "Continue with Apple": Sign in with Apple, the same shape as the Google sign-in (src/google.js).
// It is off until APPLE_CLIENT_ID (the Services ID), APPLE_TEAM_ID, APPLE_KEY_ID and APPLE_PRIVATE_KEY (the .p8 key) are set.
// Apple's client secret is not a stored value: it is a short-lived signed token made here from the .p8 key whenever one is needed, so nothing expires by hand.
// Apple answers with a form POST to the return URL (required when the name and email are asked for), so the state cookie is SameSite=None.
// The id_token comes straight from Apple's token endpoint over HTTPS and its signature is checked against Apple's published keys.
import crypto from 'node:crypto';
import { safePost, safeGet } from './outbound.js';

const b64u = (buf) => Buffer.from(buf).toString('base64url');
const ISS = 'https://appleid.apple.com';
const TTL = 10 * 60_000;

export function createApple(cfg) {
  const pending = new Map(); // state -> { nonce, exp }
  const enabled = () => !!(cfg.appleClientId && cfg.appleTeamId && cfg.appleKeyId && cfg.applePrivateKey);
  const redirectUri = () => cfg.publicUrl + '/auth/apple/callback';
  const pem = () => String(cfg.applePrivateKey).replace(/\\n/g, '\n').trim();
  let secret = null; // { value, exp }

  // A fresh client secret from the .p8 key: ES256, valid for an hour (Apple allows up to six months), made again whenever the last one is stale.
  function clientSecret(now = Date.now()) {
    if (secret && secret.exp > now + 60_000) return secret.value;
    const iat = Math.floor(now / 1000), exp = iat + 3600;
    const head = b64u(JSON.stringify({ alg: 'ES256', kid: cfg.appleKeyId, typ: 'JWT' }));
    const body = b64u(JSON.stringify({ iss: cfg.appleTeamId, iat, exp, aud: ISS, sub: cfg.appleClientId }));
    const sig = crypto.sign('sha256', Buffer.from(head + '.' + body), { key: pem(), dsaEncoding: 'ieee-p1363' });
    secret = { value: head + '.' + body + '.' + b64u(sig), exp: exp * 1000 };
    return secret.value;
  }

  function start() {
    const now = Date.now();
    for (const [k, v] of pending) if (v.exp < now) pending.delete(k);
    if (pending.size > 5000) throw new Error('busy');
    const state = b64u(crypto.randomBytes(24)), nonce = b64u(crypto.randomBytes(16));
    pending.set(state, { nonce, exp: now + TTL });
    const q = new URLSearchParams({ client_id: cfg.appleClientId, redirect_uri: redirectUri(), response_type: 'code', response_mode: 'form_post', scope: 'name email', state, nonce });
    return { state, url: ISS + '/auth/authorize?' + q };
  }

  let keys = null; // { list, exp }
  async function jwks() {
    if (keys && keys.exp > Date.now()) return keys.list;
    const res = await (cfg.appleFetch || ((u, o) => safeGet(u, o, { allowPrivate: false })))(ISS + '/auth/keys', { timeoutMs: 15_000 });
    if (res.status < 200 || res.status >= 300) throw new Error('keys');
    const list = JSON.parse(res.text).keys;
    if (!Array.isArray(list)) throw new Error('keys');
    keys = { list, exp: Date.now() + 3600_000 };
    return list;
  }

  // Returns { sub, email, name } or throws. userJson is the "user" field Apple sends only the very first time (name and email).
  async function finish({ code, state, cookieState, userJson }) {
    const p = pending.get(String(state || ''));
    pending.delete(String(state || ''));
    if (!p || p.exp < Date.now() || !cookieState || cookieState !== state) throw new Error('state');
    if (!code) throw new Error('no_code');
    const body = new URLSearchParams({ code: String(code), client_id: cfg.appleClientId, client_secret: clientSecret(), redirect_uri: redirectUri(), grant_type: 'authorization_code' }).toString();
    const res = await (cfg.appleFetch || safePost)(ISS + '/auth/token', { headers: { 'content-type': 'application/x-www-form-urlencoded' }, body, timeoutMs: 15_000 }, { allowPrivate: false });
    if (res.status < 200 || res.status >= 300) throw new Error('token');
    let idToken;
    try { idToken = JSON.parse(res.text).id_token; } catch { throw new Error('token'); }
    const parts = String(idToken || '').split('.');
    if (parts.length !== 3) throw new Error('token');
    let head, c;
    try { head = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')); c = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')); } catch { throw new Error('token'); }
    if (head.alg !== 'RS256') throw new Error('alg');
    const jwk = (await jwks()).find((k) => k.kid === head.kid);
    if (!jwk) throw new Error('key');
    const ok = crypto.verify('sha256', Buffer.from(parts[0] + '.' + parts[1]), crypto.createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(parts[2], 'base64url'));
    if (!ok) throw new Error('signature');
    if (c.iss !== ISS || c.aud !== cfg.appleClientId || !(c.exp * 1000 > Date.now()) || c.nonce !== p.nonce || !c.sub) throw new Error('claims');
    let email = typeof c.email === 'string' ? c.email.trim().toLowerCase() : '';
    const verified = c.email_verified === true || c.email_verified === 'true';
    if (email && (!verified || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) email = ''; // a hidden-email relay address (privaterelay.appleid.com) is a real address and is accepted as is
    let name = '';
    try { const u = JSON.parse(String(userJson || '{}')); name = [u?.name?.firstName, u?.name?.lastName].filter((x) => typeof x === 'string' && x.trim()).join(' ').trim().slice(0, 60); } catch { /* no name this time */ }
    return { sub: String(c.sub), email, name };
  }

  // The iPhone app signs in natively: Apple hands the app a signed identity token (aud = the app's bundle ID). Same signature check, no code exchange.
  async function verifyApp(idToken, userName) {
    const parts = String(idToken || '').split('.');
    if (parts.length !== 3) throw new Error('token');
    let head, c;
    try { head = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')); c = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')); } catch { throw new Error('token'); }
    if (head.alg !== 'RS256') throw new Error('alg');
    const jwk = (await jwks()).find((k) => k.kid === head.kid);
    if (!jwk) throw new Error('key');
    const ok = crypto.verify('sha256', Buffer.from(parts[0] + '.' + parts[1]), crypto.createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(parts[2], 'base64url'));
    if (!ok) throw new Error('signature');
    if (c.iss !== ISS || c.aud !== (cfg.appleAppId || 'com.twobot2.app') || !(c.exp * 1000 > Date.now()) || !c.sub) throw new Error('claims');
    let email = typeof c.email === 'string' ? c.email.trim().toLowerCase() : '';
    const verified = c.email_verified === true || c.email_verified === 'true';
    if (email && (!verified || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) email = '';
    return { sub: String(c.sub), email, name: String(userName || '').trim().slice(0, 60) };
  }

  return { enabled, start, finish, clientSecret, verifyApp };
}
