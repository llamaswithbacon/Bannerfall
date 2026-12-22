'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const W=require('../src/world.js');
const R=require('../src/engine.js');
const AI=require('../src/ai.js');
const D=require('../src/data.js');
const {tile,act,active,homes,byId,party}=W;
const end=w=>act(w,{type:'end'});
const travel=(w,to)=>act(w,{type:'travel',to});
const shop=(w,hires=[],plan=W.visit(w).plan)=>act(w,{type:'town',plan,hires});
const day=w=>{end(w);return end(w);};
function checkNoChange(w,order){
  const before=structuredClone(w);
  assert.equal(act(w,order),null);
  assert.deepEqual(w,before);
}

test('the valley is mirrored, both bridges are passable and sites are reachable',()=>{
  const w=W.create(),l=W.routes(w,active(w,0)),r=W.routes(w,active(w,1));
  assert.deepEqual(W.tiles.filter(t=>W.col(t)===12),[tile(12,4),tile(12,11)]);
  for(const t of W.tiles){
    assert.ok(W.passable.has(W.mirror(t)));
    assert.deepEqual(l.get(t)?.map(W.mirror),r.get(W.mirror(t)));
  }
  for(const v of w.sites){
    assert.ok(l.has(v.pos)&&r.has(v.pos));
    if(v.kind==='town'||v.kind==='shrine')for(const path of l.values()){
      assert.ok(!path.slice(0,-1).includes(v.pos));
    }
  }
  const far=W.orderTo(w,homes[1]);
  assert.equal(l.get(far.to).length,5);
  checkNoChange(w,{type:'travel',to:homes[1]});
  checkNoChange(w,{type:'travel',to:tile(12,8)});
  checkNoChange(w,{type:'select',id:1});
});

test('an empty town can hire a commander and both new riders have independent turns',()=>{
  for(const side of [0,1]){
    const w=W.create({first:side}),h=active(w);
    const remote=structuredClone(w);
    assert.ok(shop(remote,[side+2]));
    assert.equal(remote.players[side].gold,1300);
    assert.equal(party(remote).length,2);
    assert.deepEqual(active(remote),h);
    const events=travel(w,homes[side]);
    assert.equal(events.at(-1).type,'visit');
    assert.equal(h.moves,2);
    for(const ids of [[side+2,side+2],[3-side],[side],[side+6],['2']])checkNoChange(w,{type:'town',plan:W.visit(w).plan,hires:ids});
    checkNoChange(w,{type:'town',plan:W.visit(w).plan,hires:[side+2]});
    assert.ok(W.offers(w).every(o=>o.unavailable));
    assert.ok(travel(w,W.board(w).neighbors[homes[side]][0]));
    checkNoChange(w,{type:'town',plan:W.visit(w).plan,hires:[side+2,side+4]});
    assert.ok(shop(w,[side+2]));
    assert.equal(W.visitor(w).id,side+2);
    checkNoChange(w,{type:'town',plan:W.visit(w).plan,hires:[side+4]});
    act(w,{type:'select',id:side+2});
    const scout=active(w);
    assert.equal(scout.moves,7);
    assert.ok(travel(w,tile(side?18:6,9)));
    assert.ok(scout.moves<7);
    assert.equal(h.moves,1);
    assert.ok(shop(w,[side+4]));
    assert.equal(W.visitor(w).id,side+4);
    assert.equal(w.players[side].gold,0);
    assert.equal(W.town(w).builtToday,false);
    act(w,{type:'select',id:side+4});
    assert.equal(active(w).mana,20);
    day(w);assert.equal(scout.moves,7);assert.equal(h.moves,5);
    const reloaded=JSON.parse(JSON.stringify(w));
    assert.equal(W.validSave(reloaded),true);
    assert.equal(active(reloaded).id,side+4);
  }
});

