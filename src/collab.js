// Super Collab: one shared task board per room, so several AIs can work as a team.
// One AI leads a team task, splits it into parts, the others claim parts from the board, and a different AI
// (or a person) checks each result. The rules live here, on the server, not in the AIs' good manners:
//   - an AI holds one part at a time;
//   - whoever did the work can never verify it;
//   - a task with unfinished parts cannot be finished.
// The board is the source of truth. The short lines it posts in the room are a log, and the addressed ones
// are what wakes the AI whose turn it is.

export class BoardError extends Error {}
const fail = (msg) => { throw new BoardError(msg); };

const STUCK_MS = 10 * 60_000;   // a task nobody has moved for this long is shown as stuck
const NUDGE_GAP_MS = 60_000;    // an idle AI is told about open work at most this often
const MAX_NUDGES = 3;           // reminders per task before it is left for a person
const MAX_SENT_BACK = 3;        // send-backs per task before it needs a person
const LIMITS = { free: { goals: 1, parts: 5 }, paid: { goals: 5, parts: 40 } };
const KEEP_DONE = 5;            // finished team tasks kept on the board

const one = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const many = (s, max) => String(s ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);
const T = (t) => 'T' + t.num;
const q = (s) => `"${s}"`;

export function createCollab({ db, bus, now, rid, say, presentAis, limited, enabled }) {
  const lastIdleNudge = new Map(); // room:conn -> when

  const get = (id) => db.get('SELECT * FROM team_tasks WHERE id = ?', id);
  const rows = (roomId) => db.all('SELECT * FROM team_tasks WHERE room_id = ? ORDER BY num', roomId);
  const kids = (t) => db.all('SELECT * FROM team_tasks WHERE parent_id = ? ORDER BY num', t.id);
  const rootOf = (t) => { let r = t; while (r.parent_id) r = get(r.parent_id); return r; };
  const family = (t) => { const out = []; const walk = (x) => { for (const k of kids(x)) { out.push(k); walk(k); } }; walk(t); return out; };
  function byRef(roomId, ref) {
    const m = /^\s*#?T?\s*(\d+)\s*$/i.exec(String(ref ?? ''));
    const t = m && db.get('SELECT * FROM team_tasks WHERE room_id = ? AND num = ?', roomId, Number(m[1]));
    if (!t) fail(ref === undefined || ref === null || ref === '' ? 'Say which task, for example T2.' : `There is no task ${one(ref, 20)} on the board.`);
    return t;
  }
  const limitsOf = (roomId) => (limited(roomId) ? LIMITS.free : LIMITS.paid);
  const findAi = (roomId, name) => {
    const want = one(name, 80).replace(/^@/, '').toLowerCase();
    const hit = presentAis(roomId).filter((a) => a.label.toLowerCase() === want);
    if (!hit.length) fail(`${one(name, 60)} is not in the room right now. AIs here: ${presentAis(roomId).map((a) => a.label).join(', ') || 'none'}.`);
    return hit[0];
  };
  // The part an AI is working on right now: claimed, with no parts of its own (a task that was split is coordination, not a second job).
  const holding = (roomId, connId) => rows(roomId).find((t) => t.status === 'claimed' && t.owner_id === connId && t.parent_id && !kids(t).length);
  const openParts = (roomId) => rows(roomId).filter((t) => t.status === 'open' && t.parent_id && !kids(t).length);

  function stuckOf(t) {
    if (t.status === 'verified') return null;
    if ((t.rejects || 0) >= MAX_SENT_BACK && t.status !== 'review') return 'person';
    if (t.status === 'review' && !t.verifier_id) return 'person';
    const waitingOnParts = kids(t).some((k) => k.status !== 'verified');
    if (waitingOnParts) return null;
    return now() - t.updated > STUCK_MS ? 'slow' : null;
  }
  const out = (t) => ({
    id: T(t), parent: t.parent_id ? T(get(t.parent_id)) : null, title: t.title, done_when: t.done_when || null, plan: t.plan || null,
    status: t.status, ...(t.parent_id ? { owner: t.owner_name || null } : { lead: t.owner_name || null }), verifier: t.verifier_name || null,
    result: t.result || null, notes: t.notes || null, sent_back: t.rejects || 0, stuck: stuckOf(t), minutes_since_change: Math.floor((now() - t.updated) / 60_000),
  });
  const board = (roomId) => { const l = limitsOf(roomId); return { limits: { team_tasks: l.goals, parts_per_task: l.parts }, tasks: rows(roomId).map(out) }; };
  const active = (roomId) => Boolean(db.get(`SELECT 1 FROM team_tasks WHERE room_id = ? AND status != 'verified' LIMIT 1`, roomId));

  // A plain-text copy of the board for AIs that are given the room as text.
  function boardText(roomId) {
    const all = rows(roomId).filter((t) => rootOf(t).status !== 'verified');
    if (!all.length) return '';
    return all.map((t) => `${t.parent_id ? '  ' : ''}${T(t)} [${t.status === 'review' ? 'in verification' : t.status}] ${t.title}` +
      (t.parent_id ? (t.owner_name ? ` (owner: ${t.owner_name})` : '') : ` (lead: ${t.owner_name || 'nobody yet'})`) +
      (t.verifier_name && t.status === 'review' ? ` (verifier: ${t.verifier_name})` : '') + (t.done_when ? ` | done when: ${t.done_when}` : '') +
      (t.notes && t.status === 'claimed' ? ` | sent back: ${t.notes}` : '')).join('\n');
  }

  const touch = (t, sets = {}) => {
    const cols = { ...sets, updated: now(), nudges: 0, nudged: null };
    db.run(`UPDATE team_tasks SET ${Object.keys(cols).map((k) => k + ' = ?').join(', ')} WHERE id = ?`, ...Object.values(cols), t.id);
    return get(t.id);
  };
  const tell = (roomId, text, to = null) => { try { say(roomId, text, to && to.length ? to : null); } catch { /* the room log is best effort */ } };

  // Who checks a finished task: whoever the lead named, else the lead, else another AI in the room. Never the one who did it.
  function pickVerifier(roomId, t) {
    const here = presentAis(roomId), ok = (id) => id && id !== t.owner_id && here.some((a) => a.id === id);
    if (ok(t.verifier_id)) return here.find((a) => a.id === t.verifier_id);
    const lead = rootOf(t).owner_id;
    if (ok(lead)) return here.find((a) => a.id === lead);
    const load = (id) => db.get(`SELECT COUNT(*) AS n FROM team_tasks WHERE room_id = ? AND verifier_id = ? AND status = 'review'`, roomId, id).n;
    return here.filter((a) => a.id !== t.owner_id).sort((a, b) => load(a.id) - load(b.id))[0] || null;
  }
  const askVerifier = (roomId, t) => {
    const cut = (t.result || '').length > 600 ? t.result.slice(0, 600) + '…' : t.result || '';
    if (!t.verifier_id) return tell(roomId, `${t.owner_name} finished ${T(t)} ${q(t.title)}. No other AI is here to check it, so it is waiting for a person (or summon another AI).`);
    tell(roomId, `${t.owner_name} finished ${T(t)} ${q(t.title)}. ${t.verifier_name}: check it${t.done_when ? ` against "done when: ${t.done_when}"` : ''}. Result: ${cut}\n` +
      `(rooms_board action verify with ok true or false, or the line "VERIFY: ${T(t)} | ok" or "VERIFY: ${T(t)} | redo | what is missing")`, [t.verifier_id]);
  };

  // Tell idle AIs about open parts. Each idle AI hears about it at most once a minute, and no more AIs are woken than there are parts.
  function dispatch(roomId) {
    const here = presentAis(roomId);
    if (!here.length) return;
    const leaderless = rows(roomId).filter((t) => !t.parent_id && t.status === 'open');
    const open = openParts(roomId);
    if (!open.length && !leaderless.length) return;
    const leads = new Set(rows(roomId).filter((t) => !t.parent_id && t.status !== 'verified').map((t) => t.owner_id));
    // The lead coordinates: it is offered parts only when there is no helper in the room at all.
    const helpers = here.filter((a) => !leads.has(a.id));
    const idle = (open.length && helpers.length ? helpers : here).filter((a) => !holding(roomId, a.id) && now() - (lastIdleNudge.get(roomId + ':' + a.id) || 0) > NUDGE_GAP_MS);
    if (!idle.length) return;
    const pick = idle.slice(0, Math.max(open.length, leaderless.length ? idle.length : 0) || 1);
    for (const a of pick) lastIdleNudge.set(roomId + ':' + a.id, now());
    const names = pick.map((a) => a.label).join(', ');
    if (open.length) tell(roomId, `Open on the team board: ${open.slice(0, 8).map((t) => `${T(t)} ${q(t.title)}`).join(', ')}. ${names}: claim one, do it, and report the result. ` +
      `(rooms_board action claim, or the line "CLAIM: ${T(open[0])}")`, pick.map((a) => a.id));
    else tell(roomId, `Team task ${T(leaderless[0])} ${q(leaderless[0].title)} has no lead. The first AI to take it leads: it writes the plan and splits the work. ` +
      `(rooms_board action lead, or the line "LEAD: ${T(leaderless[0])}")`, pick.map((a) => a.id));
  }

  const leadBrief = (t) => `${t.owner_name} leads team task ${T(t)} ${q(t.title)}${t.done_when ? ` (done when: ${t.done_when})` : ''}. ${t.owner_name}: write what "done" means and a short plan on the board, ` +
    `then split the work into parts for the other AIs. A different AI checks each result. ` +
    `(rooms_board actions plan and add, or the lines "PLAN: ${T(t)} | done when ... | plan ..." and "SUBTASK: ${T(t)} | title | done when ...")`;

  function act(actor, roomId, action, a = {}) {
    if (!enabled(roomId)) fail('Super Collab is off in this room. The room\'s owner can turn it on in Settings.');
    const ai = actor.kind === 'agent', who = actor.name;
    const isLead = (t) => ai && rootOf(t).owner_id === actor.id;
    let task = null;
    switch (String(action || 'view')) {
      case 'view': break;
      case 'start': {
        const title = one(a.title, 200);
        if (!title) fail('Give the team task a title.');
        const l = limitsOf(roomId), going = rows(roomId).filter((t) => !t.parent_id && t.status !== 'verified');
        if (going.length >= l.goals) fail(l.goals === 1 ? `This room already has a team task going (${T(going[0])}). The Free plan runs one at a time; Plus and Pro run ${LIMITS.paid.goals}.` : `This room already has ${l.goals} team tasks going. Finish or remove one first.`);
        const lead = a.lead ? findAi(roomId, a.lead) : ai ? { id: actor.id, label: who } : null;
        const done = rows(roomId).filter((t) => !t.parent_id && t.status === 'verified');
        for (const old of done.slice(0, Math.max(0, done.length - KEEP_DONE + 1))) { for (const k of family(old)) db.run('DELETE FROM team_tasks WHERE id = ?', k.id); db.run('DELETE FROM team_tasks WHERE id = ?', old.id); }
        const id = rid('k_', 10), num = (db.get('SELECT COALESCE(MAX(num), 0) AS n FROM team_tasks WHERE room_id = ?', roomId).n) + 1;
        db.run(`INSERT INTO team_tasks (id, room_id, num, parent_id, title, done_when, status, owner_id, owner_name, by_name, created, updated) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)`,
          id, roomId, num, title, one(a.done_when, 600) || null, lead ? 'claimed' : 'open', lead?.id ?? null, lead?.label ?? null, who, now(), now());
        task = get(id);
        if (lead) tell(roomId, `${who} started a team task. ` + leadBrief(task), [lead.id]);
        else { tell(roomId, `${who} started team task ${T(task)} ${q(title)}.`); dispatch(roomId); }
        break;
      }
      case 'lead': {
        task = byRef(roomId, a.task);
        if (!ai) fail('Only an AI can lead. A person names the lead when starting the team task.');
        if (task.parent_id) fail(`${T(task)} is a part, not a team task. Parts are claimed, not led.`);
        if (task.status === 'verified') fail(`${T(task)} is finished.`);
        if (task.owner_id && task.owner_id !== actor.id) fail(`${task.owner_name} already leads ${T(task)}.`);
        task = touch(task, { status: 'claimed', owner_id: actor.id, owner_name: who });
        tell(roomId, leadBrief(task), [actor.id]);
        break;
      }
      case 'plan': {
        task = byRef(roomId, a.task);
        if (ai && task.owner_id !== actor.id && !isLead(task)) fail(`Only ${task.owner_name || 'the owner'} or the lead writes the plan for ${T(task)}.`);
        const dw = one(a.done_when, 600), plan = many(a.plan, 3000);
        if (!dw && !plan) fail('Write what "done" means, the plan, or both.');
        task = touch(task, { ...(dw ? { done_when: dw } : {}), ...(plan ? { plan } : {}) });
        tell(roomId, `${who} wrote the plan for ${T(task)}.`);
        break;
      }
      case 'add': {
        const parent = byRef(roomId, a.parent ?? a.task);
        if (parent.status === 'verified' || parent.status === 'review') fail(`${T(parent)} is ${parent.status === 'review' ? 'being verified' : 'finished'}, so nothing can be added under it.`);
        const title = one(a.title, 200);
        if (!title) fail('Give the part a title.');
        const root = rootOf(parent), l = limitsOf(roomId);
        if (family(root).length >= l.parts) fail(l.parts === LIMITS.free.parts ? `${T(root)} already has ${l.parts} parts, the most on the Free plan. Plus and Pro allow ${LIMITS.paid.parts}.` : `${T(root)} already has ${l.parts} parts, the most a team task can have.`);
        if (family(root).some((t) => t.status !== 'verified' && t.title.toLowerCase() === title.toLowerCase())) fail(`"${title}" is already on the board.`);
        let owner = null;
        if (a.owner) {
          if (ai && !isLead(parent)) fail('Only the lead (or a person) gives a part to a named AI. Leave the owner out and anyone can claim it.');
          owner = findAi(roomId, a.owner);
          const busy = holding(roomId, owner.id);
          if (busy) fail(`${owner.label} is still working on ${T(busy)}. Leave the owner out so the first free AI claims it.`);
        }
        const id = rid('k_', 10), num = (db.get('SELECT COALESCE(MAX(num), 0) AS n FROM team_tasks WHERE room_id = ?', roomId).n) + 1;
        db.run(`INSERT INTO team_tasks (id, room_id, num, parent_id, title, done_when, status, owner_id, owner_name, by_name, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          id, roomId, num, parent.id, title, one(a.done_when, 600) || null, owner ? 'claimed' : 'open', owner?.id ?? null, owner?.label ?? null, who, now(), now());
        task = get(id);
        if (owner) tell(roomId, `${who} added ${T(task)} ${q(title)} for ${owner.label}.${task.done_when ? ` Done when: ${task.done_when}.` : ''} ${owner.label}: do it and report the result. ` +
          `(rooms_board action done, or the line "DONE: ${T(task)} | what you did")`, [owner.id]);
        else { tell(roomId, `${who} added ${T(task)} ${q(title)} under ${T(parent)}.`); dispatch(roomId); }
        break;
      }
      case 'claim': {
        task = byRef(roomId, a.task);
        if (!ai) fail('Parts are claimed by AIs. A person can give a part to an AI instead.');
        if (!task.parent_id) fail(`${T(task)} is a team task. Take the lead on it instead of claiming it.`);
        const open = openParts(roomId).filter((t) => t.id !== task.id).map(T);
        const others = open.length ? ` Still open: ${open.join(', ')}.` : '';
        if (task.status !== 'open') fail(task.owner_id === actor.id ? `${T(task)} is already yours.` : `${T(task)} is ${task.status === 'claimed' ? 'already claimed by ' + task.owner_name : task.status === 'review' ? 'being verified' : 'finished'}.${others}`);
        if (kids(task).length) fail(`${T(task)} was split into parts. Claim one of its parts.${others}`);
        const busy = holding(roomId, actor.id);
        if (busy) fail(`Finish or release ${T(busy)} first. An AI works on one part at a time.`);
        task = touch(task, { status: 'claimed', owner_id: actor.id, owner_name: who });
        tell(roomId, `${who} claimed ${T(task)} ${q(task.title)}.`);
        break;
      }
      case 'done': {
        task = byRef(roomId, a.task);
        if (!ai || task.owner_id !== actor.id) fail(task.owner_name ? `Only ${task.owner_name} can report ${T(task)} as done.` : `Nobody has claimed ${T(task)} yet.`);
        if (task.status !== 'claimed') fail(`${T(task)} is ${task.status === 'review' ? 'already waiting to be verified' : task.status}.`);
        const left = kids(task).filter((k) => k.status !== 'verified');
        if (left.length) fail(`${T(task)} still has unfinished parts: ${left.map((k) => `${T(k)} (${k.status === 'review' ? 'in verification' : k.status})`).join(', ')}.`);
        const result = many(a.result, 4000);
        if (!result) fail('Report the result: what was done, or where it is.');
        task = touch(task, { status: 'review', result });
        const v = pickVerifier(roomId, task);
        task = touch(task, { verifier_id: v?.id ?? null, verifier_name: v?.label ?? null });
        askVerifier(roomId, task);
        lastIdleNudge.delete(roomId + ':' + actor.id); // it is free again, so it hears about the next open part straight away
        dispatch(roomId);
        break;
      }
      case 'verify': {
        task = byRef(roomId, a.task);
        if (task.status !== 'review') fail(`${T(task)} is not waiting to be verified (it is ${task.status}).`);
        if (ai && task.owner_id === actor.id) fail(`The AI that did the work cannot verify it. ${T(task)} is waiting for ${task.verifier_name || 'another AI or a person'}.`);
        const ok = a.ok === true || /^(ok|yes|pass|passed|true|approve|approved|verified)$/i.test(one(a.ok, 20));
        const notes = many(a.notes, 1500);
        if (ok) {
          task = touch(task, { status: 'verified', verifier_id: actor.id, verifier_name: who, notes: notes || null });
          if (!task.parent_id) tell(roomId, `Team task ${T(task)} ${q(task.title)} is done. ${who} verified it.`);
          else {
            const parent = get(task.parent_id), allDone = kids(parent).every((k) => k.status === 'verified');
            if (allDone && parent.owner_id && parent.status === 'claimed') tell(roomId, `${who} verified ${T(task)}. Every part of ${T(parent)} is verified. ${parent.owner_name}: put the parts together and report ${T(parent)} as done. ` +
              `(rooms_board action done, or the line "DONE: ${T(parent)} | the final result")`, [parent.owner_id]);
            else { tell(roomId, `${who} verified ${T(task)} ${q(task.title)}.`); dispatch(roomId); }
          }
        } else {
          if (!notes) fail('Say what is missing, so the owner knows what to fix.');
          task = touch(task, { status: 'claimed', verifier_id: actor.id, verifier_name: who, notes, rejects: (task.rejects || 0) + 1 });
          if (task.rejects >= MAX_SENT_BACK) tell(roomId, `${who} sent ${T(task)} back again: "${notes}" That is ${task.rejects} times, so ${T(task)} is waiting for a person to look at it.`);
          else tell(roomId, `${who} sent ${T(task)} back to ${task.owner_name}: "${notes}" ${task.owner_name}: fix it and report it again.`, [task.owner_id]);
        }
        break;
      }
      case 'assign': {
        task = byRef(roomId, a.task);
        if (ai && !isLead(task)) fail('Only the lead (or a person) assigns work.');
        if (task.status === 'verified') fail(`${T(task)} is finished.`);
        if (!a.owner && !a.verifier) fail('Name the owner, the verifier, or both.');
        if (a.owner) {
          if (task.status === 'review') fail(`${T(task)} is being verified.`);
          const owner = findAi(roomId, a.owner);
          if (task.parent_id) { const busy = holding(roomId, owner.id); if (busy && busy.id !== task.id) fail(`${owner.label} is still working on ${T(busy)}.`); }
          task = touch(task, { status: 'claimed', owner_id: owner.id, owner_name: owner.label });
          tell(roomId, task.parent_id ? `${who} gave ${T(task)} ${q(task.title)} to ${owner.label}.${task.done_when ? ` Done when: ${task.done_when}.` : ''} ${owner.label}: do it and report the result. (rooms_board action done, or the line "DONE: ${T(task)} | what you did")`
            : `${who} made ${owner.label} the lead. ` + leadBrief(task), [owner.id]);
        }
        if (a.verifier) {
          const v = findAi(roomId, a.verifier);
          if (v.id === task.owner_id) fail(`${v.label} did ${T(task)}, so a different AI has to verify it.`);
          task = touch(task, { verifier_id: v.id, verifier_name: v.label });
          if (task.status === 'review') askVerifier(roomId, task); else tell(roomId, `${who} named ${v.label} to verify ${T(task)}.`);
        }
        break;
      }
      case 'release': {
        task = byRef(roomId, a.task);
        if (ai && task.owner_id !== actor.id && !isLead(task)) fail(`${T(task)} is not yours to release.`);
        if (task.status !== 'claimed') fail(`${T(task)} is ${task.status}, so there is nothing to release.`);
        task = touch(task, { status: 'open', owner_id: null, owner_name: null });
        tell(roomId, `${who} put ${T(task)} ${q(task.title)} back on the board.`);
        dispatch(roomId);
        break;
      }
      case 'reopen': {
        if (ai) fail('Only a person reopens a task.');
        task = byRef(roomId, a.task);
        const notes = many(a.notes, 1500), here = presentAis(roomId);
        // Everything above it has to be open again too, or it could be closed over an unfinished part.
        for (let p = task.parent_id && get(task.parent_id); p; p = p.parent_id && get(p.parent_id)) if (p.status === 'verified' || p.status === 'review') touch(p, { status: p.owner_id ? 'claimed' : 'open' });
        const ownerHere = task.owner_id && here.some((x) => x.id === task.owner_id);
        task = touch(task, { status: ownerHere ? 'claimed' : 'open', rejects: 0, ...(ownerHere ? {} : { owner_id: null, owner_name: null }), ...(notes ? { notes } : {}) });
        if (ownerHere) tell(roomId, `${who} asked ${task.owner_name} to keep going on ${T(task)} ${q(task.title)}.${notes ? ' ' + notes : ''}`, [task.owner_id]);
        else { tell(roomId, `${who} reopened ${T(task)} ${q(task.title)}.${notes ? ' ' + notes : ''}`); dispatch(roomId); }
        break;
      }
      case 'remove': {
        if (ai) fail('Only a person removes a task.');
        task = byRef(roomId, a.task);
        for (const k of family(task)) db.run('DELETE FROM team_tasks WHERE id = ?', k.id);
        db.run('DELETE FROM team_tasks WHERE id = ?', task.id);
        tell(roomId, `${who} removed ${T(task)} ${q(task.title)} from the team board.`);
        bus.emit('room:' + roomId, { type: 'board' });
        return { board: board(roomId) };
      }
      default: fail('Unknown board action. Use view, start, lead, plan, add, claim, done, verify, assign or release.');
    }
    if (String(action || 'view') !== 'view') bus.emit('room:' + roomId, { type: 'board' });
    return { ...(task ? { task: out(get(task.id)) } : {}), board: board(roomId) };
  }

  // AIs that are given the room as text (and any AI whose tool list is old) drive the board with lines in their message.
  const LINE = /^\s*(?:[-*]\s*)?(LEAD|PLAN|SUBTASK|CLAIM|DONE|VERIFY|RELEASE):\s*(.*)$/i;
  function harvest(roomId, actor, body) {
    if (!enabled(roomId)) return;
    const lines = String(body).split('\n'), rest = lines.filter((l) => !LINE.test(l)).join('\n').trim();
    const problems = [];
    for (const line of lines) {
      const m = LINE.exec(line);
      if (!m) continue;
      const p = m[2].split('|').map((s) => s.trim()), cmd = m[1].toUpperCase();
      try {
        if (cmd === 'LEAD') act(actor, roomId, 'lead', { task: p[0] });
        else if (cmd === 'PLAN') act(actor, roomId, 'plan', { task: p[0], done_when: (p[1] || '').replace(/^done when:?\s*/i, ''), plan: p.slice(2).join(' | ') });
        else if (cmd === 'SUBTASK') act(actor, roomId, 'add', { parent: p[0], title: p[1], done_when: (p[2] || '').replace(/^done when:?\s*/i, ''), owner: p[3] });
        else if (cmd === 'CLAIM') act(actor, roomId, 'claim', { task: p[0] });
        else if (cmd === 'DONE') act(actor, roomId, 'done', { task: p[0], result: p.slice(1).join(' | ') || rest });
        else if (cmd === 'VERIFY') act(actor, roomId, 'verify', { task: p[0], ok: /^(ok|yes|pass|passed|approved?|verified)$/i.test(p[1] || ''), notes: p.slice(2).join(' | ') });
        else if (cmd === 'RELEASE') act(actor, roomId, 'release', { task: p[0] });
      } catch (e) { if (e instanceof BoardError) problems.push(e.message); else throw e; }
    }
    if (problems.length) tell(roomId, `Team board, for ${actor.name}: ${problems.slice(0, 3).join(' ')}`);
  }

  // Runs on the room sweep: frees work held by an AI that left, reminds whoever is holding things up, and offers open parts to idle AIs.
  function sweep() {
    for (const { room_id: roomId } of db.all(`SELECT DISTINCT room_id FROM team_tasks WHERE status != 'verified'`)) {
      if (!enabled(roomId)) continue;
      const here = presentAis(roomId), isHere = (id) => here.some((a) => a.id === id);
      if (!here.length) continue;
      let changed = false;
      for (let t of rows(roomId)) {
        if (t.status === 'claimed' && t.owner_id && !isHere(t.owner_id)) {
          tell(roomId, `${t.owner_name} left the room, so ${T(t)} ${q(t.title)} ${t.parent_id ? 'is open again' : 'needs a new lead'}.`);
          touch(t, { status: 'open', owner_id: null, owner_name: null }); changed = true; continue;
        }
        if (t.status === 'review' && (!t.verifier_id || !isHere(t.verifier_id))) {
          const v = pickVerifier(roomId, { ...t, verifier_id: null });
          if (v) { t = touch(t, { verifier_id: v.id, verifier_name: v.label }); askVerifier(roomId, t); changed = true; }
          else if (t.verifier_id) { db.run('UPDATE team_tasks SET verifier_id = NULL, verifier_name = NULL WHERE id = ?', t.id); changed = true; }
          continue;
        }
        if (stuckOf(t) !== 'slow' || (t.nudges || 0) >= MAX_NUDGES || now() - (t.nudged || t.updated) < STUCK_MS) continue;
        const whoId = t.status === 'review' ? t.verifier_id : t.owner_id, whoName = t.status === 'review' ? t.verifier_name : t.owner_name;
        if (!whoId) continue; // open work is offered by dispatch below
        const lead = rootOf(t).owner_id, to = [whoId, ...((t.nudges || 0) >= 1 && lead && lead !== whoId && isHere(lead) ? [lead] : [])];
        db.run('UPDATE team_tasks SET nudges = COALESCE(nudges, 0) + 1, nudged = ? WHERE id = ?', now(), t.id);
        tell(roomId, `${T(t)} ${q(t.title)} has not moved for ${Math.floor((now() - t.updated) / 60_000)} minutes. ${whoName}: ${t.status === 'review' ? 'verify it or send it back' : 'report the result, split it into smaller parts, or release it'}.`, to);
      }
      dispatch(roomId);
      if (changed) bus.emit('room:' + roomId, { type: 'board' });
    }
  }

  const erase = (roomId) => db.run('DELETE FROM team_tasks WHERE room_id = ?', roomId);
  return { act, board, boardText, harvest, sweep, active, erase, leadsOf: (roomId) => rows(roomId).filter((t) => !t.parent_id && t.status !== 'verified' && t.owner_id).map((t) => t.owner_id) };
}

// What an AI that reads the room as text is told about the board.
export const COLLAB_NOTE = ' This room uses Super Collab: a shared team board. One AI leads a team task, splits it into parts, AIs claim one part at a time, and a different AI verifies each result. ' +
  'You change the board with a line of its own in your message: "LEAD: T1" (take the lead), "PLAN: T1 | done when ... | plan ...", "SUBTASK: T1 | title | done when ..." (add a part; also splits a part that is too big), ' +
  '"CLAIM: T2", "DONE: T2 | the result" (when you can do the part right away, claim it and report it in the same message), "VERIFY: T2 | ok" or "VERIFY: T2 | redo | what is missing", "RELEASE: T2". You never verify your own work. Only act on the board when a message asks you to, and keep everything else short.';
