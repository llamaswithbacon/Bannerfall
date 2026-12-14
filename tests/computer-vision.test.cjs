'use strict';
// Run: node --test Bannerfall/tests/computer-vision.test.cjs
const test=require('node:test'),assert=require('node:assert/strict');
const W=require('../src/world.js'),R=require('../src/engine.js'),AI=require('../src/ai.js');
const copy=v=>JSON.parse(JSON.stringify(v));
const realm='eightrealms';
function step(w){
  const cmd=W.choose(w);
  assert.ok(W.act(w,cmd),'illegal '+JSON.stringify(cmd));
  if(w.encounter){
    const s=W.battle(w);
    while(s.winner===null)assert.ok(R.act(s,AI.choose(s)));
    W.settle(w,s);W.leaveBattle(w);
  }
}
const tiles=w=>Array.from({length:W.board(w).cols*W.board(w).rows},(_,i)=>i);

test('a CPU banner remembers ground its commanders have left',()=>{
  const w=W.create({realm,mode:'solo',human:0,seed:5});
  const seen=tiles(w).filter(W.vision(w,1).visible);
  assert.ok(seen.length>0);
  for(let i=0;i<150&&w.winner===null&&seen.every(t=>W.vision(w,1).visible(t));i++)step(w);
  for(let i=0;i<10&&w.winner===null;i++)step(w);
  const v=W.vision(w,1),left=seen.filter(t=>!v.visible(t));
  assert.ok(left.length>0,'a CPU commander never moved off its start');
  assert.ok(left.every(t=>v.explored(t)),'CPU forgot explored tiles');
  assert.ok(left.some(t=>!W.vision(w,2).explored(t)),'memory is per banner');
  const saved=copy(w);
  assert.ok(W.validSave(saved));
  assert.ok(left.every(t=>W.vision(saved,1).explored(t)),'CPU memory lost across a save');
});

test('saves without CPU memory initialize each banner from its current sight',()=>{
  const w=W.create({realm,mode:'solo',human:0,seed:6});
  for(let i=0;i<10;i++)step(w);
  const old=copy(w);
  for(const [side,p] of old.players.entries())if(!old.config.humans.includes(side)){delete p.explored;delete p.landmarks;}
  assert.ok(W.validSave(old));
  for(const [side,p] of old.players.entries()){
    if(old.config.humans.includes(side))continue;
    const view=W.vision(old,side);
    assert.ok(p.explored&&p.landmarks);
    assert.ok(tiles(old).every(t=>view.explored(t)===view.visible(t)));
    assert.ok(W.vision(old,side).visible(W.home(old,side)));
  }
  for(let i=0;i<20;i++)step(old);
});

test('CPU orders ignore enemy armies it cannot see on a large realm',()=>{
  const w=W.create({realm,mode:'solo',human:0,seed:7});
  let hidden=0;
  for(let i=0;i<120&&w.winner===null;i++){
    const alt=copy(w),v=W.vision(w,w.side);
    for(const h of alt.heroes)if(h.side!==w.side&&!v.visible(h.pos)){h.troops=h.troops.map(n=>n+7);hidden++;}
    assert.deepEqual(W.choose(alt),W.choose(w),'order changed at action '+w.actions);
    step(w);
  }
  assert.ok(hidden>20,'too few hidden enemy armies were exercised');
});
test('scouts cannot plan through unknown terrain or read current changes at a remembered site',t=>{
  const strategy=require('../src/strategy.js');
  const w=W.create({first:1,human:0,realm});
  const hero=W.active(w),foe=W.town(w,0),start=hero.pos;
  // Record a previous visit, then change the defenders outside sight.
  hero.pos=foe.pos;
  require('../src/vision.js').update(w,W);
  hero.pos=start;
  foe.garrison[0]=88;
  const choose=strategy.choose;
  t.mock.method(strategy,'choose',(view,rules)=>{
    const memory=rules.siteAt(view,foe.pos);
    assert.equal(memory.garrison[0],0);
    assert.equal(memory.stock,undefined);
    assert.equal(view.players[0].gold,undefined);
    assert.equal(view.history,undefined);
    assert.equal(rules.board(view).homes,undefined);
    assert.equal(rules.board(view).sites,undefined);
    assert.ok(view.heroes.every(h=>h.side===1));
    assert.ok([...rules.routes(view).keys()].every(view.sight.explored));
    return choose(view,rules);
  });
  W.choose(w);
  assert.equal(strategy.choose.mock.callCount(),1);
});
