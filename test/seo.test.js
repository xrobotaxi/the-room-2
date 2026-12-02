// What search engines that do not run JavaScript (Bing, mostly) see: real text in the HTML, every public page listed, an IndexNow key.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { pingIndexNow, PUBLIC_PAGES } from '../src/indexnow.js';

let app, base, dataDir;
before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-seo-'));
  app = createApp({ port: 0, dataDir, mail: async () => {}, masterKey: crypto.randomBytes(32).toString('base64') });
  base = `http://127.0.0.1:${await app.listen()}`;
  app.cfg.publicUrl = base;
});
after(async () => { await app.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

test('every public page has its H1 in the raw HTML, outside <noscript>, and none is noindex', async () => {
  for (const u of PUBLIC_PAGES) {
    const res = await fetch(base + u); const html = await res.text();
    const plain = html.replace(/<noscript>[\s\S]*?<\/noscript>/g, '');
    assert.match(plain, /<h1[^>]*>[^<]+<\/h1>/, u + ' has an H1 in the raw HTML');
    assert.ok(!/noindex/.test(html) && !res.headers.get('x-robots-tag'), u + ' is not noindex');
  }
  const home = await (await fetch(base + '/')).text();
  assert.match(home.replace(/<noscript>[\s\S]*?<\/noscript>/g, ''), /<h1>One group chat for you and all your AIs\.<\/h1>/);
  assert.match(home, /Ask all AIs the same question/);
});

test('the sitemap lists all 19 public pages plus the 11 AI guides, and robots.txt allows them', async () => {
  const sm = await (await fetch(base + '/sitemap.xml')).text();
  for (const u of PUBLIC_PAGES) assert.ok(sm.includes(`<loc>${base}${u}</loc>`), u);
  for (const g of ['claude', 'chatgpt', 'gemini', 'grok', 'muse', 'cursor', 'deepseek', 'copilot', 'kimi', 'perplexity', 'qwen']) assert.ok(sm.includes(`<loc>${base}/guides/${g}</loc>`), g);
  assert.equal((sm.match(/<loc>/g) || []).length, 30);
  const robots = await (await fetch(base + '/robots.txt')).text();
  assert.match(robots, /Allow: \//);
  for (const u of PUBLIC_PAGES.slice(1)) assert.ok(!robots.includes('Disallow: ' + u), u);
});

test('the IndexNow key file loads, and Bing is pinged only when the pages change', async () => {
  const key = app.cfg.indexNowKey;
  assert.match(key, /^[a-f0-9]{32}$/);
  const res = await fetch(`${base}/${key}.txt`);
  assert.equal(res.status, 200); assert.equal(await res.text(), key);
  const sent = [];
  const fake = async (url, init) => { sent.push({ url, body: JSON.parse(init.body) }); return { status: 202 }; };
  const quiet = { log() {}, error() {} };
  const dir = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'public');
  const args = { publicUrl: 'https://2bot2.com', key, db: app.db, publicDir: dir, fetchImpl: fake, log: quiet };
  assert.match(await pingIndexNow({ ...args, publicUrl: base }), /skipped/, 'not on a plain http address');
  assert.equal(await pingIndexNow(args), 'sent 202');
  assert.equal(sent[0].url, 'https://api.indexnow.org/IndexNow');
  assert.equal(sent[0].body.host, '2bot2.com'); assert.equal(sent[0].body.keyLocation, `https://2bot2.com/${key}.txt`);
  assert.equal(sent[0].body.urlList.length, 19);
  assert.match(await pingIndexNow(args), /unchanged/, 'no second ping when nothing changed');
  assert.equal(sent.length, 1);
  // The per-AI guides are sent too, and after that only a page that actually changed is sent again.
  const guides = { '/guides/claude': '<html>one</html>', '/guides/chatgpt': '<html>two</html>' };
  assert.equal(await pingIndexNow({ ...args, extra: guides }), 'sent 202');
  assert.deepEqual(sent[1].body.urlList, ['https://2bot2.com/guides/claude', 'https://2bot2.com/guides/chatgpt'], 'only the new pages');
  assert.equal(await pingIndexNow({ ...args, extra: { ...guides, '/guides/claude': '<html>changed</html>' } }), 'sent 202');
  assert.deepEqual(sent[2].body.urlList, ['https://2bot2.com/guides/claude'], 'only the changed page');
  // A refused ping stores nothing, so the same pages are offered again next time.
  const refuse = async () => ({ status: 403 });
  assert.equal(await pingIndexNow({ ...args, extra: { ...guides, '/guides/chatgpt': '<html>new</html>' }, fetchImpl: refuse }), 'failed 403');
  assert.equal(await pingIndexNow({ ...args, extra: { ...guides, '/guides/chatgpt': '<html>new</html>' } }), 'sent 202');
  assert.deepEqual(sent[3].body.urlList.sort(), ['https://2bot2.com/guides/chatgpt', 'https://2bot2.com/guides/claude']);
});

test('HEAD answers like GET on public pages and crawler files, with no body and no noindex; private and unknown addresses are unchanged', async () => {
  for (const u of [...PUBLIC_PAGES, '/guides/claude', '/guides/qwen', '/robots.txt', '/sitemap.xml', '/llms.txt', `/${app.cfg.indexNowKey}.txt`]) {
    const head = await fetch(base + u, { method: 'HEAD' }), get = await fetch(base + u);
    assert.equal(head.status, 200, 'HEAD ' + u); assert.equal(get.status, 200, 'GET ' + u);
    assert.equal(head.headers.get('x-robots-tag'), null, u + ' has no noindex');
    assert.equal(head.headers.get('content-type'), get.headers.get('content-type'), u);
    assert.equal((await head.text()).length, 0, u + ' sends no body');
  }
  for (const u of ['/room/r_abc', '/join/abc', '/reset', '/no-such-page', '/guides/nope']) {
    const head = await fetch(base + u, { method: 'HEAD' });
    assert.equal(head.status, 405, 'HEAD ' + u + ' stays refused'); assert.equal(head.headers.get('x-robots-tag'), 'noindex', u);
  }
  assert.equal((await fetch(base + '/room/r_abc')).headers.get('x-robots-tag'), 'noindex', 'a private page is still kept out of search on GET');
  assert.equal((await fetch(base + '/no-such-page')).status, 404);
  assert.equal((await fetch(base + '/pricing', { method: 'POST' })).status, 405, 'other methods are still refused');
});

test('the home page HTML links to every page in the sitemap with a plain link', async () => {
  const home = await (await fetch(base + '/')).text();
  const sm = await (await fetch(base + '/sitemap.xml')).text();
  const urls = [...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].replace(base, '')).filter((u) => u !== '/');
  assert.equal(urls.length, 29);
  for (const u of urls) assert.ok(home.includes(`<a href="${u}">`), 'home links to ' + u);
});
