'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const W=require('../src/world.js'),R=require('../src/engine.js'),AI=require('../src/ai.js');
const maps=require('../src/realms.js');
const travel=(w,to)=>W.act(w,{type:'travel',to});
const end=w=>W.act(w,{type:'end'});
const empty=()=>Array(6).fill(0);
const applyTown=(w,plan,garrison,hires=[])=>W.act(w,{type:'town',plan,garrison,hires});
function invalid(w,cmd){
  const old=structuredClone(w);
  assert.equal(W.act(w,cmd),null);
  assert.deepEqual(w,old);
}
function conclude(w,flank){
  const b=W.battle(w);
  for(const u of b.units)if(u.side!==flank)u.hp=0;
  b.winner=flank;b.reason='elimination';
  assert.equal(W.settle(w,b),true);
  if(w.winner===null)assert.equal(W.leaveBattle(w),true);
}

test('the four new maps have distinct terrain with navigable sites from every start',()=>{
  assert.deepEqual(maps.catalog.map(m=>m.players),[4,4,4,8]);
  assert.equal(maps.get('missing'),null);
  for(const meta of maps.catalog){
    const b=maps.get(meta.id),w=W.create({realm:meta.id});
    assert.equal(b,W.board(w));
    assert.equal(b.terrain.length,b.cols*b.rows);
    assert.equal(new Set(b.sites.map(v=>v.pos)).size,b.sites.length);
    assert.equal(new Set([...b.homes,...b.starts]).size,b.players*2);
    assert.ok(b.terrain.includes('bridge'));
    if(b.players===8)assert.ok(b.terrain.length>6000);
    for(const t of b.tiles)for(const u of b.neighbors[t]){
      assert.ok(b.neighbors[u].includes(t));
      const dx=u%b.cols-t%b.cols,dy=Math.floor(u/b.cols)-Math.floor(t/b.cols);
      assert.ok(Math.max(Math.abs(dx),Math.abs(dy))===1);
      if(dx&&dy)assert.ok(b.passable.has(t+dx)&&b.passable.has(t+dy*b.cols));
    }
    for(const h of w.heroes){
      assert.equal(W.leader(h).side,h.side);
      assert.equal(W.offers(w,h.side).filter(c=>!c.unavailable).length,2);
      const routes=W.routes(w,h);
      assert.equal(routes.get(b.homes[h.side]).length,3);
      for(const v of w.sites)assert.ok(routes.has(v.pos),meta.name+' · '+v.kind+' '+v.pos);
    }
    assert.equal(W.validSave(structuredClone(w)),true);
  }
});

test('each human count from one to full capacity persists for every map',()=>{
  for(const map of W.maps)for(let i=1;i<=map.players;i++){
    const human=map.players-1;
    const humans=Array.from({length:i},(_,j)=>human-j);
    const w=W.create({realm:map.id,human,humans,mode:i===1?'solo':'hotseat',first:human});
    assert.equal(w.side,human);
    assert.deepEqual(w.config.humans,humans);
    for(let k=0;k<map.players;k++){
      assert.equal(W.isHuman(w,w.side),humans.includes(w.side));
      assert.equal(w.day,1);end(w);
    }
    assert.equal(w.day,2);assert.equal(w.side,human);
    assert.ok(W.validSave(JSON.parse(JSON.stringify(w))));
  }
});

test('remote town builds and recruits to reserves without changing the field army',()=>{
  for(const realm of W.maps){
    const side=realm.players-1,w=W.create({realm:realm.id,first:side});
    const hero=W.active(w),start=structuredClone(hero),p=w.players[side];
    const v=W.visit(w),plan=v.plan;
    assert.equal(W.garrison(w).visitor,null);assert.deepEqual(plan.troops,empty());
    plan.built[3]=true;plan.troops=[1,1,1,1,0,0];
    invalid(w,{type:'town',plan,garrison:[1,0,1,1,0,0]});
    assert.ok(applyTown(w,plan,plan.troops));
    assert.deepEqual(hero,start);const keep=W.town(w,side,W.home(w,side));assert.deepEqual(keep.garrison,plan.troops);assert.equal("garrison" in p,false);
    plan.troops[0]=200;assert.equal(keep.garrison[0],1);
    for(let k=0;k<realm.players;k++)end(w);
    const next=W.visit(w).plan;
    next.built[4]=true;next.troops[4]++;
    invalid(w,{type:'town',plan:next,garrison:next.troops});
    assert.ok(travel(w,W.home(w)));
    assert.equal(W.garrison(w).visitor.id,hero.id);
    const total=W.visit(w).plan;
    invalid(w,{type:'town',plan:total,garrison:total.troops});
    invalid(w,{type:'town',plan:total,garrison:[0,-1,0,0,0,0]});
    assert.ok(applyTown(w,total,empty()));
    assert.deepEqual(hero.troops,total.troops);
    assert.deepEqual(keep.garrison,empty());
    assert.ok(W.validSave(w));
  }
});

