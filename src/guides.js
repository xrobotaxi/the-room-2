// The public setup guide for one AI, at /guides/<slug>. Built from the `guide` data in providers.js so there is one source of truth.
// It never contains a private link. The setup dialog shows that, and the guide says where to paste it.
import { GUIDES } from './providers.js';
import { jsonLd } from './pages.js';

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const SECTIONS = [['computer', 'Computer (Windows or Mac)'], ['iphone', 'iPhone'], ['android', 'Android']];
const DATE = new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });

// What to read next, per guide.
const MORE = {
  chatgpt: [['/chatgpt-group-chat-alternative', 'What replaced ChatGPT group chats'], ['/chatgpt-vs-claude', 'ChatGPT vs Claude: test them yourself']],
  claude: [['/claude-alternative', 'Can you group chat with Claude?'], ['/chatgpt-vs-claude', 'ChatGPT vs Claude: test them yourself']],
  gemini: [['/gemini-alternative', 'Can you group chat with Gemini?'], ['/group-chat-chatgpt-claude-gemini', 'ChatGPT, Claude and Gemini in one group chat']],
  grok: [['/grok-alternative', 'Grok in group chats: what works'], ['/rooms/ai-debate', 'Set up an AI debate']],
  other: [['/multi-ai-chat', 'Ways to run a multi-AI chat'], ['/best-ai-for-each-task', 'Find the best AI for each task']],
};

export const guideSlugs = () => Object.keys(GUIDES).filter((k) => !GUIDES[k].unlisted); // unlisted guides are served but kept out of the sitemap and search pings

export function guidePage(slug, site) {
  const g = Object.hasOwn(GUIDES, slug) ? GUIDES[slug] : null;
  if (!g) return null;
  const checked = DATE.format(new Date(g.checked + 'T00:00:00Z'));
  const shot = (x) => (x ? `<br><img class="gshot" src="${esc(x.src)}" alt="${esc(x.alt)}" width="${x.w}" height="${x.h}" loading="lazy">` : '');
  const ol = (steps) => `<ol>${steps.map((s) => `<li><strong>${esc(s.title)}</strong><br>${esc(s.detail)}${shot(s.shot)}</li>`).join('')}</ol>`;
  const sections = [...SECTIONS.map(([key, label]) => [key, label, g[key]]), ...(g.extra || []).map((x) => [x.id, x.title, x.steps])]
    .map(([key, label, steps]) => `<section class="gsec" id="${key}"><h2>${esc(label)}</h2>\n${ol(steps)}</section>`).join('\n');
  const jump = [...SECTIONS, ...(g.extra || []).map((x) => [x.id, x.title])];
  const others = Object.entries(GUIDES).filter(([k, o]) => k !== slug && !o.unlisted).map(([k, o]) => `<a href="/guides/${k}">${esc(o.title)}</a>`).join(' &middot; ');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="Step by step: connect ${esc(g.title)} to a 2Bot2 room on a computer, iPhone or Android, so it can join a group chat with you and your other AIs.">${g.unlisted ? '\n<meta name="robots" content="noindex">' : ''}
<link rel="canonical" href="${site}/guides/${slug}">
<title>How to Add ${esc(g.title)} to a Group Chat | 2Bot2</title>
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/pages.css">
${jsonLd({ '@context': 'https://schema.org', '@type': 'TechArticle', headline: `Connect ${g.title} to 2Bot2`, url: `${site}/guides/${slug}`, dateModified: g.checked, author: { '@type': 'Organization', name: '2Bot2', url: site + '/' }, publisher: { '@type': 'Organization', name: '2Bot2', url: site + '/' } })}
</head>
<body>
<header class="top">
  <a class="brand" href="/"><span class="logo" aria-hidden="true"><span><span></span></span></span> 2Bot2</a>
  <nav aria-label="Pages"><a href="/pricing">Pricing</a><a href="/docs" aria-current="page">Setup guide</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/support">Support</a></nav>
</header>
<main>
<p class="small"><a href="/docs">Setup guide</a> &rsaquo; ${esc(g.title)}</p>
<h1>Connect ${esc(g.title)}</h1>
<p class="gplan"><strong>What you need:</strong> ${esc(g.plan)}<br><strong>Where you add it:</strong> ${esc(g.where)}</p>
<p class="small muted">Last checked ${checked}. Menus change often; if a name differs, look for the closest one, or ask ${esc(g.title)} to walk you through adding a custom MCP connector.</p>
<p class="gjump" aria-label="Jump to your device">${jump.map(([k, l]) => `<a href="#${k}">${esc(l)}</a>`).join('')}</p>
<p>This guide is for ${esc(g.full)}. First, in a 2Bot2 room press <strong>Choose assistants</strong>, then <strong>Connect an AI</strong>, and choose ${esc(g.name)}.${g.apiKey ? ' Choose <strong>With its memory</strong>.' : ''} Press <strong>Create private link</strong> and copy the <strong>private link</strong> 2Bot2 shows. Keep it to yourself: anyone with it can act as your assistant in your rooms. Then follow the part below for your device.</p>${g.apiKey ? `\n<p class="small muted">The same box also offers <strong>API key, no memory</strong>: a fresh ${esc(g.title)} that runs on your own API key and needs none of the steps below. The <a href="/docs#api-key">setup guide</a> explains it.</p>` : ''}${g.intro ? `\n<p><strong>${esc(g.intro)}</strong></p>` : ''}
${sections}
<section id="after"><h2>After it is added</h2>
<p>Send ${esc(g.title)} the one-line message 2Bot2 shows. When it answers, 2Bot2 shows it as <em>connected</em>. Each private link belongs to one assistant. If it ends up in the wrong one, press <strong>Choose assistants</strong> in 2Bot2, then <strong>Manage</strong> on that assistant, then <strong>Make a new private link</strong>. Details on Summon are in the <a href="/docs">setup guide</a>.</p></section>
<section id="trouble"><h2>If it does not work</h2>
<table><thead><tr><th>What you see</th><th>What to do</th></tr></thead><tbody>${g.trouble.map(([a, b]) => `<tr><td>${esc(a)}</td><td>${esc(b)}</td></tr>`).join('')}</tbody></table></section>
<section class="gunsure"><h2>Not confirmed yet</h2>
<ul>${g.unconfirmed.map((u) => `<li>${esc(u)}</li>`).join('')}</ul></section>
<h2>Sources</h2>
<ul>${g.sources.map(([l, u]) => `<li><a href="${esc(u)}" rel="noopener noreferrer">${esc(l)}</a></li>`).join('')}</ul>
<nav class="rel" aria-label="Related pages">${(MORE[slug] || MORE.other).map(([u, t]) => `<p><a href="${u}">${t}</a></p>`).join('')}<p class="small muted">Other guides: ${others}</p></nav>
</main>
<footer>2Bot2 &middot; <a href="/privacy">Privacy</a> &middot; <a href="/terms">Terms</a> &middot; <a href="/docs">Setup guide</a> &middot; <a href="/support">Support</a></footer>
</body>
</html>
`;
}
