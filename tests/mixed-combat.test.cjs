'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const R=require('../src/engine.js');
const AI=require('../src/ai.js');
const D=require('../src/data.js');
const copy=x=>JSON.parse(JSON.stringify(x));
const maps=Object.keys(D.maps);

// Ten living stacks per flank, six native and four borrowed.
const ten=()=>[[4,9,3,2,5,1,7,6,2,3,0,0],[8,6,2,3,4,1,0,5,2,0,3,1]];
const world=(armies,factions=[0,1],extra={})=>R.create({world:true,armies,factions,...extra});
const flank=(s,side)=>{
  const out=Array(s.config.armies[side].length).fill(0);
  for(const u of s.units)if(u.side===side)out[u.rank??u.slot]+=R.count(u);
  return out;
};
const onOwnEdge=(u)=>u.side?R.x(u.pos)>=9.5:R.x(u.pos)<=2.5;
function assertSane(s){
  const live=R.live(s);
  assert.equal(new Set(live.map(u=>u.pos)).size,live.length);
  for(const u of live)assert.ok(!R.rocks[s.config.map].has(u.pos));
  for(const [i,u] of s.units.entries()){
    assert.equal(u.id,i);
    assert.ok(Number.isInteger(u.hp)&&u.hp>=0&&u.hp<=u.max);
  }
}

test('validForces accepts six or twelve counts and rejects malformed forces',()=>{
  const six=[1,0,0,0,0,0],twelve=[0,0,0,0,0,0,1,0,0,0,0,0];
  assert.ok(R.validForces([six,six],[0,1]));
  assert.ok(R.validForces([six,six]));
  assert.ok(R.validForces([twelve,six],[0,1]));
  assert.ok(R.validForces([twelve,twelve],[1,1]));
  assert.ok(R.validForces(ten(),[0,0]));
  assert.ok(R.validForces([twelve,six],[0,2]));
  assert.ok(R.validForces([[999,999,999,999,999,999,999,999,999,999,0,0],six]));
  const bad=[
    [[six,twelve],[0,2]],
    [[[1,1,1,1,1,1,1,1,1,1,1,0],six],[0,1]],
    [[[0,0,0,0,0,0],six],[0,1]],
    [[[0,0,0,0,0,0,0,0,0,0,0,0],six],[0,1]],
    [[[1,0,0,0,0,0,0],six],[0,1]],
    [[[1,0,0,0,0,0,0,0,0,0,0],six],[0,1]],
    [[[1,0,0,0,0,0,0,0,0,0,0,0,0],six],[0,1]],
    [[[-1,1,0,0,0,0],six],[0,1]],
    [[[1000,0,0,0,0,0],six],[0,1]],
    [[[1.5,0,0,0,0,0],six],[0,1]],
    [[['1',0,0,0,0,0],six],[0,1]],
    [[six],[0,1]],
    [[six,six,six],[0,1]],
    [[six,six],[0,5]],
    [[six,six],[0]],
    [[six,six],'01'],
    [null,[0,1]],
    [[six,null],[0,1]]
  ];
  for(const [armies,factions] of bad)assert.equal(R.validForces(armies,factions),false,JSON.stringify([armies,factions]));
  // The standard quick battle and muster validator is unchanged.
  assert.ok(R.validArmies([six,six]));
  assert.equal(R.validArmies([twelve,six]),false);
});

test('quick battles and musters keep the original six by two layout',()=>{
  for(const map of maps){
    const s=R.create({map,seed:9});
    assert.equal(s.units.length,12);
    assert.deepEqual(s.config.armies,R.armyCounts());
    assert.deepEqual(s.config.factions,[0,1]);
    for(const [i,u] of s.units.entries()){
      assert.deepEqual([u.id,u.side,u.faction,u.slot,u.rank],[i,Math.floor(i/6),Math.floor(i/6),i%6,i%6]);
      assert.equal(u.pos,u.side?R.mirror(s.units[i-6].pos):s.units[i].pos);
    }
  }
  // Twelve counts are only an overworld format.
  const s=R.create({armies:ten()});
  assert.equal(s.units.length,12);
  assert.deepEqual(s.config.armies,R.armyCounts());
  const muster=[[3,0,0,0,0,1],[0,2,0,0,0,0]];
  const m=R.create({armies:muster,town:true});
  assert.deepEqual(m.config.armies,muster);
  assert.notEqual(m.config.armies[0],muster[0]);
  assert.equal(m.config.town,true);
  assert.deepEqual(R.live(m).map(u=>u.id),[0,5,7]);
  // An overworld six by two battle is identical to the classic layout.
  const a=R.create({world:true,armies:muster,seed:4}),b=R.create({armies:muster,seed:4});
  assert.deepEqual(a,b);
});

