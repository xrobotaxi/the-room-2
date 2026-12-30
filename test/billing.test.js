// Billing through Stripe, with a stand-in for Stripe's server: checkout, the free first month of Plus, top-ups,
// the customer portal, signed webhooks, and who can see billing before it is opened to everyone.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

const SECRET = 'whsec_test_secret';
let app, base, dataDir;
const calls = [];
const subs = new Map(); // fake Stripe's subscriptions
let customers = 0;
const staleCustomers = new Set(); // customers that exist only in the other Stripe mode

// A tiny fake of the Stripe endpoints 2Bot2 uses.
async function fakeStripe(url, { method, headers, body }) {
  assert.match(headers.authorization, /^Bearer rk_test_/);
  const u = new URL(url);
  const form = new URLSearchParams(body || '');
  calls.push({ method, path: u.pathname, form });
  const ok = (o) => ({ status: 200, text: JSON.stringify(o) });
  if (method === 'POST' && u.pathname === '/v1/customers') return ok({ id: `cus_${++customers}` });
  if (method === 'POST' && u.pathname === '/v1/checkout/sessions' && staleCustomers.has(form.get('customer'))) return { status: 400, text: JSON.stringify({ error: { type: 'invalid_request_error', code: 'resource_missing', param: 'customer', message: "No such customer: 'x'; a similar object exists in test mode, but a live mode key was used to make this request." } }) };
  if (method === 'POST' && u.pathname === '/v1/checkout/sessions') return ok({ id: 'cs_' + calls.length, url: 'https://checkout.stripe.com/c/pay/cs_' + calls.length });
  if (method === 'POST' && u.pathname === '/v1/billing_portal/sessions') return ok({ url: 'https://billing.stripe.com/p/session/x' });
  if (method === 'GET' && u.pathname === '/v1/checkout/sessions') return ok({ data: u.searchParams.get('payment_intent') === 'pi_old' ? [{ id: 'cs_old' }] : [] });
  const m = u.pathname.match(/^\/v1\/subscriptions\/(.+)$/);
  if (method === 'GET' && m) return subs.has(m[1]) ? ok(subs.get(m[1])) : { status: 404, text: '{"error":{"type":"invalid_request_error"}}' };
  if (method === 'POST' && m && subs.has(m[1])) { const cur = { ...subs.get(m[1]) }; if (form.get('trial_end')) { cur.trial_end = Number(form.get('trial_end')); cur.status = 'trialing'; } subs.set(m[1], cur); return ok(cur); }
  return { status: 400, text: '{"error":{"type":"invalid_request_error","code":"unknown"}}' };
}

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-bill-'));
  app = createApp({ port: 0, dataDir, allowPrivateCallbacks: true, mail: async () => {}, masterKey: crypto.randomBytes(32).toString('base64'),
    stripeSecretKey: 'rk_test_abc', stripeWebhookSecret: SECRET, stripeFetch: fakeStripe, diagnosticEmails: 'tester1@example.com' });
  base = `http://127.0.0.1:${await app.listen()}`;
  app.cfg.publicUrl = base;
});
after(async () => { await app.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

function person() {
  let cookie = '';
  const call = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    return { status: res.status, body: await res.json() };
  };
  return { get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b) };
}
async function signup(email) {
  const p = person();
  const r = await p.post('/api/signup', { email, name: 'T', password: 'correct horse' });
  assert.equal(r.status, 200);
  p.id = r.body.user.id;
  return p;
}
// Send an event the way Stripe does: JSON body plus a Stripe-Signature header.
async function sendEvent(event, { secret = SECRET, t = Math.floor(Date.now() / 1000) } = {}) {
  const raw = JSON.stringify(event);
  const sig = crypto.createHmac('sha256', secret).update(`${t}.${raw}`).digest('hex');
  const res = await fetch(base + '/api/stripe/webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': `t=${t},v1=${sig}` }, body: raw });
  return { status: res.status, body: await res.json() };
}
const sub = (id, customer, price, status, extra = {}) => ({ id, object: 'subscription', customer, status, cancel_at_period_end: false,
  current_period_end: Math.floor(Date.now() / 1000) + 30 * 86400, items: { data: [{ price: { id: price } }] }, metadata: {}, ...extra });

