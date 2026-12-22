(function(root){
  'use strict';
  const W=root.BannerWorld,D=root.BannerData,A=root.BannerArt;
  const $=id=>document.getElementById(id);
  const plane=$('map-plane'), trail=$('trail'), region=$('world-view');
  const camera=root.BannerAtlas;
  const center=camera.center;
  const esc=v=>A.escape?A.escape(v):String(v);
  let board,sight;
  const visible=t=>!sight||sight.visible(t);
  const seenHero=t=>visible(t)?W.heroAt(w,t):null;
  const seenSite=t=>visible(t)?W.siteAt(w,t):sight.sites.find(s=>s.pos===t&&!s.spent);
  function paintFog(){
    if(!sight)return;
    const canvas=$('fog');
    // Duplicate the edge tiles so the blur never reveals a rim of hidden terrain.
    const {cols,rows}=board;
    canvas.width=(cols+2)*6;canvas.height=(rows+2)*6;
    canvas.style.cssText=`left:${-100/cols}%;top:${-100/rows}%;width:${100+200/cols}%;height:${100+200/rows}%`;
    sight.paint(canvas.getContext('2d'),cols*6,rows*6,1);
  }
  const col=t=>t%board.cols,row=t=>Math.floor(t/board.cols);
  const x=t=>(col(t)+.5)*100/board.cols, y=t=>(row(t)+.5)*100/board.rows;
  const position=t=>`left:${x(t)}%;top:${y(t)}%;`;
  const media=matchMedia('(prefers-reduced-motion: reduce)');
  const title={mill:'Windmill',mine:'Gold mine',chest:'Treasure chest',shrine:'Guarded shrine'};
  const px=t=>(col(t)+.5)*100, py=t=>(row(t)+.5)*100;
  const asset=(hero,i=0)=>{
    const key=W.leader(hero).key;
    if(key==='aveline'||key==='morcant')return 'assets/sprites/'+(key==='aveline'?'hart':'mireknight')+'.webp';
    return 'assets/world/'+key+i+'.webp';
  };
  const sum=list=>(list||[]).reduce((a,n)=>a+(n||0),0);
  const gold=n=>Number(n).toLocaleString('en-US');

  // Castle art follows the house that built a town, never its current owner.
  // A missing painting quietly falls back to the shared dawn or dusk keep.
  const missing=new Set();
  const heritage=site=>site.house??site.owner??site.homeSide??0;
  const fallbackArt=house=>`assets/world/${['dawn','dusk',null,'heart','mire'][W.faction(house,w)]}.webp`;
  const castleArt=house=>{
    if(house>=8||W.faction(house,w)!==house%2)return fallbackArt(house);
    const src=`assets/castles/house-${house}.webp`;
    return missing.has(src)?fallbackArt(house):src;
  };
  function paint(img,house){
    if(!img)return;
    img.dataset.fallback=fallbackArt(house);
    const src=castleArt(house);
    if(img.getAttribute('src')!==src)img.src=src;
  }
  function recover(img){
    const fallback=img?.dataset?.fallback,src=img?.getAttribute?.('src');
    if(!fallback||!src||src===fallback)return;
    missing.add(src);img.src=fallback;
  }

  let w,h,paths,can,handlers,viewer=0,marked=null,selected=null,focused=null,anchorPos=null,baseHint='';
  const isTown=site=>site?.kind==='town';
  const townsOf=side=>side==null||!w?[]:W.towns?W.towns(w,side):
    w.sites.filter(s=>isTown(s)&&!s.spent&&s.owner===side);
  const seatOf=side=>(W.town?W.town(w,side):null)||townsOf(side)[0];
  const townName=site=>site.name||W.banner(heritage(site),w).name;
  const actor=()=>h?h.side:w.side;
  const ranks=troops=>W.ranks?W.ranks(troops):[0,1,2,3,4,5];
  const unitOf=(side,i)=>{
    if(W.unit)return W.unit(side,i,w);
    const faction=(W.faction(side,w)+(i>=6?1:0))%2;
    return {side:faction,faction,slot:i%6};
  };
  // Neutral packs and stationed troops both have to be beaten before a
  // town changes hands. An empty rival town is taken simply by arriving.
  const guarded=site=>!!site&&(sum(site.guard)>0||isTown(site)&&site.owner!==actor()&&sum(site.garrison)>0);
  function anchor(side){
    if(side==null||!w)return null;
    return W.active(w,side)?.pos??seatOf(side)?.pos??(W.home?W.home(w,side):undefined)??null;
  }
  function guardText(site){
    return (site.guard||[]).map((n,i)=>n&&D.monsters[i]?n+' '+D.monsters[i].name:'').filter(Boolean).join(' and ');
  }
  function garrisonText(site){
    const side=heritage(site);
    const parts=(site.garrison||[]).map((n,i)=>{
      if(!n)return '';
      const u=unitOf(side,i),unit=D.units[u.faction]?.[u.slot];
      return unit?n+' '+unit.name:'';
    }).filter(Boolean);
    return parts.slice(0,3).join(', ')+(parts.length>3?' and more':'');
  }
  function townTip(site,side){
    const house=heritage(site),stationed=sum(site.garrison),pack=sum(site.guard);
    const parts=[townName(site)];
    parts.push(site.owner==null?'Independent town':site.owner===side?'Your town':'Held by '+W.banner(site.owner,w).name);
    if(house!==site.owner)parts.push('Founded by '+W.banner(house,w).name);
    parts.push(stationed?`Garrison of ${stationed} · ${garrisonText(site)}`:'No garrison');
    if(pack)parts.push('Guarded by '+guardText(site));
    if(site.owner!==side)parts.push(stationed||pack?'Win the battle to claim it':'Ride in to claim it unopposed');
    return parts.join(' · ');
  }

  function hint(text){$('journey-hint').textContent=text;}
  function reset(){
    marked=null;selected=null;
    trail.replaceChildren(); $('tip').hidden=true;
    if(w) hint(baseHint);
  }
  function distanceText(n){return n+' '+(n===1?'step':'steps');}
  function describeTown(site){
    const name=townName(site),side=actor(),stationed=sum(site.garrison);
    if(site.owner===side)return 'Visit '+name;
    if(sum(site.guard))return `Storm ${name} · ${guardText(site)} guard the gates`;
    const court=site.owner==null?'':' of '+W.banner(site.owner,w).name;
    if(stationed)return `Besiege ${name}${court} · ${stationed} defenders`;
    return `Claim ${name}${court} · Unopposed`;
  }
  function describe(t) {
    if(!visible(t))return sight.explored(t)?'Scout again · Last known ground':'Explore the unknown';
    const site=seenSite(t),other=seenHero(t);
    if(other){
      if(other===h) return isTown(site)&&site.owner===h.side?'Visit '+townName(site):'View commander';
      if(other.side===h.side) return (W.nextTo(h,other,w)?'Trade with ':'Select ')+W.leader(other).name;
      return 'Engage '+W.leader(other).name;
    }
    if(isTown(site))return describeTown(site);
    if(site?.guard&&sum(site.guard))return W.guardName(site)+' guard '+(site.kind==='mine'?'the mine':'550 gold');
    switch(site?.kind) {
      case 'shrine':return 'Guarded shrine · 800 gold and +4 maximum mana';
      case 'chest':return 'Treasure · 550 gold';
      case 'mine':return site.owner===h.side?'Your mine · +250 gold per day':'Claim mine · +250 gold per day';
      case 'mill':return site.visited[h.side]===W.week(w)?'Windmill · Restocks next week':'Windmill · +3 movement';
      default:return (board.terrain?board.terrain[t]==='bridge':col(t)===12)?'Cross the bridge':'Ride here';
    }
  }
  function point(t,touch=false) {
    if(!can||handlers.busy()||!W.free(w)) return;
    if(t===marked&&!touch) return;
    reset();marked=t;
    const site=seenSite(t),hero=seenHero(t),ownTown=isTown(site)&&site.owner===actor();
    if(!h){
      hint(ownTown?'Open '+townName(site):hero?'View '+W.leader(hero).name:
        w.players[w.side].retreated?.length?'Rehire a commander in town to ride out':'Hire a commander in town to ride out');
      return;
    }
    if(hero&&hero.side===h.side){hint(describe(t));return;}
    if(ownTown&&!hero){hint('Open '+townName(site)+(h.pos!==t?' · Use Ride home to travel there':''));return;}
    const path=paths.get(t);
    if(!path){hint(!visible(t)?'No route found':board.passable.has(t)?'The route is blocked':'Impassable terrain');return;}
    if(!h.moves){hint('No movement left · Choose another commander or end your turn');return;}
    const cost=path.length;
    const line=[h.pos,...path];
    const index=Math.min(h.moves,cost);
    const arrival=path[index-1], danger=hero || site?.kind==='shrine'||guarded(site);
    const points=arr=>arr.map(p=>px(p)+','+py(p)).join(' ');
    trail.innerHTML=`<polyline points="${points(line.slice(0,index+1))}"/>
      ${cost>index?`<polyline class="later" points="${points(line.slice(index))}"/>`:''}
      ${path.map((p,i)=>`<circle cx="${px(p)}" cy="${py(p)}" r="9" ${i>=index?'class="later"':''}/>`).join('')}
      <ellipse class="arrival ${danger&&cost<=index?'danger':''}" cx="${px(arrival)}" cy="${py(arrival)}" rx="41" ry="29"/>`;
    const text=describe(t);
    hint(cost>index?`${text} · ${index} of ${distanceText(cost)} today`:`${text} · ${distanceText(cost)}`);
    if(touch) {selected=t;hint('Tap again · '+$('journey-hint').textContent);}
  }
  function choose(t,touch=false,riding=false) {
    if(handlers.busy()||!W.free(w))return;
    const hero=seenHero(t);
    const site=seenSite(t);
    if(!can) {
      if(hero) handlers.details(hero.id);
      return;
    }
    const ownTown=isTown(site)&&site.owner===actor();
    // Your own towns always open directly, whoever is (or is not) nearby.
    if(ownTown&&!riding&&(!hero||!h||hero===h))return handlers.visit(t);
    if(!h){
      if(hero)return handlers.details(hero.id);
      return handlers.toast(w.players[w.side].retreated?.length?'Rehire a commander in town to ride out.':'Hire a commander in town to ride out.');
    }
    if(hero && hero.side===h.side) {
      if(hero!==h&&W.nextTo(h,hero,w)&&!riding)return handlers.exchange(hero.id);
      if(hero.id!==h.id) return handlers.command({type:'select',id:hero.id});
      if(ownTown) return handlers.visit(t);
      return handlers.details(h.id);
    }
    if(!paths.has(t)) return handlers.toast(!visible(t)?'No route found':board.passable.has(t)?'A commander or shrine blocks the route.':'Choose open ground or a bridge.');
    if(!h.moves) return handlers.toast('This commander is out of movement.');
    if(touch&&selected!==t) {point(t,true);return;}
    const order=W.orderTo(w,t,paths);
    if(!order) return;
    reset();
    if(visible(t)&&order.to===t && (hero||site?.kind==='shrine'||guarded(site))) return handlers.encounter(order,hero);
    handlers.command(order);
  }
  function tileAt(e) {
    const button=e.target.closest('[data-location]');
    if(button) return Number(button.dataset.location);
    const r=plane.getBoundingClientRect();
    return Math.floor((e.clientX-r.left)*board.cols/r.width)+board.cols*Math.floor((e.clientY-r.top)*board.rows/r.height);
  }
  function setup(handler) {
    handlers=handler;camera.setup(reset);
    region.setAttribute('tabindex','0');
    plane.addEventListener('pointermove',e=>{if(e.pointerType!=='touch'&&!camera.panning())point(tileAt(e));});
    plane.addEventListener('pointerleave',e=>{if(e.pointerType!=='touch') reset();});
    plane.addEventListener('contextmenu',e=>{
      e.preventDefault();
      const other=seenHero(tileAt(e));
      if(other)handlers.details(other.id);
    });
    plane.addEventListener('click',e=>choose(tileAt(e),e.pointerType==='touch',e.shiftKey));
    // Image errors do not bubble, so listen while they travel down instead.
    plane.addEventListener('error',e=>{if(e.target?.tagName==='IMG')recover(e.target);},true);
    const townIcon=$('go-town')?.querySelector('img');
    if(townIcon)townIcon.addEventListener('error',()=>recover(townIcon));
    region.addEventListener('keydown',e=>{
      if(!can||handler.busy()||e.target!==region) return;
      const offsets={ArrowLeft:-1,ArrowRight:1,ArrowUp:-board.cols,ArrowDown:board.cols};
      const from=focused??h?.pos??anchorPos;
      if(from==null)return;
      if(e.key==='Enter'||e.key===' ') {e.preventDefault();choose(from);return;}
      if(!offsets[e.key])return;
      e.preventDefault();
      const next=from+offsets[e.key];
      if(next<0 || next>=board.rows*board.cols || Math.abs(col(next)-col(from))>1) return;
      focused=next;point(focused);center(focused);
      trail.insertAdjacentHTML('beforeend',`<rect x="${px(next)-43}" y="${py(next)-43}" width="86" height="86" fill="none" stroke="#fff4bf" stroke-width="5"/>`);
    });
    $('party-switch').addEventListener('click',e=>{
      if(can&&!handlers.busy()&&e.target.closest('[data-trade]'))return handlers.trade();
      const el=e.target.closest('[data-commander]');
      if(!el || handlers.busy())return;
      const id=Number(el.dataset.commander);
      if(can && id!==h?.id) handlers.command({type:'select',id});
      else handlers.details(id);
    });
    $('warband').addEventListener('click',e=>{
      const el=e.target.closest('[data-army]');
      if(el && !handlers.busy()) handlers.roster(Number(el.dataset.owner),Number(el.dataset.army));
    });
    for(const info of W.commanders.slice(0,6)) for(const frame of [0,1,2]){
      const img=new Image();img.src='assets/world/'+info.key+frame+'.webp';
    }
    for(let house=0;house<8;house++){
      const img=new Image(),src=`assets/castles/house-${house}.webp`;
      img.onerror=()=>missing.add(src);img.src=src;
    }
  }

  function guardSprite(site,left){
    const monster=W.guardType(site),guard=monster>=0?D.monsters[monster]:null;
    if(!guard)return '';
    return `<span class="site-guard ${left?'guard-left':''}"><img alt="" src="assets/sprites/${guard.key}.webp" draggable="false">
      <b>${A.icon('sword')}${sum(site.guard)}</b></span>`;
  }
  function townButton(site){
    const t=site.pos,house=heritage(site),owner=site.owner,neutral=owner==null,yours=owner===viewer;
    const stationed=sum(site.garrison),pack=sum(site.guard)>0;
    // Guardians stand on the side facing the middle of the map so they
    // never cover the keep or wander off the painted edge.
    const left=col(t)>board.cols/2;
    const occupied=w.heroes.some(u=>visible(u.pos)&&Math.abs(col(u.pos)-col(t))<=2&&row(u.pos)>=row(t)&&row(u.pos)<=row(t)+2);
    const tip=esc((visible(t)?'':'Last seen · ')+townTip(site,viewer));
    const seat=neutral?A.icon('hex'):(yours?A.icon('crown'):'')+(owner+1);
    return `<button class="map-object town ${neutral?'neutral':'side'+owner}${yours?' yours':''}${pack?' guarded':''}${occupied?' occupied':''}"
      style="${position(t)}" data-location="${t}" data-house="${house}" aria-label="${tip}" title="${tip}">
      <img class="keep" src="${castleArt(house)}" data-fallback="${fallbackArt(house)}" alt="" draggable="false">
      <span class="town-flag" aria-hidden="true">${neutral?'':`<b>${owner+1}</b>`}</span>
      ${pack?guardSprite(site,left):''}
      ${stationed?`<span class="garrison-badge${pack&&!left?' garrison-left':''}">${A.icon('shield')}${stationed}</span>`:''}
      <span class="castle-name"><span class="seat">${seat}</span><span class="town-label">${esc(townName(site))}</span></span>
    </button>`;
  }
  function siteButton(site) {
    if(isTown(site))return townButton(site);
    const t=site.pos, own=site.owner!=null, kind=site.kind;
    const monster=W.guardType(site),guard=monster>=0?D.monsters[monster]:null;
    const name=title[kind]+(guard?` · Guarded by ${guardText(site)}`:'');
    const left=guard&&(board.players===2&&site.homeSide!=null?site.homeSide===0:col(t)>board.cols/2);
    const side=own?'side'+site.owner:'';
    const visited=kind==='mill'&&site.visited?.[viewer]===W.week(w);
    return `<button class="map-object ${kind} ${guard?'guarded':''} ${side}${visited?' spent':''}" style="${position(t)}" data-location="${t}" aria-label="${name}">
      <img src="assets/world/${kind}.webp" alt="" draggable="false">
      ${guard?guardSprite(site,left):''}
      ${kind==='mine' && own?'<i class="mine-flag"></i>':''}
      ${kind==='chest'||kind==='shrine'?`<span class="glint">${A.icon('star')}</span>`:''}
    </button>`;
  }
  function rider(u) {
    const chosen=u===h;
    const info=W.leader(u);
    const crowded=w.heroes.some(v=>visible(v.pos)&&v!==u && Math.abs(row(v.pos)-row(u.pos))<=1 && Math.abs(col(v.pos)-col(u.pos))<=1);
    return `<button class="rider side${u.side} ${chosen?'chosen':''} ${crowded?'clustered':''}" style="${position(u.pos)}z-index:${20+row(u.pos)}"
      data-location="${u.pos}" data-rider="${u.id}" aria-label="${info.name}, ${u.moves} steps remaining">
      <span class="ground-ring"></span>
      <img class="mounted" alt="" src="${asset(u)}" draggable="false">
      ${board.players>2?`<span class="rider-banner">${u.side+1}</span>`:''}
      ${chosen?'<span class="pointer"></span>':''}
    </button>`;
  }

  // A commander in the hall has a portrait but no marker, army or movement
  // on the map. With nobody at all the banner itself stands in instead.
  function displayedLeader(side){
    if(side==null||!w.players[side])return null;
    if(sight&&side!==viewer)return W.party(w,side).find(u=>visible(u.pos))||null;
    const captain=W.active(w,side),waiting=w.players[side].retreated?.[0];
    if(captain)return captain;
    if(!waiting)return null;
    return {...waiting,side,waiting:true,pos:anchor(side),moves:0};
  }
  function bannerCrest(side,controller){
    const crest=W.banner(side,w),fallen=w.players[side]?.defeated;
    const note=fallen?'Fallen':sight&&side!==viewer?'Out of sight':townsOf(side).length?'No commander in the field':'No towns held';
    return `<span class="hero-medallion"><img src="${crest.portrait}" alt="" draggable="false"><i></i></span>
      <span class="hero-data"><span class="hero-name">${esc(crest.name)} <em>${controller}</em></span>
        <span class="vacant-note">${note}</span></span>`;
  }
  function ribbon(flank,side,controller){
    const el=$('hero'+flank);
    if(side==null||!w.players[side]){el.hidden=true;return;}
    const leader=displayedLeader(side);
    el.hidden=false;el.dataset.hero=side;
    el.classList.toggle('vacant',!leader);
    const crest=W.banner(side,w);
    if(leader){
      const info=W.leader(leader);
      el.innerHTML=A.captain(flank,controller(side),leader.mana,false,W.capacity(leader),info);
      el.title=info.name+' · '+(leader.waiting?'In the Command hall':leader.mana+' mana')+' · '+crest.name;
    }else{
      el.innerHTML=bannerCrest(side,controller(side));
      el.title=crest.name+' · '+(w.players[side].defeated?'Fallen':'No commander in the field');
    }
    el.setAttribute('aria-label',el.title);
    el.style.setProperty('--accent',crest.color);
  }
  function army(displayed,mine,allowed,myTowns){
    if(displayed&&!displayed.waiting){
      const native=W.faction(displayed.side,w);
      return ranks(displayed.troops).map(i=>{
        const n=displayed.troops[i]||0,u=unitOf(displayed.side,i),unit=D.units[u.faction][u.slot];
        const foreign=u.faction!==native;
        const label=`${unit.name} · ${n||'Empty'}${foreign?' · Allied recruits':''}`;
        return `<button class="army-unit side${displayed.side}${!n?' vacant':''}${foreign?' foreign':''}" title="${label}" aria-label="${label}" data-owner="${displayed.id}" data-army="${i}">${A.portrait(u)}<b>${n||'–'}</b></button>`;
      }).join('');
    }
    const hall=w.players[mine].retreated||[];
    const open=allowed&&mine===w.side&&myTowns.length>0;
    const where=myTowns.length?'':' · Seize a town first';
    if(hall.length){
      const c=W.commander?.(hall[0].id,w)??W.commanders[hall[0].id];
      const more=hall.length>1?` · ${hall.length-1} more in the hall`:'';
      return `<button class="rehire" data-do="rehire" ${open?'':'disabled'} aria-label="Rehire ${c.name} for ${gold(c.cost)} gold${more}${where}">
        <img src="${c.portrait}" alt=""><span><b>Rehire ${esc(c.name)}</b><small>${gold(c.cost)} gold${more}${where}</small></span></button>`;
    }
    const crest=W.banner(mine,w);
    return `<button class="rehire hire" data-do="rehire" ${open?'':'disabled'} aria-label="Hire a commander${where}">
      <img src="${crest.portrait}" alt=""><span><b>Hire a commander</b><small>${myTowns.length?'Choose a leader in town':'Seize a town first'}</small></span></button>`;
  }
  function render(state,allowed,me,controller) {
    w=state;board=W.board(w);can=allowed;
    const mine=w.config.mode==='hotseat'&&W.isHuman(w,w.side)?w.side:me;
    viewer=mine;
    sight=W.vision?.(w,mine);
    paintFog();
    h=W.active(w,w.side)||null;
    paths=h?W.routes(w,h):new Map();
    anchorPos=sight?anchor(mine):h?.pos??anchor(w.side)??anchor(mine);
    focused=anchorPos;reset();
    const p=w.players[mine],own=W.party(w,mine),myTowns=townsOf(mine);

    const living=W.living(w);
    const rival=w.side!==mine?w.side:living.filter(i=>i!==mine).map(i=>{
      const a=anchor(mine),b=sight?displayedLeader(i)?.pos:anchor(i);
      return [i,a==null||b==null?Infinity:W.distance(w,a,b)];
    }).sort((a,b)=>a[1]-b[1])[0]?.[0];
    const ribbons=board.players===2?[0,1]:[mine,rival];
    for(const [flank,side] of ribbons.entries())ribbon(flank,side,controller);

    $('round').textContent='Day '+w.day;
    $('whose-turn').className='side'+w.side;
    $('whose-turn').textContent=w.winner!==null?'Game over':!W.isHuman(w,w.side)?'CPU '+(w.side+1):
      w.config.mode==='hotseat'?'Player '+(w.side+1):mine===w.side?'Your turn':'Player '+(w.side+1);
    $('balance').textContent=gold(p.gold);
    $('income').textContent='+'+W.income(w,mine)+' / day';

    const displayed=displayedLeader(mine);
    const info=displayed?W.leader(displayed):null;
    const moves=displayed?displayed.moves:0,speed=info?info.speed:0;
    $('steps').textContent=info?moves+' / '+speed:'–';
    $('step-bar').innerHTML=Array.from({length:Math.max(speed,moves)},(_,i)=>`<i class="${i<moves?'on':''}"></i>`).join('');

    const switcher=$('party-switch');
    switcher.hidden=own.length<2;
    switcher.className='side'+mine+(board.players>2?' many':'')+(own.length>3?' crowded':'');
    switcher.innerHTML=(can&&own.length>1?'<button class="trade-army" data-trade title="Trade troops between commanders">Trade</button>':'')+own.map(u=>`<button class="mini-hero" data-commander="${u.id}" aria-pressed="${displayed===u}" title="${W.leader(u).name} · ${distanceText(u.moves)}" aria-label="Select ${W.leader(u).name}, ${distanceText(u.moves)} left">
      <img src="${W.leader(u).portrait}" alt=""><span>${u.moves}</span></button>`).join('');
    const pressed=own.length>3&&switcher.querySelector?.('[aria-pressed=true]');
    if(pressed&&switcher.scrollWidth>switcher.clientWidth)
      switcher.scrollLeft=pressed.offsetLeft-(switcher.clientWidth-pressed.offsetWidth)/2;

    $('points').innerHTML=(sight?.sites||w.sites).filter(site=>!site.spent).map(site=>
      visible(site.pos)?siteButton(site):siteButton(site).replace('class="map-object','class="map-object remembered')).join('');
    $('riders').innerHTML=w.heroes.filter(u=>visible(u.pos)).map(rider).join('');
    $('army-label').textContent=!displayed?W.banner(mine,w).name+' · Command hall':
      displayed.waiting?'Command hall':info.name+' · Army';
    $('warband').innerHTML=army(displayed,mine,allowed,myTowns);
    $('warband').classList.toggle('mixed',!!displayed&&!displayed.waiting&&displayed.troops.length>6);

    const seat=seatOf(mine),goTown=$('go-town'),rideHome=$('ride-home');
    paint(goTown.querySelector('img'),seat?heritage(seat):mine);
    if(myTowns.length>1)goTown.setAttribute('data-count',myTowns.length);
    else goTown.removeAttribute('data-count');
    goTown.disabled=!allowed||!myTowns.length;
    goTown.title=!myTowns.length?'You hold no towns':myTowns.length>1?`Choose one of your ${myTowns.length} towns (T)`:
      `Manage ${townName(myTowns[0])} · buildings, recruits and garrison (T)`;
    const runner=mine===w.side?h:null;
    rideHome.querySelector('img').src=displayed?asset(displayed):W.banner(mine,w).portrait;
    rideHome.disabled=!allowed||!runner||!runner.moves||!myTowns.length||
      myTowns.length===1&&myTowns[0].pos===runner.pos;
    rideHome.title=!myTowns.length?'You hold no towns':myTowns.length>1?'Ride to one of your towns (H)':`Ride to ${townName(myTowns[0])} (H)`;
    $('end-day').disabled=!allowed;
    $('end-day').title='End the turn for all commanders (E)';

    const ownTownHere=h&&isTown(seenSite(h.pos))&&seenSite(h.pos).owner===h.side;
    const actingTowns=townsOf(w.side);
    baseHint=w.winner!==null?'Match complete · View results in the menu':
      !allowed&&sight&&w.side!==mine?W.banner(w.side,w).name+' is taking a turn…':
      !allowed?(h?W.leader(h).name+' is moving…':W.banner(w.side,w).name+' is regrouping…'):
      !h?(w.players[w.side].retreated?.length?'Rehire a commander in town or end your turn to earn gold':
        'Hire a commander in town or end your turn to earn gold'):
      !actingTowns.length?'You hold no towns · Seize one to recruit and rehire':
      W.party(w).some(other=>other!==h&&W.nextTo(h,other,w))?'Choose an adjacent ally to trade troops':
      !h.moves?'No movement left · Switch commanders or end your turn':
      ownTownHere?'Select Town to recruit or exchange garrison troops':
      board.players>2?'Drag to explore · Use + or − to zoom':
      'Choose a destination or manage your town';
    hint(baseHint);
    camera.render(w,mine,anchorPos,allowed);
  }

  function goTown() {
    if(!can||handlers.busy())return;
    const list=townsOf(w.side);
    if(!list.length)return handlers.toast('You hold no towns. Seize one to recruit.');
    if(list.length===1)return handlers.visit(list[0].pos);
    handlers.pickTown(false);
  }
  function rideTo(pos){
    const other=seenHero(pos);
    if(other===h)return handlers.visit(pos);
    if(other?.side===h.side)return handlers.toast(W.leader(other).name+' is at the gate. Move them first.');
    if(!h.moves)return handlers.toast('This commander is out of movement.');
    choose(pos,false,true);
  }
  function rideHome(pos) {
    if(!can||handlers.busy())return;
    if(!h)return goTown();
    const list=townsOf(h.side);
    if(pos!=null){
      if(!list.some(site=>site.pos===pos))return handlers.toast('That town no longer flies your banner.');
      return rideTo(pos);
    }
    if(!list.length)return handlers.toast('You hold no towns to ride to.');
    if(list.length>1)return handlers.pickTown(true);
    rideTo(list[0].pos);
  }

  async function ride(e,before,speed){
    const el=plane.querySelector(`[data-rider="${e.id}"]`);
    const runner=W.byId(before,e.id);
    if(!el||!runner) return;
    const figure=el.querySelector('img');
    const mounted=W.leader(runner);
    hint(mounted.name+' rides '+distanceText(e.path.length));
    el.classList.add('riding');
    let last=e.from;
    if(board.players===2||W.isHuman(before,runner.side))center(e.path.at(-1));
    const duration=media.matches||document.hidden?0:180/speed;
    for(const t of e.path){
      const direction=Math.sign(col(t)-col(last));
      if(direction) figure.style.scale=direction===([1,4].includes(runner.culture??W.faction(runner.side,w))? -1:1)?'1':'-1 1';
      if(duration && !document.hidden) {
        root.BannerAudio.play('trail',{pan:x(t)/70-.7});
        figure.src=asset(runner,1);
        const step=el.animate([{left:x(last)+'%',top:y(last)+'%'},{left:x(t)+'%',top:y(t)+'%'}],
          {duration,easing:'linear'});
        const switchFrame=setTimeout(()=>figure.src=asset(runner,2),duration*.50);
        try {await step.finished;}catch{/* Tab replaced */}finally{clearTimeout(switchFrame);}
      }
      el.style.left=x(t)+'%';el.style.top=y(t)+'%';last=t;
    }
    figure.src=asset(runner);el.classList.remove('riding');
  }
  function reward(text,pos) {
    if(pos==null)return;
    const el=document.createElement('span');el.className='map-reward';
    el.textContent=text;el.style.cssText=position(pos);
    $('world-events').append(el);
    setTimeout(()=>el.remove(),1500);
  }
  const captures=['capture'];
  async function play(events,before,speed){
    reset();
    const distant=before.players.length>2&&!W.isHuman(before,before.side);
    for(const e of events) {
      if(sight&&before.side!==viewer&&!['dawn','fallen'].includes(e.type)){
        if(e.type==='travel'){
          if(!visible(e.from)||!e.path.every(visible))continue;
        }else if(e.pos==null||!visible(e.pos))continue;
      }
      if(distant&&!['dawn','engage','fallen',...captures].includes(e.type))continue;
      switch(e.type) {
        case 'travel':await ride(e,before,speed);break;
        case 'fallen':handlers.toast(W.banner(e.side,w).name+' has fallen.');break;
        case 'treasure':root.BannerAudio.play('treasure');reward('+'+e.amount+' gold',e.pos);break;
        case 'mine':root.BannerAudio.play('mine');reward('+250 gold / day',e.pos);break;
        case 'mill':root.BannerAudio.play('level');reward('+3 movement',e.pos);break;
        case 'hire':root.BannerAudio.play('recruit');reward((W.commander?.(e.id,w)??W.commanders[e.id]).name+' hired',e.pos);break;
        case 'encounter':case 'engage':root.BannerAudio.play('encounter');break;
        case 'dawn':root.BannerAudio.play('dawn');break;
        case 'visit':root.BannerAudio.play('visit');break;
        case 'select':case 'exchange':root.BannerAudio.play('click');break;
        default:if(captures.includes(e.type)){
          root.BannerAudio.play('encounter');
          const site=e.pos!=null?before.sites?.find(s=>s.pos===e.pos&&isTown(s)):null;
          reward(site?townName(site)+' taken':'Town taken',e.pos);
        }
      }
    }
  }
  root.BannerMap={visible,viewer:()=>viewer,setup,render,goTown,rideHome,play,reset,center};
})(globalThis);
