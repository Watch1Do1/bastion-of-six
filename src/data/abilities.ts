export interface MartialAbility {
  id: string;
  name: string;
  classes: Array<'fighter' | 'rogue'>;
  unlockLevel: number;
  usesPerFight: number;
  summary: string;
}

export const MARTIAL_ABILITIES: MartialAbility[] = [
  {
    id: 'ftr_hold_fast',
    name: 'Hold Fast',
    classes: ['fighter'],
    unlockLevel: 1,
    usesPerFight: 2,
    summary: 'Brace harder than a plain guard. +4 Defense until your next turn. A foundation for later guarding paths.',
  },
  {
    id: 'ftr_sundering_blow',
    name: 'Sundering Blow',
    classes: ['fighter'],
    unlockLevel: 3,
    usesPerFight: 1,
    summary: 'A heavy melee blow for +4 damage. Hallway rank rules still apply. Later heavy-weapon paths build on this.',
  },
  {
    id: 'ftr_stand_between',
    name: 'Stand Between',
    classes: ['fighter'],
    unlockLevel: 5,
    usesPerFight: 1,
    summary: 'Until your next turn, the next blow aimed at an adjacent ally lands on you instead.',
  },
  {
    id: 'rog_low_cut',
    name: 'Low Cut',
    classes: ['rogue'],
    unlockLevel: 1,
    usesPerFight: 2,
    summary: 'A melee cut that leaves grave-oil on the wound. The oil bites living foes and the undead alike.',
  },
  {
    id: 'rog_set_ambush',
    name: 'Set the Ambush',
    classes: ['rogue'],
    unlockLevel: 3,
    usesPerFight: 1,
    summary: 'Your next attack this fight is a critical hit if it connects. Setup for later ambush paths.',
  },
  {
    id: 'rog_open_guard',
    name: 'Open the Guard',
    classes: ['rogue'],
    unlockLevel: 5,
    usesPerFight: 1,
    summary: 'Mark one foe. The next hit against that foe is a critical hit.',
  },
];

export function abilitiesFor(baseClass: string | undefined, level: number): MartialAbility[] {
  if (baseClass !== 'fighter' && baseClass !== 'rogue') return [];
  return MARTIAL_ABILITIES.filter((ability) => ability.classes.includes(baseClass) && level >= ability.unlockLevel);
}

export function abilityById(id: string): MartialAbility | undefined {
  return MARTIAL_ABILITIES.find((ability) => ability.id === id);
}
