import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';

const version = '2026-07-28';
const ext = 'io.modelcontextprotocol/tasks';
async function setup(t, enabled = true) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'standby-'));
  const allowed = new Set();
  const app = createApp({ port: 0, dataDir, canSummonPilot: id => allowed.has(id), mail:null, log:()=>{},
    masterKey: crypto.randomBytes(32).toString('base64'), indexNow: false, mergeWindowMs: 0 });
  const base = app.cfg.publicUrl = 'http://127.0.0.1:' + await app.listen();
  t.after(async () => { await app.close(); fs.rmSync(dataDir, { recursive:true, force:true }); });
  let cookie = '', id = 0;
  async function api(url, body) {
    const res = await fetch(base + '/api/' + url, { method: body ? 'POST':'GET',
      headers: { cookie, 'content-type':'application/json' }, body: JSON.stringify(body) });
    if (res.headers.has('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0];
    const data = await res.json();
    assert.equal(res.status, 200, JSON.stringify(data.error));
    return data;
  }
  const {user} = await api('signup', { name:'Pilot', email:'standby@example.com', password:'pilot password' });
  if (enabled) allowed.add(user.id);
  const room = (await api('rooms',{ name:'Pilot room' })).room.id;
  const ai = await api('connections',{provider:'claude'});
  async function rpc(method, p={}, {url=ai.mcp_url, capable=true, header=version, requestId=++id}={}) {
    const name = p.name || p.taskId;
    const res = await fetch(url, {method:'POST', headers:{ 'content-type':'application/json',
      accept:'application/json, text/event-stream', 'mcp-protocol-version':header,'mcp-method':method,
      ...(name ? {'mcp-name':name}:{}) }, body:JSON.stringify({jsonrpc:'2.0', id:requestId, method,
      params:{ ...p,_meta:{'io.modelcontextprotocol/protocolVersion':version,
        'io.modelcontextprotocol/clientCapabilities':capable ? {extensions:{[ext]:{}}}:{} } } })});
    return res.json();
  }
  const arm = (args={}, opts) => rpc('tools/call',{name:'rooms_standby',arguments:{room,...args}},opts);
  return {app,api,rpc,room,ai,arm,allowed,user};
}
test('experimental tool is off when disabled', async t => {
  const { app, api, rpc, arm, ai } = await setup(t, false);
  assert.equal('summonPilot' in (await api('me')).user, false);
  assert.equal('standby_enabled' in ai.agent, false);
  assert.equal('standby_until' in ai.agent, false);
  assert.deepEqual((await rpc('server/discover')).result.capabilities,{tools:{},events:{}});
  assert.equal((await rpc('tools/list')).result.tools.some(x=>x.name==='rooms_standby'),false);
  assert.ok((await arm()).error);
  assert.equal(app.db.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='claude_standby'"),undefined);
});
test('an unrelated signed-in account cannot discover or use the pilot, including in a shared room',async t=>{
  const {app, api, rpc, arm, room, ai}=await setup(t);
  assert.equal((await api('me')).user.summonPilot,true);
  const {taskId}=(await arm()).result;
  const {user}=await api('signup',{name:'Guest',email:'other@example.com',password:'guest password',summonPilot:true});
  assert.equal('summonPilot' in user,false);
  app.db.run("INSERT INTO room_members (room_id,user_id,role,joined) VALUES (?,?,'member',?)",room,user.id,Date.now());
  const other=await api('connections',{provider:'claude',label:ai.agent.label});
  const opts={url:other.mcp_url};
  const guestRoom=await api('rooms/'+room);
  assert.equal('standby_enabled' in guestRoom.my_agents[0],false);
  assert.equal('standby_until' in guestRoom.my_agents[0],false);
  assert.deepEqual((await rpc('server/discover',{},opts)).result.capabilities,{tools:{},events:{}});
  assert.equal((await rpc('tools/list',{},opts)).result.tools.some(x=>x.name==='rooms_standby'),false);
  assert.ok((await arm({},opts)).error);
  for(const op of ['tasks/get','tasks/cancel','tasks/update']) assert.equal((await rpc(op,{taskId},opts)).error.code,-32601);
  const inv=(await api('rooms/'+room+'/summon',{connection_id:other.agent.id})).invitation;
  assert.equal(inv.via,null);
  assert.equal((await rpc('tasks/get',{taskId})).result.status,'working');
  assert.equal(app.db.get("SELECT COUNT(*) AS n FROM claude_standby").n,1);
});
test('removing eligibility shuts off delivery immediately and keeps ordinary summons available',async t=>{
  const {app,api,arm,rpc,room,ai,allowed}=await setup(t);
  const {taskId}=(await arm()).result;
  allowed.clear();
  assert.equal((await rpc('tasks/get',{taskId})).error.code,-32601);
  const inv=(await api('rooms/'+room+'/summon',{connection_id:ai.agent.id})).invitation;
  assert.equal(inv.via,null);
  assert.equal((await rpc('tools/call',{name:'rooms_join',arguments:{room}})).result.isError,false);
  assert.equal(app.db.get('SELECT status FROM claude_standby WHERE id=?',taskId).status,'working');
});
test('rotating the private link invalidates an active wait and cancels a reserved invitation',async t=>{
  const {app,api,arm,room,ai}=await setup(t);
  await arm();
  const inv=(await api('rooms/'+room+'/summon',{connection_id:ai.agent.id})).invitation;
  assert.equal(inv.via,'claude_standby');
  app.db.run('UPDATE connections SET token_hash=? WHERE id=?','new-hash',ai.agent.id);
  assert.equal(app.db.get('SELECT COUNT(*) AS n FROM claude_standby').n,0);
  assert.equal(app.db.get('SELECT status FROM invitations WHERE id=?',inv.id).status,'cancelled');
});
test('only the pilot gets room-specific event readiness, with global subscriptions covering both rooms',async t=>{
  const {app,api,room,allowed,user}=await setup(t);
  const other=(await api('rooms',{name:'Second room'})).room.id;
  const astra=(await api('connections',{provider:'chatgpt_dot'})).agent;
  const armed=async id=>(await api('rooms/'+id)).my_agents.find(c=>c.id===astra.id).armed;
  app.db.run(`INSERT INTO event_subs (id,connection_id,name,args,url,secret_enc,expires,active,created,refreshed)
              VALUES ('test',?,'room.invitation',?,'https://example.invalid','unused',?,1,1,1)`,
              astra.id,JSON.stringify({room}),Date.now()+60000);
  assert.deepEqual(await armed(room),['events']);
  assert.deepEqual(await armed(other),[]);
  allowed.clear();
  assert.deepEqual(await armed(other),['events']);
  allowed.add(user.id);
  app.db.run("UPDATE event_subs SET args='{}'");
  assert.deepEqual(await armed(other),['events']);
  app.db.run("UPDATE event_subs SET active=0");
  assert.deepEqual(await armed(room),[]);
});
test('a wait belongs to one room and ends when membership is removed',async t=>{
  const {app,api,rpc,arm,room,ai,user}=await setup(t);
  const other=(await api('rooms',{name:'Second room'})).room.id;
  const {taskId}=(await arm()).result;
  const inv=(await api('rooms/'+other+'/summon',{connection_id:ai.agent.id})).invitation;
  assert.equal(inv.via,null);
  assert.equal((await rpc('tasks/get',{taskId})).result.status,'working');
  assert.equal((await api('rooms/'+other)).my_agents[0].standby_until,null);
  app.db.run('DELETE FROM room_members WHERE user_id=? AND room_id=?',user.id,room);
  assert.equal((await rpc('tasks/get',{taskId})).error.code,-32602);
  assert.equal(app.db.get('SELECT COUNT(*) AS n FROM claude_standby').n,0);
});
test('standby enforces the wire protocol, membership, duration and cancellation',async t=>{
  const {rpc,arm,app,api}=await setup(t);
  const chatgpt = await api('connections',{provider:'chatgpt_dot'});
  const discovered = await rpc('server/discover',{}, {url:chatgpt.mcp_url});
  assert.deepEqual(discovered.result.capabilities,{tools:{},events:{}});
  assert.equal((await rpc('tools/list',{}, {url:chatgpt.mcp_url})).result.tools.some(x=>x.name==='rooms_standby'),false);
  assert.deepEqual((await rpc('server/discover')).result.capabilities.extensions[ext], {});
  assert.ok((await rpc('tools/list')).result.tools.find(x=>x.name==='rooms_standby'));
  assert.equal((await arm({}, {capable:false})).error.code,-32021);
  assert.equal((await arm({}, {header:'2025-03-26'})).error.code,-32020);
  for (const args of [{room:'other'}, {wait_minutes:0}, {wait_minutes:481}])
    assert.equal((await arm(args)).error.code,-32602);
  const {taskId,ttlMs}=(await arm()).result;
  assert.equal(ttlMs, 75*60000);
  assert.equal((await rpc('tasks/get',{taskId},{capable:false})).error.code,-32021);
  const other = await api('connections',{provider:'claude'});
  assert.equal((await rpc('tasks/get',{taskId},{url:other.mcp_url})).error.code,-32602);
  assert.deepEqual((await rpc('tasks/cancel',{taskId})).result,{resultType:'complete'});
  assert.equal((await rpc('tasks/get',{taskId})).result.status,'cancelled');
  const next = (await arm()).result.taskId;
  app.db.run('UPDATE claude_standby SET deadline=? WHERE id=?',Date.now()-10,next);
  assert.equal((await rpc('tasks/get',{taskId:next})).result.status,'cancelled');
});
test('one simulated Claude chat claims a summon before the routine, including retries', async t=>{
  const {api,rpc,room,ai,app,arm}=await setup(t);
  const {taskId,status}= (await arm({wait_minutes:480},{requestId:'arm-1'})).result;
  assert.equal(status,'working');
  assert.equal((await arm({wait_minutes:480},{requestId:'arm-1'})).result.taskId,taskId);
  assert.equal((await arm()).result.isError,true);
  const card = async () => (await api('rooms/'+room)).my_agents.find(a=>a.id===ai.agent.id);
  assert.ok(Date.parse((await card()).standby_until)>Date.now()+470*60000);
  app.db.run("UPDATE connections SET doorbell_kind='claude_task' WHERE id=?",ai.agent.id);
  const summon = async () => (await api('rooms/'+room+'/summon',{connection_id:ai.agent.id})).invitation;
  const inv = await summon();
  assert.equal(inv.via,'claude_standby');
  assert.equal((await summon()).id,inv.id);
  app.db.run('UPDATE invitations SET t_ring_done=1 WHERE id=?',inv.id);
  await app.core.checkSilentSummons();
  assert.match(app.db.get('SELECT retry_info FROM invitations WHERE id=?',inv.id).retry_info,/skipped/);
  assert.equal((await rpc('tools/call',{name:'rooms_pending_invitations',arguments:{}})).result.structuredContent.invitations.length,0);
  const got=(await rpc('tasks/get',{taskId})).result;
  assert.equal(got.status,'completed');
  assert.deepEqual(JSON.parse(got.result.content[0].text),{invitation_id:inv.id});
  assert.equal((await card()).state,'summoned');
  const noId = await rpc('tools/call',{name:'rooms_join',arguments:{room}});
  assert.equal(noId.result.isError,true);
  const join = await rpc('tools/call',{name:'rooms_join',arguments:{room,invitation_id:inv.id}});
  assert.equal(join.result.isError,false);
  const presence = () => app.db.get('SELECT cursor, joined FROM presence WHERE room_id=? AND connection_id=?',room,ai.agent.id);
  const before = presence();
  await api('rooms/'+room+'/messages',{text:'Leave this message unread.'});
  const replay = await rpc('tools/call',{name:'rooms_join',arguments:{room,invitation_id:inv.id}});
  assert.equal(replay.result.isError,true);
  assert.deepEqual(presence(),before);
  assert.equal((await card()).state,'in_room');
  assert.equal((await card()).standby_until,null);
});
