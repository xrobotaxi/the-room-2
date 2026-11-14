// OAuth 2.0 for the MCP endpoint: this site is its own authorization server.
//
// What each part is based on (checked against the live specs, Nov 2026; see OAUTH.md for the full table):
//   - Protected resource metadata ........ RFC 9728 (required by the MCP authorization spec)
//   - Authorization server metadata ...... RFC 8414 (the MCP spec requires 8414 or OIDC discovery)
//   - Client registration ................ RFC 7591 Dynamic Client Registration (MCP spec: MAY, deprecated but still supported)
//   - PKCE ............................... S256 only
//   - Token audience ..................... RFC 8707 `resource`
//   - Issuer in the authorization response RFC 9207 (`iss`)
import crypto from 'node:crypto';
import { rid, sha, safeEq } from './crypto.js';

export class OAuthError extends Error {
  constructor(status, error, description, headers = {}) { super(description || error); this.status = status; this.error = error; this.description = description || ''; this.headers = headers; }
}

const SCOPE = 'rooms';
const MAX_CLIENTS = 20_000;       // a hard cap so open registration cannot fill the disk
const REG_PER_HOUR = 30;          // registrations per address per hour
const REG_ALL_PER_HOUR = 600;     // and across every address, since an address can be forged
const MAX_REDIRECTS = 10;

// Printable text only, no control characters, trimmed to a sensible length.
const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

function validRedirect(u) {
  if (typeof u !== 'string' || u.length > 2000) return false;
  let url;
  try { url = new URL(u); } catch { return false; }
  if (url.hash || url.username || url.password) return false;                 // no fragments, no embedded credentials
  if (url.protocol === 'https:') return true;                                  // MCP spec: redirect URIs are HTTPS or localhost
  if (url.protocol === 'http:') return ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  return false;
}