test('mixed overworld forces deploy borrowed stacks with stable ids and ranks on every field',()=>{
  for(const map of maps)for(const factions of [[0,1],[1,0],[0,0],[1,1]]){
    const armies=ten(),s=world(armies,factions,{map});
    assert.deepEqual(s.config.armies,armies);
    assert.deepEqual(s.config.factions,factions);
    assert.equal(s.units.length,12+4+4);
    for(const [i,u] of s.units.entries()){
      assert.equal(u.id,i);
      if(i<12){
        assert.deepEqual([u.side,u.slot,u.rank,u.faction],[Math.floor(i/6),i%6,i%6,factions[Math.floor(i/6)]]);
      }else{
        assert.ok(u.rank>=6&&u.rank<12);
        assert.equal(u.slot,u.rank-6);
        assert.equal(u.faction,1-factions[u.side]);
        assert.ok(armies[u.side][u.rank]>0);
      }
      assert.equal(u.hp,armies[u.side][u.rank]*R.def(u).hp);
      assert.equal(u.max,u.hp);
      assert.equal(R.def(u),D.units[u.faction][u.slot]);
    }
    // Extras are appended in flank then rank order.
    assert.deepEqual(s.units.slice(12).map(u=>[u.side,u.rank]),
      [[0,6],[0,7],[0,8],[0,9],[1,7],[1,8],[1,10],[1,11]]);
    for(const u of R.live(s))assert.ok(onOwnEdge(u),map+' '+u.id);
    assertSane(s);
    assert.deepEqual(flank(s,0),armies[0]);assert.deepEqual(flank(s,1),armies[1]);
    assert.ok(R.validBattleSave(copy(s)));
  }
});

test('borrowed stacks prefer the empty starting hex of their own role and mirror on the right',()=>{
  const s=world([[0,0,0,0,0,0,1,1,1,1,1,1],[0,0,0,0,0,0,2,2,2,2,2,2]],[0,1]);
  assert.equal(s.units.length,24);
  const left=s.units.slice(12,18),right=s.units.slice(18);
  for(const [i,u] of left.entries()){
    assert.equal(u.pos,s.units[i].pos);
    assert.equal(right[i].pos,R.mirror(u.pos));
    assert.equal(u.faction,1);assert.equal(right[i].faction,0);
  }
  assert.deepEqual(R.live(s).map(u=>u.id).sort((a,b)=>a-b),[...Array(12).keys()].map(i=>i+12));
  // With natives standing, extras take free edge ground instead.
  const full=world([[1,1,1,1,1,1,1,1,1,1,0,0],[1,1,1,1,1,1,1,1,1,1,0,0]],[1,0],{map:'ember'});
  assertSane(full);
  for(const u of full.units.slice(12)){
    assert.ok(onOwnEdge(u));
    const twin=full.units.find(v=>v.side!==u.side&&v.rank===u.rank);
    assert.equal(twin.pos,R.mirror(u.pos));
  }
});

test('invalid overworld forces fall back exactly as before',()=>{
  for(const armies of [[[1,1,1,1,1,1,1,1,1,1,1,0],[1,0,0,0,0,0]],[[0,0,0,0,0,0,0,0,0,0,0,0],[1,0,0,0,0,0]]]){
    const s=world(armies);
    assert.deepEqual(s.config.armies,R.armyCounts());
    assert.equal(s.units.length,12);
  }
  // Monster packs cannot field a borrowed tradition.
  const m=world([[1,0,0,0,0,0],[1,0,0,0,0,0,1,0,0,0,0,0]],[0,2]);
  assert.equal(m.units.length,12);
  assert.deepEqual(m.config.armies,R.armyCounts());
});

