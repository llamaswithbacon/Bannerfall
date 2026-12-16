'use strict';
// Run: node --test Bannerfall/tests/faction-town.test.cjs
// Four playable traditions (0, 1, 3, 4) across quick battle and world towns,
// including sparse faction arrays and 18-count (3-tradition) foreign troop exchanges.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

require(path.join(__dirname, '..', 'src', 'town.js'));
const BT = globalThis.BannerTown;
const E = BT.economy;

function makeDefs(rows) {
  const base = [
    { hp: 15, damage: 4, armor: 24, speed: 3, initiative: 5 },
    { hp: 12, damage: 5, armor: 6, speed: 3, initiative: 8 },
    { hp: 36, damage: 12, armor: 12, speed: 6, initiative: 13 },
    { hp: 50, damage: 15, armor: 18, speed: 5, initiative: 10 },
    { hp: 23, damage: 9, armor: 5, speed: 3, initiative: 6 },
    { hp: 70, damage: 24, armor: 14, speed: 5, initiative: 11 }
  ];
  return rows.map(([key, name, count], i) => Object.assign({
    key, name, count, trait: 'Trait ' + i, description: 'Desc ' + i
  }, base[i]));
}

const DAWN = makeDefs([
  ['guard', 'Sun Guards', 18],
  ['ranger', 'Longbows', 14],
  ['griffin', 'Griffins', 6],
  ['cavalier', 'Cavaliers', 5],
  ['sage', 'Archmages', 7],
  ['seraph', 'Seraphs', 3]
]);
const DUSK = makeDefs([
  ['sentinel', 'Bone Guards', 24],
  ['stalker', 'Grave Bows', 18],
  ['gargoyle', 'Gargoyles', 8],
  ['reaver', 'Dread Riders', 6],
  ['lich', 'Liches', 9],
  ['dragon', 'Bone Dragons', 2]
]);
const HEART = makeDefs([
  ['barkwarden', 'Barkwardens', 16],
  ['thornbow', 'Thornbows', 14],
  ['sunmoth', 'Sunmoths', 7],
  ['hartlancer', 'Hart Lancers', 5],
  ['grovedruid', 'Grove Druids', 6],
  ['elderwing', 'Elderwing Owls', 3]
]);
const MIRE = makeDefs([
  ['blightwarden', 'Blight Wardens', 22],
  ['blowpiper', 'Fen Blowpipers', 16],
  ['bloodgnat', 'Bloodgnats', 9],
  ['mireknight', 'Mire Knights', 5],
  ['plaguedoctor', 'Plague Doctors', 7],
  ['deathknell', 'Deathknells', 2]
]);

// Sparse arrays indexed by actual faction id (2 is wild/non-playable).
function sparseUnits() {
  const arr = [];
  arr[0] = DAWN;
  arr[1] = DUSK;
  arr[3] = HEART;
  arr[4] = MIRE;
  return arr;
}
function sparseFactions() {
  const arr = [];
  arr[0] = { name: 'Dawnspire', hero: 'Lady Elara', portrait: 'assets/portraits/elara.webp' };
  arr[1] = { name: 'Hollow Court', hero: 'Lord Vael', portrait: 'assets/portraits/vael.webp' };
  arr[3] = { name: 'Heartbough', hero: 'Warden Sylva', portrait: 'assets/portraits/sylva.webp' };
  arr[4] = { name: 'The Plague Baron', hero: 'Baron Morv', portrait: 'assets/portraits/morv.webp' };
  return arr;
}

