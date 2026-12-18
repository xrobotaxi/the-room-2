import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { createSummonPilot } from '../src/summon-pilot.js';

test('the private switch defaults off, rejects wildcard and excess entries, and checks verified database rows', () => {
  const db = { get: () => ({email: 'one@example.org'}) };
  for (const config of ['', '*', 'one@example.org,*', 'one@example.org,two@example.org,three@example.org'])
    assert.equal(createSummonPilot(db, config)('u_one'), false);
  assert.equal(createSummonPilot(db, 'one@example.org')(undefined), false);
});

test('only the two confirmed addresses receive team and standby access, even with another admin', async t => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rooms-private-pilot-'));
  const original = process.env.SUMMON_PILOT_EMAILS;
  process.env.SUMMON_PILOT_EMAILS = 'ONE@example.org, two@example.org ';
  const sent = [];
  t.after(() => {
    if (original == null) delete process.env.SUMMON_PILOT_EMAILS;
    else process.env.SUMMON_PILOT_EMAILS = original;
  });
  const app = createApp({port:0, dataDir, adminEmails:'outside@example.org', previewEmails:'outside@example.org',
    masterKey:crypto.randomBytes(32).toString('base64'), mail:async m => { sent.push(m); },
    verifyEmail:true, signupsPerHour:8, indexNow:false, log:()=>{}});
  t.after(async () => { await app.close(); fs.rmSync(dataDir,{recursive:true, force:true}); });
  const base = app.cfg.publicUrl = 'http://127.0.0.1:' + await app.listen();
  for (const [email, allowed] of [['one@example.org',true], ['Two@example.org',true], ['outside@example.org',false], ['one+tag@example.org',false]]) {
    let cookie = '';
    const api = async (route, body) => {
      const res = await fetch(base+'/api/'+route, {method: body ? 'POST':'GET', headers:{cookie,'content-type':'application/json'},body:JSON.stringify(body)});
      assert.equal(res.status, 200);
      if (res.headers.has('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0];
      return res.json();
    };
    assert.equal((await api('me')).user,null);
    const { user } = await api('signup',{email, name:'Test',password:'only for testing',summonPilot:true});
    assert.equal('summonPilot' in user,false);
    assert.equal(app.cfg.canSummonPilot(user.id),false);
    const token = /verify#t=([\w-]+)/.exec(sent.find(m => m.to===email.toLowerCase()).text)[1];
    await api('verify',{token});
    const me = (await api('me')).user;
    assert.equal(me.summonPilot,allowed || undefined);
    assert.equal(app.cfg.canSummonPilot(user.id),allowed);
    const room = (await api('rooms',{name:'Test'})).room.id;
    await api('connections',{provider:'claude'});
    const card = (await api('rooms/'+room)).my_agents[0];
    assert.equal(card.standby_enabled,allowed || undefined);
    assert.equal(app.cfg.canSummonPilot('not-an-account'),false);
  }
});
