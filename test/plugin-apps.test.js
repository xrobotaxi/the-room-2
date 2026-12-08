// The room folder and the apps added after GitHub and Google: Figma, Shopify, Notion, Airtable, Linear, Slack, Dropbox, Etsy.
// Every outside app here is pretend. Each test checks the same rules: one thing reachable, reads run, writes wait, no secret comes back.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

let app, base, dataDir;
const calls = [];
const ok = (o, status = 200) => ({ status, text: typeof o === 'string' ? o : JSON.stringify(o) });
const no = (status = 401) => ({ status, text: '{}' });
const FIG = 'figd_' + 'f'.repeat(30), NTN = 'ntn_' + 'n'.repeat(30), PAT = 'pat' + 'A'.repeat(14) + '.' + 'b'.repeat(64), LIN = 'lin_api_' + 'L'.repeat(40), XOXB = 'xoxb-' + '1'.repeat(30);
const TVLY = 'tvly-' + 't'.repeat(30), RND = 'rnd_' + 'R'.repeat(30);
const RK = 'rk_live_' + 'k'.repeat(30), SEN = 'sntryu_' + 's'.repeat(40), TKEY = 'a'.repeat(32), TTOK = 'T'.repeat(64), ASA = '2/1200000001/' + 'A'.repeat(32);
const SHOP_ID = 'c'.repeat(32), SHOP_SECRET = 'shpss_' + 'd'.repeat(32);
const PAGE = 'a'.repeat(32), CHILD = 'b'.repeat(32), STRAY = 'c'.repeat(32);
const dashed = (id) => `${id.slice(0, 8)}-${id.slice(8, 12)}-${id.slice(12, 16)}-${id.slice(16, 20)}-${id.slice(20)}`;
async function fake(url, opts = {}) {
  const u = new URL(url), m = opts.method || 'POST', hd = opts.headers || {}, p = u.pathname;
  calls.push({ host: u.host, path: p + u.search, method: m, body: opts.body, headers: hd });
  if (u.host === 'api.tavily.com') {
    if (hd.authorization !== 'Bearer ' + TVLY) return no(401);
    if (p === '/search') return ok({ results: [{ title: 'Render docs', url: 'https://render.com/docs', content: 'How deploys work.' }] });
    return no(404);
  }
  if (u.host === 'api.render.com') {
    if (hd.authorization !== 'Bearer ' + RND) return no(401);
    if (p === '/v1/services/srv-abc12345678') return ok({ id: 'srv-abc12345678', name: '2bot2', type: 'web_service', ownerId: 'tea-1', suspended: 'not_suspended', serviceDetails: { region: 'oregon', url: 'https://2bot2.com' }, dashboardUrl: 'https://dashboard.render.com/web/srv-abc12345678' });
    if (p.startsWith('/v1/services/srv-abc12345678')) {
      if (p.endsWith('/deploys')) return ok([{ deploy: { id: 'dep-1', status: 'live', commit: { message: 'Fix radio' }, createdAt: '2026-12-08T10:00:00Z' } }]);
      if (p.endsWith('/env-vars')) return ok([{ envVar: { key: 'MUSICKIT_KEY_ID', value: 'SECRETVALUE123' } }, { envVar: { key: 'APPLE_TEAM_ID', value: 'N48NH8GB75' } }]);
    }
    if (p === '/v1/logs') return ok({ logs: [{ timestamp: '2026-12-08T10:00:01Z', message: 'started ok' }, { timestamp: '2026-12-08T10:00:02Z', message: 'key=rnd_' + 'Z'.repeat(30) + ' password: hunter2hunter2' }] });
    return no(404);
  }
  if (u.host === 'api.stripe.com') {
    if (hd.authorization !== 'Bearer ' + RK) return no(401);
    if (p === '/v1/balance') return ok({ available: [{ amount: 12345, currency: 'usd' }], pending: [{ amount: 500, currency: 'usd' }] });
    if (p === '/v1/charges') return ok({ data: [{ id: 'ch_1', amount: 2500, currency: 'usd', status: 'succeeded', refunded: false, description: 'Folded dollar', created: 1796000000, billing_details: { email: 'buyer@example.com' } }] });
    if (p === '/v1/payouts') return ok({ data: [{ amount: 10000, currency: 'usd', status: 'paid', arrival_date: 1796100000 }] });
    return no(404);
  }
  if (u.host === 'sentry.io') {
    if (hd.authorization !== 'Bearer ' + SEN) return no(401);
    if (p === '/api/0/projects/acme/room/') return ok({ name: 'The Room' });
    if (p === '/api/0/projects/acme/room/issues/') return ok([{ id: '77', title: 'TypeError: x is undefined', culprit: 'app.js', count: '9', userCount: 3, lastSeen: '2026-12-08T10:00:00Z', level: 'error', permalink: 'https://sentry.io/i/77' }]);
    if (p === '/api/0/issues/77/') return ok({ title: 'TypeError: x is undefined', count: '9', userCount: 3, project: { slug: 'room' }, status: 'unresolved' });
    if (p === '/api/0/issues/88/') return ok({ title: 'Other', project: { slug: 'other' } });
    if (p === '/api/0/issues/77/events/latest/') return ok({ entries: [{ type: 'exception', data: { values: [{ stacktrace: { frames: [{ filename: 'app.js', lineNo: 12, function: 'go' }] } }] } }] });
    return no(404);
  }
  if (u.host === 'api.trello.com') {
    if (!u.search.includes('key=' + TKEY) || !u.search.includes('token=' + TTOK)) return no(401);
    if (p === '/1/boards/brd12345') return ok({ id: 'b'.repeat(24), name: 'Launch' });
    if (p === '/1/boards/' + 'b'.repeat(24) + '/lists') return ok([{ id: 'l1', name: 'To do' }]);
    if (p === '/1/boards/' + 'b'.repeat(24) + '/cards') return ok([{ id: 'c'.repeat(24), name: 'Write flyer', idList: 'l1', shortUrl: 'https://trello.com/c/x' }]);
    if (p === '/1/cards' && m === 'POST') return ok({ shortUrl: 'https://trello.com/c/new' });
    if (p === '/1/cards/' + 'c'.repeat(24)) return ok({ idBoard: 'b'.repeat(24) });
    if (p === '/1/cards/' + 'd'.repeat(24)) return ok({ idBoard: 'zzz' });
    if (p.endsWith('/actions/comments') && m === 'POST') return ok({});
    return no(404);
  }
  if (u.host === 'app.asana.com') {
    if (hd.authorization !== 'Bearer ' + ASA) return no(401);
    if (p === '/api/1.0/projects/1200000001') return ok({ data: { gid: '1200000001', name: 'Roadmap' } });
    if (p === '/api/1.0/projects/1200000001/tasks') return ok({ data: [{ gid: '555555', name: 'Ship it', due_on: '2026-12-20', assignee: { name: 'Ed' }, permalink_url: 'https://app.asana.com/0/1/555555' }] });
    if (p === '/api/1.0/tasks' && m === 'POST') return ok({ data: { permalink_url: 'https://app.asana.com/0/1/999999' } });
    if (p === '/api/1.0/tasks/555555') return ok({ data: { projects: [{ gid: '1200000001' }] } });
    if (p === '/api/1.0/tasks/666666') return ok({ data: { projects: [{ gid: '42' }] } });
    if (p.endsWith('/stories') && m === 'POST') return ok({ data: {} });
    return no(404);
  }
  if (u.host === 'huggingface.co') {
    if (p === '/api/models') return ok([{ id: 'MiniMaxAI/MiniMax-M3', likes: 5, downloads: 99, pipeline_tag: 'text-generation', tags: ['region:us', 'license:mit', 'chat'] }]);
    if (p === '/api/models/MiniMaxAI/MiniMax-M3') return ok({ id: 'MiniMaxAI/MiniMax-M3', pipeline_tag: 'text-generation', downloads: 99, likes: 5, tags: ['license:mit'], lastModified: '2026-12-01' });
    if (p === '/MiniMaxAI/MiniMax-M3/raw/main/README.md') return ok('# MiniMax M3\nA chat model.');
    if (p === '/api/datasets') return ok([{ id: 'acme/weather', likes: 1, downloads: 7, tags: [] }]);
    if (p === '/api/spaces') return ok([{ id: 'acme/transcribe', likes: 3, sdk: 'gradio', tags: [] }]);
    if (p === '/api/papers/search') return ok([{ paper: { id: '2307.11978', title: 'A paper', summary: 'About things', upvotes: 2 } }]);
    return no(404);
  }
  if (u.host === 'api.figma.com') {
    if (hd['x-figma-token'] !== FIG) return no(403);
    if (!p.startsWith('/v1/files/FILEKEY12345') && !p.startsWith('/v1/images/FILEKEY12345')) return no(404);
    if (p.endsWith('/comments')) return m === 'POST' ? ok({ id: '77' }) : ok({ comments: [{ id: '5', user: { handle: 'Ed' }, created_at: '2026-12-01', message: 'Make the logo bigger', client_meta: { node_id: '1:2' } }] });
    if (p.endsWith('/nodes')) return ok({ nodes: { '1:2': { document: { id: '1:2', name: 'Home', type: 'FRAME', absoluteBoundingBox: { width: 390, height: 844 }, children: [{ type: 'TEXT', characters: 'Welcome back' }, { type: 'FRAME', name: 'Card', children: [{ type: 'TEXT', characters: 'Start a room' }] }] } } } });
    if (p.startsWith('/v1/images/')) return ok({ images: { '1:2': 'https://figma-img.example.com/x.png' } });
    return ok({ name: 'App screens', lastModified: '2026-12-01', document: { children: [{ id: '0:1', name: 'Page 1', children: [{ id: '1:2', name: 'Home', type: 'FRAME' }] }] } });
  }
  if (u.host === 'ed-store.myshopify.com') {
    if (p === '/admin/oauth/access_token') { const b = new URLSearchParams(opts.body); return b.get('client_id') === SHOP_ID && b.get('client_secret') === SHOP_SECRET && b.get('grant_type') === 'client_credentials' ? ok({ access_token: 'shpat_live1', expires_in: 86399, scope: 'read_products' }) : no(400); }
    if (hd['x-shopify-access-token'] !== 'shpat_live1') return no(401);
    const q = JSON.parse(opts.body).query;
    if (q.includes('shop {')) return ok({ data: { shop: { name: 'Ed Store' } } });
    if (q.includes('productUpdate(')) return ok({ data: { productUpdate: { product: { id: 'gid://shopify/Product/123456', title: JSON.parse(opts.body).variables.product.title || 'Seal kit', status: 'ACTIVE' }, userErrors: [] } } });
    if (q.includes('productVariantsBulkUpdate(')) return shopWriteScope ? ok({ data: { productVariantsBulkUpdate: { productVariants: [{ id: 'gid://shopify/ProductVariant/9', price: '12.50' }], userErrors: [] } } }) : ok({ errors: [{ message: 'Access denied for productVariantsBulkUpdate field. Required access: `write_products` access scope.' }] });
    if (q.includes('inventorySetQuantities(')) return ok({ data: { inventorySetQuantities: { userErrors: JSON.parse(opts.body).variables.input.quantities[0].quantity === 99 ? [{ field: ['input'], message: 'The quantity changed since it was read.' }] : [] } } });
    if (q.includes('product(id:')) return ok({ data: { product: { id: 'gid://shopify/Product/123456', title: 'Seal kit', variants: { nodes: [{ id: 'gid://shopify/ProductVariant/9', title: 'Default Title', price: '10.00', inventoryQuantity: 3, inventoryItem: { id: 'gid://shopify/InventoryItem/7', tracked: true, inventoryLevels: { nodes: [{ location: { id: 'gid://shopify/Location/1', name: 'Shop' }, quantities: [{ quantity: 3 }] }] } } }] } } } });
    if (q.includes('orders(')) return ok({ data: { orders: { nodes: [{ name: '#1001', createdAt: '2026-12-01', displayFinancialStatus: 'PAID', displayFulfillmentStatus: 'UNFULFILLED', currentTotalPriceSet: { shopMoney: { amount: '20.00', currencyCode: 'USD' } }, lineItems: { nodes: [{ title: 'Seal kit', quantity: 2 }] } }] } } });
    return ok({ data: { products: { nodes: [{ id: 'gid://shopify/Product/123456', title: 'Seal kit', status: 'ACTIVE', totalInventory: 3, priceRangeV2: { minVariantPrice: { amount: '10.00', currencyCode: 'USD' } } }] } } });
  }
  if (u.host === 'api.notion.com') {
    if (hd.authorization !== 'Bearer ' + NTN) return no(401);
    const id = (p.match(/([0-9a-f]{32})/) || [])[1];
    if (p.startsWith('/v1/pages/')) return id === PAGE ? ok({ id: dashed(PAGE), parent: { workspace: true }, last_edited_time: 't', properties: { title: { type: 'title', title: [{ plain_text: 'Decisions' }] } } })
      : id === CHILD ? ok({ id: dashed(CHILD), parent: { page_id: dashed(PAGE) }, properties: { title: { type: 'title', title: [{ plain_text: 'Sub page' }] } } })
        : ok({ id: dashed(STRAY), parent: { page_id: dashed('d'.repeat(32)) }, properties: {} });
    if (p.endsWith('/children')) return m === 'PATCH' ? ok({}) : ok({ results: [{ id: 'x', type: 'heading_1', heading_1: { rich_text: [{ plain_text: 'Launch' }] } }, { id: 'y', type: 'to_do', to_do: { checked: true, rich_text: [{ plain_text: 'Ship it' }] } }], has_more: false });
    return no(404);
  }
  if (u.host === 'api.airtable.com') {
    if (hd.authorization !== 'Bearer ' + PAT) return no(401);
    if (!p.includes('/appAAAAAAAAAAAAAA')) return no(404);
    if (p.startsWith('/v0/meta/')) return ok({ tables: [{ name: 'Leads', fields: [{ name: 'Name', type: 'singleLineText' }] }] });
    if (m === 'POST') return ok({ id: 'recNEW00000000000' });
    if (m === 'PATCH') return ok({ id: 'recAAAAAAAAAAAAAA' });
    return ok({ records: [{ id: 'recAAAAAAAAAAAAAA', fields: { Name: 'Acme Hydraulics' } }, { id: 'recBBBBBBBBBBBBBB', fields: { Name: 'Other Co' } }] });
  }
  if (u.host === 'api.linear.app') {
    if (hd.authorization !== LIN) return no(401);
    const b = JSON.parse(opts.body), q = b.query;
    if (q.includes('teams(')) return ok({ data: { teams: { nodes: b.variables.k === 'ENG' ? [{ id: 'team-1', name: 'Engineering', key: 'ENG' }] : [] } } });
    if (q.includes('issueCreate')) return ok({ data: { issueCreate: { success: true, issue: { identifier: 'ENG-13', url: 'https://linear.app/x/ENG-13' } } } });
    if (q.includes('commentCreate')) return ok({ data: { commentCreate: { success: true } } });
    return ok({ data: { issues: { nodes: b.variables.n && b.variables.n !== 12 ? [] : [{ id: 'iss-12', identifier: 'ENG-12', title: 'Fix login', state: { name: 'Todo' }, description: 'Details', comments: { nodes: [] } }] } } });
  }
  if (u.host === 'slack.com') {
    if (hd.authorization !== 'Bearer ' + XOXB) return ok({ ok: false, error: 'invalid_auth' });
    const ch = m === 'POST' ? JSON.parse(opts.body).channel : u.searchParams.get('channel');
    if (p.endsWith('/auth.test')) return ok({ ok: true, team: 'Ed Co' });
    if (ch !== 'C0123456789') return ok({ ok: false, error: 'channel_not_found' });
    if (p.endsWith('/conversations.info')) return ok({ ok: true, channel: { name: 'launch' } });
    if (p.endsWith('/chat.postMessage')) return ok({ ok: true, ts: '1700000001.000100' });
    return ok({ ok: true, messages: [{ ts: '1700000000.000100', user: 'U1', text: 'Ship Friday?', reply_count: 1 }] });
  }
  if (u.host === 'api.dropboxapi.com' || u.host === 'content.dropboxapi.com') {
    if (p === '/oauth2/token') { const b = new URLSearchParams(opts.body); if (b.get('client_id') !== 'dbxkey' || b.get('client_secret') !== 'dbxsecret') return no(400);
      return b.get('grant_type') === 'authorization_code' ? (b.get('code') === 'good' ? ok({ access_token: 'dat1', refresh_token: 'drt1', expires_in: 1 }) : no(400)) : b.get('refresh_token') === 'drt1' ? ok({ access_token: 'dat2', expires_in: 14400 }) : no(400); }
    if (!/^Bearer dat[12]$/.test(hd.authorization || '')) return no(401);
    if (p.endsWith('/files/list_folder')) return ok({ entries: [{ '.tag': 'file', name: 'plan.md', path_display: '/plan.md', size: 12, server_modified: 't' }] });
    if (p.endsWith('/files/download')) return ok('Plan text');
    if (p.endsWith('/files/upload')) return ok({ path_display: '/notes (1).md' });
    return no(404);
  }
  if (u.host === 'api.etsy.com') {
    if (p === '/v3/public/oauth/token') { const b = new URLSearchParams(opts.body); const chal = crypto.createHash('sha256').update(b.get('code_verifier') || '').digest('base64url');
      return b.get('grant_type') === 'authorization_code' && b.get('code') === 'good' && chal === fake.challenge && !b.get('client_secret') ? ok({ access_token: '555.tok1', refresh_token: '555.ref1', expires_in: 3600 }) : no(400); }
    if (hd.authorization !== 'Bearer 555.tok1' || hd['x-api-key'] !== 'etsykey:etsysecret') return no(401);
    if (p === '/v3/application/users/555/shops') return ok({ shop_id: 900, shop_name: 'EdFolds' });
    if (p === '/v3/application/shops/900') return ok({ shop_name: 'EdFolds', listing_active_count: 4, transaction_sold_count: 21 });
    if (p === '/v3/application/shops/900/listings') return ok({ results: [{ listing_id: 42, title: 'Folded dollar', state: 'active', quantity: 2, price: { amount: 2500, divisor: 100, currency_code: 'USD' } }] });
    if (p === '/v3/application/listings/42') return ok({ listing_id: 42, shop_id: 900, title: 'Folded dollar', description: 'Hand folded', tags: ['origami'] });
    if (p === '/v3/application/listings/43') return ok({ listing_id: 43, shop_id: 901, title: 'Someone else' });
    return no(404);
  }
  return no(404);
}
before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-plugin-apps-'));
  app = createApp({ port: 0, dataDir, mail: null, log: () => {}, adminEmails: 'ed@example.com', agentMinGapMs: 0, masterKey: crypto.randomBytes(32).toString('base64'), pluginFetch: fake,
    dropboxAppKey: 'dbxkey', dropboxAppSecret: 'dbxsecret', etsyKeystring: 'etsykey', etsySharedSecret: 'etsysecret' });
  base = `http://127.0.0.1:${await app.listen()}`;
  app.cfg.publicUrl = base;
});
after(async () => { await app.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

function person() {
  let cookie = '';
  const call = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    const t = await res.text(); let j = null; try { j = JSON.parse(t); } catch { /* a file download */ }
    return { status: res.status, body: j, text: t, headers: res.headers };
  };
  return { get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b), cookie: () => cookie };
}
let edP, shopWriteScope = true;
async function ed() { if (edP) return edP; const p = person(); assert.equal((await p.post('/api/signup', { email: 'ed@example.com', name: 'Ed', password: 'correct horse' })).status, 200); edP = p; return p; }
// Connect an app, switch it on in a new room, and hand back helpers that try a tool and answer the card.
async function setUp(plugin, input, connId) {
  const me = await ed();
  const room = (await me.post('/api/rooms', { name: plugin + ' room' })).body.room.id;
  const conn = connId || (await me.post('/api/plugins/connect', { plugin, input })).body.id;
  await me.post(`/api/plugins/${conn}/writes`, { on: true });
  assert.ok(conn, plugin + ' connected');
  assert.equal((await me.post(`/api/rooms/${room}/plugins/${conn}`, { on: true })).status, 200);
  const run = async (tool, args) => me.post(`/api/rooms/${room}/plugins/${conn}/test`, { tool, args });
  const approve = async () => { const card = (await me.get(`/api/rooms/${room}/plugins`)).body.pending[0]; assert.ok(card, 'a card is waiting'); return (await me.post(`/api/rooms/${room}/plugin-actions/${card.id}`, { approve: true })).body.status; };
  return { me, room, conn, run, approve };
}
const sent = (host, test) => calls.filter((c) => c.host === host && test(c)).length;
const noSecrets = async (me, room, ...secrets) => { const all = JSON.stringify([(await me.get('/api/plugins')).body, (await me.get(`/api/rooms/${room}/plugins`)).body]); for (const s of secrets) assert.ok(!all.includes(s), 'no secret is in any reply'); };

