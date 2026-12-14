'use strict';
// Run: node --test Bannerfall/tests/scouting.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const D = require(path.join(__dirname, '..', 'src', 'data.js'));
const R = require(path.join(__dirname, '..', 'src', 'engine.js'));

function stripTags(html) {
  return html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
}

function assertNoPunctuation(html, label) {
  const text = html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&[a-z#0-9]+;/gi, ' ');
  assert.ok(!/[:;]/.test(text), `${label} must not contain colons or semicolons: ${text}`);
}

function makePanel() {
  const listeners = {};
  let html = '';
  let sliders = [];
  let applyBtn = null;
  let fightBtn = null;
  let hintEl = null;

  function makeClassList(initial = []) {
    const set = new Set(initial);
    return {
      add(c) { set.add(c); },
      remove(c) { set.delete(c); },
      toggle(c, force) {
        if (force === undefined) {
          if (set.has(c)) { set.delete(c); return false; }
          set.add(c); return true;
        }
        if (force) set.add(c);
        else set.delete(c);
        return !!force;
      },
      contains(c) { return set.has(c); }
    };
  }

  function makeButton(id) {
    const clickListeners = [];
    return {
      id,
      disabled: false,
      dataset: {},
      addEventListener(type, fn) { if (type === 'click') clickListeners.push(fn); },
      click() { if (!this.disabled) clickListeners.forEach(fn => fn({ target: this })); }
    };
  }

  function parseWidgets(markup) {
    sliders = [];
    const rowRe = /<label class="exchange-row[^"]*">[\s\S]*?<b>([^<]*)<\/b><input[^>]*value="(\d+)"[^>]*min="(\d+)"[^>]*max="(\d+)"[^>]*data-transfer="(\d+)"[^>]*><b>([^<]*)<\/b>/g;
    let m;
    while ((m = rowRe.exec(markup)) !== null) {
      const leftB = { textContent: m[1] };
      const rightB = { textContent: m[6] };
      const inputListeners = [];
      const slider = {
        value: m[2],
        min: m[3],
        max: m[4],
        dataset: { transfer: m[5] },
        previousElementSibling: leftB,
        nextElementSibling: rightB,
        addEventListener(type, fn) { if (type === 'input') inputListeners.push(fn); },
        setValue(v) {
          this.value = String(v);
          inputListeners.forEach(fn => fn({ target: this }));
        }
      };
      sliders.push(slider);
    }
    applyBtn = markup.includes('id="apply-exchange"') ? makeButton('apply-exchange') : null;
    fightBtn = markup.includes('id="fight-now"') ? makeButton('fight-now') : null;
    hintEl = markup.includes('id="transfer-hint"') ? {
      id: 'transfer-hint',
      textContent: '',
      classList: makeClassList()
    } : null;
  }

  const panel = {
    set innerHTML(v) { html = v; parseWidgets(v); },
    get innerHTML() { return html; },
    get sliders() { return sliders; },
    get applyBtn() { return applyBtn; },
    get fightBtn() { return fightBtn; },
    get hintEl() { return hintEl; },
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    querySelector(sel) {
      if (sel === '#apply-exchange') return applyBtn;
      if (sel === '#fight-now') return fightBtn;
      if (sel === '#transfer-hint') return hintEl;
      return null;
    },
    querySelectorAll(sel) {
      if (sel === '[data-transfer]') return sliders;
      return [];
    }
  };
  return panel;
}

