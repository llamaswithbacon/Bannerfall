/*
 * Bannerfall - prebattle town mode.
 * Classic script, no dependencies. Exposes globalThis.BannerTown.
 *
 *   var close = BannerTown.open(host, {
 *     human: 0 | 1, mode: 'solo' | 'hotseat' | 'online',
 *     cultures: [0 | 1 | 3 | 4, 0 | 1 | 3 | 4], // optional, defaults to [0, 1]
 *     factions: [{name, hero, portrait}, {name, hero, portrait}],
 *     units: [[6 defs], [6 defs]],
 *     onStart: function (armies, plans) {},   // [[n x6], [n x6]]
 *     onCancel: function () {}
 *   });
 *   close();   // optional, idempotent, empties host
 *
 * World map visit (one hero, one town, one visit):
 *   BannerTown.open(host, {
 *     mode: 'world', human: 0 | 1 | 3 | 4, units, factions, // sparse arrays indexed by faction id
 *     visit: {plan, gold, day, builtToday, stock},   // plan from economy.newState() shape
 *     commanders: [{id, name, title, portrait, description, retinue, cost, unavailable}],  // optional
 *     onCommit: function (nextPlan, hiredIds) {},    // {built, expanded, troops}, [unique integer ids]
 *     onCancel: function () {}
 *   });
 *   Commander hires share the visit gold with buildings and recruits but never
 *   use the daily building action. visitCost still prices only the plan, and
 *   hiredIds is always a plain array (empty when nobody was hired).
 *   BannerTown.economy.visitCost(visit, nextPlan, makeCatalog(units[side]))
 *     -> integer gold spent, or null if anything is invalid. Pure, Node safe.
 *
 * Town garrison and illustrated city (optional, world mode only):
 *   garrison: {slots: 4, troops: [6 counts], visitor: null | {id, name, portrait, troops: [6 counts]}}
 *   visit.plan.troops is then the TOTAL of garrison + visitor (just the garrison when
 *   visitor is null), otherwise open() throws. The garrison holds at most `slots`
 *   distinct troop types. Recruits go to the visitor or the garrison (always the
 *   garrison without a visitor). A visitor can move troops both ways but always
 *   keeps at least one creature. Commit then calls
 *     onCommit(nextPlan, hiredIds, garrisonTroops)
 *   where nextPlan.troops stays the combined total and hero = total - garrison.
 *   Without options.garrison onCommit keeps its two argument form.
 *   economy.garrisonValid(total, garrison, {slots, visitor, heroMin}) and
 *   economy.heroTroops(total, garrison) are pure helpers for authority checks.
 *
 * Foreign troops (other playable traditions) in a conquered town:
 *   garrison.foreign: [6 or 18 counts] in the garrison, garrison.visitor.foreign: [6 or 18 counts]
 *   with the visitor. Both default to zeros. 6-count legacy arrays represent ranks 6..11; 18-count
 *   arrays represent all three foreign traditions (ranks 6..23 via BannerData.rankFaction(human, 6+i),
 *   slot i%6). They are never hired here, only moved.
 *   visit.plan.troops, nextPlan.troops, garrisonTroops and visitCost stay LOCAL only.
 *   When either foreign field is supplied, commit calls
 *     onCommit(nextPlan, hiredIds, garrisonTroops, foreignGarrison)
 *   returning foreignGarrison in the same length (6 or 18) as received,
 *   and visitor foreign = (garrison.foreign + visitor.foreign) - foreignGarrison.
 *   Limits: the garrison holds at most `slots` distinct types across all traditions,
 *   the visitor at most 6 distinct types and at least one creature across all.
 *   economy.validExchange(total, garrison, foreignTotal, foreignGarrison, {slots, visitor, heroMin})
 *   is the matching pure check (supporting both 6-count and 18-count foreign arrays).
 *   Art: assets/towns/<dawn|dusk|heart|mire>-court.webp, assets/buildings/<dawn|dusk|heart|mire>-<0..5>[-up].webp.
 *
 * BannerTown.economy holds the pure rules used by both the human UI and the AI.
 */