test('room folder: saving waits for the owner, versions are kept, people in the room can download, others cannot', async () => {
  const { me, room, run, approve } = await setUp('folder');
  assert.deepEqual((await run('list_files')).body.result.files, []);
  assert.equal((await run('save_file', { name: '../etc/passwd', text: 'x' })).status, 400);
  assert.equal((await run('save_file', { name: 'plan.md', text: 'First draft' })).body.status, 'pending');
  assert.deepEqual((await run('list_files')).body.result.files, [], 'nothing is saved before the OK');
  assert.equal(await approve(), 'done');
  await run('save_file', { name: 'Plan.md', text: 'Second draft' }); assert.equal(await approve(), 'done');
  const list = (await run('list_files')).body.result.files;
  assert.equal(list.length, 1); assert.equal(list[0].version, 2); assert.equal(list[0].name, 'plan.md');
  assert.equal((await run('read_file', { name: 'plan.md' })).body.result.text, 'Second draft');
  assert.equal((await run('read_file', { name: 'plan.md', version: 1 })).body.result.text, 'First draft');
  // The person's own view: the list, and each version as a plain-text download.
  assert.equal((await me.get(`/api/rooms/${room}/folder`)).body.files[0].version, 2);
  const dl = await me.get(`/api/rooms/${room}/folder/plan.md?v=1`);
  assert.equal(dl.text, 'First draft'); assert.match(dl.headers.get('content-disposition'), /^attachment/); assert.match(dl.headers.get('content-type'), /^text\/plain/);
  const other = person(); await other.post('/api/signup', { email: 'other@example.com', name: 'Other', password: 'correct horse' });
  assert.notEqual((await other.get(`/api/rooms/${room}/folder/plan.md`)).status, 200, 'someone outside the room cannot open it');
  await run('delete_file', { name: 'plan.md' }); assert.equal(await approve(), 'done');
  assert.deepEqual((await run('list_files')).body.result.files, []);
});