test('monster packs use their own roster and never borrow traditions or abilities',()=>{
  const s=world([[3,2,0,0,0,0,0,0,2,0,1,0],[2,4,1,2,2,1]],[0,2],{map:'ember'});
  assert.deepEqual(s.config.factions,[0,2]);
  assert.equal(s.units.length,14);
  for(const u of s.units.filter(u=>u.side===1)){
    assert.equal(u.faction,2);
    assert.equal(R.def(u),D.monsters[u.slot]);
  }
  assert.equal(R.def(s.units[12]).name,D.units[1][2].name);
  assert.equal(R.def(s.units[13]).name,D.units[1][4].name);
  // A shield wall needs a living aura stack of the same flank beside it.
  const golem=s.units[6],quill=s.units[7],guard=s.units[0],bows=s.units[1];
  for(const u of s.units)u.pos=-1;
  const place=(u,c,r)=>{u.pos=R.tile(c,r);};
  place(golem,8,3);place(quill,9,3);place(guard,7,3);place(bows,6,3);
  assert.equal(R.protectedByGuard(s,quill),true);
  assert.equal(R.protectedByGuard(s,golem),false);
  assert.equal(R.protectedByGuard(s,bows),true);
  // Enemy golems never shelter the stack they are fighting.
  assert.equal(R.protectedByGuard(s,guard),false);
  golem.hp=0;
  assert.equal(R.protectedByGuard(s,quill),false);
  // Borrowed archers or wisps do not shelter anyone.
  const mage=s.units[13];place(mage,5,3);
  bows.pos=R.tile(1,1);
  assert.equal(R.protectedByGuard(s,mage),false);
  const sheltered=world([[0,0,0,0,0,0,1,1,0,0,0,0],[1,0,0,0,0,0]],[0,2]);
  const [g,b]=sheltered.units.slice(12);
  g.pos=R.tile(4,3);b.pos=R.tile(3,3);
  assert.equal(R.protectedByGuard(sheltered,b),true);
});

test('initiative ties within one flank follow unit id and stay deterministic',()=>{
  for(const first of [0,1]){
    const s=world(ten(),[0,1],{first});
    const order=s.queue.map(id=>s.units[id]);
    for(let i=1;i<order.length;i++){
      const a=order[i-1],b=order[i],ia=R.def(a).initiative,ib=R.def(b).initiative;
      assert.ok(ia>=ib);
      if(ia===ib&&a.side===b.side)assert.ok(a.id<b.id);
      if(ia===ib&&a.side!==b.side)assert.equal(a.side,first);
    }
    assert.deepEqual(R.initiative(copy(s)),s.queue);
    assert.deepEqual(new Set(s.queue),new Set(R.live(s).map(u=>u.id)));
  }
});

test('computer battles with mixed forces stay legal and terminate on every field',()=>{
  const setups=[
    [ten(),[0,1]],
    [ten(),[1,1]],
    [[[0,0,0,0,0,0,9,7,2,2,3,1],[12,9,3,2,4,1]],[0,1]],
    [[[5,4,0,2,0,0,0,0,2,0,3,1],[3,5,2,3,2,1]],[1,2]],
    [[[2,3,1,1,1,1],[0,0,0,0,0,0,9,7,2,2,3,1]],[2,0]]
  ];
  for(const [armies,factions] of setups)for(const map of maps)for(const difficulty of ['easy','normal','hard']){
    const s=world(armies,factions,{map,difficulty,seed:77,first:map==='frost'?1:0});
    if(factions.includes(2))s.mana[factions.indexOf(2)]=0;
    const ids=s.units.map(u=>[u.id,u.side,u.faction,u.slot,u.rank]);
    while(s.winner===null){
      const cmd=AI.choose(s);
      if(s.actions%7===0){
        assert.deepEqual(AI.choose(copy(s)),cmd);
        assert.ok(R.validBattleSave(copy(s)));
      }
      const a=R.active(s);
      if(cmd.type==='cast')assert.notEqual(s.config.factions[a.side],2);
      assert.ok(R.act(s,cmd),JSON.stringify(cmd));
      assert.ok(s.actions<2000);
      assertSane(s);
    }
    assert.ok(s.round<=R.LIMIT);
    assert.deepEqual(s.units.map(u=>[u.id,u.side,u.faction,u.slot,u.rank]),ids);
    assert.ok(R.validBattleSave(copy(s)));
  }
});

