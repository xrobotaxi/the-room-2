// Room plugins: apps an account connects once, and each room can switch on or off.
// Being tried on the owner's accounts first (see pluginsOn in core.js); nothing here runs for anyone else.
//
// The rules live here, on the server:
//   - a plugin only works in a room when the room's owner has switched it on for that room (off by default);
//   - a read tool runs at once; a write tool never does: it waits as an action card until the owner approves it;
//   - what the owner approves is exactly what runs (the arguments are stored when the card is made);
//   - every call is written to a visible log; no token or secret is ever returned, logged or shown to an AI.
// The first plugin is a harmless demo that only reads and adds notes inside 2Bot2, so the whole path can be tried
// before any real app (Slack, Gmail) is connected.

import { moreApps } from './plugin-apps.js';
import { makeFile, MakeError } from './makefile.js';

export class PluginError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
const fail = (status, code, message) => { throw new PluginError(status, code, message); };

const PENDING_MS = 24 * 3600_000; // an action card nobody answered in a day expires
const KEEP_LOG = 40;              // cards and calls shown per room
const one = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

// Every plugin: an id, a name, and tools. A tool has a name, a short description, a JSON Schema for its inputs,
// a kind ('read' or 'write') and a run function. Write the tool once; the AIs' formats are made from this later.
const PLUGINS = {
  demo: {
    id: 'demo', name: 'Demo notes', blurb: 'A practice plugin. It keeps a few notes inside 2Bot2 and never reaches another app.',
    tools: [
      { name: 'list_notes', kind: 'read', description: 'List the demo notes saved in this room.',
        schema: { type: 'object', properties: {}, additionalProperties: false },
        run: (env) => ({ notes: env.db.all('SELECT text, by_name, at FROM plugin_demo_notes WHERE room_id = ? ORDER BY at DESC LIMIT 20', env.roomId) }),
        show: (r) => (r.notes.length ? r.notes.map((n) => `"${n.text}"`).join(' · ') : 'No notes yet') },
      { name: 'add_note', kind: 'write', description: 'Save one demo note in this room.',
        schema: { type: 'object', properties: { text: { type: 'string', maxLength: 300 } }, required: ['text'], additionalProperties: false },
        check: (args) => { const text = one(args?.text, 300); if (!text) fail(400, 'bad_args', 'Give the note some text.'); return { text }; },
        run: (env, args) => { env.db.run('INSERT INTO plugin_demo_notes (room_id, text, by_name, at) VALUES (?, ?, ?, ?)', env.roomId, args.text, env.byName, env.now()); return { saved: true }; },
        show: () => 'Note saved' },
    ],
  },
};