const Z6 = () => [0, 0, 0, 0, 0, 0];
const Z18 = () => Array(18).fill(0);
const add = (a, b) => a.map((n, i) => n + b[i]);
const sub = (a, b) => a.map((n, i) => n - b[i]);
const userText = html => html.replace(/<[^>]*>/g, ' ').replace(/&[a-z#0-9]+;/g, ' ');
const disabled = (html, fid) => new RegExp('<button[^>]*data-fid="' + fid + '"[^>]*disabled').test(html);

function el(tag) {
  const listeners = {};
  return {
    tagName: tag.toUpperCase(), children: [], attrs: {}, style: {}, innerHTML: '', parentNode: null, textContent: '',
    classList: { add() {}, remove() {} },
    setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return this.attrs[k]; },
    appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
    removeChild(c) { this.children = this.children.filter(x => x !== c); c.parentNode = null; },
    contains(x) { return !!x && (x === this || this.children.includes(x) || x._inRoot === this); },
    querySelector() { return null; }, querySelectorAll() { return []; },
    addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); },
    removeEventListener(t, f) { listeners[t] = (listeners[t] || []).filter(x => x !== f); },
    listeners
  };
}

function clickAct(rootEl, act, slot, n) {
  const attrs = { 'data-act': act };
  if (slot != null) attrs['data-slot'] = String(slot);
  if (n != null) attrs['data-n'] = String(n);
  const btn = {
    _inRoot: rootEl, disabled: false,
    hasAttribute: k => Object.prototype.hasOwnProperty.call(attrs, k),
    getAttribute: k => attrs[k],
    closest: sel => (sel === 'button[data-act]' ? btn : null),
    matches: () => false
  };
  rootEl.listeners.click[0]({ target: btn });
}

function setupWorld(o) {
  o = o || {};
  const garrison = o.garrison || [4, 0, 0, 0, 0, 0];
  const hero = o.hero === undefined ? [2, 0, 0, 0, 0, 0] : o.hero;
  const plan = E.newState();
  plan.built[0] = true;
  plan.built[1] = true;
  (o.built || []).forEach(i => { plan.built[i] = true; });
  (o.expanded || []).forEach(i => { plan.expanded[i] = true; });
  plan.troops = add(garrison, hero || Z6());
  const visit = {
    plan, gold: o.gold == null ? 3500 : o.gold, day: o.day || 3, builtToday: !!o.builtToday,
    stock: o.stock || [16, 14, 7, 5, 6, 3]
  };
  const g = { slots: 4, troops: garrison.slice(), visitor: null };
  if (o.foreign !== undefined) g.foreign = o.foreign;
  if (hero) {
    g.visitor = { id: 12, name: o.name || 'Tamsin', portrait: 'assets/portraits/tamsin.webp', troops: hero.slice() };
    if (o.heroForeign !== undefined) g.visitor.foreign = o.heroForeign;
  }
  return { visit, garrison: g };
}

function mountWorld(opts) {
  const doc = Object.assign(el('#document'), { createElement: el, activeElement: null });
  const host = el('div'); host.ownerDocument = doc;
  const out = { commits: [], cancels: 0, doc, host };
  out.close = BT.open(host, Object.assign({
    mode: 'world', human: 3, units: sparseUnits(), factions: sparseFactions(),
    onCommit: function () { out.commits.push(Array.prototype.slice.call(arguments)); },
    onCancel: () => out.cancels++
  }, opts));
  out.root = () => host.children[0];
  out.backdrop = () => host.children[0] ? host.children[0].children[0] : null;
  out.stage = () => host.children[0] ? host.children[0].children[1].innerHTML : '';
  out.live = () => host.children[0] ? host.children[0].children[2].textContent : '';
  out.act = out.close._act;
  out.change = (id, value, slot) => out.root().listeners.change[0]({
    target: { id, value: String(value), getAttribute: k => (k === 'data-slot' ? String(slot || 0) : null) }
  });
  return out;
}

/* ---------- buildings & CSS coverage ---------- */

test('all four playable traditions have six distinct building names and CSS accents', () => {
  assert.equal(E.BUILDINGS[2], null, 'slot 2 is reserved for wild creatures');
  for (const id of [0, 1, 3, 4]) {
    const names = E.BUILDINGS[id];
    assert.ok(Array.isArray(names) && names.length === 6, 'tradition ' + id);
    assert.equal(new Set(names).size, 6, 'unique building names for tradition ' + id);
    for (const n of names) {
      assert.ok(typeof n === 'string' && n.trim().length > 0);
      assert.ok(!/[:;]/.test(n), 'no colons or semicolons in ' + n);
    }
  }
  const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'town.css'), 'utf8');
  assert.match(css, /\.bt-root\.bt-side-3\b/);
  assert.match(css, /\.bt-root\.bt-side-4\b/);
  assert.match(css, /\.bt-report-side\.bt-side-3\b/);
  assert.match(css, /\.bt-report-side\.bt-side-4\b/);
});

