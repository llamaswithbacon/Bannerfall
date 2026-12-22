/* Strategic AI for 2/4/8-seat Bannerfall overworld skirmishes.
 * Pure, deterministic, no DOM, no state mutation. */
(function (root) {
  'use strict';

  function getDeps() {
    if (!root.BannerData && typeof require === 'function') require('./data.js');
    if (!root.BannerTown && typeof require === 'function') require('./town.js');
    return {
      E: root.BannerTown && root.BannerTown.economy,
      D: root.BannerData
    };
  }

  function seatSeed(w, side) {
    let n = (((w.config && w.config.seed) || 1) ^ Math.imul(side + 1, 0x9e3779b1)) >>> 0;
    n = Math.imul(n ^ (n >>> 16), 0x21f0aaad) >>> 0;
    n = Math.imul(n ^ (n >>> 15), 0x735a2d97) >>> 0;
    return (n ^ (n >>> 15)) >>> 0;
  }

  function profileFor(w, W, side) {
    const diff = (w.config && w.config.difficulty) || 'normal';
    const board = W.board ? W.board(w) : null;
    const players = (board && board.players) || (w.players && w.players.length) || 2;
    const seed = seatSeed(w, side);
    const legacyLimit = players === 2 ? 42 : players === 4 ? 70 : 112;
    // Unlimited games keep the original strategic horizon.
    const set = W.limit ? W.limit(w) : legacyLimit;
    const limit = Number.isFinite(set) && set > 0 ? set : legacyLimit;
    const isEasy = diff === 'easy';
    const isHard = diff === 'hard';
    const baseLaunch = players === 2 ? (isEasy ? 6 : isHard ? 3 : 4)
      : players === 4 ? (isEasy ? 7 : isHard ? 4 : 5)
      : (isEasy ? 8 : isHard ? 5 : 6);
    const launchDay = baseLaunch + (seed % 3);
    const maxHeroes = players === 2 ? 2
      : players === 4 ? (isEasy ? 2 : isHard ? 3 : 2)
      : (isEasy ? 2 : isHard ? 4 : 3);
    return {
      diff,
      isEasy,
      isHard,
      players,
      seed,
      limit,
      launchDay,
      maxHeroes,
      favoredSlot: isEasy ? 3 : ((seed >>> 3) & 1 ? 4 : 3),
      heroMargin: isEasy ? 1.06 : isHard ? 0.87 : 0.94,
      scoutMargin: isEasy ? 1.16 : isHard ? 1.00 : 1.08,
      townMargin: isEasy ? 1.12 : isHard ? 0.94 : 1.02,
      guardMargin: isEasy ? 1.22 : isHard ? 1.02 : 1.10,
      shrineMargin: isEasy ? 2.15 : isHard ? 1.55 : 1.75
    };
  }

  const MAX_STACK = 999;
  const PLAYABLE = [0, 1, 3, 4];

  function zeros(n) {
    return Array(n).fill(0);
  }

  function rankFaction(D, primary, rank) {
    if (D && typeof D.rankFaction === 'function') return D.rankFaction(primary, rank);
    const idx = PLAYABLE.indexOf(primary);
    const block = Math.floor(rank / 6);
    if (idx >= 0 && block >= 0 && block < PLAYABLE.length) {
      return PLAYABLE[idx ^ block];
    }
    return block % 2 === 0 ? primary : (1 - primary);
  }

  function countSlotsNeeded(localArr, foreignArr) {
    let n = 0;
    for (let i = 0; i < localArr.length; i++) {
      const v = localArr[i] || 0;
      if (v > 0) n += v > MAX_STACK ? 2 : 1;
    }
    if (foreignArr) {
      for (let i = 0; i < foreignArr.length; i++) {
        const v = foreignArr[i] || 0;
        if (v > 0) n += v > MAX_STACK ? 2 : 1;
      }
    }
    return n;
  }

  function monsterStrength(E, D, guard) {
    if (!Array.isArray(guard) || !D || !D.monsters) return 0;
    let sum = 0;
    for (let i = 0; i < 6 && i < guard.length; i++) {
      const n = guard[i] || 0;
      if (n > 0 && D.monsters[i]) sum += n * E.unitMight({ slot: i, def: D.monsters[i] });
    }
    return sum;
  }

  function arrayStrength(E, cat, troops) {
    if (!Array.isArray(troops) || !cat) return 0;
    let sum = 0;
    for (let i = 0; i < 6 && i < troops.length; i++) {
      const n = troops[i] || 0;
      if (n > 0 && cat[i]) sum += n * E.unitMight(cat[i]);
    }
    return sum;
  }

  function armyStrength(W, E, D, primaryFaction, troops, rankOffset) {
    if (!Array.isArray(troops) || !W.catalogs) return 0;
    const off = rankOffset || 0;
    let sum = 0;
    for (let i = 0; i < troops.length; i++) {
      const n = troops[i] || 0;
      if (n <= 0) continue;
      const rank = off + i;
      const fac = rankFaction(D, primaryFaction, rank);
      const cat = W.catalogs[fac];
      const slot = rank % 6;
      if (cat && cat[slot]) sum += n * E.unitMight(cat[slot]);
    }
    return sum;
  }

  function heroTroopStrength(w, W, E, D, h) {
    if (!h || !Array.isArray(h.troops)) return 0;
    let sum = 0;
    for (let i = 0; i < h.troops.length; i++) {
      const n = h.troops[i] || 0;
      if (n <= 0) continue;
      const u = W.unit
        ? W.unit(h.side, i, w)
        : { faction: rankFaction(D, W.faction(h.side, w), i), slot: i % 6 };
      const cat = W.catalogs && W.catalogs[u.faction];
      if (cat && cat[u.slot]) sum += n * E.unitMight(cat[u.slot]);
    }
    return sum;
  }

  function heroPower(w, W, E, D, h) {
    const troopStr = heroTroopStrength(w, W, E, D, h);
    if (troopStr <= 0) return 0;
    const manaBonus = Math.min(troopStr * 0.65, Math.max(0, h.mana || 0) * 6);
    return troopStr + manaBonus;
  }

  function shrineGuardPower(w, W, E, D, h) {
    const heroFaction = W.faction(h.side, w);
    const foeFaction = rankFaction(D, heroFaction, 6);
    const cat = (W.catalogs && W.catalogs[foeFaction]) || (W.catalogs && (W.catalogs[0] || W.catalogs[1]));
    if (!cat) return 0;
    let counts;
    if (foeFaction === 0) counts = [6, 4, 2, 0, 0, 0];
    else if (foeFaction === 1) counts = [8, 5, 3, 0, 0, 0];
    else {
      counts = [
        Math.max(1, Math.round(((cat[0] && cat[0].count) || 18) / 3)),
        Math.max(1, Math.round(((cat[1] && cat[1].count) || 14) / 3)),
        Math.max(1, Math.round(((cat[2] && cat[2].count) || 6) / 3)),
        0, 0, 0
      ];
    }
    return arrayStrength(E, cat, counts);
  }

  function townDefensePower(w, W, E, D, site) {
    let power = 0;
    if (site.guard) power += monsterStrength(E, D, site.guard);
    if (site.owner != null) {
      const localFaction = W.faction(site.house, w);
      if (site.garrison) {
        power += armyStrength(W, E, D, localFaction, site.garrison, 0);
      }
      if (site.foreign) {
        power += armyStrength(W, E, D, localFaction, site.foreign, 6);
      }
      const defender = W.heroAt(w, site.pos);
      if (defender && defender.side === site.owner) power += heroPower(w, W, E, D, defender);
    }
    return power;
  }

  function effectiveMaxHeroes(prof, myTowns, enemyTowns, gold, hasUnbeatableTown) {
    // On the largest realm, keep the difficulty's normal scouting party
    // and invest surplus gold in outlying garrisons.
    if (prof.players === 8) return prof.maxHeroes;
    let maxH = prof.maxHeroes;
    if (!prof.isEasy && myTowns.length >= 3) {
      if ((hasUnbeatableTown && gold >= 3000) || gold >= 5500) {
        maxH = Math.min(4, myTowns.length);
      }
    }
    return maxH;
  }

  function allTownSites(w) {
    return w.sites.filter(v => !v.spent && v.kind === 'town');
  }

  function scoreOffer(w, W, E, D, offer, preferSpeed, house) {
    const cmdr = W.commander?.(offer.id,w) ?? W.commanders?.[offer.id];
    const kind = cmdr ? cmdr.kind : 0;
    let retinueMight = 0;
    if (cmdr && Array.isArray(cmdr.troops)) {
      const sideForFaction = cmdr.side != null ? cmdr.side : (house != null ? house : 0);
      retinueMight = armyStrength(W, E, D, W.faction(sideForFaction, w), cmdr.troops, 0);
    }
    let score = retinueMight;
    if (preferSpeed && kind === 1) score += 260;
    else if (!preferSpeed && kind === 2) score += 180;
    else if (kind === 1) score += 120;
    else if (kind === 2) score += 100;
    // Slight preference for returning experienced officers if they kept relics/mana
    if (offer.title && offer.title.indexOf('Returning') === 0) score += 80;
    return score - offer.cost * 0.05;
  }

  function buildSplit(stacks, foreignLen, heroSet) {
    const garrison = zeros(6);
    const foreignGarrison = zeros(foreignLen);
    for (const s of stacks) {
      const left = heroSet.has(s) ? Math.max(0, s.count - MAX_STACK) : s.count;
      if (left > MAX_STACK) return null;
      if (s.isLocal) garrison[s.idx] = left;
      else foreignGarrison[s.idx] = left;
    }
    return { garrison, foreignGarrison };
  }

  function computeBestSplit(W, E, D, houseFaction, localTotal, foreignTotal, slots, leaveGuard) {
    const catLocal = W.catalogs && W.catalogs[houseFaction];
    const foreignLen = foreignTotal.length;
    const stacks = [];
    let totalMight = 0;
    for (let i = 0; i < 6; i++) {
      const n = localTotal[i] || 0;
      if (n > 0) {
        const might = (catLocal && catLocal[i]) ? n * E.unitMight(catLocal[i]) : 0;
        totalMight += might;
        stacks.push({ isLocal: true, idx: i, slot: i, count: n, might });
      }
    }
    for (let j = 0; j < foreignLen; j++) {
      const n = foreignTotal[j] || 0;
      if (n > 0) {
        const fac = rankFaction(D, houseFaction, 6 + j);
        const slot = j % 6;
        const cat = W.catalogs && W.catalogs[fac];
        const might = (cat && cat[slot]) ? n * E.unitMight(cat[slot]) : 0;
        totalMight += might;
        stacks.push({ isLocal: false, idx: j, slot, count: n, might });
      }
    }
    if (!stacks.length) return null;
    stacks.sort((a, b) =>
      b.might - a.might ||
      b.slot - a.slot ||
      (a.isLocal === b.isLocal ? 0 : a.isLocal ? -1 : 1) ||
      a.idx - b.idx
    );

    // When a rich, strong hero visits a town late-game, leave one cheap low-tier stack
    // as a garrison guard so weak raiders/Watch captains cannot flip the town for free.
    if (leaveGuard && stacks.length >= 4 && totalMight >= 3000) {
      const guardCandidate = stacks.find(s => s.slot === 0 && s.count <= MAX_STACK && s.might <= totalMight * 0.08) ||
        stacks.find(s => s.slot === 1 && s.count <= MAX_STACK && s.might <= totalMight * 0.08);
      if (guardCandidate) {
        const heroSet = new Set();
        for (const s of stacks) {
          if (s !== guardCandidate && s.count > MAX_STACK && heroSet.size < 6) heroSet.add(s);
        }
        for (const s of stacks) {
          if (s !== guardCandidate && !heroSet.has(s) && heroSet.size < 6) heroSet.add(s);
        }
        const split = buildSplit(stacks, foreignLen, heroSet);
        if (split && E.validExchange(localTotal, split.garrison, foreignTotal, split.foreignGarrison, { slots, visitor: true })) {
          return split;
        }
      }
    }

    // Visitor keeps top 6 stacks; remaining stacks stay in town garrison (up to slots).
    // A hero leads at most MAX_STACK of one type, so any excess stays behind too.
    const heroSet = new Set();
    for (const s of stacks) {
      if (s.count > MAX_STACK && heroSet.size < 6) heroSet.add(s);
    }
    for (const s of stacks) {
      if (!heroSet.has(s) && heroSet.size < 6) heroSet.add(s);
    }
    const split = buildSplit(stacks, foreignLen, heroSet);
    if (!split || !E.validExchange(localTotal, split.garrison, foreignTotal, split.foreignGarrison, { slots, visitor: true })) {
      return null;
    }
    return split;
  }

  function arraysEqual(a, b) {
    const len = Math.max(a ? a.length : 0, b ? b.length : 0);
    for (let i = 0; i < len; i++) if (((a && a[i]) || 0) !== ((b && b[i]) || 0)) return false;
    return true;
  }

  function planTownOrder(w, W, E, D, site, prof, opts) {
    const side = w.side;
    const vis = W.visit(w, side, site.pos);
    const gar = W.garrison(w, side, site.pos);
    const points = W.rallyPoints(w, side, site.pos);
    const offers = W.offers(w, side, site.pos);
    if (!vis || !gar) return null;

    const houseFaction = W.faction(site.house, w);
    const catLocal = W.catalogs && W.catalogs[houseFaction];
    if (!catLocal) return null;
    const hasVisitor = Boolean(gar.visitor);
    const slots = gar.slots || E.GARRISON_SLOTS || 4;

    const nextPlan = {
      built: vis.plan.built.slice(),
      expanded: vis.plan.expanded.slice(),
      troops: vis.plan.troops.slice()
    };
    const foreignLen = Math.max(
      gar.foreign ? gar.foreign.length : 0,
      (gar.visitor && gar.visitor.foreign) ? gar.visitor.foreign.length : 0
    ) || 6;
    const origForeign = gar.foreign
      ? (gar.foreign.length === foreignLen ? gar.foreign.slice() : Array.from({ length: foreignLen }, (_, i) => gar.foreign[i] || 0))
      : zeros(foreignLen);
    const visitorForeign = (gar.visitor && gar.visitor.foreign) ? gar.visitor.foreign : zeros(foreignLen);
    const foreignTotal = Array.from({ length: foreignLen }, (_, i) => (origForeign[i] || 0) + (visitorForeign[i] || 0));

    let gold = vis.gold;
    const hires = [];
    let hireCost = 0;

    // 1. Commander hiring
    const party = W.party(w, side);
    const myTowns = W.towns(w, side);
    const enemyTowns = allTownSites(w).filter(v => v.owner !== null && v.owner !== side);
    const maxPower = party.reduce((m, u) => Math.max(m, heroPower(w, W, E, D, u)), 0);
    const hasUnbeatableTown = enemyTowns.some(t => townDefensePower(w, W, E, D, t) > maxPower * 0.95);
    const maxHeroes = effectiveMaxHeroes(prof, myTowns, enemyTowns, gold, hasUnbeatableTown);
    // Prefer the original officers and returning veterans. Avoid feeding
    // endless fresh patrols into a siege at the expense of reinforcements.
    const candidates = (offers || []).filter(o => !o.unavailable && o.cost <= gold);
    const regulars = candidates.filter(o => o.id < 64 || o.title?.startsWith('Returning'));
    const availableOffers = regulars.length || (!opts.recoveryOnly && gold < 6000) ? regulars : candidates;
    if (points.length > 0 && availableOffers.length > 0) {
      if (opts.recoveryOnly) {
        const sorted = availableOffers.slice().sort((a, b) =>
          scoreOffer(w, W, E, D, b, !opts.urgentDefense, site.house) - scoreOffer(w, W, E, D, a, !opts.urgentDefense, site.house) || a.id - b.id);
        hires.push(sorted[0].id);
        hireCost += sorted[0].cost;
        gold -= sorted[0].cost;
      } else if (opts.allowHire && !opts.urgentDefense && party.length < maxHeroes) {
        const reserve = party.length === 1
          ? (prof.isEasy ? 1400 : (w.day <= 2 ? 400 : 850))
          : (prof.isEasy ? 2000 : 1200);
        const allowDay = !prof.isEasy || w.day >= 3;
        if (allowDay) {
          const affordable = availableOffers.filter(o => o.cost + reserve <= gold);
          if (affordable.length > 0) {
            affordable.sort((a, b) => scoreOffer(w, W, E, D, b, true, site.house) - scoreOffer(w, W, E, D, a, true, site.house) || a.id - b.id);
            hires.push(affordable[0].id);
            hireCost += affordable[0].cost;
            gold -= affordable[0].cost;
          }
        }
      }
    }

    // In recovery mode, we must actually hire a commander (otherwise try another town).
    if (opts.recoveryOnly && hires.length === 0) return null;

    // In pure recovery mode without immediate danger, let the newly hired commander enter town directly.
    const skipSpend = Boolean(opts.recoveryOnly && hires.length > 0 && !opts.urgentDefense);

    // 2. Build or expand (at most once per town per day)
    if (!skipSpend && !vis.builtToday && opts.allowBuild) {
      const fav = prof.favoredSlot;
      const alt = fav === 3 ? 4 : 3;
      const buildOrder = [5, fav, alt, 1, 2, 0];
      let builtIdx = -1;

      // Prefer Elite Flyer (5) if rich and core tier 3/4 is started
      if (!nextPlan.built[5] && vis.stock[5] > 0 && gold >= catLocal[5].build + catLocal[5].price &&
          (nextPlan.built[3] || nextPlan.built[4])) {
        builtIdx = 5;
      } else {
        for (const k of [fav, alt, 1, 2, 0, 5]) {
          if (nextPlan.built[k]) continue;
          const needRecruit = vis.stock[k] > 0 ? catLocal[k].price : 0;
          if (gold >= catLocal[k].build + needRecruit && (vis.stock[k] > 0 || gold >= catLocal[k].build + 400)) {
            builtIdx = k;
            break;
          }
        }
      }

      if (builtIdx >= 0) {
        nextPlan.built[builtIdx] = true;
        gold -= catLocal[builtIdx].build;
      } else {
        const allBuilt = nextPlan.built.every(Boolean);
        const lateWeek = (w.day % 7) >= 5;
        if (allBuilt || (lateWeek && gold >= 700)) {
          for (const j of buildOrder) {
            if (nextPlan.built[j] && !nextPlan.expanded[j] && gold >= catLocal[j].expand) {
              nextPlan.expanded[j] = true;
              gold -= catLocal[j].expand;
              break;
            }
          }
        }
      }
    }

    // 3. Recruit troops
    const shouldRecruit = !skipSpend && (hasVisitor || opts.allowRemoteRecruit);
    const visitorMight = opts.visitorHero ? heroTroopStrength(w, W, E, D, opts.visitorHero) : 0;
    const leaveGuard = Boolean(hasVisitor && !opts.recoveryOnly && !opts.urgentDefense &&
      w.day >= 6 && visitorMight >= 2500 && gold >= 2200 && (w.sight || w.heroes.some(e => e.side !== side)));
    if (shouldRecruit) {
      const maxTypes = hasVisitor ? (6 + slots) : slots;
      let frontCount = (nextPlan.troops[0] || 0) + (nextPlan.troops[2] || 0) + (nextPlan.troops[3] || 0);
      for (let base = 0; base < foreignTotal.length; base += 6) {
        frontCount += (foreignTotal[base] || 0) + (foreignTotal[base + 2] || 0) + (foreignTotal[base + 3] || 0);
      }
      const fav = prof.favoredSlot;
      const alt = fav === 3 ? 4 : 3;
      const recruitOrder = frontCount < 4 ? [0, 2, 3, 1, fav, alt, 5] : [5, fav, alt, 1, 2, 0];
      const seen = new Set();

      // Reserve enough gold for a small tier-1 town guard when rich and already strong
      let guardReserve = 0;
      if (leaveGuard && nextPlan.troops[0] === 0 && nextPlan.built[0] && vis.stock[0] >= 6 &&
          countSlotsNeeded(nextPlan.troops, foreignTotal) < maxTypes) {
        guardReserve = Math.min(12, vis.stock[0]) * catLocal[0].price;
      }

      for (const i of recruitOrder) {
        if (seen.has(i)) continue;
        seen.add(i);
        if (!nextPlan.built[i] || vis.stock[i] <= 0) continue;
        const isNewType = nextPlan.troops[i] === 0;
        if (isNewType && countSlotsNeeded(nextPlan.troops, foreignTotal) >= maxTypes) continue;
        const availGold = i === 0 ? gold : Math.max(0, gold - guardReserve);
        const maxByCap = MAX_STACK - nextPlan.troops[i];
        const maxByGold = Math.floor(availGold / catLocal[i].price);
        const buy = Math.min(vis.stock[i], maxByCap, maxByGold);
        if (buy > 0) {
          nextPlan.troops[i] += buy;
          gold -= buy * catLocal[i].price;
        }
      }
    }

    // 4. Garrison split
    let garrison;
    let foreignGarrison;
    if (!hasVisitor) {
      garrison = nextPlan.troops.slice();
      foreignGarrison = foreignTotal.slice();
      if (!E.validExchange(nextPlan.troops, garrison, foreignTotal, foreignGarrison, { slots, visitor: false })) {
        return null;
      }
    } else {
      const split = computeBestSplit(W, E, D, houseFaction, nextPlan.troops, foreignTotal, slots, leaveGuard);
      if (!split) return null;
      garrison = split.garrison;
      foreignGarrison = split.foreignGarrison;
    }

    // 5. Final cost & no-op check
    const visitGold = E.visitCost(vis, nextPlan, catLocal);
    if (visitGold === null || visitGold + hireCost > vis.gold) return null;

    const changedPlan = nextPlan.built.some((v, i) => v !== vis.plan.built[i]) ||
      nextPlan.expanded.some((v, i) => v !== vis.plan.expanded[i]) ||
      nextPlan.troops.some((v, i) => v !== vis.plan.troops[i]);
    const changedGarrison = hasVisitor && (
      !arraysEqual(garrison, gar.troops || zeros(6)) ||
      !arraysEqual(foreignGarrison, origForeign)
    );
    if (hires.length === 0 && !changedPlan && !changedGarrison) return null;

    return {
      type: 'town',
      pos: site.pos,
      plan: nextPlan,
      hires,
      garrison,
      foreignGarrison
    };
  }

  function isTownThreatened(w, W, E, D, town, side) {
    const defPower = townDefensePower(w, W, E, D, town);
    for (const e of w.heroes) {
      if (e.side === side) continue;
      if (W.distance(w, town.pos, e.pos) <= 6 && heroPower(w, W, E, D, e) * 1.1 >= defPower) {
        return e;
      }
    }
    return null;
  }

  function canShopAtCurrentTown(w, W, E, D, u, prof) {
    const site = W.siteAt(w, u.pos);
    if (!site || site.kind !== 'town' || site.owner !== w.side) return false;
    if (u.shopDay === w.day && u.shopTown === site.pos) return false;
    const urgent = Boolean(isTownThreatened(w, W, E, D, site, w.side));
    return Boolean(planTownOrder(w, W, E, D, site, prof, {
      isVisitor: true,
      visitorHero: u,
      allowHire: true,
      allowBuild: true,
      urgentDefense: urgent
    }));
  }

  function findReadyHero(w, W, E, D, party, current, prof) {
    for (const u of party) {
      if (u === current || u.resting) continue;
      if (u.moves > 0 || canShopAtCurrentTown(w, W, E, D, u, prof)) return u;
    }
    return null;
  }

  function tryRemoteTownOrder(w, W, E, D, prof) {
    const side = w.side;
    const myTowns = W.towns(w, side);
    if (!myTowns.length) return null;
    const party = W.party(w, side);
    const gold = (w.players[side] && w.players[side].gold) || 0;

    // 1. Recovery when only towns remain (no living heroes)
    if (party.length === 0) {
      const candidates = myTowns.slice().sort((a, b) => {
        const ra = W.rallyPoints(w, side, a.pos).length > 0 ? 1 : 0;
        const rb = W.rallyPoints(w, side, b.pos).length > 0 ? 1 : 0;
        if (ra !== rb) return rb - ra;
        return townDefensePower(w, W, E, D, b) - townDefensePower(w, W, E, D, a) || a.pos - b.pos;
      });
      for (const town of candidates) {
        const urgent = Boolean(isTownThreatened(w, W, E, D, town, side));
        const cmd = planTownOrder(w, W, E, D, town, prof, {
          recoveryOnly: true,
          allowHire: true,
          allowBuild: urgent,
          allowRemoteRecruit: urgent,
          urgentDefense: urgent
        });
        if (cmd) return cmd;
      }
      return null;
    }

    // 2. Emergency remote defense on any unvisited owned town under threat (skip hopeless fodder dumps when holding other towns)
    for (const town of myTowns) {
      if (W.heroAt(w, town.pos)) continue;
      const invader = isTownThreatened(w, W, E, D, town, side);
      if (!invader) continue;
      if (myTowns.length > 1 &&
          townDefensePower(w, W, E, D, town) + townReinforcePotential(w, W, E, D, town, gold) < heroPower(w, W, E, D, invader) * 0.45) {
        continue;
      }
      const cmd = planTownOrder(w, W, E, D, town, prof, {
        allowHire: false,
        allowBuild: true,
        allowRemoteRecruit: true,
        urgentDefense: true
      });
      if (cmd) return cmd;
    }

    // 3. Extra commander hire at a safe owned town with open rally points
    const enemyTowns = allTownSites(w).filter(v => v.owner !== null && v.owner !== side);
    const maxPower = party.reduce((m, u) => Math.max(m, heroPower(w, W, E, D, u)), 0);
    const hasUnbeatableTown = enemyTowns.some(t => townDefensePower(w, W, E, D, t) > maxPower * 0.95);
    const maxHeroes = effectiveMaxHeroes(prof, myTowns, enemyTowns, gold, hasUnbeatableTown);
    if (party.length < maxHeroes && gold >= 1450) {
      const candidates = myTowns.filter(t => !W.heroAt(w, t.pos) && W.rallyPoints(w, side, t.pos).length > 0);
      candidates.sort((a, b) => {
        const ta = isTownThreatened(w, W, E, D, a, side) ? 1 : 0;
        const tb = isTownThreatened(w, W, E, D, b, side) ? 1 : 0;
        if (ta !== tb) return ta - tb;
        const pa = townReinforcePotential(w, W, E, D, a, gold);
        const pb = townReinforcePotential(w, W, E, D, b, gold);
        if (Math.abs(pb - pa) > 200) return pb - pa;
        return W.rallyPoints(w, side, b.pos).length - W.rallyPoints(w, side, a.pos).length || a.pos - b.pos;
      });
      for (const town of candidates) {
        const cmd = planTownOrder(w, W, E, D, town, prof, {
          allowHire: true,
          allowBuild: false,
          allowRemoteRecruit: false,
          urgentDefense: false
        });
        if (cmd && cmd.hires.length > 0) return cmd;
      }
    }

    // 4. Keep reserves at distant gates before raiders come into sight.
    if (gold >= 1600) {
      for (const town of myTowns) {
        if (W.heroAt(w, town.pos)) continue;
        const heroNearby = party.some(u => W.distance(w, u.pos, town.pos) <= 3);
        if (heroNearby && gold < 4500) continue;
        const cmd = planTownOrder(w, W, E, D, town, prof, {
          allowHire: false,
          allowBuild: true,
          allowRemoteRecruit: Boolean(w.sight && !heroNearby && gold >= 5000 &&
            townDefensePower(w,W,E,D,town) < 3500),
          urgentDefense: false
        });
        if (cmd) return cmd;
      }
    }

    return null;
  }

  function townReinforcePotential(w, W, E, D, town, gold, hero) {
    const side = w.side;
    const vis = W.visit(w, side, town.pos);
    const gar = W.garrison(w, side, town.pos);
    if (!vis || !gar) return 0;
    const houseFaction = W.faction(town.house, w);
    const catLocal = W.catalogs && W.catalogs[houseFaction];
    if (!hero) {
      let might = armyStrength(W, E, D, houseFaction, gar.troops, 0) +
        armyStrength(W, E, D, houseFaction, gar.foreign, 6);
      if (!catLocal) return might;
      let g = gold;
      for (let i = 5; i >= 0; i--) {
        if (!vis.plan.built[i] || vis.stock[i] <= 0 || !catLocal[i]) continue;
        const buy = Math.min(vis.stock[i], Math.floor(g / catLocal[i].price));
        if (buy > 0) {
          might += buy * E.unitMight(catLocal[i]);
          g -= buy * catLocal[i].price;
        }
      }
      return might;
    }

    const slots = gar.slots || E.GARRISON_SLOTS || 4;
    const maxTypes = 6 + slots;
    const combined = new Map();
    const heroCounts = new Map();
    const heroMights = [];
    if (Array.isArray(hero.troops)) {
      for (let i = 0; i < hero.troops.length; i++) {
        const n = hero.troops[i] || 0;
        if (n <= 0) continue;
        const u = W.unit
          ? W.unit(hero.side, i, w)
          : { faction: rankFaction(D, W.faction(hero.side, w), i), slot: i % 6 };
        const key = u.faction * 6 + u.slot;
        heroCounts.set(key, (heroCounts.get(key) || 0) + n);
        combined.set(key, (combined.get(key) || 0) + n);
        const cat = W.catalogs && W.catalogs[u.faction];
        heroMights.push((cat && cat[u.slot]) ? n * E.unitMight(cat[u.slot]) : 0);
      }
    }
    heroMights.sort((a, b) => b - a);
    const heroMinStackMight = heroMights.length >= 6 ? heroMights[5] : 0;

    let might = 0;
    const addGarStack = (fac, slot, n) => {
      if (n <= 0) return;
      const key = fac * 6 + slot;
      const prevH = heroCounts.get(key) || 0;
      combined.set(key, (combined.get(key) || 0) + n);
      const cat = W.catalogs && W.catalogs[fac];
      const uMight = (cat && cat[slot]) ? E.unitMight(cat[slot]) : 0;
      if (prevH > 0) {
        might += Math.min(n, Math.max(0, MAX_STACK - prevH)) * uMight;
      } else if (heroMights.length < 6 || n * uMight > heroMinStackMight) {
        might += n * uMight;
      }
    };
    if (Array.isArray(gar.troops)) {
      for (let i = 0; i < 6 && i < gar.troops.length; i++) {
        addGarStack(houseFaction, i, gar.troops[i] || 0);
      }
    }
    if (Array.isArray(gar.foreign)) {
      for (let j = 0; j < gar.foreign.length; j++) {
        const n = gar.foreign[j] || 0;
        if (n > 0) addGarStack(rankFaction(D, houseFaction, 6 + j), j % 6, n);
      }
    }

    if (!catLocal) return might;
    let usedSlots = 0;
    for (const v of combined.values()) {
      if (v > 0) usedSlots += v > MAX_STACK ? 2 : 1;
    }
    let g = gold;
    for (let i = 5; i >= 0; i--) {
      if (!vis.plan.built[i] || vis.stock[i] <= 0 || !catLocal[i]) continue;
      const key = houseFaction * 6 + i;
      const existing = combined.get(key) || 0;
      if (existing === 0 && usedSlots >= maxTypes) continue;
      const cap = Math.max(0, MAX_STACK - existing);
      const buy = Math.min(vis.stock[i], cap, Math.floor(g / catLocal[i].price));
      if (buy > 0) {
        if (existing === 0) usedSlots++;
        combined.set(key, existing + buy);
        might += buy * E.unitMight(catLocal[i]);
        g -= buy * catLocal[i].price;
      }
    }
    return might;
  }

  function chooseHeroOrder(w, W, E, D, h, prof) {
    const side = w.side;
    const party = W.party(w, side);
    const myTowns = W.towns(w, side);
    const here = W.siteAt(w, h.pos);

    // 1. Visiting an owned town we haven't shopped at today
    if (here && here.kind === 'town' && here.owner === side &&
        !(h.shopDay === w.day && h.shopTown === here.pos)) {
      const urgent = Boolean(isTownThreatened(w, W, E, D, here, side));
      const cmd = planTownOrder(w, W, E, D, here, prof, {
        isVisitor: true,
        visitorHero: h,
        allowHire: true,
        allowBuild: true,
        urgentDefense: urgent
      });
      if (cmd) return cmd;
    }

    const done = () => {
      const ready = findReadyHero(w, W, E, D, party, h, prof);
      if (ready) return h.resting ? { type: 'select', id: ready.id } : { type: 'rest' };
      const remote = tryRemoteTownOrder(w, W, E, D, prof);
      if (remote) return remote;
      return { type: 'end' };
    };

    if (h.resting || h.moves <= 0) {
      const ready = findReadyHero(w, W, E, D, party, h, prof);
      if (ready) return { type: 'select', id: ready.id };
      const remote = tryRemoteTownOrder(w, W, E, D, prof);
      if (remote) return remote;
      return { type: 'end' };
    }

    const paths = W.routes(w, h);
    // A diagonal move can exceed the circular sight radius. Stop on the
    // last visible step and reassess newly uncovered guards and armies.
    function visibleStep(path) {
      const n = Math.min(h.moves, path.length);
      if (w.sight) for (let i = 0; i < n; i++) {
        if (!w.sight.visible(path[i])) return i;
      }
      return n;
    }
    const dist = pos => {
      const p = paths.get(pos);
      return p ? p.length : Infinity;
    };
    const legalTravel = to => to != null && to !== h.pos && (W.heroAt(w, to)?.side !== side);
    const go = dest => {
      if (!legalTravel(dest)) return null;
      const path = paths.get(dest);
      if (!path) return null;
      const cmd = w.sight ? {type:'travel',to:path[visibleStep(path)-1]} : W.orderTo(w, dest, paths);
      if (!cmd || cmd.type !== 'travel' || !legalTravel(cmd.to)) return null;
      return cmd;
    };

    const myPower = heroPower(w, W, E, D, h);
    const sortedParty = party.slice().sort((a, b) => heroPower(w, W, E, D, b) - heroPower(w, W, E, D, a) || a.id - b.id);
    const isMain = sortedParty[0] && sortedParty[0].id === h.id;
    const enemies = w.heroes.filter(u => u.side !== side);
    const allTowns = allTownSites(w);
    const enemyTowns = allTowns.filter(v => v.owner !== null && v.owner !== side);
    const neutralTowns = allTowns.filter(v => v.owner === null);
    const gold = (w.players[side] && w.players[side].gold) || 0;

    const timeRatio = Math.min(1, w.day / prof.limit);
    const maxEnemyTowns = enemyTowns.reduce((m, t) => Math.max(m, W.towns(w, t.owner).length), 0);
    const aheadInTowns = myTowns.length > maxEnemyTowns;
    const desperate = myTowns.length === 0 || (timeRatio >= 0.72 && !aheadInTowns);
    const latePress = timeRatio >= 0.65 && aheadInTowns && isMain;
    const heroMargin = desperate ? (isMain || myTowns.length === 0 ? 0.80 : 1.00)
      : latePress ? 0.88
      : (isMain ? prof.heroMargin : prof.scoutMargin);
    const townMargin = desperate ? (isMain || myTowns.length === 0 ? 0.85 : 1.00)
      : latePress ? 0.92
      : prof.townMargin;

    // Once an unlimited war outlasts the usual horizon, each banner slowly
    // accepts worse odds, so evenly matched rivals cannot wait forever.
    const resolve = Math.max(0.4, 1 - Math.max(0, w.day - prof.limit) / 250);
    const canBeatHero = e => myPower >= heroPower(w, W, E, D, e) * heroMargin * resolve;
    const canBeatTown = t => {
      const defP = townDefensePower(w, W, E, D, t);
      return defP === 0 || myPower >= defP * townMargin * resolve;
    };
    const canBeatGuard = site => !site.guard || myPower >= monsterStrength(E, D, site.guard) * prof.guardMargin;
    const canBeatShrine = () => (h.mana || 0) >= 5 && myPower >= shrineGuardPower(w, W, E, D, h) * prof.shrineMargin;

    // Map threatened owned towns
    const threats = [];
    for (const t of myTowns) {
      const invader = isTownThreatened(w, W, E, D, t, side);
      if (invader) threats.push({ town: t, invader });
    }

    // Immediate defense within 1 turn
    for (const th of threats) {
      const e = th.invader;
      if (dist(e.pos) <= h.moves && (canBeatHero(e) || (myTowns.length === 1 && isMain))) {
        const move = go(e.pos);
        if (move) return move;
      }
      if (!W.heroAt(w, th.town.pos) && dist(th.town.pos) <= h.moves &&
          myPower + townDefensePower(w, W, E, D, th.town) >= heroPower(w, W, E, D, e) * 0.92) {
        const move = go(th.town.pos);
        if (move) return move;
      }
    }

    // Immediate 1-turn capture of undefended or winnable enemy/neutral towns
    const nearTowns = [...enemyTowns, ...neutralTowns]
      .filter(t => dist(t.pos) <= h.moves && W.heroAt(w, t.pos)?.side !== side && canBeatTown(t))
      .sort((a, b) => {
        const ea = a.owner !== null ? 0 : 1;
        const eb = b.owner !== null ? 0 : 1;
        if (ea !== eb) return ea - eb;
        return townDefensePower(w, W, E, D, a) - townDefensePower(w, W, E, D, b) || dist(a.pos) - dist(b.pos);
      });
    const intercept = w.sight && enemies.find(e=>dist(e.pos)<=h.moves && canBeatHero(e) && heroPower(w,W,E,D,e)>=350);
    if (intercept) return go(intercept.pos);
    if (nearTowns.length) {
      const move = go(nearTowns[0].pos);
      if (move) return move;
    }

    // Immediate 1-turn advantageous duel (prioritize town-less enemies; avoid spawn-camping weak Watch captains when enemy towns are nearby)
    const nearFoes = enemies
      .filter(e => dist(e.pos) <= h.moves && canBeatHero(e))
      .filter(e => {
        const eTowns = W.towns(w, e.side).length;
        const ePower = heroPower(w, W, E, D, e);
        if (eTowns === 0 || ePower >= 350 || dist(e.pos) <= 2) return true;
        const threateningUndefended = myTowns.some(t => W.distance(w, t.pos, e.pos) <= 5 && townDefensePower(w, W, E, D, t) < ePower);
        if (threateningUndefended) return true;
        return !enemyTowns.some(t => canBeatTown(t) && dist(t.pos) <= h.moves * 2);
      })
      .sort((a, b) => {
        const ta = W.towns(w, a.side).length === 0 ? 0 : 1;
        const tb = W.towns(w, b.side).length === 0 ? 0 : 1;
        if (ta !== tb) return ta - tb;
        return dist(a.pos) - dist(b.pos);
      });
    if (nearFoes.length) {
      const move = go(nearFoes[0].pos);
      if (move) return move;
    }

    // Compute local danger zones from up to 3 nearby superior foes for scout/weak hero safety
    const superiorFoes = enemies
      .filter(e => !canBeatHero(e) && W.distance(w, h.pos, e.pos) <= ((W.leader(e)?.speed) || 5) + h.moves + 2)
      .sort((a, b) => W.distance(w, h.pos, a.pos) - W.distance(w, h.pos, b.pos))
      .slice(0, 3)
      .map(e => ({ r: W.routes(w, e), reach: (W.leader(e)?.speed) || 5 }));

    const isExposed = pos => superiorFoes.some(v => (v.r.get(pos)?.length ?? Infinity) <= v.reach);
    const safeOrderTo = dest => {
      if (!legalTravel(dest)) return null;
      const path = paths.get(dest);
      if (!path || !path.length) return null;
      for (let i = visibleStep(path) - 1; i >= 0; i--) {
        const step = path[i];
        if (!isExposed(step) && legalTravel(step)) return { type: 'travel', to: step };
      }
      return null;
    };

    // Multi-hero deconfliction for static sites and war targets
    const otherActiveFriends = party.filter(u => u !== h && !u.resting && u.moves > 0);
    const otherAllies = party.filter(u => u !== h);
    const deconflictPenalty = pos => {
      const myD = dist(pos);
      for (const u of otherActiveFriends) {
        const ud = W.distance(w, u.pos, pos);
        if (ud <= u.moves && ud < myD) return 28;
        if (ud + 2 < myD) return 14;
      }
      return 0;
    };
    const warDeconflictFactor = (pos, reqPower) => {
      if (enemyTowns.length + enemies.length <= 1) return 1;
      const myD = dist(pos);
      for (const u of otherAllies) {
        if (u.resting) continue;
        const uPower = heroPower(w, W, E, D, u);
        if (uPower < reqPower || uPower < myPower * 0.65) continue;
        const ud = W.distance(w, u.pos, pos);
        if (u.moves > 0 && ud <= u.moves && ud < myD) return 0.42;
        if (ud + 3 < myD) return 0.55;
      }
      return 1;
    };

    // Score all strategic candidates using positive hyperbolic distance decay so
    // distant objectives on 96x72 maps still attract decisive campaigns.
    const candidates = [];
    const addCandidate = (pos, value, decay, needsSafety) => {
      if (!legalTravel(pos)) return;
      const d = dist(pos);
      if (d === Infinity || value <= 0) return;
      const score = value / (1 + d * decay);
      candidates.push({ pos, score, needsSafety });
    };

    const hasUnbeatableTown = enemyTowns.some(t => !canBeatTown(t));
    const hasWinnableWarTarget = enemyTowns.some(t => dist(t.pos) < Infinity && canBeatTown(t)) ||
      enemies.some(e => dist(e.pos) < Infinity && canBeatHero(e));
    const hasRealWarTarget = enemyTowns.some(t => dist(t.pos) < Infinity && canBeatTown(t)) ||
      enemies.some(e => dist(e.pos) < Infinity && canBeatHero(e) &&
        (W.towns(w, e.side).length === 0 || heroPower(w, W, E, D, e) >= 350 || W.distance(w, h.pos, e.pos) <= h.moves * 2));

    // A. Neutral towns (high priority early or when townless; deprioritized for main hero in late-game push)
    for (const t of neutralTowns) {
      if (!canBeatTown(t)) continue;
      const d = dist(t.pos);
      if (d === Infinity) continue;
      let base = (myTowns.length === 0 ? 110 : 52) - townDefensePower(w, W, E, D, t) * 0.015 - deconflictPenalty(t.pos);
      if (isMain && myTowns.length >= 3 && (timeRatio >= 0.50 || hasWinnableWarTarget) && d > h.moves) {
        base *= 0.30;
      }
      addCandidate(t.pos, base, 0.14, false);
    }

    // B. Enemy towns
    for (const t of enemyTowns) {
      const canWin = canBeatTown(t);
      if (!canWin && !(desperate && isMain)) continue;
      const d = dist(t.pos);
      if (d === Infinity) continue;
      const ownerTowns = W.towns(w, t.owner).length;
      const defP = townDefensePower(w, W, E, D, t);
      let base = 66 + (ownerTowns === 1 ? 24 : ownerTowns === 2 ? 10 : 0) + (myTowns.length === 0 ? 50 : 0);
      if (defP === 0 && (timeRatio < 0.45 || myTowns.length <= 2)) base += 12;
      if (w.day < prof.launchDay) base *= 0.45;
      else base *= (1 + timeRatio * 1.1);
      if (!canWin) base *= 0.35;
      base *= warDeconflictFactor(t.pos, defP * townMargin);
      addCandidate(t.pos, Math.max(10, base - defP * 0.008), 0.06, !canWin);
    }

    // C. Enemy heroes
    const townlessMode = enemyTowns.length === 0;
    for (const e of enemies) {
      const canWin = canBeatHero(e);
      if (!canWin && !(desperate && isMain)) continue;
      const d = dist(e.pos);
      if (d === Infinity) continue;
      const eTowns = W.towns(w, e.side).length;
      const eParty = W.party(w, e.side).length;
      const ePower = heroPower(w, W, E, D, e);
      const threatening = myTowns.some(t => W.distance(w, t.pos, e.pos) <= 7);
      const isWeakCaptain = eTowns > 0 && ePower < 350;
      const decisiveLead = myTowns.length >= 2 && (myTowns.length > eTowns || (myTowns.length === eTowns && timeRatio >= 0.45)) && myPower >= ePower * 1.15;
      let base = isWeakCaptain ? 18 : 46;
      if (eTowns === 0) base += 75 + (eParty === 1 ? 35 : 0);
      if (townlessMode) base += 50;
      if (threatening && !isWeakCaptain) base += 36;
      // Press the advantage: hunt down dangerous enemy field armies instead of trading empty towns;
      // for weak Watch captains who still hold towns, take their towns first.
      const huntMode = canWin && !isWeakCaptain && (decisiveLead || (ePower >= 500 && myPower >= ePower * 1.25 && d <= h.moves * 2));
      if (huntMode) base += 55 + (eTowns <= 2 ? 25 : 0);
      if (w.day < prof.launchDay && !threatening) base *= 0.45;
      else base *= (1 + timeRatio * 0.95);
      if (!canWin) base *= 0.30;
      base *= warDeconflictFactor(e.pos, ePower * heroMargin);
      addCandidate(e.pos, base, huntMode ? 0.045 : 0.07, !canWin);
    }

    // D. Map sites (mines, chests, shrines, mills)
    const week = W.week(w);
    const earlyBias = w.day < prof.launchDay ? 1.25
      : (isMain && hasRealWarTarget && timeRatio >= 0.45 ? (gold >= 2000 ? 0.20 : 0.35) : 0.85);
    for (const v of w.sites) {
      if (v.spent || v.kind === 'town') continue;
      if (W.heroAt(w, v.pos)) continue;
      const d = dist(v.pos);
      if (d === Infinity) continue;
      if (v.kind === 'mine' && v.owner !== side) {
        if (!canBeatGuard(v)) continue;
        const base = ((v.owner != null ? 38 : 32) * earlyBias) - deconflictPenalty(v.pos);
        addCandidate(v.pos, base, 0.18, true);
      } else if (v.kind === 'chest') {
        if (!canBeatGuard(v)) continue;
        const base = ((gold < 1100 ? 30 : 24) * earlyBias) - deconflictPenalty(v.pos);
        addCandidate(v.pos, base, 0.20, true);
      } else if (v.kind === 'shrine') {
        if (prof.isEasy && myPower < shrineGuardPower(w, W, E, D, h) * 2.3) continue;
        if (!canBeatShrine()) continue;
        const base = (36 * earlyBias) - deconflictPenalty(v.pos);
        addCandidate(v.pos, base, 0.17, true);
      } else if (v.kind === 'mill' && (!v.visited || v.visited[side] !== week)) {
        if (d <= 2 || (!isMain && d <= 3)) {
          addCandidate(v.pos, 14 - deconflictPenalty(v.pos), 0.35, true);
        }
      }
    }

    // E. Reinforce at owned towns (pick up stocked armies when nearby, or when stalled against fortified towns)
    const hardestEnemyTownDef = enemyTowns.reduce((m, t) => Math.max(m, townDefensePower(w, W, E, D, t)), 0);
    for (const t of myTowns) {
      if (W.heroAt(w, t.pos)) continue;
      if (h.shopDay === w.day && h.shopTown === t.pos) continue;
      const d = dist(t.pos);
      if (d === Infinity) continue;
      const pot = townReinforcePotential(w, W, E, D, t, gold, h);
      if (pot < 120 && w.day > 1) continue;
      const nearbyPickup = d <= 3 && pot >= Math.max(300, myPower * 0.35);
      const stallReinforce = hasUnbeatableTown && pot >= Math.max(450, myPower * 0.35) &&
        (myPower + pot >= hardestEnemyTownDef * 0.65 || pot >= myPower * 0.55);
      if (w.sight && !nearbyPickup && !stallReinforce && myPower > 1200 && pot < myPower*0.5) continue;
      if (!nearbyPickup && !stallReinforce && hasRealWarTarget && w.day >= prof.launchDay && d > h.moves && myPower > 700) continue;
      let base = Math.min(34, pot / 18);
      if (w.day === 1) base += 28;
      if (!hasRealWarTarget) base += 18;
      if (nearbyPickup) base = Math.max(base, 95 + Math.min(80, pot / 15));
      else if (stallReinforce) base = Math.max(base, Math.min(125, 50 + pot / 25)) * warDeconflictFactor(t.pos, 0);
      addCandidate(t.pos, base, (nearbyPickup || stallReinforce) ? 0.08 : 0.22, true);
    }

    // Scout from reachable, known ground. Sample a ring within the
    // commander's sight to favour broad frontiers over small gaps.
    if (w.sight && (!hasRealWarTarget || !isMain && !enemyTowns.length)) {
      const {cols,rows} = W.board(w);
      const ring = [[5,0],[-5,0],[0,5],[0,-5],[3,4],[3,-4],[-3,4],[-3,-4],[4,3],[4,-3],[-4,3],[-4,-3]];
      const occupied = new Set([...w.sites.filter(t=>!t.spent),...w.heroes].map(t=>t.pos));
      let best = 0, goal;
      for (const pos of paths.keys()) {
        if (occupied.has(pos)) continue;
        const x = pos % cols, y = Math.floor(pos / cols);
        let gain = 0;
        for (const [dx,dy] of ring) {
          if (x+dx>=0 && x+dx<cols && y+dy>=0 && y+dy<rows && !w.sight.explored(pos+dy*cols+dx)) gain++;
        }
        if (!gain) continue;
        const spread = otherAllies.some(u=>W.distance(w,u.pos,pos)<5) ? 0.4 : 1;
        const road = w.sight.road(pos);
        const score = (12 + gain*6) * (road ? 1.6 : 1) * spread / (1 + dist(pos)*0.085);
        if (score>best) {best=score;goal=pos;}
      }
      if (goal!=null) addCandidate(goal, best * (isMain ? 1 : 1.45), 0, true);
    }

    candidates.sort((a, b) => b.score - a.score || dist(a.pos) - dist(b.pos) || a.pos - b.pos);

    for (const cand of candidates) {
      const move = (cand.needsSafety && superiorFoes.length > 0)
        ? safeOrderTo(cand.pos)
        : go(cand.pos);
      if (move) return move;
    }

    // If exposed to a superior foe, retreat toward an owned town or safe tile
    if (superiorFoes.length > 0 && isExposed(h.pos)) {
      const refPos = myTowns.length ? myTowns[0].pos : W.home(w, side);
      const safeTiles = [];
      for (const pos of paths.keys()) {
        if (pos === h.pos || !legalTravel(pos)) continue;
        const p = paths.get(pos);
        if (!p || p.length > h.moves) continue;
        if (!isExposed(pos)) safeTiles.push(pos);
      }
      if (safeTiles.length) {
        safeTiles.sort((a, b) => W.distance(w, a, refPos) - W.distance(w, b, refPos) || a - b);
        const move = go(safeTiles[0]);
        if (move) return move;
      }
    }

    // Late-game / idle fallback: press toward non-suicidal targets (or any target if desperate/safe)
    for (const cand of candidates) {
      const move = go(cand.pos);
      if (move && (!cand.needsSafety || desperate || superiorFoes.length === 0 || !isExposed(move.to))) {
        return move;
      }
    }

    return done();
  }

  function choose(w, W) {
    if (!W || !W.free(w)) return null;
    const { E, D } = getDeps();
    if (!E || !D) return { type: 'end' };

    const side = w.side;
    const prof = profileFor(w, W, side);
    const h = W.active(w);

    if (!h) {
      const remote = tryRemoteTownOrder(w, W, E, D, prof);
      return remote || { type: 'end' };
    }

    return chooseHeroOrder(w, W, E, D, h, prof) || { type: 'end' };
  }

  const api = { choose };
  root.BannerStrategy = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis);
