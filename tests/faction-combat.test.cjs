'use strict';
// Heartbough (3) and The Plague Baron (4): rank decoding, force layouts and
// each troop's combat trait. Wild packs (2) and the original two traditions
// must behave exactly as before.
const test=require('node:test');
const assert=require('node:assert/strict');
const R=require('../src/engine.js');
const AI=require('../src/ai.js');
const D=require('../src/data.js');
const {tile}=R;
const T=R.TRAITS;
const maps=Object.keys(D.maps);
const copy=x=>JSON.parse(JSON.stringify(x));
const HEART=3,PLAGUE=4;
// Quick battle ids: left flank 0 to 5, right flank 6 to 11, by slot.
const L=slot=>slot,Rt=slot=>6+slot;

// Only the listed [id, hex] stacks stay on the field. They act in the listed
// order. Removed stacks fall where they started.
function arena(factions,placed){
  const s=R.create({factions,seed:3,map:'sungate'});
  const at=new Map(placed);
  for(const u of s.units){
    if(!at.has(u.id)){u.hp=0;continue;}
    u.pos=at.get(u.id);
  }
  // Clear the starting hexes of removed stacks from any new placement.
  for(const u of s.units)if(!u.hp&&placed.some(([,p])=>p===u.pos))u.pos=R.tile(6,6);
  s.queue=placed.map(([id])=>id);
  return s;
}
// Every remaining stack defends; returns the events up to the next round.
const endRound=s=>{const events=[],round=s.round;while(s.round===round&&s.winner===null)events.push(...R.act(s,{type:'defend'}));return events;};
const wound=(u,n)=>{u.hp-=n;return u;};

test('rank decoding uses the XOR block of the four traditions',()=>{
  const order=[0,1,3,4];
  for(const [i,primary] of order.entries()){
    for(let rank=0;rank<24;rank++){
      const expected=order[i^Math.floor(rank/6)];
      assert.equal(R.rankFaction(primary,rank),expected,`primary ${primary} rank ${rank}`);
      assert.equal(D.rankFaction(primary,rank),expected);
    }
  }
  // The original twelve-count layout keeps its opposite-tradition meaning.
  for(let rank=6;rank<12;rank++){assert.equal(R.rankFaction(0,rank),1);assert.equal(R.rankFaction(1,rank),0);}
  assert.equal(R.rankFaction(3,6),4);assert.equal(R.rankFaction(4,6),3);
  assert.equal(R.rankFaction(2,0),2);
  for(const f of [0,1,2,3,4])assert.ok(R.validFaction(f));
  for(const f of [-1,5,'3',null,undefined,1.5])assert.equal(R.validFaction(f),false);
});

test('forces accept 6, 12 and 24 counts with at most ten living stack types',()=>{
  const six=[1,0,0,0,0,0],twelve=[...six,1,0,0,0,0,0];
  const full=Array(24).fill(0);full[0]=2;full[13]=3;full[23]=1;
  for(const f of [[3,4],[4,3],[3,3],[0,4],[3,1]]){
    assert.ok(R.validForces([six,six],f));
    assert.ok(R.validForces([twelve,full],f));
    assert.ok(R.validForces([full,full],f));
  }
  const ten=Array(24).fill(0);for(const r of [0,2,5,6,9,12,15,18,21,23])ten[r]=1;
  assert.ok(R.validForces([ten,six],[4,3]));
  const eleven=[...ten];eleven[1]=1;
  const bad=[
    [[eleven,six],[3,4]],
    [[Array(18).fill(1).map((n,i)=>i<3?1:0),six],[3,4]],
    [[Array(24).fill(0),six],[3,4]],
    [[[...full.slice(0,23),1000],six],[3,4]],
    [[six,full],[3,2]],
    [[six,twelve],[4,2]],
    [[six,six],[3,5]],
    [[six,six],['3',4]]
  ];
  for(const [armies,factions] of bad)assert.equal(R.validForces(armies,factions),false,JSON.stringify(factions));
});

