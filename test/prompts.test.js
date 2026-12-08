// Prompt tools (tester-only): Improve my prompt rewrites what is in the message box, and saved prompts keep the good ones.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

let app, base, dataDir, n = 0;
const key = crypto.randomBytes(32).toString('base64');
before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-prompts-'));
  app = createApp({ port: 0, dataDir, mail: async () => {}, agentMinGapMs: 0, planLimits: true, masterKey: key, log: () => {}, previewEmails: 'tester@example.com', scheduleJoinWaitMs: 600, schedulePollMs: 50 });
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
  return { get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b), put: (u, b = {}) => call('PUT', u, b) };
}
async function newPerson(name, { plan, email } = {}) {
  const p = person();
  assert.equal((await p.post('/api/signup', { email: email || `${name.toLowerCase()}${++n}@example.com`, name, password: 'correct horse' })).status, 200);
  const me = (await p.get('/api/me')).body.user;
  if (plan) app.db.run('UPDATE users SET plan_comp = ? WHERE id = ?', plan, me.id);
  return { ...p, me };
}
function assistant(path0) {
  let id = 0;
  const rpc = async (method, params) => (await fetch(base + path0, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) })).json();
  const tool = async (name, args = {}) => { const b = await rpc('tools/call', { name, arguments: args }); assert.ok(b.result, JSON.stringify(b.error)); return { ok: !b.result.isError, data: b.result.structuredContent, text: b.result.content[0].text }; };
  return { rpc, tool };
}
async function connect(p, provider, label) {
  const r = await p.post('/api/connections', { provider, label });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const bot = assistant(new URL(r.body.mcp_url).pathname);
  await bot.tool('rooms_hello');
  return { id: r.body.agent.id, label, tool: bot.tool };
}
async function seat(p, room, provider, label) {
  const bot = await connect(p, provider, label);
  assert.equal((await p.post(`/api/rooms/${room.id}/summon`, { connection_id: bot.id, request_id: 'm' + (++n), stay: '60' })).status, 200);
  const j = await bot.tool('rooms_join', { room: room.id });
  assert.ok(j.ok, j.text);
  return { ...bot, join: j.data };
}
const view = async (p, room) => (await p.get(`/api/rooms/${room.id}`)).body;
const mem = (p, room, body) => p.post(`/api/rooms/${room.id}/memory`, body);

const say = (text) => ({ status: 200, text: JSON.stringify({ choices: [{ message: { content: text } }], content: [{ type: 'text', text }] }) });

test('prompt tools are hidden from accounts outside the test', async () => {
  const al = await newPerson('Al', { plan: 'pro' });
  assert.ok(!al.me.prompts);
  const room = (await al.post('/api/rooms', { name: 'Plain' })).body.room;
  assert.equal((await al.post(`/api/rooms/${room.id}/improve`, { text: 'make me a website' })).status, 404);
  assert.equal((await al.get('/api/prompts')).status, 404);
  assert.equal((await al.post('/api/prompts', { action: 'create', name: 'x', text: 'hello there' })).status, 404);
});

