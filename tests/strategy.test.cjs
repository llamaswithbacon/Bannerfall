'use strict';
// Run: node --test Bannerfall/tests/strategy.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const D = require(path.join(__dirname, '..', 'src', 'data.js'));
const R = require(path.join(__dirname, '..', 'src', 'engine.js'));
require(path.join(__dirname, '..', 'src', 'town.js'));
const E = globalThis.BannerTown.economy;
const AI = require(path.join(__dirname, '..', 'src', 'ai.js'));
const Realms = require(path.join(__dirname, '..', 'src', 'realms.js'));
const Strategy = require(path.join(__dirname, '..', 'src', 'strategy.js'));

/* ------------------------------------------------------------------ */
/* Contract-compliant World simulator matching the new world contract  */
/* ------------------------------------------------------------------ */

function createContractWorld() {
  const catalogs = D.units.map(a => E.makeCatalog(a));
  const COLS = 25, ROWS = 16, MOVES = 5, BASE_GOLD = 500, MINE_GOLD = 250;
  const tile = (x, y) => y * COLS + x;
  const col = t => t % COLS;
  const row = t => Math.floor(t / COLS);
  const mirror = t => tile(COLS - 1 - col(t), row(t));
  const zeros6 = () => [0, 0, 0, 0, 0, 0];
  const zeros12 = () => Array(12).fill(0);

  // Build 2-player Vale board (same geometry as world.js)
  const trees = [
    [0,1,2,3,4,5,6,7,8,9,10,11,12],
    [0,1,2,3,4,5,6,7,8,9,10,11,12],
    [0,1,2,3,4,6,7,8,9,10,11,12],
    [0,1,2,6,7,10,11,12],
    [0,1,2],
    [0,9,10,11,12],
    [2,3,4,8,9,10,11,12],
    [2,3,4,8,9,12],
    [0,12],
    [0,10,11,12],
    [0,1,12],
    [0,1],
    [0,1,2,3,4,9,10,11,12],
    [0,1,2,3,4,5,6,7,8,9,10,11,12],
    [0,1,2,3,4,5,6,7,8,9,10,11,12],
    [0,1,2,3,4,5,6,7,8,9,10,11,12]
  ];
  const tiles = [];
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      if (!trees[y].includes(Math.min(x, COLS - 1 - x))) tiles.push(tile(x, y));
    }
  }
  const passable = new Set(tiles);
  const neighbors = [];
  for (const t of tiles) {
    const x = col(t), y = row(t);
    neighbors[t] = [];
    for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]]) {
      const next = tile(x + dx, y + dy);
      if (x + dx < 0 || x + dx >= COLS || !passable.has(next)) continue;
      if (dx && dy && (!passable.has(tile(x + dx, y)) || !passable.has(tile(x, y + dy)))) continue;
      neighbors[t].push(next);
    }
  }
  const west = neighbors.map((_, i) => neighbors[mirror(i)].map(mirror));
  const homes = [tile(3, 8), tile(21, 8)];
  const landmarks = [
    ['town', 3, 8], ['mine', 8, 4], ['shrine', 9, 8], ['mill', 7, 12],
    ['chest', 5, 4], ['chest', 3, 10], ['chest', 10, 11]
  ].flatMap(([kind, x, y]) => [0, 1].map(side => ({
    kind, pos: tile(side ? COLS - 1 - x : x, y), homeSide: side, owner: kind === 'town' ? side : null,
    spent: false, visited: [0, 0]
  })));
  const vale = {
    id: 'vale', name: 'The Shattered Vale', players: 2, cols: COLS, rows: ROWS, biome: 'verdant',
    homes, tiles, passable, neighbors, sites: landmarks, starts: [tile(6, 8), tile(18, 8)]
  };

  const houses = [
    ['Dawnspire', '#67c8ff', 'Lady Elara', 'Sir Garran', 'Nerys'],
    ['Hollow Court', '#d3a1ff', 'Lord Vael', 'Lady Vesper', 'Malrec'],
    ['Briarwatch', '#7dec8d', 'Dame Rowan', 'Sir Merek', 'Ivara'],
    ['Ember Crown', '#ff806e', 'Lord Varric', 'Lady Cindra', 'Orren'],
    ['Goldhaven', '#ffcc56', 'Queen Sola', 'Sir Tobin', 'Liora'],
    ['Mistveil', '#62ebe0', 'Lord Thalen', 'Lady Syra', 'Amon'],
    ['Roseguard', '#ff95c1', 'Dame Amara', 'Sir Lucan', 'Fenra'],
    ['Iron March', '#e7e7e2', 'Duke Corven', 'Lady Nera', 'Veyr']
  ];
  const faction = side => side % 2;
  const officerId = (side, kind) => side < 2 ? kind * 2 + side : side * 3 + kind;
  const commanders = [];
  houses.forEach(([, , ...names], side) => {
    const f = faction(side);
    for (const [kind, person] of names.entries()) {
      const id = officerId(side, kind);
      const key = ['elara', 'vael', 'garran', 'vesper', 'nerys', 'malrec'][2 * kind + f];
      const title = kind === 1 ? 'Pathfinder' : kind === 2 ? 'Spellweaver' : f ? 'Dread Sovereign' : 'High Marshal';
      const troops = kind === 1 ? (f ? [7, 0, 3, 0, 0, 0] : [5, 0, 2, 0, 0, 0]) : (f ? [0, 5, 0, 0, 3, 0] : [0, 4, 0, 0, 2, 0]);
      commanders[id] = {
        id, side, kind, name: person, key, title,
        portrait: `assets/portraits/${side < 2 ? key : 'officer-' + id}.webp`,
        troops, speed: MOVES + (kind === 1 ? 2 : 0), mana: D.maxMana + (kind === 2 ? 5 : 0),
        cost: kind === 0 ? 1000 : kind === 1 ? 1100 : 1300
      };
    }
  });

  const mapFor = id => (id && id !== 'vale') ? Realms.get(id) : vale;
  const board = w => mapFor(w.config.realm);
  const week = w => Math.floor((w.day - 1) / 7) + 1;
  const limit = w => w.players.length === 2 ? 42 : w.players.length === 4 ? 70 : 112;
  const seats = n => Array.from({ length: n }, (_, i) => i);
  const living = w => seats(w.players.length).filter(i => !w.players[i].defeated);
  const party = (w, side = w.side) => w.heroes.filter(h => h.side === side);
  const byId = (w, id) => w.heroes.find(h => h.id === id);
  const active = (w, side = w.side) => byId(w, w.players[side]?.selected) || party(w, side)[0];
  const leader = h => commanders[h.id];
  const heroAt = (w, t) => w.heroes.find(h => h.pos === t);
  const siteAt = (w, t) => w.sites.find(v => v.pos === t && !v.spent);
  const towns = (w, side = w.side) => w.sites.filter(v => !v.spent && v.kind === 'town' && v.owner === side);
  const home = (w, side = w.side) => towns(w, side)[0]?.pos ?? board(w).homes[side];
  const free = w => Boolean(w && w.winner === null && !w.encounter);
  const distance = (w, a, b) => {
    const cols = board(w).cols;
    return Math.max(Math.abs((a % cols) - (b % cols)), Math.abs(Math.floor(a / cols) - Math.floor(b / cols)));
  };
  const unit = (side, i) => ({
    side,
    faction: i < 6 ? faction(side) : 1 - faction(side),
    slot: i % 6
  });
  const capacity = h => leader(h).mana + (h.relics || 0) * 4;

  function to12(side, local6) {
    const t = zeros12();
    for (let i = 0; i < 6; i++) t[i] = local6[i] || 0;
    return t;
  }

  function splitHeroForHouse(h, house) {
    const houseFaction = faction(house);
    const heroFaction = faction(h.side);
    const local = zeros6();
    const foreign = zeros6();
    const same = houseFaction === heroFaction;
    for (let i = 0; i < 6; i++) {
      const a = h.troops[i] || 0;
      const b = h.troops[i + 6] || 0;
      if (same) { local[i] = a; foreign[i] = b; }
      else { local[i] = b; foreign[i] = a; }
    }
    return { local, foreign };
  }

  function applySplitToHero(h, house, local, foreign) {
    const houseFaction = faction(house);
    const heroFaction = faction(h.side);
    const same = houseFaction === heroFaction;
    const next = zeros12();
    for (let i = 0; i < 6; i++) {
      if (same) { next[i] = local[i]; next[i + 6] = foreign[i]; }
      else { next[i] = foreign[i]; next[i + 6] = local[i]; }
    }
    h.troops = next;
  }

  function makeTownSite(base, house, owner) {
    const plan = E.newState();
    const stock = D.units[faction(house)].map(d => d.count);
    for (let i = 0; i < 3; i++) {
      plan.built[i] = true;
      if (owner != null) {
        const take = Math.ceil(stock[i] / 2);
        stock[i] -= take;
      }
    }
    return {
      ...base,
      house,
      owner,
      spent: false,
      built: plan.built,
      expanded: plan.expanded,
      stock,
      builtToday: false,
      garrison: zeros6(),
      foreign: zeros6()
    };
  }

  function hire(id, pos, localTroops) {
    const info = commanders[id];
    const troops = to12(info.side, localTroops || info.troops);
    return {
      id, side: info.side, pos, troops, moves: info.speed,
      mana: info.mana, relics: 0, shopDay: 0, shopTown: null, resting: false
    };
  }

  function create(cfg = {}) {
    const map = mapFor(cfg.realm || 'vale');
    const difficulty = cfg.difficulty || 'normal';
    const seed = (cfg.seed >>> 0) || 1;
    const players = [];
    const heroes = [];
    const sites = map.sites.map(v => {
      if (v.kind === 'town') {
        const owner = v.owner != null ? v.owner : null;
        const house = v.house != null ? v.house : (v.homeSide != null ? v.homeSide : 0);
        return makeTownSite({ ...v, visited: Array(map.players).fill(0) }, house, owner);
      }
      return { ...v, spent: false, visited: Array(map.players).fill(0) };
    });

    for (const side of seats(map.players)) {
      const id = officerId(side, 0);
      const stock = D.units[faction(side)].map(d => d.count);
      const startTroops = zeros6();
      for (let i = 0; i < 3; i++) startTroops[i] = Math.ceil(stock[i] / 2);
      players.push({ selected: id, gold: 2400, enlisted: [id], retreated: [], defeated: false });
      heroes.push(hire(id, map.starts[side], startTroops));
    }

    const w = {
      version: 3,
      config: { world: true, realm: map.id, difficulty, seed, mode: 'solo', human: 0, humans: [], map: cfg.map || 'sungate', first: cfg.first || 0 },
      day: 1,
      side: cfg.first || 0,
      actions: 0,
      heroes,
      players,
      sites,
      encounter: null,
      winner: null,
      reason: '',
      history: []
    };

    // Place guards on some chests/mines
    const chestTypes = { vale: [3, 0], crossroads: [1, 3], frostlake: [3, 2], cinders: [1, 5], eightrealms: [3, 1, 4, 2] };
    const mineTypes = { crossroads: [0, 4], frostlake: [2, 3], cinders: [5, 0], eightrealms: [4, 0, 5, 2] };
    const small = map.players === 2;
    for (const side of seats(map.players)) {
      const sideSites = w.sites.filter(v => v.homeSide === side);
      const chests = sideSites.filter(v => v.kind === 'chest');
      const mines = sideSites.filter(v => v.kind === 'mine');
      const ct = chestTypes[map.id] || [3, 0];
      const mt = mineTypes[map.id] || [0, 4];
      const place = (v, slot, strong) => {
        if (!v || v.spent || v.owner != null || heroAt(w, v.pos)) return;
        const pack = zeros6();
        pack[slot] = strong ? D.monsters[slot].count : [2, 5, 2, 4, 3, 1][slot];
        v.guard = pack;
      };
      if (small && chests[0]) place(chests[0], ct[0], false);
      if (chests[2]) place(chests[2], ct[small ? 1 : side % ct.length], false);
      if (!small) for (let i = 1; i < mines.length; i++) place(mines[i], mt[(side + i - 1) % mt.length], true);
    }
    return w;
  }

  function visit(w, side = w.side, pos = home(w, side)) {
    const site = siteAt(w, pos);
    if (!site || site.kind !== 'town' || site.owner !== side) return null;
    const h = heroAt(w, pos);
    const vis = h && h.side === side ? h : null;
    const visSplit = vis ? splitHeroForHouse(vis, site.house) : { local: zeros6(), foreign: zeros6() };
    const troops = site.garrison.map((n, i) => n + visSplit.local[i]);
    return {
      gold: w.players[side].gold,
      day: w.day,
      stock: site.stock.slice(),
      plan: { built: site.built.slice(), expanded: site.expanded.slice(), troops },
      builtToday: site.builtToday
    };
  }

  function garrison(w, side = w.side, pos = home(w, side)) {
    const site = siteAt(w, pos);
    if (!site || site.kind !== 'town' || site.owner !== side) return null;
    const h = heroAt(w, pos);
    const vis = h && h.side === side ? h : null;
    let visitor = null;
    if (vis) {
      const sp = splitHeroForHouse(vis, site.house);
      visitor = {
        id: vis.id,
        name: leader(vis).name,
        portrait: leader(vis).portrait,
        troops: sp.local,
        foreign: sp.foreign
      };
    }
    return {
      slots: E.GARRISON_SLOTS,
      troops: site.garrison.slice(),
      foreign: (site.foreign || zeros6()).slice(),
      visitor
    };
  }

  function rallyPoints(w, side = w.side, pos = home(w, side)) {
    const map = board(w);
    if (!map.neighbors[pos]) return [];
    return map.neighbors[pos].filter(t => !heroAt(w, t) && !siteAt(w, t));
  }

  function offers(w, side = w.side, pos = home(w, side)) {
    const p = w.players[side];
    const points = rallyPoints(w, side, pos);
    const out = [];
    for (const c of commanders) {
      if (!c || c.side !== side || c.kind === 0) continue;
      out.push({
        id: c.id,
        name: c.name,
        title: c.title,
        portrait: c.portrait,
        cost: c.cost,
        unavailable: byId(w, c.id) ? 'Already in field' : p.enlisted.includes(c.id) ? 'Fallen' : !points.length ? 'Blocked' : ''
      });
    }
    return out;
  }

  function routes(w, h = active(w)) {
    const map = board(w);
    if (!h) return new Map();
    const stops = new Set([
      ...w.heroes.map(u => u.pos),
      ...w.sites.filter(v => !v.spent && (v.kind === 'town' || v.kind === 'shrine' || v.guard)).map(v => v.pos)
    ]);
    const links = map === vale && h.side === 1 ? west : map.neighbors;
    const prev = new Int32Array(map.cols * map.rows).fill(-1);
    const queue = [h.pos];
    prev[h.pos] = h.pos;
    for (let i = 0; i < queue.length; i++) {
      const t = queue[i];
      if (t !== h.pos && stops.has(t)) continue;
      for (const n of links[t]) {
        if (prev[n] !== -1) continue;
        prev[n] = t;
        queue.push(n);
      }
    }
    function has(t) { return Number.isInteger(t) && prev[t] >= 0; }
    function get(t) {
      if (!has(t)) return;
      const path = [];
      while (t !== h.pos) { path.push(t); t = prev[t]; }
      return path.reverse();
    }
    return {
      has, get, size: queue.length,
      keys: () => queue.values(),
      *values() { for (const t of queue) yield get(t); },
      *[Symbol.iterator]() { for (const t of queue) yield [t, get(t)]; }
    };
  }

  function orderTo(w, dest, paths = routes(w)) {
    const h = active(w);
    if (!h || h.moves === 0) return null;
    const path = paths.get(dest);
    if (!path?.length) return null;
    return { type: 'travel', to: path[Math.min(h.moves, path.length) - 1] };
  }

  function checkElimination(w, side) {
    const p = w.players[side];
    if (!p || p.defeated) return;
    if (party(w, side).length === 0 && towns(w, side).length === 0) {
      p.defeated = true;
      p.selected = null;
      const alive = living(w);
      if (alive.length === 1) { w.winner = alive[0]; w.reason = 'elimination'; }
    }
  }

  function nextTurn(w) {
    let dawn = false;
    do {
      w.side = (w.side + 1) % w.players.length;
      if (w.side === w.config.first) dawn = true;
    } while (w.players[w.side].defeated);
    const expired = dawn && w.day >= limit(w);
    if (dawn && !expired) {
      w.day++;
      const growth = (w.day - 1) % 7 === 0;
      for (const [side, p] of w.players.entries()) {
        if (p.defeated) continue;
        const ownedTowns = towns(w, side);
        const mines = w.sites.filter(v => !v.spent && v.kind === 'mine' && v.owner === side).length;
        p.gold += (ownedTowns.length ? BASE_GOLD * ownedTowns.length : 0) + mines * MINE_GOLD;
        for (const t of ownedTowns) {
          t.builtToday = false;
          if (growth) {
            const cat = catalogs[faction(t.house)];
            t.stock = t.stock.map((n, i) => n + E.weeklyGrowth(cat, i, t.expanded[i]));
          }
        }
      }
      for (const h of w.heroes) h.mana = Math.min(capacity(h), h.mana + 2);
    }
    for (const h of party(w)) { h.moves = leader(h).speed; h.resting = false; }
    if (w.winner === null && expired) { w.winner = w.players.length; w.reason = 'draw'; }
    return [{ type: 'turn', side: w.side }];
  }

  function commitTown(w, cmd) {
    const side = w.side, p = w.players[side];
    const site = siteAt(w, cmd.pos);
    if (!site || site.kind !== 'town' || site.owner !== side) return null;
    const h = heroAt(w, site.pos);
    const vis = h && h.side === side ? h : null;
    const before = visit(w, side, site.pos);
    const cat = catalogs[faction(site.house)];
    let cost = E.visitCost(before, cmd.plan, cat);
    if (cost === null || cmd.plan.troops.some(n => n > 999)) return null;

    const garInfo = garrison(w, side, site.pos);
    const foreignTotal = garInfo.foreign.map((n, i) => n + (garInfo.visitor ? garInfo.visitor.foreign[i] : 0));
    const reserve = cmd.garrison === undefined ? (vis ? site.garrison.slice() : cmd.plan.troops.slice()) : cmd.garrison;
    const foreignReserve = cmd.foreignGarrison === undefined ? (vis ? garInfo.foreign.slice() : foreignTotal.slice()) : cmd.foreignGarrison;
    if (!E.validExchange(cmd.plan.troops, reserve, foreignTotal, foreignReserve, { slots: garInfo.slots, visitor: !!vis })) {
      return null;
    }

    const hires = cmd.hires ?? [];
    const points = rallyPoints(w, side, site.pos);
    if (!Array.isArray(hires) || hires.length > 3 || hires.length > points.length || new Set(hires).size !== hires.length) return null;
    const availOffers = offers(w, side, site.pos);
    for (const id of hires) {
      const o = availOffers.find(c => c.id === id);
      if (!o || o.unavailable) return null;
      cost += o.cost;
    }
    if (cost > p.gold) return null;

    const built = cmd.plan.built.some((v, i) => v !== site.built[i] || cmd.plan.expanded[i] !== site.expanded[i]);
    for (let i = 0; i < 6; i++) site.stock[i] -= (cmd.plan.troops[i] - before.plan.troops[i]);
    site.builtToday ||= built;
    site.built = cmd.plan.built.slice();
    site.expanded = cmd.plan.expanded.slice();
    site.garrison = reserve.slice();
    site.foreign = foreignReserve.slice();
    p.gold -= cost;

    if (vis) {
      vis.shopDay = w.day;
      vis.shopTown = site.pos;
      const heroLocal = E.heroTroops(cmd.plan.troops, reserve);
      const heroForeign = E.heroTroops(foreignTotal, foreignReserve);
      applySplitToHero(vis, site.house, heroLocal, heroForeign);
    }

    for (const [i, id] of hires.entries()) {
      const hero = hire(id, points[i]);
      p.enlisted.push(id);
      w.heroes.push(hero);
      p.selected ??= id;
    }
    return [{ type: 'town', pos: site.pos }];
  }

  function dealWithSite(w, h, site) {
    const side = h.side;
    if (site.kind === 'chest') {
      site.spent = true;
      w.players[side].gold += 550;
    } else if (site.kind === 'mine') {
      site.owner = side;
    } else if (site.kind === 'mill' && site.visited[side] !== week(w)) {
      site.visited[side] = week(w);
      h.moves += 3;
    } else if (site.kind === 'town') {
      if (site.owner !== side) {
        const prevOwner = site.owner;
        site.owner = side;
        if (prevOwner != null) checkElimination(w, prevOwner);
      }
      h.mana = capacity(h);
    }
  }

  function act(w, cmd) {
    if (!free(w) || !cmd || typeof cmd !== 'object') return null;
    const side = w.side, h = active(w), p = w.players[side];
    if (!h && !['end', 'town'].includes(cmd.type)) return null;
    let events = null;

    if (cmd.type === 'end') {
      events = nextTurn(w);
    } else if (cmd.type === 'select') {
      const selected = byId(w, cmd.id);
      if (!selected || selected.side !== side || selected === h) return null;
      p.selected = selected.id;
      events = [{ type: 'select', id: selected.id }];
    } else if (cmd.type === 'rest') {
      if (h.resting) return null;
      h.resting = true;
      events = [{ type: 'rest' }];
    } else if (cmd.type === 'town') {
      events = commitTown(w, cmd);
    } else if (cmd.type === 'travel') {
      const path = routes(w, h).get(cmd.to);
      const target = heroAt(w, cmd.to);
      if (!path?.length || path.length > h.moves || target?.side === side) return null;
      events = [{ type: 'travel', to: cmd.to }];
      for (const t of path) {
        h.moves--;
        const site = siteAt(w, t);
        if (target && t === target.pos) {
          w.encounter = { kind: 'duel', side, pos: t, attackerId: h.id, defenderId: target.id };
          break;
        }
        if (site?.kind === 'town' && site.owner !== side &&
            (site.guard?.some(Boolean) || site.garrison.some(Boolean) || site.foreign?.some(Boolean))) {
          w.encounter = { kind: 'town', side, pos: t, attackerId: h.id };
          break;
        }
        if (site?.kind === 'shrine' || site?.guard) {
          w.encounter = { kind: site.guard ? 'monster' : 'shrine', side, pos: t, attackerId: h.id };
          break;
        }
        h.pos = t;
        if (site) dealWithSite(w, h, site);
      }
    }
    if (!events) return null;
    w.actions++;
    return events;
  }

  function heroStrength6(h) {
    let sum = 0;
    for (let i = 0; i < h.troops.length; i++) {
      const n = h.troops[i] || 0;
      if (!n) continue;
      const u = unit(h.side, i);
      sum += n * E.unitMight(catalogs[u.faction][u.slot]);
    }
    return sum + Math.min(sum * 0.65, h.mana * 6);
  }

  function resolveEncounterFast(w) {
    const enc = w.encounter;
    if (!enc) return;
    const attacker = byId(w, enc.attackerId);
    const atkPower = heroStrength6(attacker);
    const site = siteAt(w, enc.pos);

    if (enc.kind === 'duel') {
      const defender = byId(w, enc.defenderId);
      const defPower = heroStrength6(defender);
      if (atkPower >= defPower) {
        const lossRatio = Math.min(0.65, (defPower / Math.max(1, atkPower)) * 0.55);
        attacker.troops = attacker.troops.map(n => Math.floor(n * (1 - lossRatio)));
        if (!attacker.troops.some(Boolean)) attacker.troops[0] = 1;
        attacker.pos = enc.pos;
        w.heroes = w.heroes.filter(u => u.id !== defender.id);
        if (w.players[defender.side].selected === defender.id) {
          w.players[defender.side].selected = party(w, defender.side)[0]?.id ?? null;
        }
        checkElimination(w, defender.side);
        if (site) dealWithSite(w, attacker, site);
      } else {
        const lossRatio = Math.min(0.65, (atkPower / Math.max(1, defPower)) * 0.55);
        defender.troops = defender.troops.map(n => Math.floor(n * (1 - lossRatio)));
        if (!defender.troops.some(Boolean)) defender.troops[0] = 1;
        w.heroes = w.heroes.filter(u => u.id !== attacker.id);
        w.players[attacker.side].selected = party(w, attacker.side)[0]?.id ?? null;
        checkElimination(w, attacker.side);
      }
    } else if (enc.kind === 'town') {
      const catL = catalogs[faction(site.house)];
      const catF = catalogs[1 - faction(site.house)];
      let defPower = 0;
      if (site.guard) defPower += site.guard.reduce((s, n, i) => s + n * E.unitMight({ slot: i, def: D.monsters[i] }), 0);
      defPower += site.garrison.reduce((s, n, i) => s + n * E.unitMight(catL[i]), 0);
      defPower += (site.foreign || zeros6()).reduce((s, n, i) => s + n * E.unitMight(catF[i]), 0);
      if (atkPower >= defPower) {
        const lossRatio = Math.min(0.65, (defPower / Math.max(1, atkPower)) * 0.55);
        attacker.troops = attacker.troops.map(n => Math.floor(n * (1 - lossRatio)));
        if (!attacker.troops.some(Boolean)) attacker.troops[0] = 1;
        delete site.guard;
        site.garrison = zeros6();
        site.foreign = zeros6();
        attacker.pos = enc.pos;
        dealWithSite(w, attacker, site);
      } else {
        w.heroes = w.heroes.filter(u => u.id !== attacker.id);
        w.players[attacker.side].selected = party(w, attacker.side)[0]?.id ?? null;
        checkElimination(w, attacker.side);
      }
    } else if (enc.kind === 'monster') {
      const defPower = site.guard.reduce((s, n, i) => s + n * E.unitMight({ slot: i, def: D.monsters[i] }), 0);
      if (atkPower >= defPower) {
        const lossRatio = Math.min(0.55, (defPower / Math.max(1, atkPower)) * 0.45);
        attacker.troops = attacker.troops.map(n => Math.floor(n * (1 - lossRatio)));
        if (!attacker.troops.some(Boolean)) attacker.troops[0] = 1;
        delete site.guard;
        attacker.pos = enc.pos;
        dealWithSite(w, attacker, site);
      } else {
        w.heroes = w.heroes.filter(u => u.id !== attacker.id);
        w.players[attacker.side].selected = party(w, attacker.side)[0]?.id ?? null;
        checkElimination(w, attacker.side);
      }
    } else if (enc.kind === 'shrine') {
      const f = 1 - faction(attacker.side);
      const gCounts = f === 0 ? [6, 4, 2, 0, 0, 0] : [8, 5, 3, 0, 0, 0];
      const defPower = gCounts.reduce((s, n, i) => s + n * E.unitMight(catalogs[f][i]), 0);
      if (atkPower >= defPower) {
        const lossRatio = Math.min(0.55, (defPower / Math.max(1, atkPower)) * 0.45);
        attacker.troops = attacker.troops.map(n => Math.floor(n * (1 - lossRatio)));
        if (!attacker.troops.some(Boolean)) attacker.troops[0] = 1;
        site.spent = true;
        attacker.relics++;
        w.players[attacker.side].gold += 800;
        attacker.mana = capacity(attacker);
        attacker.pos = enc.pos;
      } else {
        w.heroes = w.heroes.filter(u => u.id !== attacker.id);
        w.players[attacker.side].selected = party(w, attacker.side)[0]?.id ?? null;
        checkElimination(w, attacker.side);
      }
    }

    w.encounter = null;
    if (w.players[w.side].defeated && w.winner === null) nextTurn(w);
  }

  const W = {
    catalogs, commanders, create, board, mapFor, limit, living, towns, faction,
    party, byId, active, leader, heroAt, siteAt, home, free, distance, week, unit,
    visit, garrison, offers, rallyPoints, routes, orderTo, act, makeTownSite,
    resolveEncounterFast, checkElimination, to12
  };
  return W;
}