test('a 24-count world army fields every tradition in rank order',()=>{
  const left=Array(24).fill(0),right=Array(24).fill(0);
  for(const r of [0,3,7,10,13,16,19,22,23])left[r]=r+1;
  for(const r of [1,5,8,14,20])right[r]=2;
  const s=R.create({world:true,armies:[left,right],factions:[3,1],seed:5,map:'ember'});
  assert.deepEqual(s.config.armies,[left,right]);
  assert.equal(s.units.length,12+7+3);
  const borrowed=s.units.slice(12);
  assert.deepEqual(borrowed.map(u=>[u.side,u.rank,u.faction,u.slot]),[
    [0,7,4,1],[0,10,4,4],[0,13,0,1],[0,16,0,4],[0,19,1,1],[0,22,1,4],[0,23,1,5],
    [1,8,0,2],[1,14,4,2],[1,20,3,2]
  ]);
  for(const u of s.units){
    assert.equal(u.id,s.units.indexOf(u));
    assert.equal(R.def(u),R.roster(u.faction)[u.slot]);
    const n=s.config.armies[u.side][u.rank??u.slot];
    assert.equal(u.max,n*R.def(u).hp);
  }
  const live=R.live(s);
  assert.equal(new Set(live.map(u=>u.pos)).size,live.length);
  assert.ok(R.validBattleSave(copy(s)));
  while(R.active(s)){assert.ok(R.act(s,AI.choose(s)));assert.ok(s.actions<2000);}
  assert.ok(R.validBattleSave(copy(s)));
});

test('quick battles take factions from config and default counts from those rosters',()=>{
  const s=R.create({factions:[HEART,PLAGUE],seed:4});
  assert.deepEqual(s.config.factions,[3,4]);
  assert.deepEqual(s.config.armies,[D.units[3].map(d=>d.count),D.units[4].map(d=>d.count)]);
  assert.deepEqual(s.config.armies,R.armyCounts([3,4]));
  assert.equal(s.units.length,12);
  for(const u of s.units)assert.equal(R.def(u),D.units[[3,4][u.side]][u.slot]);
  // The original default is unchanged.
  const legacy=R.create({seed:4});
  assert.deepEqual(legacy.config.factions,[0,1]);
  assert.deepEqual(legacy.config.armies,R.armyCounts());
  assert.deepEqual(R.armyCounts(),[D.units[0].map(d=>d.count),D.units[1].map(d=>d.count)]);
  // Unknown factions fall back to the seat's tradition.
  assert.deepEqual(R.create({factions:[5,7]}).config.factions,[0,1]);
  // Spells are cast in the commander's name for the chosen tradition.
  const c=R.create({factions:[PLAGUE,HEART],seed:2});
  while(R.active(c).side!==0)R.act(c,{type:'defend'});
  assert.ok(R.act(c,{type:'cast',spell:'bolt',target:6}));
  assert.match(c.history.at(-1).text,new RegExp('^'+D.factions[4].hero));
});

test('Barkwardens regenerate adjacent allies at the start of each round',()=>{
  const s=arena([HEART,PLAGUE],[[L(0),tile(3,3)],[L(1),tile(4,3)],[L(3),tile(1,1)],[Rt(0),tile(10,3)]]);
  const bark=s.units[L(0)],bows=s.units[L(1)],harts=s.units[L(3)];
  wound(bark,10);wound(bows,20);wound(harts,20);
  const events=endRound(s);
  const gain=Math.round(Math.max(1,bows.max*T.regen));
  assert.equal(bows.hp,bows.max-20+gain);
  assert.equal(harts.hp,harts.max-20,'not adjacent');
  assert.equal(bark.hp,bark.max-10,'the wall does not heal itself');
  assert.ok(events.some(e=>e.type==='heal'&&e.kind==='regen'&&e.target===bows.id&&e.actor===bark.id));
  // Healing never exceeds the stack's full health.
  bows.hp=bows.max-1;endRound(s);assert.equal(bows.hp,bows.max);
  assert.ok(R.def(bark).aura,'Barkwardens keep the shield wall');
  assert.ok(R.protectedByGuard(s,bows));
});

