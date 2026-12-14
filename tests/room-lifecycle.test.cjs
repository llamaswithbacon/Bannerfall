'use strict';
// Continuity of private rooms: reloads, retreat ownership, concessions and
// rematch votes when seats change hands.
const test=require('node:test'),assert=require('node:assert/strict');
const S=require('../src/session.js'),R=require('../src/engine.js'),W=require('../src/world.js');
const copy=value=>JSON.parse(JSON.stringify(value));
const status=(...codes)=>e=>codes.includes(e.status);

function room(config,joiners){
  let t=1000,session=S.createSession(()=>t);
  session.setPublicOrigin('https://match.example');
  const n=W.mapFor(config.realm||'vale').players,host=config.human??0;
  const keys=Array.from({length:n},S.secret);keys[host]=session.owner;
  const created=copy(session.rpc({protocol:1,op:'create',key:keys[host],config}));
  const id=created.id,invite=created.url&&new URL(created.url).hash.slice(6);
  const send=(i,op,body={})=>copy(session.rpc({protocol:1,op,id,key:keys[i],...body}));
  const l={
    keys,host,send,sync:(i=host)=>send(i,'sync'),advance:ms=>t+=ms,
    reload(edit){
      const saved=copy(session.checkpoint());
      if(edit)edit(saved.match);
      session=S.createSession(()=>t,{restore:saved});
      session.setPublicOrigin('https://match.example');
    }
  };
  for(const i of joiners)send(i,'join',{invite,seat:i});
  return l;
}
// A battle-phase snapshot always carries the field; a world view never
// carries a stale one, and a decided match keeps a resolved encounter.
function consistent(p){
  if(p.phase==='battle'||p.phase==='report')assert.ok(p.state&&p.world.encounter);
  if(p.phase==='world')assert.ok(!p.state&&!p.world.encounter&&p.world.winner===null);
  if(p.phase==='finished'&&p.world){
    assert.notEqual(p.world.winner,null);
    assert.equal(Boolean(p.state),Boolean(p.world.encounter));
    if(p.world.encounter)assert.ok(p.world.encounter.resolved&&p.state.winner!==null);
  }
}

test('in a two-person Vale match only the rider commands and retreats from the wolves at tile 105, across reloads',()=>{
  const l=room({world:true,human:0},[1]);
  let p=l.sync();
  assert.equal(p.phase,'world');assert.equal(p.world.side,0);
  const site=p.world.sites.find(v=>v.pos===105);
  assert.ok(site.guard.some(Boolean));
  const ride={rev:p.rev,command:{type:'travel',to:105}};
  assert.throws(()=>l.send(1,'world',ride),status(403));
  p=l.send(0,'world',ride);
  assert.equal(p.phase,'battle');assert.equal(p.state.neutral,1);
  assert.deepEqual([0,1].map(f=>W.battleSeat(p.state,f)),[0,null]);
  consistent(p);
  const retreat={type:'retreat'};
  for(let n=0;R.active(p.state).side!==0;n++){
    assert.ok(n<30);
    // Neither human may move the wolves, and only the host advances them.
    assert.throws(()=>l.send(0,'command',{rev:p.rev,command:retreat}),status(403));
    assert.throws(()=>l.send(1,'command',{rev:p.rev,command:{type:'defend'}}),status(403));
    assert.throws(()=>l.send(1,'bot',{rev:p.rev}),status(403));
    p=l.send(0,'bot',{rev:p.rev});
  }
  assert.throws(()=>l.send(1,'command',{rev:p.rev,command:retreat}),status(403));
  assert.throws(()=>l.send(1,'concede',{rev:p.rev}),status(409));
  assert.throws(()=>l.send(0,'bot',{rev:p.rev}),status(403));
  l.reload();
  assert.deepEqual(l.sync(1).state,p.state);
  assert.throws(()=>l.send(1,'command',{rev:p.rev,command:retreat}),status(403));
  const before=l.sync();
  const fled=l.send(0,'command',{rev:p.rev,command:{...retreat,id:2,cost:0,troops:[999]}});
  assert.equal(fled.events[0].type,'retreat');
  assert.equal(fled.phase,'report');assert.equal(fled.state.reason,'retreat');
  consistent(fled);
  assert.throws(()=>l.send(0,'command',{rev:fled.rev,command:retreat}),status(409));
  assert.equal(fled.world.players[0].retreated.length,1);
  assert.equal(W.party(fled.world,0).length,W.party(before.world,0).length-1);
  l.reload();
  assert.deepEqual(l.sync(1).world,fled.world);
  p=l.send(1,'return',{rev:fled.rev});
  assert.equal(p.phase,'world');assert.equal(p.state,null);consistent(p);
  assert.deepEqual(l.send(0,'return',{rev:fled.rev}),l.sync());
  assert.ok(p.world.sites.find(v=>v.pos===105).guard.some(Boolean));
  assert.equal(p.world.players[0].defeated,false);
  l.reload();
  assert.deepEqual(l.sync(1).world,p.world);
});