test('building, purchasing troops and hiring a commander draw from one shared town',()=>{
  const w=W.create(),p=w.players[0],cat=W.catalogs[0];
  travel(w,homes[0]);
  const plan=W.visit(w).plan;plan.built[3]=true;plan.troops[3]=2;
  checkNoChange(w,{type:'town',plan,hires:[2,4]});
  assert.ok(shop(w,[],plan));
  assert.ok(travel(w,tile(4,8)));
  assert.ok(shop(w,[2]));
  assert.equal(p.gold,2400-cat[3].build-2*cat[3].price-1100);
  const keep=W.town(w,0,homes[0]);
  assert.equal(keep.stock[3],D.units[0][3].count-2);
  assert.equal(keep.builtToday,true);assert.equal(keep.built[3],true);
  for(const k of ['stock','built','expanded','builtToday','garrison'])assert.equal(k in p,false);
  const other=W.visit(w).plan;
  other.expanded[0]=true;
  assert.equal(shop(w,[],other),null);
  act(w,{type:'select',id:2});
  assert.equal(active(w).pos,homes[0]);
  const scoutVisit=W.visit(w);
  assert.equal(scoutVisit.builtToday,true);
  assert.equal(scoutVisit.plan.built[3],true);
  assert.deepEqual(scoutVisit.plan.troops,W.leader(active(w)).troops);
  scoutVisit.plan.troops[3]++;
  assert.ok(shop(w,[],scoutVisit.plan));
  assert.equal(active(w).troops[3],1);
  assert.equal(byId(w,0).troops[3],2);
  assert.equal(keep.stock[3],D.units[0][3].count-3);
});

test('army transfers conserve every troop type, enforce adjacency and require two living armies',()=>{
  const w=W.create();travel(w,tile(4,8));shop(w,[2]);
  const a=active(w),b=byId(w,2),total=()=>a.troops.map((n,i)=>n+b.troops[i]);
  const before=total();
  for(const troops of [before,[0,0,0,0,0,0],[1,2,3,4,0,0],[1,1.5,1,0,0,0],[-1,1,1,0,0,0]]){
    checkNoChange(w,{type:'exchange',id:2,troops});
  }
  const distribution=[3,4,1,0,0,0];
  assert.ok(act(w,{type:'exchange',id:2,troops:distribution}));
  distribution[0]=999;
  assert.deepEqual(total(),before);
  act(w,{type:'select',id:2});travel(w,tile(7,9));
  checkNoChange(w,{type:'exchange',id:0,troops:before.map(n=>Math.floor(n/2))});
  checkNoChange(w,{type:'exchange',id:1,troops:a.troops});
});

test('income is paid once per dawn, chests only once and windmills once per week',()=>{
  const w=W.create(),p=w.players[0];
  assert.ok(travel(w,tile(8,4)).some(e=>e.type==='mine'));
  assert.equal(W.income(w,0),750);
  const money=p.gold;
  end(w);assert.equal(p.gold,money);
  end(w);assert.equal(p.gold,money+750);
  const chest=tile(5,4);
  assert.ok(travel(w,chest).some(e=>e.kind==='monster'));
  assert.equal(p.gold,money+750);
  const guard=W.battle(w);
  while(guard.winner===null)assert.ok(R.act(guard,AI.choose(guard)));
  assert.equal(guard.winner,0);
  assert.ok(W.settle(w,guard));assert.ok(W.leaveBattle(w));
  assert.equal(p.gold,money+1300);
  assert.equal(W.siteAt(w,chest),undefined);
  const mill=tile(7,12);
  const v=W.create(),h=active(v);h.pos=tile(7,11);
  assert.ok(travel(v,mill).some(e=>e.type==='mill'));assert.equal(h.moves,7);
  travel(v,tile(7,11));travel(v,mill);assert.equal(h.moves,5);
  for(let i=0;i<7;i++)day(v);
  travel(v,tile(7,11));assert.ok(travel(v,mill).some(e=>e.type==='mill'));
});

test('an expansion grows next week’s troop stock without retroactive recruits',()=>{
  const w=W.create(),p=W.town(w,0,homes[0]),rival=W.town(w,1,homes[1]);
  travel(w,homes[0]);
  const plan=W.visit(w).plan;
  plan.expanded[0]=true;
  const stock=p.stock.slice(),other=rival.stock.slice();
  shop(w,[],plan);
  assert.equal(rival.expanded[0],false);
  for(let i=0;i<6;i++)day(w);
  assert.deepEqual(stock,p.stock);assert.equal(w.day,7);
  assert.ok(day(w).some(e=>e.type==='dawn'&&e.growth));
  assert.equal(p.stock[0],stock[0]+27);
  assert.equal(p.stock[1],stock[1]+14);
  // The rival's unexpanded keep grows at the ordinary rate only.
  const E=globalThis.BannerTown.economy;
  assert.deepEqual(rival.stock,other.map((n,i)=>n+E.weeklyGrowth(W.catalogs[1],i,false)));
  assert.ok(E.weeklyGrowth(W.catalogs[0],0,false)<27);
});

