/* The camera lives entirely outside match state. Panning, zooming and
 * inspecting a rival never send orders or move the other players' view. */
(function(root){
  'use strict';
  const W=root.BannerWorld;
  const $=id=>document.getElementById(id);
  const viewport=$('world-view'),plane=$('map-plane'),atlas=$('atlas');
  const overview=$('overview'),mini=$('mini-map'),lens=$('map-window');
  const levels=[.45,.6,.78,1,1.23,1.5,1.85];
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let level=3,board,w,own,large=false,drag=null,blockClick=false,resetTrail;
  let focusId=null,previous,preview;
  const scroll=(x,y,instant=true)=>viewport.scrollTo({left:x,top:y,behavior:instant||reduced.matches?'instant':'smooth'});
  function windowRect(){
    if(!large||!plane.clientWidth)return;
    lens.style.left=100*viewport.scrollLeft/plane.clientWidth+'%';
    lens.style.top=100*viewport.scrollTop/plane.clientHeight+'%';
    lens.style.width=100*Math.min(1,viewport.clientWidth/plane.clientWidth)+'%';
    lens.style.height=100*Math.min(1,viewport.clientHeight/plane.clientHeight)+'%';
  }
  function overviewArt(){
    if(!large)return;
    const ctx=mini.getContext('2d'),width=mini.width,height=mini.height;
    const dx=width/board.cols,dy=height/board.rows;
    ctx.fillStyle='#21382e';ctx.fillRect(0,0,width,height);
    if(preview?.naturalWidth)ctx.drawImage(preview,0,0,width,height);
    ctx.fillStyle='#040a1b44';ctx.fillRect(0,0,width,height);
    const sight=W.vision?.(w,own);
    sight?.paint(ctx,width,height);
    const at=pos=>[(pos%board.cols+.5)*dx,(Math.floor(pos/board.cols)+.5)*dy];
    function keep(x,y){
      ctx.moveTo(x-8,y+6);ctx.lineTo(x-8,y-6);ctx.lineTo(x-4,y-6);ctx.lineTo(x-4,y-2);
      ctx.lineTo(x-2,y-2);ctx.lineTo(x-2,y-9);ctx.lineTo(x+2,y-9);ctx.lineTo(x+2,y-2);
      ctx.lineTo(x+4,y-2);ctx.lineTo(x+4,y-6);ctx.lineTo(x+8,y-6);ctx.lineTo(x+8,y+6);
      ctx.closePath();
    }
    // Every town is charted. Independent keeps are pale stone, a red spark
    // marks one with defenders and a gold halo marks the ones you hold.
    for(const site of sight?.sites||w.sites){
      if(site.kind!=='town'||site.spent)continue;
      const [x,y]=at(site.pos),neutral=site.owner==null;
      if(site.owner===own){
        ctx.beginPath();ctx.arc(x,y-1,12,0,2*Math.PI);
        ctx.fillStyle='#ffe28a40';ctx.fill();ctx.strokeStyle='#ffe28a';ctx.lineWidth=1.6;ctx.stroke();
      }
      ctx.beginPath();keep(x,y);
      ctx.fillStyle=neutral?'#bdb6a6':W.banner(site.owner,w).color;
      ctx.strokeStyle='#08101a';ctx.lineWidth=2.8;ctx.stroke();ctx.fill();
      if(site.guard?.some(n=>n>0)||neutral&&site.garrison?.some(n=>n>0)){
        ctx.beginPath();ctx.moveTo(x+9,y-13);ctx.lineTo(x+13,y-9);ctx.lineTo(x+9,y-5);ctx.lineTo(x+5,y-9);ctx.closePath();
        ctx.fillStyle='#ff5a3c';ctx.strokeStyle='#1a0703';ctx.lineWidth=1.5;ctx.stroke();ctx.fill();
      }
    }
    for(const h of w.heroes){
      if(sight&&!sight.visible(h.pos))continue;
      const [x,y]=at(h.pos),spotlight=h.id===focusId;
      ctx.beginPath();ctx.arc(x,y,spotlight?7:5,0,2*Math.PI);
      ctx.fillStyle=W.banner(h.side,w).color;ctx.strokeStyle='#08101a';ctx.lineWidth=2.8;
      ctx.stroke();ctx.fill();
      if(spotlight){
        ctx.beginPath();ctx.arc(x,y,10,0,2*Math.PI);
        ctx.strokeStyle='#fff2a7';ctx.lineWidth=2.5;ctx.stroke();
      }
    }
    windowRect();
  }
  function center(pos,force=false,instant=false){
    if(!board||pos==null)return;
    const dx=(pos%board.cols+.5)*plane.clientWidth/board.cols;
    const dy=(Math.floor(pos/board.cols)+.5)*plane.clientHeight/board.rows;
    const {clientWidth:width,clientHeight:height,scrollLeft:left,scrollTop:top}=viewport;
    if(force||dx<left+86||dx>left+width-86||dy<top+150||dy>top+height-80){
      scroll(dx-width*.5,dy-height*.56,instant);
    }
  }
  // Without a commander in the field the camera rests on a held town, then
  // on whoever is moving, and finally on the middle of the realm.
  function townOf(side){
    if(side==null)return null;
    return (W.town?W.town(w,side):null)||w.sites.find(s=>s.kind==='town'&&!s.spent&&s.owner===side);
  }
  function focusTarget(){
    const hero=W.active(w,own);
    if(hero)return hero;
    const seat=townOf(own);
    if(seat)return {id:'town-'+own+'-'+seat.pos,pos:seat.pos};
    const other=!W.vision&&W.active(w);
    if(other)return other;
    const theirs=!W.vision&&townOf(w.side);
    if(theirs)return {id:'town-'+w.side+'-'+theirs.pos,pos:theirs.pos};
    return {id:'realm',pos:Math.floor(board.rows/2)*board.cols+Math.floor(board.cols/2)};
  }
  function focus(){
    if(w)center(focusTarget()?.pos,true);
  }
  function size(){
    if(!large||viewport.hidden)return;
    const fit=Math.max(viewport.clientWidth/(board.cols*64),viewport.clientHeight/(board.rows*48));
    const scale=Math.max(fit,levels[level]);
    plane.style.width=Math.round(64*board.cols*scale)+'px';
    plane.style.height=Math.round(48*board.rows*scale)+'px';
    plane.style.setProperty('--extent',Math.round(64*scale*100)/100+'px');
    $('zoom-in').disabled=level===levels.length-1;
    $('zoom-out').disabled=level===0||scale<=fit;
    windowRect();
  }
  function zoom(step,clientX,clientY){
    if(!large)return;
    const r=viewport.getBoundingClientRect();
    const x=clientX==null?r.width/2:clientX-r.left,y=clientY==null?r.height/2:clientY-r.top;
    const oldX=(viewport.scrollLeft+x)/plane.clientWidth,oldY=(viewport.scrollTop+y)/plane.clientHeight;
    const prev=plane.clientWidth;
    do{
      level=Math.min(levels.length-1,Math.max(0,level+step));size();
    }while(step>0&&level<levels.length-1&&plane.clientWidth===prev);
    scroll(oldX*plane.clientWidth-x,oldY*plane.clientHeight-y);
    resetTrail();
  }
  function loadMap(next){
    board=next;large=board.players>2;
    viewport.classList.toggle('large',large);
    plane.style.width='';plane.style.height='';plane.style.removeProperty('--extent');
    $('terrain').replaceChildren();
    $('trail').setAttribute('viewBox',`0 0 ${board.cols*100} ${board.rows*100}`);
    previous=null;level=window.innerWidth<600?2:3;
    if(!large){scroll(0,0);return;}
    const base='assets/terrain/'+board.id;
    const pieces=board.players===8?4:1;
    $('terrain').className=pieces===4?'quarters':'';
    for(let i=0;i<pieces;i++){
      const image=new Image();
      image.src=base+'-'+i+'.webp';image.draggable=false;image.alt='';
      $('terrain').append(image);
    }
    preview=new Image();preview.onload=overviewArt;preview.src=base+'-map.webp';
    mini.height=Math.round(mini.width*board.rows*48/(board.cols*64));
    size();
  }
  function render(state,player,fallback,allowed){
    const next=W.board(state),changed=next!==board||w?.config.seed!==state.config.seed;
    w=state;own=player;
    if(next!==board)loadMap(next);
    atlas.hidden=!large;
    const focusHero=focusTarget()||{id:'anchor',pos:fallback};
    focusId=focusHero.id;
    if(large){
      $('standings').innerHTML=`${root.BannerArt.icon('crown')} ${W.living(w).length}/${w.players.length}`;
      overviewArt();
    }
    if(changed||previous!==focusId||allowed&&W.isHuman(w,own)&&previous==null)center(focusHero.pos,true,true);
    previous=focusId;
  }
  function jump(e){
    const rect=overview.getBoundingClientRect();
    scroll((e.clientX-rect.left)/rect.width*plane.clientWidth-viewport.clientWidth/2,
      (e.clientY-rect.top)/rect.height*plane.clientHeight-viewport.clientHeight/2);
    resetTrail();
  }
  function setup(reset){
    resetTrail=reset;
    viewport.addEventListener('scroll',windowRect,{passive:true});
    if(root.ResizeObserver){
      let lastWidth=0,lastHeight=0;
      new ResizeObserver(()=>{
        if(!viewport.clientWidth||!viewport.clientHeight)return;
        const resized=lastWidth!==viewport.clientWidth||lastHeight!==viewport.clientHeight;
        lastWidth=viewport.clientWidth;lastHeight=viewport.clientHeight;
        size();windowRect();
        if(resized&&w)center(focusTarget()?.pos,true,true);
      }).observe(viewport);
    }
    viewport.addEventListener('wheel',e=>{
      if(!large||e.ctrlKey||Math.abs(e.deltaY)<2)return;
      e.preventDefault();zoom(e.deltaY<0?1:-1,e.clientX,e.clientY);
    },{passive:false});
    $('zoom-out').onclick=()=>zoom(-1);
    $('zoom-in').onclick=()=>zoom(1);
    $('find-hero').onclick=focus;
    const fold=$('fold-map');
    if(fold)fold.onclick=()=>{
      const closed=atlas.classList.toggle('folded');
      fold.setAttribute('aria-expanded',String(!closed));
      fold.title=closed?'Show map':'Hide map';
      fold.setAttribute('aria-label',fold.title);
      fold.textContent=closed?'Map':'⌄';
      windowRect();
    };
    overview.addEventListener('pointerdown',e=>{
      if(e.button!==0)return;
      overview.setPointerCapture(e.pointerId);jump(e);
    });
    overview.addEventListener('pointermove',e=>{if(overview.hasPointerCapture(e.pointerId))jump(e);});
    overview.addEventListener('click',e=>{if(e.detail===0)focus();});
    viewport.addEventListener('pointerdown',e=>{
      blockClick=false;
      if(!large||e.pointerType==='touch'||e.button!==0)return;
      drag={id:e.pointerId,x:e.clientX,y:e.clientY,left:viewport.scrollLeft,top:viewport.scrollTop};
    });
    viewport.addEventListener('pointermove',e=>{
      if(!drag||drag.id!==e.pointerId||!(e.buttons&1))return;
      const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
      if(!blockClick&&Math.hypot(dx,dy)<5)return;
      if(!blockClick){
        viewport.setPointerCapture(e.pointerId);viewport.classList.add('panning');
        resetTrail();blockClick=true;
      }
      scroll(drag.left-dx,drag.top-dy);
    },true);
    const finish=e=>{
      if(drag?.id!==e.pointerId)return;
      drag=null;viewport.classList.remove('panning');
    };
    root.addEventListener('pointerup',finish);root.addEventListener('pointercancel',finish);
    viewport.addEventListener('click',e=>{
      if(blockClick&&e.detail){e.stopPropagation();e.preventDefault();}
      blockClick=false;
    },true);
  }
  root.BannerAtlas={setup,render,center,focus,zoom,panning:()=>!!(drag&&blockClick)};
})(globalThis);
