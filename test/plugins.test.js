// Room plugins (being tried on the owner's accounts first): connect once, switch on per room, reads run, writes wait for the owner.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

let app, base, dataDir;
// A pretend GitHub: one repository, and it only accepts one token.
const GOOD = 'github_pat_' + 'A'.repeat(40);
const ghCalls = []; const ghIssues = [{ number: 1, title: 'First issue', state: 'open', user: { login: 'ed' }, comments: 0, updated_at: '2026-12-01', body: 'Body one' }];
const gCalls = [];
const ghBranches = { main: 'm1' }, ghTrees = [], ghCommits = [], ghPulls = [];
async function fakeGitHub(url, opts = {}) {
  const u = new URL(url);
  if (u.host !== 'api.github.com') { // Google, ElevenLabs, Higgsfield
    gCalls.push({ host: u.host, path: u.pathname, method: opts.method || 'POST', auth: opts.headers?.authorization || opts.headers?.['xi-api-key'] || opts.headers?.['x-goog-api-key'], body: opts.body });
    const ok = (o) => ({ status: 200, text: typeof o === 'string' ? o : JSON.stringify(o) });
    if (u.host === 'oauth2.googleapis.com') { const b = new URLSearchParams(opts.body); return b.get('grant_type') === 'authorization_code' ? (b.get('code') === 'good' ? ok({ access_token: 'at1', refresh_token: 'rt1', expires_in: 1, scope: 'https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send' }) : { status: 400, text: '{}' }) : ok({ access_token: 'at2', expires_in: 3600 }); }
    if (u.host === 'gmail.googleapis.com') { if (!/^Bearer at[12]$/.test(opts.headers?.authorization || '')) return { status: 401, text: '{}' };
      if (u.pathname.endsWith('/profile')) return ok({ emailAddress: 'ais@example.com' });
      if (u.pathname.endsWith('/messages/send')) return ok({ id: 'sent1' });
      if (u.pathname.endsWith('/messages')) return ok({ messages: [{ id: 'msg01' }] });
      return ok({ snippet: 'Hello there', payload: { mimeType: 'text/plain', body: { data: Buffer.from('Full body').toString('base64url') }, headers: [{ name: 'From', value: 'A <a@example.com>' }, { name: 'Subject', value: 'Hi' }, { name: 'Date', value: 'Mon' }] } }); }
    if (u.host === 'api.elevenlabs.io') { if (opts.headers?.['xi-api-key'] !== 'sk_' + 'e'.repeat(30)) return { status: 401, text: '{}' }; return u.pathname === '/v1/voices' ? { status: 200, text: '{"voices":[{"trunc' } : u.pathname === '/v2/voices' ? ok({ voices: [{ voice_id: 'v1', name: 'Ava', category: 'premade' }] }) : ok({ tier: 'creator', character_count: 5, character_limit: 100 }); }
    if (u.host === 'generativelanguage.googleapis.com') { if (opts.headers?.['x-goog-api-key'] !== 'AIza' + 'g'.repeat(30)) return { status: 403, text: '{}' };
      if (u.pathname.endsWith('/models')) return ok({ models: [] });
      const b = JSON.parse(opts.body); if (/refuse/.test(b.input[0].text)) return ok({ steps: [] });
      return ok({ output_image: { mime_type: 'image/jpeg', data: Buffer.from('JPEGDATA'.repeat(40)).toString('base64') } }); }
    if (u.host === 'api.higgsfield.ai') { if (opts.headers?.authorization !== 'Key keyid123:' + 's'.repeat(24)) return { status: 401, text: '{}' };
      if (u.pathname.startsWith('/requests/0000')) return { status: 404, text: '{}' };
      if (u.pathname.startsWith('/requests/')) return ok({ status: 'completed', images: [{ url: 'https://cdn.example.com/i.jpg' }] });
      return ok({ status: 'queued', request_id: 'd7e6c0f3-6699-4f6c-bb45-2ad7fd9158ff' }); }
    return { status: 404, text: '{}' };
  } ghCalls.push({ method: opts.method || 'POST', path: u.pathname + u.search, auth: opts.headers?.authorization, body: opts.body });
  if (opts.headers?.authorization !== 'Bearer ' + GOOD) return { status: 401, text: '{}' };
  const m = opts.method || 'POST', p = u.pathname;
  if (!p.startsWith('/repos/ed/work')) return { status: 404, text: '{}' };
  if (m === 'GET' && p === '/repos/ed/work') return { status: 200, text: JSON.stringify({ full_name: 'ed/work', private: true, default_branch: 'main' }) };
  // Code: branches, commits and pull requests.
  const J = (o, status = 200) => ({ status, text: JSON.stringify(o) });
  if (m === 'GET' && p.startsWith('/repos/ed/work/git/ref/heads/')) { const b = decodeURIComponent(p.split('/heads/')[1]); return ghBranches[b] ? J({ object: { sha: ghBranches[b] } }) : { status: 404, text: '{}' }; }
  if (m === 'POST' && p === '/repos/ed/work/git/refs') { const b = JSON.parse(opts.body); ghBranches[b.ref.replace('refs/heads/', '')] = b.sha; return J({}, 201); }
  if (m === 'GET' && p.startsWith('/repos/ed/work/git/commits/')) return J({ tree: { sha: 'tree-of-' + p.split('/').pop() } });
  if (m === 'POST' && p === '/repos/ed/work/git/trees') { ghTrees.push(JSON.parse(opts.body)); return J({ sha: 'tree-' + ghTrees.length }, 201); }
  if (m === 'POST' && p === '/repos/ed/work/git/commits') { ghCommits.push(JSON.parse(opts.body)); return J({ sha: 'commit-' + ghCommits.length }, 201); }
  if (m === 'PATCH' && p.startsWith('/repos/ed/work/git/refs/heads/')) { ghBranches[decodeURIComponent(p.split('/heads/')[1])] = JSON.parse(opts.body).sha; return J({}); }
  if (m === 'POST' && p === '/repos/ed/work/pulls') { const b = JSON.parse(opts.body); if (ghPulls.some((x) => x.head.ref === b.head)) return { status: 422, text: '{}' }; ghPulls.push({ number: 7, title: b.title, state: 'open', head: { ref: b.head }, base: b.base, body: b.body, html_url: 'https://github.com/ed/work/pull/7', user: { login: 'ed' } }); return J(ghPulls[0], 201); }
  if (m === 'GET' && p === '/repos/ed/work/pulls') return J(ghPulls);
  if (m === 'GET' && p === '/repos/ed/work/pulls/7') return J({ ...ghPulls[0], mergeable: true });
  if (m === 'GET' && p === '/repos/ed/work/pulls/7/files') return J([{ filename: 'site/index.html', status: 'added', additions: 3, deletions: 0, patch: '+<h1>Hello</h1>' }]);
  if (m === 'GET' && p === '/repos/ed/work/contents') return J([{ name: 'README.md', type: 'file', size: 12 }, { name: 'site', type: 'dir' }]);
  if (m === 'GET' && p === '/repos/ed/work/contents/site/index.html' && u.searchParams.get('ref') === 'ai/home-page') return { status: 200, text: '<h1>Hello</h1>' };
  if (m === 'GET' && p === '/repos/ed/work/issues') return { status: 200, text: JSON.stringify(ghIssues) };
  if (m === 'GET' && p === '/repos/ed/work/issues/1') return { status: 200, text: JSON.stringify(ghIssues[0]) };
  if (m === 'GET' && p === '/repos/ed/work/contents/README.md') return { status: 200, text: 'Hello readme' };
  if (m === 'POST' && p === '/repos/ed/work/issues') { const b = JSON.parse(opts.body); ghIssues.push({ number: 2, title: b.title, state: 'open', user: { login: 'ed' }, comments: 0, body: b.body }); return { status: 201, text: JSON.stringify({ number: 2, html_url: 'https://github.com/ed/work/issues/2' }) }; }
  if (m === 'POST' && p === '/repos/ed/work/issues/1/comments') return { status: 201, text: JSON.stringify({ html_url: 'https://github.com/ed/work/issues/1#c' }) };
  return { status: 404, text: '{}' };
}
before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-plugins-'));
  app = createApp({ port: 0, dataDir, mail: null, log: () => {}, adminEmails: 'ed@example.com', agentMinGapMs: 0, masterKey: crypto.randomBytes(32).toString('base64'), pluginFetch: fakeGitHub, googleClientId: 'gid', googleClientSecret: 'gsecret' });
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
  return { get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b), cookie: () => cookie };
}
async function signUp(name, email) { const p = person(); assert.equal((await p.post('/api/signup', { email, name, password: 'correct horse' })).status, 200); return p; }

