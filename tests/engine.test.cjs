'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const R=require('../src/engine.js');
const AI=require('../src/ai.js');
const D=require('../src/data.js');
const {tile,mirror}=R;

test('hex adjacency and obstructions are mirrored on all three fields',()=>{
  for(const t of R.tiles){
    assert.equal(mirror(mirror(t)),t);
    for(const n of R.neighbors[t]) {
      assert.equal(R.distance(t,n),1);
      assert.ok(R.neighbors[n].includes(t));
      assert.ok(R.neighbors[mirror(t)].includes(mirror(n)));
    }
  }
  for(const map of Object.keys(D.maps)){
    for(const t of R.rocks[map].keys())assert.ok(R.rocks[map].has(mirror(t)));
    const s=R.create({map});
    for(const u of R.live(s)) {
      assert.ok(!R.rocks[map].has(u.pos));
      for(const [dest,path] of R.paths(s,u)){
        assert.ok(path.length<=R.def(u).speed);
        assert.equal(path.at(-1),dest);
        assert.ok(!R.at(s,dest)&&!R.rocks[map].has(dest));
        let last=u.pos;
        for(const t of path){
          assert.equal(R.distance(last,t),1);
          if(!R.def(u).flies)assert.ok(!R.at(s,t)&&!R.rocks[map].has(t));
          last=t;
        }
      }
    }
  }
});

test('waiting reverses delayed turns, defending expires on the next activation',()=>{
  const s=R.create(),first=R.active(s);
  assert.ok(R.act(s,{type:'wait'}));
  const second=R.active(s);
  R.act(s,{type:'wait'});
  assert.deepEqual(s.queue.slice(-2),[second.id,first.id]);
  while(R.active(s)!==second)R.act(s,{type:'defend'});
  assert.equal(R.canWait(s),false);
  R.act(s,{type:'defend'});assert.equal(second.guard,true);
  R.act(s,{type:'defend'});assert.equal(s.round,2);
  assert.equal(R.active(s),second);
  assert.equal(second.guard,false);assert.equal(first.guard,true);
  assert.equal(second.waited,false);
});

test('an adjacent attack can follow a move but a second move cannot',()=>{
  const s=R.create();
  const u=R.active(s), t=s.units[6];
  u.pos=tile(3,3);t.pos=tile(6,3);
  R.act(s,{type:'move',to:tile(5,3)});
  assert.equal(R.active(s),u);assert.equal(s.steps,2);
  const snapshot=structuredClone(s);
  for(const cmd of [{type:'wait'},{type:'move',to:tile(4,3)},{type:'attack',target:t.id,to:tile(6,2)}]){
    assert.equal(R.act(s,cmd),null);assert.deepEqual(s,snapshot);
  }
  const spec=R.choices(s).attacks.get(t.id);
  const preview=R.preview(s,spec);
  const before=[t.hp,u.hp],replies=t.replies;
  const events=R.act(s,{type:'attack',target:t.id});
  assert.deepEqual(events.map(e=>e.type),['strike','strike']);
  assert.equal(before[0]-t.hp,preview.amount);
  assert.equal(before[1]-u.hp,preview.reply);
  assert.equal(t.replies,replies-1);assert.equal(s.steps,0);
});

test('a spell costs mana and preserves initiative, with one cast per side each round',()=>{
  const s=R.create(),u=R.active(s),foe=s.units[7];
  const mana=s.mana[u.side];
  const hp=foe.hp;foe.ward=2;
  assert.ok(R.act(s,{type:'cast',spell:'bolt',target:foe.id}));
  assert.equal(foe.hp,hp-32);assert.equal(foe.ward,1);
  assert.equal(s.mana[u.side],mana-5);assert.equal(R.active(s),u);
  assert.deepEqual(R.spellTargets(s,'fury'),[]);
  assert.equal(R.act(s,{type:'cast',spell:'ward',target:u.id}),null);
  R.act(s,{type:'defend'});
  assert.ok(R.act(s,{type:'cast',spell:'mend',target:foe.id}));
  assert.equal(foe.hp,hp);
});

test('a lethal spell ends the battle immediately, and can clear an adjacent follow-up',()=>{
  const lone=[1,0,0,0,0,0];
  const s=R.create({armies:[lone,lone]});
  R.act(s,{type:'cast',spell:'bolt',target:6});
  assert.equal(s.winner,0);assert.equal(R.active(s),null);assert.equal(R.act(s,{type:'defend'}),null);
  const main=R.create();
  const a=R.active(main);a.pos=tile(3,3);
  main.units[6].hp=10;main.units[6].pos=tile(6,3);
  R.act(main,{type:'move',to:tile(5,3)});
  R.act(main,{type:'cast',spell:'bolt',target:6});
  assert.notEqual(R.active(main),a);assert.equal(main.steps,0);
});

test('unavailable spells, spoofed targets and malformed orders do not mutate the game',()=>{
  const s=R.create(),before=structuredClone(s);
  for(const cmd of [null,{},'wait',{type:'cast',spell:'constructor',target:2},{type:'cast',spell:'bolt',target:0},
    {type:'cast',spell:'fury',target:8},{type:'cast',spell:'mend',target:0},{type:'attack',target:'1'},
    {type:'attack',target:2},{type:'move',to:999},{type:'move',to:s.units[0].pos}]){
    assert.equal(R.act(s,cmd),null);
    assert.deepEqual(s,before);
  }
});

test('computer orders are deterministic across a save and every tactical match terminates',()=>{
  for(const difficulty of ['easy','normal','hard'])for(const map of Object.keys(D.maps))for(const first of [0,1]){
    const s=R.create({map,difficulty,first,seed:1025+first});
    while(s.winner===null){
      const cmd=AI.choose(s);
      if(s.actions%5===0)assert.deepEqual(AI.choose(JSON.parse(JSON.stringify(s))),cmd);
      assert.ok(R.act(s,cmd));assert.ok(s.actions<1150);
      assert.equal(new Set(R.live(s).map(u=>u.pos)).size,R.live(s).length);
      assert.ok(s.units.every(u=>u.hp>=0&&u.hp<=u.max));
    }
    assert.ok(s.round<=R.LIMIT);
  }
});
