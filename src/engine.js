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
  // Army traditions that can be recruited, in the order used to decode ranks.
  // Faction 2 is always the wild pack and only ever fields six ranks.
  const TRADITIONS = [0,1,3,4];
  const hasRoster = f => f === 2 || (TRADITIONS.includes(f) && Array.isArray(D.units[f]) && D.units[f].length === 6);
  // Rank r belongs to block floor(r / 6). A primary tradition sees the others
  // in the order given by XOR of its index, so 0 and 1 (and 3 and 4) are partners
  // and the original twelve-count layout keeps its meaning.
  function rankFaction(primary, rank) {
    if (typeof D.rankFaction === 'function') return D.rankFaction(primary, rank);
    if (primary === 2) return rank < 6 ? 2 : undefined;
    const i = TRADITIONS.indexOf(primary);
    return i < 0 ? undefined : TRADITIONS[i ^ Math.floor(rank / 6)];
  }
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
  const armyCounts = (factions = [0,1]) => factions.map(f => roster(f).map(d => d.count));
  const validCount = n => Number.isInteger(n) && n >= 0 && n <= 999;
  function validArmies(armies) {
    return Array.isArray(armies) && armies.length === 2 && Array.from(armies).every(a =>
      Array.isArray(a) && a.length === 6 && a.some(n => n > 0) &&
      Array.from(a).every(n => Number.isInteger(n) && n >= 0 && n <= 999));
  }
  // Overworld forces. Each flank sends 6 counts of its primary tradition, 12
  // where indices 6 to 11 hold its partner tradition, or 24 covering all four
  // traditions in rankFaction order. Wild packs only field their own six
  // creatures. A town can hold four garrison stacks beside a visiting six, so
  // at most ten stacks may live.
  const FORCE_LIMIT = 10;
  const validFaction = f => Number.isInteger(f) && hasRoster(f);
  function validForces(armies, factions = [0,1]) {
    if (!Array.isArray(armies) || armies.length !== 2) return false;
    if (!Array.isArray(factions) || factions.length !== 2 || !factions.every(validFaction)) return false;
    return armies.every((a, side) => Array.isArray(a) &&
      (a.length === 6 || ((a.length === 12 || a.length === 24) && factions[side] !== 2)) &&
      a.every(validCount) && a.some(n => n > 0) &&
      a.filter(n => n > 0).length <= FORCE_LIMIT &&
      a.every((n, rank) => !n || hasRoster(rankFaction(factions[side], rank))));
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
      armies: mixed || validArmies(options.armies) ? options.armies.map(a => Array.from(a))
        // Defaults follow each flank's tradition. A wild flank keeps the
        // historical fallback of its seat's tradition counts.
        : armyCounts(factions.map((f, side) => f === 2 ? side : f)),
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
        if (army[rank] > 0) units.push(unit(side, rankFaction(factions[side], rank), rank % 6, rank, army[rank]));
      }
    }
    units.forEach((u, i) => { u.id = i; });
    deploy(units, config.map);
    const s = {
      version: 1, config, units, round: 0, steps: 0, actions: 0, winner: null, reason: '',
      mana: [D.maxMana, D.maxMana], cast: [false,false], queue: [], history: []
    };
    beginRound(s, []);
    return s;
  }

  function initiative(s, round = s.round) {
    const first = (s.config.first + round - 1) % 2;
    return live(s).sort((a,b) => def(b).initiative - def(a).initiative ||
      (a.side !== b.side ? (a.side === first ? -1 : 1) : a.id - b.id)).map(u => u.id);
  }
  // Faction traits by tradition and slot. The roster supplies the role flags
  // (aura, range, flies, charge, magic, elusive); these add each troop's
  // own effect. Every number lives in TRAITS so descriptions can quote it.
  const TRAITS = {
    regen: 0.06,          // Barkwardens: adjacent allies regain 6% of full health each round
    thornSlow: 1,         // Thornbows: target loses 1 speed on its next activation
    pollen: 0.30,         // Sunmoths: after attacking, adjacent allies heal 30% of the damage dealt
    lancerDrain: 0.25,    // Hart Lancers: heal 25% of the damage their attacks deal
    druidHeal: 0.50,      // Grove Druids: nearest wounded ally heals 50% of the damage dealt
    regrow: 0.50,         // Elderwing Owls: once per battle, regrow lost members up to 50% of full health
    poison: 0.25,         // Blight Wardens: melee attackers take 25% of the Wardens' strike each round
    poisonRounds: 2,
    weaken: 0.25,         // Fen Blowpipers: target's next attacks or retaliations deal 25% less
    weakenHits: 2,
    gnatDrain: 0.20,      // Bloodgnats: heal 20% of the damage of every strike, retaliations included
    mireSlow: 2,          // Mire Knights: target loses 2 speed on its next activation
    disease: 0.10,        // Plague Doctors: target and enemies beside it take 10% of the Doctors' strike each round
    diseaseRounds: 2,
    decay: 0.04,          // Deathknells: target loses 4% of full health each round and cannot be healed
    decayRounds: 2
  };
  const ABILITIES = {
    3: ['regen', 'thorn', 'pollen', 'lancer', 'druid', 'regrow'],
    4: ['blight', 'blowpipe', 'gnat', 'mire', 'plague', 'knell']
  };
  const ability = u => ABILITIES[u.faction ?? u.side]?.[u.slot] || null;
  const speed = u => Math.max(1, def(u).speed - (u.slow || 0));
  // Damage over time per round, from a stack's full strike strength.
  const strength = (u, rate) => Math.max(1, Math.round(count(u) * def(u).damage * rate));
  const decayTick = u => Math.max(1, Math.round(u.max * TRAITS.decay));
  const healable = u => u.hp > 0 && !(u.decay > 0) && u.hp < u.max;

  function heal(s, events, source, v, amount, kind) {
    if (!healable(v)) return 0;
    const n = Math.min(Math.round(amount), v.max - v.hp);
    if (n <= 0) return 0;
    const before = count(v);
    v.hp += n;
    const revived = count(v) - before;
    const verb = { regen: 'regenerate', pollen: 'gain pollen for', drain: 'drain', druid: 'are mended for',
      regrow: 'regrow' }[kind] || 'heal';
    remember(s, v.side, `${name(v)} ${verb} ${n} health${revived ? ` (+${revived})` : ''}.`);
    events.push({ type: 'heal', actor: source.id, target: v.id, kind, amount: n, delta: revived, hp: v.hp });
    return n;
  }
  function afflict(s, events, source, v, kind, value, rounds) {
    if (!v.hp) return;
    if (kind === 'slow' || kind === 'weak') v[kind] = Math.max(v[kind] || 0, value);
    else if (kind === 'decay') v.decay = Math.max(v.decay || 0, rounds);
    else {
      v[kind] = Math.max(v[kind] || 0, value);
      v[kind + 'Rounds'] = Math.max(v[kind + 'Rounds'] || 0, rounds);
    }
    const text = { slow: `are slowed by ${value}`, weak: 'are weakened', poison: 'are poisoned',
      disease: 'are diseased', decay: 'begin to decay' }[kind];
    remember(s, v.side, `${name(v)} ${text}.`);
    events.push({ type: 'status', actor: source.id, target: v.id, kind, value: kind === 'decay' ? rounds : value });
  }
  function clearStatus(u) {
    for (const k of ['slow','weak','poison','poisonRounds','disease','diseaseRounds','decay']) if (u[k]) u[k] = 0;
  }
  // After an attacker strikes (and any retaliation), apply its trait.
  function afterAttack(s, events, a, t, dealt, ranged) {
    const k = ability(a);
    if (a.hp && dealt) {
      if (k === 'lancer') heal(s, events, a, a, dealt * TRAITS.lancerDrain, 'drain');
      if (k === 'pollen') for (const v of live(s)) {
        if (v.side === a.side && v.id !== a.id && distance(v.pos, a.pos) === 1) heal(s, events, a, v, dealt * TRAITS.pollen, 'pollen');
      }
      if (k === 'druid') {
        const ally = live(s).filter(v => v.side === a.side && v.id !== a.id && healable(v))
          .sort((p, q) => distance(a.pos, p.pos) - distance(a.pos, q.pos) || p.hp / p.max - q.hp / q.max || p.id - q.id)[0];
        if (ally) heal(s, events, a, ally, dealt * TRAITS.druidHeal, 'druid');
      }
    }
    if (dealt && t.hp) {
      if (k === 'thorn') afflict(s, events, a, t, 'slow', TRAITS.thornSlow);
      if (k === 'mire') afflict(s, events, a, t, 'slow', TRAITS.mireSlow);
      if (k === 'blowpipe') afflict(s, events, a, t, 'weak', TRAITS.weakenHits);
      if (k === 'knell') afflict(s, events, a, t, 'decay', 0, TRAITS.decayRounds);
    }
    if (dealt && k === 'plague' && a.hp) {
      const tick = strength(a, TRAITS.disease);
      for (const v of live(s)) {
        if (v.side === t.side && (v.id === t.id || distance(v.pos, t.pos) === 1))
          afflict(s, events, a, v, 'disease', tick, TRAITS.diseaseRounds);
      }
    }
    // Blight Wardens poison any troop that strikes them in melee.
    if (!ranged && a.hp && t.hp && ability(t) === 'blight')
      afflict(s, events, t, a, 'poison', strength(t, TRAITS.poison), TRAITS.poisonRounds);
  }
  function tick(s, events, u, kind, amount) {
    amount = Math.min(u.hp, amount);
    const before = count(u);
    u.hp -= amount;
    const kills = before - count(u);
    remember(s, u.side, `${name(u)} suffer ${amount} from ${kind}${kills ? ` (−${kills})` : ''}.`);
    events.push({ type: 'affliction', actor: u.id, target: u.id, kind, amount, kills, hp: u.hp });
    if (!u.hp) { clearStatus(u); u.guard = false; u.fury = 0; u.ward = 0; }
  }
  // Lingering effects resolve at the start of each round, before the order of
  // play: damage first, then regeneration once any decay has run its course.
  function roundEffects(s, events) {
    for (const u of s.units) {
      if (!u.hp) continue;
      // A stack that dies has every effect cleared by tick().
      for (const kind of ['poison','disease']) {
        if (u.hp && u[kind + 'Rounds'] > 0) {
          tick(s, events, u, kind, u[kind]);
          if (u.hp && --u[kind + 'Rounds'] === 0) u[kind] = 0;
        }
      }
      if (u.hp && u.decay > 0) {
        tick(s, events, u, 'decay', decayTick(u));
        if (u.hp) u.decay--;
      }
    }
    for (const w of live(s)) {
      if (ability(w) === 'regen') for (const v of live(s)) {
        if (v.side === w.side && v.id !== w.id && distance(v.pos, w.pos) === 1)
          heal(s, events, w, v, Math.max(1, v.max * TRAITS.regen), 'regen');
      }
      if (ability(w) === 'regrow' && !w.regrown && healable(w) && count(w) < w.max / def(w).hp) {
        if (heal(s, events, w, w, w.max * TRAITS.regrow, 'regrow')) w.regrown = true;
      }
    }
  }
  function beginRound(s, events) {
    s.round++;
    s.cast = [false,false];
    for (const u of s.units) {
      u.waited = false;
      u.replies = def(u).counters || 1;
    }
    if (s.round > 1) {
      roundEffects(s, events);
      const left = s.units.some(u => u.side === 0 && u.hp), right = s.units.some(u => u.side === 1 && u.hp);
      if (!left || !right) return finish(s, left ? 0 : right ? 1 : 2, 'elimination');
    }
    s.queue = initiative(s);
    active(s).guard = false;
  }
  // Text for the UI describing a stack's lingering effects.
  function status(u) {
    const out = [];
    if (u.slow > 0) out.push(`Slowed: −${u.slow} speed next turn`);
    if (u.weak > 0) out.push(`Weakened: next ${u.weak === 1 ? 'strike deals' : u.weak + ' strikes deal'} ${Math.round(TRAITS.weaken * 100)}% less`);
    if (u.poisonRounds > 0) out.push(`Poisoned: ${u.poison} damage for ${u.poisonRounds} ${u.poisonRounds === 1 ? 'round' : 'rounds'}`);
    if (u.diseaseRounds > 0) out.push(`Diseased: ${u.disease} damage for ${u.diseaseRounds} ${u.diseaseRounds === 1 ? 'round' : 'rounds'}`);
    if (u.decay > 0) out.push(`Decaying: ${decayTick(u)} damage for ${u.decay} ${u.decay === 1 ? 'round' : 'rounds'}, cannot be healed`);
    if (ability(u) === 'regrow' && u.hp) out.push(u.regrown ? 'Regrowth spent' : 'Regrowth ready');
    return out.join(' · ');
  }
  function canWait(s) {
    const a = active(s);
    return Boolean(a && !s.steps && !a.waited && s.queue.some(id =>
      id !== a.id && !s.units[id].waited && s.units[id].hp > 0));
  }

  // The paths include the landing tile, never the starting tile. Flying stacks
  // may cross a blocked hex but must still land on unoccupied ground.
  function paths(s, u, limit = speed(u)) {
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
    if (attacker.weak) amount *= 1 - TRAITS.weaken;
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
      if (key === 'mend') return healable(v);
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
      if(!u.hp){u.guard=false;u.fury=0;u.ward=0;clearStatus(u);}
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
        const faction = rank < 6 ? factions[side] : rankFaction(factions[side], rank);
        if ((u.faction ?? u.side) !== faction) return false;
        const health = def(u).hp;
        if (!whole(u.max, 0, c.armies[side][rank] * health) || u.max % health) return false;
        if (!whole(u.hp, 0, u.max) || !whole(u.pos) || !tileSet.has(u.pos)) return false;
        if (!flag(u.guard) || !flag(u.waited) || !whole(u.replies, 0, 9) ||
          !whole(u.fury, 0, 9) || !whole(u.ward, 0, 9)) return false;
        // Faction effects are only stored once they have applied.
        for (const k of ['slow','weak','poisonRounds','diseaseRounds','decay']) if (u[k] !== undefined && !whole(u[k], 0, 9)) return false;
        for (const k of ['poison','disease']) if (u[k] !== undefined && !whole(u[k], 0, 99999)) return false;
        if (u.regrown !== undefined && !flag(u.regrown)) return false;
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
          Array.isArray(a) && a.length <= 24 && a.every(validCount))))) return false;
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
          events.push({ type:'round', round:s.round + 1 });
          beginRound(s,events);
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
    if (a.weak) a.weak--;
    const verb = counter ? 'retaliate against' : ranged ? 'shoot' : 'strike';
    remember(s, a.side, `${name(a)} ${verb} ${name(t)} for ${amount}${kills ? ` (−${kills})` : ''}.`);
    events.push({ type: 'strike', actor:a.id, target:t.id, amount, kills, ranged, counter, hp:t.hp });
    if (!t.hp) { clearStatus(t); }
    // Bloodgnats feed on every strike, retaliations included.
    if (amount && a.hp && ability(a) === 'gnat') heal(s, events, a, a, amount * TRAITS.gnatDrain, 'drain');
    return amount;
  }
  // A stack's activation is over: a slow only lasts for one activation.
  function done(s, a) {
    s.queue.shift();
    if (a.slow) a.slow = 0;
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
      remember(s, side, `${s.names?.[side] || D.factions[s.config.factions?.[side] ?? side]?.hero || D.factions[side].hero} casts ${sp.name} on ${name(t)}${outcome}.`);
      events.push({ type:'cast', actor:a.id, target:t.id, spell:key, amount:n, delta, hp:t.hp });
      // If a spell removes the only adjacent enemy after moving, finish the move.
      const endMove = s.steps > 0 && !engaged(s,a);
      if (endMove) done(s,a);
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
      done(s,a);
      a.guard = true;
      remember(s,side,`${name(a)} defend until their next turn.`);
      events.push({ type:'defend', actor:a.id });
    } else if (cmd.type === 'move') {
      const path = choices(s).moves.get(cmd.to);
      if (!path) return null;
      moveTo(s,events,a,cmd.to,path);
      remember(s,side,`${name(a)} ${def(a).flies ? 'fly' : 'move'} ${path.length} ${path.length === 1 ? 'hex' : 'hexes'}.`);
      if (engaged(s,a)) return resolve(s,events,false);
      done(s,a);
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
      done(s,a);
      if (spec.path.length) moveTo(s,events,a,spec.to,spec.path);
      const dealt = strike(s,events,a,t,forecast.amount,spec.ranged,false);
      if (forecast.reply && t.hp) strike(s,events,t,a,Math.min(a.hp,forecast.reply),false,true);
      afterAttack(s,events,a,t,dealt,spec.ranged);
    } else return null;
    return resolve(s,events);
  }

  const api = {
    COLS, ROWS, LIMIT, TRAITS, TRADITIONS, tile, col, row, x, mirror, tiles, neighbors, distance, rocks, def, name, count,
    FORCE_LIMIT, rankFaction, validFaction, ability, speed, status, active, live, at, engaged, protectedByGuard, roster, armyCounts, validArmies, validForces, create,
    initiative, canWait, paths, choices, preview, spellTargets, spellAmount, withdraw, validBattleSave, act
  };
  root.BannerRules = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis);