test('the visitor, not a different selected commander, exchanges with the garrison',()=>{
  const w=W.create({realm:'eightrealms',first:7});
  const a=W.active(w);
  travel(w,W.home(w));const id=W.offers(w)[0].id;
  assert.ok(applyTown(w,W.visit(w).plan,[2,0,0,0,0,0]));
  assert.ok(travel(w,W.board(w).neighbors[W.home(w)].find(n=>!W.siteAt(w,n))));
  assert.ok(applyTown(w,W.visit(w).plan,[2,0,0,0,0,0],[id]));
  const gate=W.home(w);
  assert.ok(W.act(w,{type:'select',id}));
  assert.ok(travel(w,W.board(w).neighbors[gate].find(n=>!W.heroAt(w,n)&&!W.siteAt(w,n))));
  W.act(w,{type:'select',id:a.id});assert.ok(travel(w,gate));
  W.act(w,{type:'select',id});const b=W.active(w),army=b.troops.slice();
  assert.equal(W.garrison(w).visitor.id,a.id);
  const total=W.visit(w).plan;assert.ok(applyTown(w,total,empty()));
  assert.deepEqual(b.troops,army);assert.deepEqual(a.troops,total.troops);
  assert.ok(W.nextTo(a,b,w));army[0]++;
  assert.ok(W.act(w,{type:'exchange',id:a.id,troops:army}));
  assert.equal(a.troops[0],total.troops[0]-1);
  assert.ok(W.validSave(w));
});

test('a visiting commander and reserves defend together and surviving troops stay in town',()=>{
  const w=W.create({realm:'crossroads',first:2}),gate=W.home(w),d=W.active(w);
  travel(w,gate);
  const plan=W.visit(w).plan;
  plan.troops[0]+=3;
  applyTown(w,plan,[3,0,0,0,0,0]);
  w.side=0;
  W.active(w).pos=W.board(w).neighbors[gate][0];
  travel(w,gate);
  const battle=W.battle(w);
  assert.deepEqual(battle.seats,[0,2]);
  assert.deepEqual(battle.config.factions,[0,0]);
  assert.deepEqual(battle.config.armies[1],plan.troops);
  assert.equal(R.def(battle.units[6]).name,'Sun Guards');
  conclude(w,1);
  // The beaten attacker still holds a keep, so the banner survives on foot.
  assert.equal(w.side,0);assert.equal(w.players[0].defeated,false);assert.equal(W.active(w,0),undefined);
  assert.ok(W.offers(w,0).some(o=>!o.unavailable));
  assert.equal(W.town(w,2,gate).garrison[0],3);assert.equal(W.siteAt(w,gate).owner,2);
  assert.equal(d.troops[0],plan.troops[0]-3);
  assert.ok(W.validSave(w));
});

test('a lone garrison can defeat an attacker and loses no troops to a rejected order',()=>{
  const w=W.create({realm:'eightrealms',first:7}),gate=W.home(w),plan=W.visit(w).plan;
  plan.troops[1]=3;
  assert.ok(applyTown(w,plan,plan.troops));
  w.side=3;
  W.active(w).pos=W.board(w).neighbors[gate][0];
  travel(w,gate);
  assert.equal(w.encounter.kind,'garrison');
  const b=W.battle(w);assert.deepEqual(b.seats,[3,7]);
  assert.deepEqual(b.config.factions,[1,1]);assert.equal(b.mana[1],0);
  assert.equal(b.garrison,1);assert.equal(b.commanders[1],null);
  conclude(w,1);
  assert.equal(W.town(w,7,gate).garrison[1],3);
  assert.equal(W.siteAt(w,gate).owner,7);assert.equal(W.besieged,undefined);assert.ok(W.validSave(w));
});