/* ------------------------------------------------------------------ */
/* Focused Unit Tests                                                  */
/* ------------------------------------------------------------------ */

test('exports BannerStrategy.choose, returns null only when !W.free(w), never mutates state', () => {
  const W = createContractWorld();
  assert.equal(typeof Strategy.choose, 'function');
  assert.equal(globalThis.BannerStrategy.choose, Strategy.choose);

  const w = W.create({ realm: 'vale', seed: 101 });
  const snap = structuredClone(w);
  const cmd = Strategy.choose(w, W);
  assert.ok(cmd && typeof cmd === 'object');
  assert.deepEqual(w, snap, 'choose must not mutate state');

  // Deterministic across identical calls
  assert.deepEqual(Strategy.choose(w, W), cmd);

  // Returns null iff !W.free(w)
  const ended = structuredClone(w);
  ended.winner = 0;
  assert.equal(Strategy.choose(ended, W), null);

  const enc = structuredClone(w);
  enc.encounter = { kind: 'duel', side: 0 };
  assert.equal(Strategy.choose(enc, W), null);
});

test('recovers by buying a commander when W.active(w) is undefined and only towns remain', () => {
  const W = createContractWorld();
  const w = W.create({ realm: 'vale', seed: 7 });
  // Remove side 0 heroes while keeping town 0 alive
  w.heroes = w.heroes.filter(h => h.side !== 0);
  w.players[0].selected = null;
  assert.equal(W.active(w), undefined);
  assert.equal(W.towns(w, 0).length, 1);

  const cmd = Strategy.choose(w, W);
  assert.equal(cmd.type, 'town');
  assert.equal(cmd.pos, W.towns(w, 0)[0].pos);
  assert.equal(cmd.hires.length, 1);
  assert.ok(W.act(w, cmd), 'recovery town hire must be legal');
  assert.equal(W.party(w, 0).length, 1);
  assert.ok(W.active(w), 'new commander becomes active');

  // When gold is too low to hire any commander, returns end without illegal select/rest/travel
  const broke = W.create({ realm: 'vale', seed: 8 });
  broke.heroes = broke.heroes.filter(h => h.side !== 0);
  broke.players[0].selected = null;
  broke.players[0].gold = 200;
  assert.deepEqual(Strategy.choose(broke, W), { type: 'end' });
});

