// Sends the few emails the site needs (today: password reset links) through Resend's HTTPS API.
// Nothing is sent unless RESEND_API_KEY and MAIL_FROM are set; without them the site still runs,
// and a reset request simply cannot deliver a link (the server log says so, without printing the link).
import { safePost } from './outbound.js';

export function createMailer(env = process.env) {
  const key = env.RESEND_API_KEY;
  const from = env.MAIL_FROM;
  if (!key || !from) return null;
  return async function send({ to, subject, text }) {
    const r = await safePost('https://api.resend.com/emails', {
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from, to: [to], subject, text }),
    });
    if (r.status < 200 || r.status >= 300) throw new Error(`mail provider answered ${r.status}`);
  };
}
