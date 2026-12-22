'use strict';
// Territorial rules: towns are sites with their own economy, owners change
// on entry, and a banner falls only without towns and field commanders.
const test=require('node:test'),assert=require('node:assert/strict');
const W=require('../src/world.js'),R=require('../src/engine.js'),AI=require('../src/ai.js');
const D=require('../src/data.js'),maps=require('../src/realms.js');
const E=globalThis.BannerTown.economy;
const empty=()=>Array(6).fill(0);
const end=w=>W.act(w,{type:'end'});
const travel=(w,to)=>W.act(w,{type:'travel',to});
const order=(w,pos,plan,extra={})=>W.act(w,{type:'town',pos,plan,...extra});
const SITE_KEYS=['built','expanded','stock','builtToday','garrison'];
const freeTowns=w=>w.sites.filter(v=>v.kind==='town'&&v.homeSide===null);
function invalid(w,cmd){
  const old=structuredClone(w);
  assert.equal(W.act(w,cmd),null);
  assert.deepEqual(w,old);
}
// Put a commander one step from a target on an empty, landmark-free tile.
function beside(w,h,pos){
  const t=W.board(w).neighbors[pos].find(n=>!W.heroAt(w,n)&&!W.siteAt(w,n));
  assert.ok(t!==undefined);
  h.pos=t;h.moves=W.leader(h).speed;
  return t;
}
function turn(w,side){w.side=side;}
function conclude(w,flank){
  const b=W.battle(w);
  for(const u of b.units)if(u.side!==flank)u.hp=0;
  b.winner=flank;b.reason='elimination';
  assert.equal(W.settle(w,b),true);
  if(w.winner===null)assert.equal(W.leaveBattle(w),true);
}
const economy=t=>structuredClone({built:t.built,expanded:t.expanded,stock:t.stock,house:t.house,
  name:t.name,officers:t.officers,garrison:t.garrison});

test('independent towns have a fixed heritage, 0-2 expansions, local officers, full stock and reachable gates',()=>{
  for(const meta of maps.catalog){
    const w=W.create({realm:meta.id}),base=W.board(w).sites.filter(v=>v.kind==='town'&&v.homeSide===null);
    const towns=freeTowns(w);
    assert.ok(towns.length>=4,meta.id);assert.equal(towns.length,base.length);
    const officers=towns.flatMap(t=>t.officers);
    assert.equal(new Set(officers).size,officers.length);
    const levels=new Set(),guards=new Set();
    for(const [n,t] of towns.entries()){
      const b=base[n],f=W.faction(b.house),label=meta.id+' '+t.name;
      assert.equal(t.owner,null,label);assert.equal(t.name,b.name);assert.equal(t.house,b.house);
      assert.deepEqual(t.officers,[24+2*n,25+2*n],label);
      assert.ok(t.officers.every(id=>W.commanders[id].side===null));
      const built=2+(b.level===2?1:0);
      assert.deepEqual(t.built,[0,1,2,3,4,5].map(i=>i<built),label);
      assert.deepEqual(t.expanded,[0,1,2,3,4,5].map(i=>i<b.level),label);
      assert.ok(b.level>=0&&b.level<=2);levels.add(b.level);
      assert.deepEqual(t.stock,D.units[f].map(d=>d.count),label);
      assert.deepEqual(t.garrison,empty());assert.equal(t.builtToday,false);
      assert.equal(!!t.guard,!!b.guarded,label);guards.add(!!t.guard);
      if(t.guard)assert.equal(t.guard.filter(Boolean).length,1);
      for(const side of W.living(w)){
        assert.equal(W.town(w,side,t.pos),undefined);
        assert.equal(W.visit(w,side,t.pos),null);
        assert.deepEqual(W.offers(w,side,t.pos),[]);
        assert.ok(W.routes(w,W.active(w,side)).has(t.pos),label+' from '+side);
      }
    }
    if(meta.id==='eightrealms')assert.deepEqual([...levels].sort(),[0,1,2]);
    assert.equal(guards.size,2,meta.id+' mixes guarded and open cities');
    // Free cities pay nobody.
    assert.equal(W.living(w).reduce((n,s)=>n+W.income(w,s),0),
      W.living(w).length*W.BASE_GOLD+w.sites.filter(v=>v.kind==='mine'&&v.owner!==null).length*W.MINE_GOLD);
  }
});

