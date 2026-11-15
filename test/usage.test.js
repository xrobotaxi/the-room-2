import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCredentials, parseClaudeUsage, parseChatgptUsage, fetchUsage, UsageError } from '../src/usage.js';

test('usage: sign-in files are reduced to the access token only', () => {
  const claude = parseCredentials('claude', JSON.stringify({ claudeAiOauth: { accessToken: 'sk-ant-oat01-' + 'a'.repeat(40), refreshToken: 'sk-ant-ort01-' + 'b'.repeat(40), expiresAt: 1 } }));
  assert.deepEqual(Object.keys(claude), ['token']);
  assert.ok(claude.token.startsWith('sk-ant-oat01-'));
  const chat = parseCredentials('chatgpt_dot', JSON.stringify({ tokens: { access_token: 'eyJ' + 'x'.repeat(40), refresh_token: 'rt-' + 'y'.repeat(40), id_token: 'z'.repeat(30), account_id: 'acct_1' } }));
  assert.deepEqual(Object.keys(chat).sort(), ['account_id', 'token']);
  assert.equal(chat.account_id, 'acct_1');
  assert.equal(parseCredentials('claude', 'sk-ant-oat01-' + 'c'.repeat(40)).token.length > 20, true);
  for (const junk of ['', 'hello there', '{bad json', '{"a":1}']) assert.equal(parseCredentials('claude', junk), null);
  assert.equal(parseCredentials('other', 'x'.repeat(40)), null);
});

test('usage: Claude and ChatGPT readings become bars', () => {
  const claude = parseClaudeUsage({
    five_hour: { utilization: 6.2, resets_at: '2026-11-15T20:20:00Z' }, seven_day: { utilization: 49, resets_at: '2026-11-21T09:00:00Z' },
    seven_day_fable: { utilization: 45, resets_at: '2026-11-21T09:00:00Z' }, seven_day_opus: null, extra_usage: { is_enabled: false },
  });
  assert.deepEqual(claude.map((b) => [b.label, b.used_pct]), [['Session (5 hours)', 6], ['Weekly, all models', 49], ['Weekly, fable', 45]]);
  const chat = parseChatgptUsage({ rate_limit: { primary_window: { used_percent: 20, limit_window_seconds: 18000, reset_after_seconds: 600 },
    secondary_window: { used_percent: 3, limit_window_seconds: 604800, reset_at: 1795000000 } } }, 1_000_000);
  assert.deepEqual(chat.map((b) => [b.label, b.used_pct]), [['Session (5 hours)', 20], ['Weekly', 3]]);
  assert.equal(chat[0].resets, new Date(1_000_000 + 600_000).toISOString());
  assert.equal(parseClaudeUsage(null).length, 0);
  assert.equal(parseChatgptUsage({}).length, 0);
});

test('usage: an expired token, an error and a bad reply are told apart', async () => {
  const ok = (status, text = '{}') => async () => ({ status, text });
  await assert.rejects(fetchUsage('claude', { token: 'x' }, ok(401)), (e) => e instanceof UsageError && e.code === 'expired');
  await assert.rejects(fetchUsage('claude', { token: 'x' }, ok(500)), (e) => e.code === 'failed');
  await assert.rejects(fetchUsage('claude', { token: 'x' }, ok(200, 'not json')), (e) => e.code === 'failed');
  await assert.rejects(fetchUsage('chatgpt_dot', { token: 'x' }, async () => { throw new Error('net'); }), (e) => e.code === 'failed');
  let seen;
  const bars = await fetchUsage('chatgpt_dot', { token: 'tok123', account_id: 'acct9' }, async (url, o) => { seen = { url, o }; return { status: 200, text: JSON.stringify({ rate_limit: { primary_window: { used_percent: 1, limit_window_seconds: 18000 } } }) }; });
  assert.equal(bars.length, 1);
  assert.equal(seen.o.headers.authorization, 'Bearer tok123');
  assert.equal(seen.o.headers['chatgpt-account-id'], 'acct9');
});
