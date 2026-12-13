import test from 'node:test';
import assert from 'node:assert/strict';
import { API_VENDORS, MODEL_RE, buildMessages, chatRequest, parseChat, errorNote, redact, bodyError, keyRejected, manusPrompt, manusFollowUp, manusTurn, manusRun } from '../src/apiai.js';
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

test('API Manus: starts a task with the room, waits for its answer, then carries on the same task', async () => {
  const v = API_VENDORS.manus;
  const msgs = [{ role: 'system', content: 'SYS' }, { role: 'user', content: 'Edward: hi' }, { role: 'assistant', content: 'Hello' }, { role: 'user', content: 'Edward: what is 2+2?' }];
  assert.match(manusPrompt(msgs), /^SYS[\s\S]*You: Hello[\s\S]*Edward: what is 2\+2\?/);
  const f = manusFollowUp(msgs);
  assert.ok(f.includes('Edward: what is 2+2?') && !f.includes('Edward: hi'), 'only what is new since it last spoke');
  // Events come newest first; only the ones after the newest user_message count.
  const page = (evs) => JSON.stringify({ ok: true, messages: [...evs].reverse() });
  const old = [{ type: 'user_message' }, { type: 'assistant_message', assistant_message: { content: 'old answer', delivery_kind: 'result' } }, { type: 'status_update', status_update: { agent_status: 'stopped' } }];
  assert.deepEqual(manusTurn(page([...old, { type: 'user_message' }])), { done: false, status: null, text: null, error: null });
  const t = manusTurn(page([...old, { type: 'user_message' }, { type: 'assistant_message', assistant_message: { content: 'On it', delivery_kind: 'opening' } },
    { type: 'assistant_message', assistant_message: { content: '4', delivery_kind: 'result' } }, { type: 'status_update', status_update: { agent_status: 'stopped' } }]));
  assert.deepEqual([t.done, t.text], [true, '4']);

  const calls = [];
  let polls = 0;
  const post = async (url, o) => { calls.push([url, JSON.parse(o.body), o.headers]); return url.endsWith('task.create') ? { status: 200, text: JSON.stringify({ ok: true, task_id: 'T1', task_url: 'https://manus.im/app/T1' }) } : { status: 200, text: '{"ok":true}' }; };
  const get = async () => { polls++; return { status: 200, text: page(polls < 2 ? [{ type: 'user_message' }, { type: 'status_update', status_update: { agent_status: 'running' } }]
    : [{ type: 'user_message' }, { type: 'assistant_message', assistant_message: { content: '4', delivery_kind: 'result' } }, { type: 'status_update', status_update: { agent_status: 'stopped' } }]) }; };
  const sleep = async () => {};
  const one = await manusRun({ vendor: v, key: 'k'.repeat(30), model: 'lite', messages: msgs, title: '2Bot2: Test', post, get, sleep });
  assert.equal(one.text, '4'); assert.equal(one.taskId, 'T1');
  assert.ok(calls[0][0].endsWith('/v2/task.create')); assert.equal(calls[0][1].agent_profile, 'lite'); assert.equal(calls[0][2]['x-manus-api-key'], 'k'.repeat(30));
  polls = 0;
  const two = await manusRun({ vendor: v, key: 'k'.repeat(30), model: 'lite', messages: msgs, taskId: 'T1', post, get, sleep });
  assert.ok(calls[1][0].endsWith('/v2/task.sendMessage')); assert.equal(calls[1][1].task_id, 'T1'); assert.equal(two.text, '4');
  // A task that never finishes comes back as timed out, not as a hang.
  const slow = await manusRun({ vendor: v, key: 'k'.repeat(30), model: 'lite', messages: msgs, taskId: 'T1', post, get: async () => ({ status: 200, text: page([{ type: 'user_message' }]) }), sleep: () => new Promise((r) => setTimeout(r, 5)), maxWaitMs: 30 });
  assert.equal(slow.timedOut, true);
  // A rejected key comes back as an error the room can explain.
  const bad = await manusRun({ vendor: v, key: 'k'.repeat(30), model: 'lite', messages: msgs, post: async () => ({ status: 401, text: JSON.stringify({ ok: false, error: { code: 'unauthenticated', message: 'Missing or invalid API key' } }) }), get, sleep });
  assert.match(errorNote(v, bad.status, bad.errorText), /did not accept the key/);
});

test('API Manus card: only the owner\'s test accounts see it, paired with the Manus card, with key steps', () => {
  assert.ok(!providerCatalog({ api: true }).some((p) => p.id === 'api_manus'));
  const c = providerCatalog({ api: true, tester: true }).find((p) => p.id === 'api_manus');
  assert.equal(c.pair, 'manus'); assert.equal(c.api.default_model, 'lite');
  assert.equal(c.signup, 'https://manus.im/app#settings/developers');
  assert.ok(c.key_steps[0].link.href.startsWith('https://manus.im/'));
});

test('Perplexity: the Agent API request carries instructions and typed turns with web search, and the answer is read from output_text', () => {
  const v = API_VENDORS.perplexity;
  const rq = chatRequest(v, 'pplx-' + 'k'.repeat(30), v.defaultModel, [{ role: 'system', content: 'S' }, { role: 'assistant', content: 'a0' }, { role: 'user', content: 'Ed: hi' }, { role: 'user', content: 'Ed: again' }]);
  assert.equal(rq.url, 'https://api.perplexity.ai/v1/agent');
  const b = JSON.parse(rq.body);
  assert.equal(b.model, 'perplexity/sonar'); assert.equal(b.instructions, 'S'); assert.equal(b.max_output_tokens, 600);
  assert.deepEqual(b.input, [{ type: 'message', role: 'user', content: 'Ed: hi\nEd: again' }]);
  assert.deepEqual(b.tools, [{ type: 'web_search' }]);
  assert.equal(rq.headers.authorization.startsWith('Bearer pplx-'), true);
  const reply = JSON.stringify({ output: [{ type: 'search_results', results: [] }, { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: ' Paris. ' }] }] });
  assert.equal(parseChat(v, reply), 'Paris.');
  assert.equal(parseChat(v, JSON.stringify({ choices: [{ message: { content: 'old shape' } }] })), null);
  assert.ok(!redact('bad key pplx-abcdefghijklmnop1234').includes('abcdefghij'));
});
