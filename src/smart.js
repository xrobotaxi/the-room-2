// Smart Roles: who should do what on the team board, and a record of how each model actually did.
// Two jobs, both kept simple and mechanical (no AI opinion is involved in a score):
//   1. The work log. Every part on the team board is logged with the AI that did it, its model and version (and how we know it),
//      the tools the room had on, how long it took, how many times it was sent back, and who checked it.
//   2. Role picks. With Smart Roles on in a room, the lead and the AI offered each part are chosen by track record for that kind of work.
// A model with no record yet starts at 50 ("unknown, treat as average"): missing data never counts against anyone.
// Being tried on the owner's accounts first (same gate as plugins).

export const SKILLS = ['coding', 'research', 'writing', 'math', 'analysis', 'design', 'planning', 'other'];
const WORDS = {
  coding: /\b(code|coding|bug|fix|function|script|api|endpoint|deploy|test|tests|refactor|css|html|javascript|python|sql|database|repo|commit|build|compile|server|frontend|backend)\b/i,
  research: /\b(research|find|look up|search|sources?|compare|competitors?|market|investigate|survey|benchmark|facts?|verify the|citations?)\b/i,
  math: /\b(math|calculate|calculation|equation|proof|formula|statistics|probability|numbers|budget|forecast|estimate the cost)\b/i,
  design: /\b(design|logo|mockup|layout|colors?|palette|image|picture|illustration|banner|flyer|video|animation|ui|ux)\b/i,
  writing: /\b(write|draft|copy|headline|email|post|article|blog|caption|script for|wording|slogan|summary|summarize|proofread|edit the text)\b/i,
  analysis: /\b(analy[sz]e|analysis|review|audit|evaluate|assess|pros and cons|recommend|risk|data)\b/i,
  planning: /\b(plan|roadmap|schedule|timeline|milestones?|strategy|organi[sz]e|coordinate|prioriti[sz]e)\b/i,
};
const PRIOR = 50, PRIOR_WEIGHT = 3;
const one = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

// How good one logged piece of work was, 0-100: passed first time is 100, each send-back costs 25 (never below 40 once it passed),
// and work that was sent back and never passed counts 20. Work still waiting to be checked has no score yet.
export function quality(row) {
  // Team Research work is scored on its audited claims: the share that held up when the source was checked. Approval alone earns nothing.
  if (row.outcome === 'verified' && row.claims_ok != null) { const n = row.claims_ok + (row.claims_bad || 0); return n ? Math.max(20, Math.round((100 * row.claims_ok) / n) - 25 * (row.sent_back || 0)) : null; }
  if (row.outcome === 'verified') return Math.max(40, 100 - 25 * (row.sent_back || 0));
  if (row.outcome === 'sent_back') return 20;
  return null;
}
// A model name as people write it, tidied so "claude fable 5.2" and "Claude Fable 5.2 " are one model. Nothing is guessed or expanded.
export const modelKey = (m) => one(m, 80).toLowerCase().replace(/[^a-z0-9.+-]+/g, ' ').trim();

