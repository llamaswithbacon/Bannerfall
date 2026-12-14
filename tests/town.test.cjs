'use strict';
// Run: node --test Bannerfall/tests/town.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

require(path.join(__dirname, '..', 'src', 'town.js'));
const BT = globalThis.BannerTown;
const E = BT.economy;

function defs(keys, counts) {
  const base = [
    { hp: 10, damage: 2, armor: 10, speed: 4, initiative: 8 },
    { hp: 9, damage: 3, armor: 0, speed: 4, initiative: 9 },
    { hp: 25, damage: 6, armor: 10, speed: 7, initiative: 12 },
    { hp: 32, damage: 8, armor: 20, speed: 8, initiative: 11 },
    { hp: 22, damage: 9, armor: 5, speed: 4, initiative: 10 },
    { hp: 140, damage: 30, armor: 30, speed: 9, initiative: 14 }
  ];
  return keys.map((key, i) => Object.assign({ key, name: key[0].toUpperCase() + key.slice(1) + 's', count: counts[i],
    trait: 'Trait ' + i, description: 'Desc <' + i + '>' }, base[i]));
}
const DAWN = defs(['guard', 'ranger', 'griffin', 'cavalier', 'sage', 'seraph'], [24, 16, 8, 6, 6, 2]);
const DUSK = defs(['sentinel', 'stalker', 'gargoyle', 'reaver', 'lich', 'dragon'], [30, 14, 9, 5, 7, 1]);