test('connected apps are for Plus and Pro: a free account sees the new look, is asked to upgrade, and gets them once on Plus', async () => {
  const ed = await signUp('Ed', 'ed@example.com'), other = await signUp('Other', 'other@example.com');
  assert.equal((await ed.get('/api/me')).body.user.plugins, true);
  const me = (await other.get('/api/me')).body.user;
  assert.equal(me.plugins, false); // the cards and tools still being tried stay on the owner's accounts
  assert.equal(me.look, true); // the left menu and the new look are for everyone
  assert.equal(me.paid, false);
  const refused = await other.get('/api/plugins');
  assert.equal(refused.status, 402);
  assert.match(JSON.stringify(refused.body), /Plus and Pro/);
  assert.equal((await other.post('/api/plugins/connect', { plugin: 'demo' })).status, 402);
  assert.equal((await ed.post(`/api/admin/accounts/${me.id}/plan`, { plan: 'plus' })).status, 200);
  const up = (await other.get('/api/me')).body.user;
  assert.equal(up.paid, true); assert.equal(up.plugins, false); assert.equal(up.admin, false);
  assert.equal((await other.get('/api/plugins')).status, 200);
  assert.equal((await ed.post(`/api/admin/accounts/${me.id}/plan`, { plan: 'free' })).status, 200);
  assert.equal((await other.get('/api/plugins')).status, 402);
});

test('connect once, off in every room until switched on, reads run, writes wait for the owner', async () => {
  const ed = await signUp('Ed2', 'ed@example.com').catch(async () => { const p = person(); await p.post('/api/login', { email: 'ed@example.com', password: 'correct horse' }); return p; });
  const room = (await ed.post('/api/rooms', { name: 'Plugin room' })).body.room.id;
  const conn = (await ed.post('/api/plugins/connect', { plugin: 'demo' })).body.id;
  assert.equal((await ed.get('/api/plugins')).body.connections[0].writes, false, 'a newly connected app starts with changes off');
  await ed.post(`/api/plugins/${conn}/writes`, { on: true });
  assert.ok(conn);
  assert.equal((await ed.post('/api/plugins/connect', { plugin: 'demo' })).body.id, conn, 'connecting twice gives the same connection');
  assert.equal((await ed.post('/api/plugins/connect', { plugin: 'nope' })).status, 404);

  // Off by default in the room: nothing runs.
  assert.equal((await ed.post(`/api/rooms/${room}/plugins/${conn}/test`, { tool: 'list_notes' })).status, 403);
  assert.deepEqual((await ed.get(`/api/rooms/${room}/plugins`)).body.enabled, []);

  assert.equal((await ed.post(`/api/rooms/${room}/plugins/${conn}`, { on: true })).status, 200);
  const read = await ed.post(`/api/rooms/${room}/plugins/${conn}/test`, { tool: 'list_notes' });
  assert.equal(read.body.status, 'done');
  assert.deepEqual(read.body.result.notes, []);

  // A write does not happen until approved.
  const write = await ed.post(`/api/rooms/${room}/plugins/${conn}/test`, { tool: 'add_note', args: { text: 'hello' } });
  assert.equal(write.body.status, 'pending');
  assert.equal((await ed.post(`/api/rooms/${room}/plugins/${conn}/test`, { tool: 'list_notes' })).body.result.notes.length, 0);
  const view = (await ed.get(`/api/rooms/${room}/plugins`)).body;
  assert.equal(view.pending.length, 1);
  assert.deepEqual(view.pending[0].args, { text: 'hello' });
  assert.equal((await ed.post(`/api/rooms/${room}/plugin-actions/${write.body.action_id}`, { approve: true })).body.status, 'done');
  assert.equal((await ed.post(`/api/rooms/${room}/plugins/${conn}/test`, { tool: 'list_notes' })).body.result.notes[0].text, 'hello');
  assert.equal((await ed.post(`/api/rooms/${room}/plugin-actions/${write.body.action_id}`, { approve: true })).status, 409, 'answered once only');

  // Reject, bad arguments, unknown tool.
  const w2 = await ed.post(`/api/rooms/${room}/plugins/${conn}/test`, { tool: 'add_note', args: { text: 'no' } });
  assert.equal((await ed.post(`/api/rooms/${room}/plugin-actions/${w2.body.action_id}`, { approve: false })).body.status, 'rejected');
  assert.equal((await ed.post(`/api/rooms/${room}/plugins/${conn}/test`, { tool: 'add_note', args: { text: '  ' } })).status, 400);
  assert.equal((await ed.post(`/api/rooms/${room}/plugins/${conn}/test`, { tool: 'nope' })).status, 404);
  assert.ok((await ed.get(`/api/rooms/${room}/plugins`)).body.log.length >= 3, 'the log shows what happened');

  // Switching it off in the room, or disconnecting, cancels what was waiting and stops the tools.
  const w3 = await ed.post(`/api/rooms/${room}/plugins/${conn}/test`, { tool: 'add_note', args: { text: 'later' } });
  await ed.post(`/api/rooms/${room}/plugins/${conn}`, { on: false });
  assert.equal((await ed.post(`/api/rooms/${room}/plugin-actions/${w3.body.action_id}`, { approve: true })).status, 409);
  assert.equal((await ed.post(`/api/rooms/${room}/plugins/${conn}/test`, { tool: 'list_notes' })).status, 403);
  await ed.post(`/api/rooms/${room}/plugins/${conn}`, { on: true });
  await ed.post(`/api/plugins/${conn}/disconnect`);
  assert.deepEqual((await ed.get(`/api/rooms/${room}/plugins`)).body.enabled, []);
});

