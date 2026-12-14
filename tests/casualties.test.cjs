'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const D=require('../src/data.js'),R=require('../src/engine.js');
require('../src/art.js');
const W=require('../src/world.js');
const C=require('../src/casualties.js');
const copy=x=>JSON.parse(JSON.stringify(x));
const kill=(u,n)=>{u.hp=Math.max(0,u.hp-n*R.def(u).hp);};
const row=(rep,side,name)=>rep.sides[side].rows.find(r=>r.name===name);
// Every fielded troop lands in exactly one bucket.
function balanced(rep){
  for(const x of rep.sides)for(const r of x.rows){
    assert.equal(r.lost+r.deserted+r.escaped+r.field,r.start,r.name);
    assert.ok([r.lost,r.deserted,r.escaped,r.field].every(n=>n>=0));
    assert.equal(r.survived,r.field+r.escaped);
  }
}

test('classic battle reports each troop type with default faction names',()=>{
  const s=R.create();
  kill(s.units[0],5);s.units[1].hp=0;
  s.units[6].hp-=1; // a wound is not a loss
  s.winner=0;s.reason='rout';
  const rep=C.summarize(s);
  balanced(rep);
  assert.equal(rep.sides[0].name,'Dawnspire');assert.equal(rep.sides[1].name,'Hollow Court');
  assert.equal(rep.sides[0].status,'Victory');assert.equal(rep.sides[1].status,'Defeated');
  assert.deepEqual(row(rep,0,'Sun Guards'),{...row(rep,0,'Sun Guards'),start:18,lost:5,field:13,survived:13});
  assert.equal(row(rep,0,'Longbows').lost,14);
  assert.equal(row(rep,1,'Bone Guards').lost,0);
  assert.equal(rep.sides[0].totals.lost,19);
  assert.equal(rep.sides[0].rows.length,6);
});

test('mixed stacks list borrowed troops separately and skip empty ranks',()=>{
  const armies=[[4,9,3,2,5,1,7,6,2,3,0,0],[8,0,2,3,4,1,0,5,2,0,3,1]];
  const s=R.create({world:true,armies,factions:[0,1]});
  s.names=['Sir Oren','Mara'];
  const borrowed=s.units.find(u=>u.side===0&&u.rank===6);
  kill(borrowed,3);
  s.winner=1;s.reason='rout';
  const rep=C.summarize(s);
  balanced(rep);
  assert.equal(rep.sides[0].name,'Sir Oren');
  const r=row(rep,0,'Bone Guards');
  assert.ok(r.borrowed);assert.equal(r.start,7);assert.equal(r.lost,3);
  assert.equal(rep.sides[0].rows.length,10);
  assert.equal(rep.sides[1].rows.length,9);
  assert.ok(!rep.sides[1].rows.some(r=>r.name==='Grave Bows'));
  assert.ok(C.render(s).includes('Allied'));
});

test('neutral wild guards use monster names and art',()=>{
  const s=R.create({world:true,armies:[[5,5,0,0,0,0],[4,6,3,5,4,2]],factions:[0,2]});
  s.names=['Lady Elara','Quillboar den'];s.neutral=1;
  for(const u of s.units)if(u.side===1)u.hp=0;
  s.winner=0;s.reason='rout';
  const rep=C.summarize(s);
  balanced(rep);
  assert.ok(rep.sides[1].neutral);
  assert.equal(row(rep,1,'Ember Drakes').lost,2);
  assert.equal(rep.sides[1].totals.lost,24);
  const html=C.render(s);
  assert.match(html,/assets\/units\/firedrake\.webp/);
  assert.match(html,/Neutral guards/);
  assert.match(html,/cas-fallen/);
});

test('retreat without a guard separates desertion from combat losses',()=>{
  const s=R.create({world:true,armies:[[16,12,8,5,3,1],[10,10,4,4,4,1]],factions:[0,1]});
  s.names=['Lady Elara','Lord Vael'];s.commanders=[0,1];
  const counts=[11,8,5,2,0,1];
  for(const [i,n] of counts.entries())s.units[i].hp=n?n*R.def(s.units[i]).hp-2:0;
  const plan={flank:0,side:0,id:0,survivors:counts,reserve:[0,0,0,0,0,0],troops:counts.map(n=>Math.round(n*.75))};
  R.withdraw(s,plan);
  assert.equal(s.winner,1);
  const rep=C.summarize(s);
  balanced(rep);
  const x=rep.sides[0];
  assert.equal(x.status,'Retreated');
  const g=row(rep,0,'Sun Guards');
  assert.deepEqual([g.lost,g.deserted,g.escaped,g.field,g.survived],[5,3,8,0,8]);
  assert.equal(row(rep,0,'Archmages').lost,3);
  assert.equal(x.totals.deserted,6);
  assert.equal(x.totals.escaped,21);
  assert.equal(x.totals.lost,45-27);
  const html=C.render(s);
  assert.match(html,/Deserted/);assert.match(html,/21 escaped · 6 deserted/);
});

