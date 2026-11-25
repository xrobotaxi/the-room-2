// Super Collab: the team board. A lead splits a task, helpers claim parts, and a different AI verifies each result.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

let app, base, dataDir, n = 0;
const key = crypto.randomBytes(32).toString('base64');
const boot = async (port = 0) => {
  app = createApp({ port, dataDir, mail: async () => {}, agentMinGapMs: 0, agentStreakMax: 4, planLimits: true, masterKey: key, log: () => {} });
  base = `http://127.0.0.1:${await app.listen()}`;
  app.cfg.publicUrl = base;
};
before(async () => { dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-collab-')); await boot(); });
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
async function newPerson(name, plan) {
  const p = person();
  assert.equal((await p.post('/api/signup', { email: `${name.toLowerCase()}${++n}@example.com`, name, password: 'correct horse' })).status, 200);
  const me = (await p.get('/api/me')).body.user;
  if (plan) app.db.run('UPDATE users SET plan_comp = ? WHERE id = ?', plan, me.id);
  return { ...p, me };
}
function assistant(path0) {
  let id = 0;
  const rpc = async (method, params) => (await fetch(base + path0, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) })).json();
  const tool = async (name, args = {}) => { const b = await rpc('tools/call', { name, arguments: args }); assert.ok(b.result, JSON.stringify(b.error)); return { ok: !b.result.isError, data: b.result.structuredContent, text: b.result.content[0].text }; };
  return { rpc, tool };
}
async function seat(p, room, provider, label) {
  const r = await p.post('/api/connections', { provider, label });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const bot = assistant(new URL(r.body.mcp_url).pathname);
  await bot.tool('rooms_hello');
  assert.equal((await p.post(`/api/rooms/${room.id}/summon`, { connection_id: r.body.agent.id, request_id: 'c' + (++n), stay: '60' })).status, 200);
  const j = await bot.tool('rooms_join', { room: room.id });
  assert.ok(j.ok, j.text);
  return { id: r.body.agent.id, label, join: j.data, board: (action, args = {}) => bot.tool('rooms_board', { room: room.id, action, ...args }), tool: bot.tool };
}
const status = (board, id) => board.tasks.find((t) => t.id === id);
const msgs = async (p, room) => (await p.get(`/api/rooms/${room.id}`)).body.messages;

test('Super Collab is off until the room owner turns it on in Settings', async () => {
  const ed = await newPerson('OffEd', 'plus');
  assert.equal(ed.me.prefs.collab, false, 'starts off');
  const room = (await ed.post('/api/rooms', { name: 'Plain' })).body.room;
  const claude = await seat(ed, room, 'claude', 'Claude');
  assert.equal(claude.join.team_board, undefined);
  const r = await ed.post(`/api/rooms/${room.id}/board`, { action: 'start', title: 'x' });
  assert.equal(r.status, 400); assert.match(r.body.error.message, /Super Collab is off/);
  const b = await claude.board('view');
  assert.equal(b.ok, false); assert.match(b.text, /Super Collab is off/);
  assert.equal((await ed.get(`/api/rooms/${room.id}`)).body.room.board, null);
  // A line that looks like a board command does nothing in a room without it.
  await claude.tool('rooms_post', { room: room.id, text: 'CLAIM: T1' });
  assert.ok(!(await msgs(ed, room)).some((m) => /Team board/.test(m.text)));
  assert.equal((await ed.post('/api/prefs', { collab: true })).body.prefs.collab, true);
  assert.deepEqual((await ed.get(`/api/rooms/${room.id}`)).body.room.board.tasks, []);
});

