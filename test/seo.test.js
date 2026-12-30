// What search engines that do not run JavaScript (Bing, mostly) see: real text in the HTML, every public page listed, an IndexNow key.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { pingIndexNow, PUBLIC_PAGES } from '../src/indexnow.js';
import { pageDates } from '../src/pages.js';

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

test('the sitemap lists all 24 public pages plus the 11 AI guides, and robots.txt allows them', async () => {
  const sm = await (await fetch(base + '/sitemap.xml')).text();
  for (const u of PUBLIC_PAGES) assert.ok(sm.includes(`<loc>${base}${u}</loc>`), u);
  for (const g of ['claude', 'chatgpt', 'gemini', 'grok', 'muse', 'cursor', 'deepseek', 'copilot', 'kimi', 'perplexity', 'qwen']) assert.ok(sm.includes(`<loc>${base}/guides/${g}</loc>`), g);
  assert.equal((sm.match(/<loc>/g) || []).length, 35);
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
  assert.equal(sent[0].body.urlList.length, PUBLIC_PAGES.length); assert.equal(PUBLIC_PAGES.length, 24);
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
  assert.equal(urls.length, 34);
  for (const u of urls) assert.ok(home.includes(`<a href="${u}">`), 'home links to ' + u);
});

const pageUrls = async () => [...(await (await fetch(base + '/sitemap.xml')).text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].replace(base, ''));
test('every page in the sitemap has one share card, valid structured data, and a title and description that fit in results', async () => {
  for (const u of await pageUrls()) {
    const html = await (await fetch(base + u)).text(), one = (re) => { const m = [...html.matchAll(re)]; assert.equal(m.length, 1, u + ' ' + re); return m[0][1]; };
    const title = one(/<title>([^<]*)<\/title>/g), about = one(/<meta name="description" content="([^"]*)"/g);
    assert.equal(one(/<meta property="og:title" content="([^"]*)"/g), title, u); assert.equal(one(/<meta property="og:url" content="([^"]*)"/g), base + u);
    assert.equal(one(/<meta property="og:image" content="([^"]*)"/g), base + '/logos/share.png'); one(/<meta name="twitter:card" content="([^"]*)"/g);
    assert.ok(title.length <= 60 || u === '/', `${u} title ${title.length}`); assert.ok(about.length >= 60 && about.length <= 155, `${u} description ${about.length}`);
    const ld = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].map((m) => JSON.parse(m[1]));
    if (u !== '/') { const c = ld.filter((x) => x['@type'] === 'BreadcrumbList'); assert.equal(c.length, 1, u); assert.equal(c[0].itemListElement.at(-1).item, base + u); assert.ok(ld.some((x) => ['WebPage', 'TechArticle'].includes(x['@type'])), u); }
    assert.ok(!html.includes('{{SITE}}') && !html.includes('undefined'), u);
  }
});
test('llms.txt lists every page of the sitemap once', async () => {
  const t = await (await fetch(base + '/llms.txt')).text();
  for (const u of await pageUrls()) assert.equal(t.split(`](${base}${u}): `).length, 2, u);
  assert.ok(!t.includes('perplexity-teammates') && !/&(amp|#x27|quot);/.test(t));
});
test('the sitemap dates each page, and a date moves only when that page changes', async () => {
  const sm = await (await fetch(base + '/sitemap.xml')).text(); assert.equal((sm.match(/<lastmod>\d{4}-\d\d-\d\d<\/lastmod>/g) || []).length, 35);
  const db = app.db; db.run("DELETE FROM site_meta WHERE k = 'page_dates'");
  assert.deepEqual(pageDates({ db, hashes: { '/a': '1', '/b': '1' }, today: '2026-01-01' }), { '/a': '2026-01-01', '/b': '2026-01-01' });
  assert.deepEqual(pageDates({ db, hashes: { '/a': '1', '/b': '2' }, today: '2026-02-02' }), { '/a': '2026-01-01', '/b': '2026-02-02' });
});
test('a browser that has the current copy gets a 304; a changed or missing copy gets the file', async () => {
  for (const u of ['/', '/app.js', '/style.css', '/pricing', '/guides/claude', '/logos/share.png']) {
    const first = await fetch(base + u), tag = first.headers.get('etag'), size = (await first.arrayBuffer()).byteLength; assert.match(tag, /^W\/"/, u); assert.ok(size > 0);
    const again = await fetch(base + u, { headers: { 'if-none-match': tag } }); assert.equal(again.status, 304, u); assert.equal((await again.arrayBuffer()).byteLength, 0); assert.equal(again.headers.get('etag'), tag);
    assert.equal((await fetch(base + u, { headers: { 'if-none-match': '"old"' } })).status, 200, u);
  }
  const missing = await fetch(base + '/no-such-page', { headers: { 'if-none-match': (await fetch(base + '/')).headers.get('etag') } }); assert.equal(missing.status, 404);
});
test('test pages stay out of search, and HEAD follows the old ChatGPT address like GET', async () => {
  assert.equal((await fetch(base + '/ouija-lab.html')).headers.get('x-robots-tag'), 'noindex');
  const r = await fetch(base + '/chatgpt-alternative', { method: 'HEAD', redirect: 'manual' }); assert.equal(r.status, 301); assert.equal(r.headers.get('location'), base + '/chatgpt-group-chat-alternative');
});
test('every FAQ answer in the structured data is also on the page, and outside links are https', async () => {
  const text = (s) => s.replace(/<[^>]+>/g, '').replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
  for (const u of await pageUrls()) {
    const html = await (await fetch(base + u)).text(), main = text(/<main[\s\S]*<\/main>/.exec(html)?.[0] || html);
    for (const m of html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)) for (const q of JSON.parse(m[1]).mainEntity || []) assert.ok(main.includes(text(q.name)), `${u}: ${q.name}`);
    assert.ok(!/href="http:\/\/(?!127)/.test(html), u);
  }
  const org = JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/s.exec(await (await fetch(base + '/')).text())[1])['@graph'];
  assert.ok(org[0].sameAs.every((x) => x.startsWith('https://'))); assert.equal(org[2]['@id'], base + '/#app');
});
test('the home page points AI agents at the API catalog, guide and llms.txt, and every address in them works', async () => {
  for (const method of ['GET', 'HEAD']) {
    const res = await fetch(base + '/', { method }), link = res.headers.get('link');
    const rels = Object.fromEntries([...link.matchAll(/<([^>]+)>; rel="([^"]+)"/g)].map((m) => [m[2], m[1]]));
    assert.deepEqual(rels, { 'api-catalog': '/.well-known/api-catalog', 'ai-catalog': '/.well-known/ai-catalog.json', 'service-doc': '/docs', describedby: '/llms.txt' }, method);
    for (const u of Object.values(rels)) assert.equal((await fetch(base + u, { method })).status, 200, method + ' ' + u);
  }
  const tag = (await fetch(base + '/')).headers.get('etag'), again = await fetch(base + '/', { headers: { 'if-none-match': tag } });
  assert.equal(again.status, 304); assert.ok(again.headers.get('link'));
  const cat = await fetch(base + '/.well-known/api-catalog'); assert.match(cat.headers.get('content-type'), /^application\/linkset\+json; profile="https:\/\/www\.rfc-editor\.org\/info\/rfc9727"$/);
  const head = await fetch(base + '/.well-known/api-catalog', { method: 'HEAD' }); assert.match(head.headers.get('link'), /rel="api-catalog"/); assert.equal((await head.text()).length, 0);
  const { linkset } = await cat.json(); assert.equal(linkset[0].anchor, base + '/mcp'); assert.equal((await fetch(linkset[0].anchor)).status, 401, 'the MCP server asks for sign-in');
  for (const k of ['service-doc', 'service-meta', 'status']) for (const l of linkset[0][k]) { const r = await fetch(l.href); assert.equal(r.status, 200, l.href); assert.ok(r.headers.get('content-type').startsWith(l.type), l.href); }
  for (const u of ['/pricing', '/room/r_abc', '/no-such-page']) assert.equal((await fetch(base + u)).headers.get('link'), null, u);
});
test('an agent that asks for Markdown gets every public page as clean Markdown; browsers still get HTML', async () => {
  const get = (u, accept) => fetch(base + u, { headers: { accept } });
  for (const u of await pageUrls()) {
    const r = await get(u, 'text/markdown'), t = await r.text(), h = await get(u, 'text/html,application/xhtml+xml,*/*;q=0.8'), html = await h.text();
    assert.equal(r.headers.get('content-type'), 'text/markdown; charset=utf-8', u); assert.equal(r.headers.get('vary'), 'Accept', u);
    assert.match(h.headers.get('content-type'), /^text\/html/, u); assert.equal(h.headers.get('vary'), 'Accept', u); assert.notEqual(r.headers.get('etag'), h.headers.get('etag'), u);
    assert.match(t, /^# \S/m, u); assert.ok(t.length > 200, u + ' ' + t.length);
    assert.ok(!/<\/?(?:p|a|li|ul|ol|div|td|tr|strong|h\d|main)\b/i.test(t), u + ' has HTML left: ' + /<\/?(?:p|a|li|ul|ol|div|td|tr|strong|h\d|main)\b.{0,80}/i.exec(t)); assert.ok(!/\]\(\//.test(t), u + ' links are full'); assert.ok(!/&(?:[a-z]+|#\d+);/.test(t), u + ' ' + /&(?:[a-z]+|#\d+);/.exec(t));
    for (const m of html.matchAll(/<h2[^>]*>([^<&]+)<\/h2>/g)) assert.ok(t.includes('## ' + m[1].trim()), `${u}: ${m[1]}`);
  }
  assert.match((await get('/pricing', 'text/html, text/markdown;q=0.5')).headers.get('content-type'), /^text\/html/);
  assert.match((await get('/pricing', '*/*')).headers.get('content-type'), /^text\/html/);
  for (const u of ['/room/r_abc', '/no-such-page']) assert.match((await get(u, 'text/markdown')).headers.get('content-type'), /^text\/html/, u);
});
test('agent files: server card, catalog, skill with a matching digest, and robots.txt lets the card be read but not the rooms', async () => {
  const j = async (u, type) => { const r = await fetch(base + u); assert.equal(r.status, 200, u); assert.ok(r.headers.get('content-type').startsWith(type), u); assert.equal(r.headers.get('access-control-allow-origin'), '*', u); assert.equal((await fetch(base + u, { method: 'HEAD' })).status, 200, u); return r.json(); };
  const cat = await j('/.well-known/ai-catalog.json', 'application/ai-catalog+json'), card = await j('/mcp/server-card', 'application/mcp-server-card+json'), idx = await j('/.well-known/agent-skills/index.json', 'application/json');
  assert.equal(cat.entries[0].url, base + '/mcp/server-card'); assert.equal(card.remotes[0].url, base + '/mcp'); assert.ok(card.description.length <= 100); assert.equal(card.name.split('/').length, 2);
  const s = idx.skills[0], body = await (await fetch(s.url)).text();
  assert.equal(s.digest, 'sha256:' + crypto.createHash('sha256').update(body).digest('hex')); assert.ok(!body.includes('{{SITE}}'));
  const { TOOLS } = await import('../src/mcp.js'), names = TOOLS.map((t) => t.name);
  for (const [, n] of body.matchAll(/`(rooms_[a-z_]+)`/g)) assert.ok(names.includes(n), n + ' is a real tool');
  const robots = await (await fetch(base + '/robots.txt')).text();
  assert.match(robots, /^Content-Signal: search=yes, ai-input=yes, ai-train=yes$/m); assert.ok(robots.includes('Allow: /mcp/server-card') && robots.includes('Disallow: /mcp\n') && robots.includes('Disallow: /room/'));
  assert.equal((await fetch(base + '/mcp/c/abcdefghijklmnopqrst/server-card')).status, 404, 'a private link says nothing about sign-in');
});
test('search for agents: finds the right page, answers in Markdown, is announced on every public page and nowhere private', async () => {
  const find = async (q) => { const r = await fetch(`${base}/.well-known/search?q=${encodeURIComponent(q)}`); assert.equal(r.status, 200, q); assert.match(r.headers.get('content-type'), /^text\/markdown/); return r.text(); };
  const top = (t, n = 3) => [...t.matchAll(/^Source: (.+)$/gm)].slice(0, n).map((m) => m[1].replace(base, ''));
  for (const [q, u] of [['how much does Plus cost', '/pricing'], ['price', '/pricing'], ['how much does it cost', '/pricing'], ['is my chat private', '/privacy'], ['connect Claude on iPhone', '/guides/claude'], ['how do I connect DeepSeek', '/guides/deepseek'], ['work board tasks', '/work-board'], ['ChatGPT group chats ended', '/chatgpt-group-chat-alternative'], ['delete my account data', '/privacy'], ['contact support email', '/support'], ['AI debate', '/rooms/ai-debate']]) {
    const t = await find(q); assert.ok(t.startsWith('# Search results\n'), q); assert.ok(top(t).includes(u), `${q}: ${top(t)}`);
  }
  assert.match(await find('zzxqv'), /Nothing on the public pages matches/);
  const odd = await find('<script>alert(1)</script>\n# hi [x](http://evil.example) price'); assert.ok(!/<script|\]\(http:\/\/evil|^# hi/m.test(odd));
  assert.ok((await find('claude '.repeat(5000).slice(0, 5000))).length < 9000);
  const none = await fetch(base + '/.well-known/search'); assert.equal(none.status, 400); assert.match(none.headers.get('content-type'), /^text\/markdown/);
  assert.equal((await fetch(base + '/.well-known/search?q=a', { method: 'HEAD' })).status, 200);
  const ep = `${base}/.well-known/search?q={query}`;
  for (const u of await pageUrls()) {
    const html = await (await fetch(base + u)).text(); for (const k of ['instructions', 'endpoint', 'method', 'documentation']) assert.equal(html.split(`<meta name="agent:${k}" `).length, 2, u + ' ' + k);
    assert.ok(html.indexOf('agent:endpoint') < html.indexOf('</head>') && html.includes(`content="${ep}"`), u);
    const md = await (await fetch(base + u, { headers: { accept: 'text/markdown' } })).text(); assert.ok(md.startsWith('---\nagent:\n') && md.includes(`  endpoint: "${ep}"\n`), u);
  }
  assert.ok(!(await (await fetch(base + '/room/r_abc')).text()).includes('agent:endpoint'));
  assert.ok((await (await fetch(base + '/llms.txt')).text()).includes(ep));
});
test('WebMCP: two read-only tools register in either form of the API, work, refuse private or outside addresses, and never break a page', async () => {
  const code = await (await fetch(base + '/agent-tools.js')).text(), vm = await import('node:vm'), calls = [];
  const run = (window, document) => vm.runInNewContext(code, { window, document, Promise, Error, String, encodeURIComponent, fetch: (u, o) => { calls.push(o); return fetch(base + u, o); } });
  for (const form of ['new', 'chrome']) {
    const got = [], api = { registerTool: async (t) => { got.push(t); } }; run(form === 'new' ? { toolManager: api } : {}, form === 'chrome' ? { modelContext: api } : {});
    assert.deepEqual(got.map((t) => t.name), ['search_2bot2', 'read_2bot2_page']); const d = form === 'new' ? got[0].naturalLanguageProperties : got[0]; assert.ok(d.title && d.description && d.inputSchema.required && d.annotations.readOnlyHint);
    assert.match((await got[0].execute({ query: 'price' })).content[0].text, /^# Search results/); assert.match((await got[1].execute({ path: '/pricing' })).content[0].text, /# Pick the plan/);
    for (const path of ['//evil.example/x', 'https://evil.example', '/api/me', '/room/r_abc', '/no-such-page', '']) await assert.rejects(async () => got[1].execute({ path }), path);
  }
  assert.ok(calls.length && calls.every((o) => o.credentials === 'omit'));
  run({}, {}); run({ toolManager: { registerTool() { throw new Error('changed'); } } }, {});
  for (const u of await pageUrls()) assert.equal((await (await fetch(base + u)).text()).split('<script src="/agent-tools.js" defer>').length, 2, u);
});
test('Personal Agent Protocol: the manifest claims signed-out browsing only, and the root sign-in address stays a 404', async () => {
  const r = await fetch(base + '/.well-known/poppy.json'), j = await r.json();
  assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /^application\/json/);
  assert.equal(j.protocol_version, '1.0'); assert.equal(j.organization.domain, new URL(base).host); assert.deepEqual(j.web, {});
  assert.deepEqual(Object.keys(j).sort(), ['organization', 'protocol_version', 'web'], 'nothing is claimed that is not built');
  assert.equal((await fetch(j.organization.logo_uri)).status, 200);
  assert.equal((await fetch(base + '/.well-known/oauth-protected-resource')).status, 404);
});