function loadUI() {
  globalThis.BannerData = D;
  globalThis.BannerRules = R;
  globalThis.BannerArt = {
    icon: k => `<svg class="ico ico-${k}"></svg>`,
    portrait: u => {
      const d = R.def(u);
      return `<span class="portrait side${u.side}" data-faction="${u.faction ?? u.side}" data-slot="${u.slot}" data-key="${d.key}"></span>`;
    }
  };

  const BANNERS = [
    { name: 'Dawnspire', color: '#67c8ff', hero: 'Lady Elara', portrait: 'assets/portraits/elara.webp' },
    { name: 'Hollow Court', color: '#d3a1ff', hero: 'Lord Vael', portrait: 'assets/portraits/vael.webp' },
    { name: 'Briarwatch', color: '#7dec8d', hero: 'Dame Rowan', portrait: 'assets/portraits/officer-6.webp' },
    { name: 'Ember Crown', color: '#ff806e', hero: 'Lord Varric', portrait: 'assets/portraits/officer-9.webp' },
    { name: 'Goldhaven', color: '#ffcc56', hero: 'Queen Sola', portrait: 'assets/portraits/officer-12.webp' }
  ];
  const LEADERS = {
    0: { id: 0, side: 0, name: 'Lady Elara', title: 'High Marshal', speed: 5, mana: 15, portrait: 'p0.webp', description: 'Leads the starting army.' },
    1: { id: 1, side: 1, name: 'Lord Vael', title: 'Dread Sovereign', speed: 5, mana: 15, portrait: 'p1.webp', description: 'Leads the starting army.' },
    2: { id: 2, side: 0, name: 'Sir Garran', title: 'Pathfinder', speed: 7, mana: 15, portrait: 'p2.webp', description: 'Travels two extra steps each day.' },
    3: { id: 3, side: 1, name: 'Lady Vesper', title: 'Pathfinder', speed: 7, mana: 15, portrait: 'p3.webp', description: 'Travels two extra steps each day.' }
  };

  let nextBattle = null;
  let nextActOk = true;
  const W = {
    faction: side => side % 2,
    banner: side => BANNERS[side],
    leader: h => LEADERS[h.id],
    byId: (w, id) => w.heroes.find(h => h.id === id),
    party: (w, side) => w.heroes.filter(h => h.side === side),
    active: (w, side = w.side) => w.heroes.find(h => h.id === w.players[side].selected) || w.heroes.find(h => h.side === side),
    towns: (w, side = w.side) => w.sites.filter(s => s.kind === 'town' && s.owner === side),
    nextTo: (a, b) => a && b && a !== b,
    capacity: h => LEADERS[h.id].mana + (h.relics || 0) * 4,
    siteAt: (w, pos) => w.sites.find(s => s.pos === pos && !s.spent),
    guardName: site => {
      const idx = site?.guard?.findIndex(n => n > 0) ?? -1;
      return idx >= 0 ? D.monsters[idx].name : '';
    },
    unit: (side, index) => {
      const base = side % 2;
      const faction = index < 6 ? base : 1 - base;
      return { side: base, faction, slot: index % 6 };
    },
    ranks: troops => {
      const used = [];
      for (let i = 0; i < troops.length; i++) if (troops[i] > 0) used.push(i);
      for (let i = 0; i < 6 && used.length < 6; i++) if (!used.includes(i)) used.push(i);
      return used.slice(0, 6);
    },
    act: (w, order) => {
      if (!nextActOk) return null;
      w.encounter = nextBattle.encounter;
      return [{ type: 'engage' }];
    },
    battle: () => nextBattle.state,
    setNextBattle(cfg) { nextBattle = cfg; nextActOk = true; }
  };

  globalThis.BannerWorld = W;
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'adventure-ui.js'), 'utf8');
  assert.ok(!/besieged/.test(src), 'adventure-ui.js must not reference W.besieged');
  eval(src); // load into globalThis with mocked globals

  const panel = makePanel();
  let currentWorld = null;
  let isAllowed = true;
  const shown = [];
  const commits = [];
  let closed = 0;

  const journey = globalThis.BannerJourney.create({
    show(id, kicker, title, body, opts = {}) {
      panel.innerHTML = body;
      const entry = { id, kicker, title, body, opts };
      shown.push(entry);
      assertNoPunctuation(kicker, `${id}.kicker`);
      assertNoPunctuation(title, `${id}.title`);
      assertNoPunctuation(body, `${id}.body`);
    },
    btn: (action, text, style = '') => `<button data-do="${action}" class="btn ${style}">${text}</button>`,
    panel,
    world: () => currentWorld,
    allowed: () => isAllowed,
    commit: cmd => commits.push(cmd),
    close: () => { closed++; },
    controller: side => (side === 0 ? 'You' : 'CPU')
  });

  return {
    W, panel, journey, shown, commits,
    setWorld(w) { currentWorld = w; },
    setAllowed(v) { isAllowed = v; },
    get closed() { return closed; }
  };
}

