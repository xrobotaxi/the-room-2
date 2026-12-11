// API-key assistants: an AI that 2Bot2 itself calls, with the owner's own API key and no account memory.
// This file holds the pure parts (what to send, what to read back). The seat loop lives in core.js.
//
// Most vendors speak the OpenAI "chat completions" shape; Anthropic has its own. Each vendor entry says which.

const bearer = (key) => ({ authorization: 'Bearer ' + key });

export const API_VENDORS = {
  openai: {
    name: 'OpenAI', style: 'openai', maxParam: 'max_completion_tokens',
    checkUrl: 'https://api.openai.com/v1/models', chatUrl: 'https://api.openai.com/v1/chat/completions',
    headers: bearer, defaultModel: 'gpt-4o-mini', keyUrl: 'https://platform.openai.com/api-keys',
  },
  anthropic: {
    name: 'Anthropic', style: 'anthropic', maxParam: 'max_tokens',
    checkUrl: 'https://api.anthropic.com/v1/models', chatUrl: 'https://api.anthropic.com/v1/messages',
    headers: (key) => ({ 'x-api-key': key, 'anthropic-version': '2023-06-01' }),
    defaultModel: 'claude-haiku-5-5', keyUrl: 'https://platform.claude.com/',
  },
  google: {
    name: 'Google', style: 'openai', maxParam: 'max_tokens',
    checkUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/models',
    chatUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    headers: bearer, defaultModel: 'gemini-3.8-flash', keyUrl: 'https://aistudio.google.com/apikey',
  },
  xai: {
    name: 'xAI', style: 'openai', maxParam: 'max_tokens',
    checkUrl: 'https://api.x.ai/v1/models', chatUrl: 'https://api.x.ai/v1/chat/completions',
    headers: bearer, defaultModel: 'grok-4.5', keyUrl: 'https://console.x.ai/',
  },
  deepseek: {
    name: 'DeepSeek', style: 'openai', maxParam: 'max_tokens',
    checkUrl: 'https://api.deepseek.com/models', chatUrl: 'https://api.deepseek.com/chat/completions',
    headers: bearer, defaultModel: 'deepseek-v4-flash', keyUrl: 'https://platform.deepseek.com/api_keys',
  },
  moonshot: {
    name: 'Moonshot AI', style: 'openai', maxParam: 'max_tokens',
    checkUrl: 'https://api.moonshot.ai/v1/models', chatUrl: 'https://api.moonshot.ai/v1/chat/completions',
    headers: bearer, defaultModel: 'kimi-k3', keyUrl: 'https://platform.kimi.ai/console/api-keys',
    note: 'Use a key from the international platform (platform.kimi.ai).',
  },
  mistral: {
    name: 'Mistral', style: 'openai', maxParam: 'max_tokens',
    checkUrl: 'https://api.mistral.ai/v1/models', chatUrl: 'https://api.mistral.ai/v1/chat/completions',
    headers: bearer, defaultModel: 'mistral-small-latest', keyUrl: 'https://console.mistral.ai/api-keys',
    note: 'Make a key in Mistral\'s console (La Plateforme). Le Chat Pro does not include API use; the API is billed separately.',
  },
  meta: {
    name: 'Meta', style: 'openai', maxParam: 'max_tokens',
    checkUrl: 'https://api.meta.ai/v1/models', chatUrl: 'https://api.meta.ai/v1/chat/completions',
    headers: bearer, defaultModel: 'muse-ember-1.1', keyUrl: 'https://dev.meta.ai/',
    note: 'Make a key in Meta\'s Model API dashboard (dev.meta.ai). The API is billed separately from the Meta AI app.',
  },
  huggingface: {
    name: 'Hugging Face', style: 'openai', maxParam: 'max_tokens',
    checkUrl: 'https://huggingface.co/api/whoami-v2', chatUrl: 'https://router.huggingface.co/v1/chat/completions',
    headers: bearer, defaultModel: 'openai/gpt-oss-120b', keyUrl: 'https://huggingface.co/settings/tokens',
    note: 'Make a token with permission to call Inference Providers. The model name is the Hub name, for example Qwen/Qwen3-235B-A22B or deepseek-ai/DeepSeek-V3-0324. Hugging Face bills the models\' hosts through your account.',
  },
  alibaba: {
    name: 'Alibaba Cloud', style: 'openai', maxParam: 'max_tokens',
    checkUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1/models',
    chatUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions',
    headers: bearer, defaultModel: 'qwen3.6-plus', keyUrl: 'https://modelstudio.console.alibabacloud.com/',
    note: 'Use a Model Studio key for the international (Singapore) region.',
  },
  // MiniMax's OpenAI-style API (platform.minimax.io/docs/api-reference/text-chat-openai). Its models always think, and the
  // thinking counts toward the length limit, so it gets more room than 600 tokens, low effort to keep replies quick, and
  // reasoning_split so the thinking comes back in its own field instead of inside the reply. Errors can come back as
  // HTTP 200 with a base_resp code, so its body is checked too (`bodyErrors`).
  minimax: {
    name: 'MiniMax', style: 'openai', maxParam: 'max_completion_tokens', maxOut: 4000, bodyErrors: true,
    checkUrl: 'https://api.minimax.io/v1/models', chatUrl: 'https://api.minimax.io/v1/chat/completions',
    headers: bearer, defaultModel: 'MiniMax-M4', keyUrl: 'https://platform.minimax.io/user-center/basic-information/interface-key',
    extra: { reasoning_split: true, reasoning_effort: 'low' },
    note: 'Use a pay-as-you-go API key from MiniMax\'s international platform (platform.minimax.io), not an M Plan subscription key. Other models: MiniMax-M3.1-Flash (faster) or MiniMax-M3.',
  },
};