function seeded(seed) {
  let s = seed >>> 0 || 1;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

test('prices and caps scale with preset count', () => {
  const a = E.makeCatalog(defs(DAWN.map(d => d.key), [20, 16, 8, 6, 6, 2]));
  const b = E.makeCatalog(defs(DAWN.map(d => d.key), [40, 16, 8, 6, 6, 2]));
  assert.equal(a[0].price, 2 * b[0].price);
  assert.equal(a[0].baseCap, 20);
  assert.equal(b[0].baseCap, 40);
  assert.equal(a[0].expandedCap, 30);
  for (const c of a) {
    assert.ok(c.price >= 1);
    assert.ok(c.expandedCap > c.baseCap);
    // A full preset stack costs about the slot's stack value.
    assert.ok(Math.abs(c.price * c.count - E.RULES.stackValue[c.slot]) <= c.count / 2 + 1);
  }
  // Count of 1 still has a meaningful expansion.
  const one = E.makeCatalog(DUSK)[5];
  assert.equal(one.baseCap, 1);
  assert.equal(one.expandedCap, 2);
});

test('cannot fill every building and stack: opportunity cost exists', () => {
  const cat = E.makeCatalog(DAWN);
  let all = 0;
  for (const c of cat) all += c.build + c.price * c.baseCap;
  assert.ok(all > E.RULES.gold, 'six full buildings should exceed the treasury');
  assert.ok(E.RULES.plots < 6);
});

test('build respects plots and gold; demolish refunds everything', () => {
  const cat = E.makeCatalog(DAWN);
  const s = E.newState();
  assert.equal(E.maxTroops(s, cat, 0), 0, 'no troops without building');
  assert.equal(E.setTroops(s, cat, 0, 5), 0);
  for (let i = 0; i < 4; i++) assert.ok(E.build(s, cat, i));
  assert.match(E.buildBlock(s, cat, 4), /plots/);
  assert.equal(E.build(s, cat, 4), false);
  E.setTroops(s, cat, 2, 999);
  assert.equal(s.troops[2], cat[2].baseCap);
  assert.ok(E.expand(s, cat, 2));
  E.setTroops(s, cat, 2, 999);
  assert.equal(s.troops[2], cat[2].expandedCap);
  const before = E.goldLeft(s, cat);
  E.demolish(s, cat, 2);
  assert.equal(E.goldLeft(s, cat), before + cat[2].build + cat[2].expand + cat[2].expandedCap * cat[2].price);
  assert.equal(s.troops[2], 0);
  assert.equal(s.expanded[2], false);
  assert.ok(E.build(s, cat, 5), 'freed plot is reusable');
});

test('recruitment clamps to gold and undoing an expansion trims troops', () => {
  const cat = E.makeCatalog(DAWN);
  const s = E.newState();
  E.build(s, cat, 5); E.build(s, cat, 4); E.build(s, cat, 3);
  E.expand(s, cat, 3);
  E.setTroops(s, cat, 3, 999);
  assert.equal(s.troops[3], cat[3].expandedCap);
  E.unexpand(s, cat, 3);
  assert.equal(s.troops[3], cat[3].baseCap);
  E.setTroops(s, cat, 5, 999);
  E.setTroops(s, cat, 4, 999);
  assert.ok(E.goldLeft(s, cat) >= 0);
  assert.deepEqual(E.validate(s, cat), []);
  assert.equal(E.setTroops(s, cat, 4, -3), 0);
  assert.equal(E.setTroops(s, cat, 4, 'abc'), 0);
});

test('validate rejects illegal armies', () => {
  const cat = E.makeCatalog(DAWN);
  assert.ok(E.validate(E.newState(), cat).length, 'empty army is illegal');
  const s = E.newState();
  s.troops[0] = 3;
  assert.ok(E.validate(s, cat).some(e => /without a building/.test(e)));
  const t = E.newState();
  t.built = [true, true, true, true, true, false];
  t.troops = [1, 1, 1, 1, 1, 0];
  assert.ok(E.validate(t, cat).some(e => /Too many|Over budget/.test(e)));
  const u = E.newState();
  u.built[0] = true; u.troops[0] = cat[0].baseCap + 1;
  assert.ok(E.validate(u, cat).some(e => /cap/.test(e)));
  const v = E.newState();
  v.built[0] = true; v.troops[0] = 1.5;
  assert.ok(E.validate(v, cat).length);
});

test('AI armies are legal, varied and spend the treasury', () => {
  const seen = new Set();
  const ODD = defs(DAWN.map(d => d.key), [200, 90, 3, 1, 1, 1]);
  for (const set of [DAWN, DUSK, ODD]) {
    const cat = E.makeCatalog(set);
    for (let seed = 1; seed <= 25; seed++) {
      const s = E.aiPlan(cat, seeded(seed));
      assert.deepEqual(E.validate(s, cat), [], 'seed ' + seed);
      assert.ok(E.stacksOf(s) >= 1);
      assert.ok(E.plotsUsed(s) <= E.RULES.plots);
      assert.ok(E.spent(s, cat) >= E.RULES.gold * (set === ODD ? 0.75 : 0.9), 'spends most gold: ' + E.spent(s, cat));
      for (let i = 0; i < 6; i++) {
        assert.ok(Number.isInteger(s.troops[i]) && s.troops[i] >= 0);
        if (s.built[i]) assert.ok(s.troops[i] > 0, 'no wasted buildings');
      }
      seen.add(s.troops.join(','));
    }
  }
  assert.ok(seen.size >= 3, 'AI shows some variety');
});

test('AI works with Math.random and degenerate definitions', () => {
  const cat = E.makeCatalog([{}, {}, {}, {}, {}, {}]);
  const s = E.aiPlan(cat);
  assert.deepEqual(E.validate(s, cat), []);
});

test('rendered frame escapes text and uses real buttons', () => {
  const cat = E.makeCatalog(DAWN);
  const s = E.newState();
  E.build(s, cat, 0);
  E.setTroops(s, cat, 0, 4);
  const html = BT._view.renderFrame({
    mode: 'solo', step: 0, side: 0, aiSide: 1, state: s, cat, cats: [cat, E.makeCatalog(DUSK)], selected: 0,
    faction: { name: '<Dawnspire>', hero: 'Elara', portrait: 'p.webp' }, foe: { name: 'Hollow Court' },
    factions: [{ name: 'Dawnspire', hero: 'Elara', portrait: '' }, { name: 'Hollow Court', hero: 'Vael', portrait: '' }],
    modal: null
  });
  assert.ok(!html.includes('<Dawnspire>'));
  assert.ok(html.includes('&lt;Dawnspire&gt;'));
  assert.ok(html.includes('Desc &lt;0&gt;'));
  assert.equal((html.match(/data-act="select" data-slot="\d" data-fid="bld-/g) || []).length, 6);
  assert.ok(/<button[^>]*data-act="march"/.test(html));
  assert.ok(!/<button[^>]*data-act="march"[^>]*disabled/.test(html), 'march enabled with a legal army');
  assert.ok(html.includes('assets/units/guard.webp'));
  assert.ok(html.includes('assets/icons/log.webp'));
});

test('open() requires a host and unit definitions', () => {
  assert.throws(() => BT.open(null, {}));
  assert.throws(() => BT.open({ appendChild() {} }, {}));
});

test('open() renders into the host, handles Escape and cleans up', () => {
  function el(tag) {
    const listeners = {};
    return {
      tagName: tag.toUpperCase(), children: [], attrs: {}, style: {}, innerHTML: '', parentNode: null,
      classList: { add() {}, remove() {} },
      setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return this.attrs[k]; },
      appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
      removeChild(c) { this.children = this.children.filter(x => x !== c); c.parentNode = null; },
      contains() { return false; }, querySelector() { return null; }, querySelectorAll() { return []; },
      addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); },
      removeEventListener(t, f) { listeners[t] = (listeners[t] || []).filter(x => x !== f); },
      listeners
    };
  }
  const doc = Object.assign(el('#document'), { createElement: el, activeElement: null });
  const host = el('div'); host.ownerDocument = doc;
  let cancelled = 0;
  const close = BT.open(host, { human: 1, mode: 'solo', units: [DAWN, DUSK], onCancel: () => cancelled++ });
  assert.equal(host.children.length, 1);
  const stage = host.children[0].children[1];
  assert.match(stage.innerHTML, /Hollow Court/);
  assert.match(stage.innerHTML, /Lich Crypt/);
  assert.equal(doc.listeners.keydown.length, 1);
  doc.listeners.keydown[0]({ key: 'Escape', preventDefault() {}, stopPropagation() {} });
  assert.equal(cancelled, 1, 'Escape on an untouched town cancels');
  assert.equal(host.innerHTML, '');
  assert.equal(host.children.length, 0);
  assert.equal(doc.listeners.keydown.length, 0);
  close(); // idempotent
  assert.equal(cancelled, 1);
});
