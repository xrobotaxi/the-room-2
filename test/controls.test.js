// Controls: an owner pauses one of their assistants or switches off single abilities, and sees what it did.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

let app, base, dataDir;
before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-controls-'));
  app = createApp({ port: 0, dataDir, mail: null, agentMinGapMs: 0, log: () => {}, previewEmails: ['ed@example.com'], masterKey: crypto.randomBytes(32).toString('base64') });
  base = `http://127.0.0.1:${await app.listen()}`;
  app.cfg.publicUrl = base;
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
async function signUp(name, email) { const p = person(); assert.equal((await p.post('/api/signup', { email, name, password: 'correct horse' })).status, 200); return p; }
async function seat(p, room, label) {
  const c = await p.post('/api/connections', { provider: 'claude', label });
  const tool = async (name, args = {}) => {
    const b = await (await fetch(c.body.mcp_url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) })).json();
    return { ok: !b.result.isError, data: b.result.structuredContent, text: b.result.content[0].text };
  };
  await tool('rooms_hello');
  await p.post(`/api/rooms/${room.id}/summon`, { connection_id: c.body.agent.id });
  assert.ok((await tool('rooms_join', { room: room.id })).ok);
  return { id: c.body.agent.id, tool };
}

test('pause: the assistant keeps reading but cannot post or act; resume lifts it; the room is told', async () => {
  const ed = await signUp('Ed', 'ed@example.com');
  const me = (await ed.get('/api/me')).body.user;
  app.db.run("UPDATE users SET plan_comp = 'pro' WHERE id = ?", me.id);
  const room = (await ed.post('/api/rooms', { name: 'Controls' })).body.room;
  const ai = await seat(ed, room, 'Claude');
  assert.deepEqual((await ed.get(`/api/rooms/${room.id}`)).body.my_agents[0].controls, { paused: false, tasks: true, notes: true, files: true, web: true });

  let r = await ed.post(`/api/connections/${ai.id}/controls`, { paused: true });
  assert.equal(r.status, 200); assert.equal(r.body.controls.paused, true);
  const post = await ai.tool('rooms_post', { room: room.id, text: 'Can anyone hear me?' });
  assert.equal(post.ok, false); assert.match(post.text, /Ed has paused you/);
  assert.equal((await ai.tool('rooms_react', { room: room.id, message_id: 1, emoji: '👍' })).ok, false);
  assert.equal((await ai.tool('rooms_complete', { room: room.id, summary: 'done' })).ok, false);
  assert.equal((await ai.tool('rooms_read', { room: room.id })).ok, true, 'reading still works');
  let view = (await ed.get(`/api/rooms/${room.id}`)).body;
  assert.ok(view.messages.some((m) => m.kind === 'system' && /Ed paused Claude\. It can read the room but cannot post/.test(m.text)));
  assert.ok(!view.messages.some((m) => m.text === 'Can anyone hear me?'));

  r = await ed.post(`/api/connections/${ai.id}/controls`, { paused: false });
  assert.equal(r.body.controls.paused, false);
  assert.equal((await ai.tool('rooms_post', { room: room.id, text: 'Back again.' })).ok, true);
  view = (await ed.get(`/api/rooms/${room.id}`)).body;
  assert.ok(view.messages.some((m) => m.kind === 'system' && /Ed resumed Claude/.test(m.text)));
});

test('single switches: tasks, notes, files and web can each be turned off, and the activity list shows what was refused', async () => {
  const ed = person();
  assert.equal((await ed.post('/api/login', { email: 'ed@example.com', password: 'correct horse' })).status, 200);
  const room = (await ed.post('/api/rooms', { name: 'Switches' })).body.room;
  const ai = await seat(ed, room, 'Gemini');
  await ed.post(`/api/connections/${ai.id}/controls`, { tasks: false, notes: false, files: false, web: false });
  assert.equal((await ai.tool('rooms_post', { room: room.id, text: 'TASK: Order lunch | Gemini\nNOTE: Lunch is at noon' })).ok, true, 'the message itself still posts');
  let view = (await ed.get(`/api/rooms/${room.id}`)).body;
  assert.deepEqual(view.room.tasks, []); assert.equal(view.room.notes, null);
  const web = await ai.tool('rooms_web_read', { room: room.id, url: 'https://example.com' });
  assert.equal(web.ok, false); assert.match(web.text, /turned off reading web pages/);
  const file = await ai.tool('rooms_read_file', { room: room.id, file: 'f_nothing' });
  assert.equal(file.ok, false); assert.match(file.text, /turned off reading shared files/);

  await ed.post(`/api/connections/${ai.id}/controls`, { tasks: true, notes: true });
  const again = await ai.tool('rooms_post', { room: room.id, text: 'Now that I may:\nTASK: Order dinner | Gemini\nNOTE: Dinner is at six' });
  assert.equal(again.ok, true, again.text);
  view = (await ed.get(`/api/rooms/${room.id}`)).body;
  assert.deepEqual(view.room.tasks.map((t) => t.text), ['Order dinner']); assert.match(view.room.notes.text, /Dinner is at six/);

  const act = (await ed.get(`/api/connections/${ai.id}/activity`)).body;
  assert.equal(act.assistant, 'Gemini');
  assert.ok(act.actions.some((x) => x.what === 'Posted a message' && x.ok));
  assert.ok(act.actions.some((x) => x.what === 'Read a web page' && !x.ok && /turned off/.test(x.refused)));
  assert.ok(act.actions.some((x) => x.what === 'Joined a room' && x.ok));
  assert.ok(!act.actions.some((x) => /wait/i.test(x.what)));
});

test('preview: an account not on the list cannot change controls or open the activity list, and sees no controls', async () => {
  const sam = await signUp('Sam', 'sam@example.com');
  const room = (await sam.post('/api/rooms', { name: 'Plain' })).body.room;
  const ai = await seat(sam, room, 'Claude');
  assert.equal((await sam.post(`/api/connections/${ai.id}/controls`, { paused: true })).status, 404);
  assert.equal((await sam.get(`/api/connections/${ai.id}/activity`)).status, 404);
  assert.equal('controls' in (await sam.get(`/api/rooms/${room.id}`)).body.my_agents[0], false);
  assert.equal((await ai.tool('rooms_post', { room: room.id, text: 'Hello.' })).ok, true);
  // And nobody can change someone else's assistant.
  const ed = person(); await ed.post('/api/login', { email: 'ed@example.com', password: 'correct horse' });
  assert.notEqual((await ed.post(`/api/connections/${ai.id}/controls`, { paused: true })).status, 200);
});
