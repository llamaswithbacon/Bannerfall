'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const S=require('../src/session.js'),R=require('../src/engine.js'),W=require('../src/world.js'),AI=require('../src/ai.js');
const copy=value=>JSON.parse(JSON.stringify(value));
const denied=fn=>assert.throws(fn,e=>e.status===403||e.status===409);
function lobby(humans,realm='eightrealms'){
  let t=100,session=S.createSession(()=>t);
  session.setPublicOrigin('https://match.example');
  const host=humans[0],keys=Array.from({length:W.mapFor(realm).players},S.secret);
  keys[host]=session.owner;
  const created=copy(session.rpc({op:'create',key:keys[host],protocol:1,config:{world:true,human:host,humans,realm}}));
  const id=created.id,invite=created.url&&new URL(created.url).hash.slice(6);
  const send=(i,op,info={})=>copy(session.rpc({protocol:1,op,id,key:keys[i],...info}));
  const sync=()=>send(host,'sync');
  const join=(i,token=invite)=>send(i,'join',{invite:token,seat:i});
  const reload=()=>{session=S.createSession(()=>t,{restore:copy(session.checkpoint())});session.setPublicOrigin('https://match.example');};
  return {created,sync,send,join,reload,invite,keys,advance:ms=>t+=ms};
}
test('one shared eight-player lobby binds a distinct private key to each human and locks on the last join',()=>{
  const {sync,send,join,invite,keys,reload}=lobby([6,2,3,4,1,0,5,7]);
  for(const i of [5,0,4,1,2,3,7]){
    const request=send(i,'invitation',{invite});
    assert.equal(request.phase,'invite');assert.equal(request.world,undefined);
    const reply=join(i);
    assert.equal(reply.you,i);assert.equal(reply.url,undefined);
    assert.deepEqual(reply,join(i));
    assert.equal(reply.phase,i===7?'world':'waiting');
    if(i===3)reload();
  }
  let game=sync();
  assert.equal(game.url,undefined);assert.ok(game.peer);
  assert.ok(keys.every(key=>!JSON.stringify(game).includes(key)));
  assert.equal(game.world.side,6);assert.equal(game.world.players.length,8);
  denied(()=>send(6,'bot',{rev:game.rev}));
  denied(()=>send(1,'world',{command:{type:'end'},rev:game.rev}));
  for(const side of [6,7,0,1,2,3,4,5]){
    assert.equal(game.world.side,side);
    const plan=W.visit(game.world).plan;plan.troops[0]++;
    game=send(side,'world',{command:{type:'town',plan,garrison:plan.troops},rev:game.rev});
    assert.equal(W.town(game.world,side).garrison[0],1);
    game=send(side,'world',{command:{type:'end'},rev:game.rev});
  }
  assert.equal(game.world.day,2);assert.equal(game.world.side,6);
  for(let i=0;i<8;i++)assert.deepEqual(send(i,'sync').world,game.world);
  denied(()=>send(1,'join',{key:S.secret(),invite}));
});
test('every human count on the four and eight seat maps opens the chosen seats and cycles through bots',()=>{
  for(const realm of ['crossroads','frostlake','cinders','eightrealms']){
    const n=W.mapFor(realm).players;
    for(let count=1;count<=n;count++){
      const humans=Array.from({length:count},(_,i)=>(n-1+3*i)%n);
      const l=lobby(humans,realm);
      for(const seat of humans.slice(1))l.join(seat);
      let game=l.sync();
      assert.equal(game.phase,'world');assert.equal(game.config.humans.length,count);
      while(game.world.day===1){
        const side=game.world.side;
        if(humans.includes(side)){
          game=l.send(side,'world',{rev:game.rev,command:{type:'end'}});
        }else{
          denied(()=>l.send(side,'world',{rev:game.rev,command:{type:'end'}}));
          game=l.send(humans[0],'bot',{rev:game.rev});
        }
        assert.ok(game.rev<100);
      }
      assert.equal(game.world.side,humans[0]);
    }
  }
});
test('early start, a missing player, reconnecting and a voluntary departure preserve the remaining seats',()=>{
  const l=lobby([0,1,2,3],'crossroads');
  l.join(3);l.join(1);
  denied(()=>l.send(1,'start',{rev:l.sync().rev}));
  const w=l.send(0,'start',{rev:l.sync().rev});
  assert.deepEqual(w.config.humans,[0,1,3]);assert.equal(w.seats[2],'cpu');
  denied(()=>l.join(2));denied(()=>l.send(0,'replace',{seat:3}));
  l.advance(30000);l.send(1,'sync');
  const invite=l.send(0,'replace',{seat:3}).url;
  const saved=l.keys[3];l.keys[3]=S.secret();
  const reconnected=l.join(3,new URL(invite).hash.slice(6));
  assert.equal(reconnected.you,3);assert.deepEqual(reconnected.world,w.world);
  denied(()=>l.send(3,'sync',{key:saved}));
  assert.equal(l.send(1,'leave').phase,'closed');
  l.reload();const after=l.sync();
  assert.equal(after.seats[1],'cpu');assert.deepEqual(after.world.config.humans,[0,3]);
  assert.equal(l.send(0,'leave').phase,'closed');
  assert.equal(l.send(3,'sync').phase,'closed');
});
test('a mixed online match runs through tactical orders, eliminations, rematch votes and restart',t=>{
  // This test needs a conquest to exercise elimination and rematch. A
  // random fog-of-war match can legitimately end in a day-limit draw.
  const create=W.create;
  t.mock.method(W,'create',cfg=>create({...cfg,seed:2}));
  const humans=[4,1,6],l=lobby(humans);
  l.join(6);let p=l.join(1),duels=0,commands=0;
  while(p.phase!=='finished'){
    assert.ok(p.rev<5000);
    if(p.phase==='report'){
      p=l.send(4,'return',{rev:p.rev});continue;
    }
    const turn=p.state?W.battleSeat(p.state,R.active(p.state).side):p.world.side;
    if(p.state&&p.state.actions===0)duels++;
    if(!humans.includes(turn)){
      denied(()=>l.send(1,'bot',{rev:p.rev}));
      p=l.send(4,'bot',{rev:p.rev});
    }else{
      let command=p.state?AI.choose(p.state):W.choose(p.world);
      if(command.type==='rest')command={type:'end'};
      const op=p.state?'command':'world';
      if(p.state)commands++;
      const other=humans.find(i=>i!==turn);
      denied(()=>l.send(other,op,{command,rev:p.rev}));
      p=l.send(turn,op,{command,rev:p.rev});
    }
    if(p.rev%100===0)l.reload();
  }
  assert.ok(duels>0);assert.ok(commands>0);
  assert.equal(W.living(p.world).length,1);
  for(const side of humans)p=l.send(side,'rematch');
  assert.equal(p.phase,'world');assert.equal(p.game,2);
  assert.equal(p.world.side,5);assert.deepEqual(p.world.config.humans,humans);
});
test('a concession eliminates only one seat and skips the fallen banner on following days',()=>{
  const l=lobby([3,0,2,1],'crossroads');
  l.join(1);l.join(2);let p=l.join(0);
  p=l.send(3,'concede',{rev:p.rev});
  assert.equal(p.phase,'world');assert.equal(p.world.side,0);
  assert.equal(p.world.players[3].defeated,true);
  for(const i of [0,1])p=l.send(i,'concede',{rev:p.rev});
  assert.equal(p.phase,'finished');assert.equal(p.world.winner,2);
});
