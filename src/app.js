// Wires the pieces together. Used by server.js and by the tests.
import { createMailer } from './mailer.js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { createSummonPilot } from './summon-pilot.js';
import { makeBox } from './crypto.js';
import { createCore } from './core.js';
import { createMcp } from './mcp.js';
import { createOAuth } from './oauth.js';
import { createHttpServer } from './http.js';
import { createBilling } from './billing.js';
import { createSafety } from './safety.js';
import { DEFAULT_INDEXNOW_KEY, pingIndexNow } from './indexnow.js';
import { guideSlugs, guidePage } from './guides.js';
import { pageDates, pageHashes } from './pages.js';
// Each page's words as they were in beta.60, so moving to the new kind of hash did not re-date pages nobody touched.
const PAGE_BASELINE = JSON.parse(fs.readFileSync(new URL('./pagebaseline.json', import.meta.url), 'utf8'));

function masterKey(dataDir, fromEnv) {
  if (fromEnv) return fromEnv;
  // Development convenience only. In production set ROOMS_MASTER_KEY so the key
  // is not stored next to the data it protects.
  const file = path.join(dataDir, 'master.key');
  if (!fs.existsSync(file)) {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(file, crypto.randomBytes(32).toString('base64'), { mode: 0o600 });
    console.warn('ROOMS_MASTER_KEY not set: generated a key in the data folder. Set ROOMS_MASTER_KEY before going live.');
  }
  return fs.readFileSync(file, 'utf8').trim();
}

