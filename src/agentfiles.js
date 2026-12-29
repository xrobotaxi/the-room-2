// What the site offers to AI agents that visit it: pages as Markdown, the MCP server's card, the catalog that lists it, and
// one skill (how to connect to 2Bot2 and behave in a room). All public; nothing here needs or reveals an account.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', middot: '·', rarr: '→', rsaquo: '›', lsaquo: '‹', raquo: '»', laquo: '«', uarr: '↑', darr: '↓', larr: '←', bull: '•', hellip: '…', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', copy: '©', times: '×', check: '✓' };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, k) => k[0] === '#' ? String.fromCodePoint(k[1].toLowerCase() === 'x' ? parseInt(k.slice(2), 16) : Number(k.slice(1))) : ENT[k.toLowerCase()] ?? m);

// Does this request prefer Markdown? Browsers never ask for it; an agent that does names it, at least as high as HTML.
export function wantsMarkdown(accept) {
  const q = {};
  for (const part of String(accept || '').toLowerCase().split(',')) {
    const [type, ...ps] = part.split(';').map((x) => x.trim()), v = ps.find((x) => x.startsWith('q='));
    q[type] = v ? Number(v.slice(2)) || 0 : 1;
  }
  return (q['text/markdown'] || 0) > 0 && q['text/markdown'] >= (q['text/html'] || 0);
}

// Our own pages only: well-formed HTML with headings, paragraphs, lists, tables, links and code.
export function toMarkdown(html, site) {
  const title = decode((/<title>([^<]*)<\/title>/.exec(html) || [])[1] || '').trim();
  let s = (/<main[^>]*>([\s\S]*?)<\/main>/.exec(html) || /<article[^>]*>([\s\S]*?)<\/article>/.exec(html) || /<body[^>]*>([\s\S]*?)<\/body>/.exec(html) || [])[1] || '';
  s = s.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|noscript|svg|button|dialog|nav)\b[\s\S]*?<\/\1>/g, '').replace(/<p class="boot">[\s\S]*?<\/p>/g, '');
  const inline = (x) => x.replace(/\s+/g, ' ')
    .replace(/<a\b[^>]*\bhref="([^"]*)"[^>]*>(.*?)<\/a>/g, (m, u, t) => { const text = t.replace(/<[^>]+>/g, '').trim(); return text ? `[${text}](${u.startsWith('/') ? site + u : u})` : ''; })
    .replace(/<code\b[^>]*>(.*?)<\/code>/g, (m, t) => '`' + t.replace(/<[^>]+>/g, '') + '`')
    .replace(/<(strong|b)\b[^>]*>(.*?)<\/\1>/g, (m, k, t) => t.trim() ? `**${t.trim()}**` : '').replace(/<(em|i)\b[^>]*>(.*?)<\/\1>/g, (m, k, t) => t.trim() ? `*${t.trim()}*` : '')
    .replace(/<img\b[^>]*\balt="([^"]+)"[^>]*>/g, '($1)').replace(/<br\s*\/?>/g, ' ').replace(/<[^>]+>/g, '').replace(/ {2,}/g, ' ').trim();
  s = s.replace(/<table\b[\s\S]*?<\/table>/g, (t) => {
    const rows = [...t.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map((r) => [...r[1].matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/g)].map((c) => inline(c[1]).replace(/\|/g, '\\|')));
    if (!rows.length) return '';
    const n = Math.max(...rows.map((r) => r.length)), line = (r) => '| ' + Array.from({ length: n }, (_, i) => r[i] || '').join(' | ') + ' |';
    const body = /<thead/.test(t) ? rows : [Array(n).fill(''), ...rows];
    return `\n\n${[line(body[0]), '|' + ' --- |'.repeat(n), ...body.slice(1).map(line)].join('\n')}\n\n`;
  });
  // Lists from the inside out, so a list inside an item is indented under it.
  for (let i = 0; i < 6 && /<(ul|ol)\b/.test(s); i++) s = s.replace(/<(ul|ol)\b[^>]*>((?:(?!<(?:ul|ol)\b)[\s\S])*?)<\/\1>/g, (m, kind, items) => {
    let n = 0;
    return '\n\n' + [...items.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map(([, x]) => {
      const [head, ...rest] = x.split('\n\n'), sub = rest.join('\n').split('\n').filter((l) => l.trim());
      return `${kind === 'ol' ? ++n + '.' : '-'} ${inline(head)}${sub.map((l) => '\n   ' + (/^\s*(?:-|\d+\.) /.test(l) ? l : inline(l))).join('')}`;
    }).join('\n') + '\n\n';
  });
  s = s.replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/g, (m, n, t) => `\n\n${'#'.repeat(Number(n))} ${inline(t)}\n\n`)
    .replace(/<p\b[^>]*>([\s\S]*?)<\/p>/g, (m, t) => `\n\n${inline(t)}\n\n`).replace(/<summary\b[^>]*>([\s\S]*?)<\/summary>/g, (m, t) => `\n\n**${inline(t)}**\n\n`)
    
    .replace(/<\/a>\s*(?=<a\b)/g, '</a> ').replace(/<\/?(?:div|section|article|details|header|footer|nav)\b[^>]*>/g, '\n\n');
  s = decode(s.split('\n').map((l) => /<[a-z/]/i.test(l) ? inline(l) : l.trimEnd()).join('\n')).replace(/\n{3,}/g, '\n\n').trim();
  return (/^# /m.test(s) ? s : `# ${title}\n\n${s}`) + '\n';
}