test('a broken garrison hands the town to the attacker at once while its old owner keeps riding',()=>{
  const w=W.create({realm:'frostlake',first:2}),gate=W.home(w),plan=W.visit(w).plan;
  plan.troops[1]=3;plan.built[3]=true;applyTown(w,plan,plan.troops);
  const keep=W.siteAt(w,gate),stock=keep.stock.slice(),built=keep.built.slice();
  w.side=1;const raider=W.active(w);raider.pos=W.board(w).neighbors[gate][0];travel(w,gate);
  conclude(w,0);
  assert.equal(keep.owner,1);assert.equal(raider.pos,gate);
  assert.deepEqual(keep.garrison,empty());assert.deepEqual(keep.stock,stock);assert.deepEqual(keep.built,built);
  assert.equal(keep.house,2);assert.deepEqual(W.towns(w,2),[]);
  assert.equal(W.town(w,1,gate),keep);assert.equal(W.town(w,2,gate),undefined);
  assert.equal(w.players[2].defeated,false);
  end(w);assert.equal(w.side,2);assert.ok(W.active(w));
  invalid(w,{type:'town',pos:gate,plan:W.visit(w,1,gate).plan});
  invalid(w,{type:'town',plan:W.visit(w,1,gate).plan});
  end(w);end(w);end(w);
  assert.equal(w.side,1);assert.equal(w.winner,null);assert.deepEqual(W.living(w),[0,1,2,3]);
  assert.equal(W.siteAt(w,gate),keep);assert.equal(keep.owner,1);
  end(w);assert.equal(w.day,3);assert.equal(w.side,2);
  assert.ok(W.validSave(w));
});

// Rebuild the first release layout: one implicit town per player, no
// garrison, no site economy, no domains marker and no officer courts.
function firstRelease(w){
  delete w.domains;delete w.config.humans;delete w.config.realm;
  for(const t of w.sites.filter(v=>v.kind==='town')){
    const p=w.players[t.homeSide];
    for(const k of ['built','expanded','stock','builtToday'])p[k]=t[k];
    for(const k of ['built','expanded','stock','builtToday','garrison','house','name','officers'])delete t[k];
  }
  for(const p of w.players){delete p.defeated;delete p.retreated;}
  for(const h of w.heroes)delete h.court;
  return w;
}
test('the first released valley saves move each player town onto its site and gain empty garrisons',()=>{
  const w=W.create({mode:'hotseat'});travel(w,W.home(w));
  const plan=W.visit(w).plan;plan.built[3]=true;plan.troops[3]=1;
  assert.ok(applyTown(w,plan,[0,0,0,1,0,0]));
  const expected=structuredClone(w.sites.filter(v=>v.kind==='town'));
  for(const t of expected)t.garrison=empty();
  const gold=w.players.map(p=>p.gold);
  firstRelease(w);
  assert.equal(w.players[0].built[3],true);assert.equal(W.siteAt(w,W.homes[0]).built,undefined);
  assert.equal(W.validSave(w),true);
  assert.equal(w.domains,1);
  assert.deepEqual(w.sites.filter(v=>v.kind==='town'),expected);
  for(const p of w.players){
    for(const k of ['built','expanded','stock','builtToday','garrison'])assert.equal(k in p,false);
    assert.equal(p.defeated,false);assert.deepEqual(p.retreated,[]);
  }
  assert.deepEqual(w.players.map(p=>p.gold),gold);
  assert.ok(w.heroes.every(h=>h.court===h.side));
  assert.equal(W.visitor(w).id,0);assert.deepEqual(w.config.humans,[0,1]);
  assert.equal(W.validSave(JSON.parse(JSON.stringify(w))),true);
});

test('full campaigns of computer turns stay legal on every large map',()=>{
  for(const m of maps.catalog){
    const w=W.create({realm:m.id,seed:92843,first:m.players-1});
    while(w.winner===null){
      const cmd=W.choose(w);
      assert.ok(W.act(w,cmd),JSON.stringify(cmd));
      if(w.encounter){
        const s=W.battle(w);
        while(s.winner===null)assert.ok(R.act(s,AI.choose(s)));
        W.settle(w,s);W.leaveBattle(w);
      }
      assert.ok(w.actions<3000);assert.ok(W.validSave(w),m.name+' day '+w.day);
      assert.ok(w.players.every(p=>p.gold>=0&&!("stock" in p)));
      assert.ok(w.sites.every(v=>v.kind!=="town"||v.stock.every(n=>Number.isInteger(n)&&n>=0)));
    }
    assert.equal(W.living(w).length,1);
    assert.equal(W.living(w)[0],w.winner);
  }
});
