/* Bannerfall • All unit values are per creature. A stack acts as one. */
(function (root) {
  'use strict';
  const factions = [
    { name: 'Dawnspire', hero: 'Lady Elara', portrait: 'assets/portraits/elara.webp', color: '#67c8ff' },
    { name: 'Hollow Court', hero: 'Lord Vael', portrait: 'assets/portraits/vael.webp', color: '#d3a1ff' }
  ];
  // Leave index 2 as a sparse hole reserved for wild creatures (D.monsters).
  factions[3] = { name: 'Heartbough', hero: 'Archdruid Aveline', portrait: 'assets/portraits/aveline.webp', color: '#34cf7c' };
  factions[4] = { name: 'The Plague Baron', hero: 'Baron Morcant', portrait: 'assets/portraits/morcant.webp', color: '#c9404d' };

  const playable = [0, 1, 3, 4];
  function rankFaction(primary, rank) {
    if (primary === 2) return 2;
    const index = playable.indexOf(primary);
    if (index < 0 || !Number.isInteger(rank) || rank < 0 || rank >= playable.length * 6) return undefined;
    return playable[index ^ Math.floor(rank / 6)];
  }

  // Class rules are shared by the opposite ranks. Counts and individual
  // durability differ, so the armies lose attack power at different rates.
  const ranks = [
    { role: 'Infantry', trait: 'Shield wall', description: 'Adjacent allies take 15% less damage from troop attacks.', speed: 3, initiative: 5, aura: true },
    { role: 'Archer', trait: 'Longshot', description: 'Shoot across the field. Beyond 6 hexes, deal 65% damage. Adjacent enemies force a half-strength melee attack.', speed: 3, initiative: 8, range: 6 },
    { role: 'Flying', trait: 'Vigilance', description: 'Fly over troops and obstacles. Can retaliate twice each round.', speed: 6, initiative: 13, flies: true, counters: 2 },
    { role: 'Cavalry', trait: 'Charge', description: 'Gain 8% attack damage per hex traveled before a strike, up to 40%.', speed: 5, initiative: 10, charge: true },
    { role: 'Caster', trait: 'Arcane shot', description: 'Ranged attacks ignore armor. Beyond 5 hexes, deal 65% damage. Adjacent enemies force a half-strength melee attack.', speed: 3, initiative: 6, range: 5, magic: true },
    { role: 'Flying', trait: 'Swoop', description: 'Fly over troops and obstacles. Enemies cannot retaliate against this stack’s attacks.', speed: 5, initiative: 11, flies: true, elusive: true }
  ];
  function army(rows) {
    return rows.map(([key, name, count, hp, damage, armor, size, crop, extra], slot) =>
      ({ ...ranks[slot], slot, key, name, count, hp, damage, armor, size, crop, ...extra }));
  }
  // size is relative to a hex width. crop is [scale, focal x, focal y] in the portrait.
  const units = [
    army([
      ['guard', 'Sun Guards', 18, 15, 4, 24, 0.86, [1.86, 62, 29]],
      ['ranger', 'Longbows', 14, 12, 5, 6, 0.88, [2.05, 47, 30]],
      ['griffin', 'Griffins', 6, 36, 12, 12, 1.15, [1.95, 73, 44]],
      ['cavalier', 'Cavaliers', 5, 50, 15, 18, 1.08, [1.72, 61, 36]],
      ['sage', 'Archmages', 7, 23, 9, 5, 0.93, [2.04, 48, 31]],
      ['seraph', 'Seraphs', 3, 70, 24, 14, 1.06, [2.02, 63, 35]]
    ]),
    army([
      ['sentinel', 'Bone Guards', 24, 11, 3, 25, 0.94, [1.92, 45, 30]],
      ['stalker', 'Grave Bows', 18, 9, 4, 8, 0.90, [2.00, 52, 30]],
      ['gargoyle', 'Gargoyles', 8, 27, 9, 12, 1.12, [2.00, 27, 48]],
      ['reaver', 'Dread Riders', 6, 42, 12, 18, 1.09, [1.65, 49, 34]],
      ['lich', 'Liches', 9, 18, 7, 5, 0.89, [2.12, 48, 27]],
      ['dragon', 'Bone Dragons', 2, 105, 36, 14, 1.20, [1.90, 27, 44]]
    ])
  ];
  // Leave index 2 as a sparse hole; wild packs come from D.monsters.
  units[3] = army([
    ['barkwarden', 'Barkwardens', 33, 8, 2, 20, 0.95, [1.88,63,28],
      { trait: 'Living wall', description: 'Adjacent allies take 15% less damage from troop attacks and regenerate 6% of full health each round.' }],
    ['thornbow', 'Thornbows', 22, 7, 3, 5, 0.89, [2.02,50,30],
      { trait: 'Briar shot', description: 'Shoot up to 6 hexes at full power and reduce enemy speed by 1 next turn. Adjacent enemies force a half-strength melee attack.' }],
    ['sunmoth', 'Sunmoths', 11, 19, 6, 8, 1.08, [1.86,73,46],
      { trait: 'Healing pollen', description: 'Fly over obstacles, retaliate twice each round, and heal adjacent allies for 30% of attack damage.' }],
    ['hart', 'Hart Lancers', 8, 30, 8, 16, 1.10, [1.72,64,38],
      { trait: 'Verdant charge', description: 'Gain up to 40% damage by charging across hexes and heal for 25% of attack damage.' }],
    ['druid', 'Grove Druids', 11, 14, 5, 6, 0.92, [1.92,64,28],
      { trait: 'Grove magic', description: 'Ranged magic ignores armor up to 5 hexes and heals the nearest wounded ally for 50% of damage. Half strength in melee.' }],
    ['elderwing', 'Elderwing Owls', 4, 48, 16, 12, 1.14, [1.92,74,46],
      { trait: 'Canopy swoop', description: 'Fly over obstacles without enemy retaliation. Once per battle after losing an owl, regrow up to 50% of full health next round.' }]
  ]);
  units[4] = army([
    ['blightwarden', 'Blight Wardens', 16, 16, 4, 26, 0.96, [1.92,50,31],
      { trait: 'Venom wall', description: 'Adjacent allies take 15% less damage from troop attacks, and melee attackers take 25% of a strike as poison each round for 2 rounds.' }],
    ['blowpiper', 'Fen Blowpipers', 20, 8, 3, 7, 0.87, [2,56,36],
      { trait: 'Blight darts', description: 'Shoot up to 6 hexes at full power and weaken the next 2 enemy strikes by 25%. Adjacent enemies force a half-strength melee attack.' }],
    ['bloodgnat', 'Bloodgnats', 9, 22, 7, 9, 1.06, [1.95,29,44],
      { trait: 'Blood drain', description: 'Fly over obstacles, retaliate twice each round, and heal for 20% of every strike.' }],
    ['mireknight', 'Mire Knights', 4, 56, 17, 21, 1.12, [1.56,44,44],
      { trait: 'Mire charge', description: 'Gain up to 40% damage by charging across hexes and reduce enemy speed by 2 next turn.' }],
    ['doctor', 'Plague Doctors', 8, 19, 7, 7, 0.91, [1.98,45,29],
      { trait: 'Spreading plague', description: 'Ranged magic ignores armor up to 5 hexes and infects the target and adjacent enemies for 10% of a strike each round for 2 rounds. Half strength in melee.' }],
    ['deathknell', 'Deathknells', 2, 96, 32, 16, 1.18, [1.92,31,31],
      { trait: 'Toll of decay', description: 'Fly over obstacles without enemy retaliation. Decay blocks healing and drains 4% of full health each round for 2 rounds.' }]
  ]);
  // Wild creatures use the familiar six battlefield roles but cannot be
  // bought or recruited. A guarding pack fights without a commander.
  const monsters = army([
    ['mossback', 'Moss Golems', 4, 38, 8, 24, .99, [1.68, 38, 33]],
    ['quillboar', 'Quillboars', 6, 15, 5, 9, .92, [1.68, 30, 56]],
    ['stormwing', 'Stormwings', 3, 29, 9, 10, 1.1, [1.87, 31, 42]],
    ['direwolf', 'Dire Wolves', 5, 19, 7, 9, 1.04, [1.8, 27, 37]],
    ['wildwisp', 'Grove Wisps', 4, 19, 7, 4, .94, [1.76, 42, 34]],
    ['firedrake', 'Ember Drakes', 2, 73, 23, 16, 1.13, [1.84, 28, 45]]
  ]);
  const spells = {
    bolt: { name: 'Stormbolt', cost: 5, enemy: true, effect: 64, description: 'Deal 64 damage to one enemy. Ignores armor and defending.' },
    mend: { name: 'Restoration', cost: 5, effect: 84, description: 'Restore up to 84 health, including fallen troops in a surviving stack.' },
    fury: { name: 'Blazing Edge', cost: 3, effect: 2, description: 'Boost an ally’s next two attacks or retaliations by 50%.' },
    ward: { name: 'Crystal Ward', cost: 4, effect: 2, description: 'Halve the next two hits against one ally, including magic.' }
  };
  // Each obstruction is [column, row, artwork]. Opposite flanks are mirrored.
  const maps = {
    sungate: { name: 'Sunfall Vale', description: 'Open grassland with sheltered flanks.',
      rocks: [[4, 1, 'pillar'], [7, 1, 'crags'], [5, 4, 'stone'], [7, 4, 'stump']] },
    frost: { name: 'Frostmere', description: 'A broken ridge divides the center.',
      rocks: [[4, 0, 'stone'], [8, 0, 'crags'], [6, 2, 'pillar'], [5, 3, 'crags'], [6, 3, 'stone'], [6, 4, 'pillar'], [4, 6, 'crags'], [8, 6, 'stone']] },
    ember: { name: 'Ember Rift', description: 'Two rocky wings frame a wide central lane.',
      rocks: [[3, 1, 'stump'], [8, 1, 'stone'], [4, 2, 'crags'], [8, 2, 'pillar'], [4, 4, 'stone'], [8, 4, 'crags'], [3, 5, 'pillar'], [8, 5, 'stump']] }
  };
  const data = { factions, playable, rankFaction, units, monsters, spells, maps, maxMana: 15 };
  root.BannerData = data;
  if (typeof module !== 'undefined' && module.exports) module.exports = data;
})(globalThis);
