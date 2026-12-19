'use strict';
// Run: node --test Bannerfall/tests/adventure-town.test.cjs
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

function visit(over) {
  const plan = E.newState();
  plan.built[0] = true; plan.troops[0] = 10; plan.troops[3] = 2; // cavaliers gained elsewhere
  return Object.assign({ plan, gold: 3000, day: 1, builtToday: false, stock: [24, 16, 8, 6, 6, 1] }, over || {});
}
function next(v, fn) {
  const p = JSON.parse(JSON.stringify(v.plan));
  if (fn) fn(p);
  return p;
}

test('weekly growth is the preset count, 1.5x rounded up when expanded', () => {
  assert.equal(E.weeklyGrowth(CAT, 0, false), 24);
  assert.equal(E.weeklyGrowth(CAT, 0, true), 36);
  assert.equal(E.weeklyGrowth(CAT, 1, false), 16);
  assert.equal(E.weeklyGrowth(CAT, 5, true), 2);
  assert.equal(E.weeklyGrowth(E.makeCatalog(DUSK), 2, true), 14);
});

test('visitCost prices an unchanged visit at zero and charges exact increments', () => {
  const v = visit();
  assert.equal(E.visitCost(v, v.plan, CAT), 0);
  assert.equal(E.visitCost(v, next(v), CAT), 0);
  assert.equal(E.visitCost(v, next(v, p => { p.troops[0] += 5; }), CAT), 5 * CAT[0].price);
  assert.equal(E.visitCost(v, next(v, p => { p.built[1] = true; p.troops[1] = 4; }), CAT), CAT[1].build + 4 * CAT[1].price);
  assert.equal(E.visitCost(v, next(v, p => { p.expanded[0] = true; }), CAT), CAT[0].expand);
});

test('visitCost enforces one building action per day', () => {
  const v = visit();
  assert.equal(E.visitCost(v, next(v, p => { p.built[1] = true; p.built[2] = true; }), CAT), null);
  assert.equal(E.visitCost(v, next(v, p => { p.built[1] = true; p.expanded[0] = true; }), CAT), null);
  assert.equal(E.visitCost(v, next(v, p => { p.built[1] = true; p.expanded[1] = true; }), CAT), null, 'build and expand same day');
  const used = visit({ builtToday: true });
  assert.equal(E.visitCost(used, next(used, p => { p.built[1] = true; }), CAT), null);
  assert.equal(E.visitCost(used, next(used, p => { p.expanded[0] = true; }), CAT), null);
  assert.equal(E.visitCost(used, next(used, p => { p.troops[0] += 3; }), CAT), 3 * CAT[0].price, 'recruiting still allowed');
});

test('visitCost allows all six plots over time', () => {
  const v = visit();
  v.plan.built = [true, true, true, true, true, false];
  assert.equal(E.visitCost(v, next(v, p => { p.built[5] = true; }), CAT), CAT[5].build);
});

test('visitCost forbids demolition, downgrade, dismissal and refunds', () => {
  const v = visit();
  v.plan.expanded[0] = true;
  assert.equal(E.visitCost(v, next(v, p => { p.built[0] = false; p.expanded[0] = false; }), CAT), null);
  assert.equal(E.visitCost(v, next(v, p => { p.expanded[0] = false; }), CAT), null);
  assert.equal(E.visitCost(v, next(v, p => { p.troops[0] -= 1; }), CAT), null);
  assert.equal(E.visitCost(v, next(v, p => { p.troops[3] = 0; }), CAT), null, 'units gained elsewhere stay');
});

