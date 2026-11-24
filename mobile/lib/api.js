// Talks to the 2Bot2 server. The server keeps you signed in with a session cookie; the app stores it safely and sends it back itself.
import * as SecureStore from 'expo-secure-store';

export const BASE = 'https://2bot2.com';
const KEY = 'rooms_session';
let cookie = null;
export const loadCookie = async () => { cookie = await SecureStore.getItemAsync(KEY); return cookie; };
const keep = async (v) => { cookie = v; if (v) await SecureStore.setItemAsync(KEY, v); else await SecureStore.deleteItemAsync(KEY); };

export async function api(method, path, body) {
  const res = await fetch(BASE + '/api' + path, {
    method, credentials: 'omit',
    headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const sc = res.headers.get('set-cookie');
  const m = sc && sc.match(/rooms_session=([^;,\s]*)/);
  if (m) await keep(m[1] ? `rooms_session=${m[1]}` : null);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data?.error?.message || 'Something went wrong.'); e.status = res.status; throw e; }
  return data;
}
export const get = (p) => api('GET', p);
export const post = (p, b = {}) => api('POST', p, b);
export const signOut = async () => { try { await post('/logout'); } catch { /* already out */ } await keep(null); };