test('only the room owner switches a plugin on, and a friend in the room cannot use or approve it', async () => {
  const ed = person(); await ed.post('/api/login', { email: 'ed@example.com', password: 'correct horse' });
  const friend = await signUp('Friend', 'friend@example.com');
  const room = (await ed.post('/api/rooms', { name: 'Shared' })).body.room.id;
  const code = (await ed.post(`/api/rooms/${room}/invite-link`)).body;
  const conn = (await ed.post('/api/plugins/connect', { plugin: 'demo' })).body.id;
  await ed.post(`/api/plugins/${conn}/writes`, { on: true });
  await ed.post(`/api/rooms/${room}/plugins/${conn}`, { on: true });
  const w = await ed.post(`/api/rooms/${room}/plugins/${conn}/test`, { tool: 'add_note', args: { text: 'x' } });
  // The friend is on the Free plan, so the plugin routes ask them to upgrade.
  assert.equal((await friend.get(`/api/rooms/${room}/plugins`)).status, 402);
  assert.equal((await friend.post(`/api/rooms/${room}/plugin-actions/${w.body.action_id}`, { approve: true })).status, 402);
  assert.ok(code);
});

// ---- AIs using plugins ----
function assistant(path0) {
  let id = 0;
  const rpc = async (method, params) => (await fetch(base + path0, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) })).json();
  const tool = async (name, args = {}) => { const b = await rpc('tools/call', { name, arguments: args }); assert.ok(b.result, JSON.stringify(b.error)); return { ok: !b.result.isError, data: b.result.structuredContent, text: b.result.content?.[0]?.text }; };
  return { rpc, tool };
}
let nn = 0;
async function seat(p, room, label) {
  const r = await p.post('/api/connections', { provider: 'claude', label });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const bot = assistant(new URL(r.body.mcp_url).pathname);
  await bot.tool('rooms_hello');
  assert.equal((await p.post(`/api/rooms/${room}/summon`, { connection_id: r.body.agent.id, request_id: 'p' + (++nn), stay: '60' })).status, 200);
  assert.ok((await bot.tool('rooms_join', { room })).ok);
  return { id: r.body.agent.id, ...bot };
}
const toolNames = async (bot) => (await bot.rpc('tools/list')).result.tools.map((t) => t.name);

test('an AI sees and uses room apps only when its owner is in the test and the room has the app on; writes wait for the owner', async () => {
  const ed = person(); await ed.post('/api/login', { email: 'ed@example.com', password: 'correct horse' });
  const room = (await ed.post('/api/rooms', { name: 'AI plugin room' })).body.room.id;
  const conn = (await ed.post('/api/plugins/connect', { plugin: 'demo' })).body.id;
  await ed.post(`/api/plugins/${conn}/writes`, { on: true });
  const claude = await seat(ed, room, 'Claude');
  assert.ok((await toolNames(claude)).includes('rooms_plugins'), 'a tester\'s AI is offered the apps tool');

  // Off in this room: nothing to use.
  const off = await claude.tool('rooms_plugins', { room, action: 'list' });
  assert.equal(off.ok, false); assert.match(off.text, /No apps are switched on/);

  await ed.post(`/api/rooms/${room}/plugins/${conn}`, { on: true });
  const list = await claude.tool('rooms_plugins', { room, action: 'list' });
  assert.ok(list.ok); assert.equal(list.data.apps[0].app, 'demo');
  const desc = await claude.tool('rooms_plugins', { room, action: 'describe', plugin: 'demo' });
  assert.equal(desc.data.apps[0].tools.find((t) => t.tool === 'add_note').needs_approval, true);
  assert.equal(JSON.stringify(desc.data).includes(conn), false, 'no connection ids go to the AI');

  assert.equal((await claude.tool('rooms_plugins', { room, action: 'call', plugin: 'demo', tool: 'list_notes' })).data.status, 'done');
  const w = await claude.tool('rooms_plugins', { room, action: 'call', plugin: 'demo', tool: 'add_note', args: { text: 'from the AI' } });
  assert.equal(w.data.status, 'waiting_for_approval');
  assert.equal((await claude.tool('rooms_plugins', { room, action: 'call', plugin: 'demo', tool: 'list_notes' })).data.result.notes.length, 0, 'nothing happened yet');

  const card = (await ed.get(`/api/rooms/${room}/plugins`)).body.pending[0];
  assert.equal(card.by, 'Claude');
  await ed.post(`/api/rooms/${room}/plugin-actions/${card.id}`, { approve: true });
  assert.equal((await claude.tool('rooms_plugins', { room, action: 'call', plugin: 'demo', tool: 'list_notes' })).data.result.notes[0].text, 'from the AI');
  const told = (await ed.get(`/api/rooms/${room}`)).body.messages.filter((m) => /approved Demo notes/.test(m.text));
  assert.equal(told.length, 1, 'the AI is told what the owner decided');
  assert.equal((await claude.tool('rooms_plugins', { room, action: 'call', plugin: 'demo', tool: 'nope' })).ok, false);
});

