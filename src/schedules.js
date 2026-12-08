// Scheduled room work: a task that repeats on a clock. When it is due, the chosen AI is summoned into the room (if it is not
// already there) and handed the task as a message addressed to it; its answer lands in the room like any other reply, and
// counts like any other reply. Nothing runs unless a person set it up, and each room holds only a few.
// Being tried on the owner's accounts first (see schedulesRoom in core.js).
export class ScheduleError extends Error { constructor(message, code = 'bad_schedule', status = 400) { super(message); this.code = code; this.status = status; } }

export const CADENCES = ['daily', 'weekdays', 'weekly'];
const PER_ROOM = 5, TEXT_MAX = 500;
const one = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

// Clock arithmetic in the person's own time zone, so "9:00 every weekday" stays 9:00 across daylight-saving changes.
const validZone = (tz) => { try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; } };
function zoneParts(ms, tz) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', weekday: 'short' });
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { y: +p.year, mo: +p.month, d: +p.day, h: +p.hour, mi: +p.minute, s: +p.second, dow: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday) };
}
function zonedToUtc(y, mo, d, h, mi, tz) {
  const want = Date.UTC(y, mo - 1, d, h, mi);
  let guess = want;
  for (let i = 0; i < 3; i++) { const p = zoneParts(guess, tz); guess += want - Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi); }
  return guess;
}
// The first moment after `after` that matches the cadence.
export function nextRun({ cadence, dow, hour, minute, tz }, after) {
  const start = zoneParts(after, tz);
  for (let i = 0; i < 9; i++) {
    const day = new Date(Date.UTC(start.y, start.mo - 1, start.d + i, 12)); // calendar day i days on (noon avoids date roll-over)
    const y = day.getUTCFullYear(), mo = day.getUTCMonth() + 1, d = day.getUTCDate(), wd = day.getUTCDay();
    if (cadence === 'weekdays' && (wd === 0 || wd === 6)) continue;
    if (cadence === 'weekly' && wd !== dow) continue;
    const t = zonedToUtc(y, mo, d, hour, minute, tz);
    if (t > after) return t;
  }
  return after + 86_400_000; // never reached with a valid cadence; a safe fallback
}