test('withdraw splits mixed stacks by rank and keeps wounds on the garrison',()=>{
  const armies=[[6,4,0,0,0,0,3,2,0,0,0,0],[5,5,5,5,5,5]];
  const s=world(armies,[0,1],{first:0});
  s.names=['Hero','Foe'];s.commanders=[3,4];
  while(R.active(s).side!==0)R.act(s,{type:'defend'});
  const guard=s.units[0],borrowed=s.units[12],bows=s.units[1];
  guard.hp-=5;borrowed.hp-=4;
  const counts=flank(s,0);
  assert.deepEqual(counts,armies[0]);
  // Hero takes 4 guards, 1 bow and 2 borrowed guards. The town keeps the rest.
  const survivors=[4,1,0,0,0,0,2,0,0,0,0,0];
  const reserve=counts.map((n,i)=>n-survivors[i]);
  const events=R.withdraw(s,{flank:0,survivors,reserve});
  assert.equal(events[0].type,'retreat');
  assert.equal(s.winner,null);
  assert.deepEqual(flank(s,0),reserve);
  assert.equal(guard.max,2*R.def(guard).hp);
  assert.equal(guard.hp,guard.max-5);
  assert.equal(borrowed.hp,borrowed.max-4);
  assert.equal(s.units[13].hp,s.units[13].max);
  assert.equal(bows.hp,3*R.def(bows).hp);
  assert.equal(s.garrison,0);assert.equal(s.mana[0],0);assert.equal(s.names[0],'Town guard');
  assertSane(s);
  assert.ok(R.validBattleSave(copy(s)));
  // A six entry record on a twelve rank flank removes every borrowed stack.
  const t=world(armies,[0,1]);
  t.names=['Hero','Foe'];t.commanders=[3,4];
  while(R.active(t).side!==0)R.act(t,{type:'defend'});
  R.withdraw(t,{flank:0,survivors:[3,0,0,0,0,0],reserve:[3,4,0,0,0,0]});
  assert.deepEqual(flank(t,0),[3,4,0,0,0,0,0,0,0,0,0,0]);
  assert.ok(t.units.slice(12).every(u=>u.hp===0&&u.max===0));
  assert.ok(t.queue.every(id=>t.units[id].hp>0));
  assert.ok(R.active(t).hp>0);
  assert.ok(R.validBattleSave(copy(t)));
  // Battles continue legally after the commander leaves.
  while(t.winner===null){assert.ok(R.act(t,AI.choose(t)));assertSane(t);}
  assert.ok(R.validBattleSave(copy(t)));
});

test('withdraw without reserves ends the fight and old six rank records still apply',()=>{
  const s=world(ten(),[0,1]);
  s.names=['Hero','Foe'];s.commanders=[3,4];
  while(R.active(s).side!==1)R.act(s,{type:'defend'});
  const before=flank(s,1);
  R.withdraw(s,{flank:1,survivors:before,reserve:[0,0,0,0,0,0]});
  assert.equal(s.winner,0);assert.equal(s.reason,'retreat');assert.deepEqual(s.queue,[]);
  assert.ok(R.validBattleSave(copy(s)));
  const old=R.create({armies:[[4,4,0,0,0,0],[3,0,0,0,0,0]]});
  old.names=['Hero','Foe'];old.commanders=[3,4];
  while(R.active(old).side!==0)R.act(old,{type:'defend'});
  for(const u of old.units)delete u.rank;
  R.withdraw(old,{flank:0,survivors:[1,4,0,0,0,0],reserve:[3,0,0,0,0,0]});
  assert.deepEqual(flank(old,0),[3,0,0,0,0,0]);
  assert.equal(old.winner,null);
  assert.ok(R.active(old).hp>0);
  assert.ok(R.validBattleSave(copy(old)));
});

test('validBattleSave accepts legitimate snapshots including old saves',()=>{
  const fresh=R.create();
  assert.ok(R.validBattleSave(copy(fresh)));
  const old=copy(fresh);
  delete old.config.factions;
  for(const u of old.units){delete u.rank;delete u.faction;}
  assert.ok(R.validBattleSave(old));
  const monsterOld=copy(R.create({factions:[0,2],armies:[[2,0,0,0,0,0],[1,1,0,0,0,0]]}));
  for(const u of monsterOld.units)delete u.rank;
  assert.ok(R.validBattleSave(monsterOld));
  const mixed=world(ten(),[1,0]);
  assert.ok(R.validBattleSave(copy(mixed)));
  // Finished battles, including elimination with dead units sharing hexes.
  const done=world([[1,0,0,0,0,0,0,0,0,0,0,0],[1,0,0,0,0,0]]);
  for(const u of done.units)if(u.side===1)u.hp=0;
  R.act(done,{type:'defend'});
  assert.equal(done.winner,0);
  assert.ok(R.validBattleSave(copy(done)));
  // Wounded, buffed, moved part way.
  const mid=world(ten(),[0,1],{seed:3});
  for(let i=0;i<25&&mid.winner===null;i++)R.act(mid,AI.choose(mid));
  mid.units[0].fury=2;mid.units[13].ward=1;
  assert.ok(R.validBattleSave(copy(mid)));
  assert.ok(R.validBattleSave(copy({...mid,garrison:1,withdrawals:[{flank:1,survivors:[1],reserve:[0,0,0,0,0,0,0,0,0,0,0,0]}]})));
});