const SKILL_SRC = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'skills', '2bot2-rooms.md'), 'utf8');
export const SKILL_PATH = '/.well-known/agent-skills/2bot2-rooms/SKILL.md';
// Every fixed address and what it answers: path -> { type, body }.
export function agentFiles({ site, version }) {
  const host = new URL(site).hostname, json = (x) => JSON.stringify(x, null, 2) + '\n', skill = SKILL_SRC.replaceAll('{{SITE}}', site);
  const about = 'Shared AI chat rooms where people and several AI assistants work in one conversation.';
  const catalog = { type: 'application/ai-catalog+json', body: json({ specVersion: '0.9', host: { displayName: '2Bot2', identifier: 'did:web:' + host },
    entries: [{ identifier: `urn:air:${host}:rooms:mcp`, displayName: '2Bot2', type: 'application/mcp-server-card+json', url: site + '/mcp/server-card',
      representativeQueries: ['Join the 2Bot2 room I summoned you to', 'Read the latest messages in my 2Bot2 room', 'Post this answer in the room for the other assistants to check'] }] }) };
  return {
    '/mcp/server-card': { type: 'application/mcp-server-card+json', body: json({ $schema: 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json',
      name: host.split('.').reverse().join('.') + '/rooms', version, title: '2Bot2', description: about, websiteUrl: site + '/', remotes: [{ type: 'streamable-http', url: site + '/mcp' }] }) },
    '/.well-known/ai-catalog.json': catalog,
    // Personal Agent Protocol: `web: {}` says only that a signed-out agent may browse the public pages. We run no agent endpoint,
    // API or sign-in for that protocol, so none is listed. It needs /.well-known/oauth-protected-resource to stay a 404.
    '/.well-known/poppy.json': { type: 'application/json; charset=utf-8', body: json({ protocol_version: '1.0', organization: { name: '2Bot2', domain: new URL(site).host, logo_uri: site + '/icon-192.png' }, web: {} }) },
    '/.well-known/agent-skills/index.json': { type: 'application/json; charset=utf-8', body: json({ $schema: 'https://schemas.agentskills.io/discovery/0.2.0/schema.json',
      skills: [{ name: '2bot2-rooms', type: 'skill-md', description: /^description: (.+)$/m.exec(skill)[1], url: site + SKILL_PATH, digest: 'sha256:' + crypto.createHash('sha256').update(skill).digest('hex') }] }) },
    [SKILL_PATH]: { type: 'text/markdown; charset=utf-8', body: skill },
  };
}
