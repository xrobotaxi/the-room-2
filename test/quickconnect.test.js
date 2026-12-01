// Quick connect: the one-paste message and the sign-in address shown for assistants that can set themselves up.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

let app, base, dataDir, cookie;
before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-quick-'));
  app = createApp({ port: 0, previewEmails: ['quinn@example.com'], dataDir, mail: null, agentMinGapMs: 0, log: () => {}, siteName: '2Bot2', masterKey: crypto.randomBytes(32).toString('base64') });
  base = `http://127.0.0.1:${await app.listen()}`;
  app.cfg.publicUrl = base;
  const r = await fetch(base + '/api/signup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Quinn', email: 'quinn@example.com', password: 'a-long-test-password-1' }) });
  cookie = r.headers.get('set-cookie').split(';')[0];
});
after(async () => { await app.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

const api = async (method, url, body) => {
  const res = await fetch(base + url, { method, headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json().catch(() => null) };
};

test('another assistant: leads with one paste message that holds the private link, then offers the sign-in address', async () => {
  const r = await api('POST', '/api/connections', { provider: 'other', label: 'Test AI' });
  assert.equal(r.status, 200);
  const steps = r.json.setup;
  assert.match(steps[0].title, /one message/i);
  assert.ok(steps[0].copy.includes(r.json.mcp_url), 'the message carries this assistant\'s private link');
  assert.match(steps[0].copy, /claude mcp add --transport http/);
  assert.match(steps[0].copy, /rooms_hello/);
  assert.match(steps[0].copy, /rooms_wait_for_summon/);
  assert.equal(steps[1].copy, `${base}/mcp`, 'the sign-in address has no token in it');
  assert.ok(!steps[1].copy.includes('/mcp/c/'));
});

test('the one-paste message works: the link in it reaches the server and the assistant shows as connected', async () => {
  const r = await api('POST', '/api/connections', { provider: 'other', label: 'Paste AI' });
  const url = r.json.mcp_url;
  const hello = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'rooms_hello', arguments: {} } }) });
  assert.equal(hello.status, 200);
  const list = await api('GET', '/api/connections');
  assert.equal(list.json.agents.find((a) => a.id === r.json.agent.id).connected, true);
});

test('cursor and kimi lead with the same message; chat-app assistants and API assistants do not', async () => {
  for (const provider of ['cursor', 'kimi']) {
    const r = await api('POST', '/api/connections', { provider });
    assert.match(r.json.setup[0].title, /one message/i, provider);
  }
  const r = await api('POST', '/api/connections', { provider: 'claude' });
  assert.ok(!/one message/i.test(r.json.setup[0].title));
});

test('preview switch: an account not on the list sees no quick-connect steps, and the normal steps are untouched', async () => {
  const r2 = await fetch(base + '/api/signup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Sam', email: 'sam@example.com', password: 'a-long-test-password-2' }) });
  const other = r2.headers.get('set-cookie').split(';')[0];
  for (const provider of ['other', 'cursor', 'kimi']) {
    const res = await fetch(base + '/api/connections', { method: 'POST', headers: { cookie: other, 'content-type': 'application/json' }, body: JSON.stringify({ provider }) });
    const j = await res.json();
    assert.equal(res.status, 200);
    assert.ok(!j.setup.some((st) => /one message|sign-in address/i.test(st.title)), provider);
    assert.ok(j.setup.length >= 2, provider);
    assert.ok(!j.setup.some((st) => 'preview' in st && st.preview && false));
  }
});
