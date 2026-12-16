'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../src/data.js');
require('../src/town.js');
const E = globalThis.BannerTown.economy;

test('factions and units are sparse with index 2 hole reserved for wild monsters', () => {
  assert.equal(D.factions.length, 5);
  assert.equal(D.units.length, 5);
  for (const idx of [0, 1, 3, 4]) {
    assert.equal(idx in D.factions, true, `D.factions[${idx}] should exist`);
    assert.equal(idx in D.units, true, `D.units[${idx}] should exist`);
    assert.equal(D.units[idx].length, 6);
  }
  assert.equal(2 in D.factions, false, 'D.factions[2] must be a sparse hole');
  assert.equal(2 in D.units, false, 'D.units[2] must be a sparse hole');
  assert.equal(D.factions[2], undefined);
  assert.equal(D.units[2], undefined);
  assert.equal(D.monsters.length, 6);

  // Sparse holes are skipped by map/flat without throwing.
  const mappedFactions = D.factions.map(f => f.name);
  assert.equal(2 in mappedFactions, false);
  assert.equal(D.units.flat().length, 24);
});

test('playable list and rankFaction XOR mapping cover 0..23 and wild faction 2', () => {
  assert.deepEqual(D.playable, [0, 1, 3, 4]);

  for (const primary of D.playable) {
    const pIdx = D.playable.indexOf(primary);
    const seenByGroup = new Set();
    for (let rank = 0; rank < 24; rank++) {
      const expected = D.playable[pIdx ^ Math.floor(rank / 6)];
      const actual = D.rankFaction(primary, rank);
      assert.equal(actual, expected, `rankFaction(${primary}, ${rank})`);
      if (rank < 6) assert.equal(actual, primary);
      if (rank % 6 === 0) seenByGroup.add(actual);
      // Involution: applying the same rank group twice returns the primary faction.
      assert.equal(D.rankFaction(actual, rank), primary);
    }
    assert.deepEqual([...seenByGroup].sort((a, b) => a - b), [0, 1, 3, 4]);
  }

  // Backward compatibility with legacy 2-faction 0..11 ranks.
  for (let rank = 6; rank < 12; rank++) {
    assert.equal(D.rankFaction(0, rank), 1);
    assert.equal(D.rankFaction(1, rank), 0);
    assert.equal(D.rankFaction(3, rank), 4);
    assert.equal(D.rankFaction(4, rank), 3);
  }

  // Wild creatures stay faction 2.
  for (let rank = 0; rank < 6; rank++) {
    assert.equal(D.rankFaction(2, rank), 2);
  }

  // Out-of-bounds ranks and unknown primaries return undefined.
  assert.equal(D.rankFaction(0, -1), undefined);
  assert.equal(D.rankFaction(0, 24), undefined);
  assert.equal(D.rankFaction(0, 1.5), undefined);
  assert.equal(D.rankFaction(5, 0), undefined);
});