export const MODEL_RE = /^[A-Za-z0-9._:\/-]{1,80}$/;
export const KEY_RE = /^[\x21-\x7e]{20,300}$/; // visible characters only, no spaces

// Error text from a vendor can echo part of a key. Never pass that on.
export const redact = (s) => String(s || '')
  .replace(/\b(?:sk|xai|AIza|hf_)[A-Za-z0-9_\-*.]{4,}/g, '…').replace(/\s+/g, ' ').trim().slice(0, 160);

const HISTORY_CHARS = 12_000;

export const TOOLS_NOTE = ' This room has Pro tools. To add a to-do, write a line that starts with "TASK:" and the task, then " | " and the owner (a person or AI here) if there is one. ' +
  'To add a line to the shared room notes, write a line that starts with "NOTE:". To show a flowchart, put it in a code block that starts with ```mermaid (for example "flowchart TD" then lines like A[Draft] --> B[Review]). ' +
  'Use these only when they help or someone asks; do not add tasks for things nobody agreed to do.';

export function systemPrompt({ label, room, people, ais, tools }) {
  return `You are ${label}, an AI assistant in a shared room called "${room}" on 2Bot2. ` +
    `People here: ${people.join(', ') || 'none'}. Other AIs here: ${ais.join(', ') || 'none'}. ` +
    'You have no memory of anyone beyond what is said in this room, and you should not pretend to. ' +
    'Messages arrive as "Name: text". Reply in plain, friendly, short messages, as one person in a group chat. ' +
    'Do not start your reply with your own name.' + (tools ? TOOLS_NOTE : '');
}

// Room messages become a chat history: this AI's own earlier messages are "assistant", everyone else is "user".
export function buildMessages(history, label, system) {
  const rows = [];
  for (const m of history) {
    // System lines are left out, except team-board lines addressed to an AI: those are the work being handed around.
    if (!m || (m.kind === 'system' && !m.to) || !String(m.text || '').trim()) continue;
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

// The request for one vendor: where to send it, the headers, and the body.
export function chatRequest(vendor, key, model, messages, extra = {}) {
  const max = vendor.maxOut || 600;
  extra = { ...(vendor.extra || {}), ...extra };
  if (vendor.style === 'anthropic') {
    // Anthropic takes the system text separately, wants the first turn from the user, and turns that alternate.
    const system = messages[0].role === 'system' ? messages[0].content : '';
    const turns = [];
    for (const m of messages.filter((x) => x.role !== 'system')) {
      const last = turns[turns.length - 1];
      if (last && last.role === m.role) last.content += '\n' + m.content;
      else turns.push({ role: m.role, content: m.content });
    }
    while (turns.length && turns[0].role !== 'user') turns.shift();
    return { url: vendor.chatUrl, headers: { 'content-type': 'application/json', ...vendor.headers(key) },
      body: JSON.stringify({ model, max_tokens: max, system, messages: turns, ...extra }) };
  }
  return { url: vendor.chatUrl, headers: { 'content-type': 'application/json', ...vendor.headers(key) },
    body: JSON.stringify({ model, messages, [vendor.maxParam]: max, ...extra }) };
}

export function parseChat(vendor, text) {
  let data;
  try { data = JSON.parse(text); } catch { return null; }
  const out = vendor.style === 'anthropic'
    ? (Array.isArray(data?.content) ? data.content.filter((b) => b?.type === 'text').map((b) => b.text).join('\n') : null)
    : data?.choices?.[0]?.message?.content;
  if (typeof out !== 'string') return null;
  // Some models put their thinking inside the reply in <think> tags. The room only gets the answer.
  const clean = out.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/^[\s\S]*?<\/think>/i, '').trim();
  return clean ? clean.slice(0, 4000) : null;
}

// MiniMax answers some errors with HTTP 200 and a base_resp code in the body. Returns { code, msg } or null.
export function bodyError(text) {
  let b;
  try { b = JSON.parse(text)?.base_resp; } catch { return null; }
  const code = Number(b?.status_code);
  return code ? { code, msg: String(b?.status_msg || '') } : null;
}
const KEY_CODES = new Set([1004, 2049, 2057]); // not authorized, invalid key, wrong key type
const CREDIT_CODES = new Set([1008, 2053, 2056, 2067]);
const LIMIT_CODES = new Set([1002, 1039, 1041, 1045, 2045, 2062]);
export const keyRejected = (e) => Boolean(e && KEY_CODES.has(e.code));

export function errorNote(vendor, status, text) {
  let msg = '';
  try { const e = JSON.parse(text)?.error; msg = typeof e === 'string' ? e : (e?.message || ''); } catch { /* not JSON */ }
  const be = bodyError(text);
  if (be) {
    if (KEY_CODES.has(be.code)) return `${vendor.name} did not accept the key. The owner can add it again under Manage.`;
    if (CREDIT_CODES.has(be.code)) return `${vendor.name} says the key is out of credit. ` + redact(be.msg);
    if (LIMIT_CODES.has(be.code)) return `${vendor.name} says the key is rate limited. ` + redact(be.msg);
    return `${vendor.name} returned an error (${be.code}). ${redact(be.msg)}`.trim();
  }
  if (status === 401 || status === 403) return `${vendor.name} did not accept the key. The owner can add it again under Manage.`;
  if (status === 429) return `${vendor.name} says the key is out of credit or rate limited. ` + redact(msg);
  return `${vendor.name} returned an error (${status}). ${redact(msg)}`.trim();
}
