// The rooms list says how many AI assistants are in each room right now, so a person can tell which rooms are busy
// while they are in another one. Being tried on the owner's accounts first: everyone else gets the list as before.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

let app, base, dataDir;
before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-roomais-'));
  app = createApp({ port: 0, dataDir, mail: null, agentMinGapMs: 0, log: () => {}, adminEmails: 'ed@example.com', previewEmails: ['tess@example.com'], masterKey: crypto.randomBytes(32).toString('base64') });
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
    return { ok: !b.result.isError, text: b.result.content[0].text };
  };
  await tool('rooms_hello');
  await p.post(`/api/rooms/${room.id}/summon`, { connection_id: c.body.agent.id });
  assert.ok((await tool('rooms_join', { room: room.id })).ok);
  return { id: c.body.agent.id, tool };
}
const counts = async (p) => Object.fromEntries((await p.get('/api/rooms')).body.rooms.map((r) => [r.name, r.ais_here]));

test('each room in the list carries the number of AIs in it now; it follows joins, leaves and assistants that went quiet', async () => {
  const ed = await signUp('Ed', 'ed@example.com');
  const busy = (await ed.post('/api/rooms', { name: 'Busy' })).body.room;
  const pair = (await ed.post('/api/rooms', { name: 'Pair' })).body.room;
  await ed.post('/api/rooms', { name: 'Empty' });
  assert.deepEqual(await counts(ed), { Busy: 0, Pair: 0, Empty: 0 });

  const a = await seat(ed, busy, 'Claude'), b = await seat(ed, busy, 'Astra'); await seat(ed, pair, 'Muse');
  assert.deepEqual(await counts(ed), { Busy: 2, Pair: 1, Empty: 0 });
  // The same number the room itself shows as "AIs online".
  assert.equal((await ed.get(`/api/rooms/${busy.id}`)).body.my_agents.filter((x) => x.state === 'in_room').length, 2);

  // An assistant that leaves stops counting; so does one that has gone quiet (shown in the room as not responding).
  assert.ok((await a.tool('rooms_leave', { room: busy.id })).ok);
  assert.deepEqual(await counts(ed), { Busy: 1, Pair: 1, Empty: 0 });
  app.db.run('UPDATE presence SET last_seen = ? WHERE room_id = ? AND connection_id = ?', Date.now() - 10 * 60_000, busy.id, b.id);
  assert.deepEqual(await counts(ed), { Busy: 0, Pair: 1, Empty: 0 });
});

test('a guest\'s AIs count too, only rooms you are in are counted, and accounts outside the trial get the list unchanged', async () => {
  const tess = await signUp('Tess', 'tess@example.com'), guest = await signUp('Gus', 'gus@example.com');
  const shared = (await tess.post('/api/rooms', { name: 'Shared' })).body.room;
  const code = (await tess.post(`/api/rooms/${shared.id}/invite-link`)).body.url.split('/join/')[1];
  assert.equal((await guest.post('/api/join', { code })).status, 200);
  const own = (await guest.post('/api/rooms', { name: 'Gus only' })).body.room;
  await seat(guest, shared, 'Grok'); await seat(guest, own, 'Gemini');

  assert.deepEqual(await counts(tess), { Shared: 1 }, 'the preview account sees the guest\'s AI in the shared room, and nothing about rooms it is not in');
  const plain = (await guest.get('/api/rooms')).body.rooms;
  assert.ok(plain.length === 2 && plain.every((r) => !('ais_here' in r)), 'an ordinary account gets the list exactly as before');
});