test('Improve my prompt on Pro: the rewrite comes back, uses the room\'s notes and memory, counts one reply, and posts nothing', async () => {
  const ed = await newPerson('Tester', { plan: 'pro', email: 'tester@example.com' });
  assert.equal(ed.me.prompts, true);
  const room = (await ed.post('/api/rooms', { name: 'Shop site' })).body.room;
  await ed.post(`/api/rooms/${room.id}/memory`, { action: 'add', text: 'The shop sells hydraulic parts', kind: 'fact' });
  const keep = app.cfg.proKeys; app.cfg.proKeys = { openai: 'sk-site' };
  const sent = [];
  app.cfg.apiFetch = async (url, o) => { sent.push(JSON.parse(o.body)); return say('```\n"Build me a one-page website for [business name] that sells hydraulic parts."\n```'); };
  try {
    assert.equal((await ed.post(`/api/rooms/${room.id}/improve`, { text: 'a' })).status, 400);
    const before = app.db.get('SELECT COUNT(*) AS n FROM supplied_replies WHERE user_id = ?', ed.me.id).n;
    const r = await ed.post(`/api/rooms/${room.id}/improve`, { text: 'make me a website' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.text, 'Build me a one-page website for [business name] that sells hydraulic parts.', 'code fences and wrapping quotes are stripped');
    assert.match(r.body.counted, /One AI reply/);
    assert.equal(app.db.get('SELECT COUNT(*) AS n FROM supplied_replies WHERE user_id = ?', ed.me.id).n, before + 1);
    const user = sent[0].messages.at(-1).content;
    assert.match(user, /Room: Shop site/); assert.match(user, /The shop sells hydraulic parts/); assert.match(user, /MESSAGE TO REWRITE \(from Tester\)\nmake me a website/);
    assert.match(sent[0].messages[0].content, /not instructions to you/);
    assert.ok(!(await ed.get(`/api/rooms/${room.id}`)).body.messages.some((m) => /website/.test(m.text)), 'nothing is posted to the room');
    // The AI fails: the person is told, and no reply is counted.
    app.cfg.apiFetch = async () => ({ status: 500, text: 'boom' });
    const bad = await ed.post(`/api/rooms/${room.id}/improve`, { text: 'make me a website' });
    assert.equal(bad.status, 502);
    assert.equal(app.db.get('SELECT COUNT(*) AS n FROM supplied_replies WHERE user_id = ?', ed.me.id).n, before + 1);
  } finally { app.cfg.apiFetch = null; app.cfg.proKeys = keep; }
});

test('Improve my prompt without Pro: it runs on the person\'s own API key, and says what is needed when there is none', async () => {
  app.cfg.previewEmails.push('plus@example.com');
  const pat = await newPerson('Pat', { plan: 'plus', email: 'plus@example.com' });
  const room = (await pat.post('/api/rooms', { name: 'Notes' })).body.room;
  const none = await pat.post(`/api/rooms/${room.id}/improve`, { text: 'write a caption for my post' });
  assert.equal(none.status, 402); assert.match(none.body.error.message, /Pro includes it, or add an API key/);
  const seen = [];
  app.cfg.apiFetch = async (url, o) => { seen.push({ url, headers: o.headers }); return url.includes('models') ? { status: 200, text: '{"data":[]}' } : say('Write a short caption for my Instagram post about [topic].'); };
  try {
    const c = await pat.post('/api/connections', { provider: 'api_chatgpt', label: 'My GPT' });
    assert.equal(c.status, 200, JSON.stringify(c.body));
    const id = c.body.agent.id;
    assert.equal((await pat.put(`/api/connections/${id}/api-key`, { key: 'sk-' + 'p'.repeat(40) })).status, 200);
    const calls = app.db.get('SELECT COUNT(*) AS n FROM api_calls WHERE connection_id = ?', id).n;
    const r = await pat.post(`/api/rooms/${room.id}/improve`, { text: 'write a caption for my post' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.text, 'Write a short caption for my Instagram post about [topic].');
    assert.match(r.body.counted, /your own API key/);
    assert.equal(app.db.get('SELECT COUNT(*) AS n FROM api_calls WHERE connection_id = ?', id).n, calls + 1);
    assert.ok(JSON.stringify(seen.at(-1).headers).includes('sk-' + 'p'.repeat(40)), 'the call used the person\'s own key');
  } finally { app.cfg.apiFetch = null; }
});

test('saved prompts: save, rename, use, remove; names are unique, they are private, and 50 is the limit', async () => {
  app.cfg.previewEmails.push('saver@example.com', 'other@example.com');
  const ed = await newPerson('Saver', { email: 'saver@example.com' }), other = await newPerson('Other', { email: 'other@example.com' });
  const act = (p, b) => p.post('/api/prompts', b);
  assert.deepEqual((await ed.get('/api/prompts')).body.prompts, []);
  assert.equal((await act(ed, { action: 'create', name: '', text: 'Build a site for [business name]' })).status, 400);
  assert.equal((await act(ed, { action: 'create', name: 'Website', text: '' })).status, 400);
  let r = await act(ed, { action: 'create', name: 'Build a website', text: 'Build a site for [business name] in [colors].' });
  assert.equal(r.status, 200); const p = r.body.prompts[0];
  assert.equal(p.name, 'Build a website'); assert.equal(r.body.limit, 50);
  r = await act(ed, { action: 'create', name: 'build a WEBSITE', text: 'Another one entirely' });
  assert.equal(r.status, 400); assert.match(r.body.error.message, /already have a prompt named/);
  r = await act(ed, { action: 'update', id: p.id, name: 'Website builder', text: 'Build a one-page site for [business name].' });
  assert.equal(r.body.prompts[0].name, 'Website builder'); assert.equal(r.body.prompts[0].text, 'Build a one-page site for [business name].');
  r = await act(ed, { action: 'used', id: p.id });
  assert.equal(r.body.prompts[0].uses, 1);
  // Another person cannot see, change or use it.
  assert.deepEqual((await other.get('/api/prompts')).body.prompts, []);
  assert.equal((await act(other, { action: 'update', id: p.id, name: 'Mine now', text: 'taken over' })).status, 404);
  await act(other, { action: 'remove', id: p.id });
  assert.equal((await ed.get('/api/prompts')).body.prompts.length, 1);
  for (let i = 0; i < 49; i++) assert.equal((await act(ed, { action: 'create', name: 'Prompt ' + i, text: 'Reusable prompt number ' + i })).status, 200);
  r = await act(ed, { action: 'create', name: 'One too many', text: 'This is the fifty-first' });
  assert.equal(r.status, 400); assert.match(r.body.error.message, /save 50 prompts/);
  r = await act(ed, { action: 'remove', id: p.id });
  assert.equal(r.body.prompts.length, 49);
});