export function createSmart({ db, now, presentAis, modelOf, toolsOf, ownerOf, collects, enabled }) {
  const skillOf = (given, title, doneWhen) => {
    const g = one(given, 20).toLowerCase();
    if (SKILLS.includes(g)) return g;
    const text = `${title || ''} ${doneWhen || ''}`;
    for (const k of ['coding', 'research', 'math', 'design', 'writing', 'analysis', 'planning']) if (WORDS[k].test(text)) return k;
    return 'other';
  };

  // One row per (part, AI). Written when the AI reports the work, updated each time it is checked.
  function log(task, event, actor) {
    if (!task?.owner_id || !collects(task.room_id)) return;
    const m = modelOf(task.owner_id) || {}, lead = !task.parent_id;
    const have = db.get('SELECT * FROM work_log WHERE task_id = ? AND conn_id = ?', task.id, task.owner_id);
    if (!have) {
      db.run(`INSERT INTO work_log (room_id, user_id, task_id, task_num, title, skill, role, conn_id, ai_name, provider, model, model_source, tools, claimed_at, done_at, sent_back, outcome)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'review')`,
        task.room_id, ownerOf(task.room_id), task.id, task.num, one(task.title, 200), lead ? 'planning' : (task.skill || skillOf('', task.title, task.done_when)), lead ? 'lead' : 'part',
        task.owner_id, one(task.owner_name, 80), m.provider || null, m.model || null, m.source || 'unknown', JSON.stringify(toolsOf(task.room_id)), task.claimed || task.created, now());
    } else if (m.model && !have.model) db.run('UPDATE work_log SET model = ?, model_source = ?, provider = ? WHERE id = ?', m.model, m.source, m.provider || have.provider, have.id);
    if (event === 'done') { if (have) db.run(`UPDATE work_log SET outcome = 'review' WHERE id = ?`, have.id); return; }
    const v = actor?.kind === 'agent' ? modelOf(actor.id) : null;
    db.run(`UPDATE work_log SET outcome = ?, sent_back = ?, verified_at = ?, verifier_name = ?, verifier_kind = ?, verifier_model = ? WHERE task_id = ? AND conn_id = ?`,
      event === 'verified' ? 'verified' : 'sent_back', task.rejects || 0, event === 'verified' ? now() : null, one(actor?.name, 80), actor?.kind === 'agent' ? 'ai' : 'person', v?.model || null, task.id, task.owner_id);
  }

  // The track record a pick is based on: this model's logged work of that kind across the room owner's rooms.
  // An AI whose model is not known is judged on that one connection's own record instead.
  function score(userId, connId, skill) {
    const m = modelOf(connId), key = m?.model ? modelKey(m.model) : '';
    const rows = db.all(`SELECT conn_id, model, outcome, sent_back, claims_ok, claims_bad FROM work_log WHERE user_id = ? AND skill = ? AND outcome != 'review'`, userId, skill)
      .filter((r) => (key ? modelKey(r.model) === key : r.conn_id === connId));
    const qs = rows.map(quality).filter((x) => x !== null);
    return { score: Math.round((PRIOR * PRIOR_WEIGHT + qs.reduce((a, b) => a + b, 0)) / (PRIOR_WEIGHT + qs.length)), jobs: qs.length };
  }
  // Best first. Ties keep the order the AIs joined the room, so a room with no record yet behaves exactly as it did before.
  function rank(roomId, skill, candidates) {
    const u = ownerOf(roomId);
    return candidates.map((a, i) => ({ a, i, s: score(u, a.id, skill).score })).sort((x, y) => y.s - x.s || x.i - y.i).map((x) => x.a);
  }
  const pickLead = (roomId) => rank(roomId, 'planning', presentAis(roomId))[0] || null;

  // What the room shows: each AI here, its model and how we know it, and what it has been best at so far.
  function roles(roomId, leadIds = []) {
    const u = ownerOf(roomId);
    return presentAis(roomId).map((a) => {
      const m = modelOf(a.id) || {};
      const best = SKILLS.filter((k) => k !== 'other').map((k) => ({ k, ...score(u, a.id, k) })).filter((x) => x.jobs > 0).sort((x, y) => y.score - x.score || y.jobs - x.jobs)[0];
      return { ai: a.label, model: m.model || null, model_source: m.model ? m.source : 'unknown', role: leadIds.includes(a.id) ? 'lead' : best ? best.k : 'team member', ...(best ? { best_at: best.k, score: best.score, jobs: best.jobs } : {}) };
    });
  }

  // The results page: per model and kind of work, how much it did and how it went.
  function results(userId) {
    const rows = db.all(`SELECT * FROM work_log WHERE user_id = ? ORDER BY id DESC LIMIT 5000`, userId);
    const groups = new Map();
    for (const r of rows) {
      const name = r.model ? one(r.model, 80) : `${r.ai_name} (model not reported)`;
      const k = (r.model ? modelKey(r.model) : 'conn:' + r.conn_id) + '|' + r.skill;
      const g = groups.get(k) || groups.set(k, { model: name, provider: r.provider, model_source: r.model ? r.model_source : 'unknown', skill: r.skill, jobs: 0, checked: 0, first_time: 0, sent_back: 0, waiting: 0, q: 0, minutes: 0, timed: 0 }).get(k);
      g.jobs++;
      const q = quality(r);
      if (q === null) { g.waiting++; continue; }
      g.checked++; g.q += q; g.sent_back += r.sent_back || 0;
      if (r.outcome === 'verified' && !r.sent_back) g.first_time++;
      if (r.verified_at && r.claimed_at) { g.minutes += (r.verified_at - r.claimed_at) / 60_000; g.timed++; }
    }
    const by_model = [...groups.values()].map((g) => ({ model: g.model, provider: g.provider, model_source: g.model_source, skill: g.skill, jobs: g.jobs, checked: g.checked, waiting: g.waiting,
      passed_first_time: g.first_time, sent_back: g.sent_back, score: Math.round((PRIOR * PRIOR_WEIGHT + g.q) / (PRIOR_WEIGHT + g.checked)), average_minutes: g.timed ? Math.round(g.minutes / g.timed) : null }))
      .sort((a, b) => a.skill.localeCompare(b.skill) || b.score - a.score);
    const recent = rows.slice(0, 40).map((r) => ({ at: r.done_at, task: 'T' + r.task_num, title: r.title, skill: r.skill, role: r.role, ai: r.ai_name, model: r.model, model_source: r.model ? r.model_source : 'unknown',
      tools: (() => { try { return JSON.parse(r.tools || '[]'); } catch { return []; } })(), outcome: r.outcome, sent_back: r.sent_back || 0, minutes: r.verified_at && r.claimed_at ? Math.round((r.verified_at - r.claimed_at) / 60_000) : null,
      checked_by: r.verifier_name || null, checked_by_kind: r.verifier_kind || null, quality: quality(r) }));
    return { how_scored: 'Passed first time = 100. Each send-back costs 25 (never below 40 once it passes). Sent back and never passed = 20. A model starts at 50 and moves toward its own results as work is logged.', by_model, recent };
  }

  return { skillOf, log, score, rank, pickLead, roles, results, on: (roomId) => collects(roomId) && enabled(roomId), collects };
}