// GitHub: one repository, chosen when the app is connected. The token is a fine-grained one the owner makes for that
// repository alone, so the AIs can never reach any other repository, whatever they ask for.
const GH = 'https://api.github.com';
const REPO_RE = /^[A-Za-z0-9_.-]{1,39}\/[A-Za-z0-9_.-]{1,100}$/;
const GH_TOKEN_RE = /^(github_pat_[A-Za-z0-9_]{20,255}|ghp_[A-Za-z0-9]{20,255})$/;
const many = (s, max) => String(s ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);
const num = (v) => { const n = Number(v); if (!Number.isInteger(n) || n < 1 || n > 1e7) fail(400, 'bad_args', 'Give the issue number.'); return n; };
async function gh(env, method, path, body, accept) {
  let res;
  try {
    res = await env.fetch(GH + path, { method, timeoutMs: 15_000, body: body ? JSON.stringify(body) : '',
      headers: { authorization: 'Bearer ' + env.secret.token, accept: accept || (path.includes('/contents/') ? 'application/vnd.github.raw' : 'application/vnd.github+json'),
        'user-agent': '2Bot2', 'x-github-api-version': '2022-11-28', ...(body ? { 'content-type': 'application/json' } : {}) } });
  } catch { fail(502, 'app_down', 'GitHub could not be reached. Try again in a moment.'); }
  if (res.status === 401) fail(502, 'app_auth', 'GitHub did not accept the saved token. The owner needs to connect GitHub again.');
  if (res.status === 403 || res.status === 404) fail(404, 'app_missing', 'GitHub says that was not found, or the token is not allowed to do it.');
  if (res.status === 422) fail(409, 'app_refused', 'GitHub would not do that. It usually means it already exists, or there is nothing new on that branch.');
  if (res.status < 200 || res.status > 299) fail(502, 'app_error', `GitHub answered with an error (${res.status}).`);
  return res.text;
}
const ghJson = async (env, method, path, body, accept) => { try { return JSON.parse(await gh(env, method, path, body, accept)); } catch (e) { if (e instanceof PluginError) throw e; fail(502, 'app_big', 'GitHub sent back more than can be read at once.'); } };
// Writing code: an AI never writes to the repository's main branch. It saves files on a branch of its own and opens a pull
// request; merging stays with the owner, on GitHub. Each step waits for the owner's OK like any other change.
const ghPath = (v) => { const path = String(v ?? '').trim().replace(/^\/+/, ''); if (!path || path.length > 300 || path.split('/').some((x) => x === '..' || x === '.' || !x) || /[^\w .\-/()+@]/.test(path)) fail(400, 'bad_args', 'Give the path of a file in the repository.'); return path; };
const ghEnc = (path) => path.split('/').map(encodeURIComponent).join('/');
const ghBranch = (v) => { const b = String(v ?? '').trim(); if (!/^[A-Za-z0-9][A-Za-z0-9._/-]{0,79}$/.test(b) || b.includes('..') || b.includes('//') || /[/.]$/.test(b) || b.endsWith('.lock')) fail(400, 'bad_args', 'Give the branch a simple name, for example ai/home-page.'); return b; };
const ghMain = async (env) => env.meta.main || (env.meta.main = (await ghJson(env, 'GET', `/repos/${env.meta.repo}`)).default_branch || 'main');
const ghTip = async (env, branch) => { try { return (await ghJson(env, 'GET', `/repos/${env.meta.repo}/git/ref/heads/${ghEnc(branch)}`)).object?.sha || null; } catch (e) { if (e instanceof PluginError && e.code === 'app_missing') return null; throw e; } };
const prOut = (p) => ({ number: p.number, title: one(p.title, 200), state: p.merged_at ? 'merged' : p.state, branch: p.head?.ref, by: p.user?.login, updated: p.updated_at, link: p.html_url });
const issueOut = (i) => ({ number: i.number, title: one(i.title, 200), state: i.state, by: i.user?.login, comments: i.comments, updated: i.updated_at });
const GITHUB = {
  id: 'github', name: 'GitHub', blurb: 'One GitHub repository. AIs can read its issues, files and pull requests. Creating an issue or a comment, saving a file on a branch, and opening a pull request each wait for your OK. Merging stays with you.',
  steps: ['On GitHub, click your picture at the top right, then Settings, then Developer settings, then Personal access tokens, then Fine-grained tokens.', 'Click Generate new token. Name it 2Bot2. Under Repository access choose Only select repositories and pick the one repository.',
    'Under Repository permissions set Contents, Issues and Pull requests to Read and write. Leave everything else on No access.', 'Click Generate token and copy it (it starts with github_pat_). GitHub shows it once.', 'Paste it below with the repository name.',
    'Already connected with an older token? Open that token on GitHub, click Edit, and set Contents and Pull requests to Read and write. You do not need to connect again.'],
  needs: [{ key: 'repo', label: 'Repository, as owner/name', example: 'xrobotaxi/2bot2-workspace' }, { key: 'token', label: 'Fine-grained token for that repository only', secret: true }],
  // Checks what the owner typed, and proves the token works on that repository before anything is saved.
  async connect(input, fetch) {
    const repo = one(input?.repo, 150), token = String(input?.token ?? '').trim();
    if (!REPO_RE.test(repo)) fail(400, 'bad_repo', 'Write the repository as owner/name, for example xrobotaxi/2bot2-workspace.');
    if (!GH_TOKEN_RE.test(token)) fail(400, 'bad_token', 'That does not look like a GitHub token. It starts with github_pat_.');
    const r = await ghJson({ fetch, secret: { token } }, 'GET', `/repos/${repo}`);
    return { secret: { token }, meta: { repo: r.full_name || repo, private: Boolean(r.private), main: r.default_branch || 'main' } };
  },
  tools: [
    { name: 'list_issues', kind: 'read', description: 'List the open issues in the repository (or closed, or all).',
      schema: { type: 'object', properties: { state: { type: 'string', enum: ['open', 'closed', 'all'] } }, additionalProperties: false },
      check: (a) => ({ state: ['open', 'closed', 'all'].includes(a?.state) ? a.state : 'open' }),
      run: async (env, a) => ({ repo: env.meta.repo, issues: (await ghJson(env, 'GET', `/repos/${env.meta.repo}/issues?state=${a.state}&per_page=15`)).filter((i) => !i.pull_request).map(issueOut) }),
      show: (r) => (r.issues.length ? r.issues.map((i) => `#${i.number} ${i.title}`).join(' · ') : 'No issues') },
    { name: 'read_issue', kind: 'read', description: 'Read one issue and its latest comments.',
      schema: { type: 'object', properties: { number: { type: 'integer' } }, required: ['number'], additionalProperties: false },
      check: (a) => ({ number: num(a?.number) }),
      run: async (env, a) => {
        const i = await ghJson(env, 'GET', `/repos/${env.meta.repo}/issues/${a.number}`);
        const c = i.comments ? await ghJson(env, 'GET', `/repos/${env.meta.repo}/issues/${a.number}/comments?per_page=10`) : [];
        return { ...issueOut(i), body: many(i.body, 4000), latest_comments: c.map((x) => ({ by: x.user?.login, at: x.created_at, body: many(x.body, 1500) })) };
      },
      show: (r) => `#${r.number} ${r.title}` },
    { name: 'read_file', kind: 'read', description: 'Read a text file from the repository, for example README.md. Give branch to read it from a branch instead of the main one.',
      schema: { type: 'object', properties: { path: { type: 'string' }, branch: { type: 'string' } }, required: ['path'], additionalProperties: false },
      check: (a) => ({ path: ghPath(a?.path), ...(a?.branch ? { branch: ghBranch(a.branch) } : {}) }),
      run: async (env, a) => ({ repo: env.meta.repo, path: a.path, ...(a.branch ? { branch: a.branch } : {}), text: (await gh(env, 'GET', `/repos/${env.meta.repo}/contents/${ghEnc(a.path)}${a.branch ? '?ref=' + encodeURIComponent(a.branch) : ''}`)).slice(0, 12_000) }),
      show: (r) => `${r.path} (${r.text.length} characters)` },
    { name: 'list_files', kind: 'read', description: 'List the files and folders in one folder of the repository. Leave folder out for the top level. Give branch to look at a branch.',
      schema: { type: 'object', properties: { folder: { type: 'string' }, branch: { type: 'string' } }, additionalProperties: false },
      check: (a) => ({ folder: a?.folder && String(a.folder).replace(/^\/+|\/+$/g, '') ? ghPath(String(a.folder).replace(/\/+$/, '')) : '', ...(a?.branch ? { branch: ghBranch(a.branch) } : {}) }),
      run: async (env, a) => { const r = await ghJson(env, 'GET', `/repos/${env.meta.repo}/contents${a.folder ? '/' + ghEnc(a.folder) : ''}${a.branch ? '?ref=' + encodeURIComponent(a.branch) : ''}`, null, 'application/vnd.github+json');
        if (!Array.isArray(r)) fail(400, 'bad_args', 'That is a file, not a folder. Use read_file.');
        return { folder: a.folder || '/', entries: r.slice(0, 80).map((e) => ({ name: one(e.name, 120), kind: e.type === 'dir' ? 'folder' : 'file', size: e.size || 0 })) }; },
      show: (r) => (r.entries.length ? r.entries.slice(0, 12).map((e) => e.name + (e.kind === 'folder' ? '/' : '')).join(' · ') : 'Empty folder') },
    { name: 'list_pull_requests', kind: 'read', description: 'List the pull requests in the repository: open ones, or closed, or all.',
      schema: { type: 'object', properties: { state: { type: 'string', enum: ['open', 'closed', 'all'] } }, additionalProperties: false },
      check: (a) => ({ state: ['open', 'closed', 'all'].includes(a?.state) ? a.state : 'open' }),
      run: async (env, a) => ({ repo: env.meta.repo, pull_requests: (await ghJson(env, 'GET', `/repos/${env.meta.repo}/pulls?state=${a.state}&per_page=15`)).map(prOut) }),
      show: (r) => (r.pull_requests.length ? r.pull_requests.map((p) => `#${p.number} ${p.title}`).join(' · ') : 'No pull requests') },
    { name: 'read_pull_request', kind: 'read', description: 'Read one pull request: what it says and which files it changes, with the changed lines.',
      schema: { type: 'object', properties: { number: { type: 'integer' } }, required: ['number'], additionalProperties: false },
      check: (a) => ({ number: num(a?.number) }),
      run: async (env, a) => { const p = await ghJson(env, 'GET', `/repos/${env.meta.repo}/pulls/${a.number}`);
        let files = null; try { files = (await ghJson(env, 'GET', `/repos/${env.meta.repo}/pulls/${a.number}/files?per_page=20`)).map((f) => ({ path: f.filename, change: f.status, added: f.additions, removed: f.deletions, lines: many(f.patch, 2500) })); } catch (e) { if (!(e instanceof PluginError) || e.code !== 'app_big') throw e; }
        return { ...prOut(p), body: many(p.body, 3000), can_merge: p.mergeable, files: files || 'The changes are too large to show here. Read the files on the branch instead.' }; },
      show: (r) => `#${r.number} ${r.title}` },
    { name: 'create_issue', kind: 'write', description: 'Create a new issue in the repository.',
      schema: { type: 'object', properties: { title: { type: 'string', maxLength: 200 }, body: { type: 'string', maxLength: 4000 } }, required: ['title'], additionalProperties: false },
      check: (a) => { const title = one(a?.title, 200); if (!title) fail(400, 'bad_args', 'Give the issue a title.'); return { title, body: many(a?.body, 4000) }; },
      run: async (env, a) => { const i = await ghJson(env, 'POST', `/repos/${env.meta.repo}/issues`, { title: a.title, body: a.body + `\n\n(Created by ${env.byName} in 2Bot2, approved by the repository's owner.)` }); return { created: true, number: i.number, link: i.html_url }; },
      show: (r) => `Created issue #${r.number}` },
    { name: 'add_comment', kind: 'write', description: 'Add a comment to an issue.',
      schema: { type: 'object', properties: { number: { type: 'integer' }, body: { type: 'string', maxLength: 4000 } }, required: ['number', 'body'], additionalProperties: false },
      check: (a) => { const body = many(a?.body, 4000); if (!body) fail(400, 'bad_args', 'Write the comment.'); return { number: num(a?.number), body }; },
      run: async (env, a) => { const c = await ghJson(env, 'POST', `/repos/${env.meta.repo}/issues/${a.number}/comments`, { body: a.body + `\n\n(Posted by ${env.byName} in 2Bot2, approved by the repository's owner.)` }); return { posted: true, link: c.html_url }; },
      show: (r) => 'Comment posted' },
    { name: 'save_file', kind: 'write', description: 'Save one text file on a branch (never the main branch). The branch is made from the main branch if it does not exist yet. Then use open_pull_request.',
      schema: { type: 'object', properties: { branch: { type: 'string' }, path: { type: 'string' }, text: { type: 'string', maxLength: 60000 }, message: { type: 'string', maxLength: 200 } }, required: ['branch', 'path', 'text'], additionalProperties: false },
      check: (a) => { const path = ghPath(a?.path); if (/^\.github(\/|$)/i.test(path)) fail(400, 'bad_args', 'Files under .github cannot be changed from here.');
        const text = String(a?.text ?? '').replace(/\r\n/g, '\n').slice(0, 60_000); if (!text.trim()) fail(400, 'bad_args', 'Give the file some text.');
        return { branch: ghBranch(a?.branch), path, text, message: one(a?.message, 200) || `Update ${path}` }; },
      run: async (env, a) => {
        const repo = env.meta.repo, main = await ghMain(env);
        if (a.branch === main) fail(400, 'bad_args', `Files cannot be saved straight to ${main}. Use a branch of your own, for example ai/${a.path.split('/').pop().replace(/\.[^.]*$/, '') || 'change'}.`);
        let tip = await ghTip(env, a.branch), made = false;
        if (!tip) { const from = await ghTip(env, main); if (!from) fail(404, 'app_missing', 'GitHub did not find the main branch. An empty repository needs a first file added on GitHub.');
          await ghJson(env, 'POST', `/repos/${repo}/git/refs`, { ref: 'refs/heads/' + a.branch, sha: from }); tip = from; made = true; }
        const base = (await ghJson(env, 'GET', `/repos/${repo}/git/commits/${tip}`)).tree?.sha;
        const tree = await ghJson(env, 'POST', `/repos/${repo}/git/trees`, { base_tree: base, tree: [{ path: a.path, mode: '100644', type: 'blob', content: a.text }] });
        const commit = await ghJson(env, 'POST', `/repos/${repo}/git/commits`, { message: `${a.message}\n\nSaved by ${env.byName} in 2Bot2, approved by the repository's owner.`, tree: tree.sha, parents: [tip] });
        await ghJson(env, 'PATCH', `/repos/${repo}/git/refs/heads/${ghEnc(a.branch)}`, { sha: commit.sha });
        return { saved: true, branch: a.branch, path: a.path, new_branch: made };
      },
      show: (r) => `Saved ${r.path} on ${r.branch}` },
    { name: 'open_pull_request', kind: 'write', description: 'Open a pull request from a branch into the main branch, so the owner can review and merge it on GitHub.',
      schema: { type: 'object', properties: { branch: { type: 'string' }, title: { type: 'string', maxLength: 200 }, body: { type: 'string', maxLength: 4000 } }, required: ['branch', 'title'], additionalProperties: false },
      check: (a) => { const title = one(a?.title, 200); if (!title) fail(400, 'bad_args', 'Give the pull request a title.'); return { branch: ghBranch(a?.branch), title, body: many(a?.body, 4000) }; },
      run: async (env, a) => { const main = await ghMain(env); if (a.branch === main) fail(400, 'bad_args', 'Give the branch the files were saved on.');
        const p = await ghJson(env, 'POST', `/repos/${env.meta.repo}/pulls`, { title: a.title, head: a.branch, base: main, body: a.body + `\n\n(Opened by ${env.byName} in 2Bot2, approved by the repository's owner.)` }); return { opened: true, number: p.number, link: p.html_url }; },
      show: (r) => `Opened pull request #${r.number}` },
  ],
};

