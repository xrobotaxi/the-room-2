// Small, dependency-free crypto helpers.
import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(crypto.scrypt);

export const rid = (prefix, bytes = 12) => prefix + crypto.randomBytes(bytes).toString('base64url');
export const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

export function safeEq(a, b) {
  const A = Buffer.from(String(a));
  const B = Buffer.from(String(b));
  return A.length === B.length && crypto.timingSafeEqual(A, B);
}

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(password, salt, 32, { N: 16384, r: 8, p: 1 });
  return `s1$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export async function checkPassword(password, stored) {
  const [tag, saltB64, hashB64] = String(stored).split('$');
  if (tag !== 's1' || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, 'base64');
  const got = await scrypt(password, Buffer.from(saltB64, 'base64'), expected.length, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(expected, got);
}

// AES-256-GCM box for secrets kept at rest (doorbell tokens, webhook signing secrets).
export function makeBox(keyB64) {
  // Normally 32 random bytes in base64. Any other secret of 32+ characters is
  // accepted and hashed down to a key, so a host-generated value always works.
  let key = Buffer.from(String(keyB64 || ''), 'base64');
  if (key.length !== 32) {
    if (String(keyB64 || '').length < 32) throw new Error('ROOMS_MASTER_KEY must be 32 random bytes in base64, or any secret of at least 32 characters');
    key = crypto.createHash('sha256').update(String(keyB64)).digest();
  }
  return {
    seal(value) {
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
      const ct = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), ct]).toString('base64');
    },
    open(sealed) {
      const buf = Buffer.from(sealed, 'base64');
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12));
      decipher.setAuthTag(buf.subarray(12, 28));
      return JSON.parse(Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString('utf8'));
    },
  };
}

// Standard Webhooks (https://www.standardwebhooks.com): HMAC-SHA256 over "id.timestamp.body".
export function validWhsec(secret) {
  if (typeof secret !== 'string' || !secret.startsWith('whsec_')) return false;
  const raw = Buffer.from(secret.slice(6), 'base64');
  return raw.length >= 24 && raw.length <= 64;
}

export function signWebhook(secret, id, timestamp, body) {
  const key = Buffer.from(secret.slice(6), 'base64');
  return 'v1,' + crypto.createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest('base64');
}

// Stable JSON for comparing subscription arguments.
export function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map((k) => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
  }
  return JSON.stringify(value ?? null);
}
