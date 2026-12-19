'use strict';
// Run: node --test Bannerfall/tests/town-foreign.test.cjs
// Foreign (opposite tradition) troops in a world town garrison and with a visiting commander.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

require(path.join(__dirname, '..', 'src', 'town.js'));
const BT = globalThis.BannerTown;
const E = BT.economy;

function defs(keys, counts) {
  return keys.map((key, i) => ({ key, name: key[0].toUpperCase() + key.slice(1) + 's', count: counts[i],
    hp: 10 + i, damage: 2 + i, armor: 5, speed: 4, initiative: 8, trait: 'Trait ' + i, description: 'Desc ' + i }));
}
const DAWN = defs(['guard', 'ranger', 'griffin', 'cavalier', 'sage', 'seraph'], [24, 16, 8, 6, 6, 1]);
const DUSK = defs(['sentinel', 'stalker', 'gargoyle', 'reaver', 'lich', 'dragon'], [30, 14, 9, 5, 7, 1]);
const CAT = E.makeCatalog(DAWN);
const Z = () => [0, 0, 0, 0, 0, 0];
const add = (a, b) => a.map((n, i) => n + b[i]);
const sub = (a, b) => a.map((n, i) => n - b[i]);
const sum = a => a.reduce((s, n) => s + n, 0);