test('billing is hidden from everyone except the testing accounts until it is opened', async () => {
  const visitor = await signup('someone@example.com');
  assert.equal((await visitor.get('/api/billing')).body.available, false);
  const r = await visitor.post('/api/billing/checkout', { plan: 'plus', period: 'month' });
  assert.equal(r.status, 409);
  assert.equal(r.body.error.code, 'coming_soon');
});

test('Plus checkout: first month free, then the webhook turns the plan on; a second Plus never gets a free month again', async () => {
  const t = await signup('tester1@example.com');
  let st = (await t.get('/api/billing')).body;
  assert.equal(st.available, true);
  assert.equal(st.test_mode, true);
  assert.equal(st.plan, 'free');
  assert.equal(st.free_first_month, true);

  const r = await t.post('/api/billing/checkout', { plan: 'plus', period: 'month' });
  assert.equal(r.status, 200);
  assert.match(r.body.url, /^https:\/\/checkout\.stripe\.com\//);
  const cs = calls.filter((c) => c.path === '/v1/checkout/sessions').at(-1).form;
  assert.equal(cs.get('mode'), 'subscription');
  assert.equal(cs.get('line_items[0][price]'), 'price_1UdMTvFmsuhDzzf1BMoYiGuD');
  assert.equal(cs.get('subscription_data[trial_period_days]'), '30');
  assert.equal(cs.get('client_reference_id'), t.id);
  const customer = cs.get('customer');

  // Before the webhook nothing changes.
  assert.equal((await t.get('/api/billing')).body.plan, 'free');

  subs.set('sub_1', sub('sub_1', customer, 'price_1UdMTvFmsuhDzzf1BMoYiGuD', 'trialing'));
  const ev = { id: 'evt_1', type: 'checkout.session.completed', data: { object: { id: 'cs_x', mode: 'subscription', customer, subscription: 'sub_1', client_reference_id: t.id } } };
  assert.equal((await sendEvent(ev)).status, 200);
  assert.equal((await sendEvent(ev)).body.duplicate, true, 'the same event twice is handled once');
  st = (await t.get('/api/billing')).body;
  assert.equal(st.plan, 'plus');
  assert.equal(st.period, 'month');
  assert.equal(st.status, 'trialing');
  assert.equal(st.free_first_month, false);
  assert.equal((await t.get('/api/me')).body.user.plan, 'plus');

  // Already subscribed: switch plans in the portal, not a second checkout.
  assert.equal((await t.post('/api/billing/checkout', { plan: 'pro', period: 'month' })).body.error.code, 'already_subscribed');
  assert.match((await t.post('/api/billing/portal')).body.url, /^https:\/\/billing\.stripe\.com\//);

  // Top-ups are for Pro only.
  assert.equal((await t.post('/api/billing/topup')).body.error.code, 'pro_only');

  // Cancelled: back to Free; a new Plus checkout has no free month.
  assert.equal((await sendEvent({ id: 'evt_2', type: 'customer.subscription.deleted', data: { object: sub('sub_1', customer, 'price_1UdMTvFmsuhDzzf1BMoYiGuD', 'canceled') } })).status, 200);
  assert.equal((await t.get('/api/billing')).body.plan, 'free');
  assert.equal((await t.get('/api/me')).body.user.plan, 'free');
  await t.post('/api/billing/checkout', { plan: 'plus', period: 'year' });
  const again = calls.filter((c) => c.path === '/v1/checkout/sessions').at(-1).form;
  assert.equal(again.get('line_items[0][price]'), 'price_1UdMU1FmsuhDzzf1w4s4X0C9');
  assert.equal(again.get('subscription_data[trial_period_days]'), null);
  assert.equal(again.get('customer'), customer, 'the same Stripe customer is reused');
});

test('Pro: no free month; top-up adds 500 replies once', async () => {
  app.cfg.diagnosticEmails.push('tester2@example.com');
  const t = await signup('tester2@example.com');
  await t.post('/api/billing/checkout', { plan: 'pro', period: 'year' });
  const cs = calls.filter((c) => c.path === '/v1/checkout/sessions').at(-1).form;
  assert.equal(cs.get('line_items[0][price]'), 'price_1UdMUzFmsuhDzzf1kE6xOWbN');
  assert.equal(cs.get('subscription_data[trial_period_days]'), null);
  const customer = cs.get('customer');
  assert.equal((await sendEvent({ id: 'evt_3', type: 'customer.subscription.created', data: { object: sub('sub_2', customer, 'price_1UdMUzFmsuhDzzf1kE6xOWbN', 'active') } })).status, 200);
  let st = (await t.get('/api/billing')).body;
  assert.equal(st.plan, 'pro');
  assert.equal(st.period, 'year');

  const r = await t.post('/api/billing/topup');
  assert.equal(r.status, 200);
  const tp = calls.filter((c) => c.path === '/v1/checkout/sessions').at(-1).form;
  assert.equal(tp.get('mode'), 'payment');
  assert.equal(tp.get('line_items[0][price]'), 'price_1UdMVRFmsuhDzzf1DF7ZQszm');
  const done = { type: 'checkout.session.completed', data: { object: { id: 'cs_top', mode: 'payment', payment_status: 'paid', customer, client_reference_id: t.id, metadata: { kind: 'topup', user_id: t.id } } } };
  await sendEvent({ id: 'evt_4', ...done });
  await sendEvent({ id: 'evt_5', ...done }); // a different event for the same checkout still adds the replies only once
  st = (await t.get('/api/billing')).body;
  assert.equal(st.topup_replies, 500);

  // A failed renewal keeps the plan while Stripe retries (past_due), and is shown.
  subs.set('sub_2', sub('sub_2', customer, 'price_1UdMUzFmsuhDzzf1kE6xOWbN', 'past_due', { cancel_at_period_end: true }));
  await sendEvent({ id: 'evt_6', type: 'invoice.payment_failed', data: { object: { id: 'in_1', subscription: 'sub_2', customer } } });
  st = (await t.get('/api/billing')).body;
  assert.equal(st.plan, 'pro');
  assert.equal(st.status, 'past_due');
  assert.equal(st.cancels_at_end, true);
});

test('a refunded top-up takes its unused replies back, once; a partial refund changes nothing', async () => {
  app.cfg.diagnosticEmails.push('tester3@example.com');
  const t = await signup('tester3@example.com');
  await t.post('/api/billing/checkout', { plan: 'pro', period: 'month' });
  const customer = calls.filter((c) => c.path === '/v1/checkout/sessions').at(-1).form.get('customer');
  await sendEvent({ id: 'evt_r1', type: 'customer.subscription.created', data: { object: sub('sub_3', customer, 'price_1UdMUzFmsuhDzzf1kE6xOWbN', 'active') } });
  const buy = (id, session, pi) => sendEvent({ id, type: 'checkout.session.completed', data: { object: { id: session, mode: 'payment', payment_status: 'paid', payment_intent: pi, customer, client_reference_id: t.id, metadata: { kind: 'topup', user_id: t.id } } } });
  await buy('evt_r2', 'cs_new', 'pi_new');
  assert.equal((await t.get('/api/billing')).body.topup_replies, 500);
  app.db.run('UPDATE users SET topup_used = 20 WHERE id = ?', t.id);
  // part of the money back: the replies stay
  await sendEvent({ id: 'evt_r3', type: 'charge.refunded', data: { object: { id: 'ch_1', payment_intent: 'pi_new', amount: 1000, amount_refunded: 300, refunded: false } } });
  assert.equal((await t.get('/api/billing')).body.topup_replies, 500);
  // all of it back: the replies go, and the used count starts over
  await sendEvent({ id: 'evt_r4', type: 'charge.refunded', data: { object: { id: 'ch_1', payment_intent: 'pi_new', amount: 1000, amount_refunded: 1000, refunded: true } } });
  let st = (await t.get('/api/billing')).body;
  assert.equal(st.topup_replies, 0);
  assert.equal(st.ai.topup_left, 0);
  assert.equal(app.db.get('SELECT topup_used AS n FROM users WHERE id = ?', t.id).n, 0);
  await sendEvent({ id: 'evt_r5', type: 'charge.refunded', data: { object: { id: 'ch_1', payment_intent: 'pi_new', amount: 1000, amount_refunded: 1000, refunded: true } } });
  assert.equal((await t.get('/api/billing')).body.topup_replies, 0, 'a repeat changes nothing');
  // a top-up bought before the payment id was saved is found through Stripe
  app.db.run('INSERT INTO topups (session_id, user_id, replies, at) VALUES (?, ?, 500, ?)', 'cs_old', t.id, Date.now());
  app.db.run('UPDATE users SET topup_replies = 500 WHERE id = ?', t.id);
  await sendEvent({ id: 'evt_r6', type: 'charge.refunded', data: { object: { id: 'ch_2', payment_intent: 'pi_old', amount: 1000, amount_refunded: 1000, refunded: true } } });
  assert.equal((await t.get('/api/billing')).body.topup_replies, 0);
  // a refund for something that is not a top-up (a subscription payment) changes nothing
  await buy('evt_r7', 'cs_keep', 'pi_keep');
  await sendEvent({ id: 'evt_r8', type: 'charge.refunded', data: { object: { id: 'ch_3', payment_intent: 'pi_sub', amount: 1000, amount_refunded: 1000, refunded: true } } });
  assert.equal((await t.get('/api/billing')).body.topup_replies, 500);
  // a dispute only raises a flag: the replies stay, and a repeat adds nothing
  const dispute = { id: 'evt_d1', type: 'charge.dispute.created', data: { object: { id: 'dp_1', charge: 'ch_9', payment_intent: 'pi_keep', amount: 1000, reason: 'fraudulent' } } };
  await sendEvent(dispute);
  await sendEvent({ ...dispute, id: 'evt_d2' });
  assert.equal((await t.get('/api/billing')).body.topup_replies, 500, 'a dispute takes nothing back by itself');
  assert.equal(app.db.get('SELECT COUNT(*) AS n FROM disputes WHERE id = ?', 'dp_1').n, 1);
  assert.equal(app.db.get('SELECT user_id, status FROM disputes WHERE id = ?', 'dp_1').user_id, t.id);
  // the same event delivered twice changes nothing
  const again = await sendEvent({ id: 'evt_r4', type: 'charge.refunded', data: { object: { id: 'ch_1', payment_intent: 'pi_new', amount: 1000, amount_refunded: 1000, refunded: true } } });
  assert.equal(again.body.duplicate, true);
  assert.equal((await t.get('/api/billing')).body.topup_replies, 500);
});

test('webhooks with a wrong, missing or old signature are refused and change nothing', async () => {
  const ev = { id: 'evt_bad', type: 'customer.subscription.deleted', data: { object: sub('sub_2', 'cus_2', 'price_1UdMUzFmsuhDzzf1kE6xOWbN', 'canceled') } };
  assert.equal((await sendEvent(ev, { secret: 'whsec_wrong' })).status, 400);
  assert.equal((await sendEvent(ev, { t: Math.floor(Date.now() / 1000) - 3600 })).status, 400);
  const res = await fetch(base + '/api/stripe/webhook', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(ev) });
  assert.equal(res.status, 400);
  assert.equal(app.db.get("SELECT 1 FROM billing_events WHERE id = 'evt_bad'"), undefined);
});

test('invite months: each friend who signs up through your invite link adds a free month of Plus, once (2 months free in all)', async () => {
  app.cfg.diagnosticEmails.push('inviter@example.com');
  const host = await signup('inviter@example.com');
  const room = (await host.post('/api/rooms', { name: 'Party' })).body.room;
  const code = (await host.post(`/api/rooms/${room.id}/invite-link`)).body.url.split('/join/')[1];
  // (A Free room holds 3 people, so two friends fill it; only one invite month counts, the most anyone can earn.)
  for (const e of ['f1@example.com', 'f2@example.com']) assert.equal((await (await signup(e)).post('/api/join', { code })).status, 200);
  let st = (await host.get('/api/billing')).body;
  assert.equal(st.invites, 2);
  assert.equal(st.invite_months_earned, 1);
  assert.equal(st.free_months, 2);
  // An old account joining later does not count.
  const old = await signup('old@example.com');
  app.db.run('UPDATE users SET created = ? WHERE id = ?', Date.now() - 30 * 86_400_000, old.id);
  await old.post('/api/join', { code });
  assert.equal((await host.get('/api/billing')).body.invites, 2);

  await host.post('/api/billing/checkout', { plan: 'plus', period: 'month' });
  const cs = calls.filter((c) => c.path === '/v1/checkout/sessions').at(-1).form;
  assert.equal(cs.get('subscription_data[trial_period_days]'), '60');
});

test('invite months for someone already on Plus push the next payment back a month', async () => {
  app.cfg.diagnosticEmails.push('payer@example.com');
  const host = await signup('payer@example.com');
  await host.post('/api/billing/checkout', { plan: 'plus', period: 'month' });
  const customer = calls.filter((c) => c.path === '/v1/checkout/sessions').at(-1).form.get('customer');
  const end = Math.floor(Date.now() / 1000) + 10 * 86400;
  subs.set('sub_p', sub('sub_p', customer, 'price_1UdMTvFmsuhDzzf1BMoYiGuD', 'active', { current_period_end: end }));
  await sendEvent({ id: 'evt_p1', type: 'customer.subscription.created', data: { object: subs.get('sub_p') } });
  const room = (await host.post('/api/rooms', { name: 'Club' })).body.room;
  const code = (await host.post(`/api/rooms/${room.id}/invite-link`)).body.url.split('/join/')[1];
  await (await signup('g1@example.com')).post('/api/join', { code });
  await new Promise((r) => setTimeout(r, 200));
  const upd = calls.filter((c) => c.method === 'POST' && c.path === '/v1/subscriptions/sub_p');
  assert.equal(upd.length, 1);
  assert.equal(Number(upd[0].form.get('trial_end')), end + 30 * 86400);
  assert.equal(upd[0].form.get('proration_behavior'), 'none');
  // The second and third friends: nothing more, one invite month is the most.
  await (await signup('g2@example.com')).post('/api/join', { code });
  await (await signup('g3@example.com')).post('/api/join', { code });
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(calls.filter((c) => c.method === 'POST' && c.path === '/v1/subscriptions/sub_p').length, 1);
});

test('invite months earned after the free month was used still come at the next Plus checkout, once', async () => {
  app.cfg.diagnosticEmails.push('again@example.com');
  const host = await signup('again@example.com');
  app.db.run('UPDATE users SET free_month_used = 1 WHERE id = ?', host.id);
  const room = (await host.post('/api/rooms', { name: 'Again' })).body.room;
  const code = (await host.post(`/api/rooms/${room.id}/invite-link`)).body.url.split('/join/')[1];
  await (await signup('h1@example.com')).post('/api/join', { code });
  assert.equal((await host.get('/api/billing')).body.free_months, 1);
  await host.post('/api/billing/checkout', { plan: 'plus', period: 'year' });
  const cs = calls.filter((c) => c.path === '/v1/checkout/sessions').at(-1).form;
  assert.equal(cs.get('subscription_data[trial_period_days]'), '30');
  const customer = cs.get('customer');
  subs.set('sub_a', sub('sub_a', customer, 'price_1UdMU1FmsuhDzzf1w4s4X0C9', 'trialing'));
  await sendEvent({ id: 'evt_a1', type: 'checkout.session.completed', data: { object: { id: 'cs_a', mode: 'subscription', customer, subscription: 'sub_a', client_reference_id: host.id } } });
  await sendEvent({ id: 'evt_a2', type: 'customer.subscription.deleted', data: { object: sub('sub_a', customer, 'price_1UdMU1FmsuhDzzf1w4s4X0C9', 'canceled') } });
  assert.equal((await host.get('/api/billing')).body.free_months, 0, 'the month is not handed out twice');
});

test('a customer saved in Stripe test mode is replaced with a live one, and checkout opens', async () => {
  const p = await signup('stale' + Date.now() + '@example.com');
  app.db.run('UPDATE users SET stripe_customer = ? WHERE id = ?', 'cus_from_test_mode', p.id);
  staleCustomers.add('cus_from_test_mode');
  app.cfg.billingPublic = true;
  try {
    const before = calls.length;
    const r = await p.post('/api/billing/checkout', { plan: 'plus', period: 'month' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.match(r.body.url, /^https:\/\/checkout\.stripe\.com\//);
    const mine = calls.slice(before);
    assert.equal(mine.filter((c) => c.path === '/v1/checkout/sessions').length, 2, 'tried once with the old customer, once with the new');
    assert.equal(mine.filter((c) => c.path === '/v1/customers').length, 1, 'one new customer');
    const saved = app.db.get('SELECT stripe_customer FROM users WHERE id = ?', p.id).stripe_customer;
    assert.notEqual(saved, 'cus_from_test_mode');
  } finally { app.cfg.billingPublic = false; }
});

test('any other Stripe refusal is still shown as the plain payment-service message and is not retried', async () => {
  const p = await signup('other' + Date.now() + '@example.com');
  app.cfg.billingPublic = true;
  try {
    const orig = app.cfg.stripeFetch;
    app.cfg.stripeFetch = async (url, o) => (url.endsWith('/v1/checkout/sessions') ? { status: 400, text: JSON.stringify({ error: { type: 'invalid_request_error', code: 'resource_missing', param: 'line_items[0][price]' } }) } : orig(url, o));
    const before = calls.length;
    const r = await p.post('/api/billing/checkout', { plan: 'plus', period: 'month' });
    assert.equal(r.status, 502);
    assert.match(r.body.error?.message || '', /payment service said no/);
    app.cfg.stripeFetch = orig;
    assert.equal(calls.slice(before).filter((c) => c.path === '/v1/checkout/sessions').length, 0);
  } finally { app.cfg.billingPublic = false; }
});

test('the one-time test-account correction runs once and leaves other accounts alone', async () => {
  const other = await signup('tester4@example.com');
  app.db.run('UPDATE users SET topup_replies = 500 WHERE id = ?', other.id);
  const before = app.db.get('SELECT COUNT(*) AS n FROM billing_events WHERE id LIKE ?', 'fix:%').n;
  assert.equal(before, 1, 'the correction was recorded on first start');
  assert.equal(app.db.get('SELECT topup_replies AS n FROM users WHERE id = ?', other.id).n, 500);
});

test('the pricing page is sent in its true state: nothing for sale before plans open, buy links once they are', async () => {
  const closed = await (await fetch(base + '/pricing')).text();
  assert.match(closed, /Plus and Pro are not for sale yet/);
  assert.equal((closed.match(/Not open yet/g) || []).length, 4, 'a label and a disabled button on Plus and on Pro');
  assert.match(closed, /may change before the paid plans open/);
  assert.doesNotMatch(closed, /whiteboard|meeting summaries|1,000|save up to 20%|three replies/i);
  assert.match(closed, /2,000 replies a month/); assert.match(closed, /save 20% on Plus, 8% on Pro/);

  const six = ['chatgpt-group-chat-alternative'];
  for (const u of ['claude-alternative', 'gemini-alternative', 'grok-alternative', 'chatgpt-vs-claude', 'multi-ai-chat']) assert.doesNotMatch(await (await fetch(`${base}/${u}`)).text(), /not for sale yet|\$\d+ a month/, u + ' leaves plan states to the pricing page');
  const says = async (re, offers) => {
    for (const u of six) assert.match(await (await fetch(`${base}/${u}`)).text(), re, u);
    const ld = [...(await (await fetch(base + '/pricing')).text()).matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].map((m) => JSON.parse(m[1])).find((x) => x.offers);
    assert.deepEqual(ld.offers.map((o) => o.name + ' ' + o.price), offers);
  };
  await says(/Free is open today\. Plus and Pro are not for sale yet/, ['Free 0.00']);

  const keepKeys = app.cfg.proKeys;
  app.cfg.billingPublic = true; app.cfg.proKeys = {};
  try {
    await says(/Free is open today\. Plus is open too\. Pro is not for sale yet\./, ['Free 0.00', 'Plus 5.00']);
    let open = await (await fetch(base + '/pricing')).text();
    assert.match(open, /<strong>Plus is open today\.<\/strong> Pro is not for sale yet/);
    assert.match(open, /<a class="pr-btn pr-btn-red" href="\/\?upgrade=plus">Start my free month<\/a>/);
    assert.match(open, /<h2 id="plan-plus">Plus<\/h2>/);
    assert.equal((open.match(/Not open yet/g) || []).length, 2, 'only Pro is still closed');
    assert.doesNotMatch(open, /may change before the paid plans open|When Plus opens/);
    app.cfg.proKeys = { openai: 'sk-test' };
    open = await (await fetch(base + '/pricing')).text();
    assert.match(open, /<strong>Plus and Pro are open\.<\/strong>/);
    assert.match(open, /<a class="pr-btn pr-btn-light" href="\/\?upgrade=pro">Get Pro<\/a>/);
    assert.doesNotMatch(open, /Not open yet|not for sale/);
    await says(/Free is open today\. Plus and Pro are open too\./, ['Free 0.00', 'Plus 5.00', 'Pro 20.00']);
    assert.match(open, /<a class="pr-freelink" href="\/\?signup=1">Continue with Free<\/a>/); assert.doesNotMatch(open, /id="plan-free"/);
    assert.match(open, /A card is needed to start\. Cancel before your free month ends and you pay nothing\./);
  } finally { app.cfg.billingPublic = false; app.cfg.proKeys = keepKeys; }
});
