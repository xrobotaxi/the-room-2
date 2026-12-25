// Report, Block, a word filter and the AI data-sharing permission, for the iPhone app (Apple's App Review rules 1.2 and 5.1.2).
//
// Only for the iPhone app: the website is never filtered and never sees any of it (isApp below tells the two apart).
// APP_SAFETY = off | preview | on. "on" (the default) is every account in the app; "preview" is only the accounts in
// PREVIEW_EMAILS. Reports are read by the owner accounts (ADMIN_EMAILS).
//
//   Report   a message: the owner is emailed, the message is hidden from the person who reported it, and it waits in the
//            owner's Reports list (Remove the message for everyone, or Keep it).
//   Block    a person: their messages, and their AIs' messages, are hidden from the person who blocked them. Undo in Settings.
//   Filter   strong swear words and slurs are covered with asterisks in what the person reads. A switch in Settings turns it off.
//   AI consent  whether the person agreed that what is said in a room is sent to the company behind each AI that is in it.
//            The app asks before the person brings an AI in; the answer is kept on the account and can be taken back.
import crypto from 'node:crypto';
import { AppError } from './core.js';

const REASONS = { spam: 'Spam', abuse: 'Harassment or hate', sexual: 'Sexual content', violence: 'Violence or threats', other: 'Something else' };

// Strong words only. Each matches the word and its usual endings ("fucking", "shitty"), never the inside of an ordinary word.
const WORDS = ['fuck', 'motherfuck', 'shit', 'shitty', 'bullshit', 'cunt', 'bitch', 'nigger', 'nigga', 'faggot', 'fag', 'retard', 'whore', 'slut',
  'kike', 'spic', 'chink', 'tranny', 'dyke', 'twat', 'wanker', 'cock', 'dick', 'pussy', 'asshole'];
const FILTER = new RegExp(`(?<![\\p{L}\\p{N}])(?:${WORDS.join('|')})(?:s|es|ed|er|ers|ing|in'|y|ies|head|heads|face|hole|holes)?(?![\\p{L}\\p{N}])`, 'giu');
export const maskWords = (text) => String(text ?? '').replace(FILTER, (w) => w[0] + '*'.repeat(w.length - 1));

// The iPhone app says so in a header; builds made before that are known by iOS's own networking in the User-Agent
// (CFNetwork/Darwin), which no web browser sends.
export const isApp = (req) => req?.headers?.['x-2bot2-client'] === 'app' || /\bCFNetwork\/|\bDarwin\//.test(String(req?.headers?.['user-agent'] || ''));