function el(tag) {
  const listeners = {};
  return {
    tagName: tag.toUpperCase(), children: [], attrs: {}, style: {}, innerHTML: '', parentNode: null, textContent: '',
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

/** Local garrison/hero troops plus optional foreign arrays. plan.troops is the local total. */
function setup(o) {
  o = o || {};
  const garrison = o.garrison || [6, 0, 0, 0, 0, 0];
  const hero = o.hero === undefined ? [4, 0, 0, 0, 0, 0] : o.hero;
  const plan = E.newState();
  plan.built[0] = true; plan.built[1] = true;
  (o.built || []).forEach(i => { plan.built[i] = true; });
  plan.troops = add(garrison, hero || Z());
  const visit = { plan, gold: o.gold == null ? 3000 : o.gold, day: 3, builtToday: !!o.builtToday,
    stock: o.stock || [24, 16, 8, 6, 6, 1] };
  const g = { slots: 4, troops: garrison.slice(), visitor: null };
  if (o.foreign !== undefined) g.foreign = o.foreign;
  if (hero) {
    g.visitor = { id: 7, name: o.name || 'Maren', portrait: 'assets/portraits/maren.webp', troops: hero.slice() };
    if (o.heroForeign !== undefined) g.visitor.foreign = o.heroForeign;
  }
  return { visit, garrison: g };
}
function mount(opts) {
  const doc = Object.assign(el('#document'), { createElement: el, activeElement: null });
  const host = el('div'); host.ownerDocument = doc;
  const out = { commits: [], cancels: 0 };
  out.close = BT.open(host, Object.assign({
    mode: 'world', human: 0, units: [DAWN, DUSK],
    factions: [{ name: 'Ravenford', hero: 'Elara', portrait: '' }, { name: 'Hollow Court', hero: 'Vael', portrait: '' }],
    onCommit: function () { out.commits.push(Array.prototype.slice.call(arguments)); }, onCancel: () => out.cancels++
  }, opts));
  out.root = () => host.children[0];
  out.stage = () => host.children[0] ? host.children[0].children[1].innerHTML : '';
  out.live = () => host.children[0] ? host.children[0].children[2].textContent : '';
  out.act = out.close._act;
  out.change = (id, value, slot) => out.root().listeners.change[0]({
    target: { id, value: String(value), getAttribute: k => (k === 'data-slot' ? String(slot || 0) : null) } });
  return out;
}
const userText = html => html.replace(/<[^>]*>/g, ' ').replace(/&[a-z#0-9]+;/g, ' ');
const disabled = (html, fid) => new RegExp('<button[^>]*data-fid="' + fid + '"[^>]*disabled').test(html);
const present = (html, fid) => new RegExp('data-fid="' + fid + '"').test(html);
/** Checks a 4-argument commit against conservation and the shared validator, returns derived armies. */
function derive(s, commit) {
  const [plan, , gar, fgar] = commit;
  const ftotal = add(s.garrison.foreign || Z(), (s.garrison.visitor && s.garrison.visitor.foreign) || Z());
  assert.equal(commit.length, 4);
  assert.ok(E.validExchange(plan.troops, gar, ftotal, fgar, { slots: 4, visitor: !!s.garrison.visitor }),
    'commit passes validExchange');
  assert.ok(E.visitCost(s.visit, plan, CAT) !== null, 'local plan stays a valid visit');
  return { hero: sub(plan.troops, gar), fhero: sub(ftotal, fgar), gar, fgar, plan };
}

/* ---------- pure rule ---------- */

test('validExchange checks conservation, integers and combined limits', () => {
  const V = E.validExchange;
  const T = [5, 2, 0, 0, 0, 0], FT = [0, 0, 3, 1, 0, 0];
  assert.equal(V(T, T, FT, FT), true, 'no visitor, garrison holds everything');
  assert.equal(V(T, [5, 1, 0, 0, 0, 0], FT, FT), false, 'no visitor cannot leave anything outside');
  assert.equal(V(T, T, FT, [0, 0, 3, 0, 0, 0]), false, 'foreign also has to stay without a visitor');
  assert.equal(V(T, [5, 2, 0, 0, 0, 0], FT, [0, 0, 2, 0, 0, 0], { visitor: true }), true);
  assert.equal(V(T, T, FT, FT, { visitor: true }), false, 'visitor keeps one creature');
  assert.equal(V(T, T, FT, FT, { visitor: true, heroMin: 0 }), true);
  assert.equal(V(T, T, FT, [0, 0, 2, 1, 0, 0], { visitor: true }), true, 'one foreign creature is enough');
  // Combined slot limit across both traditions.
  assert.equal(V([1, 1, 1, 0, 0, 0], [1, 1, 1, 0, 0, 0], [0, 0, 0, 0, 2, 2], [0, 0, 0, 0, 2, 0], { visitor: true }), true);
  assert.equal(V([1, 1, 1, 0, 0, 0], [1, 1, 1, 0, 0, 0], [0, 0, 0, 0, 2, 2], [0, 0, 0, 0, 1, 1], { visitor: true }), false, 'five types');
  assert.equal(V([1, 1, 1, 0, 0, 0], [1, 1, 1, 0, 0, 0], [0, 0, 0, 0, 2, 2], [0, 0, 0, 0, 1, 1], { visitor: true, slots: 5 }), true);
  // Visitor at most six distinct types across both.
  assert.equal(V([1, 1, 1, 1, 0, 0], Z(), [1, 1, 0, 0, 0, 0], Z(), { visitor: true }), true, 'six types');
  assert.equal(V([1, 1, 1, 1, 1, 0], Z(), [1, 1, 0, 0, 0, 0], Z(), { visitor: true }), false, 'seven types');
  assert.equal(V([1, 1, 1, 1, 1, 0], Z(), [1, 1, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0], { visitor: true }), true);
  // Conservation, negatives, non-integers, shape.
  assert.equal(V(T, T, FT, [0, 0, 4, 1, 0, 0], { visitor: true }), false, 'more foreign in garrison than exist');
  assert.equal(V(T, T, FT, [0, 0, -1, 1, 0, 0], { visitor: true }), false);
  assert.equal(V(T, T, FT, [0, 0, 1.5, 1, 0, 0], { visitor: true }), false);
  assert.equal(V(T, T, [0, 0, 3, -1, 0, 0], FT, { visitor: true }), false);
  assert.equal(V(T, T, FT, [0, 0, 3, 1, 0], { visitor: true }), false);
  assert.equal(V(T, T, null, FT), false);
  assert.equal(V(T, T, FT, FT, { slots: 0 }), false);
  assert.equal(V(T, T, FT, FT, { slots: 7 }), false);
  assert.equal(V(Z(), Z(), Z(), Z()), true, 'empty remote town');
  // Matches the legacy check when nothing foreign is involved.
  const total = [5, 2, 1, 1, 1, 0];
  [[total, total], [total, [5, 2, 1, 1, 0, 0]], [[1, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0]]].forEach(([t, g]) => {
    [{}, { visitor: true }, { visitor: true, heroMin: 0 }, { slots: 5 }].forEach(o => {
      assert.equal(V(t, g, Z(), Z(), o), E.garrisonValid(t, g, o), JSON.stringify([t, g, o]));
    });
  });
});

/* ---------- open contract ---------- */

test('open validates foreign arrays and both limits', () => {
  const bad = [
    () => setup({ foreign: [1, 2, 3] }),
    () => setup({ foreign: [0, 0, -1, 0, 0, 0] }),
    () => setup({ heroForeign: [0, 0, 0.5, 0, 0, 0] }),
    () => setup({ heroForeign: 'none' }),
    () => setup({ garrison: [1, 1, 1, 0, 0, 0], foreign: [0, 0, 0, 2, 2, 0] }),                  // five garrison types
    () => setup({ hero: [1, 1, 1, 1, 0, 0], heroForeign: [1, 1, 1, 0, 0, 0] })                 // seven visitor types
  ];
  bad.forEach((make, k) => assert.throws(() => mount(make()), /garrison/, 'case ' + k));
  mount(setup({ hero: [1, 1, 1, 1, 0, 0], heroForeign: [1, 1, 0, 0, 0, 0] })).close();
  // Inputs stay untouched.
  const s = setup({ foreign: [0, 2, 0, 0, 0, 0], heroForeign: [0, 0, 3, 0, 0, 0] });
  const frozen = JSON.stringify(s);
  const m = mount(s);
  assert.match(m.stage(), /&larr; To garrison/);
  assert.match(m.stage(), /data-fid="f-2-g-all"[^>]*>&larr; All/);
  assert.match(m.stage(), /data-fid="f-2-h-all"[^>]*>All &rarr;/);
  m.act('fmove', 2, 2);
  m.act('fmove', 1, -1);
  m.act('wcommit');
  assert.equal(JSON.stringify(s), frozen);
});

test('legacy garrison without foreign fields keeps three arguments, zeros give four', () => {
  const m = mount(setup());
  assert.ok(!/bt-fswap|is-foreign/.test(m.stage()));
  m.act('wcommit');
  assert.equal(m.commits[0].length, 3);

  const s = setup({ foreign: Z(), heroForeign: Z() });
  const m2 = mount(s);
  assert.ok(!/bt-fswap/.test(m2.stage()), 'no foreign panel when nobody foreign is here');
  m2.act('wcommit');
  const d = derive(s, m2.commits[0]);
  assert.deepEqual(d.fgar, Z());
  // Either field alone switches on the fourth argument.
  const m3 = mount(setup({ heroForeign: [0, 0, 0, 1, 0, 0] }));
  m3.act('wcommit');
  assert.deepEqual(m3.commits[0][3], Z());
  const m4 = mount(setup({ hero: null, foreign: [0, 0, 0, 1, 0, 0] }));
  m4.act('wcommit');
  assert.equal(m4.commits[0].length, 4);
  assert.deepEqual(m4.commits[0][3], [0, 0, 0, 1, 0, 0]);
});

/* ---------- exclusively foreign visitor ---------- */

test('an all-foreign commander hires local recruits and keeps their foreign army', () => {
  const s = setup({ garrison: [6, 0, 0, 0, 0, 0], hero: Z(), heroForeign: [0, 0, 5, 0, 0, 2] });
  const m = mount(s);
  let html = m.stage();
  assert.match(html, /Maren is at the gates/);
  assert.match(html, /class="bt-section bt-swap bt-fswap"/);
  assert.match(html, /Gargoyles<small>Foreign troops<\/small>/);
  assert.match(html, /Dragons<small>Foreign troops<\/small>/);
  assert.match(html, /assets\/units\/gargoyle\.webp/);
  assert.match(html, /data-fid="fchip-2"/);
  assert.match(html, /data-fid="fchip-5"/);
  assert.match(html, /2 of 6 types/);
  m.act('whire', 0, 4);                 // to Maren
  m.act('select', 1);
  m.act('whire', 1, 3);                 // to Maren
  m.act('gmove', 0, -6);                // take the whole local garrison
  m.act('fmove', 5, 9);                 // leave the dragons in town
  m.act('wcommit');
  const d = derive(s, m.commits[0]);
  assert.deepEqual(d.plan.troops, [10, 3, 0, 0, 0, 0]);
  assert.deepEqual(d.gar, Z());
  assert.deepEqual(d.hero, [10, 3, 0, 0, 0, 0]);
  assert.deepEqual(d.fgar, [0, 0, 0, 0, 0, 2]);
  assert.deepEqual(d.fhero, [0, 0, 5, 0, 0, 0]);
  assert.equal(E.visitCost(s.visit, d.plan, CAT), 4 * CAT[0].price + 3 * CAT[1].price);
});

test('an all-foreign commander can park every local creature but keeps one foreign', () => {
  const s = setup({ garrison: Z(), hero: Z(), heroForeign: [0, 0, 3, 0, 0, 0] });
  const m = mount(s);
  m.act('whire', 0, 2);
  m.act('gmove', 0, 2);                 // both guards to the garrison, foreign still with Maren
  m.act('fmove', 2, 99);                // only two of three can go
  let html = m.stage();
  assert.ok(disabled(html, 'f-2-g-all'));
  assert.ok(disabled(html, 'f-2-g-1'));
  assert.match(html, /Maren keeps at least one creature/);
  m.act('fmove', 2, -1);
  m.act('fmove', 2, -1);
  m.act('fmove', 2, -1);                // garrison runs out, nothing invented
  m.act('wcommit');
  const d = derive(s, m.commits[0]);
  assert.deepEqual(d.gar, [2, 0, 0, 0, 0, 0]);
  assert.deepEqual(d.hero, Z());
  assert.deepEqual(d.fhero, [0, 0, 3, 0, 0, 0]);
  assert.deepEqual(d.fgar, Z());
});

/* ---------- moving foreign troops ---------- */

test('foreign troops move one, half, all and by exact split in both directions', () => {
  const s = setup({ garrison: [6, 0, 0, 0, 0, 0], hero: [4, 0, 0, 0, 0, 0],
    foreign: [0, 0, 0, 3, 0, 0], heroForeign: [10, 0, 0, 0, 0, 0] });
  const m = mount(s);
  let html = m.stage();
  assert.match(html, /aria-label="Move 5 Sentinels to the garrison"/, 'half of ten');
  m.act('fmove', 0, 1);
  m.act('fmove', 0, 5);
  m.act('fmove', 3, -3);               // all reavers to Maren
  m.act('fmove', 3, -1);               // nothing left, clamps
  html = m.stage();
  assert.match(html, /id="bt-fsplit-0"[^>]*value="6"/);
  assert.match(html, /id="bt-fsplit-3"[^>]*value="0"/);
  assert.ok(disabled(html, 'f-3-h-all'));
  m.change('bt-fsplit-0', 8);
  assert.match(m.stage(), /id="bt-fsplit-0"[^>]*value="8"/);
  m.change('bt-fsplit-0', 500);        // capped by what Maren carries
  assert.match(m.stage(), /id="bt-fsplit-0"[^>]*value="10"/);
  m.change('bt-fsplit-0', -2);
  assert.match(m.stage(), /id="bt-fsplit-0"[^>]*value="0"/);
  m.change('bt-fsplit-0', 4);
  m.act('wcommit');
  const d = derive(s, m.commits[0]);
  assert.deepEqual(d.fgar, [4, 0, 0, 0, 0, 0]);
  assert.deepEqual(d.fhero, [6, 0, 0, 3, 0, 0]);
  assert.deepEqual(d.gar, s.garrison.troops);
  assert.equal(sum(d.fgar) + sum(d.fhero), 13, 'nothing lost or invented');
});

test('garrison slots count both traditions', () => {
  // Garrison holds three local types and one foreign type, Maren brings a new foreign type.
  const s = setup({ garrison: [1, 1, 1, 0, 0, 0], hero: [2, 0, 0, 0, 0, 0],
    foreign: [0, 0, 0, 0, 2, 0], heroForeign: [0, 0, 0, 0, 0, 1] });
  const m = mount(s);
  let html = m.stage();
  assert.match(html, /4 of 4 slots/);
  assert.equal((html.match(/data-fid="fgchip-\d"/g) || []).length, 1);
  assert.ok(!/bt-gslots[^]*bt-chip-empty[^]*bt-host-hero/.test(html), 'no empty garrison slot');
  assert.ok(disabled(html, 'f-5-g-1'), 'a fifth type is refused');
  assert.match(html, /All 4 garrison slots hold other troops/);
  m.act('fmove', 5, 1);
  // Local recruits of a new type cannot join a full garrison either.
  m.act('select', 3);
  m.act('wdest', 0, 1);
  m.act('select', 1);
  m.act('whire', 1, 2);                // rangers are already in the garrison, fine
  // Free a slot by taking the foreign liches, then the dragon fits.
  m.act('fmove', 4, -2);
  m.act('fmove', 5, 1);
  m.act('wcommit');
  const d = derive(s, m.commits[0]);
  assert.deepEqual(d.fgar, [0, 0, 0, 0, 0, 1]);
  assert.deepEqual(d.fhero, [0, 0, 0, 0, 2, 0]);
  assert.deepEqual(d.gar, [1, 3, 1, 0, 0, 0]);
  assert.equal(E.troopTypes(d.gar) + E.troopTypes(d.fgar), 4);
});

test('a commander leads at most six types across both traditions', () => {
  // Maren leads four local and two foreign types.
  const s = setup({ garrison: [0, 0, 0, 0, 3, 0], hero: [1, 1, 1, 1, 0, 0],
    heroForeign: [2, 2, 0, 0, 0, 0], built: [2, 3, 4], gold: 9000 });
  const m = mount(s);
  let html = m.stage();
  assert.match(html, /6 of 6 types/);
  // Moving the garrison sages to Maren would make a seventh type.
  m.act('select', 4);
  html = m.stage();
  assert.ok(disabled(html, 'g2h-all'));
  assert.match(html, /Maren already leads 6 troop types/);
  m.act('gmove', 4, -3);
  // Hiring sages straight into Maren's army is refused, into the garrison it works.
  assert.ok(/<button[^>]*data-act="whire"[^>]*data-n="1"[^>]*disabled/.test(m.stage()));
  assert.match(m.stage(), /Army full/);
  m.act('whire', 4, 2);
  m.act('wdest', 0, 1);
  m.act('whire', 4, 2);
  // Parking all foreign sentinels frees a type for the sages.
  m.act('fmove', 0, 99);
  m.act('gmove', 4, -1);
  m.act('wcommit');
  const d = derive(s, m.commits[0]);
  assert.deepEqual(d.hero, [1, 1, 1, 1, 1, 0]);
  assert.deepEqual(d.fhero, [0, 2, 0, 0, 0, 0]);
  assert.deepEqual(d.gar, [0, 0, 0, 0, 4, 0]);
  assert.deepEqual(d.fgar, [2, 0, 0, 0, 0, 0]);
  assert.equal(E.troopTypes(d.hero) + E.troopTypes(d.fhero), 6);
  assert.equal(E.visitCost(s.visit, d.plan, CAT), 2 * CAT[4].price);
});

test('foreign troops are never hired, only moved', () => {
  const s = setup({ garrison: [2, 0, 0, 0, 0, 0], hero: [1, 0, 0, 0, 0, 0],
    foreign: [0, 4, 0, 0, 0, 0], heroForeign: [3, 0, 0, 0, 0, 0] });
  const m = mount(s);
  m.act('select', 1);
  m.act('whire', 1, 5);                // local rangers, stalkers stay untouched
  m.act('wmax', 0);
  const html = m.stage();
  // Every hire control targets local slots and the foreign panel only moves.
  const panel = html.slice(html.indexOf('bt-fswap'), html.indexOf('class="bt-unit"'));
  assert.ok(panel.length > 100 && /data-act="fmove"/.test(panel));
  assert.ok(!/data-act="(whire|wmax|wclear|wbuild)"/.test(panel), 'no recruiting in the foreign panel');
  assert.ok(!/data-act="fmove"[^>]*data-n="0"/.test(html));
  m.act('wcommit');
  const d = derive(s, m.commits[0]);
  assert.deepEqual(add(d.fgar, d.fhero), [3, 4, 0, 0, 0, 0], 'foreign totals unchanged');
  assert.equal(d.plan.troops[1], 5);
});

/* ---------- undo, cancel, chips ---------- */

test('foreign moves count as pending for undo and cancel', () => {
  const s = setup({ foreign: [0, 0, 2, 0, 0, 0], heroForeign: [1, 0, 0, 0, 0, 0] });
  const m = mount(s);
  assert.ok(disabled(m.stage(), 'wundo'));
  m.act('fmove', 2, -2);
  assert.ok(!disabled(m.stage(), 'wundo'));
  m.act('wundo');
  assert.ok(disabled(m.stage(), 'wundo'));
  m.act('fmove', 0, 1);
  m.act('cancel');
  assert.match(m.stage(), /Leave without buying/);
  m.act('modal-no');
  m.act('wundo');
  m.act('cancel');
  assert.equal(m.cancels, 1, 'nothing pending leaves at once');
  assert.equal(m.commits.length, 0);

  const m2 = mount(s);
  m2.act('fmove', 2, -1);
  m2.act('wundo');
  m2.act('wcommit');
  assert.deepEqual(m2.commits[0][3], [0, 0, 2, 0, 0, 0]);
  assert.deepEqual(m2.commits[0][2], s.garrison.troops);
});

test('foreign chips select their exchange row and the copy stays clean', () => {
  const s = setup({ name: '<Maren>', garrison: [3, 0, 0, 0, 0, 0], hero: [2, 0, 0, 0, 0, 0],
    foreign: [0, 0, 0, 0, 0, 1], heroForeign: [0, 0, 4, 0, 0, 0] });
  const m = mount(s);
  m.act('fsel', 2);
  let html = m.stage();
  assert.match(html, /class="bt-frow is-selected" data-frow="2"/);
  assert.match(html, /class="bt-chip has-troops is-foreign is-selected" data-act="fsel" data-slot="2" data-fid="fchip-2"/);
  assert.match(html, /data-act="fsel" data-slot="5" data-fid="fgchip-5"[^>]*aria-label="Garrison Dragons, foreign, 1"/);
  assert.match(html, /aria-label="Gargoyles, foreign, 4"/);
  // Hero bar shows two stacks then four empty places, garrison two stacks then two empty.
  assert.equal((html.match(/aria-label="Empty army slot"/g) || []).length, 4);
  assert.equal((html.match(/aria-label="Empty garrison slot"/g) || []).length, 2);
  m.act('fsel', 4);                     // nobody has foreign liches
  assert.match(m.stage(), /data-frow="2"/);
  assert.ok(!/data-frow="4"/.test(m.stage()));
  assert.ok(!html.includes('<Maren>'));
  const text = userText(html);
  assert.ok(!/[:;]/.test(text), 'no colons or semicolons in copy: ' + (text.match(/.{0,30}[:;].{0,30}/) || [])[0]);
  // Without a visitor foreign garrison troops show but cannot be moved.
  const m2 = mount(setup({ hero: null, garrison: [2, 0, 0, 0, 0, 0], foreign: [0, 3, 0, 0, 0, 0] }));
  html = m2.stage();
  assert.match(html, /data-fid="fgchip-1"/);
  assert.match(html, /2 of 4 slots/);
  assert.ok(!/bt-fswap|data-act="fmove"/.test(html));
  m2.act('fmove', 1, -1);
  m2.act('wcommit');
  assert.deepEqual(m2.commits[0][3], [0, 3, 0, 0, 0, 0]);
});

test('dusk side treats dawn as foreign', () => {
  const s = setup({ garrison: [2, 0, 0, 0, 0, 0], hero: [1, 0, 0, 0, 0, 0], heroForeign: [0, 0, 0, 0, 0, 1] });
  const DCAT = E.makeCatalog(DUSK);
  const m = mount(Object.assign(s, { human: 1 }));
  const html = m.stage();
  assert.match(html, /Seraphs<small>Foreign troops<\/small>/);
  assert.match(html, /assets\/units\/seraph\.webp/);
  assert.match(html, /Bone Barracks/);
  m.act('whire', 0, 2);
  m.act('wcommit');
  const [plan, , gar, fgar] = m.commits[0];
  assert.equal(E.visitCost(s.visit, plan, DCAT), 2 * DCAT[0].price);
  assert.deepEqual(gar, [2, 0, 0, 0, 0, 0]);
  assert.deepEqual(fgar, Z());
});
