// The iPhone app asks the site for the oldest app version still allowed (so an old build can be told to update).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

let app, base, dataDir;
before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-appver-'));
  app = createApp({ port: 0, dataDir, mail: async () => {}, masterKey: crypto.randomBytes(32).toString('base64') });
  base = `http://127.0.0.1:${await app.listen()}`;
});
after(async () => { delete process.env.APP_MIN_VERSION; delete process.env.APP_UPDATE_TEST; await app.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

test('app-version: nobody is forced to update unless APP_MIN_VERSION is set; bad values are ignored', async () => {
  const get = async () => (await fetch(base + '/api/app-version')).json();
  delete process.env.APP_MIN_VERSION;
  assert.deepEqual(await get(), { min: '0.0.0', test: false });
  process.env.APP_MIN_VERSION = '1.0.3';
  assert.deepEqual(await get(), { min: '1.0.3', test: false });
  process.env.APP_MIN_VERSION = 'soon';
  assert.deepEqual(await get(), { min: '0.0.0', test: false });
});

test('app-version: the test switch shows only for an owner account', async () => {
  process.env.APP_UPDATE_TEST = '1';
  assert.equal((await (await fetch(base + '/api/app-version')).json()).test, false, 'signed out sees nothing');
});
