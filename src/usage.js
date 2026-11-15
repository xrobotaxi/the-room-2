// Usage bars: how much of a plan limit is used, read from the provider with the owner's own sign-in token.
// Experimental and off unless the account is on the USAGE_METER_EMAILS list. The token is kept encrypted, only the
// access token is kept (never a refresh token), and it is never sent back to the browser or written to a log.
// Reading usage is a status lookup, not a chat message, so it does not use up the plan's AI usage.

export const USAGE_PROVIDERS = ['claude', 'chatgpt_dot'];

const looksLike = (v, prefix) => typeof v === 'string' && v.startsWith(prefix);
const pick = (o, ...path) => path.reduce((a, k) => (a && typeof a === 'object' ? a[k] : undefined), o);

// Accepts the pasted contents of Claude Code's or Codex's sign-in file, or a bare token. Keeps only what is needed.
export function parseCredentials(provider, text) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  let json = null;
  if (raw.startsWith('{')) { try { json = JSON.parse(raw); } catch { return null; } }
  if (provider === 'claude') {
    const token = json ? (pick(json, 'claudeAiOauth', 'accessToken') || json.accessToken || json.access_token) : raw;
    return typeof token === 'string' && token.length > 20 && !/\s/.test(token) ? { token } : null;
  }
  if (provider === 'chatgpt_dot') {
    const token = json ? (pick(json, 'tokens', 'access_token') || json.access_token) : raw;
    const account = json ? (pick(json, 'tokens', 'account_id') || json.account_id || null) : null;
    return typeof token === 'string' && token.length > 20 && !/\s/.test(token) ? { token, account_id: account ? String(account) : null } : null;
  }
  return null;
}

const SESSION = 'Session (5 hours)';
const pretty = (k) => k.replace(/^seven_day_?/, '').replace(/_/g, ' ').trim();

// Claude: {"five_hour": {"utilization": 6.0, "resets_at": "..."}, "seven_day": {...}, "seven_day_opus": {...}, ...}
export function parseClaudeUsage(data) {
  const bars = [];
  for (const [k, v] of Object.entries(data && typeof data === 'object' ? data : {})) {
    if (!v || typeof v !== 'object' || typeof v.utilization !== 'number') continue;
    let label = null;
    if (k === 'five_hour') label = SESSION;
    else if (k === 'seven_day') label = 'Weekly, all models';
    else if (k.startsWith('seven_day_')) label = 'Weekly, ' + pretty(k);
    if (!label) continue;
    bars.push({ key: k, label, used_pct: Math.max(0, Math.min(100, Math.round(v.utilization))), resets: v.resets_at ? new Date(v.resets_at).toISOString() : null });
  }
  const order = (b) => (b.key === 'five_hour' ? 0 : b.key === 'seven_day' ? 1 : 2);
  return bars.sort((a, b) => order(a) - order(b)).map(({ key, ...b }) => b);
}

// ChatGPT / Codex: {"rate_limit": {"primary_window": {"used_percent": 20, "limit_window_seconds": 18000, "reset_after_seconds": 100, "reset_at": 1700000000}, "secondary_window": {...}}}
export function parseChatgptUsage(data, nowMs = Date.now()) {
  const rl = data && typeof data === 'object' ? data.rate_limit : null;
  const bars = [];
  for (const w of [rl?.primary_window, rl?.secondary_window]) {
    if (!w || typeof w.used_percent !== 'number') continue;
    const secs = Number(w.limit_window_seconds) || 0;
    const label = secs && secs <= 6 * 3600 ? SESSION : secs >= 6 * 86400 ? 'Weekly' : secs ? `${Math.round(secs / 3600)} hours` : 'Limit';
    const at = Number(w.reset_at) ? Number(w.reset_at) * 1000 : Number(w.reset_after_seconds) >= 0 && w.reset_after_seconds != null ? nowMs + Number(w.reset_after_seconds) * 1000 : null;
    bars.push({ label, used_pct: Math.max(0, Math.min(100, Math.round(w.used_percent))), resets: at ? new Date(at).toISOString() : null });
  }
  return bars;
}

export class UsageError extends Error {
  constructor(code) { super(code); this.code = code; } // 'expired' | 'failed'
}

// get(url, { headers }) -> { status, text }. Bars only; the token never leaves this function.
export async function fetchUsage(provider, creds, get) {
  let res;
  try {
    if (provider === 'claude') {
      res = await get('https://api.anthropic.com/api/oauth/usage', { headers: { authorization: 'Bearer ' + creds.token, 'anthropic-beta': 'oauth-2025-04-20', accept: 'application/json', 'user-agent': '2Bot2-usage/1' } });
    } else {
      res = await get('https://chatgpt.com/backend-api/wham/usage', { headers: { authorization: 'Bearer ' + creds.token, ...(creds.account_id ? { 'chatgpt-account-id': creds.account_id } : {}), accept: 'application/json', 'user-agent': '2Bot2-usage/1' } });
    }
  } catch { throw new UsageError('failed'); }
  if (res.status === 401 || res.status === 403) throw new UsageError('expired');
  if (res.status !== 200) throw new UsageError('failed');
  let data; try { data = JSON.parse(res.text); } catch { throw new UsageError('failed'); }
  const bars = provider === 'claude' ? parseClaudeUsage(data) : parseChatgptUsage(data);
  if (!bars.length) throw new UsageError('failed');
  return bars;
}
