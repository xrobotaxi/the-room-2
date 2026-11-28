// Paid plans through Stripe: Plus and Pro subscriptions (monthly or yearly) and one-time AI reply top-ups.
//
// Nothing here runs until STRIPE_SECRET_KEY is set. Even then, only the testing accounts (DIAGNOSTIC_EMAILS) can see or
// buy anything until BILLING_PUBLIC=1, so test keys on the live site never let real visitors "buy" with a test card.
//
// Stripe is the record of truth. Checkout and the customer portal happen on Stripe's own pages; 2Bot2 only learns what
// happened from signed webhook events, and keeps a copy of the plan on the user row so pages load without calling Stripe.
import crypto from 'node:crypto';
import { safePost } from './outbound.js';

const API = 'https://api.stripe.com/v1';
const TOPUP_REPLIES = 500;
const MAX_INVITE_MONTHS = 1; // + the first free month = up to 2 months of Plus free
const MONTH_S = 30 * 86400;
const SIGNATURE_TOLERANCE_S = 300;

// Stripe's form encoding: nested objects and arrays become key[sub]=value.
function formEncode(obj, prefix = '', out = []) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (Array.isArray(v)) v.forEach((item, i) => (typeof item === 'object' ? formEncode(item, `${key}[${i}]`, out) : out.push(`${encodeURIComponent(`${key}[${i}]`)}=${encodeURIComponent(item)}`)));
    else if (typeof v === 'object') formEncode(v, key, out);
    else out.push(`${encodeURIComponent(key)}=${encodeURIComponent(v)}`);
  }
  return out.join('&');
}

export class BillingError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}