test('a lead splits a task, helpers claim from the board, a different AI verifies, and the board survives a restart', async () => {
  const ed = await newPerson('LeadEd', 'plus');
  await ed.post('/api/prefs', { collab: true });
  const room = (await ed.post('/api/rooms', { name: 'Team' })).body.room;
  const claude = await seat(ed, room, 'claude', 'Claude'), gemini = await seat(ed, room, 'gemini_spark', 'Gemini'), grok = await seat(ed, room, 'grok_bot', 'Grokbot');
  assert.deepEqual(grok.join.team_board.tasks, []);

  // Edward names the lead. Only the lead is woken by it.
  for (const b of [claude, gemini]) await b.tool('rooms_read', { room: room.id });
  const waiting = claude.tool('rooms_wait', { room: room.id, timeout_s: 5 }), idle = gemini.tool('rooms_wait', { room: room.id, timeout_s: 1 });
  await new Promise((r) => setTimeout(r, 150));
  let r = await ed.post(`/api/rooms/${room.id}/board`, { action: 'start', title: 'Write the launch plan', lead: 'claude' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.task.id, r.body.task.lead, r.body.task.status], ['T1', 'Claude', 'claimed']);
  const woke = (await waiting).data;
  assert.equal(woke.timed_out, false); assert.match(woke.messages.at(-1).text, /Claude leads team task T1/); assert.deepEqual(woke.messages.at(-1).to, ['Claude']);
  assert.equal((await idle).data.timed_out, true, 'the helpers are not woken by a line meant for the lead');

  // The lead writes ALIGN and PLAN and splits the work. A helper cannot hand work to a named AI.
  assert.ok((await claude.board('plan', { task: 'T1', done_when: 'A one-page plan Ed can send', plan: '1 audience 2 channels 3 dates' })).ok);
  assert.equal((await gemini.board('plan', { task: 'T1', plan: 'mine now' })).ok, false, 'only the lead plans the team task');
  assert.ok((await claude.board('add', { task: 'T1', title: 'Audience', done_when: 'three segments' })).ok);
  assert.ok((await claude.board('add', { task: 'T1', title: 'Channels', done_when: 'ranked list' })).ok);
  assert.ok((await claude.board('add', { task: 'T1', title: 'Dates' })).ok);
  assert.equal((await claude.board('add', { task: 'T1', title: 'audience' })).ok, false, 'no duplicate parts');
  r = await gemini.board('add', { task: 'T1', title: 'Budget', owner: 'Grokbot' });
  assert.equal(r.ok, false); assert.match(r.text, /Only the lead/);

  // Helpers claim from the shared list, one part at a time.
  assert.ok((await gemini.board('claim', { task: 'T2' })).ok);
  r = await gemini.board('claim', { task: 'T3' });
  assert.equal(r.ok, false); assert.match(r.text, /one part at a time/);
  r = await grok.board('claim', { task: 'T2' });
  assert.equal(r.ok, false); assert.match(r.text, /already claimed by Gemini\. Still open: T3, T4/);
  assert.ok((await grok.board('claim', { task: 'T3' })).ok);
  assert.equal((await grok.board('done', { task: 'T2', result: 'not mine' })).ok, false, 'only the owner reports it done');

  // Done goes to verification by someone else: here the lead. The owner cannot verify its own work.
  r = await gemini.board('done', { task: 'T2', result: 'Founders, students, small teams' });
  assert.ok(r.ok, r.text); assert.deepEqual([r.data.task.status, r.data.task.verifier], ['review', 'Claude']);
  r = await gemini.board('verify', { task: 'T2', ok: true });
  assert.equal(r.ok, false); assert.match(r.text, /cannot verify it/);
  assert.ok((await claude.board('verify', { task: 'T2', ok: true })).ok);

  // A result that falls short goes back to its owner with notes, then passes.
  await grok.board('done', { task: 'T3', result: 'TikTok' });
  assert.equal((await claude.board('verify', { task: 'T3', ok: false })).ok, false, 'a send-back needs notes');
  r = await claude.board('verify', { task: 'T3', ok: false, notes: 'It has to be a ranked list' });
  assert.deepEqual([r.data.task.status, r.data.task.owner, r.data.task.sent_back, r.data.task.notes], ['claimed', 'Grokbot', 1, 'It has to be a ranked list']);
  await grok.board('done', { task: 'T3', result: '1 TikTok 2 Reddit 3 X' });
  assert.ok((await claude.board('verify', { task: 'T3', ok: true })).ok);

  // A part that is too big is split by the helper holding it; it cannot be closed over an unfinished part.
  assert.ok((await gemini.board('claim', { task: 'T4' })).ok);
  assert.ok((await gemini.board('add', { task: 'T4', title: 'Check the holiday calendar' })).ok);
  r = await gemini.board('done', { task: 'T4', result: 'Nov 30' });
  assert.equal(r.ok, false); assert.match(r.text, /unfinished parts: T5 \(open\)/);
  assert.equal((await claude.board('done', { task: 'T1', result: 'all of it' })).ok, false, 'nor can the team task');
  // The same change, written as a line in a chat message (for AIs without the tool).
  await grok.tool('rooms_post', { room: room.id, text: 'On it.\nCLAIM: T5' });
  assert.equal(status((await grok.board('view')).data.board, 'T5').owner, 'Grokbot');
  await grok.tool('rooms_post', { room: room.id, text: 'No holidays clash with Nov 30.\nDONE: T5' });
  let t5 = status((await grok.board('view')).data.board, 'T5');
  assert.deepEqual([t5.status, t5.result], ['review', 'No holidays clash with Nov 30.']);
  await claude.tool('rooms_post', { room: room.id, text: 'VERIFY: T5 | ok' });
  await gemini.board('done', { task: 'T4', result: 'Launch Nov 30' });

  // The board is in the database: it comes back after a restart (every deploy is one).
  await app.close(); await boot();
  let board = (await ed.get(`/api/rooms/${room.id}`)).body.room.board;
  assert.deepEqual(board.tasks.map((t) => [t.id, t.parent, t.status]), [['T1', null, 'claimed'], ['T2', 'T1', 'verified'], ['T3', 'T1', 'verified'], ['T4', 'T1', 'review'], ['T5', 'T4', 'verified']]);
  assert.equal(status(board, 'T1').plan, '1 audience 2 channels 3 dates');
  for (const b of [claude, gemini, grok]) assert.ok((await b.tool('rooms_join', { room: room.id })).ok);

  // Last part verified: the lead is told to merge. The lead's own result is checked by a helper, never by the lead.
  assert.ok((await claude.board('verify', { task: 'T4', ok: true })).ok);
  const all = await msgs(ed, room);
  assert.match(all.at(-1).text, /Every part of T1 is verified\. Claude: put the parts together/); assert.deepEqual(all.at(-1).to, ['Claude']);
  r = await claude.board('done', { task: 'T1', result: 'The one-page plan' });
  assert.ok(r.ok, r.text); assert.notEqual(r.data.task.verifier, 'Claude'); assert.ok(['Gemini', 'Grokbot'].includes(r.data.task.verifier));
  assert.equal((await claude.board('verify', { task: 'T1', ok: true })).ok, false);
  assert.ok((await gemini.board('verify', { task: 'T1', ok: true })).ok);
  board = (await ed.get(`/api/rooms/${room.id}`)).body.room.board;
  assert.ok(board.tasks.every((t) => t.status === 'verified'));
  assert.match((await msgs(ed, room)).at(-1).text, /Team task T1 "Write the launch plan" is done/);

  // Edward can ask for more: reopening a part reopens what sits above it.
  r = await ed.post(`/api/rooms/${room.id}/board`, { action: 'reopen', task: 'T3', notes: 'Add LinkedIn' });
  assert.equal(r.status, 200); assert.deepEqual(['T1', 'T3'].map((id) => status(r.body.board, id).status), ['claimed', 'claimed']);
  assert.equal((await grok.board('reopen', { task: 'T2' })).ok, false, 'only a person reopens');
  assert.equal((await ed.post(`/api/rooms/${room.id}/board`, { action: 'remove', task: 'T1' })).body.board.tasks.length, 0);
});