test('Figma: one file; pages, a frame\'s words, a picture and comments are read; a comment waits for the owner', async () => {
  const me = await ed();
  assert.equal((await me.post('/api/plugins/connect', { plugin: 'figma', input: { file: 'https://www.figma.com/design/FILEKEY12345/App', token: 'nope' } })).status, 400);
  const { room, run, approve } = await setUp('figma', { file: 'https://www.figma.com/design/FILEKEY12345/App-screens?node-id=1-2', token: FIG });
  assert.equal((await run('list_pages')).body.result.pages[0].frames[0].id, '1:2');
  assert.deepEqual((await run('read_frame', { frame_id: '1-2' })).body.result.contents, ['Welcome back', '[Card]', 'Start a room']);
  assert.equal((await run('frame_picture', { frame_id: '1:2' })).body.result.link, 'https://figma-img.example.com/x.png');
  assert.equal((await run('list_comments')).body.result.comments[0].text, 'Make the logo bigger');
  assert.equal((await run('add_comment', { text: 'Looks good', frame_id: '1:2' })).body.status, 'pending');
  assert.equal(sent('api.figma.com', (c) => c.method === 'POST'), 0);
  assert.equal(await approve(), 'done');
  assert.equal(sent('api.figma.com', (c) => c.method === 'POST' && c.path === '/v1/files/FILEKEY12345/comments'), 1);
  assert.ok(calls.filter((c) => c.host === 'api.figma.com').every((c) => c.path.includes('FILEKEY12345')), 'only the one file is ever asked for');
  await noSecrets(me, room, FIG);
});

