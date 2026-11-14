// Same-site check for changes made from the browser: the public address, its www twin and Render's own address are
// all this site; any other site is refused.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

test('browser changes are accepted from this site\'s own addresses and refused from others', async () => {
  process.env.RENDER_EXTERNAL_URL = 'https://the-room-2.onrender.com';
  process.env.ALLOWED_ORIGINS = 'https://extra.example, not a url';
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-origin-'));
  const app = createApp({ port: 0, dataDir, publicUrl: 'https://2bot2.example', mail: async () => {}, masterKey: crypto.randomBytes(32).toString('base64') });
  const port = await app.listen();
  try {
    const post = async (origin) => {
      const res = await fetch(`http://127.0.0.1:${port}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json', ...(origin ? { origin } : {}) }, body: '{}' });
      return { status: res.status, code: (await res.json().catch(() => ({})))?.error?.code };
    };
    for (const ok of ['https://2bot2.example', 'https://www.2bot2.example', 'https://the-room-2.onrender.com', 'https://extra.example', undefined]) {
      assert.notEqual((await post(ok)).code, 'bad_origin', String(ok));
    }
    for (const bad of ['https://evil.example', 'http://2bot2.example', 'https://2bot2.example.evil.example']) {
      assert.equal((await post(bad)).code, 'bad_origin', bad);
    }
  } finally {
    await app.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
    delete process.env.RENDER_EXTERNAL_URL; delete process.env.ALLOWED_ORIGINS;
  }
});
