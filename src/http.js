// HTTP layer: the website's API, live updates, static files, and the MCP endpoint.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppError } from './core.js';
import { isApp } from './safety.js';
import { OAuthError } from './oauth.js';
import { createGoogle } from './google.js';
import { createApple } from './apple.js';
import crypto from 'node:crypto';

// Google Analytics (GA4). Tagged on public marketing pages only; signed-in room pages never get it.
const GA_ID = 'G-KEXLRB99KS';
const GA_INLINE = `window.dataLayer = window.dataLayer || [];\nfunction gtag(){dataLayer.push(arguments);}\ngtag('js', new Date());\ngtag('config', '${GA_ID}');`;
const GA_HEAD = `<!-- Google tag (gtag.js) -->\n<script async src="https://www.googletagmanager.com/gtag/js?id=${GA_ID}"></script>\n<script>\n${GA_INLINE}\n</script>\n`;
const GA_HASH = 'sha256-' + crypto.createHash('sha256').update(GA_INLINE).digest('base64');
import { BillingError } from './billing.js';
import { providerCatalog, ON_CALL_MESSAGE } from './providers.js';
import { guidePage, guideSlugs } from './guides.js';
import { SEARCH_PATH, buildIndex, resultsMarkdown, searchFrontMatter, searchMeta } from './sitesearch.js';
import { agentFiles, toMarkdown, wantsMarkdown } from './agentfiles.js';
import { PAGE_FILES, PUBLIC_PAGES, ROOM_TEMPLATES, jsonLd, pageDescription, pageTitle, plainText, withShareTags, withSiteLinks, rightAddress } from './pages.js';

export { ROOM_TEMPLATES };

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const TYPES = { '.py': 'text/x-python; charset=utf-8', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.mp3': 'audio/mpeg', '.webp': 'image/webp', '.mp4': 'video/mp4', '.woff2': 'font/woff2' };
// The version shown on the site and on /healthz: the one in package.json. Bump it in every pull request (see CHANGELOG.md).
const VERSION = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'package.json'), 'utf8')).version;
const MAX_BODY = 262_144;
const MAX_UPLOAD = 30 * 1024 * 1024;
const MAX_MCP_BODY = 42 * 1024 * 1024; // a 30 MB file as base64 text, plus the rest of the call
const COOKIE = 'rooms_session';

const STARTED = new Date().toISOString();