test('validBattleSave rejects structural tampering',()=>{
  const base=world(ten(),[0,1],{map:'ember'});
  for(let i=0;i<6;i++)R.act(base,AI.choose(base));
  assert.ok(R.validBattleSave(copy(base)));
  const extra=base.units.findIndex(u=>u.rank>=6);
  const rock=[...R.rocks.ember.keys()][0];
  const living=R.live(base);
  const cases={
    'not an object':()=>null,
    version:s=>{s.version=2;},
    map:s=>{s.config.map='moon';},
    mode:s=>{s.config.mode='lan';},
    seed:s=>{s.config.seed=0;},
    'factions shape':s=>{s.config.factions=[0];},
    'faction value':s=>{s.config.factions=[0,3];},
    'monster twelve':s=>{s.config.factions=[0,2];},
    'army length':s=>{s.config.armies[0].push(0);},
    'army count':s=>{s.config.armies[1][0]=1000;},
    'too many stacks':s=>{s.config.armies[0][10]=1;s.config.armies[0][11]=1;},
    'missing extra':s=>{s.units.pop();},
    'added extra':s=>{s.units.push({...s.units.at(-1),id:s.units.length});},
    'id swap':s=>{s.units[0].id=1;},
    'side':s=>{s.units[2].side=1;},
    'native faction':s=>{s.units[3].faction=1;},
    'extra faction':s=>{s.units[extra].faction=0;},
    'slot':s=>{s.units[4].slot=5;},
    'native rank':s=>{s.units[4].rank=10;},
    'extra rank':s=>{s.units[extra].rank=s.units[extra].slot;},
    'extra no rank':s=>{delete s.units[extra].rank;},
    'hp over max':s=>{s.units[0].hp=s.units[0].max+1;},
    'hp fraction':s=>{s.units[0].hp-=0.5;},
    'negative hp':s=>{s.units[0].hp=-1;},
    'max over army':s=>{s.units[0].max+=R.def(s.units[0]).hp;},
    'max not whole troops':s=>{s.units[0].max-=1;},
    'off board':s=>{living[0]&&(s.units[living[0].id].pos=R.tile(12,1));},
    'not a tile':s=>{s.units[living[0].id].pos='3';},
    'on a rock':s=>{s.units[living[0].id].pos=rock;},
    collision:s=>{s.units[living[1].id].pos=s.units[living[0].id].pos;},
    'guard flag':s=>{s.units[0].guard=1;},
    'replies':s=>{s.units[0].replies=-1;},
    'queue dead':s=>{s.units[s.queue.at(-1)].hp=0;},
    'queue duplicate':s=>{s.queue.push(s.queue[0]);},
    'queue range':s=>{s.queue.push(99);},
    'queue empty':s=>{s.queue=[];},
    'winner':s=>{s.winner=3;},
    'finished queue':s=>{s.winner=0;},
    round:s=>{s.round=0;},
    'round limit':s=>{s.round=R.LIMIT+1;},
    steps:s=>{s.steps=7;},
    mana:s=>{s.mana=[1];},
    cast:s=>{s.cast=[0,0];},
    history:s=>{s.history=null;},
    garrison:s=>{s.garrison=2;},
    withdrawals:s=>{s.withdrawals=[{flank:0,survivors:[-1],reserve:[]}];},
    'side wiped':s=>{for(const u of s.units)if(u.side===1)u.hp=0;s.queue=s.queue.filter(id=>s.units[id].side===0);}
  };
  for(const [label,tamper] of Object.entries(cases)){
    const s=copy(base);
    const out=tamper(s);
    assert.equal(R.validBattleSave(out===undefined?s:out),false,label);
  }
  // Old saves cannot claim a tradition that conflicts with their config.
  const old=copy(R.create({factions:[1,1]}));
  for(const u of old.units)delete u.faction;
  assert.equal(R.validBattleSave(old),false);
});

