/* Pure, serializable battle rules shared by the browser and the match host.
 * The UI never computes outcomes. act() validates one command, updates state,
 * and returns the ordered events to animate, or null for an illegal order. */
(function (root) {
  'use strict';
  const D = root.BannerData || require('./data.js');
  const COLS = 13, ROWS = 7, LIMIT = 30;
  const tile = (col, row) => row * COLS + col;
  const col = t => t % COLS;
  const row = t => Math.floor(t / COLS);
  const x = t => col(t) + (row(t) % 2) / 2;
  const mirror = t => tile(COLS - 1 - row(t) % 2 - col(t), row(t));
  const tiles = Array.from({length: ROWS * COLS}, (_, i) => i)
    .filter(i => col(i) < COLS - row(i) % 2);

  // Offset rows with one fewer hex in odd rows give an exactly mirrored field.
  const neighbors = [], distances = [];
  for (const a of tiles) {
    const d = distances[a] = [];
    for (const b of tiles) {
      const dr = Math.abs(row(a) - row(b));
      d[b] = Math.max(dr, Math.abs(x(a) - x(b)) + dr / 2);
    }
    neighbors[a] = tiles.filter(b => d[b] === 1);
  }
  const distance = (a, b) => distances[a][b];
  const rocks = Object.fromEntries(Object.entries(D.maps).map(([map, cfg]) =>
    [map, new Map(cfg.rocks.map(([c,r,name]) => [tile(c,r),name]))]));
  const start = [tile(2, 1), tile(0, 2), tile(1, 3), tile(2, 6), tile(0, 5), tile(1, 0)];
  // Battle flanks are always left/right. A realm may send the same army
  // tradition to both flanks, irrespective of its seat on the world map.
  const roster = faction => faction===2 ? D.monsters : D.units[faction];
  const def = u => roster(u.faction ?? u.side)[u.slot];
  const name = u => def(u).name;
  const count = u => Math.ceil(u.hp / def(u).hp);
  const active = s => s.winner === null ? s.units[s.queue[0]] : null;
  const live = s => s.units.filter(u => u.hp > 0);
  const at = (s, pos) => s.units.find(u => u.hp > 0 && u.pos === pos);
  const engaged = (s, u, pos = u.pos) =>
    s.units.some(v => v.hp > 0 && v.side !== u.side && distance(pos, v.pos) === 1);
  // Shield walls come from the troop definition, so a borrowed tradition or a
  // wild pack only protects its neighbours when its own role grants the aura.
  const protectedByGuard = (s, u, pos = u.pos) =>
    s.units.some(v => v.hp > 0 && def(v).aura && v.id !== u.id &&
      v.side === u.side && distance(pos, v.pos) === 1);
  const armyCounts = () => D.units.map(a => a.map(d => d.count));
  const validCount = n => Number.isInteger(n) && n >= 0 && n <= 999;
  function validArmies(armies) {
    return Array.isArray(armies) && armies.length === 2 && Array.from(armies).every(a =>
      Array.isArray(a) && a.length === 6 && a.some(n => n > 0) &&
      Array.from(a).every(n => Number.isInteger(n) && n >= 0 && n <= 999));
  }
  // Overworld forces. Each flank sends 6 counts of its primary tradition, or
  // 12 where indices 6 to 11 hold the opposite tradition for the same roles.
  // Wild packs only field their own six creatures. A town can hold four
  // garrison stacks beside a visiting six, so at most ten stacks may live.
  const FORCE_LIMIT = 10;
  const validFaction = f => f === 0 || f === 1 || f === 2;
  function validForces(armies, factions = [0,1]) {
    if (!Array.isArray(armies) || armies.length !== 2) return false;
    if (!Array.isArray(factions) || factions.length !== 2 || !factions.every(validFaction)) return false;
    return armies.every((a, side) => Array.isArray(a) &&
      (a.length === 6 || (a.length === 12 && factions[side] !== 2)) &&
      a.every(validCount) && a.some(n => n > 0) &&
      a.filter(n => n > 0).length <= FORCE_LIMIT);
  }
  // Mixed stacks use free starting hexes first, then the nearest open
  // ground on their own edge. The right flank uses the mirrored tiles.
  const deployOrder = tiles.filter(t => x(t) <= 2.5).sort((a, b) =>
    x(a) - x(b) || Math.abs(row(a) - 3) - Math.abs(row(b) - 3) || row(a) - row(b));
  function deploy(units, map) {
    for (const side of [0,1]) {
      const own = units.filter(u => u.side === side);
      const taken = new Set(own.filter(u => u.hp > 0 && u.rank < 6).map(u => u.pos));
      for (const u of own.filter(u => u.rank >= 6)) {
        const options = [start[u.slot], ...start, ...deployOrder, ...tiles]
          .map(t => side ? mirror(t) : t);
        const pos = options.find(t => !taken.has(t) && !rocks[map].has(t));
        u.pos = pos;
        taken.add(pos);
      }
    }
  }
  function create(options = {}) {
    const factions = [0,1].map(side => validFaction(options.factions?.[side]) ? options.factions[side] : side);
    const mixed = Boolean(options.world) && validForces(options.armies, factions);
    const config = {
      map: Object.hasOwn(D.maps, options.map) ? options.map : 'sungate',
      mode: ['solo', 'hotseat', 'online'].includes(options.mode) ? options.mode : 'solo',
      human: options.human === 1 ? 1 : 0,
      first: options.first === 1 ? 1 : 0,
      difficulty: ['easy', 'normal', 'hard'].includes(options.difficulty) ? options.difficulty : 'normal',
      seed: (options.seed >>> 0) || 1,
      armies: mixed || validArmies(options.armies) ? options.armies.map(a => Array.from(a)) : armyCounts(),
      town: Boolean(options.town)
    };
    config.factions = factions;
    const unit = (side, faction, slot, rank, n) => {
      const hp = roster(faction)[slot].hp * n;
      return {
        id: 0, side, faction, slot, rank, hp, max: hp, pos: side ? mirror(start[slot]) : start[slot],
        guard: false, waited: false, replies: 0, fury: 0, ward: 0
      };
    };
    // Native stacks keep ids 0 to 11. Living borrowed stacks follow in order.
    const units = factions.flatMap((faction, side) =>
      roster(faction).map((d, slot) => unit(side, faction, slot, slot, config.armies[side][slot])));
    for (const [side, army] of config.armies.entries()) {
      for (let rank = 6; rank < army.length; rank++) {
        if (army[rank] > 0) units.push(unit(side, 1 - factions[side], rank - 6, rank, army[rank]));
      }
    }
    units.forEach((u, i) => { u.id = i; });
    deploy(units, config.map);
    const s = {
      version: 1, config, units, round: 0, steps: 0, actions: 0, winner: null, reason: '',
      mana: [D.maxMana, D.maxMana], cast: [false,false], queue: [], history: []
    };
    beginRound(s);
    return s;
  }

  function initiative(s, round = s.round) {
    const first = (s.config.first + round - 1) % 2;
    return live(s).sort((a,b) => def(b).initiative - def(a).initiative ||
      (a.side !== b.side ? (a.side === first ? -1 : 1) : a.id - b.id)).map(u => u.id);
  }
  function beginRound(s) {
    s.round++;
    s.cast = [false,false];
    for (const u of s.units) {
      u.waited = false;
      u.replies = def(u).counters || 1;
    }
    s.queue = initiative(s);
    active(s).guard = false;
  }
  function canWait(s) {
    const a = active(s);
    return Boolean(a && !s.steps && !a.waited && s.queue.some(id =>
      id !== a.id && !s.units[id].waited && s.units[id].hp > 0));
  }

  // The paths include the landing tile, never the starting tile. Flying stacks
  // may cross a blocked hex but must still land on unoccupied ground.
  function paths(s, u, limit = def(u).speed) {
    const blocked = new Set(rocks[s.config.map].keys());
    for (const v of s.units) if (v.hp && v.id !== u.id) blocked.add(v.pos);
    const result = new Map();
    const flying = def(u).flies;
    const queue = [u.pos];
    const via = new Map([[u.pos, []]]);
    for (let i = 0; i < queue.length; i++) {
      const p = queue[i], route = via.get(p);
      if (route.length === limit) continue;
      for (const next of neighbors[p]) {
        if (via.has(next) || (!flying && blocked.has(next))) continue;
        const nextPath = route.concat(next);
        via.set(next, nextPath);
        queue.push(next);
        if (!blocked.has(next)) result.set(next, nextPath);
      }
    }
    return result;
  }

  function choices(s, u = active(s)) {
    if (!u || !u.hp) return { moves: new Map(), attacks: new Map() };
    const moved = u === active(s) && s.steps > 0;
    const moves = moved ? new Map() : paths(s,u);
    const attacks = new Map();
    const ranged = Boolean(def(u).range && !moved && !engaged(s,u));
    for (const v of s.units) {
      if (!v.hp || v.side === u.side) continue;
      let landings = [];
      if (ranged || distance(u.pos, v.pos) === 1) landings = [u.pos];
      else if (!def(u).range) {
        landings = neighbors[v.pos].filter(p => moves.has(p))
          .sort((a,b) => moves.get(a).length - moves.get(b).length ||
            Math.abs(row(a)-row(u.pos)) - Math.abs(row(b)-row(u.pos)) ||
            Math.abs(x(a)-x(u.pos)) - Math.abs(x(b)-x(u.pos)));
      }
      if (landings.length) {
        const to = landings[0];
        attacks.set(v.id, { target: v.id, ranged, to, landings, path: moves.get(to) || [] });
      }
    }
    return { moves, attacks };
  }

  // Preview and resolution share this calculation, including the reduced
  // number of defenders able to retaliate after the first hit lands.
  function power(s, attacker, target, from, to, n, ranged, steps, counter) {
    const d = def(attacker);
    let amount = d.damage * n;
    if (ranged && distance(from,to) > d.range) amount *= 0.65;
    if (!ranged && d.range) amount *= 0.5;
    if (d.charge) amount *= 1 + 0.08 * Math.min(5,steps);
    if (counter) amount *= 0.75;
    if (attacker.fury) amount *= 1.5;
    if (!(d.magic && ranged)) amount *= 1 - def(target).armor / 100;
    if (protectedByGuard(s,target,to)) amount *= 0.85;
    if (target.guard) amount *= 0.60;
    if (target.ward) amount *= 0.5;
    return Math.min(target.hp, Math.max(1,Math.round(amount)));
  }
  function preview(s, spec, u = active(s)) {
    const target = s.units[spec.target];
    const d = def(u);
    const steps = spec.path.length + (u === active(s) ? s.steps : 0);
    const amount = power(s, u, target, spec.to, target.pos, count(u), spec.ranged, steps, false);
    const remaining = Math.ceil((target.hp - amount) / def(target).hp);
    const reply = remaining && target.replies && !spec.ranged && !d.elusive
      ? power(s, target, u, target.pos, spec.to, remaining, false, 0, true) : 0;
    return {
      amount, reply, kills: count(target) - remaining, losses: count(u) - Math.ceil((u.hp - reply) / d.hp),
      long: Boolean(spec.ranged && distance(u.pos,target.pos) > d.range),
      charge: d.charge ? 8 * Math.min(5,steps) : 0
    };
  }

  function spellTargets(s,key) {
    const u = active(s);
    if (!u || !Object.hasOwn(D.spells,key)) return [];
    const sp = D.spells[key];
    if (s.cast[u.side] || s.mana[u.side] < sp.cost) return [];
    return live(s).filter(v => {
      if (sp.enemy) return u.side !== v.side;
      if (u.side !== v.side) return false;
      if (key === 'mend') return v.hp < v.max;
      return !v[key];
    });
  }
  function spellAmount(s,key,target) {
    const n = D.spells[key].effect;
    if (key === 'mend') return Math.min(n,target.max - target.hp);
    if (key === 'bolt') return Math.min(target.hp, target.ward ? n / 2 : n);
    return n;
  }

  function remember(s, side, text) {
    s.history.push({ round: s.round, side, text });
    if (s.history.length > 160) s.history.shift();
  }
  function finish(s, winner, reason) {
    s.winner = winner;
    s.reason = reason;
    s.queue = [];
    s.steps = 0;
  }
  // World rules have already removed the commander and accounted for all
  // surviving field troops. Any troops belonging to the town keep fighting.
  function withdraw(s,record) {
    const {flank}=record,reserve=Array.isArray(record.reserve)?record.reserve:[];
    const events=[{type:'retreat',side:flank}];
    (s.withdrawals??=[]).push(record);
    remember(s,flank,s.names[flank]+' withdrew to the command hall.');
    if(!reserve.some(Boolean)){
      s.actions++;
      finish(s,1-flank,'retreat');
      events.push({type:'end',winner:s.winner});
      return events;
    }
    const former=active(s);
    for(const u of s.units){
      if(u.side!==flank)continue;
      // Records may cover 6 or 12 ranks. Missing entries count as none.
      const i=u.rank??u.slot,n=reserve[i]||0,health=def(u).hp;
      // Keep any wound on the front surviving guard when the stack splits.
      u.max=n*health;
      u.hp=Math.min(u.max,Math.max(0,u.hp-(record.survivors?.[i]||0)*health));
      if(!u.hp){u.guard=false;u.fury=0;u.ward=0;}
    }
    s.garrison=flank;s.mana[flank]=0;s.commanders[flank]=null;
    s.names[flank]='Town guard';
    return resolve(s,events,former.hp===0);
  }
  // Structural check for a stored combat snapshot. Accepts the original 6 by 2
  // saves, which may lack ranks, unit factions and config.factions, as well as
  // mixed overworld battles, retreats and finished fights.
  const tileSet = new Set(tiles);
  const whole = (n, lo = 0, hi = Infinity) => Number.isInteger(n) && n >= lo && n <= hi;
  const flag = v => v === true || v === false;
  function validBattleSave(s) {
    try {
      if (!s || typeof s !== 'object' || s.version !== 1) return false;
      const c = s.config;
      if (!c || typeof c !== 'object' || !Object.hasOwn(D.maps, c.map)) return false;
      if (!['solo','hotseat','online'].includes(c.mode) || ![0,1].includes(c.human) || ![0,1].includes(c.first)) return false;
      if (!['easy','normal','hard'].includes(c.difficulty) || !whole(c.seed, 1, 0xffffffff)) return false;
      if (c.town !== undefined && !flag(c.town)) return false;
      if (c.factions !== undefined && !(Array.isArray(c.factions) && c.factions.length === 2 &&
        c.factions.every(validFaction))) return false;
      const factions = c.factions ?? [0,1];
      if (!validForces(c.armies, factions)) return false;
      const expected = [];
      for (const side of [0,1]) for (let rank = 0; rank < 6; rank++) expected.push({side, rank});
      for (const side of [0,1]) for (let rank = 6; rank < c.armies[side].length; rank++) {
        if (c.armies[side][rank] > 0) expected.push({side, rank});
      }
      if (!Array.isArray(s.units) || s.units.length !== expected.length) return false;
      const spots = new Set();
      for (const [i, u] of s.units.entries()) {
        const {side, rank} = expected[i];
        if (!u || typeof u !== 'object' || u.id !== i || u.side !== side || u.slot !== rank % 6) return false;
        if (rank < 6 ? !(u.rank === undefined || u.rank === rank) : u.rank !== rank) return false;
        const faction = rank < 6 ? factions[side] : 1 - factions[side];
        if ((u.faction ?? u.side) !== faction) return false;
        const health = def(u).hp;
        if (!whole(u.max, 0, c.armies[side][rank] * health) || u.max % health) return false;
        if (!whole(u.hp, 0, u.max) || !whole(u.pos) || !tileSet.has(u.pos)) return false;
        if (!flag(u.guard) || !flag(u.waited) || !whole(u.replies, 0, 9) ||
          !whole(u.fury, 0, 9) || !whole(u.ward, 0, 9)) return false;
        if (u.hp > 0) {
          if (rocks[c.map].has(u.pos) || spots.has(u.pos)) return false;
          spots.add(u.pos);
        }
      }
      if (![null,0,1,2].includes(s.winner) || typeof s.reason !== 'string') return false;
      if (!whole(s.round, 1, LIMIT) || !whole(s.steps, 0, 6) || !whole(s.actions)) return false;
      if (!Array.isArray(s.mana) || s.mana.length !== 2 || !s.mana.every(n => whole(n, 0, 999))) return false;
      if (!Array.isArray(s.cast) || s.cast.length !== 2 || !s.cast.every(flag)) return false;
      if (!Array.isArray(s.history) || !Array.isArray(s.queue)) return false;
      if (new Set(s.queue).size !== s.queue.length ||
        !s.queue.every(id => whole(id, 0, s.units.length - 1) && s.units[id].hp > 0)) return false;
      for (const k of ['garrison','neutral']) if (s[k] !== undefined && ![0,1].includes(s[k])) return false;
      if (s.withdrawals !== undefined && !(Array.isArray(s.withdrawals) && s.withdrawals.every(r =>
        r && [0,1].includes(r.flank) && [r.reserve, r.survivors].every(a =>
          Array.isArray(a) && a.length <= 12 && a.every(validCount))))) return false;
      if (s.winner === null) {
        if (!s.queue.length || [0,1].some(side => !s.units.some(u => u.side === side && u.hp > 0))) return false;
        choices(s);
      } else if (s.queue.length) return false;
      return true;
    } catch {
      return false;
    }
  }
  function resolve(s, events, advance = true) {
    s.actions++;
    s.queue = s.queue.filter(id => s.units[id].hp > 0);
    const left = s.units.some(u => u.side === 0 && u.hp);
    const right = s.units.some(u => u.side === 1 && u.hp);
    if (!left || !right) {
      finish(s,left ? 0 : 1,'elimination');
    } else if (advance) {
      s.steps = 0;
      if (!s.queue.length) {
        if (s.round >= LIMIT) finish(s,2,'draw');
        else {
          beginRound(s);
          events.push({ type:'round', round:s.round });
        }
      } else active(s).guard = false;
    }
    if (s.winner !== null) events.push({ type:'end', winner: s.winner });
    return events;
  }
  function damage(v, amount) {
    v.hp -= amount;
    if (v.ward) v.ward--;
  }
  function strike(s, events, a, t, amount, ranged, counter) {
    const before = count(t);
    damage(t,amount);
    const kills = before - count(t);
    if (counter) a.replies--;
    if (a.fury) a.fury--;
    const verb = counter ? 'retaliate against' : ranged ? 'shoot' : 'strike';
    remember(s, a.side, `${name(a)} ${verb} ${name(t)} for ${amount}${kills ? ` (−${kills})` : ''}.`);
    events.push({ type: 'strike', actor:a.id, target:t.id, amount, kills, ranged, counter, hp:t.hp });
  }
  function moveTo(s, events, u, to, path) {
    events.push({ type:'move', actor:u.id, from:u.pos, to, path });
    u.pos = to;
    s.steps = path.length;
  }

  function act(s, cmd) {
    const a = active(s);
    if (!a || !cmd || typeof cmd !== 'object') return null;
    const events = [];
    const side = a.side;
    if (cmd.type === 'cast') {
      const key = cmd.spell;
      if (typeof key !== 'string' || !Number.isInteger(cmd.target)) return null;
      const t = s.units[cmd.target];
      if (!spellTargets(s,key).includes(t)) return null;
      const sp = D.spells[key];
      const n = spellAmount(s,key,t);
      const before = count(t);
      s.cast[side] = true;
      s.mana[side] -= sp.cost;
      if (key === 'bolt') damage(t,n);
      else if (key === 'mend') t.hp += n;
      else t[key] = n;
      const delta = count(t) - before;
      const outcome = key === 'bolt' ? ` for ${n} damage` : key === 'mend' ? ` for ${n} health` : '';
      remember(s, side, `${s.names?.[side] || D.factions[side].hero} casts ${sp.name} on ${name(t)}${outcome}.`);
      events.push({ type:'cast', actor:a.id, target:t.id, spell:key, amount:n, delta, hp:t.hp });
      // If a spell removes the only adjacent enemy after moving, finish the move.
      const endMove = s.steps > 0 && !engaged(s,a);
      if (endMove) s.queue.shift();
      return resolve(s,events,endMove);
    }

    if (cmd.type === 'wait') {
      if (!canWait(s)) return null;
      s.queue.shift();
      a.waited = true;
      const i = s.queue.findIndex(id => s.units[id].waited);
      s.queue.splice(i < 0 ? s.queue.length : i, 0, a.id);
      remember(s,side,`${name(a)} wait to act later this round.`);
      events.push({ type:'wait', actor:a.id });
    } else if (cmd.type === 'defend') {
      s.queue.shift();
      a.guard = true;
      remember(s,side,`${name(a)} defend until their next turn.`);
      events.push({ type:'defend', actor:a.id });
    } else if (cmd.type === 'move') {
      const path = choices(s).moves.get(cmd.to);
      if (!path) return null;
      moveTo(s,events,a,cmd.to,path);
      remember(s,side,`${name(a)} ${def(a).flies ? 'fly' : 'move'} ${path.length} ${path.length === 1 ? 'hex' : 'hexes'}.`);
      if (engaged(s,a)) return resolve(s,events,false);
      s.queue.shift();
    } else if (cmd.type === 'attack') {
      const { moves, attacks } = choices(s);
      const spec = attacks.get(cmd.target);
      if (!spec) return null;
      if (cmd.to !== undefined) {
        if (!spec.landings.includes(cmd.to)) return null;
        spec.to = cmd.to;
        spec.path = moves.get(cmd.to) || [];
      }
      const t = s.units[cmd.target];
      const forecast = preview(s,spec);
      s.queue.shift();
      if (spec.path.length) moveTo(s,events,a,spec.to,spec.path);
      strike(s,events,a,t,forecast.amount,spec.ranged,false);
      if (forecast.reply) strike(s,events,t,a,forecast.reply,false,true);
    } else return null;
    return resolve(s,events);
  }

  const api = {
    COLS, ROWS, LIMIT, tile, col, row, x, mirror, tiles, neighbors, distance, rocks, def, name, count,
    FORCE_LIMIT, active, live, at, engaged, protectedByGuard, roster, armyCounts, validArmies, validForces, create,
    initiative, canWait, paths, choices, preview, spellTargets, spellAmount, withdraw, validBattleSave, act
  };
  root.BannerRules = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis);
