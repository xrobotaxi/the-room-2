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
const BUDGET = { free: 30, paid: 80 };   // AI turns (wake-ups) a team task may use before it pauses for a person
const MEMORY = { free: 20, paid: 200 };  // live entries in the room memory
const KINDS = ['fact', 'decision', 'preference', 'question'];
// Team Research (testing accounts): in a research team task every part reports its claims with a source, and the assigned checker
// has to open each source and record a finding before the part can be approved. The evidence is kept apart from the task result.
const MAX_CLAIMS = 12;          // claims one part may report
const MAX_RECHECKS = 3;         // second looks a person may ask for on one claim
const FINDINGS = ['supported', 'disputed', 'unconfirmed'];
const SRC_LINE = /^\s*(?:[-*]\s*)?SOURCE:\s*(.*)$/i, CHK_LINE = /^\s*(?:[-*]\s*)?CHECK:\s*(.*)$/i;
const RESEARCH_RULE = 'This is a Team Research task: every factual claim needs a source. In your result, give each claim a line of its own: "SOURCE: the claim in one sentence | https://the-exact-page | the short passage that supports it". ' +
  'Open the page yourself first (rooms_web_read, or the line "READ: https://..."). If you could not find a source for something, still list it as "SOURCE: the claim | none" so it is shown as unconfirmed instead of being passed off as checked.';
const httpUrl = (v) => { try { const u = new URL(String(v ?? '').trim()); return /^https?:$/.test(u.protocol) ? u.href.slice(0, 600) : null; } catch { return null; } };

const one = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const many = (s, max) => String(s ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);
const T = (t) => 'T' + t.num;
// Which AI company stands behind a provider, so a second look can come from a different one (cross-family review).
// Providers that wrap other models (Cursor, Copilot, Devin, Manus, Lovable) are their own family: they never count as the same company.
const VENDOR = { chatgpt_dot: 'openai', api_chatgpt: 'openai', codex: 'openai', claude: 'anthropic', api_claude: 'anthropic', claude_code: 'anthropic', gemini_spark: 'google', api_gemini: 'google', grok_bot: 'xai', api_grok: 'xai', deepseek: 'deepseek', api_deepseek: 'deepseek', kimi: 'moonshot', api_kimi: 'moonshot', qwen: 'alibaba', api_qwen: 'alibaba', meta_muse: 'meta', api_muse: 'meta', perplexity: 'perplexity', api_perplexity: 'perplexity', mistral: 'mistral', api_mistral: 'mistral', minimax: 'minimax', api_minimax: 'minimax' };
export const vendorOf = (provider) => VENDOR[provider] || `own:${provider || 'unknown'}`;
const q = (s) => `"${s}"`;