test('Thornbows slow one activation, Mire Knights slow two',()=>{
  const s=arena([HEART,PLAGUE],[[L(1),tile(1,3)],[Rt(0),tile(11,3)]]);
  const bows=s.units[L(1)],wardens=s.units[Rt(0)];
  const full=R.paths(s,wardens).size;
  assert.ok(R.act(s,{type:'attack',target:wardens.id}));
  assert.equal(wardens.slow,T.thornSlow);
  assert.equal(R.speed(wardens),R.def(wardens).speed-1);
  assert.ok(R.paths(s,wardens).size<full);
  assert.match(R.status(wardens),/Slowed: −1 speed/);
  assert.equal(R.active(s),wardens);
  const reach=[...R.paths(s,wardens).values()].every(p=>p.length<=R.def(wardens).speed-1);
  assert.ok(reach);
  // Waiting keeps the slow; ending the activation clears it.
  R.act(s,{type:'defend'});
  assert.equal(wardens.slow,0);assert.equal(R.status(wardens),'');
  assert.equal(R.speed(wardens),R.def(wardens).speed);

  const m=arena([PLAGUE,HEART],[[L(3),tile(3,3)],[Rt(0),tile(5,3)]]);
  const knights=m.units[L(3)],bark=m.units[Rt(0)];
  assert.ok(R.act(m,{type:'attack',target:bark.id,to:tile(4,3)}));
  assert.equal(bark.slow,T.mireSlow);
  assert.equal(R.speed(bark),Math.max(1,R.def(bark).speed-T.mireSlow));
  assert.ok(knights.hp>0);
});

test('Sunmoths spread healing pollen to adjacent allies after attacking',()=>{
  const s=arena([HEART,PLAGUE],[[L(2),tile(5,3)],[L(0),tile(4,3)],[L(4),tile(1,1)],[Rt(1),tile(7,3)]]);
  const moths=s.units[L(2)],bark=s.units[L(0)],druids=s.units[L(4)],pipes=s.units[Rt(1)];
  wound(bark,60);wound(druids,10);
  const events=R.act(s,{type:'attack',target:pipes.id,to:tile(6,3)});
  const dealt=events.find(e=>e.type==='strike'&&!e.counter).amount;
  assert.equal(moths.pos,tile(6,3));
  // After moving the moths are no longer beside the wall.
  assert.equal(bark.hp,bark.max-60);
  assert.equal(druids.hp,druids.max-10);
  const t=arena([HEART,PLAGUE],[[L(2),tile(5,3)],[L(0),tile(5,2)],[L(5),tile(1,1)],[Rt(1),tile(6,3)]]);
  const b2=t.units[L(0)];wound(b2,60);
  const ev=R.act(t,{type:'attack',target:Rt(1)});
  const hit=ev.find(e=>e.type==='strike'&&!e.counter).amount;
  assert.equal(b2.hp,b2.max-60+Math.min(60,Math.round(hit*T.pollen)));
  assert.ok(ev.some(e=>e.type==='heal'&&e.kind==='pollen'&&e.target===b2.id));
  assert.equal(t.units[L(5)].hp,t.units[L(5)].max);
  assert.ok(dealt>0);
});

test('Hart Lancers drain life on their attacks, including fallen riders',()=>{
  const s=arena([HEART,PLAGUE],[[L(3),tile(3,3)],[Rt(1),tile(7,3)]]);
  const harts=s.units[L(3)],pipes=s.units[Rt(1)];
  const hp=R.def(harts).hp;wound(harts,hp*3);
  const before=R.count(harts);
  const events=R.act(s,{type:'attack',target:pipes.id,to:tile(6,3)});
  const hit=events.find(e=>e.type==='strike'&&!e.counter).amount;
  const reply=events.find(e=>e.type==='strike'&&e.counter)?.amount||0;
  const drain=events.find(e=>e.type==='heal'&&e.kind==='drain');
  assert.ok(drain);
  assert.equal(drain.amount,Math.min(hp*3+reply,Math.round(hit*T.lancerDrain)));
  assert.equal(harts.hp,harts.max-hp*3-reply+drain.amount);
  assert.ok(R.count(harts)>=before-1);
});