test('recovery picks a town with open rally points when another town entrance is blocked', () => {
  const W = createContractWorld();
  const w = W.create({ realm: 'crossroads', seed: 12 });
  w.heroes = w.heroes.filter(h => h.side !== 0);
  w.players[0].selected = null;
  const t0 = W.towns(w, 0)[0];
  // Add a second town for side 0
  const b = W.board(w);
  const extraSite = w.sites.find(v => v.kind === 'mine' && v.homeSide === 0);
  extraSite.spent = true;
  const t1 = W.makeTownSite({ kind: 'town', pos: extraSite.pos, homeSide: 0, visited: [0, 0, 0, 0] }, 0, 0);
  w.sites.push(t1);
  // Block all neighbors around t0 with dummy enemy heroes
  for (const n of b.neighbors[t0.pos]) {
    w.heroes.push({ id: 900 + n, side: 1, pos: n, troops: W.to12(1, [1, 0, 0, 0, 0, 0]), moves: 5, mana: 10, relics: 0, shopDay: 0, shopTown: null, resting: false });
  }
  assert.equal(W.rallyPoints(w, 0, t0.pos).length, 0);
  assert.ok(W.rallyPoints(w, 0, t1.pos).length > 0);

  const cmd = Strategy.choose(w, W);
  assert.equal(cmd.type, 'town');
  assert.equal(cmd.pos, t1.pos);
  assert.equal(cmd.hires.length, 1);
  assert.ok(W.act(w, cmd));
});