function makeWorld(overrides = {}) {
  return {
    side: 0,
    heroes: [
      { id: 0, side: 0, pos: 10, moves: 5, mana: 15, relics: 0, troops: [10, 0, 4, 0, 0, 0] },
      { id: 1, side: 1, pos: 30, moves: 5, mana: 15, relics: 0, troops: [12, 0, 0, 0, 0, 0] }
    ],
    players: [
      { selected: 0, retreated: [], defeated: false },
      { selected: 1, retreated: [], defeated: false }
    ],
    sites: [
      { kind: 'town', pos: 1, owner: 0, house: 0, name: 'Dawnspire', garrison: [0, 0, 0, 0, 0, 0] },
      { kind: 'town', pos: 40, owner: 1, house: 1, name: 'Hollow Court', garrison: [6, 4, 0, 0, 0, 0] }
    ],
    ...overrides
  };
}

test('commander details and roster handle undefined active hero, towns(), ranks(), and mixed traditions', () => {
  const ctx = loadUI();
  // Active player has a town but no heroes; inspect rival hero.
  const wNoHero = makeWorld({
    heroes: [{ id: 1, side: 1, pos: 30, moves: 5, mana: 15, relics: 0, troops: [8, 0, 0, 0, 0, 0, 3, 0, 0, 0, 0, 0] }],
    players: [{ selected: null, retreated: [], defeated: false }, { selected: 1, retreated: [], defeated: false }]
  });
  ctx.setWorld(wNoHero);
  ctx.journey.details(1);
  const rivalView = ctx.shown.at(-1);
  assert.equal(rivalView.id, 'commander');
  assert.match(rivalView.body, /data-faction="0" data-slot="0" data-key="guard"/);
  assert.match(rivalView.body, /Dawnspire/);
  assert.match(rivalView.body, /Sun Guards/);

  // Inspect foreign rank 6 on that hero.
  ctx.journey.roster(1, 6);
  const unitView = ctx.shown.at(-1);
  assert.equal(unitView.id, 'inspect');
  assert.equal(unitView.title, 'Sun Guards');
  assert.match(unitView.body, /×3/);

  // Active hero with 0 owned towns hides Enter town button; owning a town shows it.
  const wHomeless = makeWorld({
    heroes: [{ id: 0, side: 0, pos: 10, moves: 5, mana: 15, relics: 0, troops: [10, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0] }],
    sites: []
  });
  ctx.setWorld(wHomeless);
  ctx.journey.details(0);
  assert.ok(!/data-do="visit"/.test(ctx.shown.at(-1).body));

  ctx.setWorld(makeWorld());
  ctx.journey.details(0);
  assert.ok(/data-do="visit"/.test(ctx.shown.at(-1).body));
});

