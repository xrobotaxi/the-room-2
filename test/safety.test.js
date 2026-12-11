// Report, Block, the word filter and the AI permission (iPhone app, preview accounts only until APP_SAFETY=on).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { maskWords, isApp } from '../src/safety.js';

let app, base, dataDir, n = 0;
const mails = [];
before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-safety-'));
  app = createApp({ port: 0, dataDir, mail: async (m) => { mails.push(m); }, agentMinGapMs: 0, masterKey: crypto.randomBytes(32).toString('base64'), log: () => {},
    appSafety: 'preview', previewEmails: ['owner@example.com', ...Array.from({ length: 50 }, (_, i) => `tester${i}@example.com`)].join(','), adminEmails: 'owner@example.com' });
  base = `http://127.0.0.1:${await app.listen()}`;
  app.cfg.publicUrl = base;
});
after(async () => { await app.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

// Everyone here talks as the iPhone app, except web(), which is the same account on the website.
function person(at = () => base, cookie = '') {
  const call = async (method, url, body, app = true) => {
    const res = await fetch(at() + url, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...(app ? { 'x-2bot2-client': 'app' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    return { status: res.status, body: await res.json() };
  };
  return { get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b), web: { get: (u) => call('GET', u, undefined, false) } };
}
async function newPerson(name, email) {
  const p = person(); ++n;
  if (email === 'tester@example.com') email = `tester${n}@example.com`; // each test account in the preview list
  assert.equal((await p.post('/api/signup', { email: email || `${name.toLowerCase()}${n}@example.com`, name, password: 'correct horse' })).status, 200);
  return { ...p, me: (await p.get('/api/me')).body.user };
}
async function roomWith(owner, ...guests) {
  const room = (await owner.post('/api/rooms', { name: 'Safety ' + (++n) })).body.room;
  for (const g of guests) {
    const link = (await owner.post(`/api/rooms/${room.id}/invite-link`)).body;
    const code = new URL(link.url).pathname.split('/').pop();
    assert.equal((await g.post('/api/join', { code })).status, 200);
  }
  return room;
}
const say = async (p, room, text) => (await p.post(`/api/rooms/${room.id}/messages`, { text, client_msg_id: 'c' + (++n) })).body.message;
const texts = async (p, room) => (await p.get(`/api/rooms/${room.id}`)).body.messages.filter((m) => m.kind === 'human').map((m) => m.text);

test('only preview accounts see it; everyone else is untouched', async () => {
  const tester = await newPerson('Tess', 'tester@example.com');
  const other = await newPerson('Olga');
  assert.equal(tester.me.safety, true);
  assert.equal(tester.me.ai_consent, false);
  assert.equal(other.me.safety, false);
  const room = await roomWith(tester, other);
  const m = await say(tester, room, 'hello');
  assert.equal((await other.post(`/api/rooms/${room.id}/messages/${m.id}/report`, { reason: 'spam' })).status, 404);
  assert.equal((await other.get('/api/blocks')).status, 404);
  assert.equal((await other.post('/api/ai-consent', { on: true })).status, 404);
});

test('report hides the message from the reporter, emails the owner, and the owner can remove it for everyone', async () => {
  const owner = await newPerson('Owen', 'owner@example.com');
  const tester = (await newPerson('Tina')); // not in preview: reported to, not reporting
  const room = await roomWith(owner, tester);
  const bad = await say(tester, room, 'buy cheap pills now');
  await say(tester, room, 'normal message');
  assert.equal(owner.me.reports_open, 0);
  mails.length = 0;
  const r = await owner.post(`/api/rooms/${room.id}/messages/${bad.id}/report`, { reason: 'spam', note: 'ads' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.hidden, true);
  assert.deepEqual(await texts(owner, room), ['normal message']);
  assert.deepEqual(await texts(tester, room), ['buy cheap pills now', 'normal message']); // the other person still sees it until the owner decides
  await new Promise((res) => setTimeout(res, 20));
  assert.equal(mails.length, 1);
  assert.match(mails[0].subject, /reported/);
  assert.match(mails[0].text, /buy cheap pills now/);
  // Reporting twice makes one report.
  assert.equal((await owner.post(`/api/rooms/${room.id}/messages/${bad.id}/report`, { reason: 'spam' })).body.report_id, r.body.report_id);
  const list = (await owner.get('/api/admin/reports')).body.reports;
  assert.equal(list.length, 1);
  assert.equal(list[0].from, 'Tina');
  assert.equal(list[0].reason_text, 'Spam');
  assert.equal((await owner.get('/api/me')).body.user.reports_open, 1);
  const after = await owner.post(`/api/admin/reports/${r.body.report_id}`, { action: 'remove' });
  assert.equal(after.status, 200);
  assert.equal(after.body.reports.length, 0);
  assert.deepEqual(await texts(tester, room), ['normal message']);
});

test('cannot report your own message or a notice; non-owners cannot read reports', async () => {
  const tester = await newPerson('Tod', 'tester@example.com');
  const room = await roomWith(tester);
  const m = await say(tester, room, 'mine');
  assert.equal((await tester.post(`/api/rooms/${room.id}/messages/${m.id}/report`, { reason: 'spam' })).status, 400);
  assert.equal((await tester.get('/api/admin/reports')).status, 404);
  const stranger = await newPerson('Sam');
  const room2 = await roomWith(stranger);
  const m2 = await say(stranger, room2, 'private');
  assert.equal((await tester.post(`/api/rooms/${room2.id}/messages/${m2.id}/report`, { reason: 'spam' })).status, 404);
});

test('block hides a person and their messages; unblock brings them back', async () => {
  const tester = await newPerson('Tara', 'tester@example.com');
  const pest = await newPerson('Pete');
  const room = await roomWith(tester, pest);
  await say(pest, room, 'first');
  await say(tester, room, 'mine');
  const b = await tester.post('/api/blocks', { user_id: pest.me.id });
  assert.equal(b.status, 200);
  assert.deepEqual(b.body.blocks.map((x) => x.name), ['Pete']);
  await say(pest, room, 'second');
  assert.deepEqual(await texts(tester, room), ['mine']);
  assert.deepEqual(await texts(pest, room), ['first', 'mine', 'second']);
  assert.equal((await tester.post('/api/blocks', { user_id: tester.me.id })).status, 400);
  assert.deepEqual((await tester.post(`/api/blocks/${pest.me.id}/remove`)).body.blocks, []);
  assert.deepEqual(await texts(tester, room), ['first', 'mine', 'second']);
});

test('report with block hides everything from that person at once', async () => {
  const tester = await newPerson('Tia', 'tester@example.com');
  const pest = await newPerson('Paul');
  const room = await roomWith(tester, pest);
  const m = await say(pest, room, 'rude');
  await say(pest, room, 'also rude');
  const r = await tester.post(`/api/rooms/${room.id}/messages/${m.id}/report`, { reason: 'abuse', block: true });
  assert.equal(r.body.blocked, true);
  assert.deepEqual(await texts(tester, room), []);
});

test('word filter covers strong words, and can be switched off', async () => {
  assert.equal(maskWords('what the fuck, this is shitty'), 'what the f***, this is s*****');
  assert.equal(maskWords('Scunthorpe and cockpit and assess'), 'Scunthorpe and cockpit and assess');
  const tester = await newPerson('Tom', 'tester@example.com');
  const pal = await newPerson('Pam');
  const room = await roomWith(tester, pal);
  await say(pal, room, 'oh shit');
  assert.deepEqual(await texts(tester, room), ['oh s***']);
  assert.deepEqual(await texts(pal, room), ['oh shit']); // not a preview account: nothing changes
  assert.equal((await tester.post('/api/word-filter', { on: false })).body.word_filter, false);
  assert.deepEqual(await texts(tester, room), ['oh shit']);
});

test('AI permission is kept on the account and can be taken back', async () => {
  const tester = await newPerson('Tex', 'tester@example.com');
  const r = await tester.post('/api/ai-consent', { on: true });
  assert.equal(r.status, 200);
  assert.equal(r.body.ai_consent, true);
  assert.equal((await tester.get('/api/me')).body.user.ai_consent, true);
  assert.equal((await tester.post('/api/ai-consent', { on: false })).body.ai_consent, false);
});

test('the website is left as it was: nothing hidden, no word filter, no safety flags', async () => {
  const tester = await newPerson('Wes', 'tester@example.com');
  const pest = await newPerson('Pat');
  const room = await roomWith(tester, pest);
  await say(pest, room, 'what the fuck');
  await tester.post('/api/blocks', { user_id: pest.me.id });
  assert.deepEqual(await texts(tester, room), []);
  const web = (await tester.web.get(`/api/rooms/${room.id}`)).body.messages.filter((m) => m.kind === 'human').map((m) => m.text);
  assert.deepEqual(web, ['what the fuck']);
  assert.equal((await tester.web.get('/api/me')).body.user.safety, false);
  assert.equal((await tester.get('/api/me')).body.user.safety, true);
});

test('the app is told apart from a browser', () => {
  assert.equal(isApp({ headers: { 'x-2bot2-client': 'app' } }), true);
  assert.equal(isApp({ headers: { 'user-agent': '2Bot2/17 CFNetwork/1568.200.51 Darwin/24.1.0' } }), true);
  assert.equal(isApp({ headers: { 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1' } }), false);
  assert.equal(isApp({ headers: { 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36' } }), false);
});

test('with the default setting every app account has it, not only preview ones', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-safety-on-'));
  const app2 = createApp({ port: 0, dataDir: dir, mail: async () => {}, agentMinGapMs: 0, masterKey: crypto.randomBytes(32).toString('base64'), log: () => {} });
  const at = `http://127.0.0.1:${await app2.listen()}`;
  try {
    const p = person(() => at);
    assert.equal((await p.post('/api/signup', { email: 'anyone@example.com', name: 'Any', password: 'correct horse' })).status, 200);
    assert.equal((await p.get('/api/me')).body.user.safety, true);
    assert.equal((await p.web.get('/api/me')).body.user.safety, false);
  } finally { await app2.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