test('visitCost limits hiring to stock, gold and built dwellings', () => {
  const v = visit({ stock: [5, 0, 0, 0, 0, 0] });
  assert.equal(E.visitCost(v, next(v, p => { p.troops[0] += 5; }), CAT), 5 * CAT[0].price);
  assert.equal(E.visitCost(v, next(v, p => { p.troops[0] += 6; }), CAT), null, 'over stock');
  assert.equal(E.visitCost(v, next(v, p => { p.troops[3] += 1; }), CAT), null, 'no cavalier dwelling');
  const fresh = visit();
  // Stock is available the day the dwelling is built.
  assert.equal(E.visitCost(fresh, next(fresh, p => { p.built[3] = true; p.troops[3] += 6; }), CAT), CAT[3].build + 6 * CAT[3].price);
  const poor = visit({ gold: CAT[0].price * 3 });
  assert.equal(E.visitCost(poor, next(poor, p => { p.troops[0] += 3; }), CAT), CAT[0].price * 3);
  assert.equal(E.visitCost(poor, next(poor, p => { p.troops[0] += 4; }), CAT), null);
  const broke = visit({ gold: 0 });
  assert.equal(E.visitCost(broke, next(broke), CAT), 0);
});

test('visitCost rejects malformed shapes strictly', () => {
  const v = visit();
  const bad = [
    [null, v.plan], [v, null], [v, {}], [v, 'x'],
    [Object.assign({}, v, { extra: 1 }), v.plan],
    [(() => { const o = Object.assign({}, v); delete o.builtToday; return o; })(), v.plan],
    [visit({ gold: -1 }), v.plan], [visit({ gold: 1.5 }), v.plan], [visit({ gold: '100' }), v.plan],
    [visit({ gold: Infinity }), v.plan], [visit({ gold: NaN }), v.plan],
    [visit({ day: 0 }), v.plan], [visit({ day: 2.5 }), v.plan],
    [visit({ builtToday: 0 }), v.plan], [visit({ builtToday: 'false' }), v.plan],
    [visit({ stock: [1, 2, 3, 4, 5] }), v.plan], [visit({ stock: [1, 2, 3, 4, 5, -1] }), v.plan],
    [visit({ stock: [1, 2, 3, 4, 5, 6, 7] }), v.plan], [visit({ stock: 'abcdef' }), v.plan],
    [v, next(v, p => { p.extra = true; })],
    [v, next(v, p => { p.troops[1] = 1.5; })],
    [v, next(v, p => { p.troops[1] = '1'; })],
    [v, next(v, p => { p.built[1] = 1; })],
    [v, next(v, p => { p.expanded = p.expanded.slice(0, 5); })],
    [v, next(v, p => { p.expanded[4] = true; })], // expansion without building
    [v, Object.assign(Object.create({ evil: 1 }), next(v))]
  ];
  bad.forEach(([vv, np], k) => assert.equal(E.visitCost(vv, np, CAT), null, 'case ' + k));
  const sparse = next(v); sparse.troops = [10, , 0, 2, 0, 0]; // eslint-disable-line no-sparse-arrays
  assert.equal(E.visitCost(v, sparse, CAT), null);
  const getter = next(v);
  Object.defineProperty(getter, 'troops', { get() { return [10, 0, 0, 2, 0, 0]; }, enumerable: true });
  assert.equal(E.visitCost(v, getter, CAT), null, 'accessors are rejected');
  assert.equal(E.visitCost(v, next(v), null), null);
  assert.equal(E.visitCost(v, next(v), CAT.slice(0, 5)), null);
  // Malformed base plan (expansion without building) is invalid too.
  const vb = visit(); vb.plan.expanded[2] = true;
  assert.equal(E.visitCost(vb, vb.plan, CAT), null);
});

test('visitCost does not mutate its inputs and survives JSON round trips', () => {
  const v = visit();
  const np = next(v, p => { p.built[2] = true; p.troops[2] = 3; });
  const snapV = JSON.stringify(v), snapN = JSON.stringify(np);
  const cost = E.visitCost(JSON.parse(snapV), JSON.parse(snapN), CAT);
  assert.equal(cost, CAT[2].build + 3 * CAT[2].price);
  assert.equal(E.visitCost(v, np, CAT), cost);
  assert.equal(JSON.stringify(v), snapV);
  assert.equal(JSON.stringify(np), snapN);
});