/* ---------- world mode: all four traditions & sparse arrays ---------- */

test('world mode renders Heartbough (3) and Plague Baron (4) with sparse arrays and matching art', () => {
  const cases = [
    { id: 0, key: 'dawn', units: DAWN, firstTroop: 'Sun Guards' },
    { id: 1, key: 'dusk', units: DUSK, firstTroop: 'Bone Guards' },
    { id: 3, key: 'heart', units: HEART, firstTroop: 'Barkwardens' },
    { id: 4, key: 'mire', units: MIRE, firstTroop: 'Blight Wardens' }
  ];

  for (const c of cases) {
    // Truly sparse single-faction arrays indexed by actual id.
    const u = []; u[c.id] = c.units;
    const f = []; f[c.id] = sparseFactions()[c.id];
    const s = setupWorld({ hero: null, expanded: [1] });
    const m = mountWorld({ human: c.id, units: u, factions: f, visit: s.visit, garrison: s.garrison });
    const html = m.stage();
    assert.match(m.root().className, new RegExp('bt-side-' + c.id + '\\b'));
    assert.match(m.backdrop().style.backgroundImage,
      new RegExp('assets/towns/' + c.key + '-court\\.webp.*assets/towns/' + c.key + '\\.webp'));
    assert.match(html, new RegExp('assets/world/' + c.key + '\\.webp'), 'no-hero header uses world icon');
    assert.match(html, new RegExp('assets/buildings/' + c.key + '-0\\.webp'));
    assert.match(html, new RegExp('assets/buildings/' + c.key + '-1-up\\.webp" data-fallback="assets/buildings/' + c.key + '-1\\.webp"'));
    assert.ok(html.includes(c.firstTroop), 'renders local troop name');
    for (const bName of E.BUILDINGS[c.id]) assert.ok(html.includes(bName), 'includes building ' + bName);
    const text = userText(html);
    assert.ok(!/[:;]/.test(text), 'clean copy for tradition ' + c.id);

    // Build and hire work normally and match visitCost.
    const cat = E.makeCatalog(c.units);
    m.act('select', 2);
    m.act('wbuild', 2);
    m.act('whire', 2, 2);
    m.act('wcommit');
    const [plan, ids, gar] = m.commits[0];
    assert.equal(m.commits[0].length, 3);
    assert.deepEqual(ids, []);
    assert.equal(plan.built[2], true);
    assert.equal(gar[2], 2);
    assert.equal(E.visitCost(s.visit, plan, cat), cat[2].build + 2 * cat[2].price);
  }

  // Legacy world card grid (without garrison) also picks heart/mire town art and defaults.
  for (const [id, key, unitSet, portrait] of [
    [3, 'heart', HEART, 'assets/portraits/aveline.webp'],
    [4, 'mire', MIRE, 'assets/portraits/morcant.webp']
  ]) {
    const u = []; u[id] = unitSet;
    const s = setupWorld({ hero: null });
    const m = mountWorld({ human: id, units: u, factions: undefined, visit: s.visit, garrison: undefined });
    assert.match(m.root().className, new RegExp('bt-side-' + id + '\\b'));
    assert.equal(m.backdrop().style.backgroundImage, 'url("assets/towns/' + key + '.webp")');
    assert.ok(m.stage().includes(portrait));
    assert.ok(m.stage().includes(E.BUILDINGS[id][5]));
    m.close();
  }
});

/* ---------- validExchange with 6 legacy & 18 three-tradition foreign arrays ---------- */

