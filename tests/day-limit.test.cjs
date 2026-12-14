'use strict';
// Optional day limits: Unlimited by default, older saves keep their old rule.
const test=require('node:test'),assert=require('node:assert/strict');
const W=require('../src/world.js'),R=require('../src/engine.js'),AI=require('../src/ai.js'),S=require('../src/session.js');
const copy=v=>JSON.parse(JSON.stringify(v));
const day=w=>{const d=w.day;while(w.winner===null&&w.day===d)assert.ok(W.act(w,{type:'end'}));};

test('matches are unlimited unless a supported limit is chosen',()=>{
  for(const {id} of W.maps){
    const w=W.create({realm:id});
    assert.equal(w.config.dayLimit,0);assert.equal(W.limit(w),Infinity);
    while(w.day<125)day(w);
    assert.equal(w.winner,null);assert.equal(W.validSave(copy(w)),true);
  }
  for(const bad of [-1,5,'42',NaN,Infinity,null])assert.equal(W.configure({dayLimit:bad}).dayLimit,0);
});

test('every timed option ends in a draw on its last day',()=>{
  for(const {id} of W.maps)for(const dayLimit of [42,70,112]){
    const w=W.create({realm:id,dayLimit});
    while(w.day<dayLimit)day(w);
    assert.equal(w.winner,null);day(w);
    assert.equal(w.winner,w.players.length);assert.equal(w.reason,'draw');assert.equal(w.day,dayLimit);
    assert.equal(W.validSave(copy(w)),true);
  }
});

test('saves from before the option keep their original limit',()=>{
  for(const [realm,expected] of [['vale',42],['crossroads',70],['eightrealms',112]]){
    const w=copy(W.create({realm}));delete w.config.dayLimit;
    W.upgrade(w);
    assert.equal(W.limit(w),expected);assert.equal(W.validSave(w),true);
  }
});

test('a private match carries its limit through invites, play and reloads',()=>{
  for(const [chosen,expected] of [[undefined,0],[70,70],[999,0]]){
    let session=S.createSession(()=>1000);session.setPublicOrigin('https://match.example');
    const host=session.owner,guest=S.secret();
    const made=session.rpc({protocol:1,op:'create',key:host,config:{world:true,realm:'vale',human:0,dayLimit:chosen}});
    const invite=new URL(made.url).hash.slice(6);
    session.rpc({protocol:1,op:'join',id:made.id,key:guest,invite,seat:1});
    const saved=copy(session.checkpoint());
    session=S.createSession(()=>1000,{restore:saved});
    const view=session.rpc({protocol:1,op:'sync',id:made.id,key:guest});
    assert.equal(view.config.dayLimit,expected);assert.equal(view.world.config.dayLimit,expected);
  }
});

test('a full stack leaves the excess in town instead of stalling the computer',()=>{
  const w=W.create({realm:'vale',mode:'solo',human:1,first:0});
  const t=W.town(w,0),h=W.active(w,0);
  h.pos=t.pos;h.troops=[999,0,0,0,0,0];t.garrison=[300,0,0,0,0,0];w.players[0].gold=50000;
  const v=W.visit(w,0,t.pos),order={type:'town',pos:t.pos,plan:v.plan,hires:[]};
  assert.equal(W.act(copy(w),{...order,garrison:[299,0,0,0,0,0]}),null);
  assert.ok(W.act(copy(w),{...order,garrison:[300,0,0,0,0,0]}));
  while(w.side===0&&w.winner===null&&!w.encounter){
    const cmd=W.choose(w);assert.ok(W.act(w,cmd),JSON.stringify(cmd));
    assert.ok(w.heroes.every(u=>u.troops.every(n=>n<=999)));
  }
  assert.equal(W.validSave(w),true);
});

test('unlimited computer wars stay legal and still reach a winner',()=>{
  // These seeds once produced refused town orders or endless standoffs.
  for(const [realm,seed,difficulty] of [['eightrealms',7,'easy'],['eightrealms',511,'easy'],['frostlake',7,'hard']]){
    const w=W.create({realm,seed,difficulty,mode:'solo'});
    while(w.winner===null&&w.day<500){
      const cmd=W.choose(w);assert.ok(W.act(w,cmd),`day ${w.day} ${JSON.stringify(cmd)}`);
      if(!w.encounter)continue;
      const s=W.battle(w);while(s.winner===null)assert.ok(R.act(s,AI.choose(s)));
      W.settle(w,s);W.leaveBattle(w);
    }
    assert.ok(w.winner!==null&&w.winner<w.players.length,`${realm} ${seed} reached day ${w.day}`);
  }
});