test('factions[3] Heartbough and factions[4] The Plague Baron metadata match spec', () => {
  assert.equal(D.factions[0].name, 'Dawnspire');
  assert.equal(D.factions[1].name, 'Hollow Court');

  const f3 = D.factions[3];
  assert.equal(f3.name, 'Heartbough');
  assert.equal(f3.hero, 'Archdruid Aveline');
  assert.equal(f3.portrait, 'assets/portraits/aveline.webp');
  assert.match(f3.color, /^#[0-9a-f]{6}$/i);
  const [r3, g3, b3] = [1, 3, 5].map(i => parseInt(f3.color.slice(i, i + 2), 16));
  assert.ok(g3 > r3 && g3 > b3, 'Heartbough color should be emerald green');

  const f4 = D.factions[4];
  assert.equal(f4.name, 'The Plague Baron');
  assert.equal(f4.hero, 'Baron Morcant');
  assert.equal(f4.portrait, 'assets/portraits/morcant.webp');
  assert.match(f4.color, /^#[0-9a-f]{6}$/i);
  const [r4, g4, b4] = [1, 3, 5].map(i => parseInt(f4.color.slice(i, i + 2), 16));
  assert.ok(r4 > g4 * 2 && r4 > b4 * 1.5, 'Plague Baron color should be oxblood red');
});

test('Heartbough and Plague Baron unit keys, plural names, and descriptions match spec', () => {
  assert.deepEqual(
    D.units[3].map(u => u.key),
    ['barkwarden', 'thornbow', 'sunmoth', 'hart', 'druid', 'elderwing']
  );
  assert.deepEqual(
    D.units[3].map(u => u.name),
    ['Barkwardens', 'Thornbows', 'Sunmoths', 'Hart Lancers', 'Grove Druids', 'Elderwing Owls']
  );
  assert.deepEqual(
    D.units[4].map(u => u.key),
    ['blightwarden', 'blowpiper', 'bloodgnat', 'mireknight', 'doctor', 'deathknell']
  );
  assert.deepEqual(
    D.units[4].map(u => u.name),
    ['Blight Wardens', 'Fen Blowpipers', 'Bloodgnats', 'Mire Knights', 'Plague Doctors', 'Deathknells']
  );

  // Globally unique troop keys across all playable factions and monsters.
  const allUnits = [...D.units.flat(), ...D.monsters];
  const keys = new Set(allUnits.map(u => u.key));
  assert.equal(keys.size, 30);

  // Every new troop has concise non-empty trait and ability description.
  for (const fi of [3, 4]) {
    for (const u of D.units[fi]) {
      assert.equal(typeof u.trait, 'string');
      assert.ok(u.trait.length >= 4 && u.trait.length <= 32, `${u.key} trait length`);
      assert.equal(typeof u.description, 'string');
      assert.ok(u.description.length >= 20 && u.description.length <= 160, `${u.key} description length`);
    }
  }
});

test('new factions preserve rank mechanics across all 6 slots', () => {
  const rankKeys = ['role', 'slot', 'speed', 'initiative', 'aura', 'range', 'flies', 'counters', 'charge', 'magic', 'elusive'];
  for (const fi of [3, 4]) {
    for (let slot = 0; slot < 6; slot++) {
      const ref = D.units[0][slot];
      const u = D.units[fi][slot];
      for (const prop of rankKeys) {
        assert.equal(u[prop], ref[prop], `faction ${fi} slot ${slot} ${prop}`);
      }
    }
  }
});

test('distinct stats, higher forest growth via counts, and balanced full-stack power', () => {
  const ehp = u => (u.count * u.hp) / (1 - u.armor / 100);
  const catalogs = Object.fromEntries(D.playable.map(fi => [fi, E.makeCatalog(D.units[fi])]));

  for (let slot = 0; slot < 6; slot++) {
    // Distinct per-creature stat tuples across all 4 playable factions in each slot.
    const sigs = new Set(D.playable.map(fi => {
      const u = D.units[fi][slot];
      return `${u.count}/${u.hp}/${u.damage}/${u.armor}`;
    }));
    assert.equal(sigs.size, 4, `slot ${slot} must have distinct stats for every faction`);

    // Forest (Heartbough) achieves higher weekly growth via larger counts than every other faction.
    const forestCount = D.units[3][slot].count;
    for (const other of [0, 1, 4]) {
      assert.ok(
        forestCount > D.units[other][slot].count,
        `slot ${slot}: Heartbough count (${forestCount}) should exceed faction ${other} (${D.units[other][slot].count})`
      );
      assert.ok(
        E.weeklyGrowth(catalogs[3], slot, false) > E.weeklyGrowth(catalogs[other], slot, false),
        `slot ${slot}: Heartbough base weekly growth should exceed faction ${other}`
      );
      assert.ok(
        E.weeklyGrowth(catalogs[3], slot, true) > E.weeklyGrowth(catalogs[other], slot, true),
        `slot ${slot}: Heartbough expanded weekly growth should exceed faction ${other}`
      );
    }

    // Valid stat ranges, visual sizing/crops, and balanced full-stack EHP/damage vs Dawnspire.
    const ref = D.units[0][slot];
    const refEhp = ehp(ref);
    const refDmg = ref.count * ref.damage;
    for (const fi of [3, 4]) {
      const u = D.units[fi][slot];
      assert.ok(Number.isInteger(u.count) && u.count >= 1);
      assert.ok(Number.isInteger(u.hp) && u.hp >= 1);
      assert.ok(Number.isInteger(u.damage) && u.damage >= 1);
      assert.ok(Number.isInteger(u.armor) && u.armor >= 1 && u.armor <= 60);
      assert.ok(typeof u.size === 'number' && u.size >= 0.7 && u.size <= 1.3);
      assert.ok(Array.isArray(u.crop) && u.crop.length === 3);
      assert.ok(u.crop[0] >= 1.2 && u.crop[0] <= 2.5);
      assert.ok(u.crop[1] >= 0 && u.crop[1] <= 100 && u.crop[2] >= 0 && u.crop[2] <= 100);

      const ehpRatio = ehp(u) / refEhp;
      const dmgRatio = (u.count * u.damage) / refDmg;
      assert.ok(ehpRatio >= 0.80 && ehpRatio <= 1.05, `faction ${fi} slot ${slot} EHP ratio ${ehpRatio.toFixed(2)}`);
      assert.ok(dmgRatio >= 0.80 && dmgRatio <= 1.05, `faction ${fi} slot ${slot} damage ratio ${dmgRatio.toFixed(2)}`);
    }
  }

  // Total full-stack army might stays balanced while leaving headroom for special abilities.
  const armyMight = fi => D.units[fi].reduce((sum, u, slot) => sum + u.count * E.unitMight(catalogs[fi][slot]), 0);
  const dawnMight = armyMight(0);
  for (const fi of [3, 4]) {
    const ratio = armyMight(fi) / dawnMight;
    assert.ok(ratio >= 0.85 && ratio <= 1.00, `faction ${fi} army might ratio ${ratio.toFixed(3)}`);
  }
});
