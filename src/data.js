/* Bannerfall • All unit values are per creature. A stack acts as one. */
(function (root) {
  'use strict';
  const factions = [
    { name: 'Dawnspire', hero: 'Lady Elara', portrait: 'assets/portraits/elara.webp', color: '#67c8ff' },
    { name: 'Hollow Court', hero: 'Lord Vael', portrait: 'assets/portraits/vael.webp', color: '#d3a1ff' }
  ];

  // Class rules are shared by the opposite ranks. Counts and individual
  // durability differ, so the two armies lose attack power at different rates.
  const ranks = [
    { role: 'Infantry', trait: 'Shield wall', description: 'Adjacent allies take 15% less damage from troop attacks.', speed: 3, initiative: 5, aura: true },
    { role: 'Archer', trait: 'Longshot', description: 'Shoot across the field. Beyond 6 hexes, deal 65% damage. Adjacent enemies force a half-strength melee attack.', speed: 3, initiative: 8, range: 6 },
    { role: 'Flying', trait: 'Vigilance', description: 'Fly over troops and obstacles. Can retaliate twice each round.', speed: 6, initiative: 13, flies: true, counters: 2 },
    { role: 'Cavalry', trait: 'Charge', description: 'Gain 8% attack damage per hex traveled before a strike, up to 40%.', speed: 5, initiative: 10, charge: true },
    { role: 'Caster', trait: 'Arcane shot', description: 'Ranged attacks ignore armor. Beyond 5 hexes, deal 65% damage. Adjacent enemies force a half-strength melee attack.', speed: 3, initiative: 6, range: 5, magic: true },
    { role: 'Flying', trait: 'Swoop', description: 'Fly over troops and obstacles. Enemies cannot retaliate against this stack’s attacks.', speed: 5, initiative: 11, flies: true, elusive: true }
  ];
  function army(rows) {
    return rows.map(([key, name, count, hp, damage, armor, size, crop], slot) =>
      ({ ...ranks[slot], slot, key, name, count, hp, damage, armor, size, crop }));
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
  const data = { factions, units, monsters, spells, maps, maxMana: 15 };
  root.BannerData = data;
  if (typeof module !== 'undefined' && module.exports) module.exports = data;
})(globalThis);
