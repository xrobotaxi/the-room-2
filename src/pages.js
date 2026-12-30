// The public pages, listed once. The routes, the sitemap, the IndexNow ping and llms.txt are all built from this list, so a
// new page cannot be in one and missing from another. Only pages that search engines may index belong here.
// The per-AI guides are added by their callers (see guides.js).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// Room template pages (public/pages/rooms/*.html), each a starting point for a room.
export const ROOM_TEMPLATES = ['ai-debate', 'ai-board-meeting', 'ai-brainstorm', 'ai-homework-help'];
const SLUGS = ['pricing', 'chatgpt-group-chat-alternative', 'claude-alternative', 'gemini-alternative', 'grok-alternative', 'chatgpt-vs-claude', 'multi-ai-chat', 'compare-ai-models',
  'best-ai-for-each-task', 'ai-second-opinion', 'all-ai-assistants-one-place', 'ai-group-chat', 'work-board', 'ai-chat-room', 'group-chat-chatgpt-claude-gemini',
  ...ROOM_TEMPLATES.map((t) => 'rooms/' + t), 'docs', 'support', 'privacy', 'terms'];
export const PAGE_FILES = { '/': 'index.html', ...Object.fromEntries(SLUGS.map((s) => ['/' + s, `pages/${s}.html`])) }; // address -> file in public/
export const PUBLIC_PAGES = Object.keys(PAGE_FILES);