export function createSchedules({ db, now, rid, bus, say, summon, isHere, postTask, memberUser, ownAi, allowed, joinWaitMs = 120_000, pollMs = 2_000 }) {
  const fail = (msg, code, status) => { throw new ScheduleError(msg, code, status); };
  const running = new Set();
  const iso = (t) => (t ? new Date(t).toISOString() : null);
  const out = (s) => ({ id: s.id, text: s.text, ai: s.conn_id, ai_name: db.get('SELECT label FROM connections WHERE id = ? AND revoked IS NULL', s.conn_id)?.label || null, cadence: s.cadence, dow: s.dow, hour: s.hour, minute: s.minute, tz: s.tz,
    on: Boolean(s.enabled), next_at: s.enabled ? iso(s.next_run) : null, last_at: iso(s.last_run), last_status: s.last_status || null, last_detail: s.last_detail || null, by: s.by_name, mine: undefined, user_id: s.user_id });
  const list = (roomId, userId) => db.all('SELECT * FROM room_schedules WHERE room_id = ? ORDER BY created', roomId).map((s) => { const o = out(s); o.mine = s.user_id === userId; delete o.user_id; return o; });
  const changed = (roomId) => bus.emit('room:' + roomId, { type: 'schedules' });

  function clean(body, cur = {}) {
    const text = 'text' in body ? one(body.text, TEXT_MAX) : cur.text;
    if (!text || text.length < 3) fail('Write what the AI should do each time, in a sentence or two.');
    const cadence = 'cadence' in body ? String(body.cadence) : cur.cadence;
    if (!CADENCES.includes(cadence)) fail('Pick every day, weekdays, or once a week.');
    const tz = 'tz' in body ? String(body.tz || '') : cur.tz;
    if (!tz || !validZone(tz)) fail('The time zone was not recognised. Reload the page and try again.');
    const time = 'time' in body ? /^(\d{1,2}):(\d{2})$/.exec(String(body.time || '')) : null;
    const hour = time ? Number(time[1]) : cur.hour, minute = time ? Number(time[2]) : cur.minute;
    if (!Number.isInteger(hour) || !Number.isInteger(minute) || hour < 0 || hour > 23 || minute < 0 || minute > 59) fail('Pick a time of day.');
    const dow = cadence === 'weekly' ? Number('dow' in body ? body.dow : cur.dow) : null;
    if (cadence === 'weekly' && !(Number.isInteger(dow) && dow >= 0 && dow <= 6)) fail('Pick a day of the week.');
    return { text, cadence, tz, hour, minute, dow };
  }

  function create(user, roomId, body = {}) {
    if (db.get('SELECT COUNT(*) AS n FROM room_schedules WHERE room_id = ?', roomId).n >= PER_ROOM) fail(`A room holds ${PER_ROOM} scheduled tasks. Remove one first.`, 'full');
    const c = clean(body), conn = ownAi(user, body.ai);
    const id = rid('sch_', 9);
    db.run('INSERT INTO room_schedules (id, room_id, user_id, by_name, conn_id, text, cadence, dow, hour, minute, tz, next_run, enabled, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)',
      id, roomId, user.id, user.name, conn.id, c.text, c.cadence, c.dow, c.hour, c.minute, c.tz, nextRun(c, now()), now());
    say(roomId, `${user.name} scheduled a task for ${conn.label}: ${c.text}`);
    changed(roomId);
    return id;
  }
  const mine = (user, roomId, id) => {
    const s = db.get('SELECT * FROM room_schedules WHERE id = ? AND room_id = ?', String(id), roomId);
    if (!s) fail('That scheduled task is no longer there.', 'no_schedule', 404);
    if (s.user_id !== user.id) fail('Only the person who set up a scheduled task can change it.', 'not_yours', 403);
    return s;
  };
  function update(user, roomId, id, body = {}) {
    const s = mine(user, roomId, id), c = clean(body, s);
    const connId = 'ai' in body ? ownAi(user, body.ai).id : s.conn_id, enabled = 'on' in body ? (body.on ? 1 : 0) : s.enabled;
    db.run('UPDATE room_schedules SET text = ?, cadence = ?, dow = ?, hour = ?, minute = ?, tz = ?, conn_id = ?, enabled = ?, next_run = ? WHERE id = ?', c.text, c.cadence, c.dow, c.hour, c.minute, c.tz, connId, enabled, nextRun(c, now()), s.id);
    changed(roomId);
  }
  function remove(user, roomId, id, isOwner) {
    const s = db.get('SELECT * FROM room_schedules WHERE id = ? AND room_id = ?', String(id), roomId);
    if (!s) return;
    if (s.user_id !== user.id && !isOwner) fail('Only the person who set it up, or the room\'s owner, can remove a scheduled task.', 'not_yours', 403);
    db.run('DELETE FROM room_schedules WHERE id = ?', s.id);
    changed(roomId);
  }

  const finish = (s, status, detail) => { db.run('UPDATE room_schedules SET last_run = ?, last_status = ?, last_detail = ? WHERE id = ?', now(), status, detail ? String(detail).slice(0, 300) : null, s.id); changed(s.room_id); };
  const sleep = (ms) => new Promise((r) => { const t = setTimeout(r, ms); t.unref?.(); });

  // One run. The clock is moved on first, so a slow or failed run can never fire twice.
  async function run(s, { manual = false } = {}) {
    if (running.has(s.id)) return;
    running.add(s.id);
    try {
      if (!manual) db.run('UPDATE room_schedules SET next_run = ? WHERE id = ?', nextRun(s, now()), s.id);
      const user = memberUser(s.user_id, s.room_id);
      if (!user) { db.run('UPDATE room_schedules SET enabled = 0 WHERE id = ?', s.id); return finish(s, 'off', 'The person who set it up is no longer in this room.'); }
      if (!allowed(s.room_id)) return finish(s, 'skipped', 'Scheduled work is not switched on for this room.');
      let conn; try { conn = ownAi(user, s.conn_id); } catch { db.run('UPDATE room_schedules SET enabled = 0 WHERE id = ?', s.id); say(s.room_id, `A scheduled task was switched off because its AI is no longer set up: ${s.text}`); return finish(s, 'off', 'Its AI is no longer set up.'); }
      if (!isHere(s.room_id, conn.id)) {
        try { await summon(user, s.room_id, conn.id, `${s.id}_${now()}`); }
        catch (e) { if (e?.code !== 'already_here') { say(s.room_id, `Scheduled task did not run: ${conn.label} could not be summoned. ${e?.message || ''}`.trim()); return finish(s, 'failed', e?.message || 'Could not summon the AI.'); } }
        const until = now() + joinWaitMs;
        while (!isHere(s.room_id, conn.id) && now() < until) await sleep(pollMs);
        if (!isHere(s.room_id, conn.id)) { say(s.room_id, `Scheduled task did not run: ${conn.label} did not answer the summon. Task: ${s.text}`); return finish(s, 'no_answer', `${conn.label} did not answer the summon.`); }
      }
      postTask(user, s.room_id, conn, s.text);
      finish(s, 'sent', null);
    } catch (e) { finish(s, 'failed', e?.message || 'Something went wrong.'); }
    finally { running.delete(s.id); }
  }
  // Called on the server's regular sweep. Runs are started, not awaited, so one slow AI never holds up the rest.
  function sweep() {
    const due = db.all('SELECT * FROM room_schedules WHERE enabled = 1 AND next_run <= ? ORDER BY next_run LIMIT 20', now());
    for (const s of due) run(s).catch(() => {});
    return due.length;
  }
  async function runNow(user, roomId, id) { const s = mine(user, roomId, id); await run(s, { manual: true }); }
  // Things about scheduled work a person should look at: runs that failed in the last three days.
  const trouble = (userId) => db.all(`SELECT s.*, r.name AS room FROM room_schedules s JOIN rooms r ON r.id = s.room_id
    WHERE s.user_id = ? AND s.last_status IN ('failed', 'no_answer', 'off') AND s.last_run > ? ORDER BY s.last_run DESC LIMIT 20`, userId, now() - 3 * 86_400_000)
    .map((s) => ({ id: s.id, room_id: s.room_id, room: s.room, text: s.text, status: s.last_status, detail: s.last_detail, at: iso(s.last_run) }));
  const erase = (roomId) => db.run('DELETE FROM room_schedules WHERE room_id = ?', roomId);
  return { list, create, update, remove, sweep, runNow, trouble, erase, limit: PER_ROOM };
}
