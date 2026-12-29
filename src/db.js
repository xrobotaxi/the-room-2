// SQLite storage (Node's built-in driver; no native add-ons to install).
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
  pass_hash TEXT NOT NULL, created INTEGER NOT NULL);
-- Live usage bars (experimental): one sealed sign-in token per account and provider, plus the last reading.
CREATE TABLE IF NOT EXISTS usage_links (
  user_id TEXT NOT NULL, provider TEXT NOT NULL, token_enc TEXT NOT NULL, bars TEXT, fetched INTEGER, tried INTEGER,
  status TEXT, created INTEGER NOT NULL, PRIMARY KEY (user_id, provider));
-- API-key assistants (experimental): the owner's own vendor key, sealed, plus spending caps. Each model call is logged for the caps.
CREATE TABLE IF NOT EXISTS api_keys (
  connection_id TEXT PRIMARY KEY, vendor TEXT NOT NULL, key_enc TEXT NOT NULL, model TEXT NOT NULL,
  per_hour INTEGER NOT NULL, per_month INTEGER NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS api_calls (connection_id TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS api_calls_idx ON api_calls (connection_id, at);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS rooms (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, name TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS room_members (
  room_id TEXT NOT NULL, user_id TEXT NOT NULL, role TEXT NOT NULL, joined INTEGER NOT NULL,
  PRIMARY KEY (room_id, user_id));
CREATE TABLE IF NOT EXISTS room_invite_links (
  code_hash TEXT PRIMARY KEY, room_id TEXT NOT NULL, created_by TEXT NOT NULL, expires INTEGER NOT NULL);

-- One row per personal assistant a user has connected. The assistant reaches us
-- through a private link; only the hash of that link's token is stored.
CREATE TABLE IF NOT EXISTS connections (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL, provider TEXT NOT NULL, label TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE, first_seen INTEGER, last_seen INTEGER, client_info TEXT,
  doorbell_kind TEXT, doorbell_enc TEXT, created INTEGER NOT NULL, revoked INTEGER);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT, room_id TEXT NOT NULL,
  sender_kind TEXT NOT NULL,            -- human | agent | system
  sender_id TEXT, sender_name TEXT NOT NULL, body TEXT NOT NULL,
  client_msg_id TEXT, created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS messages_room ON messages (room_id, id);
CREATE UNIQUE INDEX IF NOT EXISTS messages_dedupe ON messages (room_id, sender_id, client_msg_id)
  WHERE client_msg_id IS NOT NULL;

-- Pictures and files shared in a room. Stored on the data disk; only room members can read them.
CREATE TABLE IF NOT EXISTS attachments (
  id TEXT PRIMARY KEY, room_id TEXT NOT NULL, message_id INTEGER NOT NULL, uploader_id TEXT NOT NULL,
  name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, data BLOB NOT NULL, created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS attachments_message ON attachments (message_id);

-- Emoji reactions on messages, from people (who_id = user id) and assistants (who_id = connection id).
CREATE TABLE IF NOT EXISTS reactions (
  room_id TEXT NOT NULL, message_id INTEGER NOT NULL, who_id TEXT NOT NULL, who_name TEXT NOT NULL, emoji TEXT NOT NULL, created INTEGER NOT NULL,
  PRIMARY KEY (message_id, who_id, emoji));
CREATE INDEX IF NOT EXISTS attachments_room ON attachments (room_id);

-- A summon. "delivered" means a doorbell accepted it, not that the assistant joined.
CREATE TABLE IF NOT EXISTS invitations (
  id TEXT PRIMARY KEY, room_id TEXT NOT NULL, connection_id TEXT NOT NULL, created_by TEXT NOT NULL,
  request_id TEXT NOT NULL, status TEXT NOT NULL, via TEXT, detail TEXT,
  created INTEGER NOT NULL, expires INTEGER NOT NULL,
  UNIQUE (connection_id, request_id));
CREATE INDEX IF NOT EXISTS invitations_conn ON invitations (connection_id, room_id, created);

CREATE TABLE IF NOT EXISTS presence (
  room_id TEXT NOT NULL, connection_id TEXT NOT NULL, joined INTEGER NOT NULL,
  last_seen INTEGER NOT NULL, left_at INTEGER, PRIMARY KEY (room_id, connection_id));

-- A short rolling log of what assistants asked the server to do (no message text, no arguments): when, which assistant,
-- which tool, how it ended, how long it took, and whether the reply was fully handed back. Answers "did that call reach us?".
CREATE TABLE IF NOT EXISTS mcp_calls (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, connection_id TEXT NOT NULL, label TEXT NOT NULL,
  tool TEXT NOT NULL, outcome TEXT NOT NULL, ms INTEGER NOT NULL, error TEXT, delivered INTEGER);
CREATE INDEX IF NOT EXISTS mcp_calls_conn ON mcp_calls (connection_id, id);

-- One-time password reset links. Only the hash of the link's token is stored.
CREATE TABLE IF NOT EXISTS password_resets (
  token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS password_resets_user ON password_resets (user_id, created);

-- MCP Events subscriptions (how ChatGPT's dot is woken). Survives restarts.
CREATE TABLE IF NOT EXISTS event_subs (
  id TEXT PRIMARY KEY, connection_id TEXT NOT NULL, name TEXT NOT NULL, args TEXT NOT NULL,
  url TEXT NOT NULL, secret_enc TEXT NOT NULL, expires INTEGER NOT NULL,
  active INTEGER NOT NULL, created INTEGER NOT NULL, refreshed INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS event_subs_conn ON event_subs (connection_id, active);

-- OAuth sign-in for the MCP endpoint (apps that register themselves, RFC 7591). Public clients only: PKCE, no secret.
CREATE TABLE IF NOT EXISTS oauth_clients (
  client_id TEXT PRIMARY KEY, client_name TEXT NOT NULL, redirect_uris TEXT NOT NULL, client_uri TEXT, created INTEGER NOT NULL);
-- A one-time authorization code (valid for 60 seconds). Only its hash is stored.
CREATE TABLE IF NOT EXISTS oauth_codes (
  code_hash TEXT PRIMARY KEY, client_id TEXT NOT NULL, user_id TEXT NOT NULL, redirect_uri TEXT NOT NULL,
  code_challenge TEXT NOT NULL, resource TEXT NOT NULL, scope TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL, grant_id TEXT);
-- One approved app = one grant = one assistant connection. Only hashes of the access and refresh tokens are stored.
CREATE TABLE IF NOT EXISTS oauth_grants (
  id TEXT PRIMARY KEY, connection_id TEXT NOT NULL, client_id TEXT NOT NULL, user_id TEXT NOT NULL, scope TEXT NOT NULL, resource TEXT NOT NULL,
  access_hash TEXT NOT NULL UNIQUE, access_expires INTEGER NOT NULL, refresh_hash TEXT NOT NULL UNIQUE, refresh_expires INTEGER NOT NULL,
  prev_refresh_hash TEXT, prev_until INTEGER, created INTEGER NOT NULL, revoked INTEGER);
CREATE INDEX IF NOT EXISTS oauth_grants_user ON oauth_grants (user_id, revoked);
CREATE INDEX IF NOT EXISTS oauth_grants_conn ON oauth_grants (connection_id);
`;

export function openDb(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, 'rooms.sqlite'));
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);
  // Added after alpha 1: which message an assistant's post answers (duplicate-reply guard).
  if (!db.prepare("SELECT 1 FROM pragma_table_info('messages') WHERE name = 'reply_to'").get()) {
    db.exec('ALTER TABLE messages ADD COLUMN reply_to INTEGER');
  }
  // Added later: a private briefing about the owner that their own assistants read when they connect.
  for (const [col, type] of [['briefing', 'TEXT'], ['briefing_by', 'TEXT'], ['briefing_updated', 'INTEGER'], ['avatar', 'BLOB'], ['avatar_mime', 'TEXT'], ['avatar_v', 'INTEGER']]) {
    if (!db.prepare(`SELECT 1 FROM pragma_table_info('users') WHERE name = '${col}'`).get()) db.exec(`ALTER TABLE users ADD COLUMN ${col} ${type}`);
  }
  // Added later: what an assistant said about itself when it joined: 'account' (it can read its owner's
  // account memory in this session) or 'none' (a fresh session). Null = it did not say.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('presence') WHERE name = 'memory'").get()) db.exec('ALTER TABLE presence ADD COLUMN memory TEXT');
  // Added later: how long an assistant stays (10 | 30 | 60 | task), chosen when it is summoned.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('invitations') WHERE name = 'stay'").get()) db.exec('ALTER TABLE invitations ADD COLUMN stay TEXT');
  // Added later: when the "room closes soon" notice was posted for an assistant (null = not yet).
  if (!db.prepare("SELECT 1 FROM pragma_table_info('presence') WHERE name = 'warned'").get()) db.exec('ALTER TABLE presence ADD COLUMN warned INTEGER');
  // Added later: timing of each summon, so a slow or silent one can be measured instead of guessed at.
  //   created      = the summon event (already stored)
  //   t_ring_start / t_ring_done / ring_info = the wake-up call the site made, and what came back (status + a short, token-free snippet)
  //   t_worker     = the assistant's first call to the server after the summon (a session actually started and reached us)
  //   t_joined     = rooms_join succeeded
  //   t_reply      = its first post after joining
  for (const col of ['t_ring_start', 't_ring_done', 't_worker', 't_joined', 't_reply']) {
    if (!db.prepare(`SELECT 1 FROM pragma_table_info('invitations') WHERE name = '${col}'`).get()) db.exec(`ALTER TABLE invitations ADD COLUMN ${col} INTEGER`);
  }
  if (!db.prepare("SELECT 1 FROM pragma_table_info('invitations') WHERE name = 'ring_info'").get()) db.exec('ALTER TABLE invitations ADD COLUMN ring_info TEXT');
  // Added later (readiness and reconnect safety):
  //   presence.cursor      = the highest message id this assistant has been handed in this room (set at join, moved by wait/read)
  //   presence.last_listen = when it was last parked in rooms_wait
  //   invitations.t_retry / retry_info = the one automatic second wake-up, and what it answered
  //   connections.protocol / client_caps = what the assistant's client said about itself when it connected
  //   connections.tools_listed(_at)     = the tool-list version this connector was last served (tools/list)
  //   connections.tools_reported(_at)   = the tool-list version a session last said it holds (rooms_hello / rooms_join)
  const addCol = (table, col, type) => {
    if (!db.prepare(`SELECT 1 FROM pragma_table_info('${table}') WHERE name = '${col}'`).get()) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
  };
  // Added later: a shared notes page per room (any member edits it; assistants read it on arrival), and the quiet-room switch.
  addCol('rooms', 'notes', 'TEXT');
  addCol('rooms', 'notes_updated', 'INTEGER');
  addCol('rooms', 'notes_by', 'TEXT');
  addCol('rooms', 'quiet', 'INTEGER');
  addCol('rooms', 'guard', 'TEXT'); // the room owner's guardrails: rules every AI in the room is told to follow
  addCol('rooms', 'guard_on', 'INTEGER');
  // Shared theme: the look a Pro owner is using in the room (shown to guests who agree), and the owner's switch to stop sharing it.
  addCol('rooms', 'theme', 'TEXT');
  addCol('rooms', 'theme_off', 'INTEGER');
  // Plans: the plan a person is on (free until paid plans open), and whether a new account has been shown the plan choice yet
  // (0 = not yet; older accounts are NULL and never see it).
  addCol('users', 'plan', 'TEXT');
  addCol('users', 'plan_picked', 'INTEGER');
  // 1 = the person chose this password (email sign-up or a reset); 0 = made by Google sign-in, so they never knew one.
  // NULL = an older account, where we cannot tell.
  addCol('users', 'pw_set', 'INTEGER');
  addCol('users', 'apple_sub', 'TEXT'); // Apple's own id for the person: the same every time, even when they hide their email
  db.exec('CREATE INDEX IF NOT EXISTS users_apple_sub ON users (apple_sub)');
  // Billing (Stripe). Stripe is the record of truth; these are copies so pages load without calling Stripe.
  addCol('users', 'stripe_customer', 'TEXT');
  addCol('users', 'plan_period', 'TEXT');
  addCol('users', 'sub_id', 'TEXT');
  addCol('users', 'sub_status', 'TEXT');
  addCol('users', 'sub_renews', 'INTEGER');
  addCol('users', 'sub_cancel_at_end', 'INTEGER');
  addCol('users', 'free_month_used', 'INTEGER');
  addCol('users', 'topup_replies', 'INTEGER');
  // Invites: who brought this account in (an invite link they used in their first week), and how many earned months
  // have already been given as free Plus time.
  addCol('users', 'referred_by', 'TEXT');
  addCol('users', 'ref_months_given', 'INTEGER');
  // Pro: AI assistants that run on 2Bot2's own API keys ("supplied"), and the replies they use.
  addCol('users', 'sub_period_start', 'INTEGER');
  addCol('users', 'topup_used', 'INTEGER');
  addCol('api_keys', 'supplied', 'INTEGER');
  // Plus: a private one-AI chat on 2Bot2's keys. The chat is a room the person never sees as a room; plus_bot names a ready-made bot.
  addCol('rooms', 'plus', 'INTEGER');
  // App Store subscriptions bought in the iPhone app: one row per subscription, tied to the account that bought it.
  db.exec(`CREATE TABLE IF NOT EXISTS iap_subs (original_tx TEXT PRIMARY KEY, user_id TEXT NOT NULL, product TEXT NOT NULL, plan TEXT NOT NULL, expires INTEGER NOT NULL, revoked INTEGER, env TEXT, updated INTEGER NOT NULL);
           CREATE INDEX IF NOT EXISTS iap_subs_user ON iap_subs (user_id);`);
  addCol('iap_subs', 'purchased', 'INTEGER'); // when Apple says the current period was bought: a record older than this one is ignored
  // Plus: bots a person built for themselves, and a count of the pictures, clips, searches and voice notes they used.
  db.exec(`CREATE TABLE IF NOT EXISTS plus_bots (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT NOT NULL, purpose TEXT NOT NULL, tone TEXT, rules TEXT, hello TEXT, starters TEXT, created INTEGER NOT NULL, updated INTEGER NOT NULL);
           CREATE INDEX IF NOT EXISTS plus_bots_user ON plus_bots (user_id);
           CREATE TABLE IF NOT EXISTS plus_media (user_id TEXT NOT NULL, kind TEXT NOT NULL, at INTEGER NOT NULL);
           CREATE INDEX IF NOT EXISTS plus_media_user ON plus_media (user_id, kind, at);`);
  addCol('rooms', 'plus_bot', 'TEXT');
  addCol('rooms', 'plus_model', 'TEXT');
  addCol('api_keys', 'plus', 'INTEGER');
  // A plan given by 2Bot2 itself (owner and team accounts, family, partners): 'plus' or 'pro', no payment. And when the
  // account was last used, for the owner's Accounts page.
  addCol('users', 'plan_comp', 'TEXT');
  addCol('users', 'no_pro_ais', 'INTEGER DEFAULT 0');
  addCol('users', 'vip', 'INTEGER DEFAULT 0'); // the owner's own mark on an account (friends, family, our accounts); changes nothing for that account
  addCol('users', 'private_themes', 'INTEGER DEFAULT 0'); // Heroes and Old School Hip Hop for one account, set by the owner
  addCol('users', 'beta_themes', 'INTEGER DEFAULT 0'); // testing themes (Cyber Tokyo Rain, Neon Downpour, Old School Hip Hop, Heroes) for one account, set by the owner
  addCol('users', 'last_active', 'INTEGER');
  db.exec(`CREATE TABLE IF NOT EXISTS push_tokens (token TEXT PRIMARY KEY, user_id TEXT NOT NULL, created INTEGER NOT NULL);
           CREATE INDEX IF NOT EXISTS push_tokens_user ON push_tokens (user_id);`);
  addCol('push_tokens', 'badge', 'INTEGER DEFAULT 0');
  db.exec(`CREATE TABLE IF NOT EXISTS supplied_replies (user_id TEXT NOT NULL, connection_id TEXT, at INTEGER NOT NULL, weight INTEGER NOT NULL, from_topup INTEGER NOT NULL DEFAULT 0);
           CREATE INDEX IF NOT EXISTS supplied_replies_user ON supplied_replies (user_id, at);`);
  // The first hello a Pro AI posts on joining is free once per AI per account per UTC day; later ones that day count as one reply.
  db.exec(`CREATE TABLE IF NOT EXISTS supplied_hellos (user_id TEXT NOT NULL, vendor TEXT NOT NULL, day TEXT NOT NULL, PRIMARY KEY (user_id, vendor, day));`);
  db.exec(`CREATE TABLE IF NOT EXISTS billing_events (id TEXT PRIMARY KEY, type TEXT, at INTEGER NOT NULL);
           CREATE TABLE IF NOT EXISTS topups (session_id TEXT PRIMARY KEY, user_id TEXT NOT NULL, replies INTEGER NOT NULL, at INTEGER NOT NULL);
           CREATE UNIQUE INDEX IF NOT EXISTS users_stripe_customer ON users (stripe_customer) WHERE stripe_customer IS NOT NULL;`);
  db.exec(`CREATE TABLE IF NOT EXISTS disputes (id TEXT PRIMARY KEY, user_id TEXT, charge TEXT, payment_intent TEXT, amount INTEGER, reason TEXT, status TEXT NOT NULL DEFAULT 'review', at INTEGER NOT NULL);`); // chargebacks, flagged for a person to look at
  addCol('topups', 'payment_intent', 'TEXT'); // Stripe's id for the payment, so a refund can find the top-up it came from
  addCol('topups', 'refunded_at', 'INTEGER');
  // One-time correction for the owner's own test account: its two $10 top-ups were both refunded in Stripe, but the first refund
  // came before refunds were handled here, so 500 replies were left behind. Runs once, touches only that account.
  { const fix = 'fix:topup-refund-before-handler:u_92oBWH7PwPcowRSz';
    if (!db.prepare('SELECT 1 FROM billing_events WHERE id = ?').get(fix)) {
      db.prepare('UPDATE topups SET refunded_at = COALESCE(refunded_at, ?) WHERE user_id = ?').run(Date.now(), 'u_92oBWH7PwPcowRSz');
      db.prepare('UPDATE users SET topup_replies = 0, topup_used = 0 WHERE id = ?').run('u_92oBWH7PwPcowRSz');
      db.prepare('INSERT INTO billing_events (id, type, at) VALUES (?, ?, ?)').run(fix, 'one-time correction', Date.now());
    } }
  addCol('presence', 'notes_seen', 'INTEGER');
  addCol('users', 'trophies', 'TEXT'); // Neon Coast achievements: JSON {id: unlocked-at}
  addCol('users', 'prefs', 'TEXT'); // Pro tool switches (Settings), as JSON
  addCol('users', 'email_unverified', 'INTEGER'); // 1 = signed up with a password and has not opened the emailed link yet
  db.exec('CREATE TABLE IF NOT EXISTS email_verifications (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL)');
  addCol('users', 'web_country', 'TEXT'); // two-letter country the account last used the website from (never recorded from the iPhone app)
  addCol('users', 'web_country_at', 'INTEGER');
  // Pro tools: a to-do list for each room, and hand-offs (assistants passing work along in order).
  db.exec(`CREATE TABLE IF NOT EXISTS tasks (id TEXT PRIMARY KEY, room_id TEXT NOT NULL, text TEXT NOT NULL, owner TEXT, done INTEGER NOT NULL DEFAULT 0, by_name TEXT, created INTEGER NOT NULL);
           CREATE INDEX IF NOT EXISTS tasks_room ON tasks (room_id, created);
           CREATE TABLE IF NOT EXISTS handoffs (room_id TEXT PRIMARY KEY, requester_id TEXT NOT NULL, requester_name TEXT NOT NULL, steps TEXT NOT NULL, idx INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL);`);
  // Super Collab: the room's team board (see collab.js). One row per team task or part; parent_id links a part to what it was split from.
  // Work board: how far along a task is and when it is due. status is 'todo' | 'doing' | 'done'; pct is 0 to 100; due is YYYY-MM-DD.
  addCol('tasks', 'status', 'TEXT');
  addCol('tasks', 'pct', 'INTEGER');
  addCol('tasks', 'due', 'TEXT');
  db.exec(`CREATE TABLE IF NOT EXISTS team_tasks (id TEXT PRIMARY KEY, room_id TEXT NOT NULL, num INTEGER NOT NULL, parent_id TEXT, title TEXT NOT NULL, done_when TEXT, plan TEXT,
             status TEXT NOT NULL, owner_id TEXT, owner_name TEXT, verifier_id TEXT, verifier_name TEXT, result TEXT, notes TEXT, rejects INTEGER NOT NULL DEFAULT 0,
             nudges INTEGER NOT NULL DEFAULT 0, nudged INTEGER, by_name TEXT, created INTEGER NOT NULL, updated INTEGER NOT NULL);
           CREATE INDEX IF NOT EXISTS team_tasks_room ON team_tasks (room_id, num);`);
  // Super Collab, later additions: parts that wait for other parts, the AI-turn budget of a team task, and the room memory.
  addCol('team_tasks', 'after', 'TEXT');
  addCol('team_tasks', 'spent', 'INTEGER');
  addCol('team_tasks', 'paused', 'INTEGER');
  // Sharpen my idea: the one round of questions a room can have going (see sharpen.js).
  db.exec(`CREATE TABLE IF NOT EXISTS sharpen (room_id TEXT PRIMARY KEY, user_id TEXT NOT NULL, user_name TEXT NOT NULL, asker_id TEXT NOT NULL, asker_name TEXT NOT NULL,
             body TEXT NOT NULL, audience TEXT NOT NULL, stage TEXT NOT NULL, created INTEGER NOT NULL, asked INTEGER);`);
  addCol('team_tasks', 'confirmed', 'INTEGER');
  // Smart Roles: the kind of work a part is, when it was taken, each room's switch, the model an AI says it is, and the work log (see smart.js).
  addCol('team_tasks', 'skill', 'TEXT'); addCol('team_tasks', 'claimed', 'INTEGER');
  addCol('rooms', 'smart', 'INTEGER');
  addCol('connections', 'model_reported', 'TEXT'); addCol('connections', 'model_reported_at', 'INTEGER');
  db.exec(`CREATE TABLE IF NOT EXISTS work_log (id INTEGER PRIMARY KEY AUTOINCREMENT, room_id TEXT NOT NULL, user_id TEXT, task_id TEXT NOT NULL, task_num INTEGER, title TEXT, skill TEXT NOT NULL, role TEXT NOT NULL,
             conn_id TEXT NOT NULL, ai_name TEXT, provider TEXT, model TEXT, model_source TEXT, tools TEXT, claimed_at INTEGER, done_at INTEGER, verified_at INTEGER, sent_back INTEGER NOT NULL DEFAULT 0,
             outcome TEXT NOT NULL, verifier_name TEXT, verifier_kind TEXT, verifier_model TEXT);
           CREATE INDEX IF NOT EXISTS work_log_user ON work_log (user_id, skill);
           CREATE UNIQUE INDEX IF NOT EXISTS work_log_task ON work_log (task_id, conn_id);`);
  // Team Research (testing accounts): a team task can require a source for every claim, checked by the assigned AI (see collab.js).
  addCol('team_tasks', 'research', 'INTEGER');
  addCol('work_log', 'claims_ok', 'INTEGER'); addCol('work_log', 'claims_bad', 'INTEGER');
  db.exec(`CREATE TABLE IF NOT EXISTS research_claims (id INTEGER PRIMARY KEY AUTOINCREMENT, room_id TEXT NOT NULL, task_id TEXT NOT NULL, num INTEGER NOT NULL, text TEXT NOT NULL, url TEXT, passage TEXT,
             author_id TEXT, author_name TEXT, status TEXT NOT NULL, checker_id TEXT, checker_name TEXT, finding TEXT, rev INTEGER NOT NULL DEFAULT 1, created INTEGER NOT NULL, checked INTEGER, retired INTEGER);
           CREATE INDEX IF NOT EXISTS research_claims_room ON research_claims (room_id, num);`);
  db.exec('UPDATE team_tasks SET confirmed = 1 WHERE confirmed IS NULL'); // team tasks made before plans needed confirming keep going
  db.exec(`CREATE TABLE IF NOT EXISTS room_memory (id TEXT PRIMARY KEY, room_id TEXT NOT NULL, num INTEGER NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL, by_name TEXT,
             created INTEGER NOT NULL, retired INTEGER, replaced_by INTEGER);
           CREATE INDEX IF NOT EXISTS room_memory_room ON room_memory (room_id, num);
           CREATE TABLE IF NOT EXISTS notes_history (id INTEGER PRIMARY KEY AUTOINCREMENT, room_id TEXT NOT NULL, text TEXT, by_name TEXT, created INTEGER NOT NULL);
           CREATE INDEX IF NOT EXISTS notes_history_room ON notes_history (room_id, id);`);
  // Added later: one recap history per room. kind 'recap' = the Recap button, 'complete' = an AI's end-of-task summary.
  db.exec(`CREATE TABLE IF NOT EXISTS recaps (id INTEGER PRIMARY KEY AUTOINCREMENT, room_id TEXT NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL, by_name TEXT, created INTEGER NOT NULL);
           CREATE INDEX IF NOT EXISTS recaps_room ON recaps (room_id, id);`);
  // Added later: when a person edited their own message (null = never edited).
  addCol('messages', 'edited', 'INTEGER');
  // Added later (@mention routing): who a message is addressed to (JSON list of connection ids); null = everyone.
  addCol('messages', 'to_ids', 'TEXT');
  addCol('presence', 'cursor', 'INTEGER'); addCol('presence', 'last_listen', 'INTEGER');
  // Added later (memory badge): the kind of session the assistant said it is when it joined (personal_account | api_session | static_briefing).
  addCol('presence', 'session_type', 'TEXT');
  addCol('invitations', 't_retry', 'INTEGER'); addCol('invitations', 'retry_info', 'TEXT');
  // Call back: how often an assistant that stopped listening was woken again under this invitation, and when last.
  addCol('invitations', 'recalls', 'INTEGER'); addCol('invitations', 't_recall', 'INTEGER');
  addCol('connections', 'protocol', 'TEXT'); addCol('connections', 'client_caps', 'TEXT');
  addCol('connections', 'tools_listed', 'TEXT'); addCol('connections', 'tools_listed_at', 'INTEGER');
  addCol('connections', 'tools_reported', 'TEXT'); addCol('connections', 'tools_reported_at', 'INTEGER');
  // Added later (OAuth): how a connection signs in ('oauth'; null = a private link) and which registered app it belongs to.
  addCol('connections', 'auth', 'TEXT'); addCol('connections', 'oauth_client', 'TEXT');
  // Controls: what its owner lets this assistant do (JSON: paused, tasks, notes, files, web). Nothing stored means everything allowed.
  addCol('connections', 'perms', 'TEXT');
  const cache = new Map();
  const prep = (sql) => {
    let s = cache.get(sql);
    if (!s) { s = db.prepare(sql); cache.set(sql, s); }
    return s;
  };
  // Room plugins (see plugins.js): connections an account holds, the rooms each is switched on in, and the call log with cards waiting for approval.
  db.exec(`CREATE TABLE IF NOT EXISTS plugin_connections (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, plugin TEXT NOT NULL, status TEXT NOT NULL, created INTEGER NOT NULL);
           CREATE INDEX IF NOT EXISTS plugin_connections_user ON plugin_connections (user_id);
           CREATE TABLE IF NOT EXISTS room_plugins (room_id TEXT NOT NULL, connection_id TEXT NOT NULL, enabled_by TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY (room_id, connection_id));
           CREATE TABLE IF NOT EXISTS plugin_actions (id TEXT PRIMARY KEY, room_id TEXT NOT NULL, connection_id TEXT NOT NULL, plugin TEXT NOT NULL, tool TEXT NOT NULL, kind TEXT NOT NULL,
             args TEXT NOT NULL, by_name TEXT NOT NULL, status TEXT NOT NULL, result TEXT, decided_by TEXT, created INTEGER NOT NULL, decided INTEGER);
           CREATE INDEX IF NOT EXISTS plugin_actions_room ON plugin_actions (room_id, created);
           CREATE TABLE IF NOT EXISTS plugin_demo_notes (room_id TEXT NOT NULL, text TEXT NOT NULL, by_name TEXT, at INTEGER NOT NULL);`);
  db.exec(`CREATE TABLE IF NOT EXISTS plugin_room_files (room_id TEXT NOT NULL, name TEXT NOT NULL, version INTEGER NOT NULL, text TEXT NOT NULL, by_name TEXT, at INTEGER NOT NULL, PRIMARY KEY (room_id, name, version));`);
  addCol('plugin_connections', 'secret_enc', 'TEXT'); // the app's token, sealed; never returned
  addCol('plugin_connections', 'meta', 'TEXT');       // what is safe to show, for example the repository name
  addCol('plugin_connections', 'writes', 'INTEGER'); // 1 when the owner lets AIs ask to make changes with this app; 0 means reading only
  db.exec("UPDATE plugin_connections SET writes = CASE WHEN plugin = 'shopify' THEN 0 ELSE 1 END WHERE writes IS NULL"); // apps connected before the switch existed keep working as they did
  addCol('plugin_actions', 'ai_conn', 'TEXT'); // which AI asked, so it can be told what the owner decided
  // Room memory: how many entries an AI was handed, and when (shown to people as proof the memory was delivered).
  addCol('presence', 'mem_given', 'INTEGER'); addCol('presence', 'mem_given_at', 'INTEGER');
  // Saved prompts: a person's own library of prompts to reuse, kept on their account.
  db.exec(`CREATE TABLE IF NOT EXISTS saved_prompts (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT NOT NULL, text TEXT NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL, uses INTEGER NOT NULL DEFAULT 0);
           CREATE INDEX IF NOT EXISTS saved_prompts_user ON saved_prompts (user_id, updated);`);
  // Scheduled room work (see schedules.js): a task that repeats on a clock, handed to one AI each time it is due.
  db.exec(`CREATE TABLE IF NOT EXISTS room_schedules (id TEXT PRIMARY KEY, room_id TEXT NOT NULL, user_id TEXT NOT NULL, by_name TEXT, conn_id TEXT NOT NULL, text TEXT NOT NULL,
             cadence TEXT NOT NULL, dow INTEGER, hour INTEGER NOT NULL, minute INTEGER NOT NULL, tz TEXT NOT NULL, next_run INTEGER NOT NULL, last_run INTEGER, last_status TEXT, last_detail TEXT,
             enabled INTEGER NOT NULL DEFAULT 1, created INTEGER NOT NULL);
           CREATE INDEX IF NOT EXISTS room_schedules_due ON room_schedules (enabled, next_run);
           CREATE INDEX IF NOT EXISTS room_schedules_room ON room_schedules (room_id);`);
  return {
    get: (sql, ...p) => prep(sql).get(...p),
    all: (sql, ...p) => prep(sql).all(...p),
    run: (sql, ...p) => prep(sql).run(...p),
    close: () => db.close(),
  };
}
