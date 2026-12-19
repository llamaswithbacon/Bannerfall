'use strict';
// Run: node --test Bannerfall/tests/town-garrison.test.cjs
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

/** garrison and hero troops; plan.troops is their total. */
function setup(over) {
  over = over || {};
  const garrison = over.garrison || [6, 0, 0, 0, 0, 0];
  const hero = over.hero === undefined ? [4, 0, 0, 2, 0, 0] : over.hero;
  const plan = E.newState();
  plan.built[0] = true; plan.built[1] = true;
  if (over.built) over.built.forEach(i => { plan.built[i] = true; });
  plan.troops = add(garrison, hero || [0, 0, 0, 0, 0, 0]);
  const visit = { plan, gold: over.gold == null ? 3000 : over.gold, day: 2, builtToday: !!over.builtToday,
    stock: over.stock || [24, 16, 8, 6, 6, 1] };
  const g = { slots: 4, troops: garrison.slice(),
    visitor: hero ? { id: 11, name: over.name || 'Maren', portrait: 'assets/portraits/maren.webp', troops: hero.slice() } : null };
  return { visit, garrison: g };
}
function mount(opts) {
  const doc = Object.assign(el('#document'), { createElement: el, activeElement: null });
  const host = el('div'); host.ownerDocument = doc;
  const out = { commits: [], cancels: 0, doc, host };
  out.close = BT.open(host, Object.assign({
    mode: 'world', human: 0, units: [DAWN, DUSK],
    factions: [{ name: 'Dawnspire', hero: 'Elara', portrait: '' }, { name: 'Hollow Court', hero: 'Vael', portrait: '' }],
    onCommit: function () { out.commits.push(Array.prototype.slice.call(arguments)); }, onCancel: () => out.cancels++
  }, opts));
  out.root = () => host.children[0];
  out.stage = () => host.children[0] ? host.children[0].children[1].innerHTML : '';
  out.act = out.close._act;
  return out;
}
const userText = html => html.replace(/<[^>]*>/g, ' ').replace(/&[a-z#0-9]+;/g, ' ');

/* ---------- pure rules ---------- */

test('garrison helpers split totals without negatives and respect slots', () => {
  assert.equal(E.GARRISON_SLOTS, 4);
  assert.equal(E.troopTypes([1, 0, 3, 0, 0, 9]), 3);
  assert.deepEqual(E.heroTroops([5, 2, 0, 0, 0, 1], [3, 2, 0, 0, 0, 0]), [2, 0, 0, 0, 0, 1]);
  assert.equal(E.heroTroops([5, 2, 0, 0, 0, 1], [6, 0, 0, 0, 0, 0]), null, 'garrison above total');
  assert.equal(E.heroTroops([5, 2, 0, 0, 0], [0, 0, 0, 0, 0]), null);
  assert.equal(E.heroTroops([5, 2, 0, 0, 0, 1.5], [0, 0, 0, 0, 0, 0]), null);

  const total = [5, 2, 1, 1, 1, 0];
  assert.equal(E.garrisonValid(total, total.slice()), false, 'five types do not fit in four slots');
  assert.equal(E.garrisonValid(total, total.slice(), { slots: 5 }), true);
  assert.equal(E.garrisonValid(total, [5, 2, 1, 1, 0, 0]), false, 'without a visitor the garrison holds everything');
  assert.equal(E.garrisonValid(total, [5, 2, 1, 1, 0, 0], { visitor: true }), true);
  assert.equal(E.garrisonValid(total, total.slice(0, 4).concat([0, 0]), { visitor: true }), true);
  assert.equal(E.garrisonValid([1, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0], { visitor: true }), false, 'hero keeps one');
  assert.equal(E.garrisonValid([1, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0], { visitor: true, heroMin: 0 }), true);
  assert.equal(E.garrisonValid([0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0]), true, 'an empty remote town is fine');
  assert.equal(E.garrisonValid(total, [-1, 2, 1, 1, 1, 0], { visitor: true }), false);
  assert.equal(E.garrisonValid(total, total, { slots: 0 }), false);
  assert.equal(E.garrisonValid(null, total), false);
});

test('open validates options.garrison against the visit plan', () => {
  const ok = setup();
  mount(ok).close();
  const bad = [
    () => { const s = setup(); s.garrison.troops[0] += 1; return s; },                 // sum mismatch
    () => { const s = setup(); s.garrison.visitor.troops[3] = 0; return s; },          // visitor mismatch
    () => setup({ garrison: [1, 1, 1, 1, 1, 0], hero: null }),                         // five types
    () => { const s = setup(); s.garrison.slots = 0; return s; },
    () => { const s = setup(); s.garrison.troops = [1, 2, 3]; return s; },
    () => { const s = setup(); s.garrison.visitor = { name: 'X' }; return s; },
    () => { const s = setup(); s.garrison = 'yes'; return s; }
  ];
  bad.forEach((make, k) => assert.throws(() => mount(make()), /garrison/, 'case ' + k));
  // A visitor-less town with nobody inside and no gold opens (remote, zero total on arrival).
  const empty = setup({ garrison: [0, 0, 0, 0, 0, 0], hero: null, gold: 0 });
  const m = mount(empty);
  assert.match(m.stage(), /No commander in town/);
  m.act('wcommit');
  assert.deepEqual(m.commits[0][2], [0, 0, 0, 0, 0, 0]);
  assert.deepEqual(m.commits[0][0].troops, [0, 0, 0, 0, 0, 0]);
  // Inputs are snapshots and stay untouched.
  const s = setup();
  const frozen = JSON.stringify(s);
  const m2 = mount(s);
  m2.act('whire', 0, 3);
  m2.act('gmove', 0, 2);
  m2.act('wcommit');
  assert.equal(JSON.stringify(s), frozen);
});

/* ---------- remote recruiting (no visitor) ---------- */

test('without a visitor recruits join the garrison and commit sends three arguments', () => {
  const s = setup({ hero: null, garrison: [6, 0, 0, 0, 0, 0] });
  const m = mount(s);
  const html = m.stage();
  assert.ok(!/data-act="wdest"/.test(html), 'no destination choice without a hero');
  assert.ok(!/data-act="gmove"/.test(html), 'no exchange without a hero');
  m.act('whire', 0, 5);
  m.act('select', 1);
  m.act('whire', 1, 4);
  m.act('wcommit');
  const [plan, ids, gar] = m.commits[0];
  assert.equal(m.commits[0].length, 3);
  assert.deepEqual(ids, []);
  assert.deepEqual(plan.troops, [11, 4, 0, 0, 0, 0]);
  assert.deepEqual(gar, [11, 4, 0, 0, 0, 0], 'garrison holds the whole total');
  assert.equal(E.visitCost(s.visit, plan, CAT), 5 * CAT[0].price + 4 * CAT[1].price);
  assert.ok(E.garrisonValid(plan.troops, gar));
});

test('a full garrison refuses a fifth troop type', () => {
  const s = setup({ hero: null, garrison: [3, 2, 1, 1, 0, 0], built: [4], gold: 9000 });
  const m = mount(s);
  m.act('select', 4);
  let html = m.stage();
  assert.ok(/<button[^>]*data-act="whire"[^>]*data-n="1"[^>]*disabled/.test(html), 'cannot hire a fifth type');
  assert.match(html, /Garrison full/);
  assert.match(html, /All 4 garrison slots hold other troops/);
  m.act('whire', 4, 3);
  m.act('wmax', 4);
  m.act('whire', 0, 2); // existing types still fine
  m.act('wcommit');
  assert.deepEqual(m.commits[0][2], [5, 2, 1, 1, 0, 0]);
  assert.equal(E.troopTypes(m.commits[0][2]), 4);
});

/* ---------- visiting hero ---------- */

test('a visiting hero buys directly and can send recruits to the garrison instead', () => {
  const s = setup();
  const m = mount(s);
  let html = m.stage();
  assert.match(html, /Maren is at the gates/);
  assert.match(html, /data-act="wdest"[^>]*data-n="0"[^>]*aria-pressed="true"/);
  m.act('whire', 0, 3);                // to Maren
  m.act('wdest', 0, 1);
  m.act('select', 1);
  m.act('whire', 1, 2);                // to the garrison
  m.act('wcommit');
  const [plan, , gar] = m.commits[0];
  assert.deepEqual(plan.troops, add(add(s.garrison.troops, s.garrison.visitor.troops), [3, 2, 0, 0, 0, 0]));
  assert.deepEqual(gar, [6, 2, 0, 0, 0, 0]);
  assert.deepEqual(sub(plan.troops, gar), [7, 0, 0, 2, 0, 0], 'hero = combined - garrison');
});

test('trading one, some and all both ways never loses or invents creatures', () => {
  const s = setup({ garrison: [6, 0, 0, 0, 0, 0], hero: [4, 0, 0, 2, 0, 0] });
  const m = mount(s);
  const total = sum(s.visit.plan.troops);
  assert.match(m.stage(), /&larr;<\/span> To garrison/);
  assert.match(m.stage(), /To Maren <span aria-hidden="true">&rarr;/);
  m.act('gmove', 0, 1);                // one guard to the garrison
  m.act('select', 3);
  m.act('gmove', 3, 1);                // owned cavalier to the garrison
  m.act('select', 0);
  m.act('gmove', 0, -7);               // all guards to Maren
  let html = m.stage();
  assert.match(html, /Garrison exchange/);
  m.act('wcommit');
  let [plan, , gar] = m.commits[0];
  assert.deepEqual(plan.troops, s.visit.plan.troops, 'no purchases means the same total');
  assert.deepEqual(gar, [0, 0, 0, 1, 0, 0]);
  assert.deepEqual(sub(plan.troops, gar), [10, 0, 0, 1, 0, 0]);
  assert.equal(sum(plan.troops), total);
  assert.equal(E.visitCost(s.visit, plan, CAT), 0);

  // Moving everything out leaves exactly one creature with the hero.
  const m2 = mount(setup({ garrison: [0, 0, 0, 0, 0, 0], hero: [4, 0, 0, 2, 0, 0] }));
  m2.act('gmove', 0, 99);
  m2.act('gmove', 3, 99);
  m2.act('gmove', 3, 1);
  assert.match(m2.root().children[2].textContent, /must keep at least one creature/);
  m2.act('select', 3);
  assert.match(m2.stage(), /Maren keeps at least one creature/);
  assert.ok(/<button[^>]*data-fid="g2g-all"[^>]*disabled/.test(m2.stage()));
  m2.act('wcommit');
  assert.deepEqual(m2.commits[0][2], [4, 0, 0, 1, 0, 0]);
  assert.equal(sum(sub(m2.commits[0][0].troops, m2.commits[0][2])), 1);
  // Moving back more than the garrison has clamps instead of going negative.
  const m3 = mount(setup());
  m3.act('gmove', 0, -50);
  m3.act('gmove', 0, -1);
  m3.act('wcommit');
  assert.deepEqual(m3.commits[0][2], [0, 0, 0, 0, 0, 0]);
});

test('the split field sets an exact garrison count within the limits', () => {
  const s = setup({ garrison: [6, 0, 0, 0, 0, 0], hero: [4, 0, 0, 2, 0, 0] });
  const m = mount(s);
  const input = n => ({ id: 'bt-split', value: String(n), getAttribute: k => (k === 'data-slot' ? '0' : null) });
  m.root().listeners.change[0]({ target: input(3) });
  assert.match(m.stage(), /id="bt-split"[^>]*value="3"/);
  m.root().listeners.change[0]({ target: input(500) });  // capped by what Maren carries
  assert.match(m.stage(), /id="bt-split"[^>]*value="10"/);
  m.root().listeners.change[0]({ target: input(-4) });
  m.act('wcommit');
  assert.deepEqual(m.commits[0][2], [0, 0, 0, 0, 0, 0]);
});

test('moving a new type into a full garrison is refused', () => {
  const s = setup({ garrison: [1, 1, 1, 1, 0, 0], hero: [0, 0, 0, 0, 3, 0] });
  const m = mount(s);
  m.act('select', 4);
  assert.ok(/<button[^>]*data-act="gmove"[^>]*data-fid="g2g-1"[^>]*disabled/.test(m.stage()));
  m.act('gmove', 4, 2);
  m.act('select', 2);
  m.act('gmove', 2, -1);                // free a slot
  m.act('select', 4);
  m.act('gmove', 4, 2);
  m.act('wcommit');
  assert.deepEqual(m.commits[0][2], [1, 1, 0, 1, 2, 0]);
  assert.deepEqual(sub(m.commits[0][0].troops, m.commits[0][2]), [0, 0, 1, 0, 1, 0]);
});

test('undoing hires takes from the chosen side first and never empties the hero', () => {
  const s = setup({ garrison: [6, 0, 0, 0, 0, 0], hero: [0, 2, 0, 0, 0, 0] });
  const m = mount(s);
  m.act('whire', 0, 5);                 // Maren 5 guards
  m.act('wdest', 0, 1);
  m.act('whire', 0, 3);                 // garrison +3 guards, 8 hired
  m.act('whire', 0, -4);                // all four come back from the chosen side, the garrison
  m.act('wdest', 0, 0);
  m.act('whire', 0, -2);                // now Maren's side gives first
  m.act('wcommit');
  let [plan, , gar] = m.commits[0];
  assert.deepEqual(plan.troops, [8, 2, 0, 0, 0, 0]);
  assert.deepEqual(gar, [5, 0, 0, 0, 0, 0]);
  assert.deepEqual(sub(plan.troops, gar), [3, 2, 0, 0, 0, 0]);

  // Maren arrives with only rangers, buys guards, then parks every ranger.
  const m2 = mount(setup({ garrison: [0, 0, 0, 0, 0, 0], hero: [0, 2, 0, 0, 0, 0] }));
  m2.act('whire', 0, 2);
  m2.act('select', 1);
  m2.act('gmove', 1, 2);
  m2.act('select', 0);
  m2.act('wclear', 0);                  // cannot return the last creature Maren has
  assert.match(m2.stage(), /id="bt-qty"[^>]*min="1"[^>]*value="1"/);
  m2.act('wcommit');
  [plan, , gar] = m2.commits[0];
  assert.deepEqual(plan.troops, [1, 2, 0, 0, 0, 0]);
  assert.deepEqual(gar, [0, 2, 0, 0, 0, 0]);
  assert.ok(E.garrisonValid(plan.troops, gar, { visitor: true }));
  assert.equal(E.visitCost(setup({ garrison: [0, 0, 0, 0, 0, 0], hero: [0, 2, 0, 0, 0, 0] }).visit, plan, CAT), CAT[0].price);
});

test('undo build returns its recruits from either side, undo all restores the garrison', () => {
  const s = setup({ gold: 5000 });
  const m = mount(s);
  m.act('select', 2);
  m.act('wbuild', 2);
  m.act('whire', 2, 3);
  m.act('wdest', 0, 1);
  m.act('whire', 2, 2);
  m.act('wunbuild', 2);
  assert.match(m.stage(), /data-act="wbuild"/);
  m.act('gmove', 0, 2);
  m.act('wundo');
  assert.match(m.stage(), /data-act="wundo"[^>]*disabled/);
  m.act('wcommit');
  assert.deepEqual(m.commits[0][0], s.visit.plan);
  assert.deepEqual(m.commits[0][2], s.garrison.troops);
  // A pure exchange is a pending change, so cancel confirms first.
  const m2 = mount(setup());
  m2.act('gmove', 0, 1);
  m2.act('cancel');
  assert.match(m2.stage(), /Leave without buying/);
  m2.act('modal-cancel');
  assert.equal(m2.cancels, 1);
  assert.equal(m2.commits.length, 0);
});

test('over budget hires clamp to the gold shared with buildings and commanders', () => {
  const price = CAT[0].price;
  const s = setup({ hero:null, gold: price * 5 + 900 });
  const m = mount(Object.assign(s, { commanders: [{ id: 3, name: 'Corvin', cost: 900 }] }));
  m.act('chire', 0);
  m.act('whire', 0, 50);
  m.act('wdest', 0, 1);
  m.act('select', 1);
  m.act('whire', 1, 5);                 // nothing left
  assert.match(m.stage(), /Out of gold/);
  m.act('wcommit');
  const [plan, ids, gar] = m.commits[0];
  assert.deepEqual(ids, [3]);
  assert.equal(E.visitCost(s.visit, plan, CAT), price * 5);
  assert.deepEqual(plan.troops, add(s.visit.plan.troops, [5, 0, 0, 0, 0, 0]));
  assert.deepEqual(gar, plan.troops);
});

test('command hall still works with no hero present', () => {
  const s = setup({ hero: null });
  const m = mount(Object.assign(s, { commanders: [{ id: 5, name: 'Nerys', cost: 1000, portrait: 'p.webp' }] }));
  assert.match(m.stage(), /data-act="hall"/);
  m.act('hall');
  assert.match(m.stage(), /class="bt-hall"/);
  m.act('chire', 0);
  m.act('hall-back');
  assert.match(m.stage(), /bt-city-ground/);
  m.act('wcommit');
  assert.deepEqual(m.commits[0][1], [5]);
  assert.equal(m.commits[0].length, 3);
});

/* ---------- illustrated city markup ---------- */

test('the city replaces the card grid with six painted building plots', () => {
  const s = setup({ name: '<Maren>' });
  s.visit.plan.expanded[1] = true;
  const m = mount(s);
  m.act('select', 1);
  const html = m.stage();
  assert.ok(!/bt-buildings/.test(html), 'no card grid');
  assert.match(html, /class="bt-town bt-city"/);
  assert.equal((html.match(/<li class="bt-plot-li bt-plot-p\d">/g) || []).length, 6);
  assert.equal((html.match(/<button type="button" class="bt-plot[ "][^>]*data-act="select" data-slot="\d" data-fid="bld-\d"/g) || []).length, 6);
  // Built, expanded (with fallback), and empty build sites.
  assert.match(html, /class="bt-plot-img" src="assets\/buildings\/dawn-0\.webp" alt=""/);
  assert.match(html, /src="assets\/buildings\/dawn-1-up\.webp" data-fallback="assets\/buildings\/dawn-1\.webp"/);
  assert.match(html, /class="bt-plot is-site[^"]*"[^>]*data-slot="5"/);
  assert.match(html, /bt-plot-art bt-site/);
  assert.match(html, /bt-plate-name">Seraph Sanctum<\/span><span class="bt-plate-sub bt-plate-cost"><span class="bt-coin" aria-hidden="true"><\/span>800/);
  assert.match(html, /aria-label="Seraph Sanctum, Seraphs\. Empty build site\. Costs 800 gold\."/);
  assert.match(html, /bt-badge is-star/);
  assert.match(html, /bt-badge is-up/, 'an affordable expansion is flagged');
  assert.match(html, /class="bt-marker" aria-hidden="true">24</, 'gold marker for recruits waiting');
  assert.match(html, /bt-detail-bld-img/);
  // Garrison footer with four slots, hero army and escaped names.
  assert.match(html, /bt-muster-garrison has-visitor/);
  assert.equal((html.match(/data-fid="gchip-\d"/g) || []).length, 1);
  assert.equal((html.match(/bt-chip-empty/g) || []).length, 3);
  assert.match(html, /1 of 4 slots/);
  assert.ok(!html.includes('<Maren>'));
  assert.match(html, /&lt;Maren&gt; is at the gates/);
  const text = userText(html);
  assert.ok(!/[:;]/.test(text), 'no colons or semicolons in copy: ' + (text.match(/.{0,30}[:;].{0,30}/) || [])[0]);
  m.close();
});

test('city badges follow construction and expansion state, dusk uses its own art', () => {
  const s = setup({ gold: 5000 });
  const m = mount(s);
  m.act('wbuild', 3);
  let html = m.stage();
  assert.match(html, /bt-badge is-work">&#9874; New/);
  assert.match(html, /class="bt-plot is-built is-pending[^"]*"[^>]*data-slot="3"/);
  assert.ok(!/bt-badge is-up/.test(html), 'no expansion flag once the day is used');
  m.act('wunbuild', 3);
  m.act('wexpand', 0);
  html = m.stage();
  assert.match(html, /&#9874; Expanding/);
  assert.match(html, /src="assets\/buildings\/dawn-0-up\.webp"/);
  m.close();

  const d = setup({ hero: null, garrison: [2, 0, 0, 0, 0, 0] });
  const md = mount(Object.assign(d, { human: 1, units: [null, DUSK] }));
  html = md.stage();
  assert.match(html, /assets\/buildings\/dusk-0\.webp/);
  assert.match(html, /Lich Crypt/);
  assert.match(html, /assets\/world\/dusk\.webp/, 'town crest without a hero');
  assert.match(md.root().className, /bt-city-mode/);
  assert.match(md.root().children[0].style.backgroundImage, /dusk-court\.webp.*dusk\.webp/);
  md.close();
});

test('missing building art falls back once and is remembered across renders', () => {
  const s = setup();
  s.visit.plan.expanded[0] = true;
  const m = mount(s);
  const img = {
    tagName: 'IMG', attrs: { src: 'assets/buildings/dawn-0-up.webp', 'data-fallback': 'assets/buildings/dawn-0.webp' },
    getAttribute(k) { return this.attrs[k]; }, setAttribute(k, v) { this.attrs[k] = v; },
    removeAttribute(k) { delete this.attrs[k]; }, classList: { add() { img.missing = true; } }, parentNode: null
  };
  m.root().listeners.error[0]({ target: img });
  assert.equal(img.attrs.src, 'assets/buildings/dawn-0.webp');
  assert.equal(img.attrs['data-fallback'], undefined);
  m.act('select', 0);
  assert.ok(!/dawn-0-up\.webp/.test(m.stage()), 'later renders skip the missing art');
  assert.match(m.stage(), /class="bt-plot-img" src="assets\/buildings\/dawn-0\.webp" alt=""/);
  m.close();
});

test('legacy world visits keep the card grid and two argument commit', () => {
  const s = setup({ hero: null });
  delete s.garrison;
  const m = mount(s);
  const html = m.stage();
  assert.match(html, /bt-buildings/);
  assert.ok(!/bt-city/.test(html));
  m.act('whire', 0, 1);
  m.act('wcommit');
  assert.equal(m.commits[0].length, 2);
});
