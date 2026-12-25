// Web page reader: lets an AI in a room open a public link and get the page as plain text.
// It is built in, so it costs nothing and needs no outside service or key. The care here is all about safety:
// the server must never be talked into fetching something private (its own network, cloud metadata, localhost),
// so every hop is resolved first, checked, and then connected to at exactly the address that was checked.
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';

export class ReadError extends Error {}
const MAX_BYTES = 1_500_000, MAX_CHARS = 12_000, KEEP_CHARS = 40_000, TIMEOUT_MS = 8000, MAX_HOPS = 4;

// True for any address a public web page cannot live at.
export function isPrivateAddress(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
  }
  if (net.isIPv6(ip)) {
    const x = ip.toLowerCase();
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(x);
    if (mapped) return isPrivateAddress(mapped[1]);
    return x === '::' || x === '::1' || x.startsWith('fc') || x.startsWith('fd') || x.startsWith('fe8') || x.startsWith('fe9') || x.startsWith('fea') || x.startsWith('feb')
      || x.startsWith('ff') || x.startsWith('::ffff:') || x.startsWith('64:ff9b:') || x.startsWith('2001:db8');
  }
  return true;
}

function checkUrl(raw) {
  let u;
  try { u = new URL(String(raw ?? '').trim()); } catch { throw new ReadError('That is not a web address. Give the full link, starting with https://'); }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new ReadError('Only http and https links can be read.');
  if (u.username || u.password) throw new ReadError('Links with a sign-in built into them cannot be read.');
  if (u.port && !['80', '443'].includes(u.port)) throw new ReadError('Only pages on the standard web ports can be read.');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal') || !host.includes('.') && !net.isIP(host)) throw new ReadError('That address is not on the public web.');
  if (net.isIP(host) && isPrivateAddress(host)) throw new ReadError('That address is not on the public web.');
  u.hash = '';
  return u;
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', copy: '©', reg: '®', trade: '™' };
const unent = (s) => s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
  if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) && n > 31 && n < 0x10ffff ? String.fromCodePoint(n) : ' '; }
  return ENT[e.toLowerCase()] ?? m;
});
// A page's readable text: scripts, styles and navigation chrome dropped, block tags turned into line breaks.
export function htmlToText(html) {
  // One pass over the page, cut into text and tags, so a page of unclosed tags or comments cannot make this slow.
  html = String(html);
  const SKIP = new Set(['script', 'style', 'noscript', 'svg', 'template', 'iframe', 'head', 'nav', 'footer', 'form']);
  const BREAK = new Set(['p', 'div', 'section', 'article', 'ul', 'ol', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'tr', 'table', 'blockquote', 'pre', 'header', 'main', 'aside', 'dd', 'dt']);
  const toks = []; // [kind, value]: 't' text, 'o' opening tag name, 'c' closing tag name
  for (let i = 0; i < html.length;) {
    const lt = html.indexOf('<', i);
    if (lt < 0) { toks.push(['t', html.slice(i)]); break; }
    if (lt > i) toks.push(['t', html.slice(i, lt)]);
    if (html.startsWith('<!--', lt)) { const e = html.indexOf('-->', lt + 4); if (e < 0) { toks.push(['t', html.slice(lt)]); break; } toks.push(['t', ' ']); i = e + 3; continue; }
    const gt = html.indexOf('>', lt + 1);
    if (gt < 0) { toks.push(['t', html.slice(lt)]); break; }
    const m = /^<(\/?)([a-zA-Z][a-zA-Z0-9]*)/.exec(html.slice(lt, Math.min(gt, lt + 40)));
    toks.push(m ? [m[1] ? 'c' : 'o', m[2].toLowerCase()] : ['t', gt > lt + 1 ? ' ' : '<>']);
    i = gt + 1;
  }
  const lastClose = {}; toks.forEach((t, i) => { if (t[0] === 'c') lastClose[t[1]] = i; });
  let title = '', out = '';
  const ti = toks.findIndex((t) => t[0] === 'o' && t[1] === 'title');
  if (ti >= 0 && lastClose.title > ti) for (let j = ti + 1; !(toks[j][0] === 'c' && toks[j][1] === 'title'); j++) if (toks[j][0] === 't') title += toks[j][1];
  for (let i = 0; i < toks.length; i++) {
    const [k, v] = toks[i];
    if (k === 't') { out += v; continue; }
    if (k === 'o' && SKIP.has(v) && lastClose[v] > i) { while (!(toks[i][0] === 'c' && toks[i][1] === v)) i++; out += ' '; continue; }
    if (k === 'o' && (v === 'br' || v === 'hr')) out += '\n';
    else if (k === 'c' && BREAK.has(v)) out += '\n';
    else if (k === 'o' && v === 'li') out += '\n- ';
    else if (k === 'o' && /^h[1-6]$/.test(v)) out += '\n\n';
    else out += ' ';
  }
  title = unent(title.replace(/\s+/g, ' ').trim()).slice(0, 200);
  const s = unent(out).replace(/[ \t\f\v\u00a0]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return { title, text: s };
}

export function createReader({ lookup, request, now = Date.now } = {}) {
  const resolve = lookup || ((host) => dns.promises.lookup(host, { all: true, verbatim: true }));
  // One request to one already-checked address. The lookup override pins the connection to it, so a second DNS answer cannot redirect it.
  const fetchOnce = request || ((u, addr) => new Promise((res, rej) => {
    const mod = u.protocol === 'https:' ? https : http;
    const rq = mod.request(u, { method: 'GET', timeout: TIMEOUT_MS, lookup: (h, o, cb) => (o && o.all ? cb(null, [{ address: addr.address, family: addr.family }]) : cb(null, addr.address, addr.family)),
      headers: { 'user-agent': '2Bot2-reader/1.0 (+https://2bot2.com/support)', accept: 'text/html,text/plain,application/xhtml+xml,application/json;q=0.8,*/*;q=0.1', 'accept-language': 'en' } }, (r) => {
      const chunks = []; let size = 0;
      r.on('data', (c) => { size += c.length; if (size > MAX_BYTES) { r.destroy(); res({ status: r.statusCode, headers: r.headers, body: Buffer.concat(chunks), cut: true }); } else chunks.push(c); });
      r.on('end', () => res({ status: r.statusCode, headers: r.headers, body: Buffer.concat(chunks) }));
      r.on('error', rej);
    });
    rq.on('timeout', () => rq.destroy(new ReadError('The page took too long to answer.')));
    rq.on('error', rej); rq.end();
  }));
  const cache = new Map(); // url -> { at, out }

  // max: how much text to hand back (12,000 characters unless the caller asks for more, 40,000 at most).
  const cutTo = (out, max) => ({ ...out, text: out.text.slice(0, max), truncated: out.text.length > max || out.truncated });
  async function read(raw, { max = MAX_CHARS } = {}) {
    max = Math.min(max, KEEP_CHARS);
    let u = checkUrl(raw);
    const key = u.href, hit = cache.get(key);
    if (hit && now() - hit.at < 5 * 60_000) return cutTo(hit.out, max);
    for (let hop = 0; hop <= MAX_HOPS; hop++) {
      const host = u.hostname.replace(/^\[|\]$/g, '');
      let addrs;
      try { addrs = net.isIP(host) ? [{ address: host, family: net.isIPv6(host) ? 6 : 4 }] : await resolve(host); } catch { throw new ReadError(`Could not find ${host}.`); }
      if (!addrs?.length || addrs.some((a) => isPrivateAddress(a.address))) throw new ReadError('That address is not on the public web.');
      let r;
      try { r = await fetchOnce(u, addrs[0]); } catch (e) { throw e instanceof ReadError ? e : new ReadError(`Could not reach ${host}.`); }
      if (r.status >= 300 && r.status < 400 && r.headers.location) { u = checkUrl(new URL(r.headers.location, u).href); continue; }
      if (r.status === 401 || r.status === 403) throw new ReadError(`${host} does not let this page be read without signing in (${r.status}).`);
      if (r.status === 404 || r.status === 410) throw new ReadError('That page does not exist.');
      if (r.status < 200 || r.status >= 300) throw new ReadError(`${host} answered with an error (${r.status}).`);
      const type = String(r.headers['content-type'] || '').toLowerCase();
      if (!/text\/|json|xml/.test(type)) throw new ReadError(`That link is not a page of text (${type.split(';')[0] || 'unknown type'}).`);
      const raw2 = r.body.toString('utf8');
      const { title, text } = /html|xml/.test(type) ? htmlToText(raw2) : { title: '', text: raw2.trim() };
      if (!text) throw new ReadError('The page has no readable text. It may need a browser to load.');
      const out = { url: u.href, title: title || null, text: text.slice(0, KEEP_CHARS), truncated: text.length > KEEP_CHARS || Boolean(r.cut), content_from: 'a public web page, not a participant of this room' };
      cache.set(key, { at: now(), out });
      if (cache.size > 200) cache.delete(cache.keys().next().value);
      return cutTo(out, max);
    }
    throw new ReadError('That link redirects too many times.');
  }
  return { read };
}