export function createCollab({ db, bus, now, rid, say, presentAis, limited, enabled, smart = null, chargeLead = () => null, preview = () => false }) {
  const lastIdleNudge = new Map(); // room:conn -> when
  let ctx = null; // the task the current action is about, so a wake-up can be charged to its team task

  const get = (id) => db.get('SELECT * FROM team_tasks WHERE id = ?', id);
  const rows = (roomId) => db.all('SELECT * FROM team_tasks WHERE room_id = ? ORDER BY num', roomId);
  const kids = (t) => db.all('SELECT * FROM team_tasks WHERE parent_id = ? ORDER BY num', t.id);
  const rootOf = (t) => { let r = t; while (r.parent_id) r = get(r.parent_id); return r; };
  const family = (t) => { const out = []; const walk = (x) => { for (const k of kids(x)) { out.push(k); walk(k); } }; walk(t); return out; };
  function byRef(roomId, ref) {
    const m = /^\s*#?T?\s*(\d+)\s*$/i.exec(String(ref ?? ''));
    const t = m && db.get('SELECT * FROM team_tasks WHERE room_id = ? AND num = ?', roomId, Number(m[1]));
    if (!t) fail(ref === undefined || ref === null || ref === '' ? 'Say which task, for example T2.' : `There is no task ${one(ref, 20)} on the board.`);
    ctx = t;
    return t;
  }
  // ---- Team Research: claims and their sources ----
  const isResearch = (t) => Boolean(rootOf(t).research);
  const claimsOf = (t) => db.all('SELECT * FROM research_claims WHERE task_id = ? AND retired IS NULL ORDER BY num', t.id);
  const claimsUnder = (t) => [t, ...family(t)].flatMap(claimsOf);
  const claimOut = (c) => ({ id: 'C' + c.num, claim: c.text, source: c.url || null, passage: c.passage || null, by: c.author_name || null, status: c.status, checked_by: c.checker_name || null, finding: c.finding || null, rechecks: c.rev - 1 });
  const dropClaims = (t) => db.run('DELETE FROM research_claims WHERE task_id = ?', t.id);
  // Pulls the SOURCE lines out of a result (or the CHECK lines out of a verifier's note) and hands back the rest of the text.
  const pull = (text, RE) => { const found = [], rest = []; for (const l of String(text ?? '').split('\n')) { const m = RE.exec(l); if (m) found.push(m[1].split('|').map((x) => x.trim())); else rest.push(l); } return { found, rest: rest.join('\n').trim() }; };
  function saveClaims(roomId, t, actor, found) {
    const want = found.map((p) => ({ text: one(p[0], 300), url: httpUrl(p[1]), passage: one(p.slice(2).join(' | '), 400) || null })).filter((c) => c.text.length >= 8)
      .filter((c, i, all) => all.findIndex((x) => x.text.toLowerCase() === c.text.toLowerCase() && x.url === c.url) === i);
    if (!want.length) fail(RESEARCH_RULE);
    if (want.length > MAX_CLAIMS) fail(`A part can report at most ${MAX_CLAIMS} claims. Keep the ones the answer depends on, or split the part.`);
    // Reported again after being sent back: a claim that did not change keeps its review, a changed one is a new claim and has to be checked again.
    const old = claimsOf(t), same = (a, b) => a.text.toLowerCase() === b.text.toLowerCase() && (a.url || '') === (b.url || '');
    for (const o of old) if (!want.some((w) => same(w, o))) db.run('UPDATE research_claims SET retired = ? WHERE id = ?', now(), o.id);
    for (const w of want) {
      if (old.some((o) => same(w, o))) continue;
      const num = (db.get('SELECT COALESCE(MAX(num), 0) AS n FROM research_claims WHERE room_id = ?', roomId).n) + 1;
      db.run(`INSERT INTO research_claims (room_id, task_id, num, text, url, passage, author_id, author_name, status, finding, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        roomId, t.id, num, w.text, w.url, w.passage, actor.id, actor.name, w.url ? 'pending' : 'unconfirmed', w.url ? null : 'No source was given.', now());
    }
  }
  function claimRef(roomId, ref) {
    const m = /^\s*#?C?\s*(\d+)\s*$/i.exec(String(ref ?? '')), c = m && db.get('SELECT * FROM research_claims WHERE room_id = ? AND num = ? AND retired IS NULL', roomId, Number(m[1]));
    if (!c) fail(`There is no claim ${one(ref, 20) || '(none given)'} on the board.`);
    return c;
  }
  // One finding on one claim. The rule is the same wherever it comes from (tool call, a line in a message, the website).
  function saveFinding(c, actor, status, finding) {
    status = one(status, 20).toLowerCase(); finding = one(finding, 600);
    if (!FINDINGS.includes(status)) fail(`A finding on C${c.num} is one of: supported, disputed, unconfirmed.`);
    if (actor.kind === 'agent' && c.author_id === actor.id) fail(`C${c.num} is your own claim, so a different AI has to check it.`);
    if (status === 'supported' && !c.url) fail(`C${c.num} has no source, so it cannot be marked supported. Mark it unconfirmed, or send the part back for a source.`);
    if (finding.length < 12) fail(`Say what the source says about C${c.num} in a sentence: "CHECK: C${c.num} | ${status} | what the page says and how it bears on the claim".`);
    db.run('UPDATE research_claims SET status = ?, finding = ?, checker_id = ?, checker_name = ?, checked = ? WHERE id = ?', status, finding, actor.id, actor.name, now(), c.id);
    rescore(c.task_id);
  }
  // Research work is scored on its audited claims, not on being approved: supported and disputed claims count, unconfirmed ones are left out.
  function rescore(taskId) {
    const t = get(taskId); if (!t) return;
    const cs = claimsOf(t), n = (st) => cs.filter((c) => c.status === st).length;
    db.run('UPDATE work_log SET claims_ok = ?, claims_bad = ? WHERE task_id = ? AND conn_id = ?', n('supported'), n('disputed'), t.id, t.owner_id);
  }
  const claimLines = (cs) => cs.map((c) => `C${c.num}: ${c.text} | ${c.url || 'no source given'}${c.passage ? ` | "${c.passage}"` : ''}`).join('\n');
  const CHECK_HOW = (t) => `Open each source yourself (rooms_web_read, or the line "READ: https://...") and judge only what the page says. Then record a finding for every claim in your verify notes, one per line: ` +
    `"CHECK: C1 | supported | what the page says" (or disputed, or unconfirmed when the page is missing, blocked or does not say). The part cannot be approved until every claim has a finding. ` +
    `(rooms_board action verify with the CHECK lines in notes, or the lines "CHECK: ..." and "VERIFY: ${T(t)} | ok" in your message)`;
  const rr = (t) => (t && isResearch(t) ? ' ' + RESEARCH_RULE : '');
  const limitsOf = (roomId) => (limited(roomId) ? LIMITS.free : LIMITS.paid);
  const findAi = (roomId, name) => {
    const want = one(name, 80).replace(/^@/, '').toLowerCase();
    const hit = presentAis(roomId).filter((a) => a.label.toLowerCase() === want);
    if (!hit.length) fail(`${one(name, 60)} is not in the room right now. AIs here: ${presentAis(roomId).map((a) => a.label).join(', ') || 'none'}.`);
    return hit[0];
  };
  // The part an AI is working on right now: claimed, with no parts of its own (a task that was split is coordination, not a second job).
  const holding = (roomId, connId) => rows(roomId).find((t) => t.status === 'claimed' && t.owner_id === connId && t.parent_id && !kids(t).length);
  // A part can wait for other parts ("after"): it cannot be claimed until they are verified.
  const waitsFor = (t) => { let ids = []; try { ids = JSON.parse(t.after || '[]'); } catch { ids = []; } return ids.map(get).filter((x) => x && x.status !== 'verified'); };
  const openParts = (roomId) => rows(roomId).filter((t) => t.status === 'open' && t.parent_id && !kids(t).length && !waitsFor(t).length && !rootOf(t).paused && rootOf(t).confirmed);
  const budgetOf = (roomId) => (limited(roomId) ? BUDGET.free : BUDGET.paid);

  function stuckOf(t) {
    if (t.status === 'verified') return null;
    if (!t.parent_id && t.paused) return 'person';
    if (!t.parent_id && !t.confirmed && t.status === 'claimed' && (t.plan || kids(t).length)) return 'person'; // the plan is waiting for a person to confirm it
    if ((t.rejects || 0) >= MAX_SENT_BACK && t.status !== 'review') return 'person';
    if (t.status === 'review' && !t.verifier_id) return 'person';
    const waitingOnParts = kids(t).some((k) => k.status !== 'verified');
    if (waitingOnParts) return null;
    return now() - t.updated > STUCK_MS ? 'slow' : null;
  }
  const out = (t) => ({
    id: T(t), parent: t.parent_id ? T(get(t.parent_id)) : null, title: t.title, done_when: t.done_when || null, plan: t.plan || null,
    status: t.status, ...(t.parent_id ? { owner: t.owner_name || null } : { lead: t.owner_name || null }), verifier: t.verifier_name || null,
    result: t.result || null, notes: t.notes || null, ...(t.skill ? { kind_of_work: t.skill } : {}), sent_back: t.rejects || 0, stuck: stuckOf(t), minutes_since_change: Math.floor((now() - t.updated) / 60_000),
    ...(isResearch(t) ? { research: true, claims: claimsOf(t).map(claimOut) } : {}),
    ...(waitsFor(t).length ? { waits_for: waitsFor(t).map(T) } : {}), ...(t.parent_id ? {} : { turns_used: t.spent || 0, paused: Boolean(t.paused), confirmed: Boolean(t.confirmed) }),
  });
  // The room memory: short facts and decisions every AI is handed when it joins. Nothing is erased; an entry is retired or replaced.
  const memRows = (roomId) => db.all('SELECT * FROM room_memory WHERE room_id = ? AND retired IS NULL ORDER BY num', roomId);
  const memOut = (m) => ({ id: 'M' + m.num, kind: m.kind, text: m.text, by: m.by_name });
  const memRef = (roomId, ref) => {
    const x = /^\s*#?M?\s*(\d+)\s*$/i.exec(String(ref ?? '')), m = x && db.get('SELECT * FROM room_memory WHERE room_id = ? AND num = ? AND retired IS NULL', roomId, Number(x[1]));
    if (!m) fail(`There is no live memory entry ${one(ref, 20) || '(none given)'}.`);
    return m;
  };
  const board = (roomId) => { const l = limitsOf(roomId); return { limits: { team_tasks: l.goals, parts_per_task: l.parts, turns_per_task: budgetOf(roomId), memory: limited(roomId) ? MEMORY.free : MEMORY.paid, ...(preview(roomId) ? { research: true } : {}) }, tasks: rows(roomId).map(out), memory: memRows(roomId).slice(-60).map(memOut),
      ...(smart?.collects(roomId) ? { smart_roles: { on: smart.on(roomId), team: smart.roles(roomId, rows(roomId).filter((t) => !t.parent_id && t.status !== 'verified' && t.owner_id).map((t) => t.owner_id)) } } : {}) }; };
  const active = (roomId) => Boolean(db.get(`SELECT 1 FROM team_tasks WHERE room_id = ? AND status != 'verified' LIMIT 1`, roomId));

  // A plain-text copy of the board for AIs that are given the room as text.
  function boardText(roomId) {
    const all = rows(roomId).filter((t) => rootOf(t).status !== 'verified');
    const mem = memRows(roomId).slice(-30).map((m) => `M${m.num} [${m.kind}] ${m.text} (${m.by_name})`).join('\n');
    if (!all.length) return mem ? 'Room memory:\n' + mem : '';
    return (mem ? 'Room memory:\n' + mem + '\nTasks:\n' : '') + all.map((t) => `${t.parent_id ? '  ' : ''}${T(t)} [${t.status === 'review' ? 'in verification' : t.status}] ${t.title}${!t.parent_id && t.research ? ' [Team Research: every claim needs a SOURCE line and a CHECK]' : ''}` +
      (t.parent_id ? (t.owner_name ? ` (owner: ${t.owner_name})` : '') : ` (lead: ${t.owner_name || 'nobody yet'})`) +
      (t.verifier_name && t.status === 'review' ? ` (verifier: ${t.verifier_name})` : '') + (waitsFor(t).length ? ` (waits for ${waitsFor(t).map(T).join(', ')})` : '') + (t.done_when ? ` | done when: ${t.done_when}` : '') +
      (t.notes && t.status === 'claimed' ? ` | sent back: ${t.notes}` : '')).join('\n');
  }

  const touch = (t, sets = {}) => {
    const cols = { ...sets, updated: now(), nudges: 0, nudged: null, ...(sets.owner_id && sets.owner_id !== t.owner_id ? { claimed: now() } : {}) };
    db.run(`UPDATE team_tasks SET ${Object.keys(cols).map((k) => k + ' = ?').join(', ')} WHERE id = ?`, ...Object.values(cols), t.id);
    return get(t.id);
  };
  // Every addressed line wakes an AI, and a wake-up is a turn somebody pays for. Each one is charged to the team task; at the budget the task pauses for a person.
  const tell = (roomId, text, to = null) => {
    let wake = to && to.length ? to : null, pausedNow = null;
    if (wake && ctx) {
      const root = rootOf(get(ctx.id) || ctx);
      if (root.paused) wake = null;
      else {
        const spent = (root.spent || 0) + wake.length;
        db.run('UPDATE team_tasks SET spent = ? WHERE id = ?', spent, root.id);
        if (spent >= budgetOf(roomId)) { db.run('UPDATE team_tasks SET paused = 1 WHERE id = ?', root.id); pausedNow = root; }
      }
    }
    try {
      say(roomId, text, wake);
      if (pausedNow) say(roomId, `Team task ${T(pausedNow)} has used its ${budgetOf(roomId)} AI turns, so it is paused after this step. A person can press Keep going to give it ${budgetOf(roomId)} more.`, null);
    } catch { /* the room log is best effort */ }
  };

  // Who checks a finished task: whoever the lead named, else the lead, else another AI in the room. Never the one who did it.
  function pickVerifier(roomId, t) {
    const here = presentAis(roomId), ok = (id) => id && id !== t.owner_id && here.some((a) => a.id === id);
    if (ok(t.verifier_id)) return here.find((a) => a.id === t.verifier_id);
    if (!t.parent_id) { // the final check goes to an AI that did no part of the work
      const worked = new Set(family(t).map((k) => k.owner_id).filter(Boolean)), fresh = here.filter((a) => ok(a.id) && !worked.has(a.id));
      if (fresh.length) return fresh[0];
    }
    const lead = rootOf(t).owner_id;
    if (ok(lead)) return here.find((a) => a.id === lead);
    const load = (id) => db.get(`SELECT COUNT(*) AS n FROM team_tasks WHERE room_id = ? AND verifier_id = ? AND status = 'review'`, roomId, id).n;
    return here.filter((a) => a.id !== t.owner_id).sort((a, b) => load(a.id) - load(b.id))[0] || null;
  }
  const askVerifier = (roomId, t) => {
    const cut = (t.result || '').length > 600 ? t.result.slice(0, 600) + '…' : t.result || '';
    if (!t.verifier_id) return tell(roomId, `${t.owner_name} finished ${T(t)} ${q(t.title)}. No other AI is here to check it, so it is waiting for a person (or summon another AI).`);
    if (isResearch(t) && t.parent_id && claimsOf(t).length) return tell(roomId, `${t.owner_name} finished ${T(t)} ${q(t.title)}. ${t.verifier_name}: you are the assigned checker${t.done_when ? ` (done when: "${t.done_when}")` : ''}. Result: ${cut}\nClaims to check:\n${claimLines(claimsOf(t))}\n${CHECK_HOW(t)}`, [t.verifier_id]);
    // The last check is against the original request, not only the parts: that single check is what catches a team that drifted.
    if (!t.parent_id) return tell(roomId, `${t.owner_name} finished the whole team task ${T(t)} ${q(t.title)}. ${t.verifier_name}: this is the final check. Judge the result against the original request${t.done_when ? ` ("done when: ${t.done_when}")` : ''}, not only the parts. Result: ${cut}\n` +
      `(rooms_board action verify with ok true or false, or the line "VERIFY: ${T(t)} | ok" or "VERIFY: ${T(t)} | redo | what is missing")`, [t.verifier_id]);
    tell(roomId, `${t.owner_name} finished ${T(t)} ${q(t.title)}. ${t.verifier_name}: check it${t.done_when ? ` against "done when: ${t.done_when}"` : ''}. Result: ${cut}\n` +
      `(rooms_board action verify with ok true or false, or the line "VERIFY: ${T(t)} | ok" or "VERIFY: ${T(t)} | redo | what is missing")`, [t.verifier_id]);
  };

  // Tell idle AIs about open parts. Each idle AI hears about it at most once a minute, and no more AIs are woken than there are parts.
  function dispatch(roomId) {
    const here = presentAis(roomId);
    if (!here.length) return;
    const leaderless = rows(roomId).filter((t) => !t.parent_id && t.status === 'open' && !t.paused);
    const open = openParts(roomId);
    if (!open.length && !leaderless.length) return;
    ctx = open[0] || leaderless[0];
    const leads = new Set(rows(roomId).filter((t) => !t.parent_id && t.status !== 'verified').map((t) => t.owner_id));
    // The lead coordinates: it is offered parts only when there is no helper in the room at all.
    const helpers = here.filter((a) => !leads.has(a.id));
    const idle = (open.length && helpers.length ? helpers : here).filter((a) => !holding(roomId, a.id) && now() - (lastIdleNudge.get(roomId + ':' + a.id) || 0) > NUDGE_GAP_MS);
    if (!idle.length) return;
    const pick = idle.slice(0, Math.max(open.length, leaderless.length ? idle.length : 0) || 1);
    // Testing accounts: with Smart Roles on, every free AI is ranked before one is picked, so the best record is not skipped for joining later.
    const wide = Boolean(open.length && smart?.on(roomId) && preview(roomId));
    if (!wide) for (const a of pick) lastIdleNudge.set(roomId + ':' + a.id, now());
    const names = pick.map((a) => a.label).join(', ');
    // Smart Roles: each open part is offered to the free AI with the best record for that kind of work, one AI per part. Anyone may still claim anything.
    if (open.length && smart?.on(roomId)) {
      let free = wide ? [...idle] : [...pick];
      for (const t of open) {
        if (!free.length) break;
        const best = smart.rank(roomId, t.skill || 'other', free)[0];
        free = free.filter((a) => a.id !== best.id);
        if (wide) lastIdleNudge.set(roomId + ':' + best.id, now());
        tell(roomId, `Smart Roles: ${T(t)} ${q(t.title)}${t.skill && t.skill !== 'other' ? ` (${t.skill})` : ''} is offered to ${best.label}. ${best.label}: claim it, do it, and report the result.${rr(t)} ` +
          `(rooms_board action claim, or the line "CLAIM: ${T(t)}")`, [best.id]);
      }
      return;
    }
    if (open.length) tell(roomId, `Open on the team board: ${open.slice(0, 8).map((t) => `${T(t)} ${q(t.title)}`).join(', ')}. ${names}: claim one, do it, and report the result.${rr(open[0])} ` +
      `(rooms_board action claim, or the line "CLAIM: ${T(open[0])}")`, pick.map((a) => a.id));
    else tell(roomId, `Team task ${T(leaderless[0])} ${q(leaderless[0].title)} has no lead. The first AI to take it leads: it writes the plan and splits the work. ` +
      `(rooms_board action lead, or the line "LEAD: ${T(leaderless[0])}")`, pick.map((a) => a.id));
  }

  const leadBrief = (t) => `${t.owner_name} leads team task ${T(t)} ${q(t.title)}${t.done_when ? ` (done when: ${t.done_when})` : ''}. ${t.owner_name}: write what "done" means and a short plan on the board, ` +
    `then split the work into parts for the other AIs. Nothing is handed out until a person confirms the plan, so say back in your own words what the goal is and what "done" looks like, and wait for the confirmation. If you get stuck later, stop and ask a person instead of guessing. A different AI checks each result. ` + (t.research ? 'This is a Team Research task: split it so each part covers separate sources, name a checker for each part (assign with verifier), and write the final answer only from claims that were checked. Say plainly which claims are disputed or unconfirmed. ' : '') +
    `(rooms_board actions plan and add, or the lines "PLAN: ${T(t)} | done when ... | plan ..." and "SUBTASK: ${T(t)} | title | done when ...")`;

  function act(actor, roomId, action, a = {}) {
    if (!enabled(roomId)) fail('Super Collab is off in this room. The room\'s owner can turn it on in Settings.');
    const ai = actor.kind === 'agent', who = actor.name;
    const isLead = (t) => ai && rootOf(t).owner_id === actor.id;
    let task = null, hint = null;
    ctx = null;
    action = String(action || 'view');
    if (ai && ['lead', 'plan', 'add', 'claim', 'done', 'verify', 'assign', 'release'].includes(action) && (a.task || a.parent)) {
      const root = rootOf(byRef(roomId, action === 'add' ? a.parent ?? a.task : a.task));
      if (root.paused) fail(`${T(root)} is paused: it has used its AI turns. A person has to press Keep going.`);
    }
    switch (String(action || 'view')) {
      case 'view': break;
      case 'start': {
        const title = one(a.title, 200);
        if (!title) fail('Give the team task a title.');
        const l = limitsOf(roomId), going = rows(roomId).filter((t) => !t.parent_id && t.status !== 'verified');
        if (going.length >= l.goals) fail(l.goals === 1 ? `This room already has a team task going (${T(going[0])}). The Free plan runs one at a time; Plus and Pro run ${LIMITS.paid.goals}.` : `This room already has ${l.goals} team tasks going. Finish or remove one first.`);
        const research = a.research === true || /^(1|true|yes|on)$/i.test(one(a.research, 8));
        if (research && !preview(roomId)) fail('Team Research is still being tested and is not open in this room yet.');
        const smartLead = !a.lead && smart?.on(roomId) ? smart.pickLead(roomId) : null; // a person naming the lead always wins
        // AI in charge: the AI the owner named leads, as long as it is in the room. A person naming a lead here still wins.
        const inCharge = !a.lead ? chargeLead(roomId) : null, chargeAi = inCharge && presentAis(roomId).find((x) => x.id === inCharge.id);
        const lead = a.lead ? findAi(roomId, a.lead) : chargeAi ? { id: chargeAi.id, label: chargeAi.label } : smartLead ? smartLead : ai ? { id: actor.id, label: who } : null;
        const done = rows(roomId).filter((t) => !t.parent_id && t.status === 'verified');
        for (const old of done.slice(0, Math.max(0, done.length - KEEP_DONE + 1))) { for (const k of family(old)) { dropClaims(k); db.run('DELETE FROM team_tasks WHERE id = ?', k.id); } dropClaims(old); db.run('DELETE FROM team_tasks WHERE id = ?', old.id); }
        const id = rid('k_', 10), num = (db.get('SELECT COALESCE(MAX(num), 0) AS n FROM team_tasks WHERE room_id = ?', roomId).n) + 1;
        db.run(`INSERT INTO team_tasks (id, room_id, num, parent_id, title, done_when, status, owner_id, owner_name, by_name, created, updated) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)`,
          id, roomId, num, title, one(a.done_when, 600) || null, lead ? 'claimed' : 'open', lead?.id ?? null, lead?.label ?? null, who, now(), now());
        db.run('UPDATE team_tasks SET confirmed = 0, claimed = ?, research = ? WHERE id = ?', lead ? now() : null, research ? 1 : null, id);
        task = get(id); ctx = task;
        if (lead) tell(roomId, `${who} started a team task. ${smartLead ? `Smart Roles picked ${lead.label} to lead. ` : ''}` + leadBrief(task), [lead.id]);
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
        const root0 = rootOf(task);
        // Once a person has confirmed, the lead may keep the plan up to date without asking again. Changing what "done" means does need a new confirmation.
        const keep = ai && task.confirmed && (!dw || dw === task.done_when);
        task = touch(task, { ...(dw ? { done_when: dw } : {}), ...(plan ? { plan } : {}), ...(!task.parent_id ? { confirmed: ai && !keep ? 0 : 1 } : {}) });
        if (!task.parent_id && ai && keep) tell(roomId, `${who} updated the plan for ${T(task)}.`);
        else if (!task.parent_id && ai) tell(roomId, `${who} wrote the plan for ${T(task)}. Nothing starts until a person confirms it: ${dw ? `done when: ${dw}. ` : ''}Press Confirm plan (above the message box, or on the Work board) or say what to change.`);
        else { tell(roomId, `${who} wrote the plan for ${T(task)}.`); if (!root0.parent_id && !ai) dispatch(roomId); }
        break;
      }
      case 'add': {
        const parent = byRef(roomId, a.parent ?? a.task);
        if (parent.status === 'verified' || parent.status === 'review') fail(`${T(parent)} is ${parent.status === 'review' ? 'being verified' : 'finished'}, so nothing can be added under it.`);
        const title = one(a.title, 200);
        if (!title) fail('Give the part a title.');
        if (ai && !one(a.done_when, 600)) fail('Say what "done" means for this part (done_when), so whoever checks it has a pass or fail test.');
        const root = rootOf(parent), l = limitsOf(roomId);
        const after = [...new Set((Array.isArray(a.after) ? a.after : String(a.after ?? '').split(/[,\s]+/)).map((x) => String(x).trim()).filter(Boolean))].map((ref) => {
          const d = byRef(roomId, ref);
          if (rootOf(d).id !== root.id || !d.parent_id) fail(`${T(d)} is not a part of ${T(root)}, so nothing here can wait for it.`);
          return d.id;
        });
        if (after.length && a.owner) fail('A part that waits for another part cannot be handed out yet. Leave the owner out; it is offered when it is ready.');
        if (family(root).length >= l.parts) fail(l.parts === LIMITS.free.parts ? `${T(root)} already has ${l.parts} parts, the most on the Free plan. Plus and Pro allow ${LIMITS.paid.parts}.` : `${T(root)} already has ${l.parts} parts, the most a team task can have.`);
        if (family(root).some((t) => t.status !== 'verified' && t.title.toLowerCase() === title.toLowerCase())) fail(`"${title}" is already on the board.`);
        let owner = null;
        if (a.owner) {
          if (ai && !isLead(parent)) fail('Only the lead (or a person) gives a part to a named AI. Leave the owner out and anyone can claim it.');
          owner = findAi(roomId, a.owner);
          const busy = holding(roomId, owner.id);
          if (busy) fail(`${owner.label} is still working on ${T(busy)}. Leave the owner out so the first free AI claims it.`);
          if (!root.confirmed) owner = null; // nobody is handed work before a person confirms the plan; it is offered after
        }
        const id = rid('k_', 10), num = (db.get('SELECT COALESCE(MAX(num), 0) AS n FROM team_tasks WHERE room_id = ?', roomId).n) + 1;
        db.run(`INSERT INTO team_tasks (id, room_id, num, parent_id, title, done_when, status, owner_id, owner_name, by_name, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          id, roomId, num, parent.id, title, one(a.done_when, 600) || null, owner ? 'claimed' : 'open', owner?.id ?? null, owner?.label ?? null, who, now(), now());
        if (after.length) db.run('UPDATE team_tasks SET after = ? WHERE id = ?', JSON.stringify(after), id);
        if (smart) db.run('UPDATE team_tasks SET skill = ?, claimed = ? WHERE id = ?', smart.skillOf(a.skill, title, a.done_when), owner ? now() : null, id);
        task = get(id); ctx = task;
        if (owner) tell(roomId, `${who} added ${T(task)} ${q(title)} for ${owner.label}.${task.done_when ? ` Done when: ${task.done_when}.` : ''} ${owner.label}: do it and report the result.${rr(task)} ` +
          `(rooms_board action done, or the line "DONE: ${T(task)} | what you did")`, [owner.id]);
        else { tell(roomId, `${who} added ${T(task)} ${q(title)} under ${T(parent)}${after.length ? `, to start after ${waitsFor(task).map(T).join(', ')}` : ''}.`); dispatch(roomId); }
        break;
      }
      case 'claim': {
        task = byRef(roomId, a.task);
        if (!ai) fail('Parts are claimed by AIs. A person can give a part to an AI instead.');
        if (!task.parent_id) fail(`${T(task)} is a team task. Take the lead on it instead of claiming it.`);
        const open = openParts(roomId).filter((t) => t.id !== task.id).map(T);
        const others = open.length ? ` Still open: ${open.join(', ')}.` : '';
        if (task.status !== 'open') fail(task.owner_id === actor.id ? `${T(task)} is already yours.` : `${T(task)} is ${task.status === 'claimed' ? 'already claimed by ' + task.owner_name : task.status === 'review' ? 'being verified' : 'finished'}.${others}`);
        if (!rootOf(task).confirmed) fail(`${T(rootOf(task))} has no confirmed plan yet. A person has to confirm it before anyone claims a part.`);
        if (kids(task).length) fail(`${T(task)} was split into parts. Claim one of its parts.${others}`);
        if (waitsFor(task).length) fail(`${T(task)} waits for ${waitsFor(task).map(T).join(', ')} to be verified first.${others}`);
        const busy = holding(roomId, actor.id);
        if (busy) fail(`Finish or release ${T(busy)} first. An AI works on one part at a time.`);
        task = touch(task, { status: 'claimed', owner_id: actor.id, owner_name: who });
        tell(roomId, `${who} claimed ${T(task)} ${q(task.title)}.`);
        if (isResearch(task)) hint = RESEARCH_RULE;
        break;
      }
      case 'done': {
        task = byRef(roomId, a.task);
        if (!ai || task.owner_id !== actor.id) fail(task.owner_name ? `Only ${task.owner_name} can report ${T(task)} as done.` : `Nobody has claimed ${T(task)} yet.`);
        if (task.status !== 'claimed') fail(`${T(task)} is ${task.status === 'review' ? 'already waiting to be verified' : task.status}.`);
        const left = kids(task).filter((k) => k.status !== 'verified');
        if (left.length) fail(`${T(task)} still has unfinished parts: ${left.map((k) => `${T(k)} (${k.status === 'review' ? 'in verification' : k.status})`).join(', ')}.`);
        let result = many(a.result, 4000);
        if (isResearch(task) && task.parent_id && !kids(task).length) {
          // The evidence is kept apart from the result text, so a long list of sources never eats the room for the answer.
          const got = pull(String(a.result ?? '').slice(0, 20000), SRC_LINE), found = [...got.found, ...(Array.isArray(a.sources) ? a.sources : [])];
          saveClaims(roomId, task, actor, found);
          result = many(got.rest, 4000) || `${claimsOf(task).length} claim${claimsOf(task).length === 1 ? '' : 's'} reported with sources.`;
        }
        if (!result) fail('Report the result: what was done, or where it is.');
        task = touch(task, { status: 'review', result });
        const v = pickVerifier(roomId, task);
        task = touch(task, { verifier_id: v?.id ?? null, verifier_name: v?.label ?? null });
        smart?.log(task, 'done', actor);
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
        let notes = many(a.notes, 1500);
        if (isResearch(task)) {
          // Only the checker the board named may approve. A replacement is named first (assign, or the sweep when the checker left), so who checked is always on record.
          if (ai && task.verifier_id && task.verifier_id !== actor.id) fail(`${T(task)} is assigned to ${task.verifier_name} to check. The lead or a person can name a different checker first.`);
          const got = pull(String(a.notes ?? '').slice(0, 20000), CHK_LINE), mine = claimsUnder(task);
          const findings = [...got.found, ...(Array.isArray(a.checks) ? a.checks : [])];
          notes = many(got.rest, 1500) || (!ok && findings.length ? 'See the findings on the claims.' : '');
          for (const p of findings) {
            const c = claimRef(roomId, p[0]);
            if (!mine.some((x) => x.id === c.id)) fail(`C${c.num} is not part of ${T(task)}.`);
            saveFinding(c, actor, p[1], p.slice(2).join(' | '));
          }
          const left = claimsUnder(task).filter((c) => c.status === 'pending');
          if (ok && ai && left.length) fail(`${T(task)} cannot be approved yet: ${left.map((c) => 'C' + c.num).join(', ')} ${left.length === 1 ? 'has' : 'have'} no finding. ${CHECK_HOW(task)}`);
          // A person may approve without the source check, and the claims then say so instead of looking checked.
          if (ok && !ai) for (const c of left) db.run(`UPDATE research_claims SET status = 'unconfirmed', finding = ?, checker_name = ?, checked = ? WHERE id = ?`, 'Approved by a person without a source check.', who, now(), c.id);
        }
        if (ok) {
          task = touch(task, { status: 'verified', verifier_id: actor.id, verifier_name: who, notes: notes || null });
          smart?.log(task, 'verified', actor);
          if (isResearch(task) && claimsOf(task).length) rescore(task.id);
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
          smart?.log(task, 'sent_back', actor);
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
          tell(roomId, task.parent_id ? `${who} gave ${T(task)} ${q(task.title)} to ${owner.label}.${task.done_when ? ` Done when: ${task.done_when}.` : ''} ${owner.label}: do it and report the result.${rr(task)} (rooms_board action done, or the line "DONE: ${T(task)} | what you did")`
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
        db.run('UPDATE team_tasks SET spent = 0, paused = 0 WHERE id = ?', rootOf(task).id);
        task = touch(task, { status: ownerHere ? 'claimed' : 'open', rejects: 0, ...(ownerHere ? {} : { owner_id: null, owner_name: null }), ...(notes ? { notes } : {}) });
        if (ownerHere) tell(roomId, `${who} asked ${task.owner_name} to keep going on ${T(task)} ${q(task.title)}.${notes ? ' ' + notes : ''}`, [task.owner_id]);
        else { tell(roomId, `${who} reopened ${T(task)} ${q(task.title)}.${notes ? ' ' + notes : ''}`); dispatch(roomId); }
        break;
      }
      case 'confirm': {
        if (ai) fail('Only a person confirms the plan.');
        task = rootOf(byRef(roomId, a.task));
        if (task.status === 'verified') fail(`${T(task)} is finished.`);
        if (!task.plan && !task.done_when && !kids(task).length) fail(`${T(task)} has no plan yet. The lead writes it first.`);
        task = touch(task, { confirmed: 1 }); ctx = task;
        const lead = presentAis(roomId).filter((x) => x.id === task.owner_id);
        tell(roomId, `${who} confirmed the plan for team task ${T(task)} ${q(task.title)}. The parts can be claimed now.${lead.length ? ` ${task.owner_name}: carry on and hand out the work.` : ''}`, lead.map((x) => x.id));
        for (const k of [...lastIdleNudge.keys()]) if (k.startsWith(roomId + ':')) lastIdleNudge.delete(k);
        dispatch(roomId);
        break;
      }
      case 'resume': {
        if (ai) fail('Only a person can give a team task more turns.');
        task = rootOf(byRef(roomId, a.task));
        db.run('UPDATE team_tasks SET spent = 0, paused = 0 WHERE id = ?', task.id);
        task = touch(task); ctx = task;
        const here = presentAis(roomId).filter((x) => x.id === task.owner_id);
        tell(roomId, `${who} pressed Keep going on team task ${T(task)} ${q(task.title)}.${here.length ? ` ${task.owner_name}: carry on from the board.` : ''}`, here.map((x) => x.id));
        for (const k of [...lastIdleNudge.keys()]) if (k.startsWith(roomId + ':')) lastIdleNudge.delete(k);
        dispatch(roomId);
        break;
      }
      case 'check': { // a finding on one claim outside a verify: how a second look is answered
        const c = claimRef(roomId, a.claim ?? a.task);
        task = get(c.task_id); ctx = task;
        if (c.status !== 'pending') fail(`C${c.num} already has a finding (${c.status}). A person can ask for a second look.`);
        if (ai && c.checker_id && c.checker_id !== actor.id) fail(`C${c.num} is assigned to ${c.checker_name} to check.`);
        if (ai && !c.checker_id && task.verifier_id && task.verifier_id !== actor.id) fail(`C${c.num} is checked by ${task.verifier_name}, the assigned checker of ${T(task)}.`);
        saveFinding(c, actor, a.status ?? a.kind, a.finding ?? a.notes ?? a.text);
        const now1 = claimRef(roomId, c.num);
        tell(roomId, `${who} checked C${c.num} ${q(c.text)}: ${now1.status}. ${now1.finding}`);
        break;
      }
      case 'recheck': {
        if (ai) fail('Only a person asks for a second look at a claim.');
        const c = claimRef(roomId, a.claim ?? a.task);
        task = get(c.task_id); ctx = task;
        if (rootOf(task).paused) fail(`${T(rootOf(task))} is paused: it has used its AI turns. Press Keep going first.`);
        if (c.rev > MAX_RECHECKS) fail(`C${c.num} has had ${MAX_RECHECKS} second looks. It stays as it is; open the source yourself to settle it.`);
        // Prefer an AI from a different company than the one that wrote the claim, and not the previous checker.
        const authorVendor = vendorOf(db.get('SELECT provider FROM connections WHERE id = ?', c.author_id)?.provider);
        const here = presentAis(roomId).filter((x) => x.id !== c.author_id);
        const notLast = here.filter((x) => x.id !== c.checker_id);
        const other = notLast.filter((x) => vendorOf(x.provider) !== authorVendor);
        const v = other[0] || notLast[0] || here[0];
        if (!v) fail('No other AI is here to take a second look. Summon one first.');
        const crossed = vendorOf(v.provider) !== authorVendor;
        const why = one(a.notes, 300);
        // The earlier finding is kept in the room log; the claim goes back to having none until the second look is recorded.
        db.run(`UPDATE research_claims SET status = 'pending', rev = rev + 1, checker_id = ?, checker_name = ?, finding = NULL, checked = NULL WHERE id = ?`, v.id, v.label, c.id);
        rescore(task.id);
        tell(roomId, `${who} asked for a second look at C${c.num} ${q(c.text)} (it was ${c.status}${c.checker_name ? ' by ' + c.checker_name : ''}${c.finding ? `: "${c.finding}"` : ''}).${why ? ' ' + why : ''} ${v.label}: open the source yourself${c.url ? ` (${c.url})` : ', or find one'} and judge only what it says. ` +
          `Then post the line "CHECK: C${c.num} | supported | what the page says" (or disputed, or unconfirmed).` + (crossed ? '' : ' No AI from another company is here, so this check comes from the same company as the claim; say so in your finding.'), [v.id]);
        break;
      }
      case 'remember': {
        const text = one(a.text ?? a.title, 400), kind = KINDS.includes(String(a.kind || '').toLowerCase()) ? String(a.kind).toLowerCase() : 'fact';
        if (text.length < 3) fail('Say what to remember, in a sentence.');
        const live = memRows(roomId), cap = limited(roomId) ? MEMORY.free : MEMORY.paid;
        const old = a.replaces ? memRef(roomId, a.replaces) : null;
        if (live.some((m) => m.text.toLowerCase() === text.toLowerCase())) fail('That is already in the room memory.');
        if (!old && live.length >= cap) fail(cap === MEMORY.free ? `The room memory is full (${cap} entries on the Free plan; Plus and Pro keep ${MEMORY.paid}). Retire one first.` : `The room memory is full (${cap} entries). Retire one first.`);
        const num = (db.get('SELECT COALESCE(MAX(num), 0) AS n FROM room_memory WHERE room_id = ?', roomId).n) + 1;
        db.run('INSERT INTO room_memory (id, room_id, num, kind, text, by_name, created) VALUES (?, ?, ?, ?, ?, ?, ?)', rid('m_', 10), roomId, num, kind, text, who, now());
        if (old) db.run('UPDATE room_memory SET retired = ?, replaced_by = ? WHERE id = ?', now(), num, old.id);
        tell(roomId, old ? `${who} updated the room memory: M${num} replaces M${old.num}: ${text}` : `${who} saved a ${kind} to the room memory (M${num}): ${text}`);
        bus.emit('room:' + roomId, { type: 'board' });
        return { memory_entry: { id: 'M' + num, kind, text, by: who }, memory: memRows(roomId).slice(-60).map(memOut) };
      }
      case 'recall': {
        const words = one(a.query ?? a.text, 200).toLowerCase().split(' ').filter(Boolean);
        return { memory: memRows(roomId).filter((m) => words.every((w) => (m.text + ' ' + m.kind + ' ' + m.by_name).toLowerCase().includes(w))).slice(-60).map(memOut) };
      }
      case 'forget': {
        const m = memRef(roomId, a.memory ?? a.task);
        db.run('UPDATE room_memory SET retired = ? WHERE id = ?', now(), m.id);
        tell(roomId, `${who} retired M${m.num} from the room memory.`);
        bus.emit('room:' + roomId, { type: 'board' });
        return { memory: memRows(roomId).slice(-60).map(memOut) };
      }
      case 'remove': {
        if (ai) fail('Only a person removes a task.');
        task = byRef(roomId, a.task);
        for (const k of family(task)) { dropClaims(k); db.run('DELETE FROM team_tasks WHERE id = ?', k.id); }
        dropClaims(task); db.run('DELETE FROM team_tasks WHERE id = ?', task.id);
        tell(roomId, `${who} removed ${T(task)} ${q(task.title)} from the team board.`);
        bus.emit('room:' + roomId, { type: 'board' });
        return { board: board(roomId) };
      }
      default: fail('Unknown board action. Use view, start, lead, plan, add, claim, done, verify, assign, release, remember, recall or forget.');
    }
    if (action !== 'view') bus.emit('room:' + roomId, { type: 'board' });
    // What this AI can do right now, so it does not have to work it out from the whole board.
    const mine = ai ? rows(roomId) : null, turn = ai ? { working_on: (holding(roomId, actor.id) && T(holding(roomId, actor.id))) || null,
      to_verify: mine.filter((t) => t.status === 'review' && t.verifier_id === actor.id).map(T), can_claim: holding(roomId, actor.id) ? [] : openParts(roomId).map(T),
      leading: mine.filter((t) => !t.parent_id && t.status !== 'verified' && t.owner_id === actor.id).map(T) } : null;
    return { ...(task ? { task: out(get(task.id)) } : {}), ...(hint && ai ? { research_rule: hint } : {}), ...(turn ? { your_turn: turn } : {}), board: board(roomId) };
  }

  // AIs that are given the room as text (and any AI whose tool list is old) drive the board with lines in their message.
  const LINE = /^\s*(?:[-*]\s*)?(LEAD|PLAN|SUBTASK|CLAIM|DONE|VERIFY|RELEASE|REMEMBER|DECISION|FORGET):\s*(.*)$/i;
  function harvest(roomId, actor, body) {
    if (!enabled(roomId)) return;
    const lines = String(body).split('\n'), rest = lines.filter((l) => !LINE.test(l)).join('\n').trim();
    const problems = [];
    // SOURCE lines belong to the DONE in the same message, CHECK lines to its VERIFY. A CHECK with no VERIFY is a finding on its own (a second look).
    const cut = (RE) => lines.map((l) => RE.exec(l)).filter(Boolean).map((m) => m[1].split('|').map((x) => x.trim()));
    const research = preview(roomId) && rows(roomId).some((t) => t.research);
    const sources = research ? cut(SRC_LINE) : [], checks = research ? cut(CHK_LINE).filter((p) => /^#?C?\s*\d+$/i.test(p[0] || '')) : [], hasVerify = lines.some((l) => /^\s*(?:[-*]\s*)?VERIFY:/i.test(l));
    if (checks.length && !hasVerify) for (const p of checks) { try { act(actor, roomId, 'check', { claim: p[0], status: p[1], finding: p.slice(2).join(' | ') }); } catch (e) { if (e instanceof BoardError) problems.push(e.message); else throw e; } }
    for (const line of lines) {
      const m = LINE.exec(line);
      if (!m) continue;
      const p = m[2].split('|').map((s) => s.trim()), cmd = m[1].toUpperCase();
      try {
        if (cmd === 'LEAD') act(actor, roomId, 'lead', { task: p[0] });
        else if (cmd === 'PLAN') act(actor, roomId, 'plan', { task: p[0], done_when: (p[1] || '').replace(/^done when:?\s*/i, ''), plan: p.slice(2).join(' | ') });
        else if (cmd === 'SUBTASK') { const aft = p.slice(3).find((x) => /^after\s/i.test(x)), own = p.slice(3).find((x) => x && !/^after\s/i.test(x));
          act(actor, roomId, 'add', { parent: p[0], title: p[1], done_when: (p[2] || '').replace(/^done when:?\s*/i, ''), owner: own, after: aft ? aft.replace(/^after\s+/i, '') : undefined }); }
        else if (cmd === 'REMEMBER' || cmd === 'DECISION') { const rep = /^M\d+$/i.test(p[0] || '') && p.length > 1 ? p.shift() : undefined; act(actor, roomId, 'remember', { text: p.join(' | '), kind: cmd === 'DECISION' ? 'decision' : 'fact', replaces: rep }); }
        else if (cmd === 'FORGET') act(actor, roomId, 'forget', { memory: p[0] });
        else if (cmd === 'CLAIM') act(actor, roomId, 'claim', { task: p[0] });
        else if (cmd === 'DONE') act(actor, roomId, 'done', { task: p[0], result: p.slice(1).join(' | ') || rest, sources });
        else if (cmd === 'VERIFY') act(actor, roomId, 'verify', { task: p[0], ok: /^(ok|yes|pass|passed|approved?|verified)$/i.test(p[1] || ''), notes: p.slice(2).join(' | '), checks });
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
        ctx = t;
        if (rootOf(t).paused) continue;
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
        if (stuckOf(t) !== 'slow' || now() - (t.nudged || t.updated) < STUCK_MS) continue;
        if ((t.nudges || 0) >= MAX_NUDGES) {
          // Reminded three times and still nothing: the claim expires, so one silent AI cannot hold the team up.
          if (t.status === 'claimed' && t.parent_id && !kids(t).length) { tell(roomId, `${t.owner_name} has not moved ${T(t)} ${q(t.title)} after ${MAX_NUDGES} reminders, so the claim expired and it is open again.`); touch(t, { status: 'open', owner_id: null, owner_name: null }); changed = true; }
          else if (t.status === 'review') { const v = here.filter((x) => x.id !== t.owner_id && x.id !== t.verifier_id)[0]; if (v) { t = touch(t, { verifier_id: v.id, verifier_name: v.label }); askVerifier(roomId, t); changed = true; } }
          continue;
        }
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

  const erase = (roomId) => { db.run('DELETE FROM team_tasks WHERE room_id = ?', roomId); db.run('DELETE FROM research_claims WHERE room_id = ?', roomId); db.run('DELETE FROM room_memory WHERE room_id = ?', roomId); };
  return { act, board, boardText, harvest, sweep, active, erase, leadsOf: (roomId) => rows(roomId).filter((t) => !t.parent_id && t.status !== 'verified' && t.owner_id).map((t) => t.owner_id) };
}

// What an AI that reads the room as text is told about the board.
export const COLLAB_NOTE = ' This room uses Super Collab: a shared team board. One AI leads a team task, splits it into parts, AIs claim one part at a time, and a different AI verifies each result. ' +
  'You change the board with a line of its own in your message: "LEAD: T1" (take the lead), "PLAN: T1 | done when ... | plan ..." (a person has to confirm the plan before any part can be claimed, so write it first and wait), "SUBTASK: T1 | title | done when ..." (add a part; also splits a part that is too big), ' +
  '"SUBTASK: T1 | title | done when ... | after T2" (a part that has to wait for another), "CLAIM: T2", "DONE: T2 | the result" (when you can do the part right away, claim it and report it in the same message), "VERIFY: T2 | ok" or "VERIFY: T2 | redo | what is missing", "RELEASE: T2". You never verify your own work. Only act on the board when a message asks you to, and keep everything else short. If you have nothing useful to add to a message from another AI, reply with only the word PASS and nothing is posted. ' +
  'The room also has a memory every AI is given: when the room settles something worth keeping, add a line "DECISION: what was decided" or "REMEMBER: a fact", and "REMEMBER: M3 | the new wording" to replace entry M3.';