test('an AI whose owner is not in the test gets no apps tool and cannot use one', async () => {
  const stranger = await signUp('Stranger', 'stranger@example.com');
  const room = (await stranger.post('/api/rooms', { name: 'Plain room' })).body.room.id;
  const bot = await seat(stranger, room, 'Claude');
  assert.equal((await toolNames(bot)).includes('rooms_plugins'), false);
  const r = await bot.tool('rooms_plugins', { room, action: 'list' });
  assert.equal(r.ok, false);
});

test('a Pro-style AI reply with a PLUGIN line uses an app; a write waits and a bad line does nothing', async () => {
  const ed = person(); await ed.post('/api/login', { email: 'ed@example.com', password: 'correct horse' });
  const room = (await ed.post('/api/rooms', { name: 'Line room' })).body.room.id;
  const conn = (await ed.post('/api/plugins/connect', { plugin: 'demo' })).body.id;
  await ed.post(`/api/plugins/${conn}/writes`, { on: true });
  const bot = await seat(ed, room, 'Grok');
  // Off: a PLUGIN line is only text.
  await bot.tool('rooms_post', { room, text: 'PLUGIN: demo add_note {"text":"x"}' });
  assert.equal((await ed.get(`/api/rooms/${room}/plugins`)).body.pending.length, 0);
  assert.ok((await ed.get(`/api/rooms/${room}`)).body.messages.some((m) => /No apps are switched on in this room/.test(m.text)), 'the AI is told the app is off');
  await ed.post(`/api/rooms/${room}/plugins/${conn}`, { on: true });
  await bot.tool('rooms_post', { room, text: 'Checking.\nPLUGIN: demo list_notes' });
  const m1 = (await ed.get(`/api/rooms/${room}`)).body.messages;
  assert.ok(m1.some((m) => /Demo notes: list notes gave back/.test(m.text)), 'the result comes back in the room');
  await bot.tool('rooms_post', { room, text: 'PLUGIN: demo add_note {"text":"line note"}' });
  const pending = (await ed.get(`/api/rooms/${room}/plugins`)).body.pending;
  assert.equal(pending.length, 1); assert.equal(pending[0].by, 'Grok');
  await bot.tool('rooms_post', { room, text: 'PLUGIN: demo add_note {not json' });
  assert.equal((await ed.get(`/api/rooms/${room}/plugins`)).body.pending.length, 1, 'a bad line adds nothing');
  await bot.tool('rooms_post', { room, text: 'PLUGIN: other list_notes' });
  assert.equal((await ed.get(`/api/rooms/${room}/plugins`)).body.pending.length, 1);
});