test('Shopify: one store; reading runs; changes are off until the owner allows them and then each waits for approval; no customer details', async () => {
  const me = await ed();
  assert.equal((await me.post('/api/plugins/connect', { plugin: 'shopify', input: { shop: 'evil.example.com', id: SHOP_ID, secret: SHOP_SECRET } })).status, 400);
  assert.equal((await me.post('/api/plugins/connect', { plugin: 'shopify', input: { shop: 'ed-store.myshopify.com', id: SHOP_ID, secret: 'x'.repeat(30) } })).status, 502);
  const { room, run, conn, approve } = await setUp('shopify', { shop: 'https://ed-store.myshopify.com/admin', id: SHOP_ID, secret: SHOP_SECRET });
  assert.equal((await run('list_products', { search: 'seal' })).body.result.products[0].id, '123456');
  assert.equal((await run('low_stock')).body.result.products[0].in_stock, 3);
  assert.deepEqual((await run('recent_orders')).body.result.orders[0].items, ['2 x Seal kit']);
  const graph = () => calls.filter((c) => c.host === 'ed-store.myshopify.com' && c.path.includes('graphql')).map((c) => c.body);
  assert.ok(!/customer|email|address|mutation/i.test(graph().join(' ')), 'nothing about customers is asked for and nothing is changed');
  // Changes are a second lock. Switched off: the change tools are not offered and a request is refused before any card is made.
  assert.equal((await me.post(`/api/plugins/${conn}/writes`, { on: false })).body.writes, false);
  assert.ok((await me.get(`/api/rooms/${room}/plugins`)).body.enabled[0].tools.every((t) => t.kind === 'read'), 'with changes off only reading is offered');
  const refused = await run('set_price', { id: '123456', price: 12.5 });
  assert.equal(refused.status, 403); assert.equal(refused.body.error.code, 'writes_off');
  assert.equal((await me.get(`/api/rooms/${room}/plugins`)).body.pending.length, 0, 'no card is made while changes are off');
  // Switched on: each change still waits for the owner, and nothing is sent to Shopify before the approval.
  await me.post(`/api/plugins/${conn}/writes`, { on: true });
  assert.deepEqual((await me.get(`/api/rooms/${room}/plugins`)).body.enabled[0].tools.filter((t) => t.kind === 'write').map((t) => t.name), ['edit_product', 'set_price', 'set_stock']);
  assert.equal((await run('set_price', { id: '123456', price: 12.5 })).body.status, 'pending');
  assert.ok(!/mutation/.test(graph().join(' ')), 'nothing is changed before the approval');
  assert.equal(await approve(), 'done');
  const priced = JSON.parse(graph().find((b) => b.includes('productVariantsBulkUpdate')));
  assert.deepEqual(priced.variables.variants, [{ id: 'gid://shopify/ProductVariant/9', price: '12.50' }]);
  assert.equal((await run('set_stock', { id: '123456', in_stock: 8 })).body.status, 'pending'); assert.equal(await approve(), 'done');
  const stocked = JSON.parse(graph().find((b) => b.includes('inventorySetQuantities')));
  assert.deepEqual(stocked.variables.input.quantities, [{ inventoryItemId: 'gid://shopify/InventoryItem/7', locationId: 'gid://shopify/Location/1', quantity: 8, changeFromQuantity: 3 }], 'the stock change names the number it expects to replace');
  assert.ok(stocked.query.includes('@idempotent(key: $key)') && stocked.variables.key);
  assert.equal((await run('edit_product', { id: '123456', title: 'Seal kit XL', description: 'Fits <all> pumps.\n\nTwo sizes.', status: 'draft' })).body.status, 'pending'); assert.equal(await approve(), 'done');
  const edited = JSON.parse(graph().find((b) => b.includes('productUpdate'))).variables.product;
  assert.equal(edited.title, 'Seal kit XL'); assert.equal(edited.status, 'DRAFT'); assert.equal(edited.descriptionHtml, '<p>Fits &lt;all&gt; pumps.</p><p>Two sizes.</p>');
  assert.equal((await run('edit_product', { id: '123456' })).status, 400, 'a change that changes nothing is refused');
  assert.equal((await run('set_price', { id: '123456', price: -1 })).status, 400);
  // What Shopify refuses is reported, not hidden: a stale stock number, and an app without permission to change things.
  await run('set_stock', { id: '123456', in_stock: 99 }); assert.equal(await approve(), 'failed');
  shopWriteScope = false; await run('set_price', { id: '123456', price: 15 }); assert.equal(await approve(), 'failed'); shopWriteScope = true;
  assert.match((await me.get(`/api/rooms/${room}/plugins`)).body.log[0].shown, /write_products/, 'the owner is told which permission the Shopify app is missing');
  // Switching changes off cancels what is still waiting.
  await run('set_price', { id: '123456', price: 20 }); await me.post(`/api/plugins/${conn}/writes`, { on: false });
  assert.equal((await me.get(`/api/rooms/${room}/plugins`)).body.pending.length, 0);
  assert.ok(!/customer|email|address|order|refund/i.test(graph().filter((b) => b.includes('mutation')).join(' ')), 'no change touches customers, orders or refunds');
  await noSecrets(me, room, SHOP_SECRET, 'shpat_live1');
});

