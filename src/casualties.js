/* Post-battle casualty report: troop-by-troop losses for both flanks.
 * summarize(s) is pure and works in Node. render(s) needs BannerArt. */
(function (root) {
  'use strict';
  const data = () => root.BannerData || (typeof require === 'function' ? require('./data.js') : null);
  const roster = faction => faction === 2 ? data().monsters : data().units[faction];
  const whole = n => Number.isInteger(n) && n > 0 ? n : 0;

  function sideName(s, side) {
    const named = s.names?.[side];
    if (typeof named === 'string' && named) return named;
    const faction = s.config?.factions?.[side] ?? side;
    return faction === 2 ? 'Wild guards' : data().factions[faction]?.name || 'Flank ' + (side + 1);
  }

  // Every troop is counted exactly once: escaped with the commander,
  // deserted during the retreat, still standing on the field, or lost.
  // Restoration heals into the same stack, so losses are net of revived troops.
  function summarize(s) {
    const armies = s?.config?.armies || [];
    const draw = s?.reason === 'draw' || s?.winner === 2;
    const sides = [0, 1].map(side => {
      const record = (s.withdrawals || []).filter(r => r && r.flank === side).at(-1) || null;
      const reserve = Boolean(record && Array.isArray(record.reserve) && record.reserve.some(Boolean));
      const rows = [];
      for (const u of s.units || []) {
        if (u.side !== side) continue;
        const rank = u.rank ?? u.slot;
        const start = whole(armies[side]?.[rank]);
        if (!start) continue;
        const faction = u.faction ?? u.side;
        const d = roster(faction)[u.slot];
        const alive = u.hp > 0 ? Math.min(start, Math.ceil(u.hp / d.hp)) : 0;
        const left = record ? Math.min(start, whole(record.survivors?.[rank])) : 0;
        const escaped = record ? Math.min(left, whole(record.troops?.[rank])) : 0;
        const deserted = left - escaped;
        // Without a guard left behind, the departed stacks keep their health
        // on the board. Those troops are the ones that left, not survivors.
        const field = record && !reserve ? 0 : Math.min(start - left, alive);
        const lost = Math.max(0, start - left - field);
        rows.push({ id: u.id, rank, slot: u.slot, faction, key: d.key, name: d.name,
          borrowed: rank >= 6, start, lost, deserted, escaped, field, survived: field + escaped });
      }
      rows.sort((a, b) => a.rank - b.rank);
      const total = k => rows.reduce((v, r) => v + r[k], 0);
      const status = draw ? 'Draw' : s.winner === side ? (record ? 'Held' : 'Victory') :
        record && !reserve ? 'Retreated' : s.winner === null || s.winner === undefined ? 'Fighting' : 'Defeated';
      return {
        side, name: sideName(s, side), status, rows,
        neutral: s.neutral === side, garrison: s.garrison === side,
        retreated: Boolean(record), guardStayed: reserve,
        totals: { start: total('start'), lost: total('lost'), deserted: total('deserted'),
          escaped: total('escaped'), field: total('field'), survived: total('survived') }
      };
    });
    return { draw, winner: draw ? null : s.winner ?? null, sides };
  }

  function render(s) {
    const A = root.BannerArt;
    const esc = A.escape;
    const report = summarize(s);
    const desertion = report.sides.some(x => x.totals.deserted);
    const head = `<tr><th scope="col" class="cas-troop">Troop</th><th scope="col">Fielded</th><th scope="col">Lost</th>${
      desertion ? '<th scope="col">Deserted</th>' : ''}<th scope="col">Survived</th></tr>`;
    const cell = (n, cls, label) => `<td class="${cls}${n ? '' : ' cas-zero'}" data-label="${label}">${n ? n : '–'}</td>`;
    const tables = report.sides.map(x => {
      const notes = [];
      if (x.retreated) notes.push(x.guardStayed ? 'Commander withdrew · town guard fought on' :
        `${x.totals.escaped} escaped${x.totals.deserted ? ' · ' + x.totals.deserted + ' deserted' : ''}`);
      else if (x.garrison) notes.push('Town garrison');
      if (x.neutral) notes.push('Neutral guards');
      const rows = x.rows.map(r => {
        const fallen = r.start && r.lost === r.start;
        const unit = { side: x.side, faction: r.faction, slot: r.slot };
        return `<tr class="${fallen ? 'cas-fallen' : ''}">
          <th scope="row" class="cas-troop"><span class="cas-who">${A.portrait(unit, 'cas-portrait')}<span><b>${esc(r.name)}</b>${
            r.borrowed ? '<small>Allied</small>' : ''}${fallen ? '<small>Fallen</small>' : ''}</span></span></th>
          ${cell(r.start, 'cas-start', 'Fielded')}${cell(r.lost, 'cas-lost', 'Lost')}${
            desertion ? cell(r.deserted, 'cas-deserted', 'Deserted') : ''}${cell(r.survived, 'cas-survived', 'Survived')}</tr>`;
      }).join('');
      const t = x.totals;
      return `<section class="cas-side side${x.side}">
        <table>
          <caption><span class="cas-name">${esc(x.name)}</span><em class="cas-status cas-${x.status.toLowerCase()}">${x.status}</em>${
            notes.length ? `<small>${esc(notes.join(' · '))}</small>` : ''}</caption>
          <thead>${head}</thead>
          <tbody>${rows || `<tr><td colspan="${desertion ? 5 : 4}" class="cas-none">No troops fielded</td></tr>`}</tbody>
          <tfoot><tr><th scope="row" class="cas-troop">Total</th>${cell(t.start, 'cas-start', 'Fielded')}${
            cell(t.lost, 'cas-lost', 'Lost')}${desertion ? cell(t.deserted, 'cas-deserted', 'Deserted') : ''}${
            cell(t.survived, 'cas-survived', 'Survived')}</tr></tfoot>
        </table></section>`;
    }).join('');
    const jumps=report.sides.map(x=>`<button class="side${x.side}" data-report-side="${x.side}">
      <b>${esc(x.name)}</b> ${x.totals.lost} lost ↓</button>`).join('');
    return `<div class="casualties" role="region" aria-label="Casualty report" tabindex="0"><div class="cas-jump">${jumps}</div>${tables}</div>`;
  }

  const api = { summarize, render };
  root.BannerCasualties = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis);
