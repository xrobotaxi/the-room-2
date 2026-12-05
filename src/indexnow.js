// IndexNow: tells Bing (and other engines that support it) when the public pages change, so they are fetched sooner.
// The key is public by design: it is served at /<key>.txt so the engine can check that the site is ours.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_INDEXNOW_KEY = 'd1e311ccea576f3a467b680d9d6961b8';
export const PUBLIC_PAGES = ['/', '/pricing', '/chatgpt-group-chat-alternative', '/compare-ai-models', '/best-ai-for-each-task', '/ai-second-opinion', '/all-ai-assistants-one-place', '/ai-group-chat', '/work-board', '/ai-chat-room', '/group-chat-chatgpt-claude-gemini', '/rooms/ai-debate', '/rooms/ai-board-meeting', '/rooms/ai-brainstorm', '/rooms/ai-homework-help', '/docs', '/support', '/privacy', '/terms'];
const FILES = ['index.html', 'pages/pricing.html', 'pages/chatgpt-group-chat-alternative.html', 'pages/compare-ai-models.html', 'pages/best-ai-for-each-task.html', 'pages/ai-second-opinion.html', 'pages/all-ai-assistants-one-place.html', 'pages/ai-group-chat.html', 'pages/work-board.html', 'pages/ai-chat-room.html', 'pages/group-chat-chatgpt-claude-gemini.html', 'pages/rooms/ai-debate.html', 'pages/rooms/ai-board-meeting.html', 'pages/rooms/ai-brainstorm.html', 'pages/rooms/ai-homework-help.html', 'pages/docs.html', 'pages/support.html', 'pages/privacy.html', 'pages/terms.html'];

// One hash per public page, so a ping names only the pages that actually changed. `extra` adds pages that are not files
// (the per-AI guides are built from data): { '/guides/claude': '<its html>' }.
export function pageHashes(publicDir, extra = {}) {
  const sha = (x) => crypto.createHash('sha256').update(x).digest('hex').slice(0, 32);
  const out = {};
  PUBLIC_PAGES.forEach((u, i) => { try { out[u] = sha(fs.readFileSync(path.join(publicDir, FILES[i]))); } catch { /* missing page */ } });
  for (const [u, text] of Object.entries(extra)) out[u] = sha(String(text));
  return out;
}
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