test('Grove Druids heal the nearest wounded ally with their shots',()=>{
  const s=arena([HEART,PLAGUE],[[L(4),tile(1,3)],[L(0),tile(2,3)],[L(1),tile(1,5)],[Rt(5),tile(11,3)]]);
  const druids=s.units[L(4)],bark=s.units[L(0)],bows=s.units[L(1)],knell=s.units[Rt(5)];
  wound(bows,30);wound(druids,5);
  const events=R.act(s,{type:'attack',target:knell.id});
  const hit=events.find(e=>e.type==='strike').amount;
  // The unwounded wall is nearer, but only wounded allies are mended.
  assert.equal(bark.hp,bark.max);
  assert.equal(bows.hp,bows.max-30+Math.min(30,Math.round(hit*T.druidHeal)));
  assert.equal(druids.hp,druids.max-5,'not themselves');
  assert.ok(R.def(druids).magic);
});

test('Elderwing Owls regrow lost members once per battle',()=>{
  const s=arena([HEART,PLAGUE],[[L(5),tile(3,3)],[Rt(0),tile(10,3)]]);
  const owls=s.units[L(5)],hp=R.def(owls).hp;
  assert.match(R.status(owls),/Regrowth ready/);
  wound(owls,10);endRound(s);
  assert.equal(owls.hp,owls.max-10,'a scratch is not a lost member');
  wound(owls,hp*2);
  const events=endRound(s);
  const regrow=events.find(e=>e.type==='heal'&&e.kind==='regrow');
  assert.ok(regrow);
  assert.equal(regrow.amount,Math.min(hp*2+10,Math.round(owls.max*T.regrow)));
  assert.equal(owls.regrown,true);
  assert.match(R.status(owls),/Regrowth spent/);
  wound(owls,hp*2);
  const after=owls.hp;endRound(s);endRound(s);
  assert.equal(owls.hp,after,'only once');
  assert.ok(R.def(owls).elusive);
});

test('Blight Wardens poison melee attackers but not archers',()=>{
  const s=arena([HEART,PLAGUE],[[L(3),tile(3,3)],[L(1),tile(1,1)],[Rt(0),tile(6,3)]]);
  const harts=s.units[L(3)],bows=s.units[L(1)],wardens=s.units[Rt(0)];
  R.act(s,{type:'attack',target:wardens.id,to:tile(5,3)});
  const tickAmount=Math.max(1,Math.round(R.count(wardens)*R.def(wardens).damage*T.poison));
  assert.equal(harts.poison,tickAmount);
  assert.equal(harts.poisonRounds,T.poisonRounds);
  assert.match(R.status(harts),/Poisoned/);
  s.queue=[bows.id,wardens.id];
  R.act(s,{type:'attack',target:wardens.id});
  assert.ok(!bows.poison,'ranged shots are safe');
  const before=harts.hp;
  const events=endRound(s);
  const hit=events.find(e=>e.type==='affliction'&&e.kind==='poison');
  assert.ok(hit);assert.equal(hit.target,harts.id);
  assert.equal(harts.hp,before-tickAmount);
  assert.equal(harts.poisonRounds,1);
  endRound(s);
  assert.equal(harts.poisonRounds,0);assert.equal(harts.poison,0);
  const settled=harts.hp;endRound(s);assert.equal(harts.hp,settled);
});

test('Fen Blowpipers weaken the next two strikes of their target',()=>{
  const s=arena([PLAGUE,HEART],[[L(1),tile(1,3)],[Rt(3),tile(8,3)],[L(0),tile(5,3)]]);
  const pipes=s.units[L(1)],harts=s.units[Rt(3)],wardens=s.units[L(0)];
  R.act(s,{type:'attack',target:harts.id});
  assert.equal(harts.weak,T.weakenHits);
  const spec=R.choices(s,harts).attacks.get(wardens.id);
  const weak=R.preview(s,spec,harts).amount;
  harts.weak=0;const strong=R.preview(s,spec,harts).amount;harts.weak=T.weakenHits;
  assert.ok(weak<strong);
  assert.equal(R.active(s),harts);
  R.act(s,{type:'attack',target:wardens.id,to:spec.to});
  assert.equal(harts.weak,T.weakenHits-1,'their own strike used one weakened attack');
  assert.ok(pipes.hp>0);
});

