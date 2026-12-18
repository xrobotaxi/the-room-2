import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

// Exercise the actual picker, chooser cards and primary button with a DOM stub.
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
function chunk(begin, end) {
  const i = app.indexOf(begin), j = app.indexOf(end, i + 1);
  assert.ok(i >= 0 && j > i);
  return app.slice(i, j);
}
const choice = chunk('const pilot = state.user?.summonPilot', '// A setup that was started');
const action = chunk('pilot ? pilot.controls(ready)', "h('button', { class: 'wide' + (proInfo?.pro");
const agent = id => ({ id, label: id, state: 'available', connected: true, armed: [] });
function picker(options = {}) {
  const { roomId = 'r_one', store = new Map(), owner = 'u_first', summonOne = async () => {} } = options;
  const state = { user: { id: owner, summonPilot: 'flag' in options ? options.flag : true }, room: { id: roomId } };
  const h = (tag, attrs, ...kids) => ({ tag, attrs, kids: kids.flat().filter(v => v != null && v !== false) });
  const context = { h, state, roomId, summonOne, LABEL: { available: 'Ready' }, act: fn => fn, btnIcon: () => null,
    usageBars: () => null, avatar: () => null, leaveChooser: fn => fn, drawChooser: () => {}, copyBox: text => text, drawSide: () => {},
    localStorage: { getItem: k => store.get(k), setItem: (k, v) => store.set(k, v) } };
  const code = choice + '({pilot, state, agentCard, button: ready => h("div", {}, ' + action + ').kids[0]})';
  return runInNewContext(code, context);
}
function toggle(ui, id, checked = true) {
  ui.pilot.teamPicker(agent(id)).kids[0].attrs.onchange({ target: { checked } });
}
test('non-pilot accounts ignore saved team data and retain the original actions and chooser', async () => {
  for (const flag of [undefined, false, 'true', 1, null]) {
    let reads = 0;
    const calls = [];
    const ui = picker({ flag, store: { get() { reads++; return '["a"]'; } }, summonOne: a => calls.push(a.id) });
    assert.equal(ui.pilot, null);
    assert.equal(reads, 0);
    const card = ui.agentCard({ ...agent('a'), provider: 'claude', standby_enabled: true });
    assert.doesNotMatch(JSON.stringify(card), /checkbox|standby|automatic joins|My team/);
    const button = ui.button([agent('a'), agent('b')]);
    assert.equal(button.kids[0], 'Summon assistants');
    await button.attrs.onclick();
    assert.deepEqual(calls, ['a', 'b']);
  }
});
test('saved picks apply only to this browser account and room, and never broaden when a member is unavailable', async () => {
  const store = new Map(), calls = [], ready = ['A', 'B', 'C'].map(agent);
  const first = picker({ store });
  toggle(first, 'A'); toggle(first, 'B'); toggle(first, 'C'); toggle(first, 'C', false);
  for (const other of [{ owner: 'u_other' }, { roomId: 'r_other' }])
    assert.equal(picker({ store, ...other }).button(ready).kids[0], 'Summon all (3)');
  const loaded = picker({ store, summonOne: a => calls.push(a.id) });
  assert.equal(loaded.button([agent('C')]).kids[0], 'Review my team');
  const btn = loaded.button([{ ...agent('A'), api: { locked: true } }, agent('B'), agent('C')]);
  assert.equal(btn.kids[0], 'Summon my team (1)');
  await btn.attrs.onclick();
  assert.deepEqual(calls, ['B']);
  assert.equal(loaded.pilot.teamPicker({ ...agent('Z'), controls: { paused: true } }), null);
  loaded.state.user.id = 'u_other';
  await btn.attrs.onclick();
  assert.deepEqual(calls, ['B']);
});
test('a blocked storage write leaves the in-room team functional and shows a warning', () => {
  const ui = picker({ store: { get() { throw Error('blocked'); }, set() { throw Error('blocked'); } } });
  toggle(ui, 'A');
  assert.match(ui.pilot.notice.textContent, /unavailable/);
  assert.equal(ui.button(['A', 'B'].map(agent)).kids[0], 'Summon my team (1)');
});
test('team starts cap concurrency, coalesce clicks and report individual failures', async () => {
  let count = 0, peak = 0, current = 0;
  const ui = picker({ summonOne: async a => {
    count++; peak = Math.max(peak, ++current);
    await new Promise(resolve => setImmediate(resolve)); current--;
    if (a.label === 'B') throw new Error('offline');
  } });
  const batch = Array.from('ABCDE', agent);
  const btn = ui.button(batch);
  const p = btn.attrs.onclick();
  assert.equal(ui.button(batch).attrs.disabled, true);
  await btn.attrs.onclick();
  await assert.rejects(p, /B .*offline/);
  assert.equal(count, 5);
  assert.equal(peak, 3);
  assert.equal(ui.button(batch).attrs.disabled, false);
});
test('Astra setup is room-scoped and Claude standby requires both capability and user activation', () => {
  const { pilot } = picker();
  const a = { ...agent('A'), provider: 'chatgpt_dot' };
  assert.match(pilot.setupInvite(a).kids.at(-1), /room.invitation for room r_one only/);
  assert.equal(pilot.setupInvite({ ...a, armed: ['events'] }), null);
  const c = { ...a, provider: 'claude' };
  assert.equal(pilot.setupInvite(c), null);
  const setup = pilot.setupInvite({ ...c, standby_enabled: true });
  assert.match(setup.kids.at(-1), /rooms_standby.*r_one.*480/);
  assert.match(setup.kids.at(-1), /rooms_join.*invitation_id and room r_one/);
  assert.doesNotMatch(setup.kids.at(-1), /rooms_pending_invitations/);
  assert.match(setup.kids[2].attrs.href, /^claude:\/\/claude\.ai\/new\?q=/);
  const armed = { ...c, standby_enabled: true, standby_until: new Date(Date.now() + 30000).toISOString() };
  assert.match(pilot.status(armed), /on standby/);
  assert.equal(pilot.setupInvite(armed), null);
  assert.match(pilot.status({ ...c, armed: ['claude_task'] }), /Claude Code/);
});
test('manual fallback preserves the copy option and keeps secrets out of the draft link', () => {
  const { pilot } = picker();
  const inv = { id: 'inv_123', room: 'r_local', manual_line: 'sensitive' };
  const a = { provider: 'claude', state: 'summoned', label: 'SensitiveName', invitation: inv };
  const card = pilot.manual(a), url = decodeURIComponent(card.kids[1].attrs.href);
  assert.equal(card.kids.at(-1), 'sensitive');
  assert.match(url, /^claude:\/\/claude\.ai\/new\?q=.*inv_123/);
  assert.doesNotMatch(url, /r_local|sensitive|https:|\/mcp\//i);
  assert.equal(pilot.manual({ ...a, invitation: { ...inv, id: 'inv_123&token=oops' } }).kids.length, 2);
  assert.equal(pilot.manual({ ...a, invitation: { ...inv, via: 'claude_standby' } }), null);
  assert.equal(pilot.manual({ ...a, state: 'in_room' }), null);
});