test('exchange supports 12 distinct types, enforces <=6 types and <=999 stack caps, and commits 6 or 12 ranks', () => {
  const ctx = loadUI();
  // One party starts with length 6, the other with length 12; combined 8 distinct types.
  const w = makeWorld({
    heroes: [
      { id: 0, side: 0, pos: 10, moves: 5, mana: 15, relics: 0, troops: [10, 5, 4, 2, 1, 0] },
      { id: 2, side: 0, pos: 11, moves: 7, mana: 15, relics: 0, troops: [0, 0, 0, 0, 0, 5, 6, 4, 0, 0, 0, 0] }
    ]
  });
  ctx.setWorld(w);
  ctx.journey.exchange(2);
  assert.equal(ctx.panel.sliders.length, 8);
  assert.equal(ctx.panel.applyBtn.disabled, true);

  // Move rank 5 (Seraphs) to hero 0 -> hero 0 now has 6 types (0..5), hero 2 has 2 types (6,7) -> legal, length 6!
  const slider5 = ctx.panel.sliders.find(s => s.dataset.transfer === '5');
  slider5.setValue(0);
  assert.equal(slider5.previousElementSibling.textContent, 5);
  assert.equal(slider5.nextElementSibling.textContent, '0');
  assert.equal(ctx.panel.applyBtn.disabled, false);

  // Also take rank 6 (Bone Guards) -> hero 0 now has 7 types -> illegal!
  const slider6 = ctx.panel.sliders.find(s => s.dataset.transfer === '6');
  slider6.setValue(3);
  assert.equal(ctx.panel.applyBtn.disabled, true);
  assert.match(ctx.panel.hintEl.textContent, /at most 6 troop types/);

  // Give back rank 0 completely so hero 0 has 6 types (ranks 1..6) -> legal, length 12!
  const slider0 = ctx.panel.sliders.find(s => s.dataset.transfer === '0');
  slider0.setValue(10);
  assert.equal(ctx.panel.applyBtn.disabled, false);

  ctx.panel.applyBtn.click();
  assert.equal(ctx.commits.length, 1);
  assert.deepEqual(ctx.commits[0], {
    type: 'exchange',
    id: 2,
    troops: [0, 5, 4, 2, 1, 5, 3, 0, 0, 0, 0, 0]
  });
  assert.equal(ctx.commits[0].troops.length, 12);

  // Native-only result commits length 6 even when the other hero had length 12.
  ctx.journey.exchange(2);
  ctx.panel.sliders.find(s => s.dataset.transfer === '0').setValue(2);
  ctx.panel.applyBtn.click();
  assert.equal(ctx.commits[1].troops.length, 6);
  assert.deepEqual(ctx.commits[1].troops, [8, 5, 4, 2, 1, 0]);

  // Combined >999 stack limit blocks illegal >999 assignment.
  const wBig = makeWorld({
    heroes: [
      { id: 0, side: 0, pos: 10, moves: 5, mana: 15, relics: 0, troops: [600, 0, 0, 0, 0, 0] },
      { id: 2, side: 0, pos: 11, moves: 7, mana: 15, relics: 0, troops: [600, 2, 0, 0, 0, 0] }
    ]
  });
  ctx.setWorld(wBig);
  ctx.journey.exchange(2);
  ctx.panel.sliders.find(s => s.dataset.transfer === '0').setValue(100);
  assert.equal(ctx.panel.applyBtn.disabled, true);
  assert.match(ctx.panel.hintEl.textContent, /999/);

  // 12 distinct types combined renders all 12 sliders cleanly.
  const w12 = makeWorld({
    heroes: [
      { id: 0, side: 0, pos: 10, moves: 5, mana: 15, relics: 0, troops: [1, 1, 1, 1, 1, 1] },
      { id: 2, side: 0, pos: 11, moves: 7, mana: 15, relics: 0, troops: [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1] }
    ]
  });
  ctx.setWorld(w12);
  ctx.journey.exchange(2);
  assert.equal(ctx.panel.sliders.length, 12);
});