test('handles multiple towns, shopDay/shopTown per town, and automatic foreign troop mixing', () => {
  const W = createContractWorld();
  const w = W.create({ realm: 'vale', seed: 42 });
  const h = W.active(w); // Dawnspire (faction 0)
  // Give side 0 a captured Hollow Court town (house = 1 => faction 1)
  const enemyTown = w.sites.find(v => v.kind === 'town' && v.owner === 1);
  enemyTown.owner = 0;
  enemyTown.garrison = [5, 4, 2, 0, 0, 0]; // Hollow Court troops
  enemyTown.stock = [10, 8, 4, 3, 2, 1];
  enemyTown.built = [true, true, true, true, false, false];
  w.players[0].gold = 3000;

  // Put h onto captured Hollow Court town
  h.pos = enemyTown.pos;
  const cmd1 = Strategy.choose(w, W);
  assert.equal(cmd1.type, 'town');
  assert.equal(cmd1.pos, enemyTown.pos);
  assert.ok(W.act(w, cmd1), 'visiting captured foreign town must be legal');
  assert.equal(h.shopDay, w.day);
  assert.equal(h.shopTown, enemyTown.pos);
  // Verify mixed troops: hero carries both Dawnspire (0..5) and Hollow Court (6..11) stacks <= 6 types
  const distinctOnHero = h.troops.filter(n => n > 0).length;
  assert.ok(distinctOnHero >= 4 && distinctOnHero <= 6, 'hero mixed local & foreign stacks: ' + distinctOnHero);
  assert.ok(h.troops.slice(6, 12).some(n => n > 0), 'hero took foreign recruits into army');

  // Next call at same town on same day must NOT issue another town command (no loop)
  const cmd2 = Strategy.choose(w, W);
  assert.notEqual(cmd2.type, 'town');

  // Even on the same day, if h moves to its own home town, shopTown differs so it can shop there too
  const homeTown = W.towns(w, 0).find(t => t.pos !== enemyTown.pos);
  h.pos = homeTown.pos;
  h.moves = 3;
  w.players[0].gold = 1500;
  const cmd3 = Strategy.choose(w, W);
  assert.equal(cmd3.type, 'town');
  assert.equal(cmd3.pos, homeTown.pos);
  assert.ok(W.act(w, cmd3));
  assert.equal(h.shopTown, homeTown.pos);
});

