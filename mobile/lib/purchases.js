// App Store subscriptions. The App Store does the charging; 2Bot2's server checks the signed record Apple hands back and
// turns it into Plus or Pro on the account. If the store part is not in this build (or not on this device), every function
// here answers "not available" instead of failing.
import { Platform } from 'react-native';
import { post, get } from './api';

export const SKU = { plusWeek: 'com.twobot2.app.plus.weekly', plusYear: 'com.twobot2.app.plus.yearly', proWeek: 'com.twobot2.app.pro.weekly' };
let iap = null;
try { if (Platform.OS === 'ios') iap = require('expo-iap'); } catch { iap = null; }
let ready = null;
const connect = () => (ready ||= (async () => { if (!iap) return false; try { await iap.initConnection(); return true; } catch { ready = null; return false; } })()); // a failed try is forgotten, so the next one really tries again

// The subscriptions as the App Store has them, by product id: { price } in the person's own currency. Empty when none are set up yet.
export async function loadPlans() {
  if (!(await connect())) return {};
  try {
    const list = await iap.fetchProducts({ skus: Object.values(SKU), type: 'subs' });
    return Object.fromEntries((list || []).map((p) => [p.id, { price: p.displayPrice, amount: p.price, currency: p.currency }]));
  } catch { return {}; }
}
// Hands the server the records and returns the refreshed account, or null when there was nothing to send.
async function claim(purchases) {
  const tokens = (purchases || []).map((p) => p?.purchaseToken).filter(Boolean);
  if (!tokens.length) return null;
  await post('/iap/apple', { transactions: tokens });
  for (const p of purchases) { try { await iap.finishTransaction({ purchase: p, isConsumable: false }); } catch { /* finished already */ } }
  return (await get('/me')).user;
}
// Buy one subscription. Resolves with the refreshed account once the server has it; null if the person backed out.
export async function buy(sku) {
  if (!(await connect())) throw new Error('Purchases are not available on this device right now.');
  return new Promise((resolve, reject) => {
    let done = false; let ok; let bad;
    const end = (fn, v) => { if (done) return; done = true; ok?.remove(); bad?.remove(); fn(v); };
    ok = iap.purchaseUpdatedListener(async (purchase) => {
      try { end(resolve, await claim([purchase])); } catch (e) { end(reject, e); }
    });
    bad = iap.purchaseErrorListener((e) => {
      if (/cancel/i.test(String(e?.code || '') + String(e?.message || ''))) end(resolve, null);
      else end(reject, new Error(e?.message || 'The purchase did not go through.'));
    });
    iap.requestPurchase({ request: { apple: { sku } }, type: 'subs' }).catch((e) => {
      if (/cancel/i.test(String(e?.code || '') + String(e?.message || ''))) end(resolve, null);
      else end(reject, new Error(e?.message || 'The purchase did not go through.'));
    });
  });
}
// Restore, and the quiet check each time the app opens: send whatever this Apple ID still holds. Returns the refreshed account or null.
export async function restore({ quiet } = {}) {
  if (!(await connect())) { if (quiet) return null; throw new Error('Purchases are not available on this device right now.'); }
  try { if (!quiet) await iap.restorePurchases(); return await claim(await iap.getAvailablePurchases()); }
  catch (e) { if (quiet) return null; throw e; }
}
