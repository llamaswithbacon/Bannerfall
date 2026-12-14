/* The adventure dialogs read the current army and propose orders. The
 * world's rules recheck every change, including online troop transfers. */
(function(root){
  'use strict';
  const W=root.BannerWorld,D=root.BannerData,A=root.BannerArt;
  const {portrait,icon}=A;
  const sum=a=>a.reduce((n,v)=>n+v,0);
  function create({show,btn,panel,world,allowed,commit,visit,close,controller}){
    const selection=(kind,id,label,style='')=>`<button class="btn ${style}" data-${kind}="${id}">${label}</button>`;
    function details(id){
      const w=world();
      const h=W.byId(w,id);
      if(!h) return;
      const a=W.active(w), info=W.leader(h), group=W.party(w,h.side);
      const own=allowed()&&h.side===w.side;
      const trades=own?group.filter(u=>u!==a && (h===a||u===h) && W.nextTo(a,u)):[];
      const first=W.leader(a);
      const buttons=[];
      if(own && h!==a) buttons.push(selection('select',id,'Take command','primary'));
      if(own && h===a && h.pos===W.homes[h.side]) buttons.push(btn('visit','Enter town','primary'));
      for(const other of trades) buttons.push(selection('exchange',other.id,'Trade with '+W.leader(h===a?other:a).name));
      show('commander',info.title+' &nbsp;·&nbsp; '+controller(h.side),info.name,`
        <div class="inspect-captain">
          <img class="captain-art" src="${info.portrait}" alt="">
          <div>
            <p>${icon('wing')} &nbsp; ${h.moves} / ${info.speed} movement</p>
            <p><i class="gem"></i> &nbsp; ${h.mana} / ${W.capacity(h)} mana</p>
            <p class="emphasis">${h.relics?h.relics+' shrine relic'+(h.relics===1?'':'s'):D.factions[h.side].name}</p>
          </div>
        </div>
        <p class="intro">${info.description}</p>
        <div class="unit-roster">${h.troops.map((n,slot)=>`<button data-roster="${id}" data-slot="${slot}">
          ${portrait({side:h.side,slot})}<span>${D.units[h.side][slot].name}</span><b>${n||'–'}</b>
        </button>`).join('')}</div>
        ${group.length>1?`<div class="commander-list">${group.map(u=>`<button data-details="${u.id}" aria-pressed="${u===h}"><img src="${W.leader(u).portrait}" alt=""><b>${W.leader(u).name}</b></button>`).join('')}</div>`:''}
        ${own && group.length>1 && !trades.length?`<p class="note">Move an ally next to ${first.name} to exchange troops.</p>`:''}
        <div class="actions">${btn('close','Back to map',buttons.length?'':'primary')}${buttons.join('')}</div>`);
    }
    function roster(id,slot){
      const h=W.byId(world(),id);
      if(!h)return;
      const d=D.units[h.side][slot],n=h.troops[slot];
      const items=[['Health each',d.hp],['Damage each',d.damage],['Armor',d.armor+'%'],['Movement',d.speed],['Initiative',d.initiative],['Counters',d.counters||1]];
      show('inspect',W.leader(h).name+' &nbsp;·&nbsp; '+d.role,d.name,`
        <div class="inspect-art side${h.side}"><img src="assets/sprites/${d.key}.webp" alt="${d.name}"><span class="stack-n">×${n}</span></div>
        <div class="inspect-grid">${items.map(([k,v])=>`<div>${k}<b>${v}</b></div>`).join('')}</div>
        <p class="trait"><b>${d.trait}</b> ${d.description}</p>
        ${!n?'<p class="note">Visit your town to recruit this unit.</p>':''}
        <div class="actions">${selection('details',id,'Commander')}${btn('close','Back to map','primary')}</div>`,{small:true});
    }
    function exchange(id) {
      const w=world(),a=W.active(w),b=W.byId(w,id);
      if(!allowed()||!b||a.side!==b.side||!W.nextTo(a,b))return;
      const total=a.troops.map((v,i)=>v+b.troops[i]);
      const left=W.leader(a),right=W.leader(b);
      show('exchange','Army management','Exchange troops',`
        <p class="intro">Move the sliders toward the commander who should receive each troop.</p>
        <div class="traders"><div><img src="${left.portrait}" alt="">${left.name}</div>${icon('arrow')}<div>${right.name}<img src="${right.portrait}" alt=""></div></div>
        <div class="exchange-table">${total.map((n,i)=>n?`<label class="exchange-row">
          <span>${D.units[a.side][i].name}</span><b>${a.troops[i]}</b><input type="range" value="${b.troops[i]}" min="0" max="${n}" step="1" data-transfer="${i}" aria-label="${D.units[a.side][i].name} for ${right.name}"><b>${b.troops[i]}</b>
        </label>`:'').join('')}</div>
        <p class="emphasis" id="transfer-hint" role="status"></p>
        <div class="actions">${btn('close','Cancel')}<button class="btn primary" id="apply-exchange">Exchange</button></div>`);
      const troops=a.troops.slice();
      const confirm=panel.querySelector('#apply-exchange');
      function update() {
        const empty=sum(troops)===0||sum(troops)===sum(total);
        confirm.disabled=empty||troops.every((n,i)=>n===a.troops[i]);
        panel.querySelector('#transfer-hint').textContent=empty?'Each commander needs at least one troop.':
          `${left.name} · ${sum(troops)}   /   ${right.name} · ${sum(total)-sum(troops)}`;
      }
      for(const slider of panel.querySelectorAll('[data-transfer]')){
        slider.addEventListener('input',()=>{
          const i=Number(slider.dataset.transfer);
          troops[i]=total[i]-Number(slider.value);
          slider.previousElementSibling.textContent=troops[i];
          slider.nextElementSibling.textContent=slider.value;
          update();
        });
      }
      confirm.addEventListener('click',()=>{close(false);commit({type:'exchange',id,troops});});
      update();
    }
    function encounter(order,other){
      const w=world(),h=W.active(w);
      if(!allowed()) return;
      const preview=structuredClone(w);
      if(!W.act(preview,order)||!preview.encounter) return;
      const battle=W.battle(preview);
      const heading=other?W.leader(other).name:'Shrine wardens';
      const stacks=[h.side,1-h.side].map(side=>`
        <div><h3>${side===h.side?W.leader(h).name:heading}</h3>
        <div class="scouting">${battle.config.armies[side].map((n,slot)=>n?`<span class="side${side}" title="${D.units[side][slot].name}">${portrait({side,slot})}<b>${n}</b><small>${D.units[side][slot].name}</small></span>`:'').join('')}</div></div>`).join('');
      show('encounter',D.maps[battle.config.map].name,other?'Engage the enemy?':'Challenge the shrine?',`
        <p class="intro">${other?'The defeated commander and their troops will be lost.':'Victory brings 800 gold and a relic that grants 4 more maximum mana. A defeated commander is lost.'}</p>
        <div class="scout-armies">${stacks}</div>
        <div class="actions">${btn('close','Stay here')}<button class="btn primary" id="fight-now">${icon('sword')} Engage</button></div>`);
      panel.querySelector('#fight-now').addEventListener('click',()=>{close(false);commit(order);});
    }
    panel.addEventListener('click',e=>{
      const el=e.target.closest('button');
      if(!el||el.disabled||!world()||world().encounter)return;
      const d=el.dataset;
      if(d.details!==undefined) details(Number(d.details));
      if(d.roster!==undefined) roster(Number(d.roster),Number(d.slot));
      if(d.select!==undefined && allowed()){close(false);commit({type:'select',id:Number(d.select)});}
      if(d.exchange!==undefined) exchange(Number(d.exchange));
    });
    return {details,roster,encounter};
  }
  root.BannerJourney={create};
})(globalThis);