test('validExchange supports both 6-count legacy and 18-count three-tradition foreign arrays', () => {
  const V = E.validExchange;
  const T = [4, 2, 0, 0, 0, 0];
  const FT18 = Z18();
  FT18[0] = 5;   // foreign tradition 1, slot 0
  FT18[10] = 3;  // foreign tradition 2, slot 4
  FT18[17] = 2;  // foreign tradition 3, slot 5

  // Without visitor, garrison must hold all local and all 18 foreign counts.
  assert.equal(V(T, T, FT18, FT18), false, '5 distinct types exceed 4 garrison slots');
  assert.equal(V(T, T, FT18, FT18, { slots: 5 }), true);
  const f18MinusOne = FT18.slice(); f18MinusOne[17] = 1;
  assert.equal(V(T, T, FT18, f18MinusOne, { slots: 5 }), false, 'no visitor cannot leave foreign outside');
  assert.equal(V(Z6(), Z6(), Z18(), Z18()), true, 'empty 18-foreign remote town');

  // With visitor: one single creature at index 17 is enough to keep hero alive.
  const fgarKeep17 = FT18.slice(); fgarKeep17[17] = 1;
  assert.equal(V([4, 0, 0, 0, 0, 0], [4, 0, 0, 0, 0, 0], FT18, fgarKeep17, { visitor: true }), true);
  assert.equal(V([4, 0, 0, 0, 0, 0], [4, 0, 0, 0, 0, 0], FT18, FT18, { visitor: true }), false, 'hero keeps one');
  assert.equal(V([4, 0, 0, 0, 0, 0], [4, 0, 0, 0, 0, 0], FT18, FT18, { visitor: true, heroMin: 0 }), true);

  // Combined 4-slot garrison limit across local + 3 foreign traditions.
  const fourForeign = Z18(); fourForeign[1] = 1; fourForeign[7] = 1; fourForeign[13] = 1; fourForeign[17] = 1;
  assert.equal(V([2, 0, 0, 0, 0, 0], Z6(), fourForeign, fourForeign, { visitor: true }), true);
  assert.equal(V([2, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0], fourForeign, fourForeign, { visitor: true }), false, '5 types in garrison');

  // Combined 6-type visitor army limit across local + 3 foreign traditions.
  const sevenForeign = Z18();
  [0, 3, 6, 9, 12, 15, 17].forEach(i => { sevenForeign[i] = 1; });
  assert.equal(V(Z6(), Z6(), sevenForeign, Z18(), { visitor: true }), false, '7 types on visitor');
  const parkOne = Z18(); parkOne[17] = 1;
  assert.equal(V(Z6(), Z6(), sevenForeign, parkOne, { visitor: true }), true, '6 types on visitor');

  // Conservation, shape, and length mismatches.
  const over18 = FT18.slice(); over18[17] = 3;
  assert.equal(V(T, T, FT18, over18, { visitor: true }), false, 'garrison above total at high index');
  const neg18 = FT18.slice(); neg18[12] = -1;
  assert.equal(V(T, T, FT18, neg18, { visitor: true }), false);
  const float18 = FT18.slice(); float18[10] = 1.5;
  assert.equal(V(T, T, FT18, float18, { visitor: true }), false);
  assert.equal(V(T, T, Z6(), Z18(), { visitor: true }), false, '6 vs 18 mismatch');
  assert.equal(V(T, T, Z18(), Z6(), { visitor: true }), false, '18 vs 6 mismatch');
  assert.equal(V(T, T, Array(12).fill(0), Array(12).fill(0), { visitor: true }), false, 'length 12 rejected');
  assert.equal(V(T, T, Array(17).fill(0), Array(17).fill(0), { visitor: true }), false, 'length 17 rejected');

  // Legacy 6-count still works identically.
  assert.equal(V(T, [4, 0, 0, 0, 0, 0], [0, 0, 3, 0, 0, 0], [0, 0, 2, 0, 0, 0], { visitor: true }), true);
});

/* ---------- world mode: 18-count foreign troops via BannerData.rankFaction ---------- */

