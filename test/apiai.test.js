import test from 'node:test';
import assert from 'node:assert/strict';
import { API_VENDORS, MODEL_RE, buildMessages, chatRequest, parseChat, errorNote, redact, bodyError, keyRejected } from '../src/apiai.js';
import { providerCatalog } from '../src/providers.js';

const hist = [
  { from: 'Edward', kind: 'human', text: 'Hi all' },
  { from: 'API Claude', kind: 'agent', text: 'Hello' },
  { from: 'Edward', kind: 'human', text: 'Thanks' },
  { from: 'Lil J', kind: 'agent', text: 'Welcome' },
  { from: '2Bot2', kind: 'system', text: 'someone joined' },
];

test('API assistants: OpenAI-style vendors get a system message, bearer key and their own token-limit name', () => {
  const msgs = buildMessages(hist, 'API Claude', 'SYS');
  assert.equal(msgs[0].role, 'system');
  assert.equal(msgs.length, 5, "system notice left out: 4 chat rows plus the system message");
  for (const [id, v] of Object.entries(API_VENDORS).filter(([, x]) => x.style === 'openai')) {
    const rq = chatRequest(v, 'KEY-1234567890123456789', 'm1', msgs);
    assert.equal(rq.headers.authorization, 'Bearer KEY-1234567890123456789', id);
    const body = JSON.parse(rq.body);
    assert.equal(body[v.maxParam], v.maxOut || 600, id + ' uses ' + v.maxParam);
    assert.ok(rq.url.startsWith('https://'), id);
  }
  assert.equal(JSON.parse(chatRequest(API_VENDORS.openai, 'k'.repeat(30), 'm', msgs).body).max_completion_tokens, 600);
});

test('API assistants: Anthropic gets the system text on its own, user-first alternating turns, and x-api-key', () => {
  const msgs = buildMessages(hist, 'API Claude', 'SYS');
  const rq = chatRequest(API_VENDORS.anthropic, 'k'.repeat(30), 'claude-haiku-5-5', msgs);
  assert.equal(rq.headers['x-api-key'], 'k'.repeat(30));
  assert.equal(rq.headers['anthropic-version'], '2023-06-01');
  assert.equal(rq.headers.authorization, undefined);
  const body = JSON.parse(rq.body);
  assert.equal(body.system, 'SYS');
  assert.equal(body.messages[0].role, 'user');
  for (let i = 1; i < body.messages.length; i++) assert.notEqual(body.messages[i].role, body.messages[i - 1].role, 'turns alternate');
  assert.ok(body.max_tokens > 0);
  // An assistant message that comes first is dropped.
  const lead = chatRequest(API_VENDORS.anthropic, 'k'.repeat(30), 'm', [{ role: 'system', content: 'S' }, { role: 'assistant', content: 'a' }, { role: 'user', content: 'u' }]);
  assert.deepEqual(JSON.parse(lead.body).messages, [{ role: 'user', content: 'u' }]);
});

test('API assistants: replies are read from each vendor shape; errors never repeat a key', () => {
  assert.equal(parseChat(API_VENDORS.openai, JSON.stringify({ choices: [{ message: { content: ' hi ' } }] })), 'hi');
  assert.equal(parseChat(API_VENDORS.anthropic, JSON.stringify({ content: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }] })), 'a\nb');
  assert.equal(parseChat(API_VENDORS.openai, 'not json'), null);
  assert.equal(parseChat(API_VENDORS.anthropic, JSON.stringify({ content: [] })), null);
  const note = errorNote(API_VENDORS.openai, 429, JSON.stringify({ error: { message: 'Incorrect API key provided: sk-abcdefghijklmnop' } }));
  assert.ok(!note.includes('abcdefghijklmnop'), note);
  assert.ok(!redact('xai-SECRETSECRET123 and AIzaSyABCDEFGH').includes('SECRETSECRET'));
  assert.ok(/did not accept/.test(errorNote(API_VENDORS.anthropic, 401, '{}')));
});

test('API assistants: Hugging Face takes owner/name model names, uses its router, and a token is never repeated', () => {
  const v = API_VENDORS.huggingface;
  assert.equal(v.chatUrl, 'https://router.huggingface.co/v1/chat/completions');
  assert.ok(MODEL_RE.test(v.defaultModel) && MODEL_RE.test('Qwen/Qwen3-235B-A22B:cheapest'));
  assert.ok(!MODEL_RE.test('a b') && !MODEL_RE.test('../x y'));
  const token = 'hf_' + 'a'.repeat(34);
  assert.ok(!errorNote(v, 429, JSON.stringify({ error: 'out of credit for ' + token })).includes(token));
});

test('API MiniMax: OpenAI-style request with room to think, thinking kept out of the reply, and body errors read', () => {
  const v = API_VENDORS.minimax;
  const rq = chatRequest(v, 'k'.repeat(30), v.defaultModel, [{ role: 'system', content: 'S' }, { role: 'user', content: 'u' }]);
  assert.equal(rq.url, 'https://api.minimax.io/v1/chat/completions');
  const body = JSON.parse(rq.body);
  assert.equal(body.model, 'MiniMax-M4');
  assert.equal(body.max_completion_tokens, 4000);
  assert.equal(body.reasoning_split, true);
  assert.equal(body.reasoning_effort, 'low');
  assert.equal(parseChat(v, JSON.stringify({ choices: [{ message: { content: 'Hi there', reasoning_content: 'thinking' } }] })), 'Hi there');
  assert.equal(parseChat(v, JSON.stringify({ choices: [{ message: { content: '<think>hmm</think>\nHi there' } }] })), 'Hi there');
  assert.equal(parseChat(v, JSON.stringify({ choices: [{ message: { content: '<think>only thinking</think>' } }] })), null);
  const bad = JSON.stringify({ base_resp: { status_code: 2049, status_msg: 'invalid api key' } });
  assert.ok(keyRejected(bodyError(bad)));
  assert.match(errorNote(v, 200, bad), /did not accept the key/);
  assert.match(errorNote(v, 200, JSON.stringify({ base_resp: { status_code: 1008, status_msg: 'insufficient balance' } })), /out of credit/);
  assert.equal(bodyError(JSON.stringify({ base_resp: { status_code: 0, status_msg: 'success' } })), null);
  assert.equal(bodyError(JSON.stringify({ data: [] })), null);
});

test('API MiniMax card: only the owner\'s test accounts see it, with its key steps and MiniMax\'s key page', () => {
  assert.ok(!providerCatalog({ api: true }).some((p) => p.id === 'api_minimax'), 'hidden from everyone else');
  const c = providerCatalog({ api: true, tester: true }).find((p) => p.id === 'api_minimax');
  assert.ok(c);
  assert.equal(c.pair, 'minimax');
  assert.equal(c.api.default_model, 'MiniMax-M4');
  assert.equal(c.signup, 'https://platform.minimax.io/user-center/basic-information/interface-key');
  assert.ok(c.key_steps.length >= 3 && c.key_steps[0].link.href.startsWith('https://platform.minimax.io/'));
});
