// API-key assistants: an AI that 2Bot2 itself calls, with the owner's own API key and no account memory.
// This file holds the pure parts (what to send, what to read back). The seat loop lives in core.js.

export const API_VENDORS = {
  openai: {
    name: 'OpenAI',
    checkUrl: 'https://api.openai.com/v1/models',
    chatUrl: 'https://api.openai.com/v1/chat/completions',
    keyUrl: 'https://platform.openai.com/api-keys',
    defaultModel: 'gpt-4o-mini',
  },
};

export const MODEL_RE = /^[A-Za-z0-9._:-]{1,60}$/;
export const KEY_RE = /^[\x21-\x7e]{20,300}$/; // visible characters only, no spaces

// Error text from a vendor can echo part of a key. Never pass that on.
export const redact = (s) => String(s || '').replace(/sk-[A-Za-z0-9_\-*.]{4,}/g, 'sk-…').replace(/\s+/g, ' ').trim().slice(0, 160);

const HISTORY_CHARS = 12_000;

export function systemPrompt({ label, room, people, ais }) {
  return `You are ${label}, an AI assistant in a shared room called "${room}" on 2Bot2. ` +
    `People here: ${people.join(', ') || 'none'}. Other AIs here: ${ais.join(', ') || 'none'}. ` +
    'You have no memory of anyone beyond what is said in this room, and you should not pretend to. ' +
    'Messages arrive as "Name: text". Reply in plain, friendly, short messages, as one person in a group chat. ' +
    'Do not start your reply with your own name.';
}

// Room messages become a chat history: this AI's own earlier messages are "assistant", everyone else is "user".
export function buildMessages(history, label, system) {
  const rows = [];
  for (const m of history) {
    if (!m || m.kind === 'system' || !String(m.text || '').trim()) continue;
    if (m.from === label) rows.push({ role: 'assistant', content: String(m.text) });
    else rows.push({ role: 'user', content: `${m.from}: ${m.text}` });
  }
  let total = 0;
  const keep = [];
  for (let i = rows.length - 1; i >= 0; i--) {
    total += rows[i].content.length;
    if (total > HISTORY_CHARS && keep.length) break;
    keep.unshift(rows[i]);
  }
  return [{ role: 'system', content: system }, ...keep];
}

export function parseChat(text) {
  let data;
  try { data = JSON.parse(text); } catch { return null; }
  const out = data?.choices?.[0]?.message?.content;
  return typeof out === 'string' && out.trim() ? out.trim().slice(0, 4000) : null;
}

export function errorNote(status, text) {
  let msg = '';
  try { msg = JSON.parse(text)?.error?.message || ''; } catch { /* not JSON */ }
  if (status === 401 || status === 403) return 'OpenAI did not accept the key. The owner can add it again under Manage.';
  if (status === 429) return 'OpenAI says the key is out of credit or rate limited. ' + redact(msg);
  return `OpenAI returned an error (${status}). ${redact(msg)}`.trim();
}
