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

// What every public page except the home page (which has its own) gets in its head: a share card, and its place in the site.
export function withShareTags(html, url, site, modified = '') {
  const title = pageTitle(html), about = pageDescription(html);
  if (url === '/' || !title || html.includes('property="og:title"')) return html;
  const name = plainText(title).replace(/\s+[|-]\s+2Bot2$/, '');
  const up = url.startsWith('/guides/') ? [['Setup guide', '/docs']] : [];
  const crumbs = [['2Bot2', '/'], ...up, [name, url]];
  const tags = [['property', 'og:type', url.startsWith('/guides/') ? 'article' : 'website'], ['property', 'og:site_name', '2Bot2'], ['property', 'og:url', site + url], ['property', 'og:title', title], ['property', 'og:description', about],
    ['property', 'og:image', site + '/logos/share.png'], ['property', 'og:image:width', '1200'], ['property', 'og:image:height', '630'], ['property', 'og:image:alt', '2Bot2: AI Chat Room for You and All Your AIs'],
    ['name', 'twitter:card', 'summary_large_image'], ['name', 'twitter:title', title], ['name', 'twitter:description', about], ['name', 'twitter:image', site + '/logos/share.png']];
  const ld = [{ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: crumbs.map(([n, u], i) => ({ '@type': 'ListItem', position: i + 1, name: n, item: site + u })) }];
  if (!html.includes('"@type":"WebPage"') && !html.includes('"TechArticle"')) ld.push({ '@context': 'https://schema.org', '@type': 'WebPage', name, description: plainText(about), url: site + url, ...(modified ? { dateModified: modified } : {}), isPartOf: { '@type': 'WebSite', name: '2Bot2', url: site + '/' } });
  return html.replace('</head>', () => tags.map(([k, n, v]) => `<meta ${k}="${n}" content="${v}">`).join('\n') + '\n' + ld.map(jsonLd).join('\n') + '\n</head>');
}

// One hash per public page, so a ping names only the pages that actually changed. `extra` adds pages that are not files
// (the per-AI guides are built from data): { '/guides/claude': '<its html>' }.
export function pageHashes(publicDir, extra = {}) {
  const sha = (x) => crypto.createHash('sha256').update(x).digest('hex').slice(0, 32);
  const out = {};
  for (const [u, file] of Object.entries(PAGE_FILES)) { try { out[u] = sha(fs.readFileSync(path.join(publicDir, file))); } catch { /* missing page */ } }
  for (const [u, text] of Object.entries(extra)) out[u] = sha(String(text));
  return out;
}

// The day each page last changed, for the sitemap. A page keeps its date until its own content is different, so a deploy that
// touches nothing on a page does not claim it did. The first run dates every page that day.
export function pageDates({ db, hashes, today = new Date().toISOString().slice(0, 10) }) {
  db.run('CREATE TABLE IF NOT EXISTS site_meta (k TEXT PRIMARY KEY, v TEXT)');
  let before = {};
  try { before = JSON.parse(db.get("SELECT v FROM site_meta WHERE k = 'page_dates'")?.v || '{}') || {}; } catch { before = {}; }
  const now = Object.fromEntries(Object.entries(hashes).map(([u, h]) => [u, before[u]?.h === h ? before[u] : { h, d: today }]));
  db.run("INSERT INTO site_meta (k, v) VALUES ('page_dates', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", JSON.stringify(now));
  return Object.fromEntries(Object.entries(now).map(([u, x]) => [u, x.d]));
}
