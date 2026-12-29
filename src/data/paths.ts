export interface PathPreview {
  id: string;
  name: string;
  focus: string;
  auras: { name: string; effect: string }[];
}

export const PATH_PREVIEWS: Record<string, PathPreview[]> = {
  fighter: [
    {
      id: 'knight',
      name: 'Knight',
      focus: 'Pure martial path. Better armor, defensive stances, higher HP growth, and heavy weapons. No spells. Coming later at the Mentors\' Hall.',
      auras: [
        { name: 'Shield Wall', effect: 'Adjacent allies gain Defense.' },
        { name: 'Intercept', effect: 'Chance to take a blow aimed at an adjacent ally.' },
      ],
    },
    {
      id: 'paladin',
      name: 'Paladin',
      focus: 'Hybrid path. A small holy list, undead bonuses, and medium armor. Coming later at the Mentors\' Hall.',
      auras: [
        { name: 'Aura of Resolve', effect: 'Minor resistance, or a little Accuracy, for adjacent allies.' },
        { name: 'Healing Presence', effect: 'A small HP recovery each round for adjacent allies.' },
      ],
    },
  ],
  cleric: [
    {
      id: 'high_priest',
      name: 'High Priest',
      focus: 'Stronger party healing and revival, with protective auras later. Coming later at the Mentors\' Hall.',
      auras: [
        { name: 'Aura of Mending', effect: 'Adjacent allies recover a little, or receive healing more fully.' },
        { name: 'Sanctified Ground', effect: 'Adjacent allies resist harmful statuses.' },
      ],
    },
    {
      id: 'inquisitor',
      name: 'Inquisitor',
      focus: 'Offensive holy damage, dispel and silence, and better front-line weapon use. Coming later at the Mentors\' Hall.',
      auras: [
        { name: 'Aura of Judgment', effect: 'Adjacent allies strike undead more surely.' },
        { name: 'Zone of Silence', effect: 'Allied attacks may weaken enemy casting.' },
      ],
    },
  ],
  mage: [
    {
      id: 'archmage',
      name: 'Archmage',
      focus: 'Larger mana, stronger area and single-target spells. Coming later at the Mentors\' Hall.',
      auras: [
        { name: 'Arcane Reservoir', effect: 'A little mana returns, or spells cost less, for adjacent allies.' },
        { name: 'Spell Intensity', effect: 'Adjacent allies\' spell damage and healing rise slightly.' },
      ],
    },
    {
      id: 'chronomancer',
      name: 'Chronomancer',
      focus: 'Initiative, haste and slow, and limited turn tricks. Coming later at the Mentors\' Hall.',
      auras: [
        { name: 'Temporal Anchor', effect: 'Adjacent allies gain initiative, or harmful effects end sooner.' },
        { name: 'Haste Field', effect: 'Adjacent allies may act sooner or shrug off Slow.' },
      ],
    },
  ],
  rogue: [
    {
      id: 'master_thief',
      name: 'Master Thief',
      focus: 'Traps, locks, scouting, and finding gear. Coming later at the Mentors\' Hall.',
      auras: [
        { name: 'Watchful Eye', effect: 'Adjacent allies notice secrets and traps more readily.' },
        { name: 'Light Fingers', effect: 'A small chance of extra minor loot, or of avoiding a trap.' },
      ],
    },
    {
      id: 'assassin',
      name: 'Assassin',
      focus: 'Ambush, critical setup, and poison. Coming later at the Mentors\' Hall.',
      auras: [
        { name: "Killer's Presence", effect: 'Adjacent allies crit more readily, or hit wounded foes harder.' },
        { name: 'Poisoned Edge', effect: 'Adjacent allies may leave a weak poison on a hit.' },
      ],
    },
  ],
  aether: [
    {
      id: 'aether_second',
      name: 'Second discipline',
      focus: 'At promotion an elf adds Verdant or Umbral. Both lists stay separate from human spells. The second list costs +1 mana or scales a little less. Coming later at the Mentors\' Hall.',
      auras: [
        { name: 'Steady Ground', effect: 'Adjacent allies gain a little Defense or evasion.' },
        { name: 'Mana Conduit', effect: 'Adjacent allies recover a little mana.' },
      ],
    },
  ],
  verdant: [
    {
      id: 'verdant_second',
      name: 'Second discipline',
      focus: 'At promotion an elf adds Aether or Umbral. Utility spells from either list can be cast while exploring. Coming later at the Mentors\' Hall.',
      auras: [
        { name: 'Living Canopy', effect: 'Adjacent allies recover a little HP.' },
        { name: 'Rooted Stability', effect: 'Adjacent allies resist holds and other action-impairing effects.' },
      ],
    },
  ],
  umbral: [
    {
      id: 'umbral_second',
      name: 'Second discipline',
      focus: 'At promotion an elf adds Aether or Verdant. Coming later at the Mentors\' Hall.',
      auras: [
        { name: 'Shroud', effect: 'Adjacent allies are a little harder to hit, or draw less notice.' },
        { name: 'Whispered Edge', effect: 'Adjacent allies\' attacks may sap a foe\'s aim or damage.' },
      ],
    },
  ],
};

export const ELF_HYBRIDS = [
  { id: 'aether_verdant', name: 'Aether + Verdant', focus: 'A durable battle-mage: wards and regeneration, strong sustain.' },
  { id: 'aether_umbral', name: 'Aether + Umbral', focus: 'A control caster with phase tools and debuffs, able to shift the fight and the party.' },
  { id: 'verdant_umbral', name: 'Verdant + Umbral', focus: 'Healing plus disable and stealth, useful in a hard delve.' },
];

export function pathPreviewFor(character: { race: string; baseClass?: string; disciplines: string[] }): PathPreview[] {
  if (character.race === 'elf') return PATH_PREVIEWS[character.disciplines[0] ?? 'aether'] ?? [];
  return PATH_PREVIEWS[character.baseClass ?? 'fighter'] ?? [];
}