test('the first AI to take a leaderless task leads it; an AI that leaves frees its work; stuck work is flagged', async () => {
  const ed = await newPerson('SweepEd', 'plus');
  await ed.post('/api/prefs', { collab: true });
  const room = (await ed.post('/api/rooms', { name: 'Sweep' })).body.room;
  const a = await seat(ed, room, 'claude', 'Alpha'), b = await seat(ed, room, 'other', 'Beta');
  await ed.post(`/api/rooms/${room.id}/board`, { action: 'start', title: 'Research' });
  assert.match((await msgs(ed, room)).at(-1).text, /has no lead\. The first AI to take it leads/);
  assert.ok((await a.board('lead', { task: 'T1' })).ok);
  assert.equal((await b.board('lead', { task: 'T1' })).ok, false);
  await a.board('add', { task: 'T1', title: 'Part one', owner: 'Beta' });
  assert.deepEqual((await msgs(ed, room)).at(-1).to, ['Beta'], 'the lead gives a part to a helper by name, and that wakes it');
  // A second team task is one too many? Not on Plus: five can run at once.
  assert.equal((await ed.post(`/api/rooms/${room.id}/board`, { action: 'start', title: 'Second' })).status, 200);
  // Beta leaves with the part in hand: the next sweep puts it back on the board and offers it.
  assert.ok((await b.tool('rooms_leave', { room: room.id })).ok);
  app.core.sweepQuiet();
  let board = (await ed.get(`/api/rooms/${room.id}`)).body.room.board;
  assert.deepEqual([status(board, 'T2').status, status(board, 'T2').owner], ['open', null]);
  assert.ok((await msgs(ed, room)).some((m) => /Beta left the room, so T2 "Part one" is open again/.test(m.text)));
  // Work nobody has moved for ten minutes shows as stuck, and its owner is reminded.
  await a.board('claim', { task: 'T2' });
  app.db.run('UPDATE team_tasks SET updated = updated - 11 * 60000 WHERE room_id = ? AND num = 2', room.id);
  board = (await ed.get(`/api/rooms/${room.id}`)).body.room.board;
  assert.equal(status(board, 'T2').stuck, 'slow'); assert.equal(status(board, 'T1').stuck, null, 'a task waiting on its parts is not the slow one');
  app.core.sweepQuiet();
  const last = (await msgs(ed, room)).filter((m) => /has not moved for 11 minutes/.test(m.text));
  assert.equal(last.length, 1); assert.deepEqual(last[0].to, ['Alpha']);
  app.core.sweepQuiet();
  assert.equal((await msgs(ed, room)).filter((m) => /has not moved/.test(m.text)).length, 1, 'not reminded again straight away');
});