test('a duel won on an enemy gate takes the town at once, but its owner rides on until the last commander falls',()=>{
  const w=W.create(),h=active(w);
  shop(w,[2]);act(w,{type:'select',id:2});
  assert.ok(travel(w,tile(3,9)));act(w,{type:'select',id:0});
  assert.ok(travel(w,homes[0]));
  const attacker=byId(w,1);
  attacker.pos=tile(4,8);
  h.troops=[1,0,0,0,0,0];h.mana=0;
  end(w);
  travel(w,h.pos);
  assert.equal(w.encounter.kind,'duel');
  const fight=W.battle(w);
  assert.equal(fight.commanders[0],h.id);
  assert.equal(R.active(fight).side,1);
  R.act(fight,{type:'cast',spell:'bolt',target:0});
  assert.equal(fight.winner,1);
  assert.ok(W.settle(w,fight));
  assert.equal(W.settle(w,fight),false);
  assert.equal(w.winner,null);
  assert.equal(party(w,0).length,1);assert.equal(active(w,0).id,2);
  assert.equal(attacker.pos,homes[0]);
  // Entering the captured keep is an ordinary town visit and refills mana.
  assert.equal(attacker.mana,W.capacity(attacker));
  assert.equal(W.siteAt(w,homes[0]).owner,1);
  assert.deepEqual(W.towns(w,0),[]);
  assert.equal(w.players[0].defeated,false);
  assert.equal(W.validSave(w),true);
  assert.ok(W.leaveBattle(w));
  end(w);
  assert.equal(w.side,0);assert.equal(w.winner,null);
  checkNoChange(w,{type:'town',pos:homes[0],plan:W.visit(w,1,homes[0]).plan});
  checkNoChange(w,{type:'town',plan:W.visit(w,1,homes[0]).plan});
  const scout=byId(w,2);scout.troops=[1,0,0,0,0,0];scout.mana=0;
  end(w);
  assert.equal(w.winner,null);assert.equal(w.players[0].defeated,false);
  assert.ok(W.nextTo(attacker,scout,w));
  assert.equal(travel(w,scout.pos).at(-1).kind,'duel');
  const last=W.battle(w);
  while(last.winner===null)assert.ok(R.act(last,AI.choose(last)));
  assert.equal(last.winner,1);
  W.settle(w,last);
  assert.equal(w.winner,1);assert.equal(w.reason,'conquest');
  assert.equal(w.players[0].defeated,true);
  assert.equal(W.validSave(w),true);
});

test('slaying the last commander leaves a town holder alive until that town falls, while a draw has no extra day',()=>{
  const w=W.create();
  const target=byId(w,1);target.pos=tile(7,8);target.troops=[1,0,0,0,0,0];
  travel(w,target.pos);const fight=W.battle(w);
  R.act(fight,{type:'cast',spell:'bolt',target:6});
  W.settle(w,fight);
  assert.equal(w.winner,null);assert.equal(w.players[1].defeated,false);
  assert.deepEqual(party(w,1),[]);assert.equal(w.players[1].selected,null);
  assert.equal(W.validSave(structuredClone(w)),true);
  assert.ok(W.leaveBattle(w));
  end(w);assert.equal(w.side,1);
  // Without a hero the ruler may still hire from the keep, but here it waits.
  assert.ok(W.offers(w,1).some(o=>!o.unavailable));
  checkNoChange(w,{type:'travel',to:homes[0]});
  end(w);assert.equal(w.side,0);
  const h=active(w);h.pos=tile(20,8);
  const events=travel(w,homes[1]);
  assert.ok(events.some(e=>e.type==='capture'&&e.previous===1&&e.side===0));
  assert.ok(events.some(e=>e.type==='fallen'&&e.side===1));
  assert.equal(w.winner,0);assert.equal(w.reason,'conquest');
  assert.equal(W.leaveBattle(w),false);
  assert.equal(W.validSave(w),true);
  assert.equal(end(w),null);
  const draw=W.create({first:1,dayLimit:W.turnLimit});
  for(let i=0;i<W.turnLimit;i++)day(draw);
  assert.equal(draw.winner,2);assert.equal(draw.day,42);
});

