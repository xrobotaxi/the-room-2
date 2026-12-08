// More room plugins: the room's own folder, and Figma, Shopify, Notion, Airtable, Linear, Slack, Dropbox and Etsy.
// Same rules as every plugin (see plugins.js): reading runs at once, anything that changes something waits for the
// room owner, and each connection reaches one thing only (one file, one store, one page, one base, one team,
// one channel, one app folder, one shop). Nothing here can spend money, agree to terms or create an account.
import crypto from 'node:crypto';

export function moreApps({ callApp, fail, one, text, PluginError }) {
  const none = { type: 'object', properties: {}, additionalProperties: false };
  const str = (max) => ({ type: 'string', maxLength: max });
  const need = (v, max, msg) => { const s = text(v, max); if (!s) fail(400, 'bad_args', msg); return s; };
  const by = (env) => `(From ${env.byName} in 2Bot2, approved by the owner.)`;

  // ---- Room folder: files kept inside 2Bot2 for this room. No outside app, nothing to sign in to. ----
  const FILE_RE = /^[A-Za-z0-9][A-Za-z0-9 ._()-]{0,78}[A-Za-z0-9)]$/;
  const FILE_MAX = 60_000, FILES_MAX = 40, VERSIONS_MAX = 10;
  const fileName = (v) => { const s = one(v, 80); if (!FILE_RE.test(s) || s.includes('..')) fail(400, 'bad_args', 'Give the file a simple name, for example plan.md. Letters, numbers, spaces, dots and dashes only.'); return s; };
  const latest = (env, name) => env.db.get('SELECT name, version, text, by_name, at FROM plugin_room_files WHERE room_id = ? AND name = ? COLLATE NOCASE ORDER BY version DESC LIMIT 1', env.roomId, name);
  const FOLDER = {
    id: 'folder', name: 'Room folder', blurb: 'A shared folder inside this room. AIs can read the files in it. Saving or deleting a file waits for your OK. Nothing leaves 2Bot2.',
    tools: [
      { name: 'list_files', kind: 'read', description: 'List the files in this room\'s folder, with who saved each one and its version number.', schema: none,
        run: (env) => ({ files: env.db.all(`SELECT f.name, f.version, f.by_name AS saved_by, f.at, LENGTH(f.text) AS characters FROM plugin_room_files f
          JOIN (SELECT name, MAX(version) AS v FROM plugin_room_files WHERE room_id = ? GROUP BY name) m ON m.name = f.name AND m.v = f.version WHERE f.room_id = ? ORDER BY f.at DESC`, env.roomId, env.roomId) }),
        show: (r) => (r.files.length ? r.files.map((f) => `${f.name} (v${f.version})`).join(' · ') : 'The folder is empty') },
      { name: 'read_file', kind: 'read', description: 'Read one file from the room folder. Gives the newest version unless you ask for an older one.',
        schema: { type: 'object', properties: { name: str(80), version: { type: 'integer' } }, required: ['name'], additionalProperties: false },
        check: (a) => ({ name: fileName(a?.name), version: Number.isInteger(a?.version) && a.version > 0 ? a.version : 0 }),
        run: (env, a) => {
          const f = a.version ? env.db.get('SELECT name, version, text, by_name, at FROM plugin_room_files WHERE room_id = ? AND name = ? COLLATE NOCASE AND version = ?', env.roomId, a.name, a.version) : latest(env, a.name);
          if (!f) fail(404, 'no_file', 'There is no such file in the room folder.');
          return { name: f.name, version: f.version, saved_by: f.by_name, at: f.at, text: f.text };
        },
        show: (r) => `${r.name} v${r.version} (${r.text.length} characters)` },
      { name: 'save_file', kind: 'write', description: 'Save a text file in the room folder. Saving under a name that exists adds a new version; the older versions are kept.',
        schema: { type: 'object', properties: { name: str(80), text: str(FILE_MAX) }, required: ['name', 'text'], additionalProperties: false },
        check: (a) => ({ name: fileName(a?.name), text: need(a?.text, FILE_MAX, 'Give the file some text.') }),
        run: (env, a) => {
          const have = latest(env, a.name);
          if (!have && env.db.get('SELECT COUNT(DISTINCT name) AS n FROM plugin_room_files WHERE room_id = ?', env.roomId).n >= FILES_MAX) fail(409, 'folder_full', `The room folder is full (${FILES_MAX} files). Delete one first.`);
          const name = have ? have.name : a.name, version = have ? have.version + 1 : 1;
          env.db.run('INSERT INTO plugin_room_files (room_id, name, version, text, by_name, at) VALUES (?, ?, ?, ?, ?, ?)', env.roomId, name, version, a.text, env.byName, env.now());
          env.db.run('DELETE FROM plugin_room_files WHERE room_id = ? AND name = ? AND version <= ?', env.roomId, name, version - VERSIONS_MAX);
          return { saved: true, name, version };
        },
        show: (r) => `Saved ${r.name} (v${r.version})` },
      { name: 'delete_file', kind: 'write', description: 'Delete a file and all its versions from the room folder.',
        schema: { type: 'object', properties: { name: str(80) }, required: ['name'], additionalProperties: false },
        check: (a) => ({ name: fileName(a?.name) }),
        run: (env, a) => { const have = latest(env, a.name); if (!have) fail(404, 'no_file', 'There is no such file in the room folder.'); env.db.run('DELETE FROM plugin_room_files WHERE room_id = ? AND name = ?', env.roomId, have.name); return { deleted: true, name: have.name }; },
        show: (r) => `Deleted ${r.name}` },
    ],
  };

  // ---- Figma: one file. Reading its pages, frames, text and comments; adding a comment waits for the owner. ----
  const fig = (env, path, opts = {}) => callApp(env, 'Figma', 'https://api.figma.com/v1' + path, { ...opts, headers: { 'x-figma-token': env.secret.token } });
  const figKey = (v) => { const s = String(v ?? '').trim(); const m = s.match(/figma\.com\/(?:design|file|board|proto)\/([A-Za-z0-9]{10,40})/) || s.match(/^([A-Za-z0-9]{10,40})$/); if (!m) fail(400, 'bad_file', 'Paste the link to the Figma file.'); return m[1]; };
  const figNode = (v) => { const s = String(v ?? '').trim().replace(/-/g, ':'); if (!/^\d{1,8}:\d{1,8}$/.test(s)) fail(400, 'bad_args', 'Give the frame id, for example 12:34. list_pages shows them.'); return s; };
  function figText(node, out = [], depth = 0) { // the words on a frame, in order, with the layer names around them
    if (!node || out.length >= 200) return out;
    if (node.type === 'TEXT' && node.characters) out.push(one(node.characters, 400));
    else if (depth > 0 && depth < 3 && node.name && ['FRAME', 'COMPONENT', 'INSTANCE', 'SECTION', 'GROUP'].includes(node.type)) out.push(`[${one(node.name, 60)}]`);
    for (const c of node.children || []) figText(c, out, depth + 1);
    return out;
  }
  const FIGMA = {
    id: 'figma', name: 'Figma', blurb: 'One Figma file. AIs can read its pages, frames, text and comments, and get a picture of a frame. Adding a comment waits for your OK.',
    steps: ['In Figma, click your name at the top left, then Settings, then the Security tab.', 'Under Personal access tokens, click Generate new token. Give it a name such as 2Bot2.', 'Set File content to Read, and Comments to Read and write. Leave everything else off.', 'Click Generate token and copy it (it starts with figd_). Figma shows it once.', 'Open the file you want to share, click Share, then Copy link. Paste both below.', 'Good to know: Figma tokens stop working after at most 90 days, and Figma\'s free plan allows only a few file reads a month this way.'],
    needs: [{ key: 'file', label: 'Link to the Figma file', example: 'https://www.figma.com/design/…' }, { key: 'token', label: 'Figma personal access token', secret: true }],
    async connect(input, fetch) {
      const key = figKey(input?.file), token = String(input?.token ?? '').trim();
      if (!/^figd_[A-Za-z0-9_-]{20,300}$/.test(token)) fail(400, 'bad_token', 'That does not look like a Figma token. It starts with figd_.');
      const f = await fig({ fetch, secret: { token } }, `/files/${key}?depth=1`);
      return { secret: { token }, meta: { key, label: one(f.name, 80) || key } };
    },
    tools: [
      { name: 'list_pages', kind: 'read', description: 'List the pages in the Figma file and the frames on each page, with their ids.', schema: none,
        run: async (env) => { const f = await fig(env, `/files/${env.meta.key}?depth=2`); return { file: one(f.name, 80), last_changed: f.lastModified,
          pages: (f.document?.children || []).slice(0, 30).map((p) => ({ id: p.id, name: one(p.name, 80), frames: (p.children || []).slice(0, 40).map((c) => ({ id: c.id, name: one(c.name, 80), type: c.type })) })) }; },
        show: (r) => `${r.file}: ${r.pages.map((p) => `${p.name} (${p.frames.length})`).join(' · ')}` },
      { name: 'read_frame', kind: 'read', description: 'Read the words and layer names on one frame, by its id. Pick a single screen, not a whole page.',
        schema: { type: 'object', properties: { frame_id: str(20) }, required: ['frame_id'], additionalProperties: false },
        check: (a) => ({ frame_id: figNode(a?.frame_id) }),
        run: async (env, a) => { const r = await fig(env, `/files/${env.meta.key}/nodes?ids=${encodeURIComponent(a.frame_id)}&depth=6`); const n = r.nodes?.[a.frame_id]?.document; if (!n) fail(404, 'app_missing', 'Figma has no frame with that id in this file.');
          const box = n.absoluteBoundingBox; return { id: n.id, name: one(n.name, 80), type: n.type, size: box ? `${Math.round(box.width)} x ${Math.round(box.height)}` : null, contents: figText(n) }; },
        show: (r) => `${r.name} (${r.contents.length} lines)` },
      { name: 'frame_picture', kind: 'read', description: 'Get a link to a picture (PNG) of one frame, by its id. The link works for a short time.',
        schema: { type: 'object', properties: { frame_id: str(20) }, required: ['frame_id'], additionalProperties: false },
        check: (a) => ({ frame_id: figNode(a?.frame_id) }),
        run: async (env, a) => { const r = await fig(env, `/images/${env.meta.key}?ids=${encodeURIComponent(a.frame_id)}&format=png&scale=1`); const link = r.images?.[a.frame_id]; if (!link) fail(404, 'app_missing', 'Figma could not make a picture of that frame.'); return { frame_id: a.frame_id, link }; },
        show: (r) => r.link },
      { name: 'list_comments', kind: 'read', description: 'List the latest comments on the Figma file.', schema: none,
        run: async (env) => ({ comments: ((await fig(env, `/files/${env.meta.key}/comments`)).comments || []).slice(-30).reverse().map((c) => ({ id: c.id, by: c.user?.handle, at: c.created_at, done: Boolean(c.resolved_at), reply_to: c.parent_id || null, frame_id: c.client_meta?.node_id || null, text: text(c.message, 800) })) }),
        show: (r) => `${r.comments.length} comments` },
      { name: 'add_comment', kind: 'write', description: 'Add a comment to the Figma file. Give frame_id to pin it to a frame, or reply_to to answer a comment.',
        schema: { type: 'object', properties: { text: str(2000), frame_id: str(20), reply_to: str(30) }, required: ['text'], additionalProperties: false },
        check: (a) => ({ text: need(a?.text, 2000, 'Write the comment.'), frame_id: a?.frame_id ? figNode(a.frame_id) : '', reply_to: /^\d{1,20}$/.test(String(a?.reply_to ?? '')) ? String(a.reply_to) : '' }),
        run: async (env, a) => { const c = await fig(env, `/files/${env.meta.key}/comments`, { method: 'POST', body: { message: `${a.text}\n\n${by(env)}`, ...(a.reply_to ? { comment_id: a.reply_to } : a.frame_id ? { client_meta: { node_id: a.frame_id, node_offset: { x: 0, y: 0 } } } : {}) } }); return { posted: true, id: c.id }; },
        show: () => 'Comment posted' },
    ],
  };

  // ---- Shopify: one store, reading only. Products, stock and orders, without any customer details. ----
  const SHOP_RE = /^[a-z0-9][a-z0-9-]{0,60}\.myshopify\.com$/;
  const SHOP_API = '2026-07';
  async function shopToken(env) { // a Dev Dashboard app: the client id and secret are swapped for a token that lasts a day
    const s = env.secret;
    if (s.access && s.exp > env.now() + 120_000) return s.access;
    let res;
    try { res = await env.fetch(`https://${env.meta.shop}/admin/oauth/access_token`, { method: 'POST', timeoutMs: 15_000, headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: s.id, client_secret: s.secret }).toString() }); }
    catch { fail(502, 'app_down', 'Shopify could not be reached. Try again in a moment.'); }
    let j = {}; try { j = JSON.parse(res.text); } catch { /* handled below */ }
    if (res.status !== 200 || !j.access_token) fail(502, 'app_auth', 'Shopify did not accept the client id and secret for that store. The app has to be made in the same Shopify organization as the store, and installed on it.');
    const next = { ...s, access: j.access_token, exp: env.now() + (Number(j.expires_in) || 3600) * 1000, scope: String(j.scope || '') };
    env.saveSecret?.(next); env.secret = next;
    return next.access;
  }
  async function shopQ(env, query, variables = {}) {
    const r = await callApp(env, 'Shopify', `https://${env.meta.shop}/admin/api/${SHOP_API}/graphql.json`, { method: 'POST', body: { query, variables }, headers: { 'x-shopify-access-token': await shopToken(env) } });
    if (r.errors?.length) fail(/access|scope/i.test(JSON.stringify(r.errors)) ? 404 : 502, 'app_error', /access|scope/i.test(JSON.stringify(r.errors)) ? 'Shopify says this connection is not allowed to read that. Check the app has read access to products, inventory and orders.' : 'Shopify could not answer that.');
    return r.data || {};
  }
  // A change. Shopify answers a missing permission as an error, and a refused change as userErrors: both become plain words.
  // The day-long token is thrown away and fetched again once on a permission error, since it may predate a newly added permission.
  async function shopM(env, query, variables, field, need) {
    const once = async () => callApp(env, 'Shopify', `https://${env.meta.shop}/admin/api/${SHOP_API}/graphql.json`, { method: 'POST', body: { query, variables }, headers: { 'x-shopify-access-token': await shopToken(env) } });
    const denied = (r) => r.errors?.length && /access|scope|denied/i.test(JSON.stringify(r.errors));
    let r = await once();
    if (denied(r)) { const fresh = { ...env.secret, access: null, exp: 0 }; env.saveSecret?.(fresh); env.secret = fresh; r = await once(); }
    if (denied(r)) fail(403, 'app_scope', `Shopify says this app is not allowed to do that. In the Shopify Dev Dashboard add ${need} to the 2Bot2 app's access, release the new version and install it on the store again.`);
    if (r.errors?.length) fail(502, 'app_error', 'Shopify could not do that.');
    const out = r.data?.[field], errs = out?.userErrors || [];
    if (errs.length) fail(422, 'app_refused', 'Shopify refused: ' + one(errs.map((e) => e.message).join(' '), 200));
    return out || {};
  }
  const shopId = (v) => { const id = String(v ?? '').trim().split('/').pop(); if (!/^\d{5,25}$/.test(id)) fail(400, 'bad_args', 'Give the product id from list_products.'); return id; };
  const VARIANTS = 'variants(first: 30) { nodes { id title price inventoryQuantity inventoryItem { id tracked inventoryLevels(first: 3) { nodes { location { id name } quantities(names: ["available"]) { quantity } } } } } }';
  // The one variant a change is about: the only one, or the one named.
  async function shopVariant(env, a, withStock = false) {
    let p;
    try { p = (await shopQ(env, `query($id: ID!) { product(id: $id) { id title ${withStock ? VARIANTS : 'variants(first: 30) { nodes { id title price } }'} } }`, { id: `gid://shopify/Product/${a.id}` })).product; }
    catch (e) { if (withStock && e instanceof PluginError && /not allowed/.test(e.message)) fail(403, 'app_scope', "Shopify says this app is not allowed to see where stock is kept. In the Shopify Dev Dashboard add read_locations and write_inventory to the 2Bot2 app's access, release the new version and install it on the store again."); throw e; }
    if (!p) fail(404, 'app_missing', 'Shopify has no product with that id.');
    const vs = p.variants?.nodes || [], want = a.variant.toLowerCase();
    const v = want ? vs.find((x) => String(x.title || '').toLowerCase() === want) : (vs.length === 1 ? vs[0] : null);
    if (!v) fail(400, 'bad_args', want ? `That product has no variant called "${a.variant}". It has: ${vs.map((x) => x.title).join(', ')}.` : `That product has ${vs.length} variants. Say which one in variant: ${vs.map((x) => x.title).join(', ')}.`);
    return { p, v };
  }
  // A product description comes as HTML. Paragraphs and line breaks become new lines, so two paragraphs do not run together.
  const htmlText = (h) => String(h || '').replace(/<\s*br\s*\/?>/gi, '\n').replace(/<\/\s*(p|div|li|h[1-6])\s*>/gi, '\n\n').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  const money = (m) => (m ? `${m.amount} ${m.currencyCode}` : null);
  const prodOut = (p) => ({ id: String(p.id || '').split('/').pop(), title: one(p.title, 120), status: p.status, in_stock: p.totalInventory, price_from: money(p.priceRangeV2?.minVariantPrice), type: one(p.productType, 60), vendor: one(p.vendor, 60) });
  const SHOPIFY = {
    id: 'shopify', name: 'Shopify', blurb: 'One Shopify store. AIs can see products, stock levels and recent orders. If you switch changes on, they can ask to edit a product, a price or a stock number, and each one waits for your OK. No customer details, and nothing about orders, refunds or payments can be changed.',
    steps: ['Signed in as the store owner, open the Shopify Dev Dashboard (dev.shopify.com/dashboard) and click Create app. Name it 2Bot2.', 'In the app\'s access settings, add these three and nothing else: read_products, read_inventory, read_orders.', 'Only if you want your AIs to be able to ask to make changes: also add write_products, write_inventory and read_locations.', 'Release the version, then install the app on your store.', 'Open the app\'s Settings and copy the Client ID and the Client secret.', 'Paste them below with your store address (the one that ends in .myshopify.com).', 'Good to know: the app has to be made in the same Shopify organization as the store.'],
    needs: [{ key: 'shop', label: 'Store address', example: 'your-store.myshopify.com' }, { key: 'id', label: 'Client ID of your Shopify app' }, { key: 'secret', label: 'Client secret of your Shopify app', secret: true }],
    async connect(input, fetch) {
      const shop = String(input?.shop ?? '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, ''), id = String(input?.id ?? '').trim(), secret = String(input?.secret ?? '').trim();
      if (!SHOP_RE.test(shop)) fail(400, 'bad_shop', 'Write the store address as your-store.myshopify.com.');
      if (!/^[A-Za-z0-9]{20,64}$/.test(id) || !/^[A-Za-z0-9_-]{20,120}$/.test(secret)) fail(400, 'bad_token', 'That does not look like a Shopify client ID and client secret.');
      const env = { fetch, now: Date.now, secret: { id, secret }, meta: { shop } };
      const d = await shopQ(env, '{ shop { name } }');
      return { secret: env.secret, meta: { shop, label: one(d.shop?.name, 80) || shop } };
    },
    tools: [
      { name: 'list_products', kind: 'read', description: 'List products in the store, newest first. search narrows it, for example a word from the title.',
        schema: { type: 'object', properties: { search: str(100) }, additionalProperties: false },
        check: (a) => ({ search: one(a?.search, 100).replace(/["\\]/g, '') }),
        run: async (env, a) => ({ products: ((await shopQ(env, 'query($q: String) { products(first: 25, query: $q, sortKey: UPDATED_AT, reverse: true) { nodes { id title status totalInventory productType vendor priceRangeV2 { minVariantPrice { amount currencyCode } } } } }', { q: a.search || null })).products?.nodes || []).map(prodOut) }),
        show: (r) => (r.products.length ? `${r.products.length} products: ${r.products.slice(0, 6).map((p) => p.title).join(', ')}` : 'No products') },
      { name: 'read_product', kind: 'read', description: 'Read one product: its description, options and each variant with price and stock.',
        schema: { type: 'object', properties: { id: str(30) }, required: ['id'], additionalProperties: false },
        check: (a) => { const id = String(a?.id ?? '').trim().split('/').pop(); if (!/^\d{5,25}$/.test(id)) fail(400, 'bad_args', 'Give the product id from list_products.'); return { id }; },
        run: async (env, a) => { const p = (await shopQ(env, 'query($id: ID!) { product(id: $id) { id title status totalInventory productType vendor tags descriptionHtml priceRangeV2 { minVariantPrice { amount currencyCode } } variants(first: 30) { nodes { title sku price inventoryQuantity } } } }', { id: `gid://shopify/Product/${a.id}` })).product;
          if (!p) fail(404, 'app_missing', 'Shopify has no product with that id.');
          return { ...prodOut(p), tags: (p.tags || []).slice(0, 20), description: text(htmlText(p.descriptionHtml), 2500), variants: (p.variants?.nodes || []).map((v) => ({ name: one(v.title, 80), sku: one(v.sku, 60), price: v.price, in_stock: v.inventoryQuantity })) }; },
        show: (r) => `${r.title} (${r.variants.length} variants)` },
      { name: 'low_stock', kind: 'read', description: 'List products with few left in stock. at_or_below is the number to count as low (5 if left out).',
        schema: { type: 'object', properties: { at_or_below: { type: 'integer' } }, additionalProperties: false },
        check: (a) => ({ at_or_below: Number.isInteger(a?.at_or_below) && a.at_or_below >= 0 && a.at_or_below <= 10_000 ? a.at_or_below : 5 }),
        run: async (env, a) => ({ at_or_below: a.at_or_below, products: ((await shopQ(env, 'query($q: String) { products(first: 40, query: $q, sortKey: INVENTORY_TOTAL) { nodes { id title status totalInventory productType vendor priceRangeV2 { minVariantPrice { amount currencyCode } } } } }', { q: `status:active inventory_total:<=${a.at_or_below}` })).products?.nodes || []).map(prodOut) }),
        show: (r) => (r.products.length ? `${r.products.length} low: ${r.products.slice(0, 6).map((p) => `${p.title} (${p.in_stock})`).join(', ')}` : 'Nothing is low') },
      { name: 'recent_orders', kind: 'read', description: 'List the latest orders: number, date, total, payment and shipping state, and the items. No customer names or addresses.', schema: none,
        run: async (env) => ({ orders: ((await shopQ(env, '{ orders(first: 20, sortKey: CREATED_AT, reverse: true) { nodes { name createdAt displayFinancialStatus displayFulfillmentStatus currentTotalPriceSet { shopMoney { amount currencyCode } } lineItems(first: 10) { nodes { title quantity } } } } }')).orders?.nodes || [])
          .map((o) => ({ order: o.name, at: o.createdAt, total: money(o.currentTotalPriceSet?.shopMoney), payment: o.displayFinancialStatus, shipping: o.displayFulfillmentStatus, items: (o.lineItems?.nodes || []).map((l) => `${l.quantity} x ${one(l.title, 80)}`) })) }),
        show: (r) => `${r.orders.length} orders` },
      // Changes. Offered to AIs only while the owner has changes switched on for this app, and each one waits for approval. Nothing here touches orders, refunds, customers or payments.
      { name: 'edit_product', kind: 'write', description: 'Change a product\'s title, description, tags, or whether it is active or a draft. Give only what should change.',
        schema: { type: 'object', properties: { id: str(30), title: str(200), description: str(5000), tags: { type: 'array', items: str(60), maxItems: 30 }, status: { type: 'string', enum: ['active', 'draft'] } }, required: ['id'], additionalProperties: false },
        check: (a) => { const out = { id: shopId(a?.id) };
          if (a?.title !== undefined) { out.title = one(a.title, 200); if (!out.title) fail(400, 'bad_args', 'The title cannot be empty.'); }
          if (a?.description !== undefined) out.description = text(a.description, 5000);
          if (a?.tags !== undefined) { if (!Array.isArray(a.tags) || a.tags.length > 30) fail(400, 'bad_args', 'Give tags as a list of up to 30 words.'); out.tags = a.tags.map((t) => one(t, 60)).filter(Boolean); }
          if (a?.status !== undefined) { if (!['active', 'draft'].includes(a.status)) fail(400, 'bad_args', 'Status is active or draft.'); out.status = a.status; }
          if (Object.keys(out).length < 2) fail(400, 'bad_args', 'Say what to change: title, description, tags or status.');
          return out; },
        run: async (env, a) => { const esc = (t) => t.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
          const product = { id: `gid://shopify/Product/${a.id}`, ...(a.title !== undefined ? { title: a.title } : {}), ...(a.tags !== undefined ? { tags: a.tags } : {}), ...(a.status !== undefined ? { status: a.status.toUpperCase() } : {}),
            ...(a.description !== undefined ? { descriptionHtml: a.description.split(/\n{2,}/).map((para) => `<p>${esc(para).replace(/\n/g, '<br>')}</p>`).join('') } : {}) };
          const r = await shopM(env, 'mutation($product: ProductUpdateInput!) { productUpdate(product: $product) { product { id title status } userErrors { field message } } }', { product }, 'productUpdate', 'write_products');
          return { changed: Object.keys(a).filter((k) => k !== 'id'), id: a.id, title: one(r.product?.title, 120), status: r.product?.status }; },
        show: (r) => `Changed ${r.changed.join(', ')} on ${r.title}` },
      { name: 'set_price', kind: 'write', description: 'Change the price of a product. If it has more than one variant, say which in variant (its name from read_product).',
        schema: { type: 'object', properties: { id: str(30), price: { type: 'number' }, variant: str(80) }, required: ['id', 'price'], additionalProperties: false },
        check: (a) => { const price = Number(a?.price); if (!Number.isFinite(price) || price < 0 || price > 1_000_000) fail(400, 'bad_args', 'Give the price as a number, for example 19.99.'); return { id: shopId(a?.id), price: price.toFixed(2), variant: one(a?.variant, 80) }; },
        run: async (env, a) => { const { p, v } = await shopVariant(env, a);
          await shopM(env, 'mutation($productId: ID!, $variants: [ProductVariantsBulkInput!]!) { productVariantsBulkUpdate(productId: $productId, variants: $variants) { productVariants { id price } userErrors { field message } } }', { productId: p.id, variants: [{ id: v.id, price: a.price }] }, 'productVariantsBulkUpdate', 'write_products');
          return { id: a.id, title: one(p.title, 120), variant: one(v.title, 80), was: v.price, now: a.price }; },
        show: (r) => `${r.title}: price ${r.was} → ${r.now}` },
      { name: 'set_stock', kind: 'write', description: 'Set how many of a product are in stock. If it has more than one variant, say which in variant. Works for products kept at one location.',
        schema: { type: 'object', properties: { id: str(30), in_stock: { type: 'integer' }, variant: str(80) }, required: ['id', 'in_stock'], additionalProperties: false },
        check: (a) => { if (!Number.isInteger(a?.in_stock) || a.in_stock < 0 || a.in_stock > 1_000_000) fail(400, 'bad_args', 'Give in_stock as a whole number, 0 or more.'); return { id: shopId(a?.id), in_stock: a.in_stock, variant: one(a?.variant, 80) }; },
        run: async (env, a) => { const { p, v } = await shopVariant(env, a, true), item = v.inventoryItem, levels = item?.inventoryLevels?.nodes || [];
          if (!item?.tracked) fail(409, 'app_refused', 'Shopify is not tracking stock for that product, so there is no number to set. Turn on "Track quantity" for it in Shopify first.');
          if (levels.length !== 1) fail(409, 'app_refused', levels.length ? 'That product is stocked at more than one location. Set its stock in Shopify.' : 'That product is not stocked at any location yet. Set it up in Shopify first.');
          const was = levels[0].quantities?.[0]?.quantity ?? null;
          // changeFromQuantity makes Shopify refuse if the number moved since it was read, so a sale in between is never overwritten.
          await shopM(env, 'mutation($input: InventorySetQuantitiesInput!, $key: String!) { inventorySetQuantities(input: $input) @idempotent(key: $key) { userErrors { field message } } }',
            { input: { name: 'available', reason: 'correction', quantities: [{ inventoryItemId: item.id, locationId: levels[0].location.id, quantity: a.in_stock, changeFromQuantity: was }] }, key: `2bot2-${a.id}-${env.now()}-${Math.random().toString(36).slice(2, 10)}` }, 'inventorySetQuantities', 'write_inventory and read_locations');
          return { id: a.id, title: one(p.title, 120), variant: one(v.title, 80), was, now: a.in_stock, location: one(levels[0].location?.name, 80) }; },
        show: (r) => `${r.title}: stock ${r.was ?? '?'} → ${r.now}` },
    ],
  };

  // ---- Notion: one page (and what is under it). Reading it; adding to the end of it waits for the owner. ----
  const notion = (env, path, opts = {}) => callApp(env, 'Notion', 'https://api.notion.com/v1' + path, { ...opts, headers: { authorization: 'Bearer ' + env.secret.token, 'notion-version': '2022-06-28' } });
  const notionId = (v) => { const m = String(v ?? '').trim().split(/[?#]/)[0].replace(/-/g, '').match(/([0-9a-f]{32})$/i); if (!m) fail(400, 'bad_page', 'Paste the link to the Notion page.'); return m[1].toLowerCase(); };
  const rich = (r) => (r || []).map((x) => x.plain_text || '').join('');
  const blockLine = (b) => { const t = b[b.type]; const s = rich(t?.rich_text); const mark = { heading_1: '# ', heading_2: '## ', heading_3: '### ', bulleted_list_item: '- ', numbered_list_item: '1. ', to_do: t?.checked ? '[x] ' : '[ ] ', quote: '> ' }[b.type] || '';
    return b.type === 'child_page' ? `(page) ${one(t?.title, 120)} — id ${b.id.replace(/-/g, '')}` : s ? mark + s : ''; };
  const notionTitle = (p) => one(rich(Object.values(p.properties || {}).find((x) => x.type === 'title')?.title), 120) || 'Untitled';
  async function notionInside(env, id) { // only the connected page and the pages directly under it can be read
    if (id === env.meta.page) return;
    const p = await notion(env, `/pages/${id}`);
    if (String(p.parent?.page_id || '').replace(/-/g, '') !== env.meta.page) fail(404, 'app_missing', 'That page is not under the page this room is connected to.');
  }
  const NOTION = {
    id: 'notion', name: 'Notion', blurb: 'One Notion page and the pages right under it. AIs can read them. Adding text to the end of the page waits for your OK.',
    steps: ['Open notion.so/profile/integrations and click New integration. Name it 2Bot2 and choose Internal.', 'Under Capabilities, tick Read content and Insert content. Leave the rest off.', 'Copy the Internal Integration Secret (it starts with ntn_).', 'Open the page you want to share. Click the three dots at the top right, then Connections, and add 2Bot2.', 'Click Share, then Copy link, and paste both below.'],
    needs: [{ key: 'page', label: 'Link to the Notion page', example: 'https://www.notion.so/…' }, { key: 'token', label: 'Notion integration secret', secret: true }],
    async connect(input, fetch) {
      const page = notionId(input?.page), token = String(input?.token ?? '').trim();
      if (!/^(ntn_|secret_)[A-Za-z0-9_-]{20,300}$/.test(token)) fail(400, 'bad_token', 'That does not look like a Notion integration secret. It starts with ntn_.');
      const p = await notion({ fetch, secret: { token } }, `/pages/${page}`);
      return { secret: { token }, meta: { page, label: notionTitle(p) } };
    },
    tools: [
      { name: 'read_page', kind: 'read', description: 'Read the connected Notion page as text. Give page_id to read one of the pages listed under it instead.',
        schema: { type: 'object', properties: { page_id: str(40) }, additionalProperties: false },
        check: (a) => ({ page_id: a?.page_id ? notionId(a.page_id) : '' }),
        run: async (env, a) => { const id = a.page_id || env.meta.page; await notionInside(env, id);
          const p = await notion(env, `/pages/${id}`); const b = await notion(env, `/blocks/${id}/children?page_size=100`);
          return { title: notionTitle(p), last_changed: p.last_edited_time, text: (b.results || []).map(blockLine).filter(Boolean).join('\n').slice(0, 12_000), more: Boolean(b.has_more) }; },
        show: (r) => `${r.title} (${r.text.length} characters)` },
      { name: 'add_to_page', kind: 'write', description: 'Add text to the end of the connected Notion page. Each line becomes a paragraph; a line starting with "- " becomes a bullet, "# " a heading.',
        schema: { type: 'object', properties: { text: str(6000) }, required: ['text'], additionalProperties: false },
        check: (a) => ({ text: need(a?.text, 6000, 'Write what to add.') }),
        run: async (env, a) => {
          const lines = [...a.text.split('\n').map((l) => l.trimEnd()).filter((l) => l.trim()), by(env)].slice(0, 90);
          const children = lines.map((l) => { const [type, s] = l.startsWith('# ') ? ['heading_2', l.slice(2)] : l.startsWith('- ') ? ['bulleted_list_item', l.slice(2)] : ['paragraph', l];
            return { object: 'block', type, [type]: { rich_text: [{ type: 'text', text: { content: s.slice(0, 1900) } }] } }; });
          await notion(env, `/blocks/${env.meta.page}/children`, { method: 'PATCH', body: { children } });
          return { added: true, lines: lines.length - 1 };
        },
        show: (r) => `Added ${r.lines} lines` },
    ],
  };

  // ---- Airtable: one base. Reading its tables and rows; adding or changing a row waits for the owner. ----
  const air = (env, path, opts = {}) => callApp(env, 'Airtable', 'https://api.airtable.com/v0' + path, { ...opts, headers: { authorization: 'Bearer ' + env.secret.token } });
  const tableOf = (v) => { const s = one(v, 100); if (!s || /[\/\\?#]/.test(s)) fail(400, 'bad_args', 'Give the table name. list_tables shows them.'); return s; };
  const fieldsOf = (v) => { if (!v || typeof v !== 'object' || Array.isArray(v) || !Object.keys(v).length || Object.keys(v).length > 40) fail(400, 'bad_args', 'Give the fields as name and value pairs.');
    const out = {}; for (const [k, x] of Object.entries(v)) { const name = one(k, 100); if (!name) continue; out[name] = typeof x === 'string' ? text(x, 4000) : typeof x === 'number' || typeof x === 'boolean' ? x : Array.isArray(x) ? x.slice(0, 20).map((y) => one(y, 200)) : fail(400, 'bad_args', 'Field values must be text, a number, yes or no, or a list of words.'); }
    return out; };
  const cell = (v) => (v == null ? null : typeof v === 'string' ? text(v, 500) : typeof v === 'number' || typeof v === 'boolean' ? v : one(JSON.stringify(v), 300));
  const rowOut = (r) => ({ row_id: r.id, fields: Object.fromEntries(Object.entries(r.fields || {}).slice(0, 30).map(([k, v]) => [k, cell(v)])) });
  const AIRTABLE = {
    id: 'airtable', name: 'Airtable', blurb: 'One Airtable base. AIs can read its tables and rows. Adding or changing a row waits for your OK.',
    steps: ['Open airtable.com/create/tokens and click Create new token. Name it 2Bot2.', 'Add these scopes: data.records:read, data.records:write and schema.bases:read.', 'Under Access, add only the one base you want to share.', 'Click Create token and copy it (it starts with pat). Airtable shows it once.', 'Open the base. The base ID is the part of the address that starts with app. Paste both below.'],
    needs: [{ key: 'base', label: 'Base ID (starts with app)', example: 'appXXXXXXXXXXXXXX' }, { key: 'token', label: 'Airtable personal access token for that base', secret: true }],
    async connect(input, fetch) {
      const base = (String(input?.base ?? '').match(/app[A-Za-z0-9]{14}/) || [])[0], token = String(input?.token ?? '').trim();
      if (!base) fail(400, 'bad_base', 'Give the base ID. It starts with app and is in the address bar when the base is open.');
      if (!/^pat[A-Za-z0-9]{10,20}\.[A-Za-z0-9]{40,100}$/.test(token)) fail(400, 'bad_token', 'That does not look like an Airtable personal access token. It starts with pat.');
      const t = await air({ fetch, secret: { token } }, `/meta/bases/${base}/tables`);
      return { secret: { token }, meta: { base, label: `${(t.tables || []).length} tables` } };
    },
    tools: [
      { name: 'list_tables', kind: 'read', description: 'List the tables in the base and the fields in each.', schema: none,
        run: async (env) => ({ tables: ((await air(env, `/meta/bases/${env.meta.base}/tables`)).tables || []).slice(0, 30).map((t) => ({ name: one(t.name, 100), fields: (t.fields || []).slice(0, 40).map((f) => `${one(f.name, 60)} (${f.type})`) })) }),
        show: (r) => r.tables.map((t) => t.name).join(' · ') || 'No tables' },
      { name: 'list_rows', kind: 'read', description: 'List rows from one table (up to 30). search finds rows where any text contains those words.',
        schema: { type: 'object', properties: { table: str(100), search: str(100) }, required: ['table'], additionalProperties: false },
        check: (a) => ({ table: tableOf(a?.table), search: one(a?.search, 100) }),
        // Airtable has no "any field" search, so more rows are fetched and filtered here. Nothing the AI types becomes part of a formula.
        run: async (env, a) => { const rows = ((await air(env, `/${env.meta.base}/${encodeURIComponent(a.table)}?maxRecords=${a.search ? 100 : 30}`)).records || []).map(rowOut);
          const want = a.search.toLowerCase();
          return { table: a.table, rows: (want ? rows.filter((r) => JSON.stringify(r.fields).toLowerCase().includes(want)) : rows).slice(0, 30) }; },
        show: (r) => `${r.rows.length} rows from ${r.table}` },
      { name: 'add_row', kind: 'write', description: 'Add one row to a table. fields is the field names and their values.',
        schema: { type: 'object', properties: { table: str(100), fields: { type: 'object' } }, required: ['table', 'fields'], additionalProperties: false },
        check: (a) => ({ table: tableOf(a?.table), fields: fieldsOf(a?.fields) }),
        run: async (env, a) => { const r = await air(env, `/${env.meta.base}/${encodeURIComponent(a.table)}`, { method: 'POST', body: { fields: a.fields, typecast: true } }); return { added: true, row_id: r.id }; },
        show: () => 'Row added' },
      { name: 'change_row', kind: 'write', description: 'Change fields on one row. Give the row_id from list_rows and only the fields to change.',
        schema: { type: 'object', properties: { table: str(100), row_id: str(20), fields: { type: 'object' } }, required: ['table', 'row_id', 'fields'], additionalProperties: false },
        check: (a) => { const row_id = String(a?.row_id ?? '').trim(); if (!/^rec[A-Za-z0-9]{14}$/.test(row_id)) fail(400, 'bad_args', 'Give the row_id from list_rows.'); return { table: tableOf(a?.table), row_id, fields: fieldsOf(a?.fields) }; },
        run: async (env, a) => { await air(env, `/${env.meta.base}/${encodeURIComponent(a.table)}/${a.row_id}`, { method: 'PATCH', body: { fields: a.fields, typecast: true } }); return { changed: true, row_id: a.row_id }; },
        show: () => 'Row changed' },
    ],
  };

  // ---- Hugging Face: the public Hub. Searching models, datasets, Spaces and papers, and reading a model's card. No sign-in, nothing private, nothing that changes anything. ----
  const HUB = 'https://huggingface.co';
  const hubGet = (env, path, raw = false) => callApp(env, 'Hugging Face', HUB + path, { raw });
  const hubQ = (v) => { const s = one(v, 120); if (!s) fail(400, 'bad_args', 'Give some words to search for.'); return s; };
  const hubId = (v) => { const s = String(v ?? '').trim().replace(/^https?:\/\/huggingface\.co\/(?:datasets\/|spaces\/)?/, '').replace(/\/+$/, ''); if (!/^[A-Za-z0-9][\w.-]{0,95}\/[A-Za-z0-9][\w.-]{0,95}$/.test(s)) fail(400, 'bad_args', 'Give the name as owner/name, for example Qwen/Qwen3-8B.'); return s; };
  const hubRow = (kind) => (r) => ({ name: one(r.id, 200), likes: r.likes || 0, ...(kind === 'space' ? { sdk: r.sdk || null } : { downloads: r.downloads || 0 }), ...(r.pipeline_tag ? { task: r.pipeline_tag } : {}), tags: (r.tags || []).filter((t) => !/^(region|base_model|license):/.test(t)).slice(0, 8),
    link: `${HUB}/${kind === 'dataset' ? 'datasets/' : kind === 'space' ? 'spaces/' : ''}${r.id}` });
  const hubList = (kind, route) => async (env, a) => ({ results: (await hubGet(env, `/api/${route}?search=${encodeURIComponent(a.query)}&sort=${kind === 'space' ? 'likes' : 'downloads'}&direction=-1&limit=10${a.task && kind === 'model' ? '&pipeline_tag=' + encodeURIComponent(a.task) : ''}`)).slice(0, 10).map(hubRow(kind)) });
  const HUGGINGFACE = {
    id: 'huggingface', name: 'Hugging Face', blurb: 'The public Hugging Face Hub. AIs can search models, datasets, Spaces (small apps) and research papers, and read a model\'s description. Read only, public pages only, nothing to sign in to.',
    tools: [
      { name: 'search_models', kind: 'read', description: 'Search Hugging Face models by name or topic, most downloaded first. Give task (for example text-generation, text-to-image, automatic-speech-recognition) to narrow it.',
        schema: { type: 'object', properties: { query: str(120), task: str(60) }, required: ['query'], additionalProperties: false },
        check: (a) => ({ query: hubQ(a?.query), task: /^[a-z0-9-]{3,60}$/.test(String(a?.task ?? '')) ? a.task : '' }),
        run: hubList('model', 'models'), show: (r) => (r.results.length ? r.results.slice(0, 6).map((m) => m.name).join(' · ') : 'No models found') },
      { name: 'search_datasets', kind: 'read', description: 'Search Hugging Face datasets by name or topic, most downloaded first.',
        schema: { type: 'object', properties: { query: str(120) }, required: ['query'], additionalProperties: false },
        check: (a) => ({ query: hubQ(a?.query) }),
        run: hubList('dataset', 'datasets'), show: (r) => (r.results.length ? r.results.slice(0, 6).map((m) => m.name).join(' · ') : 'No datasets found') },
      { name: 'search_spaces', kind: 'read', description: 'Search Hugging Face Spaces (small apps people have published, such as demos and tools), most liked first.',
        schema: { type: 'object', properties: { query: str(120) }, required: ['query'], additionalProperties: false },
        check: (a) => ({ query: hubQ(a?.query) }),
        run: hubList('space', 'spaces'), show: (r) => (r.results.length ? r.results.slice(0, 6).map((m) => m.name).join(' · ') : 'No Spaces found') },
      { name: 'search_papers', kind: 'read', description: 'Search research papers on Hugging Face by topic. Gives the title, a short summary and a link.',
        schema: { type: 'object', properties: { query: str(120) }, required: ['query'], additionalProperties: false },
        check: (a) => ({ query: hubQ(a?.query) }),
        run: async (env, a) => ({ results: ((await hubGet(env, `/api/papers/search?q=${encodeURIComponent(a.query)}&limit=8`)) || []).slice(0, 8).map((r) => { const p = r.paper || r; return { id: one(p.id, 30), title: one(p.title, 300), summary: one(p.ai_summary || p.summary, 500), published: p.publishedAt || r.publishedAt || null, upvotes: p.upvotes || 0, link: `${HUB}/papers/${one(p.id, 30)}` }; }) }),
        show: (r) => (r.results.length ? r.results.slice(0, 4).map((m) => m.title).join(' · ') : 'No papers found') },
      { name: 'get_model', kind: 'read', description: 'Get details about one model (owner/name): what it is for, downloads, likes, license, and the start of its description page.',
        schema: { type: 'object', properties: { name: str(200) }, required: ['name'], additionalProperties: false },
        check: (a) => ({ name: hubId(a?.name) }),
        run: async (env, a) => { const m = await hubGet(env, `/api/models/${a.name}`); let card = ''; try { card = text(await hubGet(env, `/${a.name}/raw/main/README.md`, true), 3000); } catch { /* no description page */ }
          return { name: one(m.id, 200), task: m.pipeline_tag || null, library: m.library_name || null, downloads: m.downloads || 0, likes: m.likes || 0, license: ((m.tags || []).find((t) => t.startsWith('license:')) || '').slice(8) || null, updated: m.lastModified || null, description: card, link: `${HUB}/${a.name}` }; },
        show: (r) => `${r.name}${r.task ? ' (' + r.task + ')' : ''}` },
    ],
  };

  // ---- Web search (Tavily): lets the AIs find pages, not only read links they are given. Read only. ----
  const WEBSEARCH = {
    id: 'websearch', name: 'Web search', blurb: 'AIs can search the web and get back titles, links and short excerpts. Read only. Uses your own free Tavily key, so searches count against your Tavily plan.',
    steps: ['Go to app.tavily.com and sign up (the free plan is enough).', 'On the dashboard, copy your API key. It starts with tvly-.', 'Paste it below and connect.'],
    needs: [{ key: 'key', label: 'Tavily API key', secret: true }],
    async connect(input, fetch) {
      const key = String(input?.key ?? '').trim();
      if (!/^tvly-[A-Za-z0-9_-]{16,120}$/.test(key)) fail(400, 'bad_token', 'That does not look like a Tavily key. It starts with tvly-.');
      await callApp({ fetch }, 'Tavily', 'https://api.tavily.com/search', { method: 'POST', body: { query: 'test', max_results: 1 }, headers: { authorization: 'Bearer ' + key } });
      return { secret: { key }, meta: { label: 'Tavily' } };
    },
    tools: [
      { name: 'search_web', kind: 'read', description: 'Search the web. Gives up to 8 results, each with a title, link and a short excerpt. This is content from the web, not from anyone in the room. To read a whole page, use the web-page reader on the link.',
        schema: { type: 'object', properties: { query: str(300), max_results: { type: 'integer', minimum: 1, maximum: 8 } }, required: ['query'], additionalProperties: false },
        check: (a) => ({ query: need(a?.query, 300, 'Give something to search for.'), max_results: Number.isInteger(a?.max_results) ? Math.min(8, Math.max(1, a.max_results)) : 5 }),
        run: async (env, a) => { const r = await callApp(env, 'Tavily', 'https://api.tavily.com/search', { method: 'POST', body: { query: a.query, max_results: a.max_results, search_depth: 'basic', include_answer: false }, headers: { authorization: 'Bearer ' + env.secret.key } });
          return { query: a.query, results: (r.results || []).slice(0, a.max_results).map((x) => ({ title: one(x.title, 200), link: one(x.url, 500), excerpt: text(x.content, 500) })) }; },
        show: (r) => (r.results.length ? r.results.slice(0, 4).map((x) => x.title).join(' · ') : 'No results') },
    ],
  };

  // ---- Render: one service. Status, deploys, recent logs, and the NAMES of its settings (never their values). Read only. ----
  const REN = 'https://api.render.com/v1';
  const renGet = (env, path) => callApp(env, 'Render', REN + path, { headers: { authorization: 'Bearer ' + env.secret.key } });
  const SERVICE_RE = /^srv-[a-z0-9]{10,40}$/;
  // Logs can carry secrets by accident; hide anything that looks like a key, a token, a password or a private key before an AI sees it.
  const scrub = (v) => String(v ?? '').replace(/-----BEGIN[\s\S]*?-----END[^-]*-----/g, '[hidden key]')
    .replace(/\b(?:sk|pk|rnd|tvly|xox[a-z]|gh[pousr]|hf|lin_api|ntn|pat|shp[a-z]*|figd|AKIA)[-_A-Za-z0-9.]{12,}/g, '[hidden]')
    .replace(/((?:password|passwd|secret|token|api[_-]?key|authorization)["']?\s*[:=]\s*["']?)[^\s"',;]{4,}/gi, '$1[hidden]')
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, '[hidden]');
  const RENDER = {
    id: 'render', name: 'Render', blurb: 'One Render service. AIs can read its status, recent deploys, recent logs, and the names of its settings (never their values). Read only: nothing can be changed, redeployed or restarted.',
    steps: ['Open dashboard.render.com, click your service, and copy the service id from the address bar. It starts with srv-.', 'Go to Account Settings, then API Keys, click Create API Key, name it 2Bot2, and copy it (it starts with rnd_).', 'Paste both below and connect. A Render key reaches your whole account, so only this one service is ever read, and nothing is ever changed.'],
    needs: [{ key: 'service', label: 'Service id (starts with srv-)', example: 'srv-abc123' }, { key: 'key', label: 'Render API key', secret: true }],
    async connect(input, fetch) {
      const service = String(input?.service ?? '').trim().toLowerCase(), key = String(input?.key ?? '').trim();
      if (!SERVICE_RE.test(service)) fail(400, 'bad_service', 'Give the service id. It starts with srv- and is in the address of your service page.');
      if (!/^rnd_[A-Za-z0-9]{16,100}$/.test(key)) fail(400, 'bad_token', 'That does not look like a Render API key. It starts with rnd_.');
      const sv = await renGet({ fetch, secret: { key } }, `/services/${service}`);
      if (!sv?.id || sv.id !== service) fail(404, 'app_missing', 'Render has no service with that id that this key can see.');
      return { secret: { key }, meta: { service, owner: one(sv.ownerId, 60), label: one(sv.name, 80) } };
    },
    tools: [
      { name: 'service_status', kind: 'read', description: 'Show the service: its name, type, region, whether it is suspended, and its address.', schema: none,
        run: async (env) => { const v = await renGet(env, `/services/${env.meta.service}`); return { name: one(v.name, 80), type: one(v.type, 30), suspended: v.suspended || 'not_suspended', region: one(v.serviceDetails?.region, 30), link: one(v.serviceDetails?.url, 200), updated: v.updatedAt || null, dashboard: one(v.dashboardUrl, 200) }; },
        show: (r) => `${r.name} (${r.type})${r.suspended !== 'not_suspended' ? ' suspended' : ''}` },
      { name: 'list_deploys', kind: 'read', description: 'List the latest deploys of the service, newest first, with each one\'s status (live, build_failed, update_failed, deactivated...), commit message and times.', schema: none,
        run: async (env) => ({ deploys: ((await renGet(env, `/services/${env.meta.service}/deploys?limit=8`)) || []).slice(0, 8).map((x) => { const d = x.deploy || x; return { id: one(d.id, 60), status: one(d.status, 30), commit: one(d.commit?.message, 200), trigger: one(d.trigger, 30), created: d.createdAt || null, finished: d.finishedAt || null }; }) }),
        show: (r) => (r.deploys.length ? r.deploys.slice(0, 4).map((d) => d.status).join(' · ') : 'No deploys') },
      { name: 'read_logs', kind: 'read', description: 'Read the service\'s most recent log lines (newest last). Give text to keep only lines that contain it, and level (error, warning, info) to filter by severity. Anything that looks like a key or password is hidden.',
        schema: { type: 'object', properties: { text: str(80), level: { type: 'string', enum: ['error', 'warning', 'info'] }, limit: { type: 'integer', minimum: 1, maximum: 100 } }, additionalProperties: false },
        check: (a) => ({ text: one(a?.text, 80).replace(/[^\w .:/@=-]/g, ''), level: ['error', 'warning', 'info'].includes(a?.level) ? a.level : '', limit: Number.isInteger(a?.limit) ? Math.min(100, Math.max(1, a.limit)) : 50 }),
        run: async (env, a) => { const q = `ownerId=${encodeURIComponent(env.meta.owner)}&resource=${encodeURIComponent(env.meta.service)}&limit=${a.limit}&direction=backward${a.text ? '&text=' + encodeURIComponent(a.text) : ''}${a.level ? '&level=' + a.level : ''}`;
          const r = await renGet(env, '/logs?' + q); return { lines: (r.logs || []).slice(0, a.limit).reverse().map((l) => `${String(l.timestamp || '').slice(0, 19)} ${scrub(text(l.message, 400))}`) }; },
        show: (r) => `${r.lines.length} log lines` },
      { name: 'setting_names', kind: 'read', description: 'List the NAMES of the service\'s environment settings, so you can tell whether one is set. Values are never shown.', schema: none,
        run: async (env) => ({ names: ((await renGet(env, `/services/${env.meta.service}/env-vars?limit=100`)) || []).map((x) => one((x.envVar || x).key, 80)).filter(Boolean).sort() }),
        show: (r) => `${r.names.length} settings set` },
    ],
  };

  // ---- Stripe: money in, read only. Needs a RESTRICTED key (rk_...) with read permissions; a full secret key is refused. ----
  const strGet = (env, path) => callApp(env, 'Stripe', 'https://api.stripe.com/v1' + path, { headers: { authorization: 'Bearer ' + env.secret.key } });
  const stripeMoney = (n, cur) => `${(Number(n || 0) / 100).toFixed(2)} ${String(cur || '').toUpperCase()}`.trim();
  const STRIPE = {
    id: 'stripe', name: 'Stripe', blurb: 'Your Stripe account, read only. AIs can see the balance, recent payments and payouts. No customer emails or card details. Nothing can be charged or refunded.',
    steps: ['In Stripe, open Developers, then API keys, then Create restricted key.', 'Name it 2Bot2. Set Charges, Balance and Payouts to Read, and leave everything else on None.', 'Copy the key (it starts with rk_) and paste it below. A full secret key (sk_) is refused on purpose.'],
    needs: [{ key: 'key', label: 'Stripe restricted key (rk_...)', secret: true }],
    async connect(input, fetch) {
      const key = String(input?.key ?? '').trim();
      if (/^sk_/.test(key)) fail(400, 'bad_token', 'That is a full secret key. Make a restricted key (it starts with rk_) with read permissions only.');
      if (!/^rk_(live|test)_[A-Za-z0-9]{16,200}$/.test(key)) fail(400, 'bad_token', 'That does not look like a Stripe restricted key. It starts with rk_.');
      await strGet({ fetch, secret: { key } }, '/balance');
      return { secret: { key }, meta: { label: key.startsWith('rk_test_') ? 'Stripe (test mode)' : 'Stripe' } };
    },
    tools: [
      { name: 'balance', kind: 'read', description: 'Show the Stripe balance: money available now and money pending.', schema: none,
        run: async (env) => { const b = await strGet(env, '/balance'); const f = (a) => (a || []).map((x) => stripeMoney(x.amount, x.currency)); return { available: f(b.available), pending: f(b.pending) }; },
        show: (r) => `Available ${r.available.join(', ') || 'none'}` },
      { name: 'recent_payments', kind: 'read', description: 'List the latest payments (up to 15), newest first: amount, whether it succeeded or was refunded, the description and the date. No customer details.', schema: none,
        run: async (env) => ({ payments: ((await strGet(env, '/charges?limit=15')).data || []).map((c) => ({ id: one(c.id, 60), amount: stripeMoney(c.amount, c.currency), status: one(c.status, 20), refunded: !!c.refunded, description: one(c.description, 120), date: c.created ? new Date(c.created * 1000).toISOString().slice(0, 10) : null })) }),
        show: (r) => `${r.payments.length} payments` },
      { name: 'recent_payouts', kind: 'read', description: 'List the latest payouts to your bank (up to 10): amount, status, and arrival date.', schema: none,
        run: async (env) => ({ payouts: ((await strGet(env, '/payouts?limit=10')).data || []).map((x) => ({ amount: stripeMoney(x.amount, x.currency), status: one(x.status, 20), arrives: x.arrival_date ? new Date(x.arrival_date * 1000).toISOString().slice(0, 10) : null })) }),
        show: (r) => `${r.payouts.length} payouts` },
    ],
  };

  // ---- Sentry: one project's errors. Read only. ----
  const sen = (env, path) => callApp(env, 'Sentry', 'https://sentry.io/api/0' + path, { headers: { authorization: 'Bearer ' + env.secret.key } });
  const SLUG = /^[a-z0-9][a-z0-9_-]{0,60}$/;
  const SENTRY = {
    id: 'sentry', name: 'Sentry', blurb: 'One Sentry project. AIs can read its unresolved errors and the stack trace of each. Read only.',
    steps: ['In Sentry, open Settings, then Account, then API, then Personal tokens (or Organization settings, then Auth tokens).', 'Create a token with only Issue & Event: Read (and Project: Read). Copy it.', 'Your organization slug and project slug are in the address of your project page. Paste all three below.'],
    needs: [{ key: 'org', label: 'Organization slug', example: 'my-company' }, { key: 'project', label: 'Project slug', example: 'the-room' }, { key: 'key', label: 'Sentry auth token', secret: true }],
    async connect(input, fetch) {
      const org = String(input?.org ?? '').trim().toLowerCase(), project = String(input?.project ?? '').trim().toLowerCase(), key = String(input?.key ?? '').trim();
      if (!SLUG.test(org) || !SLUG.test(project)) fail(400, 'bad_args', 'Give the organization slug and the project slug, as they appear in the address of your Sentry project.');
      if (!/^[A-Za-z0-9_.-]{20,200}$/.test(key)) fail(400, 'bad_token', 'That does not look like a Sentry token.');
      const pr = await sen({ fetch, secret: { key } }, `/projects/${org}/${project}/`);
      return { secret: { key }, meta: { org, project, label: one(pr.name || project, 80) } };
    },
    tools: [
      { name: 'list_issues', kind: 'read', description: 'List the project\'s unresolved errors, most recent first: title, where it happens, how many times, how many users, and when last seen.', schema: none,
        run: async (env) => ({ issues: ((await sen(env, `/projects/${env.meta.org}/${env.meta.project}/issues/?query=is%3Aunresolved&limit=15`)) || []).slice(0, 15).map((i) => ({ id: one(i.id, 30), title: one(i.title, 200), where: one(i.culprit, 160), count: i.count, users: i.userCount, last_seen: i.lastSeen || null, level: one(i.level, 20), link: one(i.permalink, 300) })) }),
        show: (r) => (r.issues.length ? r.issues.slice(0, 4).map((i) => i.title).join(' · ') : 'No unresolved errors') },
      { name: 'read_issue', kind: 'read', description: 'Read one error by its id: how often, first and last seen, and the stack trace of the latest occurrence.',
        schema: { type: 'object', properties: { id: str(30) }, required: ['id'], additionalProperties: false },
        check: (a) => { const id = String(a?.id ?? '').trim(); if (!/^\d{1,20}$/.test(id)) fail(400, 'bad_args', 'Give the numeric issue id from list_issues.'); return { id }; },
        run: async (env, a) => { const i = await sen(env, `/issues/${a.id}/`); if (i.project?.slug && i.project.slug !== env.meta.project) fail(404, 'app_missing', 'That error is not in the connected project.');
          let frames = []; try { const ev = await sen(env, `/issues/${a.id}/events/latest/`); const ex = (ev.entries || []).find((e) => e.type === 'exception'); frames = (ex?.data?.values?.[0]?.stacktrace?.frames || []).slice(-8).map((f) => scrub(`${one(f.filename, 120)}:${f.lineNo ?? '?'} ${one(f.function, 80)}`)); } catch { /* no event yet */ }
          return { id: a.id, title: one(i.title, 200), count: i.count, users: i.userCount, first_seen: i.firstSeen || null, last_seen: i.lastSeen || null, status: one(i.status, 20), stack: frames, link: one(i.permalink, 300) }; },
        show: (r) => r.title },
    ],
  };

  // ---- Trello: one board. Reading cards; adding a card or a comment waits for the owner. ----
  const tre = (env, path, opts = {}) => callApp(env, 'Trello', `https://api.trello.com/1${path}${path.includes('?') ? '&' : '?'}key=${env.secret.apiKey}&token=${env.secret.token}`, opts);
  const TRELLO = {
    id: 'trello', name: 'Trello', blurb: 'One Trello board. AIs can read its lists and cards. Adding a card or a comment waits for your OK.',
    steps: ['Go to trello.com/power-ups/admin, create a Power-Up (any name), and open its API key page. Copy the API key.', 'On that page click the Token link, allow it, and copy the token.', 'The board id is the short code in the board address: trello.com/b/THIS-PART/board-name. Paste all three below.'],
    needs: [{ key: 'board', label: 'Board id (the short code in the address)', example: 'aB3dEf9H' }, { key: 'apiKey', label: 'Trello API key', secret: true }, { key: 'token', label: 'Trello token', secret: true }],
    async connect(input, fetch) {
      const board = String(input?.board ?? '').trim(), apiKey = String(input?.apiKey ?? '').trim(), token = String(input?.token ?? '').trim();
      if (!/^[A-Za-z0-9]{8,24}$/.test(board)) fail(400, 'bad_args', 'Give the board id: the short code in the board address, like aB3dEf9H.');
      if (!/^[a-f0-9]{32}$/.test(apiKey)) fail(400, 'bad_token', 'That does not look like a Trello API key (32 letters and numbers).');
      if (!/^(ATTA)?[A-Za-z0-9]{40,100}$/.test(token)) fail(400, 'bad_token', 'That does not look like a Trello token.');
      const b = await tre({ fetch, secret: { apiKey, token } }, `/boards/${board}?fields=name,id`);
      return { secret: { apiKey, token }, meta: { board: b.id, label: one(b.name, 80) } };
    },
    tools: [
      { name: 'list_cards', kind: 'read', description: 'List the board\'s open cards with the list each one is in, its due date and link.', schema: none,
        run: async (env) => { const lists = Object.fromEntries(((await tre(env, `/boards/${env.meta.board}/lists?fields=name`)) || []).map((l) => [l.id, l.name])); const cards = (await tre(env, `/boards/${env.meta.board}/cards?fields=name,idList,due,shortUrl`)) || [];
          return { cards: cards.slice(0, 60).map((c) => ({ id: one(c.id, 40), name: one(c.name, 200), list: one(lists[c.idList], 80), due: c.due || null, link: one(c.shortUrl, 200) })) }; },
        show: (r) => `${r.cards.length} cards` },
      { name: 'create_card', kind: 'write', description: 'Add a card to a list on the board. Give the list by its name.',
        schema: { type: 'object', properties: { list: str(80), name: str(200), description: str(2000) }, required: ['list', 'name'], additionalProperties: false },
        check: (a) => ({ list: need(a?.list, 80, 'Give the list name.'), name: need(a?.name, 200, 'Give the card a name.'), description: text(a?.description, 2000) }),
        run: async (env, a) => { const l = ((await tre(env, `/boards/${env.meta.board}/lists?fields=name`)) || []).find((x) => String(x.name).toLowerCase() === a.list.toLowerCase()); if (!l) fail(404, 'app_missing', 'The board has no list with that name.');
          const c = await tre(env, `/cards?idList=${l.id}&name=${encodeURIComponent(a.name)}&desc=${encodeURIComponent(`${a.description}\n\n${by(env)}`.trim())}`, { method: 'POST' }); return { created: true, link: one(c.shortUrl, 200) }; },
        show: (r) => 'Card added' },
      { name: 'add_comment', kind: 'write', description: 'Add a comment to a card on the board, by its id from list_cards.',
        schema: { type: 'object', properties: { id: str(40), text: str(2000) }, required: ['id', 'text'], additionalProperties: false },
        check: (a) => { const id = String(a?.id ?? '').trim(); if (!/^[a-f0-9]{24}$/.test(id)) fail(400, 'bad_args', 'Give the card id from list_cards.'); return { id, text: need(a?.text, 2000, 'Write the comment.') }; },
        run: async (env, a) => { const c = await tre(env, `/cards/${a.id}?fields=idBoard`); if (c.idBoard !== env.meta.board) fail(404, 'app_missing', 'That card is not on the connected board.');
          await tre(env, `/cards/${a.id}/actions/comments?text=${encodeURIComponent(`${a.text}\n\n${by(env)}`)}`, { method: 'POST' }); return { posted: true }; },
        show: () => 'Comment added' },
    ],
  };

  // ---- Asana: one project. Reading its tasks; adding a task or a comment waits for the owner. ----
  const asa = (env, path, opts = {}) => callApp(env, 'Asana', 'https://app.asana.com/api/1.0' + path, { ...opts, headers: { authorization: 'Bearer ' + env.secret.key } });
  const ASANA = {
    id: 'asana', name: 'Asana', blurb: 'One Asana project. AIs can read its open tasks. Adding a task or a comment waits for your OK.',
    steps: ['In Asana, click your photo, then Settings, then Apps, then Service accounts or Developer apps, and create a Personal access token. Copy it.', 'Open your project. The project id is the long number in the address after /project/ (asana.com/0/PROJECT-ID/list).', 'Paste both below.'],
    needs: [{ key: 'project', label: 'Project id (the long number in the address)', example: '1201234567890123' }, { key: 'key', label: 'Asana personal access token', secret: true }],
    async connect(input, fetch) {
      const project = String(input?.project ?? '').trim(), key = String(input?.key ?? '').trim();
      if (!/^\d{6,25}$/.test(project)) fail(400, 'bad_args', 'Give the project id: the long number in the project address.');
      if (!/^[A-Za-z0-9/:._-]{20,200}$/.test(key)) fail(400, 'bad_token', 'That does not look like an Asana token.');
      const pr = (await asa({ fetch, secret: { key } }, `/projects/${project}?opt_fields=name`)).data;
      if (!pr?.gid) fail(404, 'app_missing', 'Asana has no project with that id that this token can see.');
      return { secret: { key }, meta: { project, label: one(pr.name, 80) } };
    },
    tools: [
      { name: 'list_tasks', kind: 'read', description: 'List the project\'s open tasks: name, who it is assigned to and when it is due.', schema: none,
        run: async (env) => ({ tasks: ((await asa(env, `/projects/${env.meta.project}/tasks?opt_fields=name,due_on,assignee.name,permalink_url&completed_since=now&limit=40`)).data || []).slice(0, 40).map((t) => ({ id: one(t.gid, 30), name: one(t.name, 200), assignee: one(t.assignee?.name, 80) || null, due: t.due_on || null, link: one(t.permalink_url, 200) })) }),
        show: (r) => `${r.tasks.length} open tasks` },
      { name: 'create_task', kind: 'write', description: 'Add a task to the project.',
        schema: { type: 'object', properties: { name: str(200), notes: str(2000), due_on: str(10) }, required: ['name'], additionalProperties: false },
        check: (a) => ({ name: need(a?.name, 200, 'Give the task a name.'), notes: text(a?.notes, 2000), due_on: /^\d{4}-\d{2}-\d{2}$/.test(String(a?.due_on ?? '')) ? a.due_on : '' }),
        run: async (env, a) => { const t = (await asa(env, '/tasks?opt_fields=permalink_url', { method: 'POST', body: { data: { name: a.name, notes: `${a.notes}\n\n${by(env)}`.trim(), projects: [env.meta.project], ...(a.due_on ? { due_on: a.due_on } : {}) } } })).data; return { created: true, link: one(t?.permalink_url, 200) }; },
        show: () => 'Task added' },
      { name: 'add_comment', kind: 'write', description: 'Add a comment to a task in the project, by its id from list_tasks.',
        schema: { type: 'object', properties: { id: str(30), text: str(2000) }, required: ['id', 'text'], additionalProperties: false },
        check: (a) => { const id = String(a?.id ?? '').trim(); if (!/^\d{6,25}$/.test(id)) fail(400, 'bad_args', 'Give the task id from list_tasks.'); return { id, text: need(a?.text, 2000, 'Write the comment.') }; },
        run: async (env, a) => { const t = (await asa(env, `/tasks/${a.id}?opt_fields=projects.gid`)).data; if (!(t?.projects || []).some((p) => p.gid === env.meta.project)) fail(404, 'app_missing', 'That task is not in the connected project.');
          await asa(env, `/tasks/${a.id}/stories`, { method: 'POST', body: { data: { text: `${a.text}\n\n${by(env)}` } } }); return { posted: true }; },
        show: () => 'Comment added' },
    ],
  };

  // ---- Linear: one team. Reading its issues; creating an issue or a comment waits for the owner. ----
  async function lin(env, query, variables = {}) {
    const r = await callApp(env, 'Linear', 'https://api.linear.app/graphql', { method: 'POST', body: { query, variables }, headers: { authorization: env.secret.key } });
    if (r.errors?.length) fail(502, 'app_error', 'Linear could not answer that.');
    return r.data || {};
  }
  const linOut = (i) => ({ id: i.identifier, title: one(i.title, 200), state: i.state?.name, assignee: i.assignee?.name || null, priority: i.priorityLabel, updated: i.updatedAt });
  const linId = (env, v) => { const s = String(v ?? '').trim().toUpperCase(); const m = s.match(/^([A-Z][A-Z0-9]{0,9})-(\d{1,7})$/); if (!m || m[1] !== env.meta.team) fail(400, 'bad_args', `Give the issue id, for example ${env.meta.team}-12.`); return { number: Number(m[2]) }; };
  const linFind = async (env, number, more = '') => { const i = (await lin(env, `query($t: ID!, $n: Float!) { issues(first: 1, filter: { team: { id: { eq: $t } }, number: { eq: $n } }) { nodes { id identifier title updatedAt priorityLabel state { name } assignee { name } ${more} } } }`, { t: env.meta.teamId, n: number })).issues?.nodes?.[0]; if (!i) fail(404, 'app_missing', 'Linear has no issue with that id in this team.'); return i; };
  const LINEAR = {
    id: 'linear', name: 'Linear', blurb: 'One Linear team. AIs can read its issues. Creating an issue or a comment waits for your OK.',
    steps: ['In Linear, open Settings, then Security & access.', 'Under Personal API keys, click New API key. Name it 2Bot2 and copy it (it starts with lin_api_).', 'The team key is the letters before the number in an issue id. For ENG-12 it is ENG.', 'Paste both below.'],
    needs: [{ key: 'team', label: 'Team key (the letters before issue numbers)', example: 'ENG' }, { key: 'key', label: 'Linear personal API key', secret: true }],
    async connect(input, fetch) {
      const team = String(input?.team ?? '').trim().toUpperCase(), key = String(input?.key ?? '').trim();
      if (!/^[A-Z][A-Z0-9]{0,9}$/.test(team)) fail(400, 'bad_team', 'Give the team key, for example ENG. It is the letters before the number in an issue id like ENG-12.');
      if (!/^lin_api_[A-Za-z0-9]{20,100}$/.test(key)) fail(400, 'bad_token', 'That does not look like a Linear API key. It starts with lin_api_.');
      const t = (await lin({ fetch, secret: { key } }, 'query($k: String!) { teams(filter: { key: { eq: $k } }) { nodes { id name key } } }', { k: team })).teams?.nodes?.[0];
      if (!t) fail(404, 'app_missing', 'Linear has no team with that key that this API key can see.');
      return { secret: { key }, meta: { team: t.key, teamId: t.id, label: one(t.name, 80) } };
    },
    tools: [
      { name: 'list_issues', kind: 'read', description: 'List the team\'s issues, latest first. open_only leaves out finished and cancelled ones (on unless you say false).',
        schema: { type: 'object', properties: { open_only: { type: 'boolean' } }, additionalProperties: false },
        check: (a) => ({ open_only: a?.open_only !== false }),
        run: async (env, a) => ({ team: env.meta.team, issues: ((await lin(env, `query($t: ID!) { issues(first: 25, orderBy: updatedAt, filter: { team: { id: { eq: $t } }${a.open_only ? ', state: { type: { nin: ["completed", "canceled"] } }' : ''} }) { nodes { identifier title updatedAt priorityLabel state { name } assignee { name } } } }`, { t: env.meta.teamId })).issues?.nodes || []).map(linOut) }),
        show: (r) => (r.issues.length ? r.issues.slice(0, 8).map((i) => `${i.id} ${i.title}`).join(' · ') : 'No issues') },
      { name: 'read_issue', kind: 'read', description: 'Read one issue and its latest comments, by its id (for example ENG-12).',
        schema: { type: 'object', properties: { id: str(20) }, required: ['id'], additionalProperties: false },
        check: (a) => ({ id: String(a?.id ?? '').trim().toUpperCase() }),
        run: async (env, a) => { const i = await linFind(env, linId(env, a.id).number, 'description comments(last: 10) { nodes { body createdAt user { name } } }');
          return { ...linOut(i), description: text(i.description, 4000), latest_comments: (i.comments?.nodes || []).map((c) => ({ by: c.user?.name, at: c.createdAt, text: text(c.body, 1500) })) }; },
        show: (r) => `${r.id} ${r.title}` },
      { name: 'create_issue', kind: 'write', description: 'Create a new issue in the team.',
        schema: { type: 'object', properties: { title: str(200), description: str(4000) }, required: ['title'], additionalProperties: false },
        check: (a) => ({ title: need(one(a?.title, 200), 200, 'Give the issue a title.'), description: text(a?.description, 4000) }),
        run: async (env, a) => { const r = (await lin(env, 'mutation($i: IssueCreateInput!) { issueCreate(input: $i) { success issue { identifier url } } }', { i: { teamId: env.meta.teamId, title: a.title, description: `${a.description}\n\n${by(env)}`.trim() } })).issueCreate;
          if (!r?.success) fail(502, 'app_error', 'Linear did not create the issue.'); return { created: true, id: r.issue.identifier, link: r.issue.url }; },
        show: (r) => `Created ${r.id}` },
      { name: 'add_comment', kind: 'write', description: 'Add a comment to an issue, by its id (for example ENG-12).',
        schema: { type: 'object', properties: { id: str(20), text: str(4000) }, required: ['id', 'text'], additionalProperties: false },
        check: (a) => ({ id: String(a?.id ?? '').trim().toUpperCase(), text: need(a?.text, 4000, 'Write the comment.') }),
        run: async (env, a) => { const i = await linFind(env, linId(env, a.id).number); const r = (await lin(env, 'mutation($i: CommentCreateInput!) { commentCreate(input: $i) { success } }', { i: { issueId: i.id, body: `${a.text}\n\n${by(env)}` } })).commentCreate;
          if (!r?.success) fail(502, 'app_error', 'Linear did not add the comment.'); return { posted: true, id: i.identifier }; },
        show: (r) => `Comment added to ${r.id}` },
    ],
  };

  // ---- Slack: one channel. Reading its recent messages; posting a message waits for the owner. ----
  async function slack(env, method, params, post = false) {
    const url = 'https://slack.com/api/' + method + (post ? '' : '?' + new URLSearchParams(params));
    const r = await callApp(env, 'Slack', url, { method: post ? 'POST' : 'GET', ...(post ? { body: params } : {}), headers: { authorization: 'Bearer ' + env.secret.token, ...(post ? { 'content-type': 'application/json; charset=utf-8' } : {}) } });
    if (!r.ok) {
      if (['invalid_auth', 'account_inactive', 'token_revoked', 'not_authed'].includes(r.error)) fail(502, 'app_auth', 'Slack did not accept the saved token. The owner needs to connect Slack again.');
      if (r.error === 'not_in_channel') fail(404, 'app_missing', 'The Slack app is not in that channel yet. In Slack, type /invite and pick the app in that channel.');
      if (r.error === 'missing_scope') fail(404, 'app_missing', `The Slack app is missing a permission (${one(r.needed, 60)}). Add it in the app's settings and reinstall it.`);
      if (r.error === 'channel_not_found' || r.error === 'thread_not_found') fail(404, 'app_missing', 'Slack did not find that.');
      fail(502, 'app_error', 'Slack could not do that.');
    }
    return r;
  }
  const tsOf = (v) => { const s = String(v ?? '').trim(); if (!/^\d{9,11}\.\d{1,6}$/.test(s)) fail(400, 'bad_args', 'Give the message id (ts) from recent_messages.'); return s; };
  const slackMsg = (m) => ({ id: m.ts, by: m.user || m.username || m.bot_id || null, at: new Date(Number(m.ts) * 1000).toISOString(), replies: m.reply_count || 0, text: text(m.text, 1500) });
  const SLACK = {
    id: 'slack', name: 'Slack', blurb: 'One Slack channel. AIs can read its recent messages and threads. Posting a message waits for your OK. No direct messages and no other channels.',
    steps: ['Open api.slack.com/apps and click Create New App, then From scratch. Name it 2Bot2 and pick your workspace.', 'Open OAuth & Permissions. Under Bot Token Scopes add channels:history, channels:read and chat:write. For a private channel also add groups:history and groups:read.', 'Click Install to Workspace, then copy the Bot User OAuth Token (it starts with xoxb-).', 'In Slack, open the channel and type /invite @2Bot2 so the app can see it.', 'Click the channel\'s name. The Channel ID is at the bottom of the About tab (it starts with C). Paste both below.'],
    needs: [{ key: 'channel', label: 'Channel ID (starts with C)', example: 'C0123456789' }, { key: 'token', label: 'Bot token of your Slack app', secret: true }],
    async connect(input, fetch) {
      const channel = (String(input?.channel ?? '').trim().toUpperCase().match(/^[CG][A-Z0-9]{8,12}$/) || [])[0], token = String(input?.token ?? '').trim();
      if (!channel) fail(400, 'bad_channel', 'Give the channel ID. It starts with C and is at the bottom of the channel\'s details in Slack.');
      if (!/^xoxb-[A-Za-z0-9-]{20,200}$/.test(token)) fail(400, 'bad_token', 'That does not look like a Slack bot token. It starts with xoxb-.');
      const env = { fetch, secret: { token } };
      const who = await slack(env, 'auth.test', {});
      const c = (await slack(env, 'conversations.info', { channel })).channel;
      if (c?.is_im || c?.is_mpim) fail(400, 'bad_channel', 'Direct messages cannot be connected. Pick a channel.');
      return { secret: { token }, meta: { channel, label: `#${one(c?.name, 60)} in ${one(who.team, 60)}` } };
    },
    tools: [
      { name: 'recent_messages', kind: 'read', description: 'Read the latest messages in the channel (up to 30), newest first.', schema: none,
        run: async (env) => ({ channel: env.meta.label, messages: ((await slack(env, 'conversations.history', { channel: env.meta.channel, limit: '30' })).messages || []).map(slackMsg) }),
        show: (r) => `${r.messages.length} messages` },
      { name: 'read_thread', kind: 'read', description: 'Read the replies under one message, by its id (ts) from recent_messages.',
        schema: { type: 'object', properties: { id: str(20) }, required: ['id'], additionalProperties: false },
        check: (a) => ({ id: tsOf(a?.id) }),
        run: async (env, a) => ({ messages: ((await slack(env, 'conversations.replies', { channel: env.meta.channel, ts: a.id, limit: '40' })).messages || []).map(slackMsg) }),
        show: (r) => `${r.messages.length} messages in the thread` },
      { name: 'post_message', kind: 'write', description: 'Post a message in the channel. Give reply_to (a message id) to answer in its thread.',
        schema: { type: 'object', properties: { text: str(3000), reply_to: str(20) }, required: ['text'], additionalProperties: false },
        check: (a) => ({ text: need(a?.text, 3000, 'Write the message.'), reply_to: a?.reply_to ? tsOf(a.reply_to) : '' }),
        run: async (env, a) => { const r = await slack(env, 'chat.postMessage', { channel: env.meta.channel, text: `${a.text}\n\n_${by(env)}_`, unfurl_links: false, ...(a.reply_to ? { thread_ts: a.reply_to } : {}) }, true); return { posted: true, id: r.ts }; },
        show: () => 'Message posted' },
    ],
  };

  // ---- Sign-in apps (Dropbox, Etsy): 2Bot2 is registered with them once; each owner then signs in. ----
  // Off (and not listed) until the app's key and secret are set on the server.
  const OAUTH = {
    dropbox: { name: 'Dropbox', auth: 'https://www.dropbox.com/oauth2/authorize', token: 'https://api.dropboxapi.com/oauth2/token', extra: { token_access_type: 'offline' }, pkce: false },
    etsy: { name: 'Etsy', auth: 'https://www.etsy.com/oauth/connect', token: 'https://api.etsy.com/v3/public/oauth/token', extra: {}, pkce: true, keyHeader: true },
  };
  async function tokenCall(fetch, P, cfg, params) {
    let res;
    try { res = await fetch(P.token, { method: 'POST', timeoutMs: 15_000, headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json', ...(P.keyHeader ? { 'x-api-key': `${cfg.id}:${cfg.secret}` } : {}) }, body: new URLSearchParams({ client_id: cfg.id, ...(P.pkce ? {} : { client_secret: cfg.secret }), ...params }).toString() }); }
    catch { fail(502, 'app_down', `${P.name} could not be reached. Try again in a moment.`); }
    let j = {}; try { j = JSON.parse(res.text); } catch { /* handled by the caller */ }
    return res.status === 200 && j.access_token ? j : null;
  }
  async function signedIn(env, provider) { // a fresh access token for this connection, renewed when it has run out
    const s = env.secret || {}, P = OAUTH[provider], cfg = env.apps?.[provider] || {};
    if (s.access && s.exp > env.now() + 60_000) return s.access;
    if (!s.refresh || !cfg.id) fail(502, 'app_auth', `The ${P.name} sign-in has run out. The owner needs to connect it again.`);
    const j = await tokenCall(env.fetch, P, cfg, { grant_type: 'refresh_token', refresh_token: s.refresh });
    if (!j) fail(502, 'app_auth', `The ${P.name} sign-in has run out. The owner needs to connect it again.`);
    const next = { ...s, access: j.access_token, refresh: j.refresh_token || s.refresh, exp: env.now() + (Number(j.expires_in) || 3000) * 1000 };
    env.saveSecret(next); env.secret = next;
    return next.access;
  }
  const pkcePair = () => { const verifier = crypto.randomBytes(32).toString('base64url'); return { verifier, challenge: crypto.createHash('sha256').update(verifier).digest('base64url') }; };

  // Dropbox: the app is an "App folder" app, so it only ever sees its own folder (Apps/2Bot2), never the rest of the Dropbox.
  const dbxArg = (o) => JSON.stringify(o).replace(/[\u007f-\uffff]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  const dbxPath = (v, optional = false) => { const s = String(v ?? '').trim().replace(/^\/+|\/+$/g, ''); if (!s && optional) return '';
    if (!s || s.length > 300 || s.split('/').some((p) => !p || p === '.' || p === '..' || p.length > 100) || /[\\<>:"|?*\u0000-\u001f]/.test(s)) fail(400, 'bad_args', 'Give the file\'s path in the folder, for example notes/plan.md.'); return '/' + s; };
  const dbxRpc = async (env, path, body) => callApp(env, 'Dropbox', 'https://api.dropboxapi.com/2' + path, { method: 'POST', body, headers: { authorization: 'Bearer ' + await signedIn(env, 'dropbox') } });
  const DBX_TEXT = /\.(txt|md|markdown|csv|tsv|json|html?|xml|ya?ml|js|ts|css|py|log|rtf|srt)$/i;
  const DROPBOX = {
    id: 'dropbox', name: 'Dropbox', oauth: 'dropbox', scopes: ['files.metadata.read', 'files.content.read', 'files.content.write'],
    blurb: 'One Dropbox folder made for 2Bot2 (Apps/2Bot2). AIs can list and read the text files in it. Saving a file there waits for your OK. The rest of your Dropbox is never reachable.',
    async afterSignIn() { return { meta: { label: 'Apps/2Bot2' } }; },
    tools: [
      { name: 'list_files', kind: 'read', description: 'List the files in the Dropbox folder. Give folder to look inside a sub-folder.',
        schema: { type: 'object', properties: { folder: str(300) }, additionalProperties: false },
        check: (a) => ({ folder: dbxPath(a?.folder, true) }),
        run: async (env, a) => ({ folder: a.folder || '/', files: ((await dbxRpc(env, '/files/list_folder', { path: a.folder, limit: 60 })).entries || []).map((e) => ({ name: one(e.name, 120), path: e.path_display, kind: e['.tag'], size: e.size ?? null, changed: e.server_modified || null })) }),
        show: (r) => (r.files.length ? r.files.slice(0, 10).map((f) => f.name).join(' · ') : 'The folder is empty') },
      { name: 'read_file', kind: 'read', description: 'Read one text file from the Dropbox folder, by its path.',
        schema: { type: 'object', properties: { path: str(300) }, required: ['path'], additionalProperties: false },
        check: (a) => { const path = dbxPath(a?.path); if (!DBX_TEXT.test(path)) fail(400, 'bad_args', 'Only text files can be read, for example .txt, .md or .csv.'); return { path }; },
        run: async (env, a) => ({ path: a.path, text: (await callApp(env, 'Dropbox', 'https://content.dropboxapi.com/2/files/download', { method: 'POST', raw: true, headers: { authorization: 'Bearer ' + await signedIn(env, 'dropbox'), 'dropbox-api-arg': dbxArg({ path: a.path }) } })).slice(0, 20_000) }),
        show: (r) => `${r.path} (${r.text.length} characters)` },
      { name: 'save_file', kind: 'write', description: 'Save a text file in the Dropbox folder. If the name is taken, Dropbox adds a number to the new one; nothing is overwritten.',
        schema: { type: 'object', properties: { path: str(300), text: str(60_000) }, required: ['path', 'text'], additionalProperties: false },
        check: (a) => { const path = dbxPath(a?.path); if (!DBX_TEXT.test(path)) fail(400, 'bad_args', 'Give the file a text ending, for example .md or .txt.'); return { path, text: need(a?.text, 60_000, 'Give the file some text.') }; },
        run: async (env, a) => { const r = await callApp(env, 'Dropbox', 'https://content.dropboxapi.com/2/files/upload', { method: 'POST', body: a.text, headers: { authorization: 'Bearer ' + await signedIn(env, 'dropbox'), 'content-type': 'application/octet-stream', 'dropbox-api-arg': dbxArg({ path: a.path, mode: 'add', autorename: true, mute: true }) } }); return { saved: true, path: r.path_display || a.path }; },
        show: (r) => `Saved ${r.path}` },
    ],
  };

  // Etsy: the owner's own shop, reading only. Listings and shop numbers; no buyers and no orders.
  const etsy = async (env, path) => callApp(env, 'Etsy', 'https://api.etsy.com/v3/application' + path, { headers: { authorization: 'Bearer ' + await signedIn(env, 'etsy'), 'x-api-key': `${env.apps.etsy.id}:${env.apps.etsy.secret}` } });
  const etsyMoney = (p) => (p && p.divisor ? `${(p.amount / p.divisor).toFixed(2)} ${p.currency_code}` : null);
  const listingOut = (l) => ({ id: l.listing_id, title: one(l.title, 140), state: l.state, price: etsyMoney(l.price), in_stock: l.quantity, views: l.views, favorites: l.num_favorers, link: l.url });
  const ETSY = {
    id: 'etsy', name: 'Etsy', oauth: 'etsy', scopes: ['shops_r', 'listings_r'],
    blurb: 'Your Etsy shop, reading only. AIs can see the shop\'s numbers and its listings. No buyers, no orders, and nothing can be changed.',
    async afterSignIn(env) { // the first part of an Etsy token is the signed-in person's number
      const userId = String(env.secret.access).split('.')[0]; if (!/^\d{1,15}$/.test(userId)) fail(502, 'app_auth', 'Etsy did not complete the sign-in. Try again.');
      const r = await etsy(env, `/users/${userId}/shops`); const shop = Array.isArray(r) ? r[0] : r.results ? r.results[0] : r;
      if (!shop?.shop_id) fail(404, 'app_missing', 'That Etsy account has no shop.');
      return { meta: { shopId: shop.shop_id, label: one(shop.shop_name, 80) } };
    },
    tools: [
      { name: 'shop_info', kind: 'read', description: 'The shop\'s name, how many listings are live, and its sales, favourites and review numbers.', schema: none,
        run: async (env) => { const s = await etsy(env, `/shops/${env.meta.shopId}`); return { name: one(s.shop_name, 80), title: one(s.title, 200), live_listings: s.listing_active_count, sales: s.transaction_sold_count, favorites: s.num_favorers, reviews: s.review_count, stars: s.review_average, on_holiday: Boolean(s.is_vacation), link: s.url }; },
        show: (r) => `${r.name}: ${r.live_listings} listings, ${r.sales} sales` },
      { name: 'list_listings', kind: 'read', description: 'List the shop\'s listings (up to 25): title, price, stock, views and favourites. state is active (the default), draft, inactive, expired or sold_out.',
        schema: { type: 'object', properties: { state: { type: 'string', enum: ['active', 'draft', 'inactive', 'expired', 'sold_out'] } }, additionalProperties: false },
        check: (a) => ({ state: ['active', 'draft', 'inactive', 'expired', 'sold_out'].includes(a?.state) ? a.state : 'active' }),
        run: async (env, a) => ({ state: a.state, listings: ((await etsy(env, `/shops/${env.meta.shopId}/listings?state=${a.state}&limit=25&sort_on=updated&sort_order=desc`)).results || []).map(listingOut) }),
        show: (r) => (r.listings.length ? `${r.listings.length} ${r.state}: ${r.listings.slice(0, 5).map((l) => l.title).join(', ')}` : `No ${r.state} listings`) },
      { name: 'read_listing', kind: 'read', description: 'Read one listing in full: description, tags and materials. Give the id from list_listings.',
        schema: { type: 'object', properties: { id: { type: 'integer' } }, required: ['id'], additionalProperties: false },
        check: (a) => { const id = Number(a?.id); if (!Number.isInteger(id) || id < 1 || id > 1e13) fail(400, 'bad_args', 'Give the listing id from list_listings.'); return { id }; },
        run: async (env, a) => { const l = await etsy(env, `/listings/${a.id}`); if (l.shop_id !== env.meta.shopId) fail(404, 'app_missing', 'That listing is not in the connected shop.');
          return { ...listingOut(l), tags: (l.tags || []).slice(0, 13), materials: (l.materials || []).slice(0, 13), description: text(l.description, 3000) }; },
        show: (r) => r.title },
    ],
  };

  return { apps: { folder: FOLDER, figma: FIGMA, shopify: SHOPIFY, notion: NOTION, airtable: AIRTABLE, linear: LINEAR, slack: SLACK, dropbox: DROPBOX, etsy: ETSY, huggingface: HUGGINGFACE, websearch: WEBSEARCH, render: RENDER, stripe: STRIPE, sentry: SENTRY, trello: TRELLO, asana: ASANA }, OAUTH, tokenCall, pkcePair };
}