test('Notion: the one page and the pages right under it are read, nothing else; adding text waits for the owner', async () => {
  const { me, room, run, approve } = await setUp('notion', { page: `https://www.notion.so/Decisions-${PAGE}?pvs=4`, token: NTN });
  assert.equal((await run('read_page')).body.result.text, '# Launch\n[x] Ship it');
  assert.equal((await run('read_page', { page_id: CHILD })).body.result.title, 'Sub page');
  assert.equal((await run('read_page', { page_id: STRAY })).status, 404, 'a page elsewhere is refused');
  assert.equal((await run('add_to_page', { text: '# Decision\n- Ship Friday' })).body.status, 'pending');
  assert.equal(sent('api.notion.com', (c) => c.method === 'PATCH'), 0);
  assert.equal(await approve(), 'done');
  const patch = calls.find((c) => c.host === 'api.notion.com' && c.method === 'PATCH');
  assert.ok(patch.path.includes(PAGE)); assert.deepEqual(JSON.parse(patch.body).children.map((b) => b.type), ['heading_2', 'bulleted_list_item', 'paragraph']);
  await noSecrets(me, room, NTN);
});

test('Airtable: one base; rows are read and searched on our side; adding and changing a row wait for the owner', async () => {
  const { me, room, run, approve } = await setUp('airtable', { base: 'https://airtable.com/appAAAAAAAAAAAAAA/tbl123', token: PAT });
  assert.equal((await run('list_tables')).body.result.tables[0].name, 'Leads');
  assert.equal((await run('list_rows', { table: 'Leads' })).body.result.rows.length, 2);
  assert.deepEqual((await run('list_rows', { table: 'Leads', search: 'acme")' })).body.result.rows, []);
  assert.equal((await run('list_rows', { table: 'Leads', search: 'acme' })).body.result.rows[0].row_id, 'recAAAAAAAAAAAAAA');
  assert.ok(calls.filter((c) => c.host === 'api.airtable.com').every((c) => !c.path.includes('filterByFormula')), 'what an AI types never becomes a formula');
  assert.equal((await run('list_rows', { table: '../../meta' })).status, 400);
  assert.equal((await run('add_row', { table: 'Leads', fields: { Name: 'New Co' } })).body.status, 'pending');
  assert.equal(sent('api.airtable.com', (c) => c.method === 'POST'), 0);
  assert.equal(await approve(), 'done');
  await run('change_row', { table: 'Leads', row_id: 'recAAAAAAAAAAAAAA', fields: { Name: 'Acme' } }); assert.equal(await approve(), 'done');
  assert.equal(sent('api.airtable.com', (c) => c.method === 'PATCH' && c.path.endsWith('/Leads/recAAAAAAAAAAAAAA')), 1);
  await noSecrets(me, room, PAT);
});