test('never exceeds 6 hero + 4 garrison distinct troop types during mixed-tradition recruiting', () => {
  const W = createContractWorld();
  const w = W.create({ realm: 'vale', seed: 55 });
  const h = W.active(w);
  // Give hero 6 distinct Dawnspire types
  h.troops = [5, 5, 3, 2, 2, 1, 0, 0, 0, 0, 0, 0];
  // Captured Hollow Court town already has 4 distinct Hollow Court types in garrison (total = 10 types)
  const foreignTown = w.sites.find(v => v.kind === 'town' && v.owner === 1);
  foreignTown.owner = 0;
  foreignTown.garrison = [4, 4, 2, 1, 0, 0];
  foreignTown.built = [true, true, true, true, true, true];
  foreignTown.stock = [10, 10, 5, 4, 5, 2];
  w.players[0].gold = 5000;
  h.pos = foreignTown.pos;

  const cmd = Strategy.choose(w, W);
  assert.equal(cmd.type, 'town');
  // Must stay valid under E.validExchange (10 types total max across 6+4, never 11!)
  assert.ok(W.act(w, cmd), 'must never buy an 11th distinct type that breaks validExchange');
});

test('prioritizes eliminating opponents who lost all towns but still have a hero', () => {
  const W = createContractWorld();
  const w = W.create({ realm: 'vale', seed: 99, first: 0 });
  w.day = 6;
  const h = W.active(w);
  h.troops = W.to12(0, [20, 14, 6, 4, 3, 0]);
  // Give side 1's town to side 0, leaving side 1 with 0 towns and 1 weak hero nearby
  const enemyTown = w.sites.find(v => v.kind === 'town' && v.owner === 1);
  enemyTown.owner = 0;
  const foe = W.party(w, 1)[0];
  foe.pos = W.board(w).neighbors[h.pos][0];
  foe.troops = W.to12(1, [3, 0, 0, 0, 0, 0]);

  assert.equal(W.towns(w, 1).length, 0);
  const cmd = Strategy.choose(w, W);
  assert.equal(cmd.type, 'travel');
  assert.equal(cmd.to, foe.pos);
});

