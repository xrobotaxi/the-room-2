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
  // Perplexity's old Sonar chat-completions endpoint was retired on Sep 27 2026; the Agent API replaces it (POST /v1/agent, a typed `output` list
  // instead of `choices`). `style: 'perplexity'` sends it through the Agent API shape below. Model perplexity/sonar with the web_search tool is
  // Perplexity's own searching model; each reply bills the key's Perplexity credit (model tokens plus a fee per search).
  perplexity: {
    name: 'Perplexity', style: 'perplexity', maxParam: 'max_output_tokens',
    chatUrl: 'https://api.perplexity.ai/v1/agent', checkBody: true,
    headers: bearer, defaultModel: 'perplexity/sonar', keyUrl: 'https://console.perplexity.ai/',
    extra: { tools: [{ type: 'web_search' }] },
    note: 'Make a key in the Perplexity API console. The API is billed separately from a Perplexity Pro subscription: buy API credit first. Each reply searches the web and uses a little credit.',
  },
  // Manus is an agent, not a chat model: its API (open.manus.ai/docs/v2) starts a task, the task runs on Manus's side,
  // and the answer is read back from the task's messages. `style: 'manus'` sends it through manusRun below instead of
  // chatRequest. The "model" box holds the agent profile (lite, standard, max). Each reply uses Manus credits.
  manus: {
    name: 'Manus', style: 'manus',
    checkUrl: 'https://api.manus.ai/v2/user.me', apiBase: 'https://api.manus.ai/v2/',
    headers: (key) => ({ 'x-manus-api-key': key }), defaultModel: 'lite', keyUrl: 'https://manus.im/app#settings/developers',
    note: 'Manus is an agent: each reply runs a Manus task, uses Manus credits and can take a minute or more. The Model box is the agent profile: lite (default, cheapest), standard or max.',
  },
};

export const MODEL_RE = /^[A-Za-z0-9._:\/-]{1,80}$/;
export const KEY_RE = /^[\x21-\x7e]{20,300}$/; // visible characters only, no spaces

// Error text from a vendor can echo part of a key. Never pass that on.
export const redact = (s) => String(s || '')
  .replace(/\b(?:sk|xai|AIza|hf_|pplx)[A-Za-z0-9_\-*.]{4,}/g, '…').replace(/\s+/g, ' ').trim().slice(0, 160);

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
  if (vendor.style === 'perplexity') {
    // The Agent API takes the system text as `instructions` and the turns as `input`, one after another from user to user.
    const system = messages[0].role === 'system' ? messages[0].content : '';
    const turns = [];
    for (const m of messages.filter((x) => x.role !== 'system')) {
      const last = turns[turns.length - 1];
      if (last && last.role === m.role) last.content += '\n' + m.content;
      else turns.push({ type: 'message', role: m.role, content: m.content });
    }
    while (turns.length && turns[0].role !== 'user') turns.shift();
    return { url: vendor.chatUrl, headers: { 'content-type': 'application/json', ...vendor.headers(key) },
      body: JSON.stringify({ model, instructions: system, input: turns, [vendor.maxParam]: max, ...extra }) };
  }
  return { url: vendor.chatUrl, headers: { 'content-type': 'application/json', ...vendor.headers(key) },
    body: JSON.stringify({ model, messages, [vendor.maxParam]: max, ...extra }) };
}