test('world garrison uses BannerData.rankFaction(human, 6+i) and slot i%6 for 18 foreign counts', () => {
  const prevBD = globalThis.BannerData;
  const calls = [];
  // Custom rankFaction order for Heartbough (3): ranks 6..11 -> 4 (Mire), 12..17 -> 1 (Dusk), 18..23 -> 0 (Dawn)
  globalThis.BannerData = {
    rankFaction(human, rank) {
      calls.push([human, rank]);
      const order = { 0: [1, 3, 4], 1: [0, 3, 4], 3: [4, 1, 0], 4: [3, 0, 1] }[human];
      const g = Math.floor(rank / 6);
      return g === 0 ? human : order[g - 1];
    }
  };
  try {
    const fGar = Z18();
    fGar[1] = 4;   // rank 7 -> Mire (4), slot 1 -> Fen Blowpipers
    const fHero = Z18();
    fHero[10] = 3; // rank 16 -> Dusk (1), slot 4 -> Liches
    fHero[17] = 2; // rank 23 -> Dawn (0), slot 5 -> Seraphs

    const s = setupWorld({ garrison: [5, 0, 0, 0, 0, 0], hero: [3, 0, 0, 0, 0, 0], foreign: fGar, heroForeign: fHero });
    const frozen = JSON.stringify(s);
    const m = mountWorld({ human: 3, visit: s.visit, garrison: s.garrison });

    assert.ok(calls.some(([h, r]) => h === 3 && r === 6), 'queried rank 6');
    assert.ok(calls.some(([h, r]) => h === 3 && r === 23), 'queried rank 23');

    let html = m.stage();
    assert.match(html, /Fen Blowpipers<small>Foreign troops<\/small>/);
    assert.match(html, /Liches<small>Foreign troops<\/small>/);
    assert.match(html, /Seraphs<small>Foreign troops<\/small>/);
    assert.match(html, /assets\/units\/blowpiper\.webp/);
    assert.match(html, /assets\/units\/lich\.webp/);
    assert.match(html, /assets\/units\/seraph\.webp/);
    assert.match(html, /data-fid="fgchip-1"/);
    assert.match(html, /data-fid="fchip-10"/);
    assert.match(html, /data-fid="fchip-17"/);
    assert.match(html, /2 of 4 slots/);
    assert.match(html, /3 of 6 types/);

    // High-index foreign moves, selection, and two-digit split input.
    assert.ok(disabled(html, 'wundo'));
    // Foreign troops at high indices contribute to Might (not 0).
    assert.ok(!/3 of 6 types &middot; Might 0</.test(html), 'high-index foreign troops count toward hero might');
    m.act('fsel', 17);
    assert.match(m.stage(), /class="bt-frow is-selected" data-frow="17"/);
    m.act('fmove', 17, 1);
    assert.ok(!disabled(m.stage(), 'wundo'), 'high-index move marks visit pending');
    m.act('cancel');
    assert.match(m.stage(), /Leave without buying/, 'high-index move requires cancel confirmation');
    m.act('modal-no');
    m.change('bt-fsplit-10', 2);
    assert.match(m.stage(), /id="bt-fsplit-10"[^>]*value="2"/);
    m.change('bt-fsplit-17', 2);
    assert.match(m.stage(), /id="bt-fsplit-17"[^>]*value="2"/);

    // Undo restores all 18 counts.
    m.act('wundo');
    assert.ok(disabled(m.stage(), 'wundo'));

    // Move again and commit; foreignGarrison keeps length 18.
    m.act('fmove', 17, 2);   // both Seraphs to garrison
    m.act('fmove', 10, 1);   // 1 Lich to garrison
    m.act('fmove', 1, -2);   // 2 Fen Blowpipers to visitor
    m.act('wcommit');

    assert.equal(m.commits.length, 1);
    const [plan, hiredIds, gar, outFgar] = m.commits[0];
    assert.equal(m.commits[0].length, 4);
    assert.deepEqual(hiredIds, []);
    assert.equal(outFgar.length, 18, 'returns 18-count foreignGarrison matching input');
    const expFgar = Z18(); expFgar[1] = 2; expFgar[10] = 1; expFgar[17] = 2;
    assert.deepEqual(outFgar, expFgar);
    const fTotal = add(fGar, fHero);
    assert.ok(E.validExchange(plan.troops, gar, fTotal, outFgar, { slots: 4, visitor: true }));
    assert.equal(JSON.stringify(s), frozen, 'caller inputs untouched');
  } finally {
    if (prevBD === undefined) delete globalThis.BannerData;
    else globalThis.BannerData = prevBD;
  }
});