test('takes undefended neutral or enemy towns immediately when in move range', () => {
  const W = createContractWorld();
  const w = W.create({ realm: 'crossroads', seed: 17 });
  const h = W.active(w);
  const b = W.board(w);
  const neutralPos = b.neighbors[h.pos][0];
  const neutralTown = W.makeTownSite({ kind: 'town', pos: neutralPos, homeSide: null, visited: [0, 0, 0, 0] }, 1, null);
  neutralTown.garrison = [0, 0, 0, 0, 0, 0];
  w.sites.push(neutralTown);

  const cmd = Strategy.choose(w, W);
  assert.equal(cmd.type, 'travel');
  assert.equal(cmd.to, neutralPos);
  assert.ok(W.act(w, cmd));
  assert.equal(neutralTown.owner, 0, 'ownership transfers immediately upon arriving at neutral town');
});

test('multi-hero turn executes cleanly without select/rest loops and ends turn', () => {
  const W = createContractWorld();
  const w = W.create({ realm: 'crossroads', seed: 31 });
  const h0 = W.active(w);
  const h1 = {
    id: W.commanders[3 * 0 + 1].id, side: 0,
    pos: W.board(w).neighbors[W.home(w, 0)][0],
    troops: W.to12(0, [5, 0, 2, 0, 0, 0]),
    moves: 0, mana: 15, relics: 0, shopDay: 0, shopTown: null, resting: false
  };
  w.heroes.push(h1);
  h0.moves = 0;
  w.players[0].gold = 0;

  let safety = 0;
  const startDay = w.day;
  while (w.side === 0 && safety < 20) {
    const cmd = Strategy.choose(w, W);
    assert.ok(W.act(w, cmd), 'order must be legal: ' + JSON.stringify(cmd));
    safety++;
  }
  assert.notEqual(w.side, 0, 'side 0 finished its turn cleanly');
  assert.equal(w.day, startDay);
  assert.ok(safety <= 6, 'finished turn without looping: ' + safety);
});