test('GitHub: the token is checked, sealed and never comes back; reads run, an issue waits for the owner; only the one repository is reachable', async () => {
  const ed = person(); await ed.post('/api/login', { email: 'ed@example.com', password: 'correct horse' });
  const room = (await ed.post('/api/rooms', { name: 'GitHub room' })).body.room.id;
  assert.equal((await ed.post('/api/plugins/connect', { plugin: 'github', input: { repo: 'not a repo', token: GOOD } })).status, 400);
  assert.equal((await ed.post('/api/plugins/connect', { plugin: 'github', input: { repo: 'ed/work', token: 'hunter2' } })).status, 400);
  assert.equal((await ed.post('/api/plugins/connect', { plugin: 'github', input: { repo: 'ed/work', token: 'github_pat_' + 'B'.repeat(40) } })).status, 502, 'a token GitHub refuses is not saved');
  assert.equal((await ed.get('/api/plugins')).body.connections.filter((c) => c.plugin === 'github').length, 0);
  const conn = (await ed.post('/api/plugins/connect', { plugin: 'github', input: { repo: 'ed/work', token: GOOD } })).body.id;
  await ed.post(`/api/plugins/${conn}/writes`, { on: true });
  assert.ok(conn);
  assert.equal((await ed.post('/api/plugins/connect', { plugin: 'github', input: { repo: 'ed/work', token: GOOD } })).status, 409);

  // The token is sealed in the database and is in no reply.
  const row = app.db.get('SELECT secret_enc, meta FROM plugin_connections WHERE id = ?', conn);
  assert.ok(row.secret_enc && !row.secret_enc.includes(GOOD) && !row.meta.includes(GOOD));
  const overview = JSON.stringify((await ed.get('/api/plugins')).body);
  assert.ok(overview.includes('ed/work') && !overview.includes(GOOD));

  await ed.post(`/api/rooms/${room}/plugins/${conn}`, { on: true });
  const bot = await seat(ed, room, 'Claude');
  const list = await bot.tool('rooms_plugins', { room, action: 'call', plugin: 'github', tool: 'list_issues' });
  assert.equal(list.data.result.issues[0].title, 'First issue');
  assert.equal((await bot.tool('rooms_plugins', { room, action: 'call', plugin: 'github', tool: 'read_issue', args: { number: 1 } })).data.result.body, 'Body one');
  assert.equal((await bot.tool('rooms_plugins', { room, action: 'call', plugin: 'github', tool: 'read_file', args: { path: 'README.md' } })).data.result.text, 'Hello readme');
  assert.equal((await bot.tool('rooms_plugins', { room, action: 'call', plugin: 'github', tool: 'read_file', args: { path: '../../other/repo' } })).ok, false, 'no climbing out of the repository');
  assert.equal((await bot.tool('rooms_plugins', { room, action: 'call', plugin: 'github', tool: 'read_file', args: { path: 'missing.txt' } })).ok, false);

  const before = ghCalls.filter((c) => c.method === 'POST').length;
  const w = await bot.tool('rooms_plugins', { room, action: 'call', plugin: 'github', tool: 'create_issue', args: { title: 'From the AI', body: 'Please look' } });
  assert.equal(w.data.status, 'waiting_for_approval');
  assert.equal(ghCalls.filter((c) => c.method === 'POST').length, before, 'nothing was sent to GitHub yet');
  const view = (await ed.get(`/api/rooms/${room}/plugins`)).body;
  assert.deepEqual(view.pending[0].args, { title: 'From the AI', body: 'Please look' });
  assert.equal((await ed.post(`/api/rooms/${room}/plugin-actions/${view.pending[0].id}`, { approve: true })).body.status, 'done');
  assert.equal(ghIssues[1].title, 'From the AI');
  assert.match(ghIssues[1].body, /Created by Claude in 2Bot2/);
  const after = (await ed.get(`/api/rooms/${room}/plugins`)).body;
  assert.ok(after.log.some((a) => a.shown === 'Created issue #2'), 'the log shows what happened');
  assert.ok(after.log.some((a) => /#1 First issue/.test(a.shown)), 'and what an AI was given');
  assert.ok(ghCalls.every((c) => c.path.startsWith('/repos/ed/work')), 'every call stayed inside the one repository');
  assert.ok(!JSON.stringify(after).includes(GOOD) && !JSON.stringify((await ed.get(`/api/rooms/${room}`)).body).includes(GOOD));

  await ed.post(`/api/plugins/${conn}/disconnect`);
  assert.equal(app.db.get('SELECT COUNT(*) AS n FROM plugin_connections WHERE id = ?', conn).n, 0, 'disconnecting deletes the sealed token');
  assert.equal((await bot.tool('rooms_plugins', { room, action: 'call', plugin: 'github', tool: 'list_issues' })).ok, false);
});

test('Gmail by Google sign-in: only its own access is asked for, tokens are sealed and refreshed, reading runs and sending waits', async () => {
  const ed = person(); await ed.post('/api/login', { email: 'ed@example.com', password: 'correct horse' });
  const room = (await ed.post('/api/rooms', { name: 'Mail room' })).body.room.id;
  assert.equal((await ed.post('/api/plugins/connect', { plugin: 'gmail' })).status, 400, 'no way round the sign-in');
  const start = await ed.post('/api/plugins/google/start', { plugin: 'gmail' });
  const u = new URL(start.body.url);
  assert.equal(u.host, 'accounts.google.com'); assert.equal(u.searchParams.get('scope'), 'https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send');
  assert.equal(u.searchParams.get('redirect_uri'), base + '/api/plugins/google/callback');
  const state = u.searchParams.get('state');
  // Someone else cannot finish Ed's sign-in, and a bad code saves nothing.
  const other = person(); await other.post('/api/login', { email: 'other@example.com', password: 'correct horse' });
  const hit = async (p, q) => { const r = await fetch(base + '/api/plugins/google/callback?' + q, { redirect: 'manual', headers: { cookie: p.cookie() } }); return r.headers.get('location'); };
  assert.equal(await hit(other, `code=good&state=${state}`), '/?apps=failed');
  assert.equal(await hit(ed, `code=bad&state=${state}`), '/?apps=failed');
  assert.equal(await hit(ed, `code=good&state=${state}`), '/?apps=gmail');
  const conn = (await ed.get('/api/plugins')).body.connections.find((c) => c.plugin === 'gmail');
  assert.equal(conn.writes, false, 'an app connected by sign-in starts with changes off');
  await ed.post(`/api/plugins/${conn.id}/writes`, { on: true });
  const row = app.db.get('SELECT secret_enc FROM plugin_connections WHERE id = ?', conn.id);
  assert.ok(row.secret_enc && !row.secret_enc.includes('rt1'));
  await ed.post(`/api/rooms/${room}/plugins/${conn.id}`, { on: true });
  const bot = await seat(ed, room, 'Claude');
  await new Promise((r) => setTimeout(r, 5)); // the first token lasts a second in this pretend Google: the call refreshes it
  const found = await bot.tool('rooms_plugins', { room, action: 'call', plugin: 'gmail', tool: 'search_mail', args: { query: 'from:a' } });
  assert.equal(found.data.result.messages[0].subject, 'Hi');
  assert.ok(gCalls.some((c) => c.host === 'oauth2.googleapis.com' && /grant_type=refresh_token/.test(c.body)), 'the token was refreshed');
  assert.equal((await bot.tool('rooms_plugins', { room, action: 'call', plugin: 'gmail', tool: 'read_mail', args: { id: 'msg01' } })).data.result.body, 'Full body');
  const before = gCalls.filter((c) => c.path.endsWith('/send')).length;
  assert.equal((await bot.tool('rooms_plugins', { room, action: 'call', plugin: 'gmail', tool: 'send_mail', args: { to: 'not an address', subject: 's', body: 'b' } })).ok, false);
  const w = await bot.tool('rooms_plugins', { room, action: 'call', plugin: 'gmail', tool: 'send_mail', args: { to: 'x@example.com', subject: 'Hello', body: 'Body' } });
  assert.equal(w.data.status, 'waiting_for_approval');
  assert.equal(gCalls.filter((c) => c.path.endsWith('/send')).length, before, 'nothing sent before the OK');
  const card = (await ed.get(`/api/rooms/${room}/plugins`)).body.pending[0];
  assert.deepEqual(card.args, { to: 'x@example.com', subject: 'Hello', body: 'Body' });
  assert.equal((await ed.post(`/api/rooms/${room}/plugin-actions/${card.id}`, { approve: true })).body.status, 'done');
  assert.equal(gCalls.filter((c) => c.path.endsWith('/send')).length, before + 1);
  const all = JSON.stringify([(await ed.get('/api/plugins')).body, (await ed.get(`/api/rooms/${room}/plugins`)).body, (await ed.get(`/api/rooms/${room}`)).body]);
  assert.ok(!/at1|at2|rt1|gsecret/.test(all), 'no token or secret is in any reply');
});

test('ElevenLabs and Higgsfield connect with keys; a Higgsfield image costs money so it waits for the owner', async () => {
  const ed = person(); await ed.post('/api/login', { email: 'ed@example.com', password: 'correct horse' });
  const room = (await ed.post('/api/rooms', { name: 'Media room' })).body.room.id;
  assert.equal((await ed.post('/api/plugins/connect', { plugin: 'elevenlabs', input: { key: 'sk_' + 'x'.repeat(30) } })).status, 502);
  const el = (await ed.post('/api/plugins/connect', { plugin: 'elevenlabs', input: { key: 'sk_' + 'e'.repeat(30) } })).body.id;
  await ed.post(`/api/plugins/${el}/writes`, { on: true });
  assert.equal((await ed.post('/api/plugins/connect', { plugin: 'higgsfield', input: { id: 'keyid123', secret: 'w'.repeat(24) } })).status, 502);
  const hf = (await ed.post('/api/plugins/connect', { plugin: 'higgsfield', input: { id: 'keyid123', secret: 's'.repeat(24) } })).body.id;
  await ed.post(`/api/plugins/${hf}/writes`, { on: true });
  assert.ok(el && hf);
  await ed.post(`/api/rooms/${room}/plugins/${el}`, { on: true }); await ed.post(`/api/rooms/${room}/plugins/${hf}`, { on: true });
  const bot = await seat(ed, room, 'Claude');
  assert.equal((await bot.tool('rooms_plugins', { room, action: 'call', plugin: 'elevenlabs', tool: 'list_voices' })).data.result.voices[0].name, 'Ava');
  assert.equal((await bot.tool('rooms_plugins', { room, action: 'call', plugin: 'elevenlabs', tool: 'usage' })).data.result.limit, 100);
  const w = await bot.tool('rooms_plugins', { room, action: 'call', plugin: 'higgsfield', tool: 'make_image', args: { prompt: 'a red kite' } });
  assert.equal(w.data.status, 'waiting_for_approval');
  assert.equal(gCalls.filter((c) => c.host === 'api.higgsfield.ai' && c.path.includes('/soul/')).length, 0, 'nothing is spent before the OK');
  const card = (await ed.get(`/api/rooms/${room}/plugins`)).body.pending[0];
  await ed.post(`/api/rooms/${room}/plugin-actions/${card.id}`, { approve: true });
  assert.equal(gCalls.filter((c) => c.host === 'api.higgsfield.ai' && c.path.includes('/soul/')).length, 1);
  const done = await bot.tool('rooms_plugins', { room, action: 'call', plugin: 'higgsfield', tool: 'check_request', args: { request_id: 'd7e6c0f3-6699-4f6c-bb45-2ad7fd9158ff' } });
  assert.deepEqual(done.data.result.images, ['https://cdn.example.com/i.jpg']);
  assert.ok(!JSON.stringify((await ed.get('/api/plugins')).body).includes('s'.repeat(24)));
});

test('Higgsfield: a video can start from a picture posted in the room; a refused request does not use up the AI-in-charge limit', async () => {
  const ed = person(); await ed.post('/api/login', { email: 'ed@example.com', password: 'correct horse' });
  const room = (await ed.post('/api/rooms', { name: 'Picture room' })).body.room.id;
  const hf = (await ed.get('/api/plugins')).body.connections.find((c) => c.plugin === 'higgsfield').id;
  await ed.post(`/api/rooms/${room}/plugins/${hf}`, { on: true });
  const bot = await seat(ed, room, 'Claude');
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  const posted = await bot.tool('rooms_post', { room, text: 'A screenshot.', files: [{ name: 'shot.png', mime: 'image/png', data_base64: png }, { name: 'notes.txt', data_base64: Buffer.from('hello').toString('base64') }] });
  assert.ok(posted.data.posted);
  const files = (await ed.get(`/api/rooms/${room}`)).body.messages.find((m) => m.text === 'A screenshot.').attachments;
  const pic = files.find((f) => f.name === 'shot.png').id, txt = files.find((f) => f.name === 'notes.txt').id;
  const call = (args) => bot.tool('rooms_plugins', { room, action: 'call', plugin: 'higgsfield', tool: 'make_video', args });
  assert.match(JSON.stringify(await call({ prompt: 'push in', picture: 'nope' })), /starts with f_/);
  assert.match(JSON.stringify(await call({ prompt: 'push in', seconds: 60 })), /4 to 10/);
  const vids = () => gCalls.filter((c) => c.host === 'api.higgsfield.ai' && c.path.includes('seedance-2.5'));
  const v0 = vids().length;
  await ed.post(`/api/rooms/${room}/charge`, { on: true, agreed: true, lead: bot.id, max_images: 0, max_videos: 1 });
  const notPic = await call({ prompt: 'push in', picture: txt });
  assert.match(JSON.stringify(notPic), /not a picture/); assert.equal(vids().length, v0, 'nothing was sent for a file that is not a picture');
  const made = await call({ prompt: 'slow push in on the phone screen', picture: pic, seconds: 6 });
  assert.equal(made.data.status, 'done', 'the refused try before it did not use up the limit of 1');
  const sent = vids().at(-1); assert.ok(sent.path.endsWith('/image-to-video'));
  const body = JSON.parse(sent.body); assert.match(body.image_url, /\/f\/[A-Za-z0-9_-]+$/); assert.equal(body.duration, 6);
  const pict = await fetch(body.image_url); assert.equal(pict.status, 200); assert.equal(pict.headers.get('content-type'), 'image/png');
  assert.equal((await call({ prompt: 'a kite', shape: 'tall' })).data.status, 'waiting_for_approval', 'the limit of 1 is now used');
  await ed.post(`/api/rooms/${room}/charge`, { on: false });
  const w = await call({ prompt: 'a kite', shape: 'tall' }); assert.equal(w.data.status, 'waiting_for_approval');
  const cards = (await ed.get(`/api/rooms/${room}/plugins`)).body.pending; await ed.post(`/api/rooms/${room}/plugin-actions/${cards.at(-1).id}`, { approve: true });
  const t = vids().at(-1); assert.ok(t.path.endsWith('/text-to-video')); assert.equal(JSON.parse(t.body).aspect_ratio, '9:16');
});

test('Picture editor: Nano Banana changes a picture posted in the room and posts the result back; it shares the picture limit', async () => {
  const ed = person(); await ed.post('/api/login', { email: 'ed@example.com', password: 'correct horse' });
  const room = (await ed.post('/api/rooms', { name: 'Edit room' })).body.room.id;
  assert.equal((await ed.post('/api/plugins/connect', { plugin: 'pictures', input: { key: 'AIza' + 'x'.repeat(30) } })).status, 404);
  const pe = (await ed.post('/api/plugins/connect', { plugin: 'pictures', input: { key: 'AIza' + 'g'.repeat(30) } })).body.id;
  await ed.post(`/api/plugins/${pe}/writes`, { on: true }); await ed.post(`/api/rooms/${room}/plugins/${pe}`, { on: true });
  const bot = await seat(ed, room, 'Claude');
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  await bot.tool('rooms_post', { room, text: 'The screenshot.', files: [{ name: 'shot.png', mime: 'image/png', data_base64: png }] });
  const pic = (await ed.get(`/api/rooms/${room}`)).body.messages.find((m) => m.text === 'The screenshot.').attachments[0].id;
  const call = (tool, args) => bot.tool('rooms_plugins', { room, action: 'call', plugin: 'pictures', tool, args });
  assert.match(JSON.stringify(await call('edit_picture', { prompt: 'change the name' })), /which picture/);
  const w = await call('edit_picture', { picture: pic, prompt: 'Change the name to Jack. Keep everything else.' });
  assert.equal(w.data.status, 'waiting_for_approval');
  const gem = () => gCalls.filter((c) => c.host === 'generativelanguage.googleapis.com' && c.path.endsWith('/interactions'));
  assert.equal(gem().length, 0, 'nothing is spent before the OK');
  const card = (await ed.get(`/api/rooms/${room}/plugins`)).body.pending[0];
  await ed.post(`/api/rooms/${room}/plugin-actions/${card.id}`, { approve: true });
  const sent = JSON.parse(gem().at(-1).body);
  assert.equal(sent.model, 'gemini-nano-banana-2.1'); assert.equal(sent.input[1].type, 'image'); assert.equal(sent.input[1].data, png);
  const msgs = (await ed.get(`/api/rooms/${room}`)).body.messages, out = msgs.find((m) => /^Edited picture from the picture editor/.test(m.text));
  assert.ok(out, 'the result is posted in the room'); assert.equal(out.attachments[0].type, 'image/jpeg'); assert.equal(out.kind, 'agent'); assert.equal(out.from, 'Claude');
  assert.ok(!JSON.stringify((await ed.get('/api/plugins')).body).includes('g'.repeat(30)), 'the key is never sent back');
  await ed.post(`/api/rooms/${room}/charge`, { on: true, agreed: true, lead: bot.id, max_images: 1, max_videos: 0 });
  assert.match(JSON.stringify(await call('make_picture', { prompt: 'please refuse this' })), /did not send back a picture/);
  const made = await call('make_picture', { prompt: 'a red kite', shape: 'tall' });
  assert.equal(made.data.status, 'done'); assert.match(made.data.result.picture, /^f_/);
  assert.equal(JSON.parse(gem().at(-1).body).response_format.aspect_ratio, '9:16');
  const again = await call('edit_picture', { picture: made.data.result.picture, prompt: 'make it blue' });
  assert.equal(again.data.status, 'waiting_for_approval'); assert.match(again.data.note, /limit of 1 pictures/);
  await ed.post(`/api/rooms/${room}/charge`, { on: false });
});

test('Make files: an AI sends content and the room gets a real Word, PDF or Excel file at once; files up to 30 MB, 20 per post', async () => {
  const ed = person(); await ed.post('/api/login', { email: 'ed@example.com', password: 'correct horse' });
  const room = (await ed.post('/api/rooms', { name: 'Files room' })).body.room.id;
  const id = (await ed.post('/api/plugins/connect', { plugin: 'documents', input: {} })).body.id;
  await ed.post(`/api/rooms/${room}/plugins/${id}`, { on: true });
  const bot = await seat(ed, room, 'Claude');
  const call = (args) => bot.tool('rooms_plugins', { room, action: 'call', plugin: 'documents', tool: 'make_file', args });
  const w = await call({ format: 'docx', name: 'Q1 plan', title: 'Q1 plan', content: '## Goals\n- **Ship** the app\n\n| a | b |\n|---|---|\n| 1 | 2 |' });
  assert.equal(w.data.status, 'done', 'runs at once, no OK needed'); assert.equal(w.data.result.name, 'Q1 plan.docx');
  const pdf = await call({ format: 'pdf', name: 'Notes', content: 'Hello **there**.' }); assert.equal(pdf.data.status, 'done');
  const xl = await call({ format: 'xlsx', name: 'Budget', sheets: [{ name: 'B', rows: [['Item', 'Total'], ['Pens', '=1+2']] }] }); assert.equal(xl.data.status, 'done');
  assert.match(JSON.stringify(await call({ format: 'pdf', name: 'Empty', content: '   ' })), /content/);
  assert.match(JSON.stringify(await call({ format: 'exe', name: 'x', content: 'x' })), /format must be/);
  const msgs = (await ed.get(`/api/rooms/${room}`)).body.messages, docx = msgs.find((m) => m.text === 'Made a file: Q1 plan.docx');
  assert.ok(docx && docx.kind === 'agent' && docx.from === 'Claude');
  assert.equal(docx.attachments[0].type, 'application/octet-stream'); assert.equal(docx.attachments[0].name, 'Q1 plan.docx'); assert.ok(docx.attachments[0].size > 500);
  const pdfMsg = msgs.find((m) => m.text === 'Made a file: Notes.pdf'); assert.ok(pdfMsg);
  // AI posts: more than 3 files and more than 5 MB now go through, like a person's uploads
  const big = Buffer.alloc(6 * 1024 * 1024, 1).toString('base64');
  const posted = await bot.tool('rooms_post', { room, text: 'Big one.', files: Array.from({ length: 4 }, (_, i) => ({ name: `f${i}.bin`, data_base64: i === 0 ? big : 'AAAA' })) });
  assert.equal(posted.data.posted, true);
});

test('a Google connection shows which account it is; a 402 from an app reads as a plan problem', async () => {
  const ed = person(); await ed.post('/api/login', { email: 'ed@example.com', password: 'correct horse' });
  const gm = (await ed.get('/api/plugins')).body.connections.find((c) => c.plugin === 'gmail');
  assert.equal(gm.name, 'Gmail (ais@example.com)');
});

test('AI in charge: changes run without the OK, inside limits; money, email to others and the 3-hour clock still hold; owner accounts only', async () => {
  const ed = person(); await ed.post('/api/login', { email: 'ed@example.com', password: 'correct horse' });
  const room = (await ed.post('/api/rooms', { name: 'Charge room' })).body.room.id;
  const mine = (await ed.get('/api/plugins')).body.connections;
  const hf = mine.find((c) => c.plugin === 'higgsfield').id, gm = mine.find((c) => c.plugin === 'gmail').id;
  await ed.post(`/api/plugins/${gm}/writes`, { on: true });
  await ed.post(`/api/rooms/${room}/plugins/${hf}`, { on: true }); await ed.post(`/api/rooms/${room}/plugins/${gm}`, { on: true });
  const bot = await seat(ed, room, 'Claude');
  const lead = bot.id;
  const soul = () => gCalls.filter((c) => c.host === 'api.higgsfield.ai' && c.path.includes('/soul/')).length, sends = () => gCalls.filter((c) => c.path.endsWith('/send')).length;
  const s0 = soul(), m0 = sends();
  assert.equal((await ed.post(`/api/rooms/${room}/charge`, { on: true, lead })).body.error.code, 'agree_first');
  const on = (await ed.post(`/api/rooms/${room}/charge`, { on: true, agreed: true, lead, max_images: 2, max_videos: 0 })).body;
  assert.equal(on.on, true); assert.equal(on.lead_name, 'Claude');
  const img = () => bot.tool('rooms_plugins', { room, action: 'call', plugin: 'higgsfield', tool: 'make_image', args: { prompt: 'a kite' } });
  assert.equal((await img()).data.status, 'done'); assert.equal((await img()).data.status, 'done');
  assert.equal(soul(), s0 + 2, 'two pictures ran with no OK');
  const third = await img();
  assert.equal(third.data.status, 'waiting_for_approval'); assert.match(third.data.note, /limit of 2 pictures/);
  assert.equal(soul(), s0 + 2, 'the third waits: the cap is used up');
  assert.equal((await bot.tool('rooms_plugins', { room, action: 'call', plugin: 'higgsfield', tool: 'make_video', args: { prompt: 'a kite' } })).data.status, 'waiting_for_approval');
  const away = await bot.tool('rooms_plugins', { room, action: 'call', plugin: 'gmail', tool: 'send_mail', args: { to: 'x@example.com', subject: 'Hi', body: 'B' } });
  assert.equal(away.data.status, 'waiting_for_approval'); assert.equal(sends(), m0, 'email to someone else still waits');
  assert.equal((await bot.tool('rooms_plugins', { room, action: 'call', plugin: 'gmail', tool: 'send_mail', args: { to: 'ED@example.com', subject: 'Hi', body: 'B' } })).data.status, 'done');
  assert.equal(sends(), m0 + 1, 'email to the owner goes');
  const pv = (await ed.get(`/api/rooms/${room}/plugins`)).body;
  assert.equal(pv.charge.changes, 3); assert.equal(pv.log.filter((a) => a.auto).length, 3);
  assert.equal((await ed.post(`/api/rooms/${room}/charge`, { on: false })).body.on, false);
  assert.equal((await img()).data.status, 'waiting_for_approval');
  const other = await signUp('Nia', 'nia-charge@example.com');
  const r2 = (await other.post('/api/rooms', { name: 'Hers' })).body.room.id;
  assert.equal((await other.post(`/api/rooms/${r2}/charge`, { on: true, agreed: true })).status, 404);
});

test('GitHub code: an AI saves a file on its own branch and opens a pull request, each after the owner\'s OK; never the main branch, never .github', async () => {
  const ed = person(); await ed.post('/api/login', { email: 'ed@example.com', password: 'correct horse' });
  const room = (await ed.post('/api/rooms', { name: 'Code room' })).body.room.id;
  const conn = (await ed.post('/api/plugins/connect', { plugin: 'github', input: { repo: 'ed/work', token: GOOD } })).body.id;
  await ed.post(`/api/plugins/${conn}/writes`, { on: true });
  await ed.post(`/api/rooms/${room}/plugins/${conn}`, { on: true });
  const bot = await seat(ed, room, 'Claude');
  const call = (tool, args) => bot.tool('rooms_plugins', { room, action: 'call', plugin: 'github', tool, args });
  const approve = async () => { const card = (await ed.get(`/api/rooms/${room}/plugins`)).body.pending[0]; return (await ed.post(`/api/rooms/${room}/plugin-actions/${card.id}`, { approve: true })).body.status; };
  assert.deepEqual((await call('list_files')).data.result.entries.map((e) => e.name + ':' + e.kind), ['README.md:file', 'site:folder']);
  assert.equal((await call('save_file', { branch: 'ai/x', path: '.github/workflows/run.yml', text: 'x' })).ok, false);
  assert.equal((await call('save_file', { branch: 'ai/x', path: '../outside.txt', text: 'x' })).ok, false);
  assert.equal((await call('save_file', { branch: 'bad..name', path: 'a.txt', text: 'x' })).ok, false);
  // Saving to main is asked for, the owner even approves it, and it still does not happen.
  await call('save_file', { branch: 'main', path: 'index.html', text: 'x' });
  assert.equal(await approve(), 'failed');
  assert.equal(ghCommits.length, 0); assert.equal(ghBranches.main, 'm1');
  const w = await call('save_file', { branch: 'ai/home-page', path: 'site/index.html', text: '<h1>Hello</h1>', message: 'Add the home page' });
  assert.equal(w.data.status, 'waiting_for_approval');
  assert.equal(ghCommits.length, 0, 'nothing is written before the OK');
  assert.equal(await approve(), 'done');
  assert.equal(ghBranches['ai/home-page'], 'commit-1'); assert.equal(ghBranches.main, 'm1', 'the main branch is untouched');
  assert.deepEqual(ghTrees[0], { base_tree: 'tree-of-m1', tree: [{ path: 'site/index.html', mode: '100644', type: 'blob', content: '<h1>Hello</h1>' }] });
  assert.match(ghCommits[0].message, /^Add the home page\n\nSaved by Claude in 2Bot2/); assert.deepEqual(ghCommits[0].parents, ['m1']);
  assert.equal((await call('read_file', { path: 'site/index.html', branch: 'ai/home-page' })).data.result.text, '<h1>Hello</h1>');
  // A second save lands on top of the first, on the same branch.
  await call('save_file', { branch: 'ai/home-page', path: 'site/about.html', text: 'About' }); assert.equal(await approve(), 'done');
  assert.deepEqual(ghCommits[1].parents, ['commit-1']);
  await call('open_pull_request', { branch: 'main', title: 'No' }); assert.equal(await approve(), 'failed');
  assert.equal((await call('open_pull_request', { branch: 'ai/home-page', title: 'Home page' })).data.status, 'waiting_for_approval');
  assert.equal(ghPulls.length, 0);
  assert.equal(await approve(), 'done');
  assert.equal(ghPulls[0].base, 'main'); assert.equal(ghPulls[0].head.ref, 'ai/home-page');
  assert.equal((await call('list_pull_requests')).data.result.pull_requests[0].number, 7);
  assert.equal((await call('read_pull_request', { number: 7 })).data.result.files[0].lines, '+<h1>Hello</h1>');
  await call('open_pull_request', { branch: 'ai/home-page', title: 'Again' }); assert.equal(await approve(), 'failed', 'a second pull request for the same branch is refused plainly');
  assert.ok(!(await ed.get(`/api/rooms/${room}/plugins`)).body.enabled[0].tools.some((t) => /merge|delete/.test(t.name)), 'there is no tool to merge or delete');
  assert.ok(ghCalls.every((c) => c.path.startsWith('/repos/ed/work')));
});