const pick = (html, re) => (re.exec(html) || [])[1] || '';
// Title and description are read from the page itself, still HTML-escaped as the page has them.
export const pageTitle = (html) => pick(html, /<title>([^<]*)<\/title>/);
export const pageDescription = (html) => pick(html, /<meta name="description" content="([^"]*)"/);
export const plainText = (t) => t.replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
export const jsonLd = (o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;

// The page above each page: shown as a small link line at the top and used in the breadcrumb data, so the two always agree.
const parentOf = (url) => url.startsWith('/guides/') ? [['Setup guide', '/docs']] : url.startsWith('/rooms/') ? [['AI chat room', '/ai-chat-room']]
  : /-alternative$/.test(url) ? [['Group chat with AIs', '/ai-group-chat']] : url === '/chatgpt-vs-claude' ? [['Compare AI answers', '/compare-ai-models']] : [];

// Links to every public page, in the foot of every page that is a file or a guide. The home page draws its own (renderLanding in app.js).
// test/indexing.test.js fails if a page in the sitemap is missing from either one.
export const FOOTER = [
  ['Group chat with AIs', [['/ai-chat-room', 'AI chat room'], ['/ai-group-chat', 'Group chat with multiple AIs'], ['/multi-ai-chat', 'Multi-AI chat'], ['/group-chat-chatgpt-claude-gemini', 'ChatGPT, Claude and Gemini together'], ['/all-ai-assistants-one-place', 'All your AIs in one place'], ['/work-board', 'Work board']]],
  ['Compare', [['/compare-ai-models', 'Compare AI answers'], ['/chatgpt-vs-claude', 'ChatGPT vs Claude'], ['/best-ai-for-each-task', 'Best AI for each task'], ['/ai-second-opinion', 'AI second opinion'], ['/chatgpt-group-chat-alternative', 'ChatGPT group chat alternative'], ['/claude-alternative', 'Claude group chat alternative'], ['/gemini-alternative', 'Gemini group chat alternative'], ['/grok-alternative', 'Grok group chat alternative']]],
  ['Room ideas', [['/rooms/ai-debate', 'AI debate room'], ['/rooms/ai-board-meeting', 'AI board meeting'], ['/rooms/ai-brainstorm', 'AI brainstorm'], ['/rooms/ai-homework-help', 'AI homework help']]],
  ['2Bot2', [['/', 'Home'], ['/pricing', 'Pricing'], ['/docs', 'Setup guide'], ['/support', 'Support'], ['/privacy', 'Privacy'], ['/terms', 'Terms']]],
];
const siteFooter = (url) => `<footer class="site"><nav class="fcols" aria-label="All pages">${FOOTER.map(([t, l]) => `<div><strong>${t}</strong>${l.map(([u, n]) => u === url ? `<span aria-current="page">${n}</span>` : `<a href="${u}">${n}</a>`).join('')}</div>`).join('')}</nav><p>2Bot2</p></footer>`;
export function withSiteLinks(html, url) {
  const up = parentOf(url), hasCrumb = html.includes('&rsaquo;');
  html = html.replace(/<footer>[\s\S]*?<\/footer>/, () => siteFooter(url));
  return up.length && !hasCrumb ? html.replace(/<main>\s*/, (m) => `${m}<p class="small crumbs"><a href="${up[0][1]}">${up[0][0]}</a> &rsaquo; ${pick(html, /<h1>([^<]*)<\/h1>/)}</p>\n`) : html;
}

// Addresses that mean a real page but are not its address: other capitals, a slash at the end, .html, doubled slashes, /guides.
// Returns the one right address, or null. Only ever returns an address from `pages`, so it cannot send anyone off the site.
const MOVED = { '/chatgpt-alternative': '/chatgpt-group-chat-alternative', '/guides': '/docs', '/rooms': '/ai-chat-room', '/index': '/', '/home': '/' };
export function rightAddress(raw, pages) {
  const asked = String(raw).split(/[?#]/)[0];
  let p = asked.toLowerCase().replace(/\/{2,}/g, '/').replace(/\.html?$/, '').replace(/(.)\/+$/, '$1') || '/';
  if (Object.hasOwn(MOVED, p)) p = MOVED[p];
  return p !== asked && pages.includes(p) ? p : null;
}

// What every public page except the home page (which has its own) gets in its head: a share card, and its place in the site.
export function withShareTags(html, url, site, modified = '') {
  const title = pageTitle(html), about = pageDescription(html);
  if (url === '/' || !title || html.includes('property="og:title"')) return html;
  const name = plainText(title).replace(/\s+[|-]\s+2Bot2$/, '');
  const up = parentOf(url);
  const crumbs = [['2Bot2', '/'], ...up, [name, url]];
  const tags = [['property', 'og:type', url.startsWith('/guides/') ? 'article' : 'website'], ['property', 'og:site_name', '2Bot2'], ['property', 'og:url', site + url], ['property', 'og:title', title], ['property', 'og:description', about],
    ['property', 'og:image', site + '/logos/share.png'], ['property', 'og:image:width', '1200'], ['property', 'og:image:height', '630'], ['property', 'og:image:alt', '2Bot2: AI Chat Room for You and All Your AIs'],
    ['name', 'twitter:card', 'summary_large_image'], ['name', 'twitter:title', title], ['name', 'twitter:description', about], ['name', 'twitter:image', site + '/logos/share.png']];
  const ld = [{ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: crumbs.map(([n, u], i) => ({ '@type': 'ListItem', position: i + 1, name: n, item: site + u })) }];
  if (!html.includes('"@type":"WebPage"') && !html.includes('"TechArticle"')) ld.push({ '@context': 'https://schema.org', '@type': 'WebPage', name, description: plainText(about), url: site + url, ...(modified ? { dateModified: modified } : {}), isPartOf: { '@type': 'WebSite', name: '2Bot2', url: site + '/' } });
  return html.replace('</head>', () => tags.map(([k, n, v]) => `<meta ${k}="${n}" content="${v}">`).join('\n') + '\n' + ld.map(jsonLd).join('\n') + '\n</head>');
}

// What a page says: title, description and main text, without markup, link lists (<nav class="rel">) or the shared top and foot.
// Changing a menu, a style or a link list is not a change to the page, so it must not give the page a new date.
const contentOf = (html) => [pageTitle(html), pageDescription(html), (pick(html, /<main\b[^>]*>([\s\S]*?)<\/main>/) || html.replace(/<script\b[\s\S]*?<\/script>/g, ' ')).replace(/<nav class="rel"[\s\S]*?<\/nav>/g, ' ').replace(/<img\b[^>]*\bsrc="([^"]*)"[^>]*>/g, ' $1 ').replace(/<[^>]*>/g, ' ')].join('\n').replace(/\s+/g, ' ').trim();

// One hash per public page. `extra` adds pages that are not files (the per-AI guides are built from data): { '/guides/claude': '<its html>' }.
export function pageHashes(publicDir, extra = {}) {
  const sha = (x) => 'c1:' + crypto.createHash('sha256').update(contentOf(String(x))).digest('hex').slice(0, 32);
  const out = {};
  for (const [u, file] of Object.entries(PAGE_FILES)) { try { out[u] = sha(fs.readFileSync(path.join(publicDir, file), 'utf8')); } catch { /* missing page */ } }
  for (const [u, text] of Object.entries(extra)) out[u] = sha(text);
  return out;
}

// The day each page last changed, for the sitemap. A page keeps its date until its own words are different, so a deploy that
// touches nothing on a page does not claim it did. The first run dates every page that day.
// `baseline` holds each page's hash from the last release that stored a different kind of hash: a page that still matches it
// has not changed since, so it keeps the date it already had.
export function pageDates({ db, hashes, baseline = {}, today = new Date().toISOString().slice(0, 10) }) {
  db.run('CREATE TABLE IF NOT EXISTS site_meta (k TEXT PRIMARY KEY, v TEXT)');
  let before = {};
  try { before = JSON.parse(db.get("SELECT v FROM site_meta WHERE k = 'page_dates'")?.v || '{}') || {}; } catch { before = {}; }
  const same = (u, h) => before[u] && (before[u].h === h || (!String(before[u].h).startsWith('c1:') && baseline[u] === h));
  const now = Object.fromEntries(Object.entries(hashes).map(([u, h]) => [u, { h, d: same(u, h) ? before[u].d : today }]));
  db.run("INSERT INTO site_meta (k, v) VALUES ('page_dates', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", JSON.stringify(now));
  return Object.fromEntries(Object.entries(now).map(([u, x]) => [u, x.d]));
}