test('Bloodgnats drain life on attacks and retaliations',()=>{
  const s=arena([PLAGUE,HEART],[[L(2),tile(5,3)],[Rt(0),tile(6,3)]]);
  const gnats=s.units[L(2)],bark=s.units[Rt(0)];
  wound(gnats,R.def(gnats).hp*3);
  const missing=gnats.max-gnats.hp;
  const events=R.act(s,{type:'attack',target:bark.id});
  const drains=events.filter(e=>e.type==='heal'&&e.kind==='drain'&&e.target===gnats.id);
  assert.ok(drains.length>=1);
  assert.equal(drains[0].amount,Math.min(missing,Math.round(events[0].amount*T.gnatDrain)));
  // Retaliation feeds the swarm too.
  wound(gnats,R.def(gnats).hp*2);
  s.queue=[bark.id,gnats.id];
  const back=R.act(s,{type:'attack',target:gnats.id});
  const reply=back.find(e=>e.type==='strike'&&e.counter);
  assert.ok(reply);
  assert.ok(back.some(e=>e.type==='heal'&&e.kind==='drain'&&e.target===gnats.id&&back.indexOf(e)>back.indexOf(reply)));
});

test('Plague Doctors infect the target and the enemies beside it',()=>{
  // No Barkwardens here, so regeneration cannot offset the disease.
  const s=arena([PLAGUE,HEART],[[L(4),tile(1,3)],[L(0),tile(8,2)],[Rt(1),tile(8,3)],[Rt(3),tile(9,3)],[Rt(2),tile(11,6)]]);
  const docs=s.units[L(4)],wardens=s.units[L(0)],bows=s.units[Rt(1)],harts=s.units[Rt(3)],moths=s.units[Rt(2)];
  R.act(s,{type:'attack',target:bows.id});
  const tickAmount=Math.max(1,Math.round(R.count(docs)*R.def(docs).damage*T.disease));
  assert.equal(bows.disease,tickAmount);assert.equal(harts.disease,tickAmount);
  assert.equal(bows.diseaseRounds,T.diseaseRounds);
  assert.ok(!moths.disease,'too far away');
  assert.ok(!wardens.disease,'never their own side');
  const before=harts.hp;
  const events=endRound(s);
  assert.equal(harts.hp,before-tickAmount);
  assert.equal(events.filter(e=>e.type==='affliction'&&e.kind==='disease').length,2);
  assert.match(R.status(harts),/Diseased: \d+ damage for 1 round/);
});

test('Deathknells inflict decay that suppresses every source of healing',()=>{
  const s=arena([PLAGUE,HEART],[[L(5),tile(5,3)],[Rt(0),tile(7,2)],[Rt(1),tile(7,3)]]);
  const knell=s.units[L(5)],bark=s.units[Rt(0)],bows=s.units[Rt(1)];
  wound(bows,25);
  R.act(s,{type:'attack',target:bows.id,to:tile(6,3)});
  assert.equal(bows.decay,T.decayRounds);
  assert.match(R.status(bows),/cannot be healed/);
  // Restoration cannot target a decaying stack.
  s.queue=[bark.id,knell.id];
  assert.ok(!R.spellTargets(s,'mend').includes(bows));
  const hp=bows.hp,events=endRound(s);
  const rot=events.find(e=>e.type==='affliction'&&e.kind==='decay');
  assert.equal(rot.amount,Math.max(1,Math.round(bows.max*T.decay)));
  assert.equal(bows.hp,hp-rot.amount,'the Barkwardens could not regenerate it');
  assert.ok(!events.some(e=>e.type==='heal'&&e.target===bows.id));
  // After the final tick the stack can be healed again.
  endRound(s);
  assert.equal(bows.decay,0);
  const low=bows.hp;endRound(s);
  assert.ok(bows.hp>low,'regeneration resumes');
  assert.ok(knell.hp>0&&R.def(knell).elusive);
});