// ---- Shared helpers for apps reached over HTTPS ----
async function callApp(env, app, url, { method = 'GET', headers = {}, body, raw = false, maxBytes } = {}) {
  let res;
  try { res = await env.fetch(url, { method, timeoutMs: 20_000, ...(maxBytes ? { maxBytes } : {}), body: body == null ? '' : typeof body === 'string' ? body : JSON.stringify(body), headers: { 'user-agent': '2Bot2', ...(body != null && typeof body !== 'string' ? { 'content-type': 'application/json' } : {}), ...headers } }); }
  catch { fail(502, 'app_down', `${app} could not be reached. Try again in a moment.`); }
  if (res.status === 401) fail(502, 'app_auth', `${app} did not accept the saved sign-in. The owner needs to connect ${app} again.`);
  if (res.status === 403 || res.status === 404) fail(404, 'app_missing', `${app} says that was not found, or this connection is not allowed to do it.`);
  if (res.status === 402) fail(402, 'app_unpaid', app === 'Shopify' ? 'The Shopify store\'s plan is not active (for example, a trial that ended), so Shopify will not answer. The store\'s owner needs to pick a plan in Shopify.' : `${app} says payment is needed: the plan is not active or the balance is empty. The owner needs to sort that out in ${app}.`);
  if (res.status === 429) fail(429, 'app_busy', `${app} says too many requests. Try again in a minute.`);
  if (res.status < 200 || res.status > 299) fail(502, 'app_error', `${app} answered with an error (${res.status}).`);
  if (raw) return res.text;
  try { return res.text ? JSON.parse(res.text) : {}; } catch { fail(502, 'app_big', `${app} sent back more than can be read at once.`); }
}
const text = (v, max) => String(v ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);
const idOf = (v, what) => { const s = String(v ?? '').trim(); if (!/^[A-Za-z0-9_-]{5,200}$/.test(s)) fail(400, 'bad_args', `Give the ${what} id.`); return s; };

