// Search over the public pages for AI agents: GET /.well-known/search?q=... answers in Markdown. It reads the same words the
// pages show, in memory, and nothing else: rooms, messages, files and accounts are never part of it.
export const SEARCH_PATH = '/.well-known/search';
const STOP = new Set('a an and are as at be but by can do does for from how i if in is it its me my of on or our so than that the their them then there they this to us was we what when where which who why will with you your 2bot2'.split(' '));
const stem = (w) => w.length > 4 ? w.replace(/(?:ies)$/, 'y').replace(/(?:ing|ed|es|s)$/, '').replace(/e$/, '') : w.length > 3 ? w.replace(/s$/, '') : w;
// Different words people use for the same thing. A "private link" is about connecting, not about privacy.
const SAME = Object.fromEntries(Object.entries({ price: 'cost costs pricing prices priced fee fees expensive cheap much', privacy: 'private safe secure security', support: 'help contact', people: 'person persons members users' }).flatMap(([to, from]) => from.split(' ').map((w) => [w, to])));
const words = (t) => (String(t).toLowerCase().normalize('NFKD').replace(/private (?:mcp )?(link)/g, '$1').match(/[\p{L}\p{N}]+/gu) || []).filter((w) => !STOP.has(w)).map((w) => stem(SAME[w] || w));
const plain = (md) => md.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*`]/g, '');

// pages: [{ url, title, about, md }] -> one entry per section, so an answer points at the part that matters.
export function buildIndex(pages) {
  const docs = [], df = new Map();
  for (const p of pages) {
    for (const part of p.md.split(/^(?=#{1,3} )/m)) {
      const m = /^#{1,3} (.+)\n?([\s\S]*)$/.exec(part); if (!m) continue;
      const heading = plain(m[1]).trim(), first = part.startsWith('# '), body = ((first ? p.about + '\n\n' : '') + m[2]).trim();
      if (!plain(body).trim()) continue;
      const tf = new Map(), add = (t, n) => { for (const w of words(t)) tf.set(w, (tf.get(w) || 0) + n); };
      add(plain(body), 1); add(heading, 4); add(p.title, 2);
      for (const w of tf.keys()) df.set(w, (df.get(w) || 0) + 1);
      docs.push({ about: new Set(words(p.title + ' ' + p.url.replace(/^https?:\/\/[^/]+/, ''))), url: p.url, title: p.title, heading: first ? '' : heading, body, tf, len: words(plain(body)).length });
    }
  }
  return { docs, df, avg: docs.reduce((n, d) => n + d.len, 0) / (docs.length || 1) };
}

export function search({ docs, df, avg }, q, limit = 6) {
  const terms = [...new Set(words(q))].slice(0, 16), perPage = new Map();
  const heads = new Set();
  return docs.map((d) => {
    let score = 0, hit = 0;
    for (const w of terms) { const f = d.tf.get(w); if (!f) continue; hit++; score += Math.log(1 + (docs.length - df.get(w) + 0.5) / (df.get(w) + 0.5)) * (f * 2.2) / (f + 1.2 * (0.25 + 0.75 * d.len / avg)); }
    return { d, score: terms.length ? score * (hit / terms.length) * (1 + terms.filter((w) => d.about.has(w)).length / terms.length) : 0 };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score)
    .filter(({ d }) => { const n = perPage.get(d.url) || 0; perPage.set(d.url, n + 1); return n < 2; })
    .filter(({ d }) => { const k = d.heading.toLowerCase(), again = k && heads.has(k); heads.add(k); return !again; }).slice(0, limit);
}

const clip = (s, n) => { if (s.length <= n) return s; const cut = s.slice(0, n), at = Math.max(cut.lastIndexOf('\n'), cut.lastIndexOf('. ') + 1); return cut.slice(0, at > n / 2 ? at : cut.lastIndexOf(' ')).trimEnd() + ' …'; };
export function resultsMarkdown(index, q, site) {
  const shown = q.replace(/[^\p{L}\p{N}\p{Zs}.,?!'@&+/-]/gu, ' ').replace(/\s+/g, ' ').trim(), found = search(index, q);
  const head = `# Search results\n\nQuery: ${shown || '(none)'}\n`;
  if (!found.length) return `${head}\nNothing on the public pages matches. Every page is listed at ${site}/llms.txt.\n`;
  return `${head}\n${found.map(({ d, score }, i) => `## ${i + 1}. ${d.title}${d.heading ? ': ' + d.heading : ''}\n\nSource: ${d.url}\nRelevance: ${score.toFixed(2)}\n\n${clip(d.body, 900)}\n`).join('\n')}`;
}

// How a page tells an agent that the search exists. The script offers the same search to an assistant inside the browser (WebMCP).
const fields = (site) => ({ instructions: 'To find something on 2Bot2, use this search instead of crawling pages. Send a question or keywords; results come back as Markdown with links.',
  endpoint: `${site}${SEARCH_PATH}?q={query}`, method: 'GET', documentation: `${site}/llms.txt` });
export const searchMeta = (site) => Object.entries(fields(site)).map(([k, v]) => `<meta name="agent:${k}" content="${v}">`).join('\n') + '\n<script src="/agent-tools.js" defer></script>\n';
export const searchFrontMatter = (site) => `---\nagent:\n${Object.entries(fields(site)).map(([k, v]) => `  ${k}: ${JSON.stringify(v)}`).join('\n')}\n---\n\n`;
