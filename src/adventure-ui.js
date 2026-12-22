/* The adventure dialogs read the current army and propose orders. The
 * world's rules recheck every change, including online troop transfers. */
(function(root){
  'use strict';
  const W=root.BannerWorld,D=root.BannerData,A=root.BannerArt;
  const {portrait,icon}=A;
  const sum=a=>a.reduce((n,v)=>n+v,0);
  const rankCount=(a,i)=>a[i]||0;
  const stackTypes=a=>a.filter(n=>n>0).length;
  function create({show,btn,panel,world,allowed,commit,visit,close,controller}){
    const selection=(kind,id,label,style='')=>`<button class="btn ${style}" data-${kind}="${id}">${label}</button>`;
    const unitCaption=(faction,native)=>faction!==native?`<small>${D.factions[faction].name}</small>`:'';
    function details(id){
      const w=world();
      const h=W.byId(w,id);
      if(!h) return;
      const a=W.active(w), info=W.leader(h), group=W.party(w,h.side).filter(u=>root.BannerMap?.visible?.(u.pos)??true);
      const own=allowed()&&h.side===w.side;
      const trades=own&&a?group.filter(u=>u!==a && (h===a||u===h) && W.nextTo(a,u,w)):[];
      const first=a&&W.leader(a);
      const native=W.faction(h.side,w);
      const buttons=[];
      if(own && h!==a) buttons.push(selection('select',id,'Take command','primary'));
      if(own && h===a && W.towns(w,h.side).length) buttons.push(btn('visit','Enter town','primary'));
      for(const other of trades) buttons.push(selection('exchange',other.id,'Trade with '+W.leader(h===a?other:a).name));
      show('commander',info.title+' &nbsp;·&nbsp; '+controller(h.side),info.name,`
        <div class="inspect-captain">
          <img class="captain-art" src="${info.portrait}" alt="">
          <div>
            <p>${icon('wing')} &nbsp; ${h.moves} / ${info.speed} movement</p>
            <p><i class="gem"></i> &nbsp; ${h.mana} / ${W.capacity(h)} mana</p>
            <p class="emphasis">${h.relics?h.relics+' shrine relic'+(h.relics===1?'':'s'):W.banner(h.side,w).name}</p>
          </div>
        </div>
        <p class="intro">${info.description}</p>
        <div class="unit-roster">${W.ranks(h.troops).map(rank=>{
          const u=W.unit(h.side,rank,w),d=D.units[u.faction][u.slot],n=rankCount(h.troops,rank);
          const foreign=u.faction!==native;
          return `<button data-roster="${id}" data-slot="${rank}"${foreign?' class="foreign"':''}>
            ${portrait(u)}<span>${d.name}${unitCaption(u.faction,native)}</span><b>${n||'–'}</b>
          </button>`;
        }).join('')}</div>
        ${group.length>1?`<div class="commander-list">${group.map(u=>`<button data-details="${u.id}" aria-pressed="${u===h}"><img src="${W.leader(u).portrait}" alt=""><b>${W.leader(u).name}</b></button>`).join('')}</div>`:''}
        ${own && group.length>1 && !trades.length && first?`<p class="note">Move an ally next to ${first.name} to exchange troops.</p>`:''}
        <div class="actions">${btn('close','Back to map',buttons.length?'':'primary')}${buttons.join('')}</div>`);
    }
    function roster(id,slot){
      const w=world(),h=W.byId(w,id);
      if(!h)return;
      const u=W.unit(h.side,slot,w);
      if(!u)return;
      const d=D.units[u.faction][u.slot],n=rankCount(h.troops,slot),native=W.faction(h.side,w);
      const foreign=u.faction!==native;
      const canRecruit=W.towns(w,h.side).some(t=>W.faction(t.house??t.owner??h.side,w)===u.faction);
      const note=!n?(canRecruit?'Visit a town to recruit this unit.':W.towns(w,h.side).length?'Capture a matching town to recruit this unit.':'Capture a town to recruit this unit.'):'';
      const items=[['Health each',d.hp],['Damage each',d.damage],['Armor',d.armor+'%'],['Movement',d.speed],['Initiative',d.initiative],['Counters',d.counters||1]];
      show('inspect',W.leader(h).name+' &nbsp;·&nbsp; '+d.role+(foreign?' &nbsp;·&nbsp; '+D.factions[u.faction].name:''),d.name,`
        <div class="inspect-art side${h.side}"><img src="assets/sprites/${d.key}.webp" alt="${d.name}"><span class="stack-n">×${n}</span></div>
        <div class="inspect-grid">${items.map(([k,v])=>`<div>${k}<b>${v}</b></div>`).join('')}</div>
        <p class="trait"><b>${d.trait}</b> ${d.description}</p>
        ${note?`<p class="note">${note}</p>`:''}
        <div class="actions">${selection('details',id,'Commander')}${btn('close','Back to map','primary')}</div>`,{small:true});
    }
    function trade(){
      const w=world(),a=W.active(w);
      if(!allowed()||!a)return;
      const others=W.party(w).filter(h=>h!==a);
      if(others.length===1&&W.nextTo(a,others[0],w))return exchange(others[0].id);
      const paths=W.routes(w,a);
      const rows=others.map(h=>{
        const name=W.leader(h).name;
        if(W.nextTo(a,h,w))return selection('exchange',h.id,'Trade with '+name,'primary');
        const path=paths.get(h.pos);
        const steps=path?Math.min(a.moves,path.length-1):0;
        if(!steps)return `<button class="btn" disabled>${name} · ${a.moves?'Route blocked':'No moves left'}</button>`;
        return selection('meet',path[steps-1],(steps===path.length-1?'Ride to ':'Ride toward ')+name+' · '+steps+' step'+(steps===1?'':'s'));
      });
      show('trade','Army management','Trade troops',`
        <p class="intro">${W.leader(a).name} can trade with any of your commanders on an adjacent tile. Riding costs movement. Once beside them, tap Trade again.</p>
        <div class="actions" style="flex-direction:column">${rows.join('')}${btn('close','Cancel')}</div>`);
    }
    function exchange(id) {
      const w=world(),a=W.active(w),b=W.byId(w,id);
      if(!allowed()||!a||!b||a.side!==b.side||a===b||!W.nextTo(a,b,w))return;
      const leftStart=Array.from({length:24},(_,i)=>rankCount(a.troops,i));
      const rightStart=Array.from({length:24},(_,i)=>rankCount(b.troops,i));
      const total=leftStart.map((v,i)=>v+rightStart[i]);
      const left=W.leader(a),right=W.leader(b),native=W.faction(a.side,w);
      const rows=total.map((n,i)=>{
        if(!n)return '';
        const u=W.unit(a.side,i,w),d=D.units[u.faction][u.slot],foreign=u.faction!==native;
        return `<label class="exchange-row${foreign?' foreign':''}">
          <span class="exchange-unit">${portrait(u)}<span>${d.name}${unitCaption(u.faction,native)}</span></span><b>${leftStart[i]}</b><input type="range" value="${rightStart[i]}" min="0" max="${n}" step="1" data-transfer="${i}" aria-label="${d.name} for ${right.name}"><b>${rightStart[i]}</b>
        </label>`;
      }).join('');
      show('exchange','Army management','Exchange troops',`
        <p class="intro">Divide troops between commanders. Up to 6 types each.</p>
        <div class="traders"><div><img src="${left.portrait}" alt="">${left.name}</div>${icon('arrow')}<div>${right.name}<img src="${right.portrait}" alt=""></div></div>
        <div class="exchange-table">${rows}</div>
        <p class="emphasis" id="transfer-hint" role="status"></p>
        <div class="actions">${btn('close','Cancel')}${selection('select',id,'Select '+right.name)}<button class="btn primary" id="apply-exchange">Exchange</button></div>`);
      const troops=leftStart.slice();
      const confirm=panel.querySelector('#apply-exchange');
      const hintEl=panel.querySelector('#transfer-hint');
      let legal=false;
      function evaluate() {
        const rest=total.map((n,i)=>n-troops[i]);
        const sumL=sum(troops),sumR=sum(rest);
        const typesL=stackTypes(troops),typesR=stackTypes(rest);
        const empty=sumL===0||sumR===0;
        const overTypesL=typesL>6,overTypesR=typesR>6;
        const invalidCount=troops.some(n=>!Number.isInteger(n)||n<0||n>999)||rest.some(n=>!Number.isInteger(n)||n<0||n>999);
        const unchanged=troops.every((n,i)=>n===leftStart[i]);
        legal=!empty&&!overTypesL&&!overTypesR&&!invalidCount;
        confirm.disabled=!legal||unchanged;
        hintEl.classList.toggle('invalid',!legal);
        hintEl.textContent=empty?'Each commander needs at least one troop.':
          overTypesL&&overTypesR?'Each commander can lead at most 6 troop types.':
          overTypesL?left.name+' can lead at most 6 troop types.':
          overTypesR?right.name+' can lead at most 6 troop types.':
          invalidCount?'No more than 999 creatures per stack.':
          `${left.name} · ${sumL} (${typesL}/6 types)   /   ${right.name} · ${sumR} (${typesR}/6 types)`;
      }
      for(const slider of panel.querySelectorAll('[data-transfer]')){
        slider.addEventListener('input',()=>{
          const i=Number(slider.dataset.transfer);
          troops[i]=total[i]-Number(slider.value);
          slider.previousElementSibling.textContent=troops[i];
          slider.nextElementSibling.textContent=slider.value;
          evaluate();
        });
      }
      confirm.addEventListener('click',()=>{
        evaluate();
        if(!legal||troops.every((n,i)=>n===leftStart[i]))return;
        const payload=troops.slice(12).some(Boolean)?troops:troops.slice(6).some(Boolean)?troops.slice(0,12):troops.slice(0,6);
        close(false);
        commit({type:'exchange',id,troops:payload});
      });
      evaluate();
    }
    function encounter(order,other){
      const w=world(),h=W.active(w);
      if(!allowed()||!h) return;
      const preview=structuredClone(w);
      if(!W.act(preview,order)||!preview.encounter) return;
      const battle=W.battle(preview);
      if(!battle) return;
      const {attack,kind,fortified}=preview.encounter;
      const wild=kind==='monster',site=W.siteAt(w,order.to);
      const town=site?.kind==='town';
      const foeHero=other||(preview.encounter.ids[1-attack]!=null?W.byId(w,preview.encounter.ids[1-attack]):null);
      const heading=foeHero?(fortified?W.leader(foeHero).name+' & garrison':W.leader(foeHero).name):
        wild?W.guardName(site):kind==='garrison'?(town?site.name+' guard':'Town guard'):'Shrine wardens';
      const rules=root.BannerRules;
      const stacks=[attack,1-attack].map(side=>{
        const baseFaction=battle.config.factions[side];
        const units=battle.units.filter(u=>u.side===side&&u.hp>0);
        return `<div><h3>${side===attack?W.leader(h).name:heading}</h3>
          <div class="scouting">${units.map(u=>{
            const d=rules.def(u),n=rules.count(u),foreign=u.faction!==2&&u.faction!==baseFaction;
            const label=foreign?`${d.name} · ${D.factions[u.faction].name}`:d.name;
            return `<span class="side${side}${foreign?' foreign':''}" title="${label}">${portrait(u)}<b>${n}</b><small>${d.name}</small></span>`;
          }).join('')}</div></div>`;
      }).join('');
      const house=town?(site.house??site.owner??0):0;
      const townName=town?(site.name||W.banner(house,w).name):'';
      const culture=town?W.banner(house,w).name:'';
      const tradition=town?D.factions[W.faction(house,w)].name:'';
      const townInfo=townName===culture?`${tradition} production, +500 gold/day`:`${culture} culture, ${tradition} production, +500 gold/day`;
      const townReward=town?`${townName} immediately (${townInfo})`:'';
      const prize=wild&&site?.kind==='mine'?'a mine worth 250 gold per day':'a chest with 550 gold';
      const intro=town?(wild?`Defeat ${heading} to capture ${townReward}. Surviving guards stay.`:`Win to capture ${townReward}.`):
        wild?`Defeat ${heading} to claim ${prize}. Surviving guards stay.`:
        kind==='shrine'?'Win 800 gold and a relic for +4 maximum mana.':
        `Victory removes ${heading} from the field.`;
      const otherHero=W.party(w,h.side).length>1,hasTown=W.towns(w,h.side).length>0,fatal=!otherHero&&!hasTown;
      const risk=fatal?'Defeat or retreat eliminates your banner (no other commander or town).':
        !otherHero?`Death loses ${W.leader(h).name} and all troops, while your town keeps the banner alive. Retreat saves 75% of survivors for rehire.`:
        hasTown?`Death loses ${W.leader(h).name} and all troops. Retreat saves 75% of survivors for rehire.`:
        `Death loses ${W.leader(h).name} and all troops, while other commanders fight on. Retreat saves 75% of survivors, though you need a town to rehire.`;
      const title=town?'Storm '+townName+'?':wild?'Challenge the guards?':kind==='shrine'?'Challenge the shrine?':'Engage the enemy?';
      show('encounter',D.maps[battle.config.map].name,title,`
        <p class="intro">${intro}</p>
        <div class="scout-armies">${stacks}</div>
        <p class="encounter-risk${fatal?' fatal':''}">${risk}</p>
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
      if(d.meet!==undefined&&allowed()){close(false);commit({type:'travel',to:Number(d.meet)});}
      if(d.exchange!==undefined) exchange(Number(d.exchange));
    });
    return {details,roster,encounter,exchange,trade};
  }
  root.BannerJourney={create};
})(globalThis);
