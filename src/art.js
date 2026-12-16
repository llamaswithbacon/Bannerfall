/* Small ornaments, icons and portrait crops shared by battle and menus. */
(function (root) {
  'use strict';
  const R = root.BannerRules;
  const icons = {
    affliction:'<path d="M7 21v-4C0 13 3 3 12 3s12 10 5 14v4zM10 18v3m4-3v3"/><circle cx="8.5" cy="11" r="1.7" fill="currentColor"/><circle cx="15.5" cy="11" r="1.7" fill="currentColor"/>',
    weaken:'<path d="M5 6l7 6 7-6M5 13l7 6 7-6" stroke-width="3"/>',
    help:'<circle cx="12" cy="12" r="9.5"/><path d="M9 9a3 3 0 1 1 4.4 2.65c-1.25.72-1.4 1.45-1.4 2.35m0 3v.2"/>',
    menu:'<path d="M3 5.5h18M3 12h18M3 18.5h18" stroke-width="2"/>',
    sound:'<path d="M3 9h4l5-4v14l-5-4H3z" fill="currentColor"/><path d="M15 8.5a5 5 0 0 1 0 7M18 5a9.5 9.5 0 0 1 0 14"/>',
    mute:'<path d="M3 9h4l5-4v14l-5-4H3z" fill="currentColor"/><path d="M16 9l6 6m-6 0 6-6"/>',
    log:'<path d="M6 3h13a2.5 2.5 0 0 1 2.5 2.5V8H17m0 10V5.5a2.5 2.5 0 0 1 2-2.45M5.5 16V5.5a2.5 2.5 0 1 1 5 0M2 16h11v2a2 2 0 1 0 4 0m-2 2H4a2 2 0 0 1-2-2zm6-7h6m-6 3h5"/>',
    close:'<path d="M5 5l14 14M19 5 5 19" stroke-width="2"/>',
    expand:'<path d="M9 3H3v6m12-6h6v6m0 6v6h-6m-6 0H3v-6"/>',
    sword:'<path d="M7 14 17 3l4-1-1 5L10 17z" fill="currentColor"/><path d="m4.5 11.5 8 8M3 21l5-5m-6 3 3 3" stroke-width="2"/>',
    shield:'<path d="M12 2 3.5 5v5c0 5.4 3.8 9.8 8.5 12 4.7-2.2 8.5-6.6 8.5-12V5z"/><path d="M12 5v14c3.6-2.3 5.8-5.3 5.8-9.2V7z" fill="currentColor" stroke="none"/>',
    wing:'<path d="M2 18C4 5 8 5 22 3c-2 5-7 6-12 7l9-.6c-3 4.3-8 4.6-11 4.8l6 .1c-2 3.7-6.5 5-12 5.5z" fill="currentColor" stroke-width=".85"/>',
    heart:'<path d="M12 21C-5 9 4 0 10 5l2 2 2-2c6-5 15 4-2 16z" fill="currentColor" stroke="none"/>',
    star:'<path d="m12 1 2.7 8.3L23 12l-8.3 2.7L12 23l-2.7-8.3L1 12l8.3-2.7z" fill="currentColor" stroke="none"/>',
    crown:'<path d="M4 17 2 6l6 5 4-8 4 8 6-5-2 11zm1 3h14"/><path d="m12 11 1.5 2-1.5 2-1.5-2z" fill="currentColor"/>',
    hour:'<path d="M5 2h14M5 22h14M7 2c0 6 1 7 5 10-4 3-5 4-5 10M17 2c0 6-1 7-5 10 4 3 5 4 5 10"/>',
    auto:'<path d="M4 5v14l9-7zm10 0v14l8-7z" fill="currentColor"/>',
    check:'<path d="m4 12 5 5L20 6" stroke-width="2.5"/>',
    link:'<path d="M9 15l6-6m-4 8-3 3a4.3 4.3 0 1 1-6-6l4-4a4.3 4.3 0 0 1 5-1m2-2 3-3a4.3 4.3 0 0 1 6 6l-4 4a4.3 4.3 0 0 1-5 1"/>',
    left:'<path d="M20 12H4m7 7-7-7 7-7"/>',
    arrow:'<path d="M3 12h17m-7-7 7 7-7 7"/>',
    hex:'<path d="M12 1.5 21.5 7v10L12 22.5 2.5 17V7z"/><path d="m12 6 5 3v6l-5 3-5-3V9z" opacity=".6"/>',
    bow:'<path d="M3 3q16 1 18 18L3 3zm0 18 17-17m-4 0h4v4M4 17l-1 4 4-1"/>',
    eye:'<path d="M1 12q11-14 22 0-11 14-22 0z"/><circle cx="12" cy="12" r="3"/>'
  };
  function icon(key) {
    return `<svg class="ico ico-${key}" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${icons[key]||''}</svg>`;
  }
  function escape(value) {
    return String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }
  function portrait(u, extra='') {
    const d = R.def(u);
    const [scale,fx,fy] = d.crop;
    const x = Math.max(100 - scale*100, Math.min(0,50 - fx*scale));
    const y = Math.max(100 - scale*100, Math.min(0,52 - fy*scale));
    return `<span class="portrait side${u.side} ${extra}"><img draggable="false" alt="" src="assets/units/${d.key}.webp" style="width:${100*scale}%;height:${100*scale}%;left:${x}%;top:${y}%"></span>`;
  }
  function stats(u) {
    const d=R.def(u);
    return `<span class="stats">
      <span title="Damage per creature">${icon(d.range?'bow':'sword')}${d.damage}</span>
      <span title="Armor">${icon('shield')}${d.armor}%</span>
      <span title="Movement in hexes">${icon('wing')}${d.speed}</span>
    </span>`;
  }
  function health(u) {
    return `<span class="health"><span style="width:${100*u.hp / u.max}%"></span><b>${u.hp} / ${u.max}</b></span>`;
  }
  function status(u) {
    return [
      u.guard && 'Defending', u.ward && `Ward ×${u.ward}`, u.fury && `Blazing Edge ×${u.fury}`,
      u.waited && 'Waited'
    ].filter(Boolean).join(' · ');
  }
  function captain(side, controller, mana, cast, capacity = root.BannerData.maxMana, character) {
    const f = character ? {hero:character.name, portrait:character.portrait} : root.BannerData.factions[side];
    return `<span class="hero-medallion"><img src="${f.portrait}" alt="" draggable="false"><i></i></span>
      <span class="hero-data"><span class="hero-name">${f.hero} <em>${controller}</em></span>
        <span class="mana ${cast?'spent':''}"><i class="gem"></i><span class="mana-track"><i style="width:${100*mana/capacity}%"></i></span><span class="mana-n">${mana} / ${capacity}</span></span>
      </span>`;
  }
  function ornament() {
    return `<svg class="ornament" viewBox="0 0 220 20" aria-hidden="true"><path d="M0 10h85c10 0 11-7 19-7-5 1-8 7-9 7 1 0 4 6 9 7-8 0-9-7-19-7H0m220 0h-85c-10 0-11-7-19-7 5 1 8 7 9 7-1 0-4 6-9 7 8 0 9-7 19-7h85" stroke="currentColor" stroke-width="1" fill="currentColor"/><path d="m110 1 7 9-7 9-7-9z" fill="none" stroke="currentColor"/><path d="m110 5 3 5-3 5-3-5z" fill="currentColor"/></svg>`;
  }
  root.BannerArt={ icon, escape, portrait, stats, health, status, captain, ornament };
})(globalThis);
