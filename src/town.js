/*
 * Bannerfall - prebattle town mode.
 * Classic script, no dependencies. Exposes globalThis.BannerTown.
 *
 *   var close = BannerTown.open(host, {
 *     human: 0 | 1, mode: 'solo' | 'hotseat',
 *     factions: [{name, hero, portrait}, {name, hero, portrait}],
 *     units: [[6 defs], [6 defs]],
 *     onStart: function (armies) {},   // [[n x6], [n x6]]
 *     onCancel: function () {}
 *   });
 *   close();   // optional, idempotent, empties host
 *
 * World map visit (one hero, one town, one visit):
 *   BannerTown.open(host, {
 *     mode: 'world', human: side, units, factions,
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
  var BUILDINGS = [
    ['Barracks', 'Archery Range', 'Griffin Aerie', 'Lancer Stables', 'Sage Tower', 'Seraph Sanctum'],
    ['Bone Barracks', 'Shadow Lodge', 'Gargoyle Spire', 'Reaver Kennels', 'Lich Crypt', 'Dragon Cave']
  ];
  var TOWN_ART = ['assets/towns/dawn.webp', 'assets/towns/dusk.webp'];
  var DEFAULT_FACTIONS = [
    { name: 'Dawnspire', hero: 'Elara', portrait: 'assets/portraits/elara.webp' },
    { name: 'Hollow Court', hero: 'Vael', portrait: 'assets/portraits/vael.webp' }
  ];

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
    var m = 0;
    for (var i = 0; i < SLOTS; i++) m += stackMight(cat, i, troops[i]);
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
    visitCost: visitCost, weeklyGrowth: weeklyGrowth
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
    var s = v.state, cat = v.cat, html = '';
    for (var i = 0; i < SLOTS; i++) {
      var c = cat[i], built = s.built[i];
      var status = built
        ? (s.expanded[i] ? 'Expanded' : 'Built')
        : (buildBlock(s, cat, i) && plotsUsed(s) >= RULES.plots ? 'No free plot' : 'Build ' + fmt(c.build) + 'g');
      var troops = built ? s.troops[i] + ' / ' + capOf(s, cat, i) : ROLES[i];
      var label = BUILDINGS[v.side][i] + ', ' + c.name + '. ' + status + '. ' +
        (built ? s.troops[i] + ' of ' + capOf(s, cat, i) + ' recruited.' : '');
      html += '<li><button type="button" class="bt-bld' + (built ? ' is-built' : '') +
        (s.expanded[i] ? ' is-expanded' : '') + (v.selected === i ? ' is-selected' : '') +
        '" data-act="select" data-slot="' + i + '" data-fid="bld-' + i + '" aria-pressed="' + (v.selected === i) +
        '" aria-label="' + esc(label) + '">' +
        '<span class="bt-bld-art"><img src="' + esc(unitArt(c)) + '" alt=""></span>' +
        '<span class="bt-bld-text">' +
          '<span class="bt-bld-name">' + esc(BUILDINGS[v.side][i]) + '</span>' +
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
    var bName = BUILDINGS[v.side][i];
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
      title = 'Hand over to ' + esc(v.factions[1].hero);
      body = '<div class="bt-pass"><img class="bt-portrait" src="' + esc(v.factions[1].portrait) + '" alt="">' +
        '<p>' + esc(v.factions[0].name) + '’s muster is sealed and hidden. Commander ' + esc(v.factions[1].hero) +
        ' of ' + esc(v.factions[1].name) + ', take the seat and prepare your army with the same treasury.</p></div>';
      actions = btn('modal-pass', 'Begin ' + esc(v.factions[1].name) + ' preparations', { cls: 'bt-btn bt-btn-gold' });
    } else if (m.type === 'report') {
      wide = ' bt-modal-wide';
      title = 'Scouts report';
      var foe = v.factions[v.aiSide];
      body = '<p>' + esc(foe.name) + ' marches under Commander ' + esc(foe.hero) + ', raised with the same ' + fmt(RULES.gold) +
        ' gold and ' + RULES.plots + ' plots.</p>' +
        '<div class="bt-report"><div class="bt-report-side bt-side-' + v.side + '"><h3>' + esc(v.faction.name) + ' &middot; Might ' + fmt(armyMight(v.state.troops, v.cat)) + '</h3>' +
          renderChips(v.state.troops, v.cat, false) + '</div>' +
        '<div class="bt-report-side bt-side-' + v.aiSide + '"><h3>' + esc(foe.name) + ' &middot; Might ' + fmt(armyMight(m.ai.troops, v.cats[v.aiSide])) + '</h3>' +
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
    for (var i = 0; i < SLOTS; i++) {
      if (w.next.built[i] !== w.base.built[i] || w.next.expanded[i] !== w.base.expanded[i] ||
        w.next.troops[i] !== w.base.troops[i]) return true;
    }
    return wHiredCount(w) > 0;
  }
  function wHireMax(w, i) {
    if (!w.next.built[i]) return 0;
    var afford = wHired(w, i) + Math.floor(Math.max(0, wLeft(w)) / w.cat[i].price);
    return Math.min(w.visit.stock[i], afford);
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
    return '<header class="bt-top">' +
      '<div class="bt-crest"><img class="bt-portrait" src="' + esc(f.portrait) + '" alt=""></div>' +
      '<div class="bt-heading">' +
        '<p class="bt-eyebrow">World map &middot; Day ' + w.visit.day + '</p>' +
        '<h1 class="bt-title" id="bt-title">' + esc(f.name) + '</h1>' +
        '<p class="bt-sub">' + esc(f.hero) + ' visits the town</p>' +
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
        status = '<p class="bt-cmd-status">Hired. Joins the map when you return.</p>';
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
          '<p class="bt-advice">Each commander marches under your banner with their own army and moves on their own. ' +
          'Hiring shares your gold but does not use today’s building work.</p></div>' +
        btn('hall-back', '<span aria-hidden="true">&larr;</span> Back to troop buildings', { fid: 'hall-back', cls: 'bt-btn bt-btn-ghost bt-hall-back' }) +
      '</div>' +
      '<p class="bt-hall-summary' + (names.length ? ' has-hires' : '') + '">' + summary + '</p>' +
      '<ul class="bt-cmds">' + cards + '</ul>' +
    '</section>';
  }

  function renderWorldBuildings(v) {
    var w = v.world, cat = w.cat, html = '';
    for (var i = 0; i < SLOTS; i++) {
      var c = cat[i], built = w.next.built[i], isNew = built && !w.base.built[i];
      var newExp = w.next.expanded[i] && !w.base.expanded[i];
      var status = isNew ? 'New today' : newExp ? 'Expanding' : built ? (w.next.expanded[i] ? 'Expanded' : 'Built')
        : (wActionBlock(w) ? 'Not today' : 'Build ' + fmt(c.build) + 'g');
      var foot = built ? w.visit.stock[i] - wHired(w, i) + ' to hire' : ROLES[i];
      var label = BUILDINGS[v.side][i] + ', ' + c.name + '. ' + status + '. ' +
        (built ? foot + '. ' + w.next.troops[i] + ' in your army.' : '');
      html += '<li><button type="button" class="bt-bld' + (built ? ' is-built' : '') +
        (w.next.expanded[i] ? ' is-expanded' : '') + (isNew || newExp ? ' is-pending' : '') + (v.selected === i ? ' is-selected' : '') +
        '" data-act="select" data-slot="' + i + '" data-fid="bld-' + i + '" aria-pressed="' + (v.selected === i) +
        '" aria-label="' + esc(label) + '">' +
        '<span class="bt-bld-art"><img src="' + esc(unitArt(c)) + '" alt=""></span>' +
        '<span class="bt-bld-text">' +
          '<span class="bt-bld-name">' + esc(BUILDINGS[v.side][i]) + '</span>' +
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
    var bName = BUILDINGS[v.side][i], built = w.next.built[i], isNew = built && !w.base.built[i];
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
      return '<div class="bt-frame"' + (v.modal ? ' aria-hidden="true" inert' : '') + '>' +
        renderWorldHeader(v) +
        (v.hall && v.world.commanders.length
          ? '<div class="bt-main is-hall">' + renderHall(v) + '</div>'
          : '<div class="bt-main">' + renderWorldBuildings(v) + renderWorldDetail(v) + '</div>') +
        renderWorldFooter(v) +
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

  function normalizeFactions(list) {
    var out = [];
    for (var i = 0; i < 2; i++) {
      var f = (list && list[i]) || {};
      out.push({
        name: String(f.name || DEFAULT_FACTIONS[i].name),
        hero: String(f.hero || DEFAULT_FACTIONS[i].hero),
        portrait: String(f.portrait || DEFAULT_FACTIONS[i].portrait)
      });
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
    var factions = normalizeFactions(options.factions);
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
      var sd = side();
      rootEl.className = 'bt-root bt-side-' + sd + (modal ? ' has-modal' : '');
      backdrop.style.backgroundImage = 'url("' + TOWN_ART[sd] + '")';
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
      cleanup();
      if (typeof cb === 'function') cb(armies);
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
      var bName = slot != null ? BUILDINGS[sd][slot] : '';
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
    var sd = options.human === 1 ? 1 : 0;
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
    var w = {
      visit: visit, base: visit.plan, next: cloneState(visit.plan), cat: cat,
      commanders: commanders, hired: commanders.map(function () { return false; })
    };
    var faction = normalizeFactions(options.factions)[sd];
    var selected = 0, modal = null, closed = false, hall = false;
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
      rootEl.className = 'bt-root bt-world bt-side-' + sd + (modal ? ' has-modal' : '');
      backdrop.style.backgroundImage = 'url("' + TOWN_ART[sd] + '")';
      stage.innerHTML = renderFrame({ mode: 'world', side: sd, world: w, cat: cat, faction: faction, selected: selected, modal: modal, hall: hall });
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
    }
    function setHire(i, n) {
      var v = clamp(toInt(n, wHired(w, i)), 0, wHireMax(w, i));
      w.next.troops[i] = w.base.troops[i] + v;
      return v;
    }
    function leftText() { return fmt(wLeft(w)) + ' gold left.'; }

    function commit() {
      var nextPlan = cloneState(w.next), planCost = visitCost(visit, nextPlan, cat);
      if (planCost === null || planCost + wHallCost(w) > visit.gold) { announce('Those choices break the town rules.'); return; }
      var hiredIds = wHiredIds(w);
      var cb = options.onCommit;
      cleanup();
      if (typeof cb === 'function') cb(nextPlan, hiredIds);
    }
    function cancel() {
      var cb = options.onCancel;
      cleanup();
      if (typeof cb === 'function') cb();
    }

    function act(name, slot, n) {
      var c = slot != null ? cat[slot] : null, bName = slot != null ? BUILDINGS[sd][slot] : '';
      switch (name) {
        case 'select':
          selected = slot;
          if (hall) { hall = false; render('bld-' + slot); } else render();
          if (root.matchMedia && root.matchMedia('(max-width: 760px)').matches) {
            var det = stage.querySelector('.bt-detail');
            if (det && det.scrollIntoView) det.scrollIntoView({ block: 'start', behavior: 'smooth' });
          }
          return;
        case 'wbuild':
          if (wBuildBlock(w, slot)) { announce(wBuildBlock(w, slot)); return render(); }
          w.next.built[slot] = true;
          announce(bName + ' built. ' + leftText());
          return render('wmax-' + slot);
        case 'wunbuild':
          if (!w.next.built[slot] || w.base.built[slot]) return;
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
          if (after === before && n > 0) announce(before >= w.visit.stock[slot] ? 'None left to hire.' : 'Not enough gold.');
          else announce('Hiring ' + after + ' ' + c.name + '.');
          return render();
        }
        case 'wmax':
          setHire(slot, w.visit.stock[slot]);
          announce('Hiring ' + wHired(w, slot) + ' ' + c.name + '.');
          return render('wclear-' + slot);
        case 'wclear':
          setHire(slot, 0);
          announce(c.name + ' hires undone.');
          return render('wmax-' + slot);
        case 'wundo':
          w.next = cloneState(w.base);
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
      act(b.getAttribute('data-act'), slot, n);
    }
    function onChange(e) {
      var t = e.target;
      if (!t || t.id !== 'bt-qty') return;
      var slot = toInt(t.getAttribute('data-slot'), 0);
      var want = toInt(t.value, 0), got = setHire(slot, want);
      if (got !== want) announce('Limited to ' + got + ' by ' + (want < 0 ? 'what you hired this visit.' : got >= w.visit.stock[slot] ? 'the stock.' : 'your gold.'));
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