test('unclaimed towns never build or grow, and no one can order them, through several weeks',()=>{
  const w=W.create({realm:'eightrealms',first:0}),before=freeTowns(w).map(economy);
  const site=freeTowns(w).find(t=>!t.guard);
  for(let side=0;side<8;side++){
    turn(w,side);
    invalid(w,{type:'town',pos:site.pos,plan:{built:site.built.slice(),expanded:site.expanded.slice(),troops:empty()}});
  }
  turn(w,0);
  for(let i=0;i<8*15;i++)end(w);
  assert.ok(w.day>=15);
  assert.deepEqual(freeTowns(w).map(economy),before);
  assert.ok(freeTowns(w).every(t=>t.owner===null&&t.builtToday===false));
});

test('computer banners leave unclaimed free cities untouched while they play',()=>{
  const w=W.create({realm:'crossroads',seed:4401,first:3}),snap=new Map(freeTowns(w).map(t=>[t.pos,economy(t)]));
  const claimed=new Set();
  while(w.winner===null&&w.day<=21){
    assert.ok(W.act(w,W.choose(w)));
    if(w.encounter){
      const s=W.battle(w);
      while(s.winner===null)assert.ok(R.act(s,AI.choose(s)));
      W.settle(w,s);W.leaveBattle(w);
    }
    for(const t of freeTowns(w)){
      if(t.owner!==null)claimed.add(t.pos);
      if(!claimed.has(t.pos)){
        const now=economy(t);delete now.garrison;const then={...snap.get(t.pos)};delete then.garrison;
        assert.deepEqual(now,then,t.name+' day '+w.day);
      }
    }
  }
});

test('riding into an unguarded free city claims it at once with its heritage, stock and officers',()=>{
  const w=W.create({realm:'crossroads',first:0}),t=freeTowns(w).find(v=>!v.guard&&v.house%2===1);
  const n=freeTowns(w).indexOf(t),kept=economy(t),gold=W.income(w,0);
  const h=W.active(w);beside(w,h,t.pos);h.mana=0;
  const events=travel(w,t.pos);
  assert.ok(events.some(e=>e.type==='capture'&&e.previous===null&&e.side===0&&e.pos===t.pos));
  assert.equal(t.owner,0);assert.deepEqual(economy(t),kept);
  assert.equal(h.mana,W.capacity(h));
  assert.equal(W.income(w,0),gold+W.BASE_GOLD);
  assert.equal(W.town(w,0,t.pos),t);assert.equal(W.town(w,0),t);
  // The local officers serve the new owner and keep the city's tradition.
  assert.ok(W.offers(w,0,t.pos).every(o=>o.unavailable));
  beside(w,h,t.pos);
  const offers=W.offers(w,0,t.pos);
  assert.deepEqual(offers.map(o=>o.id),[24+2*n,25+2*n]);
  assert.ok(offers.every(o=>!o.unavailable));
  assert.ok(W.act(w,{type:'town',pos:t.pos,plan:W.visit(w,0,t.pos).plan,hires:[24+2*n]}));
  const local=W.byId(w,24+2*n);
  assert.equal(local.side,0);assert.equal(local.court,t.house);
  assert.equal(W.leader(local).key,W.commanders[2+W.faction(t.house)].key);
  // A foreign heritage officer arrives with the city's troops in the owner's foreign ranks.
  assert.equal(local.troops.length,12);assert.deepEqual(local.troops.slice(0,6),empty());
  assert.ok(local.troops.slice(6).some(Boolean));
  // Recruits come from the city's own stock and the player's one purse.
  const plan=W.visit(w,0,t.pos).plan,purse=w.players[0].gold;
  plan.troops[0]++;
  assert.ok(order(w,t.pos,plan,{garrison:[1,0,0,0,0,0]}));
  assert.equal(t.stock[0],kept.stock[0]-1);
  assert.equal(w.players[0].gold,purse-W.catalogs[W.faction(t.house)][0].price);
  assert.ok(W.act(w,{type:'select',id:local.id}));
  const keep=W.board(w).homes[0];assert.equal(W.home(w,0),t.pos);
  assert.deepEqual(W.town(w,0,keep).stock,W.create({realm:'crossroads'}).sites.find(v=>v.pos===keep).stock);
  assert.ok(W.validSave(JSON.parse(JSON.stringify(w))));
});

