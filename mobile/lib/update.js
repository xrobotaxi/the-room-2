// Is there a newer version of the app? Two checks:
//  1. The App Store itself says what the newest version is (a gentle, dismissible notice).
//  2. 2Bot2's site says the oldest version still allowed (a full-screen "please update", used only if an old build would break).
import Constants from 'expo-constants';
import { getItem, setItem } from './store';
import { get } from './api';

export const BUNDLE_ID = 'com.twobot2.app';
export const current = () => Constants.expoConfig?.version || '0.0.0';
// 1 if a is newer than b, -1 if older, 0 if the same ("1.0.10" is newer than "1.0.9").
export function compareVersions(a, b) {
  const x = String(a || '0').split('.').map((n) => parseInt(n, 10) || 0); const y = String(b || '0').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(x.length, y.length, 3); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0 ? 1 : -1; }
  return 0;
}
const timed = async (url) => { const c = new AbortController(); const t = setTimeout(() => c.abort(), 6000); try { const r = await fetch(url, { signal: c.signal }); return r.ok ? await r.json() : null; } catch { return null; } finally { clearTimeout(t); } };

// Returns { required, latest, url }. Any failure means "nothing to show": a notice must never get in the way of the app.
export async function checkForUpdate() {
  const me = current();
  const out = { required: false, latest: null, url: null };
  let site = null; try { site = await get('/app-version'); } catch { /* offline: nothing to show */ }
  if (site?.min && compareVersions(me, site.min) < 0) out.required = true;
  const store = await timed(`https://itunes.apple.com/lookup?bundleId=${BUNDLE_ID}&country=us`);
  const hit = store?.results?.[0];
  if (hit?.version && compareVersions(hit.version, me) > 0) { out.latest = hit.version; out.url = hit.trackViewUrl || null; }
  // Owner-only test (APP_UPDATE_TEST on the site): pretend a newer version exists so the bar can be seen.
  if (site?.test && !out.latest) { out.latest = '9.9.9'; out.url = out.url || 'https://apps.apple.com/'; }
  if (!out.url && hit?.trackId) out.url = `https://apps.apple.com/app/id${hit.trackId}`;
  return out;
}

// The gentle notice comes back every 3 days if it was dismissed, and again right away when an even newer version appears.
const DAY = 86400000;
export async function shouldNudge(latest) {
  const seen = await getItem('update_nudge'); if (!seen) return true;
  const [v, t] = seen.split('|');
  return v !== latest || Date.now() - Number(t) > 3 * DAY;
}
export const dismissNudge = (latest) => setItem('update_nudge', `${latest}|${Date.now()}`);