test('Linear: one team; issues are read; an issue from another team is refused; creating and commenting wait for the owner', async () => {
  const me = await ed();
  assert.equal((await me.post('/api/plugins/connect', { plugin: 'linear', input: { team: 'OPS', key: LIN } })).status, 404);
  const { room, run, approve } = await setUp('linear', { team: 'eng', key: LIN });
  assert.equal((await run('list_issues')).body.result.issues[0].id, 'ENG-12');
  assert.equal((await run('read_issue', { id: 'eng-12' })).body.result.description, 'Details');
  assert.equal((await run('read_issue', { id: 'OPS-12' })).status, 400);
  assert.equal((await run('create_issue', { title: 'New thing' })).body.status, 'pending');
  assert.equal(sent('api.linear.app', (c) => c.body.includes('mutation')), 0);
  assert.equal(await approve(), 'done');
  await run('add_comment', { id: 'ENG-12', text: 'On it' }); assert.equal(await approve(), 'done');
  assert.equal(sent('api.linear.app', (c) => c.body.includes('mutation')), 2);
  assert.ok(calls.filter((c) => c.host === 'api.linear.app' && c.body.includes('issueCreate')).every((c) => JSON.parse(c.body).variables.i.teamId === 'team-1'));
  await noSecrets(me, room, LIN);
});

test('Hugging Face: public Hub only; searches and a model card are read; nothing to sign in to and nothing that changes anything', async () => {
  const { run } = await setUp('huggingface', {});
  const m = (await run('search_models', { query: 'minimax', task: 'text-generation' })).body.result.results[0];
  assert.equal(m.name, 'MiniMaxAI/MiniMax-M3'); assert.ok(!m.tags.some((t) => t.startsWith('license:') || t.startsWith('region:')));
  assert.ok(calls.some((c) => c.host === 'huggingface.co' && c.path.includes('pipeline_tag=text-generation')));
  assert.equal((await run('search_datasets', { query: 'weather' })).body.result.results[0].name, 'acme/weather');
  assert.equal((await run('search_spaces', { query: 'transcribe' })).body.result.results[0].sdk, 'gradio');
  assert.equal((await run('search_papers', { query: 'vision' })).body.result.results[0].title, 'A paper');
  const g = (await run('get_model', { name: 'https://huggingface.co/MiniMaxAI/MiniMax-M3' })).body.result;
  assert.equal(g.license, 'mit'); assert.match(g.description, /chat model/);
  assert.equal((await run('get_model', { name: '../../etc/passwd' })).status, 400);
  assert.equal((await run('search_models', { query: '' })).status, 400);
  assert.ok(calls.filter((c) => c.host === 'huggingface.co').every((c) => c.method === 'GET' && !c.headers.authorization), 'only reads, no sign-in sent');
});

