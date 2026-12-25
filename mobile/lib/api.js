// Talks to the 2Bot2 server. The server keeps you signed in with a session cookie; the app stores it safely and sends it back itself.
import { Platform } from 'react-native';
import { getItem, setItem, delItem } from './store';

const web = Platform.OS === 'web';
// The live site, unless a test address is given when the app is built (EXPO_PUBLIC_API_BASE). The browser preview talks to whatever served it.
export const SITE = 'https://2bot2.com';
export const BASE = process.env.EXPO_PUBLIC_API_BASE ?? (web ? '' : SITE);
const KEY = 'rooms_session';
let cookie = null;
export const loadCookie = async () => { cookie = web ? null : await getItem(KEY); return cookie; };
const keep = async (v) => { cookie = v; if (v) await setItem(KEY, v); else await delItem(KEY); };

// fetch fails only when the server could not be reached; the phone's own words for that ("Network request failed") do not help anyone.
const reach = (url, opts) => fetch(url, opts).catch(() => { throw new Error('No connection to 2Bot2. Check your internet and try again.'); });

export async function api(method, path, body) {
  const res = await reach(BASE + '/api' + path, {
    method, credentials: web ? 'include' : 'omit',
    // x-2bot2-client tells the server this is the app (Report, Block and the word filter apply only here).
    headers: { 'x-2bot2-client': 'app', ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!web) {
    const sc = res.headers.get('set-cookie');
    const m = sc && sc.match(/rooms_session=([^;,\s]*)/);
    if (m) await keep(m[1] ? `rooms_session=${m[1]}` : null);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data?.error?.message || '2Bot2 had a problem. Try again in a moment.'); e.status = res.status; throw e; }
  return data;
}
export const get = (p) => api('GET', p);
export const post = (p, b = {}) => api('POST', p, b);
export const del = (p) => api('DELETE', p, {});
export const signOut = async () => { try { await post('/logout'); } catch { /* already out */ } await keep(null); };

export const authHeaders = () => (cookie ? { cookie } : {});
export const MAX_FILE = 10 * 1024 * 1024;
// Sends one picture, video or file to a room, the same way the website does (the raw file as the body, its name and note in headers).
// quiet: a photo about to be edited or animated in a Plus chat, so the AI does not also answer the photo by itself.
export async function uploadFile(roomId, f, caption = '', quiet = false) {
  const tooBig = `${f.name} is over 10 MB, the most one file can be. Remove it, then send again.`;
  if (f.size && f.size > MAX_FILE) throw new Error(tooBig);
  const blob = await (await fetch(f.uri)).blob();
  if (blob.size > MAX_FILE) throw new Error(tooBig);
  const res = await reach(`${BASE}/api/rooms/${roomId}/files`, {
    method: 'POST', credentials: web ? 'include' : 'omit',
    headers: { 'content-type': f.type || 'application/octet-stream', 'x-file-name': encodeURIComponent(f.name), 'x-caption': encodeURIComponent(caption), ...(quiet ? { 'x-quiet': '1' } : {}), ...(cookie ? { cookie } : {}) },
    body: blob,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message || `${f.name} did not upload. Try again.`);
  return data;
}

// Plus: sends one voice recording and gets the words back. Nothing is kept on the server.
export async function sendVoice(uri) {
  const blob = await (await fetch(uri)).blob();
  const res = await reach(`${BASE}/api/plus/voice`, {
    method: 'POST', credentials: web ? 'include' : 'omit',
    headers: { 'x-2bot2-client': 'app', 'content-type': /\.wav$/i.test(uri) ? 'audio/wav' : /\.webm$/i.test(uri) || /webm/.test(blob.type || '') ? 'audio/webm' : 'audio/m4a', ...(cookie ? { cookie } : {}) },
    body: blob,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message || 'That recording could not be turned into text.');
  return data.text || '';
}