test('strong hero fights guarded mines/chests/shrines while weak scout avoids superior enemies', () => {
  const W = createContractWorld();
  const w = W.create({ realm: 'vale', difficulty: 'normal', seed: 11 });
  const h = W.active(w);
  const shrine = w.sites.find(v => v.kind === 'shrine' && v.homeSide === 0);
  // Give hero a strong army and position adjacent to shrine
  h.troops = W.to12(0, [24, 18, 8, 6, 4, 2]);
  h.pos = W.board(w).neighbors[shrine.pos][0];
  const cmdShrine = Strategy.choose(w, W);
  assert.equal(cmdShrine.type, 'travel');
  assert.equal(cmdShrine.to, shrine.pos, 'strong hero engages shrine guardians');

  // Now test a weak scout adjacent to a much stronger enemy hero
  const w2 = W.create({ realm: 'vale', difficulty: 'normal', seed: 22 });
  const main = W.active(w2);
  main.troops = W.to12(0, [20, 14, 6, 4, 0, 0]);
  const scout = {
    id: W.commanders[2].id, side: 0,
    pos: W.tile ? W.tile(10, 8) : (8 * 25 + 10),
    troops: W.to12(0, [2, 0, 0, 0, 0, 0]),
    moves: 7, mana: 15, relics: 0, shopDay: 0, shopTown: null, resting: false
  };
  w2.heroes.push(scout);
  w2.players[0].selected = scout.id;
  const foe = W.party(w2, 1)[0];
  foe.pos = W.board(w2).neighbors[scout.pos][0];
  foe.troops = W.to12(1, [20, 15, 8, 5, 0, 0]);

  const cmdScout = Strategy.choose(w2, W);
  assert.equal(cmdScout.type, 'travel');
  assert.notEqual(cmdScout.to, foe.pos, 'weak scout must not suicide into superior enemy');
});

test('remote emergency defense reinforces a threatened unvisited town', () => {
  const W = createContractWorld();
  const w = W.create({ realm: 'vale', difficulty: 'hard', seed: 77 });
  const homeTown = W.towns(w, 0)[0];
  const h = W.active(w);
  h.moves = 0; // hero already spent all moves far away
  h.pos = w.sites.find(v => v.kind === 'mine' && v.homeSide === 0).pos;
  // Place an enemy right outside our home town
  const foe = W.party(w, 1)[0];
  foe.pos = W.board(w).neighbors[homeTown.pos][0];
  w.players[0].gold = 1200;

  const cmd = Strategy.choose(w, W);
  assert.equal(cmd.type, 'town');
  assert.equal(cmd.pos, homeTown.pos);
  assert.ok(cmd.garrison.some(n => n > 0), 'recruited emergency garrison defenders');
  assert.ok(W.act(w, cmd), 'remote emergency town defense must be legal');
});

/* ------------------------------------------------------------------ */
/* Full Multi-Seat Skirmish Integration Simulations (2, 4, 8 seats)    */
/* ------------------------------------------------------------------ */

test('full AI vs AI skirmishes stay 100% legal and finish before turn limit on 2, 4, and 8 seat maps', () => {
  const cases = [
    { realm: 'vale', difficulty: 'normal', seed: 101 },
    { realm: 'vale', difficulty: 'hard', seed: 202 },
    { realm: 'vale', difficulty: 'easy', seed: 303 },
    { realm: 'crossroads', difficulty: 'normal', seed: 404 },
    { realm: 'frostlake', difficulty: 'hard', seed: 505 },
    { realm: 'cinders', difficulty: 'normal', seed: 137 },
    { realm: 'eightrealms', difficulty: 'hard', seed: 606 }
  ];

  const t0 = Date.now();
  for (const cfg of cases) {
    const W = createContractWorld();
    const w = W.create(cfg);
    // Add neutral towns on 4/8 player maps to exercise neutral capture + mixed traditions
    if (cfg.realm !== 'vale') {
      const b = W.board(w);
      const mid = b.tiles.find(t =>
        !W.heroAt(w, t) && !W.siteAt(w, t) &&
        b.homes.every(hm => W.distance(w, hm, t) >= 8)
      );
      if (mid != null) {
        w.sites.push(W.makeTownSite({ kind: 'town', pos: mid, homeSide: null, visited: Array(b.players).fill(0) }, 1, null));
      }
    }

    const lim = W.limit(w);
    const maxActions = bActionsLimit(w.players.length);
    while (w.winner === null) {
      const cmd = Strategy.choose(w, W);
      assert.ok(cmd !== null, `${cfg.realm} ${cfg.difficulty}: returned null while free`);
      assert.ok(W.act(w, cmd), `${cfg.realm} ${cfg.difficulty} day ${w.day} side ${w.side}: illegal cmd ${JSON.stringify(cmd)}`);
      if (w.encounter) W.resolveEncounterFast(w);
      assert.ok(w.actions < maxActions, `${cfg.realm} ${cfg.difficulty}: exceeded action limit (${w.actions})`);
      assert.equal(new Set(w.heroes.map(u => u.pos)).size, w.heroes.length, 'no overlapping heroes');
      assert.ok(w.players.every(p => p.gold >= 0), 'non-negative gold');
    }

    assert.ok(w.winner < w.players.length, `${cfg.realm} (${cfg.difficulty}) ended in draw at day ${w.day}/${lim} instead of victory`);
    assert.ok(w.day <= lim, `${cfg.realm}: finished on day ${w.day} <= ${lim}`);
  }
  const elapsed = Date.now() - t0;
  assert.ok(elapsed < 15000, `all 6 full 2/4/8-seat simulations finished quickly (${elapsed}ms)`);
});

