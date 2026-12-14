(function(root) {
  'use strict';
  const D = root.BannerData, R = root.BannerRules, AI = root.BannerAI;
  const F = root.BannerField, A = root.BannerArt, audio = root.BannerAudio;
  const room = root.BannerOnline;
  const $ = id => document.getElementById(id);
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
  const draft={mode:'solo',human:0,map:'sungate',difficulty:'normal',town:false,world:!directBattle};
  let world=directBattle?null:W.create({seed:seed()});
  let s=world?null:R.create({seed:seed()}), spell=null, busy=false, auto=false, timer=null;
  let modal='',townCleanup=null,toastTimer,bannerTimer;
  let packet=null,connected=false,onlineLaunch=false,localBeforeRoom=null,musterKey='';
  const onMap=()=>!!world && !world.encounter;
  const config=()=>world?.config||s.config;
  const finished=()=>(onMap()?world:s).winner!==null;
  const playingOnline=()=>Boolean(packet && (packet.state||packet.world));
  const humanSide=()=>playingOnline()?packet.you:config().human;
  const isHuman=()=>!finished() && (config().mode==='hotseat'||(onMap()?world.side:R.active(s)?.side)===humanSide());
  const canPlay=()=>isHuman() && !auto && !busy;
  const battlefieldName=side=>s.names?.[side]||D.factions[side].hero;
  const fighter=side=>s.neutral===side?{name:'Wardens',portrait:'assets/world/shrine.webp'}:
    W.commanders[s.commanders?.[side]]||{name:D.factions[side].hero,portrait:D.factions[side].portrait};
  function controller(side) {
    return config().mode==='hotseat' ? 'P'+(side+1) : side===humanSide()?'You':playingOnline()?'Rival':'CPU';
  }
  function save() {
    if(config().mode==='online'||playingOnline()) return;
    storage.put(world?'adventure-v2':'battle-v1',world?{world,state:s}:s);
  }
  function validBattle(old) {
    if(!old || old.version!==1 || old.config?.mode==='online' || !Object.hasOwn(D.maps,old.config?.map)) return false;
    if(!Array.isArray(old.units)||old.units.length!==12||!Array.isArray(old.queue)||!R.validArmies(old.config.armies))return false;
    if(old.units.some((u,i)=>u.id!==i||u.side!==Math.floor(i/6)||u.slot!==i%6||!Number.isInteger(u.hp)||
      !R.tiles.includes(u.pos)||u.hp<0||u.hp>u.max)) return false;
    if(old.winner===null && !R.active(old)?.hp) return false;
    R.choices(old);
    return true;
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
      const cfg=config();
      Object.assign(draft,{mode:cfg.mode,human:cfg.human,map:cfg.map,difficulty:cfg.difficulty,town:!!cfg.town,world:adventure});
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
  function waitForTurn() {
    clearTimeout(timer);
    if(panel.open || !town.hidden || busy || finished() || config().mode==='online' ||
      (isHuman() && !auto) || document.hidden) return;
    timer=setTimeout(()=>{
      if(panel.open || !town.hidden || busy || (!auto && isHuman())) return;
      if(onMap()){
        const cmd=W.choose(world);
        if(cmd) worldCommand(cmd,true);
      }else{
        const cmd=AI.choose(s);
        if(cmd) perform(cmd,true);
      }
    },(onMap()?420:auto?410:760)/prefs.speed);
  }
  function who() {
    const a=R.active(s);
    if(!a) return s.winner===2?'Draw':'Battle over';
    if(auto) return 'Auto play';
    if(s.config.mode==='hotseat') return 'Player '+(a.side+1);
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
    if(map) return M.render(world,canPlay(),humanSide(),controller);
    const a=R.active(s);
    for(const i of [0,1]){
      const info=fighter(i),el=$('hero'+i);
      el.hidden=false;
      el.innerHTML=A.captain(i,controller(i),s.mana[i],s.cast[i],s.capacity?.[i],info);
      el.title=s.neutral===i?'Shrine wardens · No spells':`${D.factions[i].name} · ${s.mana[i]} mana · ${s.cast[i]?'Spell cast':'Spell ready'}`;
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
    ctrl('book').disabled=!canPlay()||s.neutral===a?.side;
    ctrl('wait').disabled=!canPlay()||!R.canWait(s);
    ctrl('defend').disabled=!canPlay();
    ctrl('book').classList.toggle('is-active',!!spell);
    $('cast-message').hidden=!spell;
    if(spell) $('cast-message').innerHTML=`<span>${D.spells[spell].name} · Choose ${D.spells[spell].enemy?'an enemy':'an ally'}</span><button data-do="cancel-spell">Cancel</button>`;
    F.render(s,canPlay(),spell,prefs.grid);
    F.hint(hint());
  }
  function lock() {
    busy=true;
    $('game').classList.add('busy');
    for (const key of ['book','wait','defend']) ctrl(key).disabled=true;
    F.clear();
    if(onMap()) {M.reset();$('go-town').disabled=true;$('end-day').disabled=true;}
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
      if(s.round!==before.round) announce(`Round ${s.round}`);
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
    const events=R.act(s,cmd);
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
    prepare();
    const cfg={...options,seed:seed()};
    world=cfg.world?W.create(cfg):null;
    s=world?null:R.create(cfg);
    rememberMode();save();draw();waitForTurn();
  }
  function rememberMode(){
    if(location.protocol==='file:'||!room.available()) {
      try{history.replaceState(null,'',location.href.split('#')[0]+(world?'':'#quick'));}catch{/* A local file may disallow this. */}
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
      if(onMap() && events.some(e=>e.type==='visit') && canPlay()) return visitTown();
      const guardians=events.find(e=>e.type==='guardians');
      if(guardians) toast(guardians.text);
      const dawn=events.find(e=>e.type==='dawn');
      if(dawn) announce(`Day ${world.day}${dawn.growth?' · New recruits':''}`);
      else if(events.some(e=>e.type==='turn')&&isHuman()) audio.play('turn');
      if(onMap() && W.onSiege(world,1-world.side) && canPlay()) announce('Your town is occupied. Retake it this turn!',3200);
      waitForTurn();
    }
  }
  function visitTown() {
    if(!onMap() || !canPlay() || W.active(world).pos!==W.homes[world.side] || !town.hidden) return;
    closePanel(false);clearTimeout(timer);M.reset();
    town.hidden=false;$('game').inert=true;audio.setScene('town');
    const commander=W.leader(W.active(world));
    const factions=D.factions.map((f,i)=>i===world.side?{...f,hero:commander.name,portrait:commander.portrait}:f);
    townCleanup=root.BannerTown.open(town,{
      mode:'world',human:world.side,units:D.units,factions,
      visit:W.visit(world),commanders:W.offers(world),
      onCommit(plan,hires){
        resetTown();
        worldCommand({type:'town',plan,hires});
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
      s=null;prepare();save();draw();waitForTurn();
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
    const focus=panel.querySelector('[autofocus],.primary:not(:disabled)')||panel.querySelector('button:not(:disabled)');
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
    const title=map?'The Shattered Vale':D.maps[s.config.map].name;
    show('menu','Fantasy Skirmish','Bannerfall',`
      <p class="menu-sub">${title} &nbsp; · &nbsp; ${online?'Private match':config().mode==='hotseat'?'Two players':'Solo'}</p>
      <div class="menu-buttons">
        ${btn('close',map?'Return to map':ended?'View battlefield':'Resume battle','primary')}
        ${online?btn('room',icon('link')+' Match details'):`<div class="pair">${btn('setup','New game')}${btn(world?'quick':'adventure',world?'Quick battle':'Overworld')}</div>`}
        ${!online && other && (world?other.winner:other.world?.winner)===null?btn('resume-other',world?'Continue quick battle':'Continue overworld'):''}
        ${online?'':btn('host',icon('link')+' Private match')}
        <div class="pair">${btn('help','How to play')}${btn('log',map?'Adventure log':'Battle log')}</div>
        ${ended?btn('results',map?'Match results':'Battle results'):online?btn('surrender','Concede match','danger'):!map && config().mode==='solo'?btn('auto',icon('auto')+(auto?' Take control':' Auto battle')):''}
      </div>
      <div class="option-row">${toggle('sound','Sound')}${toggle('music','Music')}${toggle('grid','Grid')}</div>
      <div class="speed-controls"><span>Game speed</span>${[1,1.7,3].map((n,i)=>`<button data-speed="${n}" aria-pressed="${prefs.speed===n}">${['1×','1.7×','3×'][i]}</button>`).join('')}
      ${document.fullscreenEnabled?`<button data-do="fullscreen" title="Fullscreen" aria-label="Fullscreen">${icon('expand')}</button>`:''}</div>`,{small:true});
  }

  function help(back=modal==='menu',map=onMap()) {
    const rules=map?[
      ['crown','Win the vale','Defeat every enemy commander, or occupy the opposing castle and hold it until your next turn. A game lasts up to 42 days.'],
      ['wing','Ride out','Select a destination to travel as far as you can today. On touchscreens, tap again to set out. Cross the river at either bridge.'],
      ['shield','Enter town','Choose Town to ride home. Build or expand once a day, spend gold on troops and replenish mana. New troops arrive each week.'],
      ['star','Hire commanders','Open the Command hall in town. Each hire brings troops and moves independently. Use the small portraits to switch commanders.'],
      ['link','Transfer troops','Stand next to an allied commander and open your portrait. Choose Trade and move the sliders. Each leader must keep at least one troop.'],
      ['eye','Explore','Chests yield 550 gold. Mines add 250 per day until captured. A windmill grants 3 steps once per week. Fight shrine wardens for gold and a relic.'],
      ['sword','Start a battle','Choose a rival commander and ride to their position. Review both armies before engaging. Survivors and remaining mana carry over after combat.'],
      ['hour','End your turn','End turn passes control for all your commanders. After both sides act, you collect income and each hero recovers 2 mana.']
    ]:[
      ['hex','Take the field','Destroy every enemy stack. Each portrait in the turn order represents one stack. The number at its feet is the number of creatures still fighting.'],
      ['wing','Move','The gold marker shows the active stack. Choose a highlighted hex to move. Movement ends its turn unless it lands next to an enemy. Then strike or defend.'],
      ['sword','Attack','Choose a marked enemy to approach and attack in one order. Hover first to see damage and retaliation. On touchscreens, tap once to preview and again to confirm.'],
      ['bow','Pin a shooter','Archers and casters can shoot across the board. Distant shots lose power. An adjacent opponent forces them to fight in melee or move away.'],
      ['shield','Guard and counter','Defend to take 40% less troop damage until your next turn. Most stacks retaliate once per round, at 75% power. Ranged attacks avoid retaliation.'],
      ['hour','Wait','Delay a turn until other stacks act. Waiting troops act in reverse order. The side that wins initiative ties changes each round. After 30 rounds, the battle is a draw.'],
      ['star','Cast a spell','Your commander may spend mana once per round. Casting leaves the active troop free to act. In quick battles you start with 15 mana. In the overworld, mana carries over.'],
      ['eye','Inspect','Select any portrait, right-click a troop, or select a friendly stack to see its abilities and current status.']
    ];
    show('help','Field manual','How to play',`<div class="rule-grid">${rules.map(([i,t,desc])=>`<section><h3>${icon(i)}${t}</h3><p>${desc}</p></section>`).join('')}</div>
      <p class="keyboard">${map?'T &nbsp;Town &nbsp;·&nbsp; E &nbsp;End turn &nbsp;·&nbsp; I &nbsp;Commander':'S &nbsp;Spells &nbsp;·&nbsp; W &nbsp;Wait &nbsp;·&nbsp; D &nbsp;Defend &nbsp;·&nbsp; I &nbsp;Inspect'} &nbsp;·&nbsp; L &nbsp;Log &nbsp;·&nbsp; M &nbsp;Sound &nbsp;·&nbsp; Esc &nbsp;Menu</p>
      <div class="actions">${btn(map?'battle-help':'map-help',map?'Battle rules':'Overworld rules')}${btn(back?'menu':'close',back?'Back to menu':onMap()?'Return to map':'Return to battle','primary')}</div>`,{wide:true});
  }
  function log() {
    const fromMenu=modal==='menu',map=onMap(),done=finished();
    const rows=[...(map?world:s).history].reverse();
    const key=map?'day':'round';
    show('log',map?'The Shattered Vale':D.maps[s.config.map].name,map?'Adventure log':'Battle log',`
      <div class="log-list">${rows.length?rows.map((row,i)=>`${i===0||rows[i-1][key]!==row[key]?`<h3>${map?'Day':'Round'} ${row[key]}</h3>`:''}<p class="side${row.side}">${esc(row.text)}</p>`).join(''):`<p class="empty">${map?'The road awaits. Travels and discoveries will appear here.':'The armies stand ready. Battle events will appear here.'}</p>`}</div>
      <div class="actions">${btn(done?'results':fromMenu?'menu':'close',done?'Results':fromMenu?'Back to menu':map?'Return to map':'Return to battle','primary')}</div>`);
  }
  function inspect(id) {
    if(busy) return;
    const u=s.units[id];
    if(!u || !u.hp) return;
    const d=R.def(u);
    const extra=[A.status(u),R.protectedByGuard(s,u)&&'Shield wall',d.range && R.engaged(s,u)&&'Pinned'].filter(Boolean).join(' · ');
    show('inspect',D.factions[u.side].name+' &nbsp;·&nbsp; '+d.role,d.name,`
      <div class="inspect-art side${u.side}"><img src="assets/sprites/${d.key}.webp" alt="${d.name}"><span class="stack-n">×${R.count(u)}</span></div>
      <div class="inspect-health">${health(u)}</div>
      <div class="inspect-grid">${[['Health each',d.hp],['Damage each',d.damage],['Armor',d.armor+'%'],['Movement',d.speed],['Initiative',d.initiative],['Counters left',u.replies]].map(([k,v])=>`<div>${k}<b>${v}</b></div>`).join('')}</div>
      <p class="trait"><b>${d.trait}</b> ${d.description}</p>
      ${extra?`<p class="emphasis">${extra}</p>`:''}
      <div class="actions">${btn('close','Return to battle','primary')}</div>`,{small:true});
  }
  function hero(side) {
    if(onMap()){
      const h=W.active(world,side);
      if(h) journey.details(h.id);
      return;
    }
    const f=fighter(side),neutral=s.neutral===side;
    const army=s.units.filter(u=>u.side===side&&u.hp);
    show('hero-details',(neutral?'Shrine':D.factions[side].name)+' &nbsp;·&nbsp; '+controller(side),f.name,`
      <img class="captain-art" src="${f.portrait}" alt="">
      <p class="emphasis"><i class="gem"></i> &nbsp; ${s.mana[side]} / ${s.capacity?.[side]??D.maxMana} mana</p>
      <p>${neutral?'The wardens have no spellbook.':s.cast[side]?'A spell was cast this round.':s.mana[side]<3?'No spells affordable.':'May cast one spell this round.'}</p>
      <div class="army-line">${army.map(u=>`<button data-inspect="${u.id}" title="${R.name(u)}" aria-label="Inspect ${R.name(u)}">${portrait(u)}<b>${R.count(u)}</b></button>`).join('')}</div>
      <div class="actions">${btn(!neutral&&canPlay()&&R.active(s)?.side===side?'book':'close',!neutral&&canPlay()&&R.active(s)?.side===side?'Spellbook':'Return to battle','primary')}</div>`,{small:true});
  }
  function book() {
    if(onMap()||!canPlay()||s.neutral===R.active(s).side) return;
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
  function setup(online=false) {
    onlineLaunch=online;
    const noSide=draft.mode==='hotseat' && !online;
    const label=online?'Create invite':draft.world?'Start adventure':draft.town?'Enter town':'Start battle';
    show('setup','Bannerfall',online?'Private match':'New game',`
      <div class="setup-form">
        <div class="setting"><h3>Game</h3>${segments('world',[[true,'Overworld'],[false,'Quick battle']])}</div>
        ${online?'<p class="intro">Choose the battlefield and your army. The other faction goes to your guest.</p>':
          `<div class="setting"><h3>Opponent</h3>${segments('mode',[['solo','Computer'],['hotseat','Local player']])}</div>`}
        <div class="factions ${noSide?'no-choice':''}">${D.factions.map((f,i)=>`
          <button class="side${i}" data-choice="human" data-value="${i}" aria-pressed="${!noSide && draft.human===i}" ${noSide?'disabled':''}>
            <img src="${f.portrait}" alt=""><span><b>${f.name}</b><small>${f.hero} · ${noSide?'P'+(i+1):draft.human===i?'You':online?'Guest':'CPU'}</small></span>
            ${!noSide && draft.human===i?icon('check'):''}
          </button>`).join('')}</div>
        ${online||noSide?'':`<div class="setting"><h3>Difficulty</h3>${segments('difficulty',[['easy','Apprentice'],['normal','Veteran'],['hard','Master']])}</div>`}
        ${draft.world?`<p class="setup-note centered adventure-intro">Ride across the Shattered Vale, build your town and hire commanders. Choose a battlefield for commander duels.</p>`:`
        <div class="setting"><h3>Armies</h3>${segments('town',[[false,'Ready-made'],[true,'Build towns']])}</div>
        <p class="setup-note">${draft.town?'Build up to four troop buildings, then recruit an army with 5,000 gold.':'Both sides deploy with six battle-ready stacks.'}</p>`}
        <div class="maps">${Object.entries(D.maps).map(([id,m])=>`<button data-choice="map" data-value="${id}" aria-pressed="${draft.map===id}"><img src="assets/battlefields/${id}.webp" alt=""><span>${m.name}</span></button>`).join('')}</div>
        <p class="setup-note centered">${D.maps[draft.map].description}</p>
      </div>
      <div class="actions">${btn('menu','Back')}${btn('start',label+' '+icon('arrow'),'primary')}</div>`,{wide:true});
  }
  function resetTown() {
    townCleanup?.();townCleanup=null;town.hidden=true;
    $('game').inert=false;
    audio.setScene(onMap()?'world':'battle');
  }
  function openTown(cfg,online=false) {
    closePanel(false);clearTimeout(timer);F.clear();
    town.hidden=false;$('game').inert=true;audio.setScene('town');
    townCleanup=root.BannerTown.open(town,{
      mode:online?'online':cfg.mode,human:cfg.human,factions:D.factions,units:D.units,
      onStart(armies){
        resetTown();
        if(online){
          room.send('recruit',{army:armies[cfg.human]}).catch(e=>{musterKey='';connectionError(e.message);});
        } else start({...cfg,armies});
      },
      onCancel(){
        resetTown();
        if(online) {musterKey='';confirmLeave();}
        else setup(false);
      }
    });
  }
  function begin() {
    const cfg={...draft,town:!draft.world && draft.town,first:draft.mode==='hotseat'?0:draft.human};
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
    const winner=(onMap()?world:s).winner;
    const won=winner===humanSide()||config().mode==='hotseat';
    audio.play(winner===2?'round':won?'victory':'defeat');
    results();
  }
  function results() {
    if(!finished())return;
    const online=playingOnline(),map=onMap();
    const final=!world||world.winner!==null;
    const result=world && final?world:s;
    const winner=result.winner,draw=winner===2,local=config().mode==='hotseat';
    const name=draw?'':final?D.factions[winner].name:battlefieldName(winner);
    const title=draw?'Draw':local?name+' wins':winner===humanSide()?'Victory':'Defeat';
    const shrine=world?.encounter?.kind==='shrine',attacker=world?.encounter?.side;
    let reason=draw?'The armies fought to a standstill.':name+' holds the field.';
    if(result.reason==='concede') reason=name+' accepts the surrender.';
    else if(world && final){
      reason=draw?'Neither army secured the vale in 42 days.':world.reason==='siege'?
        name+' secured the enemy town and won the vale.':name+' holds the vale. No opposing commander remains.';
    }else if(shrine&&!draw){
      reason=winner===attacker?battlefieldName(attacker)+' won a relic, 800 gold and 4 more maximum mana.':'The shrine stands. '+battlefieldName(attacker)+' fell in battle.';
    }else if(world&&!draw) reason=battlefieldName(1-winner)+' fell. The remaining commanders fight on.';
    const art=draw?'':final&&world?(W.active(world,winner)?W.leader(W.active(world,winner)).portrait:D.factions[winner].portrait):fighter(winner).portrait;
    const label=map?`The Shattered Vale &nbsp; · &nbsp; Day ${Math.min(W.turnLimit,world.day)}`:`${D.maps[s.config.map].name} &nbsp; · &nbsp; Round ${s.round}`;
    const voted=online && packet.agreed?.[packet.you];
    show('results',label,title,`
      ${draw?'':`<img class="captain-art" src="${art}" alt="">`}
      <p class="intro">${reason}</p>
      ${map?'':`<div class="losses">${D.factions.map((f,i)=>{
        const side=s.units.filter(u=>u.side===i),total=side.reduce((v,u)=>v+u.max/R.def(u).hp,0);
        const remain=side.reduce((v,u)=>v+R.count(u),0);
        return `<div class="side${i}"><b>${world?battlefieldName(i):f.name}</b><span>${remain} survived &nbsp;·&nbsp; ${total-remain} lost</span></div>`;
      }).join('')}</div>`}
      ${online && packet.agreed?.[1-packet.you]?'<p class="emphasis">Your opponent wants a rematch.</p>':''}
      <div class="actions">${btn('log',map?'Adventure log':'Battle log')}${final?btn(online?'leave':'setup',online?'Leave':'New game')+btn('rematch',voted?'Waiting…':'Rematch','primary',voted):btn('return-map','Return to map','primary')}</div>`);
  }

  function host() {
    if(room?.isHost()) return setup(room.isDirect()?'code':true);
    show('hosting','Online play','Private match',`
      <p class="intro">Invite a friend with a private link. Keep both game tabs open while you play.</p>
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
    show('invitation','Bannerfall','A private challenge',`
      <div class="invite-art">${D.factions.map(f=>`<img class="captain-art" alt="${f.name}" src="${f.portrait}">`).join(icon('sword'))}</div>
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
      <p class="note">${room.isDirect()?'Keep this tab open. You can also send the code to a player who already has Bannerfall.':'Keep the host window open. Only the first browser to join gets the second seat.'}</p>
      <div class="actions">${packet.phase==='waiting'?btn('cancel-room','Cancel match'):btn('close','Back to game')}${room.isDirect()?btn('copy-code','Copy code'):''}${btn('copy',icon('link')+' Copy link','primary')}</div>`;
  }
  function hostGuide() {
    show('hosting','Online play','Invite by link',`
      <div class="instructions">
        <p><b>1.</b> On your Windows PC, open <strong>Host Private Match.cmd</strong> in the Bannerfall folder.</p>
        <p><b>2.</b> In the browser it opens, choose a battlefield and create an invite. Send the one-use link to your opponent.</p>
        <p><b>3.</b> Keep the hosting window open while you play. Your guest only needs a browser.</p>
      </div>
      <p class="note">The launcher downloads its hosting tools on first use. Cloudflare provides a temporary address. Closing the host ends the session.</p>
      <div class="actions">${btn('host','Back to private match','primary')}</div>`);
  }
  function setConnection() {
    const control=$('net-state');
    control.hidden=!playingOnline();
    if(!playingOnline()) return;
    control.classList.toggle('warn',!connected||!packet.peer);
    control.textContent=!connected?'Reconnecting…':packet.peer?'●  Private match':'Opponent away';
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
    const faction=D.factions[you];
    const desc=`<p class="menu-sub">${D.maps[config.map].name} · ${config.world?'Overworld':config.town?'Town armies':'Ready-made armies'}</p>`;
    if(phase==='invite') {
      show('invite','You are invited','Join private match',`${desc}
        <img class="captain-art" src="${faction.portrait}" alt="">
        <p class="intro">Command ${faction.name} as ${faction.hero}.</p>
        <p class="note">This invitation reserves one seat. Use the same ${type} in this browser to reconnect.</p>
        <div class="actions">${btn('offline','Back')}${btn('join','Join match','primary')}</div>`,{fixed:true,small:true});
    } else if(phase==='waiting') {
      show('waiting','Private match','Invite a player',`${desc}
        <p class="intro">Share this one-use link with your opponent. The match starts when they join.</p>
        ${inviteControls(packet.url)}`,{fixed:true});
    } else if(phase==='recruiting') {
      if(!packet.ready[you]){
        const key=packet.id+'-'+packet.game;
        if(musterKey!==key) {musterKey=key;openTown({...config,human:you},true);}
        return;
      }
      show('recruiting','Private match','Army ready',`${desc}
        <p class="intro">Your army is sealed. Waiting for ${D.factions[1-you].hero} to finish recruiting.</p>
        <div class="actions">${btn('confirm-leave','Leave match')}</div>`,{fixed:true,small:true});
    } else {
      show('room','Private match',connected?(packet.peer?'Opponent online':'Opponent away'):'Reconnecting…',`${desc}
        <p class="intro">You command ${faction.name}. Your opponent controls ${D.factions[1-you].name}.</p>
        <p class="note">Refresh this tab to reconnect. If you need to switch devices, the host can create a replacement invite.</p>
        <div class="actions">${room.isHost() && !packet.peer?btn('reinvite','Replace guest invite'):''}${btn('confirm-leave','Leave match')}${btn('close','Back to game','primary')}</div>`,{small:true});
    }
  }
  function confirmLeave() {
    show('leaving','Private match','Leave the match?',`<p class="intro">This closes the match for both players.</p><div class="actions">${btn('room','Stay')}${btn('leave','Leave match','danger')}</div>`,{fixed:true,small:true});
  }
  function returnLocal(message) {
    room?.disconnect();
    packet=null;connected=false;musterKey='';resetTown();closePanel(false);
    if(localBeforeRoom) {s=localBeforeRoom.state;world=localBeforeRoom.world;}
    localBeforeRoom=null;auto=false;busy=false;spell=null;
    F.reset();draw();waitForTurn();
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
    if(!old) localBeforeRoom={state:s,world};
    packet=next;connected=true;auto=false;
    if(!next.state && !next.world) {
      if(next.phase!=='recruiting'||!next.ready[next.you]) busy=false;
      roomInfo();return;
    }
    const first=!(old?.state||old?.world) || old.id!==next.id || old.game!==next.game;
    const advanced=!first && next.rev!==old.rev;
    const animateNow=advanced && next.rev===old.rev+1 && next.events?.length && !document.hidden;
    const crossed=first||!!next.state!==!!before;
    const changed=first || before?.actions!==next.state?.actions || priorWorld?.actions!==next.world?.actions;
    const preserveTown=!town.hidden && !changed && next.phase==='world' && next.world?.side===next.you;
    if(!preserveTown) resetTown();
    musterKey='';
    if(crossed || modal==='reinvite' && next.peer || modal==='pending' || modal==='net-error') closePanel(false);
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
    if(finished()) results();
    else if(first) announce('Match joined · '+D.factions[next.you].name,1650);
    else if(advanced && isHuman()) audio.play('turn');
  }
  function connect(createOptions,accept=false) {
    if(!room?.available()) return waitForTurn();
    show('pending','Private match','Connecting','<p class="intro">Checking your seat…</p>',{small:true,fixed:true});
    room.connect({onPacket,onStatus(ok,peer){
      connected=ok;
      if(packet && typeof peer==='boolean') packet.peer=peer;
      setConnection();
    },onClosed:()=>returnLocal('The private match has ended.')},createOptions).then(()=>{
      if(accept && packet?.phase==='invite')return room.join();
    }).catch(e=>connectionError(e.message));
  }

  function dismiss() {
    if(!panel.querySelector('.close') && !['results'].includes(modal)) return;
    closePanel();
  }
  function act(action,el) {
    if (busy && action!=='sound') return;
    switch(action) {
      case 'close':dismiss();break;
      case 'menu':menu();break;
      case 'help':help();break;
      case 'map-help':help(false,true);break;
      case 'battle-help':help(false,false);break;
      case 'visit':if(onMap()&&canPlay()){closePanel(false);M.goTown();}break;
      case 'end':if(onMap()&&canPlay())worldCommand({type:'end'});break;
      case 'return-map':resumeMap();break;
      case 'quick':draft.world=false;draft.town=false;setup(false);break;
      case 'adventure':draft.world=true;setup(false);break;
      case 'resume-other':
        if(load(!world)){prepare();rememberMode();draw();waitForTurn();if(finished())results();}
        else toast('Could not load that save.');
        break;
      case 'log':log();break;
      case 'sound':prefs.sound=!prefs.sound;usePrefs();if(prefs.sound) audio.play('click');break;
      case 'book':if(spell) cancelSpell();else book();break;
      case 'cancel-spell':cancelSpell();break;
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
        else start({...config(),first:1-config().first});
        break;
      case 'host':host();break;
      case 'host-code':setup('code');break;
      case 'host-guide':hostGuide();break;
      case 'room':roomInfo();break;
      case 'retry':connect();break;
      case 'offline':returnLocal();break;
      case 'join':
        el.disabled=true;el.textContent='Joining…';
        room.join().catch(e=>connectionError(e.message));break;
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
        room.replaceGuest().then(url=>{
          show('reinvite','Private match','Replacement invite',`<p class="intro">The old guest session is closed. Share this link to resume from the current turn.</p>${inviteControls(url)}`);
        }).catch(e=>connectionError(e.message));break;
      case 'confirm-leave':confirmLeave();break;
      case 'leave':case 'cancel-room':
        room.send('leave').catch(e=>connectionError(e.message));break;
      case 'surrender':show('surrender','Private match','Concede match?',`<p class="intro">Your opponent will win the entire match.</p><div class="actions">${btn('close','Keep playing')}${btn('concede','Concede','danger')}</div>`,{small:true});break;
      case 'concede':room.send('concede').catch(e=>connectionError(e.message));break;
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
    if(data.choice) {
      const key=data.choice,value=data.value;
      draft[key]=key==='human'?Number(value):['town','world'].includes(key)?value==='true':value;
      const top=panel.scrollTop;
      setup(onlineLaunch);
      panel.scrollTop=top;
      panel.querySelector(`[data-choice="${key}"][data-value="${value}"]`)?.focus({preventScroll:true});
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
    if(panel.open||busy) return;
    const key=e.key.toLowerCase();
    const actions={...(onMap()?{e:'end',t:'visit'}:{s:'book',w:'wait',d:'defend'}),m:'sound',l:'log','?':'help',escape:spell?'cancel-spell':'menu'};
    if(key==='i' && onMap()) return hero(config().mode==='hotseat'?world.side:humanSide());
    if(key==='i' && R.active(s)) return inspect(R.active(s).id);
    if(Object.hasOwn(actions,key)) {e.preventDefault();act(actions[key]);}
  });
  $('queue').addEventListener('pointerover',e=>{
    const el=e.target.closest('[data-inspect]');
    if(el && e.pointerType!=='touch') F.inspectOrder(s.units[Number(el.dataset.inspect)],el);
  });
  $('queue').addEventListener('pointerleave',F.clear);
  const extraHint={book:'Cast one commander spell per round',wait:'Act later in this round, after other stacks',defend:'Take 40% less troop damage until your next turn'};
  $('commands').addEventListener('pointerover',e=>{
    const key=e.target.closest('[data-do]')?.dataset.do;
    if(extraHint[key] && !busy && e.pointerType!=='touch') $('hint').textContent=extraHint[key];
  });
  $('commands').addEventListener('pointerleave',()=>{if(!busy) F.hint(hint());});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden) waitForTurn();});
  F.setup({command:perform,inspect,toast,busy:()=>busy,cancelSpell});
  const journey=root.BannerJourney.create({show,btn,panel,world:()=>world,allowed:canPlay,commit:worldCommand,close:closePanel,controller});
  M.setup({busy:()=>busy,command:worldCommand,visit:visitTown,toast,...journey});
  usePrefs();load(!directBattle);draw();
  if(room.landingCode()&&!room.available())openInvitation(room.landingCode());
  else connect();
  if(finished()&&!panel.open) results();
})(globalThis);