export function createOAuth({ db, cfg, core }) {
  const issuer = cfg.publicUrl;
  const resource = () => cfg.publicUrl + '/mcp';       // the address people add as the connector
  const regHits = new Map();                           // address -> { count, windowStart }
  const allHits = { count: 0, windowStart: Date.now() };

  const resourceOk = (r) => { r = String(r || ''); return r === resource() || r === cfg.publicUrl || r === cfg.publicUrl + '/'; };

  const protectedResourceMetadata = () => ({
    resource: resource(),
    authorization_servers: [cfg.publicUrl],
    scopes_supported: [SCOPE],
    bearer_methods_supported: ['header'],
    resource_name: `${cfg.siteName} (AI Room)`,
    resource_documentation: cfg.publicUrl + '/docs',
  });

  const authorizationServerMetadata = () => ({
    issuer: cfg.publicUrl,
    authorization_endpoint: cfg.publicUrl + '/oauth/authorize',
    token_endpoint: cfg.publicUrl + '/oauth/token',
    registration_endpoint: cfg.publicUrl + '/oauth/register',
    revocation_endpoint: cfg.publicUrl + '/oauth/revoke',
    scopes_supported: [SCOPE],
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['none'],
    revocation_endpoint_auth_methods_supported: ['none'],
    code_challenge_methods_supported: ['S256'],
    authorization_response_iss_parameter_supported: true,
    service_documentation: cfg.publicUrl + '/docs',
  });

  // The header an unauthenticated or badly authenticated call to /mcp gets back (RFC 9728 section 5.1, MCP spec).
  const challenge = (error, description) => {
    let v = `Bearer resource_metadata="${cfg.publicUrl}/.well-known/oauth-protected-resource/mcp", scope="${SCOPE}"`;
    if (error) v += `, error="${error}"` + (description ? `, error_description="${description.replace(/"/g, "'")}"` : '');
    return v;
  };

  // ---- RFC 7591 dynamic client registration ----
  function register(body, ip) {
    const t = Date.now();
    if (t - allHits.windowStart > 3_600_000) { allHits.count = 0; allHits.windowStart = t; }
    if (++allHits.count > REG_ALL_PER_HOUR) throw new OAuthError(429, 'temporarily_unavailable', 'Too many registrations right now. Try again later.', { 'retry-after': '600' });
    const hit = regHits.get(ip);
    if (!hit || t - hit.windowStart > 3_600_000) regHits.set(ip, { count: 1, windowStart: t });
    else if (++hit.count > REG_PER_HOUR) throw new OAuthError(429, 'temporarily_unavailable', 'Too many registrations from this address. Try again later.', { 'retry-after': '3600' });
    if (regHits.size > 5000) for (const [k, v] of regHits) if (t - v.windowStart > 3_600_000) regHits.delete(k);
    if (db.get('SELECT COUNT(*) AS n FROM oauth_clients').n >= MAX_CLIENTS) throw new OAuthError(503, 'temporarily_unavailable', 'Registration is closed for now.');

    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new OAuthError(400, 'invalid_client_metadata', 'Send a JSON object.');
    const uris = body.redirect_uris;
    if (!Array.isArray(uris) || !uris.length || uris.length > MAX_REDIRECTS) throw new OAuthError(400, 'invalid_redirect_uri', 'redirect_uris must list between 1 and 10 addresses.');
    if (!uris.every(validRedirect)) throw new OAuthError(400, 'invalid_redirect_uri', 'Each redirect URI must be https, or http on localhost, with no fragment.');
    const redirectUris = [...new Set(uris)];

    // Only the flows this server supports. A request for something else is refused rather than silently changed.
    const grants = body.grant_types === undefined ? ['authorization_code'] : body.grant_types;
    if (!Array.isArray(grants) || !grants.every((g) => ['authorization_code', 'refresh_token'].includes(g))) throw new OAuthError(400, 'invalid_client_metadata', 'grant_types may only be authorization_code and refresh_token.');
    const responses = body.response_types === undefined ? ['code'] : body.response_types;
    if (!Array.isArray(responses) || !responses.every((r) => r === 'code')) throw new OAuthError(400, 'invalid_client_metadata', 'response_types may only be code.');
    // Every client here is a public client (PKCE, no secret). RFC 7591 lets the server substitute a default for an
    // omitted or rejected token_endpoint_auth_method; the registered value is echoed back.
    const method = body.token_endpoint_auth_method;
    if (method !== undefined && method !== 'none') throw new OAuthError(400, 'invalid_client_metadata', 'Only token_endpoint_auth_method "none" (a public client using PKCE) is supported.');
    if (body.scope !== undefined) {
      const wanted = String(body.scope).split(/\s+/).filter(Boolean);
      if (wanted.some((s) => s !== SCOPE && s !== 'offline_access')) throw new OAuthError(400, 'invalid_client_metadata', `Supported scope: ${SCOPE}.`);
    }
    const name = clean(body.client_name, 80) || 'An app';
    let clientUri = null;
    try { const u = new URL(String(body.client_uri || '')); if (u.protocol === 'https:' && String(body.client_uri).length <= 500) clientUri = u.href; } catch { /* optional */ }

    const clientId = rid('cl_', 18);
    const created = Date.now();
    db.run('INSERT INTO oauth_clients (client_id, client_name, redirect_uris, client_uri, created) VALUES (?, ?, ?, ?, ?)',
      clientId, name, JSON.stringify(redirectUris), clientUri, created);
    return {
      client_id: clientId, client_id_issued_at: Math.floor(created / 1000),
      client_name: name, redirect_uris: redirectUris,
      grant_types: [...new Set(grants)],
      response_types: ['code'], token_endpoint_auth_method: 'none', scope: SCOPE,
      ...(clientUri ? { client_uri: clientUri } : {}),
    };
  }

  const getClient = (id) => {
    const c = db.get('SELECT * FROM oauth_clients WHERE client_id = ?', String(id || ''));
    return c ? { ...c, redirect_uris: JSON.parse(c.redirect_uris) } : null;
  };


  // ---------- authorization request (what the app sent the person's browser here with) ----------
  const ACCESS_TTL = 60 * 60_000;                 // an access token works for 1 hour
  const REFRESH_TTL = 60 * 24 * 3_600_000;        // a refresh token for 60 days; each use hands out a new one
  const CODE_TTL = 60_000;                        // a code must be exchanged within a minute
  const REFRESH_RETRY_MS = 60_000;                // the previous refresh token is still honoured for a minute, so a lost reply can be retried
  const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);
  // Addresses the two big assistants publish for their sign-in callbacks (Claude and ChatGPT developer docs).
  const RECOGNIZED = [
    { test: (u) => u.href === 'https://claude.ai/api/mcp/auth_callback', name: 'Claude (claude.ai)' },
    { test: (u) => u.origin === 'https://chatgpt.com' && (u.pathname === '/connector_platform_oauth_redirect' || /^\/connector\/oauth\/[\w-]+$/.test(u.pathname)), name: 'ChatGPT (chatgpt.com)' },
  ];

  // Exact match against what the app registered; loopback addresses may differ in port only (RFC 8252 section 7.3).
  function redirectAllowed(client, uri) {
    if (client.redirect_uris.includes(uri)) return true;
    let u; try { u = new URL(uri); } catch { return false; }
    if (u.protocol !== 'http:' || !LOOPBACK.has(u.hostname)) return false;
    return client.redirect_uris.some((r) => { try { const x = new URL(r); return x.protocol === 'http:' && LOOPBACK.has(x.hostname) && x.hostname === u.hostname && x.pathname === u.pathname && x.search === u.search; } catch { return false; } });
  }

  const redirectWith = (uri, params) => {
    const u = new URL(uri);
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') u.searchParams.set(k, v);
    u.searchParams.set('iss', cfg.publicUrl);       // RFC 9207: tells the app which server answered (also on errors)
    return u.href;
  };

  // Checks an authorization request. Returns { fatal } when it must NOT redirect anywhere (unknown app or address),
  // { redirect } for an error that goes back to the app, or { ok, ... } with what the approve screen shows.
  function inspect(q) {
    q = q && typeof q === 'object' ? q : {};
    const str = (k) => (typeof q[k] === 'string' ? q[k] : '');
    const client = getClient(str('client_id'));
    if (!client) return { fatal: 'This app is not registered here, so the sign-in cannot continue.' };
    const redirectUri = str('redirect_uri');
    if (!redirectUri) return { fatal: 'The app did not say where to send you back to.' };
    if (!redirectAllowed(client, redirectUri)) return { fatal: 'The address this app wants to send you back to does not match the one it registered.' };
    const state = str('state').slice(0, 512);
    const fail = (error, description) => ({ redirect: redirectWith(redirectUri, { error, error_description: description, state }) });
    if (str('response_type') !== 'code') return fail('unsupported_response_type', 'Only response_type=code is supported.');
    const challenge = str('code_challenge');
    if (!/^[A-Za-z0-9_-]{43,128}$/.test(challenge)) return fail('invalid_request', 'A PKCE code_challenge is required.');
    if (str('code_challenge_method') !== 'S256') return fail('invalid_request', 'code_challenge_method must be S256.');
    const res = str('resource');
    if (res && !resourceOk(res)) return fail('invalid_target', 'The resource must be this site\'s MCP address: ' + resource());
    if (str('scope') && str('scope').split(/\s+/).filter(Boolean).some((x) => x !== SCOPE && x !== 'offline_access')) return fail('invalid_scope', `Supported scope: ${SCOPE}.`);
    const u = new URL(redirectUri);
    const known = RECOGNIZED.find((r) => r.test(u));
    return { ok: true, client, redirectUri, state, challenge,
      view: { site_name: cfg.siteName, app_name: client.client_name, app_site: client.client_uri || null,
        return_to: u.host, recognized: known ? known.name : null, loopback: LOOPBACK.has(u.hostname),
        can: ['Join a room only when you press Summon, and read and post messages in that room.',
          'Read your About me note, and replace it if it decides to.',
          'See its own recent connection log (no message text).'],
        cannot: ['Enter a room you have not summoned it to.', 'See your password or email, or change your account.', 'See your other assistants, or their links.'] } };
  }

  const authPage = (q) => { const r = inspect(q); return r.ok ? { ok: true, ...r.view } : r.redirect ? { redirect: r.redirect } : { fatal: r.fatal }; };

  // The person pressed Approve or Deny. The browser carries their own signed-in session, so the code belongs to them.
  function consent(userId, q, approve) {
    const r = inspect(q);
    if (r.fatal) throw new OAuthError(400, 'invalid_request', r.fatal);
    if (r.redirect) return { redirect: r.redirect };
    if (!approve) return { redirect: redirectWith(r.redirectUri, { error: 'access_denied', error_description: 'The person said no.', state: r.state }) };
    const t = Date.now();
    db.run('DELETE FROM oauth_codes WHERE expires < ?', t - 3_600_000);
    const code = rid('oc_', 32);
    db.run('INSERT INTO oauth_codes (code_hash, client_id, user_id, redirect_uri, code_challenge, resource, scope, created, expires) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      sha(code), r.client.client_id, userId, r.redirectUri, r.challenge, resource(), SCOPE, t, t + CODE_TTL);
    return { redirect: redirectWith(r.redirectUri, { code, state: r.state }) };
  }

  // ---------- token endpoint ----------
  const tokenErr = (error, description, status = 400) => new OAuthError(status, error, description, { 'cache-control': 'no-store', pragma: 'no-cache' });
  const providerFor = (redirectUri) => { try { const h = new URL(redirectUri).hostname; return h === 'claude.ai' ? 'claude' : h === 'chatgpt.com' ? 'chatgpt_dot' : 'other'; } catch { return 'other'; } };
  const newTokens = () => ({ access: rid('oa_', 32), refresh: rid('or_', 32) });
  const tokenResponse = (t) => ({ access_token: t.access, token_type: 'Bearer', expires_in: Math.floor(ACCESS_TTL / 1000), refresh_token: t.refresh, scope: SCOPE });

  function revokeGrantRow(g) {
    if (g.revoked) return;
    db.run('UPDATE oauth_grants SET revoked = ? WHERE id = ?', Date.now(), g.id);
    const conn = core.connectionById(g.connection_id);
    // The assistant it was seated as goes away too: it leaves its rooms and cannot be summoned.
    if (conn) core.revokeConnection({ id: g.user_id }, conn.id);
  }

  function exchangeCode(p) {
    const code = String(p.code || ''), verifier = String(p.code_verifier || ''), redirectUri = String(p.redirect_uri || '');
    if (!code || !verifier || !redirectUri || !p.client_id) throw tokenErr('invalid_request', 'code, code_verifier, redirect_uri and client_id are required.');
    if (!/^[A-Za-z0-9\-._~]{43,128}$/.test(verifier)) throw tokenErr('invalid_grant', 'The code_verifier is not valid.');
    const client = getClient(p.client_id);
    if (!client) throw tokenErr('invalid_client', 'Unknown client.', 401);
    if (p.resource && !resourceOk(p.resource)) throw tokenErr('invalid_target', 'The resource must be ' + resource());
    const row = db.get('SELECT * FROM oauth_codes WHERE code_hash = ?', sha(code));
    if (!row || row.client_id !== client.client_id) throw tokenErr('invalid_grant', 'That code is not valid.');
    // A code works once. Presenting it again means it may have been stolen: everything issued from it is revoked.
    if (row.grant_id) { const g = db.get('SELECT * FROM oauth_grants WHERE id = ?', row.grant_id); if (g) revokeGrantRow(g); throw tokenErr('invalid_grant', 'That code was already used.'); }
    const claim = db.run('UPDATE oauth_codes SET grant_id = ? WHERE code_hash = ? AND grant_id IS NULL', 'pending', sha(code));
    if (!claim.changes) throw tokenErr('invalid_grant', 'That code was already used.');
    if (row.expires < Date.now()) throw tokenErr('invalid_grant', 'That code has expired.');
    if (row.redirect_uri !== redirectUri) throw tokenErr('invalid_grant', 'redirect_uri does not match the authorization request.');
    const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
    if (!safeEq(challenge, row.code_challenge)) throw tokenErr('invalid_grant', 'The code_verifier does not match the code_challenge.');

    const user = core.publicUser(row.user_id);
    if (!user) throw tokenErr('invalid_grant', 'That account no longer exists.');
    const provider = providerFor(redirectUri);
    const conn = core.oauthConnection(user.id, { clientId: client.client_id, label: client.client_name, provider });
    // Signing in again replaces the app's earlier grant for the same assistant.
    for (const old of db.all('SELECT * FROM oauth_grants WHERE connection_id = ? AND revoked IS NULL', conn.id)) db.run('UPDATE oauth_grants SET revoked = ? WHERE id = ?', Date.now(), old.id);
    const t = newTokens(); const at = Date.now(); const id = rid('g_', 10);
    db.run('INSERT INTO oauth_grants (id, connection_id, client_id, user_id, scope, resource, access_hash, access_expires, refresh_hash, refresh_expires, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      id, conn.id, client.client_id, user.id, row.scope, row.resource, sha(t.access), at + ACCESS_TTL, sha(t.refresh), at + REFRESH_TTL, at);
    db.run('UPDATE oauth_codes SET grant_id = ? WHERE code_hash = ?', id, sha(code));
    core.notifyUser(user.id);
    return tokenResponse(t);
  }

  function refresh(p) {
    const rt = String(p.refresh_token || '');
    if (!rt || !p.client_id) throw tokenErr('invalid_request', 'refresh_token and client_id are required.');
    const client = getClient(p.client_id);
    if (!client) throw tokenErr('invalid_client', 'Unknown client.', 401);
    if (p.resource && !resourceOk(p.resource)) throw tokenErr('invalid_target', 'The resource must be ' + resource());
    const h = sha(rt); const at = Date.now();
    let g = db.get('SELECT * FROM oauth_grants WHERE refresh_hash = ? AND client_id = ?', h, client.client_id);
    let retry = false;
    if (!g) {
      g = db.get('SELECT * FROM oauth_grants WHERE prev_refresh_hash = ? AND client_id = ?', h, client.client_id);
      if (!g) throw tokenErr('invalid_grant', 'That refresh token is not valid.');
      // The previous token again: a lost reply being retried, or a stolen token. Within a minute it is a retry.
      if (!g.prev_until || g.prev_until < at) { revokeGrantRow(g); throw tokenErr('invalid_grant', 'That refresh token was already used.'); }
      retry = true;
    }
    if (g.revoked) throw tokenErr('invalid_grant', 'That access was revoked.');
    if (g.refresh_expires < at) throw tokenErr('invalid_grant', 'That refresh token has expired.');
    if (!core.connectionById(g.connection_id)) throw tokenErr('invalid_grant', 'That access was revoked.');
    const t = newTokens();
    db.run('UPDATE oauth_grants SET access_hash = ?, access_expires = ?, refresh_hash = ?, refresh_expires = ?, prev_refresh_hash = ?, prev_until = ? WHERE id = ?',
      sha(t.access), at + ACCESS_TTL, sha(t.refresh), at + REFRESH_TTL, retry ? h : g.refresh_hash, retry ? g.prev_until : at + REFRESH_RETRY_MS, g.id);
    return tokenResponse(t);
  }

  function token(p) {
    p = p && typeof p === 'object' ? p : {};
    if (p.grant_type === 'authorization_code') return exchangeCode(p);
    if (p.grant_type === 'refresh_token') return refresh(p);
    throw tokenErr('unsupported_grant_type', 'Use authorization_code or refresh_token.');
  }

  // RFC 7009: always answers 200, whether or not the token was known, so it cannot be used to probe for tokens.
  function revokeToken(p) {
    const tok = String(p?.token || ''); const client = getClient(p?.client_id);
    if (!tok || !client) return;
    const h = sha(tok);
    const g = db.get('SELECT * FROM oauth_grants WHERE (access_hash = ? OR refresh_hash = ?) AND client_id = ?', h, h, client.client_id);
    if (g) revokeGrantRow(g);
  }

  // ---------- the MCP address: which assistant does this access token belong to? ----------
  function authenticate(bearer) {
    if (!bearer) return null;
    const g = db.get('SELECT * FROM oauth_grants WHERE access_hash = ? AND revoked IS NULL', sha(bearer));
    // Audience check (RFC 8707): the token must have been issued for this server's MCP address.
    if (!g || g.access_expires < Date.now() || g.resource !== resource()) return null;
    return core.connectionById(g.connection_id);
  }

  // ---------- connected apps: what the person sees under their account menu ----------
  function listGrants(userId) {
    return db.all(`SELECT g.id, g.created, g.scope, c.client_name, c.client_uri, c.redirect_uris, k.id AS connection_id, k.label, k.last_seen
      FROM oauth_grants g JOIN oauth_clients c ON c.client_id = g.client_id JOIN connections k ON k.id = g.connection_id
      WHERE g.user_id = ? AND g.revoked IS NULL AND k.revoked IS NULL ORDER BY g.created DESC`, userId).map((r) => {
      let host = ''; try { host = new URL(JSON.parse(r.redirect_uris)[0]).host; } catch { /* none */ }
      return { id: r.id, app: r.client_name, label: r.label, connection_id: r.connection_id, site: r.client_uri, return_to: host,
        connected: new Date(r.created).toISOString(), last_used: r.last_seen ? new Date(r.last_seen).toISOString() : null,
        access: 'Joins rooms you summon it to; reads and posts messages there; reads your About me note.' };
    });
  }
  function revokeGrant(userId, grantId) {
    const g = db.get('SELECT * FROM oauth_grants WHERE id = ? AND user_id = ? AND revoked IS NULL', String(grantId || ''), userId);
    if (!g) throw new OAuthError(404, 'not_found', 'That app is not connected to your account.');
    revokeGrantRow(g);
    return { ok: true };
  }

  return { SCOPE, issuer, resource, resourceOk, protectedResourceMetadata, authorizationServerMetadata, challenge, register, getClient, clean,
    authPage, consent, token, revokeToken, authenticate, listGrants, revokeGrant };
}