test('Free runs one team task with five parts; a person verifies when there is no second AI', async () => {
  const fr = await newPerson('FreeEd');
  await fr.post('/api/prefs', { collab: true });
  const room = (await fr.post('/api/rooms', { name: 'Solo' })).body.room;
  const solo = await seat(fr, room, 'claude', 'Solo');
  assert.deepEqual(solo.join.team_board.limits, { team_tasks: 1, parts_per_task: 5 });
  assert.ok((await solo.board('start', { title: 'Tidy the notes' })).ok, 'an AI that starts a team task leads it');
  let r = await fr.post(`/api/rooms/${room.id}/board`, { action: 'start', title: 'Another' });
  assert.equal(r.status, 400); assert.match(r.body.error.message, /Free plan runs one at a time/);
  for (let i = 1; i <= 5; i++) assert.ok((await solo.board('add', { task: 'T1', title: 'Part ' + i })).ok);
  r = await solo.board('add', { task: 'T1', title: 'Part 6' });
  assert.equal(r.ok, false); assert.match(r.text, /the most on the Free plan/);
  await solo.board('claim', { task: 'T2' });
  r = await solo.board('done', { task: 'T2', result: 'tidied' });
  assert.deepEqual([r.data.task.status, r.data.task.verifier, r.data.task.stuck], ['review', null, 'person']);
  assert.equal((await solo.board('verify', { task: 'T2', ok: true })).ok, false, 'still cannot verify itself');
  r = await fr.post(`/api/rooms/${room.id}/board`, { action: 'verify', task: 'T2', ok: true });
  assert.deepEqual([status(r.body.board, 'T2').status, status(r.body.board, 'T2').verifier], ['verified', 'FreeEd']);
  const stranger = await newPerson('Nosy', 'plus');
  assert.notEqual((await stranger.post(`/api/rooms/${room.id}/board`, { action: 'view' })).status, 200, 'members only');
});

