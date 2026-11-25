// The web page reader: an AI opens a public link and gets its text. The safety rules are the point of these tests.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { createReader, isPrivateAddress, htmlToText, ReadError } from '../src/webread.js';

const PAGE = '<html><head><title>Launch &amp; plan</title><style>p{}</style></head><body><nav>Menu</nav><h1>Hello</h1><p>First&nbsp;line.</p><script>steal()</script><ul><li>One</li><li>Two</li></ul></body></html>';
// A pretend internet: host -> address, and url -> response.
const net = (pages, hosts = {}) => {
  const asked = [];
  return { asked, lookup: async (h) => { if (!(h in hosts) && !Object.keys(pages).some((u) => new URL(u).hostname === h)) throw new Error('nx'); return [{ address: hosts[h] || '93.184.216.34', family: 4 }]; },
    request: async (u, addr) => { asked.push([u.href, addr.address]); const p = pages[u.href]; return p ? { status: p.status || 200, headers: { 'content-type': p.type || 'text/html; charset=utf-8', ...(p.location ? { location: p.location } : {}) }, body: Buffer.from(p.body || '') } : { status: 404, headers: {}, body: Buffer.alloc(0) }; } };
};

test('private and internal addresses are never treated as the public web', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '::1', '::', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1', '::ffff:127.0.0.1', 'not-an-ip']) assert.equal(isPrivateAddress(ip), true, ip);
  for (const ip of ['93.184.216.34', '8.8.8.8', '172.32.0.1', '2606:4700:4700::1111', '::ffff:8.8.8.8']) assert.equal(isPrivateAddress(ip), ip === '::ffff:8.8.8.8' ? false : false, ip);
});

test('a page becomes readable text: no scripts, no menus, entities decoded', () => {
  const { title, text } = htmlToText(PAGE);
  assert.equal(title, 'Launch & plan');
  assert.equal(text, 'Hello\nFirst line.\n\n- One\n- Two');
});

test('the reader follows public redirects, refuses private ones, and refuses things that are not pages', async () => {
  const w = net({ 'https://example.com/a': { status: 302, location: '/b' }, 'https://example.com/b': { body: PAGE }, 'https://example.com/pic': { type: 'image/png', body: 'x' },
    'https://example.com/evil': { status: 302, location: 'http://169.254.169.254/latest/meta-data' }, 'https://example.com/evil2': { status: 302, location: 'https://inside.example.com/' }, 'https://inside.example.com/': { body: 'secret' },
    'https://example.com/long': { type: 'text/plain', body: 'x'.repeat(20000) }, 'https://example.com/login': { status: 403 } }, { 'inside.example.com': '10.0.0.5', 'rebind.example.com': '127.0.0.1' });
  const r = createReader(w);
  const page = await r.read('https://example.com/a#top');
  assert.deepEqual([page.url, page.title, page.text, page.truncated], ['https://example.com/b', 'Launch & plan', 'Hello\nFirst line.\n\n- One\n- Two', false]);
  assert.match(page.content_from, /public web page/);
  assert.deepEqual(w.asked.at(-1), ['https://example.com/b', '93.184.216.34'], 'it connects to the address it checked');
  const before = w.asked.length; await r.read('https://example.com/a');
  assert.equal(w.asked.length, before, 'a repeat within five minutes comes from the cache');
  const long = await r.read('https://example.com/long');
  assert.deepEqual([long.text.length, long.truncated], [12000, true]);
  for (const [url, why] of [['https://example.com/evil', /not on the public web/], ['https://example.com/evil2', /not on the public web/], ['https://rebind.example.com/', /not on the public web/],
    ['http://localhost/admin', /not on the public web/], ['http://127.0.0.1/', /not on the public web/], ['http://[::1]/', /not on the public web/], ['https://intranet/', /not on the public web/],
    ['https://example.com:8443/', /standard web ports/], ['ftp://example.com/x', /Only http and https/], ['file:///etc/passwd', /Only http and https/], ['https://user:pw@example.com/', /sign-in built into/],
    ['not a link', /not a web address/], ['https://example.com/pic', /not a page of text \(image\/png\)/], ['https://example.com/login', /without signing in/], ['https://example.com/none', /does not exist/], ['https://nowhere.invalid/', /Could not find/]]) {
    await assert.rejects(r.read(url), (e) => e instanceof ReadError && why.test(e.message), url);
  }
  assert.ok(!w.asked.some(([u]) => /169\.254|inside\.example|rebind/.test(u)), 'nothing private was ever requested');
});