test('field renders, animates and prunes more than twelve troop pieces',async()=>{
  const restore={document:globalThis.document,window:globalThis.window,Image:globalThis.Image};
  class El{
    constructor(tag='div'){
      this.tagName=tag;this.children=[];this.parent=null;this.dataset={};this.attrs={};this.sub=new Map();
      this.namespaceURI='http://www.w3.org/1999/xhtml';
      const cls=this._cls=new Set();
      this.classList={add:(...c)=>c.forEach(x=>cls.add(x)),remove:(...c)=>c.forEach(x=>cls.delete(x)),
        toggle:(c,on)=>on?cls.add(c):cls.delete(c),contains:c=>cls.has(c)};
      const style=this.style={setProperty:(k,v)=>{style[k]=v;},removeProperty:k=>{delete style[k];}};
    }
    set className(v){this._cls.clear();for(const c of String(v).split(/\s+/))if(c)this._cls.add(c);}
    get className(){return [...this._cls].join(' ');}
    set innerHTML(v){this._html=v;this.sub.clear();}
    get innerHTML(){return this._html;}
    set outerHTML(v){this._outer=v;}
    setAttribute(k,v){this.attrs[k]=String(v);}
    removeAttribute(k){delete this.attrs[k];}
    querySelector(sel){if(!this.sub.has(sel))this.sub.set(sel,new El());return this.sub.get(sel);}
    querySelectorAll(sel){
      if(sel!=='.hex')return [];
      return R.tiles.map(t=>{const e=new El('polygon');e.dataset.cell=String(t);return e;});
    }
    addEventListener(){}
    append(...els){for(const e of els){e.parent=this;this.children.push(e);}}
    appendChild(e){this.append(e);return e;}
    remove(){if(this.parent){this.parent.children=this.parent.children.filter(c=>c!==this);this.parent=null;}}
    replaceChildren(){for(const c of this.children)c.parent=null;this.children=[];}
    getBoundingClientRect(){return {left:0,top:0,width:100,height:100};}
    focus(){}
  }
  const els=new Map();
  globalThis.document={getElementById:id=>{if(!els.has(id))els.set(id,new El());return els.get(id);},
    createElement:tag=>new El(tag),hidden:false};
  globalThis.window={matchMedia:()=>({matches:true})};
  globalThis.Image=class{};
  globalThis.BannerArt={icon:()=>'',status:()=>''};
  globalThis.BannerAudio={play(){}};
  try{
    delete require.cache[require.resolve('../src/field.js')];
    require('../src/field.js');
    const F=globalThis.BannerField,troops=els.get('troops');
    F.setup({busy:()=>false,command(){},inspect(){},toast(){},cancelSpell(){}});
    const check=s=>{
      const live=R.live(s);
      assert.equal(troops.children.length,live.length);
      assert.deepEqual(troops.children.map(e=>Number(e.dataset.id)).sort((a,b)=>a-b),live.map(u=>u.id));
      for(const el of troops.children){
        const u=s.units[Number(el.dataset.id)];
        assert.ok(el.className.includes('side'+u.side));
        assert.equal(el.dataset.cell,u.pos);
        assert.equal(el.querySelector('.count b').textContent,R.count(u));
        assert.equal(el.style['--native-facing'],(u.faction===2?1:u.faction)!==u.side?'-1':undefined);
      }
    };
    const s=world(ten(),[0,1],{seed:11});
    F.render(s,true,null,true);
    check(s);
    assert.equal(troops.children.length,20);
    let n=0;
    while(s.winner===null&&n++<400){
      const before=structuredClone(s);
      const events=R.act(s,AI.choose(s));
      assert.ok(events);
      await F.playEvents(events,before,1);
      F.render(s,true,null,true);
      check(s);
    }
    assert.notEqual(s.winner,null);
    // A new battle with reused ids replaces stale pieces without a reset.
    const next=world([[0,0,0,0,0,0,3,0,0,0,0,0],[2,4,1,2,2,1]],[1,2]);
    F.render(next,true,null,true);
    check(next);
    assert.equal(troops.children.find(e=>Number(e.dataset.id)===12).dataset.unit,'0:0:0');
    const classic=R.create();
    F.render(classic,false,null,false);
    check(classic);
    assert.equal(troops.children.length,12);
    F.reset();
    assert.equal(troops.children.length,0);
  }finally{
    Object.assign(globalThis,restore);
  }
});