test('Web search: results come back as titles, links and excerpts; a wrong key is refused; the key never comes back', async () => {
  const me = await ed();
  assert.equal((await me.post('/api/plugins/connect', { plugin: 'websearch', input: { key: 'nope' } })).status, 400);
  const { room, run } = await setUp('websearch', { key: TVLY });
  const r = (await run('search_web', { query: 'render deploys', max_results: 3 })).body.result;
  assert.equal(r.results[0].link, 'https://render.com/docs'); assert.equal((await run('search_web', { query: '' })).status, 400);
  assert.ok(calls.filter((c) => c.host === 'api.tavily.com' && c.path === '/search').length >= 2);
  await noSecrets(me, room, TVLY);
});

test('Render: one service; status, deploys and logs are read; setting names but never values; keys in logs are hidden; nothing can change', async () => {
  const me = await ed();
  assert.equal((await me.post('/api/plugins/connect', { plugin: 'render', input: { service: 'srv-other1234567', key: RND } })).status, 404);
  assert.equal((await me.post('/api/plugins/connect', { plugin: 'render', input: { service: 'bad', key: RND } })).status, 400);
  const { room, run } = await setUp('render', { service: 'srv-abc12345678', key: RND });
  assert.equal((await run('service_status')).body.result.name, '2bot2');
  assert.equal((await run('list_deploys')).body.result.deploys[0].status, 'live');
  const lines = (await run('read_logs', { level: 'error' })).body.result.lines.join('\n');
  assert.match(lines, /started ok/); assert.ok(!lines.includes('rnd_') && !lines.includes('hunter2'), 'secrets in logs are hidden');
  const names = (await run('setting_names')).body.result;
  assert.deepEqual(names.names, ['APPLE_TEAM_ID', 'MUSICKIT_KEY_ID']); assert.ok(!JSON.stringify(names).includes('SECRETVALUE123'), 'no setting values');
  assert.ok(calls.filter((c) => c.host === 'api.render.com').every((c) => c.method === 'GET'), 'only reads');
  await noSecrets(me, room, RND);
});

test('Stripe: only a restricted key is accepted; balance, payments and payouts are read; no customer details; only reads', async () => {
  const me = await ed();
  assert.equal((await me.post('/api/plugins/connect', { plugin: 'stripe', input: { key: 'sk_live_' + 'x'.repeat(30) } })).status, 400);
  const { room, run } = await setUp('stripe', { key: RK });
  assert.equal((await run('balance')).body.result.available[0], '123.45 USD');
  const pay = (await run('recent_payments')).body.result; assert.equal(pay.payments[0].amount, '25.00 USD'); assert.ok(!JSON.stringify(pay).includes('buyer@example.com'));
  assert.equal((await run('recent_payouts')).body.result.payouts[0].status, 'paid');
  assert.ok(calls.filter((c) => c.host === 'api.stripe.com').every((c) => c.method === 'GET'));
  await noSecrets(me, room, RK);
});

test('Sentry: one project; errors and a stack are read; an error from another project is refused', async () => {
  const { room, me, run } = await setUp('sentry', { org: 'acme', project: 'room', key: SEN });
  assert.equal((await run('list_issues')).body.result.issues[0].count, '9');
  assert.match((await run('read_issue', { id: '77' })).body.result.stack[0], /app\.js:12 go/);
  assert.equal((await run('read_issue', { id: '88' })).status, 404); assert.equal((await run('read_issue', { id: 'abc' })).status, 400);
  assert.ok(calls.filter((c) => c.host === 'sentry.io').every((c) => c.method === 'GET'));
  await noSecrets(me, room, SEN);
});

test('Trello: one board; cards are read; adding a card or comment waits for the owner and only touches that board', async () => {
  const { room, me, run, approve } = await setUp('trello', { board: 'brd12345', apiKey: TKEY, token: TTOK });
  assert.equal((await run('list_cards')).body.result.cards[0].list, 'To do');
  assert.equal((await run('create_card', { list: 'to do', name: 'New card' })).body.status, 'pending');
  assert.equal(sent('api.trello.com', (c) => c.method === 'POST'), 0);
  assert.equal(await approve(), 'done'); assert.equal(sent('api.trello.com', (c) => c.method === 'POST'), 1);
  await run('add_comment', { id: 'c'.repeat(24), text: 'Looks good' }); assert.equal(await approve(), 'done');
  await run('add_comment', { id: 'd'.repeat(24), text: 'Nope' }); assert.notEqual(await approve(), 'done');
  await noSecrets(me, room, TKEY, TTOK);
});

test('Asana: one project; tasks are read; adding a task or comment waits for the owner and only touches that project', async () => {
  const { room, me, run, approve } = await setUp('asana', { project: '1200000001', key: ASA });
  assert.equal((await run('list_tasks')).body.result.tasks[0].name, 'Ship it');
  assert.equal((await run('create_task', { name: 'New task' })).body.status, 'pending'); assert.equal(sent('app.asana.com', (c) => c.method === 'POST'), 0);
  assert.equal(await approve(), 'done');
  await run('add_comment', { id: '555555', text: 'On it' }); assert.equal(await approve(), 'done');
  await run('add_comment', { id: '666666', text: 'Nope' }); assert.notEqual(await approve(), 'done');
  await noSecrets(me, room, ASA);
});