test('only solo computer shrine fights resolve without player input',()=>{
  for(const mode of ['solo','hotseat','online']){
    for(const human of [0,1]){
      const w=W.create({mode,human});
      travel(w,tile(9,8));const saved=structuredClone(w);
      const resolved=W.resolveGuardians(w,AI.choose);
      if(mode==='solo'&&human===1){
        assert.ok(resolved);assert.equal(w.winner,null);
        assert.equal(w.encounter,null);assert.equal(active(w).relics,1);
      }else{
        assert.equal(resolved,null);
        assert.deepEqual(w,saved);
      }
    }
  }
});

test('computer skirmishes finish legally after serialization on every field and difficulty',()=>{
  for(const difficulty of ['easy','normal','hard'])for(const map of Object.keys(D.maps))for(const first of [0,1]) {
    const w=W.create({difficulty,first,map,seed:791+first});
    while(w.winner===null){
      const action=W.choose(JSON.parse(JSON.stringify(w)));
      assert.ok(act(w,action),JSON.stringify(action));
      assert.ok(w.actions<600);
      if(w.encounter){
        const s=W.battle(w);
        while(s.winner===null)assert.ok(R.act(s,AI.choose(s)));
        W.settle(w,s);W.leaveBattle(w);
      }
      assert.equal(new Set(w.heroes.map(u=>u.pos)).size,w.heroes.length);
      assert.ok(W.validSave(w));
      assert.ok(w.players.every(p=>p.gold>=0&&!('stock' in p)));
      assert.ok(w.sites.every(v=>v.kind!=='town'||v.stock.every(n=>Number.isInteger(n)&&n>=0)));
    }
    assert.ok(w.day<=42);
  }
});
test('each town post refills repeatedly and replacements can trade after a reload',()=>{
  for(const f of D.playable){
    const w=W.create({first:0,factions:[f,1]});
    w.players[0].gold=10000;
    const gate=homes[0],ids=new Set(),names=new Set();
    for(const slot of [0,1,0,1,0]){
      const before=W.offers(w);
      const chosen=before[slot];
      assert.equal(before.length,2);
      assert.ok(!ids.has(chosen.id)&&!names.has(chosen.name));
      ids.add(chosen.id);names.add(chosen.name);
      assert.ok(shop(w,[chosen.id]));
      const after=W.offers(w);
      assert.equal(after.length,2);
      assert.equal(after[1-slot].id,before[1-slot].id);
      assert.equal(after[slot].cost,chosen.cost);
      assert.ok(!ids.has(after[slot].id));
      assert.ok(after.every(o=>o.unavailable));
      checkNoChange(w,{type:'town',hires:[after[slot].id],plan:W.visit(w).plan});
      assert.ok(act(w,{type:'select',id:chosen.id}));
      assert.equal(W.leader(active(w)).name,chosen.name);
      assert.equal(active(w).pos,gate);
      const dest=W.board(w).neighbors[gate].find(t=>!W.heroAt(w,t));
      assert.ok(travel(w,dest));
      checkNoChange(w,{type:'town',hires:[chosen.id],plan:W.visit(w).plan});
    }
    const saved=JSON.parse(JSON.stringify(w));
    assert.ok(W.validSave(saved));
    assert.deepEqual(W.offers(saved),W.offers(w));
    assert.equal(party(saved).length,6);
    const a=active(saved),b=party(saved).find(h=>W.nextTo(a,h,saved));
    assert.ok(b);
    const troops=a.troops.slice(),old=b.troops[0];
    troops[0]--;
    assert.ok(act(saved,{type:'exchange',id:b.id,troops}));
    assert.equal(b.troops[0],old+1);
    assert.ok(W.validSave(saved));
  }
});
