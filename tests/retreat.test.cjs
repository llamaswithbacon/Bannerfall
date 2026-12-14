'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const W=require('../src/world.js'), R=require('../src/engine.js'), AI=require('../src/ai.js');
const copy=x=>JSON.parse(JSON.stringify(x));
const empty=()=>[0,0,0,0,0,0];
const travel=(w,to)=>W.act(w,{type:'travel',to});
const end=w=>W.act(w,{type:'end'});
const order=(w,s,cmd={type:'retreat'})=>W.battleOrder(w,s,cmd);
const rehire=(w,...ids)=>W.act(w,{type:'town',plan:W.visit(w).plan,hires:ids});
function engage(w,t){
  const map=W.board(w),h=W.active(w);
  h.pos=map.neighbors[t].find(v=>!W.heroAt(w,v)&&!W.siteAt(w,v));
  assert.ok(travel(w,t));
  assert.ok(w.encounter);
  return W.battle(w);
}
function turn(w,s,flank){
  for(let n=0;n<30 && R.active(s).side!==flank;n++)assert.ok(order(w,s,{type:'defend'}));
  assert.equal(R.active(s).side,flank);
}
function finish(w,s){
  assert.notEqual(s.winner,null);
  assert.ok(W.settle(w,s));
  assert.equal(W.settle(w,s),false);
  assert.ok(W.validSave(copy(w)));
  if(w.winner===null)assert.ok(W.leaveBattle(w));
}
test('retreat is a world order and the preview accounts for casualties, wounds and desertion per type',()=>{
  const w=W.create(),field=R.create(),untouched=copy(field);
  assert.equal(W.retreatPlan(w,field),null);
  assert.equal(order(null,field),null);
  assert.deepEqual(field,untouched);
  const h=W.active(w),p=w.players[0];
  h.relics=2;h.mana=18;h.troops=[16,12,8,5,3,1];
  const s=engage(w,W.active(w,1).pos);
  turn(w,s,0);
  // Wounds on a living front creature count as one whole survivor.
  for(const [i,n] of [11,8,5,2,0,1].entries()){
    s.units[i].hp=n?n*R.def(s.units[i]).hp-2:0;
  }
  s.mana[0]=7;
  const before=copy([w,s]);
  assert.deepEqual(W.retreatPlan(w,s),{side:0,flank:0,id:0,survivors:[11,8,5,2,0,1],
    troops:[8,6,4,2,0,1],reserve:empty(),mana:7,relics:2,cost:1000});
  assert.deepEqual([w,s],before);
  // The sender cannot override the commander, survivors, cost or mana.
  const events=order(w,s,{type:'retreat',id:1,cost:0,troops:[999],mana:20});
  assert.equal(events[0].type,'retreat');
  assert.equal(s.reason,'retreat');assert.equal(s.winner,1);
  assert.equal(order(w,s),null);
  finish(w,s);
  assert.equal(w.winner,null);assert.equal(p.selected,null);assert.ok(!p.defeated);
  assert.deepEqual(W.living(w),[0,1]);
  assert.equal(W.active(w),undefined);assert.equal(W.routes(w).size,0);
  assert.equal(travel(w,W.home(w)),null);assert.equal(W.act(w,{type:'rest'}),null);
  assert.equal(W.offers(w)[0].id,h.id);
  assert.match(W.offers(w)[0].retinue,/8 Sun Guards/);
  assert.equal(rehire(w,h.id,h.id),null);
  assert.equal(rehire(w,1),null);
  const balance=p.gold;
  assert.ok(rehire(w,h.id));
  assert.equal(p.gold,balance-1000);
  assert.equal(W.active(w).mana,7);assert.equal(W.active(w).relics,2);
  assert.equal(W.capacity(W.active(w)),23);
  assert.deepEqual(W.active(w).troops,[8,6,4,2,0,1]);
  assert.deepEqual(p.enlisted,[0]);assert.deepEqual(p.retreated,[]);
  assert.equal(rehire(w,h.id),null);
  assert.ok(W.validSave(copy(w)));
});

