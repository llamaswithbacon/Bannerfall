'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const W=require('../src/world.js'),R=require('../src/engine.js'),D=require('../src/data.js');
const AI=require('../src/ai.js'),S=require('../src/session.js');
const clone=x=>JSON.parse(JSON.stringify(x));

test('all seats can pick the same faction and free towns still offer every tradition',()=>{
  for(const realm of ['crossroads','frostlake','cinders','eightrealms']){
    const factions=Array(W.mapFor(realm).players).fill(4);
    const w=W.create({realm,factions});
    assert.ok(W.validSave(clone(w)));
    assert.deepEqual(new Set(w.sites.filter(t=>t.kind==='town'&&t.homeSide===null).map(t=>W.faction(t.house,w))),new Set(D.playable));
    for(const h of w.heroes){
      assert.equal(W.leader(h).name,'Baron Morcant');
      assert.equal(W.unit(h.side,5,w).faction,4);
      assert.equal(W.town(w,h.side).stock[3],D.units[4][3].count);
    }
    w.config.factions[1]=2;
    assert.equal(W.validSave(w),false);
  }
});

test('a captured town routes each foreign troop back to the correct army rank',()=>{
  for(const f of D.playable)for(const g of D.playable){
    const w=W.create({factions:[f,g]}),h=W.active(w),t=W.town(w,1);
    t.owner=0;h.pos=t.pos;
    h.troops=Array(24).fill(0);
    for(let i=0;i<4;i++)h.troops[6*i+i]=i+1;
    const before=h.troops.slice();
    const send=(troops,foreignGarrison)=>W.act(w,{type:'town',pos:t.pos,plan:W.visit(w,0,t.pos).plan,garrison:troops,foreignGarrison});
    const gar=W.garrison(w,0,t.pos);
    assert.equal(gar.visitor.foreign.length,18);
    const foreign=gar.visitor.foreign;
    assert.ok(send(Array(6).fill(0),foreign));
    assert.equal(h.troops.filter(Boolean).length,1);
    assert.equal(W.unit(0,h.troops.findIndex(Boolean),w).faction,g);
    assert.ok(W.validSave(clone(w)));
    assert.ok(send(Array(6).fill(0),Array(18).fill(0)));
    assert.deepEqual(h.troops,before);
  }
});

test('private room respects guest choice and persists factions on reload',()=>{
  const room=S.createSession();
  room.setPublicOrigin('https://match.example');
  const p=room.rpc({protocol:1,key:room.owner,op:'create',config:{world:true,realm:'crossroads',humans:[0,2],human:0,factions:[3,1,0,3]}});
  const invite=new URL(p.url).hash.slice(6);
  const join={protocol:1,key:S.secret(),id:p.id,op:'join',invite,seat:2,faction:4};
  assert.throws(()=>room.rpc({...join,faction:2}));
  const q=room.rpc(join);
  assert.deepEqual(q.world.config.factions,[3,1,4,3]);
  const restored=S.createSession(Date.now,{restore:clone(room.checkpoint())});
  assert.deepEqual(restored.rpc({protocol:1,key:room.owner,id:p.id,op:'sync'}).world.config.factions,[3,1,4,3]);
});

test('four traditions can complete a campaign through legal turns and save reloads',()=>{
  const w=W.create({realm:'crossroads',factions:[3,4,0,1],seed:42,mode:'hotseat',dayLimit:70});
  let fights=0;
  while(w.winner===null){
    assert.ok(w.actions<3500);
    assert.ok(W.act(w,W.choose(w)));
    if(w.encounter){
      const s=W.battle(w);fights++;
      assert.ok(R.validBattleSave(clone(s)));
      while(s.winner===null)assert.ok(R.act(s,AI.choose(s)));
      W.settle(w,s);W.leaveBattle(w);
      assert.ok(W.validSave(clone(w)));
    }
  }
  assert.ok(fights>0);
});
