/* One self-contained adventure skirmish. Commands are identical in solo,
 * hotseat and online play. Only these rules can change a town or hero. */
(function(root) {
  'use strict';
  const D=root.BannerData||require('./data.js');
  const R=root.BannerRules||require('./engine.js');
  if(!root.BannerTown && typeof require==='function') require('./town.js');
  const E=root.BannerTown.economy;
  const Match=root.BannerMatch||require('./match.js');
  const catalogs=D.units.map(a=>E.makeCatalog(a));
  const COLS=25,ROWS=16,MOVES=5,BASE_GOLD=500,MINE_GOLD=250;
  const tile=(x,y)=>y*COLS+x, col=t=>t%COLS, row=t=>Math.floor(t/COLS);
  const mirror=t=>tile(COLS-1-col(t),row(t));
  const week=w=>Math.floor((w.day-1)/7)+1;
  const homes=[tile(3,8),tile(21,8)];
  const blocked=new Set();
  const tiles=[];
  // The water is only traversable at the two bridges. The remaining
  // rocks and woods correspond to features in the painted map.
  const trees=[
    [0,1,2,3,4,5,6,7,8,9,10,11,12],
    [0,1,2,3,4,5,6,7,8,9,10,11,12],
    [0,1,2,3,4,6,7,8,9,10,11,12],
    [0,1,2,6,7,10,11,12],
    [0,1,2],
    [0,9,10,11,12],
    [2,3,4,8,9,10,11,12],
    [2,3,4,8,9,12],
    [0,12],
    [0,10,11,12],
    [0,1,12],
    [0,1],
    [0,1,2,3,4,9,10,11,12],
    [0,1,2,3,4,5,6,7,8,9,10,11,12],
    [0,1,2,3,4,5,6,7,8,9,10,11,12],
    [0,1,2,3,4,5,6,7,8,9,10,11,12]
  ];
  for(let y=0;y<ROWS;y++) for(let x=0;x<COLS;x++) {
    const t=tile(x,y);
    if(trees[y].includes(Math.min(x,COLS-1-x))) blocked.add(t);
    else tiles.push(t);
  }
  const passable=new Set(tiles);
  const neighbors=[];
  for(const t of tiles) {
    const x=col(t),y=row(t);
    neighbors[t]=[];
    for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]]) {
      const next=tile(x+dx,y+dy);
      if(x+dx<0||x+dx>=COLS||!passable.has(next)) continue;
      if(dx && dy && (!passable.has(tile(x+dx,y)) || !passable.has(tile(x,y+dy)))) continue;
      neighbors[t].push(next);
    }
  }
  const west=neighbors.map((_,i)=>neighbors[mirror(i)].map(mirror));
  const landmarks=[
    ['town',3,8],['mine',8,4],['shrine',9,8],['mill',7,12],
    ['chest',5,4],['chest',3,10],['chest',10,11]
  ].flatMap(([kind,x,y])=>[0,1].map(side=>({
    kind,pos:tile(side?COLS-1-x:x,y),homeSide:side,owner:kind==='town'?side:null,
    spent:false,visited:[0,0]
  })));
  const siteAt=(w,t)=>w.sites.find(v=>v.pos===t&&!v.spent);
  const guardType=site=>site?.guard?.findIndex(n=>n>0)??-1;
  function guardName(site){
    const slot=guardType(site);
    return slot<0?'':D.monsters[slot].name;
  }
  // A pack belongs to a landmark, never to a moving player. The six
  // counts are saved, so losses persist even after a failed assault.
  function placeGuards(w){
    w.wilds=1;
    const map=board(w),small=map.players===2;
    const chestTypes={vale:[3,0],crossroads:[1,3],frostlake:[3,2],cinders:[1,5],eightrealms:[3,1,4,2]};
    const mineTypes={crossroads:[0,4],frostlake:[2,3],cinders:[5,0],eightrealms:[4,0,5,2]};
    function guard(v,slot,strong){
      if(!v||v.spent||v.owner!=null||heroAt(w,v.pos))return;
      const pack=zeros();
      pack[slot]=strong?D.monsters[slot].count:[2,5,2,4,3,1][slot];
      v.guard=pack;
    }
    for(const side of seats(map.players)){
      const sites=w.sites.filter(v=>v.homeSide===side);
      const chests=sites.filter(v=>v.kind==='chest'),mines=sites.filter(v=>v.kind==='mine');
      const chest=chestTypes[map.id],mine=mineTypes[map.id];
      if(small)guard(chests[0],chest[0],false);
      guard(chests[2],chest[small?1:side%chest.length],false);
      if(chests.length>4)guard(chests[4],chest[(side+1)%chest.length],false);
      if(!small)for(let i=1;i<mines.length;i++){
        guard(mines[i],mine[(side+i-1)%mine.length],true);
      }
    }
  }

  const vale={id:'vale',name:'The Shattered Vale',players:2,cols:COLS,rows:ROWS,biome:'verdant',
    description:'A duel across twin bridges.',homes,tiles,passable,neighbors,sites:landmarks,
    starts:[tile(6,8),tile(18,8)]};
  const realms=root.BannerRealms||(typeof require==='function'?require('./realms.js'):null);
  const maps=[vale,...realms.catalog];
  const mapFor=id=>maps.some(m=>m.id===id)&&id!=='vale'?realms.get(id):vale;
  const board=w=>mapFor(w.config.realm);
  const faction=(side,w)=>side>=8?D.playable[side-8]:w?.config?.factions?.[side]??side%2;
  const heritageOf=(t,index,w)=>t.homeSide===null&&w.config.factions?8+index%4:t.house??t.homeSide;
  const dayLimits=[0,42,70,112];
  const legacyLimit=n=>n===2?42:n===4?70:112;
  // 0 means unlimited. Saves from before the option follow the old map default.
  const limit=w=>{
    const d=w.config?.dayLimit;
    return d===undefined?legacyLimit(w.players.length):d>0?d:Infinity;
  };
  const MAX_STOCK=999,MAX_GOLD=99999999;
  const seats=n=>Array.from({length:n},(_,i)=>i);
  const zeros=()=>Array(6).fill(0);
  const living=w=>seats(w.players.length).filter(i=>!w.players[i].defeated);
  const isHuman=(w,side)=>w.config.humans.includes(side);
  // Territorial ownership is separate from a town's culture and original
  // starting position. Armies and treasuries belong to a banner. Construction,
  // recruits, guard losses and reserves stay at a specific place after capture.
  const towns=(w,side=w.side)=>w.sites.filter(s=>s.kind==='town'&&!s.spent&&s.owner===side);
  function town(w,side=w.side,pos) {
    if(pos!==undefined) {
      const t=siteAt(w,pos);
      return t?.kind==='town'&&t.owner===side?t:undefined;
    }
    const owned=towns(w,side);
    const at=active(w,side)?.pos;
    return owned.find(t=>t.pos===at)||owned.find(t=>t.homeSide===side)||owned[0];
  }
  const home=(w,side=w.side)=>town(w,side)?.pos;
  const visitor=(w,side=w.side,pos)=>{
    const t=town(w,side,pos);
    const h=t&&heroAt(w,t.pos);
    return h?.side===side?h:null;
  };

  // The first six ranks are local and each further block holds one
  // allied tradition. Use the owning banner's order on heroes, the
  // founding court's order inside a town. A single-tradition army still
  // fits the original six-count save format.
  const unit=(side,rank,w)=>({side:faction(side,w),faction:D.rankFaction(faction(side,w),rank),slot:rank%6});
  const native=a=>a.slice(0,6);
  const foreign=(a,wide=false)=>Array.from({length:wide||a.length>12?18:6},(_,i)=>a[i+6]||0);
  const pack=(a,b)=>a.concat(b.slice(0,b.slice(6).some(Boolean)?18:b.some(Boolean)?6:0));
  // Each block of six is a tradition. XOR changes the reference tradition
  // without changing any creature's identity or its role within the block.
  function orient(a,from,to,w){
    const mask=D.playable.indexOf(faction(from,w))^D.playable.indexOf(faction(to,w));
    if(!mask)return a.slice();
    const out=Array(24).fill(0);
    a.forEach((n,i)=>{out[6*((i/6|0)^mask)+i%6]=n;});
    return pack(native(out),foreign(out));
  }
  const pair=(a,b,combine)=>Array.from({length:Math.max(a.length,b.length)},(_,i)=>combine(a[i]??0,b[i]??0));
  const sum=(a,b)=>pair(a,b,(n,m)=>n+m);
  const subtract=(a,b)=>pair(a,b,(n,m)=>n-m);
  const validCounts=(a,cap=999)=>Array.isArray(a)&&([6,12,24].includes(a.length))&&
    Array.from(a).every(n=>Number.isInteger(n)&&n>=0&&n<=cap);
  const types=a=>a.filter(Boolean).length;
  const company=a=>validCounts(a)&&types(a)>0&&types(a)<=6;
  function ranks(troops) {
    if(troops.length===6)return [0,1,2,3,4,5];
    const ids=troops.map((_,i)=>i);
    return ids.filter(i=>troops[i]).concat(ids.filter(i=>!troops[i])).slice(0,6);
  }
  const distance=(w,a,b)=>{
    const cols=board(w).cols;
    return Math.max(Math.abs(a%cols-b%cols),Math.abs(Math.floor(a/cols)-Math.floor(b/cols)));
  };

  // Each banner has its own court and officers. The four troop traditions
  // share the same economy and battlefield ranks across all eight banners.
  const houses=[
    ['Dawnspire','#67c8ff','Lady Elara','Sir Garran','Nerys'],
    ['Hollow Court','#d3a1ff','Lord Vael','Lady Vesper','Malrec'],
    ['Briarwatch','#7dec8d','Dame Rowan','Sir Merek','Ivara'],
    ['Ember Crown','#ff806e','Lord Varric','Lady Cindra','Orren'],
    ['Goldhaven','#ffcc56','Queen Sola','Sir Tobin','Liora'],
    ['Mistveil','#62ebe0','Lord Thalen','Lady Syra','Amon'],
    ['Roseguard','#ff95c1','Dame Amara','Sir Lucan','Fenra'],
    ['Iron March','#e7e7e2','Duke Corven','Lady Nera','Veyr']
  ];
  function banner(side,w){
    if(!Number.isInteger(side)||side<0||side>11)return undefined;
    const f=faction(side,w),base=banners[side];
    if(side>=8)return D.factions[f];
    if(!w?.config?.factions)return base;
    const c=commander(officerId(side,0),w);
    const name=D.factions[f].name;
    return {...base,name:w.config.factions.filter(n=>n===f).length>1?name+' '+(side+1):name,
      hero:c.name,portrait:c.portrait};
  }
  // Preserve the first six IDs so existing saves keep their original leaders.
  const officerId=(side,kind)=>side<2?kind*2+side:side*3+kind;
  const commanders=[];
  const banners=houses.map(([name,color,...names],side)=>{
    const f=faction(side);
    for(const [kind,person] of names.entries()){
      const id=officerId(side,kind),key=['elara','vael','garran','vesper','nerys','malrec'][2*kind+f];
      const title=kind===1?'Pathfinder':kind===2?'Spellweaver':f?'Dread Sovereign':'High Marshal';
      const troops=kind===1 ? (f?[7,0,3,0,0,0]:[5,0,2,0,0,0]) :
        (f?[0,5,0,0,3,0]:[0,4,0,0,2,0]);
      commanders[id]={
        id,side,kind,name:person,key,title,portrait:`assets/portraits/${side<2?key:'officer-'+id}.webp`,troops,
        speed:MOVES+(kind===1?2:0),mana:D.maxMana+(kind===2?5:0),
        cost:kind===0?1000:kind===1?1100:1300,
        retinue:troops.map((n,i)=>n?`${n} ${D.units[f][i].name}`:'').filter(Boolean).join(' · '),
        description:kind===1?'Travels two extra steps each day.':kind===2?'Starts with a larger pool of 20 mana.':'Leads the starting army.'
      };
    }
    return {name,color,hero:names[0],portrait:commanders[officerId(side,0)].portrait};
  });
  // Every free city supplies two local officers, even if its founding
  // court has no seat in this match. IDs depend on the town, never the owner.
  const frontierNames=[
    'Ysabel','Aren','Bram','Tamsin','Osric','Mira','Darien','Edda',
    'Kestrin','Florian','Sable','Cael','Dorin','Linnet','Reika','Nadir',
    'Torben','Nyala','Keira','Galven','Alva','Bryn','Hakon','Vela',
    'Sorrel','Jovan','Ren','Aster','Wulfric','Selene','Asha','Idris'
  ];
  for(const [i,name] of frontierNames.entries()){
    const model=commanders[i%2===0?2:5],id=24+i;
    commanders.push({...model,id,side:null,name,portrait:'assets/portraits/officer-'+id+'.webp',
      title:i%2===0?'March warden':'Court mage'});
  }
  // If the local officers have all fallen or ride for another banner, a
  // ruler with no field army may still appoint a captain of the town watch.
  for(const side of seats(8)){
    const f=faction(side),id=56+side;
    commanders.push({...commanders[officerId(side,1)],id,side,kind:3,cost:1000,
      name:'Watch captain',title:'Town militia',speed:MOVES,portrait:'assets/units/'+D.units[f][0].key+'.webp',
      troops:[6,0,0,0,0,0],description:'Leads a new army when the original officers have left.'});
  }
  const courts={
    3:[['Archdruid Aveline','aveline'],['Rowan','rowan'],['Floria','floria']],
    4:[['Baron Morcant','morcant'],['Estelle','estelle'],['Fenwick','fenwick']]
  };
  // Each of the two posts in a town has an independent succession.
  // Keeping the original ID in the low six bits makes replacements
  // reproducible across clients, captures and reloads without a saved deck.
  const successors=['Liora','Tavin','Meriel','Orin','Vella','Bram','Edda','Kellan','Iona','Dain','Nessa','Cairn'];
  function officer(id){
    if(!Number.isSafeInteger(id)||id<0)return null;
    if(id<64)return commanders[id];
    const post=id%64,base=commanders[post],n=Math.floor(id/64)-1;
    if(!base||![1,2].includes(base.kind))return null;
    const first=successors[(post+n)%successors.length];
    const line=Math.floor(n/successors.length)+1;
    const name=first+' '+base.name.split(' ').at(-1)+(line>1?' '+line:'');
    return {...base,id,side:null,name,portrait:'assets/portraits/officer-'+(6+(post+17*n)%50)+'.webp'};
  }
  function commander(id,w,culture){
    const c=officer(id);
    if(!c)return null;
    const f=culture??(c.side===null?null:faction(c.side,w));
    if(f==null)return c;
    const template=commanders[officerId(f===1||f===4?1:0,c.kind===3?1:c.kind)];
    const key=courts[f]?.[0][1]||template.key;
    if(c.side===null)return {...c,key};
    if(c.kind===3)return {...c,key,portrait:'assets/units/'+D.units[f][0].key+'.webp'};
    if(!courts[f])return f===c.side%2?c:{...template,id,side:c.side};
    const [name,portrait]=courts[f][c.kind];
    return {...c,key,name,title:c.kind?c.title:f===3?'Archdruid':'Plague Baron',
      portrait:'assets/portraits/'+portrait+'.webp'};
  }
  const leader=h=>commander(h.id,null,h.culture);
  const party=(w,side=w.side)=>w.heroes.filter(h=>h.side===side);
  const byId=(w,id)=>w.heroes.find(h=>h.id===id);
  const active=(w,side=w.side)=>byId(w,w.players[side].selected)||party(w,side)[0];
  const capacity=h=>leader(h).mana+h.relics*4;
  const heroAt=(w,t)=>w.heroes.find(h=>h.pos===t);
  const income=(w,side)=>BASE_GOLD*towns(w,side).length+
    w.sites.filter(v=>v.kind==='mine'&&v.owner===side&&!v.spent).length*MINE_GOLD;
  const free=w=>!!w&&w.winner===null&&!w.encounter;
  const nextTo=(a,b,w)=>(w?board(w):vale).neighbors[a.pos]?.includes(b.pos);
  const turnLimit=42;
  function note(w,side,text) {
    w.history.push({day:w.day,side,text});
    if(w.history.length>100) w.history.shift();
  }
  function hire(id,pos,troops,side=officer(id).side,court=side) {
    const info=officer(id);
    return {id,side,court,pos,troops:troops.slice(),moves:info.speed,
      mana:info.mana,relics:0,shopDay:0,shopTown:null,resting:false};
  }
  // A seat number identifies a banner throughout a match. Human seats may
  // be interleaved with computers, including in a pass-and-play game.
  function configure(cfg={}) {
    const config=R.create(cfg).config, map=mapFor(cfg.realm);
    delete config.armies;delete config.town;delete config.factions;
    const all=seats(map.players),valid=id=>all.includes(id);
    if(Array.isArray(cfg.factions))config.factions=all.map(i=>D.playable.includes(cfg.factions[i])?cfg.factions[i]:i%2);
    config.world=true;config.realm=map.id;
    config.human=valid(cfg.human)?cfg.human:0;
    config.first=valid(cfg.first)?cfg.first:0;
    const selected=Array.isArray(cfg.humans)?cfg.humans.filter(valid):all;
    config.humans=config.mode==='solo'?[config.human]:[...new Set([config.human,...selected])];
    config.dayLimit=dayLimits.includes(cfg.dayLimit)?cfg.dayLimit:0;
    return config;
  }
  function equipTown(t,number,old,w) {
    const independent=t.homeSide===null;
    const house=heritageOf(t,number,w);
    const f=faction(house,w),plan=E.newState();
    const level=t.level||0;
    const stock=D.units[f].map(d=>d.count);
    const slots=independent?2+(level===2?1:0):3;
    for(let i=0;i<slots;i++){
      plan.built[i]=true;
      plan.expanded[i]=independent&&i<level;
      if(!independent)stock[i]-=Math.ceil(stock[i]/2);
    }
    const officers=independent?[24+2*number,25+2*number]:[officerId(house,1),officerId(house,2)];
    Object.assign(t,{house,name:t.name||banner(house,w).name,officers,
      built:old?.built||plan.built,expanded:old?.expanded||plan.expanded,
      stock:old?.stock||stock,builtToday:old?.builtToday??false,garrison:old?.garrison||zeros()});
    if(independent&&t.guarded&&t.owner===null){
      const slot=(house*3+number+level)%6;
      const n=D.monsters[slot].count;
      t.guard=zeros();t.guard[slot]=level>=2?n:Math.ceil(n*.72);
    }
  }
  const newSite=(v,count)=>({...v,spent:false,visited:Array(count).fill(0)});
  const V=root.BannerVision||require('./vision.js');
  const vision=(w,side)=>V.view(w,side,api);
  function create(cfg={}) {
    const config=configure(cfg),map=mapFor(config.realm);
    const heroes=[],players=[];
    for(const side of seats(map.players)){
      const id=officerId(side,0);
      const troops=D.units[faction(side,{config})].map((d,i)=>i<3?Math.ceil(d.count/2):0);
      players.push({stats:Match.counters(),selected:id,gold:2400,enlisted:[id],retreated:[],defeated:false});
      heroes.push({...hire(id,map.starts[side],troops),culture:faction(side,{config})});
    }
    const w={version:2,domains:1,config,day:1,side:config.first,actions:0,heroes,players,
      sites:map.sites.map(v=>newSite(v,map.players)),encounter:null,winner:null,reason:'',history:[]};
    let number=0;
    for(const site of w.sites)if(site.kind==='town')equipTown(site,site.homeSide===null?number++:0,null,w);
    placeGuards(w);
    V.update(w,api);
    return w;
  }
  function visit(w,side=w.side,pos) {
    const t=town(w,side,pos);
    if(!t)return null;
    const h=visitor(w,side,t.pos);
    const troops=sum(native(t.garrison),h?native(orient(h.troops,side,t.house,w)):zeros());
    const plan={built:t.built.slice(),expanded:t.expanded.slice(),troops};
    return {plan,day:w.day,stock:t.stock.slice(),gold:w.players[side].gold,builtToday:t.builtToday};
  }
  function garrison(w,side=w.side,pos){
    const t=town(w,side,pos);
    if(!t)return null;
    const h=visitor(w,side,t.pos),army=h&&orient(h.troops,side,t.house,w);
    return {slots:E.GARRISON_SLOTS,troops:native(t.garrison),foreign:foreign(t.garrison,!!w.config.factions),
      visitor:h?{id:h.id,name:leader(h).name,portrait:leader(h).portrait,troops:native(army),foreign:foreign(army,!!w.config.factions)}:null};
  }
  // Hiring always uses the town tile, including returning commanders.
  function rallyPoints(w,side=w.side,pos) {
    const t=town(w,side,pos);
    return t&&!heroAt(w,t.pos)?[t.pos]:[];
  }
  function retinue(c,t,side,w){
    const f=faction(t.house,w);
    const template=c.kind===3?c:commanders[officerId(f===4||f===1?1:0,c.kind)];
    return orient(template.troops,c.kind===3?side:t.house,side,w);
  }
  const describeArmy=(troops,side,w)=>troops.map((n,i)=>{
    const u=unit(side,i,w);
    return n?`${n} ${D.units[u.faction][u.slot].name}`:'';
  }).filter(Boolean).join(' · ');
  function offers(w,side=w.side,pos) {
    const t=town(w,side,pos);
    if(!t)return [];
    const p=w.players[side],waiting=p.retreated,points=rallyPoints(w,side,t.pos);
    const unavailable=points.length?'':'Move the commander out of town first';
    const result=waiting.map(r=>{
      const c=commander(r.id,w);
      return {id:c.id,name:c.name,title:'Returning · '+c.title,portrait:c.portrait,cost:c.cost,
        description:`${r.mana} mana · ${r.relics} relic${r.relics===1?'':'s'} kept`,
        retinue:describeArmy(r.troops,side,w),unavailable};
    });
    function entry(id){
      const c=commander(id,w);
      return {id,name:c.name,title:c.title,portrait:c.portrait,description:c.description,
        retinue:describeArmy(retinue(c,t,side,w),side,w),cost:c.cost,unavailable};
    }
    const enlisted=new Set(w.players.flatMap(other=>other.enlisted));
    for(const post of t.officers){
      let id=post;
      while(enlisted.has(id))id+=64;
      result.push(entry(id));
    }
    if(!active(w,side)&&!waiting.length&&points.length&&t.officers.every(id=>enlisted.has(id))){
      result.unshift(entry(56+side));
    }
    return result;
  }
  function routes(w,h=active(w)) {
    const map=board(w);
    if(!h)return new Map();
    const stops=new Set([...w.heroes.map(u=>u.pos),...w.sites.filter(v=>(v.kind==='town'||v.kind==='shrine'||v.guard)&&!v.spent).map(v=>v.pos)]);
    const links=map===vale&&h.side===1?west:map.neighbors;
    // Store one predecessor per tile. A mouse hover only materializes the
    // route it previews, even on the 5,000+ tile map.
    const prev=new Int32Array(map.cols*map.rows).fill(-1);
    const queue=[h.pos];
    prev[h.pos]=h.pos;
    for(let i=0;i<queue.length;i++){
      const t=queue[i];
      if(t!==h.pos&&stops.has(t)) continue;
      for(const n of links[t]){
        if(prev[n]!==-1||w.sight&&!w.sight.explored(n)) continue;
        prev[n]=t;queue.push(n);
      }
    }
    function has(t){return Number.isInteger(t)&&prev[t]>=0;}
    function get(t){
      if(!has(t))return;
      const path=[];
      while(t!==h.pos){path.push(t);t=prev[t];}
      return path.reverse();
    }
    return {has,get,size:queue.length,keys:()=>queue.values(),*values(){for(const t of queue)yield get(t);},
      *[Symbol.iterator](){for(const t of queue)yield [t,get(t)];}};
  }
  function orderTo(w,destination,paths=routes(w)) {
    const h=active(w), path=paths.get(destination);
    if(!h||!path?.length||h.moves===0) return null;
    return {type:'travel',to:path[Math.min(h.moves,path.length)-1]};
  }

  function eliminate(w,side,reason){
    const p=w.players[side];
    if(!p||p.defeated)return;
    p.defeated=true;p.selected=null;p.retreated=[];
    w.heroes=w.heroes.filter(h=>h.side!==side);
    // A concession can leave intact towns behind. They remain available
    // as neutral possessions, retaining buildings and unspent stock.
    for(const v of w.sites){
      if(v.owner!==side)continue;
      if(v.kind==='town')v.garrison=zeros();
      v.owner=null;
    }
    note(w,side,banner(side,w).name+(reason==='concede'?' has withdrawn.':' has lost its last town and commander.'));
    const alive=living(w);
    if(alive.length===1){w.winner=alive[0];w.reason=reason;}
  }
  function checkDefeat(w,side,reason,events=[]){
    if(side==null||w.players[side].defeated||active(w,side)||towns(w,side).length)return;
    eliminate(w,side,reason);
    events.push({type:'fallen',side});
  }
  function concede(w,side){
    if(w.winner!==null||w.players[side]?.defeated!==false||w.encounter&&!w.encounter.resolved)return false;
    eliminate(w,side,'concede');w.actions++;
    if(w.side===side&&w.winner===null)nextTurn(w);
    V.update(w,api);
    return true;
  }
  function nextTurn(w) {
    const events=[];
    let dawn=false;
    do {
      w.side=(w.side+1)%w.players.length;
      if(w.side===w.config.first)dawn=true;
    }while(w.players[w.side].defeated);
    const expired=dawn && w.day>=limit(w);
    if(dawn && !expired) {
      w.day++;
      const growth=(w.day-1)%7===0;
      for(const [side,p] of w.players.entries()) {
        if(p.defeated)continue;
        p.stats.days++;
        earn(p,income(w,side));
      }
      for(const t of w.sites){
        if(t.kind!=='town'||t.spent)continue;
        t.builtToday=false;
        if(growth&&t.owner!==null){
          const cat=catalogs[faction(t.house,w)];
          t.stock=t.stock.map((n,i)=>Math.min(MAX_STOCK,n+E.weeklyGrowth(cat,i,t.expanded[i])));
        }
      }
      for(const h of w.heroes) h.mana=Math.min(capacity(h),h.mana+2);
      events.push({type:'dawn',growth});
    }
    for(const h of party(w)) {h.moves=leader(h).speed;h.resting=false;}
    if(w.winner===null && expired) {w.winner=w.players.length;w.reason='draw';}
    if(w.winner!==null) events.push({type:'victory',side:w.winner});
    else events.push({type:'turn',side:w.side});
    return events;
  }
  function earn(p,amount){
    const credit=Math.max(0,Math.min(amount,MAX_GOLD-p.gold));
    p.gold+=credit;p.stats.earned+=credit;
  }
  function dealWithSite(w,h,site,events) {
    const {kind,pos}=site;
    const side=h.side;
    if(kind==='chest'){
      site.spent=true;earn(w.players[side],550);
      events.push({type:'treasure',pos,amount:550});
      note(w,side,'Found a chest with 550 gold.');
    } else if(kind==='mine' && site.owner!==side){
      site.owner=side;w.players[side].stats.mines++;
      events.push({type:'mine',pos,amount:MINE_GOLD});
      note(w,side,'Claimed a mine worth '+MINE_GOLD+' gold per day.');
    } else if(kind==='mill' && site.visited[side]!==week(w)){
      site.visited[side]=week(w);
      h.moves+=3;
      events.push({type:'mill',pos});
      note(w,side,'Rested at a windmill and gained 3 movement.');
    } else if(kind==='town'){
      const previous=site.owner;
      if(previous!==side){
        site.owner=side;w.players[side].stats.captures++;
        events.push({type:'capture',pos,previous,side});
        note(w,side,leader(h).name+' claimed '+site.name+(previous===null?'.':' from '+banner(previous,w).name+'.'));
        checkDefeat(w,previous,'conquest',events);
      }
      h.mana=capacity(h);
      events.push({type:'visit',pos,side});
      if(previous===side)note(w,side,'Entered '+site.name+' and replenished mana.');
    }
  }

  function engage(w,h,kind,pos,opponent) {
    const target=siteAt(w,pos),defender=opponent?.side??(kind==='garrison'?target.owner:null);
    // Keep a stable left/right orientation for the original valley. On the
    // larger maps the attacker always occupies the left flank.
    const attack=w.players.length===2?h.side:0;
    const ids=[null,null],sides=[null,null];
    ids[attack]=h.id;sides[attack]=h.side;sides[1-attack]=defender;
    if(opponent)ids[1-attack]=opponent.id;
    const fortified=target?.kind==='town'&&target.owner===defender&&defender!==null;
    w.encounter={kind,side:h.side,pos,from:h.pos,ids,sides,attack,fortified,resolved:false};
    const detail=kind==='monster'?' challenged the '+guardName(target):kind==='duel'?' engaged '+leader(opponent).name:kind==='garrison'?
      ' attacked the garrison of '+target.name:' challenged the shrine guardians';
    note(w,h.side,leader(h).name+detail+'.');
    return {type:'engage',kind,side:h.side,pos};
  }
  function commitTown(w,cmd) {
    const side=w.side,p=w.players[side],t=town(w,side,cmd.pos);
    if(!t)return null;
    const h=visitor(w,side,t.pos),before=visit(w,side,t.pos);
    let cost=E.visitCost(before,cmd.plan,catalogs[faction(t.house,w)]);
    // The stack cap applies to the hero and the garrison separately below.
    if(cost===null) return null;
    const g=garrison(w,side,t.pos);
    const extra=sum(g.foreign,g.visitor?.foreign||zeros());
    const reserve=cmd.garrison===undefined?(h?g.troops:cmd.plan.troops):cmd.garrison;
    const other=cmd.foreignGarrison===undefined?g.foreign:cmd.foreignGarrison;
    if(!E.validExchange(cmd.plan.troops,reserve,extra,other,{visitor:!!h}))return null;
    const stationed=pack(reserve,other);
    const troops=orient(pack(subtract(cmd.plan.troops,reserve),subtract(extra,other)),t.house,side,w);
    if(!validCounts(stationed)||h&&!company(troops))return null;
    const transferred=subtract(stationed,t.garrison).some(Boolean);
    const hires=cmd.hires??[];
    const points=rallyPoints(w,side,t.pos);
    if(!Array.isArray(hires)||hires.length>points.length||new Set(hires).size!==hires.length)return null;
    const choices=offers(w,side,t.pos);
    for(const id of hires){
      const offer=choices.find(c=>c.id===id);
      if(!offer||offer.unavailable)return null;
      cost+=offer.cost;
    }
    if(cost>p.gold)return null;
    const built=cmd.plan.built.some((v,i)=>v!==t.built[i]||cmd.plan.expanded[i]!==t.expanded[i]);
    let recruited=0;
    for(let i=0;i<6;i++){
      const n=cmd.plan.troops[i]-before.plan.troops[i];
      recruited+=n;t.stock[i]-=n;
    }
    if(built)p.stats[cmd.plan.built.some((v,i)=>v&&!t.built[i])?'buildings':'upgrades']++;
    p.stats.units+=recruited;p.stats.commanders+=hires.length;p.stats.spent+=cost;
    t.builtToday ||= built;
    p.gold-=cost;t.garrison=stationed;
    if(h){h.shopDay=w.day;h.shopTown=t.pos;h.troops=troops;}
    t.built=cmd.plan.built.slice();t.expanded=cmd.plan.expanded.slice();
    if(cost)note(w,side,`Spent ${cost} gold at ${t.name}.`);
    if(transferred&&h)note(w,side,leader(h).name+' reorganized the garrison at '+t.name+'.');
    const events=[{type:'town',pos:t.pos,cost,built,hires:recruited,transferred}];
    for(const [i,id] of hires.entries()){
      const saved=p.retreated.find(r=>r.id===id);
      const hero=hire(id,points[i],saved?.troops||retinue(officer(id),t,side,w),side,saved?.court??t.house);
      hero.culture=faction(officer(id).side??hero.court,w);
      if(saved){
        hero.mana=saved.mana;hero.relics=saved.relics;
        p.retreated=p.retreated.filter(r=>r!==saved);
      }else if(!p.enlisted.includes(id))p.enlisted.push(id);
      w.heroes.push(hero);p.selected??=id;
      events.push({type:'hire',id,pos:hero.pos});
      note(w,side,leader(hero).name+' joined the army at '+t.name+'.');
    }
    return events;
  }
  function exchange(w,h,cmd) {
    const other=byId(w,cmd.id),troops=cmd.troops;
    if(!other||other.side!==h.side||!nextTo(h,other,w)||!company(troops))return null;
    const rest=subtract(sum(h.troops,other.troops),troops);
    if(!company(rest))return null;
    h.troops=pack(native(troops),foreign(troops));
    other.troops=pack(native(rest),foreign(rest));
    note(w,h.side,leader(h).name+' exchanged troops with '+leader(other).name+'.');
    return [{type:'exchange',id:cmd.id}];
  }
  function act(w,cmd) {
    if(!free(w)||!cmd||typeof cmd!=='object') return null;
    const side=w.side,h=active(w),p=w.players[side];
    let events=[];
    if(!h&&!['end','town'].includes(cmd.type))return null;
    if(cmd.type==='end') {
      events=nextTurn(w);
    } else if(cmd.type==='select') {
      const selected=byId(w,cmd.id);
      if(!selected||selected.side!==side||selected===h) return null;
      p.selected=selected.id;events.push({type:'select',id:selected.id});
    } else if(cmd.type==='town') {
      events=commitTown(w,cmd);
    } else if(cmd.type==='exchange') {
      events=exchange(w,h,cmd);
    } else if(cmd.type==='rest' && !h.resting) {
      h.resting=true;events.push({type:'rest'});
    } else if(cmd.type==='travel') {
      const path=routes(w).get(cmd.to);
      const target=heroAt(w,cmd.to);
      if(!path?.length || path.length>h.moves || target?.side===side) return null;
      const from=h.pos;
      events.push({type:'travel',side,id:h.id,from,path});
      for(const t of path){
        h.moves--;
        const site=siteAt(w,t);
        if(target && t===target.pos) {
          events.push(engage(w,h,'duel',t,target));
          break;
        }
        if(site?.kind==='town'&&site.owner!==side&&site.garrison.some(Boolean)){
          events.push(engage(w,h,'garrison',t));
          break;
        }
        if(site?.kind==='shrine'||site?.guard){
          events.push(engage(w,h,site.guard?'monster':'shrine',t));
          break;
        }
        h.pos=t;
        if(site) dealWithSite(w,h,site,events);
      }
    } else return null;
    if(!events) return null;
    w.actions++;
    V.update(w,api,events);
    return events;
  }

  function battle(w) {
    const enc=w.encounter;
    if(!enc||enc.resolved) return null;
    const {attack,sides}=enc,foe=1-attack,neutral=enc.kind==='shrine',wild=enc.kind==='monster';
    const heroes=enc.ids.map(id=>byId(w,id));
    const factions=sides.map(side=>side==null?D.rankFaction(faction(enc.side,w),6):faction(side,w));
    const armies=heroes.map(h=>h?.troops.slice()||zeros());
    if(enc.fortified){
      const t=siteAt(w,enc.pos);
      armies[foe]=sum(armies[foe],orient(t.garrison,t.house,sides[foe],w));
    }
    if(neutral) armies[foe]=factions[foe]>=3?D.units[factions[foe]].map((u,i)=>i<3?Math.round(u.count/3):0):factions[foe]===0?[6,4,2,0,0,0]:[8,5,3,0,0,0];
    if(wild){armies[foe]=siteAt(w,enc.pos).guard.slice();factions[foe]=2;}
    const field={frost:'frost',ember:'ember',verdant:'sungate'}[board(w).biome];
    if(!R.validForces(armies,factions))throw new Error('Invalid battlefield deployment');
    const s=R.create({...w.config,world:true,map:neutral?'frost':wild?field:w.config.map,armies,factions,first:attack,seed:w.config.seed+w.actions});
    if(enc.fortified)s.townHouse=siteAt(w,enc.pos).house;
    s.seats=sides.slice();
    s.mana=heroes.map(h=>h?h.mana:0);
    s.capacity=heroes.map(h=>h?capacity(h):D.maxMana);
    s.commanders=enc.ids.slice();
    s.names=heroes.map(h=>h?leader(h).name:neutral?'Wardens':wild?guardName(siteAt(w,enc.pos)):'Town guard');
    if(neutral||wild)s.neutral=foe;
    if(wild)s.monster=guardType(siteAt(w,enc.pos));
    if(enc.kind==='garrison')s.garrison=foe;
    return s;
  }
  const battleSeat=(s,flank)=>s.neutral===flank?null:s.seats?s.seats[flank]:flank;
  function remaining(s,flank) {
    const counts=s.config.armies[flank].map(()=>0);
    for(const u of s.units)if(u.side===flank)counts[u.rank??u.slot]=R.count(u);
    return counts;
  }
  function retreatPlan(w,s){
    const enc=w?.encounter,a=s&&R.active(s);
    if(!a||!enc||enc.resolved||w.winner!==null)return null;
    const flank=a.side,side=enc.sides[flank],h=byId(w,enc.ids[flank]);
    if(!h||h.side!==side||s.commanders?.[flank]!==h.id)return null;
    const counts=remaining(s,flank);
    const survivors=counts.map((n,i)=>Math.min(n,h.troops[i]||0));
    if(!survivors.some(Boolean))return null;
    const reserve=subtract(counts,survivors);
    const troops=survivors.map(n=>Math.round(n*.75));
    return {flank,side,id:h.id,survivors,reserve,troops,mana:s.mana[flank],relics:h.relics,cost:leader(h).cost};
  }
  function battleOrder(w,s,command){
    if(command?.type!=='retreat')return R.act(s,command);
    const plan=retreatPlan(w,s);
    if(!plan)return null;
    const {id,side,flank,troops,relics,mana,reserve}=plan;
    const p=w.players[side],h=byId(w,id);
    p.retreated.push({id,troops:pack(native(troops),foreign(troops)),relics,mana,court:h.court});
    removeHero(w,h);
    w.encounter.ids[flank]=null;
    if(w.encounter.fortified&&flank!==w.encounter.attack){
      const t=siteAt(w,w.encounter.pos);
      t.garrison=orient(reserve,side,t.house,w);
      if(reserve.some(Boolean))w.encounter.kind='garrison';
    }
    note(w,side,leader(h).name+' retreated with '+describeArmy(troops,side,w)+'.');
    w.actions++;
    V.update(w,api);
    return R.withdraw(s,plan);
  }
  function removeHero(w,h){
    const p=w.players[h.side];
    w.heroes=w.heroes.filter(other=>other.id!==h.id);
    if(p.selected===h.id)p.selected=party(w,h.side)[0]?.id??null;
  }
  function settle(w,s) {
    const enc=w.encounter;
    if(!enc||enc.resolved||!s||s.winner===null)return false;
    Match.settle(w,s);
    enc.resolved=true;
    const site=siteAt(w,enc.pos);
    if(enc.kind==='monster'){
      if(s.winner===enc.attack){
        note(w,enc.side,leader(active(w)).name+' defeated the '+guardName(site)+'.');
        delete site.guard;
      }else site.guard=remaining(s,1-enc.attack);
    }
    for(const [flank,id] of enc.ids.entries()){
      const h=byId(w,id),side=enc.sides[flank];
      if(side===null)continue;
      const lost=s.winner===1-flank;
      let counts=lost?zeros():remaining(s,flank);
      if(enc.fortified&&flank!==enc.attack){
        // Split survivors back into the two original forces. If the hero's
        // own ranks were wiped out, designate one surviving guard as escort.
        const reserve=counts.map((n,i)=>Math.max(0,n-(h?.troops[i]||0)));
        if(h&&!lost&&counts.every((n,i)=>n===reserve[i])){
          const i=reserve.findIndex(Boolean);
          if(i>=0)reserve[i]--;
        }
        site.garrison=orient(pack(native(reserve),foreign(reserve)),side,site.house,w);
        counts=subtract(counts,reserve);
      }
      if(!h)continue;
      if(lost){
        removeHero(w,h);
        note(w,side,leader(h).name+' fell in battle.');
      }else{
        h.troops=pack(native(counts),foreign(counts));h.mana=s.mana[flank];
      }
    }
    if(s.winner===enc.attack){
      const h=byId(w,enc.ids[enc.attack]);
      h.pos=enc.pos;
      if(enc.kind==='shrine'){
        site.spent=true;
        h.relics++;earn(w.players[h.side],800);h.mana=capacity(h);
        note(w,h.side,leader(h).name+' won a shrine relic and 800 gold. Maximum mana increased by 4.');
      }else if(site)dealWithSite(w,h,site,[]);
    }
    for(const side of enc.sides)checkDefeat(w,side,s.reason==='concede'?'concede':'conquest');
    V.update(w,api);
    return true;
  }
  function leaveBattle(w) {
    if(!w.encounter?.resolved||w.winner!==null) return false;
    w.encounter=null;
    if(w.players[w.side].defeated)nextTurn(w);
    return true;
  }

  function choose(w){
    if(!free(w))return null;
    const strategy=root.BannerStrategy||(typeof require==='function'?require('./strategy.js'):null);
    // Plan from the same information as the map. The command hall still
    // reports availability for local officers serving elsewhere.
    const side=w.side,sight=vision(w,side);
    const view={config:w.config,day:w.day,side,winner:w.winner,sight,
      players:w.players.map((p,i)=>i===side?p:{defeated:p.defeated}),
      heroes:w.heroes.filter(h=>sight.visible(h.pos)),sites:sight.sites};
    const {cols,rows,players}=board(w);
    const rules={...api,board:()=>({cols,rows,players}),
      offers:(_,seat,pos)=>seat===side?offers(w,side,pos):[]};
    const cmd=strategy.choose(view,rules);
    // A refused order would leave a computer seat stuck on its turn. Rehearse
    // the orders that move troops and pass the turn if the rules object.
    if(['town','exchange'].includes(cmd?.type)&&!act(structuredClone(w),cmd))return {type:'end'};
    return cmd;
  }
  // Simulate fights that involve no human banner with the very same
  // tactical rules. A human defending a town always commands its garrison.
  function resolveGuardians(w,chooseBattle) {
    const enc=w.encounter;
    if(!enc||enc.resolved||enc.sides.some(side=>isHuman(w,side)))return null;
    const commander=leader(active(w)).name;
    const battleState=battle(w);
    while(battleState.winner===null){
      const cmd=chooseBattle(battleState);
      if(!R.act(battleState,cmd))R.act(battleState,{type:'defend'});
    }
    settle(w,battleState);
    const won=battleState.winner===enc.attack;
    const result=battleState.winner===2?' withdrew.':won?
      (enc.kind==='shrine'?' claimed a shrine relic.':' won a battle.'):' fell in battle.';
    leaveBattle(w);
    return {state:w.encounter?battleState:null,event:{type:'guardians',text:commander+result}};
  }
  // The first release stored one town inside each player. Migrate those
  // treasuries and buildings only once and keep ongoing battles in place.
  function upgrade(w){
    if(w?.version!==2||!w.config||!Array.isArray(w.players)||!Array.isArray(w.sites))return;
    for(const p of w.players)if(p&&!p.stats){p.stats=Match.counters();w.partialStats=true;}
    if(w.config.realm===undefined&&w.players.length===2){
      w.config.realm='vale';
      w.config.humans=w.config.mode==='solo'?[w.config.human]:[0,1];
      if(w.encounter){
        const e=w.encounter;
        e.sides=[0,1];e.attack=e.side;e.fortified=false;
        if(e.kind==='shrine')e.sides[1-e.side]=null;
      }
    }
    if(w.config.dayLimit===undefined)w.config.dayLimit=legacyLimit(w.players.length);
    if(w.domains===1){
      if(w.players.some(p=>!p.explored||!p.landmarks))V.update(w,api);
      return;
    }
    const map=board(w);
    for(const [i,base] of map.sites.entries()){
      if(i===w.sites.length&&base.kind==='town'&&base.homeSide===null)w.sites.push(newSite(base,map.players));
    }
    let number=0;
    for(const t of w.sites){
      if(t.kind!=='town')continue;
      const p=w.players[t.homeSide];
      equipTown(t,t.homeSide===null?number++:0,p,w);
      if(t.spent){t.spent=false;t.owner=null;t.garrison=zeros();}
      const present=heroAt(w,t.pos);
      if(present&&t.owner!==present.side){t.owner=present.side;delete t.guard;t.garrison=zeros();}
    }
    for(const [side,p] of w.players.entries()){
      p.retreated??=[];
      p.defeated=!active(w,side)&&towns(w,side).length===0;
      for(const k of ['built','expanded','stock','builtToday','garrison'])delete p[k];
      for(const h of [...party(w,side),...p.retreated])h.court??=side;
    }
    if(!w.wilds&&w.actions===0)placeGuards(w);
    w.domains=1;
    V.update(w,api);
  }
  function validSave(w) {
    try{
      upgrade(w);
      if(!w || w.version!==2 || w.domains!==1 || !w.config?.world || !['solo','hotseat'].includes(w.config.mode) ||
         !Object.hasOwn(D.maps,w.config.map)||!maps.some(m=>m.id===w.config.realm))return false;
      const map=board(w),all=seats(map.players),valid=i=>all.includes(i);
      const fs=w.config.factions;
      if(fs!==undefined&&(!Array.isArray(fs)||fs.length!==map.players||!all.every(i=>D.playable.includes(fs[i]))))return false;
      if(!Array.isArray(w.players)||w.players.length!==map.players||!Array.isArray(w.heroes)||
         !Array.isArray(w.sites)||w.sites.length!==map.sites.length||!Array.isArray(w.history)||
         !valid(w.side)||!valid(w.config.first)||!valid(w.config.human)||!Array.isArray(w.config.humans)||
         !w.config.humans.every(valid)||!isHuman(w,w.config.human)||!Number.isInteger(w.actions)||w.actions<0||
         !dayLimits.includes(w.config.dayLimit)||!Number.isInteger(w.day)||w.day<1||w.day>limit(w)||![null,...all,map.players].includes(w.winner))return false;
      const ids=new Set(),positions=new Set();
      function validOfficer(h,side){
        if(!valid(side)||!Number.isInteger(h?.id)||!officer(h.id)||ids.has(h.id)||
          !w.players[side].enlisted.includes(h.id)||!Number.isInteger(h.court)||!banner(h.court,w)||h.culture!==undefined&&h.culture!==faction(officer(h.id).side??h.court,w)||
          !company(h.troops)||!Number.isInteger(h.mana)||!Number.isInteger(h.relics)||
          h.relics<0||h.mana<0||h.mana>capacity(h))return false;
        ids.add(h.id);return true;
      }
      for(const h of w.heroes){
        if(!validOfficer(h,h.side)||!map.passable.has(h.pos)||positions.has(h.pos)||
           !Number.isInteger(h.moves)||h.moves<0)return false;
        positions.add(h.pos);
      }
      for(const side of all){
        const p=w.players[side],h=active(w,side);
        if(!Array.isArray(p?.enlisted)||!Array.isArray(p.retreated)||!Number.isInteger(p.gold)||p.gold<0)return false;
        if(!Object.keys(Match.counters()).every(k=>Number.isSafeInteger(p.stats[k])&&p.stats[k]>=0)||p.stats.days<1)return false;
        for(const r of p.retreated)if(!validOfficer(r,side))return false;
        const eliminated=!h&&!towns(w,side).length;
        if(p.defeated!==eliminated||eliminated&&p.retreated.length)return false;
        if(h?h.side!==side||p.selected!==h.id:p.selected!==null)return false;
      }
      if(!living(w).length||w.players[w.side].defeated&&w.winner===null&&!w.encounter?.resolved)return false;
      const enc=w.encounter;
      if(enc && (!['duel','shrine','garrison','monster'].includes(enc.kind)||!Array.isArray(enc.ids)||!Array.isArray(enc.sides)||
         enc.ids.length!==2||enc.sides.length!==2||enc.side!==w.side||!map.passable.has(enc.pos)||
         ![0,1].includes(enc.attack)||enc.sides[enc.attack]!==enc.side))return false;
      let freeTown=0;
      return w.sites.every((v,i)=>{
        const base=map.sites[i];
        if(!v||v.pos!==base.pos||v.kind!==base.kind||v.homeSide!==base.homeSide||
           !(v.owner===null||valid(v.owner)&&!w.players[v.owner].defeated)||
           !Array.isArray(v.visited)||v.visited.length!==map.players)return false;
        if(v.guard!==undefined&&(v.spent||v.owner!==null||!['mine','chest','town'].includes(v.kind)||
           !R.validArmies([v.guard,v.guard])))return false;
        if(v.kind!=='town')return true;
        const heritage=heritageOf(base,freeTown,w);
        const officer=base.homeSide===null?24+freeTown++*2:officerId(heritage,1);
        if(v.spent||v.name!==(base.name||banner(heritage,w).name)||v.house!==heritage||
          v.officers?.length!==2||v.officers[0]!==officer||v.officers[1]!==(
            base.homeSide===null?officer+1:officerId(heritage,2))||
          !validCounts(v.garrison)||types(v.garrison)>E.GARRISON_SLOTS)return false;
        const plan={built:v.built,expanded:v.expanded,troops:native(v.garrison)};
        const entry={plan,day:w.day,gold:0,builtToday:v.builtToday,stock:v.stock};
        return E.visitCost(entry,plan,catalogs[faction(heritage,w)])===0;
      });
    }catch{return false;}
  }
  const api={vision,COLS,ROWS,MOVES,BASE_GOLD,MINE_GOLD,tile,col,row,mirror,homes,tiles,passable,blocked,
    board,maps,mapFor,configure,limit,dayLimits,living,isHuman,battleSeat,concede,upgrade,home,town,towns,rallyPoints,distance,banner,banners,faction,garrison,visitor,unit,ranks,
    guardType,guardName,retreatPlan,battleOrder,
    neighbors,catalogs,create,siteAt,heroAt,income,week,free,visit,routes,orderTo,act,battle,settle,
    leaveBattle,choose,resolveGuardians,commander,commanders,active,byId,party,leader,capacity,offers,nextTo,turnLimit,validSave};
  root.BannerWorld=api;
  if(typeof module!=='undefined' && module.exports) module.exports=api;
})(globalThis);