function bActionsLimit(players) {
  return players === 2 ? 1200 : players === 4 ? 3500 : 9000;
}

test('accounts for packed 12-rank foreign town garrisons from world.js', () => {
  const RealW = require(path.join(__dirname, '..', 'src', 'world.js'));
  const w = RealW.create({ realm: 'vale', seed: 123, first: 0 });
  const h = RealW.active(w);
  const foeTown = w.sites.find(v => v.kind === 'town' && v.owner === 1);
  // Pack 15 foreign tier-6 units in indices 6..11 (real world.js format, no site.foreign property)
  foeTown.garrison = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 15];
  h.pos = RealW.board(w).neighbors[foeTown.pos][0];

  const cmd = Strategy.choose(w, RealW);
  assert.notEqual(cmd?.to, foeTown.pos, 'must recognize foreign garrison strength in 12-rank array');
});

test('avoids spawn-camping a weak Watch captain when enemy towns or needed reinforcements are available', () => {
  const RealW = require(path.join(__dirname, '..', 'src', 'world.js'));
  const w = RealW.create({ realm: 'crossroads', seed: 92843, first: 0 });
  w.day = 25;
  const h = RealW.active(w); // side 0
  const map = RealW.board(w);
  const myTown = RealW.towns(w, 0)[0];
  const foeTown = RealW.towns(w, 1)[0];
  // Clear side 1 heroes and spawn a weak Watch captain (6 tier-1s) within 1-turn move range of h
  w.heroes = w.heroes.filter(u => u.side !== 1);
  const paths = RealW.routes(w, h);
  const captainPos = [...paths.keys()].find(pos => {
    const p = paths.get(pos);
    return p && p.length === 4 && !RealW.siteAt(w, pos) && !RealW.heroAt(w, pos) &&
      RealW.distance(w, pos, myTown.pos) > 6;
  });
  assert.ok(captainPos != null);
  w.heroes.push({
    id: 57, side: 1, court: 1, pos: captainPos,
    troops: [6, 0, 0, 0, 0, 0], moves: 5, mana: 10, relics: 0, shopDay: 0, shopTown: null, resting: false
  });
  // Place an undefended enemy town within 2 turns of h
  const nearEnemyPos = [...paths.keys()].find(pos => {
    const p = paths.get(pos);
    return p && p.length === 6 && pos !== captainPos && !RealW.siteAt(w, pos) && !RealW.heroAt(w, pos);
  });
  if (nearEnemyPos != null) foeTown.pos = nearEnemyPos;
  foeTown.garrison = [0, 0, 0, 0, 0, 0];
  // Ensure h is strong enough to win and not adjacent to captain
  h.troops = [20, 10, 5, 5, 0, 0];
  const cmd = Strategy.choose(w, RealW);
  assert.equal(cmd.type, 'travel');
  assert.notEqual(cmd.to, captainPos, 'should not detour 4 steps to spawn-camp a weak Watch captain when an enemy town is within reach');
});

test('multi-hero war deconfliction spreads allied heroes across distinct enemy objectives', () => {
  const RealW = require(path.join(__dirname, '..', 'src', 'world.js'));
  const w = RealW.create({ realm: 'crossroads', seed: 404, first: 0 });
  w.day = 15;
  const h0 = RealW.active(w);
  h0.troops = [30, 20, 10, 10, 8, 5];
  const home = RealW.towns(w, 0)[0];
  const enemyTowns = w.sites.filter(v => v.kind === 'town' && v.owner !== null && v.owner !== 0);
  const tA = enemyTowns[0];
  const tB = enemyTowns[1];
  tA.garrison = [0, 0, 0, 0, 0, 0];
  tB.garrison = [0, 0, 0, 0, 0, 0];

  // Add a second strong allied hero right near tA, while h0 is closer to tB (or equidistant)
  const pathsA = RealW.routes(w, { ...h0, pos: tA.pos });
  const nearA = [...pathsA.keys()].find(p => p !== tA.pos && !RealW.siteAt(w, p) && !RealW.heroAt(w, p) && RealW.distance(w, p, tA.pos) === 3);
  const h1 = {
    id: RealW.commanders[1].id, side: 0, court: 0, pos: nearA,
    troops: [30, 20, 10, 10, 8, 5], moves: 7, mana: 15, relics: 0, shopDay: 0, shopTown: null, resting: false
  };
  w.heroes.push(h1);
  // Put h0 slightly farther from tA than h1, and closer to tB
  const pathsB = RealW.routes(w, { ...h0, pos: tB.pos });
  const nearB = [...pathsB.keys()].find(p => p !== tB.pos && p !== nearA && !RealW.siteAt(w, p) && !RealW.heroAt(w, p) && RealW.distance(w, p, tB.pos) === 6);
  if (nearB != null) {
    h0.pos = nearB;
    const cmd = Strategy.choose(w, RealW);
    assert.equal(cmd.type, 'travel');
    const stepDistToB = RealW.distance(w, cmd.to, tB.pos);
    assert.ok(stepDistToB < RealW.distance(w, nearB, tB.pos), 'h0 should head toward tB while h1 covers tA');
  }
  assert.ok(home);
});

test('world.js real campaigns on all four large maps finish decisively without Glasswater stalemate', () => {
  const RealW = require(path.join(__dirname, '..', 'src', 'world.js'));
  for (const m of Realms.catalog) {
    const w = RealW.create({ realm: m.id, seed: 92843, first: m.players - 1 });
    while (w.winner === null) {
      const cmd = RealW.choose(w);
      assert.ok(RealW.act(w, cmd), `${m.id} illegal cmd ${JSON.stringify(cmd)}`);
      if (w.encounter) {
        const s = RealW.battle(w);
        while (s.winner === null) assert.ok(R.act(s, AI.choose(s)));
        RealW.settle(w, s);
        RealW.leaveBattle(w);
      }
      assert.ok(w.actions < 3000, `${m.id} exceeded 3000 actions`);
    }
    assert.equal(RealW.living(w).length, 1, `${m.id} ended with ${RealW.living(w).length} living seats`);
    assert.equal(RealW.living(w)[0], w.winner);
  }
});
