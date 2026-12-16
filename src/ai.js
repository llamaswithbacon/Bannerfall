/* The opponent evaluates the same legal orders and previews as a player.
 * Difficulty alters its decisions, never unit stats, mana, or the rules. */
(function (root) {
  'use strict';
  const R = root.BannerRules || require('./engine.js');
  const { def, count, distance } = R;
  function randomFor(s) {
    let n = (s.config.seed ^ Math.imul(0x9e3779b1, s.actions + 17)) >>> 0;
    return () => {
      n = Math.imul(n ^ n >>> 16,0x21f0aaad);
      n = Math.imul(n ^ n >>> 15,0x735a2d97);
      return ((n ^ n >>> 15) >>> 0) / 4294967296;
    };
  }
  const power = u => count(u) * def(u).damage;
  const threat = u => power(u) * (def(u).range ? 1.22 : def(u).elusive ? 1.15 : 1);
  const missing = u => u.max - u.hp;
  const healable = u => u.hp > 0 && !(u.decay > 0) && u.hp < u.max;
  // Value of a faction trait triggered by an attack. Healing counts what
  // would actually be restored; lingering effects count expected damage.
  function traitValue(s, u, t, to, p) {
    const T = R.TRAITS, k = R.ability(u), survives = p.kills < count(t);
    const friends = R.live(s).filter(v => v.side === u.side && v.id !== u.id);
    let heal = 0, harm = 0;
    if (k === 'lancer' || k === 'gnat') heal = healable(u) ? Math.min(missing(u), p.amount * (k === 'gnat' ? T.gnatDrain : T.lancerDrain)) : 0;
    if (k === 'pollen') for (const v of friends) if (healable(v) && distance(v.pos,to) === 1) heal += Math.min(missing(v), p.amount * T.pollen);
    if (k === 'druid') {
      const ally = friends.filter(healable).sort((a,b) => distance(to,a.pos) - distance(to,b.pos))[0];
      if (ally) heal = Math.min(missing(ally), p.amount * T.druidHeal);
    }
    if (survives) {
      if (k === 'thorn' || k === 'mire') harm += Math.min(def(t).speed, k === 'mire' ? T.mireSlow : T.thornSlow) * (def(t).range ? 1 : 4);
      if (k === 'blowpipe') harm += (count(t) - p.kills) * def(t).damage * T.weaken * 0.8;
      if (k === 'knell' && !(t.decay > 0)) harm += Math.max(1, t.max * T.decay) * T.decayRounds + (t.hp < t.max ? 6 : 0);
    }
    if (k === 'plague') {
      const tick = Math.max(1, count(u) * def(u).damage * T.disease) * T.diseaseRounds;
      harm += R.live(s).filter(v => v.side === t.side && !(v.diseaseRounds > 0) &&
        (v.id === t.id ? survives : distance(v.pos,t.pos) === 1)).length * tick;
    }
    return heal * 0.5 + harm * 0.6;
  }
  function bestSpell(s,u,level,random) {
    if (s.cast[u.side] || s.mana[u.side] < 3 || (level === 0 && random() < 0.72)) return null;
    let best = level === 2 ? 50 : 46, cmd = null;
    for (const key of ['bolt','mend','fury','ward']) {
      for (const t of R.spellTargets(s,key)) {
        const n = R.spellAmount(s,key,t);
        let score;
        if (key === 'bolt') {
          const kills = count(t) - Math.ceil((t.hp - n) / def(t).hp);
          score = n * 0.66 + kills * def(t).damage * 1.28 +
            (n >= t.hp ? 40 : 0) + (def(t).range ? 6 : 0);
          if (s.queue.includes(t.id)) score += 5;
        } else if (key === 'mend') {
          const revived = Math.ceil((t.hp + n) / def(t).hp) - count(t);
          score = n * 0.62 + revived * def(t).damage * 1.17 + (t.hp < 65 ? 9 : 0);
        } else if (key === 'fury') {
          const canHit = t.id === u.id && R.choices(s,t).attacks.size;
          score = power(t) * 0.67 + (canHit ? 13 : 0) + (def(t).range ? 8 : 0);
        } else {
          const exposed = R.engaged(s,t);
          score = Math.min(75, t.hp, threat(t) * 0.75) + (exposed ? 16 : -9);
        }
        score += random() * [30,12,4][level];
        if (score > best) {
          best = score;
          cmd = { type: 'cast', spell:key, target:t.id };
        }
      }
    }
    return cmd;
  }

  // Map the opponent's potential attack locations only once per decision.
  function exposure(s, u, foes) {
    const risk = new Float32Array(R.COLS * R.ROWS);
    for (const enemy of foes) {
      const weight = s.queue.includes(enemy.id) ? 1 : 0.47;
      if (def(enemy).range) continue;
      const reach = new Set(R.neighbors[enemy.pos]);
      for (const pos of R.paths(s,enemy).keys()) {
        for (const dest of R.neighbors[pos]) reach.add(dest);
      }
      for (const dest of reach) risk[dest] += power(enemy) * weight;
    }
    return risk;
  }

  function choose(s, difficulty = s.config.difficulty) {
    const u = R.active(s);
    if (!u) return null;
    const level = difficulty === 'easy' ? 0 : difficulty === 'hard' ? 2 : 1;
    const random = randomFor(s);
    const spell = bestSpell(s,u,level,random);
    if (spell) return spell;
    const {moves,attacks} = R.choices(s);
    const friends = R.live(s).filter(t => t.side === u.side && t.id !== u.id);
    const foes = R.live(s).filter(t => t.side !== u.side);
    const risk = level > 0 ? exposure(s,u,foes) : null;
    const d = def(u);
    const candidates = [];
    const add = (cmd, score) => candidates.push({ cmd, value:score + random() * [33,7,1.4][level] });
    for (const attack of attacks.values()) {
      const t = s.units[attack.target];
      for (const to of (level === 2 ? attack.landings : [attack.to])) {
        const spec = { ...attack, to, path:moves.get(to) || [] };
        const p = R.preview(s,spec,u);
        const kill = p.amount === t.hp;
        const enemyLoss = p.kills * def(t).damage;
        let score = 22 + p.amount * 0.66 + enemyLoss * 0.93;
        if (kill) score += 34 + (s.queue.includes(t.id) ? 13 : 0);
        if (def(t).range) score += spec.ranged ? 5 : 19;
        score += traitValue(s,u,t,to,p);
        if (level > 0) score -= p.reply * 0.30 + p.losses * d.damage * 0.35;
        // Striking Blight Wardens in melee poisons the survivors.
        if (level > 0 && !spec.ranged && R.ability(t) === 'blight' && p.kills < count(t) && p.losses < count(u))
          score -= Math.max(1, (count(t) - p.kills) * def(t).damage * R.TRAITS.poison) * R.TRAITS.poisonRounds * 0.4;
        if (level === 2) {
          score -= Math.min(u.hp, risk[to]) * 0.12;
          if (R.protectedByGuard(s,u,to)) score += 6;
          if (!d.range && !spec.ranged) score += foes.filter(v =>
            v.id !== t.id && def(v).range && distance(to,v.pos) === 1).length * 10;
          if (p.reply === u.hp) score -= 10;
        }
        add({type:'attack', target:t.id, to},score);
      }
    }

    // Ranged troops attempt to break contact if it will restore a useful shot.
    if (d.range && R.engaged(s,u) && !s.steps && level > 0) {
      for (const to of moves.keys()) {
        const gap = Math.min(...foes.map(t => distance(t.pos,to)));
        if (gap <= 1) continue;
        const safe = R.protectedByGuard(s,u,to);
        const score = 11 + gap * 4 + (safe ? 12 : 0) + power(u) * 0.28 - (risk ? risk[to] * 0.10 : 0);
        add({type:'move',to},score);
      }
    }

    if (!attacks.size && !s.steps) {
      // Use actual walking distance, including detours around a blocked pass.
      const cost = new Map();
      for (const t of foes) {
        const targetBias = (def(t).range ? 1.10 : 0) + (t.hp < power(u) ? 0.9 : 0);
        const seen = new Set([t.pos]);
        const q = [[t.pos,0]];
        for (let i = 0; i < q.length; i++) {
          const [p,len] = q[i];
          const value = len - targetBias;
          if (!cost.has(p) || cost.get(p) > value) cost.set(p,value);
          for (const n of R.neighbors[p]) {
            if (seen.has(n) || (!d.flies && R.rocks[s.config.map].has(n))) continue;
            seen.add(n);
            q.push([n,len+1]);
          }
        }
      }
      const base = cost.get(u.pos);
      for (const [to,path] of moves) {
        const delta = base - (cost.get(to) ?? 20);
        let score = delta * 11 + path.length * 0.6 - Math.abs(3 - R.row(to)) * 0.5;
        if (level > 0) {
          if (R.protectedByGuard(s,u,to)) score += 5;
          const support = friends.filter(v => distance(v.pos,to) <= 2);
          score += Math.min(7, support.length * 2);
          if (d.aura) score += friends.filter(v => distance(v.pos,to) === 1).length * 5;
          if (R.ability(u) === 'regen') score += friends.filter(v => distance(v.pos,to) === 1 && v.hp < v.max).length * 3;
          if (risk) score -= Math.min(u.hp,risk[to]) * (level === 2 ? 0.22 : 0.10);
        }
        add({type:'move',to},score);
      }
      const canDelay = R.canWait(s) && foes.some(t => s.queue.includes(t.id) && !t.waited);
      if (canDelay && !d.range) {
        const gap = Math.min(...foes.map(t=>distance(t.pos,u.pos)));
        if (gap <= d.speed + 5) add({type:'wait'},d.speed * ([6,7,8][level] + random() * 6));
      }
    }
    if (!candidates.length) return {type:'defend'};
    candidates.sort((a,b) => b.value - a.value);
    if (level === 0 && random() < 0.20) {
      if (R.canWait(s) && !attacks.size) return {type:'wait'};
      return candidates[Math.floor(random() * Math.min(candidates.length,5))].cmd;
    }
    return candidates[0].cmd;
  }
  const api = { choose };
  root.BannerAI = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis);