test('lingering damage can decide the battle at the start of a round',()=>{
  const s=arena([HEART,PLAGUE],[[L(0),tile(3,3)],[Rt(0),tile(10,3)]]);
  const bark=s.units[L(0)];
  bark.hp=3;bark.poison=10;bark.poisonRounds=2;
  const events=endRound(s);
  assert.equal(bark.hp,0);
  assert.equal(s.winner,1);assert.equal(s.reason,'elimination');
  assert.deepEqual(events.slice(-1),[{type:'end',winner:1}]);
  assert.ok(events.findIndex(e=>e.type==='round')<events.findIndex(e=>e.type==='affliction'));
  assert.equal(bark.poison,0);
  assert.ok(R.validBattleSave(copy(s)));
  // Both flanks falling together is a draw.
  const d=arena([PLAGUE,PLAGUE],[[L(0),tile(3,3)],[Rt(0),tile(10,3)]]);
  for(const u of R.live(d)){u.hp=2;u.disease=5;u.diseaseRounds=1;}
  endRound(d);
  assert.equal(d.winner,2);
});

test('saves keep faction effects and reject malformed ones; legacy saves still load',()=>{
  const s=R.create({factions:[HEART,PLAGUE],seed:12,difficulty:'hard',map:'frost'});
  let checked=0;
  while(R.active(s)&&s.actions<60){
    R.act(s,AI.choose(s));
    assert.ok(R.validBattleSave(copy(s)),'mid-battle save');
    checked++;
  }
  assert.ok(checked>0);
  const u=s.units.find(u=>u.hp>0);
  for(const [k,v] of [['slow',-1],['weak',1.5],['poison','4'],['diseaseRounds',10],['decay',null],['regrown',1]]){
    const bad=copy(s);bad.units[u.id][k]=v;
    assert.equal(R.validBattleSave(bad),false,k);
  }
  const legacy=copy(R.create({seed:8}));
  delete legacy.config.factions;
  for(const v of legacy.units){delete v.faction;delete v.rank;}
  assert.ok(R.validBattleSave(legacy));
  const wild=copy(R.create({world:true,armies:[[2,0,0,0,0,0,0,1,0,0,0,0],[1,1,1,1,1,1]],factions:[0,2],seed:2}));
  assert.ok(R.validBattleSave(wild));
  wild.config.armies[1]=[...wild.config.armies[1],0,0,0,0,0,0];
  assert.equal(R.validBattleSave(wild),false,'wild packs never borrow');
});

test('withdrawals accept 24-rank records',()=>{
  const left=Array(24).fill(0);left[0]=5;left[18]=3;
  const s=R.create({world:true,armies:[left,[4,0,0,0,0,0]],factions:[HEART,PLAGUE],seed:6});
  s.names=['A','B'];s.commanders=[0,1];
  const reserve=Array(24).fill(0);reserve[18]=2;
  const events=R.withdraw(s,{flank:0,reserve,survivors:Array(24).fill(0)});
  assert.ok(events);
  assert.equal(s.units.find(u=>u.rank===18).max,2*R.def(s.units.find(u=>u.rank===18)).hp);
  assert.equal(s.units[0].hp,0);
  assert.ok(R.validBattleSave(copy(s)));
});

test('the computer plays every pairing legally and new effects stay out of legacy fights',()=>{
  for(const map of maps)for(const factions of [[3,4],[4,3],[3,0],[1,4],[3,3],[4,4]]){
    const s=R.create({factions,map,seed:map.length+factions[0]*7+factions[1],difficulty:'hard'});
    while(R.active(s)){
      const cmd=AI.choose(s);
      assert.ok(R.act(s,cmd),JSON.stringify(cmd));
      assert.ok(s.actions<2000);
      for(const u of s.units)assert.ok(Number.isInteger(u.hp)&&u.hp>=0&&u.hp<=u.max);
    }
    assert.notEqual(s.winner,null);
  }
  const keys=['slow','weak','poison','poisonRounds','disease','diseaseRounds','decay','regrown'];
  for(const factions of [[0,1],[0,2],[1,2]]){
    const s=R.create({factions,seed:21,world:true,armies:[[3,4,2,2,3,1],[3,4,2,2,3,1]]});
    while(R.active(s)){
      const events=R.act(s,AI.choose(s));
      assert.ok(events.every(e=>!['heal','status','affliction'].includes(e.type)));
    }
    for(const u of s.units)for(const k of keys)assert.equal(u[k],undefined);
    for(const u of s.units)assert.equal(R.status(u),'');
  }
});