(function (root) {
  'use strict';

  /* ------------------------------------------------------------------ */
  /* Rules                                                               */
  /* ------------------------------------------------------------------ */

  var SLOTS = 6;
  var RULES = Object.freeze({
    gold: 5000,
    plots: 4,
    // Gold for one full preset stack (count creatures). Per-creature price = value / count.
    stackValue: Object.freeze([560, 680, 760, 800, 860, 1150]),
    buildCost: Object.freeze([200, 300, 450, 450, 550, 800]),
    expandCost: Object.freeze([200, 250, 300, 300, 350, 450]),
    baseCap: 1,       // x preset count
    expandedCap: 1.5  // x preset count after expansion
  });

  var ROLES = ['Infantry', 'Archers', 'Flyers', 'Cavalry', 'Mages', 'Elite flyers'];
  var RANGED = [false, true, false, false, true, false];
  var FLYING = [false, false, true, false, false, true];
  var ADVICE = [
    'Cheap and sturdy. Holds the line so your shooters can work.',
    'Strikes from afar every turn, but crumbles if reached.',
    'Flies over the field to hunt enemy shooters early.',
    'Fast, hard-hitting charge across open ground.',
    'Costly ranged power. Wants a strong line in front.',
    'The finest troops in the land. Few, mighty and very costly.'
  ];
  var PLAYABLE = [0, 1, 3, 4];
  var BUILDINGS = [
    ['Barracks', 'Archery Range', 'Griffin Aerie', 'Lancer Stables', 'Sage Tower', 'Seraph Sanctum'],
    ['Bone Barracks', 'Shadow Lodge', 'Gargoyle Spire', 'Reaver Kennels', 'Lich Crypt', 'Dragon Cave'],
    null,
    ['Heartwood Hall', 'Briar Range', 'Sunmoth Bower', 'Hart Paddock', 'Druid Circle', 'Elderwing Roost'],
    ['Blight Barracks', 'Fen Lodge', 'Bloodgnat Hive', 'Mire Stables', 'Plague Ward', 'Knell Belfry']
  ];
  var TOWN_ART = [
    'assets/towns/dawn.webp',
    'assets/towns/dusk.webp',
    null,
    'assets/towns/heart.webp',
    'assets/towns/mire.webp'
  ];
  var COURT_ART = [
    'assets/towns/dawn-court.webp',
    'assets/towns/dusk-court.webp',
    null,
    'assets/towns/heart-court.webp',
    'assets/towns/mire-court.webp'
  ];
  var TOWN_ICON = [
    'assets/world/dawn.webp',
    'assets/world/dusk.webp',
    null,
    'assets/world/heart.webp',
    'assets/world/mire.webp'
  ];
  var ART_KEY = ['dawn', 'dusk', null, 'heart', 'mire'];
  var DEFAULT_FACTIONS = [
    { name: 'Dawnspire', hero: 'Elara', portrait: 'assets/portraits/elara.webp' },
    { name: 'Hollow Court', hero: 'Vael', portrait: 'assets/portraits/vael.webp' },
    null,
    { name: 'Heartbough', hero: 'Aveline', portrait: 'assets/portraits/aveline.webp' },
    { name: 'The Plague Baron', hero: 'Morcant', portrait: 'assets/portraits/morcant.webp' }
  ];

  function isPlayable(id) { return id === 0 || id === 1 || id === 3 || id === 4; }
  function normalizeCulture(id, fallback) { return isPlayable(id) ? id : (isPlayable(fallback) ? fallback : 0); }
  function viewCulture(v) { return normalizeCulture(v.culture != null ? v.culture : v.side, 0); }
  function rankFaction(human, rank) {
    if (root.BannerData && typeof root.BannerData.rankFaction === 'function') {
      return root.BannerData.rankFaction(human, rank);
    }
    var idx = PLAYABLE.indexOf(human);
    if (idx < 0 || rank < 0 || rank >= PLAYABLE.length * SLOTS) return undefined;
    return PLAYABLE[idx ^ Math.floor(rank / SLOTS)];
  }
  function makeForeignCatalog(human, units, flen) {
    var cache = {}, out = [];
    for (var i = 0; i < flen; i++) {
      var fid = rankFaction(human, SLOTS + i);
      if (!cache[fid]) cache[fid] = makeCatalog(units && units[fid]);
      out.push(cache[fid][i % SLOTS]);
    }
    return out;
  }

  function toInt(v, d) {
    var n = Number(v);
    return isFinite(n) ? Math.floor(n) : d;
  }
  function clamp(n, lo, hi) { return n < lo ? lo : n > hi ? hi : n; }

  /** Per-side catalog: prices and caps derived from each unit's preset count. */
  function makeCatalog(defs) {
    var out = [];
    for (var i = 0; i < SLOTS; i++) {
      var d = (defs && defs[i]) || {};
      var count = Math.max(1, toInt(d.count, 1));
      var baseCap = Math.max(1, Math.ceil(count * RULES.baseCap));
      out.push({
        slot: i,
        key: String(d.key || ('unit' + i)),
        name: String(d.name || d.key || ('Unit ' + (i + 1))),
        def: d,
        count: count,
        price: Math.max(1, Math.round(RULES.stackValue[i] / count)),
        baseCap: baseCap,
        expandedCap: Math.max(baseCap + 1, Math.ceil(count * RULES.expandedCap)),
        build: RULES.buildCost[i],
        expand: RULES.expandCost[i]
      });
    }
    return out;
  }

  function newState() {
    return {
      built: [false, false, false, false, false, false],
      expanded: [false, false, false, false, false, false],
      troops: [0, 0, 0, 0, 0, 0]
    };
  }
  function cloneState(s) {
    return { built: s.built.slice(), expanded: s.expanded.slice(), troops: s.troops.slice() };
  }
  function spent(s, cat) {
    var g = 0;
    for (var i = 0; i < SLOTS; i++) {
      if (s.built[i]) g += cat[i].build;
      if (s.expanded[i]) g += cat[i].expand;
      g += s.troops[i] * cat[i].price;
    }
    return g;
  }
  function goldLeft(s, cat) { return RULES.gold - spent(s, cat); }
  function plotsUsed(s) {
    var n = 0;
    for (var i = 0; i < SLOTS; i++) if (s.built[i]) n++;
    return n;
  }
  function capOf(s, cat, i) { return s.expanded[i] ? cat[i].expandedCap : cat[i].baseCap; }
  function stacksOf(s) {
    var n = 0;
    for (var i = 0; i < SLOTS; i++) if (s.troops[i] > 0) n++;
    return n;
  }
  function isPristine(s) {
    for (var i = 0; i < SLOTS; i++) if (s.built[i] || s.expanded[i] || s.troops[i]) return false;
    return true;
  }

  function buildBlock(s, cat, i) {
    if (s.built[i]) return 'Already built.';
    if (plotsUsed(s) >= RULES.plots) return 'All ' + RULES.plots + ' building plots are taken. Demolish a building first.';
    if (goldLeft(s, cat) < cat[i].build) return 'Not enough gold.';
    return '';
  }
  function build(s, cat, i) {
    if (buildBlock(s, cat, i)) return false;
    s.built[i] = true;
    return true;
  }
  function demolish(s, cat, i) {
    if (!s.built[i]) return false;
    s.built[i] = false;
    s.expanded[i] = false;
    s.troops[i] = 0;
    return true;
  }
  function expandBlock(s, cat, i) {
    if (!s.built[i]) return 'Build it first.';
    if (s.expanded[i]) return 'Already expanded.';
    if (goldLeft(s, cat) < cat[i].expand) return 'Not enough gold.';
    return '';
  }
  function expand(s, cat, i) {
    if (expandBlock(s, cat, i)) return false;
    s.expanded[i] = true;
    return true;
  }
  function unexpand(s, cat, i) {
    if (!s.expanded[i]) return false;
    s.expanded[i] = false;
    s.troops[i] = Math.min(s.troops[i], cat[i].baseCap);
    return true;
  }
  function maxTroops(s, cat, i) {
    if (!s.built[i]) return 0;
    var afford = s.troops[i] + Math.floor(Math.max(0, goldLeft(s, cat)) / cat[i].price);
    return Math.min(capOf(s, cat, i), afford);
  }
  function setTroops(s, cat, i, n) {
    var v = clamp(toInt(n, s.troops[i]), 0, maxTroops(s, cat, i));
    s.troops[i] = v;
    return v;
  }
  /** True if any further purchase of troops is possible. */
  function canStillRecruit(s, cat) {
    for (var i = 0; i < SLOTS; i++) if (maxTroops(s, cat, i) > s.troops[i]) return true;
    return false;
  }

  /** Returns an array of error strings; empty means legal. */
  function validate(s, cat) {
    var errs = [];
    if (!s || !s.built || !s.expanded || !s.troops) return ['Malformed state.'];
    if (plotsUsed(s) > RULES.plots) errs.push('Too many buildings.');
    for (var i = 0; i < SLOTS; i++) {
      var t = s.troops[i];
      if (typeof t !== 'number' || t < 0 || Math.floor(t) !== t) errs.push('Bad troop count in slot ' + i + '.');
      if (s.expanded[i] && !s.built[i]) errs.push('Expansion without building in slot ' + i + '.');
      if (t > 0 && !s.built[i]) errs.push(cat[i].name + ' recruited without a building.');
      if (t > capOf(s, cat, i)) errs.push(cat[i].name + ' over cap.');
    }
    if (spent(s, cat) > RULES.gold) errs.push('Over budget.');
    if (stacksOf(s) < 1) errs.push('Recruit at least one stack of troops.');
    return errs;
  }

  /** Rough combat value used by the AI and shown to players as "Might". */
  function unitMight(c) {
    var d = c.def || {};
    var hp = Math.max(1, Number(d.hp) || 1);
    var dmg = Math.max(0.5, Number(d.damage) || 1);
    var armor = clamp(Number(d.armor) || 0, 0, 90);
    var speed = Math.max(0, Number(d.speed) || 0);
    var init = Math.max(0, Number(d.initiative) || 0);
    var v = Math.sqrt((hp / (1 - armor / 100)) * dmg);
    v *= 1 + speed / 12;
    v *= 1 + init / 40;
    if (RANGED[c.slot]) v *= 1.3;
    if (FLYING[c.slot]) v *= 1.08;
    return v;
  }
  function stackMight(cat, i, n) { return n * unitMight(cat[i]); }
  function armyMight(troops, cat) {
    var m = 0, n = troops && cat ? Math.min(troops.length, cat.length) : 0;
    for (var i = 0; i < n; i++) m += stackMight(cat, i, troops[i]);
    return Math.round(m);
  }
  var DIVERSITY = [0, 1, 1.1, 1.17, 1.21, 1.23, 1.24];
  function planScore(s, cat) {
    var stacks = stacksOf(s);
    if (!stacks) return 0;
    var m = armyMight(s.troops, cat) * DIVERSITY[stacks];
    var ranged = s.troops[1] > 0 || s.troops[4] > 0;
    var melee = s.troops[0] > 0 || s.troops[2] > 0 || s.troops[3] > 0 || s.troops[5] > 0;
    if (ranged && melee) m *= 1.06;
    return m;
  }

  function fillPlan(cat, buildMask, expandMask) {
    var s = newState();
    var i;
    for (i = 0; i < SLOTS; i++) if (buildMask & (1 << i)) build(s, cat, i);
    for (i = 0; i < SLOTS; i++) if (expandMask & (1 << i)) expand(s, cat, i);
    if (plotsUsed(s) !== bitCount(buildMask)) return null;
    for (i = 0; i < SLOTS; i++) if ((expandMask & (1 << i)) && !s.expanded[i]) return null;
    var order = [];
    for (i = 0; i < SLOTS; i++) if (s.built[i]) order.push(i);
    order.sort(function (a, b) {
      return unitMight(cat[b]) / cat[b].price - unitMight(cat[a]) / cat[a].price;
    });
    // Pass 1: base caps, best value first. Pass 2: expanded caps.
    order.forEach(function (k) { setTroops(s, cat, k, cat[k].baseCap); });
    order.forEach(function (k) { setTroops(s, cat, k, cat[k].expandedCap); });
    // Skip wasteful plans: empty buildings or expansions that went unused.
    for (i = 0; i < SLOTS; i++) {
      if (s.built[i] && s.troops[i] === 0) return null;
      if (s.expanded[i] && s.troops[i] <= cat[i].baseCap) return null;
    }
    return s;
  }
  function bitCount(m) { var n = 0; while (m) { n += m & 1; m >>= 1; } return n; }

  /**
   * Computer army: enumerate every legal building/expansion plan, fill it with
   * troops and keep the best (lightly jittered for variety). Same rules as the human.
   */
  function aiPlan(cat, rng) {
    rng = typeof rng === 'function' ? rng : Math.random;
    var best = null, bestScore = -1;
    for (var bm = 1; bm < (1 << SLOTS); bm++) {
      if (bitCount(bm) > RULES.plots) continue;
      var sub = bm;
      while (true) {
        var s = fillPlan(cat, bm, sub);
        if (s && stacksOf(s) > 0 && !validate(s, cat).length) {
          var sc = planScore(s, cat) * (1 + (rng() - 0.5) * 0.08);
          if (sc > bestScore) { bestScore = sc; best = s; }
        }
        if (sub === 0) break;
        sub = (sub - 1) & bm;
      }
    }
    if (!best) {
      // Degenerate safety net: cheapest single creature.
      best = newState();
      var cheapest = 0;
      for (var i = 1; i < SLOTS; i++) if (cat[i].build + cat[i].price < cat[cheapest].build + cat[cheapest].price) cheapest = i;
      build(best, cat, cheapest);
      setTroops(best, cat, cheapest, 1);
    }
    return best;
  }

  var economy = {
    RULES: RULES, ROLES: ROLES, BUILDINGS: BUILDINGS,
    makeCatalog: makeCatalog, newState: newState, cloneState: cloneState,
    spent: spent, goldLeft: goldLeft, plotsUsed: plotsUsed, capOf: capOf, stacksOf: stacksOf,
    buildBlock: buildBlock, build: build, demolish: demolish,
    expandBlock: expandBlock, expand: expand, unexpand: unexpand,
    maxTroops: maxTroops, setTroops: setTroops, canStillRecruit: canStillRecruit,
    validate: validate, unitMight: unitMight, armyMight: armyMight, aiPlan: aiPlan,
    visitCost: visitCost, weeklyGrowth: weeklyGrowth,
    GARRISON_SLOTS: 4, troopTypes: troopTypes, heroTroops: heroTroops, garrisonValid: garrisonValid,
    validExchange: validExchange, ARMY_TYPES: 6
  };

  /* ------------------------------------------------------------------ */
  /* World visit rules (overworld mode, isolated from the muster rules)  */
  /* ------------------------------------------------------------------ */

  var WORLD = Object.freeze({ growth: 1, expandedGrowth: 1.5, actionsPerDay: 1 });
  var VISIT_KEYS = ['builtToday', 'day', 'gold', 'plan', 'stock'];
  var PLAN_KEYS = ['built', 'expanded', 'troops'];
  var MAX_SAFE = 9007199254740991;

  function isCount(n) { return typeof n === 'number' && isFinite(n) && Math.floor(n) === n && n >= 0 && n <= MAX_SAFE; }
  function isBool(b) { return b === true || b === false; }
  function ownData(o, k) {
    var d = Object.getOwnPropertyDescriptor(o, k);
    return !!d && 'value' in d && d.enumerable;
  }
  /** Plain object with exactly these own data keys (no getters, symbols or extras). */
  function exactRecord(o, keys) {
    if (o === null || typeof o !== 'object' || Array.isArray(o)) return false;
    var proto = Object.getPrototypeOf(o);
    if (proto !== Object.prototype && proto !== null) return false;
    if (Object.getOwnPropertySymbols(o).length) return false;
    if (Object.getOwnPropertyNames(o).length !== keys.length) return false;
    for (var i = 0; i < keys.length; i++) if (!ownData(o, keys[i])) return false;
    return true;
  }
  /** Dense plain array of exactly six items passing test. */
  function exactSix(a, test) {
    if (!Array.isArray(a) || Object.getPrototypeOf(a) !== Array.prototype || a.length !== SLOTS) return false;
    if (Object.getOwnPropertySymbols(a).length || Object.getOwnPropertyNames(a).length !== SLOTS + 1) return false;
    for (var i = 0; i < SLOTS; i++) if (!ownData(a, String(i)) || !test(a[i])) return false;
    return true;
  }
  function isPlan(p) {
    if (!exactRecord(p, PLAN_KEYS)) return false;
    if (!exactSix(p.built, isBool) || !exactSix(p.expanded, isBool) || !exactSix(p.troops, isCount)) return false;
    for (var i = 0; i < SLOTS; i++) if (p.expanded[i] && !p.built[i]) return false;
    return true;
  }
  function isWorldCatalog(cat) {
    if (!Array.isArray(cat) || cat.length !== SLOTS) return false;
    for (var i = 0; i < SLOTS; i++) {
      var c = cat[i];
      if (!c || typeof c !== 'object') return false;
      if (!isCount(c.price) || c.price < 1 || !isCount(c.build) || !isCount(c.expand)) return false;
    }
    return true;
  }

  /** Creatures a built dwelling adds each week: preset count, or 1.5x rounded up when expanded. */
  function weeklyGrowth(cat, i, expanded) {
    var count = Math.max(1, toInt(cat && cat[i] && cat[i].count, 1));
    return Math.ceil(count * (expanded ? WORLD.expandedGrowth : WORLD.growth));
  }

  /* Unchecked helpers shared by visitCost and the world screen. */
  function worldActions(base, next) {
    var n = 0;
    for (var i = 0; i < SLOTS; i++) {
      if (next.built[i] && !base.built[i]) n++;
      if (next.expanded[i] && !base.expanded[i]) n++;
    }
    return n;
  }
  function worldCost(base, next, cat) {
    var g = 0;
    for (var i = 0; i < SLOTS; i++) {
      if (next.built[i] && !base.built[i]) g += cat[i].build;
      if (next.expanded[i] && !base.expanded[i]) g += cat[i].expand;
      g += (next.troops[i] - base.troops[i]) * cat[i].price;
    }
    return g;
  }

  /**
   * Pure validator for one overworld town visit. Returns the integer gold the
   * visit costs (0 allowed) or null if the visit, plan or catalog breaks any rule.
   * visit = {plan, gold, day, builtToday, stock}, nextPlan = {built, expanded, troops}.
   */
  function visitCost(visit, nextPlan, cat) {
    try {
      if (!exactRecord(visit, VISIT_KEYS)) return null;
      if (!isCount(visit.gold) || !isCount(visit.day) || visit.day < 1 || !isBool(visit.builtToday)) return null;
      if (!exactSix(visit.stock, isCount)) return null;
      var base = visit.plan, next = nextPlan;
      if (!isPlan(base) || !isPlan(next) || !isWorldCatalog(cat)) return null;
      for (var i = 0; i < SLOTS; i++) {
        if (base.built[i] && !next.built[i]) return null;          // no demolition
        if (base.expanded[i] && !next.expanded[i]) return null;    // no downgrade
        var hired = next.troops[i] - base.troops[i];
        if (hired < 0) return null;                                // no dismissal or refund
        if (hired > 0 && !next.built[i]) return null;              // needs the dwelling
        if (hired > visit.stock[i]) return null;                   // limited by this week's stock
      }
      var acts = worldActions(base, next);
      if (acts > (visit.builtToday ? 0 : WORLD.actionsPerDay)) return null;
      var cost = worldCost(base, next, cat);
      if (!isCount(cost) || cost > visit.gold) return null;
      return cost + 0;
    } catch (e) {
      return null;
    }
  }

  /* ------------------------------------------------------------------ */
  /* Town garrison (world mode). Plan troops are the combined total of    */
  /* the garrison and any visiting hero. Hero = total - garrison.         */
  /* ------------------------------------------------------------------ */

  var GARRISON_SLOTS = 4;
  var FOREIGN_SLOTS = SLOTS * 3;

  function isForeignLen(n) { return n === SLOTS || n === FOREIGN_SLOTS; }
  function isCounts(a, len) {
    if (!Array.isArray(a) || a.length !== len) return false;
    for (var i = 0; i < len; i++) if (!isCount(a[i])) return false;
    return true;
  }
  function isSix(a) { return isCounts(a, SLOTS); }
  function isForeignCounts(a) { return Array.isArray(a) && isForeignLen(a.length) && isCounts(a, a.length); }
  function sumN(a) { var n = 0; for (var i = 0; i < a.length; i++) n += a[i]; return n; }
  function sum6(a) { var n = 0; for (var i = 0; i < SLOTS; i++) n += a[i]; return n; }
  /** Number of distinct troop types (non-zero counts) in a troop count array. */
  function troopTypes(t) {
    var n = 0;
    for (var i = 0; i < t.length; i++) if (t[i] > 0) n++;
    return n;
  }
  /** Visiting hero counts = total - garrison, or null if malformed or any count would go negative. */
  function heroTroops(total, garrison) {
    if (!isSix(total) || !isSix(garrison)) return null;
    var out = [];
    for (var i = 0; i < SLOTS; i++) {
      if (garrison[i] > total[i]) return null;
      out.push(total[i] - garrison[i]);
    }
    return out;
  }
  /** Foreign hero counts = total - garrison for 6 (legacy) or 18 (3-tradition) matching arrays. */
  function diffForeign(total, garrison) {
    if (!isForeignCounts(total) || !isForeignCounts(garrison) || total.length !== garrison.length) return null;
    var out = [];
    for (var i = 0; i < total.length; i++) {
      if (garrison[i] > total[i]) return null;
      out.push(total[i] - garrison[i]);
    }
    return out;
  }
  /**
   * Pure check for a garrison split. total = plan troops, garrison = six counts.
   * opts = {slots = 4, visitor = false, heroMin = visitor ? 1 : 0}.
   * Without a visitor the garrison must hold the whole total.
   */
  function garrisonValid(total, garrison, opts) {
    try {
      opts = opts || {};
      var slots = opts.slots == null ? GARRISON_SLOTS : opts.slots;
      if (!isCount(slots) || slots < 1 || slots > SLOTS) return false;
      var hero = heroTroops(total, garrison);
      if (!hero || troopTypes(garrison) > slots) return false;
      var heroTotal = sum6(hero);
      if (!opts.visitor) return heroTotal === 0;
      var min = opts.heroMin == null ? 1 : opts.heroMin;
      return isCount(min) && heroTotal >= min;
    } catch (e) {
      return false;
    }
  }

  var ARMY_TYPES = 6;
  function zerosN(n) {
    var out = [];
    for (var i = 0; i < n; i++) out.push(0);
    return out;
  }
  function zeros6() { return zerosN(SLOTS); }

  /**
   * Pure check for a garrison exchange across local and foreign troop traditions.
   * total / garrison = six LOCAL counts (plan troops and the garrison share).
   * foreignTotal / foreignGarrison = six (legacy) or eighteen (three-tradition) foreign counts.
   * opts = {slots = 4, visitor = false, heroMin = visitor ? 1 : 0}.
   * Garrison: at most `slots` distinct types across all traditions. Without a visitor it holds
   * everything. Visitor: at most 6 distinct types and at least heroMin creatures across all.
   */
  function validExchange(total, garrison, foreignTotal, foreignGarrison, opts) {
    try {
      opts = opts || {};
      var slots = opts.slots == null ? GARRISON_SLOTS : opts.slots;
      if (!isCount(slots) || slots < 1 || slots > SLOTS) return false;
      var hero = heroTroops(total, garrison), fhero = diffForeign(foreignTotal, foreignGarrison);
      if (!hero || !fhero) return false;
      if (troopTypes(garrison) + troopTypes(foreignGarrison) > slots) return false;
      var heroTotal = sum6(hero) + sumN(fhero);
      if (!isCount(heroTotal)) return false;
      if (!opts.visitor) return heroTotal === 0;
      if (troopTypes(hero) + troopTypes(fhero) > ARMY_TYPES) return false;
      var min = opts.heroMin == null ? 1 : opts.heroMin;
      return isCount(min) && heroTotal >= min;
    } catch (e) {
      return false;
    }
  }

  /** Private snapshot of options.garrison checked against the visit plan. Throws when inconsistent. */
  function normalizeGarrison(g, plan) {
    if (g == null) return null;
    var bad = 'BannerTown.open got an invalid garrison';
    if (typeof g !== 'object') throw new Error(bad);
    var slots = g.slots == null ? GARRISON_SLOTS : g.slots;
    if (!isCount(slots) || slots < 1 || slots > SLOTS || !isSix(g.troops)) throw new Error(bad);
    var troops = g.troops.slice();
    if (g.foreign != null && !isForeignCounts(g.foreign)) throw new Error(bad + ' foreign troops');
    var vt = g.visitor;
    if (vt != null) {
      if (typeof vt !== 'object' || !isSix(vt.troops)) throw new Error(bad + ' visitor');
      if (vt.foreign != null && !isForeignCounts(vt.foreign)) throw new Error(bad + ' visitor foreign troops');
      if (g.foreign != null && vt.foreign != null && g.foreign.length !== vt.foreign.length) {
        throw new Error(bad + ' foreign troops');
      }
    }
    var hasForeign = g.foreign != null || (vt != null && vt.foreign != null);
    var flen = g.foreign != null ? g.foreign.length : (vt != null && vt.foreign != null ? vt.foreign.length : SLOTS);
    var foreign = g.foreign != null ? g.foreign.slice() : zerosN(flen);
    if (troopTypes(troops) + troopTypes(foreign) > slots) throw new Error(bad + ': more troop types than slots');
    var visitor = null;
    if (vt != null) {
      visitor = {
        id: vt.id,
        name: String(vt.name == null ? '' : vt.name) || 'Commander',
        portrait: typeof vt.portrait === 'string' ? vt.portrait : '',
        troops: vt.troops.slice(),
        foreign: vt.foreign != null ? vt.foreign.slice() : zerosN(flen)
      };
      if (troopTypes(visitor.troops) + troopTypes(visitor.foreign) > ARMY_TYPES) {
        throw new Error(bad + ': the visitor leads more than ' + ARMY_TYPES + ' troop types');
      }
    }
    for (var i = 0; i < SLOTS; i++) {
      if (troops[i] + (visitor ? visitor.troops[i] : 0) !== plan.troops[i]) {
        throw new Error(bad + ': garrison and visitor troops must add up to visit.plan.troops');
      }
    }
    var ftotal = foreign.map(function (n, k) { return n + (visitor ? visitor.foreign[k] : 0); });
    if (!isCounts(ftotal, flen)) throw new Error(bad + ' foreign troops');
    return { slots: slots, troops: troops, visitor: visitor, foreign: foreign, ftotal: ftotal, flen: flen, hasForeign: hasForeign };
  }

  /* ------------------------------------------------------------------ */
  /* View (pure HTML builders)                                           */
  /* ------------------------------------------------------------------ */

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmt(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function unitArt(c) { return 'assets/units/' + encodeURIComponent(c.key) + '.webp'; }
  function bigStep(c) { return Math.max(2, Math.round(c.count / 4)); }
  function traitText(t) {
    if (!t) return '';
    if (typeof t === 'string') return t;
    return String(t.name || t.label || '') + (t.text || t.description ? '. ' + (t.text || t.description) : '');
  }

  function btn(act, label, opts) {
    opts = opts || {};
    var attrs = ' type="button" data-act="' + act + '"';
    if (opts.slot != null) attrs += ' data-slot="' + opts.slot + '"';
    if (opts.n != null) attrs += ' data-n="' + opts.n + '"';
    attrs += ' data-fid="' + esc(opts.fid || act + (opts.slot != null ? '-' + opts.slot : '') + (opts.n != null ? '-' + opts.n : '')) + '"';
    if (opts.cls) attrs += ' class="' + opts.cls + '"';
    if (opts.aria) attrs += ' aria-label="' + esc(opts.aria) + '"';
    if (opts.title) attrs += ' title="' + esc(opts.title) + '"';
    if (opts.pressed != null) attrs += ' aria-pressed="' + !!opts.pressed + '"';
    if (opts.disabled) attrs += ' disabled';
    return '<button' + attrs + '>' + label + '</button>';
  }

  function coin(n) { return '<span class="bt-coin" aria-hidden="true"></span>' + fmt(n); }

  function renderHeader(v) {
    var s = v.state, cat = v.cat, f = v.faction, left = goldLeft(s, cat);
    var pips = '';
    for (var i = 0; i < RULES.plots; i++) pips += '<span class="bt-pip' + (i < plotsUsed(s) ? ' is-on' : '') + '"></span>';
    var spentPct = Math.round(100 * spent(s, cat) / RULES.gold);
    var eyebrow = v.mode === 'hotseat'
      ? 'Local battle &middot; Commander ' + (v.step + 1) + ' of 2'
      : (v.mode === 'online' ? 'Private match &middot; versus ' + esc(v.foe.name)
        : 'Skirmish &middot; versus ' + esc(v.foe.name) + ' (computer)');
    return '<header class="bt-top">' +
      '<div class="bt-crest"><img class="bt-portrait" src="' + esc(f.portrait) + '" alt=""></div>' +
      '<div class="bt-heading">' +
        '<p class="bt-eyebrow">' + eyebrow + '</p>' +
        '<h1 class="bt-title" id="bt-title">' + esc(f.name) + '</h1>' +
        '<p class="bt-sub">Commander ' + esc(f.hero) + ' prepares the muster</p>' +
      '</div>' +
      '<div class="bt-stats">' +
        '<div class="bt-stat bt-stat-gold"><span class="bt-stat-label">Treasury</span>' +
          '<strong class="bt-stat-value">' + coin(left) + '</strong>' +
          '<span class="bt-bar" aria-hidden="true"><span style="width:' + spentPct + '%"></span></span>' +
          '<span class="bt-sr">' + fmt(left) + ' of ' + fmt(RULES.gold) + ' gold left</span></div>' +
        '<div class="bt-stat bt-stat-plots"><span class="bt-stat-label">Building plots</span>' +
          '<strong class="bt-stat-value">' + plotsUsed(s) + '<small>/' + RULES.plots + '</small></strong>' +
          '<span class="bt-pips" aria-hidden="true">' + pips + '</span></div>' +
      '</div>' +
    '</header>';
  }

  function renderBuildings(v) {
    var s = v.state, cat = v.cat, cul = viewCulture(v), html = '';
    for (var i = 0; i < SLOTS; i++) {
      var c = cat[i], built = s.built[i];
      var status = built
        ? (s.expanded[i] ? 'Expanded' : 'Built')
        : (buildBlock(s, cat, i) && plotsUsed(s) >= RULES.plots ? 'No free plot' : 'Build ' + fmt(c.build) + 'g');
      var troops = built ? s.troops[i] + ' / ' + capOf(s, cat, i) : ROLES[i];
      var label = BUILDINGS[cul][i] + ', ' + c.name + '. ' + status + '. ' +
        (built ? s.troops[i] + ' of ' + capOf(s, cat, i) + ' recruited.' : '');
      html += '<li><button type="button" class="bt-bld' + (built ? ' is-built' : '') +
        (s.expanded[i] ? ' is-expanded' : '') + (v.selected === i ? ' is-selected' : '') +
        '" data-act="select" data-slot="' + i + '" data-fid="bld-' + i + '" aria-pressed="' + (v.selected === i) +
        '" aria-label="' + esc(label) + '">' +
        '<span class="bt-bld-art"><img src="' + esc(unitArt(c)) + '" alt=""></span>' +
        '<span class="bt-bld-text">' +
          '<span class="bt-bld-name">' + esc(BUILDINGS[cul][i]) + '</span>' +
          '<span class="bt-bld-unit">' + esc(c.name) + '</span>' +
          '<span class="bt-bld-foot"><span class="bt-bld-status">' + esc(status) + '</span>' +
          '<span class="bt-bld-troops">' + esc(troops) + '</span></span>' +
        '</span>' +
        (s.expanded[i] ? '<span class="bt-star" aria-hidden="true">&#9733;</span>' : '') +
      '</button></li>';
    }
    return '<section class="bt-town" aria-label="Town buildings">' +
      '<p class="bt-town-caption"><span>' + esc(v.faction.name) + '</span> Choose up to ' + RULES.plots +
      ' of six buildings. Each unlocks one troop type.</p>' +
      '<ul class="bt-buildings">' + html + '</ul></section>';
  }

  function stat(label, value) {
    return '<div class="bt-statcell"><dt>' + label + '</dt><dd>' + esc(value) + '</dd></div>';
  }

  function renderDetail(v) {
    var s = v.state, cat = v.cat, i = v.selected, c = cat[i], d = c.def || {};
    var built = s.built[i], left = goldLeft(s, cat), cap = capOf(s, cat, i);
    var bName = BUILDINGS[viewCulture(v)][i];
    var buildSec;
    if (!built) {
      var why = buildBlock(s, cat, i);
      buildSec = btn('build', 'Build ' + esc(bName) + ' <span class="bt-cost">' + coin(c.build) + '</span>',
        { slot: i, cls: 'bt-btn bt-btn-gold bt-wide', disabled: !!why }) +
        (why ? '<p class="bt-why">' + esc(why) + '</p>' : '<p class="bt-hint">Uses 1 of ' + RULES.plots + ' plots. Unlocks ' + c.baseCap + ' ' + esc(c.name) + '.</p>');
    } else {
      var ex = s.expanded[i]
        ? btn('unexpand', 'Undo expansion <span class="bt-cost">+' + coin(c.expand) + '</span>',
            { slot: i, cls: 'bt-btn bt-btn-ghost', title: 'Refund the expansion; troops above ' + c.baseCap + ' are dismissed' })
        : btn('expand', 'Expand <span class="bt-cap-note">cap ' + c.baseCap + '&rarr;' + c.expandedCap + '</span> <span class="bt-cost">' + coin(c.expand) + '</span>',
            { slot: i, cls: 'bt-btn', disabled: !!expandBlock(s, cat, i), title: expandBlock(s, cat, i) || 'Raise the recruit cap of this building' });
      buildSec = '<div class="bt-row">' + ex +
        btn('demolish', 'Demolish', { slot: i, cls: 'bt-btn bt-btn-ghost bt-btn-danger',
          aria: 'Demolish ' + bName + ', refunding the building, expansion and troops' }) + '</div>' +
        '<p class="bt-hint">Demolishing refunds everything spent here and frees the plot.</p>';
    }

    var step = bigStep(c), max = maxTroops(s, cat, i), n = s.troops[i];
    var pct = Math.round(100 * n / c.expandedCap), capPct = Math.round(100 * cap / c.expandedCap);
    var recruit = '<div class="bt-section bt-recruit' + (built ? '' : ' is-locked') + '">' +
      '<div class="bt-section-head"><h3>Recruit</h3><span>' + coin(c.price) + ' each</span></div>' +
      '<div class="bt-qty">' +
        btn('add', '&minus;' + step, { slot: i, n: -step, cls: 'bt-btn bt-step', aria: 'Dismiss ' + step, disabled: !built || n <= 0 }) +
        btn('add', '&minus;1', { slot: i, n: -1, cls: 'bt-btn bt-step', aria: 'Dismiss 1', disabled: !built || n <= 0 }) +
        '<label class="bt-qty-field"><span class="bt-sr">' + esc(c.name) + ' to recruit</span>' +
          '<input id="bt-qty" data-fid="qty" data-slot="' + i + '" type="number" inputmode="numeric" min="0" max="' + max +
          '" step="1" value="' + n + '"' + (built ? '' : ' disabled') + '></label>' +
        btn('add', '+1', { slot: i, n: 1, cls: 'bt-btn bt-step', aria: 'Recruit 1', disabled: !built || n >= max }) +
        btn('add', '+' + step, { slot: i, n: step, cls: 'bt-btn bt-step', aria: 'Recruit ' + step, disabled: !built || n >= max }) +
      '</div>' +
      '<div class="bt-fill" aria-hidden="true"><span class="bt-fill-cap" style="width:' + capPct + '%"></span>' +
        '<span class="bt-fill-n" style="width:' + pct + '%"></span></div>' +
      '<div class="bt-qty-meta"><span>Cap ' + cap + (s.expanded[i] ? ' (expanded)' : ' &middot; ' + c.expandedCap + ' if expanded') +
        '</span><span>Stack worth ' + fmt(n * c.price) + ' gold</span></div>' +
      '<div class="bt-row">' +
        btn('max', n < max || !built ? 'Recruit max (' + max + ')' : (max < cap ? 'Out of gold' : 'At cap'),
          { slot: i, cls: 'bt-btn bt-btn-gold', disabled: !built || n >= max }) +
        btn('clear', 'Dismiss all', { slot: i, cls: 'bt-btn bt-btn-ghost', disabled: !built || n === 0 }) +
      '</div>' +
      (built ? '' : '<p class="bt-why">Build the ' + esc(bName) + ' to recruit here.</p>') +
    '</div>';

    var trait = traitText(d.trait);
    return '<section class="bt-detail" aria-labelledby="bt-detail-title">' +
      '<div class="bt-detail-head"><p class="bt-eyebrow">' + ROLES[i] + '</p>' +
        '<h2 id="bt-detail-title">' + esc(bName) + '</h2>' +
        '<p class="bt-advice">' + ADVICE[i] + '</p></div>' +
      '<div class="bt-unit">' +
        '<div class="bt-unit-art"><img src="' + esc(unitArt(c)) + '" alt="' + esc(c.name) + '"></div>' +
        '<div class="bt-unit-info"><h3>' + esc(c.name) + '</h3>' +
          '<dl class="bt-statgrid">' + stat('HP', d.hp) + stat('Damage', d.damage) + stat('Armor', (d.armor || 0) + '%') +
            stat('Speed', d.speed) + stat('Initiative', d.initiative) + stat('Might', Math.round(unitMight(c))) + '</dl>' +
        '</div>' +
      '</div>' +
      (trait ? '<p class="bt-trait">' + esc(trait) + '</p>' : '') +
      (d.description ? '<p class="bt-desc">' + esc(d.description) + '</p>' : '') +
      '<div class="bt-section bt-buildsec">' + buildSec + '</div>' +
      recruit +
    '</section>';
  }

  function renderChips(troops, cat, selectable, selected) {
    var html = '';
    for (var i = 0; i < SLOTS; i++) {
      var c = cat[i], n = troops[i];
      var inner = '<span class="bt-chip-art"><img src="' + esc(unitArt(c)) + '" alt=""></span>' +
        '<span class="bt-chip-n">' + (n ? n : '&ndash;') + '</span>';
      var label = c.name + ', ' + (n ? n : 'none');
      html += '<li>' + (selectable
        ? '<button type="button" class="bt-chip' + (n ? ' has-troops' : '') + (selected === i ? ' is-selected' : '') +
          '" data-act="select" data-slot="' + i + '" data-fid="chip-' + i + '" aria-label="' + esc(label) + '">' + inner + '</button>'
        : '<span class="bt-chip' + (n ? ' has-troops' : '') + '" role="img" aria-label="' + esc(label) + '">' + inner + '</span>') +
        '</li>';
    }
    return '<ol class="bt-army">' + html + '</ol>';
  }

  function renderFooter(v) {
    var s = v.state, cat = v.cat;
    var errs = validate(s, cat);
    var marchLabel = v.mode === 'hotseat' && v.step === 0 ? 'Seal army' : 'March out';
    return '<footer class="bt-muster">' +
      '<div class="bt-ledger"><img src="assets/icons/log.webp" alt=""><div><h2>Muster</h2>' +
        '<p>' + stacksOf(s) + ' stack' + (stacksOf(s) === 1 ? '' : 's') + ' &middot; Might <strong>' + fmt(armyMight(s.troops, cat)) + '</strong></p></div></div>' +
      renderChips(s.troops, cat, true, v.selected) +
      '<div class="bt-actions">' +
        btn('cancel', 'Cancel', { cls: 'bt-btn bt-btn-ghost' }) +
        btn('reset', 'Reset', { cls: 'bt-btn bt-btn-ghost', disabled: isPristine(s) }) +
        btn('march', marchLabel + ' <span aria-hidden="true">&#9876;</span>', { cls: 'bt-btn bt-btn-gold bt-btn-march', disabled: errs.length > 0,
          title: errs.length ? errs[0] : '' }) +
      '</div>' +
    '</footer>';
  }

  function renderModal(v) {
    var m = v.modal;
    if (!m) return '';
    var body = '', actions = '', title = '', wide = '';
    if (m.type === 'cancel') {
      title = 'Abandon the muster?';
      body = '<p>' + (v.mode === 'hotseat' ? 'Both commanders’ preparations' : 'Your preparations') + ' will be lost and you return to battle setup.</p>';
      actions = btn('modal-no', 'Keep preparing', { cls: 'bt-btn' }) + btn('modal-cancel', 'Abandon', { cls: 'bt-btn bt-btn-danger' });
    } else if (m.type === 'reset') {
      title = 'Reset the town?';
      body = '<p>All buildings and troops are refunded. Your treasury returns to ' + fmt(RULES.gold) + ' gold.</p>';
      actions = btn('modal-no', 'Keep', { cls: 'bt-btn' }) + btn('modal-reset', 'Reset', { cls: 'bt-btn bt-btn-gold' });
    } else if (m.type === 'unspent') {
      title = 'Gold left in the vault';
      body = '<p>You still have ' + fmt(goldLeft(v.state, v.cat)) + ' gold and room to recruit. Unspent gold does not follow you into battle.</p>';
      actions = btn('modal-no', 'Keep recruiting', { cls: 'bt-btn' }) + btn('modal-march', 'March anyway', { cls: 'bt-btn bt-btn-gold' });
    } else if (m.type === 'pass') {
      var passCul = normalizeCulture(v.cultures ? v.cultures[1] : 1, 1);
      title = 'Hand over to ' + esc(v.factions[1].hero);
      body = '<div class="bt-pass bt-side-' + passCul + '"><img class="bt-portrait" src="' + esc(v.factions[1].portrait) + '" alt="">' +
        '<p>' + esc(v.factions[0].name) + '’s muster is sealed and hidden. Commander ' + esc(v.factions[1].hero) +
        ' of ' + esc(v.factions[1].name) + ', take the seat and prepare your army with the same treasury.</p></div>';
      actions = btn('modal-pass', 'Begin ' + esc(v.factions[1].name) + ' preparations', { cls: 'bt-btn bt-btn-gold' });
    } else if (m.type === 'report') {
      wide = ' bt-modal-wide';
      title = 'Scouts report';
      var foe = v.factions[v.aiSide];
      var myCul = viewCulture(v);
      var aiCul = normalizeCulture(v.aiCulture != null ? v.aiCulture : v.aiSide, 1);
      body = '<p>' + esc(foe.name) + ' marches under Commander ' + esc(foe.hero) + ', raised with the same ' + fmt(RULES.gold) +
        ' gold and ' + RULES.plots + ' plots.</p>' +
        '<div class="bt-report"><div class="bt-report-side bt-side-' + myCul + '"><h3>' + esc(v.faction.name) + ' &middot; Might ' + fmt(armyMight(v.state.troops, v.cat)) + '</h3>' +
          renderChips(v.state.troops, v.cat, false) + '</div>' +
        '<div class="bt-report-side bt-side-' + aiCul + '"><h3>' + esc(foe.name) + ' &middot; Might ' + fmt(armyMight(m.ai.troops, v.cats[v.aiSide])) + '</h3>' +
          renderChips(m.ai.troops, v.cats[v.aiSide], false) + '</div></div>';
      actions = btn('modal-battle', 'To battle! <span aria-hidden="true">&#9876;</span>', { cls: 'bt-btn bt-btn-gold bt-btn-march' });
    }
    return '<div class="bt-modal-layer"><div class="bt-modal' + wide + '" role="alertdialog" aria-modal="true" aria-labelledby="bt-modal-title">' +
      '<h2 id="bt-modal-title">' + title + '</h2>' + body + '<div class="bt-modal-actions">' + actions + '</div></div></div>';
  }

  /* ---- World visit view. v.world = {visit, base, next, cat, commanders, hired} ---- */

  /** Snapshot of options.commanders. Drops malformed entries and repeated ids. */
  function normalizeCommanders(list) {
    var out = [], seen = {};
    if (!Array.isArray(list)) return out;
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (!c || typeof c !== 'object') continue;
      var id = c.id;
      if (typeof id !== 'number' || !isFinite(id) || Math.floor(id) !== id || Math.abs(id) > MAX_SAFE) continue;
      if (!isCount(c.cost) || seen['k' + id]) continue;
      seen['k' + id] = true;
      out.push({
        id: id,
        name: String(c.name == null ? '' : c.name) || 'Commander',
        title: String(c.title == null ? '' : c.title),
        portrait: typeof c.portrait === 'string' ? c.portrait : '',
        description: String(c.description == null ? '' : c.description),
        retinue: String(c.retinue == null ? '' : c.retinue),
        cost: c.cost,
        unavailable: typeof c.unavailable === 'string' ? c.unavailable.trim() : ''
      });
    }
    return out;
  }
  function wHallCost(w) {
    var g = 0;
    for (var i = 0; i < w.commanders.length; i++) if (w.hired[i]) g += w.commanders[i].cost;
    return g;
  }
  function wHiredIds(w) {
    var ids = [];
    for (var i = 0; i < w.commanders.length; i++) if (w.hired[i]) ids.push(w.commanders[i].id);
    return ids;
  }
  function wHiredCount(w) { return wHiredIds(w).length; }
  function wCmdBlock(w, i) {
    var c = w.commanders[i];
    if (!c) return 'Unknown commander.';
    if (c.unavailable) return c.unavailable;
    if (w.hired[i]) return 'Already hired on this visit.';
    if (w.g && w.g.visitor) return 'Move the commander out of town first.';
    if (wHiredCount(w)) return 'Only one commander can arrive in town. Undo the pending hire to choose another.';
    var left = wLeft(w);
    return left < c.cost ? 'Not enough gold. Needs ' + fmt(c.cost - left) + ' more.' : '';
  }
  function listNames(names) {
    if (names.length < 2) return names.join('');
    return names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
  }

  function wLeft(w) { return w.visit.gold - worldCost(w.base, w.next, w.cat) - wHallCost(w); }
  function wHired(w, i) { return w.next.troops[i] - w.base.troops[i]; }
  function wActionUsed(w) { return w.visit.builtToday || worldActions(w.base, w.next) > 0; }
  function wPending(w) {
    var i;
    for (i = 0; i < SLOTS; i++) {
      if (w.next.built[i] !== w.base.built[i] || w.next.expanded[i] !== w.base.expanded[i] ||
        w.next.troops[i] !== w.base.troops[i]) return true;
      if (w.g && w.g.troops[i] !== w.g.base[i]) return true;
    }
    if (w.g) {
      for (i = 0; i < w.g.fgar.length; i++) if (w.g.fgar[i] !== w.g.fbase[i]) return true;
    }
    return wHiredCount(w) > 0;
  }
  function wHireMax(w, i) {
    if (!w.next.built[i]) return 0;
    if (w.g && gDestBlock(w, i)) return wHired(w, i);
    var afford = wHired(w, i) + Math.floor(Math.max(0, wLeft(w)) / w.cat[i].price);
    return Math.min(w.visit.stock[i], afford);
  }

  /* ---- Garrison helpers. w.g = {slots, base, troops, visitor, dest, heroStart,
   *      ftotal, fbase, fgar, fcat, hasForeign}. Foreign = opposite tradition, moved only. ---- */
  function gDest(w) { return w.g.visitor ? w.g.dest : 'garrison'; }
  function gHero(w, i) { return w.next.troops[i] - w.g.troops[i]; }
  function gHeroArmy(w) {
    var out = [];
    for (var i = 0; i < SLOTS; i++) out.push(gHero(w, i));
    return out;
  }
  function fHero(w, i) { return w.g.ftotal[i] - w.g.fgar[i]; }
  function fHeroArmy(w) {
    var out = [];
    for (var i = 0; i < w.g.ftotal.length; i++) out.push(fHero(w, i));
    return out;
  }
  function gHasForeign(w) { return sumN(w.g.ftotal) > 0; }
  function gHeroTotal(w) { return w.g.visitor ? sum6(gHeroArmy(w)) + sumN(fHeroArmy(w)) : 0; }
  function gHeroTypes(w) { return troopTypes(gHeroArmy(w)) + troopTypes(fHeroArmy(w)); }
  function gTypes(w) { return troopTypes(w.g.troops) + troopTypes(w.g.fgar); }
  function gHeroMin(w) { return w.g.visitor && w.g.heroStart > 0 ? 1 : 0; }
  function gFullText(w) { return 'All ' + w.g.slots + ' garrison slots hold other troops.'; }
  function gArmyFullText(w) { return w.g.visitor.name + ' already leads ' + ARMY_TYPES + ' troop types.'; }
  /** Why the garrison cannot take a new local troop type, or ''. */
  function gSlotBlock(w, i) {
    if (w.g.troops[i] > 0 || gTypes(w) < w.g.slots) return '';
    return gFullText(w);
  }
  function fSlotBlock(w, i) {
    if (w.g.fgar[i] > 0 || gTypes(w) < w.g.slots) return '';
    return gFullText(w);
  }
  /** Why the visitor cannot take a new local troop type, or ''. */
  function gHeroSlotBlock(w, i) {
    if (!w.g.visitor || gHero(w, i) > 0 || gHeroTypes(w) < ARMY_TYPES) return '';
    return gArmyFullText(w);
  }
  function fHeroSlotBlock(w, i) {
    if (!w.g.visitor || fHero(w, i) > 0 || gHeroTypes(w) < ARMY_TYPES) return '';
    return gArmyFullText(w);
  }
  /** Why new local recruits of slot i cannot join the chosen side, or ''. */
  function gDestBlock(w, i) { return gDest(w) === 'garrison' ? gSlotBlock(w, i) : gHeroSlotBlock(w, i); }
  /** Creatures of slot i that must stay with the hero so the army never empties. */
  function gKeep(w, i) {
    var h = gHero(w, i), tot = gHeroTotal(w);
    return w.g.visitor && tot > 0 && tot === h ? 1 : 0;
  }
  function fKeep(w, i) {
    var h = fHero(w, i), tot = gHeroTotal(w);
    return w.g.visitor && tot > 0 && tot === h ? 1 : 0;
  }
  function gToGarrisonMax(w, i) {
    if (!w.g.visitor || gSlotBlock(w, i)) return 0;
    return Math.max(0, gHero(w, i) - gKeep(w, i));
  }
  function gToHeroMax(w, i) { return w.g.visitor && !gHeroSlotBlock(w, i) ? w.g.troops[i] : 0; }
  function fToGarrisonMax(w, i) {
    if (!w.g.visitor || fSlotBlock(w, i)) return 0;
    return Math.max(0, fHero(w, i) - fKeep(w, i));
  }
  function fToHeroMax(w, i) { return w.g.visitor && !fHeroSlotBlock(w, i) ? w.g.fgar[i] : 0; }
  /** Moves up to n foreign creatures of slot i, positive to the garrison. Returns the count moved. */
  function fMove(w, i, n) {
    var m;
    if (n > 0) { m = Math.min(n, fToGarrisonMax(w, i)); w.g.fgar[i] += m; return m; }
    m = Math.min(-n, fToHeroMax(w, i));
    w.g.fgar[i] -= m;
    return m;
  }
  /** Hires in slot i that can be returned without negatives or emptying the hero army. */
  function gRemovable(w, i) {
    return Math.min(wHired(w, i), w.g.troops[i] + Math.max(0, gHero(w, i) - gKeep(w, i)));
  }
  /** Moves up to n of slot i, positive to the garrison, negative to the hero. Returns the count moved. */
  function gMove(w, i, n) {
    var m;
    if (n > 0) { m = Math.min(n, gToGarrisonMax(w, i)); w.g.troops[i] += m; return m; }
    m = Math.min(-n, gToHeroMax(w, i));
    w.g.troops[i] -= m;
    return m;
  }
  /** Sets this visit's hires in slot i, adding to the chosen side or returning from it first. */
  function wSetHire(w, i, n) {
    var cur = wHired(w, i);
    var lo = w.g ? cur - gRemovable(w, i) : 0;
    var v = clamp(toInt(n, cur), lo, Math.max(lo, wHireMax(w, i)));
    if (w.g) {
      var delta = v - cur;
      if (delta > 0 && gDest(w) === 'garrison') w.g.troops[i] += delta;
      else if (delta < 0) {
        var k = -delta, fromHero = Math.max(0, gHero(w, i) - gKeep(w, i));
        var fromGar = gDest(w) === 'garrison' ? Math.min(k, w.g.troops[i]) : Math.max(0, k - fromHero);
        w.g.troops[i] -= fromGar;
      }
    }
    w.next.troops[i] = w.base.troops[i] + v;
    return v;
  }
  function wActionBlock(w) {
    if (w.visit.builtToday) return 'This town already built today. Come back tomorrow.';
    if (worldActions(w.base, w.next)) return 'Only one building or expansion per day. Undo the other one first.';
    return '';
  }
  function wBuildBlock(w, i) {
    if (w.next.built[i]) return 'Already built.';
    return wActionBlock(w) || (wLeft(w) < w.cat[i].build ? 'Not enough gold.' : '');
  }
  function wExpandBlock(w, i) {
    if (!w.base.built[i]) return w.next.built[i] ? 'Only one building or expansion per day. Expand it another day.' : 'Build it first.';
    if (w.next.expanded[i]) return 'Already expanded.';
    return wActionBlock(w) || (wLeft(w) < w.cat[i].expand ? 'Not enough gold.' : '');
  }

  function renderWorldHeader(v) {
    var w = v.world, f = v.faction, left = wLeft(w), gold = w.visit.gold;
    var spentPct = gold ? Math.round(100 * (gold - left) / gold) : 0;
    var used = w.visit.builtToday, planned = !used && worldActions(w.base, w.next) > 0;
    var actionValue = used ? 'Used' : planned ? 'Planned' : 'Ready';
    var actionNote = used ? 'Already built here today' : planned ? 'Confirmed when you leave' : 'One build or expansion';
    var cul = viewCulture(v);
    var portrait = f.portrait, sub = esc(f.hero) + ' visits the town', vis = w.g && w.g.visitor;
    if (w.g) {
      portrait = vis ? vis.portrait : TOWN_ICON[cul];
      sub = vis ? esc(vis.name) + ' is at the gates' : 'No commander in town. Recruits join the garrison.';
    }
    return '<header class="bt-top">' +
      '<div class="bt-crest">' + (w.g && vis && !portrait ? '<span class="bt-crest-mono" aria-hidden="true">' + esc(vis.name.charAt(0)) + '</span>'
        : '<img class="bt-portrait" src="' + esc(portrait) + '" alt="">') + '</div>' +
      '<div class="bt-heading">' +
        '<p class="bt-eyebrow">World map &middot; Day ' + w.visit.day + '</p>' +
        '<h1 class="bt-title" id="bt-title">' + esc(f.name) + '</h1>' +
        '<p class="bt-sub">' + sub + '</p>' +
      '</div>' +
      '<div class="bt-stats">' +
        '<div class="bt-stat bt-stat-gold"><span class="bt-stat-label">Gold to spend</span>' +
          '<strong class="bt-stat-value">' + coin(left) + '</strong>' +
          '<span class="bt-bar" aria-hidden="true"><span style="width:' + spentPct + '%"></span></span>' +
          '<span class="bt-sr">' + fmt(left) + ' of ' + fmt(gold) + ' gold left</span></div>' +
        '<div class="bt-stat bt-stat-action' + (used ? ' is-used' : planned ? ' is-planned' : '') + '">' +
          '<span class="bt-stat-label">Building today</span>' +
          '<strong class="bt-stat-value">' + actionValue + '</strong>' +
          '<span class="bt-stat-note">' + actionNote + '</span></div>' +
        renderHallButton(v) +
      '</div>' +
    '</header>';
  }

  function renderHallButton(v) {
    var w = v.world, list = w.commanders;
    if (!list.length) return '';
    var n = wHiredCount(w), faces = '';
    for (var i = 0; i < list.length && i < 3; i++) {
      faces += '<span class="bt-hall-face"><span class="bt-hall-mono">' + esc(list[i].name.charAt(0)) + '</span>' +
        (list[i].portrait ? '<img src="' + esc(list[i].portrait) + '" alt="">' : '') + '</span>';
    }
    var value = v.hall ? 'Viewing hall' : 'Hire commanders';
    var note = n ? n + ' hire' + (n === 1 ? '' : 's') + ' pending' : list.length + ' in the hall';
    var label = 'Command hall. ' + (v.hall ? 'Open now. ' : 'Hire commanders. ') + note + '.';
    return '<button type="button" class="bt-hall-btn' + (n ? ' has-hires' : '') + (v.hall ? ' is-open' : '') +
      '" data-act="' + (v.hall ? 'hall-back' : 'hall') + '" data-fid="hall" aria-expanded="' + !!v.hall + '" aria-label="' + esc(label) + '">' +
      '<span class="bt-hall-faces" aria-hidden="true">' + faces + '</span>' +
      '<span class="bt-hall-text"><span class="bt-stat-label">Command hall</span>' +
        '<strong class="bt-hall-value">' + value + '</strong>' +
        '<span class="bt-stat-note">' + note + '</span></span>' +
      (n ? '<span class="bt-hall-badge" aria-hidden="true">' + n + '</span>' : '') +
    '</button>';
  }

  function renderHall(v) {
    var w = v.world, list = w.commanders, cards = '';
    for (var i = 0; i < list.length; i++) {
      var c = list[i], hired = !!w.hired[i], why = hired ? '' : wCmdBlock(w, i);
      var off = !!c.unavailable, status, action;
      if (hired) {
        status = '<p class="bt-cmd-status">Hired. Arrives in town when you return to the map.</p>';
        action = btn('cundo', 'Undo hire <span class="bt-cost">+' + coin(c.cost) + '</span>',
          { slot: i, fid: 'cmd-' + i, cls: 'bt-btn bt-btn-ghost bt-wide', aria: 'Undo hiring ' + c.name + ' and get ' + fmt(c.cost) + ' gold back' });
      } else {
        status = why ? '<p class="bt-why">' + esc(why) + '</p>' : '';
        action = btn('chire', (off ? 'Unavailable' : 'Hire ' + esc(c.name)) + ' <span class="bt-cost">' + coin(c.cost) + '</span>',
          { slot: i, fid: 'cmd-' + i, cls: 'bt-btn ' + (off ? '' : 'bt-btn-gold ') + 'bt-wide',
            aria: off ? c.name + ' is unavailable. ' + c.unavailable : 'Hire ' + c.name + ' for ' + fmt(c.cost) + ' gold', disabled: !!why });
      }
      cards += '<li class="bt-cmd' + (hired ? ' is-hired' : '') + (off ? ' is-unavailable' : '') + '" aria-labelledby="bt-cmd-name-' + i + '">' +
        '<div class="bt-cmd-art"><span class="bt-cmd-mono" aria-hidden="true">' + esc(c.name.charAt(0)) + '</span>' +
          (c.portrait ? '<img src="' + esc(c.portrait) + '" alt="Portrait of ' + esc(c.name) + '">' : '') +
          (hired ? '<span class="bt-cmd-ribbon">Hired</span>' : off ? '<span class="bt-cmd-ribbon is-off">Unavailable</span>' : '') +
        '</div>' +
        '<div class="bt-cmd-body">' +
          (c.title ? '<p class="bt-eyebrow">' + esc(c.title) + '</p>' : '') +
          '<h3 class="bt-cmd-name" id="bt-cmd-name-' + i + '">' + esc(c.name) + '</h3>' +
          '<dl class="bt-cmd-facts">' +
            (c.description ? '<div><dt>Perk</dt><dd>' + esc(c.description) + '</dd></div>' : '') +
            (c.retinue ? '<div><dt>Retinue</dt><dd>' + esc(c.retinue) + '</dd></div>' : '') +
          '</dl>' +
          '<div class="bt-cmd-foot">' + status + action + '</div>' +
        '</div>' +
      '</li>';
    }
    var names = [];
    for (var k = 0; k < list.length; k++) if (w.hired[k]) names.push(list[k].name);
    var summary = names.length
      ? 'Hiring ' + esc(listNames(names)) + ' for ' + fmt(wHallCost(w)) + ' gold. Confirmed when you return to the map.'
      : 'No commanders hired on this visit. ' + fmt(wLeft(w)) + ' gold to spend.';
    return '<section class="bt-hall" aria-labelledby="bt-hall-title">' +
      '<div class="bt-hall-head">' +
        '<div><p class="bt-eyebrow">Command hall</p>' +
          '<h2 id="bt-hall-title">Hire commanders</h2>' +
          '<p class="bt-advice">New commanders arrive in town with their own troops. Move them out before hiring another here. ' +
          'Hiring shares your gold but does not use today’s building work.</p></div>' +
        btn('hall-back', '<span aria-hidden="true">&larr;</span> Back to troop buildings', { fid: 'hall-back', cls: 'bt-btn bt-btn-ghost bt-hall-back' }) +
      '</div>' +
      '<p class="bt-hall-summary' + (names.length ? ' has-hires' : '') + '">' + summary + '</p>' +
      '<ul class="bt-cmds">' + cards + '</ul>' +
    '</section>';
  }

  function renderWorldBuildings(v) {
    var w = v.world, cat = w.cat, cul = viewCulture(v), html = '';
    for (var i = 0; i < SLOTS; i++) {
      var c = cat[i], built = w.next.built[i], isNew = built && !w.base.built[i];
      var newExp = w.next.expanded[i] && !w.base.expanded[i];
      var status = isNew ? 'New today' : newExp ? 'Expanding' : built ? (w.next.expanded[i] ? 'Expanded' : 'Built')
        : (wActionBlock(w) ? 'Not today' : 'Build ' + fmt(c.build) + 'g');
      var foot = built ? w.visit.stock[i] - wHired(w, i) + ' to hire' : ROLES[i];
      var label = BUILDINGS[cul][i] + ', ' + c.name + '. ' + status + '. ' +
        (built ? foot + '. ' + w.next.troops[i] + ' in your army.' : '');
      html += '<li><button type="button" class="bt-bld' + (built ? ' is-built' : '') +
        (w.next.expanded[i] ? ' is-expanded' : '') + (isNew || newExp ? ' is-pending' : '') + (v.selected === i ? ' is-selected' : '') +
        '" data-act="select" data-slot="' + i + '" data-fid="bld-' + i + '" aria-pressed="' + (v.selected === i) +
        '" aria-label="' + esc(label) + '">' +
        '<span class="bt-bld-art"><img src="' + esc(unitArt(c)) + '" alt=""></span>' +
        '<span class="bt-bld-text">' +
          '<span class="bt-bld-name">' + esc(BUILDINGS[cul][i]) + '</span>' +
          '<span class="bt-bld-unit">' + esc(c.name) + '</span>' +
          '<span class="bt-bld-foot"><span class="bt-bld-status">' + esc(status) + '</span>' +
          '<span class="bt-bld-troops">' + esc(foot) + '</span></span>' +
        '</span>' +
        (w.next.expanded[i] ? '<span class="bt-star" aria-hidden="true">&#9733;</span>' : '') +
      '</button></li>';
    }
    return '<section class="bt-town" aria-label="Town buildings">' +
      '<p class="bt-town-caption"><span>' + esc(v.faction.name) + '</span> Raise one building or expansion per day. ' +
      'Recruits join ' + esc(v.faction.hero) + '.</p>' +
      '<ul class="bt-buildings">' + html + '</ul></section>';
  }

  function renderWorldDetail(v) {
    var w = v.world, cat = w.cat, i = v.selected, c = cat[i], d = c.def || {};
    var bName = BUILDINGS[viewCulture(v)][i], built = w.next.built[i];
    var buildSec = worldBuildSection(v);

    var step = bigStep(c), max = wHireMax(w, i), n = wHired(w, i), stock = w.visit.stock[i];
    var pct = stock ? Math.round(100 * n / stock) : 0;
    var maxLabel = !built || n < max ? 'Hire all (' + max + ')' : (n >= stock ? 'None left to hire' : 'Out of gold');
    var recruit = '<div class="bt-section bt-recruit' + (built ? '' : ' is-locked') + '">' +
      '<div class="bt-section-head"><h3>Recruit</h3><span>' + coin(c.price) + ' each</span></div>' +
      '<div class="bt-qty">' +
        btn('whire', '&minus;' + step, { slot: i, n: -step, cls: 'bt-btn bt-step', aria: 'Hire ' + step + ' fewer', disabled: !built || n <= 0 }) +
        btn('whire', '&minus;1', { slot: i, n: -1, cls: 'bt-btn bt-step', aria: 'Hire 1 fewer', disabled: !built || n <= 0 }) +
        '<label class="bt-qty-field"><span class="bt-sr">' + esc(c.name) + ' to hire now</span>' +
          '<input id="bt-qty" data-fid="qty" data-slot="' + i + '" type="number" inputmode="numeric" min="0" max="' + max +
          '" step="1" value="' + n + '"' + (built ? '' : ' disabled') + '></label>' +
        btn('whire', '+1', { slot: i, n: 1, cls: 'bt-btn bt-step', aria: 'Hire 1 more', disabled: !built || n >= max }) +
        btn('whire', '+' + step, { slot: i, n: step, cls: 'bt-btn bt-step', aria: 'Hire ' + step + ' more', disabled: !built || n >= max }) +
      '</div>' +
      '<div class="bt-fill" aria-hidden="true"><span class="bt-fill-cap" style="width:100%"></span>' +
        '<span class="bt-fill-n" style="width:' + pct + '%"></span></div>' +
      '<div class="bt-qty-meta"><span>' + (stock - n) + ' of ' + stock + ' left to hire</span>' +
        '<span>Cost ' + fmt(n * c.price) + ' gold</span></div>' +
      '<div class="bt-qty-meta"><span>In your army ' + w.next.troops[i] + '</span>' +
        '<span>Grows ' + weeklyGrowth(cat, i, w.next.expanded[i]) + ' a week</span></div>' +
      '<div class="bt-row">' +
        btn('wmax', maxLabel, { slot: i, cls: 'bt-btn bt-btn-gold', disabled: !built || n >= max }) +
        btn('wclear', 'Undo hires', { slot: i, cls: 'bt-btn bt-btn-ghost', disabled: !built || n === 0 }) +
      '</div>' +
      (built ? (stock ? '' : '<p class="bt-hint">No recruits are waiting here right now.</p>')
        : '<p class="bt-why">Build the ' + esc(bName) + ' to hire here.</p>') +
    '</div>';

    var trait = traitText(d.trait);
    return '<section class="bt-detail" aria-labelledby="bt-detail-title">' +
      '<div class="bt-detail-head"><p class="bt-eyebrow">' + ROLES[i] + '</p>' +
        '<h2 id="bt-detail-title">' + esc(bName) + '</h2>' +
        '<p class="bt-advice">' + ADVICE[i] + '</p></div>' +
      unitBlock(c, d) +
      (trait ? '<p class="bt-trait">' + esc(trait) + '</p>' : '') +
      (d.description ? '<p class="bt-desc">' + esc(d.description) + '</p>' : '') +
      '<div class="bt-section bt-buildsec">' + buildSec + '</div>' +
      recruit +
    '</section>';
  }

  function unitBlock(c, d) {
    return '<div class="bt-unit">' +
      '<div class="bt-unit-art"><img src="' + esc(unitArt(c)) + '" alt="' + esc(c.name) + '"></div>' +
      '<div class="bt-unit-info"><h3>' + esc(c.name) + '</h3>' +
        '<dl class="bt-statgrid">' + stat('HP', d.hp) + stat('Damage', d.damage) + stat('Armor', (d.armor || 0) + '%') +
          stat('Speed', d.speed) + stat('Initiative', d.initiative) + stat('Might', Math.round(unitMight(c))) + '</dl>' +
      '</div>' +
    '</div>';
  }

  /* ---- Illustrated city (world mode with options.garrison) ---- */

  /** Building art with a fallback chain (upgraded art falls back to the base art). '' when all are missing. */
  function buildingImg(v, i, up, cls) {
    var base = 'assets/buildings/' + ART_KEY[viewCulture(v)] + '-' + i;
    var list = up ? [base + '-up.webp', base + '.webp'] : [base + '.webp'];
    var miss = v.missing || {};
    for (var k = 0; k < list.length; k++) {
      if (miss[list[k]]) continue;
      var rest = list.slice(k + 1).join('|');
      return '<img class="' + cls + '" src="' + esc(list[k]) + '"' + (rest ? ' data-fallback="' + esc(rest) + '"' : '') +
        ' alt="" draggable="false">';
    }
    return '';
  }

  function renderCity(v) {
    var w = v.world, cat = w.cat, g = w.g, vis = g.visitor, cul = viewCulture(v), html = '';
    for (var i = 0; i < SLOTS; i++) {
      var c = cat[i], name = BUILDINGS[cul][i];
      var built = w.next.built[i], isNew = built && !w.base.built[i];
      var exp = w.next.expanded[i], newExp = exp && !w.base.expanded[i];
      var avail = built ? w.visit.stock[i] - wHired(w, i) : 0;
      var canUp = built && !exp && !wExpandBlock(w, i);
      var why = built ? '' : wBuildBlock(w, i);
      var badge = '', status, art, sub, img;
      if (isNew) { badge = '<span class="bt-badge is-work">&#9874; New</span>'; status = 'Built today'; }
      else if (newExp) { badge = '<span class="bt-badge is-work">&#9874; Expanding</span>'; status = 'Expanding today'; }
      else if (exp) { badge = '<span class="bt-badge is-star">&#9733;</span>'; status = 'Expanded'; }
      else if (canUp) { badge = '<span class="bt-badge is-up">&#9650;</span>'; status = 'Built. Expansion available for ' + fmt(c.expand) + ' gold'; }
      else status = built ? 'Built' : 'Empty build site. Costs ' + fmt(c.build) + ' gold' + (why ? '. ' + why.replace(/\.$/, '') : '');
      if (built) {
        img = buildingImg(v, i, exp, 'bt-plot-img');
        art = '<span class="bt-plot-art' + (img ? '' : ' is-noart') + '">' + img + '</span>';
        sub = '<span class="bt-plate-sub">' + esc(c.name) + '</span>';
      } else {
        art = '<span class="bt-plot-art bt-site"><span class="bt-site-pad"></span>' +
          buildingImg(v, i, false, 'bt-plot-img bt-ghost') +
          '<span class="bt-site-plus">' + (why ? '&#8987;' : '+') + '</span></span>';
        sub = '<span class="bt-plate-sub bt-plate-cost">' + coin(c.build) + '</span>';
      }
      var counts = built || w.next.troops[i]
        ? ' ' + avail + ' to hire. Garrison ' + g.troops[i] + (vis ? ', ' + vis.name + ' ' + gHero(w, i) : '') + '.' : '';
      var label = name + ', ' + c.name + '. ' + status + '.' + counts;
      html += '<li class="bt-plot-li bt-plot-p' + i + '"><button type="button" class="bt-plot' +
        (built ? ' is-built' : ' is-site') + (exp ? ' is-up' : '') + (isNew || newExp ? ' is-pending' : '') +
        (!built && why ? ' is-blocked' : '') + (v.selected === i ? ' is-selected' : '') +
        '" data-act="select" data-slot="' + i + '" data-fid="bld-' + i + '" aria-pressed="' + (v.selected === i) +
        '" aria-label="' + esc(label) + '">' + art +
        (badge ? '<span class="bt-plot-badge" aria-hidden="true">' + badge + '</span>' : '') +
        (avail > 0 ? '<span class="bt-marker" aria-hidden="true">' + avail + '</span>' : '') +
        '<span class="bt-plate" aria-hidden="true"><span class="bt-plate-name">' + esc(name) + '</span>' + sub + '</span>' +
      '</button></li>';
    }
    return '<section class="bt-town bt-city" aria-label="Town buildings">' +
      '<ul class="bt-city-ground">' + html + '</ul></section>';
  }

  function face(name, portrait, cls) {
    return '<span class="' + cls + '"><span class="bt-face-mono" aria-hidden="true">' + esc(String(name).charAt(0)) + '</span>' +
      (portrait ? '<img src="' + esc(portrait) + '" alt="">' : '') + '</span>';
  }

  function renderGarrisonDetail(v) {
    var w = v.world, g = w.g, vis = g.visitor, cat = w.cat, i = v.selected, c = cat[i], d = c.def || {};
    var cul = viewCulture(v);
    var bName = BUILDINGS[cul][i], built = w.next.built[i];
    var dest = gDest(w), step = bigStep(c), max = wHireMax(w, i), n = wHired(w, i), stock = w.visit.stock[i];
    var lo = n - gRemovable(w, i), pct = stock ? Math.round(100 * n / stock) : 0;
    var block = gDestBlock(w, i);
    var maxLabel = !built || n < max ? 'Hire all (' + max + ')'
      : (n >= stock ? 'None left to hire' : block ? (dest === 'garrison' ? 'Garrison full' : 'Army full') : 'Out of gold');
    var blockTip = dest === 'garrison' ? (vis ? ' Recruit into ' + esc(vis.name) + '’s army instead.' : '')
      : ' Recruit into the garrison instead.';
    var destRow = vis
      ? '<div class="bt-dest" role="group" aria-label="Recruits join">' +
          btn('wdest', face(vis.name, vis.portrait, 'bt-dest-face') + '<span>' + esc(vis.name) + '</span>',
            { n: 0, fid: 'dest-hero', cls: 'bt-btn bt-dest-btn' + (dest === 'hero' ? ' is-on' : ''), pressed: dest === 'hero',
              aria: 'Recruits join ' + vis.name }) +
          btn('wdest', '<img class="bt-dest-face" src="' + esc(TOWN_ICON[cul]) + '" alt=""><span>Garrison</span>',
            { n: 1, fid: 'dest-garrison', cls: 'bt-btn bt-dest-btn' + (dest === 'garrison' ? ' is-on' : ''), pressed: dest === 'garrison',
              aria: 'Recruits join the garrison' }) +
        '</div>'
      : '<p class="bt-hint">No commander is in town. Recruits wait in the garrison.</p>';
    var recruit = '<div class="bt-section bt-recruit' + (built ? '' : ' is-locked') + '">' +
      '<div class="bt-section-head"><h3>Recruit</h3><span>' + coin(c.price) + ' each</span></div>' +
      destRow +
      '<div class="bt-qty">' +
        btn('whire', '&minus;' + step, { slot: i, n: -step, cls: 'bt-btn bt-step', aria: 'Hire ' + step + ' fewer', disabled: !built || n <= lo }) +
        btn('whire', '&minus;1', { slot: i, n: -1, cls: 'bt-btn bt-step', aria: 'Hire 1 fewer', disabled: !built || n <= lo }) +
        '<label class="bt-qty-field"><span class="bt-sr">' + esc(c.name) + ' to hire now</span>' +
          '<input id="bt-qty" data-fid="qty" data-slot="' + i + '" type="number" inputmode="numeric" min="' + lo + '" max="' + max +
          '" step="1" value="' + n + '"' + (built ? '' : ' disabled') + '></label>' +
        btn('whire', '+1', { slot: i, n: 1, cls: 'bt-btn bt-step', aria: 'Hire 1 more', disabled: !built || n >= max }) +
        btn('whire', '+' + step, { slot: i, n: step, cls: 'bt-btn bt-step', aria: 'Hire ' + step + ' more', disabled: !built || n >= max }) +
      '</div>' +
      '<div class="bt-fill" aria-hidden="true"><span class="bt-fill-cap" style="width:100%"></span>' +
        '<span class="bt-fill-n" style="width:' + pct + '%"></span></div>' +
      '<div class="bt-qty-meta"><span>' + (stock - n) + ' of ' + stock + ' left to hire</span>' +
        '<span>Cost ' + fmt(n * c.price) + ' gold</span></div>' +
      '<div class="bt-qty-meta"><span>' + (vis ? 'With ' + esc(vis.name) + ' ' + gHero(w, i) + ' &middot; ' : '') +
        'Garrison ' + g.troops[i] + '</span>' +
        '<span>Grows ' + weeklyGrowth(cat, i, w.next.expanded[i]) + ' a week</span></div>' +
      '<div class="bt-row">' +
        btn('wmax', maxLabel, { slot: i, cls: 'bt-btn bt-btn-gold', disabled: !built || n >= max }) +
        btn('wclear', 'Undo hires', { slot: i, cls: 'bt-btn bt-btn-ghost', disabled: !built || n <= lo }) +
      '</div>' +
      (block && built && n >= max && n < stock ? '<p class="bt-why">' + esc(block) + blockTip + '</p>' : '') +
      (built ? (stock ? '' : '<p class="bt-hint">No recruits are waiting here right now.</p>')
        : '<p class="bt-why">Build the ' + esc(bName) + ' to hire here.</p>') +
    '</div>';

    var trait = traitText(d.trait);
    var thumb = buildingImg(v, i, w.next.expanded[i], 'bt-detail-bld-img');
    return '<section class="bt-detail" aria-labelledby="bt-detail-title">' +
      '<div class="bt-detail-head bt-detail-city' + (built ? '' : ' is-site') + '">' +
        (thumb ? '<span class="bt-detail-bld" aria-hidden="true">' + thumb + '</span>' : '') +
        '<div><p class="bt-eyebrow">' + ROLES[i] + (built ? '' : ' &middot; Build site') + '</p>' +
        '<h2 id="bt-detail-title">' + esc(bName) + '</h2>' +
        (vis ? btn('swap-view', '&#8644; Move troops', { cls: 'bt-swap-link', fid: 'swap-view' })
          : '<p class="bt-advice">' + ADVICE[i] + '</p>') + '</div></div>' +
      '<div class="bt-section bt-buildsec">' + worldBuildSection(v) + '</div>' +
      recruit +
      (vis ? renderExchange(v) : '') +
      (vis && gHasForeign(w) ? renderForeignExchange(v) : '') +
      unitBlock(c, d) +
      (trait ? '<p class="bt-trait">' + esc(trait) + '</p>' : '') +
      (d.description ? '<p class="bt-desc">' + esc(d.description) + '</p>' : '') +
    '</section>';
  }

  function renderExchange(v) {
    var w = v.world, g = w.g, vis = g.visitor, i = v.selected, c = w.cat[i], cul = viewCulture(v);
    var h = gHero(w, i), gn = g.troops[i], toG = gToGarrisonMax(w, i), toH = gToHeroMax(w, i);
    function half(m) { return Math.max(1, Math.ceil(m / 2)); }
    var note = '';
    if (!h && !gn) note = 'Neither ' + esc(vis.name) + ' nor the garrison has ' + esc(c.name) + ' yet.';
    else if (h && !toG) note = esc(gSlotBlock(w, i) || vis.name + ' keeps at least one creature.');
    else if (gn && !toH) note = esc(gHeroSlotBlock(w, i));
    function moves(sign, m, who) {
      var p = sign > 0 ? 'g2g-' : 'g2h-', to = sign > 0 ? 'the garrison' : vis.name;
      return btn('gmove', '1', { slot: i, n: sign, fid: p + '1', cls: 'bt-btn bt-step', disabled: !m, aria: 'Move 1 ' + c.name + ' to ' + to }) +
        btn('gmove', 'Half', { slot: i, n: sign * half(m), fid: p + 'half', cls: 'bt-btn bt-step', disabled: m < 2,
          aria: 'Move ' + half(m) + ' ' + c.name + ' to ' + to }) +
        btn('gmove', 'All', { slot: i, n: sign * Math.max(1, m), fid: p + 'all', cls: 'bt-btn bt-step', disabled: !m,
          aria: 'Move ' + m + ' ' + c.name + ' to ' + to });
    }
    return '<div class="bt-section bt-swap">' +
      '<div class="bt-section-head"><h3>Garrison exchange</h3><span>' + esc(c.name) + '</span></div>' +
      '<div class="bt-swap-sides">' +
        '<div class="bt-swap-side is-garrison"><span class="bt-swap-face"><img src="' + esc(TOWN_ICON[cul]) + '" alt=""></span>' +
          '<span class="bt-swap-label">Garrison</span><strong>' + gn + '</strong></div>' +
        '<span class="bt-swap-arrows" aria-hidden="true">&#8644;</span>' +
        '<div class="bt-swap-side">' + face(vis.name, vis.portrait, 'bt-swap-face') +
          '<span class="bt-swap-label">' + esc(vis.name) + '</span><strong>' + h + '</strong></div>' +
      '</div>' +
      '<div class="bt-swap-row"><span class="bt-swap-dir"><span aria-hidden="true">&larr;</span> To garrison</span>' + moves(1, toG) + '</div>' +
      '<div class="bt-swap-row"><span class="bt-swap-dir">To ' + esc(vis.name) + ' <span aria-hidden="true">&rarr;</span></span>' + moves(-1, toH) + '</div>' +
      '<label class="bt-split"><span>Garrison keeps</span>' +
        '<input id="bt-split" data-fid="split" data-slot="' + i + '" type="number" inputmode="numeric" min="' + (gn - toH) +
        '" max="' + (gn + toG) + '" step="1" value="' + gn + '"' + (toG || toH ? '' : ' disabled') + '></label>' +
      (note ? '<p class="bt-hint">' + note + '</p>' : '') +
    '</div>';
  }

  /** Compact exchange for foreign traditions. They are never recruited here, only moved. */
  function renderForeignExchange(v) {
    var w = v.world, g = w.g, vis = g.visitor, fcat = g.fcat, cul = viewCulture(v), rows = '';
    function half(m) { return Math.max(1, Math.ceil(m / 2)); }
    for (var i = 0; i < g.ftotal.length; i++) {
      if (!g.ftotal[i]) continue;
      var c = fcat[i], h = fHero(w, i), gn = g.fgar[i], toG = fToGarrisonMax(w, i), toH = fToHeroMax(w, i);
      var note = '';
      if (h && !toG) note = fSlotBlock(w, i) || vis.name + ' keeps at least one creature.';
      else if (gn && !toH) note = fHeroSlotBlock(w, i);
      var toVis = vis.name, p = 'f-' + i + '-';
      rows += '<li class="bt-frow' + (v.fsel === i ? ' is-selected' : '') + '" data-frow="' + i + '">' +
        '<div class="bt-frow-head">' +
          '<span class="bt-chip has-troops is-foreign" aria-hidden="true"><span class="bt-chip-art"><img src="' + esc(unitArt(c)) + '" alt=""></span></span>' +
          '<span class="bt-frow-name">' + esc(c.name) + '<small>Foreign troops</small></span>' +
          '<span class="bt-frow-count is-garrison" title="Garrison"><span class="bt-swap-face"><img src="' + esc(TOWN_ICON[cul]) + '" alt=""></span><strong>' + gn + '</strong></span>' +
          '<span class="bt-frow-count" title="' + esc(vis.name) + '">' + face(vis.name, vis.portrait, 'bt-swap-face') + '<strong>' + h + '</strong></span>' +
        '</div>' +
        '<div class="bt-frow-moves">' +
          btn('fmove', '&larr; All', { slot: i, n: Math.max(1, toG), fid: p + 'g-all', cls: 'bt-btn bt-step', disabled: !toG,
            aria: 'Move ' + toG + ' ' + c.name + ' to the garrison' }) +
          btn('fmove', 'Half', { slot: i, n: half(toG), fid: p + 'g-half', cls: 'bt-btn bt-step', disabled: toG < 2,
            aria: 'Move ' + half(toG) + ' ' + c.name + ' to the garrison' }) +
          btn('fmove', '1', { slot: i, n: 1, fid: p + 'g-1', cls: 'bt-btn bt-step', disabled: !toG, aria: 'Move 1 ' + c.name + ' to the garrison' }) +
          '<label class="bt-fsplit"><span class="bt-sr">' + esc(c.name) + ' the garrison keeps</span>' +
            '<input id="bt-fsplit-' + i + '" data-fid="fsplit-' + i + '" data-slot="' + i + '" type="number" inputmode="numeric" min="' + (gn - toH) +
            '" max="' + (gn + toG) + '" step="1" value="' + gn + '"' + (toG || toH ? '' : ' disabled') + '></label>' +
          btn('fmove', '1', { slot: i, n: -1, fid: p + 'h-1', cls: 'bt-btn bt-step', disabled: !toH, aria: 'Move 1 ' + c.name + ' to ' + toVis }) +
          btn('fmove', 'Half', { slot: i, n: -half(toH), fid: p + 'h-half', cls: 'bt-btn bt-step', disabled: toH < 2,
            aria: 'Move ' + half(toH) + ' ' + c.name + ' to ' + toVis }) +
          btn('fmove', 'All &rarr;', { slot: i, n: -Math.max(1, toH), fid: p + 'h-all', cls: 'bt-btn bt-step', disabled: !toH,
            aria: 'Move ' + toH + ' ' + c.name + ' to ' + toVis }) +
        '</div>' +
        (note ? '<p class="bt-hint">' + esc(note) + '</p>' : '') +
      '</li>';
    }
    return '<div class="bt-section bt-swap bt-fswap">' +
      '<div class="bt-section-head"><h3>Foreign troops</h3><span>Moved only, never recruited here</span></div>' +
      '<p class="bt-fswap-dirs" aria-hidden="true"><span>&larr; To garrison</span><span>Garrison keeps</span><span>To ' + esc(vis.name) + ' &rarr;</span></p>' +
      '<ul class="bt-frows">' + rows + '</ul>' +
    '</div>';
  }

  function chipCell(cls, act, slot, fid, label, art, n) {
    return '<li><button type="button" class="bt-chip has-troops' + cls + '" data-act="' + act + '" data-slot="' + slot +
      '" data-fid="' + fid + '" aria-label="' + esc(label) + '">' +
      '<span class="bt-chip-art"><img src="' + esc(art) + '" alt=""></span><span class="bt-chip-n">' + n + '</span></button></li>';
  }

  function renderGarrisonFooter(v) {
    var w = v.world, g = w.g, vis = g.visitor, cat = w.cat, fcat = g.fcat, cells = '', k = 0, i, n;
    for (i = 0; i < SLOTS; i++) {
      n = g.troops[i];
      if (!n) continue;
      cells += chipCell(v.selected === i ? ' is-selected' : '', 'select', i, 'gchip-' + i, 'Garrison ' + cat[i].name + ', ' + n, unitArt(cat[i]), n);
      k++;
    }
    for (i = 0; i < g.fgar.length; i++) {
      n = g.fgar[i];
      if (!n) continue;
      cells += chipCell(' is-foreign' + (v.fsel === i ? ' is-selected' : ''), 'fsel', i, 'fgchip-' + i,
        'Garrison ' + fcat[i].name + ', foreign, ' + n, unitArt(fcat[i]), n);
      k++;
    }
    for (; k < g.slots; k++) cells += '<li><span class="bt-chip bt-chip-empty" role="img" aria-label="Empty garrison slot"></span></li>';
    var hero = gHeroArmy(w), fhero = fHeroArmy(w), foreign = gHasForeign(w);
    var heroChips = '';
    if (vis && foreign) {
      // Mixed traditions: only the stacks the visitor leads, up to six, then empty places.
      var hk = 0;
      for (i = 0; i < SLOTS; i++) {
        if (!hero[i]) continue;
        heroChips += chipCell(v.selected === i ? ' is-selected' : '', 'select', i, 'chip-' + i, cat[i].name + ', ' + hero[i], unitArt(cat[i]), hero[i]);
        hk++;
      }
      for (i = 0; i < fhero.length; i++) {
        if (!fhero[i]) continue;
        heroChips += chipCell(' is-foreign' + (v.fsel === i ? ' is-selected' : ''), 'fsel', i, 'fchip-' + i,
          fcat[i].name + ', foreign, ' + fhero[i], unitArt(fcat[i]), fhero[i]);
        hk++;
      }
      for (; hk < ARMY_TYPES; hk++) heroChips += '<li><span class="bt-chip bt-chip-empty" role="img" aria-label="Empty army slot"></span></li>';
      heroChips = '<ol class="bt-army">' + heroChips + '</ol>';
    } else if (vis) heroChips = renderChips(hero, cat, true, v.selected);
    var gMight = armyMight(g.troops, cat) + armyMight(g.fgar, fcat);
    var hMight = armyMight(hero, cat) + armyMight(fhero, fcat);
    return '<footer class="bt-muster bt-muster-garrison' + (vis ? ' has-visitor' : '') + '">' +
      '<div class="bt-armies">' +
        '<div class="bt-host bt-host-garrison"><p class="bt-host-head"><span class="bt-host-name">Garrison</span>' +
          '<span class="bt-host-note">' + gTypes(w) + ' of ' + g.slots + ' slots &middot; Might ' + fmt(gMight) + '</span></p>' +
          '<ol class="bt-army bt-gslots" style="--bt-n:' + g.slots + '">' + cells + '</ol></div>' +
        (vis ? '<div class="bt-host bt-host-hero"><p class="bt-host-head">' + face(vis.name, vis.portrait, 'bt-host-face') +
          '<span class="bt-host-name">' + esc(vis.name) + '</span>' +
          '<span class="bt-host-note">' + (foreign ? gHeroTypes(w) + ' of ' + ARMY_TYPES + ' types &middot; ' : '') + 'Might ' + fmt(hMight) + '</span></p>' +
          heroChips + '</div>' : '') +
      '</div>' +
      '<div class="bt-actions">' +
        btn('cancel', 'Cancel', { cls: 'bt-btn bt-btn-ghost', title: 'Leave and undo this visit' }) +
        btn('wundo', 'Undo all', { cls: 'bt-btn bt-btn-ghost', disabled: !wPending(w) }) +
        btn('wcommit', 'Return to map', { cls: 'bt-btn bt-btn-gold bt-btn-march' }) +
      '</div>' +
    '</footer>';
  }

  function worldBuildSection(v) {
    var w = v.world, cat = w.cat, i = v.selected, c = cat[i];
    var bName = BUILDINGS[viewCulture(v)][i], built = w.next.built[i], isNew = built && !w.base.built[i];
    var grow = weeklyGrowth(cat, i, false), growEx = weeklyGrowth(cat, i, true);
    var why, buildSec;
    if (!built) {
      why = wBuildBlock(w, i);
      buildSec = btn('wbuild', 'Build ' + esc(bName) + ' <span class="bt-cost">' + coin(c.build) + '</span>',
        { slot: i, cls: 'bt-btn bt-btn-gold bt-wide', disabled: !!why }) +
        (why ? '<p class="bt-why">' + esc(why) + '</p>' : '') +
        '<p class="bt-hint">Uses today’s building work. You can hire from the current stock right away, and ' +
        grow + ' more ' + esc(c.name) + ' gather each week.</p>';
    } else if (isNew) {
      buildSec = btn('wunbuild', 'Undo build <span class="bt-cost">+' + coin(c.build) + '</span>',
        { slot: i, cls: 'bt-btn bt-btn-ghost bt-wide' }) +
        '<p class="bt-hint">Built today. Grows ' + grow + ' a week. Undoing also returns any recruits hired here.</p>';
    } else if (w.next.expanded[i] && !w.base.expanded[i]) {
      buildSec = btn('wunexpand', 'Undo expansion <span class="bt-cost">+' + coin(c.expand) + '</span>',
        { slot: i, cls: 'bt-btn bt-btn-ghost bt-wide' }) +
        '<p class="bt-hint">Growth rises from ' + grow + ' to ' + growEx + ' a week starting next week. Today’s stock stays the same.</p>';
    } else if (w.next.expanded[i]) {
      buildSec = '<p class="bt-hint">Expanded. Grows ' + growEx + ' a week.</p>';
    } else {
      why = wExpandBlock(w, i);
      buildSec = btn('wexpand', 'Expand <span class="bt-cap-note">growth ' + grow + '&rarr;' + growEx + '</span> <span class="bt-cost">' + coin(c.expand) + '</span>',
        { slot: i, cls: 'bt-btn bt-wide', disabled: !!why }) +
        (why ? '<p class="bt-why">' + esc(why) + '</p>' : '') +
        '<p class="bt-hint">Grows ' + grow + ' a week now. An expansion raises that to ' + growEx +
        ' from next week. Today’s stock stays the same.</p>';
    }
    return buildSec;
  }

  function renderWorldFooter(v) {
    var w = v.world, troops = w.next.troops, stacks = stacksOf(w.next);
    return '<footer class="bt-muster">' +
      '<div class="bt-ledger"><img src="assets/icons/log.webp" alt=""><div><h2>Army</h2>' +
        '<p>' + stacks + ' stack' + (stacks === 1 ? '' : 's') + ' &middot; Might <strong>' + fmt(armyMight(troops, w.cat)) + '</strong></p></div></div>' +
      renderChips(troops, w.cat, true, v.selected) +
      '<div class="bt-actions">' +
        btn('cancel', 'Cancel', { cls: 'bt-btn bt-btn-ghost', title: 'Leave and undo this visit' }) +
        btn('wundo', 'Undo all', { cls: 'bt-btn bt-btn-ghost', disabled: !wPending(w) }) +
        btn('wcommit', 'Return to map', { cls: 'bt-btn bt-btn-gold bt-btn-march' }) +
      '</div>' +
    '</footer>';
  }

  function renderWorldModal(v) {
    if (!v.modal || v.modal.type !== 'cancel') return '';
    return '<div class="bt-modal-layer"><div class="bt-modal" role="alertdialog" aria-modal="true" aria-labelledby="bt-modal-title">' +
      '<h2 id="bt-modal-title">Leave without buying?</h2>' +
      '<p>Everything chosen on this visit is undone and you keep your gold.</p>' +
      '<div class="bt-modal-actions">' + btn('modal-no', 'Keep shopping', { cls: 'bt-btn' }) +
        btn('modal-cancel', 'Leave', { cls: 'bt-btn bt-btn-danger' }) + '</div></div></div>';
  }

  function renderFrame(v) {
    if (v.mode === 'world') {
      var city = !!v.world.g;
      return '<div class="bt-frame"' + (v.modal ? ' aria-hidden="true" inert' : '') + '>' +
        renderWorldHeader(v) +
        (v.hall && v.world.commanders.length
          ? '<div class="bt-main is-hall">' + renderHall(v) + '</div>'
          : city ? '<div class="bt-main is-city">' + renderCity(v) + renderGarrisonDetail(v) + '</div>'
            : '<div class="bt-main">' + renderWorldBuildings(v) + renderWorldDetail(v) + '</div>') +
        (city ? renderGarrisonFooter(v) : renderWorldFooter(v)) +
      '</div>' + renderWorldModal(v);
    }
    return '<div class="bt-frame"' + (v.modal ? ' aria-hidden="true" inert' : '') + '>' +
      renderHeader(v) +
      '<div class="bt-main">' + renderBuildings(v) + renderDetail(v) + '</div>' +
      renderFooter(v) +
    '</div>' + renderModal(v);
  }

  /* ------------------------------------------------------------------ */
  /* Controller                                                          */
  /* ------------------------------------------------------------------ */

  function normalizeFaction(f, culture) {
    var def = DEFAULT_FACTIONS[normalizeCulture(culture, 0)] || DEFAULT_FACTIONS[0];
    f = f || {};
    return {
      name: String(f.name || def.name),
      hero: String(f.hero || def.hero),
      portrait: String(f.portrait || def.portrait)
    };
  }
  function normalizeFactions(list, cultures) {
    var out = [];
    for (var i = 0; i < 2; i++) {
      var cul = cultures ? cultures[i] : i;
      out.push(normalizeFaction(list && list[i], cul));
    }
    return out;
  }

  var FOCUSABLE = 'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';
  var active = null;

  function open(host, options) {
    if (!host || !host.appendChild) throw new Error('BannerTown.open needs a host element');
    if (active) active();
    options = options || {};
    if (options.mode === 'world') return openWorld(host, options);
    var units = options.units;
    if (!units || !units[0] || !units[1]) throw new Error('BannerTown.open needs options.units for both sides');

    var mode = options.mode === 'hotseat' ? 'hotseat' : options.mode === 'online' ? 'online' : 'solo';
    var human = options.human === 1 ? 1 : 0;
    var cultures = [
      normalizeCulture(options.cultures && options.cultures[0], 0),
      normalizeCulture(options.cultures && options.cultures[1], 1)
    ];
    var factions = normalizeFactions(options.factions, cultures);
    var cats = [makeCatalog(units[0]), makeCatalog(units[1])];
    var order = mode === 'hotseat' ? [0, 1] : [human];
    var step = 0;
    var states = [newState(), newState()];
    var selected = [0, 0];
    var modal = null;
    var closed = false;
    var doc = host.ownerDocument || document;

    host.innerHTML = '';
    var rootEl = doc.createElement('div');
    rootEl.className = 'bt-root';
    rootEl.setAttribute('role', 'dialog');
    rootEl.setAttribute('aria-modal', 'true');
    rootEl.setAttribute('aria-labelledby', 'bt-title');
    var backdrop = doc.createElement('div');
    backdrop.className = 'bt-backdrop';
    backdrop.setAttribute('aria-hidden', 'true');
    var stage = doc.createElement('div');
    stage.className = 'bt-stage';
    var live = doc.createElement('div');
    live.className = 'bt-live';
    live.setAttribute('role', 'status');
    live.setAttribute('aria-live', 'polite');
    rootEl.appendChild(backdrop);
    rootEl.appendChild(stage);
    rootEl.appendChild(live);
    host.appendChild(rootEl);

    function side() { return order[step]; }
    function view() {
      var sd = side();
      return {
        mode: mode, step: step, side: sd, aiSide: 1 - human,
        culture: cultures[sd], aiCulture: cultures[1 - human], cultures: cultures,
        state: states[sd], cat: cats[sd], cats: cats, selected: selected[sd],
        faction: factions[sd], foe: factions[1 - sd], factions: factions, modal: modal
      };
    }

    var liveTimer = 0;
    function announce(msg) {
      live.textContent = msg;
      live.classList.add('is-on');
      clearTimeout(liveTimer);
      liveTimer = setTimeout(function () { live.classList.remove('is-on'); }, 2200);
    }

    function render(focusFid) {
      if (closed) return;
      var ae = doc.activeElement;
      var fid = focusFid || (ae && rootEl.contains(ae) && ae.getAttribute('data-fid'));
      var sd = side(), cul = cultures[sd];
      rootEl.className = 'bt-root bt-side-' + cul + (modal ? ' has-modal' : '');
      backdrop.style.backgroundImage = 'url("' + TOWN_ART[cul] + '")';
      stage.innerHTML = renderFrame(view());
      var target = null;
      if (modal) {
        target = stage.querySelector('.bt-modal ' + 'button');
      } else if (fid) {
        target = stage.querySelector('[data-fid="' + fid + '"]');
        if (target && target.disabled) target = stage.querySelector('#bt-qty:not([disabled])') || stage.querySelector('[data-fid="bld-' + selected[sd] + '"]');
      }
      if (target && target.focus) target.focus({ preventScroll: true });
    }

    function finish(armies) {
      var cb = options.onStart;
      var plans = armies.map(function (army,i) { return army ? cloneState(states[i]) : null; });
      cleanup();
      if (typeof cb === 'function') cb(armies, plans);
    }
    function cancelAll() {
      var cb = options.onCancel;
      cleanup();
      if (typeof cb === 'function') cb();
    }

    function tryMarch(skipUnspent) {
      var sd = side(), s = states[sd], cat = cats[sd];
      var errs = validate(s, cat);
      if (errs.length) { announce(errs[0]); return; }
      if (!skipUnspent && canStillRecruit(s, cat)) { modal = { type: 'unspent' }; render(); return; }
      if (mode === 'hotseat' && step === 0) { modal = { type: 'pass' }; render(); return; }
      if (mode === 'hotseat') { finish([states[0].troops.slice(), states[1].troops.slice()]); return; }
      if (mode === 'online') {
        var sealed = [null, null];
        sealed[sd] = s.troops.slice();
        finish(sealed);
        return;
      }
      var ai = aiPlan(cats[1 - human], options.rng);
      modal = { type: 'report', ai: ai };
      render();
    }

    function act(name, slot, n) {
      var sd = side(), s = states[sd], cat = cats[sd], c = slot != null ? cat[slot] : null;
      var bName = slot != null ? BUILDINGS[cultures[sd]][slot] : '';
      switch (name) {
        case 'select':
          selected[sd] = slot;
          render();
          if (root.matchMedia && root.matchMedia('(max-width: 760px)').matches) {
            var det = stage.querySelector('.bt-detail');
            if (det && det.scrollIntoView) det.scrollIntoView({ block: 'start', behavior: 'smooth' });
          }
          return;
        case 'build':
          if (build(s, cat, slot)) announce(bName + ' built. ' + fmt(goldLeft(s, cat)) + ' gold left.');
          else announce(buildBlock(s, cat, slot));
          return render(s.built[slot] ? 'max-' + slot : null);
        case 'demolish':
          demolish(s, cat, slot); announce(bName + ' demolished and refunded.');
          return render('build-' + slot);
        case 'expand':
          if (expand(s, cat, slot)) announce(bName + ' expanded. Cap ' + c.expandedCap + '.');
          return render('max-' + slot);
        case 'unexpand':
          unexpand(s, cat, slot); announce('Expansion undone.');
          return render('expand-' + slot);
        case 'add': {
          var before = s.troops[slot];
          var after = setTroops(s, cat, slot, before + n);
          if (after === before && n > 0) announce(before >= capOf(s, cat, slot) ? 'At cap.' : 'Not enough gold.');
          else announce(after + ' ' + c.name + '.');
          return render();
        }
        case 'max':
          setTroops(s, cat, slot, capOf(s, cat, slot)); announce(s.troops[slot] + ' ' + c.name + '.');
          return render('clear-' + slot);
        case 'clear':
          setTroops(s, cat, slot, 0); announce(c.name + ' dismissed.');
          return render('max-' + slot);
        case 'cancel':
          if (isPristine(states[0]) && isPristine(states[1])) return cancelAll();
          modal = { type: 'cancel' }; return render();
        case 'reset':
          modal = { type: 'reset' }; return render();
        case 'march':
          return tryMarch(false);
        case 'modal-no':
          var was = modal && modal.type;
          modal = null;
          return render(was === 'reset' ? 'reset' : was === 'unspent' ? 'march' : 'cancel');
        case 'modal-cancel':
          return cancelAll();
        case 'modal-reset':
          states[sd] = newState(); modal = null; announce('Town reset.');
          return render('bld-' + selected[sd]);
        case 'modal-march':
          modal = null; return tryMarch(true);
        case 'modal-pass':
          modal = null; step = 1; announce(factions[1].name + ' prepares.');
          return render('bld-0');
        case 'modal-battle':
          var ai = modal.ai, armies = [null, null];
          armies[human] = states[human].troops.slice();
          states[1 - human] = ai;
          armies[1 - human] = ai.troops.slice();
          return finish(armies);
      }
    }

    function onClick(e) {
      var b = e.target.closest ? e.target.closest('button[data-act]') : null;
      if (!b || b.disabled || !rootEl.contains(b)) return;
      var slot = b.hasAttribute('data-slot') ? toInt(b.getAttribute('data-slot'), 0) : null;
      var n = b.hasAttribute('data-n') ? toInt(b.getAttribute('data-n'), 0) : 0;
      act(b.getAttribute('data-act'), slot, n);
    }
    function onChange(e) {
      var t = e.target;
      if (!t || t.id !== 'bt-qty') return;
      var sd = side(), slot = toInt(t.getAttribute('data-slot'), 0);
      var want = toInt(t.value, 0);
      var got = setTroops(states[sd], cats[sd], slot, want);
      if (got !== want) announce('Limited to ' + got + ' by ' + (got >= capOf(states[sd], cats[sd], slot) ? 'the cap.' : 'your gold.'));
      render('qty');
    }
    function onKey(e) {
      if (closed) return;
      if (e.key === 'Escape' || e.key === 'Esc') {
        e.preventDefault();
        e.stopPropagation();
        if (modal) {
          if (modal.type === 'pass' || modal.type === 'report') return;
          return act('modal-no');
        }
        return act('cancel');
      }
      if (e.key === 'Tab') {
        var scope = stage.querySelector('.bt-modal') || stage;
        var items = Array.prototype.filter.call(scope.querySelectorAll(FOCUSABLE), function (el) {
          return el.offsetParent !== null || el === doc.activeElement;
        });
        if (!items.length) return;
        var first = items[0], last = items[items.length - 1], cur = doc.activeElement;
        if (!scope.contains(cur)) { e.preventDefault(); first.focus(); }
        else if (e.shiftKey && cur === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && cur === last) { e.preventDefault(); first.focus(); }
        return;
      }
      if (e.key === 'Enter' && e.target && e.target.id === 'bt-qty') {
        e.preventDefault();
        onChange({ target: e.target });
      }
    }
    function onImgError(e) {
      var t = e.target;
      if (t && t.tagName === 'IMG') t.classList.add('bt-missing');
    }

    function cleanup() {
      if (closed) return;
      closed = true;
      clearTimeout(liveTimer);
      doc.removeEventListener('keydown', onKey, true);
      rootEl.removeEventListener('click', onClick);
      rootEl.removeEventListener('change', onChange);
      rootEl.removeEventListener('error', onImgError, true);
      if (rootEl.parentNode) rootEl.parentNode.removeChild(rootEl);
      host.innerHTML = '';
      if (active === cleanup) active = null;
    }

    doc.addEventListener('keydown', onKey, true);
    rootEl.addEventListener('click', onClick);
    rootEl.addEventListener('change', onChange);
    rootEl.addEventListener('error', onImgError, true);
    active = cleanup;
    render('bld-0');
    return cleanup;
  }

  /** One hero, one town visit on the world map. Emits onCommit(nextPlan, hiredIds) or onCancel(). */
  function openWorld(host, options) {
    var sd = isPlayable(options.human) ? options.human : 0;
    var units = options.units;
    if (!units || !units[sd]) throw new Error('BannerTown.open needs options.units for the visiting side');
    var cat = makeCatalog(units[sd]);
    var v0 = options.visit;
    if (visitCost(v0, v0 && v0.plan, cat) !== 0) throw new Error('BannerTown.open got an invalid world visit');
    // Private snapshot so caller objects are never mutated or read again.
    var visit = {
      plan: cloneState(v0.plan), gold: v0.gold, day: v0.day,
      builtToday: v0.builtToday, stock: v0.stock.slice()
    };
    var commanders = normalizeCommanders(options.commanders);
    var gar = normalizeGarrison(options.garrison, visit.plan);
    var w = {
      visit: visit, base: visit.plan, next: cloneState(visit.plan), cat: cat,
      commanders: commanders, hired: commanders.map(function () { return false; }),
      g: gar && {
        slots: gar.slots, base: gar.troops.slice(), troops: gar.troops.slice(), visitor: gar.visitor,
        dest: gar.visitor ? 'hero' : 'garrison',
        heroStart: gar.visitor ? sum6(gar.visitor.troops) + sumN(gar.visitor.foreign) : 0,
        ftotal: gar.ftotal, fbase: gar.foreign.slice(), fgar: gar.foreign.slice(),
        fcat: makeForeignCatalog(sd, units, gar.flen), hasForeign: gar.hasForeign
      }
    };
    var faction = normalizeFaction(options.factions && options.factions[sd], sd);
    var fsel = -1;
    var selected = 0, modal = null, closed = false, hall = !!(options.openHall && commanders.length), missing = {};
    var doc = host.ownerDocument || document;

    host.innerHTML = '';
    var rootEl = doc.createElement('div');
    rootEl.setAttribute('role', 'dialog');
    rootEl.setAttribute('aria-modal', 'true');
    rootEl.setAttribute('aria-labelledby', 'bt-title');
    var backdrop = doc.createElement('div');
    backdrop.className = 'bt-backdrop';
    backdrop.setAttribute('aria-hidden', 'true');
    var stage = doc.createElement('div');
    stage.className = 'bt-stage';
    var live = doc.createElement('div');
    live.className = 'bt-live';
    live.setAttribute('role', 'status');
    live.setAttribute('aria-live', 'polite');
    rootEl.appendChild(backdrop);
    rootEl.appendChild(stage);
    rootEl.appendChild(live);
    host.appendChild(rootEl);

    var liveTimer = 0;
    function announce(msg) {
      if (!msg) return;
      live.textContent = msg;
      live.classList.add('is-on');
      clearTimeout(liveTimer);
      liveTimer = setTimeout(function () { live.classList.remove('is-on'); }, 2200);
    }
    function render(focusFid) {
      if (closed) return;
      var ae = doc.activeElement;
      var fid = focusFid || (ae && rootEl.contains(ae) && ae.getAttribute('data-fid'));
      var oldPanel = stage.querySelector(hall ? '.bt-hall' : '.bt-detail');
      var scroll = oldPanel ? oldPanel.scrollTop : 0;
      rootEl.className = 'bt-root bt-world bt-side-' + sd + (w.g ? ' bt-city-mode' : '') + (modal ? ' has-modal' : '');
      backdrop.style.backgroundImage = w.g ? 'url("' + COURT_ART[sd] + '"), url("' + TOWN_ART[sd] + '")' : 'url("' + TOWN_ART[sd] + '")';
      stage.innerHTML = renderFrame({ mode: 'world', side: sd, culture: sd, world: w, cat: cat, faction: faction, selected: selected,
        modal: modal, hall: hall, missing: missing, fsel: fsel });
      var target = null;
      if (modal) target = stage.querySelector('.bt-modal button');
      else if (fid) {
        target = stage.querySelector('[data-fid="' + fid + '"]');
        if (!target || target.disabled) {
          target = hall ? stage.querySelector('.bt-cmd button:not([disabled])') || stage.querySelector('[data-fid="hall-back"]')
            : (target && (stage.querySelector('#bt-qty:not([disabled])') || stage.querySelector('[data-fid="bld-' + selected + '"]')));
        }
      }
      if (target && target.focus) target.focus({ preventScroll: true });
      var panel = stage.querySelector(hall ? '.bt-hall' : '.bt-detail');
      if (panel && scroll) panel.scrollTop = scroll;
    }
    function showExchange() {
      var section = stage.querySelector('.bt-swap');
      if (section && section.scrollIntoView) section.scrollIntoView({ block: 'start' });
    }
    function showForeign(i) {
      var row = stage.querySelector('[data-frow="' + i + '"]') || stage.querySelector('.bt-fswap');
      if (row && row.scrollIntoView) row.scrollIntoView({ block: 'nearest' });
    }
    function setHire(i, n) { return wSetHire(w, i, n); }
    function leftText() { return fmt(wLeft(w)) + ' gold left.'; }

    function commit() {
      var nextPlan = cloneState(w.next), planCost = visitCost(visit, nextPlan, cat);
      if (planCost === null || planCost + wHallCost(w) > visit.gold) { announce('Those choices break the town rules.'); return; }
      if (w.g && !validExchange(nextPlan.troops, w.g.troops, w.g.ftotal, w.g.fgar,
        { slots: w.g.slots, visitor: !!w.g.visitor, heroMin: gHeroMin(w) })) {
        announce('Those choices break the garrison rules.');
        return;
      }
      var hiredIds = wHiredIds(w), garrison = w.g ? w.g.troops.slice() : null;
      var foreignGarrison = w.g && w.g.hasForeign ? w.g.fgar.slice() : null;
      var cb = options.onCommit;
      cleanup();
      if (typeof cb !== 'function') return;
      if (foreignGarrison) cb(nextPlan, hiredIds, garrison, foreignGarrison);
      else if (garrison) cb(nextPlan, hiredIds, garrison);
      else cb(nextPlan, hiredIds);
    }
    function cancel() {
      var cb = options.onCancel;
      cleanup();
      if (typeof cb === 'function') cb();
    }

    function act(name, slot, n) {
      var c = slot != null ? cat[slot] : null, bName = slot != null ? BUILDINGS[sd][slot] : '';
      switch (name) {
        case 'swap-view':
          return showExchange();
        case 'select':
          selected = slot;
          if (hall) { hall = false; render('bld-' + slot); } else render();
          if (n && w.g && w.g.visitor) return showExchange();
          var det = stage.querySelector('.bt-detail');
          if (det) det.scrollTop = 0;
          if (det && det.scrollIntoView && root.matchMedia && root.matchMedia('(max-width: 760px)').matches) {
            det.scrollIntoView({ block: 'start' });
          }
          return;
        case 'wbuild':
          if (wBuildBlock(w, slot)) { announce(wBuildBlock(w, slot)); return render(); }
          w.next.built[slot] = true;
          announce(bName + ' built. ' + leftText());
          return render('wmax-' + slot);
        case 'wunbuild':
          if (!w.next.built[slot] || w.base.built[slot]) return;
          if (w.g && gRemovable(w, slot) < wHired(w, slot)) {
            announce(w.g.visitor.name + ' must keep at least one creature. Move some back first.');
            return render();
          }
          if (w.g) setHire(slot, 0);
          w.next.built[slot] = false;
          w.next.expanded[slot] = false;
          w.next.troops[slot] = w.base.troops[slot];
          announce(bName + ' build undone. ' + leftText());
          return render('wbuild-' + slot);
        case 'wexpand':
          if (wExpandBlock(w, slot)) { announce(wExpandBlock(w, slot)); return render(); }
          w.next.expanded[slot] = true;
          announce(bName + ' expanded. Growth rises next week.');
          return render('wunexpand-' + slot);
        case 'wunexpand':
          if (!w.next.expanded[slot] || w.base.expanded[slot]) return;
          w.next.expanded[slot] = false;
          announce('Expansion undone. ' + leftText());
          return render('wexpand-' + slot);
        case 'whire': {
          var before = wHired(w, slot), after = setHire(slot, before + n);
          if (after === before && n > 0) {
            announce(before >= w.visit.stock[slot] ? 'None left to hire.'
              : w.g && gDestBlock(w, slot) ? gDestBlock(w, slot) : 'Not enough gold.');
          } else if (w.g && after === before && n < 0 && before > 0) announce(w.g.visitor.name + ' must keep at least one creature.');
          else announce('Hiring ' + after + ' ' + c.name + '.');
          return render();
        }
        case 'wmax':
          setHire(slot, w.visit.stock[slot]);
          announce('Hiring ' + wHired(w, slot) + ' ' + c.name + '.');
          return render('wclear-' + slot);
        case 'wclear':
          setHire(slot, 0);
          announce(w.g && wHired(w, slot) ? w.g.visitor.name + ' keeps at least one creature.' : c.name + ' hires undone.');
          return render('wmax-' + slot);
        case 'wdest':
          if (!w.g || !w.g.visitor) return;
          w.g.dest = n === 1 ? 'garrison' : 'hero';
          announce('Recruits join ' + (n === 1 ? 'the garrison.' : w.g.visitor.name + '.'));
          return render(n === 1 ? 'dest-garrison' : 'dest-hero');
        case 'gmove': {
          if (!w.g || !w.g.visitor || !n) return;
          var moved = gMove(w, slot, n);
          if (!moved) announce(n > 0 ? (gSlotBlock(w, slot) || w.g.visitor.name + ' must keep at least one creature.')
            : (gHeroSlotBlock(w, slot) || 'The garrison has no ' + c.name + '.'));
          else announce(moved + ' ' + c.name + ' moved to ' + (n > 0 ? 'the garrison.' : w.g.visitor.name + '.'));
          return render();
        }
        case 'fsel':
          if (!w.g || slot == null || slot < 0 || slot >= w.g.ftotal.length || !w.g.ftotal[slot]) return;
          fsel = slot;
          if (hall) hall = false;
          render(w.g.visitor ? 'fsplit-' + slot : null);
          return showForeign(slot);
        case 'fmove': {
          if (!w.g || !w.g.visitor || slot == null || slot < 0 || slot >= w.g.ftotal.length || !n) return;
          var fc = w.g.fcat[slot], fm = fMove(w, slot, n);
          fsel = slot;
          if (!fm) announce(n > 0 ? (fSlotBlock(w, slot) || w.g.visitor.name + ' must keep at least one creature.')
            : (fHeroSlotBlock(w, slot) || 'The garrison has no ' + fc.name + '.'));
          else announce(fm + ' ' + fc.name + ' moved to ' + (n > 0 ? 'the garrison.' : w.g.visitor.name + '.'));
          return render();
        }
        case 'wundo':
          w.next = cloneState(w.base);
          if (w.g) { w.g.troops = w.g.base.slice(); w.g.fgar = w.g.fbase.slice(); }
          w.hired = commanders.map(function () { return false; });
          announce('Visit choices undone.');
          return render(hall ? 'hall-back' : 'bld-' + selected);
        case 'hall':
          if (!commanders.length) return;
          hall = true;
          return render('cmd-0');
        case 'hall-back':
          if (!hall) return;
          hall = false;
          return render('hall');
        case 'chire': {
          var cm = commanders[slot];
          if (!cm) return;
          var block = wCmdBlock(w, slot);
          if (block) { announce(block); return render(); }
          w.hired[slot] = true;
          announce(cm.name + ' hired. ' + leftText());
          return render('cmd-' + slot);
        }
        case 'cundo': {
          var cu = commanders[slot];
          if (!cu || !w.hired[slot]) return;
          w.hired[slot] = false;
          announce(cu.name + ' hire undone. ' + leftText());
          return render('cmd-' + slot);
        }
        case 'wcommit':
          return commit();
        case 'cancel':
          if (!wPending(w)) return cancel();
          modal = { type: 'cancel' };
          return render();
        case 'modal-no':
          modal = null;
          return render('cancel');
        case 'modal-cancel':
          return cancel();
      }
    }

    function onClick(e) {
      var b = e.target.closest ? e.target.closest('button[data-act]') : null;
      if (!b || b.disabled || !rootEl.contains(b)) return;
      var slot = b.hasAttribute('data-slot') ? toInt(b.getAttribute('data-slot'), 0) : null;
      var n = b.hasAttribute('data-n') ? toInt(b.getAttribute('data-n'), 0) : 0;
      if (b.getAttribute('data-act') === 'select' && b.matches('.bt-chip.has-troops')) n = 1;
      act(b.getAttribute('data-act'), slot, n);
    }
    function onChange(e) {
      var t = e.target;
      if (!t) return;
      var slot = toInt(t.getAttribute && t.getAttribute('data-slot'), 0), want, got;
      if (t.id === 'bt-split' && w.g && w.g.visitor) {
        want = Math.max(0, toInt(t.value, w.g.troops[slot]));
        got = w.g.troops[slot] + gMove(w, slot, want - w.g.troops[slot]);
        if (got !== want) announce('Garrison keeps ' + got + ' ' + cat[slot].name + '.');
        return render('split');
      }
      var fm = /^bt-fsplit-(\d+)$/.exec(t.id || '');
      if (fm && w.g && w.g.visitor) {
        var fslot = toInt(fm[1], -1);
        if (fslot < 0 || fslot >= w.g.fgar.length) return;
        var fcur = w.g.fgar[fslot];
        want = Math.max(0, toInt(t.value, fcur));
        got = fcur + fMove(w, fslot, want - fcur);
        fsel = fslot;
        if (got !== want) announce('Garrison keeps ' + got + ' ' + w.g.fcat[fslot].name + '.');
        return render('fsplit-' + fslot);
      }
      if (t.id !== 'bt-qty') return;
      want = toInt(t.value, 0);
      got = setHire(slot, want);
      if (got !== want) {
        announce('Limited to ' + got + ' by ' + (want < got ? (w.g && got > 0 ? 'what must stay with ' + (w.g.visitor ? w.g.visitor.name : 'the garrison') + '.' : 'what you hired this visit.')
          : got >= w.visit.stock[slot] ? 'the stock.' : w.g && gDestBlock(w, slot) ? (gDest(w) === 'garrison' ? 'the garrison slots.' : 'the six troop types an army can lead.') : 'your gold.'));
      }
      render('qty');
    }
    function onKey(e) {
      if (closed) return;
      if (e.key === 'Escape' || e.key === 'Esc') {
        e.preventDefault();
        e.stopPropagation();
        return act(modal ? 'modal-no' : hall ? 'hall-back' : 'cancel');
      }
      if (e.key === 'Tab') {
        var scope = stage.querySelector('.bt-modal') || stage;
        var items = Array.prototype.filter.call(scope.querySelectorAll(FOCUSABLE), function (el) {
          return el.offsetParent !== null || el === doc.activeElement;
        });
        if (!items.length) return;
        var first = items[0], last = items[items.length - 1], cur = doc.activeElement;
        if (!scope.contains(cur)) { e.preventDefault(); first.focus(); }
        else if (e.shiftKey && cur === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && cur === last) { e.preventDefault(); first.focus(); }
        return;
      }
      if (e.key === 'Enter' && e.target && (e.target.id === 'bt-qty' || e.target.id === 'bt-split' || /^bt-fsplit-/.test(e.target.id || ''))) {
        e.preventDefault();
        onChange({ target: e.target });
      }
    }
    function onImgError(e) {
      var t = e.target;
      if (!t || t.tagName !== 'IMG') return;
      // Remember missing building art so later renders skip straight to the fallback.
      var src = t.getAttribute('src'), rest = t.getAttribute('data-fallback');
      if (src && /^assets\/buildings\//.test(src)) missing[src] = true;
      if (rest) {
        var list = rest.split('|');
        t.setAttribute('data-fallback', list.slice(1).join('|'));
        if (!list[1]) t.removeAttribute('data-fallback');
        t.setAttribute('src', list[0]);
        return;
      }
      t.classList.add('bt-missing');
      if (t.parentNode && t.parentNode.classList && /bt-plot-art|bt-detail-bld/.test(t.parentNode.className)) t.parentNode.classList.add('is-noart');
    }
    function cleanup() {
      if (closed) return;
      closed = true;
      clearTimeout(liveTimer);
      doc.removeEventListener('keydown', onKey, true);
      rootEl.removeEventListener('click', onClick);
      rootEl.removeEventListener('change', onChange);
      rootEl.removeEventListener('error', onImgError, true);
      if (rootEl.parentNode) rootEl.parentNode.removeChild(rootEl);
      host.innerHTML = '';
      if (active === cleanup) active = null;
    }

    doc.addEventListener('keydown', onKey, true);
    rootEl.addEventListener('click', onClick);
    rootEl.addEventListener('change', onChange);
    rootEl.addEventListener('error', onImgError, true);
    active = cleanup;
    render(hall ? 'cmd-0' : 'bld-0');
    // Test hook, not part of the public contract.
    cleanup._act = act;
    return cleanup;
  }

  root.BannerTown = {
    open: open,
    economy: economy,
    _view: { renderFrame: renderFrame, esc: esc }
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
