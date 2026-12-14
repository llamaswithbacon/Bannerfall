/* One self-contained adventure skirmish. Commands are identical in solo,
 * hotseat and online play. Only these rules can change a town or hero. */
(function(root) {
  'use strict';
  const D=root.BannerData||require('./data.js');
  const R=root.BannerRules||require('./engine.js');
  if(!root.BannerTown && typeof require==='function') require('./town.js');
  const E=root.BannerTown.economy;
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
  const landmarks=[
    ['town',3,8],['mine',8,4],['shrine',9,8],['mill',7,12],
    ['chest',5,4],['chest',3,10],['chest',10,11]
  ].flatMap(([kind,x,y])=>[0,1].map(side=>({
    kind,pos:tile(side?COLS-1-x:x,y),homeSide:side,owner:kind==='town'?side:null,
    spent:false,visited:[0,0]
  })));
  const siteAt=(w,t)=>w.sites.find(v=>v.pos===t&&!v.spent);

  // Identifiers are stable for saves and network messages. Each successive
  // pair is a new specialization for Dawnspire and the Hollow Court.
  const commanders = [
    ['Lady Elara','elara','High Marshal'],['Lord Vael','vael','Dread Sovereign'],
    ['Sir Garran','garran','Pathfinder'],['Lady Vesper','vesper','Pathfinder'],
    ['Nerys','nerys','Spellweaver'],['Malrec','malrec','Spellweaver']
  ].map(([name,key,title],id)=>{
    const kind=Math.floor(id/2), side=id%2;
    const troops=kind===1 ? (side?[6,0,2,0,0,0]:[5,0,2,0,0,0]) :
      (side?[0,5,0,0,2,0]:[0,4,0,0,2,0]);
    return {
      id,side,name,key,title,portrait:`assets/portraits/${key}.webp`,troops,
      speed:MOVES+(kind===1?2:0),mana:D.maxMana+(kind===2?5:0),
      cost:kind===1?1100:1300,
      retinue:troops.map((n,i)=>n?`${n} ${D.units[side][i].name}`:'').filter(Boolean).join(' · '),
      description:kind===1?'Travels two extra steps each day.':kind===2?'Starts with a larger pool of 20 mana.':'Leads the starting army.'
    };
  });
  const leader=h=>commanders[h.id];
  const party=(w,side=w.side)=>w.heroes.filter(h=>h.side===side);
  const byId=(w,id)=>w.heroes.find(h=>h.id===id);
  const active=(w,side=w.side)=>byId(w,w.players[side].selected)||party(w,side)[0];
  const capacity=h=>leader(h).mana+h.relics*4;
  const heroAt=(w,t)=>w.heroes.find(h=>h.pos===t);
  const income=(w,side)=>BASE_GOLD+w.sites.filter(v=>v.kind==='mine'&&v.owner===side).length*MINE_GOLD;
  const onSiege=(w,side)=>party(w,side).some(h=>h.pos===homes[1-side]);
  const free=w=>!!w&&w.winner===null&&!w.encounter;
  const nextTo=(a,b)=>neighbors[a.pos]?.includes(b.pos);
  const turnLimit=42;
  function note(w,side,text) {
    w.history.push({day:w.day,side,text});
    if(w.history.length>100) w.history.shift();
  }
  function hire(id,pos,troops) {
    const info=commanders[id];
    return {id,side:info.side,pos,troops:troops||info.troops.slice(),moves:info.speed,
      mana:info.mana,relics:0,shopDay:0,resting:false};
  }
  function create(cfg={}) {
    const config=R.create(cfg).config;
    delete config.armies;delete config.town;
    config.world=true;
    const heroes=[],players=[];
    for(const side of [0,1]){
      const plan=E.newState();
      const stock=D.units[side].map(d=>d.count);
      for(let i=0;i<3;i++){
        plan.built[i]=true;
        plan.troops[i]=Math.ceil(stock[i]/2);
        stock[i]-=plan.troops[i];
      }
      players.push({selected:side,gold:2400,stock,built:plan.built,expanded:plan.expanded,builtToday:false,
        enlisted:[side]});
      heroes.push(hire(side,tile(side?18:6,8),plan.troops));
    }
    return {version:2,config,day:1,side:config.first,actions:0,heroes,players,
      sites:landmarks.map(v=>({...v,visited:[0,0]})),encounter:null,winner:null,reason:'',history:[]};
  }
  function visit(w,side=w.side) {
    const h=active(w,side),p=w.players[side];
    const plan={built:p.built.slice(),expanded:p.expanded.slice(),troops:h.troops.slice()};
    return {plan,day:w.day,stock:p.stock.slice(),gold:p.gold,builtToday:p.builtToday};
  }
  function rallyPoints(w,side) {
    const home=homes[side];
    // Leave the gate clear and put two new riders on opposite flanks.
    const priority=t=>Math.abs(col(t)-col(home))*4+row(t)+(side?-1:1)*(col(t)-col(home))*.3;
    return neighbors[home].filter(t=>!heroAt(w,t)&&!siteAt(w,t)).sort((a,b)=>priority(b)-priority(a));
  }
  function offers(w,side=w.side) {
    return commanders.filter(c=>c.side===side && c.id>1).map(c=>({
      id:c.id,name:c.name,title:c.title,portrait:c.portrait,description:c.description,retinue:c.retinue,cost:c.cost,
      unavailable:byId(w,c.id)?'Already in the field':w.players[side].enlisted.includes(c.id)?'Fallen in battle':
        !rallyPoints(w,side).length?'Clear the town entrance':''
    }));
  }
  function routes(w,h=active(w)) {
    const stops=new Set([...w.heroes.map(u=>u.pos),...homes,...w.sites.filter(v=>v.kind==='shrine'&&!v.spent).map(v=>v.pos)]);
    const queue=[h.pos], paths=new Map([[h.pos,[]]]);
    for(let i=0;i<queue.length;i++){
      const t=queue[i];
      if(t!==h.pos&&stops.has(t)) continue;
      for(const n of neighbors[t]){
        if(paths.has(n)) continue;
        const path=paths.get(t).concat(n);
        paths.set(n,path);queue.push(n);
      }
    }
    return paths;
  }
  function orderTo(w,destination,paths=routes(w)) {
    const h=active(w), path=paths.get(destination);
    if(!path?.length||h.moves===0) return null;
    return {type:'travel',to:path[Math.min(h.moves,path.length)-1]};
  }

  function nextTurn(w) {
    w.side=1-w.side;
    const events=[];
    if(w.side===w.config.first) {
      w.day++;
      const growth=(w.day-1)%7===0;
      for(const [side,p] of w.players.entries()) {
        p.gold+=income(w,side);
        p.builtToday=false;
        if(growth) p.stock=p.stock.map((n,i)=>n+E.weeklyGrowth(catalogs[side],i,p.expanded[i]));
      }
      for(const h of w.heroes) h.mana=Math.min(capacity(h),h.mana+2);
      events.push({type:'dawn',growth});
    }
    for(const h of party(w)) {h.moves=leader(h).speed;h.resting=false;}
    if(onSiege(w,w.side)) {
      w.winner=w.side;w.reason='siege';
      note(w,w.side,D.factions[w.side].name+' secured the enemy town.');
      events.push({type:'victory',side:w.side});
    } else if(w.day>turnLimit) {
      w.winner=2;w.reason='draw';events.push({type:'victory',side:2});
    } else events.push({type:'turn',side:w.side});
    return events;
  }
  function dealWithSite(w,h,site,events) {
    const {kind,pos}=site;
    const side=h.side;
    if(kind==='chest'){
      site.spent=true;w.players[side].gold+=550;
      events.push({type:'treasure',pos,amount:550});
      note(w,side,'Found a chest with 550 gold.');
    } else if(kind==='mine' && site.owner!==side){
      site.owner=side;
      events.push({type:'mine',pos,amount:MINE_GOLD});
      note(w,side,'Claimed a mine worth '+MINE_GOLD+' gold per day.');
    } else if(kind==='mill' && site.visited[side]!==week(w)){
      site.visited[side]=week(w);
      h.moves+=3;
      events.push({type:'mill',pos});
      note(w,side,'Rested at a windmill and gained 3 movement.');
    } else if(kind==='town'){
      if(site.owner===side) {
        h.mana=capacity(h);
        events.push({type:'visit',pos,side});
        note(w,side,'Entered '+D.factions[side].name+' and replenished mana.');
      } else {
        events.push({type:'siege',pos});
        note(w,side,'Occupied '+D.factions[1-side].name+'. Hold it until the next turn to win.');
      }
    }
  }

  function engage(w,h,kind,pos,opponent) {
    const ids=[null,null];
    ids[h.side]=h.id;
    if(opponent) ids[opponent.side]=opponent.id;
    w.encounter={kind,side:h.side,pos,from:h.pos,ids,resolved:false};
    note(w,h.side,leader(h).name+(kind==='duel'?' engaged '+leader(opponent).name+'.':' challenged the shrine guardians.'));
    return {type:'engage',kind,side:h.side,pos};
  }
  function commitTown(w,h,cmd) {
    const side=h.side,p=w.players[side];
    if(h.pos!==homes[side]) return null;
    const before=visit(w);
    let cost=E.visitCost(before,cmd.plan,catalogs[side]);
    if(cost===null || cmd.plan.troops.some(n=>n>999)) return null;
    const hires=cmd.hires??[];
    const points=rallyPoints(w,side);
    if(!Array.isArray(hires)||hires.length>2||hires.length>points.length||new Set(hires).size!==hires.length) return null;
    for(const id of hires){
      const offer=offers(w).find(c=>c.id===id);
      if(!offer||offer.unavailable) return null;
      cost+=offer.cost;
    }
    if(cost>p.gold) return null;
    const built=cmd.plan.built.some((v,i)=>v!==p.built[i]||cmd.plan.expanded[i]!==p.expanded[i]);
    let recruited=0;
    for(let i=0;i<6;i++){
      const n=cmd.plan.troops[i]-h.troops[i];
      recruited+=n;p.stock[i]-=n;
    }
    p.builtToday ||= built;
    p.gold-=cost;h.shopDay=w.day;
    p.built=cmd.plan.built.slice();p.expanded=cmd.plan.expanded.slice();h.troops=cmd.plan.troops.slice();
    if(cost) note(w,side,`${leader(h).name} spent ${cost} gold in ${D.factions[side].name}.`);
    const events=[{type:'town',cost,built,hires:recruited}];
    for(const [i,id] of hires.entries()){
      const hero=hire(id,points[i]);
      w.heroes.push(hero);p.enlisted.push(id);
      events.push({type:'hire',id,pos:hero.pos});
      note(w,side,leader(hero).name+' joined the army.');
    }
    return events;
  }
  function exchange(w,h,cmd) {
    const other=byId(w,cmd.id),troops=cmd.troops;
    if(!other||other.side!==h.side||!nextTo(h,other)||!Array.isArray(troops)||troops.length!==6) return null;
    const rest=h.troops.map((n,i)=>n+other.troops[i]-troops[i]);
    if(!R.validArmies([troops,rest])) return null;
    h.troops=troops.slice();other.troops=rest;
    note(w,h.side,leader(h).name+' exchanged troops with '+leader(other).name+'.');
    return [{type:'exchange',id:cmd.id}];
  }
  function act(w,cmd) {
    if(!free(w)||!cmd||typeof cmd!=='object') return null;
    const side=w.side,h=active(w),p=w.players[side];
    let events=[];
    if(cmd.type==='end') {
      events=nextTurn(w);
    } else if(cmd.type==='select') {
      const selected=byId(w,cmd.id);
      if(!selected||selected.side!==side||selected===h) return null;
      p.selected=selected.id;events.push({type:'select',id:selected.id});
    } else if(cmd.type==='town') {
      events=commitTown(w,h,cmd);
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
        if(site?.kind==='shrine'){
          events.push(engage(w,h,'shrine',t));
          break;
        }
        h.pos=t;
        if(site) dealWithSite(w,h,site,events);
      }
    } else return null;
    if(!events) return null;
    w.actions++;
    return events;
  }

  function battle(w) {
    const enc=w.encounter;
    if(!enc||enc.resolved) return null;
    const neutral=enc.kind==='shrine', foe=1-enc.side;
    const heroes=enc.ids.map(id=>byId(w,id));
    const armies=heroes.map(h=>h?.troops.slice());
    if(neutral) armies[foe]=foe===0?[6,4,2,0,0,0]:[8,5,3,0,0,0];
    const s=R.create({...w.config,map:neutral?'frost':w.config.map,armies,first:enc.side,seed:w.config.seed+w.actions});
    s.mana=heroes.map(h=>h?h.mana:0);
    s.capacity=heroes.map(h=>h?capacity(h):D.maxMana);
    s.commanders=heroes.map(h=>h?leader(h).id:null);
    s.names=heroes.map(h=>h?leader(h).name:'Wardens');
    if(neutral) s.neutral=foe;
    return s;
  }
  function settle(w,s) {
    const enc=w.encounter;
    if(!enc||enc.resolved||!s||s.winner===null) return false;
    enc.resolved=true;
    const fallen=[];
    for(const id of enc.ids) {
      const h=byId(w,id);
      if(!h) continue;
      h.troops=h.troops.map((_,i)=>R.count(s.units[6*h.side+i]));
      h.mana=s.mana[h.side];
      if(s.winner===1-h.side) fallen.push(h);
    }
    for(const h of fallen) {
      w.heroes=w.heroes.filter(other=>other.id!==h.id);
      const p=w.players[h.side];
      if(p.selected===h.id) p.selected=party(w,h.side)[0]?.id??null;
      note(w,h.side,leader(h).name+' fell in battle.');
      if(!party(w,h.side).length){
        w.winner=1-h.side;
        w.reason=s.reason==='concede'?'concede':enc.kind==='duel'?'duel':'guardians';
      }
    }
    if(s.winner===enc.side){
      const h=byId(w,enc.ids[enc.side]);
      h.pos=enc.pos;
      if(enc.kind==='shrine'){
        siteAt(w,enc.pos).spent=true;
        h.relics++;w.players[h.side].gold+=800;h.mana=capacity(h);
        note(w,h.side,'Won a shrine relic and 800 gold. Maximum mana increased by 4.');
      } else {
        const site=siteAt(w,enc.pos);
        if(site) dealWithSite(w,h,site,[]);
      }
    }
    return true;
  }
  function leaveBattle(w) {
    if(!w.encounter?.resolved||w.winner!==null) return false;
    w.encounter=null;
    return true;
  }

  function shop(w) {
    const side=w.side,p=w.players[side],cat=catalogs[side];
    const next=visit(w).plan;
    const priority=w.config.difficulty==='easy'?[3,0,2,1,4,5]:
      w.config.difficulty==='hard'?[4,1,2,5,3,0]:[3,1,2,0,4,5];
    let gold=p.gold;
    const hires=[];
    if(w.config.difficulty!=='easy' && rallyPoints(w,side).length){
      const recruit=offers(w).find(c=>!c.unavailable && c.cost+750<=gold);
      if(recruit) {hires.push(recruit.id);gold-=recruit.cost;}
    }
    if(!p.builtToday){
      const i=priority.find(k=>!next.built[k] && cat[k].build+cat[k].price<=gold);
      if(i!==undefined){next.built[i]=true;gold-=cat[i].build;}
      else if(next.built.every(Boolean)){
        const j=priority.find(k=>!next.expanded[k]&&cat[k].expand<=gold);
        if(j!==undefined){next.expanded[j]=true;gold-=cat[j].expand;}
      }
    }
    for(const i of priority){
      if(!next.built[i]) continue;
      const n=Math.min(p.stock[i],Math.floor(gold/cat[i].price));
      next.troops[i]+=n;gold-=n*cat[i].price;
    }
    return {type:'town',plan:next,hires};
  }
  const strength=h=>h.troops.reduce((v,n,i)=>v+n*E.unitMight(catalogs[h.side][i]),0);
  function choose(w) {
    if(!free(w)) return null;
    const side=w.side, h=active(w), p=w.players[side], home=homes[side];
    const atShop=h.pos===home && h.shopDay!==w.day;
    if(atShop) return shop(w);
    const more=party(w).find(v=>v!==h && !v.resting && (v.moves>0 || (v.pos===home&&v.shopDay!==w.day)));
    const done=()=>more?{type:'rest'}:{type:'end'};
    if(h.resting||!h.moves||h.pos===homes[1-side]) return more?{type:'select',id:more.id}:{type:'end'};
    const paths=routes(w,h);
    const dist=t=>paths.get(t)?.length??Infinity;
    const go=t=>orderTo(w,t,paths)||done();
    const foes=party(w,1-side).sort((a,b)=>dist(a.pos)-dist(b.pos));
    const enemy=foes[0];
    if(onSiege(w,1-side)&&dist(home)<Infinity) return go(home);
    const scout=h.id>=2 && party(w).length>1;
    const winning=enemy && strength(h)>=strength(enemy)*.9;
    if(enemy && dist(enemy.pos)<=h.moves && (winning || !scout)) return go(enemy.pos);
    if(!scout && w.day===1 && h.shopDay!==w.day && !heroAt(w,home)) return go(home);
    if(dist(homes[1-side])<=h.moves && w.day>2) return go(homes[1-side]);
    const near=w.sites.filter(v=>!v.spent && (!scout?v.homeSide===side:true) && dist(v.pos)<=h.moves &&
      (v.kind==='chest'||v.kind==='mine'&&v.owner!==side||v.kind==='mill'&&v.visited[side]!==week(w)) && !heroAt(w,v.pos));
    const value=v=>({mine:9,chest:6,mill:5}[v.kind])-dist(v.pos);
    near.sort((a,b)=>value(b)-value(a));
    if((scout||w.day<=2)&&near.length) return go(near[0].pos);
    if(!scout && w.day<=3 && w.day>1 && h.shopDay!==w.day && p.gold>=550 && dist(home)<=h.moves && !heroAt(w,home)) return go(home);
    if(!scout && w.day===1) return done();
    const castle=homes[1-side];
    if((scout||w.day>=5) && dist(castle)<Infinity && !heroAt(w,castle)) return go(castle);
    if(enemy && dist(enemy.pos)<Infinity) return go(enemy.pos);
    return done();
  }
  function validSave(w) {
    if(!w || w.version!==2 || !w.config?.world || !['solo','hotseat'].includes(w.config.mode) ||
       !Object.hasOwn(D.maps,w.config.map)|| ![0,1].includes(w.side) || ![0,1].includes(w.config.first) ||
       !Number.isInteger(w.day)||w.day<1||w.day>turnLimit+1 || ![null,0,1,2].includes(w.winner))return false;
    if(!Array.isArray(w.players)||w.players.length!==2||!Array.isArray(w.heroes)||
       !Array.isArray(w.sites)||w.sites.length!==landmarks.length||!Array.isArray(w.history))return false;
    const ids=new Set(),positions=new Set();
    for(const h of w.heroes){
      const info=commanders[h?.id];
      if(!info||h.side!==info.side||!Number.isInteger(h.id)||ids.has(h.id)||!passable.has(h.pos)||positions.has(h.pos)||
         !R.validArmies([h.troops,h.troops])||!Number.isInteger(h.moves)||h.moves<0||!Number.isInteger(h.mana)||
         !Number.isInteger(h.relics)||h.relics<0||h.mana<0||h.mana>capacity(h)) return false;
      ids.add(h.id);positions.add(h.pos);
    }
    for(const side of [0,1]){
      const p=w.players[side],h=active(w,side);
      if(!Array.isArray(p?.enlisted)||party(w,side).some(u=>!p.enlisted.includes(u.id)))return false;
      if(!h){if(w.winner!==1-side) return false;continue;}
      if(h.side!==side || p.selected!==h.id)return false;
      const entry=visit(w,side);
      if(E.visitCost(entry,entry.plan,catalogs[side])!==0)return false;
    }
    if(w.encounter && (!['duel','shrine'].includes(w.encounter.kind)||!Array.isArray(w.encounter.ids)||
       w.encounter.ids.length!==2||w.encounter.side!==w.side||!passable.has(w.encounter.pos)))return false;
    return w.sites.every((v,i)=>v && v.pos===landmarks[i].pos && v.kind===landmarks[i].kind &&
      [null,0,1].includes(v.owner)&&Array.isArray(v.visited)&&v.visited.length===2);
  }
  const api={COLS,ROWS,MOVES,BASE_GOLD,MINE_GOLD,tile,col,row,mirror,homes,tiles,passable,blocked,
    neighbors,catalogs,create,siteAt,heroAt,income,onSiege,week,free,visit,routes,orderTo,act,battle,settle,
    leaveBattle,choose,commanders,active,byId,party,leader,capacity,offers,nextTo,turnLimit,validSave};
  root.BannerWorld=api;
  if(typeof module!=='undefined' && module.exports) module.exports=api;
})(globalThis);