test('a plain skirmish refuses a retreat order without a world commander',()=>{
  const l=room({human:0},[1]);
  const p=l.sync();
  assert.equal(p.phase,'battle');
  const turn=W.battleSeat(p.state,R.active(p.state).side);
  assert.throws(()=>l.send(turn,'command',{rev:p.rev,command:{type:'retreat'}}),status(400));
  assert.deepEqual(l.sync(),p);
});

// Bring the last two banners of a four-seat realm into one duel.
function lastDuel(strip){
  const l=room({world:true,realm:'crossroads',human:0,humans:[0,1,2,3]},[1,2,3]);
  let p=l.sync();
  for(const i of [2,3])p=l.send(i,'concede',{rev:p.rev});
  assert.equal(p.phase,'world');assert.deepEqual(W.living(p.world),[0,1]);
  l.reload(m=>{
    const w=m.world,map=W.board(w),foe=W.active(w,1),h=W.active(w,0);
    w.side=0;
    h.pos=map.neighbors[foe.pos].find(v=>map.passable.has(v)&&!W.heroAt(w,v)&&!W.siteAt(w,v));
    if(strip)for(const v of w.sites)if(v.owner===1)v.owner=null;
  });
  p=l.sync();
  const foe=W.active(p.world,1);
  p=l.send(0,'world',{rev:p.rev,command:{type:'travel',to:foe.pos}});
  assert.equal(p.phase,'battle');
  assert.deepEqual(p.world.encounter.sides,[0,1]);
  return {l,p};
}
for(const strip of [false,true])test(`conceding a battle as one of the last two banners of four ends cleanly${strip?' without towns':''}`,()=>{
  const {l,p}=lastDuel(strip);
  assert.throws(()=>l.send(2,'concede',{rev:p.rev}),status(409));
  const done=l.send(1,'concede',{rev:p.rev});
  assert.equal(done.phase,'finished');assert.equal(done.world.winner,0);
  assert.equal(done.world.players[1].defeated,true);
  consistent(done);
  l.reload();
  for(const i of [0,1,2,3])assert.deepEqual(l.sync(i).world,done.world);
  consistent(l.sync(3));
  assert.throws(()=>l.send(1,'concede',{rev:done.rev}),status(409));
});

function finished(){
  const l=room({world:true,realm:'crossroads',human:0,humans:[0,1,2]},[1,2]);
  let p=l.sync();
  for(const i of [1,2,0])p=l.send(i,'concede',{rev:p.rev});
  assert.equal(p.phase,'finished');assert.equal(p.world.winner,3);
  return {l,p};
}
test('when an absent human is handed to the computer, the remaining accepted votes start the rematch',()=>{
  const {l}=finished();
  l.send(0,'rematch');let p=l.send(1,'rematch');
  assert.equal(p.phase,'finished');assert.deepEqual(p.agreed,[true,true,false,false]);
  l.advance(60000);l.sync(0);l.sync(1);
  // Only the host can retire a seat, never a fellow guest.
  assert.throws(()=>l.send(1,'computer',{seat:2,rev:p.rev}),status(403,409));
  assert.throws(()=>l.send(1,'replace',{seat:2,rev:p.rev}),status(403,409));
  p=l.send(0,'computer',{seat:2});
  assert.equal(p.phase,'world');assert.equal(p.game,2);
  assert.deepEqual(p.config.humans,[0,1]);assert.deepEqual(p.world.config.humans,[0,1]);
  assert.deepEqual(p.agreed,[false,false,false,false]);
  assert.equal(p.world.winner,null);assert.equal(p.world.side,p.config.first);
  consistent(p);
});
test('a human leaving after the others voted starts the rematch, but not before everyone left has agreed',()=>{
  let {l}=finished();
  l.send(1,'rematch');
  let p=l.send(2,'leave');
  p=l.sync();
  assert.equal(p.phase,'finished');assert.deepEqual(p.config.humans,[0,1]);
  p=l.send(0,'rematch');
  assert.equal(p.phase,'world');assert.equal(p.game,2);consistent(p);
  ({l}=finished());
  l.send(0,'rematch');l.send(1,'rematch');
  assert.equal(l.send(2,'leave').phase,'closed');
  p=l.sync(1);
  assert.equal(p.phase,'world');assert.equal(p.game,2);
  assert.equal(p.seats[2],'cpu');
  assert.throws(()=>l.sync(2),status(403));
});

test('restoring a multi-seat checkpoint upgrades its world and keeps every seat',()=>{
  const l=room({world:true,realm:'crossroads',human:0,humans:[0,1,2]},[1,2]);
  const p=l.sync();
  const upgrade=W.upgrade;let seen=null;
  W.upgrade=w=>{seen=w;return upgrade(w);};
  try{l.reload();}finally{W.upgrade=upgrade;}
  assert.ok(seen&&seen.config.realm==='crossroads');
  const after=l.sync(2);
  assert.equal(after.you,2);assert.deepEqual(after.world,p.world);
});