test('encounter preview renders all 10 mixed stacks, town capture rules, and honest elimination/retreat risk', () => {
  const ctx = loadUI();
  // 1) Mixed 6 + 4 = 10 stack defending town (hero + garrison), attacker has no town & no other hero -> fatal!
  const wFatal = makeWorld({
    heroes: [
      { id: 0, side: 0, pos: 39, moves: 5, mana: 15, relics: 0, troops: [10, 4, 0, 0, 0, 0] },
      { id: 1, side: 1, pos: 40, moves: 5, mana: 15, relics: 0, troops: [8, 6, 4, 2, 1, 1] }
    ],
    sites: [
      { kind: 'town', pos: 40, owner: 1, house: 2, name: 'Briarwatch', garrison: [0, 0, 0, 0, 0, 0], built: Array(6).fill(true), expanded: Array(6).fill(false) }
    ]
  });
  const defenderArmies = [
    [10, 4, 0, 0, 0, 0],
    [8, 6, 4, 2, 1, 1, 5, 4, 3, 2, 0, 0] // 6 native + 4 opposite tradition = 10 stacks!
  ];
  const battle10 = R.create({ world: true, factions: [0, 1], armies: defenderArmies, first: 0 });
  ctx.W.setNextBattle({
    encounter: { kind: 'duel', side: 0, pos: 40, from: 39, ids: [0, 1], sides: [0, 1], attack: 0, fortified: true, resolved: false },
    state: battle10
  });
  ctx.setWorld(wFatal);
  ctx.journey.encounter({ type: 'travel', to: 40 }, wFatal.heroes[1]);
  const enc1 = ctx.shown.at(-1);
  assert.equal(enc1.id, 'encounter');
  assert.equal(enc1.title, 'Storm Briarwatch?');
  assert.match(enc1.body, /Briarwatch immediately/);
  assert.match(enc1.body, /Dawnspire production/);
  assert.match(enc1.body, /\+500 gold\/day/);
  assert.ok(!/hold the gate/i.test(enc1.body));
  assert.match(enc1.body, /Defeat or retreat eliminates your banner/);
  assert.match(enc1.body, /Lord Vael &amp; garrison|Lord Vael & garrison/);
  // All 10 defender living units rendered with actual factions!
  const defenderPortraits = enc1.body.match(/class="portrait side1"[^>]*>/g) || [];
  assert.equal(defenderPortraits.length, 10);
  assert.match(enc1.body, /Sun Guards/); // opposite tradition unit from the 4 garrison stacks
  ctx.panel.fightBtn.click();
  assert.deepEqual(ctx.commits.at(-1), { type: 'travel', to: 40 });

  // 2) Neutral town guarded by monster pack while attacker owns a home town -> not fatal, retreat vs death distinguished!
  const wMonsterTown = makeWorld({
    sites: [
      { kind: 'town', pos: 1, owner: 0, house: 0, name: 'Dawnspire', garrison: [0, 0, 0, 0, 0, 0] },
      { kind: 'town', pos: 25, owner: null, house: 3, name: 'Ashford', garrison: [0, 0, 0, 0, 0, 0], guard: [5, 0, 0, 0, 0, 0] }
    ]
  });
  const battleMonster = R.create({ world: true, factions: [0, 2], armies: [[10, 4, 0, 0, 0, 0], [5, 0, 0, 0, 0, 0]], first: 0 });
  ctx.W.setNextBattle({
    encounter: { kind: 'monster', side: 0, pos: 25, from: 10, ids: [0, null], sides: [0, null], attack: 0, fortified: false, resolved: false },
    state: battleMonster
  });
  ctx.setWorld(wMonsterTown);
  ctx.journey.encounter({ type: 'travel', to: 25 });
  const enc2 = ctx.shown.at(-1);
  assert.equal(enc2.title, 'Storm Ashford?');
  assert.match(enc2.body, /Moss Golems/);
  assert.match(enc2.body, /Ember Crown culture/);
  assert.match(enc2.body, /Hollow Court production/);
  assert.match(enc2.body, /Surviving guards stay/);
  assert.match(enc2.body, /Death loses Lady Elara/);
  assert.match(enc2.body, /Retreat saves 75% of survivors/);
  assert.ok(!/eliminates your banner/.test(enc2.body));

  // 3) Garrison-only neutral town (no hero) and attacker has another hero but no town.
  const wGarTown = makeWorld({
    heroes: [
      { id: 0, side: 0, pos: 24, moves: 5, mana: 15, relics: 0, troops: [10, 0, 0, 0, 0, 0] },
      { id: 2, side: 0, pos: 12, moves: 7, mana: 15, relics: 0, troops: [5, 0, 0, 0, 0, 0] }
    ],
    sites: [
      { kind: 'town', pos: 25, owner: 1, house: 4, name: 'Alderford', garrison: [4, 2, 0, 0, 0, 0] }
    ]
  });
  const battleGar = R.create({ world: true, factions: [0, 1], armies: [[10, 0, 0, 0, 0, 0], [4, 2, 0, 0, 0, 0]], first: 0 });
  ctx.W.setNextBattle({
    encounter: { kind: 'garrison', side: 0, pos: 25, from: 24, ids: [0, null], sides: [0, 1], attack: 0, fortified: true, resolved: false },
    state: battleGar
  });
  ctx.setWorld(wGarTown);
  ctx.journey.encounter({ type: 'travel', to: 25 });
  const enc3 = ctx.shown.at(-1);
  assert.equal(enc3.title, 'Storm Alderford?');
  assert.match(enc3.body, /Alderford guard/);
  assert.match(enc3.body, /Goldhaven culture/);
  assert.match(enc3.body, /Dawnspire production/);
  assert.match(enc3.body, /other commanders fight on/);
  assert.match(enc3.body, /need a town to rehire/);
  assert.ok(!/eliminates your banner/.test(enc3.body));

  // 4) Mine monster guard and Shrine.
  const wSites = makeWorld({
    sites: [
      { kind: 'town', pos: 1, owner: 0, house: 0, name: 'Dawnspire', garrison: [0, 0, 0, 0, 0, 0] },
      { kind: 'mine', pos: 15, owner: null, guard: [0, 6, 0, 0, 0, 0] },
      { kind: 'shrine', pos: 18, owner: null }
    ]
  });
  ctx.setWorld(wSites);
  ctx.W.setNextBattle({
    encounter: { kind: 'monster', side: 0, pos: 15, from: 10, ids: [0, null], sides: [0, null], attack: 0, fortified: false, resolved: false },
    state: R.create({ world: true, factions: [0, 2], armies: [[10, 0, 0, 0, 0, 0], [0, 6, 0, 0, 0, 0]], first: 0 })
  });
  ctx.journey.encounter({ type: 'travel', to: 15 });
  assert.match(ctx.shown.at(-1).body, /250 gold per day/);

  ctx.W.setNextBattle({
    encounter: { kind: 'shrine', side: 0, pos: 18, from: 10, ids: [0, null], sides: [0, null], attack: 0, fortified: false, resolved: false },
    state: R.create({ world: true, factions: [0, 1], armies: [[10, 0, 0, 0, 0, 0], [6, 4, 2, 0, 0, 0]], first: 0 })
  });
  ctx.journey.encounter({ type: 'travel', to: 18 });
  assert.match(ctx.shown.at(-1).body, /800 gold and a relic/);
});

