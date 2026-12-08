// Apple Music for the Neon Coast radio. The browser's MusicKit needs a "developer token": a short-lived signed token made here from the
// MusicKit .p8 key (ES256, tied to this site's address). It is off until MUSICKIT_KEY_ID and MUSICKIT_PRIVATE_KEY are set; the Team ID is APPLE_TEAM_ID.
// The key never leaves the server. Listeners sign in to their own Apple Music in the browser, so each plays through their own subscription.
import crypto from 'node:crypto';

const b64u = (buf) => Buffer.from(buf).toString('base64url');
const TTL_S = 12 * 3600;

export function createMusicKit(cfg) {
  const enabled = () => !!(cfg.appleTeamId && cfg.musicKitKeyId && cfg.musicKitPrivateKey);
  // Forgiving about how the key was pasted: quotes, \n typed as text, one long line, spaces or Windows line breaks all work.
  const pem = () => {
    const raw = String(cfg.musicKitPrivateKey).replace(/\\n/g, '\n').replace(/["']/g, '');
    const body = raw.replace(/-----[A-Z ]+-----/g, '').replace(/\s+/g, '');
    return `-----BEGIN PRIVATE KEY-----\n${body.match(/.{1,64}/g)?.join('\n') || ''}\n-----END PRIVATE KEY-----\n`;
  };
  const cache = new Map(); // origin -> { value, exp }
  function developerToken(origin, now = Date.now()) {
    const hit = cache.get(origin);
    if (hit && hit.exp > now + 600_000) return hit.value;
    const iat = Math.floor(now / 1000), exp = iat + TTL_S;
    const head = b64u(JSON.stringify({ alg: 'ES256', kid: cfg.musicKitKeyId, typ: 'JWT' }));
    const body = b64u(JSON.stringify({ iss: cfg.appleTeamId, iat, exp }));
    const sig = crypto.sign('sha256', Buffer.from(head + '.' + body), { key: pem(), dsaEncoding: 'ieee-p1363' });
    const value = head + '.' + body + '.' + b64u(sig);
    cache.set(origin, { value, exp: exp * 1000 });
    return value;
  }
  return { enabled, developerToken };
}
