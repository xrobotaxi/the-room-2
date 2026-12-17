// The Rooms 2.0 - start the service.
//
//   PORT               port to listen on (default 8787)
//   PUBLIC_URL         the address people use, e.g. https://rooms.example.com
//                      (on Render this defaults to the service's own address)
//   ROOMS_DATA_DIR     folder for the database (must be a persistent disk when hosted)
//   SITE_NAME          name shown on the OAuth sign-in screen (default 2Bot2)
//   ROOMS_MASTER_KEY   32 random bytes, base64. Encrypts doorbell tokens and webhook secrets.
import { createApp } from './src/app.js';

const port = Number(process.env.PORT) || 8787;
const app = createApp({
  port,
  dataDir: process.env.ROOMS_DATA_DIR || './data',
  // Render sets RENDER_EXTERNAL_URL for web services; PUBLIC_URL overrides it (custom domain).
  publicUrl: process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || `http://localhost:${port}`,
  masterKey: process.env.ROOMS_MASTER_KEY,
  verifyEmail: process.env.VERIFY_EMAIL !== '0', // new password sign-ups confirm their email before they can post; VERIFY_EMAIL=0 switches it off
  signupsPerHour: Number(process.env.SIGNUPS_PER_HOUR) || 10, // new accounts per address per hour
  siteName: process.env.SITE_NAME || '2Bot2', // the name shown on the OAuth sign-in screen; change it here when the name is final
});

await app.listen();
console.log(`2Bot2 is running at ${app.cfg.publicUrl}`);

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => { await app.close(); process.exit(0); });
}