test('a guarded free city must be won from its monsters before it changes hands',()=>{
  const w=W.create({realm:'crossroads',first:0}),t=freeTowns(w).find(v=>v.guard);
  const h=W.active(w);beside(w,h,t.pos);
  const from=h.pos;
  assert.equal(travel(w,t.pos).at(-1).kind,'monster');
  assert.equal(t.owner,null);assert.equal(h.pos,from);
  conclude(w,w.encounter.attack);
  assert.equal(t.owner,0);assert.equal(t.guard,undefined);assert.equal(h.pos,t.pos);
  assert.ok(W.validSave(w));
});

test('captures and recaptures keep upgrades and stock, and only the current owner may give orders',()=>{
  const w=W.create({realm:'crossroads',first:0}),gate=W.home(w,0),keep=W.siteAt(w,gate);
  const lord=W.active(w,0);
  assert.ok(travel(w,gate));
  const plan=W.visit(w).plan;plan.built[3]=true;plan.troops[3]+=2;
  assert.ok(order(w,gate,plan));
  const stock=keep.stock.slice(),built=keep.built.slice();
  assert.equal(keep.builtToday,true);
  lord.pos=W.board(w).starts[0]+W.board(w).cols*3;assert.ok(W.board(w).passable.has(lord.pos));
  assert.ok(order(w,gate,W.visit(w,0,gate).plan,{hires:[2]}));
  const scout=W.byId(w,2);scout.pos=W.board(w).starts[0];
  // Seat 1 rides in unopposed and owns the keep immediately.
  turn(w,1);
  const raider=W.active(w,1);beside(w,raider,gate);
  assert.ok(travel(w,gate).some(e=>e.type==='capture'&&e.previous===0&&e.side===1));
  assert.equal(keep.owner,1);assert.equal(keep.house,0);
  assert.deepEqual(keep.stock,stock);assert.deepEqual(keep.built,built);
  assert.equal(w.players[0].defeated,false);
  // The day's construction is spent at that keep, not at the raider's own home.
  const again=W.visit(w,1,gate).plan;again.built[4]=true;
  invalid(w,{type:'town',pos:gate,plan:again});
  const own=W.visit(w,1,W.home(w,1)).plan;own.built[3]=true;
  assert.ok(order(w,W.home(w,1),own));
  assert.equal(W.siteAt(w,W.home(w,1)).builtToday,true);
  // The court of house 0 offers what it still can.
  const offers=W.offers(w,1,gate);
  assert.equal(offers.length,2);
  assert.ok(offers.every(o=>o.id!==2&&o.unavailable));
  assert.match(offers.find(o=>o.id===4).unavailable,/out of town/);
  const buy=W.visit(w,1,gate).plan;buy.troops[0]++;
  const purse=w.players[1].gold;
  assert.ok(order(w,gate,buy));
  beside(w,raider,gate);
  assert.ok(order(w,gate,W.visit(w,1,gate).plan,{hires:[4]}));
  assert.equal(keep.stock[0],stock[0]-1);
  assert.equal(raider.troops[6],1);assert.equal(raider.troops.length,12);
  const hired=W.byId(w,4);
  assert.equal(hired.side,1);assert.equal(hired.court,0);
  assert.equal(w.players[1].gold,purse-W.catalogs[0][0].price-W.commanders[4].cost);
  // The old owner cannot reach into the lost keep, from inside or out.
  turn(w,0);
  invalid(w,{type:'town',pos:gate,plan:W.visit(w,1,gate).plan});
  assert.equal(W.town(w,0,gate),undefined);assert.equal(W.town(w,0),undefined);
  assert.deepEqual(W.offers(w,0,gate),[]);
  // Recapture: every change made by either owner remains.
  const after=economy(keep);
  raider.pos=W.board(w).starts[1];hired.pos=W.board(w).starts[1]+1;
  assert.ok(!W.heroAt(w,gate));
  W.act(w,{type:'select',id:2});beside(w,scout,gate);
  assert.ok(travel(w,gate).some(e=>e.type==='capture'&&e.previous===1&&e.side===0));
  assert.equal(keep.owner,0);assert.deepEqual(economy(keep),after);
  turn(w,1);
  invalid(w,{type:'town',pos:gate,plan:W.visit(w,0,gate).plan});
  assert.ok(W.validSave(JSON.parse(JSON.stringify(w))));
});