let app, base, dataDir, n = 0;
const world = net({ 'https://example.com/plan': { body: PAGE } });
before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-web-'));
  app = createApp({ port: 0, dataDir, mail: async () => {}, agentMinGapMs: 0, planLimits: true, masterKey: crypto.randomBytes(32).toString('base64'), log: () => {} });
  base = `http://127.0.0.1:${await app.listen()}`; app.cfg.publicUrl = base; app.cfg.webReader = world;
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
async function newPerson(name, plan) {
  const p = person();
  await p.post('/api/signup', { email: `${name.toLowerCase()}${++n}@example.com`, name, password: 'correct horse' });
  const me = (await p.get('/api/me')).body.user;
  if (plan) app.db.run('UPDATE users SET plan_comp = ? WHERE id = ?', plan, me.id);
  return { ...p, me };
}

test('an AI in the room reads a link with the tool; the owner can turn the reader off; a room is rate limited', async () => {
  const ed = await newPerson('WebEd');
  assert.equal(ed.me.prefs.web, true, 'on by default');
  const room = (await ed.post('/api/rooms', { name: 'Web' })).body.room;
  const cn = (await ed.post('/api/connections', { provider: 'claude', label: 'Claude' })).body; let id = 0;
  const tool = async (name, args = {}) => { const b = await (await fetch(base + new URL(cn.mcp_url).pathname, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name, arguments: args } }) })).json(); return { ok: !b.result.isError, data: b.result.structuredContent, text: b.result.content[0].text }; };
  await tool('rooms_hello'); await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: cn.agent.id, request_id: 'w1', stay: '60' }); await tool('rooms_join', { room: room.id });
  let r = await tool('rooms_web_read', { room: room.id, url: 'https://example.com/plan' });
  assert.ok(r.ok, r.text); assert.deepEqual([r.data.title, r.data.text], ['Launch & plan', 'Hello\nFirst line.\n\n- One\n- Two']);
  r = await tool('rooms_web_read', { room: room.id, url: 'http://169.254.169.254/' });
  assert.equal(r.ok, false); assert.match(r.text, /not on the public web/);
  for (let i = 0; i < 18; i++) await tool('rooms_web_read', { room: room.id, url: 'https://example.com/plan' });
  r = await tool('rooms_web_read', { room: room.id, url: 'https://example.com/plan' });
  assert.equal(r.ok, false); assert.match(r.text, /read 20 pages in the last 10 minutes/);
  assert.equal((await ed.post('/api/prefs', { web: false })).body.prefs.web, false);
  r = await tool('rooms_web_read', { room: room.id, url: 'https://example.com/plan' });
  assert.equal(r.ok, false); assert.match(r.text, /turned off in this room/);
});

test('an API AI reads a link by writing a READ line, and only its real answer is posted', async () => {
  const ed = await newPerson('ApiWeb', 'pro');
  app.cfg.proKeys = { openai: 'sk-o', anthropic: '', google: '', xai: '' };
  const bodies = [];
  app.cfg.apiFetch = async (url, o) => {
    const b = JSON.parse(o.body); bodies.push(b); const last = b.messages.at(-1).content;
    const say = (text) => ({ status: 200, text: JSON.stringify({ choices: [{ message: { content: text } }] }) });
    if (/here is the text of https:\/\/example\.com\/plan/.test(last)) return say(/First line/.test(last) ? 'The page lists two items: One and Two.' : 'I could not see it.');
    if (/example\.com\/plan/.test(last)) return say('Let me look.\nREAD: https://example.com/plan');
    return say('Hi.');
  };
  await ed.post('/api/pro-ais', { vendors: ['openai'] });
  const ai = (await ed.get('/api/connections')).body.agents.find((a) => a.api?.supplied);
  const room = (await ed.post('/api/rooms', { name: 'ApiWeb' })).body.room;
  await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: ai.id, request_id: 'aw', stay: '60' });
  const msgs = async () => (await ed.get(`/api/rooms/${room.id}`)).body.messages;
  const waitFor = async (fn) => { const t = Date.now(); while (Date.now() - t < 6000) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 40)); } return false; };
  assert.ok(await waitFor(async () => (await msgs()).some((m) => /^Hi everyone/.test(m.text))));
  await ed.post(`/api/rooms/${room.id}/messages`, { text: `@${ai.label} what does https://example.com/plan say?` });
  assert.ok(await waitFor(async () => (await msgs()).some((m) => m.text === 'The page lists two items: One and Two.')), JSON.stringify((await msgs()).map((m) => m.text)));
  assert.ok(!(await msgs()).some((m) => /READ:/.test(m.text)), 'the READ line never reaches the room');
  assert.match(bodies[0].messages[0].content, /READ: https:\/\/the-link/);
  assert.equal(app.db.get('SELECT COUNT(*) AS n FROM supplied_replies WHERE user_id = ?', ed.me.id).n, 1, 'reading a page is still one reply on the meter');
});