test('real BannerWorld integration verifies details, exchange commit, and neutral town encounter', () => {
  globalThis.BannerData = D;
  globalThis.BannerRules = R;
  const W = require(path.join(__dirname, '..', 'src', 'world.js'));
  require(path.join(__dirname, '..', 'src', 'art.js'));
  globalThis.BannerWorld = W;

  const panel = makePanel();
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'adventure-ui.js'), 'utf8');
  eval(src);

  const w = W.create({ realm: 'crossroads', seed: 12 });
  const shown = [];
  const journey = globalThis.BannerJourney.create({
    show(id, kicker, title, body) {
      panel.innerHTML = body;
      shown.push({ id, kicker, title, body });
      assertNoPunctuation(kicker, `real.${id}.kicker`);
      assertNoPunctuation(title, `real.${id}.title`);
      assertNoPunctuation(body, `real.${id}.body`);
    },
    btn: (action, text, style = '') => `<button data-do="${action}" class="btn ${style}">${text}</button>`,
    panel,
    world: () => w,
    allowed: () => true,
    commit: cmd => assert.ok(W.act(w, cmd), 'W.act accepted ' + JSON.stringify(cmd)),
    close: () => {},
    controller: side => (side === 0 ? 'You' : 'CPU')
  });

  // Hire a second commander and give them foreign troops to test mixed exchange commit against W.act!
  const offer = W.offers(w, 0)[0];
  assert.ok(W.act(w, { type: 'town', plan: W.visit(w).plan, hires: [offer.id] }));
  const map = W.board(w);
  const h0 = W.active(w, 0);
  const h2 = W.byId(w, offer.id);
  h0.pos = map.neighbors[h2.pos].find(t => !W.heroAt(w, t) && !W.siteAt(w, t));
  h2.troops = [0, 0, 0, 0, 0, 0, 4, 0, 0, 0, 0, 0];
  assert.ok(W.nextTo(h0, h2, w));

  journey.details(h2.id);
  assert.match(shown.at(-1).body, /Bone Guards/);
  journey.roster(h2.id, 6);
  assert.equal(shown.at(-1).title, 'Bone Guards');

  journey.exchange(h2.id);
  panel.sliders.find(s => s.dataset.transfer === '6').setValue(2);
  panel.applyBtn.click();
  assert.equal(h0.troops[6], 2);
  assert.equal(h2.troops[6], 2);

  // Move h0 next to neutral guarded town Alderford in crossroads and preview encounter.
  const alderford = w.sites.find(s => s.kind === 'town' && s.owner === null);
  assert.ok(alderford);
  h0.pos = map.neighbors[alderford.pos].find(t => !W.heroAt(w, t) && !W.siteAt(w, t));
  h0.moves = 5;
  journey.encounter({ type: 'travel', to: alderford.pos });
  const enc = shown.at(-1);
  assert.equal(enc.id, 'encounter');
  assert.equal(enc.title, `Storm ${alderford.name}?`);
  assert.match(enc.body, new RegExp(W.banner(alderford.house).name + ' culture'));
});
