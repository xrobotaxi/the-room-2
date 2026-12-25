// IndexNow: tells Bing (and other engines that support it) when the public pages change, so they are fetched sooner.
// The key is public by design: it is served at /<key>.txt so the engine can check that the site is ours.
import crypto from 'node:crypto';
import { PUBLIC_PAGES, pageHashes } from './pages.js';

export { PUBLIC_PAGES, pageHashes };

export const DEFAULT_INDEXNOW_KEY = 'd1e311ccea576f3a467b680d9d6961b8';

// A fingerprint of all of them together (kept for the tests and the log).
export function pagesFingerprint(publicDir, extra = {}) {
  return crypto.createHash('sha256').update(JSON.stringify(pageHashes(publicDir, extra))).digest('hex');
}

export async function pingIndexNow({ publicUrl, key, db, publicDir, extra = {}, fetchImpl = fetch, log = console }) {
  if (!/^https:\/\//.test(publicUrl)) return 'skipped: not a public https address';
  db.run('CREATE TABLE IF NOT EXISTS site_meta (k TEXT PRIMARY KEY, v TEXT)');
  const now = pageHashes(publicDir, extra);
  let before = {};
  try { before = JSON.parse(db.get("SELECT v FROM site_meta WHERE k = 'indexnow_pages'")?.v || '{}') || {}; } catch { before = {}; }
  // Only new or changed pages are sent. The first run after this was added has nothing stored, so it sends them all once.
  const changed = Object.keys(now).filter((u) => before[u] !== now[u]);
  if (!changed.length) return 'skipped: pages unchanged';
  const res = await fetchImpl('https://api.indexnow.org/IndexNow', {
    method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' }, signal: AbortSignal.timeout(15_000),
    body: JSON.stringify({ host: new URL(publicUrl).host, key, keyLocation: `${publicUrl}/${key}.txt`, urlList: changed.map((u) => publicUrl + u) }),
  });
  if (res.status === 200 || res.status === 202) {
    db.run("INSERT INTO site_meta (k, v) VALUES ('indexnow_pages', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", JSON.stringify(now));
    log.log(`IndexNow: told Bing about ${changed.length} new or changed page${changed.length === 1 ? '' : 's'} of ${Object.keys(now).length} (${res.status}): ${changed.join(' ')}`);
    return 'sent ' + res.status;
  }
  log.error('IndexNow ping failed: ' + res.status);
  return 'failed ' + res.status;
}
