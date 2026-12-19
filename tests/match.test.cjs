'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const W=require('../src/world.js'),S=require('../src/session.js'),R=require('../src/engine.js');
const M=require('../src/match.js'),C=require('../src/casualties.js');
const json=x=>JSON.parse(JSON.stringify(x));
const day=w=>{for(let i=0,n=W.living(w).length;i<n;i++)assert.ok(W.act(w,{type:'end'}));};
function visitSite(w,site){
  W.active(w).pos=W.board(w).neighbors[site.pos].find(t=>!W.heroAt(w,t)&&!W.siteAt(w,t));
  assert.ok(W.act(w,{type:'travel',to:site.pos}));
}
test('spending counts committed changes only and moving a garrison is free',()=>{
  const w=W.create(),p=w.players[0],stats=p.stats,cat=W.catalogs[0];
  const plan=W.visit(w).plan;plan.built[3]=true;plan.troops[3]=1;
  const cmd={type:'town',plan,hires:[2,4]};
  assert.equal(W.act(w,cmd),null);assert.deepEqual(stats,M.counters());
  cmd.hires=[2];assert.ok(W.act(w,cmd));
  assert.equal(stats.spent,1100+cat[3].build+cat[3].price);
  assert.equal(stats.units,1);assert.equal(stats.buildings,1);assert.equal(stats.commanders,1);
  const a=W.visit(w).plan,old=json(stats);
  assert.ok(W.act(w,{type:'town',plan:a,garrison:[0,0,0,0,0,0]}));
  assert.deepEqual(stats,old);
  day(w);a.expanded[3]=true;
  assert.ok(W.act(w,{type:'town',plan:a}));assert.equal(stats.upgrades,1);
  assert.equal(p.gold,2400+stats.earned-stats.spent);
  assert.equal(W.validSave(json(w)),true);
});
test('days stop at elimination and captures and mine income accrue to their owner',()=>{
  const w=W.create({realm:'crossroads'}),stats=w.players[0].stats;
  visitSite(w,w.sites.find(t=>t.kind==='town'&&t.owner===null&&!t.guard));
  visitSite(w,w.sites.find(t=>t.kind==='mine'&&!t.guard));
  assert.equal(stats.captures,1);assert.equal(stats.mines,1);
  assert.ok(W.concede(w,2));day(w);
  assert.equal(stats.days,2);assert.equal(stats.earned,1250);
  assert.equal(w.players[2].stats.days,1);assert.equal(w.players[2].stats.earned,0);
});
test('deserters and casualties are distinct and repeat settlement cannot inflate totals',()=>{
  const w=W.create(),a=w.players[0].stats,b=w.players[1].stats;
  visitSite(w,W.active(w,1));const s=W.battle(w);
  while(R.active(s).side!==0)W.battleOrder(w,s,{type:'defend'});
  s.units[0].hp-=2*R.def(s.units[0]).hp;
  assert.ok(W.battleOrder(w,s,{type:'retreat'}));
  assert.ok(W.settle(w,s));assert.equal(W.settle(w,s),false);
  assert.equal(a.lost,1);assert.equal(b.won,1);assert.equal(a.fallen,2);
  assert.equal(a.retreats,1);assert.equal(a.deserted,C.summarize(s).sides[0].totals.deserted);
  assert.ok(a.deserted>0);assert.equal(b.defeated,2);
});
test('neutral guards pay their chest once and have no banner',()=>{
  const w=W.create(),chest=w.sites.find(t=>t.kind==='chest'&&t.guard);
  visitSite(w,chest);const s=W.battle(w);
  for(const u of s.units)if(u.side===1)u.hp=0;
  s.winner=0;assert.ok(W.settle(w,s));
  assert.equal(w.players[0].stats.earned,550);assert.equal(w.players[0].stats.won,1);
  assert.ok(w.players[0].stats.defeated>0);
  assert.deepEqual(w.players[1].stats,M.counters());
});
test('old saves mark missing history as partial and invalid counters are rejected',()=>{
  const w=W.create();for(const p of w.players)delete p.stats;
  assert.ok(W.validSave(w));assert.equal(w.partialStats,true);
  day(w);assert.equal(w.players[0].stats.earned,500);
  w.players[0].stats.spent=-10;assert.equal(W.validSave(w),false);
});
test('a private room freezes time at the final order and resets it on rematch',()=>{
  let time=1000;
  const room=S.createSession(()=>time);room.setPublicOrigin('https://game.example');
  const key=room.owner,guest=S.secret();
  const p=room.rpc({protocol:1,key,op:'create',config:{world:true,human:0}});
  const send=(key,op,args={})=>json(room.rpc({id:p.id,protocol:1,key,op,...args}));
  time=5000;
  const joined=send(guest,'join',{invite:new URL(p.url).hash.slice(6)});
  time+=3723000;
  const result=send(guest,'concede',{rev:joined.rev});
  assert.equal(M.elapsed(result.world),'01:02:03');
  time+=100000;
  assert.equal(M.elapsed(send(key,'sync').world),'01:02:03');
  send(guest,'rematch');const next=send(key,'rematch');
  assert.equal(next.world.startedAt,time);assert.equal(next.world.endedAt,undefined);
  assert.deepEqual(next.world.players[0].stats,M.counters());
});
test('quick battle muster includes expansions even below the ordinary troop cap',()=>{
  const e=globalThis.BannerTown.economy,plan=e.newState();
  plan.troops[0]=1;plan.built[0]=plan.expanded[0]=true;
  assert.deepEqual(M.muster(3,plan.troops,plan),{buildings:1,upgrades:1,units:1,spent:e.spent(plan,W.catalogs[3])});
  plan.built[0]=false;assert.equal(M.muster(3,plan.troops,plan),null);
});
test('private town battles keep purchases sealed until both players deploy',()=>{
  const room=S.createSession();
  room.setPublicOrigin('https://game.example');
  const key=room.owner,guest=S.secret();
  const p=room.rpc({protocol:1,key,op:'create',config:{town:true,factions:[3,4]}});
  const send=(key,op,args={})=>json(room.rpc({id:p.id,protocol:1,key,op,...args}));
  send(guest,'join',{invite:new URL(p.url).hash.slice(6)});
  const plan=globalThis.BannerTown.economy.newState();
  plan.built[0]=true;plan.troops[0]=2;
  send(key,'recruit',{army:plan.troops,plan});
  const waiting=send(guest,'sync');
  assert.equal(waiting.muster,undefined);assert.equal(waiting.state,null);
  plan.expanded[0]=true;
  const battle=send(guest,'recruit',{army:plan.troops,plan});
  assert.deepEqual(battle.state.muster.map(r=>r.upgrades),[0,1]);
  assert.equal(battle.state.muster[1].spent,W.catalogs[4][0].build+W.catalogs[4][0].expand+W.catalogs[4][0].price*2);
});
test('a returning commander cannot replace a visitor and reappears on the town tile',()=>{
  const w=W.create(),home=W.home(w);
  assert.ok(W.act(w,{type:'town',plan:W.visit(w).plan,hires:[2]}));
  visitSite(w,W.active(w,1));
  const s=W.battle(w);
  while(R.active(s).side!==0)W.battleOrder(w,s,{type:'defend'});
  W.battleOrder(w,s,{type:'retreat'});W.settle(w,s);W.leaveBattle(w);
  const rehire=()=>W.act(w,{type:'town',plan:W.visit(w).plan,hires:[0]});
  assert.equal(rehire(),null);assert.equal(W.visitor(w).id,2);
  assert.ok(W.act(w,{type:'travel',to:W.board(w).neighbors[home][0]}));
  assert.ok(rehire());assert.equal(W.visitor(w).id,0);
});