test('garrison fights on after the commander withdraws without double counting',()=>{
  const s=R.create({world:true,armies:[[20,10,0,0,0,0],[8,8,2,2,2,1]],factions:[0,1]});
  s.names=['Lady Elara','Lord Vael'];s.commanders=[0,1];
  // 15 guards remain: 9 ride with the commander, 6 stay as town guard.
  kill(s.units[0],5);
  const plan={flank:0,side:0,id:0,survivors:[9,10,0,0,0,0],reserve:[6,0,0,0,0,0],troops:[7,8,0,0,0,0]};
  R.withdraw(s,plan);
  assert.equal(s.winner,null);
  kill(s.units[0],2);
  s.winner=0;s.reason='rout';
  const rep=C.summarize(s);
  balanced(rep);
  const x=rep.sides[0];
  assert.equal(x.name,'Town guard');assert.ok(x.garrison);assert.ok(x.guardStayed);
  assert.equal(x.status,'Held');
  const g=row(rep,0,'Sun Guards');
  assert.deepEqual([g.lost,g.deserted,g.escaped,g.field],[7,2,7,4]);
  const b=row(rep,0,'Longbows');
  assert.deepEqual([b.lost,b.deserted,b.escaped,b.field],[0,2,8,0]);
  assert.match(C.render(s),/town guard fought on/);
});

test('draw and restored troops never produce negative losses',()=>{
  const s=R.create();
  const u=s.units[2];
  kill(u,4);
  u.hp+=2*R.def(u).hp; // Restoration revives two fallen griffins
  s.winner=2;s.reason='draw';
  const rep=C.summarize(s);
  balanced(rep);
  assert.ok(rep.draw);assert.equal(rep.winner,null);
  assert.equal(rep.sides[0].status,'Draw');assert.equal(rep.sides[1].status,'Draw');
  assert.equal(row(rep,0,'Griffins').lost,2);
  // Corrupt or over-healed counts are clamped to the troops fielded.
  u.hp=u.max+999;
  assert.equal(C.summarize(s).sides[0].rows[2].lost,0);
});

test('render escapes names, has no inline handlers and is pure',()=>{
  const s=R.create();
  s.names=['<img src=x onerror=alert(1)>','"Vael" & co'];
  s.winner=0;s.reason='rout';
  const before=copy(s);
  const html=C.render(s);
  assert.deepEqual(s,before);
  assert.ok(!html.includes('<img src=x'));
  assert.match(html,/&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(html,/&quot;Vael&quot; &amp; co/);
  assert.ok(!/\son[a-z]+=/i.test(html.replace(/&lt;[^&]*&gt;/g,'')));
  assert.match(html,/^<div class="casualties"/);
  assert.equal((html.match(/<table>/g)||[]).length,2);
  assert.equal(typeof globalThis.BannerCasualties.render,'function');
});

test('a real overworld retreat matches the world retreat plan',()=>{
  const w=W.create(),h=W.active(w);
  h.troops=[16,12,8,5,3,1];
  const t=W.active(w,1).pos,map=W.board(w);
  h.pos=map.neighbors[t].find(v=>!W.heroAt(w,v)&&!W.siteAt(w,v));
  assert.ok(W.act(w,{type:'travel',to:t}));
  const s=W.battle(w);
  for(let n=0;n<30&&R.active(s).side!==0;n++)assert.ok(W.battleOrder(w,s,{type:'defend'}));
  kill(s.units[0],4);
  const plan=W.retreatPlan(w,s);
  assert.ok(W.battleOrder(w,s,{type:'retreat'}));
  const rep=C.summarize(s);
  balanced(rep);
  const x=rep.sides[0];
  assert.equal(x.status,'Retreated');
  assert.equal(x.totals.escaped,plan.troops.reduce((a,b)=>a+b,0));
  assert.equal(x.totals.deserted,plan.survivors.reduce((a,b)=>a+b,0)-x.totals.escaped);
  assert.equal(row(rep,0,'Sun Guards').lost,4);
});