test('a banner can pass days without a commander, collect income and rehire after loading',()=>{
  let w=W.create({mode:'hotseat'});w.players[0].gold=0;
  const s=engage(w,W.active(w,1).pos);
  turn(w,s,0);assert.ok(order(w,s));finish(w,s);
  w=copy(w);assert.ok(W.validSave(w));
  const tampered=copy(w);
  tampered.players[0].retreated[0].id=1;
  assert.equal(W.validSave(tampered),false);
  const duplicated=copy(w);duplicated.players[0].retreated.push(copy(duplicated.players[0].retreated[0]));
  assert.equal(W.validSave(duplicated),false);
  const before=copy(w);
  assert.equal(rehire(w,0),null);assert.deepEqual(w,before);
  assert.deepEqual(W.choose(w),{type:'end'});
  for(let i=0;i<2;i++){
    assert.ok(end(w));assert.ok(W.choose(w));assert.ok(end(w));
  }
  assert.equal(w.day,3);assert.equal(w.players[0].gold,1000);
  assert.deepEqual(W.choose(w).hires,[0]);
  assert.ok(rehire(w,0));assert.equal(w.players[0].gold,0);
  assert.deepEqual(W.active(w).troops,[7,5,2,0,0,0]);
  assert.ok(W.validSave(copy(w)));
});
test('repeated retreats of hired commanders keep only their own surviving troop types',()=>{
  const w=W.create({realm:'eightrealms',first:7,human:7}),p=w.players[7],officer=W.offers(w)[0];
  p.gold=7000;
  const original=W.active(w);
  assert.ok(rehire(w,officer.id));
  for(const n of [6,5]){
    assert.ok(W.act(w,{type:'select',id:officer.id}));
    W.active(w).troops=[0,0,n+2,0,0,0];
    const s=engage(w,W.active(w,4).pos);turn(w,s,0);
    assert.equal(W.battleSeat(s,0),7);
    assert.ok(order(w,s));finish(w,s);
    assert.equal(W.active(w),original);
    const offered=W.offers(w);
    assert.equal(offered.filter(o=>o.id===officer.id).length,1);
    assert.equal(offered[0].cost,1100);
    const gold=p.gold;
    assert.ok(rehire(w,officer.id));assert.equal(p.gold,gold-1100);
    assert.deepEqual(W.byId(w,officer.id).troops,[0,0,n,0,0,0]);
    assert.equal(W.party(w).length,2);assert.equal(p.enlisted.length,2);
  }
});
test('a mixed commander withdraws from a captured keep, leaving its garrison and their wounds behind',()=>{
  const w=W.create({realm:'crossroads',mode:'hotseat'});
  const t=W.towns(w,null).find(t=>!t.guard&&W.faction(t.house)===1);
  const h=W.active(w);
  h.pos=W.board(w).neighbors[t.pos][0];
  assert.ok(travel(w,t.pos));
  const plan=W.visit(w).plan;
  plan.troops[0]=8;
  assert.ok(W.act(w,{type:'town',plan,garrison:[3,0,0,0,0,0],foreignGarrison:[0,2,0,0,0,0]}));
  const field=copy(h.troops);assert.equal(field[6],5);
  assert.ok(end(w));
  const s=engage(w,t.pos);
  turn(w,s,1);
  const mixed=s.units.find(u=>u.side===1&&u.rank===6);
  assert.equal(R.count(mixed),8);mixed.hp-=3;
  const preview=W.retreatPlan(w,s);
  assert.deepEqual(preview.survivors,field);
  assert.ok(order(w,s));assert.equal(s.winner,null);
  assert.equal(mixed.hp,3*R.def(mixed).hp-3);
  assert.equal(s.garrison,1);assert.ok(R.validBattleSave(copy(s)));
  assert.equal(W.retreatPlan(w,s)?.side===0,false);
  assert.ok(W.validSave(copy(w)));
  turn(w,s,0);
  assert.ok(order(w,s));finish(w,s);
  assert.equal(t.owner,0);assert.equal(t.garrison[0],3);assert.equal(t.garrison[7],2);
  for(let i=0;i<3;i++)assert.ok(end(w));
  assert.ok(rehire(w,h.id));
  assert.deepEqual(W.active(w).troops,field.map(n=>Math.round(n*.75)));
  assert.ok(W.validSave(copy(w)));
});
test('guards keep casualties on a retreat, fight the next visitor and never respawn after defeat',()=>{
  const w=W.create({mode:'hotseat'}),site=W.siteAt(w,105);
  assert.ok(travel(w,site.pos));const s=W.battle(w);turn(w,s,0);
  const wolf=s.units.find(u=>u.faction===2&&u.hp);wolf.hp=R.def(wolf).hp*2;
  assert.ok(order(w,s));finish(w,s);
  assert.equal(site.guard[wolf.slot],2);assert.equal(w.players[0].gold,2400);
  end(w);
  const next=engage(w,site.pos);
  assert.equal(next.config.armies[0][wolf.slot],2);
  while(next.winner===null)assert.ok(order(w,next,AI.choose(next)));
  assert.equal(next.winner,1);finish(w,next);
  assert.equal(site.spent,true);assert.equal(site.guard,undefined);
  assert.equal(w.players[1].gold,2950);
  for(let i=0;i<16;i++)end(w);
  assert.equal(W.siteAt(w,site.pos),undefined);
});
test('retreat from the last undefended town without other heroes eliminates that banner',()=>{
  const w=W.create(),t=W.town(w,1);
  W.active(w,1).pos=t.pos;
  const s=engage(w,t.pos);turn(w,s,1);assert.ok(order(w,s));finish(w,s);
  assert.equal(t.owner,0);assert.equal(w.winner,0);
  assert.deepEqual(w.players[1].retreated,[]);
});
