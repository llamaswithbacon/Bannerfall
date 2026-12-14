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
  const def = u => D.units[u.side][u.slot];
  const name = u => def(u).name;
  const count = u => Math.ceil(u.hp / def(u).hp);
  const active = s => s.winner === null ? s.units[s.queue[0]] : null;
  const live = s => s.units.filter(u => u.hp > 0);
  const at = (s, pos) => s.units.find(u => u.hp > 0 && u.pos === pos);
  const engaged = (s, u, pos = u.pos) =>
    s.units.some(v => v.hp > 0 && v.side !== u.side && distance(pos, v.pos) === 1);
  const protectedByGuard = (s, u, pos = u.pos) =>
    s.units.some(v => v.hp > 0 && v.slot === 0 && v.id !== u.id &&
      v.side === u.side && distance(pos, v.pos) === 1);
  const armyCounts = () => D.units.map(a => a.map(d => d.count));
  function validArmies(armies) {
    return Array.isArray(armies) && armies.length === 2 && armies.every(a =>
      Array.isArray(a) && a.length === 6 && a.some(n => n > 0) &&
      a.every(n => Number.isInteger(n) && n >= 0 && n <= 999));
  }
  function create(options = {}) {
    const config = {
      map: Object.hasOwn(D.maps, options.map) ? options.map : 'sungate',
      mode: ['solo', 'hotseat', 'online'].includes(options.mode) ? options.mode : 'solo',
      human: options.human === 1 ? 1 : 0,
      first: options.first === 1 ? 1 : 0,
      difficulty: ['easy', 'normal', 'hard'].includes(options.difficulty) ? options.difficulty : 'normal',
      seed: (options.seed >>> 0) || 1,
      armies: validArmies(options.armies) ? options.armies.map(a => a.slice()) : armyCounts(),
      town: Boolean(options.town)
    };
    const units = D.units.flatMap((army, side) => army.map((d, slot) => {
      const hp = d.hp * config.armies[side][slot];
      return {
        id: side * 6 + slot, side, slot, hp, max: hp, pos: side ? mirror(start[slot]) : start[slot],
        guard: false, waited: false, replies: 0, fury: 0, ward: 0
      };
    }));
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
      (a.side === first ? -1 : 1)).map(u => u.id);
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
    active, live, at, engaged, protectedByGuard, armyCounts, validArmies, create, initiative, canWait,
    paths, choices, preview, spellTargets, spellAmount, act
  };
  root.BannerRules = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis);