test('a captured town keeps its own weekly growth for the new owner, and income follows ownership',()=>{
  const w=W.create({realm:'crossroads',first:0}),t=freeTowns(w).find(v=>v.guard&&v.level===1);
  assert.ok(t);
  const h=W.active(w);beside(w,h,t.pos);travel(w,t.pos);conclude(w,0);
  assert.equal(t.owner,0);assert.deepEqual(t.expanded.slice(0,2),[true,false]);
  const cat=W.catalogs[W.faction(t.house)],stock=t.stock.slice();
  const hall=W.siteAt(w,W.home(w,1)),rival=hall.stock.slice();
  // Seat 1 loses its keep to seat 0, then the dawn pays each banner by its holdings.
  turn(w,1);end(w);end(w);end(w);
  assert.equal(w.day,2);assert.equal(w.side,0);
  const purse=w.players.map(p=>p.gold);
  beside(w,h,hall.pos);travel(w,hall.pos);
  assert.equal(hall.owner,0);
  assert.equal(W.income(w,0),3*W.BASE_GOLD);assert.equal(W.income(w,1),0);
  for(let i=0;i<4;i++)end(w);
  assert.equal(w.players[0].gold,purse[0]+3*W.BASE_GOLD);
  assert.equal(w.players[1].gold,purse[1]);
  while((w.day-1)%7!==0)for(let i=0;i<4;i++)end(w);
  assert.deepEqual(t.stock,stock.map((n,i)=>n+E.weeklyGrowth(cat,i,t.expanded[i])));
  assert.deepEqual(hall.stock,rival.map((n,i)=>n+E.weeklyGrowth(W.catalogs[1],i,hall.expanded[i])));
  assert.equal(hall.owner,0);
});

test('a remote town hires officers inside its walls and stations recruits there with the shared purse',()=>{
  const w=W.create({realm:'cinders',first:0}),t=freeTowns(w).find(v=>!v.guard);
  const n=freeTowns(w).indexOf(t),h=W.active(w);
  beside(w,h,t.pos);travel(w,t.pos);
  // Leave the city and spend from the field at both holdings.
  h.pos=W.board(w).starts[0];
  assert.equal(W.visitor(w,0,t.pos),null);
  const gold=w.players[0].gold;
  const plan=W.visit(w,0,t.pos).plan;plan.troops[1]=2;
  const points=W.rallyPoints(w,0,t.pos);
  assert.ok(order(w,t.pos,plan,{garrison:plan.troops,hires:[25+2*n]}));
  const officer=W.byId(w,25+2*n);
  assert.equal(officer.pos,points[0]);assert.equal(W.visitor(w,0,t.pos),officer);assert.equal(officer.pos,t.pos);
  assert.deepEqual(t.garrison.slice(0,6),[0,2,0,0,0,0]);
  const spent=2*W.catalogs[W.faction(t.house)][1].price+W.commanders[25+2*n].cost;
  assert.equal(w.players[0].gold,gold-spent);
  const keep=W.siteAt(w,W.home(w,0)),homePlan=W.visit(w,0,keep.pos).plan;homePlan.troops[0]=1;
  assert.ok(order(w,keep.pos,homePlan,{garrison:homePlan.troops}));
  assert.equal(w.players[0].gold,gold-spent-W.catalogs[0][0].price);
  assert.deepEqual(keep.garrison.slice(0,6),[1,0,0,0,0,0]);
  // Not at towns the banner doesn't own.
  const other=freeTowns(w).find(v=>v.owner===null);
  invalid(w,{type:'town',pos:other.pos,plan:{built:other.built.slice(),expanded:other.expanded.slice(),troops:empty()},hires:[other.officers[0]]});
  assert.ok(W.validSave(JSON.parse(JSON.stringify(w))));
});

