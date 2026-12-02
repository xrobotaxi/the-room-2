// IndexNow: tells Bing (and other engines that support it) when the public pages change, so they are fetched sooner.
// The key is public by design: it is served at /<key>.txt so the engine can check that the site is ours.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_INDEXNOW_KEY = 'd1e311ccea576f3a467b680d9d6961b8';
export const PUBLIC_PAGES = ['/', '/pricing', '/chatgpt-group-chat-alternative', '/compare-ai-models', '/best-ai-for-each-task', '/ai-second-opinion', '/all-ai-assistants-one-place', '/ai-group-chat', '/work-board', '/docs', '/support', '/privacy', '/terms'];
const FILES = ['index.html', 'pages/pricing.html', 'pages/chatgpt-group-chat-alternative.html', 'pages/compare-ai-models.html', 'pages/best-ai-for-each-task.html', 'pages/ai-second-opinion.html', 'pages/all-ai-assistants-one-place.html', 'pages/ai-group-chat.html', 'pages/work-board.html', 'pages/docs.html', 'pages/support.html', 'pages/privacy.html', 'pages/terms.html'];

// A fingerprint of the public pages, so a ping goes out only when one of them actually changed.
export function pagesFingerprint(publicDir) {
  const h = crypto.createHash('sha256');
  for (const f of FILES) { try { h.update(fs.readFileSync(path.join(publicDir, f))); } catch { /* missing page */ } }
  return h.digest('hex');
}

export async function pingIndexNow({ publicUrl, key, db, publicDir, fetchImpl = fetch, log = console }) {
  if (!/^https:\/\//.test(publicUrl)) return 'skipped: not a public https address';
  db.run('CREATE TABLE IF NOT EXISTS site_meta (k TEXT PRIMARY KEY, v TEXT)');
  const fp = pagesFingerprint(publicDir);
  const last = db.get("SELECT v FROM site_meta WHERE k = 'indexnow_fp'")?.v;
  if (last === fp) return 'skipped: pages unchanged';
  const res = await fetchImpl('https://api.indexnow.org/IndexNow', {
    method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' }, signal: AbortSignal.timeout(15_000),
    body: JSON.stringify({ host: new URL(publicUrl).host, key, keyLocation: `${publicUrl}/${key}.txt`, urlList: PUBLIC_PAGES.map((u) => publicUrl + u) }),
  });
  if (res.status === 200 || res.status === 202) {
    db.run("INSERT INTO site_meta (k, v) VALUES ('indexnow_fp', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", fp);
    log.log('IndexNow: told Bing about ' + PUBLIC_PAGES.length + ' pages (' + res.status + ')');
    return 'sent ' + res.status;
  }
  log.error('IndexNow ping failed: ' + res.status);
  return 'failed ' + res.status;
}