export function createBilling({ db, cfg, diagnosticsEnabled, proUsage = () => null, proOffered = () => [], planOf = null, now = () => Date.now() }) {
  const P = cfg.stripePrices;
  // Which plan and period each price is.
  const priceInfo = {
    [P.plus_month]: { plan: 'plus', period: 'month' },
    [P.plus_year]: { plan: 'plus', period: 'year' },
    [P.pro_month]: { plan: 'pro', period: 'month' },
    [P.pro_year]: { plan: 'pro', period: 'year' },
  };

  const enabled = () => Boolean(cfg.stripeSecretKey);
  const visibleTo = (user) => enabled() && Boolean(user) && (cfg.billingPublic || diagnosticsEnabled(user));

  async function stripe(method, path, params = {}) {
    const body = method === 'GET' ? '' : formEncode(params);
    const url = API + path + (method === 'GET' && Object.keys(params).length ? '?' + formEncode(params) : '');
    const headers = { authorization: `Bearer ${cfg.stripeSecretKey}`, 'content-type': 'application/x-www-form-urlencoded', 'stripe-version': '2024-06-20' };
    let res;
    try { res = await (cfg.stripeFetch || safePost)(url, { method, headers, body, timeoutMs: 20_000 }); }
    catch { throw new BillingError(502, 'stripe_unreachable', 'Could not reach the payment service. Try again in a minute.'); }
    let data = {};
    try { data = JSON.parse(res.text || '{}'); } catch { /* keep {} */ }
    if (res.status < 200 || res.status >= 300) {
      try { (cfg.log || console.log)(JSON.stringify({ stripe_error: path, status: res.status, type: data?.error?.type, code: data?.error?.code, param: data?.error?.param, message: String(data?.error?.message || '').slice(0, 200) })); } catch { /* never break a call */ }
      // In Test mode, show Stripe's own reason so a setup problem (like a mistyped price ID) is easy to spot.
      const why = /^(sk|rk)_test_/.test(cfg.stripeSecretKey) && data?.error?.message ? ` (Stripe test mode: ${String(data.error.message).replace(/\b(sk|rk)_(test|live)_[A-Za-z0-9]+/g, '...').slice(0, 200)})` : '';
      const err = new BillingError(502, 'stripe_error', 'The payment service said no. Nothing was charged. Try again, or write to support@2bot2.com.' + why);
      err.stripe = { status: res.status, type: data?.error?.type, code: data?.error?.code, param: data?.error?.param };
      throw err;
    }
    return data;
  }

  const row = (userId) => db.get('SELECT id, email, name, plan, plan_comp, stripe_customer, plan_period, sub_id, sub_status, sub_renews, sub_cancel_at_end, free_month_used, topup_replies, ref_months_given FROM users WHERE id = ?', userId);
  const invitesOf = (userId) => db.get('SELECT COUNT(*) AS n FROM users WHERE referred_by = ?', userId).n;
  const earnedMonths = (userId) => Math.min(MAX_INVITE_MONTHS, invitesOf(userId));
  // Free Plus months still to hand out at the next Plus checkout: the first month (once) plus invite months not yet given.
  const freeMonthsLeft = (r) => (r.free_month_used ? 0 : 1) + Math.max(0, earnedMonths(r.id) - (r.ref_months_given || 0));

  // What the account menu and plan screen show.
  function status(user) {
    const r = row(user.id) || {};
    const paid = ['active', 'trialing', 'past_due'].includes(r.sub_status);
    const comp = r.plan_comp === 'plus' || r.plan_comp === 'pro' ? r.plan_comp : null;
    const effective = planOf ? planOf(user.id) : (paid && (r.plan === 'plus' || r.plan === 'pro') ? r.plan : 'free');
    if (comp && effective === comp && !(paid && r.plan === comp)) {
      // A plan given by 2Bot2: nothing to buy or manage.
      return { available: visibleTo(user), test_mode: enabled() && /^(sk|rk)_test_/.test(cfg.stripeSecretKey), plan: comp, comp: true, period: null, status: 'complimentary',
        renews_at: null, cancels_at_end: false, free_first_month: false, free_months: 0, invites: invitesOf(user.id), invite_months_earned: earnedMonths(user.id),
        topup_replies: r.topup_replies || 0, can_manage: Boolean(r.stripe_customer), ai: comp === 'pro' ? proUsage(user.id) : null, pro_ready: proOffered().length > 0, pro_vendors: proOffered() };
    }
    return {
      available: visibleTo(user),
      test_mode: enabled() && /^(sk|rk)_test_/.test(cfg.stripeSecretKey),
      plan: paid && (r.plan === 'plus' || r.plan === 'pro') ? r.plan : 'free',
      period: paid ? r.plan_period || null : null,
      status: r.sub_status || null,
      renews_at: paid && r.sub_renews ? new Date(r.sub_renews * 1000).toISOString() : null,
      cancels_at_end: paid ? Boolean(r.sub_cancel_at_end) : false,
      free_first_month: !r.free_month_used,
      // Free Plus months waiting at checkout: the first month plus one for each friend who signed up (up to 3 in all).
      free_months: freeMonthsLeft({ ...r, id: user.id }),
      invites: invitesOf(user.id),
      invite_months_earned: earnedMonths(user.id),
      topup_replies: r.topup_replies || 0,
      can_manage: Boolean(r.stripe_customer),
      // Pro: the AI replies used this billing month and today, and which AI assistants are included right now.
      ai: paid && r.plan === 'pro' ? proUsage(user.id) : null,
      pro_ready: proOffered().length > 0,
      pro_vendors: proOffered(),
    };
  }

  function requireVisible(user) {
    if (!visibleTo(user)) throw new BillingError(409, 'coming_soon', 'Plus and Pro open soon. Everything is free during launch.');
  }

  async function customerFor(user, { fresh = false } = {}) {
    const r = row(user.id);
    if (r.stripe_customer && !fresh) return r.stripe_customer;
    const c = await stripe('POST', '/customers', { email: r.email || undefined, name: r.name || undefined, metadata: { user_id: user.id } });
    if (fresh) db.run('UPDATE users SET stripe_customer = ? WHERE id = ?', c.id, user.id);
    else db.run('UPDATE users SET stripe_customer = ? WHERE id = ? AND stripe_customer IS NULL', c.id, user.id);
    return row(user.id).stripe_customer;
  }

  // A customer saved while the site was in Stripe's test mode does not exist in live mode, and Stripe answers
  // "No such customer". Make a new one for this person and try once more. Only that one error is handled this way.
  async function withCustomer(user, make) {
    const customer = await customerFor(user);
    try { return await make(customer); }
    catch (e) {
      if (!(e instanceof BillingError) || e.stripe?.code !== 'resource_missing' || e.stripe?.param !== 'customer') throw e;
      return make(await customerFor(user, { fresh: true }));
    }
  }

  // Start a subscription on Stripe's checkout page. The first month of Plus is free for anyone who has never had it.
  async function checkout(user, { plan, period } = {}) {
    requireVisible(user);
    plan = String(plan || '').toLowerCase(); period = period === 'year' ? 'year' : 'month';
    if (plan !== 'plus' && plan !== 'pro') throw new BillingError(400, 'bad_plan', 'Pick Plus or Pro.');
    const r = row(user.id);
    if (r.plan_comp === 'plus' || r.plan_comp === 'pro') throw new BillingError(409, 'complimentary', 'Your account already has a plan given by 2Bot2, so there is nothing to buy.');
    if (['active', 'trialing', 'past_due'].includes(r.sub_status)) {
      throw new BillingError(409, 'already_subscribed', 'You already have a plan. Use Manage billing to switch plans or cancel.');
    }
    const price = P[`${plan}_${period}`];
    const trial = plan === 'plus' ? 30 * freeMonthsLeft(r) : 0;
    const s = await withCustomer(user, (customer) => stripe('POST', '/checkout/sessions', {
      mode: 'subscription', customer, client_reference_id: user.id,
      line_items: [{ price, quantity: 1 }],
      subscription_data: { metadata: { user_id: user.id }, ...(trial ? { trial_period_days: trial } : {}) },
      metadata: { user_id: user.id, kind: 'subscription' },
      allow_promotion_codes: 'false',
      success_url: `${cfg.publicUrl}/?billing=done`, cancel_url: `${cfg.publicUrl}/?billing=cancelled`,
    }));
    return { url: s.url };
  }

  // 500 more AI replies, one time. Only for Pro.
  async function topup(user) {
    requireVisible(user);
    const st = status(user);
    if (st.plan !== 'pro' || st.comp) throw new BillingError(409, 'pro_only', 'Top-ups are for the Pro plan, which includes AI replies.');
    const s = await withCustomer(user, (customer) => stripe('POST', '/checkout/sessions', {
      mode: 'payment', customer, client_reference_id: user.id,
      line_items: [{ price: P.topup, quantity: 1 }],
      metadata: { user_id: user.id, kind: 'topup' },
      success_url: `${cfg.publicUrl}/?billing=topup`, cancel_url: `${cfg.publicUrl}/?billing=cancelled`,
    }));
    return { url: s.url };
  }

  // Stripe's own page to change card, see invoices, switch plans or cancel.
  async function portal(user) {
    requireVisible(user);
    const r = row(user.id);
    if (!r.stripe_customer) throw new BillingError(409, 'no_billing', 'There is nothing to manage yet: you are on the Free plan.');
    const s = await stripe('POST', '/billing_portal/sessions', { customer: r.stripe_customer, return_url: `${cfg.publicUrl}/` });
    return { url: s.url };
  }

  // ---- webhook ----
  function verify(raw, header) {
    if (!cfg.stripeWebhookSecret) throw new BillingError(503, 'not_configured', 'Webhook secret is not set.');
    const parts = Object.fromEntries(String(header || '').split(',').map((kv) => { const i = kv.indexOf('='); return [kv.slice(0, i).trim(), kv.slice(i + 1).trim()]; }).filter(([k]) => k));
    const sigs = String(header || '').split(',').map((kv) => kv.trim()).filter((kv) => kv.startsWith('v1=')).map((kv) => kv.slice(3));
    const t = Number(parts.t);
    if (!t || !sigs.length) throw new BillingError(400, 'bad_signature', 'Missing signature.');
    if (Math.abs(now() / 1000 - t) > SIGNATURE_TOLERANCE_S) throw new BillingError(400, 'bad_signature', 'Signature is too old.');
    const want = crypto.createHmac('sha256', cfg.stripeWebhookSecret).update(`${t}.`).update(raw).digest();
    const ok = sigs.some((s) => { try { const got = Buffer.from(s, 'hex'); return got.length === want.length && crypto.timingSafeEqual(got, want); } catch { return false; } });
    if (!ok) throw new BillingError(400, 'bad_signature', 'Signature does not match.');
  }

  const userForCustomer = (customer, fallbackUserId) => db.get('SELECT id FROM users WHERE stripe_customer = ?', customer)?.id
    || (fallbackUserId && db.get('SELECT id FROM users WHERE id = ?', fallbackUserId)?.id) || null;

  // Copy a subscription's state onto its user.
  function applySubscription(sub) {
    const userId = userForCustomer(sub.customer, sub.metadata?.user_id);
    if (!userId) return;
    const price = sub.items?.data?.[0]?.price?.id;
    const info = priceInfo[price];
    const live = ['active', 'trialing', 'past_due'].includes(sub.status);
    db.run(`UPDATE users SET stripe_customer = COALESCE(stripe_customer, ?), sub_id = ?, sub_status = ?, plan = ?, plan_period = ?, sub_renews = ?,
            sub_cancel_at_end = ?, free_month_used = CASE WHEN ? THEN 1 ELSE free_month_used END WHERE id = ?`,
      sub.customer, sub.id, sub.status, live && info ? info.plan : 'free', live && info ? info.period : null,
      sub.current_period_end || sub.items?.data?.[0]?.current_period_end || null, sub.cancel_at_period_end ? 1 : 0,
      sub.status === 'trialing' || (info?.plan === 'plus' && live) ? 1 : 0, userId);
    db.run('UPDATE users SET sub_period_start = ? WHERE id = ?', sub.current_period_start || sub.items?.data?.[0]?.current_period_start || null, userId);
  }

  // Top-up replies on the account = every top-up that has not been refunded.
  const countTopups = (userId) => db.run('UPDATE users SET topup_replies = (SELECT COALESCE(SUM(replies), 0) FROM topups WHERE user_id = ? AND refunded_at IS NULL) WHERE id = ?', userId, userId);

  async function revokeTopup(paymentIntent) { // returns a short note for the log
    if (!paymentIntent) return 'no payment id on the charge, nothing changed';
    let t = db.get('SELECT * FROM topups WHERE payment_intent = ?', paymentIntent);
    if (!t) { // a top-up bought before the payment id was saved: ask Stripe which checkout the payment belonged to
      const list = await stripe('GET', '/checkout/sessions', { payment_intent: paymentIntent });
      const sid = list.data?.[0]?.id;
      if (sid) t = db.get('SELECT * FROM topups WHERE session_id = ?', sid);
    }
    if (!t) return 'not a top-up (for example a subscription payment), nothing changed; cancel the subscription in Stripe if that is what you want';
    if (t.refunded_at) return 'top-up already taken back, nothing changed';
    db.run('UPDATE topups SET refunded_at = ?, payment_intent = COALESCE(payment_intent, ?) WHERE session_id = ?', now(), paymentIntent, t.session_id);
    countTopups(t.user_id);
    // With no top-up left, the replies used from it are forgotten too, so a later top-up starts with its full 500.
    if (!(db.get('SELECT topup_replies AS n FROM users WHERE id = ?', t.user_id)?.n > 0)) db.run('UPDATE users SET topup_used = 0 WHERE id = ?', t.user_id);
    return `top-up of ${t.replies} replies taken back from user ${t.user_id}`;
  }

  const log = (o) => { try { (cfg.log || console.log)(JSON.stringify({ stripe_webhook: o })); } catch { /* logging must never break a webhook */ } };

  async function webhook(raw, signatureHeader) {
    verify(raw, signatureHeader);
    let event;
    try { event = JSON.parse(raw.toString('utf8')); } catch { throw new BillingError(400, 'bad_json', 'Bad event.'); }
    // Each event is handled once, even if Stripe sends it again.
    if (db.get('SELECT 1 FROM billing_events WHERE id = ?', event.id)) { log({ event: event.id, type: event.type, result: 'duplicate, skipped' }); return { received: true, duplicate: true }; }
    log({ event: event.id, type: event.type, result: 'received' });
    const obj = event.data?.object || {};
    try {
    switch (event.type) {
      case 'checkout.session.completed': {
        const userId = userForCustomer(obj.customer, obj.client_reference_id || obj.metadata?.user_id);
        if (userId && obj.customer) db.run('UPDATE users SET stripe_customer = COALESCE(stripe_customer, ?) WHERE id = ?', obj.customer, userId);
        if (obj.mode === 'subscription' && obj.subscription) {
          const sub = await stripe('GET', `/subscriptions/${obj.subscription}`);
          // The invite months earned so far were included in this Plus checkout's free time.
          if (userId && priceInfo[sub.items?.data?.[0]?.price?.id]?.plan === 'plus') {
            db.run('UPDATE users SET ref_months_given = MAX(COALESCE(ref_months_given, 0), ?) WHERE id = ?', earnedMonths(userId), userId);
          }
          applySubscription(sub);
        }
        if (obj.mode === 'payment' && obj.metadata?.kind === 'topup' && obj.payment_status === 'paid' && userId) {
          db.run('INSERT OR IGNORE INTO topups (session_id, user_id, replies, at, payment_intent) VALUES (?, ?, ?, ?, ?)', obj.id, userId, TOPUP_REPLIES, now(), obj.payment_intent || null);
          countTopups(userId);
        }
        break;
      }
      // A top-up that is refunded in Stripe (in full) or lost to a chargeback stops counting, so its unused replies are taken back.
      case 'charge.refunded': {
        const full = obj.refunded === true || Boolean(obj.amount && obj.amount_refunded >= obj.amount);
        const what = !full ? 'partial refund, nothing changed' : await revokeTopup(obj.payment_intent);
        log({ refund: what, charge: obj.id, amount: obj.amount_refunded, payment_intent: obj.payment_intent || null });
        break;
      }
      // A dispute only raises a flag for a person to look at. Nothing is cancelled, refunded or taken back automatically.
      case 'charge.dispute.created': {
        let userId = db.get('SELECT user_id FROM topups WHERE payment_intent = ?', obj.payment_intent || '')?.user_id || null;
        if (!userId && obj.charge) { try { userId = userForCustomer((await stripe('GET', `/charges/${obj.charge}`)).customer); } catch { /* the flag is still saved without a user */ } }
        db.run('INSERT OR IGNORE INTO disputes (id, user_id, charge, payment_intent, amount, reason, at) VALUES (?, ?, ?, ?, ?, ?, ?)',
          obj.id, userId, obj.charge || null, obj.payment_intent || null, obj.amount || null, obj.reason || null, now());
        log({ dispute: 'flagged for review', dispute_id: obj.id, charge: obj.charge, amount: obj.amount, reason: obj.reason, user: userId });
        break;
      }
      case 'customer.subscription.created':
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted':
        applySubscription(obj);
        break;
      case 'invoice.paid':
      case 'invoice.payment_failed':
        if (obj.subscription) applySubscription(await stripe('GET', `/subscriptions/${obj.subscription}`));
        break;
      default: log({ event: event.id, type: event.type, result: 'type not handled, ignored' }); break;
    }
    } catch (e) { log({ event: event.id, type: event.type, result: 'failed', error: String(e?.message || e).slice(0, 200) }); throw e; }
    db.run('INSERT OR IGNORE INTO billing_events (id, type, at) VALUES (?, ?, ?)', event.id, String(event.type || ''), now());
    log({ event: event.id, type: event.type, result: 'handled' });
    return { received: true };
  }

  // A friend signed up through this person's invite link. If they already have Plus, push their next payment back a month
  // (one such month at most); if they have not subscribed yet, the month waits for their first Plus checkout.
  async function referral(userId) {
    if (!enabled()) return;
    const r = row(userId);
    if (!r?.sub_id || r.plan !== 'plus' || !['active', 'trialing'].includes(r.sub_status)) return;
    const given = r.ref_months_given || 0;
    if (given >= earnedMonths(userId)) return;
    db.run('UPDATE users SET ref_months_given = ? WHERE id = ?', given + 1, userId); // claimed first, so it is never given twice
    try {
      const sub = await stripe('GET', `/subscriptions/${r.sub_id}`);
      const from = Math.max(sub.trial_end || 0, sub.current_period_end || sub.items?.data?.[0]?.current_period_end || 0, Math.floor(now() / 1000));
      applySubscription(await stripe('POST', `/subscriptions/${r.sub_id}`, { trial_end: from + MONTH_S, proration_behavior: 'none' }));
    } catch {
      db.run('UPDATE users SET ref_months_given = ? WHERE id = ?', given, userId); // try again with the next invite
    }
  }

  return { enabled, visibleTo, status, checkout, topup, portal, webhook, referral };
}