test('18-count foreign works without BannerData.rankFaction, enforces limits and preserves format', () => {
  const prevBD = globalThis.BannerData;
  delete globalThis.BannerData;
  try {
    // Plague Baron (4, idx 3) XOR fallback: ranks 6..11 -> 3 (Heart), 12..17 -> 1 (Dusk), 18..23 -> 0 (Dawn)
    const fHero = Z18();
    fHero[0] = 3;   // Heart Barkwardens (rank 6 -> 3, slot 0)
    fHero[8] = 2;   // Dusk Gargoyles (rank 14 -> 1, slot 2)
    fHero[17] = 1;  // Dawn Seraphs (rank 23 -> 0, slot 5, last creature check)
    const s = setupWorld({ garrison: [2, 2, 0, 0, 0, 0], hero: Z6(), heroForeign: fHero });
    const m = mountWorld({ human: 4, visit: s.visit, garrison: s.garrison });
    let html = m.stage();
    assert.match(html, /Barkwardens<small>Foreign troops<\/small>/);
    assert.match(html, /Gargoyles<small>Foreign troops<\/small>/);
    assert.match(html, /Seraphs<small>Foreign troops<\/small>/);
    assert.match(html, /Blight Barracks/);
    // Garrison has 2 local slots used; moving 2 foreign types fills all 4 slots.
    m.act('fmove', 0, 3);
    m.act('fmove', 8, 2);
    html = m.stage();
    assert.match(html, /4 of 4 slots/);
    // Visitor now has only 1 Seraph left (at index 17) AND garrison is full.
    assert.ok(disabled(html, 'f-17-g-1'));
    m.act('fmove', 17, 1);
    // Free a garrison slot by pulling local Blight Wardens out, then Seraph can move.
    m.act('gmove', 0, -2);
    m.act('fmove', 17, 1);
    m.act('wcommit');

    const [plan, , gar, outFgar] = m.commits[0];
    assert.equal(outFgar.length, 18, 'only visitor.foreign (18) still commits 18-count foreignGarrison');
    assert.deepEqual(gar, [0, 2, 0, 0, 0, 0]);
    const expFgar = Z18(); expFgar[0] = 3; expFgar[8] = 2; expFgar[17] = 1;
    assert.deepEqual(outFgar, expFgar);
    assert.ok(E.validExchange(plan.troops, gar, fHero, outFgar, { slots: 4, visitor: true }));

    // Only garrison.foreign (18) with no visitor commits 18 counts unchanged.
    const fOnly = Z18(); fOnly[14] = 4;
    const s2 = setupWorld({ hero: null, garrison: [1, 0, 0, 0, 0, 0], foreign: fOnly });
    const m2 = mountWorld({ human: 4, visit: s2.visit, garrison: s2.garrison });
    assert.match(m2.stage(), /data-fid="fgchip-14"/);
    assert.match(m2.stage(), /2 of 4 slots/);
    m2.act('wcommit');
    assert.equal(m2.commits[0][3].length, 18);
    assert.deepEqual(m2.commits[0][3], fOnly);

    // Legacy 6-count foreign still returns 6 counts.
    const f6 = [0, 0, 0, 0, 2, 0];
    const s3 = setupWorld({ hero: [2, 0, 0, 0, 0, 0], foreign: f6, heroForeign: Z6() });
    const m3 = mountWorld({ human: 4, visit: s3.visit, garrison: s3.garrison });
    m3.act('fmove', 4, -1);
    m3.act('wcommit');
    assert.equal(m3.commits[0][3].length, 6);
    assert.deepEqual(m3.commits[0][3], [0, 0, 0, 0, 1, 0]);

    // Mismatched 6 vs 18 or invalid lengths throw on open().
    assert.throws(() => mountWorld({
      human: 3, ...setupWorld({ foreign: Z6(), heroForeign: Z18() })
    }), /garrison/);
    assert.throws(() => mountWorld({
      human: 3, ...setupWorld({ foreign: Z18(), heroForeign: Z6() })
    }), /garrison/);
    assert.throws(() => mountWorld({
      human: 3, ...setupWorld({ foreign: Array(12).fill(0) })
    }), /garrison/);
  } finally {
    if (prevBD !== undefined) globalThis.BannerData = prevBD;
  }
});

