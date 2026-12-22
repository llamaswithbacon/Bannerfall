'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createSession,createHost,legalArmy}=require('../host/server.cjs');
const S=require('../src/session.js'),R=require('../src/engine.js'),W=require('../src/world.js'),AI=require('../src/ai.js');
const copy=value=>JSON.parse(JSON.stringify(value));
const status=number=>e=>e.status===number;

function room(config={},clock){
  const session=createSession(clock);
  session.setPublicOrigin('https://game.example');
  const host=session.owner,guest=S.secret();
  const send=(key,op,body={})=>copy(session.rpc({protocol:1,key,op,...body}));
  const created=send(host,'create',{config});
  const id=created.id,invite=new URL(created.url).hash.slice(6);
  const play=(key,op,body={})=>send(key,op,{id,...body});
  const sync=(key=host)=>play(key,'sync');
  return {session,send,play,host,guest,created,id,invite,sync,join:()=>play(guest,'join',{invite})};
}

test('each private invitation admits a single guest and refresh retains the seat',()=>{
  const {send,host,guest,created,id,invite,join,sync}=room({human:1,world:true});
  assert.equal(created.phase,'waiting');
  assert.equal(created.you,1);assert.ok(!created.url.includes(host));
  assert.throws(()=>send(guest,'create'),status(403));
  const view=send(guest,'invitation',{invite});
  assert.equal(view.phase,'invite');assert.equal(view.you,0);
  assert.equal(view.state,undefined);assert.equal(view.world,undefined);
  const joined=join();assert.equal(joined.phase,'world');
  assert.equal(joined.url,undefined);
  assert.equal(joined.world.side,1);
  assert.deepEqual(joined,send(guest,'invitation',{invite}));
  assert.deepEqual(joined,join());
  assert.throws(()=>send(S.secret(),'join',{id,invite}),status(403));
  assert.throws(()=>send(S.secret(),'sync',{id}),status(403));
  assert.ok(!JSON.stringify(sync()).includes(guest));
  assert.ok(!JSON.stringify(sync(guest)).includes(host));
});

test('turn ownership, revision checks and town costs are authoritative',()=>{
  const {play,host,guest,join,sync}=room({world:true,town:true});
  join();
  let old=sync();
  assert.equal(old.config.town,false);
  const travel={command:{type:'travel',to:W.homes[0]},rev:old.rev};
  assert.throws(()=>play(guest,'world',travel),status(403));
  assert.deepEqual(sync(),old);
  const entered=play(host,'world',travel);
  assert.ok(entered.events.some(e=>e.type==='visit'));
  assert.throws(()=>play(host,'world',travel),status(409));
  const plan=W.visit(entered.world).plan;
  const cmd={type:'town',plan,hires:[2,4]};
  cmd.plan.troops[0]++;
  assert.throws(()=>play(host,'world',{rev:entered.rev,command:cmd}),status(400));
  assert.deepEqual(sync(),entered);
  cmd.hires=[2];
  assert.throws(()=>play(host,'world',{rev:entered.rev,command:cmd}),status(400));
  const left=play(host,'world',{rev:entered.rev,command:{type:'travel',to:W.tile(4,8)}});
  cmd.plan=W.visit(left.world).plan;
  const hired=play(host,'world',{rev:left.rev,command:cmd});
  assert.equal(hired.world.players[0].gold,1300);
  assert.equal(W.visitor(sync(guest).world).id,2);
  assert.throws(()=>play(host,'world',{rev:hired.rev,command:{...cmd,plan:W.visit(hired.world).plan,hires:[4]}}),status(400));
  const selected=play(host,'world',{rev:hired.rev,command:{type:'select',id:2}});
  const x=W.active(selected.world);
  x.troops[0]++;
  const exchange=play(host,'world',{rev:selected.rev,command:{type:'exchange',id:0,troops:x.troops}});
  assert.equal(W.byId(exchange.world,0).troops[0],8);
  assert.equal(W.active(exchange.world).troops[0],x.troops[0]);
  assert.throws(()=>play(host,'world',{rev:exchange.rev,command:{type:'rest'}}),status(400));
});