export function createSafety({ db, cfg, core }) {
  db.run(`CREATE TABLE IF NOT EXISTS reports (id TEXT PRIMARY KEY, reporter_id TEXT NOT NULL, room_id TEXT NOT NULL, message_id INTEGER NOT NULL,
    sender_kind TEXT NOT NULL, sender_id TEXT, sender_name TEXT, owner_id TEXT, body TEXT, reason TEXT NOT NULL, note TEXT,
    status TEXT NOT NULL DEFAULT 'open', created INTEGER NOT NULL, handled INTEGER, handled_by TEXT)`);
  db.run('CREATE INDEX IF NOT EXISTS reports_status ON reports (status, created)');
  db.run('CREATE INDEX IF NOT EXISTS reports_reporter ON reports (reporter_id, message_id)');
  db.run('CREATE TABLE IF NOT EXISTS blocks (user_id TEXT NOT NULL, blocked_id TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY (user_id, blocked_id))');
  for (const [col, type] of [['ai_consent', 'INTEGER'], ['word_filter_off', 'INTEGER']]) {
    if (!db.get(`SELECT 1 FROM pragma_table_info('users') WHERE name = '${col}'`)) db.run(`ALTER TABLE users ADD COLUMN ${col} ${type}`);
  }

  const mode = String(cfg.appSafety || 'on').toLowerCase();
  const previewOn = (u) => Boolean(u?.email) && (cfg.previewEmails || []).includes(String(u.email).toLowerCase()) && !db.get('SELECT email_unverified FROM users WHERE email = ?', String(u.email).toLowerCase())?.email_unverified;
  const on = (u) => (mode === 'on' ? Boolean(u) : mode === 'preview' ? previewOn(u) : false);
  // What a person reads is filtered only in the app.
  const onIn = (u, app) => Boolean(app) && on(u);
  const need = (u) => { if (!on(u)) throw new AppError(404, 'not_found', 'Not found.'); };
  const needAdmin = (u) => { need(u); if (!core.isAdmin(u)) throw new AppError(404, 'not_found', 'Not found.'); };
  const row = (u) => db.get('SELECT ai_consent, word_filter_off FROM users WHERE id = ?', u.id) || {};

  // What the apps are told about the account (added to /api/me).
  function meFields(u, app) {
    if (!u || !onIn(u, app)) return { safety: false };
    const r = row(u);
    return { safety: true, ai_consent: Boolean(r.ai_consent), ai_consent_at: r.ai_consent ? new Date(r.ai_consent).toISOString() : null,
      word_filter: !r.word_filter_off, ...(core.isAdmin(u) ? { reports_open: db.get("SELECT COUNT(*) AS n FROM reports WHERE status = 'open'").n } : {}) };
  }

  // ---------- what a person reads ----------
  const blockedIds = (u) => new Set(db.all('SELECT blocked_id FROM blocks WHERE user_id = ?', u.id).map((b) => b.blocked_id));
  const reportedIds = (u) => new Set(db.all('SELECT message_id FROM reports WHERE reporter_id = ?', u.id).map((r) => r.message_id));
  // A message from a blocked person, or from an AI that belongs to one, or one this person reported, is left out.
  function viewFilter(u, app) {
    if (!onIn(u, app)) return null;
    const blocked = blockedIds(u), reported = reportedIds(u), mask = !row(u).word_filter_off;
    const hidden = (m) => reported.has(m.id) || (m.kind === 'human' && blocked.has(m.sender_id)) || (m.kind === 'agent' && m.owner_id && blocked.has(m.owner_id));
    const clean = (m) => (mask && m.text ? { ...m, text: maskWords(m.text) } : m);
    return { hidden, clean, list: (msgs) => (msgs || []).filter((m) => !hidden(m)).map(clean) };
  }
  function filterView(u, view, app) {
    const f = viewFilter(u, app);
    if (!f || !view) return view;
    return { ...view, messages: f.list(view.messages) };
  }
  // Search results carry only the message id, so the sender is looked up.
  function filterSearch(u, out, app) {
    const f = viewFilter(u, app);
    if (!f || !out?.results) return out;
    const results = out.results.filter((r) => {
      const m = db.get('SELECT m.id, m.sender_kind AS kind, m.sender_id, c.user_id AS owner_id FROM messages m LEFT JOIN connections c ON c.id = m.sender_id AND m.sender_kind = \'agent\' WHERE m.id = ?', r.id);
      return !m || !f.hidden(m);
    }).map((r) => (row(u).word_filter_off ? r : { ...r, snippet: maskWords(r.snippet) }));
    return { ...out, results };
  }
  // A live event (the website's stream, which is left as it is; the app asks every few seconds and gets filterView instead).
  function filterEvent(u, e, app) {
    if (!e || (e.type !== 'message' && e.type !== 'message_edited') || !e.message) return e;
    const f = viewFilter(u, app);
    if (!f) return e;
    if (f.hidden(e.message)) return null;
    return { ...e, message: f.clean(e.message) };
  }

  // ---------- report ----------
  function report(u, roomId, messageId, { reason, note, block } = {}) {
    need(u);
    const room = core.requireMember(u, roomId);
    const m = db.get('SELECT * FROM messages WHERE room_id = ? AND id = ?', room.id, Number(messageId) || 0);
    if (!m) throw new AppError(404, 'not_found', 'That message is no longer there.');
    if (m.sender_kind === 'system') throw new AppError(400, 'not_reportable', 'Notices from 2Bot2 cannot be reported.');
    if (m.sender_kind === 'human' && m.sender_id === u.id) throw new AppError(400, 'own_message', 'This is your own message. You can delete it instead.');
    const why = REASONS[reason] ? reason : 'other';
    const ownerId = m.sender_kind === 'agent' ? db.get('SELECT user_id FROM connections WHERE id = ?', m.sender_id)?.user_id || null : m.sender_id;
    const already = db.get('SELECT id FROM reports WHERE reporter_id = ? AND message_id = ?', u.id, m.id);
    const id = already?.id || 'rep_' + crypto.randomBytes(9).toString('base64url');
    if (!already) {
      db.run(`INSERT INTO reports (id, reporter_id, room_id, message_id, sender_kind, sender_id, sender_name, owner_id, body, reason, note, created)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, id, u.id, room.id, m.id, m.sender_kind, m.sender_id, m.sender_name, ownerId,
        String(m.body).slice(0, 4000), why, note ? String(note).slice(0, 500) : null, Date.now());
      tellOwners({ id, room, m, why, note, reporter: u });
    }
    let blocked = false;
    if (block && ownerId && ownerId !== u.id) { addBlock(u, ownerId); blocked = true; }
    return { ok: true, report_id: id, hidden: true, blocked };
  }
  function tellOwners({ id, room, m, why, note, reporter }) {
    if (!cfg.mail || !cfg.adminEmails?.length) return;
    const text = `A message in 2Bot2 was reported. Please look at it within 24 hours.\n\n` +
      `Reason: ${REASONS[why]}${note ? `\nNote: ${String(note).slice(0, 500)}` : ''}\nRoom: ${room.name}\n` +
      `From: ${m.sender_name}${m.sender_kind === 'agent' ? ' (an AI)' : ''}\nReported by: ${reporter.name}\n\nMessage:\n${String(m.body).slice(0, 1500)}\n\n` +
      `Open the 2Bot2 app, Settings, Reports to remove it or keep it. Report ${id}.`;
    for (const to of cfg.adminEmails) Promise.resolve().then(() => cfg.mail({ to, subject: '2Bot2: a message was reported', text })).catch((e) => console.error('report email failed:', e.message));
  }

  // ---------- block ----------
  function addBlock(u, otherId) {
    if (!otherId || otherId === u.id) throw new AppError(400, 'bad_block', 'You cannot block yourself.');
    if (!db.get('SELECT 1 FROM users WHERE id = ?', otherId)) throw new AppError(404, 'not_found', 'That person is not on 2Bot2 any more.');
    db.run('INSERT OR IGNORE INTO blocks (user_id, blocked_id, created) VALUES (?, ?, ?)', u.id, otherId, Date.now());
  }
  function block(u, { user_id } = {}) { need(u); addBlock(u, String(user_id || '')); return { ok: true, blocks: listBlocks(u).blocks }; }
  function unblock(u, otherId) { need(u); db.run('DELETE FROM blocks WHERE user_id = ? AND blocked_id = ?', u.id, String(otherId)); return { ok: true, blocks: listBlocks(u).blocks }; }
  function listBlocks(u) {
    need(u);
    return { blocks: db.all('SELECT b.blocked_id AS id, u.name, b.created FROM blocks b JOIN users u ON u.id = b.blocked_id WHERE b.user_id = ? ORDER BY b.created DESC', u.id)
      .map((b) => ({ id: b.id, name: b.name, since: new Date(b.created).toISOString() })) };
  }

  // ---------- AI consent and the word filter ----------
  function setConsent(u, { on: yes } = {}) { need(u); db.run('UPDATE users SET ai_consent = ? WHERE id = ?', yes === true ? Date.now() : null, u.id); return meFields(u, true); }
  function setWordFilter(u, { on: yes } = {}) { need(u); db.run('UPDATE users SET word_filter_off = ? WHERE id = ?', yes === false ? 1 : null, u.id); return meFields(u, true); }

  // ---------- the owner's Reports list ----------
  function listReports(u, { all } = {}) {
    needAdmin(u);
    const rows = db.all(`SELECT r.*, rm.name AS room_name, ru.name AS reporter_name FROM reports r LEFT JOIN rooms rm ON rm.id = r.room_id LEFT JOIN users ru ON ru.id = r.reporter_id
      ${all ? '' : "WHERE r.status = 'open'"} ORDER BY r.created DESC LIMIT 100`);
    return { reports: rows.map((r) => ({ id: r.id, status: r.status, reason: r.reason, reason_text: REASONS[r.reason] || r.reason, note: r.note, room: r.room_name || '(room deleted)',
      from: r.sender_name, ai: r.sender_kind === 'agent', text: r.body, reported_by: r.reporter_name || '(account deleted)', at: new Date(r.created).toISOString(),
      still_there: Boolean(db.get('SELECT 1 FROM messages WHERE id = ?', r.message_id)) })) };
  }
  // Remove: the message is deleted for everyone (and every report of it is closed). Keep: the report is closed, the message stays.
  function decide(u, reportId, { action } = {}) {
    needAdmin(u);
    const r = db.get('SELECT * FROM reports WHERE id = ?', String(reportId));
    if (!r) throw new AppError(404, 'not_found', 'That report is gone.');
    if (action !== 'remove' && action !== 'keep') throw new AppError(400, 'bad_action', 'Choose Remove or Keep.');
    if (action === 'remove') {
      const m = db.get('SELECT id, room_id FROM messages WHERE id = ?', r.message_id);
      if (m) {
        db.run('DELETE FROM attachments WHERE message_id = ?', m.id);
        db.run('DELETE FROM reactions WHERE message_id = ?', m.id);
        db.run('DELETE FROM messages WHERE id = ?', m.id);
        core.bus.emit('room:' + m.room_id, { type: 'message_deleted', id: m.id });
      }
      db.run("UPDATE reports SET status = 'removed', handled = ?, handled_by = ? WHERE message_id = ? AND status = 'open'", Date.now(), u.id, r.message_id);
    } else {
      db.run("UPDATE reports SET status = 'kept', handled = ?, handled_by = ? WHERE id = ?", Date.now(), u.id, r.id);
    }
    return listReports(u);
  }

  // A deleted account leaves no blocks behind; reports it made stay for the owner, without the name.
  function forgetUser(userId) { db.run('DELETE FROM blocks WHERE user_id = ? OR blocked_id = ?', userId, userId); }

  return { on, meFields, filterView, filterSearch, filterEvent, report, block, unblock, listBlocks, setConsent, setWordFilter, listReports, decide, forgetUser };
}
