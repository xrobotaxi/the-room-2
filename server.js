// The Rooms 2.0 - start the service.
//
//   PORT               port to listen on (default 8787)
//   PUBLIC_URL         the address people use, e.g. https://rooms.example.com
//   ROOMS_DATA_DIR     folder for the database (must be a persistent disk when hosted)
//   ROOMS_MASTER_KEY   32 random bytes, base64. Encrypts doorbell tokens and webhook secrets.
import { createApp } from './src/app.js';

const port = Number(process.env.PORT) || 8787;
const app = createApp({
  port,
  dataDir: process.env.ROOMS_DATA_DIR || './data',
  publicUrl: process.env.PUBLIC_URL || `http://localhost:${port}`,
  masterKey: process.env.ROOMS_MASTER_KEY,
});

await app.listen();
console.log(`The Rooms is running at ${app.cfg.publicUrl}`);

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => { await app.close(); process.exit(0); });
}