test('last hero first: a banner without commanders survives on its towns, can raise a watch captain, then falls with the last town',()=>{
  const w=W.create({realm:'crossroads',first:0}),gate=W.home(w,2);
  // Seat 2 loses its only commander but keeps its keep.
  const victim=W.active(w,2);victim.troops=[1,0,0,0,0,0];
  const h=W.active(w,0);beside(w,h,victim.pos);
  assert.equal(travel(w,victim.pos).at(-1).kind,'duel');
  conclude(w,w.encounter.attack);
  assert.deepEqual(W.party(w,2),[]);assert.equal(w.players[2].defeated,false);
  assert.deepEqual(W.living(w),[0,1,2,3]);
  turn(w,2);
  invalid(w,{type:'travel',to:gate});
  // Its local officers are fallen or serving elsewhere: the hall raises a watch captain.
  w.players[2].enlisted.push(W.commanders.find(c=>c&&c.side===2&&c.kind===1).id,W.commanders.find(c=>c&&c.side===2&&c.kind===2).id);
  const offers=W.offers(w,2,gate);
  assert.equal(offers[0].id,56+2);assert.equal(offers[0].unavailable,'');
  assert.ok(order(w,gate,W.visit(w,2,gate).plan,{hires:[58]}));
  const captain=W.byId(w,58);
  assert.deepEqual(captain.troops,[6,0,0,0,0,0]);assert.equal(W.active(w,2),captain);
  // Now remove the captain, take the keep: seat 2 falls, the others play on.
  w.heroes=w.heroes.filter(u=>u!==captain);w.players[2].selected=null;
  end(w);
  assert.equal(w.side,3);turn(w,0);
  const raider=W.active(w,0);beside(w,raider,gate);
  const events=travel(w,gate);
  assert.ok(events.some(e=>e.type==='fallen'&&e.side===2));
  assert.equal(w.players[2].defeated,true);assert.deepEqual(W.living(w),[0,1,3]);
  assert.equal(w.winner,null);
  assert.ok(w.sites.every(v=>v.owner!==2));
  turn(w,1);end(w);assert.equal(w.side,3);
  assert.ok(W.validSave(JSON.parse(JSON.stringify(w))));
});

test('last town first: a banner without towns rides on, cannot shop anywhere, and falls with its last commander',()=>{
  const w=W.create({realm:'crossroads',first:1}),gate=W.home(w,0),keep=W.siteAt(w,gate);
  const raider=W.active(w,1);beside(w,raider,gate);
  travel(w,gate);
  assert.equal(keep.owner,1);assert.deepEqual(W.towns(w,0),[]);
  assert.equal(w.players[0].defeated,false);
  const mine=w.sites.find(v=>v.kind==='mine'&&v.homeSide===0);mine.owner=0;
  turn(w,0);
  const survivor=W.active(w,0);
  assert.equal(W.income(w,0),W.MINE_GOLD);
  invalid(w,{type:'town',plan:W.visit(w,1,gate).plan});
  for(let i=0;i<8;i++)end(w);
  assert.equal(w.players[0].defeated,false);assert.ok(W.validSave(structuredClone(w)));
  // The homeless commander falls in a duel: the banner is out and its mine is free.
  turn(w,1);raider.moves=5;survivor.troops=[1,0,0,0,0,0];
  beside(w,survivor,raider.pos);
  turn(w,0);W.act(w,{type:'select',id:survivor.id});survivor.moves=5;
  assert.equal(travel(w,raider.pos).at(-1).kind,'duel');
  conclude(w,1-w.encounter.attack);
  assert.equal(w.players[0].defeated,true);assert.equal(mine.owner,null);
  assert.equal(w.winner,null);assert.notEqual(w.side,0);
  assert.ok(W.validSave(JSON.parse(JSON.stringify(w))));
});

