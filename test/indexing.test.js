// What Google needs from the public pages: one address each, links to all of them, honest dates, and no two pages saying the same thing.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { FOOTER, pageDates, pageHashes, rightAddress } from '../src/pages.js';

const PUBLIC = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'public');
let app, base, dataDir, urls, pages;
before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-idx-'));
  app = createApp({ port: 0, dataDir, mail: async () => {}, masterKey: crypto.randomBytes(32).toString('base64') });
  base = `http://127.0.0.1:${await app.listen()}`; app.cfg.publicUrl = base;
  urls = [...(await (await fetch(base + '/sitemap.xml')).text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].replace(base, '') || '/');
  pages = Object.fromEntries(await Promise.all(urls.map(async (u) => { const r = await fetch(base + u, { redirect: 'manual' }); return [u, { status: r.status, html: await r.text() }]; })));
});
after(async () => { await app.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });
const mainOf = (html) => (/<main\b[^>]*>([\s\S]*?)<\/main>/.exec(html) || [, html])[1].replace(/<nav class="rel"[\s\S]*?<\/nav>/g, ' ').replace(/<[^>]+>/g, ' ');
// fetch() tidies addresses and sets Host itself, so ask for the raw one.
const raw = (p, host) => new Promise((ok, no) => { const u = new URL(base); http.get({ host: u.hostname, port: u.port, path: p, headers: host ? { host } : {} }, (r) => { r.resume(); ok(r); }).on('error', no); });

test('every page in the sitemap answers 200, names itself as the one address, and may be indexed', () => {
  for (const u of urls) { assert.equal(pages[u].status, 200, u); assert.ok(pages[u].html.includes(`<link rel="canonical" href="${base}${u}">`), u); assert.ok(!/noindex/.test(pages[u].html), u); }
  assert.equal(new Set(urls.map((u) => /<title>([^<]*)/.exec(pages[u].html)[1])).size, urls.length, 'titles are all different');
  assert.equal(new Set(urls.map((u) => /name="description" content="([^"]*)/.exec(pages[u].html)[1])).size, urls.length, 'descriptions are all different');
});

test('the home page people see, not only the one in the HTML, links to every page in the sitemap', () => {
  const js = fs.readFileSync(path.join(PUBLIC, 'app.js'), 'utf8'), a = js.indexOf('function renderLanding()'), land = js.slice(a, js.indexOf('\n}\n', a));
  const tiles = [...(/class: 'hp-tl' \}, (\[\[[\s\S]*?\]\])/.exec(land)?.[1] || '').matchAll(/\['([a-z]+)',/g)].map((m) => '/guides/' + m[1]);
  for (const u of urls.filter((x) => x !== '/')) assert.ok(land.includes(`'${u}'`) || tiles.includes(u), 'the drawn home page links to ' + u);
});