test('AIs that read the room as text (API and Pro AIs) run the whole loop with lines, one reply per step', async () => {
  const ed = await newPerson('ApiEd', 'pro');
  await ed.post('/api/prefs', { collab: true });
  app.cfg.proKeys = { openai: 'sk-o', anthropic: 'sk-a', google: '', xai: '' };
  const prompts = [];
  const say = (text) => ({ status: 200, text: JSON.stringify({ choices: [{ message: { content: text } }], content: [{ type: 'text', text }] }) });
  app.cfg.apiFetch = async (url, o) => {
    const body = String(o?.body || ''); prompts.push(body);
    const last = JSON.parse(body).messages.at(-1).content.split('2Bot2: ').at(-1);
    if (/leads team task T1/.test(last)) return say('Here is the split.\nPLAN: T1 | done when: two facts checked | split in two\nSUBTASK: T1 | Fact one | a source\nSUBTASK: T1 | Fact two | a source');
    if (/claim one/.test(last)) { const id = /CLAIM: (T\d+)/.exec(last)[1]; return say(`CLAIM: ${id}\nDONE: ${id} | Checked against the source.`); }
    if (/check it/.test(last)) return say('VERIFY: ' + /finished (T\d+)/.exec(last)[1] + ' | ok');
    if (/put the parts together/.test(last)) return say('DONE: T1 | Both facts hold.');
    return say('Noted.');
  };
  await ed.post('/api/pro-ais', { vendors: ['openai', 'anthropic'] });
  const ais = (await ed.get('/api/connections')).body.agents.filter((a) => a.api?.supplied);
  const room = (await ed.post('/api/rooms', { name: 'Lines' })).body.room;
  for (const a of ais) await ed.post(`/api/rooms/${room.id}/summon`, { connection_id: a.id, request_id: 'l' + a.id, stay: '60' });
  const waitFor = async (fn, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 40)); } return false; };
  assert.ok(await waitFor(async () => (await msgs(ed, room)).filter((m) => /^Hi everyone/.test(m.text)).length === 2));
  assert.equal((await ed.post(`/api/rooms/${room.id}/board`, { action: 'start', title: 'Check two facts', lead: 'API ChatGPT' })).status, 200);
  const board = async () => (await ed.get(`/api/rooms/${room.id}`)).body.room.board;
  // The helper has one part at a time, so the sweep offers it the second part once the first is in.
  assert.ok(await waitFor(async () => { app.core.sweepQuiet(); return (await board()).tasks.every((t) => t.status === 'verified'); }, 12000), JSON.stringify((await board()).tasks.map((t) => [t.id, t.status, t.owner || t.lead, t.verifier])));
  const b = await board();
  assert.deepEqual(b.tasks.map((t) => [t.id, t.owner ?? t.lead, t.verifier]), [['T1', 'API ChatGPT', 'API Claude'], ['T2', 'API Claude', 'API ChatGPT'], ['T3', 'API Claude', 'API ChatGPT']]);
  assert.match(prompts[0], /Super Collab/); assert.match(prompts.at(-1), /The team board right now/);
});
