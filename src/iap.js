// App Store purchases. The iPhone app hands over the signed record Apple gives it for a subscription (a "JWS"); this file
// checks that Apple really signed it and reads what was bought. Nothing here talks to Apple: the record carries Apple's own
// certificates, and the chain is checked up to Apple's root certificate, known by its fingerprint.
import crypto from 'node:crypto';

// SHA-256 fingerprint of "Apple Root CA - G3", the root every StoreKit record chains to. Can be replaced with APPLE_ROOT_SHA256.
export const APPLE_ROOT_G3 = '63343ABFB89A6A03EBB57E9B3F5FA7BE7C4F5C756F3017B3A8C488C3653E9179';

export class IapError extends Error {}
// Apple's markers, as they appear inside a certificate: 1.2.840.113635.100.6.11.1 (App Store receipt signing) and 1.2.840.113635.100.6.2.1 (Apple's developer intermediate).
const OID_STORE_LEAF = Buffer.from('060a2a864886f76364060b01', 'hex'), OID_WWDR = Buffer.from('060a2a864886f763640602 01'.replace(/ /g, ''), 'hex');
const b64url = (s) => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');

// Returns what the record says: { bundleId, productId, originalTransactionId, transactionId, expires, revoked, environment }.
// `trustXcode` accepts records made by Xcode's own test store (signed by Xcode, not Apple): for testing accounts only.
export function readTransaction(jws, { rootSha256 = APPLE_ROOT_G3, now = Date.now(), trustXcode = false } = {}) {
  const parts = String(jws || '').split('.');
  if (parts.length !== 3 || String(jws).length > 20_000) throw new IapError('not a purchase record');
  let head, body;
  try { head = JSON.parse(b64url(parts[0]).toString('utf8')); body = JSON.parse(b64url(parts[1]).toString('utf8')); } catch { throw new IapError('not a purchase record'); }
  const xcode = body?.environment === 'Xcode';
  if (!(xcode && trustXcode)) {
    if (head?.alg !== 'ES256' || !Array.isArray(head.x5c) || head.x5c.length !== 3) throw new IapError('not signed by Apple');
    let certs;
    try { certs = head.x5c.map((c) => new crypto.X509Certificate(Buffer.from(c, 'base64'))); } catch { throw new IapError('not signed by Apple'); }
    const at = new Date(now);
    for (let i = 0; i < certs.length; i++) {
      if (new Date(certs[i].validFrom) > at || new Date(certs[i].validTo) < at) throw new IapError('certificate out of date');
      const issuer = certs[i + 1] || certs[i]; // the last one signs itself
      if (!certs[i].verify(issuer.publicKey)) throw new IapError('not signed by Apple');
    }
    // Leaf, Apple's intermediate, Apple's root: the two above the leaf must be certificate authorities and the leaf must not be.
    if (certs[0].ca || !certs[1].ca || !certs[2].ca) throw new IapError('not signed by Apple');
    const root = certs[certs.length - 1].fingerprint256.replace(/:/g, '').toUpperCase();
    if (root !== String(rootSha256).replace(/[^0-9a-f]/gi, '').toUpperCase()) throw new IapError('not signed by Apple');
    // Under Apple's real root, only the App Store's own signing certificate counts: Apple marks it, and the intermediate above it.
    if (root === APPLE_ROOT_G3 && !(certs[0].raw.includes(OID_STORE_LEAF) && certs[1].raw.includes(OID_WWDR))) throw new IapError('not signed by Apple');
    const ok = crypto.verify('sha256', Buffer.from(parts[0] + '.' + parts[1]), { key: certs[0].publicKey, dsaEncoding: 'ieee-p1363' }, b64url(parts[2]));
    if (!ok) throw new IapError('not signed by Apple');
  }
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  return { bundleId: String(body.bundleId || ''), productId: String(body.productId || ''), originalTransactionId: String(body.originalTransactionId || body.transactionId || ''),
    transactionId: String(body.transactionId || ''), expires: num(body.expiresDate), purchased: num(body.purchaseDate), revoked: Boolean(body.revocationDate), environment: String(body.environment || 'Production') };
}