test('every page is linked from at least two others, no page links to a missing or moved address, and the shared foot covers all but the guides', () => {
  const into = Object.fromEntries(urls.map((u) => [u, new Set()]));
  for (const u of urls) for (const [, to] of pages[u].html.matchAll(/href="(\/[^"#?]*)/g)) {
    if (/\.(css|svg|png|ico|js|xml|txt|json|webp|md)$/.test(to) || to.startsWith('/.well-known/')) continue;
    assert.ok(into[to], `${u} links to ${to}, which is not a page in the sitemap`); if (to !== u) into[to].add(u);
  }
  for (const u of urls) assert.ok(into[u].size >= 2, `${u} is linked from ${into[u].size}`);
  const foot = FOOTER.flatMap(([, l]) => l.map(([u]) => u)); for (const u of urls.filter((x) => !x.startsWith('/guides/'))) assert.ok(foot.includes(u), u);
});

test('no two pages say the same thing, and none is thin', () => {
  const words = Object.fromEntries(urls.filter((u) => u !== '/').map((u) => [u, mainOf(pages[u].html).toLowerCase().match(/[a-z0-9']+/g)]));
  const sets = Object.fromEntries(Object.entries(words).map(([u, w]) => [u, new Set(w.slice(4).map((_, i) => w.slice(i, i + 5).join(' ')))]));
  const list = Object.keys(sets);
  for (const u of list) assert.ok(words[u].length >= (u === '/support' ? 150 : 350), `${u} has only ${words[u].length} words`);
  for (const a of list) for (const b of list) if (a < b) {
    let same = 0; for (const x of sets[a]) if (sets[b].has(x)) same++;
    const share = same / Math.min(sets[a].size, sets[b].size), most = a.startsWith('/guides/') && b.startsWith('/guides/') ? 0.5 : 0.2;
    assert.ok(share < most, `${a} and ${b} share ${Math.round(share * 100)}% of their text`);
  }
});

test('other spellings of a page address go straight to the page in one step; missing and private pages do not', async () => {
  for (const [from, to] of [['/pricing/', '/pricing'], ['/Pricing', '/pricing'], ['/pricing.html', '/pricing'], ['/index.html', '/'], ['//pricing', '/pricing'], ['/guides', '/docs'], ['/guides/', '/docs'], ['/guides/Claude/', '/guides/claude'],
    ['/rooms', '/ai-chat-room'], ['/chatgpt-alternative', '/chatgpt-group-chat-alternative'], ['/ChatGPT-Alternative/?a=1', '/chatgpt-group-chat-alternative?a=1']]) {
    const r = await raw(from); assert.equal(r.statusCode, 301, from); assert.equal(r.headers.location, base + to, from); assert.ok([200].includes((await raw(to)).statusCode), to);
  }
  for (const u of ['/no-such-page', '/2bot2-vs-genie', '//evil.example/x', '/room/r_abc/extra']) { const r = await raw(u); assert.equal(r.statusCode, 404, u); assert.equal(r.headers.location, undefined, u); }
  for (const u of ['/no-such-page', '/reset', '/room/r_abc']) assert.ok(!(await (await fetch(base + u)).text()).includes('rel="canonical"'), u + ' does not claim to be the home page');
  assert.equal(rightAddress('/pricing', ['/pricing']), null, 'the right address stays where it is');
});

test('www goes to the plain address in one step, on public pages only', async () => {
  const www = 'www.' + new URL(base).host;
  let r = await raw('/docs/?x=1', www); assert.equal(r.statusCode, 301); assert.equal(r.headers.location, base + '/docs?x=1');
  r = await raw('/', www); assert.equal(r.statusCode, 301); assert.equal(r.headers.location, base + '/');
  assert.equal((await raw('/healthz', www)).statusCode, 200, 'the health check is left alone');
  assert.notEqual((await raw('/mcp', www)).statusCode, 301, 'assistants already connected through www keep working');
  assert.equal((await raw('/', 'elsewhere.example')).statusCode, 200);
});

test('a page keeps its date through a menu or picture-size change, and the move to the new kind of hash re-dates nothing that did not change', () => {
  const page = (main, foot) => `<title>T</title><main>${main}<nav class="rel"><a href="/${foot}">${foot}</a></nav></main><footer>${foot}</footer>`;
  const h = (x) => pageHashes(PUBLIC, { '/x': x })['/x'];
  assert.equal(h(page('<p>Same</p>', 'a')), h(page('<p class="b">Same</p>', 'other'))); assert.notEqual(h(page('Same', 'a')), h(page('Different', 'a')));
  const db = app.db; db.run("DELETE FROM site_meta WHERE k = 'page_dates'");
  db.run("INSERT INTO site_meta (k, v) VALUES ('page_dates', ?)", JSON.stringify({ '/a': { h: 'old', d: '2026-12-01' }, '/b': { h: 'old', d: '2026-12-01' } }));
  assert.deepEqual(pageDates({ db, hashes: { '/a': 'c1:1', '/b': 'c1:2' }, baseline: { '/a': 'c1:1', '/b': 'c1:9' }, today: '2027-01-02' }), { '/a': '2026-12-01', '/b': '2027-01-02' });
  assert.deepEqual(pageDates({ db, hashes: { '/a': 'c1:3', '/b': 'c1:2' }, baseline: { '/a': 'c1:3' }, today: '2027-01-05' }), { '/a': '2027-01-05', '/b': '2027-01-02' }, 'the baseline is used once only');
});

test('every picture on a public page exists, has its size set, and says what it shows', async () => {
  for (const u of urls) for (const [tag] of pages[u].html.matchAll(/<img\b[^>]*>/g)) {
    const src = /src="([^"]+)"/.exec(tag)[1]; assert.ok((/alt="([^"]*)"/.exec(tag)?.[1] || '').length > 20 || /alt=""/.test(tag), `${u} ${src}`);
    assert.equal((await fetch(base + src)).status, 200, src); if (src.startsWith('/page-img/')) assert.match(tag, /width="\d+" height="\d+"/, src);
  }
});
