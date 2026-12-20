// Outbound HTTPS POST used for doorbells and event callbacks.
// Rules: HTTPS only, public addresses only, no redirects, bounded time and size.
// The address is resolved and checked once, then the connection is pinned to it.
import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';

export class OutboundError extends Error {
  constructor(reason) { super(reason); this.reason = reason; }
}

export function isPrivateAddress(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
      (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19));
  }
  const v6 = ip.toLowerCase();
  const mapped = v6.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateAddress(mapped[1]);
  return v6 === '::' || v6 === '::1' || /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6) || v6.startsWith('ff');
}

export async function safePost(urlString, { headers = {}, body = '', timeoutMs = 10_000, method = 'POST', maxBytes = 65_536, binary = false } = {}, { allowPrivate = false } = {}) {
  // Media answers (a made picture or a short clip) are the largest thing ever read: 24 MB at most.
  const cap = Math.min(Math.max(Number(maxBytes) || 65_536, 65_536), 24_000_000); // a caller may ask for more room for one known-large answer, never without a limit
  let url;
  try { url = new URL(urlString); } catch { throw new OutboundError('bad_url'); }
  if (url.username || url.password) throw new OutboundError('bad_url');
  if (url.protocol !== 'https:' && !(allowPrivate && url.protocol === 'http:')) throw new OutboundError('not_https');

  const host = url.hostname.replace(/^\[|\]$/g, '');
  let addresses;
  if (net.isIP(host)) addresses = [{ address: host, family: net.isIP(host) }];
  else {
    try { addresses = await dns.lookup(host, { all: true }); } catch { throw new OutboundError('dns_failed'); }
  }
  if (!addresses.length) throw new OutboundError('dns_failed');
  if (!allowPrivate && addresses.some((a) => isPrivateAddress(a.address))) throw new OutboundError('private_address');
  const pinned = addresses[0];

  const mod = url.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const req = mod.request({
      protocol: url.protocol,
      hostname: host,
      port: url.port || undefined,
      path: url.pathname + url.search,
      method,
      headers: method === 'GET' ? { ...headers } : { ...headers, 'content-length': Buffer.byteLength(body) },
      servername: net.isIP(host) ? undefined : host,
      lookup: (_h, opts, cb) => (opts && opts.all
        ? cb(null, [{ address: pinned.address, family: pinned.family }])
        : cb(null, pinned.address, pinned.family)),
      timeout: timeoutMs,
    }, (res) => {
      const chunks = [];
      let size = 0;
      res.on('data', (c) => { size += c.length; if (size <= cap) chunks.push(c); });
      res.on('end', () => { const buf = Buffer.concat(chunks); resolve(binary ? { status: res.statusCode, text: '', buf, cut: size > cap, location: res.headers.location || null } : { status: res.statusCode, text: buf.toString('utf8') }); });
      res.on('error', () => reject(new OutboundError('network')));
    });
    req.on('timeout', () => req.destroy(new OutboundError('timeout')));
    req.on('error', (e) => reject(e instanceof OutboundError ? e : new OutboundError('network')));
    req.end(method === 'GET' ? undefined : body);
  });
}

// Same rules as safePost, for a GET (used to read a usage number from a provider).
export const safeGet = (urlString, opts = {}, flags = {}) => safePost(urlString, { ...opts, method: 'GET' }, flags);
