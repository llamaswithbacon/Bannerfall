/* Bannerfall launch screen HTML renderer. Pure template, no listeners or lifecycle logic. */
(function (root) {
  'use strict';

  const ESCAPE_MAP = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  };

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, function (ch) {
      return ESCAPE_MAP[ch];
    });
  }

  function formatSaveMeta(countLabel, countValue, mapName) {
    const parts = [];
    const num = Number(countValue);
    if (countValue !== null && countValue !== undefined && countValue !== '' && Number.isFinite(num)) {
      parts.push(countLabel + ' ' + Math.max(0, Math.floor(num)));
    }
    if (mapName !== null && mapName !== undefined) {
      const trimmed = String(mapName).trim();
      if (trimmed) {
        parts.push(escapeHtml(trimmed));
      }
    }
    return parts.join(' \u00b7 ');
  }

  function crestSvg() {
    return (
      '<svg class="bf-crest" viewBox="0 0 240 44" aria-hidden="true" fill="none">' +
        '<path d="M8 22h68c11 0 15-8 23-8-5 2-8 7-9 8 1 1 4 6 9 8-8 0-12-8-23-8H8" stroke="currentColor" stroke-width="1.2" opacity=".78"/>' +
        '<path d="M232 22h-68c-11 0-15-8-23-8 5 2 8 7 9 8-1 1-4 6-9 8 8 0 12-8 23-8h68" stroke="currentColor" stroke-width="1.2" opacity=".78"/>' +
        '<circle cx="120" cy="22" r="13" stroke="currentColor" stroke-width="1.3" opacity=".88"/>' +
        '<path d="M120 3l3.2 8.8L132 9l-5 7.6 9 2.4-9 2.4 5 7.6-8.8-3-3.2 9-3.2-9-8.8 3 5-7.6-9-2.4 9-2.4-5-7.6 8.8 3z" fill="currentColor" opacity=".92"/>' +
        '<circle cx="120" cy="22" r="4.2" fill="#121e2b" stroke="currentColor" stroke-width="1.2"/>' +
      '</svg>'
    );
  }

  function ornamentSvg() {
    return (
      '<svg class="bf-ornament" viewBox="0 0 320 22" aria-hidden="true" fill="none">' +
        '<path d="M6 11h124c12 0 14-8 24-8-6 2-9 7-10 8 1 1 4 6 10 8-10 0-12-8-24-8H6" stroke="currentColor" stroke-width="1.2" fill="currentColor" fill-opacity=".22"/>' +
        '<path d="M314 11H190c-12 0-14-8-24-8 6 2 9 7 10 8-1 1-4 6-10 8 10 0 12-8 24-8h124" stroke="currentColor" stroke-width="1.2" fill="currentColor" fill-opacity=".22"/>' +
        '<path d="M160 2l8 9-8 9-8-9z" stroke="currentColor" stroke-width="1.3"/>' +
        '<path d="M160 6l3.8 5-3.8 5-3.8-5z" fill="currentColor"/>' +
      '</svg>'
    );
  }

  const BUTTON_ICONS = {
    resume:
      '<svg class="bf-ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">' +
        '<polygon points="6,4 19,12 6,20" fill="currentColor" fill-opacity=".22"/>' +
      '</svg>',
    resumeQuick:
      '<svg class="bf-ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">' +
        '<path d="M7 14L17 3l4-1-1 5L10 17z" fill="currentColor" fill-opacity=".2"/>' +
        '<path d="M4.5 11.5l8 8M3 21l5-5"/>' +
      '</svg>',
    newGame:
      '<svg class="bf-ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">' +
        '<path d="M4 17L2 6l6 5 4-8 4 8 6-5-2 11zM5 20h14"/>' +
      '</svg>',
    privateMatch:
      '<svg class="bf-ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">' +
        '<path d="M12 2.5L4.5 5.8v5.4c0 5.1 3.3 9.2 7.5 10.8 4.2-1.6 7.5-5.7 7.5-10.8V5.8z"/>' +
        '<path d="M12 7v10M8.5 11.5h7"/>' +
      '</svg>',
    quickBattle:
      '<svg class="bf-ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">' +
        '<path d="M14.5 4l5.5-1-1 5.5L9 18.5 5.5 15z"/>' +
        '<path d="M4 14l6 6M3 21l3.5-3.5"/>' +
        '<path d="M9.5 4L4 3l1 5.5 4 4" opacity=".85"/>' +
      '</svg>'
  };

  function renderSaveButton(launchAction, label, metaText, iconSvg, isPrimary) {
    const cls = isPrimary ? 'bf-btn bf-btn-primary bf-btn-save' : 'bf-btn bf-btn-save';
    const metaHtml = metaText
      ? '<span class="bf-btn-meta">' + metaText + '</span>'
      : '';
    return (
      '<button type="button" class="' + cls + '" data-launch="' + launchAction + '">' +
        iconSvg +
        '<span class="bf-btn-text">' +
          '<span class="bf-btn-label">' + label + '</span>' +
          metaHtml +
        '</span>' +
      '</button>'
    );
  }

  function render(state) {
    const opts = state && typeof state === 'object' ? state : {};
    const adventure = opts.adventure && typeof opts.adventure === 'object' ? opts.adventure : null;
    const quick = opts.quick && typeof opts.quick === 'object' ? opts.quick : null;

    const hasAdventure = Boolean(adventure);
    const hasQuick = Boolean(quick);
    const hasSave = hasAdventure || hasQuick;

    const adventureMeta = hasAdventure ? formatSaveMeta('Day', adventure.day, adventure.map) : '';
    const quickMeta = hasQuick ? formatSaveMeta('Round', quick.round, quick.map) : '';

    const resumeButtons = [];
    if (hasAdventure) {
      resumeButtons.push(
        renderSaveButton('resume', 'Continue adventure', adventureMeta, BUTTON_ICONS.resume, true)
      );
    }
    if (hasQuick) {
      resumeButtons.push(
        renderSaveButton('resume-quick', 'Continue battle', quickMeta, BUTTON_ICONS.resumeQuick, !hasAdventure)
      );
    }

    const newGameCls = hasSave ? 'bf-btn bf-btn-new' : 'bf-btn bf-btn-primary bf-btn-new';

    const motes = '<i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i>';

    return (
      '<div class="bf-backdrop" aria-hidden="true"></div>' +
      '<div class="bf-atmosphere" aria-hidden="true"></div>' +
      '<div class="bf-motes" aria-hidden="true">' + motes + '</div>' +
      '<div class="bf-flanks" aria-hidden="true">' +
        '<figure class="bf-figure bf-figure-left">' +
          '<img src="assets/units/seraph.webp" alt="" draggable="false">' +
        '</figure>' +
        '<figure class="bf-figure bf-figure-right">' +
          '<img src="assets/units/dragon.webp" alt="" draggable="false">' +
        '</figure>' +
      '</div>' +
      '<div class="bf-stage">' +
        '<div class="bf-center">' +
          '<header class="bf-header">' +
            crestSvg() +
            '<h1 class="bf-title" data-text="Bannerfall">Bannerfall</h1>' +
            '<p class="bf-subtitle">Tactical Fantasy Strategy</p>' +
            ornamentSvg() +
          '</header>' +
          '<nav class="bf-menu" aria-label="Launch options">' +
            '<div class="bf-menu-inner">' +
              resumeButtons.join('') +
              '<button type="button" class="' + newGameCls + '" data-launch="new">' +
                BUTTON_ICONS.newGame +
                '<span class="bf-btn-label">New game</span>' +
              '</button>' +
              '<div class="bf-pair">' +
                '<button type="button" class="bf-btn" data-launch="private">' +
                  BUTTON_ICONS.privateMatch +
                  '<span class="bf-btn-label">Private match</span>' +
                '</button>' +
                '<button type="button" class="bf-btn" data-launch="quick">' +
                  BUTTON_ICONS.quickBattle +
                  '<span class="bf-btn-label">Quick battle</span>' +
                '</button>' +
              '</div>' +
            '</div>' +
          '</nav>' +
        '</div>' +
      '</div>'
    );
  }

  const api = { render: render };
  root.BannerTitle = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(globalThis);