/* ---------- quick battle mode with cultures option ---------- */

test('quick battle solo mode uses cultures=[3,4] for visuals while keeping human seat 0/1', () => {
  const doc = Object.assign(el('#document'), { createElement: el, activeElement: null });
  const host = el('div'); host.ownerDocument = doc;
  const started = [];
  const factions = [sparseFactions()[3], sparseFactions()[4]];
  const units = [HEART, MIRE];

  // Seat 0 is Heartbough (3), seat 1 is Plague Baron (4), human plays seat 1 (Mire).
  BT.open(host, {
    mode: 'solo', human: 1, cultures: [3, 4], factions, units,
    rng: () => 0.5,
    onStart: armies => started.push(armies)
  });
  const rootEl = host.children[0];
  const backdrop = rootEl.children[0];
  const stage = rootEl.children[1];

  assert.match(rootEl.className, /\bbt-side-4\b/);
  assert.equal(backdrop.style.backgroundImage, 'url("assets/towns/mire.webp")');
  assert.match(stage.innerHTML, /The Plague Baron/);
  assert.match(stage.innerHTML, /Blight Barracks/);
  assert.match(stage.innerHTML, /Knell Belfry/);
  assert.match(stage.innerHTML, /Blight Wardens/);
  assert.match(stage.innerHTML, /versus Heartbough/);

  // Build, hire at cap, march straight to scouts report.
  clickAct(rootEl, 'build', 0);
  clickAct(rootEl, 'max', 0);
  clickAct(rootEl, 'march');
  assert.match(stage.innerHTML, /Scouts report/);
  assert.match(stage.innerHTML, /bt-report-side bt-side-4/);
  assert.match(stage.innerHTML, /bt-report-side bt-side-3/);
  clickAct(rootEl, 'modal-battle');

  assert.equal(started.length, 1);
  assert.equal(started[0].length, 2);
  assert.ok(started[0][0].some(n => n > 0), 'AI seat 0 (Heartbough) raised an army');
  assert.equal(started[0][1][0], 22, 'human seat 1 (Mire) army placed in seat 1');
});

