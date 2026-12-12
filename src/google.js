// "Continue with Google": the standard OpenID Connect sign-in (authorization code with PKCE).
// It is off until GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set. Google's answer is read from Google itself over HTTPS,
// and the email must be one Google says it has verified.
import crypto from 'node:crypto';
import { safePost } from './outbound.js';

const b64u = (buf) => Buffer.from(buf).toString('base64url');
const ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);
const TTL = 10 * 60_000;

export function createGoogle(cfg) {
  const pending = new Map(); // state -> { verifier, nonce, exp }
  const enabled = () => !!(cfg.googleClientId && cfg.googleClientSecret);
  const redirectUri = () => cfg.publicUrl + '/auth/google/callback';

  // purpose 'delete' (with the account's id and email) re-checks who you are before deleting an account; it never signs anyone in.
  function start({ purpose = 'signin', userId = null, hint = '' } = {}) {
    const now = Date.now();
    for (const [k, v] of pending) if (v.exp < now) pending.delete(k);
    if (pending.size > 5000) throw new Error('busy');
    const state = b64u(crypto.randomBytes(24)), nonce = b64u(crypto.randomBytes(16)), verifier = b64u(crypto.randomBytes(32));
    pending.set(state, { verifier, nonce, exp: now + TTL, purpose, userId });
    const q = new URLSearchParams({
      client_id: cfg.googleClientId, redirect_uri: redirectUri(), response_type: 'code', scope: 'openid email profile',
      state, nonce, code_challenge: b64u(crypto.createHash('sha256').update(verifier).digest()), code_challenge_method: 'S256',
      prompt: 'select_account',
      ...(hint ? { login_hint: hint } : {}),
    });
    return { state, url: 'https://accounts.google.com/o/oauth2/v2/auth?' + q };
  }

  // Returns { email, name } or throws.
  async function finish({ code, state, cookieState }) {
    const p = pending.get(String(state || ''));
    pending.delete(String(state || ''));
    if (!p || p.exp < Date.now() || !cookieState || cookieState !== state) throw new Error('state');
    if (!code) throw new Error('no_code');
    const body = new URLSearchParams({
      code: String(code), client_id: cfg.googleClientId, client_secret: cfg.googleClientSecret,
      redirect_uri: redirectUri(), grant_type: 'authorization_code', code_verifier: p.verifier,
    }).toString();
    const res = await (cfg.googleFetch || safePost)('https://oauth2.googleapis.com/token',
      { headers: { 'content-type': 'application/x-www-form-urlencoded' }, body, timeoutMs: 15_000 }, { allowPrivate: false });
    if (res.status < 200 || res.status >= 300) throw new Error('token');
    let idToken;
    try { idToken = JSON.parse(res.text).id_token; } catch { throw new Error('token'); }
    const parts = String(idToken || '').split('.');
    if (parts.length !== 3) throw new Error('token');
    let c;
    try { c = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')); } catch { throw new Error('token'); }
    if (!ISSUERS.has(c.iss) || c.aud !== cfg.googleClientId || !(c.exp * 1000 > Date.now()) || c.nonce !== p.nonce) throw new Error('claims');
    if (c.email_verified !== true || typeof c.email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email)) throw new Error('email');
    return { email: c.email.toLowerCase(), name: String(c.name || '').trim(), purpose: p.purpose || 'signin', userId: p.userId || null };
  }

  // The iPhone app signs in through the same Google client: after Google answers, the website hands the app a one-time code
  // (in its own address, twobot2://), and the app trades it for a session. The code is good once, for two minutes.
  const handoffs = new Map(); // code -> { email, name, exp }
  function handoff(who) {
    const now = Date.now();
    for (const [k, v] of handoffs) if (v.exp < now) handoffs.delete(k);
    if (handoffs.size > 5000) throw new Error('busy');
    const code = b64u(crypto.randomBytes(24));
    handoffs.set(code, { email: who.email, name: who.name, exp: now + 120_000 });
    return code;
  }
  function redeem(code) {
    const h = handoffs.get(String(code || ''));
    handoffs.delete(String(code || ''));
    if (!h || h.exp < Date.now()) throw new Error('code');
    return { email: h.email, name: h.name };
  }

  const purposeOf = (state) => pending.get(String(state || ''))?.purpose || null; // read only; finish() uses the state up

  return { enabled, start, finish, handoff, redeem, purposeOf };
}
