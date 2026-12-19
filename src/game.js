(function(root) {
  'use strict';
  const D = root.BannerData, R = root.BannerRules, AI = root.BannerAI;
  const F = root.BannerField, A = root.BannerArt, audio = root.BannerAudio;
  const room = root.BannerOnline;
  const $ = id => document.getElementById(id);
  // iOS can change the visible height without resizing the layout viewport.
  // Leave pinch zoom alone so players can pan over a magnified board.
  const viewport=root.visualViewport;
  if(viewport){
    const fitScreen=()=>{
      if(Math.abs(viewport.scale-1)>.01||!viewport.height)return;
      const style=document.documentElement.style;
      style.setProperty('--view-height',Math.floor(viewport.height)+'px');
      style.setProperty('--view-top',Math.round(viewport.offsetTop)+'px');
    };
    viewport.addEventListener('resize',fitScreen);
    viewport.addEventListener('scroll',fitScreen);
    root.addEventListener('pageshow',fitScreen);
    fitScreen();
  }
  const ctrl = action => document.querySelector(`#game [data-do="${action}"]`);
  const panel=$('panel'), town=$('town');
  const { icon, escape:esc, portrait, stats, health } = A;
  const seed=()=>Math.floor(Math.random()*4294967295)+1;
  const storage={
    read(key){try{return JSON.parse(localStorage.getItem('bannerfall-'+key));}catch{return null;}},
    put(key,value){try{localStorage.setItem('bannerfall-'+key,JSON.stringify(value));}catch{/* Offline play still works. */}}
  };
  const prefs={sound:true,music:false,speed:1,grid:true,...storage.read('preferences')};
  const W=root.BannerWorld, M=root.BannerMap;
  const directBattle=location.hash==='#quick';
  const draft={realm:'vale',localSeats:null,onlineSeats:null,mode:'solo',human:0,map:'sungate',difficulty:'normal',town:false,world:!directBattle,dayLimit:0,factions:null};
  let world=directBattle?null:W.create({seed:seed()});
  let s=world?null:R.create({seed:seed()}), spell=null, busy=false, auto=false, timer=null;
  let modal='',townCleanup=null,toastTimer,bannerTimer;
  let packet=null,connected=false,onlineLaunch=false,localBeforeRoom=null,musterKey='';
  let inviteFaction=null,rematchKey='',rematchFactions=null;
  const onMap=()=>!!world && !world.encounter;
  const config=()=>world?.config||s.config;
  const finished=()=>(onMap()?world:s).winner!==null;
  const playingOnline=()=>Boolean(packet && (packet.state||packet.world));
  const humanSide=()=>playingOnline()?packet.you:config().human;
  const currentSeat=()=>onMap()?world.side:R.active(s)?W.battleSeat(s,R.active(s).side):null;
  const humanSeat=side=>side!=null&&(world?W.isHuman(world,side):config().mode!=='solo'||side===humanSide());
  const isHuman=()=>!finished()&&humanSeat(currentSeat())&&(!playingOnline()||currentSeat()===humanSide());
  const canPlay=()=>isHuman() && !auto && !busy;
  const playable=()=>Array.isArray(D.playable)?D.playable.filter(f=>D.factions[f]&&Array.isArray(D.units[f])):[0,1];
  const validFaction=f=>Number.isInteger(f)&&playable().includes(f);
  const defaultFaction=i=>{const list=playable();return list[i%list.length];};
  const draftFactions=n=>Array.from({length:n},(_,i)=>validFaction(draft.factions?.[i])?draft.factions[i]:defaultFaction(i));
  const configFactions=(cfg,n)=>Array.from({length:n},(_,i)=>validFaction(cfg?.factions?.[i])?cfg.factions[i]:(i%2));
  const commander=(id,w=world)=>id==null?null:typeof W.commander==='function'?W.commander(id,w):W.commanders[id];
  const sideFaction=(side,state=s)=>state?.config.factions?.[side]??(side%2);
  function seatBanner(side,cfg,w=world){
    if(w)return W.banner(side,w);
    const f=cfg?.factions?.[side],df=validFaction(f)?D.factions[f]:null;
    if(!cfg?.world)return df||W.banner(side);
    const n=W.mapFor(cfg.realm).players;
    try{
      const b=W.banner(side,{config:cfg,players:{length:n}});
      if(b&&(n>2||!df||b.name===df.name||W.banner.length>=2))return b;
    }catch{}
    return n===2&&df?df:W.banner(side);
  }
  function factionOptions(selected,withDefault=false){
    return (withDefault?`<option value="" ${selected==null?'selected':''}>Seat default</option>`:'')+
      playable().map(f=>`<option value="${f}" ${selected===f?'selected':''}>${esc(D.factions[f].name)}</option>`).join('');
  }
  function factionSelect(attr,seat,selected,label,extra=''){
    const df=D.factions[selected]||D.factions[0];
    return `<label class="seat-faction ${extra}" style="--faction-accent:${df.color}">
      <img class="faction-pip" src="${df.portrait}" alt="">
      <select class="faction-select" ${attr}="${seat}" aria-label="${esc(label)}">${factionOptions(selected)}</select>
    </label>`;
  }
  function factionTag(f){
    const df=D.factions[f];
    if(!df)return '';
    return `<span class="faction-tag" style="--faction-accent:${df.color}"><img class="faction-pip" src="${df.portrait}" alt=""><span>${esc(df.name)}</span></span>`;
  }
  const townArt=(house,fallbackFaction)=>{
    const f=house!=null&&world?W.faction(house,world):fallbackFaction;
    const keep=['dawn','dusk',null,'heart','mire'][f]||'dawn';
    if(house==null||house>=8||f!==house%2)return 'assets/world/'+keep+'.webp';
    return 'assets/castles/house-'+house+'.webp';
  };
  const battlefieldName=side=>s.names?.[side]||(D.factions[sideFaction(side)]||D.factions[side])?.hero||'';
  const troopBanner=side=>s.neutral===side?(s.monster!=null?'Wild guardians':'Shrine wardens'):
    world?(W.banner(W.battleSeat(s,side),world)?.name||D.factions[sideFaction(side)]?.name||''):
    (D.factions[sideFaction(side)]||W.banner(side)).name;
  const fighter=side=>s.neutral===side&&s.monster!=null?
    {name:s.names[side],portrait:'assets/units/'+D.monsters[s.monster].key+'.webp'}:s.neutral===side?{name:'Wardens',portrait:'assets/world/shrine.webp'}:
    s.garrison===side?{name:'Town guard',portrait:townArt(s.townHouse,sideFaction(side))}:
    commander(s.commanders?.[side],world)||(()=>{const f=D.factions[sideFaction(side)]||D.factions[side];return {name:f.hero,portrait:f.portrait};})();
  function controller(side) {
    if(!humanSeat(side))return 'CPU';
    return config().mode==='hotseat'?'P'+(side+1):side===humanSide()?'You':'P'+(side+1);
  }
  const dayLimits=()=>W.dayLimits||[0,42,70,112];
  function matchLimit(w,cfg=w?.config) {
    if(w)return W.limit(w);
    if(!cfg?.world)return Infinity;
    return W.limit({config:cfg,players:{length:W.mapFor(cfg.realm).players}});
  }
  function limitLabel(cap) {
    return Number.isFinite(cap)?cap+'-day limit':'No day limit';
  }
  function save() {
    if(config().mode==='online'||playingOnline()) return;
    root.BannerMatch.clock(world||s,Date.now());
    storage.put(world?'adventure-v2':'battle-v1',world?{world,state:s}:s);
  }
  function validBattle(old) {
    return old?.config?.mode!=='online'&&R.validBattleSave(old);
  }
  function load(adventure) {
    try {
      const old=storage.read(adventure?'adventure-v2':'battle-v1');
      if(adventure){
        if(!W.validSave(old?.world) || (old.world.encounter && !validBattle(old.state))) return false;
        world=old.world;s=world.encounter?old.state:null;
      }else{
        if(!validBattle(old)) return false;
        s=old;world=null;
      }
      const match=world||s;
      if(match.startedAt==null){match.partialStats=true;root.BannerMatch.clock(match,Date.now());}
      const cfg=config();
      Object.assign(draft,{realm:cfg.realm||draft.realm,localSeats:cfg.humans?.slice()||null,mode:cfg.mode,human:cfg.human,map:cfg.map,difficulty:cfg.difficulty,town:!!cfg.town,world:adventure,dayLimit:0});
      return true;
    } catch {return false;}
  }

  function toast(text) {
    clearTimeout(toastTimer);
    $('toast').textContent=text;
    $('toast').hidden=false;
    toastTimer=setTimeout(()=>$('toast').hidden=true,2800);
  }
  function announce(text,delay=1300) {
    clearTimeout(bannerTimer);
    $('banner').textContent=text;
    $('banner').hidden=false;
    bannerTimer=setTimeout(()=>$('banner').hidden=true,delay);
  }
  function usePrefs() {
    storage.put('preferences',prefs);
    audio.setSound(prefs.sound);audio.setMusic(prefs.music);
    ctrl('sound').innerHTML=icon(prefs.sound?'sound':'mute');
    ctrl('sound').title=(prefs.sound?'Mute':'Enable')+' sound (M)';
    ctrl('sound').setAttribute('aria-label',ctrl('sound').title);
    $('field').classList.toggle('no-lines',!prefs.grid);
  }
  const launch=$('launch');
  let lastViewer=null;
  function enterGame(){
    launch.hidden=true;
    $('game').inert=!town.hidden;
    lastViewer=null;
  }
  function titleScreen(){
    prepare();setConnection();
    try{if(location.hash==='#quick')history.replaceState(null,'',location.href.split('#')[0]);}catch{}
    const saved=storage.read('adventure-v2'),battle=storage.read('battle-v1');
    const w=saved?.world;
    const adventure=W.validSave(w)&&w.winner===null&&(!w.encounter||validBattle(saved.state))?
      {day:w.day,map:W.board(w).name}:null;
    const quick=validBattle(battle)&&battle.winner===null?{round:battle.round,map:D.maps[battle.config.map].name}:null;
    launch.innerHTML=root.BannerTitle.render({adventure,quick});
    $('game').inert=true;
    launch.hidden=false;
    launch.querySelector('button')?.focus({preventScroll:true});
  }
  launch.addEventListener('click',e=>{
    const choice=e.target.closest('[data-launch]')?.dataset.launch;
    if(!choice)return;
    audio.unlock();
    if(choice.startsWith('resume')){
      if(!load(choice==='resume'))return titleScreen();
      enterGame();prepare();rememberMode();draw();
      if(finished())results();else waitForTurn();
      return;
    }
    draft.world=choice!=='quick';draft.town=false;draft.dayLimit=0;draft.factions=null;
    if(choice==='private')host();else setup(false);
  });
  function waitForTurn() {
    if(!launch.hidden)return;
    clearTimeout(timer);
    const online=playingOnline();
    if(busy||!town.hidden||finished())return;
    if(online){
      if(!room.isHost()||humanSeat(currentSeat())||!connected)return;
    }else if(panel.open||document.hidden||isHuman()&&!auto)return;
    const large=world?.players.length>2;
    const delay=onMap()?(large?45:420):auto?360:760;
    timer=setTimeout(()=>{
      if(busy||!town.hidden||finished()||(!auto&&isHuman()))return;
      if(playingOnline()){
        if(!room.isHost()||humanSeat(currentSeat()))return;
        lock();
        room.send('bot').catch(e=>{busy=false;draw();if(e.status!==409)toast(e.message);});
      }else if(!panel.open){
        if(onMap()){
          const cmd=W.choose(world);
          if(cmd)worldCommand(cmd,true);
        }else{
          const cmd=AI.choose(s);
          if(cmd)perform(cmd,true);
        }
      }
    },delay/prefs.speed);
  }
  function who() {
    const a=R.active(s);
    if(!a) return s.winner===2?'Draw':'Battle over';
    if(auto) return 'Auto play';
    if(!humanSeat(currentSeat()))return 'CPU turn';
    if(s.config.mode==='hotseat') return 'Player '+(currentSeat()+1);
    return isHuman()?'Your turn':playingOnline()?'Rival’s turn':'Enemy turn';
  }
  function hint() {
    const a=R.active(s);
    if(!a) return 'Battle complete · Select a unit to inspect';
    if(spell) return D.spells[spell].name+' · Pick a marked '+(D.spells[spell].enemy?'enemy':'ally');
    if(auto) return 'Auto battle · Open the menu to take control';
    if(!isHuman()) return battlefieldName(a.side)+' commands the '+R.name(a);
    if(s.steps) return 'Strike an adjacent enemy or defend';
    if(R.def(a).range && !R.engaged(s,a)) return 'Select an enemy to shoot or a hex to move';
    if(R.def(a).range) return 'Engaged · Strike in melee or move away';
    return R.choices(s).attacks.size?'Select a marked foe to attack or a hex to move':'Select a highlighted hex to move';
  }
  function timeline() {
    if(s.winner!==null) return R.live(s).map(u=>({u,round:s.round}));
    const list=s.queue.map(id=>({u:s.units[id],round:s.round}));
    if(list.length<9 && s.round<R.LIMIT) {
      list.push(...R.initiative(s,s.round+1).map(id=>({u:s.units[id],round:s.round+1})));
    }
    return list.slice(0,9);
  }
  function draw() {
    const map=onMap();
    $('game').classList.toggle('busy',busy);
    $('game').classList.toggle('overland',map);
    $('arena').setAttribute('aria-label',map?'Adventure map':'Battlefield');
    $('field').hidden=$('dock').hidden=map;
    $('world-view').hidden=$('world-bar').hidden=!map;
    $('party-switch').hidden=true;
    ctrl('log').title=(map?'Adventure log':'Battle log')+' (L)';
    ctrl('log').setAttribute('aria-label',ctrl('log').title);
    audio.setScene(map?'world':'battle');
    setConnection();
    if(map){
      const local=world.config.mode==='hotseat';
      const seat=local?(W.isHuman(world,world.side)?world.side:lastViewer??humanSide()):humanSide();
      if(local&&lastViewer!==null&&seat!==lastViewer&&!finished()){
        show('handoff','Day '+world.day,'Player '+(seat+1),
          '<p class="intro">Pass the device to '+W.banner(seat,world).name+'.</p><div class="actions">'+btn('close-turn','Ready','primary')+'</div>',{fixed:true,small:true});
      }
      lastViewer=seat;
      return M.render(world,canPlay(),seat,controller);
    }
    const a=R.active(s);
    for(const i of [0,1]){
      const info=fighter(i),el=$('hero'+i);
      el.hidden=false;el.dataset.hero=i;
      const seat=W.battleSeat(s,i);
      const accent=world?W.banner(seat,world)?.color:D.factions[sideFaction(i)]?.color;
      el.style.setProperty('--accent',accent||D.factions[sideFaction(i)]?.color||D.factions[i]?.color||'');
      el.innerHTML=A.captain(i,controller(seat),s.mana[i],s.cast[i],s.capacity?.[i],info);
      el.title=s.neutral===i?troopBanner(i)+' · No spells':s.garrison===i?'Town guard · No spells':`${troopBanner(i)} · ${s.mana[i]} mana · ${s.cast[i]?'Spell cast':'Spell ready'}`;
      el.setAttribute('aria-label',info.name+', '+el.title);
    }
    $('round').textContent='Round '+s.round;
    $('whose-turn').textContent=who();
    $('whose-turn').className='side'+(a?.side??0);
    const u=a||R.live(s)[0];
    $('unit-info').innerHTML=u?`<span class="unit-art side${u.side}">${portrait(u)}<span class="count">${R.count(u)}</span></span>
      <span class="unit-details"><span class="unit-name">${R.name(u)}</span>${health(u)}${stats(u)}</span>`:'';
    if(u) {
      $('unit-info').title=`Inspect ${R.name(u)} (I)`;
      $('unit-info').setAttribute('aria-label',$('unit-info').title);
      $('unit-info').dataset.inspect=u.id;
    }
    $('queue').innerHTML=timeline().map(({u,round},idx,list)=>
      `<button aria-label="Round ${round}, ${R.name(u)}, ${R.count(u)}" class="order side${u.side}${idx===0 && a?' now':''}${idx && round!==list[idx-1].round?' next-round':''}" data-inspect="${u.id}">${portrait(u)}${u.waited && round===s.round?icon('hour'):''}</button>`
    ).join('');
    ctrl('book').disabled=!canPlay()||s.neutral===a?.side||s.garrison===a?.side;
    ctrl('wait').disabled=!canPlay()||!R.canWait(s);
    ctrl('defend').disabled=!canPlay();
    ctrl('retreat').hidden=!world;
    ctrl('retreat').disabled=!canPlay()||!W.retreatPlan(world,s);
    ctrl('book').classList.toggle('is-active',!!spell);
    $('cast-message').hidden=!spell;
    if(spell) $('cast-message').innerHTML=`<span>${D.spells[spell].name} · Choose ${D.spells[spell].enemy?'an enemy':'an ally'}</span><button data-do="cancel-spell">Cancel</button>`;
    F.render(s,canPlay(),spell,prefs.grid);
    F.hint(hint());
  }
  function lock() {
    busy=true;
    $('game').classList.add('busy');
    for (const key of ['book','wait','defend','retreat']) ctrl(key).disabled=true;
    F.clear();
    if(onMap()) {M.reset();$('go-town').disabled=true;$('ride-home').disabled=true;$('end-day').disabled=true;}
    spell=null;$('cast-message').hidden=true;
    clearTimeout(timer);
  }
  async function animate(events,before) {
    const last=events.find(e=>e.type==='strike'||e.type==='cast');
    if(last?.type==='cast') F.hint(`${battlefieldName(before.units[last.actor].side)} casts ${D.spells[last.spell].name}`);
    else if(last) F.hint(`${R.name(before.units[last.actor])} attack ${R.name(before.units[last.target])}`);
    else F.hint(s.history.at(-1)?.text||'');
    try{await F.playEvents(events,before,prefs.speed);}
    finally {
      busy=false;
      draw();
      if(s.winner!==null) return endBattle();
      if(events.some(e=>e.type==='retreat')) announce('The town guard holds the line',1700);
      else if(s.round!==before.round) announce(`Round ${s.round}`);
      else if(isHuman() && !auto && R.active(before)?.side!==R.active(s)?.side) audio.play('turn');
      waitForTurn();
    }
  }
  async function perform(cmd,computer=false) {
    if(onMap() || busy || panel.open || !town.hidden || !R.active(s) || (!computer && !canPlay())) return;
    if(playingOnline()) {
      lock();
      try {await room.send('command',{command:cmd});}
      catch(e){busy=false;draw();toast(e.message);}
      return;
    }
    const before=structuredClone(s);
    const events=W.battleOrder(world,s,cmd);
    if(!events) {toast('That order is unavailable.');return;}
    if(world && s.winner!==null) W.settle(world,s);
    lock();save();
    await animate(events,before);
  }
  function prepare() {
    closePanel(false);
    clearTimeout(timer);
    spell=null;auto=false;busy=false;
    $('banner').hidden=true;$('toast').hidden=true;
    F.reset();M.reset();
  }
  function start(options) {
    enterGame();prepare();
    const cfg={...options,seed:seed()};
    world=cfg.world?W.create(cfg):null;
    s=world?null:R.create(cfg);
    if(s&&cfg.town&&cfg.muster)s.muster=cfg.muster;
    rememberMode();save();draw();waitForTurn();
  }
  function rememberMode(){
    if(location.protocol==='file:'||!room.available()) {
      try{history.replaceState(null,'',location.href.split('#')[0]);}catch{/* A local file may disallow this. */}
    }
  }
  async function worldCommand(cmd,computer=false) {
    if(!onMap()||busy||panel.open||!town.hidden||!W.free(world)||(!computer&&!canPlay())) return;
    if(playingOnline()) {
      lock();
      try {await room.send('world',{command:cmd});}
      catch(e){busy=false;draw();toast(e.message);}
      return;
    }
    const before=structuredClone(world);
    const events=W.act(world,cmd);
    if(!events) {toast('That order is unavailable.');return;}
    lock();
    if(world.encounter) {
      const outcome=computer?W.resolveGuardians(world,AI.choose):null;
      if(outcome){s=outcome.state;events.push(outcome.event);}
      else s=W.battle(world);
    }
    save();
    await worldEffects(events,before);
  }
  async function worldEffects(events,before) {
    try {await M.play(events,before,prefs.speed);}
    finally {
      busy=false;
      if(world.encounter){closePanel(false);F.reset();}
      draw();
      if(finished()) return endBattle();
      if(onMap()&&before.side===world.side&&events.some(e=>e.type==='visit')&&canPlay()) return visitTown();
      const guardians=events.find(e=>e.type==='guardians');
      if(guardians&&events.some(e=>e.type==='travel'&&M.visible(e.path.at(-1))))toast(guardians.text);
      const dawn=events.find(e=>e.type==='dawn');
      if(dawn) announce(`Day ${world.day}${dawn.growth?' · New recruits':''}`);
      else if(events.some(e=>e.type==='turn')&&isHuman()) audio.play('turn');
      waitForTurn();
    }
  }
  function pickTown(ride=false,hall=false){
    if(!onMap()||!canPlay())return;
    const list=W.towns(world),hero=W.active(world);
    if(!list.length)return toast('Claim a town to recruit again.');
    if(list.length===1)return ride?M.rideHome(list[0].pos):visitTown(list[0].pos,hall);
    const paths=ride?W.routes(world):null;
    show('possessions','Your towns',ride?'Ride to town':hall?'Choose a command hall':'Manage a town',`
      <div class="town-list">${list.map(t=>{
        const visitor=W.visitor(world,world.side,t.pos);
        const steps=paths?.get(t.pos)?.length;
        const caption=visitor?W.leader(visitor).name+' at the gates':ride?steps==null?'Route blocked':steps+' steps':t.builtToday?'Built today':'Ready to build';
        return `<button data-town-pos="${t.pos}" ${ride&&(visitor&&visitor!==hero||steps==null)?'disabled':''}>
          <img src="${townArt(t.house)}" alt="">
          <span><b>${esc(t.name)}</b><small>${W.banner(t.house,world).name} · ${force(t.garrison)} stationed</small>
          <small>${caption}</small></span>${icon('arrow')}</button>`;
      }).join('')}</div><div class="actions">${btn('close','Back to map')}</div>`);
    for(const el of panel.querySelectorAll('[data-town-pos]'))el.onclick=()=>{
      const pos=Number(el.dataset.townPos);
      closePanel(false);
      if(ride)M.rideHome(pos);else visitTown(pos,hall);
    };
  }
  function visitTown(pos,openHall=false) {
    if(!onMap()||!canPlay()||!town.hidden)return;
    const side=world.side,t=W.town(world,side,pos);
    if(!t)return;
    const f=W.faction(t.house,world);
    closePanel(false);clearTimeout(timer);M.reset();
    town.hidden=false;$('game').inert=true;audio.setScene('town');
    const factions=D.factions.slice();
    factions[f]={...W.banner(t.house,world),name:t.name};
    townCleanup=root.BannerTown.open(town,{
      mode:'world',human:f,units:D.units,factions,
      visit:W.visit(world,side,t.pos),commanders:W.offers(world,side,t.pos),
      garrison:W.garrison(world,side,t.pos),openHall,
      onCommit(plan,hires,garrison,foreignGarrison){
        resetTown();
        worldCommand({type:'town',pos:t.pos,plan,hires,garrison,foreignGarrison});
      },
      onCancel(){resetTown();draw();waitForTurn();}
    });
  }
  function resumeMap() {
    if(!world || !world.encounter?.resolved || world.winner!==null) return;
    if(playingOnline()) {
      room.send('return').catch(e=>toast(e.message));
      return;
    }
    if(W.leaveBattle(world)) {
      s=null;prepare();save();draw();if(finished())endBattle();else waitForTurn();
    }
  }

  function closePanel(resume=true) {
    if(panel.open) panel.close();
    modal='';
    if(resume) waitForTurn();
  }
  function show(id,kicker,title,body,opts={}) {
    clearTimeout(timer);F.clear();
    if(onMap()) M.reset();
    modal=id;
    panel.className='panel '+id+(opts.wide?' wide':'')+(opts.small?' small':'');
    panel.innerHTML=`<div class="panel-interior">
      ${opts.fixed?'':`<button class="close" data-do="close" aria-label="Close">${icon('close')}</button>`}
      <div class="panel-heading">${kicker?`<p class="kicker">${kicker}</p>`:''}
        <h1 id="panel-title">${title}</h1>${A.ornament()}
      </div>
      ${body}
    </div>`;
    if(!panel.open) panel.showModal();
    panel.scrollTop=0;
    // WebKit may jump to an offscreen primary button even with preventScroll.
    // Start long panels at their heading so the opening content stays visible.
    const heading=panel.querySelector('#panel-title');
    const long=panel.scrollHeight>panel.clientHeight+1;
    if(long)heading.tabIndex=-1;
    const focus=long?heading:panel.querySelector('[autofocus],.primary:not(:disabled)')||panel.querySelector('button:not(:disabled)');
    focus?.focus({preventScroll:true});
  }
  function btn(action,text,style='',disabled=false) {
    return `<button data-do="${action}" class="btn ${style}" ${disabled?'disabled':''}>${text}</button>`;
  }
  function toggle(key,label) {
    return `<button class="toggle" data-toggle="${key}" aria-pressed="${prefs[key]}">${label}<span><i></i></span></button>`;
  }
  function menu() {
    if(busy) return;
    const online=playingOnline(),ended=finished(),map=onMap();
    const other=storage.read(world?'battle-v1':'adventure-v2');
    const title=map?W.board(world).name:D.maps[s.config.map].name;
    show('menu','Fantasy Skirmish','Bannerfall',`
      <p class="menu-sub">${title} &nbsp; · &nbsp; ${online?'Private match':config().mode==='hotseat'?(world?.config.humans.length||2)+' local players':'Solo'}${map?` &nbsp; · &nbsp; ${limitLabel(W.limit(world))}`:''}</p>
      <div class="menu-buttons">
        ${btn('close',map?'Return to map':ended?'View battlefield':'Resume battle','primary')}
        ${online?btn('room',icon('link')+' Match details'):`<div class="pair">${btn('setup','New game')}${btn(world?'quick':'adventure',world?'Quick battle':'Overworld')}</div>`}
        ${!online && other && (world?other.winner:other.world?.winner)===null?btn('resume-other',world?'Continue quick battle':'Continue overworld'):''}
        ${online?'':'<div class="pair">'+btn('host',icon('link')+' Private match')+btn('title','Title screen')+'</div>'}
        <div class="pair">${btn('help','How to play')}${btn('log',map?'Adventure log':'Battle log')}</div>
        ${ended?btn('results',map?'Match results':'Battle results'):online?(!world?.players[humanSide()].defeated&&(map||s.seats?.includes(humanSide())||!world)?btn('surrender','Concede match','danger'):''):!map&&config().mode==='solo'?btn('auto',icon('auto')+(auto?' Take control':' Auto battle')):''}
      </div>
      <div class="option-row">${toggle('sound','Sound')}${toggle('music','Music')}${toggle('grid','Grid')}</div>
      <div class="speed-controls"><span>Game speed</span>${[1,1.7,3].map((n,i)=>`<button data-speed="${n}" aria-pressed="${prefs.speed===n}">${['1×','1.7×','3×'][i]}</button>`).join('')}
      ${document.fullscreenEnabled?`<button data-do="fullscreen" title="Fullscreen" aria-label="Fullscreen">${icon('expand')}</button>`:''}</div>`,{small:true});
  }

  function help(back=modal==='menu',map=onMap()) {
    const cap=world?W.limit(world):null;
    const limitRule=cap===null?'Adventure matches default to no day limit, or an optional 42, 70 or 112 day limit.':
      Number.isFinite(cap)?`The day limit for this match is ${cap} days.`:'This match has no day limit.';
    const rules=map?[
      ['crown','Last banner standing',`A banner falls when it has no towns and no field commanders left. ${limitRule}`],
      ['wing','Ride out','Choose a destination to travel. Tap twice on touchscreens. Drag larger maps, zoom with the wheel and click the overview to jump.'],
      ['crown','Capture towns','Enter a town to claim it. Defeat any guards first. You keep its buildings and recruit its local troops. Independent towns stay unchanged until claimed. Each town earns 500 gold a day.'],
      ['shield','Manage town','Open Town from anywhere. Build or expand once per town each day. Troops restock weekly. Ride home to refill mana and move troops between a commander and four garrison slots.'],
      ['star','Hire commanders','Open the Command hall in an empty town. Your hire arrives inside with troops. Ride out before hiring another there. Use the small portraits to switch commanders.'],
      ['link','Transfer troops','Select an adjacent friendly commander to trade. Move the sliders to divide each stack. Each leader must keep at least one troop.'],
      ['eye','Fog of war','Towns reveal four tiles around them and commanders reveal five. Black ground is unexplored. Grey ground shows landmarks as you last saw them. Computer players have the same sight limits.'],
      ['eye','Explore','Chests yield 550 gold. Mines add 250 per day until captured. A windmill grants 3 steps once per week. Fight shrine wardens for gold and a relic.'],
      ['shield','Guarded rewards','Wild monsters stay at their post. Defeat them to claim the treasure, mine or town. Survivors guard the site until another challenger wins.'],
      ['sword','Start a battle','Choose a rival commander and ride to their position. Review both armies before engaging. Survivors and remaining mana carry over after combat.'],
      ['hour','End your turn','End turn passes control for all your commanders. After everyone acts, you collect income and each hero recovers 2 mana.']
    ]:[
      ['hex','Take the field','Destroy every enemy stack. Each portrait in the turn order represents one stack. The number at its feet is the number of creatures still fighting.'],
      ['wing','Move','The gold marker shows the active stack. Choose a highlighted hex to move. Movement ends its turn unless it lands next to an enemy. Then strike or defend.'],
      ['sword','Attack','Choose a marked enemy to approach and attack in one order. Hover first to see damage and retaliation. On touchscreens, tap once to preview and again to confirm.'],
      ['bow','Pin a shooter','Archers and casters can shoot across the board. Distant shots lose power. An adjacent opponent forces them to fight in melee or move away.'],
      ['shield','Guard and counter','Defend to take 40% less troop damage until your next turn. Most stacks retaliate once per round, at 75% power. Ranged attacks avoid retaliation.'],
      ['hour','Wait','Delay a turn until other stacks act. Waiting troops act in reverse order. The side that wins initiative ties changes each round. After 30 rounds, the battle is a draw.'],
      ['star','Cast a spell','Your commander may spend mana once per round. Casting leaves the active troop free to act. In quick battles you start with 15 mana. In the overworld, mana carries over.'],
      ['left','Retreat','On your turn in an overworld battle, withdraw your commander to the Command hall. Each surviving stack keeps 75%, rounded to the nearest troop. Any town garrison stays to fight.'],
      ['eye','Inspect','Select any portrait, right-click a troop, or select a friendly stack to see its abilities and current status.']
    ];
    show('help','Field manual','How to play',`<div class="rule-grid">${rules.map(([i,t,desc])=>`<section><h3>${icon(i)}${t}</h3><p>${desc}</p></section>`).join('')}</div>
      <p class="keyboard">${map?'T &nbsp;Town &nbsp;·&nbsp; E &nbsp;End turn &nbsp;·&nbsp; I &nbsp;Commander':'S &nbsp;Spells &nbsp;·&nbsp; W &nbsp;Wait &nbsp;·&nbsp; D &nbsp;Defend &nbsp;·&nbsp; R &nbsp;Retreat &nbsp;·&nbsp; I &nbsp;Inspect'} &nbsp;·&nbsp; L &nbsp;Log &nbsp;·&nbsp; M &nbsp;Sound &nbsp;·&nbsp; Esc &nbsp;Menu</p>
      <div class="actions">${btn(map?'battle-help':'map-help',map?'Battle rules':'Overworld rules')}${btn(back?'menu':'close',back?'Back to menu':onMap()?'Return to map':'Return to battle','primary')}</div>`,{wide:true});
  }
  function log() {
    const fromMenu=modal==='menu',map=onMap(),done=finished();
    const rows=[...(map?world:s).history].filter(row=>!map||row.side===M.viewer()).reverse();
    const key=map?'day':'round';
    show('log',map?W.board(world).name:D.maps[s.config.map].name,map?'Adventure log':'Battle log',`
      <div class="log-list">${rows.length?rows.map((row,i)=>`${i===0||rows[i-1][key]!==row[key]?`<h3>${map?'Day':'Round'} ${row[key]}</h3>`:''}<p class="side${row.side}">${esc(row.text)}</p>`).join(''):`<p class="empty">${map?'The road awaits. Travels and discoveries will appear here.':'The armies stand ready. Battle events will appear here.'}</p>`}</div>
      <div class="actions">${btn(done?'results':fromMenu?'menu':'close',done?'Results':fromMenu?'Back to menu':map?'Return to map':'Return to battle','primary')}</div>`);
  }
  function inspect(id) {
    if(busy) return;
    const u=s.units[id];
    if(!u || !u.hp) return;
    const d=R.def(u);
    const artStatus=A.status(u);
    const ruleStatus=typeof R.status==='function'?R.status(u):'';
    const extra=[artStatus,ruleStatus&&!artStatus.includes(ruleStatus)&&ruleStatus,R.protectedByGuard(s,u)&&'Shield wall',d.range && R.engaged(s,u)&&'Pinned'].filter(Boolean).join(' · ');
    show('inspect',troopBanner(u.side)+' &nbsp;·&nbsp; '+d.role,d.name,`
      <div class="inspect-art side${u.side}"><img src="assets/sprites/${d.key}.webp" alt="${d.name}"><span class="stack-n">×${R.count(u)}</span></div>
      <div class="inspect-health">${health(u)}</div>
      <div class="inspect-grid">${[['Health each',d.hp],['Damage each',d.damage],['Armor',d.armor+'%'],['Movement',R.speed(u)],['Initiative',d.initiative],['Counters left',u.replies]].map(([k,v])=>`<div>${k}<b>${v}</b></div>`).join('')}</div>
      <p class="trait"><b>${d.trait}</b> ${d.description}</p>
      ${extra?`<p class="emphasis">${extra}</p>`:''}
      <div class="actions">${btn('close','Return to battle','primary')}</div>`,{small:true});
  }
  function hero(side) {
    if(onMap()){
      const h=W.active(world,side);
      const seen=h&&M.visible(h.pos)?h:W.party(world,side).find(u=>M.visible(u.pos));
      if(seen) journey.details(seen.id);
      else if(side!==M.viewer())toast('No commander in sight.');
      else if(side===world.side && canPlay()) M.goTown();
      return;
    }
    const f=fighter(side),neutral=s.neutral===side||s.garrison===side;
    const army=s.units.filter(u=>u.side===side&&u.hp);
    show('hero-details',troopBanner(side)+' &nbsp;·&nbsp; '+controller(W.battleSeat(s,side)),f.name,`
      <img class="captain-art" src="${f.portrait}" alt="">
      <p class="emphasis"><i class="gem"></i> &nbsp; ${s.mana[side]} / ${s.capacity?.[side]??D.maxMana} mana</p>
      <p>${neutral?'These defenders have no spellbook.':s.cast[side]?'A spell was cast this round.':s.mana[side]<3?'No spells affordable.':'May cast one spell this round.'}</p>
      <div class="army-line">${army.map(u=>`<button data-inspect="${u.id}" title="${R.name(u)}" aria-label="Inspect ${R.name(u)}">${portrait(u)}<b>${R.count(u)}</b></button>`).join('')}</div>
      <div class="actions">${btn(!neutral&&canPlay()&&R.active(s)?.side===side?'book':'close',!neutral&&canPlay()&&R.active(s)?.side===side?'Spellbook':'Return to battle','primary')}</div>`,{small:true});
  }
  const money=n=>n.toLocaleString('en-US')+' gold';
  const force=counts=>counts.reduce((v,n)=>v+n,0);
  function reviewRetreat(){
    if(onMap()||!world||!canPlay())return;
    const plan=W.retreatPlan(world,s);
    if(!plan)return toast('Only a commander with surviving troops can retreat.');
    const {survivors,troops,id,side,cost,reserve}=plan, captain=commander(id,world);
    const atRisk=world.encounter.fortified && world.encounter.attack!==plan.flank;
    const consequence=force(reserve)?'Your town guard stays to defend the gates.':atRisk?
      'The enemy will take this town.':
      'Your opponent will hold the field.';
    const homeless=W.towns(world,side).length<=(atRisk&&!force(reserve)?1:0);
    const fatal=homeless&&W.party(world,side).length===1;
    const offer=fatal?'You will lose your last field commander and have no towns left. This eliminates your banner.':
      (homeless?'Claim a town, then rehire ':'Rehire ')+captain.name+' in the Command hall for '+money(cost)+'.';
    show('retreat','Leave the battlefield','Retreat with '+captain.name+'?',`
      <p class="intro">${consequence} <b>${offer}</b></p>
      <div class="returning-army">
        <div class="returning-label"><span>Troops</span><span>Now</span><span></span><span>Return</span></div>
        ${survivors.map((n,i)=>{
          if(!n)return '';
          const u=W.unit(side,i,world);
          return `<div class="returning-stack">
            <span>${portrait(u)}${R.def(u).name}</span><b>${n}</b>${icon('arrow')}<b>${troops[i]}</b>
          </div>`;
        }).join('')}
      </div>
      <p class="note">Desertion costs 25% of each surviving stack. Troops returning are rounded to the nearest whole unit. Mana and relics stay with your commander.</p>
      <div class="actions">${btn('close','Keep fighting','primary')}${btn('withdraw','Retreat','danger')}</div>`,{small:true});
  }
  function book() {
    if(onMap()||!canPlay()||s.neutral===R.active(s).side||s.garrison===R.active(s).side) return;
    const a=R.active(s), side=a.side;
    const line=s.cast[side]?'Already cast this round.':s.mana[side]<3?'You have too little mana left.':'One spell each round. Your troop still acts.';
    show('book',`${battlefieldName(side)} &nbsp; · &nbsp; ${s.mana[side]} / ${s.capacity?.[side]??D.maxMana} mana`,'Spellbook',`
      <p class="menu-sub">${line}</p>
      <div class="spell-grid">${Object.entries(D.spells).map(([key,sp])=>{
        const valid=R.spellTargets(s,key).length;
        const why=s.cast[side]?'Cast this round':s.mana[side]<sp.cost?'Need more mana':key==='mend'?'No injured allies':'No valid targets';
        return `<button data-spell="${key}" ${valid?'':'disabled'} class="spell-choice">
          <img src="assets/icons/${key}.webp" alt=""><span><b>${sp.name}</b><span>${sp.description}</span>
          ${valid?'':`<em>${why}</em>`}</span><strong><i class="gem"></i> ${sp.cost}</strong></button>`;
      }).join('')}</div>
      <div class="actions">${btn('close','Return to battle')}</div>`);
  }
  function cancelSpell() {spell=null;draw();}

  function segments(key,items) {
    return `<div class="segments">${items.map(([value,label])=>`<button data-choice="${key}" data-value="${value}" aria-pressed="${String(draft[key])===String(value)}">${label}</button>`).join('')}</div>`;
  }
  const seatKey=()=>onlineLaunch?'onlineSeats':'localSeats';
  function rosterSeats(map){
    const primary=draft.human;
    const list=draft[seatKey()]??(onlineLaunch||draft.mode==='hotseat'?[primary,primary===0?1:0]:[primary]);
    return [...new Set([primary,...list.filter(i=>i>=0&&i<map.players)])];
  }
  function chooseSeats(map,n){
    const order=[...new Set([...rosterSeats(map),...Array.from({length:map.players},(_,i)=>i)])];
    draft[seatKey()]=order.slice(0,n);
  }
  function setup(online=false) {
    onlineLaunch=online;
    const adventure=draft.world;
    const limits=dayLimits();
    if(!limits.includes(draft.dayLimit))draft.dayLimit=0;
    const map=W.mapFor(adventure?draft.realm:'vale');
    if(draft.human>=map.players)draft.human%=2;
    const many=map.players>2;
    const humans=rosterSeats(map),n=humans.length;
    const factions=draftFactions(map.players);
    const previewCfg={world:adventure,realm:map.id,factions};
    const noSide=!many&&draft.mode==='hotseat'&&!online;
    const label=online&&(!many||n>1)?'Create invite':adventure?'Start adventure':draft.town?'Enter town':'Start battle';
    const maps=adventure?`<div class="realm-picker">
      <h3>Adventure map</h3>
      ${W.maps.map(m=>`<button class="realm-entry" data-choice="realm" data-value="${m.id}" aria-pressed="${map.id===m.id}">
        <img src="${m.id==='vale'?'assets/world/valley.webp':'assets/terrain/'+m.id+'-map.webp'}" alt="">
        <span><b>${m.name}</b><small>${m.players} players &nbsp; · &nbsp; ${m.cols} × ${m.rows}</small></span>
      </button>`).join('')}
      <p class="setup-note">${map.description}</p>
    </div>`:'';
    const seatGrid=many?`<div class="seat-count">
      <h3>Human players</h3>
      <select id="human-count" aria-label="Human players">${Array.from({length:map.players},(_,i)=>`<option value="${i+1}" ${n===i+1?'selected':''}>${i+1} human${i?'s':''}${i+1<map.players?' · '+(map.players-i-1)+' CPU':' · All human'}</option>`).join('')}</select>
      </div>
      <div class="seat-grid${map.players>4?' many-seats':''}">
        ${map.homes.map((_,i)=>{
          const f=seatBanner(i,previewCfg,null),chosen=draft.human===i,person=humans.includes(i);
          return `<div class="seat-choice side${i} ${chosen?'mine':''}"${f.color?` style="--accent:${f.color}"`:''}>
            <div class="seat-main">
              <button class="leader-choice" data-choice="human" data-value="${i}" aria-label="Play as ${esc(f.name)}" aria-pressed="${chosen}" title="Play as ${esc(f.hero)}">
                <img src="${f.portrait}" alt=""><span><b>${esc(f.name)}</b><small>${esc(f.hero)}</small></span>
              </button>
              <button class="seat-toggle" data-seat="${i}" ${chosen?'disabled':''} aria-label="${esc(f.name)} human player" aria-pressed="${person}" title="${chosen?'Your banner':'Switch between human and computer'}">${chosen?'You':person?online?'Guest':'P'+(i+1):'CPU'}</button>
            </div>
            ${factionSelect('data-faction-seat',i,factions[i],f.name+' faction')}
          </div>`;
        }).join('')}
      </div>
      <p class="setup-note">Choose a portrait to play that seat. Pick each army’s faction below its portrait. Switch other banners between ${online?'guests':'local players'} and the computer.</p>`:
      `${online?'<p class="intro">Choose your seat and faction. Your guest commands the other army.</p>':
        `<div class="setting"><h3>Opponent</h3>${segments('mode',[['solo','Computer'],['hotseat','Local player']])}</div>`}
        <div class="factions ${noSide?'no-choice':''}">${[0,1].map(i=>{
          const fid=factions[i],f=D.factions[fid]||D.factions[0],chosen=!noSide&&draft.human===i;
          const role=noSide?'P'+(i+1):draft.human===i?'You':online?'Guest':'CPU';
          return `<div class="duel-seat side${i}${chosen?' mine':''}" style="--accent:${f.color}">
            <button class="duel-pick" data-choice="human" data-value="${i}" aria-pressed="${chosen}" ${noSide?'disabled':''}>
              <img src="${f.portrait}" alt=""><span><b>${esc(f.name)}</b><small>${esc(f.hero)} · ${role}</small></span>
              ${chosen?icon('check'):''}
            </button>
            <div class="seat-faction duel-faction" style="--faction-accent:${f.color}">
              <select class="faction-select" data-faction-seat="${i}" aria-label="${role==='You'?'Your':role} faction">${factionOptions(fid)}</select>
            </div>
          </div>`;
        }).join('')}</div>`;
    show('setup','Bannerfall',online?'Private match':'New game',`
      <div class="setup-form ${adventure?'with-realms':''}">
        <div class="setting play-type"><h3>Game</h3>${segments('world',[[true,'Overworld'],[false,'Quick battle']])}</div>
        ${maps}
        <div class="match-options">
          ${seatGrid}
          ${(many?n<map.players:!online&&!noSide)?`<div class="setting ai-level"><h3>Difficulty</h3>${segments('difficulty',[['easy','Apprentice'],['normal','Veteran'],['hard','Master']])}</div>`:''}
          ${adventure?`<div class="setting day-limit"><h3>Day limit</h3>${segments('dayLimit',limits.map(n=>[n,n?n+' days':'Unlimited']))}</div>
          <p class="setup-note day-note">${draft.dayLimit?`Ends in a draw after day ${draft.dayLimit} if multiple banners remain.`:'No day limit. Play until one banner stands.'}</p>`:`<div class="setting"><h3>Armies</h3>${segments('town',[[false,'Ready-made'],[true,'Build towns']])}</div>
          <p class="setup-note">${draft.town?'Build up to four troop buildings, then recruit an army with 5,000 gold.':'Both sides deploy with six battle-ready stacks.'}</p>`}
          <h3>${adventure?'Duel battlefield':'Battlefield'}</h3>
          <div class="maps">${Object.entries(D.maps).map(([id,m])=>`<button data-choice="map" data-value="${id}" aria-pressed="${draft.map===id}"><img src="assets/battlefields/${id}.webp" alt=""><span>${m.name}</span></button>`).join('')}</div>
          <p class="setup-note centered">${D.maps[draft.map].description}</p>
        </div>
      </div>
      <div class="actions">${btn('menu','Back')}${btn('start',label+' '+icon('arrow'),'primary')}</div>`,{wide:true});
    const count=$('human-count');
    if(count)count.onchange=()=>{
      const top=panel.scrollTop;
      chooseSeats(map,Number(count.value));setup(onlineLaunch);panel.scrollTop=top;
      $('human-count').focus({preventScroll:true});
    };
  }
  function resetTown() {
    townCleanup?.();townCleanup=null;town.hidden=true;
    $('game').inert=!launch.hidden;
    audio.setScene(onMap()?'world':'battle');
  }
  function openTown(cfg,online=false) {
    closePanel(false);clearTimeout(timer);F.clear();
    town.hidden=false;$('game').inert=true;audio.setScene('town');
    const cultures=configFactions(cfg,2);
    const factions=cultures.map(f=>D.factions[f]);
    const units=cultures.map(f=>D.units[f]);
    townCleanup=root.BannerTown.open(town,{
      mode:online?'online':cfg.mode,human:cfg.human,factions,units,cultures,
      onStart(armies,plans){
        resetTown();
        if(online){
          room.send('recruit',{army:armies[cfg.human],plan:plans[cfg.human]}).catch(e=>{musterKey='';connectionError(e.message);});
        } else start({...cfg,factions:cultures,armies,muster:armies.map((a,i)=>root.BannerMatch.muster(cultures[i],a,plans[i]))});
      },
      onCancel(){
        resetTown();
        if(online) {musterKey='';confirmLeave();}
        else setup(false);
      }
    });
  }
  function begin() {
    const map=W.mapFor(draft.world?draft.realm:'vale');
    const many=map.players>2;
    const humans=many?rosterSeats(map):onlineLaunch||draft.mode==='hotseat'?[0,1]:[draft.human];
    const mode=humans.length>1?'hotseat':'solo';
    const dayLimit=dayLimits().includes(draft.dayLimit)?draft.dayLimit:0;
    const factions=draftFactions(map.players);
    const cfg={...draft,mode,humans,factions,town:!draft.world&&draft.town,first:!many&&mode==='hotseat'?0:draft.human};
    if(cfg.world)cfg.dayLimit=dayLimit;
    else delete cfg.dayLimit;
    if(onlineLaunch) {
      show('pending','Private match','Preparing invitation','<p class="intro">Connecting to the match host…</p>',{fixed:true,small:true});
      const options={...cfg,mode:'online',first:cfg.human};
      if(onlineLaunch==='code'){
        room.useCode();
        connect(options);
      }else room.create(options).catch(e=>connectionError(e.message));
    } else if(cfg.town) openTown(cfg);
    else start(cfg);
  }
  function endBattle() {
    auto=false;
    const outcome=world&&world.winner!==null?world:s;
    const winner=outcome.winner;
    const seat=outcome===world?winner:W.battleSeat(s,winner);
    const won=seat===humanSide()||config().mode==='hotseat'&&humanSeat(seat);
    audio.play(outcome.reason==='draw'?'round':won?'victory':'defeat');
    results();
  }
  function results() {
    if(!finished())return;
    const online=playingOnline(),map=onMap();
    const final=!world||world.winner!==null;
    const result=world&&final?world:s;
    const winner=result.winner,draw=result.reason==='draw',local=config().mode==='hotseat';
    const name=draw?'':final?(world?W.banner(winner,world).name:(D.factions[sideFaction(winner)]||W.banner(winner)).name):battlefieldName(winner);
    const seat=final?winner:W.battleSeat(s,winner);
    const spectator=!final&&!s.seats?.includes(humanSide());
    const departure=!final&&!map&&s.reason==='retreat'?s.withdrawals.at(-1):null;
    const title=departure?'Retreat':draw?'Draw':local||spectator?name+' wins':seat===humanSide()?'Victory':'Defeat';
    const shrine=world?.encounter?.kind==='shrine',attacker=world?.encounter?.attack;
    let reason=draw?'The armies fought to a standstill.':name+' holds the field.';
    if(departure){
      const officer=commander(departure.id,world);
      reason=`${officer.name} escaped with ${force(departure.troops)} troops after desertion. Rehire in the Command hall for ${money(officer.cost)}.`;
      if(world.players[departure.side].defeated)reason=officer.name+' withdrew without a town to return to. The banner has fallen.';
      if(!world.players[departure.side].defeated&&!W.towns(world,departure.side).length)reason+=' Claim a town first.';
      if(world.encounter.kind==='monster')reason+=' The surviving guards still protect the site.';
      else if(world.encounter.fortified && winner===attacker)reason+=' The enemy took the town.';
    }else if(result.reason==='concede') reason=name+' accepts the surrender.';
    else if(world && final){
      const cap=W.limit(world);
      reason=draw?(Number.isFinite(cap)?`No banner prevailed within ${cap} days.`:'No banner prevailed.'):name+' holds the realm. No rival towns or field commanders remain.';
    }else if(world?.encounter?.kind==='monster'&&!draw){
      const guarded=W.siteAt(world,world.encounter.pos);
      const prize=guarded?.kind==='town'?'claimed '+guarded.name+'.':guarded?.kind==='mine'?'claimed a mine worth 250 gold per day.':'collected the chest and 550 gold.';
      reason=winner===attacker?battlefieldName(attacker)+' defeated the guards and '+prize:'The surviving guards still protect the site.';
    }else if(shrine&&!draw){
      reason=winner===attacker?battlefieldName(attacker)+' won a relic, 800 gold and 4 more maximum mana.':'The shrine stands. '+battlefieldName(attacker)+' fell in battle.';
    }else if(world&&!draw){
      reason=world.encounter.fortified&&winner===attacker?
        battlefieldName(attacker)+' took '+W.siteAt(world,world.encounter.pos).name+'.':
        battlefieldName(1-winner)+' fell in battle.';
    }
    const art=draw?'':departure?commander(departure.id,world).portrait:final&&world?(W.active(world,winner)?W.leader(W.active(world,winner)).portrait:W.banner(winner,world).portrait):fighter(winner).portrait;
    const label=map?`${W.board(world).name} &nbsp; · &nbsp; Day ${world.day}`:`${D.maps[s.config.map].name} &nbsp; · &nbsp; Round ${s.round}`;
    const voted=online && packet.agreed?.[packet.you];
    let rematchHtml='';
    if(final){
      const n=world?.players.length||2;
      const cfg=online?packet.config:config();
      if(!online){
        const key=(world?'w':'b')+'-'+cfg.seed+'-'+result.actions;
        if(rematchKey!==key||rematchFactions?.length!==n){
          rematchKey=key;rematchFactions=configFactions(cfg,n);
        }
      }
      const nextFactions=online?configFactions(cfg,n):rematchFactions;
      const host=online&&room.isHost();
      rematchHtml=`<div class="rematch-factions">
        <p class="rematch-heading">Rematch factions</p>
        <div class="rematch-grid${n>4?' many-seats':''}">${nextFactions.map((fid,i)=>{
          const who=controller(i);
          const seatTitle=n>2?(seatBanner(i,cfg,world).name+' · '+who):who;
          const editable=!online||i===packet.you||(host&&!cfg.humans.includes(i));
          return `<div class="rematch-seat side${i}">
            <span class="rematch-label">${esc(seatTitle)}</span>
            ${editable?factionSelect(online?'data-lobby-faction':'data-rematch-faction',i,fid,seatTitle+' faction'):factionTag(fid)}
          </div>`;
        }).join('')}</div>
      </div>`;
    }
    show('results',label,title,`
      ${draw?'':`<img class="captain-art" src="${art}" alt="">`}
      <p class="intro">${reason}</p>
      ${final?root.BannerMatch.render(world,s):''}
      ${map?'':root.BannerCasualties.render(s)}
      ${rematchHtml}
      ${online&&packet.agreed?.some((ready,i)=>ready&&i!==packet.you)?'<p class="emphasis">Rematch votes · '+packet.agreed.filter(Boolean).length+' / '+packet.config.humans.length+'</p>':''}
      <div class="actions">${btn('log',map?'Adventure log':'Battle log')}${final?btn(online?'leave':'setup',online?'Leave':'New game')+btn('rematch',voted?'Waiting…':'Rematch','primary',voted):btn('return-map','Return to map','primary')}</div>`,{wide:final});
  }

  function rosterGrid(rows,opts={}){
    const actionable=typeof opts==='boolean'?opts:!!opts.actionable;
    const cfg=opts?.cfg||null,w=opts?.w||null;
    return `<div class="banner-grid">${rows.map(({side,status,sub,action,control,disabled=false})=>{
      const b=seatBanner(side,cfg,w);
      const tag=actionable?'button':'div';
      const style=b.color?` style="--accent:${b.color}"`:'';
      return `<${tag} class="banner-row side${side}${control?' has-control':''}"${style} ${actionable?'data-focus-seat="'+side+'"':''} ${disabled?'disabled':''}>
        <div class="banner-main">
          <img src="${b.portrait}" alt="">
          <span><b>${side+1} · ${esc(b.name)}</b><small>${sub}</small></span>
          <strong>${status}</strong>${action||''}
        </div>${!actionable&&control?`<div class="banner-control">${control}</div>`:''}</${tag}>`;
    }).join('')}</div>`;
  }
  function scouted(side){
    return W.towns(world,side).find(t=>M.visible(t.pos))?.pos??W.party(world,side).find(u=>M.visible(u.pos))?.pos;
  }
  function standings(){
    if(!onMap())return;
    const map=W.board(world);
    const rows=world.players.map((p,side)=>{
      const count=W.party(world,side).length,own=side===M.viewer();
      const fac=D.factions[W.faction(side,world)]?.name;
      const detail=p.defeated?'Eliminated':!own?(scouted(side)!=null?'In sight':'Out of sight'):count+' commander'+(count===1?'':'s')+' · '+W.towns(world,side).length+' towns';
      return {side,status:p.defeated?'Fallen':world.side===side?'Turn':controller(side),
        sub:fac?`${esc(fac)} · ${detail}`:detail,
        disabled:p.defeated||scouted(side)==null};
    });
    const cap=W.limit(world);
    const kicker=Number.isFinite(cap)?`Day ${world.day} of ${cap}`:`Day ${world.day} · Unlimited`;
    show('standings',kicker,map.name,`
      <p class="intro">Select a banner to find a town or commander in sight. ${Number.isFinite(cap)?`The last banner standing within ${cap} days wins.`:'The last banner standing wins.'}</p>
      ${rosterGrid(rows,{actionable:true,cfg:world.config,w:world})}
      <div class="actions">${btn('close','Return to map','primary')}</div>`,{wide:true});
  }
  function host() {
    if(room?.isHost()) return setup(room.isDirect()?'code':true);
    show('hosting','Online play','Private match',`
      <p class="intro">Invite a friend with a private link. On larger maps, mix guests and computer players. Keep the host tab open while you play.</p>
      <div class="actions">${btn('host-code',icon('crown')+' Host a match','primary')}</div>
      <form id="join-form">
        <label for="match-code">Join a friend</label>
        <div class="join-line"><input id="match-code" class="invite-link" autocomplete="off" spellcheck="false" placeholder="Paste a code or invite link" maxlength="512" required>
          <button type="submit" class="btn">Join</button></div>
        <p role="alert" id="code-warning"></p>
      </form>
      <p class="note">Direct matches use PeerJS to connect your browsers. Your opponent may see your network address.</p>
      <div class="actions">${btn('host-guide',icon('link')+' Other hosting options')}</div>`);
    $('join-form').addEventListener('submit',e=>{
      e.preventDefault();
      const code=$('match-code').value.trim();
      try{
        if(!code)throw new Error('Paste a match code to join.');
        room.useCode(code);
        connect();
      }catch(error){$('code-warning').textContent=error.message;}
    });
  }
  function openInvitation(code){
    if(!root.BannerDirect.decode(code)){host();$('code-warning').textContent='This link looks incomplete. Ask the host for a fresh link.';return;}
    const arts=playable().map(f=>D.factions[f]).filter(Boolean);
    const mid=Math.ceil(arts.length/2);
    const artHtml=arts.slice(0,mid).map(f=>`<img class="captain-art" alt="${esc(f.name)}" src="${f.portrait}">`).join('')
      +icon('sword')
      +arts.slice(mid).map(f=>`<img class="captain-art" alt="${esc(f.name)}" src="${f.portrait}">`).join('');
    show('invitation','Bannerfall','A private challenge',`
      <div class="invite-art${arts.length>2?' four-up':''}">${artHtml}</div>
      <p class="intro">A friend has invited you to a private match. Keep this tab open while you play.</p>
      <p class="note">Joining connects your browser to the host via PeerJS. Your opponent may see your network address.</p>
      <div class="actions">${btn('close','Play solo')}<button class="btn primary" id="accept-invite">Join match</button></div>`,{small:true});
    $('accept-invite').addEventListener('click',()=>{
      room.useCode(code);
      connect(undefined,true);
    });
  }
  function inviteControls(value) {
    const url=room.inviteURL(value);
    return `<input readonly class="invite-link" aria-label="Private match link" value="${esc(url)}">
      <p class="note">${room.isDirect()?'Keep this tab open. You can also send the code to a player who already has Bannerfall.':'Keep the host window open. Each guest joins with a separate browser.'}</p>
      <div class="actions">${packet.phase==='waiting'?btn('cancel-room','Cancel match'):btn('close','Back to game')}${room.isDirect()?btn('copy-code','Copy code'):''}${btn('copy',icon('link')+' Copy link','primary')}</div>`;
  }
  function hostGuide() {
    show('hosting','Online play','Invite by link',`
      <div class="instructions">
        <p><b>1.</b> On your Windows PC, open <strong>Host Private Match.cmd</strong> in the Bannerfall folder.</p>
        <p><b>2.</b> In the browser it opens, choose a battlefield and create an invite. Share the link with the invited players.</p>
        <p><b>3.</b> Keep the hosting window open while you play. Guests only need a browser.</p>
      </div>
      <p class="note">The launcher downloads its hosting tools on first use. Cloudflare provides a temporary address. Closing the host ends the session.</p>
      <div class="actions">${btn('host','Back to private match','primary')}</div>`);
  }
  function setConnection() {
    const control=$('net-state');
    control.hidden=!playingOnline();
    if(!playingOnline()) return;
    control.classList.toggle('warn',!connected||!packet.peer);
    control.textContent=!connected?'Reconnecting…':packet.seats?.length>2?
      packet.seats.filter(v=>v==='connected').length+' / '+packet.config.humans.length+' online':packet.peer?'●  Private match':'Opponent away';
  }
  function connectionError(message) {
    show('net-error','Private match','Connection interrupted',`<p class="intro">${esc(message)}</p>
      <div class="actions">${btn('offline','Play offline')}${btn('retry','Retry','primary')}</div>`,{fixed:true,small:true});
  }
  function roomInfo() {
    if(!packet) return host();
    const {config,phase,you}=packet;
    const code=room.isDirect();
    const type=code?'code':'link';
    const large=packet.seats?.length>2;
    const seatTotal=packet.seats?.length||2;
    const factions=configFactions(config,seatTotal);
    const faction=seatBanner(you,config,packet.world);
    const canPickInvite=packet.waiting!==false;
    const desc=`<p class="menu-sub">${config.world?W.mapFor(config.realm).name:D.maps[config.map].name} · ${config.world?(large?packet.seats.length+' banners':'Overworld')+' · '+limitLabel(matchLimit(packet.world,config)):config.town?'Town armies':'Ready-made armies'}</p>`;
    if(large){
      const name={cpu:'CPU',open:'Open',connected:'Online',away:'Away'};
      const waiting=phase==='waiting',owner=room.isHost();
      const table=rosterGrid(packet.seats.map((state,side)=>{
        const replace=owner&&!waiting&&state==='away'&&side!==you;
        const canEdit=waiting&&(side===you||(owner&&(state==='open'||state==='cpu')));
        const b=seatBanner(side,config,packet.world);
        return {side,status:side===you&&phase!=='invite'?'You':name[state],
          sub:packet.host===side?'Host':esc(b.hero),
          control:canEdit?factionSelect('data-lobby-faction',side,factions[side],b.name+' faction'):factionTag(factions[side]),
          action:replace?`<div class="seat-rescue">${packet.url?'':`<button data-do="reinvite" data-replace="${side}">Invite</button>`}<button data-do="computer" data-replace="${side}">CPU</button></div>`:''};
      }),{cfg:config,w:packet.world});
      if(phase==='invite'){
        const available=packet.seats.map((v,i)=>v==='open'?i:null).filter(i=>i!==null);
        const pickBar=canPickInvite?`<div class="invite-faction-bar">
          <label for="invite-faction">Your faction</label>
          <select id="invite-faction" class="faction-select" data-invite-faction="1">${factionOptions(inviteFaction,true)}</select>
        </div>`:'';
        show('invite','You are invited','Choose a banner',`${desc}${pickBar}
          <div class="seat-grid">${available.map(i=>{
            const fId=canPickInvite&&validFaction(inviteFaction)?inviteFaction:factions[i];
            const preview={...config,factions:factions.map((v,idx)=>idx===i?fId:v)};
            const b=seatBanner(i,preview,null),df=D.factions[fId];
            return `<button class="seat-choice join-seat side${i}"${b.color?` style="--accent:${b.color}"`:''} data-do="join" data-join="${i}">
              <img src="${b.portrait}" alt=""><span><b>${esc(b.name)}</b><small>${esc(b.hero)}${df?' · '+esc(df.name):''}</small></span>${icon('arrow')}</button>`;
          }).join('')}</div>
          <p class="note">Your seat stays with this browser. Simultaneous arrivals take the next available banner.</p>
          <div class="actions">${btn('offline','Cancel')}</div>`,{fixed:true});
      }else if(waiting){
        const free=packet.seats.filter(v=>v==='open').length;
        show('waiting','Private match',owner?'Invite players':'Waiting for players',`${desc}${table}
          <p class="intro">${owner?'Share the same link with your guests.':'You command '+esc(faction.name)+'.'} The match begins when all ${config.humans.length} human seats are filled.</p>
          ${owner?inviteControls(packet.url)+`<div class="actions">${btn('start-early',`Start now · Fill ${free} seat${free>1?'s':''} with CPU`)}</div>`:
            `<div class="actions">${btn('leave','Leave lobby')}</div>`}`,{fixed:true,wide:true});
      }else{
        show('room','Private match','Players',`${desc}${table}
          <p class="note">Refresh in this browser to reconnect. The host can replace a disconnected guest or assign a computer to their banner.</p>
          ${owner&&packet.url?inviteControls(packet.url):`<div class="actions">${btn('confirm-leave','Leave match')}${btn('close','Back to game','primary')}</div>`}`,{wide:true});
      }
      return;
    }
    const rival=seatBanner(1-you,config,packet.world);
    if(phase==='invite') {
      const chosenId=canPickInvite&&validFaction(inviteFaction)?inviteFaction:factions[you];
      const chosen=D.factions[chosenId]||faction;
      const pills=canPickInvite?`<div class="faction-pills" role="group" aria-label="Choose your faction">${playable().map(f=>{
        const df=D.factions[f];
        return `<button class="faction-pill" style="--accent:${df.color}" data-pick-invite-faction="${f}" aria-pressed="${f===chosenId}">
          <img src="${df.portrait}" alt=""><span><b>${esc(df.name)}</b><small>${esc(df.hero)}</small></span>
        </button>`;
      }).join('')}</div>`:'';
      show('invite','You are invited','Join private match',`${desc}
        <img class="captain-art" src="${chosen.portrait}" alt="">
        <p class="intro">Command ${esc(chosen.name)} as ${esc(chosen.hero)}.</p>
        <p class="note">Host commands ${esc(rival.name)} (${esc(rival.hero)}).</p>
        ${pills}
        <p class="note">This invitation reserves one seat. Use the same ${type} in this browser to reconnect.</p>
        <div class="actions">${btn('offline','Back')}${btn('join','Join match','primary')}</div>`,{fixed:true,small:true});
    } else if(phase==='waiting') {
      const lobbyPick=`<div class="lobby-factions">${[you,1-you].map(side=>{
        const role=side===you?'Your faction':'Guest default';
        return `<div class="rematch-seat side${side}">
          <span class="rematch-label">${role}</span>
          ${factionSelect('data-lobby-faction',side,factions[side],role)}
        </div>`;
      }).join('')}</div>`;
      show('waiting','Private match','Invite a player',`${desc}
        ${lobbyPick}
        <p class="intro">Share this one-use link with your opponent. The match starts when they join.</p>
        ${inviteControls(packet.url)}`,{fixed:true});
    } else if(phase==='recruiting') {
      if(!packet.ready[you]){
        const key=packet.id+'-'+packet.game;
        if(musterKey!==key) {musterKey=key;openTown({...config,human:you},true);}
        return;
      }
      show('recruiting','Private match','Army ready',`${desc}
        <p class="intro">Your army is sealed. Waiting for ${esc(rival.hero)} to finish recruiting.</p>
        <div class="actions">${btn('confirm-leave','Leave match')}</div>`,{fixed:true,small:true});
    } else {
      show('room','Private match',connected?(packet.peer?'Opponent online':'Opponent away'):'Reconnecting…',`${desc}
        <p class="intro">You command ${esc(faction.name)}. Your opponent controls ${esc(rival.name)}.</p>
        <p class="note">Refresh this tab to reconnect. If you need to switch devices, the host can create a replacement invite.</p>
        <div class="actions">${room.isHost() && !packet.peer?btn('reinvite','Replace guest invite'):''}${btn('confirm-leave','Leave match')}${btn('close','Back to game','primary')}</div>`,{small:true});
    }
  }
  function confirmLeave() {
    show('leaving','Private match','Leave the match?',`<p class="intro">${room.isHost()||packet.seats.length===2?'This closes the match for all players.':'A computer will take over your banner. The other players can continue.'}</p><div class="actions">${btn('room','Stay')}${btn('leave','Leave match','danger')}</div>`,{fixed:true,small:true});
  }
  function returnLocal(message) {
    room?.disconnect();
    packet=null;connected=false;musterKey='';inviteFaction=null;resetTown();closePanel(false);
    if(localBeforeRoom) {s=localBeforeRoom.state;world=localBeforeRoom.world;}
    const backToTitle=localBeforeRoom?.title||!launch.hidden;
    localBeforeRoom=null;auto=false;busy=false;spell=null;
    if(backToTitle)titleScreen();
    else {F.reset();draw();waitForTurn();}
    if(message) toast(message);
  }
  async function onPacket(next) {
    if(next.phase==='lobby') {
      if(packet) returnLocal('This private match has ended.');
      if(room.isHost()) setup(room.isDirect()?'code':true);
      return;
    }
    if(next.phase==='closed') return returnLocal('The private match has ended.');
    const old=packet,before=s,priorWorld=world;
    if(!old) localBeforeRoom={state:s,world,title:!launch.hidden};
    if(old?.id!==next.id) inviteFaction=null;
    if(!launch.hidden)enterGame();
    packet=next;connected=true;auto=false;
    if(!next.state && !next.world) {
      if(next.phase!=='recruiting'||!next.ready[next.you]) busy=false;
      const top=panel.scrollTop;
      roomInfo();
      if(old&&old.phase===next.phase)panel.scrollTop=top;
      return;
    }
    const first=!(old?.state||old?.world) || old.id!==next.id || old.game!==next.game;
    const advanced=!first && next.rev!==old.rev;
    const animateNow=advanced && next.rev===old.rev+1 && next.events?.length && !document.hidden;
    const crossed=first||!!next.state!==!!before;
    const changed=first || before?.actions!==next.state?.actions || priorWorld?.actions!==next.world?.actions;
    const preserveTown=!town.hidden && !changed && next.phase==='world' && next.world?.side===next.you;
    if(!preserveTown) resetTown();
    musterKey='';
    if(crossed || modal==='reinvite'&&!next.url || modal==='pending' || modal==='net-error') closePanel(false);
    if(changed) spell=null;
    s=next.state;world=next.world;
    busy=false;
    if(crossed) F.reset();
    if(animateNow && !before && priorWorld && next.world && next.world.actions>priorWorld.actions){
      lock();await worldEffects(next.events,priorWorld);
      return;
    }
    if(animateNow && before && s && s.actions>before.actions){
      lock();await animate(next.events,before);
      return;
    }
    draw();
    if(preserveTown) audio.setScene('town');
    if(finished()){
      const top=modal==='results'?panel.scrollTop:0;
      results();
      if(top)panel.scrollTop=top;
    }
    else if(first) announce('Match joined · '+seatBanner(next.you,next.config,next.world).name,1650);
    else if(advanced && isHuman()) audio.play('turn');
    waitForTurn();
  }
  function connect(createOptions,accept=false) {
    if(!room?.available()) return waitForTurn();
    show('pending','Private match','Connecting','<p class="intro">Checking your seat…</p>',{small:true,fixed:true});
    room.connect({onPacket,onStatus(ok,peer,seats){
      const resumed=!connected&&ok;
      connected=ok;
      if(packet&&seats&&String(packet.seats)!==String(seats)){
        packet.seats=seats;
        if(modal==='room'&&seats.length>2)roomInfo();
      }
      if(packet && typeof peer==='boolean') packet.peer=peer;
      setConnection();if(resumed&&playingOnline())waitForTurn();
    },onClosed:()=>returnLocal('The private match has ended.')},createOptions).then(()=>{
      if(accept&&packet?.phase==='invite'&&packet.seats.length===2&&packet.waiting===false)return room.join();
    }).catch(e=>connectionError(e.message));
  }

  function dismiss() {
    if(!panel.querySelector('.close') && !['results'].includes(modal)) return;
    closePanel();
  }
  function act(action,el) {
    if (busy && action!=='sound') return;
    switch(action) {
      case 'close-turn':closePanel();break;
      case 'title':titleScreen();break;
      case 'close':dismiss();break;
      case 'menu':if(launch.hidden)menu();else closePanel(false);break;
      case 'help':help();break;
      case 'map-help':help(false,true);break;
      case 'battle-help':help(false,false);break;
      case 'standings':standings();break;
      case 'ride':if(onMap()&&canPlay()){closePanel(false);M.rideHome();}break;
      case 'rehire':pickTown(false,true);break;
      case 'visit':if(onMap()&&canPlay()){closePanel(false);M.goTown();}break;
      case 'end':if(onMap()&&canPlay())worldCommand({type:'end'});break;
      case 'return-map':resumeMap();break;
      case 'quick':draft.world=false;draft.town=false;setup(false);break;
      case 'adventure':draft.world=true;setup(false);break;
      case 'resume-other':
        if(load(!world)){enterGame();prepare();rememberMode();draw();waitForTurn();if(finished())results();}
        else toast('Could not load that save.');
        break;
      case 'log':log();break;
      case 'sound':prefs.sound=!prefs.sound;usePrefs();if(prefs.sound) audio.play('click');break;
      case 'book':if(spell) cancelSpell();else book();break;
      case 'cancel-spell':cancelSpell();break;
      case 'retreat':reviewRetreat();break;
      case 'withdraw':if(modal==='retreat'&&canPlay()){closePanel(false);perform({type:'retreat'});}break;
      case 'wait':case 'defend':if(canPlay()) perform({type:action});break;
      case 'auto':auto=!auto;closePanel(false);spell=null;draw();waitForTurn();break;
      case 'fullscreen':
        if(document.fullscreenElement) document.exitFullscreen().catch(()=>{});
        else document.documentElement.requestFullscreen().catch(()=>{});
        break;
      case 'setup':draft.world=!!world;setup(false);break;
      case 'start':begin();break;
      case 'results':results();break;
      case 'rematch':
        if(playingOnline()) room.send('rematch').catch(e=>connectionError(e.message));
        else {
          const prev=config(),n=world?.players.length||2;
          const prevFactions=configFactions(prev,n);
          const nextFactions=rematchFactions?.length===n?rematchFactions.slice():prevFactions;
          const nextFirst=(prev.first+1)%n;
          const changed=nextFactions.some((f,i)=>f!==prevFactions[i]);
          const nextCfg={...prev,factions:nextFactions,first:nextFirst};
          if(world) start(nextCfg);
          else if(prev.town){
            if(changed){delete nextCfg.armies;openTown(nextCfg);}
            else start({...nextCfg,muster:s.muster});
          }else{
            delete nextCfg.armies;
            start(nextCfg);
          }
        }
        break;
      case 'host':host();break;
      case 'host-code':setup('code');break;
      case 'host-guide':hostGuide();break;
      case 'room':roomInfo();break;
      case 'retry':connect();break;
      case 'offline':returnLocal();break;
      case 'start-early':room.send('start').catch(e=>toast(e.message));break;
      case 'computer':room.send('computer',{seat:Number(el.dataset.replace)}).then(()=>{if(modal==='room')roomInfo();}).catch(e=>toast(e.message));break;
      case 'join':{
        el.disabled=true;el.textContent='Joining…';
        const seat=el.dataset.join===undefined?undefined:Number(el.dataset.join);
        const arg=packet?.waiting!==false&&validFaction(inviteFaction)?{seat,faction:inviteFaction}:seat;
        room.join(arg).catch(e=>connectionError(e.message));break;
      }
      case 'copy-code':case 'copy':{
        const input=panel.querySelector('input');
        const code=action==='copy-code';
        input.value=code?packet.url:room.inviteURL(packet.url);
        input.select();
        const fallback=()=>{let copied=false;try{copied=document.execCommand('copy');}catch{/* use selection */}el.textContent=copied?'Copied':'Select and copy';};
        if(navigator.clipboard) navigator.clipboard.writeText(input.value).then(()=>el.textContent=code?'Code copied':'Link copied',fallback);
        else fallback();
        break;
      }
      case 'reinvite':
        room.replaceGuest(el.dataset.replace===undefined?undefined:Number(el.dataset.replace)).then(url=>{
          show('reinvite','Private match','Replacement invite',`<p class="intro">The old guest session is closed. Share this link to resume from the current turn.</p>${inviteControls(url)}`);
        }).catch(e=>connectionError(e.message));break;
      case 'confirm-leave':confirmLeave();break;
      case 'leave':case 'cancel-room':
        room.send('leave').catch(e=>connectionError(e.message));break;
      case 'surrender':show('surrender','Private match','Concede match?',`<p class="intro">${packet.seats.length>2?'Your banner and its commanders will withdraw. Other banners remain in play.':'Your opponent will win the match.'}</p><div class="actions">${btn('close','Keep playing')}${btn('concede','Concede','danger')}</div>`,{small:true});break;
      case 'concede':closePanel(false);room.send('concede').catch(e=>connectionError(e.message));break;
    }
  }

  for(const el of document.querySelectorAll('[data-icon]')) el.innerHTML=icon(el.dataset.icon);
  document.addEventListener('pointerdown',()=>audio.unlock(),{capture:true});
  document.addEventListener('click',e=>{
    const button=e.target.closest('button');
    if(!button||button.disabled||button.classList.contains('troop')) return;
    audio.unlock();
    if(button.closest('#town')){
      const cue=['build','expand'].includes(button.dataset.act)?'build':['recruit','add','max'].includes(button.dataset.act)?'recruit':'click';
      audio.play(cue);return;
    }
    const data=button.dataset;
    if(data.do!=='sound') audio.play(['menu','book','setup'].includes(data.do)?'open':'click');
    if(data.reportSide!==undefined){
      const report=button.closest('.casualties'),group=report.querySelectorAll('.cas-side')[Number(data.reportSide)];
      report.scrollTop+=group.getBoundingClientRect().top-button.parentElement.getBoundingClientRect().bottom;
      return;
    }
    if(data.do) return act(data.do,button);
    if(data.inspect!==undefined) return inspect(Number(data.inspect));
    if(data.hero!==undefined && !busy) return hero(Number(data.hero));
    if(data.spell && canPlay()) {
      spell=data.spell;closePanel(false);draw();
    }
    if(data.toggle) {
      prefs[data.toggle]=!prefs[data.toggle];usePrefs();
      button.setAttribute('aria-pressed',prefs[data.toggle]);
    }
    if(data.speed) {
      prefs.speed=Number(data.speed);usePrefs();
      for(const el of panel.querySelectorAll('[data-speed]')) el.setAttribute('aria-pressed',el===button);
    }
    if(data.focusSeat!==undefined&&onMap()){
      closePanel();M.center(scouted(Number(data.focusSeat)),true);
    }
    if(data.seat!==undefined){
      const side=Number(data.seat),list=rosterSeats(W.mapFor(draft.realm)),top=panel.scrollTop;
      draft[seatKey()]=list.includes(side)?list.filter(i=>i!==side):[...list,side];
      setup(onlineLaunch);panel.scrollTop=top;
      panel.querySelector('[data-seat="'+side+'"]')?.focus({preventScroll:true});
    }
    if(data.pickInviteFaction!==undefined){
      const fid=Number(data.pickInviteFaction);
      if(validFaction(fid)){
        const top=panel.scrollTop;
        inviteFaction=fid;roomInfo();panel.scrollTop=top;
        panel.querySelector(`[data-pick-invite-faction="${fid}"]`)?.focus({preventScroll:true});
      }
      return;
    }
    if(data.choice) {
      const key=data.choice,value=data.value;
      if(key==='human'&&draft.world&&W.mapFor(draft.realm).players>2){
        const side=Number(value),list=rosterSeats(W.mapFor(draft.realm));
        if(!list.includes(side))draft[seatKey()]=list.map(i=>i===draft.human?side:i);
        else draft[seatKey()]=list;
      }
      if(key==='mode')draft.localSeats=null;
      draft[key]=['human','dayLimit'].includes(key)?Number(value):['town','world'].includes(key)?value==='true':value;
      const top=panel.scrollTop;
      setup(onlineLaunch);
      panel.scrollTop=top;
      panel.querySelector(`[data-choice="${key}"][data-value="${value}"]`)?.focus({preventScroll:true});
    }
  });
  panel.addEventListener('change',e=>{
    const sel=e.target.closest('select');
    if(!sel)return;
    const d=sel.dataset,top=panel.scrollTop;
    if(d.factionSeat!==undefined){
      const seat=Number(d.factionSeat),fid=Number(sel.value);
      if(!validFaction(fid))return;
      const next=draftFactions(8);
      next[seat]=fid;draft.factions=next;
      setup(onlineLaunch);panel.scrollTop=top;
      panel.querySelector(`[data-faction-seat="${seat}"]`)?.focus({preventScroll:true});
    }else if(d.inviteFaction!==undefined){
      const raw=sel.value,fid=raw===''?null:Number(raw);
      inviteFaction=fid!==null&&validFaction(fid)?fid:null;
      roomInfo();panel.scrollTop=top;
      panel.querySelector('[data-invite-faction]')?.focus({preventScroll:true});
    }else if(d.lobbyFaction!==undefined){
      const seat=Number(d.lobbyFaction),fid=Number(sel.value);
      if(!validFaction(fid))return;
      room.send('faction',{seat,faction:fid}).then(()=>{
        panel.scrollTop=top;
        panel.querySelector(`[data-lobby-faction="${seat}"]`)?.focus({preventScroll:true});
      }).catch(err=>{
        toast(err.message);
        if(modal==='results')results();else roomInfo();
      });
    }else if(d.rematchFaction!==undefined){
      const seat=Number(d.rematchFaction),fid=Number(sel.value);
      if(!validFaction(fid)||!rematchFactions)return;
      rematchFactions[seat]=fid;
      results();panel.scrollTop=top;
      panel.querySelector(`[data-rematch-faction="${seat}"]`)?.focus({preventScroll:true});
    }
  });
  panel.addEventListener('cancel',e=>{e.preventDefault();dismiss();});
  panel.addEventListener('click',e=>{if(e.target===panel) {
    const rect=panel.getBoundingClientRect();
    if(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom) dismiss();
  }});
  document.addEventListener('keydown',e=>{
    if(e.defaultPrevented||e.ctrlKey||e.metaKey||e.altKey||e.repeat||!town.hidden) return;
    audio.unlock();
    if(!launch.hidden||panel.open||busy) return;
    const key=e.key.toLowerCase();
    if(onMap()&&world.players.length>2){
      if(key==='home'){e.preventDefault();root.BannerAtlas.focus();return;}
      if(['+','=','-'].includes(key)){e.preventDefault();root.BannerAtlas.zoom(key==='-'?-1:1);return;}
    }
    const actions={...(onMap()?{e:'end',t:'visit',h:'ride'}:{s:'book',w:'wait',d:'defend',r:'retreat'}),m:'sound',l:'log','?':'help',escape:spell?'cancel-spell':'menu'};
    if(key==='i' && onMap()) return hero(config().mode==='hotseat'?world.side:humanSide());
    if(key==='i' && R.active(s)) return inspect(R.active(s).id);
    if(Object.hasOwn(actions,key)) {e.preventDefault();act(actions[key]);}
  });
  $('queue').addEventListener('pointerover',e=>{
    const el=e.target.closest('[data-inspect]');
    if(el && e.pointerType!=='touch') F.inspectOrder(s.units[Number(el.dataset.inspect)],el);
  });
  $('queue').addEventListener('pointerleave',F.clear);
  const extraHint={retreat:'Review desertion and rehire cost before retreating',book:'Cast one commander spell per round',wait:'Act later in this round, after other stacks',defend:'Take 40% less troop damage until your next turn'};
  $('commands').addEventListener('pointerover',e=>{
    const key=e.target.closest('[data-do]')?.dataset.do;
    if(extraHint[key] && !busy && e.pointerType!=='touch') $('hint').textContent=extraHint[key];
  });
  $('commands').addEventListener('pointerleave',()=>{if(!busy) F.hint(hint());});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden) waitForTurn();});
  F.setup({command:perform,inspect,toast,busy:()=>busy,cancelSpell});
  const journey=root.BannerJourney.create({show,btn,panel,world:()=>world,allowed:canPlay,commit:worldCommand,close:closePanel,controller});
  M.setup({busy:()=>busy,command:worldCommand,visit:visitTown,pickTown,toast,...journey});
  usePrefs();
  if(!directBattle&&!room.available()&&!room.landingCode())return titleScreen();
  load(!directBattle);draw();
  if(room.landingCode()&&!room.available())openInvitation(room.landingCode());
  else connect();
  if(finished()&&!panel.open) results();
})(globalThis);
