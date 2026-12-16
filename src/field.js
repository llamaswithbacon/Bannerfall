(function(root) {
  'use strict';
  const R = root.BannerRules, D = root.BannerData, A = root.BannerArt;
  const $ = id => document.getElementById(id);
  const field = $('field'), grid = $('grid'), troops = $('troops'), fx = $('effects');
  const nodes = new Map(), hexes = new Map();
  const cx = t => (R.x(t)+0.5)*100, cy = t => (R.row(t)+2/3)*100;
  const xp = t => cx(t)/13, yp = t => cy(t)*3/22;
  const place = t => `left:${xp(t)}%;top:${yp(t)}%;`;
  const vertices = [[0,-2], [50,-1], [50,1], [0,2], [-50,1], [-50,-1]];
  const vertex = (t,i) => [cx(t)+vertices[i][0],cy(t)+vertices[i][1]*100/3].join(',');
  const icon = A.icon;
  let s, a, legal, spell, allowed, targets, callbacks, lastMap = '', focusTile, pointerTile = null;
  let hoverPath = null, hintText = '', touchTarget = null;
  const isTouch = () => window.matchMedia('(hover: none)').matches;
  const lowMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const artPath = (folder,u) => `assets/${u.faction>=3?'sprites':folder}/${R.def(u).key}.webp`;

  function setup(handlers) {
    callbacks = handlers;
    grid.innerHTML = R.tiles.map(t =>
      `<polygon points="${vertices.map((_,i)=>vertex(t,i)).join(' ')}" role="button" tabindex="-1" data-cell="${t}" class="hex"/>`
    ).join('') + '<path class="edge"/><polyline class="route"/><circle class="destination" r="6" visibility="hidden"/>';
    for (const p of grid.querySelectorAll('.hex')) hexes.set(Number(p.dataset.cell),p);
    $('motes').innerHTML = Array.from({length:32},(_,i)=>{
      const n = i%4===0?3:2;
      return `<i style="width:${n}px;height:${n}px;left:${(i*37+1)%101}%;animation-delay:-${i*2.73}s;animation-duration:${10+i%9*1.6}s"></i>`;
    }).join('');
    for (const u of D.units.slice(0,2).flat()) for (const kind of ['sprites','march','action']) {
      const preload = new Image();
      preload.src = `assets/${kind}/${u.key}.webp`;
    }
    field.addEventListener('pointerover',e=>{
      if (e.pointerType==='touch') return;
      const el = e.target.closest('[data-cell]');
      if (el) point(Number(el.dataset.cell));
    });
    field.addEventListener('pointerleave',e=>{ if(e.pointerType!=='touch') clear(); });
    field.addEventListener('focusin',e=>{
      const el=e.target.closest('[data-cell]');
      if (el && e.target.matches(':focus-visible')) point(Number(el.dataset.cell));
    });
    field.addEventListener('focusout',()=>clear());
    field.addEventListener('contextmenu',e=>{
      e.preventDefault();
      const el=e.target.closest('[data-cell]');
      if (!el) return;
      const u=R.at(s,Number(el.dataset.cell));
      if (spell) callbacks.cancelSpell();
      else if(u) callbacks.inspect(u.id);
    });
    field.addEventListener('click',e=>{
      const el=e.target.closest('[data-cell]');
      if (!el || !s || callbacks.busy()) return;
      select(Number(el.dataset.cell), e.pointerType==='touch'||(isTouch() && e.detail));
    });
    field.addEventListener('keydown',e=>{
      const el=e.target.closest('[data-cell]');
      if(!el) return;
      const key=e.key, p=Number(el.dataset.cell);
      if ((key==='Enter'||key===' ') && el.namespaceURI.includes('svg')) {
        e.preventDefault();select(p,false);return;
      }
      if(!key.startsWith('Arrow')) return;
      e.preventDefault();
      const vertical=key==='ArrowUp'||key==='ArrowDown';
      const sign=(key==='ArrowLeft'||key==='ArrowUp')?-1:1;
      const next=R.neighbors[p].find(n=> vertical ?
        R.row(n)-R.row(p)===sign && R.col(n)===R.col(p) :
        R.row(n)===R.row(p) && R.col(n)-R.col(p)===sign
      ) ?? (vertical?R.neighbors[p].find(n=>R.row(n)-R.row(p)===sign):undefined);
      if(next!==undefined) {
        hexes.get(focusTile).setAttribute('tabindex','-1');
        focusTile=next;
        hexes.get(next).setAttribute('tabindex','0');
        hexes.get(next).focus({preventScroll:true});
      }
    });
  }

  function landscape(key) {
    if (lastMap===key) return;
    lastMap=key;
    $('arena').dataset.map=key;
    $('landscape').style.backgroundImage=`url("assets/battlefields/${key}.webp")`;
    $('objects').innerHTML=[...R.rocks[key]].map(([pos,kind])=>
      `<div class="obstacle ${kind}" style="${place(pos)}z-index:${R.row(pos)*2+1}"><img src="assets/battlefields/${kind}.webp" alt=""></div>`
    ).join('');
  }

  function markers(u) {
    const harm=(u.poisonRounds||u.diseaseRounds||u.decay?icon('affliction'):'')+
      (u.slow||u.weak?icon('weaken'):'');
    return `<span class="buffs">${harm}${u.guard?icon('shield'):''}${u.waited && s.queue.includes(u.id)?icon('hour'):''}${['fury','ward'].filter(k=>u[k]).map(k=>`<img src="assets/icons/${k}.webp" alt="">`).join('')}</span>`;
  }

  function piece(u) {
    const d=R.def(u);
    const el=document.createElement('button');
    el.className=`troop side${u.side}`;
    el.dataset.id=u.id;
    el.dataset.unit=identity(u);
    el.innerHTML=`<span class="ring"></span><span class="pointer"></span>
      <span class="piece">${[['sprites','idle'],['march','march'],['action','action']].map(([folder,pose])=>
        `<img class="${pose}" alt="" draggable="false" src="${artPath(folder,u)}">`).join('')}</span>
      <span class="count"><b></b><i></i></span><span class="buffs"></span><span class="hit-area"></span>`;
    el.style.setProperty('--size',d.size);
    if(([1,2,4].includes(u.faction??u.side)?1:0)!==u.side) el.style.setProperty('--native-facing','-1');
    troops.append(el);
    nodes.set(u.id,el);
    return el;
  }
  function updateBadge(el,u) {
    el.querySelector('.count b').textContent=R.count(u);
    el.style.setProperty('--life',`${100*u.hp/u.max}%`);
  }
  function placePiece(el,pos) {
    el.style.left=xp(pos)+'%';
    el.style.top=yp(pos)+'%';
    el.style.zIndex=R.row(pos)*2+2;
    el.dataset.cell=pos;
  }
  // A unit id only names a stack within one battle. Mixed overworld fields can
  // hold more than twelve stacks, so drop pieces that no longer match a living
  // unit of the same flank, tradition and role before drawing.
  const identity=u=>`${u.side}:${u.faction??u.side}:${u.slot}`;
  function rebuildTroops() {
    for (const [id,el] of nodes) {
      const u=s.units[id];
      if(!u || u.id!==id || !u.hp || el.dataset.unit!==identity(u)) {el.remove();nodes.delete(id);}
    }
    for (const u of s.units) {
      if (!u.hp) continue;
      const el=nodes.get(u.id)||piece(u);
      const ally=Boolean(spell && targets.has(u.id) && a.side===u.side);
      const enemy=Boolean(a && u.side!==a.side && (spell?targets.has(u.id):legal.attacks.has(u.id)));
      el.className=`troop side${u.side}${u===a?' current':''}${ally?' spell-target legal':''}${enemy?' enemy-target legal':''}`;
      el.setAttribute('aria-label',`${R.count(u)} ${R.name(u)}, ${s.names?.[u.side]||D.factions[s.config.factions?.[u.side]??u.side]?.name}, ${u.hp} health${R.status?.(u)?', '+R.status(u):''}${enemy?', attackable':''}`);
      el.style.removeProperty('--facing');
      el.querySelector('.buffs').outerHTML = markers(u);
      placePiece(el,u.pos);
      updateBadge(el,u);
    }
  }
  function render(state, canPlay, spellKey, showGrid) {
    clear();
    s=state; a=R.active(s); spell=spellKey; allowed=canPlay;
    landscape(s.config.map);
    field.classList.toggle('no-lines', !showGrid);
    field.dataset.side=a?.side??0;
    targets=new Set(spell ? R.spellTargets(s,spell).map(u=>u.id) : []);
    legal=allowed && !spell? R.choices(s) : {moves:new Map(),attacks:new Map()};
    focusTile=a?.pos??R.tile(6,3);
    let outline='';
    for(const [p,el] of hexes) {
      const u=R.at(s,p), block=R.rocks[s.config.map].has(p);
      const open=legal.moves.has(p);
      let cls='hex';
      if(open) cls+=' open';
      if(block) cls+=' blocked';
      if(u && u===a) cls+=' selected';
      if(u && (legal.attacks.has(u.id)||targets.has(u.id))) cls+=u.side===a.side?' friendly':' target';
      el.setAttribute('class',cls);
      el.setAttribute('tabindex',p===focusTile?'0':'-1');
      el.setAttribute('aria-label',`Hex ${R.col(p)+1}, ${R.row(p)+1}. ${u?R.name(u):block?'Obstacle':open?'Move here':'Open ground'}`);
      if (!open) continue;
      for(let i=0;i<6;i++){
        const dy=[-1,0,1,1,0,-1][i],dx=[.5,1,.5,-.5,-1,-.5][i];
        const next=R.neighbors[p].find(n=>R.row(n)-R.row(p)===dy && R.x(n)-R.x(p)===dx);
        if(!legal.moves.has(next) && next!==a.pos) outline += `M${vertex(p,i)} L${vertex(p,(i+1)%6)}`;
      }
    }
    grid.querySelector('.edge').setAttribute('d',outline);
    rebuildTroops();
  }

  function tip(text, left, top, height=0) {
    const el=$('tip');
    el.innerHTML=text;
    el.hidden=false;
    const w=el.offsetWidth,h=el.offsetHeight,arena=$('arena').getBoundingClientRect();
    let y=top-h-11;
    if(y<6) y=top+height+11;
    el.style.top=Math.min(arena.height-h-4,Math.max(5,y))+'px';
    el.style.left=Math.max(6,Math.min(arena.width-w-6,left-w/2))+'px';
  }
  function unitTip(u,detail='',rect=null) {
    const d=R.def(u), status=A.status(u);
    const bb=rect || nodes.get(u.id)?.querySelector('.piece').getBoundingClientRect();
    if(!bb) return;
    tip(`<div class="lining"><strong>${d.name}</strong> <span>${R.count(u)} ×</span></div>
      <div class="note">${u.hp} / ${u.max} HP · ${d.trait}</div>
      ${status?`<div class="note">${status}</div>`:''}${detail}`,bb.left+bb.width/2,bb.top,bb.height);
  }
  function clear() {
    if(pointerTile!==null) hexes.get(pointerTile)?.classList.remove('aim');
    for(const el of nodes.values()) el.classList.remove('inspect');
    if(hoverPath) for(const p of hoverPath) hexes.get(p)?.classList.remove('onpath');
    grid.querySelector('.route')?.removeAttribute('points');
    grid.querySelector('.destination')?.setAttribute('visibility','hidden');
    hoverPath=null;pointerTile=null;touchTarget=null;
    $('tip').hidden=true;
    $('hint').textContent=hintText;
  }
  function hint(text) {
    hintText=text;
    $('hint').textContent=text;
  }
  function highlightPath(path) {
    if (!path?.length) return;
    hoverPath=path;
    const end=path[path.length-1];
    for (const t of path) hexes.get(t).classList.add('onpath');
    const points=R.def(a).flies ? [a.pos,end] : [a.pos,...path];
    grid.querySelector('.route').setAttribute('points',points.map(t=>cx(t)+','+cy(t)).join(' '));
    const dot=grid.querySelector('.destination');
    dot.setAttribute('cx',cx(end));dot.setAttribute('cy',cy(end));dot.setAttribute('visibility','visible');
  }

  function point(p,touch=false) {
    if (!s || callbacks.busy()) return;
    clear();
    pointerTile=p;
    const hex=hexes.get(p);
    const u=R.at(s,p);
    const path=legal.moves.get(p);
    if(u) {
      nodes.get(u.id)?.classList.add('inspect');
      const spec=legal.attacks.get(u.id);
      let detail='';
      if(spec){
        const f=R.preview(s,spec);
        const label=spec.ranged?(f.long?'Long shot':'Shoot'):(f.charge?`Charge +${f.charge}%`:'Strike');
        detail=`<div class="hot">${label} · ${f.amount} damage · ${f.kills} slain</div>
          <div>${f.reply?`Retaliation · ${f.reply} damage · ${f.losses} lost`:'No retaliation'}</div>`;
        highlightPath(spec.path);
        $('hint').textContent=`${label} · ${f.amount} damage · ${f.reply?f.reply+' returned':'No retaliation'}`;
      } else if(targets.has(u.id)){
        const val=R.spellAmount(s,spell,u);
        const effect=spell==='bolt'?val+' damage':spell==='mend'?'+'+val+' health':'2 charges';
        detail=`<div class="green">${D.spells[spell].name} · ${effect}</div>`;
      } else if (allowed && a && u.side!==a.side && !spell){
        detail='<div class="note">Beyond reach · Select to inspect</div>';
      }
      if(touch) detail+='<div class="green">Tap again to confirm</div>';
      unitTip(u, detail);
    } else if(path) {
      hex.classList.add('aim');
      highlightPath(path);
      const verb=R.def(a).flies?'Fly':'Move';
      const message=`${verb} ${path.length} ${path.length===1?'hex':'hexes'} · ${R.engaged(s,a,p)?'Strike or defend next':'Ends turn'}`;
      $('hint').textContent=touch?'Tap again to confirm · '+message:message;
    } else if(R.rocks[s.config.map].has(p)) {
      $('hint').textContent='Blocked ground · Flying troops can cross';
    }
    if(touch) touchTarget=p;
  }
  function select(p,touch) {
    if(!s || callbacks.busy()) return;
    const u=R.at(s,p);
    let cmd=null;
    if(allowed && spell) {
      if(u && targets.has(u.id)) cmd={type:'cast',spell,target:u.id};
      else return callbacks.toast('Choose a marked stack or cancel the spell.');
    } else if (allowed && u && legal.attacks.has(u.id)) {
      cmd={type:'attack',target:u.id};
    } else if (allowed && legal.moves.has(p)) {
      cmd={type:'move',to:p};
    } else if (u) {
      clear();
      return callbacks.inspect(u.id);
    }
    if(!cmd) {
      clear();
      if(allowed) callbacks.toast(R.rocks[s.config.map].has(p)?'This hex is blocked.':s.steps?'Strike a nearby foe or defend.':'Choose a highlighted hex within reach.');
      return;
    }
    if(touch && touchTarget!==p) return point(p,true);
    clear();
    callbacks.command(cmd);
  }
  function inspectOrder(u,el) {
    if(!nodes.has(u.id) || callbacks.busy()) return;
    clear(); nodes.get(u.id).classList.add('inspect');
    unitTip(u,'',el.getBoundingClientRect());
  }

  // Each event plays against the pre-order board. The final authoritative
  // snapshot is drawn once all motion has finished, including counters.
  let rate=1;
  const ms=n=>Math.max(0,Math.round(n*rate));
  const pause=n=>new Promise(ok=>setTimeout(ok,ms(n)));
  const pan=t=>Math.max(-.9,Math.min(.9,(R.x(t)-6)/8));
  function play(cue,t) {root.BannerAudio.play(cue,{pan:pan(t)});}
  async function animate(el,frames,duration,easing='ease-out'){
    if(!el?.animate || rate===0 || document.hidden) return;
    const anim=el.animate(frames,{duration:ms(duration),easing});
    try {await anim.finished;} catch { /* Cleared when the scene is replaced. */ }
  }
  function transient(cls,t,html='') {
    const el=document.createElement('div');
    el.className=cls;
    el.style.cssText=place(t);
    el.innerHTML=html;
    fx.appendChild(el);
    return el;
  }
  function floating(t,text,cls='') {
    const el=transient('pop '+cls,t,text);
    animate(el,[{translate:'0 -1vh',opacity:0},{translate:'0 -4vh',opacity:1,offset:.16},
      {translate:'0 -7vh',opacity:1,offset:.69},{translate:'0 -11vh',opacity:0}],980).then(()=>el.remove());
  }
  function burst(t,color) {
    const el=transient('flash',t);
    animate(el,[{scale:.4,opacity:.8},{scale:1.2,opacity:1,offset:.3},{scale:1.5,opacity:0}],255).then(()=>el.remove());
    if(!rate) return;
    for(let i=0;i<10;i++){
      const particle=transient('spark',t);
      if(color) particle.style.background=color;
      const angle=Math.PI*.2*i, reach=24+Math.random()*34;
      animate(particle,[{transform:'translate(0,-8px)',opacity:1},
        {transform:`translate(${Math.cos(angle)*reach}px,${Math.sin(angle)*reach-16}px)`,opacity:0}],230+Math.random()*160).then(()=>particle.remove());
    }
  }
  async function travel(u,el,event) {
    const d=R.def(u), source=event.from, dest=event.to;
    const duration=d.flies?320+event.path.length*51:180+event.path.length*94;
    const direction=R.x(dest)-R.x(source);
    const reversed=direction && (direction>0)!==(u.side===0);
    el.style.setProperty('--facing',reversed?'-1':'1');
    el.classList.add('moving');
    play(d.flies?'fly':d.charge?'hoof':'move',dest);
    const coords=t=>({left:xp(t)+'%',top:yp(t)+'%'});
    const frames=d.flies?[coords(source),coords(dest)]:[source,...event.path].map(coords);
    const stride=async()=>{
      const n=d.flies?2:Math.max(1,Math.ceil(duration/235));
      for(let i=0;i<n;i++){
        el.classList.add('striding');await pause(duration/(n*2));
        el.classList.remove('striding');await pause(duration/(n*2));
      }
    };
    const movement=d.flies?
      [{translate:'0 0'},{translate:'0 -58%',offset:.34},{translate:'0 -68%',offset:.61},{translate:'0 0'}]:
      Array.from({length:event.path.length*2+1},(_,i)=>({translate:i%2?'0 -6%':'0 0'}));
    await Promise.all([
      animate(el,frames,duration,d.flies?'ease-in-out':'linear'),
      animate(el.querySelector('.piece'),movement,duration,'ease-in-out'),stride()
    ]);
    el.classList.remove('moving','striding');
    placePiece(el,dest);
    u.pos=dest;
  }
  async function missile(a,t) {
    const el=transient('missile side'+a.side+(R.def(a).magic?' magic':''),a.pos);
    const rect=field.getBoundingClientRect();
    const dx=(xp(t.pos)-xp(a.pos))*rect.width/100,dy=(yp(t.pos)-yp(a.pos))*rect.height/100;
    el.style.rotate=Math.atan2(dy,dx)+'rad';
    await animate(el,[{left:xp(a.pos)+'%',top:(yp(a.pos)-5)+'%'},{left:xp(t.pos)+'%',top:(yp(t.pos)-4)+'%'}],135+R.distance(a.pos,t.pos)*19,'linear');
    el.remove();
  }
  async function impact(t, amount, kills, hp) {
    const el=nodes.get(t.id);
    t.hp=hp;
    burst(t.pos);
    play(hp?'hit':'death',t.pos);
    floating(t.pos,`−${amount}${kills?`<small>−${kills} ${R.name(t)}</small>`:''}`,'damage');
    if(!el) return;
    updateBadge(el,t);
    await animate(el.querySelector('.piece'),[
      {filter:'brightness(2.1)',translate:'0 0'},{filter:'brightness(1.25)',translate:(t.side===1?'7%':'-7%')+' 0'},
      {filter:'brightness(1)',translate:'0 0'}],190);
    if(!hp) {
      await animate(el,[{opacity:1},{opacity:0,translate:'0 16%'}],240);
      el.remove();nodes.delete(t.id);
    }
  }
  async function strike(u,el,t,e) {
    const d=R.def(u), delta=R.x(t.pos)-R.x(u.pos);
    const sign=Math.sign(delta)||(u.side?-1:1);
    const vertical=Math.sign(R.row(t.pos)-R.row(u.pos));
    const body=el.querySelector('.piece');
    el.style.setProperty('--facing',sign===(u.side?-1:1)?'1':'-1');
    if(e.counter) floating(u.pos,'Counter');
    if(e.ranged) {
      el.classList.add('striking');
      play(d.magic?'magic':'arrow',u.pos);
      await pause(105);
      await missile(u,t);
    } else {
      await animate(body,[{translate:'0 0'},{translate:`${sign*-9}% 0`}],100,'ease-in');
      el.classList.add('striking');
      play('melee',u.pos);
      await animate(body,[{translate:`${sign*-9}% 0`},{translate:`${sign*29}% ${vertical*15}%`}],120,'ease-in');
    }
    const hit=impact(t,e.amount,e.kills,e.hp);
    if(!e.ranged) await animate(body,[{translate:`${sign*29}% ${vertical*15}%`},{translate:'0 0'}],155);
    el.classList.remove('striking');
    await hit;
    await pause(90);
  }
  async function cast(t,e) {
    const k=e.spell, el=nodes.get(t.id);
    const glow=transient('spell-glow',t.pos,`<img src="assets/icons/${k}.webp" alt="">`);
    glow.style.setProperty('--shine',({bolt:'#82d8ff',mend:'#80ffae',fury:'#ff963f',ward:'#da9bff'})[k]);
    play(k,t.pos);
    const ring=animate(glow,[{scale:.35,opacity:0},{scale:1,opacity:1,offset:.3},{scale:1.1,opacity:.94,offset:.6},{scale:1.5,opacity:0}],730);
    await pause(250);
    if(k==='bolt') await impact(t,e.amount,-e.delta,e.hp);
    else {
      t.hp=e.hp;
      if(el) updateBadge(el,t);
      floating(t.pos,k==='mend'?`+${e.amount} HP`:D.spells[k].name,'positive');
    }
    await ring;
    glow.remove();
  }
  async function playEvents(events,before,speed) {
    clear();
    grid.querySelector('.selected')?.classList.remove('selected');
    rate=lowMotion.matches||document.hidden ? 0 : 1/speed;
    for(const e of events) {
      const u=before.units[e.actor],t=before.units[e.target];
      const el=nodes.get(e.actor);
      if(e.type==='round'){root.BannerAudio.play('round');continue;}
      if(!el) continue;
      if(e.type==='heal'&&t){
        t.hp=e.hp;
        const target=nodes.get(t.id);
        if(target)updateBadge(target,t);
        floating(t.pos,'+'+e.amount+' HP','positive');
      }
      if(e.type==='status'&&t){
        const label={slow:'Slowed',weak:'Weakened',decay:'Decay',disease:'Disease',poison:'Poison'};
        floating(t.pos,label[e.kind]||e.kind);
      }
      if(e.type==='affliction'&&t)await impact(t,e.amount,e.kills,e.hp);
      if(e.type==='move') await travel(u,el,e);
      if(e.type==='strike') await strike(u,el,t,e);
      if(e.type==='cast') await cast(t,e);
      if(e.type==='defend'||e.type==='wait') {
        play(e.type,u.pos);
        floating(u.pos,e.type==='wait'?'Wait':'Defend');
        await pause(285);
      }
    }
  }

  root.BannerField={setup,render,clear,hint,inspectOrder,playEvents,reset(){
    clear();nodes.clear();troops.replaceChildren();fx.replaceChildren();
  }};
})(globalThis);
