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

  function zeros6() {
    return [0, 0, 0, 0, 0, 0];
  }

  function sum6(a) {
    let total = 0;
    for (let i = 0; i < 6; i++) total += a[i] || 0;
    return total;
  }

  function countDistinctCombined(localArr, foreignArr) {
    let n = 0;
    for (let i = 0; i < 6; i++) {
      if ((localArr[i] || 0) > 0) n++;
      if ((foreignArr[i] || 0) > 0) n++;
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

  function heroTroopStrength(W, E, h) {
    if (!h || !Array.isArray(h.troops)) return 0;
    let sum = 0;
    for (let i = 0; i < h.troops.length; i++) {
      const n = h.troops[i] || 0;
      if (n <= 0) continue;
      const u = W.unit ? W.unit(h.side, i) : { faction: i < 6 ? W.faction(h.side) : 1 - W.faction(h.side), slot: i % 6 };
      const cat = W.catalogs[u.faction];
      if (cat && cat[u.slot]) sum += n * E.unitMight(cat[u.slot]);
    }
    return sum;
  }

  function heroPower(W, E, h) {
    const troopStr = heroTroopStrength(W, E, h);
    if (troopStr <= 0) return 0;
    const manaBonus = Math.min(troopStr * 0.65, Math.max(0, h.mana || 0) * 6);
    return troopStr + manaBonus;
  }

  function shrineGuardPower(W, E, h) {
    const foeFaction = 1 - W.faction(h.side);
    const counts = foeFaction === 0 ? [6, 4, 2, 0, 0, 0] : [8, 5, 3, 0, 0, 0];
    return arrayStrength(E, W.catalogs[foeFaction], counts);
  }

  function townDefensePower(w, W, E, D, site) {
    let power = 0;
    if (site.guard) power += monsterStrength(E, D, site.guard);
    if (site.owner != null) {
      const localFaction = W.faction(site.house);
      if (site.garrison) {
        power += arrayStrength(E, W.catalogs[localFaction], site.garrison);
        if (site.garrison.length > 6) {
          power += arrayStrength(E, W.catalogs[1 - localFaction], site.garrison.slice(6, 12));
        }
      }
      if (site.foreign) power += arrayStrength(E, W.catalogs[1 - localFaction], site.foreign);
      const defender = W.heroAt(w, site.pos);
      if (defender && defender.side === site.owner) power += heroPower(W, E, defender);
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

  function scoreOffer(W, E, offer, preferSpeed, house) {
    const cmdr = W.commanders && W.commanders[offer.id];
    const kind = cmdr ? cmdr.kind : 0;
    let retinueMight = 0;
    if (cmdr && Array.isArray(cmdr.troops)) {
      const sideForFaction = cmdr.side != null ? cmdr.side : (house != null ? house : 0);
      retinueMight = arrayStrength(E, W.catalogs[W.faction(sideForFaction)], cmdr.troops);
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

  function computeBestSplit(E, localTotal, foreignTotal, slots, catLocal, catOpposite, leaveGuard) {
    const stacks = [];
    let totalMight = 0;
    for (let i = 0; i < 6; i++) {
      if (localTotal[i] > 0) {
        const might = localTotal[i] * E.unitMight(catLocal[i]);
        totalMight += might;
        stacks.push({ isLocal: true, slot: i, count: localTotal[i], might });
      }
      if (foreignTotal[i] > 0) {
        const might = foreignTotal[i] * E.unitMight(catOpposite[i]);
        totalMight += might;
        stacks.push({ isLocal: false, slot: i, count: foreignTotal[i], might });
      }
    }
    if (!stacks.length) return null;
    stacks.sort((a, b) => b.might - a.might || b.slot - a.slot || (a.isLocal === b.isLocal ? 0 : a.isLocal ? -1 : 1));

    // When a rich, strong hero visits a town late-game, leave one cheap low-tier stack
    // as a garrison guard so weak raiders/Watch captains cannot flip the town for free.
    if (leaveGuard && stacks.length >= 4 && totalMight >= 3000) {
      const guardCandidate = stacks.find(s => s.slot === 0 && s.might <= totalMight * 0.08) ||
        stacks.find(s => s.slot === 1 && s.might <= totalMight * 0.08);
      if (guardCandidate) {
        const gLocal = zeros6();
        const gForeign = zeros6();
        let keptOnHero = 0;
        for (const s of stacks) {
          if (s === guardCandidate || keptOnHero >= 6) {
            if (s.isLocal) gLocal[s.slot] = s.count;
            else gForeign[s.slot] = s.count;
          } else {
            keptOnHero++;
            const spare = Math.max(0, s.count - MAX_STACK);
            if (s.isLocal) gLocal[s.slot] = spare;
            else gForeign[s.slot] = spare;
          }
        }
        if (E.validExchange(localTotal, gLocal, foreignTotal, gForeign, { slots, visitor: true })) {
          return { garrison: gLocal, foreignGarrison: gForeign };
        }
      }
    }

    const garrison = zeros6();
    const foreignGarrison = zeros6();
    // Visitor keeps top 6 stacks; remaining stacks stay in town garrison (up to slots).
    // A hero leads at most MAX_STACK of one type, so any excess stays behind too.
    for (let k = 0; k < stacks.length; k++) {
      const s = stacks[k];
      const left = k < 6 ? Math.max(0, s.count - MAX_STACK) : s.count;
      if (s.isLocal) garrison[s.slot] = left;
      else foreignGarrison[s.slot] = left;
    }
    if (!E.validExchange(localTotal, garrison, foreignTotal, foreignGarrison, { slots, visitor: true })) {
      return null;
    }
    return { garrison, foreignGarrison };
  }

  function arraysEqual6(a, b) {
    for (let i = 0; i < 6; i++) if ((a[i] || 0) !== (b[i] || 0)) return false;
    return true;
  }

  function planTownOrder(w, W, E, D, site, prof, opts) {
    const side = w.side;
    const vis = W.visit(w, side, site.pos);
    const gar = W.garrison(w, side, site.pos);
    const points = W.rallyPoints(w, side, site.pos);
    const offers = W.offers(w, side, site.pos);
    if (!vis || !gar) return null;

    const houseFaction = W.faction(site.house);
    const catLocal = W.catalogs[houseFaction];
    const catOpposite = W.catalogs[1 - houseFaction];
    const hasVisitor = Boolean(gar.visitor);
    const slots = gar.slots || E.GARRISON_SLOTS || 4;

    const nextPlan = {
      built: vis.plan.built.slice(),
      expanded: vis.plan.expanded.slice(),
      troops: vis.plan.troops.slice()
    };
    const origForeign = gar.foreign ? gar.foreign.slice() : zeros6();
    const visitorForeign = (gar.visitor && gar.visitor.foreign) ? gar.visitor.foreign : zeros6();
    const foreignTotal = Array.from({ length: 6 }, (_, i) => (origForeign[i] || 0) + (visitorForeign[i] || 0));

    let gold = vis.gold;
    const hires = [];
    let hireCost = 0;

    // 1. Commander hiring
    const party = W.party(w, side);
    const myTowns = W.towns(w, side);
    const enemyTowns = allTownSites(w).filter(v => v.owner !== null && v.owner !== side);
    const maxPower = party.reduce((m, u) => Math.max(m, heroPower(W, E, u)), 0);
    const hasUnbeatableTown = enemyTowns.some(t => townDefensePower(w, W, E, D, t) > maxPower * 0.95);
    const maxHeroes = effectiveMaxHeroes(prof, myTowns, enemyTowns, gold, hasUnbeatableTown);
    const availableOffers = (offers || []).filter(o => !o.unavailable && o.cost <= gold);
    if (points.length > 0 && availableOffers.length > 0) {
      if (opts.recoveryOnly) {
        const sorted = availableOffers.slice().sort((a, b) =>
          scoreOffer(W, E, b, !opts.urgentDefense, site.house) - scoreOffer(W, E, a, !opts.urgentDefense, site.house) || a.id - b.id);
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
            affordable.sort((a, b) => scoreOffer(W, E, b, true, site.house) - scoreOffer(W, E, a, true, site.house) || a.id - b.id);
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
    const visitorMight = opts.visitorHero ? heroTroopStrength(W, E, opts.visitorHero) : 0;
    const leaveGuard = Boolean(hasVisitor && !opts.recoveryOnly && !opts.urgentDefense &&
      w.day >= 6 && visitorMight >= 2500 && gold >= 2200 && (w.sight || w.heroes.some(e => e.side !== side)));
    if (shouldRecruit) {
      const maxTypes = hasVisitor ? (6 + slots) : slots;
      const frontCount = nextPlan.troops[0] + nextPlan.troops[2] + nextPlan.troops[3] +
        foreignTotal[0] + foreignTotal[2] + foreignTotal[3];
      const fav = prof.favoredSlot;
      const alt = fav === 3 ? 4 : 3;
      const recruitOrder = frontCount < 4 ? [0, 2, 3, 1, fav, alt, 5] : [5, fav, alt, 1, 2, 0];
      const seen = new Set();

      // Reserve enough gold for a small tier-1 town guard when rich and already strong
      let guardReserve = 0;
      if (leaveGuard && nextPlan.troops[0] === 0 && nextPlan.built[0] && vis.stock[0] >= 6 &&
          countDistinctCombined(nextPlan.troops, foreignTotal) < maxTypes) {
        guardReserve = Math.min(12, vis.stock[0]) * catLocal[0].price;
      }

      for (const i of recruitOrder) {
        if (seen.has(i)) continue;
        seen.add(i);
        if (!nextPlan.built[i] || vis.stock[i] <= 0) continue;
        const isNewType = nextPlan.troops[i] === 0;
        if (isNewType && countDistinctCombined(nextPlan.troops, foreignTotal) >= maxTypes) continue;
        const availGold = i === 0 ? gold : Math.max(0, gold - guardReserve);
        const maxByCap = 999 - nextPlan.troops[i];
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
      const split = computeBestSplit(E, nextPlan.troops, foreignTotal, slots, catLocal, catOpposite, leaveGuard);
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
      !arraysEqual6(garrison, gar.troops || zeros6()) ||
      !arraysEqual6(foreignGarrison, origForeign)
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
      if (W.distance(w, town.pos, e.pos) <= 6 && heroPower(W, E, e) * 1.1 >= defPower) {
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
          townDefensePower(w, W, E, D, town) + townReinforcePotential(w, W, E, town, gold) < heroPower(W, E, invader) * 0.45) {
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
    const maxPower = party.reduce((m, u) => Math.max(m, heroPower(W, E, u)), 0);
    const hasUnbeatableTown = enemyTowns.some(t => townDefensePower(w, W, E, D, t) > maxPower * 0.95);
    const maxHeroes = effectiveMaxHeroes(prof, myTowns, enemyTowns, gold, hasUnbeatableTown);
    if (party.length < maxHeroes && gold >= 1450) {
      const candidates = myTowns.filter(t => !W.heroAt(w, t.pos) && W.rallyPoints(w, side, t.pos).length > 0);
      candidates.sort((a, b) => {
        const ta = isTownThreatened(w, W, E, D, a, side) ? 1 : 0;
        const tb = isTownThreatened(w, W, E, D, b, side) ? 1 : 0;
        if (ta !== tb) return ta - tb;
        const pa = townReinforcePotential(w, W, E, a, gold);
        const pb = townReinforcePotential(w, W, E, b, gold);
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

  function townReinforcePotential(w, W, E, town, gold) {
    const side = w.side;
    const vis = W.visit(w, side, town.pos);
    const gar = W.garrison(w, side, town.pos);
    if (!vis || !gar) return 0;
    const houseFaction = W.faction(town.house);
    const catLocal = W.catalogs[houseFaction];
    const catOpposite = W.catalogs[1 - houseFaction];
    let might = arrayStrength(E, catLocal, gar.troops) + arrayStrength(E, catOpposite, gar.foreign);
    let g = gold;
    for (let i = 5; i >= 0; i--) {
      if (!vis.plan.built[i] || vis.stock[i] <= 0) continue;
      const buy = Math.min(vis.stock[i], Math.floor(g / catLocal[i].price));
      if (buy > 0) {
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

    const myPower = heroPower(W, E, h);
    const sortedParty = party.slice().sort((a, b) => heroPower(W, E, b) - heroPower(W, E, a) || a.id - b.id);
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
    const canBeatHero = e => myPower >= heroPower(W, E, e) * heroMargin * resolve;
    const canBeatTown = t => {
      const defP = townDefensePower(w, W, E, D, t);
      return defP === 0 || myPower >= defP * townMargin * resolve;
    };
    const canBeatGuard = site => !site.guard || myPower >= monsterStrength(E, D, site.guard) * prof.guardMargin;
    const canBeatShrine = () => (h.mana || 0) >= 5 && myPower >= shrineGuardPower(W, E, h) * prof.shrineMargin;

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
          myPower + townDefensePower(w, W, E, D, th.town) >= heroPower(W, E, e) * 0.92) {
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
    const intercept = w.sight && enemies.find(e=>dist(e.pos)<=h.moves && canBeatHero(e) && heroPower(W,E,e)>=350);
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
        const ePower = heroPower(W, E, e);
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
        const uPower = heroPower(W, E, u);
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
        (W.towns(w, e.side).length === 0 || heroPower(W, E, e) >= 350 || W.distance(w, h.pos, e.pos) <= h.moves * 2));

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
      const ePower = heroPower(W, E, e);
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
        if (prof.isEasy && myPower < shrineGuardPower(W, E, h) * 2.3) continue;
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
      const pot = townReinforcePotential(w, W, E, t, gold);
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