/* ---------- world screen ---------- */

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
function mount(opts) {
  const doc = Object.assign(el('#document'), { createElement: el, activeElement: null });
  const host = el('div'); host.ownerDocument = doc;
  const out = { commits: [], cancels: 0, doc, host };
  out.close = BT.open(host, Object.assign({
    mode: 'world', human: 0, units: [DAWN, DUSK],
    factions: [{ name: 'Dawnspire', hero: 'Elara', portrait: '' }, { name: 'Hollow Court', hero: 'Vael', portrait: '' }],
    onCommit: p => out.commits.push(p), onCancel: () => out.cancels++
  }, opts));
  out.stage = () => host.children[0] ? host.children[0].children[1].innerHTML : '';
  out.act = out.close._act;
  return out;
}
const userText = html => html.replace(/<[^>]*>/g, ' ').replace(/&[a-z#0-9]+;/g, ' ');

test('world screen shows day, gold, action state and new rules without colons', () => {
  const v = visit({ day: 4 });
  const m = mount({ visit: v });
  const html = m.stage();
  assert.match(html, /World map &middot; Day 4/);
  assert.match(html, /Gold to spend/);
  assert.match(html, /Building today/);
  assert.match(html, />Ready</);
  assert.match(html, /Return to map/);
  assert.ok(!/data-act="march"/.test(html), 'no march out');
  assert.ok(!/demolish/i.test(html), 'no demolition');
  assert.match(html, /one building or expansion per day/i);
  assert.match(html, /Grows 24 a week/);
  assert.match(html, /from next week/);
  assert.match(html, /Hollow Court|Dawnspire/);
  const text = userText(html);
  assert.ok(!/[:;]/.test(text), 'no colons or semicolons in copy: ' + (text.match(/.{0,30}[:;].{0,30}/) || [])[0]);
  assert.ok(!/Stack <span class="bt-coin"/.test(html));
  assert.ok(!/Cost <span class="bt-coin"/.test(html), 'no coin icon inside prose');
  m.close();
});

test('world visit with builtToday disables building and expansion', () => {
  const m = mount({ visit: visit({ builtToday: true }) });
  let html = m.stage();
  assert.match(html, />Used</);
  assert.ok(/<button[^>]*data-act="wexpand"[^>]*disabled/.test(html));
  m.act('select', 1);
  html = m.stage();
  assert.ok(/<button[^>]*data-act="wbuild"[^>]*disabled/.test(html));
  assert.match(html, /already built today/);
  m.act('wbuild', 1);
  m.act('wcommit');
  assert.deepEqual(m.commits[0], visit().plan);
});

test('world visit build, hire, undo and commit emit only a plain plan', () => {
  const v = visit();
  const frozen = JSON.stringify(v);
  const m = mount({ visit: v });
  m.act('select', 2);
  m.act('wbuild', 2);
  assert.match(m.stage(), />Planned</);
  m.act('select', 1);
  m.act('wbuild', 1); // second action is refused
  assert.match(m.stage(), /Only one building or expansion per day/);
  m.act('select', 2);
  m.act('wmax', 2);
  m.act('whire', 2, -3);
  m.act('select', 0);
  m.act('whire', 0, 4);
  m.act('whire', 0, -10); // cannot drop below the committed army
  m.act('whire', 0, 2);
  m.act('wcommit');
  assert.equal(m.commits.length, 1);
  const p = m.commits[0];
  assert.deepEqual(Object.keys(p).sort(), ['built', 'expanded', 'troops']);
  assert.deepEqual(p.built, [true, false, true, false, false, false]);
  assert.deepEqual(p.troops, [12, 0, 5, 2, 0, 0]);
  assert.equal(E.visitCost(v, p, CAT), CAT[2].build + 5 * CAT[2].price + 2 * CAT[0].price);
  assert.equal(JSON.stringify(v), frozen, 'inputs untouched');
  assert.equal(m.host.children.length, 0);
});

test('world hiring is capped by stock and gold', () => {
  const v = visit({ gold: CAT[0].price * 3 + 1, stock: [2, 0, 0, 0, 0, 0] });
  const m = mount({ visit: v });
  m.act('wmax', 0);
  m.act('wcommit');
  assert.deepEqual(m.commits[0].troops, [12, 0, 0, 2, 0, 0]);
  const m2 = mount({ visit: visit({ gold: CAT[0].price * 3 + 1 }) });
  m2.act('whire', 0, 50);
  m2.act('wcommit');
  assert.deepEqual(m2.commits[0].troops, [13, 0, 0, 2, 0, 0]);
});

test('undoing a new building also returns its recruits, and expansion can be undone', () => {
  const v = visit();
  const m = mount({ visit: v });
  m.act('wbuild', 4);
  m.act('wmax', 4);
  m.act('wunbuild', 4);
  m.act('wexpand', 0);
  assert.match(m.stage(), /Undo expansion/);
  m.act('wunexpand', 0);
  m.act('wcommit');
  assert.deepEqual(m.commits[0], v.plan);
});

test('cancel and Escape leave without changes and confirm only when needed', () => {
  const m = mount({ visit: visit() });
  m.doc.listeners.keydown[0]({ key: 'Escape', preventDefault() {}, stopPropagation() {} });
  assert.equal(m.cancels, 1);
  assert.equal(m.commits.length, 0);
  assert.equal(m.doc.listeners.keydown.length, 0);

  const m2 = mount({ visit: visit() });
  m2.act('whire', 0, 3);
  m2.act('cancel');
  assert.match(m2.stage(), /Leave without buying/);
  m2.act('modal-no');
  m2.act('wundo');
  assert.match(m2.stage(), /data-act="wundo"[^>]*disabled/);
  m2.act('whire', 0, 3);
  m2.act('cancel');
  m2.act('modal-cancel');
  assert.equal(m2.cancels, 1);
  assert.equal(m2.commits.length, 0);
  m2.close();
});

test('world open rejects invalid visits and tolerates single side units', () => {
  assert.throws(() => mount({ visit: undefined }));
  assert.throws(() => mount({ visit: visit({ gold: -5 }) }));
  assert.throws(() => mount({ visit: Object.assign(visit(), { extra: 1 }) }));
  const m = mount({ visit: visit(), human: 1, units: [null, DUSK] });
  assert.match(m.stage(), /Lich Crypt/);
  m.close();
});

test('existing modes keep their behaviour and avoid coin icons inside prose', () => {
  const cat = E.makeCatalog(DAWN);
  const s = E.newState();
  E.build(s, cat, 0); E.setTroops(s, cat, 0, 4);
  for (const mode of ['solo', 'hotseat', 'online']) {
    const html = BT._view.renderFrame({
      mode, step: 0, side: 0, aiSide: 1, state: s, cat, cats: [cat, E.makeCatalog(DUSK)], selected: 0,
      faction: { name: 'Dawnspire', hero: 'Elara', portrait: '' }, foe: { name: 'Hollow Court' },
      factions: [{ name: 'Dawnspire', hero: 'Elara', portrait: '' }, { name: 'Hollow Court', hero: 'Vael', portrait: '' }],
      modal: null
    });
    assert.ok(/<button[^>]*data-act="march"/.test(html), mode);
    assert.match(html, /Stack worth 96 gold|Stack worth \d+ gold/);
    assert.ok(!/Stack <span class="bt-coin"/.test(html));
    assert.ok(!/Gold to spend/.test(html));
  }
  // The muster rules are untouched by world rules.
  assert.equal(E.RULES.plots, 4);
  assert.equal(E.RULES.gold, 5000);
});

/* ---------- command hall ---------- */

const CMDS = () => [
  { id: 7, name: 'Maren', title: 'Warden of the Pass', portrait: 'assets/heroes/maren.webp',
    description: 'Infantry gain 1 armor.', retinue: '12 Guards and 4 Rangers', cost: 1000, unavailable: '' },
  { id: 9, name: 'Corvin', title: 'Sky Marshal', portrait: 'assets/heroes/corvin.webp',
    description: 'Flyers move 1 farther.', retinue: '3 Griffins', cost: 1500, unavailable: '' }
];

test('command hall button appears only with commanders and opens an illustrated panel', () => {
  const plain = mount({ visit: visit() });
  assert.ok(!/bt-hall-btn/.test(plain.stage()), 'no hall without commanders');
  plain.act('hall');
  assert.ok(!/bt-hall"/.test(plain.stage()));
  plain.close();

  const m = mount({ visit: visit(), commanders: CMDS() });
  let html = m.stage();
  assert.match(html, /data-act="hall"/);
  assert.match(html, /Hire commanders/);
  assert.match(html, /2 in the hall/);
  m.act('hall');
  html = m.stage();
  assert.match(html, /class="bt-hall"/);
  assert.match(html, /src="assets\/heroes\/maren\.webp" alt="Portrait of Maren"/);
  assert.match(html, /Sky Marshal/);
  assert.match(html, /Flyers move 1 farther/);
  assert.match(html, /12 Guards and 4 Rangers/);
  assert.match(html, /Back to troop buildings/);
  assert.match(html, /No commanders hired on this visit/);
  assert.ok(!/bt-buildings/.test(html), 'hall replaces the building grid');
  const text = userText(html);
  assert.ok(!/[:;]/.test(text), 'no colons or semicolons in copy: ' + (text.match(/.{0,30}[:;].{0,30}/) || [])[0]);
  m.act('hall-back');
  assert.match(m.stage(), /bt-buildings/);
  m.close();
});

test('commander hires share gold with buildings and recruits', () => {
  const v = visit({ gold: 1700 });
  const m = mount({ visit: v, commanders: CMDS() });
  m.act('hall');
  m.act('chire', 0);
  assert.match(m.stage(), /Hiring Maren for 1,000 gold/);
  assert.match(m.stage(), /1 hire pending/);
  assert.match(m.stage(), /class="bt-stat-value"><span class="bt-coin" aria-hidden="true"><\/span>700</);
  // Corvin costs 1500 and only 700 is left.
  assert.ok(/<button[^>]*data-act="chire"[^>]*data-slot="1"[^>]*disabled/.test(m.stage()));
  assert.match(m.stage(), /Only one commander can arrive/);
  m.act('chire', 1);
  // Troop buildings now see the smaller purse, and the elite dwelling costs 800.
  m.act('hall-back');
  m.act('select', 5);
  assert.ok(/<button[^>]*data-act="wbuild"[^>]*disabled/.test(m.stage()), 'cannot afford the elite dwelling');
  assert.match(m.stage(), /Not enough gold/);
  m.act('wbuild', 5);
  m.act('select', 0);
  m.act('whire', 0, 500);
  m.act('wcommit');
  const plan = m.commits[0];
  const cost = E.visitCost(v, plan, CAT);
  assert.equal(plan.built[5], false);
  assert.equal(cost, Math.min(24, Math.floor(700 / CAT[0].price)) * CAT[0].price, 'stock or gold limit');
  assert.ok(cost + 1000 <= 1700, 'plan and hall together fit the purse');
});

test('recruits spent first block a commander until undone', () => {
  const v = visit({ gold: 1200 });
  const commits = [];
  const m = mount({ visit: v, commanders: CMDS(), onCommit: (p, ids) => commits.push([p, ids]) });
  m.act('whire', 0, 24);
  m.act('hall');
  assert.ok(/<button[^>]*data-act="chire"[^>]*data-slot="0"[^>]*disabled/.test(m.stage()));
  m.act('chire', 0);
  assert.match(m.stage(), /No commanders hired/);
  m.act('hall-back');
  m.act('wclear', 0);
  m.act('hall');
  m.act('chire', 0);
  m.act('wcommit');
  assert.deepEqual(commits[0][0], v.plan, 'normal plan is unchanged');
  assert.deepEqual(commits[0][1], [7]);
  assert.equal(E.visitCost(v, commits[0][0], CAT), 0);
});

test('commander hires ignore the daily building action', () => {
  const commits = [];
  const v = visit({ builtToday: true });
  const m = mount({ visit: v, commanders: CMDS(), onCommit: (p, ids) => commits.push([p, ids]) });
  m.act('chire', 0);
  m.act('chire', 1);
  assert.match(m.stage(), />Used</);
  assert.match(m.stage(), /1 hire pending/);
  m.act('wcommit');
  assert.deepEqual(commits[0][1], [7]);
  assert.ok(Array.isArray(commits[0][1]));
  // A build plus one commander in one visit is fine with enough gold.
  const both = [];
  const v2 = visit({ gold: 5000 });
  const m2 = mount({ visit: v2, commanders: CMDS(), onCommit: (p, ids) => both.push([p, ids]) });
  m2.act('wbuild', 1);
  m2.act('chire', 1);
  m2.act('chire', 0);
  m2.act('wcommit');
  assert.deepEqual(both[0][1], [9], 'second hire is blocked');
  assert.equal(E.visitCost(v2, both[0][0], CAT), CAT[1].build);
});

test('unavailable commanders show the reason and cannot be hired', () => {
  const list = CMDS();
  list[1].unavailable = 'Corvin already leads an army in the field.';
  const commits = [];
  const m = mount({ visit: visit({ gold: 9000 }), commanders: list, onCommit: (p, ids) => commits.push(ids) });
  m.act('hall');
  const html = m.stage();
  assert.match(html, /Corvin already leads an army in the field\./);
  assert.match(html, /bt-cmd is-unavailable/);
  assert.ok(/<button[^>]*data-act="chire"[^>]*data-slot="1"[^>]*disabled/.test(html));
  m.act('chire', 1);
  m.act('chire', 0);
  m.act('chire', 0); // a second click does not double charge
  m.act('wcommit');
  assert.deepEqual(commits[0], [7]);
});

test('commander undo, undo all and cancel return the gold', () => {
  const m = mount({ visit: visit({ gold: 3000 }), commanders: CMDS() });
  m.act('hall');
  m.act('chire', 0);
  m.act('chire', 1);
  assert.match(m.stage(), /Hiring Maren for 1,000 gold/);
  m.act('cundo', 0);
  m.act('chire', 1);
  assert.match(m.stage(), /Hiring Corvin for 1,500 gold/);
  assert.match(m.stage(), /data-act="chire"[^>]*data-slot="0"/);
  m.act('wundo');
  assert.match(m.stage(), /No commanders hired on this visit. 3,000 gold to spend/);
  assert.match(m.stage(), /data-act="wundo"[^>]*disabled/);
  // Escape in the hall goes back to the buildings, a second Escape leaves.
  m.act('chire', 0);
  const esc = { key: 'Escape', preventDefault() {}, stopPropagation() {} };
  m.doc.listeners.keydown[0](esc);
  assert.match(m.stage(), /bt-buildings/);
  m.doc.listeners.keydown[0](esc);
  assert.match(m.stage(), /Leave without buying/, 'a pending hire asks before leaving');
  m.act('modal-cancel');
  assert.equal(m.cancels, 1);
  assert.equal(m.commits.length, 0);
});

test('commit sends an empty id list without hires and ignores malformed commanders', () => {
  const got = [];
  const v = visit();
  const m = mount({
    visit: v,
    commanders: [null, { id: 1.5, name: 'Bad', cost: 10 }, { id: 3, name: 'Neg', cost: -1 }, CMDS()[0],
      Object.assign(CMDS()[1], { id: 7 })],
    onCommit: function () { got.push(Array.prototype.slice.call(arguments)); }
  });
  m.act('hall');
  const html = m.stage();
  assert.equal((html.match(/class="bt-cmd[ "]/g) || []).length, 1, 'only one valid unique commander');
  m.act('wcommit');
  assert.equal(got[0].length, 2);
  assert.deepEqual(got[0][0], v.plan);
  assert.deepEqual(got[0][1], []);
});