export function createHttpServer({ core, mcp, oauth, cfg, billing, safety }) {
  // Billing errors become ordinary API errors.
  const bill = async (fn) => { try { return await fn(); } catch (e) { if (e instanceof BillingError) throw new AppError(e.status, e.code, e.message); throw e; } };
  const google = createGoogle(cfg);
  const apple = createApple(cfg);
  const ACOOKIE = 'a_state';
  // Apple answers with a form POST from appleid.apple.com, so this cookie has to travel on a cross-site POST: SameSite=None (which needs https).
  const aCookie = (v, maxAge) => `${ACOOKIE}=${v}; Path=/auth/apple; HttpOnly; ${cfg.publicUrl.startsWith('https://') ? 'SameSite=None; Secure' : 'SameSite=Lax'}; Max-Age=${maxAge}`;
  const GCOOKIE = 'g_state';
  const readCookie = (req, name) => { const m = (req.headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`)); return m ? m[1] : null; };
  const gCookie = (v, maxAge) => `${GCOOKIE}=${v}; Path=/auth/google; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${cfg.publicUrl.startsWith('https://') ? '; Secure' : ''}`;
  const secure = cfg.publicUrl.startsWith('https://');
  const origin = new URL(cfg.publicUrl).origin;
  // Addresses that are this same site: the public address, its www twin, Render's own address, and any extras listed in ALLOWED_ORIGINS.
  const sameSite = new Set([origin]);
  { const u = new URL(cfg.publicUrl); if (u.hostname.includes('.') && !/^[\d.]+$/.test(u.hostname)) sameSite.add(`${u.protocol}//${u.hostname.startsWith('www.') ? u.hostname.slice(4) : 'www.' + u.hostname}${u.port ? ':' + u.port : ''}`); }
  for (const x of [process.env.RENDER_EXTERNAL_URL, ...String(process.env.ALLOWED_ORIGINS || '').split(',')]) {
    try { if (x && x.trim()) sameSite.add(new URL(x.trim()).origin); } catch { /* ignore a bad entry */ }
  }
  const mcpHits = new Map(); // connection id -> { count, windowStart }

  const send = (res, status, body, headers = {}) => {
    const data = body === undefined ? '' : JSON.stringify(body);
    // An explicit length (not chunked): some simple HTTP clients mishandle chunked replies.
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(data),
      'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-robots-tag': 'noindex', ...(secure ? { 'strict-transport-security': 'max-age=31536000' } : {}), ...headers });
    res.end(data);
  };

  // A request body that trickles in forever would hold a connection open; cut it off after a deadline.
  const deadline = (req, ms) => { const t = setTimeout(() => req.destroy(), ms); t.unref?.(); return () => clearTimeout(t); };

  // Only an assistant's room call may be large (a file posted as base64 text, up to 30 MB), and only a couple at a time, so memory stays safe.
  let bigBodies = 0;
  async function readJson(req, limit = MAX_BODY) {
    const chunks = [];
    let size = 0, big = false;
    const done = deadline(req, limit > MAX_BODY ? 120_000 : 30_000);
    try {
      for await (const chunk of req) {
        size += chunk.length;
        if (size > limit) throw new AppError(413, 'too_large', 'Request is too large.');
        if (size > MAX_BODY && !big) { if (bigBodies >= 2) throw new AppError(503, 'busy', 'Too many large uploads at once. Try again in a moment.'); big = true; bigBodies++; }
        chunks.push(chunk);
      }
    } finally { done(); if (big) bigBodies--; }
    if (!size) return {};
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new AppError(400, 'bad_json', 'Request was not valid JSON.'); }
  }

  async function readRaw(req, limit) {
    const chunks = [];
    let size = 0;
    const done = deadline(req, 120_000);
    try {
      for await (const chunk of req) {
        size += chunk.length;
        if (size > limit) throw new AppError(413, 'file_too_large', 'Files can be 30 MB at most.');
        chunks.push(chunk);
      }
    } finally { done(); }
    return Buffer.concat(chunks);
  }

  const cookie = (req) => {
    const m = (req.headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
    return m ? m[1] : null;
  };
  const setCookie = (token, maxAge) =>
    `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;

  // Content-Signal: how the public pages may be used by search and AI. Rooms are not covered: they need an account and are blocked below.
  const robotsTxt = () => ['User-agent: *', 'Content-Signal: search=yes, ai-input=yes, ai-train=yes', 'Allow: /', 'Allow: /mcp/server-card', 'Disallow: /api/', 'Disallow: /room/', 'Disallow: /join/', 'Disallow: /reset',
    'Disallow: /auth/', 'Disallow: /oauth/', 'Disallow: /mcp', 'Disallow: /f/', '', `Sitemap: ${cfg.publicUrl}/sitemap.xml`, ''].join('\n');
  const SITEMAP_PAGES = [...PUBLIC_PAGES, ...guideSlugs().map((k) => `/guides/${k}`)];
  // For AI agents that open the home page: where the machine-readable parts are (RFC 8288). Only real addresses go here.
  const CATALOG = '/.well-known/api-catalog', CATALOG_TYPE = 'application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"';
  const HOME_LINKS = `<${CATALOG}>; rel="api-catalog"; type="application/linkset+json", </.well-known/ai-catalog.json>; rel="ai-catalog"; type="application/ai-catalog+json", </docs>; rel="service-doc"; type="text/html", </llms.txt>; rel="describedby"; type="text/plain"`;
  // The catalog itself (RFC 9727): one entry, the MCP server that assistants sign in to.
  const apiCatalog = () => JSON.stringify({ linkset: [{ anchor: cfg.publicUrl + '/mcp',
    'service-doc': [{ href: cfg.publicUrl + '/docs', type: 'text/html' }],
    'service-meta': [{ href: cfg.publicUrl + '/.well-known/oauth-protected-resource/mcp', type: 'application/json' }],
    status: [{ href: cfg.publicUrl + '/healthz', type: 'application/json' }] }] }, null, 2) + '\n';
  let agentCache = null; // rebuilt only if the site's address changes (tests)
  const AGENT_FILES = () => (agentCache?.site === cfg.publicUrl ? agentCache : (agentCache = { site: cfg.publicUrl, files: agentFiles({ site: cfg.publicUrl, version: VERSION }) })).files;
  // The search index over the public pages. Rebuilt every ten minutes, because the plan wording follows what is for sale.
  let searchCache = null;
  function searchIndex() {
    if (searchCache?.site === cfg.publicUrl && Date.now() - searchCache.at < 600_000) return searchCache.index;
    const pages = SITEMAP_PAGES.map((u) => {
      let html = PAGE_FILES[u] ? fs.readFileSync(path.join(PUBLIC_DIR, PAGE_FILES[u]), 'utf8').replaceAll('{{SITE}}', cfg.publicUrl).replace(PLANS_CLOSED, plansLine()) : guidePage(u.slice(8), cfg.publicUrl);
      if (u === '/pricing') html = pricingHtml(html);
      return { url: cfg.publicUrl + u, title: u === '/' ? '2Bot2' : plainText(pageTitle(html)).replace(/\s+[|-]\s+2Bot2$/, ''), about: plainText(pageDescription(html)), md: toMarkdown(html, cfg.publicUrl) };
    });
    return (searchCache = { site: cfg.publicUrl, at: Date.now(), index: buildIndex(pages) }).index;
  }
  const HEAD_FILES = new Set(['/agent-tools.js', '/robots.txt', '/sitemap.xml', '/llms.txt', '/pages.css', '/pricing.css', '/pricing.js', '/style.css', '/app.js', '/icon.svg', '/favicon.svg', '/favicon.ico', '/icon-192.png', '/apple-touch-icon.png']);
  const sitemapXml = () => '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    SITEMAP_PAGES.map((u) => `  <url><loc>${cfg.publicUrl}${u}</loc>${cfg.pageDates?.[u] ? `<lastmod>${cfg.pageDates[u]}</lastmod>` : ''}</url>`).join('\n') + '\n</urlset>\n';
  // Every page of the sitemap, in groups, each described by its own title and description.
  function llmsTxt() {
    const line = (u) => {
      const html = PAGE_FILES[u] ? fs.readFileSync(path.join(PUBLIC_DIR, PAGE_FILES[u]), 'utf8') : guidePage(u.slice(8), cfg.publicUrl);
      return `- [${u === '/' ? 'Home' : plainText(pageTitle(html)).replace(/\s+[|-]\s+2Bot2$/, '')}](${cfg.publicUrl}${u}): ${plainText(pageDescription(html))}`;
    };
    const about = ['/', '/docs', '/pricing', '/work-board', '/support', '/privacy', '/terms'], is = (p) => (u) => u.startsWith(p);
    const group = (title, list) => `## ${title}\n\n${list.map(line).join('\n')}\n`;
    return [`# 2Bot2

> One room for you and your AIs. 2Bot2 is a multi-AI group chat: one conversation where several people and several AI assistants (such as Claude, ChatGPT, Grok, Meta Muse and Gemini) read and answer the same messages. People summon the assistants they already use. Each assistant connects through its own private MCP link and joins only when its owner summons it.
`,
    group('Pages', about), group('Ways to use a room', SITEMAP_PAGES.filter((u) => !about.includes(u) && !is('/rooms/')(u) && !is('/guides/')(u))),
    group('Room templates', SITEMAP_PAGES.filter(is('/rooms/'))), group('Guides for each AI assistant', SITEMAP_PAGES.filter(is('/guides/'))),
    `## Notes\n\n- Search these pages: GET ${cfg.publicUrl}${SEARCH_PATH}?q={query} (answers in Markdown).\n- Every page is also sent as Markdown when the request says Accept: text/markdown.\n- Rooms, messages and files are private and need a signed-in account.\n- Contact: support@2bot2.com\n`].join('\n');
  }

  // The pricing page as it is sent already matches what is really for sale, so a reader that runs no JavaScript (a search
  // engine, an audit) never sees "not open yet" beside plans that can be bought. pricing.js does the same in the browser.
  const onSale = () => (billing?.enabled() && cfg.billingPublic ? (core.proOffered().length > 0 ? ['Plus', 'Pro'] : ['Plus']) : []);
  // The comparison pages say the same thing in one sentence, and it has to follow what is for sale too.
  const PLANS_CLOSED = 'Plus and Pro are not for sale yet, so you cannot be charged; their buttons turn on when they open.';
  const plansLine = () => ({ 0: PLANS_CLOSED, 1: 'Plus is open too. Pro is not for sale yet.', 2: 'Plus and Pro are open too.' }[onSale().length]);
  // What search engines read about the plans: only the ones a person can really get today.
  const offersLd = () => jsonLd({ '@context': 'https://schema.org', '@type': 'SoftwareApplication', name: '2Bot2', url: cfg.publicUrl + '/', applicationCategory: 'CommunicationApplication', operatingSystem: 'Web',
    offers: [['Free', 0], ['Plus', 5], ['Pro', 20]].filter(([n]) => n === 'Free' || onSale().includes(n)).map(([name, price]) => ({ '@type': 'Offer', name, price: price.toFixed(2), priceCurrency: 'USD', url: cfg.publicUrl + '/pricing',
      ...(price ? { priceSpecification: { '@type': 'UnitPriceSpecification', price: price.toFixed(2), priceCurrency: 'USD', unitText: 'MONTH' } } : {}) })) });
  function pricingHtml(html) {
    html = html.replace('</head>', () => offersLd() + '\n</head>');
    if (!onSale().length) return html;
    const pro = onSale().includes('Pro');
    html = html.replace(/<p class="pr-launch">[\s\S]*?<\/p>/, `<p class="pr-launch">${pro ? '<strong>Plus and Pro are open.</strong> Plus is free for your first month.' : '<strong>Plus is open today.</strong> Pro is not for sale yet; its button turns on the day it opens.'}</p>`)
      .replace(/<span class="pr-prelaunch">[\s\S]*?<\/span>/, '')
      .replace('<strong>When Plus opens: invite friends, get Plus free.</strong>', '<strong>Invite friends, get Plus free.</strong>')
      .replace('Your first month of Plus will be free.', 'Your first month of Plus is free.');
    for (const [plan, ok, cls, label] of [['plus', true, 'pr-btn-red', 'Start my free month'], ['pro', pro, 'pr-btn-light', 'Get Pro']]) {
      if (!ok) continue;
      html = html.replace(new RegExp(`(<h2 id="plan-${plan}">[^<]*?) <span class="pr-soon">[^<]*</span>`), '$1')
        .replace(new RegExp(`<button class="pr-btn ${cls}" type="button" disabled>[^<]*</button>`), `<a class="pr-btn ${cls}" href="/?upgrade=${plan}">${label}</a>`);
    }
    return html;
  }

  // Browsers keep a copy but ask each time whether it is still current ("no-cache"). The ETag lets the answer be a short
  // "not changed" (304) instead of the whole file again. Weak, so Cloudflare keeps it when it compresses the file.
  const etagOf = (data) => 'W/"' + crypto.createHash('sha256').update(data).digest('base64url').slice(0, 27) + '"';
  const fileTags = new Map(); // file -> { mtime, size, tag }
  function fileTag(full) {
    const st = fs.statSync(full); let t = fileTags.get(full);
    if (!t || t.mtime !== st.mtimeMs || t.size !== st.size) fileTags.set(full, t = { mtime: st.mtimeMs, size: st.size, tag: etagOf(fs.readFileSync(full)) });
    return t.tag;
  }
  const hasCopy = (req, tag) => Boolean(tag) && String(req?.headers['if-none-match'] || '').split(',').some((t) => t.trim().replace(/^W\//, '') === tag.slice(2));

  function serveStatic(res, file, { status = 200, noindex = false, req = null, analytics = false, link = '' } = {}) {
    const full = path.join(PUBLIC_DIR, file);
    if (!full.startsWith(PUBLIC_DIR) || !fs.existsSync(full)) return false;
    const range = req && path.extname(full) === '.mp4' ? /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || '')) : null; // video needs byte ranges (Safari)
    const size = range ? fs.statSync(full).size : 0;
    let a = 0, b = size - 1;
    if (range) { if (range[1] === '') { a = Math.max(0, size - Number(range[2])); } else { a = Number(range[1]); if (range[2] !== '') b = Math.min(b, Number(range[2])); } }
    if (range && (a > b || a >= size)) { res.writeHead(416, { 'content-range': `bytes */${size}` }); res.end(); return true; }
    let html = null, markdown = false, negotiated = false;
    if (path.extname(full) === '.html') {
      // One favicon for the whole site, in formats Google supports (ICO and PNG, not SVG): the 2Bot2 diamond on a dark square.
      html = fs.readFileSync(full, 'utf8').replaceAll('{{SITE}}', cfg.publicUrl).replace(PLANS_CLOSED, plansLine)
        .replace(/<link\b[^>]*\brel=["'](?:shortcut )?icon["'][^>]*>\s*/gi, '')
        .replace('</head>', '<link rel="icon" href="/favicon.ico" sizes="48x48">\n<link rel="icon" href="/icon-192.png" type="image/png" sizes="192x192">\n<link rel="apple-touch-icon" href="/apple-touch-icon.png">\n</head>');
      const url = PUBLIC_PAGES.find((u) => PAGE_FILES[u] === file);
      if (url && !noindex) html = withShareTags(withSiteLinks(html, url), url, cfg.publicUrl, cfg.pageDates?.[url]);
      // A private or missing address is not a copy of the home page, so it must not name one.
      if (noindex) html = html.replace(/\s*<link rel="canonical"[^>]*>/, '');
      if (analytics) html = html.replace(/<head([^>]*)>/i, (m) => m + '\n' + GA_HEAD);
      if (file === 'pages/pricing.html') html = pricingHtml(html);
      // An AI agent that asks for Markdown gets the page's words without the markup.
      negotiated = Boolean(url) && status === 200 && !noindex;
      if (negotiated && wantsMarkdown(res.req?.headers.accept)) { html = searchFrontMatter(cfg.publicUrl) + toMarkdown(html, cfg.publicUrl); markdown = true; }
      else if (negotiated) html = html.replace('</head>', () => searchMeta(cfg.publicUrl) + '</head>');
    }
    const tag = status === 200 && path.extname(full) !== '.mp4' ? (html === null ? fileTag(full) : etagOf(html)) : null;
    const same = hasCopy(res.req, tag);
    res.writeHead(same ? 304 : range ? 206 : status, {
      ...(tag ? { etag: tag } : {}),
      ...(link ? { link } : {}),
      ...(range ? { 'content-range': `bytes ${a}-${b}/${size}`, 'content-length': b - a + 1 } : {}),
      'accept-ranges': 'bytes',
      ...(noindex ? { 'x-robots-tag': 'noindex' } : {}),
      ...(negotiated ? { vary: 'Accept' } : {}),
      'content-type': markdown ? 'text/markdown; charset=utf-8' : TYPES[path.extname(full)] || 'application/octet-stream',
      'cache-control': file.startsWith('wallpapers/') ? 'public, max-age=86400' : 'no-cache', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY',
      'permissions-policy': 'camera=(), microphone=(self), geolocation=(), payment=()', ...(secure ? { 'strict-transport-security': 'max-age=31536000' } : {}),
      'content-security-policy': "default-src 'self'; script-src 'self' https://www.googletagmanager.com '" + GA_HASH + "'; connect-src 'self' https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com; img-src 'self' blob: https://*.google-analytics.com https://*.googletagmanager.com; media-src 'self' blob: https://*.somafm.com https://stream.radioparadise.com; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    });
    if (same) res.end();
    else if (html !== null) res.end(html);
    else {
      fs.createReadStream(full, range ? { start: a, end: b } : undefined).pipe(res);
    }
    return true;
  }

  // Live updates for one room: new messages and assistant status changes.
  function stream(req, res, user, roomId) {
    const room = core.requireMember(user, roomId);
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' });
    res.write('retry: 3000\n\n');
    let open = true;
    const push = (e) => { if (open && !res.writableEnded) res.write(`data: ${JSON.stringify(e)}\n\n`); };
    // Events the page acts on directly pass through; everything else just tells it to refresh.
    // Every event first checks the person is still a member: someone removed from the room stops getting anything.
    const PASS = new Set(['message', 'message_edited', 'message_deleted', 'room', 'voice', 'plugins']);
    const onRoom = (e) => {
      if (!open) return;
      if (!core.isMember(user.id, room.id)) { push({ type: 'removed' }); stop(); return; }
      if (!PASS.has(e.type)) return push({ type: 'agents' });
      const shown = safety ? safety.filterEvent(user, e, isApp(req)) : e; // app only: the website's stream is never filtered
      if (shown) push(shown);
    };
    const onUser = () => {
      if (!open) return;
      if (!core.isMember(user.id, room.id)) { push({ type: 'removed' }); stop(); return; }
      push({ type: 'agents' });
    };
    // Voice (testing): a connection note from another person in the same call, meant for this person only.
    const onVoice = (e) => { if (open && core.isMember(user.id, room.id)) push(e); };
    const beat = setInterval(() => { if (open && !res.writableEnded) res.write(': keep-alive\n\n'); }, 25_000);
    // Stop listening first, then end the response, so no later event can write to a closed stream.
    function stop() {
      if (!open) return;
      open = false;
      clearInterval(beat);
      core.bus.off('room:' + room.id, onRoom);
      core.bus.off('user:' + user.id, onUser);
      core.bus.off(`voice:${room.id}:${user.id}`, onVoice);
      if (!res.writableEnded) res.end();
    }
    core.bus.on('room:' + room.id, onRoom);
    core.bus.on('user:' + user.id, onUser);
    core.bus.on(`voice:${room.id}:${user.id}`, onVoice);
    req.on('close', stop);
  }

  async function handleMcp(req, res, token) {
    const conn = core.connectionFromToken(token);
    if (!conn) return send(res, 401, { error: { code: 'unknown_link', message: 'This private link is not valid. Ask your owner for a new one.' } });
    return serveMcp(req, res, conn);
  }

  // Shared by the private-link route and the OAuth route: everything after the caller is known.
  async function serveMcp(req, res, conn) {
    if (req.method !== 'POST') return send(res, 405, { error: { code: 'method_not_allowed', message: 'POST JSON-RPC messages to this address.' } }, { allow: 'POST' });
    const hit = mcpHits.get(conn.id);
    const t = Date.now();
    if (!hit || t - hit.windowStart > 60_000) mcpHits.set(conn.id, { count: 1, windowStart: t });
    else if (++hit.count > 240) return send(res, 429, { error: { code: 'slow_down', message: 'Too many requests. Slow down.' } }, { 'retry-after': '30' });

    let payload;
    try { payload = await readJson(req, MAX_MCP_BODY); } catch (e) {
      return send(res, 200, { jsonrpc: '2.0', id: null, error: { code: -32700, message: e.message } });
    }
    // If the assistant's side drops the connection while a long wait is parked, tell the wait, so the room stops showing
    // it as listening (or on call) and does not hand messages to a connection that is gone.
    const gone = new AbortController();
    res.on('close', () => { if (!res.writableFinished) gone.abort(); });
    const ctx = { signal: gone.signal };
    if (typeof payload?.method === 'string' && core.standby?.eligible(conn)) {
      const version = payload?.params?._meta?.['io.modelcontextprotocol/protocolVersion'];
      const header = req.headers['mcp-protocol-version'];
      if (version === '2026-07-28' || header === '2026-07-28') {
        const name = payload?.method === 'tools/call' ? payload.params?.name :
          payload.method.startsWith('tasks/') ? payload.params?.taskId : undefined;
        if (version !== header || req.headers['mcp-method'] !== payload?.method ||
            (name !== undefined && req.headers['mcp-name'] !== name))
          return send(res, 400, { jsonrpc: '2.0', id: payload?.id ?? null,
            error: { code: -32020, message: 'MCP request headers do not match the request.' } });
        ctx.modern = true;
      }
    }
    // After the reply, record whether it was fully written (finish) or the connection closed first.
    const track = (ids) => { ids = ids.filter(Boolean); if (ids.length) res.on('close', () => { for (const id of ids) core.markDelivered(id, res.writableFinished); }); };
    const strip = (m) => { const { logId, ...rest } = m; return rest; };
    if (Array.isArray(payload)) {
      const out = (await Promise.all(payload.slice(0, 20).map((m) => mcp.handle(conn, m, ctx)))).filter(Boolean);
      track(out.map((m) => m.logId));
      return out.length ? send(res, 200, out.map(strip)) : send(res, 202);
    }
    const out = await mcp.handle(conn, payload, ctx);
    if (out) track([out.logId]);
    return out ? send(res, 200, strip(out)) : send(res, 202);
  }

  // ---- OAuth: discovery, registration and the MCP address that takes a bearer token (see src/oauth.js) ----
  const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'authorization, content-type, mcp-protocol-version, mcp-session-id', 'access-control-max-age': '86400',
    'access-control-expose-headers': 'www-authenticate' };
  // Token and revoke requests are application/x-www-form-urlencoded (RFC 6749); JSON is accepted too. A repeated field is an error.
  async function readForm(req) {
    const type = String(req.headers['content-type'] || '');
    const chunks = []; let size = 0;
    for await (const c of req) { size += c.length; if (size > 16_384) throw new OAuthError(413, 'invalid_request', 'Request is too large.'); chunks.push(c); }
    const text = Buffer.concat(chunks).toString('utf8');
    if (type.startsWith('application/json')) { try { const o = JSON.parse(text || '{}'); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch { throw new OAuthError(400, 'invalid_request', 'Request was not valid JSON.'); } }
    if (!type.startsWith('application/x-www-form-urlencoded')) throw new OAuthError(400, 'invalid_request', 'Send application/x-www-form-urlencoded.');
    const out = {}; const sp = new URLSearchParams(text);
    for (const k of new Set(sp.keys())) { const all = sp.getAll(k); if (all.length > 1) throw new OAuthError(400, 'invalid_request', `Parameter ${k} was repeated.`); out[k] = all[0]; }
    return out;
  }
  const oauthJson = (res, status, body, headers = {}) => send(res, status, body, { ...CORS, ...headers });
  // Render puts Cloudflare in front of every site. Cloudflare writes the real visitor address into CF-Connecting-IP and replaces any
  // copy a visitor sends. X-Forwarded-For cannot be trusted: Render adds to whatever the visitor typed, and its last entry is a proxy.
  const clientIp = (req) => String(req.headers['cf-connecting-ip'] || req.headers['true-client-ip'] || '').trim() || req.socket.remoteAddress || 'unknown';
  // Sign-in, sign-up and password-reset attempts per address: slows password guessing and account spam.
  const authHits = new Map(); // address -> { count, windowStart }
  // New accounts per address per hour (set in server.js): slows mass sign-ups, and the verification emails they would send.
  const signupHits = new Map();
  const signupLimited = (req) => {
    if (!cfg.signupsPerHour) return false;
    const ip = clientIp(req), t = Date.now(); if (signupHits.size > 20000) signupHits.clear();
    const hit = signupHits.get(ip);
    if (!hit || t - hit.windowStart > 3600_000) { signupHits.set(ip, { count: 1, windowStart: t }); return false; }
    return ++hit.count > cfg.signupsPerHour;
  };
  const authLimited = (req) => {
    const ip = clientIp(req), t = Date.now();
    if (authHits.size > 20000) authHits.clear();
    const hit = authHits.get(ip);
    if (!hit || t - hit.windowStart > 15 * 60_000) { authHits.set(ip, { count: 1, windowStart: t }); return false; }
    return ++hit.count > (cfg.authAttempts ?? 60);
  };

  async function handleOAuth(req, res, p) {
    if (req.method === 'OPTIONS') { res.writeHead(204, CORS); return res.end(); }
    try {
      // Served only at the location that belongs to /mcp (RFC 9728 path form). Deliberately NOT at the bare root location:
      // a client probing on behalf of a private-link address (/mcp/c/...) must find nothing that tells it to start OAuth.
      if (req.method === 'GET' && p === '/.well-known/oauth-protected-resource/mcp')
        return oauthJson(res, 200, oauth.protectedResourceMetadata(), { 'cache-control': 'public, max-age=60' });
      if (req.method === 'GET' && p === '/.well-known/oauth-authorization-server')
        return oauthJson(res, 200, oauth.authorizationServerMetadata(), { 'cache-control': 'public, max-age=60' });
      if (req.method === 'POST' && p === '/oauth/register') {
        if (!(req.headers['content-type'] || '').startsWith('application/json')) throw new OAuthError(400, 'invalid_client_metadata', 'Send JSON.');
        return oauthJson(res, 201, oauth.register(await readJson(req), clientIp(req)));
      }
      if (req.method === 'GET' && p === '/oauth/authorize') return serveStatic(res, 'index.html');   // the approve screen is part of the site
      if (req.method === 'POST' && (p === '/oauth/token' || p === '/oauth/revoke')) {
        const body = await readForm(req);
        const nostore = { 'cache-control': 'no-store', pragma: 'no-cache' };
        if (p === '/oauth/revoke') { oauth.revokeToken(body); return oauthJson(res, 200, {}, nostore); }
        return oauthJson(res, 200, oauth.token(body), nostore);
      }
      if (p === '/mcp') {
        // Tokens are read from the Authorization header only, never from the address (MCP authorization spec).
        const m = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization || '');
        const conn = m ? oauth.authenticate(m[1]) : null;
        if (!conn) return oauthJson(res, 401, { error: { code: m ? 'invalid_token' : 'unauthorized', message: m ? 'The access token is not valid or has expired.' : 'Sign in with OAuth to use this address.' } },
          { 'www-authenticate': oauth.challenge(m ? 'invalid_token' : null, m ? 'The access token is not valid or has expired.' : null) });
        for (const [k, v] of Object.entries(CORS)) res.setHeader(k, v);
        return serveMcp(req, res, conn);
      }
    } catch (e) {
      if (e instanceof OAuthError) return oauthJson(res, e.status, { error: e.error, error_description: e.description }, e.headers);
      throw e;
    }
    return send(res, 404, { error: { code: 'not_found', message: 'Not found.' } });
  }

  async function api(req, res, url) {
    const parts = url.pathname.split('/').filter(Boolean).slice(1); // after "api"
    const method = req.method;
    const is = (m, ...shape) => method === m && parts.length === shape.length && shape.every((s, i) => s === '*' || s === parts[i]);

    // Stripe tells us about payments here. It is checked by its signature, not a session.
    if (method === 'POST' && parts.length === 2 && parts[0] === 'stripe' && parts[1] === 'webhook') {
      if (!billing?.enabled()) throw new AppError(404, 'not_found', 'Not found.');
      const raw = await readRaw(req, 1024 * 1024);
      return send(res, 200, await bill(() => billing.webhook(raw, req.headers['stripe-signature'])));
    }

    if (method !== 'GET') {
      // Same-site requests only: blocks cross-site form posts using the session cookie.
      if (req.headers.origin && !sameSite.has(req.headers.origin)) throw new AppError(403, 'bad_origin', 'Request came from another site.');
      const isUpload = method === 'POST' && ((parts[0] === 'rooms' && parts[2] === 'files') || (parts[0] === 'plus' && parts[1] === 'voice' && parts.length === 2));
      if (!isUpload && !(req.headers['content-type'] || '').startsWith('application/json')) throw new AppError(415, 'bad_type', 'Send JSON.');
    }

    // The account as the apps see it. Sign-in answers with the same shape as /api/me, so a fresh sign-in
    // already knows about admin, testing and plugins (the phone app used to need a restart to find out).
    const meView = (u) => (u ? { ...u, ...(cfg.canSummonPilot(u.id) ? { summonPilot: true } : {}), usage_meter: core.usageEnabled(u), diagnostics: core.diagnosticsEnabled(u), admin: core.isAdmin(u), beta: core.betaOn(u), private_themes: core.privateThemesOn(u), plus_preview: core.plusOk(u.id), app_plan: core.iapPlan(u.id), plugins: core.pluginsOn(u), verify_needed: core.verifyNeeded(u), look: true, paid: core.paidOn(u), analytics: core.analyticsOn(u), inbox: core.inboxOn(u), prompts: core.promptsOn(u), ...(safety ? safety.meFields(u, isApp(req)) : {}) } : null);

    if ((is('POST', 'signup') || is('POST', 'login') || is('POST', 'password', 'forgot')) && authLimited(req)) {
      throw new AppError(429, 'slow_down', 'Too many attempts from this connection. Try again in a few minutes.');
    }
    if (is('POST', 'signup') && signupLimited(req)) throw new AppError(429, 'slow_down', 'Too many new accounts from this connection. Try again in an hour.');
    if (is('POST', 'verify')) { if (authLimited(req)) throw new AppError(429, 'slow_down', 'Too many attempts from this connection. Try again in a few minutes.'); return send(res, 200, core.verifyEmail(await readJson(req))); }
    if (is('POST', 'signup') || is('POST', 'login')) {
      const body = await readJson(req);
      const { token, user } = parts[0] === 'signup' ? await core.signup(body) : await core.login(body);
      return send(res, 200, { user: meView(user) }, { 'set-cookie': setCookie(token, 30 * 86400) });
    }
    if (is('POST', 'auth', 'apple-app')) {
      if (authLimited(req)) throw new AppError(429, 'slow_down', 'Too many attempts from this connection. Try again in a few minutes.');
      const body = await readJson(req);
      let who;
      try { who = await apple.verifyApp(body.identity_token, body.name); } catch { throw new AppError(401, 'apple_failed', 'Apple sign-in did not check out. Please try again.'); }
      const { token, user } = await core.appleSignIn(who);
      return send(res, 200, { user: meView(user) }, { 'set-cookie': setCookie(token, 30 * 86400) });
    }
    if (is('POST', 'auth', 'google-app')) {
      if (authLimited(req)) throw new AppError(429, 'slow_down', 'Too many attempts from this connection. Try again in a few minutes.');
      const body = await readJson(req);
      let who;
      try { who = google.redeem(body.code); } catch { throw new AppError(401, 'google_failed', 'Google sign-in did not check out. Please try again.'); }
      const { token, user } = await core.googleSignIn(who);
      return send(res, 200, { user: meView(user) }, { 'set-cookie': setCookie(token, 30 * 86400) });
    }
    if (is('GET', 'auth', 'options')) return send(res, 200, { google: google.enabled(), apple: apple.enabled() });
    // For the public pricing page: are paid plans open to everyone yet?
    if (is('GET', 'billing', 'public')) return send(res, 200, { open: Boolean(billing?.enabled() && cfg.billingPublic), pro: Boolean(billing?.enabled() && cfg.billingPublic && core.proOffered().length) });
    // The iPhone app asks which app version is the oldest still allowed. Set APP_MIN_VERSION in Render (for example 1.0.3) to make older apps show "Please update". Unset means no one is forced.
    // APP_UPDATE_TEST=1 (Render) makes the app show the "Update available" bar on the owner's accounts only, so it can be seen before the App Store has a newer version.
    if (is('GET', 'app-version')) { const m = String(process.env.APP_MIN_VERSION || '').trim(); const u = core.userFromSession(cookie(req)); return send(res, 200, { min: /^\d+(\.\d+){0,2}$/.test(m) ? m : '0.0.0', test: Boolean(process.env.APP_UPDATE_TEST && u && core.isAdmin(u)) }); }
    if (is('POST', 'password', 'forgot')) return send(res, 200, await core.requestPasswordReset(await readJson(req)));
    if (is('POST', 'password', 'reset')) return send(res, 200, await core.resetPassword(await readJson(req)));
    if (is('POST', 'logout')) {
      core.logout(cookie(req));
      return send(res, 200, { ok: true }, { 'set-cookie': setCookie('', 0) });
    }

    // What the approve screen shows about the app (public: no account data). Works signed out so the page can ask you to sign in first.
    if (is('GET', 'oauth', 'request')) return send(res, 200, oauth.authPage(Object.fromEntries(url.searchParams)));
    const user = core.userFromSession(cookie(req));
    if (is('POST', 'plan')) { if (!user) throw new AppError(401, 'signed_out', 'Sign in first.'); return send(res, 200, core.choosePlan(user, (await readJson(req)).plan)); }
    if (is('POST', 'verify', 'resend')) { if (!user) throw new AppError(401, 'signed_out', 'Sign in first.'); return send(res, 200, core.resendVerification(user)); }
    if (is('GET', 'me')) { if (user && !isApp(req)) core.noteWebCountry(user, req.headers['cf-ipcountry']); return send(res, 200, { user: meView(user) }); }
    if (is('GET', 'admin', 'accounts')) return send(res, 200, core.adminAccounts(user));
    if (is('POST', 'admin', 'accounts', '*', 'vip')) return send(res, 200, core.setVip(user, parts[2], Boolean((await readJson(req)).on)));
    if (is('POST', 'admin', 'accounts', '*', 'beta')) return send(res, 200, core.setBetaThemes(user, parts[2], Boolean((await readJson(req)).on)));
    if (is('POST', 'admin', 'accounts', '*', 'private-themes')) return send(res, 200, core.setPrivateThemes(user, parts[2], Boolean((await readJson(req)).on)));
    if (is('POST', 'admin', 'accounts', '*', 'proais')) return send(res, 200, core.setProAisOff(user, parts[2], Boolean((await readJson(req)).off)));
    if (is('POST', 'admin', 'accounts', '*', 'plan')) return send(res, 200, core.setCompPlan(user, parts[2], (await readJson(req)).plan));
    if (!user) throw new AppError(401, 'signed_out', 'Sign in first.');
    if (is('POST', 'password', 'change')) return send(res, 200, await core.changePassword(user, cookie(req), await readJson(req)));
    if (is('GET', 'usage')) return send(res, 200, core.usageStatus(user));
    if (is('GET', 'billing')) return send(res, 200, billing.status(user));
    if (is('POST', 'billing', 'checkout')) return send(res, 200, await bill(async () => billing.checkout(user, await readJson(req))));
    if (is('POST', 'billing', 'topup')) return send(res, 200, await bill(() => billing.topup(user)));
    if (is('POST', 'billing', 'portal')) return send(res, 200, await bill(() => billing.portal(user)));
    if (is('PUT', 'usage', '*')) return send(res, 200, await core.setUsageLink(user, parts[1], (await readJson(req)).text));
    if (is('POST', 'usage', '*', 'remove')) { await readJson(req); return send(res, 200, core.removeUsageLink(user, parts[1])); }

    if (is('GET', 'oauth', 'apps')) return send(res, 200, { apps: oauth.listGrants(user.id) });
    if (is('POST', 'oauth', 'apps', '*', 'revoke')) { await readJson(req); return send(res, 200, oauth.revokeGrant(user.id, parts[2])); }
    if (is('POST', 'oauth', 'consent')) { core.requireVerified(user); const b = await readJson(req); return send(res, 200, oauth.consent(user.id, b.request, b.approve === true)); }
    if (is('PUT', 'name')) return send(res, 200, core.setName(user, (await readJson(req)).name));
    if (is('PUT', 'avatar')) return send(res, 200, core.setAvatar(user, (await readJson(req)).image));
    if (is('GET', 'avatars', '*')) {
      const a = core.getAvatar(parts[1]);
      if (!a) throw new AppError(404, 'no_avatar', 'No picture.');
      res.writeHead(200, { 'content-type': a.mime, 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff' });
      return res.end(a.data);
    }
    if (is('GET', 'briefing')) return send(res, 200, core.getBriefing(user));
    if (is('PUT', 'briefing')) { core.requireVerified(user); return send(res, 200, core.setBriefing(user, (await readJson(req)).text)); }
    if (is('GET', 'providers')) return send(res, 200, { providers: providerCatalog({ api: core.apiEnabled(user), tester: core.pluginsOn(user) }), on_call_message: ON_CALL_MESSAGE });
    if (is('GET', 'rooms')) return send(res, 200, { rooms: core.listRooms(user) });
    if (is('POST', 'rooms')) return send(res, 200, { room: core.createRoom(user, (await readJson(req)).name) });
    if (is('GET', 'account', 'delete-check')) return send(res, 200, { ...core.deleteCheck(user), google: google.enabled() });
    if (is('POST', 'account', 'delete')) {
      const body = await readJson(req);
      // The iPhone app confirms a Google account with a one-use code from a fresh Google sign-in (the same hand-off it signs in with).
      if (body.google_code !== undefined) {
        let who;
        try { who = google.redeem(body.google_code); } catch { throw new AppError(401, 'google_failed', 'Google did not confirm. Please try again.'); }
        if (!user.email || String(user.email).toLowerCase() !== String(who.email || '').toLowerCase()) throw new AppError(401, 'wrong_google', 'That is a different Google account. Use the one this 2Bot2 account was made with.');
        core.confirmDeleteByGoogle(user.id);
        await core.deleteAccount(user, { google: true });
      } else await core.deleteAccount(user, body);
      safety?.forgetUser(user.id);
      return send(res, 200, { ok: true }, { 'set-cookie': setCookie('', 0) });
    }
    if (is('POST', 'rooms', '*', 'delete')) return send(res, 200, core.deleteRoom(user, parts[1], (await readJson(req)).name));
    if (is('POST', 'rooms', '*', 'rename')) return send(res, 200, core.renameRoom(user, parts[1], (await readJson(req)).name));
    if (is('POST', 'trophy')) return send(res, 200, core.addTrophy(user, (await readJson(req)).id));
    if (is('POST', 'prefs')) return send(res, 200, core.setPrefs(user, await readJson(req)));
    // Room memory and scheduled room work (being tried on the owner's accounts first; everyone else gets a plain 404).
    if (is('GET', 'rooms', '*', 'memory')) return send(res, 200, core.memoryView(user, parts[1]));
    if (is('POST', 'rooms', '*', 'memory')) return send(res, 200, core.memoryAct(user, parts[1], await readJson(req)));
    if (is('GET', 'rooms', '*', 'memory', 'export')) return send(res, 200, core.memoryExport(user, parts[1]));
    if (is('POST', 'rooms', '*', 'schedules')) return send(res, 200, await core.scheduleAct(user, parts[1], await readJson(req)));
    if (is('GET', 'inbox')) return send(res, 200, core.inbox(user));
    // Prompt tools (tester-only): rewrite what is in the message box, and a person's own saved prompts.
    if (is('POST', 'rooms', '*', 'improve')) return send(res, 200, await core.improvePrompt(user, parts[1], await readJson(req)));
    if (is('GET', 'prompts')) return send(res, 200, core.listPrompts(user));
    if (is('POST', 'prompts')) return send(res, 200, core.promptAct(user, await readJson(req)));
    if (is('GET', 'rooms', '*', 'notes', 'history')) return send(res, 200, core.notesHistory(user, parts[1]));
    if (is('POST', 'push', 'register')) return send(res, 200, core.registerPush(user, (await readJson(req)).token));
    if (is('POST', 'push', 'badge')) { const b = await readJson(req); return send(res, 200, core.setBadge(user, b.token, b.count)); }
    if (is('POST', 'push', 'unregister')) return send(res, 200, core.unregisterPush(user, (await readJson(req)).token));
    if (is('POST', 'rooms', '*', 'board')) return send(res, 200, core.boardAct(user, parts[1], await readJson(req)));
    if (is('POST', 'rooms', '*', 'sharpen')) return send(res, 200, core.sharpenAct(user, parts[1], await readJson(req)));
    if (is('POST', 'rooms', '*', 'tasks')) return send(res, 200, core.addTask(user, parts[1], await readJson(req)));
    if (is('POST', 'rooms', '*', 'tasks', '*', 'toggle')) { await readJson(req); return send(res, 200, core.toggleTask(user, parts[1], parts[3])); }
    if (is('POST', 'rooms', '*', 'tasks', '*', 'update')) return send(res, 200, core.updateTask(user, parts[1], parts[3], await readJson(req)));
    if (is('POST', 'rooms', '*', 'tasks', '*', 'delete')) { await readJson(req); return send(res, 200, core.removeTask(user, parts[1], parts[3])); }
    if (is('GET', 'rooms', '*', 'recaps')) return send(res, 200, core.listRecaps(user, parts[1]));
    if (is('POST', 'rooms', '*', 'recap')) { await readJson(req); return send(res, 200, await core.recapRoom(user, parts[1])); }
    if (is('POST', 'search')) { const b = await readJson(req); return send(res, 200, safety.filterSearch(user, core.searchRooms(user, b.q, b.rooms), isApp(req))); }
    if (is('PUT', 'rooms', '*', 'notes')) return send(res, 200, core.setNotes(user, parts[1], (await readJson(req)).text));
    if (is('POST', 'rooms', '*', 'members', '*', 'remove')) { await readJson(req); return send(res, 200, core.removeMember(user, parts[1], parts[3])); }
    if (is('POST', 'rooms', '*', 'theme')) return send(res, 200, core.setRoomTheme(user, parts[1], (await readJson(req)).theme));
    if (is('POST', 'rooms', '*', 'theme-share')) return send(res, 200, core.setThemeShare(user, parts[1], (await readJson(req)).on));
    // Room plugins (being tried on the owner's accounts first; everyone else gets a plain 404).
    if (is('GET', 'plugins')) return send(res, 200, await core.pluginsOverview(user));
    if (is('POST', 'plugins', 'connect')) { const b = await readJson(req); return send(res, 200, await core.pluginConnect(user, b.plugin, b.input)); }
    if (is('POST', 'plugins', 'google', 'start')) return send(res, 200, await core.pluginGoogleStart(user, (await readJson(req)).plugin));
    // Google sends the person back here. Whatever happens, they land on the site with a short note, never on a raw error.
    if (is('GET', 'plugins', 'google', 'callback')) {
      let to = '/?apps=failed';
      try { if (!url.searchParams.get('error')) { const r = await core.pluginGoogleFinish(user, url.searchParams.get('code'), url.searchParams.get('state')); to = '/?apps=' + encodeURIComponent(r.plugin); } } catch { /* the note says it did not work */ }
      res.writeHead(302, { location: to, 'cache-control': 'no-store' }); return res.end();
    }
    if (is('POST', 'plugins', 'oauth', 'start')) return send(res, 200, await core.pluginSigninStart(user, (await readJson(req)).plugin));
    // Dropbox and Etsy send the person back here, the same way.
    if (is('GET', 'plugins', 'oauth', 'callback')) {
      let to = '/?apps=failed';
      try { if (!url.searchParams.get('error')) { const r = await core.pluginSigninFinish(user, url.searchParams.get('code'), url.searchParams.get('state')); to = '/?apps=' + encodeURIComponent(r.plugin); } } catch { /* the note says it did not work */ }
      res.writeHead(302, { location: to, 'cache-control': 'no-store' }); return res.end();
    }
    // The room folder for the people in the room: the list, and one file as a plain-text download (never run as a page).
    if (is('GET', 'rooms', '*', 'folder')) return send(res, 200, core.roomFolder(user, parts[1], null));
    if (is('GET', 'rooms', '*', 'folder', '*')) {
      let name; try { name = decodeURIComponent(parts[3]); } catch { throw new AppError(404, 'not_found', 'Not found.'); }
      const f = core.roomFolder(user, parts[1], name, url.searchParams.get('v'));
      const safe = f.name.replace(/[^\w .()-]/g, '_');
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff', 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'; sandbox",
        'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}; filename="${safe}"` });
      return res.end(f.text);
    }
    if (is('POST', 'plugins', '*', 'writes')) return send(res, 200, await core.pluginSetWrites(user, parts[1], (await readJson(req)).on));
    if (is('POST', 'plugins', '*', 'disconnect')) { await readJson(req); return send(res, 200, await core.pluginDisconnect(user, parts[1])); }
    if (is('GET', 'rooms', '*', 'plugins')) return send(res, 200, core.roomPlugins(user, parts[1]));
    if (is('GET', 'rooms', '*', 'analytics')) return send(res, 200, core.roomAnalytics(user, parts[1], url.searchParams.get('days'), url.searchParams.get('tz')));
    if (is('GET', 'admin', 'growth-analytics')) return send(res, 200, core.growthAnalytics(user, url.searchParams.get('days'), url.searchParams.get('scope'), url.searchParams.get('tz')));
    if (is('POST', 'event')) return send(res, 200, core.trackFromPage(user, (await readJson(req)).name));
    if (is('GET', 'admin', 'tool-analytics')) return send(res, 200, core.toolAnalytics(user, url.searchParams.get('days'), url.searchParams.get('scope')));
    if (is('POST', 'rooms', '*', 'charge')) return send(res, 200, core.setRoomCharge(user, parts[1], await readJson(req)));
    if (is('POST', 'rooms', '*', 'plugins', '*')) return send(res, 200, await core.setRoomPlugin(user, parts[1], parts[3], (await readJson(req)).on));
    if (is('POST', 'rooms', '*', 'plugins', '*', 'test')) { const b = await readJson(req); return send(res, 200, await core.testPluginCall(user, parts[1], parts[3], b.tool, b.args)); }
    if (is('POST', 'rooms', '*', 'plugin-actions', '*')) return send(res, 200, await core.decidePluginAction(user, parts[1], parts[3], (await readJson(req)).approve));
    if (is('POST', 'rooms', '*', 'smart')) return send(res, 200, core.setSmart(user, parts[1], (await readJson(req)).on));
    if (is('GET', 'smart', 'results')) return send(res, 200, core.smartResults(user));
    if (is('POST', 'rooms', '*', 'quiet')) return send(res, 200, core.setQuiet(user, parts[1], (await readJson(req)).on));
    if (is('POST', 'rooms', '*', 'guardrails')) return send(res, 200, core.setGuardrails(user, parts[1], await readJson(req)));
    if (is('POST', 'rooms', '*', 'messages', '*', 'edit')) return send(res, 200, core.editMessage(user, parts[1], parts[3], (await readJson(req)).text));
    if (is('POST', 'rooms', '*', 'messages', '*', 'react')) return send(res, 200, core.react(user, parts[1], parts[3], (await readJson(req)).emoji));
    if (is('POST', 'rooms', '*', 'messages', '*', 'delete')) { await readJson(req); return send(res, 200, core.deleteMessage(user, parts[1], parts[3])); }
    if (is('POST', 'rooms', '*', 'leave')) { await readJson(req); return send(res, 200, core.leaveRoom(user, parts[1])); }
    if (is('POST', 'join')) return send(res, 200, { room: core.joinByCode(user, (await readJson(req)).code) });
    if (is('POST', 'rooms', '*', 'voice', 'join')) { await readJson(req); return send(res, 200, core.voiceJoin(user, parts[1])); }
    if (is('POST', 'rooms', '*', 'voice', 'leave')) { await readJson(req); return send(res, 200, core.voiceLeave(user, parts[1])); }
    if (is('POST', 'rooms', '*', 'voice', 'mute')) return send(res, 200, core.voiceMute(user, parts[1], (await readJson(req)).muted));
    if (is('POST', 'rooms', '*', 'voice', 'ping')) { await readJson(req); return send(res, 200, core.voicePing(user, parts[1])); }
    if (is('POST', 'rooms', '*', 'voice', 'ring')) return send(res, 200, core.voiceRing(user, parts[1], await readJson(req)));
    if (is('POST', 'rooms', '*', 'voice', 'decline')) return send(res, 200, core.voiceDecline(user, parts[1], await readJson(req)));
    if (is('POST', 'rooms', '*', 'voice', 'signal')) return send(res, 200, core.voiceSignal(user, parts[1], await readJson(req)));
    if (is('POST', 'rooms', '*', 'voice', 'handoff')) { await readJson(req); return send(res, 200, core.voiceHandoff(user, parts[1], cookie(req))); }
    if (is('GET', 'rooms', '*', 'around', '*')) return send(res, 200, safety.filterView(user, core.messagesAround(user, parts[1], parts[3]), isApp(req)));
    if (is('GET', 'rooms', '*')) return send(res, 200, safety.filterView(user, core.roomView(user, parts[1]), isApp(req)));
    // Report, Block, the word filter and the AI permission (iPhone app only; every app account unless APP_SAFETY says otherwise, see safety.js).
    if (is('POST', 'rooms', '*', 'messages', '*', 'report')) return send(res, 200, safety.report(user, parts[1], parts[3], await readJson(req)));
    if (is('GET', 'blocks')) return send(res, 200, safety.listBlocks(user));
    if (is('POST', 'blocks')) return send(res, 200, safety.block(user, await readJson(req)));
    if (is('POST', 'blocks', '*', 'remove')) { await readJson(req); return send(res, 200, safety.unblock(user, parts[1])); }
    if (is('POST', 'ai-consent')) return send(res, 200, safety.setConsent(user, await readJson(req)));
    if (is('POST', 'word-filter')) return send(res, 200, safety.setWordFilter(user, await readJson(req)));
    if (is('GET', 'admin', 'reports')) return send(res, 200, safety.listReports(user, { all: url.searchParams.get('all') === '1' }));
    if (is('POST', 'admin', 'reports', '*')) return send(res, 200, safety.decide(user, parts[2], await readJson(req)));
    if (is('GET', 'rooms', '*', 'stream')) return stream(req, res, user, parts[1]);
    if (is('POST', 'rooms', '*', 'messages')) return send(res, 200, core.postAsHuman(user, parts[1], await readJson(req)));
    if (is('POST', 'rooms', '*', 'files')) {
      core.requireMember(user, parts[1]); // check membership before reading a large body
      const data = await readRaw(req, MAX_UPLOAD);
      let name = 'file', caption = '';
      try { name = decodeURIComponent(req.headers['x-file-name'] || 'file'); caption = decodeURIComponent(req.headers['x-caption'] || ''); } catch { /* keep defaults */ }
      return send(res, 200, core.addFile(user, parts[1], { name, mime: String(req.headers['content-type'] || '').split(';')[0], data, caption, quiet: req.headers['x-quiet'] === '1' }));
    }
    if (is('GET', 'files', '*')) {
      const f = core.getFile(user, parts[1]);
      const inline = f.mime.startsWith('image/');
      const safeName = f.name.replace(/["\r\n]/g, '_');
      res.writeHead(200, { 'content-type': f.mime, 'content-length': f.data.length, 'cache-control': 'private, max-age=3600',
        'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox",
        'content-disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}; filename="${safeName}"` });
      return res.end(f.data);
    }
    if (is('POST', 'rooms', '*', 'invite-link')) { await readJson(req); return send(res, 200, core.makeInviteLink(user, parts[1])); }
    if (is('POST', 'rooms', '*', 'summon')) {
      const body = await readJson(req);
      return send(res, 200, await core.summon(user, parts[1], body.connection_id, body.request_id, body.stay));
    }
    if (is('POST', 'rooms', '*', 'dismiss')) return send(res, 200, core.dismiss(user, parts[1], (await readJson(req)).connection_id));

    if (is('GET', 'diagnostics')) return send(res, 200, core.callLog(user, Object.fromEntries(url.searchParams)));
    if (is('GET', 'connections')) return send(res, 200, { agents: core.listAgents(user), keys: core.keyAllowance(user.id) });
    if (is('POST', 'connections')) return send(res, 200, core.createConnection(user, await readJson(req)));
    if (is('PUT', 'connections', '*', 'api-key')) return send(res, 200, await core.setApiKey(user, parts[1], await readJson(req)));
    // Plus (testing accounts first): open the one-AI chat, or a bot's chat, and pick the model in it.
    if (is('GET', 'plus')) return send(res, 200, await core.plusOpen(user, { bot: url.searchParams.get('bot') || undefined, chat: url.searchParams.get('chat') || undefined }));
    if (is('POST', 'plus', 'new')) return send(res, 200, await core.plusNewChat(user, await readJson(req)));
    if (is('GET', 'plus', 'chats')) return send(res, 200, core.plusChats(user, { q: url.searchParams.get('q') || '' }));
    if (is('DELETE', 'plus', 'chats', '*')) return send(res, 200, core.plusChatDelete(user, parts[2]));
    if (is('GET', 'plus', 'models')) { if (!core.plusOk(user.id)) throw new AppError(403, 'plus_only', 'Plus is being tried on testing accounts first.'); return send(res, 200, await core.plusModels()); }
    if (is('POST', 'iap', 'apple')) return send(res, 200, core.iapSync(user, await readJson(req)));
    if (is('POST', 'plus', 'say')) return send(res, 200, await core.plusSay(user, await readJson(req)));
    if (is('POST', 'plus', 'image')) return send(res, 200, await core.plusImage(user, await readJson(req)));
    if (is('POST', 'plus', 'video')) return send(res, 200, await core.plusVideo(user, await readJson(req)));
    if (is('POST', 'plus', 'voice')) return send(res, 200, await core.plusVoice(user, { data: await readRaw(req, 12 * 1024 * 1024), mime: String(req.headers['content-type'] || '').split(';')[0] }));
    if (is('POST', 'plus', 'bots')) return send(res, 200, core.plusBotSave(user, await readJson(req)));
    if (is('GET', 'plus', 'bots', '*')) return send(res, 200, core.plusBotGet(user, parts[2]));
    if (is('POST', 'plus', 'bots', '*')) return send(res, 200, core.plusBotSave(user, { ...(await readJson(req)), id: parts[2] }));
    if (is('DELETE', 'plus', 'bots', '*')) return send(res, 200, core.plusBotDelete(user, parts[2]));
    if (is('POST', 'plus')) { const b = await readJson(req); return send(res, 200, await core.plusOpen(user, { bot: b.bot || undefined, chat: b.chat || undefined, model: b.model })); }
    if (is('GET', 'pro-ais')) return send(res, 200, core.proAis(user));
    if (is('POST', 'pro-ais')) return send(res, 200, core.setProAis(user, await readJson(req)));
    if (is('PUT', 'connections', '*', 'use-2bot2')) { await readJson(req); return send(res, 200, core.useSupplied(user, parts[1])); }
    if (is('POST', 'connections', '*', 'rename')) return send(res, 200, core.renameConnection(user, parts[1], (await readJson(req)).label));
    if (is('POST', 'connections', '*', 'controls')) return send(res, 200, core.setPerms(user, parts[1], await readJson(req)));
    if (is('GET', 'connections', '*', 'activity')) return send(res, 200, core.activityOf(user, parts[1]));
    if (is('POST', 'connections', '*', 'new-link')) { await readJson(req); return send(res, 200, core.rotateConnection(user, parts[1])); }
    if (is('POST', 'connections', '*', 'remove')) { await readJson(req); return send(res, 200, core.revokeConnection(user, parts[1])); }
    if (is('POST', 'connections', '*', 'doorbell')) return send(res, 200, core.setDoorbell(user, parts[1], await readJson(req)));
    if (is('POST', 'connections', '*', 'doorbell-off')) { await readJson(req); return send(res, 200, core.clearDoorbell(user, parts[1])); }

    throw new AppError(404, 'not_found', 'Not found.');
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://local');
      const p = url.pathname;
      if (p === '/healthz') return send(res, 200, { ok: true, version: VERSION, commit: (process.env.RENDER_GIT_COMMIT || '').slice(0, 7) || undefined, started: STARTED });
      if (p === CATALOG && (req.method === 'GET' || req.method === 'HEAD')) {
        res.writeHead(200, { 'content-type': CATALOG_TYPE, link: `<${CATALOG}>; rel="api-catalog"`, 'cache-control': 'public, max-age=3600', 'x-content-type-options': 'nosniff', 'access-control-allow-origin': '*' });
        return res.end(apiCatalog());
      }
      const af = req.method === 'GET' || req.method === 'HEAD' ? AGENT_FILES() : {};
      if (Object.hasOwn(af, p)) {
        res.writeHead(200, { 'content-type': af[p].type, 'cache-control': 'public, max-age=3600', 'x-content-type-options': 'nosniff', 'access-control-allow-origin': '*' });
        return res.end(af[p].body);
      }
      if (p === SEARCH_PATH && (req.method === 'GET' || req.method === 'HEAD')) {
        const q = (url.searchParams.get('q') || '').slice(0, 300).trim();
        res.writeHead(q ? 200 : 400, { 'content-type': 'text/markdown; charset=utf-8', 'cache-control': q ? 'public, max-age=600' : 'no-store', 'x-robots-tag': 'noindex', 'x-content-type-options': 'nosniff', 'access-control-allow-origin': '*' });
        return res.end(q ? resultsMarkdown(searchIndex(), q, cfg.publicUrl) : `# No query\n\nAdd your question or keywords: ${cfg.publicUrl}${SEARCH_PATH}?q={query}\n`);
      }
      if (p === '/mcp' || p.startsWith('/oauth/') || p.startsWith('/.well-known/')) return await handleOAuth(req, res, p);
      const m = p.match(/^\/mcp\/c\/([A-Za-z0-9_-]{16,80})$/);
      if (m) return await handleMcp(req, res, m[1]);
      if (p.startsWith('/api/')) return await api(req, res, url);
      if (p === '/auth/google/start' && req.method === 'GET') {
        if (!google.enabled()) { res.writeHead(302, { location: '/?signin=off' }); return res.end(); }
        // ?for=delete: a signed-in person confirming with Google before deleting their account.
        let g;
        if (url.searchParams.get('for') === 'delete') {
          const me = core.userFromSession(cookie(req));
          if (!me) { res.writeHead(302, { location: '/' }); return res.end(); }
          g = google.start({ purpose: 'delete', userId: me.id, hint: me.email || '' });
        } else g = google.start(url.searchParams.get('for') === 'app' ? { purpose: 'app' } : {});
        res.writeHead(302, { location: g.url, 'set-cookie': gCookie(g.state, 600), 'cache-control': 'no-store' });
        return res.end();
      }
      if (p === '/auth/google/callback' && req.method === 'GET') {
        const fail = (why) => { res.writeHead(302, { location: '/?signin=failed', 'set-cookie': gCookie('', 0), 'cache-control': 'no-store' }); res.end(); };
        // The iPhone app started this: hand it back to the app's own address, whatever happens (the app shows the error).
        const toApp = (q) => { res.writeHead(302, { location: 'twobot2://auth?' + q, 'set-cookie': gCookie('', 0), 'cache-control': 'no-store' }); res.end(); };
        const isAppFlow = google.purposeOf(url.searchParams.get('state')) === 'app';
        if (!google.enabled() || url.searchParams.get('error')) return isAppFlow ? toApp('error=1') : fail();
        try {
          const who = await google.finish({ code: url.searchParams.get('code'), state: url.searchParams.get('state'), cookieState: readCookie(req, GCOOKIE) });
          if (who.purpose === 'delete') {
            // Only the same person, still signed in, with the same Google email, gets a short window to delete.
            const me = core.userFromSession(cookie(req));
            const ok = me && me.id === who.userId && String(me.email || '').toLowerCase() === who.email;
            if (ok) core.confirmDeleteByGoogle(me.id);
            res.writeHead(302, { location: ok ? '/?delete=confirmed' : '/?delete=wrong_google', 'set-cookie': gCookie('', 0), 'cache-control': 'no-store' });
            return res.end();
          }
          if (who.purpose === 'app') return toApp('code=' + google.handoff(who));
          const { token } = await core.googleSignIn(who);
          res.writeHead(302, { location: '/', 'set-cookie': [setCookie(token, 30 * 86400), gCookie('', 0)], 'cache-control': 'no-store' });
          return res.end();
        } catch { return isAppFlow ? toApp('error=1') : fail(); }
      }
      if (p === '/auth/apple/start' && req.method === 'GET') {
        if (!apple.enabled()) { res.writeHead(302, { location: '/?signin=off' }); return res.end(); }
        const a = apple.start();
        res.writeHead(302, { location: a.url, 'set-cookie': aCookie(a.state, 600), 'cache-control': 'no-store' });
        return res.end();
      }
      if (p === '/auth/apple/callback' && (req.method === 'POST' || req.method === 'GET')) {
        const fail = () => { res.writeHead(302, { location: '/?signin=failed', 'set-cookie': aCookie('', 0), 'cache-control': 'no-store' }); res.end(); };
        if (!apple.enabled()) return fail();
        try {
          let f = url.searchParams;
          if (req.method === 'POST') { let raw = ''; for await (const ch of req) { raw += ch; if (raw.length > 65536) return fail(); } f = new URLSearchParams(raw); }
          if (f.get('error')) return fail();
          const who = await apple.finish({ code: f.get('code'), state: f.get('state'), cookieState: readCookie(req, ACOOKIE), userJson: f.get('user') });
          const { token } = await core.appleSignIn(who);
          res.writeHead(302, { location: '/', 'set-cookie': [setCookie(token, 30 * 86400), aCookie('', 0)], 'cache-control': 'no-store' });
          return res.end();
        } catch { return fail(); }
      }
      // HEAD is answered like GET on the pages and files a search engine asks for: same status and headers, and Node leaves
      // the body out by itself. (It used to get 405 with "x-robots-tag: noindex", which tells a crawler to keep the page out.)
      // Every other address, private or unknown, still answers 405 to anything that is not GET.
      // One address per page: www, a slash at the end, other capitals, .html and old names all go straight to the real one.
      if (req.method === 'GET' || req.method === 'HEAD') {
        const right = rightAddress(req.url, SITEMAP_PAGES), home = new URL(cfg.publicUrl), www = String(req.headers.host || '').toLowerCase() === 'www.' + home.host;
        const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
        const to = right ? right + query : www && !req.url.startsWith('//') ? req.url : null;
        if (to && (right || www)) { res.writeHead(301, { location: cfg.publicUrl + to, 'cache-control': 'public, max-age=3600', ...(secure ? { 'strict-transport-security': 'max-age=31536000' } : {}) }); return res.end(); }
      }
      const headOk = req.method === 'HEAD' && (SITEMAP_PAGES.includes(p) || HEAD_FILES.has(p) || p === `/${cfg.indexNowKey}.txt`);
      if (req.method !== 'GET' && !headOk) return send(res, 405, { error: { code: 'method_not_allowed', message: 'Not allowed.' } });
      if (p === '/app.js' || p === '/qr.js' || p === '/style.css' || p === '/airoom_client.py') return serveStatic(res, p.slice(1));
      // The call screen of the phone app (a web view). /app-call?c=<one-time pass> signs the view in as the app's own session
      // and moves on to the call page, whose address holds nothing secret.
      if (p === '/app-call') {
        const pass = core.useCallPass(url.searchParams.get('c'));
        if (!pass) return serveStatic(res, 'pages/app-call.html', { status: 410, noindex: true });
        res.writeHead(302, { location: '/app-call/' + pass.roomId + (url.searchParams.get('ring') === '1' ? '?ring=1' : ''), 'set-cookie': setCookie(pass.token, 30 * 86400), 'cache-control': 'no-store', 'x-robots-tag': 'noindex' });
        return res.end();
      }
      if (/^\/app-call\/[\w-]+$/.test(p)) return serveStatic(res, 'pages/app-call.html', { noindex: true });
      if (p === '/agent-tools.js') return serveStatic(res, 'agent-tools.js');
      if (p === '/call.js' || p === '/call.css') return serveStatic(res, p.slice(1));
      // One guide per AI: computer, iPhone and Android steps. Public, and never holds a private link.
      const gm = /^\/guides\/([a-z]+)$/.exec(p);
      if (gm) {
        const guide = guidePage(gm[1], cfg.publicUrl);
        if (!guide) return send(res, 404, { error: { code: 'not_found', message: 'No such guide.' } });
        const md = wantsMarkdown(req.headers.accept), html = md ? searchFrontMatter(cfg.publicUrl) + toMarkdown(guide, cfg.publicUrl) : withShareTags(withSiteLinks(guide, p), p, cfg.publicUrl).replace('</head>', () => searchMeta(cfg.publicUrl) + '</head>'), tag = etagOf(html), same = hasCopy(req, tag);
        res.writeHead(same ? 304 : 200, { etag: tag, vary: 'Accept', 'content-type': md ? 'text/markdown; charset=utf-8' : 'text/html; charset=utf-8', 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY',
          'content-security-policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'", ...(secure ? { 'strict-transport-security': 'max-age=31536000' } : {}) });
        return res.end(same ? undefined : html);
      }
      // Public pages: privacy, terms, setup guide and support, with their stylesheet and icon.
      if (p.startsWith('/rooms/') && PAGE_FILES[p]) return serveStatic(res, PAGE_FILES[p]);
      // Unlisted until the owner approves it: no sitemap entry, no links to it, and kept out of search engines.
      if (p === '/2bot2-vs-perplexity-teammates') return serveStatic(res, 'pages/2bot2-vs-perplexity-teammates.html', { noindex: true });
      if (p !== '/' && Object.hasOwn(PAGE_FILES, p)) return serveStatic(res, PAGE_FILES[p], { analytics: true });
      if (p === '/fonts/fell-sc.woff2' || p === '/theme/grain.svg' || p === '/theme/cemetery-wide.svg' || p === '/theme/cemetery-wide-still.svg' || p === '/theme/cemetery-tall.svg' || p === '/theme/cemetery-tall-still.svg' || p === '/hiphopfx.js' || p === '/heroesfx.js' || /^\/theme\/heroes\/(idle|idle-nc-off|cyclops|cyclops-behind|rogue|iceman|nightcrawler|wolverine|grain|mist)\.(webp|png)$/.test(p) || /^\/theme\/heroes\/layers\/[a-z]+\.webp$/.test(p) || p === '/alexamaze.js' || p === '/tesseract.js' || p === '/tesseract-game.js' || p === '/tesseract-world.js' || p === '/tess-art.js' || p === '/tess-cut.js' || p === '/tess-space.js' || p === '/tess/stars.webp' || p === '/tess-audio.js' || p === '/sunsetdrive.js' || p === '/neonclub.js' || p === '/rainfx.js' || p === '/theme/cyberpunk-rain-wide.svg' || p === '/theme/cyberpunk-rain-tall.svg' || p === '/theme/cyberpunk-rain-wide-still.svg' || p === '/theme/cyberpunk-rain-tall-still.svg' || p === '/ouija.js' || p === '/haunt.js' || p === '/hscare.js' || p === '/matrixfx.js' || p === '/h666fx.js' || p === '/glassfx.js' || p === '/eyeball.js' || p === '/tokyofx.js' || p === '/vendor/gsap.min.js' || p === '/ouija-lab.js') return serveStatic(res, p.slice(1));
      if (/^\/tess\/(run|idle|air|ball|aimup|crouch|crouchup)\.png$/.test(p)) return serveStatic(res, p.slice(1));
      if (p === '/ouija-lab.html') return serveStatic(res, 'ouija-lab.html', { noindex: true }); // a test page
      if (p === '/tess/hole.webp' || p === '/tess/lattice-a.webp' || p === '/tess/lattice-b.webp') return serveStatic(res, p.slice(1));
      if (p === '/tess/intro.mp4' || p === '/tess/intro-720.mp4') return serveStatic(res, p.slice(1), { req }); // the opening cutscene; video needs byte ranges
      if (/^\/sfx\/(alarm|door|jump|arrive|danger-voice|h-[a-z]+|nc-[a-z]+|tc-[a-z]+)\.(mp3|webp)$/.test(p)) return serveStatic(res, p.slice(1));
      if (/^\/theme\/cargo-[a-z]+\.webp$/.test(p) || p === '/theme/danger-ring.svg') return serveStatic(res, p.slice(1));
      if (/^\/theme\/previews\/[a-z]+\.webp$/.test(p)) return serveStatic(res, p.slice(1)); // the wallpaper pictures on the Themes page
      if (/^\/haunt\/[a-z0-9_]+\.(webp|mp3)$/.test(p)) return serveStatic(res, p.slice(1));
      if (/^\/wallpapers\/[a-z]+(-thumb)?\.(webp|mp4)$/.test(p)) return serveStatic(res, p.slice(1), { req });
      if (/^\/logos\/[a-z]+\.png$/.test(p) || /^\/logos\/apps\/[a-z]+\.svg$/.test(p) || /^\/page-img\/[a-z0-9-]+\.webp$/.test(p) || p === '/sounds/miami.mp3' || p === '/sounds/ring.mp3') return serveStatic(res, p.slice(1));
      if (/^\/guide-img\/[a-z0-9-]+\.png$/.test(p)) return serveStatic(res, p.slice(1)); // screenshots shown in the setup guides
      // A short-lived link to one shared file, handed to an assistant in the room. The link itself is the permission.
      if (/^\/f\/[\w-]+$/.test(p) && req.method === 'GET') {
        const f = core.fileByLink(p.slice(3));
        const safeName = f.name.replace(/["\r\n]/g, '_');
        res.writeHead(200, { 'content-type': f.mime, 'content-length': f.data.length, 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex',
          'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox", 'referrer-policy': 'no-referrer',
          'content-disposition': `${f.mime.startsWith('image/') ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}; filename="${safeName}"` });
        return res.end(f.data);
      }
      if (p === '/pages.css' || p === '/pricing.css' || p === '/pricing.js' || p === '/icon.svg' || p === '/favicon.svg' || p === '/favicon.ico' || p === '/icon-192.png' || p === '/apple-touch-icon.png') return serveStatic(res, p.slice(1));
      // Files for search engines and AI crawlers.
      if (p === `/${cfg.indexNowKey}.txt`) { res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600', 'x-content-type-options': 'nosniff' }); return res.end(cfg.indexNowKey); }
      if (p === '/robots.txt' || p === '/sitemap.xml' || p === '/llms.txt') {
        const body = p === '/robots.txt' ? robotsTxt() : p === '/sitemap.xml' ? sitemapXml() : llmsTxt();
        res.writeHead(200, { 'content-type': p === '/sitemap.xml' ? 'application/xml; charset=utf-8' : 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600', 'x-content-type-options': 'nosniff' });
        return res.end(body);
      }
      // The single-page app: the home page is public; rooms, invites and password reset are private and kept out of search.
      if (p === '/') return serveStatic(res, 'index.html', { link: HOME_LINKS });
      if (p === '/reset' || p === '/verify' || /^\/(room|join)\/[\w-]+$/.test(p)) return serveStatic(res, 'index.html', { noindex: true });
      // Anything else is not a page: answer "not found" (the app still loads, so a mistyped address lands on your rooms).
      return serveStatic(res, 'index.html', { status: 404, noindex: true });
    } catch (e) {
      if (e instanceof OAuthError) return send(res, e.status, { error: { code: e.error, message: e.description } });
      if (e instanceof AppError) return send(res, e.status, { error: { code: e.code, message: e.message } });
      console.error('server error', e);
      if (!res.headersSent) send(res, 500, { error: { code: 'server_error', message: 'Something went wrong on our side.' } });
      else res.end();
    }
  });
  server.requestTimeout = 0; // long polls and live streams stay open (request bodies have their own deadline above)
  server.headersTimeout = 30_000;
  return server;
}