test('Slack: one channel; messages and a thread are read; posting waits for the owner and only ever goes to that channel', async () => {
  const me = await ed();
  assert.equal((await me.post('/api/plugins/connect', { plugin: 'slack', input: { channel: 'C9999999999', token: XOXB } })).status, 404);
  const { room, run, approve } = await setUp('slack', { channel: 'C0123456789', token: XOXB });
  assert.equal((await run('recent_messages')).body.result.messages[0].text, 'Ship Friday?');
  assert.equal((await run('read_thread', { id: '1700000000.000100' })).body.result.messages.length, 1);
  assert.equal((await run('post_message', { text: 'Summary: ship Friday', reply_to: '1700000000.000100' })).body.status, 'pending');
  assert.equal(sent('slack.com', (c) => c.path.includes('chat.postMessage')), 0);
  assert.equal(await approve(), 'done');
  const post = calls.find((c) => c.host === 'slack.com' && c.path.includes('chat.postMessage'));
  assert.equal(JSON.parse(post.body).channel, 'C0123456789'); assert.equal(JSON.parse(post.body).thread_ts, '1700000000.000100');
  await noSecrets(me, room, XOXB);
});

const hit = async (p, q) => (await fetch(base + '/api/plugins/oauth/callback?' + q, { redirect: 'manual', headers: { cookie: p.cookie() } })).headers.get('location');

test('Dropbox by sign-in: only its app folder, the token is renewed, reading runs and saving waits for the owner', async () => {
  const me = await ed();
  assert.equal((await me.post('/api/plugins/connect', { plugin: 'dropbox' })).status, 400, 'no way round the sign-in');
  const u = new URL((await me.post('/api/plugins/oauth/start', { plugin: 'dropbox' })).body.url);
  assert.equal(u.origin + u.pathname, 'https://www.dropbox.com/oauth2/authorize'); assert.equal(u.searchParams.get('token_access_type'), 'offline');
  assert.equal(u.searchParams.get('redirect_uri'), base + '/api/plugins/oauth/callback'); assert.equal(u.searchParams.get('client_id'), 'dbxkey');
  const state = u.searchParams.get('state');
  const other = person(); await other.post('/api/login', { email: 'other@example.com', password: 'correct horse' });
  assert.equal(await hit(other, `code=good&state=${state}`), '/?apps=failed');
  assert.equal(await hit(me, `code=bad&state=${state}`), '/?apps=failed');
  assert.equal(await hit(me, `code=good&state=${state}`), '/?apps=dropbox');
  const conn = (await me.get('/api/plugins')).body.connections.find((c) => c.plugin === 'dropbox');
  assert.equal(conn.name, 'Dropbox (Apps/2Bot2)');
  const { room, run, approve } = await setUp('dropbox', null, conn.id);
  await new Promise((r) => setTimeout(r, 5)); // the first token lasts a second in this pretend Dropbox
  assert.equal((await run('list_files')).body.result.files[0].name, 'plan.md');
  assert.ok(calls.some((c) => c.path === '/oauth2/token' && /grant_type=refresh_token/.test(c.body)), 'the token was renewed');
  assert.equal((await run('read_file', { path: 'plan.md' })).body.result.text, 'Plan text');
  assert.equal((await run('read_file', { path: '../secret.txt' })).status, 400);
  assert.equal((await run('read_file', { path: 'photo.png' })).status, 400);
  assert.equal((await run('save_file', { path: 'notes.md', text: 'Café notes' })).body.status, 'pending');
  assert.equal(sent('content.dropboxapi.com', (c) => c.path.endsWith('/upload')), 0);
  assert.equal(await approve(), 'done');
  const up = calls.find((c) => c.path.endsWith('/files/upload'));
  assert.equal(JSON.parse(up.headers['dropbox-api-arg']).mode, 'add', 'a save never overwrites'); assert.equal(up.body, 'Café notes');
  await noSecrets(me, room, 'dat1', 'dat2', 'drt1', 'dbxsecret');
});

test('Etsy by sign-in with a one-time proof: the shop and its listings are read, another shop\'s listing is refused, nothing can be changed', async () => {
  const me = await ed();
  const u = new URL((await me.post('/api/plugins/oauth/start', { plugin: 'etsy' })).body.url);
  assert.equal(u.origin + u.pathname, 'https://www.etsy.com/oauth/connect'); assert.equal(u.searchParams.get('scope'), 'shops_r listings_r'); assert.equal(u.searchParams.get('code_challenge_method'), 'S256');
  fake.challenge = u.searchParams.get('code_challenge');
  assert.equal(await hit(me, `code=good&state=${u.searchParams.get('state')}`), '/?apps=etsy');
  const conn = (await me.get('/api/plugins')).body.connections.find((c) => c.plugin === 'etsy');
  assert.equal(conn.name, 'Etsy (EdFolds)');
  const { room, run } = await setUp('etsy', null, conn.id);
  assert.equal((await run('shop_info')).body.result.sales, 21);
  assert.equal((await run('list_listings')).body.result.listings[0].price, '25.00 USD');
  assert.equal((await run('read_listing', { id: 42 })).body.result.description, 'Hand folded');
  assert.equal((await run('read_listing', { id: 43 })).status, 404);
  assert.ok((await me.get(`/api/rooms/${room}/plugins`)).body.enabled[0].tools.every((t) => t.kind === 'read'));
  await noSecrets(me, room, '555.tok1', '555.ref1', 'etsysecret');
});

test('sign-in apps are not listed until their key and secret are set', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-plugin-apps2-'));
  const a2 = createApp({ port: 0, dataDir: dir, mail: null, log: () => {}, adminEmails: 'ed@example.com', masterKey: crypto.randomBytes(32).toString('base64'), pluginFetch: fake });
  const b2 = `http://127.0.0.1:${await a2.listen()}`;
  try {
    const r = await fetch(b2 + '/api/signup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'ed@example.com', name: 'Ed', password: 'correct horse' }) });
    const cookie = r.headers.get('set-cookie').split(';')[0];
    const ids = (await (await fetch(b2 + '/api/plugins', { headers: { cookie } })).json()).catalog.map((p) => p.id);
    assert.ok(ids.includes('folder') && ids.includes('figma') && ids.includes('slack'));
    assert.ok(!ids.includes('dropbox') && !ids.includes('etsy'));
    assert.equal((await fetch(b2 + '/api/plugins/oauth/start', { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ plugin: 'dropbox' }) })).status, 404);
  } finally { await a2.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