export function parseChat(vendor, text) {
  let data;
  try { data = JSON.parse(text); } catch { return null; }
  const out = vendor.style === 'anthropic'
    ? (Array.isArray(data?.content) ? data.content.filter((b) => b?.type === 'text').map((b) => b.text).join('\n') : null)
    : vendor.style === 'perplexity'
      ? (Array.isArray(data?.output) ? data.output.filter((o) => o?.type === 'message').flatMap((o) => (Array.isArray(o.content) ? o.content : [])).filter((c) => c?.type === 'output_text' && typeof c.text === 'string').map((c) => c.text).join('\n') : null)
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

// ---------- Manus (task-based) ----------
const MANUS_CHARS = 16_000; // Manus takes about 5,000 tokens of text per message
const clip = (t) => (t.length > MANUS_CHARS ? '…' + t.slice(-MANUS_CHARS) : t);
const MANUS_ASK = '\n\nWrite your reply for the room now, as one short chat message. Do not build files, slides or websites unless someone in the room asks for one.';

// The first message of a room's Manus task: who it is and the conversation so far.
export function manusPrompt(messages) {
  const sys = messages[0]?.role === 'system' ? messages[0].content : '';
  const rows = messages.filter((m) => m.role !== 'system').map((m) => (m.role === 'assistant' ? 'You: ' + m.content : m.content));
  return clip(sys + '\n\nThe room so far:\n' + rows.join('\n') + MANUS_ASK);
}

// A follow-up in the same task: only what was said since this AI last spoke.
export function manusFollowUp(messages) {
  const rows = messages.filter((m) => m.role !== 'system');
  let last = -1;
  rows.forEach((m, i) => { if (m.role === 'assistant') last = i; });
  const fresh = rows.slice(last + 1).map((m) => m.content);
  return clip('New in the room since your last message:\n' + (fresh.join('\n') || '(nothing new)') + MANUS_ASK);
}

// Reads one page of task.listMessages (newest first). Only events after the newest user_message belong to this turn.
// Returns { done, status, text, error }.
export function manusTurn(listText) {
  let data;
  try { data = JSON.parse(listText); } catch { return { done: false }; }
  const events = Array.isArray(data?.messages) ? [...data.messages].reverse() : [];
  let start = -1;
  events.forEach((e, i) => { if (e?.type === 'user_message') start = i; });
  const turn = events.slice(start + 1);
  let status = null, error = null;
  const said = [];
  for (const e of turn) {
    if (e?.type === 'status_update') status = e.status_update?.agent_status || status;
    else if (e?.type === 'error_message') error = String(e.error_message?.content || e.error_message?.message || 'Manus reported an error.');
    else if (e?.type === 'assistant_message') {
      const a = e.assistant_message || {};
      const text = typeof a.content === 'string' ? a.content : Array.isArray(a.content) ? a.content.map((p) => p?.text || '').join('\n') : '';
      if (text.trim()) said.push({ text: text.trim(), result: a.delivery_kind === 'result' });
    }
  }
  const results = said.filter((x) => x.result);
  const text = (results.length ? results : said.slice(-1)).map((x) => x.text).join('\n\n').slice(0, 4000) || null;
  return { done: status === 'stopped' || status === 'error' || status === 'waiting', status, text, error };
}

// One reply: continue the room's task if there is one, otherwise start a new one, then wait for the turn to finish.
// `post(url, body)` and `get(url)` return { status, text }. Returns { taskId, taskUrl, text, status, error, timedOut }.
export async function manusRun({ vendor, key, model, messages, taskId, title, post, get, sleep, maxWaitMs = 240_000, everyMs = 4_000 }) {
  const headers = { 'content-type': 'application/json', ...vendor.headers(key) };
  let taskUrl = null, res;
  if (taskId) {
    res = await post(vendor.apiBase + 'task.sendMessage', { headers, body: JSON.stringify({ task_id: taskId, message: { content: [{ type: 'text', text: manusFollowUp(messages) }] } }) });
    if (res.status < 200 || res.status >= 300) taskId = null; // the task is gone or closed: start a fresh one
  }
  if (!taskId) {
    res = await post(vendor.apiBase + 'task.create', { headers, body: JSON.stringify({
      message: { content: [{ type: 'text', text: manusPrompt(messages) }] }, agent_profile: model, title, interactive_mode: false }) });
    if (res.status < 200 || res.status >= 300) return { status: res.status, errorText: res.text };
    let d = {};
    try { d = JSON.parse(res.text); } catch { /* handled below */ }
    if (!d.task_id) return { status: res.status, errorText: res.text };
    taskId = d.task_id; taskUrl = typeof d.task_url === 'string' && d.task_url.startsWith('https://') ? d.task_url : null;
  }
  const until = Date.now() + maxWaitMs;
  let last = { done: false };
  while (Date.now() < until) {
    await sleep(everyMs);
    const r = await get(vendor.apiBase + 'task.listMessages?task_id=' + encodeURIComponent(taskId) + '&order=desc&limit=15');
    if (r.status === 401 || r.status === 403) return { taskId, status: r.status, errorText: r.text };
    if (r.status < 200 || r.status >= 300) continue;
    last = manusTurn(r.text);
    if (last.done) return { taskId, taskUrl, ...last };
  }
  return { taskId, taskUrl, ...last, timedOut: true };
}

// ---------- Plus chat extras: pictures the person sent, web search, made pictures, speech to text, made video ----------

// Adds pictures to the last user turn of a chat request, in the shape each vendor reads. Other styles are returned unchanged.
export function withImages(vendor, rq, images) {
  if (!images?.length || !['openai', 'anthropic'].includes(vendor.style)) return rq;
  let body;
  try { body = JSON.parse(rq.body); } catch { return rq; }
  const turns = body.messages;
  if (!Array.isArray(turns)) return rq;
  let i = turns.length - 1;
  while (i >= 0 && turns[i].role !== 'user') i--;
  if (i < 0 || typeof turns[i].content !== 'string') return rq;
  const text = { type: 'text', text: turns[i].content };
  turns[i] = { role: 'user', content: vendor.style === 'anthropic'
    ? [...images.map((im) => ({ type: 'image', source: { type: 'base64', media_type: im.mime, data: im.data } })), text]
    : [text, ...images.map((im) => ({ type: 'image_url', image_url: { url: `data:${im.mime};base64,${im.data}` } }))] };
  return { ...rq, body: JSON.stringify(body) };
}

const OPENAI = 'https://api.openai.com/v1';

// Web search runs on OpenAI's Responses API with its built-in search tool. The findings are handed to whichever model the person picked.
export function searchRequest(key, model, query) {
  return { url: OPENAI + '/responses', headers: { 'content-type': 'application/json', ...bearer(key) },
    body: JSON.stringify({ model, tools: [{ type: 'web_search' }], max_output_tokens: 1500,
      input: 'Search the web and report what you find for the question below. Give the facts with dates, and list the sources as "title - link" lines at the end. Do not answer from memory alone.\n\nQuestion: ' + String(query).slice(0, 2000) }) };
}
export function parseSearch(text) {
  let data;
  try { data = JSON.parse(text); } catch { return null; }
  if (!Array.isArray(data?.output)) return null;
  const parts = data.output.filter((o) => o?.type === 'message').flatMap((o) => (Array.isArray(o.content) ? o.content : [])).filter((c) => c?.type === 'output_text' && typeof c.text === 'string');
  const out = parts.map((c) => c.text).join('\n').trim();
  if (!out) return null;
  const links = [];
  for (const c of parts) for (const a of (Array.isArray(c.annotations) ? c.annotations : [])) {
    if (a?.type === 'url_citation' && /^https?:\/\//.test(String(a.url || '')) && !links.some((l) => l.url === a.url)) links.push({ title: String(a.title || '').slice(0, 120), url: String(a.url).slice(0, 500) });
  }
  return { text: out.slice(0, 8000), links: links.slice(0, 8) };
}

export function imageRequest(key, model, prompt, plain = false) {
  return { url: OPENAI + '/images/generations', headers: { 'content-type': 'application/json', ...bearer(key) },
    body: JSON.stringify({ model, prompt: String(prompt).slice(0, 4000), n: 1, size: '1024x1024', ...(plain ? {} : { output_format: 'jpeg', quality: 'medium' }) }) };
}
// Change one or more photos: the same company and model as a made picture, with the photos sent along. The shape of the photo is kept.
export function editRequest(key, model, prompt, images, plain = false) {
  return { url: OPENAI + '/images/edits', headers: { 'content-type': 'application/json', ...bearer(key) },
    body: JSON.stringify({ model, prompt: String(prompt).slice(0, 4000), n: 1, images: images.map((im) => ({ image_url: `data:${im.mime};base64,${im.data}` })), ...(plain ? {} : { size: 'auto', output_format: 'jpeg', quality: 'medium' }) }) };
}
// Width and height read from the first bytes of a PNG, JPEG or WebP, or null.
export function imageSize(b) {
  try {
    if (b.readUInt32BE(0) === 0x89504e47) return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
    if (b[0] === 0xff && b[1] === 0xd8) {
      for (let i = 2; i + 9 < b.length;) {
        if (b[i] !== 0xff) { i++; continue; }
        const k = b[i + 1];
        if (k === 0xff) { i++; continue; }
        if (k >= 0xc0 && k <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(k)) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
        i += 2 + (k === 0x01 || (k >= 0xd0 && k <= 0xd9) ? 0 : b.readUInt16BE(i + 2));
      }
    }
    if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') {
      const k = b.toString('latin1', 12, 16);
      if (k === 'VP8X') return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
      if (k === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
      if (k === 'VP8L') { const n = b.readUInt32LE(21); return { w: 1 + (n & 0x3fff), h: 1 + ((n >>> 14) & 0x3fff) }; }
    }
  } catch { /* too short, or not a picture */ }
  return null;
}
// The video shape closest to a photo's own.
export function nearestAspect(size) {
  if (!size?.w || !size?.h) return '9:16';
  const r = Math.log(size.w / size.h);
  return ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'].map((a) => { const [x, y] = a.split(':').map(Number); return [a, Math.abs(Math.log(x / y) - r)]; }).sort((x, y) => x[1] - y[1])[0][0];
}

// YouTube links: Google's Gemini watches a public video by its link. Low detail and one frame every five seconds keep a long video cheap.
export function youtubeId(raw) {
  let u;
  try { u = new URL(raw); } catch { return null; }
  const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
  const id = host === 'youtu.be' ? u.pathname.split('/')[1]
    : host === 'youtube.com' || host === 'youtube-nocookie.com' ? (u.pathname === '/watch' ? u.searchParams.get('v') : /^\/(shorts|live|embed|v)\/([^/]+)/.exec(u.pathname)?.[2]) : null;
  return /^[A-Za-z0-9_-]{11}$/.test(id || '') ? id : null;
}
export function watchRequest(key, model, id, plain = false) {
  return { url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({ contents: [{ role: 'user', parts: [
      { fileData: { fileUri: 'https://www.youtube.com/watch?v=' + id }, ...(plain ? {} : { videoMetadata: { fps: 0.2 } }) },
      { text: 'Write notes on this video for someone who has not seen it. Start with what it is and who is speaking, if that is clear. Then go through it in order, with a time (m:ss) for each part, and cover every main point, with the facts, numbers, names and steps given. Say where the speaker gives an opinion. Report only what is in the video. Use your own words, up to 1200 words.' }] }],
    generationConfig: { maxOutputTokens: 6000, mediaResolution: 'MEDIA_RESOLUTION_LOW' } }) };
}
export function parseWatch(text) {
  try {
    const t = (JSON.parse(text)?.candidates?.[0]?.content?.parts || []).filter((p) => typeof p?.text === 'string' && !p.thought).map((p) => p.text).join('').trim();
    return t ? t.slice(0, 16_000) : null;
  } catch { return null; }
}

// Returns { data (base64), mime } or null. Newer image models answer with base64; a link is not followed.
export function parseImage(text) {
  let d;
  try { d = JSON.parse(text)?.data?.[0]?.b64_json; } catch { return null; }
  if (typeof d !== 'string' || d.length < 100) return null;
  const head = Buffer.from(d.slice(0, 16), 'base64');
  const mime = head[0] === 0xff && head[1] === 0xd8 ? 'image/jpeg' : head.subarray(0, 4).toString('latin1') === 'RIFF' ? 'image/webp' : 'image/png';
  return { data: d, mime };
}

// Speech to text: one recording, sent as a form with the file in it.
export function transcribeRequest(key, model, audio, name = 'speech.m4a', mime = 'audio/m4a') {
  const bound = '----2bot2' + Math.random().toString(36).slice(2) + Date.now().toString(36);
  const head = `--${bound}\r\nContent-Disposition: form-data; name="model"\r\n\r\n${model}\r\n--${bound}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: ${mime}\r\n\r\n`;
  return { url: OPENAI + '/audio/transcriptions', headers: { 'content-type': 'multipart/form-data; boundary=' + bound, ...bearer(key) },
    body: Buffer.concat([Buffer.from(head), audio, Buffer.from(`\r\n--${bound}--\r\n`)]) };
}
export function parseTranscript(text) {
  try { const t = JSON.parse(text)?.text; return typeof t === 'string' ? t.trim().slice(0, 4000) : null; } catch { return null; }
}

// Video: xAI's video API. Start a job, then ask for it until it is done.
export function videoStart(base, key, model, prompt, opts = {}) {
  return { url: base + '/videos/generations', headers: { 'content-type': 'application/json', ...bearer(key) },
    body: JSON.stringify({ model, prompt: String(prompt).slice(0, 4000), duration: opts.seconds || 6, aspect_ratio: opts.aspect || '9:16', resolution: opts.resolution || '480p',
      ...(opts.image ? { image: { url: `data:${opts.image.mime};base64,${opts.image.data}` } } : {}) }) }; // with a photo, the clip starts from it
}
export function parseVideoStart(text) {
  try { const id = JSON.parse(text)?.request_id; return typeof id === 'string' && /^[A-Za-z0-9._-]{4,120}$/.test(id) ? id : null; } catch { return null; }
}
export function parseVideoPoll(text) {
  let d;
  try { d = JSON.parse(text); } catch { return { status: 'unknown' }; }
  const status = String(d?.status || '');
  if (status === 'done' && /^https:\/\//.test(String(d?.video?.url || ''))) return { status: 'done', url: d.video.url };
  if (status === 'failed') return { status: 'failed', why: redact(d?.error?.message || d?.error?.code || '') };
  // Some answers carry the finished clip with no status word.
  if (!status && /^https:\/\//.test(String(d?.video?.url || ''))) return { status: 'done', url: d.video.url };
  return { status: status === 'pending' ? 'pending' : 'unknown' };
}
