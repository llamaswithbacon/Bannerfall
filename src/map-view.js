(function(root){
  'use strict';
  const W=root.BannerWorld,D=root.BannerData,A=root.BannerArt;
  const $=id=>document.getElementById(id);
  const plane=$('map-plane'), trail=$('trail'), region=$('world-view');
  const x=t=>(W.col(t)+.5)*100/W.COLS, y=t=>(W.row(t)+.5)*100/W.ROWS;
  const position=t=>`left:${x(t)}%;top:${y(t)}%;`;
  const media=matchMedia('(prefers-reduced-motion: reduce)');
  const title={mill:'Windmill',mine:'Gold mine',chest:'Treasure chest',shrine:'Guarded shrine'};
  const px=t=>(W.col(t)+.5)*100, py=t=>(W.row(t)+.5)*100;
  const asset=(hero,i=0)=>'assets/world/'+W.leader(hero).key+i+'.webp';
  let w,h,paths,can,handlers,marked=null,selected=null,focused=null,baseHint='',lastHero;
  let savedScroll=-1;
  function hint(text){$('journey-hint').textContent=text;}
  function reset(){
    marked=null;selected=null;
    trail.replaceChildren(); $('tip').hidden=true;
    if(w) hint(baseHint);
  }
  function distanceText(n){return n+' '+(n===1?'step':'steps');}
  function center(pos,force=false){
    const width=region.clientWidth;
    if(plane.clientWidth<=width) return;
    const dest=plane.clientWidth*x(pos)/100;
    if(force || dest<region.scrollLeft+70 || dest>region.scrollLeft+width-70) {
      region.scrollTo({left:dest-width*.5,behavior:media.matches?'instant':'smooth'});
    }
  }
  function describe(t) {
    const site=W.siteAt(w,t),other=W.heroAt(w,t);
    if(other){
      if(other===h) return t===W.homes[h.side]?'Visit your town':'View commander';
      if(other.side===h.side) return 'Select '+W.leader(other).name;
      return 'Engage '+W.leader(other).name;
    }
    switch(site?.kind) {
      case 'town':return site.owner===h.side?'Enter '+D.factions[h.side].name:'Occupy the enemy town';
      case 'shrine':return 'Guarded shrine · 800 gold and +4 maximum mana';
      case 'chest':return 'Treasure · 550 gold';
      case 'mine':return site.owner===h.side?'Your mine · +250 gold per day':'Claim mine · +250 gold per day';
      case 'mill':return site.visited[h.side]===W.week(w)?'Windmill · Restocks next week':'Windmill · +3 movement';
      default:return W.col(t)===12?'Cross the bridge':'Ride here';
    }
  }
  function point(t,touch=false) {
    if(!can||handlers.busy()||!W.free(w)) return;
    if(t===marked&&!touch) return;
    reset();marked=t;
    const path=paths.get(t);
    const hero=W.heroAt(w,t);
    if(hero && hero.side===h.side) {hint(describe(t));return;}
    if(!path){hint(W.passable.has(t)?'The route is blocked':'Impassable terrain');return;}
    if(!h.moves){hint('No movement left · Choose another commander or end your turn');return;}
    const cost=path.length;
    const line=[h.pos,...path];
    const index=Math.min(h.moves,cost);
    const arrival=path[index-1], danger=hero || W.siteAt(w,t)?.kind==='shrine';
    const points=arr=>arr.map(p=>px(p)+','+py(p)).join(' ');
    trail.innerHTML=`<polyline points="${points(line.slice(0,index+1))}"/>
      ${cost>index?`<polyline class="later" points="${points(line.slice(index))}"/>`:''}
      ${path.map((p,i)=>`<circle cx="${px(p)}" cy="${py(p)}" r="9" ${i>=index?'class="later"':''}/>`).join('')}
      <ellipse class="arrival ${danger&&cost<=index?'danger':''}" cx="${px(arrival)}" cy="${py(arrival)}" rx="41" ry="29"/>`;
    const text=describe(t);
    hint(cost>index?`${text} · ${index} of ${distanceText(cost)} today`:`${text} · ${distanceText(cost)}`);
    if(touch) {selected=t;hint('Tap again · '+$('journey-hint').textContent);}
  }
  function choose(t,touch=false) {
    if(handlers.busy()||!W.free(w))return;
    const hero=W.heroAt(w,t);
    const site=W.siteAt(w,t);
    if(!can) {
      if(hero) handlers.details(hero.id);
      return;
    }
    if(hero && hero.side===h.side) {
      if(hero.id!==h.id) return handlers.command({type:'select',id:hero.id});
      if(site?.kind==='town' && site.owner===h.side) return handlers.visit();
      return handlers.details(h.id);
    }
    if(!paths.has(t)) return handlers.toast(W.passable.has(t)?'A commander or shrine blocks the route.':'Choose open ground or a bridge.');
    if(!h.moves) return handlers.toast('This commander is out of movement.');
    if(touch&&selected!==t) {point(t,true);return;}
    const order=W.orderTo(w,t,paths);
    if(!order) return;
    reset();
    if(order.to===t && (hero||site?.kind==='shrine')) return handlers.encounter(order,hero);
    handlers.command(order);
  }
  function tileAt(e) {
    const button=e.target.closest('[data-location]');
    if(button) return Number(button.dataset.location);
    const r=plane.getBoundingClientRect();
    return W.tile(Math.floor((e.clientX-r.left)*W.COLS/r.width),Math.floor((e.clientY-r.top)*W.ROWS/r.height));
  }
  function setup(handler) {
    handlers=handler;
    $('world-view').setAttribute('tabindex','0');
    plane.addEventListener('pointermove',e=>{if(e.pointerType!=='touch')point(tileAt(e));});
    plane.addEventListener('pointerleave',e=>{if(e.pointerType!=='touch') reset();});
    plane.addEventListener('contextmenu',e=>{
      e.preventDefault();
      const other=W.heroAt(w,tileAt(e));
      if(other)handlers.details(other.id);
    });
    plane.addEventListener('click',e=>choose(tileAt(e),e.pointerType==='touch'));
    region.addEventListener('keydown',e=>{
      if(!can||handler.busy()||e.target!==region) return;
      const offsets={ArrowLeft:-1,ArrowRight:1,ArrowUp:-W.COLS,ArrowDown:W.COLS};
      if(e.key==='Enter'||e.key===' ') {e.preventDefault();choose(focused??h.pos);return;}
      if(!offsets[e.key])return;
      e.preventDefault();
      const next=(focused??h.pos)+offsets[e.key];
      if(next<0 || next>=W.ROWS*W.COLS || Math.abs(W.col(next)-W.col(focused??h.pos))>1) return;
      focused=next;point(focused);center(focused);
      trail.insertAdjacentHTML('beforeend',`<rect x="${px(next)-43}" y="${py(next)-43}" width="86" height="86" fill="none" stroke="#fff4bf" stroke-width="5"/>`);
    });
    $('party-switch').addEventListener('click',e=>{
      const el=e.target.closest('[data-commander]');
      if(!el || handlers.busy())return;
      const id=Number(el.dataset.commander);
      if(can && id!==h.id) handlers.command({type:'select',id});
      else handlers.details(id);
    });
    $('warband').addEventListener('click',e=>{
      const el=e.target.closest('[data-army]');
      if(el && !handlers.busy()) handlers.roster(Number(el.dataset.owner),Number(el.dataset.army));
    });
    for(const info of W.commanders) for(const frame of [0,1,2]){
      const img=new Image();img.src='assets/world/'+info.key+frame+'.webp';
    }
  }

  function siteButton(site) {
    const t=site.pos, own=site.owner!==null, kind=site.kind;
    const castle=kind==='town';
    const img=castle?(site.owner?'dusk':'dawn'):kind;
    const name=castle?D.factions[site.owner].name:title[kind];
    const side=own?'side'+site.owner:'';
    const visited=kind==='mill'&&site.visited[h.side]===W.week(w);
    return `<button class="map-object ${kind} ${side}${visited?' spent':''}" style="${position(t)}" data-location="${t}" aria-label="${name}">
      <img src="assets/world/${img}.webp" alt="" draggable="false">
      ${castle?`<span class="castle-name"><i></i>${name}<i></i></span>`:''}
      ${kind==='mine' && own?'<i class="mine-flag"></i>':''}
      ${kind==='chest'||kind==='shrine'?`<span class="glint">${A.icon('star')}</span>`:''}
    </button>`;
  }
  function rider(u) {
    const selected=u===h;
    const info=W.leader(u);
    const crowded=w.heroes.some(v=>v!==u && Math.abs(W.row(v.pos)-W.row(u.pos))<=1 && Math.abs(W.col(v.pos)-W.col(u.pos))<=1);
    return `<button class="rider side${u.side} ${selected?'chosen':''} ${crowded?'clustered':''}" style="${position(u.pos)}z-index:${20+W.row(u.pos)}"
      data-location="${u.pos}" data-rider="${u.id}" aria-label="${info.name}, ${u.moves} steps remaining">
      <span class="ground-ring"></span>
      <img class="mounted" alt="" src="${asset(u)}" draggable="false">
      ${selected?'<span class="pointer"></span>':''}
    </button>`;
  }

  function render(state,allowed,me,controller) {
    const first=w!==state||!w;
    w=state;can=allowed;h=W.active(w) || W.active(w,1-w.side);
    paths=W.routes(w,h);focused=h.pos;reset();
    const mine=w.config.mode==='hotseat'?w.side:me;
    const p=w.players[mine],own=W.party(w,mine);
    for(const side of [0,1]){
      const leader=W.active(w,side);
      const el=$('hero'+side);
      if(!leader){el.hidden=true;continue;}
      el.hidden=false;
      const info=W.leader(leader);
      el.innerHTML=A.captain(side,controller(side),leader.mana,false,W.capacity(leader),info);
      el.title=info.name+' · '+leader.mana+' mana · '+D.factions[side].name;
      el.setAttribute('aria-label',el.title);
    }
    $('round').textContent='Day '+w.day;
    $('whose-turn').className='side'+w.side;
    $('whose-turn').textContent=w.winner!==null?'Game over':w.config.mode==='hotseat'?'Player '+(w.side+1):
      mine===w.side?'Your turn':w.config.mode==='online'?'Rival’s turn':'Enemy turn';
    $('balance').textContent=p.gold.toLocaleString('en-US');
    $('income').textContent='+'+W.income(w,mine)+' / day';
    const displayed=W.active(w,mine)||h;
    const info=W.leader(displayed);
    $('steps').textContent=displayed.moves+' / '+info.speed;
    $('step-bar').innerHTML=Array.from({length:Math.max(info.speed,displayed.moves)},(_,i)=>`<i class="${i<displayed.moves?'on':''}"></i>`).join('');
    $('party-switch').hidden=own.length<2;
    $('party-switch').className='side'+mine;
    $('party-switch').innerHTML=own.map(u=>`<button class="mini-hero" data-commander="${u.id}" aria-pressed="${displayed===u}" title="${W.leader(u).name} · ${distanceText(u.moves)}" aria-label="Select ${W.leader(u).name}">
      <img src="${W.leader(u).portrait}" alt=""><span>${u.moves}</span></button>`).join('');
    $('points').innerHTML=w.sites.filter(site=>!site.spent).map(siteButton).join('');
    for(const castle of $('points').querySelectorAll('.town')){
      const pos=Number(castle.dataset.location);
      castle.classList.toggle('occupied',w.heroes.some(u=>Math.abs(W.col(u.pos)-W.col(pos))<=2 &&
        W.row(u.pos)>=W.row(pos) && W.row(u.pos)<=W.row(pos)+2));
    }
    $('riders').innerHTML=w.heroes.map(rider).join('');
    $('army-label').textContent=info.name+' · Army';
    $('warband').innerHTML=displayed.troops.map((n,i)=>{
      const unit=D.units[displayed.side][i];
      return `<button class="army-unit side${displayed.side}${!n?' vacant':''}" title="${unit.name} · ${n}" aria-label="${unit.name}, ${n}" data-owner="${displayed.id}" data-army="${i}">${A.portrait({side:displayed.side,slot:i})}<b>${n||'–'}</b></button>`;
    }).join('');
    $('go-town').querySelector('img').src=`assets/world/${mine?'dusk':'dawn'}.webp`;
    $('go-town').disabled=!allowed;
    $('end-day').disabled=!allowed;
    $('go-town').title=displayed.pos===W.homes[mine]?'Enter the town (T)':'Ride home to build, hire commanders and recruit (T)';
    $('end-day').title='End the turn for all commanders (E)';
    baseHint=w.winner!==null?'Match complete · View results in the menu':!allowed?W.leader(h).name+' is moving…':
      W.onSiege(w,1-w.side)?'Your town is occupied. Retake it before ending this turn!':
      W.onSiege(w,w.side)?'Hold the rival town until your next turn to win':
      !h.moves?'No movement left · Switch commanders or end your turn':
      h.pos===W.homes[w.side]?'Select Town to build, recruit or hire commanders':
      'Choose a destination or visit your town to recruit';
    hint(baseHint);
    if(lastHero!==h.id||first && savedScroll===-1)center(h.pos,true);
    lastHero=h.id;savedScroll=region.scrollLeft;
  }

  function goTown() {
    if(!can || handlers.busy()) return;
    const home=W.homes[h.side];
    if(h.pos===home) return handlers.visit();
    const other=W.heroAt(w,home);
    if(other?.side===h.side) {
      return handlers.command({type:'select',id:other.id});
    }
    choose(home);
  }

  async function ride(e,before,speed){
    const el=plane.querySelector(`[data-rider="${e.id}"]`);
    if(!el) return;
    const figure=el.querySelector('img'), runner=W.byId(before,e.id);
    const mounted=W.leader(runner);
    hint(mounted.name+' rides '+distanceText(e.path.length));
    el.classList.add('riding');
    let last=e.from;
    center(e.path.at(-1));
    const duration=media.matches||document.hidden?0:180/speed;
    for(const t of e.path){
      const direction=Math.sign(W.col(t)-W.col(last));
      if(direction) figure.style.scale=direction===(runner.side? -1:1)?'1':'-1 1';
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
    const el=document.createElement('span');el.className='map-reward';
    el.textContent=text;el.style.cssText=position(pos);
    $('world-events').append(el);
    setTimeout(()=>el.remove(),1500);
  }
  async function play(events,before,speed){
    reset();
    for(const e of events) {
      switch(e.type) {
        case 'travel':await ride(e,before,speed);break;
        case 'treasure':root.BannerAudio.play('treasure');reward('+'+e.amount+' gold',e.pos);break;
        case 'mine':root.BannerAudio.play('mine');reward('+250 gold / day',e.pos);break;
        case 'mill':root.BannerAudio.play('level');reward('+3 movement',e.pos);break;
        case 'hire':root.BannerAudio.play('recruit');reward(W.commanders[e.id].name+' hired',e.pos);break;
        case 'encounter':case 'engage':root.BannerAudio.play('encounter');break;
        case 'dawn':root.BannerAudio.play('dawn');break;
        case 'visit':root.BannerAudio.play('visit');break;
        case 'select':case 'exchange':root.BannerAudio.play('click');break;
        case 'siege':root.BannerAudio.play('encounter');reward('Town occupied',e.pos);break;
      }
    }
  }
  root.BannerMap={setup,render,goTown,play,reset,center};
})(globalThis);