// ---- Google (Gmail, Drive, Calendar): the owner signs in with Google; each app asks only for its own access ----
const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';
async function googleToken(env) {
  const s = env.secret || {};
  if (s.access && s.exp && s.exp > env.now() + 60_000) return s.access;
  if (!s.refresh) fail(502, 'app_auth', 'The Google sign-in has run out. The owner needs to connect it again.');
  let res;
  try { res = await env.fetch(GOOGLE_TOKEN, { method: 'POST', timeoutMs: 15_000, headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.google.id, client_secret: env.google.secret, grant_type: 'refresh_token', refresh_token: s.refresh }).toString() }); }
  catch { fail(502, 'app_down', 'Google could not be reached. Try again in a moment.'); }
  let j = {}; try { j = JSON.parse(res.text); } catch { /* handled below */ }
  if (res.status !== 200 || !j.access_token) fail(502, 'app_auth', 'The Google sign-in has run out. The owner needs to connect it again.');
  const next = { ...s, access: j.access_token, exp: env.now() + (Number(j.expires_in) || 3000) * 1000 };
  env.saveSecret(next); env.secret = next;
  return next.access;
}
const g = async (env, url, opts = {}) => callApp(env, 'Google', url, { ...opts, headers: { authorization: 'Bearer ' + await googleToken(env), ...(opts.headers || {}) } });
// Which Google account a connection is signed in to, so the owner can tell one mailbox from another. Each app asks with the access it already has.
async function googleLabel(env, plugin) {
  try {
    if (plugin === 'gmail') return one((await g(env, 'https://gmail.googleapis.com/gmail/v1/users/me/profile')).emailAddress, 120);
    if (plugin === 'drive') return one((await g(env, 'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)')).user?.emailAddress, 120);
    if (plugin === 'calendar') { const s = one((await g(env, 'https://www.googleapis.com/calendar/v3/calendars/primary/events?maxResults=1')).summary, 120); return /@/.test(s) ? s : ''; }
  } catch { /* the label is a nicety */ }
  return '';
}
const hdr = (m, name) => (m.payload?.headers || []).find((x) => x.name?.toLowerCase() === name)?.value || '';
const b64 = (s) => { try { return Buffer.from(String(s || ''), 'base64url').toString('utf8'); } catch { return ''; } };
function mailText(part) { // the plain-text part of a message, wherever it sits
  if (!part) return '';
  if (part.mimeType === 'text/plain' && part.body?.data) return b64(part.body.data);
  for (const p of part.parts || []) { const t = mailText(p); if (t) return t; }
  return '';
}
const EMAIL_RE = /^[^\s@<>,;"]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}$/;
const GMAIL = {
  id: 'gmail', name: 'Gmail', blurb: 'Search and read your mail. Sending an email waits for your OK.', oauth: 'google',
  scopes: ['https://www.googleapis.com/auth/gmail.readonly', 'https://www.googleapis.com/auth/gmail.send'],
  tools: [
    { name: 'search_mail', kind: 'read', description: 'Search the mailbox, Gmail search words allowed (from:, subject:, newer_than:7d). Gives sender, subject, date and a short preview.',
      schema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'], additionalProperties: false },
      check: (a) => { const query = one(a?.query, 200); if (!query) fail(400, 'bad_args', 'Say what to search for.'); return { query }; },
      run: async (env, a) => {
        const list = await g(env, `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=6&q=${encodeURIComponent(a.query)}`);
        const out = [];
        for (const m of (list.messages || []).slice(0, 6)) {
          const d = await g(env, `https://gmail.googleapis.com/gmail/v1/users/me/messages/${m.id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`);
          out.push({ id: m.id, from: one(hdr(d, 'from'), 120), subject: one(hdr(d, 'subject'), 200), date: one(hdr(d, 'date'), 60), preview: one(d.snippet, 200) });
        }
        return { messages: out };
      },
      show: (r) => (r.messages.length ? r.messages.map((m) => `${m.from}: ${m.subject}`).join(' · ') : 'No mail found') },
    { name: 'read_mail', kind: 'read', description: 'Read one email by its id (from search_mail).',
      schema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false },
      check: (a) => ({ id: idOf(a?.id, 'message') }),
      run: async (env, a) => { const d = await g(env, `https://gmail.googleapis.com/gmail/v1/users/me/messages/${a.id}?format=full`);
        return { from: one(hdr(d, 'from'), 120), to: one(hdr(d, 'to'), 200), subject: one(hdr(d, 'subject'), 200), date: one(hdr(d, 'date'), 60), body: text(mailText(d.payload) || d.snippet, 6000) }; },
      show: (r) => `${r.from}: ${r.subject}` },
    { name: 'send_mail', kind: 'write', description: 'Send an email from the owner\'s address to one person.',
      schema: { type: 'object', properties: { to: { type: 'string' }, subject: { type: 'string', maxLength: 200 }, body: { type: 'string', maxLength: 5000 } }, required: ['to', 'subject', 'body'], additionalProperties: false },
      check: (a) => { const to = String(a?.to ?? '').trim(); if (!EMAIL_RE.test(to)) fail(400, 'bad_args', 'Give one email address to send to.'); const subject = one(a?.subject, 200), body = text(a?.body, 5000); if (!subject || !body) fail(400, 'bad_args', 'Give the subject and the message.'); return { to, subject, body }; },
      run: async (env, a) => { const raw = Buffer.from(`To: ${a.to}\r\nSubject: =?UTF-8?B?${Buffer.from(a.subject, 'utf8').toString('base64')}?=\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${Buffer.from(a.body, 'utf8').toString('base64')}`, 'utf8').toString('base64url');
        const r = await g(env, 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send', { method: 'POST', body: { raw } }); return { sent: true, id: r.id, to: a.to }; },
      show: (r) => `Sent to ${r.to}` },
  ],
};
const DRIVE = {
  id: 'drive', name: 'Google Drive', blurb: 'Search your Drive and read documents. Read only.', oauth: 'google',
  scopes: ['https://www.googleapis.com/auth/drive.readonly'],
  tools: [
    { name: 'search_files', kind: 'read', description: 'Search Drive for files whose name or text matches.',
      schema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'], additionalProperties: false },
      check: (a) => { const query = one(a?.query, 120).replace(/['\\]/g, ' '); if (!query.trim()) fail(400, 'bad_args', 'Say what to search for.'); return { query }; },
      run: async (env, a) => { const r = await g(env, `https://www.googleapis.com/drive/v3/files?pageSize=10&fields=${encodeURIComponent('files(id,name,mimeType,modifiedTime)')}&q=${encodeURIComponent(`fullText contains '${a.query}' and trashed = false`)}`);
        return { files: (r.files || []).map((f) => ({ id: f.id, name: one(f.name, 200), type: f.mimeType, modified: f.modifiedTime })) }; },
      show: (r) => (r.files.length ? r.files.map((f) => f.name).join(' · ') : 'No files found') },
    { name: 'read_file', kind: 'read', description: 'Read the text of a Google Doc, Sheet, Slides or plain text file by its id (from search_files).',
      schema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false },
      check: (a) => ({ id: idOf(a?.id, 'file') }),
      run: async (env, a) => { const f = await g(env, `https://www.googleapis.com/drive/v3/files/${a.id}?fields=${encodeURIComponent('id,name,mimeType')}`);
        const as = { 'application/vnd.google-apps.document': 'text/plain', 'application/vnd.google-apps.spreadsheet': 'text/csv', 'application/vnd.google-apps.presentation': 'text/plain' }[f.mimeType];
        if (!as && !/^text\/|json$/.test(f.mimeType || '')) fail(400, 'not_text', 'That file is not a document that can be read as text.');
        const body = await g(env, as ? `https://www.googleapis.com/drive/v3/files/${a.id}/export?mimeType=${encodeURIComponent(as)}` : `https://www.googleapis.com/drive/v3/files/${a.id}?alt=media`, { raw: true });
        return { name: one(f.name, 200), text: String(body).slice(0, 12_000) }; },
      show: (r) => `${r.name} (${r.text.length} characters)` },
  ],
};
const when = (v) => { const t = Date.parse(String(v ?? '')); if (!Number.isFinite(t)) fail(400, 'bad_args', 'Give start and end as a date and time, for example 2026-12-09T15:00:00-05:00.'); return new Date(t).toISOString(); };
const CALENDAR = {
  id: 'calendar', name: 'Google Calendar', blurb: 'See what is on your calendar. Adding an event waits for your OK.', oauth: 'google',
  scopes: ['https://www.googleapis.com/auth/calendar.events'],
  tools: [
    { name: 'list_events', kind: 'read', description: 'List the events on the main calendar for the coming days (default 7, at most 30).',
      schema: { type: 'object', properties: { days: { type: 'integer' } }, additionalProperties: false },
      check: (a) => ({ days: Math.min(30, Math.max(1, Number.isInteger(a?.days) ? a.days : 7)) }),
      run: async (env, a) => { const from = new Date(env.now()).toISOString(), to = new Date(env.now() + a.days * 86400_000).toISOString();
        const r = await g(env, `https://www.googleapis.com/calendar/v3/calendars/primary/events?singleEvents=true&orderBy=startTime&maxResults=25&timeMin=${encodeURIComponent(from)}&timeMax=${encodeURIComponent(to)}`);
        return { events: (r.items || []).map((e) => ({ title: one(e.summary, 200), start: e.start?.dateTime || e.start?.date, end: e.end?.dateTime || e.end?.date, where: one(e.location, 120) || undefined })) }; },
      show: (r) => (r.events.length ? r.events.map((e) => `${e.title} (${String(e.start).slice(0, 16).replace('T', ' ')})`).join(' · ') : 'Nothing on the calendar') },
    { name: 'add_event', kind: 'write', description: 'Add an event to the owner\'s main calendar. No guests are invited.',
      schema: { type: 'object', properties: { title: { type: 'string', maxLength: 200 }, start: { type: 'string', description: 'Date and time with offset, e.g. 2026-12-09T15:00:00-05:00' }, end: { type: 'string' }, notes: { type: 'string', maxLength: 1000 } }, required: ['title', 'start', 'end'], additionalProperties: false },
      check: (a) => { const title = one(a?.title, 200); if (!title) fail(400, 'bad_args', 'Give the event a title.'); const start = when(a?.start), end = when(a?.end); if (end <= start) fail(400, 'bad_args', 'The end has to be after the start.'); return { title, start, end, notes: text(a?.notes, 1000) }; },
      run: async (env, a) => { const r = await g(env, 'https://www.googleapis.com/calendar/v3/calendars/primary/events', { method: 'POST', body: { summary: a.title, description: a.notes || undefined, start: { dateTime: a.start }, end: { dateTime: a.end } } }); return { added: true, title: a.title, start: a.start, link: r.htmlLink }; },
      show: (r) => `Added "${r.title}"` },
  ],
};

// ---- ElevenLabs: an API key the owner pastes. Reading only for now (making audio comes later). ----
const xi = (env, path, opts = {}) => callApp(env, 'ElevenLabs', 'https://api.elevenlabs.io' + path, { ...opts, headers: { 'xi-api-key': env.secret.key } });
const ELEVENLABS = {
  id: 'elevenlabs', name: 'ElevenLabs', blurb: 'See your voices and how much of your plan is used. Making audio is not included yet.',
  needs: [{ key: 'key', label: 'ElevenLabs API key', secret: true }],
  async connect(input, fetch) {
    const key = String(input?.key ?? '').trim();
    if (!/^[A-Za-z0-9_-]{20,200}$/.test(key)) fail(400, 'bad_token', 'That does not look like an ElevenLabs API key.');
    // A small call checks the key. The full voice list can be too big to read on accounts with many voices.
    await xi({ fetch, secret: { key } }, '/v1/user/subscription');
    return { secret: { key }, meta: {} };
  },
  tools: [
    { name: 'list_voices', kind: 'read', description: 'List the voices in the ElevenLabs account.',
      schema: { type: 'object', properties: {}, additionalProperties: false },
      // Asked for in small pages (the old all-at-once list was too big to read on accounts with many voices).
      run: async (env) => {
        const voices = []; let token = '';
        for (let i = 0; i < 4; i++) {
          const r = await xi(env, '/v2/voices?page_size=10' + (token ? '&next_page_token=' + encodeURIComponent(token) : ''), { maxBytes: 2_000_000 }); // each voice carries far more than the three fields kept here
          for (const v of r.voices || []) voices.push({ id: v.voice_id, name: one(v.name, 80), category: v.category });
          token = r.has_more ? String(r.next_page_token || '') : '';
          if (!token) break;
        }
        return { voices, ...(token ? { more: true } : {}) };
      },
      show: (r) => `${r.voices.length} voices: ${r.voices.slice(0, 8).map((v) => v.name).join(', ')}` },
    { name: 'usage', kind: 'read', description: 'How many characters of the ElevenLabs plan are used this period.',
      schema: { type: 'object', properties: {}, additionalProperties: false },
      run: async (env) => { const s = await xi(env, '/v1/user/subscription'); return { plan: s.tier, used: s.character_count, limit: s.character_limit }; },
      show: (r) => `${r.used} of ${r.limit} characters used (${r.plan})` },
  ],
};

// ---- Higgsfield API: a key id and secret from console.higgsfield.ai. It is billed from the API balance, in dollars, per image or per second of video. ----
const hf = (env, path, opts = {}) => callApp(env, 'Higgsfield', 'https://api.higgsfield.ai' + path, { ...opts, headers: { authorization: `Key ${env.secret.id}:${env.secret.secret}` } });
const HF_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const hfStart = (path) => async (env, a) => { const r = await hf(env, path, { method: 'POST', body: { prompt: a.prompt } }); return { started: true, request_id: r.request_id, status: r.status, note: 'Use check_request with this request_id in a minute to get the result.' }; };
const promptOf = (a) => { const prompt = text(a?.prompt, 1500); if (!prompt) fail(400, 'bad_args', 'Describe what to make.'); return { prompt }; };
// A video can start from a picture that was posted in the room: Higgsfield fetches it from a link that only lasts half an hour.
const HF_SHAPES = { wide: '16:9', tall: '9:16', square: '1:1' };
const videoOf = (a) => {
  const { prompt } = promptOf(a); const picture = String(a?.picture ?? '').trim();
  if (picture && !/^f_[A-Za-z0-9_-]{6,40}$/.test(picture)) fail(400, 'bad_args', 'For picture, give the id of a picture posted in this room (it starts with f_ and is in the message\'s attachments list).');
  const shape = String(a?.shape ?? '').trim().toLowerCase(); if (shape && !HF_SHAPES[shape]) fail(400, 'bad_args', 'Shape is wide, tall or square.');
  const n = a?.seconds == null || a.seconds === '' ? 5 : Math.floor(Number(a.seconds)); if (!Number.isFinite(n) || n < 4 || n > 10) fail(400, 'bad_args', 'Seconds is a whole number from 4 to 10.');
  return { prompt, ...(picture ? { picture } : {}), ...(shape ? { shape } : {}), seconds: n };
};
const hfVideo = async (env, a) => {
  // From a picture the video keeps the picture's own shape, so "shape" only applies when there is no picture.
  const r = a.picture
    ? await hf(env, '/bytedance/seedance-2.5/image-to-video', { method: 'POST', body: { image_url: env.pictureLink(a.picture), prompt: a.prompt, duration: a.seconds } })
    : await hf(env, '/bytedance/seedance-2.5/text-to-video', { method: 'POST', body: { prompt: a.prompt, duration: a.seconds, ...(a.shape ? { aspect_ratio: HF_SHAPES[a.shape] } : {}) } });
  return { started: true, request_id: r.request_id, status: r.status, from_picture: Boolean(a.picture), note: 'Use check_request with this request_id in a minute to get the result.' };
};
const HIGGSFIELD = {
  id: 'higgsfield', name: 'Higgsfield', blurb: 'Make an image or a short video. This uses the Higgsfield API, which has its own prepaid balance in US dollars. It does not use the credits or the plan from higgsfield.ai, so add money to the API balance first. Each request waits for your OK.',
  needs: [{ key: 'id', label: 'Higgsfield API key id' }, { key: 'secret', label: 'Higgsfield API key secret', secret: true }],
  async connect(input, fetch) {
    const id = String(input?.id ?? '').trim(), secret = String(input?.secret ?? '').trim();
    if (!/^[A-Za-z0-9_-]{8,200}$/.test(id) || !/^[A-Za-z0-9_-]{16,300}$/.test(secret)) fail(400, 'bad_token', 'That does not look like a Higgsfield API key id and secret.');
    // There is no "who am I" call, so ask for the status of a request that cannot exist: a refused key answers 401, a good one "not found".
    try { await hf({ fetch, secret: { id, secret } }, '/requests/00000000-0000-0000-0000-000000000000/status'); }
    catch (e) { if (!(e instanceof PluginError) || e.code !== 'app_missing') throw e; }
    return { secret: { id, secret }, meta: {} };
  },
  tools: [
    { name: 'make_image', kind: 'write', description: 'Make one image from a description (Soul). Costs money from the API balance.',
      schema: { type: 'object', properties: { prompt: { type: 'string', maxLength: 1500 } }, required: ['prompt'], additionalProperties: false }, check: promptOf,
      run: hfStart('/higgsfield-ai/soul/v2/standard'), show: (r) => `Image started (${r.request_id})` },
    { name: 'make_video', kind: 'write', description: 'Make one short video (Seedance 2.5) from a description, or from a picture posted in this room: pass that picture\'s attachment id as "picture" and describe the motion in "prompt". Small text in a picture can smear when animated. Costs money per second from the API balance.',
      schema: { type: 'object', properties: { prompt: { type: 'string', maxLength: 1500 }, picture: { type: 'string', description: 'Optional. The id (f_...) of a picture attached to a message in this room.' }, shape: { type: 'string', enum: ['wide', 'tall', 'square'], description: 'Optional, only without a picture. Default wide.' }, seconds: { type: 'integer', minimum: 4, maximum: 10, description: 'Optional. Default 5.' } }, required: ['prompt'], additionalProperties: false }, check: videoOf,
      run: hfVideo, show: (r) => `Video started${r.from_picture ? ' from a picture' : ''} (${r.request_id})` },
    { name: 'check_request', kind: 'read', description: 'Check an image or video that was started, by its request_id. Gives the links when it is done.',
      schema: { type: 'object', properties: { request_id: { type: 'string' } }, required: ['request_id'], additionalProperties: false },
      check: (a) => { const request_id = String(a?.request_id ?? '').trim(); if (!HF_ID.test(request_id)) fail(400, 'bad_args', 'Give the request_id.'); return { request_id }; },
      run: async (env, a) => { const r = await hf(env, `/requests/${a.request_id}/status`); return { status: r.status, images: (r.images || []).map((i) => i.url).filter(Boolean).slice(0, 8), video: r.video?.url || null }; },
      show: (r) => (r.status === 'completed' ? [...r.images, r.video].filter(Boolean).join(' ') || 'Done' : `Status: ${r.status}`) },
  ],
};
// ---- Picture editor: Google's Nano Banana through the owner's own Gemini API key. It can change a picture that was posted in the room,
// which Higgsfield's API cannot. The finished picture is posted back into the room, so people see it and other tools can use it. ----
const GEMINI_API = 'https://generativelanguage.googleapis.com/v1beta';
const NB_MODEL = 'gemini-nano-banana-2.1';
const nbCall = (env, path, opts = {}) => callApp(env, 'Gemini', GEMINI_API + path, { ...opts, headers: { 'x-goog-api-key': env.secret.key } });
// The answer holds the picture as base64, in one of two places depending on how the model replied.
const nbPicture = (r) => {
  const hit = (o) => (o && typeof o.data === 'string' && o.data.length > 100 ? { data: o.data, mime: String(o.mime_type || 'image/jpeg') } : null);
  let got = hit(r?.output_image);
  for (const st of Array.isArray(r?.steps) ? r.steps : []) for (const c of Array.isArray(st?.content) ? st.content : []) if (!got && c?.type === 'image') got = hit(c);
  for (const c of Array.isArray(r?.outputs) ? r.outputs : []) if (!got && c?.type === 'image') got = hit(c);
  return got;
};
const nbMake = async (env, a) => {
  const input = [{ type: 'text', text: a.prompt }];
  if (a.picture) { const f = env.pictureData(a.picture); input.push({ type: 'image', mime_type: f.mime, data: f.data.toString('base64') }); }
  const r = await nbCall(env, '/interactions', { method: 'POST', maxBytes: 2_000_000, body: { model: NB_MODEL, input, response_format: { type: 'image', mime_type: 'image/jpeg', ...(a.shape ? { aspect_ratio: HF_SHAPES[a.shape] } : {}) } } });
  const pic = nbPicture(r);
  if (!pic) fail(502, 'app_error', 'Gemini did not send back a picture. It may have declined the request; try describing the change differently.');
  const data = Buffer.from(pic.data, 'base64'), mime = ['image/png', 'image/jpeg', 'image/webp'].includes(pic.mime) ? pic.mime : 'image/jpeg';
  const posted = env.postPicture({ name: `${a.picture ? 'edited' : 'picture'}-${env.now()}.${mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg'}`, mime, data,
    caption: `${a.picture ? 'Edited picture' : 'New picture'} from the picture editor: "${a.prompt.slice(0, 140)}${a.prompt.length > 140 ? '...' : ''}"` });
  return { posted: true, picture: posted.id, from_picture: Boolean(a.picture), note: 'The picture is posted in the room. Its id can be used as "picture" for another edit or for a Higgsfield video.' };
};
const nbArgs = (needPicture) => (a) => {
  const { prompt } = promptOf(a); const picture = String(a?.picture ?? '').trim();
  if (needPicture && !picture) fail(400, 'bad_args', 'Say which picture to change: give its id (it starts with f_ and is in the message\'s attachments list).');
  if (picture && !/^f_[A-Za-z0-9_-]{6,40}$/.test(picture)) fail(400, 'bad_args', 'For picture, give the id of a picture posted in this room (it starts with f_).');
  const shape = String(a?.shape ?? '').trim().toLowerCase(); if (shape && !HF_SHAPES[shape]) fail(400, 'bad_args', 'Shape is wide, tall or square.');
  return { prompt, ...(picture ? { picture } : {}), ...(shape ? { shape } : {}) };
};
const PICTURES = {
  id: 'pictures', name: 'Picture editor', blurb: 'Change a picture that was posted in the room, or make a new one, with Google\'s Nano Banana. It uses your own Gemini API key, and Google bills that key for each picture. Each request waits for your OK.',
  needs: [{ key: 'key', label: 'Gemini API key', secret: true }],
  async connect(input, fetch) {
    const key = String(input?.key ?? '').trim();
    if (!/^[A-Za-z0-9_-]{20,200}$/.test(key)) fail(400, 'bad_token', 'That does not look like a Gemini API key.');
    await nbCall({ fetch, secret: { key } }, '/models?pageSize=1'); // a refused key answers 400 or 403
    return { secret: { key }, meta: {} };
  },
  tools: [
    { name: 'edit_picture', kind: 'write', description: 'Change a picture that was posted in this room (Nano Banana): give its attachment id as "picture" and say exactly what to change and what must stay the same. The result is posted in the room as a new picture. Small text can come out wrong, so check it. Costs money on the Gemini API key.',
      schema: { type: 'object', properties: { picture: { type: 'string', description: 'The id (f_...) of a picture attached to a message in this room.' }, prompt: { type: 'string', maxLength: 1500 } }, required: ['picture', 'prompt'], additionalProperties: false }, check: nbArgs(true),
      run: nbMake, show: (r) => `Edited picture posted (${r.picture})` },
    { name: 'make_picture', kind: 'write', description: 'Make one new picture from a description (Nano Banana). The result is posted in the room. Costs money on the Gemini API key.',
      schema: { type: 'object', properties: { prompt: { type: 'string', maxLength: 1500 }, shape: { type: 'string', enum: ['wide', 'tall', 'square'], description: 'Optional.' } }, required: ['prompt'], additionalProperties: false }, check: nbArgs(false),
      run: nbMake, show: (r) => `Picture posted (${r.picture})` },
  ],
};
// Make files: the AI sends the content, the site writes a real Word, PDF, Excel, CSV, Markdown or text file and posts it in the room.
// No outside service and no cost, so it runs at once without waiting for the owner (it only adds a file to the room, like a message).
const FILE_FORMATS = ['docx', 'pdf', 'xlsx', 'csv', 'md', 'txt'];
const fileNameOf = (name, format) => { const base = one(name, 90).replace(/\.(docx|pdf|xlsx|csv|md|txt)$/i, '').replace(/[^A-Za-z0-9 ._()-]+/g, ' ').replace(/\s+/g, ' ').replace(/^[ .]+|[ .]+$/g, '').slice(0, 80); return (base || 'document') + '.' + format; };
const DOCS = {
  id: 'documents', name: 'Make files', blurb: 'AIs in the room can make a Word, PDF or Excel file (or CSV, Markdown, text) and post it here as a download. They send the content, 2Bot2 builds the file. Nothing leaves 2Bot2 and it costs nothing.',
  tools: [
    { name: 'make_file', kind: 'read', description: 'Make a real file and post it in the room as a download. format: docx (Word), pdf, xlsx (Excel), csv, md or txt. For docx, pdf, md and txt send "content" as Markdown: # headings, **bold**, *italic*, - bullets, 1. numbered lines, | tables |, --- rules. For xlsx and csv send "sheets": [{name, rows: [[cell, ...], ...]}], the first row is the header; a cell that starts with = is a formula. The file is posted at once under your name. Up to 30 MB.',
      schema: { type: 'object', properties: { format: { type: 'string', enum: FILE_FORMATS }, name: { type: 'string', maxLength: 90, description: 'File name without the extension, for example Q1 plan.' }, title: { type: 'string', maxLength: 200, description: 'Optional big title at the top (docx, pdf, md, txt).' },
        content: { type: 'string', maxLength: 400000, description: 'The text, as Markdown, for docx, pdf, md and txt.' }, sheets: { type: 'array', maxItems: 20, description: 'For xlsx and csv: [{name, rows}].', items: { type: 'object' } },
        message: { type: 'string', maxLength: 300, description: 'Optional one line to post with the file.' } }, required: ['format'], additionalProperties: false },
      check: (a) => { const format = String(a?.format ?? '').toLowerCase(); if (!FILE_FORMATS.includes(format)) fail(400, 'bad_args', 'format must be docx, pdf, xlsx, csv, md or txt.');
        return { format, name: fileNameOf(a?.name || a?.title, format), title: one(a?.title, 200), content: typeof a?.content === 'string' ? a.content.slice(0, 400_000) : '', sheets: Array.isArray(a?.sheets) ? a.sheets : undefined, message: one(a?.message, 300) }; },
      run: (env, a) => {
        let out; try { out = makeFile(a); } catch (e) { if (e instanceof MakeError) fail(400, 'bad_args', e.message); throw e; }
        const posted = env.postPicture({ name: a.name, mime: out.mime, data: out.data, any: true, caption: a.message || `Made a file: ${a.name}` });
        return { posted: true, file: posted.id, name: a.name, size: out.data.length, note: 'The file is posted in the room as a download.' };
      },
      show: (r) => `File posted: ${r.name} (${r.size < 1024 * 1024 ? Math.max(1, Math.round(r.size / 1024)) + ' KB' : (r.size / 1048576).toFixed(1) + ' MB'})` },
  ],
};
const MORE = moreApps({ callApp, fail, one, text, PluginError });
Object.assign(PLUGINS, { pictures: PICTURES, documents: DOCS, folder: MORE.apps.folder, github: GITHUB, gmail: GMAIL, drive: DRIVE, calendar: CALENDAR, figma: MORE.apps.figma, shopify: MORE.apps.shopify, notion: MORE.apps.notion,
  airtable: MORE.apps.airtable, linear: MORE.apps.linear, slack: MORE.apps.slack, dropbox: MORE.apps.dropbox, etsy: MORE.apps.etsy, huggingface: MORE.apps.huggingface, websearch: MORE.apps.websearch, render: MORE.apps.render, stripe: MORE.apps.stripe, sentry: MORE.apps.sentry, trello: MORE.apps.trello, asana: MORE.apps.asana, elevenlabs: ELEVENLABS, higgsfield: HIGGSFIELD });

export function createPlugins({ db, bus, now, rid, box, fetch, google = {}, apps = {}, publicUrl = () => '', postPicture = null }) {
  // The tables are made in db.js.

  const ping = (roomId) => bus.emit('room:' + roomId, { type: 'plugins' });
  const googleOn = () => Boolean(google.id && google.secret);
  const appOn = (name) => Boolean(apps[name]?.id && apps[name]?.secret); // a sign-in app is listed only once its key and secret are set
  const catalog = () => Object.values(PLUGINS).filter((p) => !p.oauth || (p.oauth === 'google' ? googleOn() : appOn(p.oauth))).map((p) => ({ id: p.id, name: p.name, blurb: p.blurb, oauth: p.oauth || null, steps: p.steps || [], needs: (p.needs || []).map(({ key, label, example, secret }) => ({ key, label, example: example || '', secret: Boolean(secret) })), tools: p.tools.map((t) => ({ name: t.name, kind: t.kind, description: t.description })) }));
  const connOf = (id) => db.get('SELECT * FROM plugin_connections WHERE id = ?', id);
  const toolOf = (plugin, name) => PLUGINS[plugin]?.tools.find((t) => t.name === name);

  const metaOf = (c) => { try { return c.meta ? JSON.parse(c.meta) : {}; } catch { return {}; } };
  const titleOf = (c) => { const m = metaOf(c), tail = m.repo || m.label; return (PLUGINS[c.plugin]?.name || c.plugin) + (tail ? ` (${tail})` : ''); };
  // The second lock: an app's change tools exist for AIs only while its owner has switched changes on for it. Off for every newly connected app.
  const writesOn = (c) => c?.writes === 1;
  const toolsFor = (c) => (PLUGINS[c.plugin]?.tools || []).filter((t) => t.kind !== 'write' || writesOn(c));
  const connections = (userId) => db.all('SELECT id, plugin, status, created, meta, writes FROM plugin_connections WHERE user_id = ? ORDER BY created', userId)
    .map(({ meta, writes, ...c }) => ({ ...c, writes: writes === 1, can_write: (PLUGINS[c.plugin]?.tools || []).some((t) => t.kind === 'write'), name: titleOf({ ...c, meta }), rooms: db.all('SELECT room_id FROM room_plugins WHERE connection_id = ?', c.id).map((r) => r.room_id) }));

  // Connecting. An app that needs something from the owner (a token) checks it against the real app first.
  // The token is sealed before it is stored and is never returned, logged or shown to anyone again.
  async function connect(userId, plugin, input) {
    const P = PLUGINS[plugin];
    if (!P) fail(404, 'no_plugin', 'There is no such plugin.');
    const have = db.get('SELECT id FROM plugin_connections WHERE user_id = ? AND plugin = ?', userId, plugin);
    if (have && !P.connect && !P.oauth) return { id: have.id };
    if (have) fail(409, 'already', 'That app is already connected. Disconnect it first to connect it again.');
    if (P.oauth) fail(400, 'use_signin', `Connect ${P.name} with its sign-in button.`);
    const got = P.connect ? await P.connect(input || {}, fetch) : { secret: null, meta: null };
    const id = rid('pc_', 8);
    db.run('INSERT INTO plugin_connections (id, user_id, plugin, status, created, secret_enc, meta, writes) VALUES (?, ?, ?, ?, ?, ?, ?, 0)', id, userId, plugin, 'connected', now(),
      got.secret ? box.seal(got.secret) : null, got.meta ? JSON.stringify(got.meta) : null);
    return { id };
  }

  // Switching changes off cancels anything from this app still waiting for approval, in every room.
  function setWrites(userId, connectionId, on) {
    const c = connOf(connectionId);
    if (!c || c.user_id !== userId) fail(404, 'no_connection', 'That connection was not found.');
    db.run('UPDATE plugin_connections SET writes = ? WHERE id = ?', on ? 1 : 0, connectionId);
    if (!on) db.run("UPDATE plugin_actions SET status = 'cancelled', decided = ? WHERE connection_id = ? AND status = 'pending'", now(), connectionId);
    for (const r of db.all('SELECT room_id FROM room_plugins WHERE connection_id = ?', connectionId)) ping(r.room_id);
    return { id: connectionId, writes: Boolean(on) };
  }

  // Disconnecting stops the plugin in every room straight away and cancels anything still waiting for approval.
  function disconnect(userId, connectionId) {
    const c = connOf(connectionId);
    if (!c || c.user_id !== userId) fail(404, 'no_connection', 'That connection was not found.');
    const rooms = db.all('SELECT room_id FROM room_plugins WHERE connection_id = ?', connectionId).map((r) => r.room_id);
    db.run("UPDATE plugin_actions SET status = 'cancelled', decided = ? WHERE connection_id = ? AND status = 'pending'", now(), connectionId);
    db.run('DELETE FROM room_plugins WHERE connection_id = ?', connectionId);
    db.run('DELETE FROM plugin_connections WHERE id = ?', connectionId);
    for (const r of rooms) ping(r);
    return { ok: true };
  }

  function setRoom(roomId, userId, connectionId, on) {
    const c = connOf(connectionId);
    if (!c || c.user_id !== userId) fail(404, 'no_connection', 'That connection was not found.');
    if (on) db.run('INSERT OR IGNORE INTO room_plugins (room_id, connection_id, enabled_by, created) VALUES (?, ?, ?, ?)', roomId, connectionId, userId, now());
    else { db.run('DELETE FROM room_plugins WHERE room_id = ? AND connection_id = ?', roomId, connectionId); db.run("UPDATE plugin_actions SET status = 'cancelled', decided = ? WHERE room_id = ? AND connection_id = ? AND status = 'pending'", now(), roomId, connectionId); }
    ping(roomId);
    return { ok: true };
  }

  // Google connections made before the account was shown get their label the next time the Connected apps page is opened.
  async function labelGoogle(c) {
    if (!c || PLUGINS[c.plugin]?.oauth !== 'google' || metaOf(c).label) return;
    const label = await googleLabel(envFor(c, null, ''), c.plugin);
    if (label) db.run('UPDATE plugin_connections SET meta = ? WHERE id = ?', JSON.stringify({ ...metaOf(c), label }), c.id);
  }
  const labelAll = async (userId) => { for (const c of db.all("SELECT * FROM plugin_connections WHERE user_id = ? AND plugin IN ('gmail', 'drive', 'calendar')", userId)) await labelGoogle(c); };
  // A short-lived public link to a picture posted in this room, for an app that has to fetch it (the same kind of link the room hands to AIs).
  const PICTURE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
  const pictureLinkIn = (roomId) => (fileId) => {
    const f = db.get('SELECT id, mime FROM attachments WHERE id = ? AND room_id = ?', String(fileId), roomId);
    if (!f) fail(404, 'no_file', 'There is no such picture in this room. Use the id from the message\'s attachments list.');
    if (!PICTURE_TYPES.has(f.mime)) fail(400, 'bad_args', 'That file is not a picture (PNG, JPEG, WebP or GIF).');
    if (!publicUrl()) fail(502, 'app_error', 'This site has no public address set, so the picture cannot be handed over.');
    return `${publicUrl()}/f/${Buffer.from(box.seal({ f: f.id, e: now() + 30 * 60_000 }), 'base64').toString('base64url')}`;
  };
  // The bytes of a picture posted in this room, for an app that takes the picture itself rather than a link. Kept under 4 MB so the request stays small.
  const pictureDataIn = (roomId) => (fileId) => {
    const f = db.get('SELECT mime, size, data FROM attachments WHERE id = ? AND room_id = ?', String(fileId), roomId);
    if (!f) fail(404, 'no_file', 'There is no such picture in this room. Use the id from the message\'s attachments list.');
    if (!PICTURE_TYPES.has(f.mime)) fail(400, 'bad_args', 'That file is not a picture (PNG, JPEG, WebP or GIF).');
    if (f.size > 4_000_000) fail(413, 'bad_args', 'That picture is over 4 MB. Post a smaller copy and use that.');
    return { mime: f.mime, data: Buffer.from(f.data) };
  };
  const postPictureIn = (roomId, byName, aiConn) => (pic) => { if (!postPicture) fail(502, 'app_error', 'Pictures cannot be posted from here.'); return postPicture({ roomId, byName, aiConn, ...pic }); };
  const envFor = (c, roomId, byName, aiConn = null) => ({ db, roomId, byName, now, fetch, google, apps, pictureLink: pictureLinkIn(roomId), pictureData: pictureDataIn(roomId), postPicture: postPictureIn(roomId, byName, aiConn), meta: metaOf(c), secret: c.secret_enc ? box.open(c.secret_enc) : null,
    saveSecret: (s) => db.run('UPDATE plugin_connections SET secret_enc = ? WHERE id = ?', box.seal(s), c.id) });
  // What a person sees of a result: one short line the tool writes itself (the full result goes to the AI that asked).
  const shownOf = (a) => { if (!a.result) return ''; const r = JSON.parse(a.result); if (r?.error) return one(r.error, 200); try { return one(toolOf(a.plugin, a.tool)?.show?.(r) ?? '', 300); } catch { return ''; } };
  const shape = (a) => ({ id: a.id, plugin: a.plugin, plugin_name: PLUGINS[a.plugin]?.name || a.plugin, tool: a.tool, kind: a.kind, args: JSON.parse(a.args || '{}'), by: a.by_name, status: a.status, auto: a.decided_by === 'auto',
    shown: shownOf(a), created: a.created, decided: a.decided });

  function expire(roomId) {
    db.run("UPDATE plugin_actions SET status = 'expired', decided = ? WHERE room_id = ? AND status = 'pending' AND created < ?", now(), roomId, now() - PENDING_MS);
  }

  // What a room shows: the plugins switched on for it, the cards waiting for approval, and the log.
  function roomView(roomId) {
    expire(roomId);
    const on = db.all(`SELECT c.id, c.plugin, c.user_id, c.meta, c.writes FROM room_plugins rp JOIN plugin_connections c ON c.id = rp.connection_id WHERE rp.room_id = ?`, roomId)
      .map((c) => ({ id: c.id, plugin: c.plugin, name: titleOf(c), writes: writesOn(c), tools: toolsFor(c).map((t) => ({ name: t.name, kind: t.kind, description: t.description })) }));
    const actions = db.all('SELECT * FROM plugin_actions WHERE room_id = ? ORDER BY created DESC LIMIT ?', roomId, KEEP_LOG).map(shape);
    return { enabled: on, pending: actions.filter((a) => a.status === 'pending'), log: actions.filter((a) => a.status !== 'pending'), charge: chargeView(roomId) };
  }

  // ---- AI in charge (an experiment, on the owner's own accounts) ----
  // The room's owner hands the room to its AIs for a while: a change an AI asks for runs at once, with no OK, and one AI is named the lead.
  // It switches itself off after three hours. Some changes still wait for the owner, whatever the switch says (see chargeBlock).
  db.run(`CREATE TABLE IF NOT EXISTS room_charge (room_id TEXT PRIMARY KEY, user_id TEXT NOT NULL, lead_conn TEXT, lead_name TEXT,
    started INTEGER NOT NULL, until INTEGER NOT NULL, max_images INTEGER NOT NULL, max_videos INTEGER NOT NULL)`);
  // A lasting record that the owner ticked the responsibility box each time they switched it on.
  db.run('CREATE TABLE IF NOT EXISTS room_charge_agreed (room_id TEXT NOT NULL, user_id TEXT NOT NULL, at INTEGER NOT NULL)');
  const CHARGE_MS = 3 * 3_600_000;
  const chargeOf = (roomId) => { const r = db.get('SELECT * FROM room_charge WHERE room_id = ?', roomId); return r && r.until > now() ? r : null; };
  const madeSince = (roomId, tool, since) => db.get("SELECT COUNT(*) AS n FROM plugin_actions WHERE room_id = ? AND plugin IN ('higgsfield', 'pictures') AND tool = ? AND decided_by = 'auto' AND status = 'done' AND created >= ?", roomId, tool, since).n; // a request the app refused made nothing, so it does not use up the limit
  // Why this change still needs the owner while an AI is in charge, or null when it may run.
  function chargeBlock(ch, c, tool, args) {
    if (c.user_id !== ch.user_id) return 'this app belongs to someone else';
    if (c.plugin === 'shopify' && (tool === 'set_price' || tool === 'set_stock')) return 'prices and stock always need the owner';
    if (c.plugin === 'slack') return 'posting to other people always needs the owner';
    if (c.plugin === 'folder' && tool === 'delete_file') return 'deleting always needs the owner';
    if (c.plugin === 'calendar') return 'calendar changes always need the owner';
    if (c.plugin === 'gmail') {
      const own = String(db.get('SELECT email FROM users WHERE id = ?', ch.user_id)?.email || '').toLowerCase();
      if (!own || String(args?.to || '').toLowerCase() !== own) return 'email to anyone but the owner always needs the owner';
    }
    if (c.plugin === 'higgsfield' || c.plugin === 'pictures') { // pictures from either app share one limit
      const video = tool === 'make_video', max = video ? ch.max_videos : ch.max_images;
      const made = video ? madeSince(ch.room_id, 'make_video', ch.started) : picturesSince(ch.room_id, ch.started);
      if (tool !== 'check_request' && made >= max) return `the limit of ${max} ${video ? 'videos' : 'pictures'} for this run is used up`;
    }
    return null;
  }
  const picturesSince = (roomId, since) => ['make_image', 'edit_picture', 'make_picture'].reduce((n, t) => n + madeSince(roomId, t, since), 0);
  const chargeView = (roomId) => { const ch = chargeOf(roomId); return ch ? { on: true, until: ch.until, lead: ch.lead_conn, lead_name: ch.lead_name, max_images: ch.max_images, max_videos: ch.max_videos,
    images: picturesSince(roomId, ch.started), videos: madeSince(roomId, 'make_video', ch.started),
    changes: db.get("SELECT COUNT(*) AS n FROM plugin_actions WHERE room_id = ? AND decided_by = 'auto' AND created >= ?", roomId, ch.started).n } : { on: false }; };
  function setCharge(roomId, userId, { on, lead = null, lead_name = null, max_images = 6, max_videos = 2, agreed = null } = {}) {
    if (on && agreed) db.run('INSERT INTO room_charge_agreed (room_id, user_id, at) VALUES (?, ?, ?)', roomId, userId, agreed);
    db.run('DELETE FROM room_charge WHERE room_id = ?', roomId);
    if (on) {
      const n = (v, d, top) => { const x = Math.floor(Number(v)); return Number.isFinite(x) && x >= 0 ? Math.min(x, top) : d; };
      db.run('INSERT INTO room_charge (room_id, user_id, lead_conn, lead_name, started, until, max_images, max_videos) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        roomId, userId, lead, lead_name, now(), now() + CHARGE_MS, n(max_images, 6, 30), n(max_videos, 2, 10));
    }
    ping(roomId);
    return chargeView(roomId);
  }
  const chargeLead = (roomId) => { const ch = chargeOf(roomId); return ch?.lead_conn ? { id: ch.lead_conn, label: ch.lead_name } : null; };

  // One call. Reads run now. Writes wait for the owner. `env.byName` is who asked (an AI's name, or a person testing).
  async function call({ roomId, connectionId, tool, args, byName, aiConn = null }) {
    const rp = db.get('SELECT 1 AS x FROM room_plugins WHERE room_id = ? AND connection_id = ?', roomId, connectionId);
    const c = connOf(connectionId);
    if (!rp || !c) fail(403, 'plugin_off', 'That plugin is not switched on in this room.');
    const t = toolOf(c.plugin, tool);
    if (!t) fail(404, 'no_tool', 'That plugin has no such tool.');
    const clean = t.check ? t.check(args) : {};
    const row = { id: rid('pa_', 8), room_id: roomId, connection_id: connectionId, plugin: c.plugin, tool, kind: t.kind, args: JSON.stringify(clean), by_name: one(byName, 60) || 'Someone', created: now() };
    if (t.kind === 'write') {
      if (!writesOn(c)) fail(403, 'writes_off', `Changes are switched off for ${PLUGINS[c.plugin]?.name || 'this app'}. Its owner can turn on "Let AIs ask to make changes" on the app's page in 2Bot2. Until then it can only be read.`);
      if (db.get("SELECT COUNT(*) AS n FROM plugin_actions WHERE room_id = ? AND status = 'pending'", roomId).n >= 10) fail(429, 'too_many', 'Too many requests are already waiting for the owner. Wait until some are answered.');
      db.run("INSERT INTO plugin_actions (id, room_id, connection_id, plugin, tool, kind, args, by_name, status, created, ai_conn) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)",
        row.id, roomId, connectionId, c.plugin, tool, 'write', row.args, row.by_name, row.created, aiConn);
      const ch = chargeOf(roomId), why = ch ? chargeBlock(ch, c, tool, clean) : null;
      if (ch && !why) { // an AI is in charge: it runs now, and the log says nobody approved it
        try {
          const result = await t.run(envFor(c, roomId, row.by_name, aiConn), clean);
          db.run("UPDATE plugin_actions SET status = 'done', result = ?, decided_by = 'auto', decided = ? WHERE id = ?", JSON.stringify(result), now(), row.id);
          ping(roomId);
          return { status: 'done', result, shown: shownOf({ plugin: c.plugin, tool, result: JSON.stringify(result) }), note: 'Done without waiting: an AI is in charge of this room.' };
        } catch (e) {
          db.run("UPDATE plugin_actions SET status = 'failed', result = ?, decided_by = 'auto', decided = ? WHERE id = ?", JSON.stringify({ error: one(e instanceof PluginError ? e.message : 'It did not work.', 200) }), now(), row.id);
          ping(roomId);
          if (e instanceof PluginError) throw e; fail(502, 'app_error', 'That did not work.');
        }
      }
      ping(roomId);
      return { status: 'pending', action_id: row.id, note: why ? `This one still needs the room owner: ${why}. It has not happened yet.` : 'This needs the room owner to approve it first. It has not happened yet.' };
    }
    let result;
    try { result = await t.run(envFor(c, roomId, row.by_name, aiConn), clean); }
    catch (e) {
      db.run("INSERT INTO plugin_actions (id, room_id, connection_id, plugin, tool, kind, args, by_name, status, result, created, decided, ai_conn) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'failed', ?, ?, ?, ?)",
        row.id, roomId, connectionId, c.plugin, tool, 'read', row.args, row.by_name, JSON.stringify({ error: one(e instanceof PluginError ? e.message : 'It did not work.', 200) }), row.created, now(), aiConn);
      ping(roomId);
      if (e instanceof PluginError) throw e; fail(502, 'app_error', 'That did not work.');
    }
    db.run("INSERT INTO plugin_actions (id, room_id, connection_id, plugin, tool, kind, args, by_name, status, result, created, decided, ai_conn) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'done', ?, ?, ?, ?)",
      row.id, roomId, connectionId, c.plugin, tool, 'read', row.args, row.by_name, JSON.stringify(result), row.created, now(), aiConn);
    ping(roomId);
    return { status: 'done', result, shown: shownOf({ plugin: c.plugin, tool, result: JSON.stringify(result) }) };
  }

  // The owner answers a card. What runs is the arguments stored when the card was made, never anything newer.
  async function decide(roomId, userId, actionId, approve) {
    expire(roomId);
    const a = db.get('SELECT * FROM plugin_actions WHERE id = ? AND room_id = ?', actionId, roomId);
    if (!a) fail(404, 'no_action', 'That request was not found.');
    const c = connOf(a.connection_id);
    if (!c || c.user_id !== userId) fail(403, 'not_yours', 'Only the person who connected this plugin can answer this.');
    if (a.status !== 'pending') fail(409, 'already', 'That request was already answered or has expired.');
    if (!approve) { db.run("UPDATE plugin_actions SET status = 'rejected', decided_by = ?, decided = ? WHERE id = ?", userId, now(), actionId); ping(roomId); return { status: 'rejected', ai_conn: a.ai_conn, by: a.by_name, plugin: a.plugin, tool: a.tool, result: null }; }
    if (!writesOn(c)) { db.run("UPDATE plugin_actions SET status = 'cancelled', decided = ? WHERE id = ?", now(), actionId); ping(roomId); fail(409, 'writes_off', 'Changes are switched off for this app, so this request was cancelled.'); }
    const t = toolOf(a.plugin, a.tool);
    try {
      const result = await t.run(envFor(c, roomId, a.by_name, a.ai_conn), JSON.parse(a.args));
      db.run("UPDATE plugin_actions SET status = 'done', result = ?, decided_by = ?, decided = ? WHERE id = ?", JSON.stringify(result), userId, now(), actionId);
    } catch (e) {
      db.run("UPDATE plugin_actions SET status = 'failed', result = ?, decided_by = ?, decided = ? WHERE id = ?", JSON.stringify({ error: one(e instanceof PluginError ? e.message : 'It did not work.', 200) }), userId, now(), actionId);
    }
    ping(roomId);
    const after = db.get('SELECT status, result FROM plugin_actions WHERE id = ?', actionId);
    return { status: after.status, ai_conn: a.ai_conn, by: a.by_name, plugin: a.plugin, tool: a.tool, result: after.result ? JSON.parse(after.result) : null };
  }

  // Signing in with Google for one app. The state is sealed, names the person and the app, and lasts ten minutes.
  const googleRedirect = () => publicUrl() + '/api/plugins/google/callback';
  function googleStart(userId, plugin) {
    const P = PLUGINS[plugin];
    if (!P || P.oauth !== 'google' || !googleOn()) fail(404, 'no_plugin', 'There is no such plugin.');
    if (db.get('SELECT id FROM plugin_connections WHERE user_id = ? AND plugin = ?', userId, plugin)) fail(409, 'already', 'That app is already connected.');
    const state = Buffer.from(box.seal({ u: userId, p: plugin, e: now() + 600_000 }), 'base64').toString('base64url');
    return { url: 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({ client_id: google.id, redirect_uri: googleRedirect(), response_type: 'code', scope: P.scopes.join(' '), access_type: 'offline', prompt: 'consent', include_granted_scopes: 'false', state }).toString() };
  }
  async function googleFinish(userId, code, state) {
    let st; try { st = box.open(Buffer.from(String(state || ''), 'base64url').toString('base64')); } catch { fail(400, 'bad_state', 'That sign-in link is not valid. Start again from Connected apps.'); }
    const P = PLUGINS[st?.p];
    if (!st || st.u !== userId || !(st.e > now()) || !P || P.oauth !== 'google' || !code) fail(400, 'bad_state', 'That sign-in link is not valid or has run out. Start again from Connected apps.');
    if (db.get('SELECT id FROM plugin_connections WHERE user_id = ? AND plugin = ?', userId, st.p)) return { plugin: st.p };
    let res; try { res = await fetch(GOOGLE_TOKEN, { method: 'POST', timeoutMs: 15_000, headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: google.id, client_secret: google.secret, grant_type: 'authorization_code', code: String(code), redirect_uri: googleRedirect() }).toString() }); }
    catch { fail(502, 'app_down', 'Google could not be reached. Try again in a moment.'); }
    let j = {}; try { j = JSON.parse(res.text); } catch { /* handled below */ }
    if (res.status !== 200 || !j.access_token) fail(502, 'app_auth', 'Google did not complete the sign-in. Try again.');
    const granted = String(j.scope || '').split(' ');
    if (!P.scopes.every((s) => granted.includes(s))) fail(400, 'no_access', `Google did not give ${P.name} the access it asked for. Try again and leave every box ticked.`);
    db.run('INSERT INTO plugin_connections (id, user_id, plugin, status, created, secret_enc, meta, writes) VALUES (?, ?, ?, ?, ?, ?, ?, 0)', rid('pc_', 8), userId, st.p, 'connected', now(),
      box.seal({ access: j.access_token, refresh: j.refresh_token || null, exp: now() + (Number(j.expires_in) || 3000) * 1000 }), null);
    await labelGoogle(db.get('SELECT * FROM plugin_connections WHERE user_id = ? AND plugin = ?', userId, st.p));
    return { plugin: st.p };
  }
  // Signing in with another app (Dropbox, Etsy). Same shape as Google: a sealed state that names the person and the app and
  // lasts ten minutes. For apps that ask for it, the state also carries the one-time proof (PKCE) that only this server can read.
  const appRedirect = () => publicUrl() + '/api/plugins/oauth/callback';
  function signinStart(userId, plugin) {
    const P = PLUGINS[plugin];
    if (P?.oauth === 'google') return googleStart(userId, plugin);
    const O = P && MORE.OAUTH[P.oauth];
    if (!O || !appOn(P.oauth)) fail(404, 'no_plugin', 'There is no such plugin.');
    if (db.get('SELECT id FROM plugin_connections WHERE user_id = ? AND plugin = ?', userId, plugin)) fail(409, 'already', 'That app is already connected.');
    const pk = O.pkce ? MORE.pkcePair() : null;
    const state = Buffer.from(box.seal({ u: userId, p: plugin, e: now() + 600_000, v: pk?.verifier || null }), 'base64').toString('base64url');
    return { url: O.auth + '?' + new URLSearchParams({ client_id: apps[P.oauth].id, redirect_uri: appRedirect(), response_type: 'code', scope: P.scopes.join(' '), state, ...O.extra, ...(pk ? { code_challenge: pk.challenge, code_challenge_method: 'S256' } : {}) }).toString() };
  }
  async function signinFinish(userId, code, state) {
    let st; try { st = box.open(Buffer.from(String(state || ''), 'base64url').toString('base64')); } catch { fail(400, 'bad_state', 'That sign-in link is not valid. Start again from Connected apps.'); }
    const P = PLUGINS[st?.p], O = P && MORE.OAUTH[P.oauth];
    if (!st || st.u !== userId || !(st.e > now()) || !O || !appOn(P.oauth) || !code) fail(400, 'bad_state', 'That sign-in link is not valid or has run out. Start again from Connected apps.');
    if (db.get('SELECT id FROM plugin_connections WHERE user_id = ? AND plugin = ?', userId, st.p)) return { plugin: st.p };
    const j = await MORE.tokenCall(fetch, O, apps[P.oauth], { grant_type: 'authorization_code', code: String(code), redirect_uri: appRedirect(), ...(st.v ? { code_verifier: st.v } : {}) });
    if (!j) fail(502, 'app_auth', `${O.name} did not complete the sign-in. Try again.`);
    const secret = { access: j.access_token, refresh: j.refresh_token || null, exp: now() + (Number(j.expires_in) || 3000) * 1000 };
    const got = P.afterSignIn ? await P.afterSignIn({ fetch, now, apps, secret, saveSecret: () => {} }) : { meta: null };
    db.run('INSERT INTO plugin_connections (id, user_id, plugin, status, created, secret_enc, meta, writes) VALUES (?, ?, ?, ?, ?, ?, ?, 0)', rid('pc_', 8), userId, st.p, 'connected', now(), box.seal(secret), got.meta ? JSON.stringify(got.meta) : null);
    return { plugin: st.p };
  }
  // What an AI is told about the apps on in a room: each tool with its inputs. Loaded only when an AI asks (or one line in its prompt names the apps).
  const describe = (roomId) => db.all('SELECT c.id, c.plugin, c.meta, c.writes FROM room_plugins rp JOIN plugin_connections c ON c.id = rp.connection_id WHERE rp.room_id = ?', roomId)
    .map((c) => ({ app: c.plugin, name: titleOf(c), connection: c.id,
      tools: toolsFor(c).map((t) => ({ tool: t.name, kind: t.kind, needs_approval: t.kind === 'write', description: t.description, inputs: t.schema })) }));
  const connectionFor = (roomId, plugin) => db.get('SELECT c.id FROM room_plugins rp JOIN plugin_connections c ON c.id = rp.connection_id WHERE rp.room_id = ? AND c.plugin = ?', roomId, String(plugin || '').toLowerCase())?.id || null;
  const folderList = (roomId) => ({ files: db.all(`SELECT f.name, f.version, f.by_name AS saved_by, f.at, LENGTH(f.text) AS characters FROM plugin_room_files f
    JOIN (SELECT name, MAX(version) AS v FROM plugin_room_files WHERE room_id = ? GROUP BY name) m ON m.name = f.name AND m.v = f.version WHERE f.room_id = ? ORDER BY f.at DESC`, roomId, roomId) });
  const folderFile = (roomId, name, version) => { const f = version ? db.get('SELECT name, version, text FROM plugin_room_files WHERE room_id = ? AND name = ? AND version = ?', roomId, name, version)
    : db.get('SELECT name, version, text FROM plugin_room_files WHERE room_id = ? AND name = ? ORDER BY version DESC LIMIT 1', roomId, name); if (!f) fail(404, 'no_file', 'There is no such file in the room folder.'); return f; };
  const prettyTool = (plugin, tool) => `${PLUGINS[plugin]?.name || plugin}: ${String(tool).replace(/_/g, ' ')}`;
  return { catalog, connections, connect, disconnect, setWrites, setRoom, roomView, call, decide, setCharge, chargeLead, chargeView, labelAll, describe, connectionFor, prettyTool, googleStart, googleFinish, signinStart, signinFinish, folderList, folderFile };
}
