// OAuth tests: the real server over HTTP, with a small OAuth + MCP client that behaves like Claude or ChatGPT would.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

let app, base, dataDir;
const logLines = [];
before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-oauth-'));
  app = createApp({ port: 0, dataDir, allowPrivateCallbacks: true, mail: null, agentMinGapMs: 0, log: (l) => logLines.push(String(l)), siteName: '2Bot2', masterKey: crypto.randomBytes(32).toString('base64') });
  base = `http://127.0.0.1:${await app.listen()}`;
  app.cfg.publicUrl = base;
});
after(async () => { await app.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

const j = async (method, url, body, headers = {}) => {
  const res = await fetch(url.startsWith('http') ? url : base + url, { method, headers: { 'cf-connecting-ip': `198.51.100.${Math.floor(Math.random() * 250) + 1}, 10.0.0.1`.split(',')[0] + '.' + Math.floor(Math.random() * 1e6), ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, headers: res.headers, json, text };
};

// ---------- step 1: discovery and registration ----------
test('discovery: the MCP address answers 401 with a pointer to its resource metadata (RFC 9728), as Claude and ChatGPT require', async () => {
  for (const [method, body] of [['POST', { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }], ['GET'], ['DELETE']]) {
    const r = await j(method, '/mcp', body);
    assert.equal(r.status, 401, method);
    const h = r.headers.get('www-authenticate');
    assert.match(h, /^Bearer resource_metadata="[^"]+\/\.well-known\/oauth-protected-resource\/mcp"/);
    assert.ok(h.includes(`resource_metadata="${base}/.well-known/oauth-protected-resource/mcp"`));
    assert.match(h, /scope="rooms"/);
    assert.ok(!/error=/.test(h), 'no error code when no token was sent at all');
  }
  const bad = await j('POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'ping' }, { authorization: 'Bearer nonsense' });
  assert.equal(bad.status, 401);
  assert.match(bad.headers.get('www-authenticate'), /error="invalid_token"/);
});

test('discovery: protected resource metadata names this server as the resource and the authorization server (RFC 9728)', async () => {
  const r = await j('GET', '/.well-known/oauth-protected-resource/mcp');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /application\/json/);
  assert.equal(r.json.resource, `${base}/mcp`, 'resource must equal the address people add as the connector');
  assert.deepEqual(r.json.authorization_servers, [base]);
  assert.deepEqual(r.json.scopes_supported, ['rooms']);
  assert.deepEqual(r.json.bearer_methods_supported, ['header']);
  // A private-link address must not look like an OAuth resource to a client that probes for one.
  assert.equal((await j('GET', '/.well-known/oauth-protected-resource')).status, 404);
  assert.equal((await j('GET', `/.well-known/oauth-protected-resource/mcp/c/${'a'.repeat(24)}`)).status, 404);
});

test('discovery: authorization server metadata advertises exactly what is built (RFC 8414, PKCE S256, issuer id RFC 9207)', async () => {
  const r = await j('GET', '/.well-known/oauth-authorization-server');
  assert.equal(r.status, 200);
  const m = r.json;
  assert.equal(m.issuer, base);
  assert.equal(m.authorization_endpoint, `${base}/oauth/authorize`);
  assert.equal(m.token_endpoint, `${base}/oauth/token`);
  assert.equal(m.registration_endpoint, `${base}/oauth/register`);
  assert.deepEqual(m.code_challenge_methods_supported, ['S256']);
  assert.deepEqual(m.response_types_supported, ['code']);
  assert.ok(m.grant_types_supported.includes('authorization_code') && m.grant_types_supported.includes('refresh_token'));
  assert.deepEqual(m.token_endpoint_auth_methods_supported, ['none'], 'public clients only, so the "none" method Claude needs for CIMD-style clients is listed');
  assert.equal(m.authorization_response_iss_parameter_supported, true);
  assert.equal(m.client_id_metadata_document_supported, undefined, 'CIMD is not built, so it is not claimed');
  // OpenID discovery is not served: this is an OAuth server, not an OpenID provider.
  assert.equal((await j('GET', '/.well-known/openid-configuration')).status, 404);
});

test('discovery: browsers and inspector tools can read the metadata and register (CORS preflight)', async () => {
  const pre = await fetch(base + '/oauth/register', { method: 'OPTIONS', headers: { origin: 'https://example.org', 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' } });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('access-control-allow-origin'), '*');
  assert.match(pre.headers.get('access-control-allow-headers'), /authorization/);
  const meta = await fetch(base + '/.well-known/oauth-authorization-server');
  assert.equal(meta.headers.get('access-control-allow-origin'), '*');
});

const REG = { client_name: 'Claude', redirect_uris: ['https://claude.ai/api/mcp/auth_callback'], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' };

test('registration (RFC 7591): an app registers itself and gets a client id; nothing secret is issued', async () => {
  const r = await j('POST', '/oauth/register', REG);
  assert.equal(r.status, 201);
  assert.match(r.json.client_id, /^cl_/);
  assert.equal(r.json.client_secret, undefined);
  assert.equal(r.json.token_endpoint_auth_method, 'none');
  assert.deepEqual(r.json.redirect_uris, REG.redirect_uris);
  assert.equal(r.json.client_name, 'Claude');
  assert.ok(r.json.client_id_issued_at > 1_700_000_000);
  // Each registration is its own client.
  const r2 = await j('POST', '/oauth/register', REG);
  assert.notEqual(r2.json.client_id, r.json.client_id);
  // A minimal request works too (only redirect_uris is needed), and unknown fields are ignored.
  const r3 = await j('POST', '/oauth/register', { redirect_uris: ['http://localhost:3118/callback'], something_new: 1 });
  assert.equal(r3.status, 201);
  assert.equal(r3.json.client_name, 'An app');
  assert.deepEqual(r3.json.grant_types, ['authorization_code']);
});

test('registration: unsafe or unsupported requests are refused with the RFC 7591 error codes', async () => {
  const bad = async (body, code) => { const r = await j('POST', '/oauth/register', body); assert.equal(r.status, 400, JSON.stringify(body)); assert.equal(r.json.error, code); };
  await bad({}, 'invalid_redirect_uri');
  await bad({ redirect_uris: [] }, 'invalid_redirect_uri');
  await bad({ redirect_uris: ['http://evil.example/cb'] }, 'invalid_redirect_uri');          // plain http off localhost
  await bad({ redirect_uris: ['javascript:alert(1)'] }, 'invalid_redirect_uri');
  await bad({ redirect_uris: ['myapp://cb'] }, 'invalid_redirect_uri');
  await bad({ redirect_uris: ['https://a.example/cb#frag'] }, 'invalid_redirect_uri');
  await bad({ redirect_uris: ['https://user:pw@a.example/cb'] }, 'invalid_redirect_uri');
  await bad({ redirect_uris: ['https://a.example/cb'], response_types: ['token'] }, 'invalid_client_metadata');
  await bad([], 'invalid_client_metadata');
  const notJson = await fetch(base + '/oauth/register', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: 'x' });
  assert.equal(notJson.status, 400);
  // Loopback http is allowed (Claude Code, desktop apps), for localhost, 127.0.0.1 and [::1].
  for (const u of ['http://localhost:9/cb', 'http://127.0.0.1:9/cb', 'http://[::1]:9/cb']) assert.equal((await j('POST', '/oauth/register', { redirect_uris: [u] })).status, 201, u);
});

test('registration: asking for more than this server offers is answered with what is offered (RFC 7591 substitution), never a secret', async () => {
  const r = await j('POST', '/oauth/register', { client_name: 'Greedy', redirect_uris: ['https://a.example/cb'], grant_types: ['authorization_code', 'client_credentials', 'implicit'],
    response_types: ['code', 'token'], token_endpoint_auth_method: 'client_secret_basic', scope: 'openid email admin' });
  assert.equal(r.status, 201);
  assert.deepEqual(r.json.grant_types, ['authorization_code']);
  assert.equal(r.json.token_endpoint_auth_method, 'none');
  assert.equal(r.json.client_secret, undefined);
  assert.equal(r.json.scope, 'rooms');
  assert.deepEqual(r.json.response_types, ['code']);
  const only = await j('POST', '/oauth/register', { redirect_uris: ['https://a.example/cb'], grant_types: ['client_credentials'] });
  assert.deepEqual(only.json.grant_types, ['authorization_code'], 'nothing usable asked for: the default flow');
});

test('registration: the app name is cleaned (no control characters, bounded) before it is ever shown to a person', async () => {
  const r = await j('POST', '/oauth/register', { redirect_uris: ['https://a.example/cb'], client_name: '  Evil\u0000\n<b>App</b>   ' + 'x'.repeat(300) });
  assert.equal(r.status, 201);
  assert.ok(!/[\u0000-\u001f]/.test(r.json.client_name));
  assert.ok(r.json.client_name.length <= 80);
});

test('registration: open registration is rate limited per address', async () => {
  let limited = 0;
  for (let i = 0; i < 40; i++) { const r = await j('POST', '/oauth/register', { redirect_uris: ['https://rate.example/cb'] }, { 'cf-connecting-ip': '203.0.113.77' }); if (r.status === 429) limited++; }
  assert.ok(limited >= 5, 'later registrations from one address get 429');
  assert.equal((await j('POST', '/oauth/register', { redirect_uris: ['https://rate.example/cb'] }, { 'cf-connecting-ip': '203.0.113.78' })).status, 201, 'another address is unaffected');
});

// ---------- secret links keep working exactly as before ----------
async function signup(name) {
  const res = await fetch(base + '/api/signup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: `${name}${Math.random().toString(36).slice(2)}@example.com`, name, password: 'correct horse' }) });
  return res.headers.get('set-cookie').split(';')[0];
}
const withCookie = (cookie) => async (method, url, body) => {
  const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json() };
};
const rpc = async (url, method, params, headers = {}) => {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  return { status: res.status, body: await res.json().catch(() => null) };
};

test('secret links: Dot, Muse and Grok style connections are untouched (hello, tool list, unknown link still 401)', async () => {
  const api = withCookie(await signup('Edward'));
  for (const provider of ['chatgpt_dot', 'meta_muse', 'grok_bot', 'claude']) {
    const c = await api('POST', '/api/connections', { provider });
    assert.equal(c.status, 200, provider);
    assert.match(c.json.mcp_url, /\/mcp\/c\/[A-Za-z0-9_-]{16,}$/);
    const init = await rpc(c.json.mcp_url, 'initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 'test', version: '1' } });
    assert.equal(init.status, 200);
    assert.ok(init.body.result.capabilities.tools);
    const list = await rpc(c.json.mcp_url, 'tools/list');
    assert.ok(list.body.result.tools.some((t) => t.name === 'rooms_hello'));
    const hello = await rpc(c.json.mcp_url, 'tools/call', { name: 'rooms_hello', arguments: {} });
    assert.equal(hello.body.result.isError, false, provider);
  }
  const unknown = await fetch(`${base}/mcp/c/${'a'.repeat(24)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  assert.equal(unknown.status, 401);
  assert.equal((await unknown.json()).error.code, 'unknown_link');
  assert.equal(unknown.headers.get('www-authenticate'), null, 'a private-link address never sends an OAuth challenge');
});

// ---------- step 2: the sign-in and approve screen, codes with PKCE, tokens ----------
import { DatabaseSync } from 'node:sqlite';
const rawDb = () => new DatabaseSync(path.join(dataDir, 'rooms.sqlite'));

const pkce = () => { const verifier = crypto.randomBytes(48).toString('base64url'); return { verifier, challenge: crypto.createHash('sha256').update(verifier).digest('base64url') }; };
const form = (o) => new URLSearchParams(Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined))).toString();
const tokenCall = async (o, type = 'form') => {
  const res = await fetch(base + '/oauth/token', { method: 'POST', headers: { 'content-type': type === 'form' ? 'application/x-www-form-urlencoded' : 'application/json' }, body: type === 'form' ? form(o) : JSON.stringify(o) });
  return { status: res.status, json: await res.json(), headers: res.headers };
};
const REDIRECT = 'https://claude.ai/api/mcp/auth_callback';

// A person in a browser plus an app that registers itself, as Claude would: register, send the person to /authorize,
// the person approves, the app swaps the code for tokens, then calls /mcp with the access token.
async function connectApp(api, { name = 'Claude', redirect = REDIRECT } = {}) {
  const reg = await j('POST', '/oauth/register', { client_name: name, redirect_uris: [redirect], grant_types: ['authorization_code', 'refresh_token'], token_endpoint_auth_method: 'none' });
  const clientId = reg.json.client_id;
  const { verifier, challenge } = pkce();
  const q = { response_type: 'code', client_id: clientId, redirect_uri: redirect, state: 'st' + Math.random().toString(36).slice(2), code_challenge: challenge, code_challenge_method: 'S256', resource: `${base}/mcp`, scope: 'rooms' };
  const info = await api('GET', '/api/oauth/request?' + form(q));
  const consent = await api('POST', '/api/oauth/consent', { request: q, approve: true });
  const back = new URL(consent.json.redirect);
  return { clientId, verifier, challenge, q, info, consent, back, code: back.searchParams.get('code'), redirect,
    exchange: (extra = {}) => tokenCall({ grant_type: 'authorization_code', code: back.searchParams.get('code'), redirect_uri: redirect, client_id: clientId, code_verifier: verifier, resource: `${base}/mcp`, ...extra }) };
}
const mcpAs = (token) => async (method, params) => rpc(base + '/mcp', method, params, { authorization: 'Bearer ' + token });

test('OAuth end to end: register, sign in, approve, get a token, use a tool, and the assistant appears in the room list', async () => {
  const api = withCookie(await signup('Edward'));
  const app1 = await connectApp(api);
  assert.equal(app1.info.status, 200);
  assert.equal(app1.info.json.ok, true);
  assert.equal(app1.info.json.app_name, 'Claude');
  assert.equal(app1.info.json.site_name, '2Bot2');
  assert.equal(app1.info.json.return_to, 'claude.ai');
  assert.match(app1.info.json.recognized, /Claude/);
  assert.ok(app1.info.json.can.length >= 2 && app1.info.json.cannot.length >= 2, 'the screen says what it can and cannot do');
  assert.equal(app1.back.origin + app1.back.pathname, REDIRECT);
  assert.equal(app1.back.searchParams.get('state'), app1.q.state);
  assert.equal(app1.back.searchParams.get('iss'), base, 'RFC 9207 issuer is returned');
  assert.match(app1.code, /^oc_/);

  const t = await app1.exchange();
  assert.equal(t.status, 200);
  assert.equal(t.json.token_type, 'Bearer');
  assert.equal(t.json.expires_in, 3600);
  assert.match(t.json.access_token, /^oa_/); assert.match(t.json.refresh_token, /^or_/);
  assert.equal(t.headers.get('cache-control'), 'no-store');

  const call = mcpAs(t.json.access_token);
  const init = await call('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 'claude-ai', version: '1' } });
  assert.equal(init.status, 200);
  assert.match(init.body.result.instructions, /This sign-in seats the assistant as "Claude"/);
  const hello = await call('tools/call', { name: 'rooms_hello', arguments: {} });
  assert.equal(hello.body.result.isError, false);
  assert.equal(hello.body.result.structuredContent.connected_as, 'Claude');
  assert.equal(hello.body.result.structuredContent.owner, 'Edward');

  const list = await api('GET', '/api/connections');
  const mine = list.json.agents.find((a) => a.label === 'Claude');
  assert.ok(mine, 'the approved app is one of the person\'s assistants');
  assert.equal(mine.provider, 'claude');
  assert.equal(mine.connected, true, 'its first call marked it connected');
});

test('OAuth: a person can have it work in a room: summon, join, post, with only that person\'s rooms in reach', async () => {
  const edward = withCookie(await signup('Edward'));
  const mallory = withCookie(await signup('Mallory'));
  const a = await connectApp(edward); const tok = (await a.exchange()).json.access_token;
  const room = (await edward('POST', '/api/rooms', { name: 'Mine' })).json.room;
  const other = (await mallory('POST', '/api/rooms', { name: 'Not yours' })).json.room;
  const agent = (await edward('GET', '/api/connections')).json.agents.find((x) => x.label === 'Claude');
  const call = mcpAs(tok);
  const tool = async (name, args) => (await call('tools/call', { name, arguments: args })).body.result;
  // Not summoned yet: nothing to join.
  assert.equal((await tool('rooms_join', { room: room.id })).isError, true);
  assert.equal((await edward('POST', `/api/rooms/${room.id}/summon`, { connection_id: agent.id, request_id: 'r1' })).status, 200);
  const joined = await tool('rooms_join', { room: room.id });
  assert.equal(joined.isError, false);
  assert.equal((await tool('rooms_post', { room: room.id, text: 'Hello from OAuth' })).isError, false);
  // Another person's room is out of reach, summoned or not.
  assert.equal((await tool('rooms_join', { room: other.id })).isError, true);
  assert.equal((await tool('rooms_read', { room: other.id })).isError, true);
  assert.equal((await tool('rooms_post', { room: other.id, text: 'should not land' })).isError, true);
  const view = await mallory('GET', `/api/rooms/${other.id}`);
  assert.ok(!JSON.stringify(view.json).includes('should not land'));
});

test('OAuth: the approve screen only exists for known apps and registered addresses; bad requests never redirect to a stranger', async () => {
  const api = withCookie(await signup('Edward'));
  const reg = (await j('POST', '/oauth/register', { client_name: 'App', redirect_uris: [REDIRECT] })).json;
  const { challenge } = pkce();
  const base0 = { response_type: 'code', client_id: reg.client_id, redirect_uri: REDIRECT, state: 's1', code_challenge: challenge, code_challenge_method: 'S256' };
  const ask = async (o) => (await api('GET', '/api/oauth/request?' + form({ ...base0, ...o }))).json;
  // These must NOT redirect anywhere: the app or address cannot be trusted.
  assert.ok((await ask({ client_id: 'cl_nope' })).fatal);
  assert.ok((await ask({ redirect_uri: 'https://evil.example/cb' })).fatal);
  assert.ok((await ask({ redirect_uri: '' })).fatal);
  assert.ok((await ask({ client_id: '' })).fatal);
  // These go back to the registered address with an error and the same state.
  const e = async (o, code) => { const r = await ask(o); assert.ok(r.redirect, JSON.stringify(o)); const u = new URL(r.redirect); assert.equal(u.searchParams.get('error'), code); assert.equal(u.searchParams.get('state'), 's1'); assert.equal(u.searchParams.get('iss'), base); assert.equal(u.origin + u.pathname, REDIRECT); };
  await e({ response_type: 'token' }, 'unsupported_response_type');
  await e({ code_challenge: '' }, 'invalid_request');
  await e({ code_challenge: 'short' }, 'invalid_request');
  await e({ code_challenge_method: 'plain' }, 'invalid_request');
  await e({ code_challenge_method: '' }, 'invalid_request');
  await e({ resource: 'https://other.example/mcp' }, 'invalid_target');
  assert.equal((await ask({})).ok, true);
  assert.equal((await ask({ resource: base + '/mcp', scope: 'rooms' })).ok, true);
  assert.equal((await ask({ scope: 'openid email offline_access' })).ok, true, 'other scopes are ignored, not refused');
  // An unrecognized address is shown as such, and loopback is flagged.
  const odd = (await j('POST', '/oauth/register', { client_name: 'Claude', redirect_uris: ['https://not-claude.example/cb'] })).json;
  const r2 = (await api('GET', '/api/oauth/request?' + form({ ...base0, client_id: odd.client_id, redirect_uri: 'https://not-claude.example/cb' }))).json;
  assert.equal(r2.recognized, null);
  assert.equal(r2.return_to, 'not-claude.example');
  const loop = (await j('POST', '/oauth/register', { client_name: 'Desktop', redirect_uris: ['http://127.0.0.1:5555/callback'] })).json;
  const r3 = (await api('GET', '/api/oauth/request?' + form({ ...base0, client_id: loop.client_id, redirect_uri: 'http://127.0.0.1:9999/callback' }))).json;
  assert.equal(r3.ok, true, 'loopback: the port may differ (RFC 8252)');
  assert.equal(r3.loopback, true);
  assert.ok((await api('GET', '/api/oauth/request?' + form({ ...base0, client_id: loop.client_id, redirect_uri: 'http://127.0.0.1:9999/other' }))).json.fatal, 'but not the path');
});

test('OAuth: a long state (Google sends an encrypted one over 512 characters) comes back untouched, not shortened', async () => {
  const api = withCookie(await signup('Edward'));
  const reg = (await j('POST', '/oauth/register', { client_name: 'App', redirect_uris: [REDIRECT] })).json;
  const { challenge } = pkce();
  const long = 'AMsk' + 'z5pI3XxArE4Ya1i7_-'.repeat(60);
  assert.ok(long.length > 900);
  const q = { response_type: 'code', client_id: reg.client_id, redirect_uri: REDIRECT, state: long, code_challenge: challenge, code_challenge_method: 'S256' };
  const ok = await api('POST', '/api/oauth/consent', { request: q, approve: true });
  assert.equal(new URL(ok.json.redirect).searchParams.get('state'), long, 'every character comes back');
  const huge = await api('GET', '/api/oauth/request?' + form({ ...q, state: 'x'.repeat(9000) }));
  assert.ok(huge.json.fatal, 'an absurdly long one is refused, not cut');
});

test('OAuth: Deny sends the app back with access_denied and issues nothing; consent needs a signed-in person', async () => {
  const api = withCookie(await signup('Edward'));
  const reg = (await j('POST', '/oauth/register', { client_name: 'App', redirect_uris: [REDIRECT] })).json;
  const { challenge } = pkce();
  const q = { response_type: 'code', client_id: reg.client_id, redirect_uri: REDIRECT, state: 'dn', code_challenge: challenge, code_challenge_method: 'S256' };
  const denied = await api('POST', '/api/oauth/consent', { request: q, approve: false });
  const u = new URL(denied.json.redirect);
  assert.equal(u.searchParams.get('error'), 'access_denied'); assert.equal(u.searchParams.get('state'), 'dn'); assert.equal(u.searchParams.get('code'), null);
  assert.equal((await api('GET', '/api/connections')).json.agents.length, 0, 'nothing was created');
  // No session: refused. A cross-site page cannot approve for a signed-in person either.
  const anon = await j('POST', '/api/oauth/consent', { request: q, approve: true });
  assert.equal(anon.status, 401);
  const cookie = await signup('Eve');
  const xsite = await fetch(base + '/api/oauth/consent', { method: 'POST', headers: { 'content-type': 'application/json', cookie, origin: 'https://evil.example' }, body: JSON.stringify({ request: q, approve: true }) });
  assert.equal(xsite.status, 403);
  // Only an explicit approve=true approves.
  const truthy = await api('POST', '/api/oauth/consent', { request: q, approve: 'yes' });
  assert.equal(new URL(truthy.json.redirect).searchParams.get('error'), 'access_denied');
});

test('OAuth tokens: PKCE is enforced, a code works once, and a replayed code revokes what it produced', async () => {
  const api = withCookie(await signup('Edward'));
  // Wrong verifier.
  let a = await connectApp(api);
  let r = await a.exchange({ code_verifier: pkce().verifier });
  assert.equal(r.status, 400); assert.equal(r.json.error, 'invalid_grant');
  assert.equal((await a.exchange()).json.error, 'invalid_grant', 'a failed attempt burns the code');
  // Missing verifier.
  a = await connectApp(api);
  assert.equal((await a.exchange({ code_verifier: undefined })).json.error, 'invalid_request');
  // Wrong redirect_uri.
  a = await connectApp(api);
  assert.equal((await a.exchange({ redirect_uri: 'https://claude.ai/other' })).json.error, 'invalid_grant');
  // Wrong client.
  a = await connectApp(api);
  const other = (await j('POST', '/oauth/register', { redirect_uris: [REDIRECT] })).json.client_id;
  assert.equal((await a.exchange({ client_id: other })).json.error, 'invalid_grant');
  assert.equal((await a.exchange({ client_id: 'cl_unknown' })).status, 401);
  // Wrong resource.
  a = await connectApp(api);
  assert.equal((await a.exchange({ resource: 'https://other.example/mcp' })).json.error, 'invalid_target');
  // A code works once; replaying it kills the tokens it produced.
  a = await connectApp(api);
  const ok = await a.exchange();
  assert.equal(ok.status, 200);
  assert.equal((await mcpAs(ok.json.access_token)('ping')).status, 200);
  const replay = await a.exchange();
  assert.equal(replay.json.error, 'invalid_grant');
  assert.equal((await mcpAs(ok.json.access_token)('ping')).status, 401, 'tokens from a replayed code are revoked');
  // An expired code.
  a = await connectApp(api);
  const db = rawDb(); db.prepare('UPDATE oauth_codes SET expires = ? WHERE code_hash = ?').run(Date.now() - 1000, crypto.createHash('sha256').update(a.code).digest('hex')); db.close();
  assert.equal((await a.exchange()).json.error, 'invalid_grant');
});

test('OAuth tokens: form and JSON bodies are accepted, repeated or unknown parameters and grant types are refused, nothing is cached', async () => {
  const api = withCookie(await signup('Edward'));
  const a = await connectApp(api);
  const dup = await fetch(base + '/oauth/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ grant_type: 'authorization_code', code: a.code, redirect_uri: REDIRECT, client_id: a.clientId, code_verifier: a.verifier }) + '&code=again' });
  assert.equal(dup.status, 400); assert.equal((await dup.json()).error, 'invalid_request');
  assert.equal((await tokenCall({ grant_type: 'password', username: 'x', password: 'y' })).json.error, 'unsupported_grant_type');
  assert.equal((await tokenCall({ grant_type: 'client_credentials' })).json.error, 'unsupported_grant_type');
  const bad = await fetch(base + '/oauth/token', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: 'x' });
  assert.equal(bad.status, 400);
  const asJson = await tokenCall({ grant_type: 'authorization_code', code: a.code, redirect_uri: REDIRECT, client_id: a.clientId, code_verifier: a.verifier }, 'json');
  assert.equal(asJson.status, 200);
  assert.equal(asJson.headers.get('pragma'), 'no-cache');
});

test('OAuth refresh: each use hands out a new refresh token; a retry within a minute is fine, a stale one later revokes the app', async () => {
  const api = withCookie(await signup('Edward'));
  const a = await connectApp(api);
  const t1 = (await a.exchange()).json;
  const refresh = (rt) => tokenCall({ grant_type: 'refresh_token', refresh_token: rt, client_id: a.clientId });
  const t2 = await refresh(t1.refresh_token);
  assert.equal(t2.status, 200);
  assert.notEqual(t2.json.refresh_token, t1.refresh_token); assert.notEqual(t2.json.access_token, t1.access_token);
  assert.equal((await mcpAs(t1.access_token)('ping')).status, 401, 'the old access token stops once a new one is handed out');
  assert.equal((await mcpAs(t2.json.access_token)('ping')).status, 200);
  // The reply was lost and the app asks again with the same old token, within the minute: it gets a working pair.
  const t3 = await refresh(t1.refresh_token);
  assert.equal(t3.status, 200);
  assert.equal((await mcpAs(t3.json.access_token)('ping')).status, 200);
  // Wrong client, nonsense token.
  const other = (await j('POST', '/oauth/register', { redirect_uris: [REDIRECT] })).json.client_id;
  assert.equal((await tokenCall({ grant_type: 'refresh_token', refresh_token: t3.json.refresh_token, client_id: other })).json.error, 'invalid_grant');
  assert.equal((await refresh('or_nonsense')).json.error, 'invalid_grant');
  // Long after the rotation, the old token again looks like theft: the whole grant is revoked.
  const db = rawDb(); db.prepare('UPDATE oauth_grants SET prev_until = ?').run(Date.now() - 1000); db.close();
  assert.equal((await refresh(t1.refresh_token)).json.error, 'invalid_grant');
  assert.equal((await mcpAs(t3.json.access_token)('ping')).status, 401);
  assert.equal((await refresh(t3.json.refresh_token)).json.error, 'invalid_grant');
  // An expired refresh token is refused; an expired access token is told to refresh (401 + invalid_token).
  const b = await connectApp(api); const tb = (await b.exchange()).json;
  const db2 = rawDb(); db2.prepare('UPDATE oauth_grants SET access_expires = ? WHERE access_hash = ?').run(Date.now() - 1000, crypto.createHash('sha256').update(tb.access_token).digest('hex')); db2.close();
  const exp = await mcpAs(tb.access_token)('ping');
  assert.equal(exp.status, 401);
});

test('OAuth: tokens are accepted only in the Authorization header and only for this server', async () => {
  const api = withCookie(await signup('Edward'));
  const a = await connectApp(api); const t = (await a.exchange()).json;
  assert.equal((await rpc(base + '/mcp?access_token=' + t.access_token, 'ping')).status, 401, 'never from the query string');
  assert.equal((await rpc(base + '/mcp', 'ping', {}, { authorization: 'Basic ' + t.access_token })).status, 401);
  assert.equal((await rpc(base + '/mcp', 'ping', {}, { authorization: 'Bearer ' + t.refresh_token })).status, 401, 'a refresh token is not an access token');
  // A private link is not an OAuth token, and an OAuth token is not a private link.
  const link = (await api('POST', '/api/connections', { provider: 'other' })).json;
  const linkToken = link.mcp_url.split('/').pop();
  assert.equal((await rpc(base + '/mcp', 'ping', {}, { authorization: 'Bearer ' + linkToken })).status, 401);
  assert.equal((await rpc(`${base}/mcp/c/${t.access_token}`, 'ping')).status, 401);
  // A token minted for another address (e.g. the site moved) is refused.
  const db = rawDb(); db.prepare('UPDATE oauth_grants SET resource = ? WHERE access_hash = ?').run('https://elsewhere.example/mcp', crypto.createHash('sha256').update(t.access_token).digest('hex')); db.close();
  assert.equal((await mcpAs(t.access_token)('ping')).status, 401);
});

test('OAuth: the same app signing in again gets its assistant back; a second app is a second assistant with its own name', async () => {
  const api = withCookie(await signup('Edward'));
  const a = await connectApp(api); const first = (await a.exchange()).json;
  // The same registered app signs in a second time (new code, same client id).
  const { verifier, challenge } = pkce();
  const q = { ...a.q, code_challenge: challenge, state: 'again' };
  const c2 = await api('POST', '/api/oauth/consent', { request: q, approve: true });
  const second = await tokenCall({ grant_type: 'authorization_code', code: new URL(c2.json.redirect).searchParams.get('code'), redirect_uri: REDIRECT, client_id: a.clientId, code_verifier: verifier });
  assert.equal(second.status, 200);
  const agents = (await api('GET', '/api/connections')).json.agents.filter((x) => x.label.startsWith('Claude'));
  assert.equal(agents.length, 1, 'one assistant, not two');
  assert.equal((await mcpAs(first.access_token)('ping')).status, 401, 'the earlier sign-in is replaced');
  assert.equal((await mcpAs(second.json.access_token)('ping')).status, 200);
  // A different app that is also called Claude (e.g. a second connector) is separate, and its name stays distinct.
  const b = await connectApp(api); await b.exchange();
  const names = (await api('GET', '/api/connections')).json.agents.map((x) => x.label).sort();
  assert.deepEqual(names, ['Claude', 'Claude (sign-in)']);
  // An OAuth assistant has no private link to rotate.
  const id = (await api('GET', '/api/connections')).json.agents[0].id;
  assert.equal((await api('POST', `/api/connections/${id}/new-link`, {})).status, 409);
});

test('OAuth: the approve screen page is served by the site (it is part of the app) with the same strict headers', async () => {
  const res = await fetch(base + '/oauth/authorize?client_id=x');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.match(res.headers.get('content-security-policy'), /frame-ancestors 'none'/);
});

test('secret links still work after step 2 (hello and tool list for every provider; an OAuth connection beside them changes nothing)', async () => {
  const api = withCookie(await signup('Edward'));
  const links = [];
  for (const provider of ['chatgpt_dot', 'meta_muse', 'grok_bot']) links.push((await api('POST', '/api/connections', { provider })).json.mcp_url);
  const a = await connectApp(api); await a.exchange();
  for (const url of links) {
    const hello = await rpc(url, 'tools/call', { name: 'rooms_hello', arguments: {} });
    assert.equal(hello.body.result.isError, false);
    assert.match(hello.body.result.structuredContent.seat, /This private link seats the assistant/);
  }
});

// ---------- step 3: revoke one app, keep the others; tokens are never stored or logged in the clear ----------
test('revoking one connected app locks it out and leaves every other assistant working', async () => {
  const edward = withCookie(await signup('Edward'));
  const claude = await connectApp(edward, { name: 'Claude', redirect: REDIRECT });
  const chatgpt = await connectApp(edward, { name: 'ChatGPT', redirect: 'https://chatgpt.com/connector_platform_oauth_redirect' });
  const tc = (await claude.exchange()).json, tg = (await chatgpt.exchange()).json;
  const dot = (await edward('POST', '/api/connections', { provider: 'chatgpt_dot' })).json;   // a secret-link assistant beside them
  const muse = (await edward('POST', '/api/connections', { provider: 'meta_muse' })).json;
  const grok = (await edward('POST', '/api/connections', { provider: 'grok_bot' })).json;
  const room = (await edward('POST', '/api/rooms', { name: 'Test' })).json.room;
  const agents = () => edward('GET', '/api/connections').then((r) => r.json.agents);
  const claudeAgent = (await agents()).find((a) => a.label === 'Claude');
  await mcpAs(tc.access_token)('tools/call', { name: 'rooms_hello', arguments: {} });   // its first call: only an assistant that has called in can be summoned
  assert.equal((await edward('POST', `/api/rooms/${room.id}/summon`, { connection_id: claudeAgent.id, request_id: 'r1' })).status, 200);
  assert.equal((await mcpAs(tc.access_token)('tools/call', { name: 'rooms_join', arguments: { room: room.id } })).body.result.isError, false);

  // The list names both apps, with when they connected and what they can do.
  const listed = (await edward('GET', '/api/oauth/apps')).json.apps;
  assert.deepEqual(listed.map((a) => a.app).sort(), ['ChatGPT', 'Claude']);
  for (const a of listed) { assert.ok(a.connected); assert.ok(a.access.length > 10); assert.ok(a.id.startsWith('g_')); }
  assert.equal(listed.find((a) => a.app === 'Claude').return_to, 'claude.ai');
  assert.ok(!JSON.stringify(listed).includes(tc.access_token) && !JSON.stringify(listed).includes(tc.refresh_token), 'the list never contains a token');
  assert.equal(listed.find((a) => a.app === 'Claude').last_used !== null, true, 'last used shows once it has called in');

  // Revoke Claude.
  const gid = listed.find((a) => a.app === 'Claude').id;
  assert.equal((await edward('POST', `/api/oauth/apps/${gid}/revoke`, {})).status, 200);
  assert.equal((await mcpAs(tc.access_token)('ping')).status, 401, 'Claude is locked out');
  assert.equal((await tokenCall({ grant_type: 'refresh_token', refresh_token: tc.refresh_token, client_id: claude.clientId })).json.error, 'invalid_grant', 'and cannot refresh its way back in');
  assert.ok(!(await agents()).some((a) => a.label === 'Claude'), 'it is gone from the assistant list');
  const view = (await edward('GET', `/api/rooms/${room.id}`)).json;
  assert.ok(!(view.agents || []).some((a) => a.label === 'Claude' && a.state === 'in_room'), 'and out of the room');

  // Everyone else is untouched.
  assert.equal((await mcpAs(tg.access_token)('ping')).status, 200, 'ChatGPT still works');
  assert.equal((await mcpAs(tg.access_token)('tools/call', { name: 'rooms_hello', arguments: {} })).body.result.isError, false);
  for (const url of [dot.mcp_url, muse.mcp_url, grok.mcp_url]) assert.equal((await rpc(url, 'tools/call', { name: 'rooms_hello', arguments: {} })).body.result.isError, false, 'secret-link assistants still work');
  assert.deepEqual((await edward('GET', '/api/oauth/apps')).json.apps.map((a) => a.app), ['ChatGPT']);
  // Revoking twice is a clean "not found".
  assert.equal((await edward('POST', `/api/oauth/apps/${gid}/revoke`, {})).status, 404);

  // Claude can be connected again later, from scratch, and works.
  const again = await connectApp(edward, { name: 'Claude' }); const t2 = (await again.exchange()).json;
  assert.equal((await mcpAs(t2.access_token)('ping')).status, 200);
  assert.equal((await mcpAs(tc.access_token)('ping')).status, 401, 'the revoked token stays dead');
});

test('revoking: only the owner can revoke their app; removing the assistant on the room page also locks the app out', async () => {
  const edward = withCookie(await signup('Edward')); const eve = withCookie(await signup('Eve'));
  const a = await connectApp(edward); const t = (await a.exchange()).json;
  const gid = (await edward('GET', '/api/oauth/apps')).json.apps[0].id;
  assert.equal((await eve('POST', `/api/oauth/apps/${gid}/revoke`, {})).status, 404, 'another person cannot revoke it');
  assert.deepEqual((await eve('GET', '/api/oauth/apps')).json.apps, [], 'and cannot see it');
  assert.equal((await mcpAs(t.access_token)('ping')).status, 200);
  const anon = await j('POST', `/api/oauth/apps/${gid}/revoke`, {}); assert.equal(anon.status, 401);
  // The existing "Remove this AI" button works on an OAuth assistant too.
  const agent = (await edward('GET', '/api/connections')).json.agents[0];
  assert.equal((await edward('POST', `/api/connections/${agent.id}/remove`, {})).status, 200);
  assert.equal((await mcpAs(t.access_token)('ping')).status, 401);
  assert.deepEqual((await edward('GET', '/api/oauth/apps')).json.apps, []);
});

test('revocation endpoint (RFC 7009): the app can disconnect itself with either token; unknown tokens still get 200', async () => {
  const edward = withCookie(await signup('Edward'));
  const a = await connectApp(edward); const t = (await a.exchange()).json;
  const revoke = (o) => fetch(base + '/oauth/revoke', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form(o) });
  assert.equal((await revoke({ token: 'or_whatever', client_id: a.clientId })).status, 200);
  assert.equal((await mcpAs(t.access_token)('ping')).status, 200, 'an unknown token revokes nothing');
  const other = (await j('POST', '/oauth/register', { redirect_uris: [REDIRECT] })).json.client_id;
  await revoke({ token: t.access_token, client_id: other });
  assert.equal((await mcpAs(t.access_token)('ping')).status, 200, 'another app cannot revoke it');
  assert.equal((await revoke({ token: t.refresh_token, client_id: a.clientId })).status, 200);
  assert.equal((await mcpAs(t.access_token)('ping')).status, 401);
  assert.deepEqual((await edward('GET', '/api/oauth/apps')).json.apps, []);
});

test('tokens are stored only as hashes and never logged: no database column or log line holds an access token, refresh token or code', async () => {
  const edward = withCookie(await signup('Edward'));
  const a = await connectApp(edward); const t = (await a.exchange()).json;
  await mcpAs(t.access_token)('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 'x', version: '1' } });
  await mcpAs(t.access_token)('tools/call', { name: 'rooms_hello', arguments: {} });
  await tokenCall({ grant_type: 'authorization_code', code: a.code, redirect_uri: REDIRECT, client_id: a.clientId, code_verifier: a.verifier }); // a replay, so the error paths run too
  const db = rawDb();
  const secrets = [t.access_token, t.refresh_token, a.code, a.verifier];
  for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()) {
    for (const row of db.prepare(`SELECT * FROM ${name}`).all()) for (const [col, v] of Object.entries(row)) {
      if (typeof v === 'string') for (const s of secrets) assert.ok(!v.includes(s), `${name}.${col} holds a secret in the clear`);
    }
  }
  const g = db.prepare('SELECT access_hash, refresh_hash FROM oauth_grants').all().at(-1);
  assert.equal(g.access_hash, crypto.createHash('sha256').update(t.access_token).digest('hex'));
  db.close();
  for (const line of logLines) for (const s of secrets) assert.ok(!line.includes(s), 'a log line holds a secret');
  // The assistant's own call log has no tokens either.
  const log = JSON.stringify((await edward('GET', '/api/diagnostics')).json);
  for (const s of secrets) assert.ok(!log.includes(s));
});

test('secret links after step 3: still exactly as before, and revoking an OAuth app never touches them', async () => {
  const api = withCookie(await signup('Edward'));
  const urls = [];
  for (const provider of ['chatgpt_dot', 'meta_muse', 'grok_bot']) urls.push((await api('POST', '/api/connections', { provider })).json.mcp_url);
  const a = await connectApp(api); await a.exchange();
  await api('POST', `/api/oauth/apps/${(await api('GET', '/api/oauth/apps')).json.apps[0].id}/revoke`, {});
  for (const url of urls) {
    assert.equal((await rpc(url, 'tools/call', { name: 'rooms_hello', arguments: {} })).body.result.isError, false);
    assert.ok((await rpc(url, 'tools/list')).body.result.tools.length >= 11);
  }
  assert.equal((await rpc(`${base}/mcp/c/${'z'.repeat(24)}`, 'ping')).status, 401);
});
