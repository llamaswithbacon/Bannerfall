/* Match counters are updated only by accepted adventure orders. The host
 * timestamps deployment and the final order so all seats see the same time. */
(function(root){
  'use strict';
  const casualties=()=>root.BannerCasualties||require('./casualties.js');
  function counters(){
    return {won:0,lost:0,drawn:0,defeated:0,fallen:0,deserted:0,retreats:0,
      captures:0,mines:0,buildings:0,upgrades:0,units:0,commanders:0,earned:0,spent:0,days:1};
  }
  function clock(match,now){
    if(!match)return;
    match.startedAt??=now;
    if(match.winner!==null)match.endedAt??=now;
  }
  function elapsed(match){
    const ms=match.endedAt-match.startedAt;
    if(!Number.isFinite(ms)||ms<0)return 'Unavailable';
    const sec=Math.floor(ms/1000);
    return [Math.floor(sec/3600),Math.floor(sec/60)%60,sec%60].map(n=>String(n).padStart(2,'0')).join(':');
  }
  function battle(stats,s){
    const report=casualties().summarize(s);
    for(const {side,totals,retreated} of report.sides){
      const row=stats[side];
      if(!row)continue; // A shrine or monster has no player treasury or record.
      row[report.draw?'drawn':report.winner===side?'won':'lost']++;
      row.defeated+=report.sides[1-side].totals.lost;
      row.fallen+=totals.lost;
      row.deserted+=totals.deserted;
      if(retreated)row.retreats++;
    }
  }
  function settle(w,s){
    if(!w.encounter||w.encounter.resolved)return;
    battle(w.encounter.sides.map(i=>w.players[i]?.stats),s);
  }
  function muster(faction,army,plan){
    if(!plan||!Array.isArray(army)||![plan.built,plan.expanded].every(a=>
      Array.isArray(a)&&a.length===6&&Array.from(a).every(v=>typeof v==='boolean')))return null;
    const e=root.BannerTown.economy,cat=e.makeCatalog(root.BannerData.units[faction]);
    const state={built:plan.built,expanded:plan.expanded,troops:army};
    if(e.validate(state,cat).length)return null;
    return {buildings:state.built.filter(Boolean).length,upgrades:state.expanded.filter(Boolean).length,
      units:army.reduce((n,v)=>n+v,0),spent:e.spent(state,cat)};
  }
  function render(w,s){
    const match=w||s,esc=root.BannerArt.escape;
    const rows=w?w.players.map(p=>p.stats):[counters(),counters()];
    if(!w)battle(rows,s);
    const labels=rows.map((_,i)=>w?root.BannerWorld.banner(i,w):root.BannerData.factions[s.config.factions?.[i]??i]);
    const fields=[['Battles won','won'],['Battles lost','lost'],['Draws','drawn'],['Troops defeated','defeated'],
      ['Troops lost','fallen'],['Desertions','deserted'],['Retreats','retreats']];
    if(w)fields.push(['Towns captured','captures'],['Mines claimed','mines'],['Buildings built','buildings'],
      ['Town upgrades','upgrades'],['Units purchased','units'],['Commanders hired','commanders'],
      ['Gold earned','earned'],['Gold spent','spent'],['Gold per day','daily'],['Days active','days']);
    if(!w&&s.muster?.[0]&&s.muster[1]){
      rows.forEach((r,i)=>Object.assign(r,s.muster[i]));
      fields.push(['Buildings built','buildings'],['Town upgrades','upgrades'],['Units purchased','units'],['Gold spent','spent']);
    }
    const headings=labels.map((b,i)=>`<th scope="col" class="${match.winner===i?'champion':''}">
      <img src="${esc(b.portrait)}" alt="">P${i+1} · ${esc(b.name.replace(/ \d+$/,''))}</th>`).join('');
    const body=fields.filter(([,k])=>!['drawn','deserted','retreats'].includes(k)||rows.some(r=>r[k]))
      .map(([name,k])=>{
        const values=rows.map(r=>k==='daily'?r.earned/r.days:r[k]);
        return `<tr><th scope="row">${name}</th>${values.map(v=>'<td>'+Number(v).toLocaleString('en-US',{maximumFractionDigits:1})+'</td>').join('')}</tr>`;
      }).join('');
    return `<section class="match-stats"><h2>Match statistics <span>Elapsed ${elapsed(match)}</span></h2>
      ${rows.length>2?'<p class="match-swipe">Scroll sideways to compare all '+rows.length+' players.</p>':''}
      <div class="match-scroll" role="region" aria-label="Player statistics" tabindex="0">
        <table><thead><tr><th scope="col">${w?'Day '+w.day:'Round '+s.round}</th>${headings}</tr></thead><tbody>${body}</tbody></table>
      </div>${w?'<p>Gold per day averages earnings over active days, excluding starting gold. Troop losses exclude desertions.</p>':''}
      ${match.partialStats?'<p>Earlier save · Statistics and time start when tracking became available.</p>':''}</section>`;
  }
  root.BannerMatch={counters,clock,settle,muster,render,elapsed};
  if(typeof module!=='undefined')module.exports=root.BannerMatch;
})(globalThis);