for(const human of [0,1])test('computer controls shrine wardens and both browsers return to the same map, host seat '+human,()=>{
  const {play,host,guest,join,sync}=room({world:true,human,first:0});
  const rider=human===0?host:guest,observer=human===0?guest:host;
  const joined=join();
  const opened=human===1?play(host,'world',{rev:joined.rev,command:{type:'end'}}):joined;
  let state=play(rider,'world',{rev:opened.rev,command:{type:'travel',to:W.tile(9,8)}});
  assert.equal(state.phase,'battle');
  assert.equal(state.state.neutral,1);
  assert.throws(()=>play(rider,'world',{rev:state.rev,command:{type:'end'}}),status(409));
  while(state.phase==='battle'){
    const turn=R.active(state.state).side;
    assert.equal(W.battleSeat(state.state,1),null);
    const command=AI.choose(state.state);
    assert.throws(()=>play(observer,'command',{rev:state.rev,command}),status(403));
    if(turn===1)assert.throws(()=>play(rider,'command',{rev:state.rev,command}),status(403));
    state=turn===0?play(rider,'command',{rev:state.rev,command}):play(host,'bot',{rev:state.rev});
    assert.equal(state.rev,sync().rev);
    assert.ok(state.rev<600);
  }
  assert.equal(state.phase,'report');
  assert.equal(state.world.encounter.resolved,true);
  assert.equal(state.world.players[0].gold,3200);
  const resumed=play(host,'return',{rev:state.rev});
  const other=play(guest,'return',{rev:state.rev});
  assert.equal(resumed.phase,'world');
  assert.equal(other.state,null);
  assert.deepEqual(resumed.world,other.world);
  assert.equal(W.active(resumed.world).relics,1);
  assert.equal(W.active(resumed.world).mana,19);
});

test('a player leaving closes both seats and consent to rematch alternates initiative',()=>{
  for(const world of [true,false]){
    const {play,host,guest,join,sync}=room({world});
    let board=join();
    board=play(guest,'concede',{rev:board.rev});
    assert.equal(board.phase,'finished');
    assert.equal((board.world||board.state).winner,0);
    play(guest,'rematch',{rev:board.rev});
    assert.deepEqual(sync().agreed,[false,true]);
    const again=play(host,'rematch',{rev:board.rev});
    assert.equal(again.game,2);
    assert.equal(again.config.first,1);
    assert.equal(again.phase,world?'world':'battle');
    assert.equal(play(host,'leave').phase,'closed');
    assert.equal(sync(guest).phase,'closed');
  }
});

test('guest replacement preserves the board and revokes the old seat',()=>{
  let now=100;
  const {session,host,guest,play,join,sync}=room({},()=>now);
  join();
  const before=sync();
  assert.throws(()=>play(host,'replace'),status(409));
  now+=30000;
  const fresh=play(host,'replace');
  assert.equal(fresh.peer,false);
  assert.throws(()=>sync(guest),status(403));
  const replacement=S.secret();
  const resumed=play(replacement,'join',{invite:new URL(fresh.url).hash.slice(6)});
  assert.deepEqual(resumed.state,before.state);
  const saved=copy(session.checkpoint());
  const restored=createSession(()=>now,{restore:saved});
  assert.equal(restored.owner,host);
  const view=restored.rpc({op:'sync',key:replacement,id:before.id,protocol:1});
  assert.deepEqual(view.state,resumed.state);
  assert.equal(view.url,undefined);
});

test('simultaneous town drafts stay hidden and respect the gold and plot caps',()=>{
  const {play,host,guest,join,sync}=room({town:true});
  const open=join();
  assert.equal(open.phase,'recruiting');
  assert.equal(legalArmy(0,[0,0,0,0,0,0]),false);
  assert.equal(legalArmy(0,[1,1,1,1,1,0]),false);
  assert.throws(()=>play(host,'recruit',{army:[999,0,0,0,0,0]}),status(400));
  const army=[8,5,3,1,0,0];
  play(host,'recruit',{army,rev:open.rev});
  const snapshot=sync(guest);
  assert.deepEqual(snapshot.ready,[true,false]);
  assert.equal(snapshot.sealed,undefined);
  assert.equal(snapshot.state,null);assert.equal(snapshot.world,null);
  const both=play(guest,'recruit',{army,rev:open.rev});
  assert.equal(both.phase,'battle');assert.deepEqual(both.state.config.armies,[army,army]);
});

test('the optional HTTP host limits the serving root to game assets',async t=>{
  const {session,server}=createHost();
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>{server.close();server.closeAllConnections();});
  const origin='http://127.0.0.1:'+server.address().port;
  session.setPublicOrigin(origin);
  const base=origin+session.route;
  const index=await (await fetch(base)).text();
  for(const [,name] of index.matchAll(/(?:src|href)="([^"]+)"/g)){
    const response=await fetch(base+name,{method:'HEAD'});
    assert.equal(response.status,200,name);
  }
  for(const path of ['host/server.cjs','tests/engine.test.cjs','README.md','.git/config']){
    assert.equal((await fetch(base+path)).status,404);
  }
  assert.equal((await fetch(origin)).status,404);
  const api=(body,headers={})=>fetch(base+'api',{method:'POST',headers:{'Content-Type':'application/json',...headers},body});
  assert.equal((await api('a'.repeat(4100))).status,413);
  assert.equal((await api('{}',{'Content-Type':'text/plain'})).status,415);
  const response=await api(JSON.stringify({protocol:1,key:session.owner,op:'sync'}));
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{phase:'lobby'});
});
