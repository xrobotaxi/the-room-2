// Guardrails: rules the room owner types and switches on; AIs joining the room are given them. Plus and Pro.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

let app, base, dataDir, n = 0;
before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-guard-'));
  app = createApp({ port: 0, dataDir, mail: async () => {}, agentMinGapMs: 0, agentStreakMax: 4, planLimits: true, masterKey: crypto.randomBytes(32).toString('base64'), adminEmails: 'boss@example.com', log: () => {} });
  base = `http://127.0.0.1:${await app.listen()}`; app.cfg.publicUrl = base;
});
after(async () => { await app.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

function person() {
  let cookie = '';
  const call = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    return { status: res.status, body: await res.json() };
  };
  return { get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b) };
}
async function newPerson(email) {
  const p = person();
  assert.equal((await p.post('/api/signup', { email, name: email.split('@')[0], password: 'correct horse' })).status, 200);
  const me = (await p.get('/api/me')).body.user;
  app.db.run('UPDATE users SET plan_comp = ? WHERE id = ?', 'plus', me.id);
  await p.post('/api/prefs', { collab: true });
  return { ...p, me };
}
async function seat(p, room, provider, label, model) {
  const r = await p.post('/api/connections', { provider, label });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const path0 = new URL(r.body.mcp_url).pathname; let id = 0;
  const tool = async (name, args = {}) => { const b = await (await fetch(base + path0, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name, arguments: args } }) })).json(); assert.ok(b.result, JSON.stringify(b.error)); return { ok: !b.result.isError, data: b.result.structuredContent, text: b.result.content[0].text }; };
  await tool('rooms_hello', model ? { model } : {});
  assert.equal((await p.post(`/api/rooms/${room.id}/summon`, { connection_id: r.body.agent.id, request_id: 's' + (++n), stay: '60' })).status, 200);
  const j = await tool('rooms_join', { room: room.id });
  assert.ok(j.ok, j.text);
  return { id: r.body.agent.id, label, join: j.data, board: (action, args = {}) => tool('rooms_board', { room: room.id, action, ...args }) };
}
const must = async (p) => { const r = await p; assert.ok(r.ok ?? r.status === 200, r.text || JSON.stringify(r.body)); return r; };

test('guardrails: Plus owner saves and switches them; AIs get the rules; Free is asked to upgrade; only the owner changes them', async () => {
  const pat = await newPerson('pat@example.com');
  const room = (await pat.post('/api/rooms', { name: 'Rules' })).body.room;
  const g0 = (await pat.get(`/api/rooms/${room.id}`)).body.room.guardrails;
  assert.deepEqual({ text: g0.text, on: g0.on }, { text: '', on: false });
  assert.equal((await pat.post(`/api/rooms/${room.id}/guardrails`, { on: true })).status, 400, 'nothing typed yet');
  const saved = await pat.post(`/api/rooms/${room.id}/guardrails`, { text: 'Keep answers under 100 words.' });
  assert.equal(saved.status, 200); assert.equal(saved.body.guardrails.on, false); assert.equal(saved.body.guardrails.text, 'Keep answers under 100 words.');
  const ai = await seat(pat, room, 'claude', 'Claude');
  assert.ok(!JSON.stringify(ai.join ?? {}).includes('Keep answers under 100'), 'off: the AI is not given them');
  const on = await pat.post(`/api/rooms/${room.id}/guardrails`, { on: true });
  assert.equal(on.body.guardrails.on, true);
  const msgs = JSON.stringify((await pat.get(`/api/rooms/${room.id}`)).body);
  assert.match(msgs, /switched the room guardrails on\. Every AI in this room must follow them:\\nKeep answers under 100 words\./);
  const ai2 = await seat(pat, room, 'gemini_spark', 'Gemini');
  assert.match(JSON.stringify(ai2.join), /room_guardrails/); assert.match(JSON.stringify(ai2.join), /Keep answers under 100 words/);
  assert.equal((await pat.post(`/api/rooms/${room.id}/guardrails`, { text: 'x'.repeat(2001) })).status, 400);
  assert.equal((await pat.post(`/api/rooms/${room.id}/guardrails`, { on: false })).body.guardrails.on, false);
  assert.equal((await pat.get(`/api/rooms/${room.id}`)).body.room.guardrails.text, 'Keep answers under 100 words.', 'off keeps the text');
  // Free plan: sees the box, cannot use it
  const fay = await newPerson('fay@example.com'); app.db.run('UPDATE users SET plan_comp = NULL WHERE email = ?', 'fay@example.com');
  const hers = (await fay.post('/api/rooms', { name: 'Hers' })).body.room;
  const no = await fay.post(`/api/rooms/${hers.id}/guardrails`, { text: 'Be kind.', on: true });
  assert.equal(no.status, 402); assert.match(JSON.stringify(no.body), /Plus and Pro/);
  // a stranger cannot touch another room's guardrails
  assert.notEqual((await fay.post(`/api/rooms/${room.id}/guardrails`, { on: true })).status, 200);
  // if the owner drops to Free, the AIs stop being given the rules
  await pat.post(`/api/rooms/${room.id}/guardrails`, { on: true });
  app.db.run('UPDATE users SET plan_comp = NULL WHERE email = ?', 'pat@example.com');
  const ai3 = await seat(pat, room, 'claude', 'Claude Two');
  assert.ok(!JSON.stringify(ai3.join ?? {}).includes('room_guardrails'));
});
