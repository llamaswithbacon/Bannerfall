'use strict';
// Drives the map view and atlas inside a tiny fake DOM against a stub world
// that follows the town ownership interface (sites with owner and house).
const assert=require('node:assert/strict');
const test=require('node:test');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const src=f=>fs.readFileSync(path.join(__dirname,'..','src',f),'utf8');

function fakeElement(id){
  const attrs={},listeners={};
  const img={src:'',dataset:{},getAttribute(k){return k==='src'?this.src:undefined;},addEventListener(){}};
  const el={
    id,innerHTML:'',textContent:'',hidden:false,disabled:false,title:'',className:'',dataset:{},
    scrollLeft:0,scrollTop:0,scrollWidth:0,clientWidth:800,clientHeight:600,width:240,height:160,
    style:{setProperty(){},removeProperty(){}},
    classList:{set:new Set(),toggle(c,on){on??!this.set.has(c)?this.set.add(c):this.set.delete(c);},add(c){this.set.add(c);},remove(c){this.set.delete(c);},contains(c){return this.set.has(c);}},
    setAttribute(k,v){attrs[k]=String(v);},getAttribute(k){return attrs[k];},removeAttribute(k){delete attrs[k];},attrs,
    addEventListener(type,fn){(listeners[type]??=[]).push(fn);},listeners,
    querySelector(){return img;},querySelectorAll(){return [];},img,
    replaceChildren(){},append(){},insertAdjacentHTML(){},scrollTo(){},
    getBoundingClientRect(){return {left:0,top:0,width:800,height:600};},
    getContext(){return new Proxy({},{get:(t,k)=>k in t?t[k]:(t.calls=(t.calls||0),()=>{t.calls++;}),set:(t,k,v)=>{t[k]=v;return true;}});}
  };
  return el;
}

