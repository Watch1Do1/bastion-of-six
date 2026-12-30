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
    summary: 'A harder guard than Defend. Defense rises with level and lasts until your next turn. A foundation for later guarding paths.',
  },
  {
    id: 'ftr_sundering_blow',
    name: 'Sundering Blow',
    classes: ['fighter'],
    unlockLevel: 3,
    usesPerFight: 1,
    summary: 'A heavy melee blow. The extra damage grows with level. Hallway rank rules still apply. Later heavy-weapon paths build on this.',
  },
  {
    id: 'ftr_stand_between',
    name: 'Stand Between',
    classes: ['fighter'],
    unlockLevel: 5,
    usesPerFight: 1,
    summary: 'Until your next turn, blows aimed at an adjacent ally land on you, and you keep a raised guard.',
  },
  {
    id: 'rog_low_cut',
    name: 'Low Cut',
    classes: ['rogue'],
    unlockLevel: 1,
    usesPerFight: 2,
    summary: 'A melee cut that leaves grave-oil. The oil bites harder as you gain levels, and it harms the living and the undead.',
  },
  {
    id: 'rog_set_ambush',
    name: 'Set the Ambush',
    classes: ['rogue'],
    unlockLevel: 3,
    usesPerFight: 1,
    summary: 'An attack that also sets the next connecting strike to land as a critical hit. Setup for later ambush paths.',
  },
  {
    id: 'rog_open_guard',
    name: 'Open the Guard',
    classes: ['rogue'],
    unlockLevel: 5,
    usesPerFight: 1,
    summary: 'An attack that opens one foe. That foe is easier to hit, and the next hit against them is a critical hit.',
  },
];

export function abilitiesFor(baseClass: string | undefined, level: number, lockedArtIds: string[] = []): MartialAbility[] {
  if (baseClass !== 'fighter' && baseClass !== 'rogue') return [];
  return MARTIAL_ABILITIES.filter(
    (ability) => ability.classes.includes(baseClass) && level >= ability.unlockLevel && !lockedArtIds.includes(ability.id),
  );
}

export function abilityById(id: string): MartialAbility | undefined {
  return MARTIAL_ABILITIES.find((ability) => ability.id === id);
}

/** Defend grants +3. Hold Fast stays ahead of that and grows with level. */
export function holdFastDefense(level: number): number {
  return 5 + Math.floor(Math.max(1, level) / 2);
}

export function sunderingBonus(level: number): number {
  return 4 + Math.max(1, level);
}

export function standBetweenDefense(level: number): number {
  return 4 + Math.floor(Math.max(1, level) / 3);
}

export function graveOilBite(level: number): number {
  return 1 + Math.floor(Math.max(1, level) / 2);
}

export function ambushBonus(level: number): number {
  return 2 + Math.floor(Math.max(1, level) / 3);
}

export function openGuardPenalty(): number {
  return 2;
}

export function abilityEffectText(ability: MartialAbility, level: number): string {
  if (ability.id === 'ftr_hold_fast') {
    return `+${holdFastDefense(level)} Defense until your next turn. Defend is only +3.`;
  }
  if (ability.id === 'ftr_sundering_blow') {
    return `A melee attack with +${sunderingBonus(level)} damage.`;
  }
  if (ability.id === 'ftr_stand_between') {
    return `Until your next turn, adjacent allies' blows land on you, and you gain +${standBetweenDefense(level)} Defense.`;
  }
  if (ability.id === 'rog_low_cut') {
    return `A melee cut. Grave-oil then bites for ${graveOilBite(level)} each round, for 3 rounds.`;
  }
  if (ability.id === 'rog_set_ambush') {
    return `An attack for +${ambushBonus(level)} damage. If it connects, your next strike is a critical hit.`;
  }
  if (ability.id === 'rog_open_guard') {
    return `An attack. The foe loses ${openGuardPenalty()} Defense, and the next hit against them is a critical hit.`;
  }
  return ability.summary;
}

export function abilityNeedsStrike(abilityId: string): boolean {
  return abilityId === 'ftr_sundering_blow' || abilityId === 'rog_low_cut' || abilityId === 'rog_set_ambush' || abilityId === 'rog_open_guard';
}