test('a concession frees its towns with their buildings, which then stay static until claimed',()=>{
  const w=W.create({realm:'crossroads',first:0}),gate=W.home(w,0),keep=W.siteAt(w,gate);
  travel(w,gate);
  const plan=W.visit(w).plan;plan.built[3]=true;plan.troops[0]+=2;
  assert.ok(order(w,gate,plan,{garrison:[2,0,0,0,0,0]}));
  const kept=economy(keep);
  assert.ok(W.concede(w,0));
  assert.equal(keep.owner,null);assert.deepEqual(keep.garrison,empty());
  const frozen=economy(keep);
  assert.deepEqual({...frozen,garrison:kept.garrison},kept);
  for(let i=0;i<3*8;i++)end(w);
  assert.ok(w.day>=8);assert.deepEqual(economy(keep),frozen);
  assert.equal(keep.house,0);
  turn(w,1);const h=W.active(w,1);beside(w,h,gate);
  assert.ok(travel(w,gate).some(e=>e.type==='capture'&&e.previous===null));
  assert.deepEqual(W.offers(w,1,gate).map(o=>o.id),[2,4]);
  assert.ok(W.validSave(JSON.parse(JSON.stringify(w))));
});

// The previous release kept one town economy inside each player, had no
// independent cities and razed a town after a full round of siege.
function previousFormat(w){
  delete w.domains;
  w.sites=w.sites.filter(v=>!(v.kind==='town'&&v.homeSide===null));
  for(const t of w.sites.filter(v=>v.kind==='town')){
    const p=w.players[t.homeSide];
    for(const k of SITE_KEYS)p[k]=structuredClone(t[k]);
    for(const k of [...SITE_KEYS,'house','name','officers'])delete t[k];
  }
  for(const h of w.heroes)delete h.court;
  return w;
}
test('a previous-format four seat save moves player economies onto the keeps and gains the free cities',()=>{
  const fresh=W.create({realm:'crossroads',first:0,seed:12});
  const w=structuredClone(fresh),gate=W.home(w,0);
  assert.ok(travel(w,gate));
  const plan=W.visit(w).plan;plan.built[3]=true;plan.troops[0]+=2;
  assert.ok(order(w,gate,plan,{garrison:[2,0,0,0,0,0]}));
  const expectHome=economy(W.siteAt(w,gate));
  const expectRazed=economy(W.siteAt(w,W.home(w,3)));expectRazed.garrison=empty();
  const expectFree=structuredClone(freeTowns(fresh));
  end(w);
  previousFormat(w);
  assert.equal(w.players[0].built[3],true);assert.deepEqual(w.players[0].garrison,[2,0,0,0,0,0]);
  // Seat 3's keep was razed earlier and seat 1 is camped on seat 2's gate.
  w.sites.find(v=>v.kind==='town'&&v.homeSide===3).spent=true;
  w.players[3].garrison=[4,0,0,0,0,0];
  const camp=W.active(w,1);camp.pos=W.home(w,2);
  w.players[2].garrison=[3,0,0,0,0,0];
  assert.equal(W.validSave(w),true);
  assert.equal(w.domains,1);
  assert.equal(w.sites.length,W.board(w).sites.length);
  for(const p of w.players)for(const k of SITE_KEYS)assert.equal(k in p,false);
  assert.ok(w.heroes.every(h=>h.court===h.side));
  assert.deepEqual(economy(W.siteAt(w,gate)),expectHome);
  assert.equal(W.siteAt(w,gate).owner,0);
  const razed=w.sites.find(v=>v.kind==='town'&&v.homeSide===3);
  assert.equal(razed.spent,false);assert.equal(razed.owner,null);
  assert.deepEqual(economy(razed),expectRazed);
  assert.equal(w.players[3].defeated,false);
  const camped=W.siteAt(w,W.board(w).homes[2]);
  assert.equal(camped.owner,1);assert.deepEqual(camped.garrison,empty());assert.equal(camped.house,2);
  assert.equal(w.players[2].defeated,false);
  assert.deepEqual(freeTowns(w),expectFree);
  assert.equal(W.validSave(JSON.parse(JSON.stringify(w))),true);
  // The upgrade runs once: a second pass is a no-op.
  const once=structuredClone(w);W.upgrade(w);assert.deepEqual(w,once);
});