function load(world){
  const els={};
  const document={hidden:false,getElementById:id=>els[id]??=fakeElement(id),createElement:()=>fakeElement('x')};
  const ctx={document,matchMedia:()=>({matches:true}),Image:class{set src(v){this._src=v;}},
    innerWidth:1200,addEventListener(){},setTimeout,clearTimeout,console};
  ctx.globalThis=ctx;ctx.window=ctx;
  ctx.BannerWorld=world.W;ctx.BannerData=world.D;
  ctx.BannerArt={icon:k=>`<svg class="ico ico-${k}"></svg>`,escape:s=>String(s).replace(/[&<>"']/g,''),
    portrait:u=>`<span class="portrait side${u.side}" data-slot="${u.slot}" data-faction="${u.faction}"></span>`,
    captain:(flank,c,mana,cast,cap,info)=>`<span class="hero-name">${info.name}</span>`};
  ctx.BannerAudio={play(){}};
  vm.createContext(ctx);
  vm.runInContext(src('atlas.js'),ctx);
  vm.runInContext(src('map-view.js'),ctx);
  const calls=[];
  const record=name=>(...args)=>{calls.push([name,...args]);};
  const handlers={busy:()=>false,visit:record('visit'),pickTown:record('pickTown'),toast:record('toast'),
    command:record('command'),encounter:record('encounter'),details:record('details'),exchange:record('exchange'),roster:record('roster')};
  ctx.BannerMap.setup(handlers);
  return {M:ctx.BannerMap,els,calls,click(pos,extra={}){
    const fn=els['map-plane'].listeners.click[0];
    fn({target:{closest:()=>({dataset:{location:String(pos)}})},pointerType:'mouse',shiftKey:false,...extra});
  }};
}

function stubWorld({players=2,heroes=[],sites,retreated=[[],[]],side=0}={}){
  const cols=10,rows=6;
  const passable=new Set(Array.from({length:cols*rows},(_,i)=>i));
  const board={id:'test',players,cols,rows,passable,homes:[11,18]};
  const D={units:[0,1].map(f=>Array.from({length:6},(_,i)=>({name:(f?'Dusk':'Dawn')+' unit '+i}))),
    monsters:[{key:'wolf',name:'Wolves'},{key:'ogre',name:'Ogres'}]};
  const commanders=Array.from({length:24},(_,id)=>({id,name:'Captain '+id,key:'elara',portrait:'p'+id+'.webp',speed:5,cost:1000+id,mana:10}));
  const W={
    commanders,board:()=>board,faction:s=>s%2,
    banner:s=>({name:'Court '+s,color:'#abcdef',portrait:'crest'+s+'.webp'}),
    leader:h=>commanders[h.id],capacity:()=>10,
    siteAt:(w,t)=>w.sites.find(s=>s.pos===t&&!s.spent),heroAt:(w,t)=>w.heroes.find(h=>h.pos===t),
    guardType:s=>s?.guard?.findIndex(n=>n>0)??-1,guardName:s=>'Wolves',
    towns:(w,s=w.side)=>w.sites.filter(v=>v.kind==='town'&&v.owner===s),
    town:(w,s=w.side,pos)=>{const list=W.towns(w,s);return list.find(v=>v.pos===pos)||list[0];},
    home:(w,s)=>W.towns(w,s)[0]?.pos,
    party:(w,s=w.side)=>w.heroes.filter(h=>h.side===s),
    active:(w,s=w.side)=>w.heroes.find(h=>h.id===w.players[s].selected)||W.party(w,s)[0],
    byId:(w,id)=>w.heroes.find(h=>h.id===id),
    routes:(w,h)=>{const m=new Map();for(const t of passable)if(t!==h.pos)m.set(t,[t]);return m;},
    orderTo:(w,t)=>({type:'travel',to:t}),
    free:()=>true,isHuman:()=>true,income:()=>500,week:()=>1,
    living:w=>w.players.map((_,i)=>i).filter(i=>!w.players[i].defeated),
    distance:(w,a,b)=>Math.abs(a-b),nextTo:()=>false,
    ranks:troops=>troops.length>6?[0,1,7,3,9,5]:[0,1,2,3,4,5],
    unit:(s,i)=>{const f=(s%2+(i>=6?1:0))%2;return {side:f,faction:f,slot:i%6};}
  };
  const w={side,day:3,winner:null,config:{mode:'solo',seed:1,humans:[0]},sites,heroes,
    players:Array.from({length:players},(_,i)=>({gold:900,selected:heroes.find(h=>h.side===i)?.id,retreated:retreated[i]||[],garrison:[0,0,0,0,0,0]}))};
  return {W,D,w};
}

const town=(pos,owner,house,extra={})=>({kind:'town',pos,owner,house,name:'Town '+pos,garrison:Array(6).fill(0),...extra});
const controller=()=>'You';

test('towns show heritage art, ownership seat and garrison for everyone',()=>{
  const world=stubWorld({heroes:[{id:0,side:0,pos:22,moves:5,troops:[3,0,0,0,0,0],mana:10,relics:0}],sites:[
    town(11,0,0),town(18,1,5,{garrison:[4,0,2,0,0,0]}),town(44,null,6,{guard:[6,2,0,0,0,0],garrison:[1,0,0,0,0,0]})]});
  const {M,els}=load(world);
  M.render(world.w,true,0,controller);
  const html=els.points.innerHTML;
  assert.match(html,/assets\/castles\/house-5\.webp/);
  assert.match(html,/data-fallback="assets\/world\/dusk\.webp"/);
  assert.match(html,/class="map-object town side1/);
  assert.match(html,/class="map-object town neutral guarded/);
  assert.match(html,/map-object town side0 yours/);
  assert.match(html,/shield"><\/svg>6</);
  assert.match(html,/ico-sword"><\/svg>8</);
  assert.match(html,/Founded by Court 5/);
  assert.match(html,/Win the battle to claim it/);
  for(const [,tip] of html.matchAll(/title="([^"]*)"/g))assert.doesNotMatch(tip,/[;:]/);
});

test('own towns open directly and guarded or empty towns route correctly',()=>{
  const world=stubWorld({heroes:[{id:0,side:0,pos:22,moves:5,troops:[3,0,0,0,0,0],mana:10,relics:0}],sites:[
    town(11,0,0),town(18,1,1),town(44,null,6,{guard:[6,0,0,0,0,0]}),town(50,null,2,{garrison:[2,0,0,0,0,0]})]});
  const {M,calls,click}=load(world);
  M.render(world.w,true,0,controller);
  click(11);assert.deepEqual(calls.pop(),['visit',11]);
  click(18);assert.deepEqual(calls.pop(),['command',{type:'travel',to:18}]);
  click(44);assert.equal(calls.pop()[0],'encounter');
  click(50);assert.equal(calls.pop()[0],'encounter');
});

test('no commander and no retreats shows the banner and a hire call to action',()=>{
  const world=stubWorld({heroes:[{id:3,side:1,pos:30,moves:5,troops:[1,0,0,0,0,0],mana:10,relics:0}],sites:[town(11,0,0),town(13,0,4)]});
  const {M,els,calls,click}=load(world);
  M.render(world.w,true,0,controller);
  assert.match(els.warband.innerHTML,/data-do="rehire"/);
  assert.match(els.warband.innerHTML,/Hire a commander/);
  assert.match(els.hero0.innerHTML,/Court 0/);
  assert.ok(els.hero0.classList.contains('vacant'));
  assert.equal(els['go-town'].disabled,false);
  assert.equal(els['go-town'].getAttribute('data-count'),'2');
  assert.equal(els['ride-home'].disabled,true);
  click(13);assert.deepEqual(calls.pop(),['visit',13]);
  M.goTown();assert.deepEqual(calls.pop(),['pickTown',false]);
  M.rideHome();assert.deepEqual(calls.pop(),['pickTown',false]);
  click(30);assert.deepEqual(calls.pop(),['details',3]);
});

test('retreated commanders offer a rehire and multi town riders pick a town',()=>{
  const world=stubWorld({heroes:[],sites:[town(11,0,0)],retreated:[[{id:2,mana:10,relics:0,troops:[1,0,0,0,0,0]}],[]]});
  const {M,els,calls}=load(world);
  M.render(world.w,true,0,controller);
  assert.match(els.warband.innerHTML,/Rehire Captain 2/);
  assert.match(els.hero0.innerHTML,/Captain 2/);
  M.goTown();assert.deepEqual(calls.pop(),['visit',11]);

  const second=stubWorld({heroes:[{id:0,side:0,pos:22,moves:5,troops:[3,0,0,0,0,0],mana:10,relics:0}],sites:[town(11,0,0),town(15,0,3)]});
  const view=load(second);
  view.M.render(second.w,true,0,controller);
  assert.equal(view.els['ride-home'].disabled,false);
  view.M.rideHome();assert.deepEqual(view.calls.pop(),['pickTown',true]);
  view.M.rideHome(15);assert.deepEqual(view.calls.pop(),['command',{type:'travel',to:15}]);
});

test('mixed armies pass real indices to the roster',()=>{
  const world=stubWorld({heroes:[{id:0,side:0,pos:22,moves:5,troops:[3,1,0,0,0,0,0,4,0,2,0,0],mana:10,relics:0}],sites:[town(11,0,0)]});
  const {M,els}=load(world);
  M.render(world.w,true,0,controller);
  const html=els.warband.innerHTML;
  assert.match(html,/data-army="7"/);
  assert.match(html,/data-army="9"/);
  assert.match(html,/army-unit side0 foreign/);
  assert.match(html,/data-faction="1"/);
});

test('large maps chart every town and center without any heroes',()=>{
  const world=stubWorld({players:4,heroes:[],sites:[town(11,null,2,{guard:[3,0,0,0,0,0]}),town(13,2,2),town(40,0,0)]});
  const {M,els}=load(world);
  assert.doesNotThrow(()=>M.render(world.w,true,0,controller));
  assert.equal(els.atlas.hidden,false);
});