test('quick battle hotseat supports arbitrary culture combinations including mirror matches', () => {
  const doc = Object.assign(el('#document'), { createElement: el, activeElement: null });
  const host = el('div'); host.ownerDocument = doc;
  const started = [];
  const factions = [sparseFactions()[3], sparseFactions()[0]];
  const units = [HEART, DAWN];

  // Seat 0 = Heartbough (3), Seat 1 = Dawnspire (0).
  BT.open(host, {
    mode: 'hotseat', human: 0, cultures: [3, 0], factions, units,
    onStart: armies => started.push(armies)
  });
  const rootEl = host.children[0];
  const backdrop = rootEl.children[0];
  const stage = rootEl.children[1];

  assert.match(rootEl.className, /\bbt-side-3\b/);
  assert.equal(backdrop.style.backgroundImage, 'url("assets/towns/heart.webp")');
  assert.match(stage.innerHTML, /Heartwood Hall/);
  assert.match(stage.innerHTML, /Elderwing Roost/);
  assert.match(stage.innerHTML, /Barkwardens/);

  clickAct(rootEl, 'build', 0);
  clickAct(rootEl, 'add', 0, 5);
  clickAct(rootEl, 'march');
  clickAct(rootEl, 'modal-march'); // skip unspent -> pass modal
  assert.match(stage.innerHTML, /bt-pass bt-side-0/);
  clickAct(rootEl, 'modal-pass');

  // Now seat 1 uses culture 0 (Dawnspire).
  assert.match(rootEl.className, /\bbt-side-0\b/);
  assert.equal(backdrop.style.backgroundImage, 'url("assets/towns/dawn.webp")');
  assert.match(stage.innerHTML, /Seraph Sanctum/);

  clickAct(rootEl, 'build', 1);
  clickAct(rootEl, 'add', 1, 4);
  clickAct(rootEl, 'march');
  clickAct(rootEl, 'modal-march');

  assert.equal(started.length, 1);
  assert.deepEqual(started[0][0], [5, 0, 0, 0, 0, 0]);
  assert.deepEqual(started[0][1], [0, 4, 0, 0, 0, 0]);

  // Mirror match: cultures=[3, 3] in online mode with human=1.
  const onlineOut = [];
  BT.open(host, {
    mode: 'online', human: 1, cultures: [3, 3],
    factions: [sparseFactions()[3], sparseFactions()[3]],
    units: [HEART, HEART],
    onStart: armies => onlineOut.push(armies)
  });
  const root2 = host.children[0];
  assert.match(root2.className, /\bbt-side-3\b/);
  assert.equal(root2.children[0].style.backgroundImage, 'url("assets/towns/heart.webp")');
  clickAct(root2, 'build', 5);
  clickAct(root2, 'add', 5, 2);
  clickAct(root2, 'march');
  clickAct(root2, 'modal-march');
  assert.equal(onlineOut.length, 1);
  assert.equal(onlineOut[0][0], null);
  assert.deepEqual(onlineOut[0][1], [0, 0, 0, 0, 0, 2]);
});

test('integrates with real BannerData sparse arrays and rankFaction for all playable traditions', () => {
  const D = require(path.join(__dirname, '..', 'src', 'data.js'));
  // Heartbough (3) town using live BannerData.units, BannerData.factions, BannerData.rankFaction.
  // With BannerData.rankFaction(3, 6+i): 0..5 -> 4 (Mire), 6..11 -> 0 (Dawn), 12..17 -> 1 (Dusk)
  const fHero = Z18();
  fHero[4] = 2;  // rank 10 -> 4 (Mire), slot 4 -> Plague Doctors (key: doctor)
  fHero[9] = 1;  // rank 15 -> 0 (Dawn), slot 3 -> Cavaliers (key: cavalier)
  fHero[17] = 1; // rank 23 -> 1 (Dusk), slot 5 -> Bone Dragons (key: dragon)
  const s = setupWorld({ garrison: [3, 0, 0, 0, 0, 0], hero: [2, 0, 0, 0, 0, 0], heroForeign: fHero });
  const m = mountWorld({ human: 3, units: D.units, factions: D.factions, visit: s.visit, garrison: s.garrison });
  const html = m.stage();
  assert.match(html, /Archdruid Aveline|Heartbough/);
  assert.match(html, /Plague Doctors<small>Foreign troops<\/small>/);
  assert.match(html, /Cavaliers<small>Foreign troops<\/small>/);
  assert.match(html, /Bone Dragons<small>Foreign troops<\/small>/);
  assert.match(html, /assets\/units\/doctor\.webp/);
  assert.match(html, /assets\/units\/cavalier\.webp/);
  assert.match(html, /assets\/units\/dragon\.webp/);
  m.act('fmove', 4, 2);
  m.act('fmove', 17, 1);
  m.act('wcommit');
  const [plan, , gar, fgar] = m.commits[0];
  assert.equal(fgar.length, 18);
  assert.equal(fgar[4], 2);
  assert.equal(fgar[17], 1);
  assert.ok(E.validExchange(plan.troops, gar, fHero, fgar, { slots: 4, visitor: true }));
});