export function createApp(options = {}) {
  const port = options.port ?? 8787;
  const dataDir = options.dataDir ?? './data';
  const cfg = {
    publicUrl: (options.publicUrl ?? `http://localhost:${port}`).replace(/\/+$/, ''),
    indexNowKey: options.indexNowKey ?? process.env.INDEXNOW_KEY ?? DEFAULT_INDEXNOW_KEY, // public by design: served at /<key>.txt
    siteName: options.siteName ?? '2Bot2',   // shown on the sign-in screen; set SITE_NAME to rename
    allowPrivateCallbacks: options.allowPrivateCallbacks ?? false, // tests only
    agentStreakMax: options.agentStreakMax ?? 8,
    agentMinGapMs: options.agentMinGapMs ?? 1500,
    inviteTtlMs: options.inviteTtlMs ?? 10 * 60_000,
    // An on-call assistant is between two waits for a few seconds each minute. If Summon lands in that gap,
    // hold the fallback doorbell this long so the live session picks the invitation up itself.
    onCallGraceMs: options.onCallGraceMs ?? 20_000,
    // How long an assistant stays, chosen when it is summoned. The three timed choices are idle limits:
    // the clock restarts whenever a person or an assistant writes. "task" stays until the task is done.
    stayMs: options.stayMs ?? { '10': 10 * 60_000, '30': 30 * 60_000, '60': 60 * 60_000 },
    defaultStay: options.defaultStay ?? '30',
    taskMaxMs: options.taskMaxMs ?? 8 * 60 * 60_000, // safety ceiling for "until the task is completed"
    warnMs: options.warnMs ?? 2 * 60_000,            // "room closes soon" notice this long before the end
    resetTtlMs: options.resetTtlMs ?? 60 * 60_000,   // a reset link works for this long
    // Email verification for password sign-ups, and a per-address cap on new accounts. Both are switched on in server.js (off by default here).
    verifyEmail: Boolean(options.verifyEmail), signupsPerHour: options.signupsPerHour ?? null,
    resetPerHour: options.resetPerHour ?? 3,         // reset emails per account per hour
    mail: options.mail === undefined ? createMailer() : options.mail, // async ({ to, subject, text }) or null
    retryDelaysMs: options.retryDelaysMs ?? [500, 2000],
    // A second Summon for the same assistant and room within this long of the first is the same summon.
    mergeWindowMs: options.mergeWindowMs ?? 10_000,
    // A woken assistant that has not made a single call after this long gets a plain "nothing connected" notice.
    contactWarnMs: options.contactWarnMs ?? 180_000,
    // Call back: an assistant in a room that stopped listening is woken again when a person writes to it (see core.js).
    // RECALL=off | preview | on. "preview" calls back only assistants whose owner is in PREVIEW_EMAILS.
    recall: String(options.recall ?? process.env.RECALL ?? 'preview').toLowerCase(),
    recallIdleMs: options.recallIdleMs ?? 30_000,       // silent toward the room for this long (and not working on a reply): it is gone
    recallGoneMs: options.recallGoneMs ?? 8_000,        // ...and never sooner than this after the message
    recallOnCallMs: options.recallOnCallMs ?? 4_000,    // a session of it is parked on call: this soon
    recallBusyMs: options.recallBusyMs ?? 300_000,      // it was handed a message and went silent: give it this long first
    recallCooldownMs: options.recallCooldownMs ?? 90_000, // between two call-backs
    recallMax: options.recallMax ?? 2,                  // call-backs without hearing from it, then one notice
    // Live usage bars are experimental: only these accounts see them (comma-separated emails in USAGE_METER_EMAILS).
    usageMeterEmails: String(options.usageMeterEmails ?? process.env.USAGE_METER_EMAILS ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean),
    usageFetch: options.usageFetch ?? null, // tests only: replaces the outside call
    // API-key assistants are experimental: only these accounts can add them (comma-separated emails in API_AI_EMAILS).
    googleClientId: String(options.googleClientId ?? process.env.GOOGLE_CLIENT_ID ?? '').trim(),
    googleClientSecret: String(options.googleClientSecret ?? process.env.GOOGLE_CLIENT_SECRET ?? '').trim(),
    googleFetch: options.googleFetch || null,
    // Room plugins that sign in through an app we register once (off, and not listed, until both values are set).
    dropboxAppKey: String(options.dropboxAppKey ?? process.env.DROPBOX_APP_KEY ?? '').trim(),
    dropboxAppSecret: String(options.dropboxAppSecret ?? process.env.DROPBOX_APP_SECRET ?? '').trim(),
    etsyKeystring: String(options.etsyKeystring ?? process.env.ETSY_KEYSTRING ?? '').trim(),
    etsySharedSecret: String(options.etsySharedSecret ?? process.env.ETSY_SHARED_SECRET ?? '').trim(),
    // Sign in with Apple (off until all four are set): the Services ID, Team ID, Key ID and the contents of the .p8 key.
    appleClientId: String(options.appleClientId ?? process.env.APPLE_CLIENT_ID ?? '').trim(),
    appleTeamId: String(options.appleTeamId ?? process.env.APPLE_TEAM_ID ?? '').trim(),
    appleKeyId: String(options.appleKeyId ?? process.env.APPLE_KEY_ID ?? '').trim(),
    applePrivateKey: String(options.applePrivateKey ?? process.env.APPLE_PRIVATE_KEY ?? '').trim(),
    appleFetch: options.appleFetch || null,
    // Accounts that still see the testing readiness lights (Joined, Listening, Replied, On call) under each assistant.
    // DIAGNOSTIC_EMAILS if set; otherwise the same accounts as the usage meter. Everyone else sees name, light and status only.
    // Who can open the owner-only Accounts page (see every account, give a complimentary plan). Comma-separated emails.
    // Voice (testing): rooms owned by an owner account (ADMIN_EMAILS) or by one of these accounts get a voice call. Nobody else sees it.
    voiceEmails: String(options.voiceEmails ?? process.env.VOICE_TEST_EMAILS ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean),
    // The servers a browser asks for its own public address so two people can reach each other. VOICE_ICE (JSON) replaces the list, for example to add a relay.
    voiceIce: options.voiceIce ?? (() => { try { const v = JSON.parse(process.env.VOICE_ICE || ''); if (Array.isArray(v)) return v; } catch { /* use the default */ } return [{ urls: 'stun:stun.cloudflare.com:3478' }, { urls: 'stun:stun.l.google.com:19302' }]; })(),
    // Room memory and scheduled room work: off | preview | on. "preview" = the owner, accounts opened for testing on the Accounts page, and PREVIEW_EMAILS.
    roomMemory: String(options.roomMemory ?? process.env.ROOM_MEMORY ?? 'preview').toLowerCase(),
    roomSchedules: String(options.roomSchedules ?? process.env.ROOM_SCHEDULES ?? 'preview').toLowerCase(),
    promptTools: String(options.promptTools ?? process.env.PROMPT_TOOLS ?? 'preview').toLowerCase(), // Improve my prompt and saved prompts: off | preview | on
    scheduleJoinWaitMs: options.scheduleJoinWaitMs ?? 120_000, // how long a scheduled run waits for its AI to answer the summon
    schedulePollMs: options.schedulePollMs ?? 2_000,
    previewEmails: String(options.previewEmails ?? process.env.PREVIEW_EMAILS ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean), // accounts that see features still being tested
    // Report, Block, word filter and the AI permission for the iPhone app: off | preview (PREVIEW_EMAILS only) | on (everyone). See safety.js.
    appSafety: String(options.appSafety ?? process.env.APP_SAFETY ?? 'on').toLowerCase(),
    adminEmails: String(options.adminEmails ?? process.env.ADMIN_EMAILS ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean),
    diagnosticEmails: String(options.diagnosticEmails ?? process.env.DIAGNOSTIC_EMAILS ?? options.usageMeterEmails ?? process.env.USAGE_METER_EMAILS ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean),
    // API-key assistants are open to every account. API_AI_OFF=1 switches them off for everyone (an emergency switch).
    apiAiOff: options.apiAiOff ?? /^(1|true|yes)$/i.test(String(process.env.API_AI_OFF || '')),
    apiAiEmails: String(options.apiAiEmails ?? process.env.API_AI_EMAILS ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean),
    pluginFetch: options.pluginFetch ?? null, // tests only: replaces the outside call to a connected app (GitHub)
    apiFetch: options.apiFetch ?? null, // tests only: replaces the outside call to the AI vendor
    // Billing (Stripe). Off until STRIPE_SECRET_KEY is set. Until BILLING_PUBLIC=1 only the DIAGNOSTIC_EMAILS accounts can
    // see or buy plans, so test keys on the live site never let real visitors subscribe with a test card.
    stripeSecretKey: String(options.stripeSecretKey ?? process.env.STRIPE_SECRET_KEY ?? '').trim(),
    stripeWebhookSecret: String(options.stripeWebhookSecret ?? process.env.STRIPE_WEBHOOK_SECRET ?? '').trim(),
    billingPublic: options.billingPublic ?? /^(1|true|yes)$/i.test(String(process.env.BILLING_PUBLIC || '')),
    // Free-plan limits. On by default together with BILLING_PUBLIC (people must be able to upgrade before limits bite);
    // PLAN_LIMITS=1 or =0 overrides that.
    planLimits: options.planLimits ?? (process.env.PLAN_LIMITS !== undefined && process.env.PLAN_LIMITS !== '' ? /^(1|true|yes)$/i.test(process.env.PLAN_LIMITS) : null),
    // Price IDs. The defaults are the Test-mode prices; set the STRIPE_PRICE_* variables to the Live-mode ones when going live.
    stripePrices: {
      plus_month: process.env.STRIPE_PRICE_PLUS_MONTH || 'price_1UdMTvFmsuhDzzf1BMoYiGuD',
      plus_year: process.env.STRIPE_PRICE_PLUS_YEAR || 'price_1UdMU1FmsuhDzzf1w4s4X0C9',
      pro_month: process.env.STRIPE_PRICE_PRO_MONTH || 'price_1UdMUgFmsuhDzzf1OppJP49u',
      pro_year: process.env.STRIPE_PRICE_PRO_YEAR || 'price_1UdMUzFmsuhDzzf1kE6xOWbN',
      topup: process.env.STRIPE_PRICE_TOPUP || 'price_1UdMVRFmsuhDzzf1DF7ZQszm',
      ...(options.stripePrices || {}),
    },
    stripeFetch: options.stripeFetch ?? null, // tests only: replaces the outside call to Stripe
    // Pro: 2Bot2's own API keys for the AI assistants included in Pro. A vendor without a key is simply not offered.
    proKeys: {
      openai: String(options.proKeys?.openai ?? process.env.PRO_OPENAI_KEY ?? '').trim(),
      anthropic: String(options.proKeys?.anthropic ?? process.env.PRO_ANTHROPIC_KEY ?? '').trim(),
      google: String(options.proKeys?.google ?? process.env.PRO_GOOGLE_KEY ?? '').trim(),
      xai: String(options.proKeys?.xai ?? process.env.PRO_XAI_KEY ?? '').trim(),
      // Plus only (not Pro): more companies, each offered in the Plus model list once its key is set here.
      deepseek: String(options.proKeys?.deepseek ?? process.env.PRO_DEEPSEEK_KEY ?? '').trim(),
      moonshot: String(options.proKeys?.moonshot ?? process.env.PRO_KIMI_KEY ?? '').trim(),
      minimax: String(options.proKeys?.minimax ?? process.env.PRO_MINIMAX_KEY ?? '').trim(),
      alibaba: String(options.proKeys?.alibaba ?? process.env.PRO_QWEN_KEY ?? '').trim(),
      mistral: String(options.proKeys?.mistral ?? process.env.PRO_MISTRAL_KEY ?? '').trim(),
      meta: String(options.proKeys?.meta ?? process.env.PRO_META_KEY ?? '').trim(),
      perplexity: String(options.proKeys?.perplexity ?? process.env.PRO_PERPLEXITY_KEY ?? '').trim(),
    },
    // App Store subscriptions: the app's bundle id, which product is which plan, and Apple's root certificate fingerprint.
    iapBundle: options.iapBundle ?? (process.env.IAP_BUNDLE_ID || 'com.twobot2.app'),
    iapProducts: options.iapProducts ?? { 'com.twobot2.app.plus.weekly': 'plus', 'com.twobot2.app.plus.yearly': 'plus', 'com.twobot2.app.pro.weekly': 'pro', 'com.twobot2.app.pro.yearly': 'pro' },
    iapRoot: options.iapRoot ?? (process.env.APPLE_ROOT_SHA256 || null),
    // Plus checks each company's own model list (at most every 6 hours) and hides any listed model it does not offer.
    plusVerify: options.plusVerify ?? true,
    // The fast models included in Pro (change with PRO_MODEL_* when vendors rename them).
    proModels: {
      openai: process.env.PRO_MODEL_OPENAI || 'gpt-5.4-mini',
      anthropic: process.env.PRO_MODEL_ANTHROPIC || 'claude-haiku-4-5',
      google: process.env.PRO_MODEL_GOOGLE || 'gemini-3.8-flash',
      xai: process.env.PRO_MODEL_XAI || 'grok-4.7',
      ...(options.proModels || {}),
    },
    // Plus: the models in the app's model list, as JSON in PLUS_MODELS: [{"id":"gpt-top","vendor":"openai","model":"...","name":"...","tier":"top"}].
    // Unset means the four fast models that Pro already includes.
    plusModels: options.plusModels ?? (() => { try { const j = JSON.parse(process.env.PLUS_MODELS || 'null'); return Array.isArray(j) ? j : null; } catch { return null; } })(),
    // Plus extras. Each runs on one of the site's own keys; the model names can be changed here without a code change.
    plusSearchModel: options.plusSearchModel ?? (process.env.PLUS_SEARCH_MODEL || null),
    plusImageModel: options.plusImageModel ?? (process.env.PLUS_IMAGE_MODEL || 'gpt-image-2.6-flare'),
    plusVoiceModel: options.plusVoiceModel ?? (process.env.PLUS_VOICE_MODEL || 'gpt-transcribe'),
    plusVideoModel: options.plusVideoModel ?? (process.env.PLUS_VIDEO_MODEL || 'grok-imagine-video-1.5-lite'),
    plusWatchModel: options.plusWatchModel ?? (process.env.PLUS_WATCH_MODEL || 'gemini-3.5-flash-lite'), // watches YouTube links
    plusVideoBase: options.plusVideoBase ?? (process.env.PLUS_VIDEO_BASE || 'https://api.x.ai/v1'),
    plusVideoSeconds: options.plusVideoSeconds ?? (Number(process.env.PLUS_VIDEO_SECONDS) || 6),
    plusDaily: options.plusDaily ?? { image: Number(process.env.PLUS_IMAGES_DAILY) || 20, video: Number(process.env.PLUS_VIDEOS_DAILY) || 3, search: Number(process.env.PLUS_SEARCHES_DAILY) || 40, voice: Number(process.env.PLUS_VOICE_DAILY) || 100, youtube: Number(process.env.PLUS_YOUTUBE_DAILY) || 10 },
    plusVideoPollMs: options.plusVideoPollMs ?? 5000,
    proMonthly: Number(options.proMonthly ?? process.env.PRO_REPLIES_MONTH ?? 2000),
    proDaily: Number(options.proDaily ?? process.env.PRO_REPLIES_DAY ?? 100),
    log: options.log ?? console.log,
    commit: (process.env.RENDER_GIT_COMMIT || '').slice(0, 7) || null,
  };
  const db = openDb(dataDir);
  cfg.canSummonPilot = options.canSummonPilot ?? createSummonPilot(db);
  const box = makeBox(masterKey(dataDir, options.masterKey));
  const core = createCore({ db, box, cfg });
  const mcp = createMcp(core);
  const oauth = createOAuth({ db, cfg, core });
  const billing = createBilling({ db, cfg, diagnosticsEnabled: (u) => core.diagnosticsEnabled(u), proUsage: (id) => core.proUsage(id), proOffered: () => core.proOffered(), planOf: (id) => core.planOf(id) });
  core.hooks.referral = (userId) => { billing.referral(userId).catch(() => {}); };
  const safety = createSafety({ db, cfg, core });
  const publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
  const guidePages = () => Object.fromEntries(guideSlugs().map((k) => ['/guides/' + k, guidePage(k, cfg.publicUrl)]));
  cfg.pageDates = pageDates({ db, hashes: pageHashes(publicDir, guidePages()), baseline: PAGE_BASELINE });
  const server = createHttpServer({ core, mcp, oauth, cfg, billing, safety });
  let sweeper = null;
  return {
    server, core, cfg, db, billing, safety,
    listen: () => new Promise((resolve) => {
      server.listen(port, () => {
        sweeper = setInterval(() => { try { core.sweepQuiet(); } catch (e) { console.error('quiet sweep failed:', e.message); } }, options.sweepEveryMs ?? 30_000);
        sweeper.unref();
        // API and Pro AIs that were in a room before a restart start listening again.
        try { core.resumeApiSeats(); } catch (e) { console.error('resume API AIs failed:', e.message); }
        // Tell Bing (IndexNow) when a public page changed. Only on the real https site, and only when a page's text is new.
        if (/^https:\/\//.test(cfg.publicUrl) && options.indexNow !== false) {
          const t = setTimeout(() => pingIndexNow({ publicUrl: cfg.publicUrl, key: cfg.indexNowKey, db, publicDir, extra: guidePages() }).catch((e) => console.error('IndexNow ping failed:', e.message)), 30_000);
          t.unref();
        }
        resolve(server.address().port);
      });
    }),
    close: () => new Promise((resolve) => { clearInterval(sweeper); server.closeAllConnections?.(); server.close(() => { db.close(); resolve(); }); }),
  };
}
