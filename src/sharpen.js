// Sharpen my idea: one round of questions before the room answers.
//
// A person ticks the box under the message box and sends a message. Nobody answers it yet. One AI (the asker) is asked to
// come back with up to three short questions, in one message. The person answers in one message (or presses "Just answer
// it"), and only then are the AIs that would normally answer asked to answer, with the questions and answers in the room
// for all of them to read.
//
// Rules the server keeps:
//   - one round per message, and one round per room at a time; never a second round of questions
//   - only one AI asks; if the message is already clear it answers straight away (first line CLEAR) and nothing is asked
//   - an asker that stays silent does not hold the room up: after two minutes everyone answers
//   - the person can always skip with "Just answer it"

const ASK_MS = 120_000;        // how long the asker has to come back with its questions
const WAIT_MS = 20 * 60_000;   // how long the room waits for the person's answers before the round is dropped
const cut = (s, n = 600) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n) + '…' : s; };
// "just answer it", "skip", "just answer": the person does not want questions.
export const JUST_ANSWER = /^\s*(?:(?:please\s+)?just\s+answer(?:\s+(?:it|me|the question))?|skip(?:\s+(?:it|this|the questions))?|no questions)\s*[.!]*\s*$/i;
const CLEAR_LINE = /^\s*\[?clear\]?[.:!]?[ \t]*(?:\r?\n|$)/i;

export function createSharpen({ db, bus, now, say, presentAis, apiSeats, addressed, everyone, quiet, leads }) {
  const get = (roomId) => db.get('SELECT * FROM sharpen WHERE room_id = ?', roomId) || null;
  const changed = (roomId) => bus.emit('room:' + roomId, { type: 'board' });
  const drop = (roomId) => { db.run('DELETE FROM sharpen WHERE room_id = ?', roomId); changed(roomId); };

  // Who asks, and who answers afterwards. null means: no round for this message (nobody here to ask, or a quiet room and nobody was called on).
  function plan(roomId, userId, body) {
    if (get(roomId)) return null;
    const here = presentAis(roomId);
    if (!here.length) return null;
    const to = addressed(roomId, body, userId), all = everyone(body);
    if (quiet(roomId) && !to && !all) return null;
    const named = to ? here.filter((a) => to.includes(a.id)) : [];
    if (to && !named.length) return null;
    // The asker: the AI the message names; else the lead of a running team task; else the AI that has been in the room longest.
    const lead = (leads(roomId) || []).map((id) => here.find((a) => a.id === id)).find(Boolean);
    const asker = named[0] || lead || here[0];
    return { asker, audience: to ? JSON.stringify(named.map((a) => a.id)) : all ? 'all' : 'default' };
  }
  function begin(roomId, user, body, p) {
    db.run('INSERT OR REPLACE INTO sharpen (room_id, user_id, user_name, asker_id, asker_name, body, audience, stage, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      roomId, user.id, user.name, p.asker.id, p.asker.label, String(body).slice(0, 8000), p.audience, 'asking', now());
    say(roomId, `Sharpen my idea is on for ${user.name}'s message: "${cut(body)}" ${p.asker.label}: do not answer it yet. In one message, ask ${user.name} up to 3 short questions whose answers would change what you write ` +
      `(the goal, who it is for, the format, limits). Number them and offer choices such as A or B where you can. Do not ask what the message or the earlier conversation already makes clear, and do not ask for personal details the task does not need. ` +
      `If the message is already clear enough to answer well, ask nothing: write CLEAR alone on the first line, then your answer.`, [p.asker.id]);
    changed(roomId);
  }

  // The AIs that answer once the round is over: the ones the room would have woken for the message without the box ticked.
  function audienceOf(r) {
    const here = presentAis(r.room_id), ids = here.map((a) => a.id);
    if (r.audience === 'all') return ids;
    if (r.audience === 'default') {
      // Not addressed to anyone: every connected AI, and one of the API and Pro AIs (the asker, when it is one of them), as usual.
      const seats = apiSeats(r.room_id).filter((id) => ids.includes(id));
      const one = seats.includes(r.asker_id) ? r.asker_id : seats[Math.floor(r.created / 1000) % (seats.length || 1)];
      return ids.filter((id) => !seats.includes(id) || id === one);
    }
    let named = []; try { named = JSON.parse(r.audience) || []; } catch { named = []; }
    return ids.filter((id) => named.includes(id));
  }
  function release(roomId, why) {
    const r = get(roomId);
    if (!r) return;
    db.run('DELETE FROM sharpen WHERE room_id = ?', roomId);
    let to = audienceOf(r);
    if (why === 'answered_clear') to = to.filter((id) => id !== r.asker_id); // the asker has already answered
    const quote = `"${cut(r.body)}"`, goal = to.includes(r.asker_id) ? ` ${r.asker_name}: start with one line, "Goal: ...", that says the sharpened request in your own words.` : '';
    const text = why === 'answered' ? `${r.user_name} answered ${r.asker_name}'s questions. Now answer ${r.user_name}'s request with those answers in mind: ${quote} Do not ask more questions. If something is still unclear, say what you assumed and carry on.${goal}`
      : why === 'skip' ? `${r.user_name} chose "Just answer it". Answer the request now: ${quote} Do not ask questions. Where it matters, say what you assumed.`
      : why === 'timeout' ? `${r.asker_name} did not come back with questions, so answer ${r.user_name}'s request now: ${quote}`
      : `${r.asker_name} had no questions for ${r.user_name}'s request. Answer it now: ${quote}`;
    if (to.length) say(roomId, text, to);
    changed(roomId);
  }

  // The asker is about to post. Returns the text to post (its CLEAR line removed), or null when there is nothing to post.
  function fromAsker(roomId, connId, body) {
    const r = get(roomId);
    if (!r || r.stage !== 'asking' || r.asker_id !== connId) return { body, after: null };
    const m = CLEAR_LINE.exec(body);
    if (m) {
      const rest = body.slice(m[0].length).trim();
      if (!rest) { release(roomId, 'clear'); return { body: null, after: null }; }
      return { body: rest, after: () => release(roomId, 'answered_clear') };
    }
    // No question mark anywhere: it answered instead of asking, so there is nothing for the person to answer.
    if (!/[?？]/.test(body)) return { body, after: () => release(roomId, 'answered_clear') };
    return { body, after: () => { db.run(`UPDATE sharpen SET stage = 'waiting', asked = ? WHERE room_id = ?`, now(), roomId); changed(roomId); } };
  }

  // The person who asked speaks while the room is waiting for their answers: that message is the answers.
  const awaiting = (roomId, userId) => { const r = get(roomId); return Boolean(r && r.stage === 'waiting' && r.user_id === userId); };

  function skip(roomId, userId) {
    const r = get(roomId);
    if (!r || r.user_id !== userId) return false;
    release(roomId, 'skip');
    return true;
  }
  function sweep() {
    for (const r of db.all('SELECT * FROM sharpen')) {
      if (r.stage === 'asking' && now() - r.created > ASK_MS) release(r.room_id, 'timeout');
      else if (r.stage === 'waiting' && now() - (r.asked || r.created) > WAIT_MS) drop(r.room_id);
    }
  }
  const view = (roomId, userId) => { const r = get(roomId); return r ? { stage: r.stage, asker: r.asker_name, by: r.user_name, mine: r.user_id === userId } : null; };
  const erase = (roomId) => db.run('DELETE FROM sharpen WHERE room_id = ?', roomId);
  return { plan, begin, release, fromAsker, awaiting, skip, sweep, view, erase, get };
}
