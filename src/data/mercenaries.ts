import type { MercRole } from '../rules/types';

export const MERC_ROLES: MercRole[] = ['guardian', 'striker', 'mender', 'scout'];

export const MERC_ROLE_LABEL: Record<MercRole, string> = {
  guardian: 'Guardian',
  striker: 'Striker',
  mender: 'Mender',
  scout: 'Scout',
};

export const MERC_ROLE_BLURB: Record<MercRole, string> = {
  guardian: 'Holds the front and steps in front of the hero.',
  striker: 'Deals melee or simple magic damage.',
  mender: 'Heals the most hurt ally and draws out poison.',
  scout: 'Finds the path, disarms traps, and handles field utility.',
};

export const MERC_RECOVERY_COST = 18;
export const MERC_ROSTER_CAP = 8;
export const MERC_FIELD_CAP = 5;

const NAMES = [
  'Hobb', 'Sera', 'Dunstan', 'Nell', 'Orrin', 'Pella', 'Wystan', 'Brin',
  'Tamsin', 'Corin', 'Maela', 'Rook', 'Edda', 'Jory', 'Liora', 'Cass',
];

const BACKSTORIES: Record<MercRole, string[]> = {
  guardian: [
    'Once kept the north gate through a winter of raids. Still stands where the blow is meant to land.',
    'Left a caravan after the driver would not turn back for a fallen guard. Now sells that stubbornness by the delve.',
  ],
  striker: [
    'Fought pit matches until the purse ran dry. Prefers a short fight and a clean exit.',
    'Trained with a hedge-mage who taught one sharp cantrip and little else. It is usually enough.',
  ],
  mender: [
    'Served a field hospital that closed when the war moved on. Still counts breaths before blades.',
    'Knows which ossuary herbs quiet venom. Charges for the walk, not for the worry.',
  ],
  scout: [
    'Mapped smugglers’ cuts under the city and learned which stones click before they bite.',
    'Grew up reading snare-wire by lantern light. Talks little and checks every latch.',
  ],
};

export function mercName(index: number): string {
  return NAMES[index % NAMES.length];
}

export function mercBackstory(role: MercRole, index: number): string {
  const list = BACKSTORIES[role];
  return list[index % list.length];
}

export function hireFeeFor(level: number, role: MercRole): number {
  const base = role === 'guardian' || role === 'mender' ? 36 : 30;
  return base + Math.max(0, level - 1) * 14;
}

export function starterRolesFor(hero: { baseClass?: string; disciplines: string[] }): [MercRole, MercRole] {
  if (hero.baseClass === 'cleric' || hero.disciplines[0] === 'verdant') return ['guardian', 'striker'];
  if (hero.baseClass === 'fighter') return ['mender', 'scout'];
  if (hero.baseClass === 'rogue') return ['guardian', 'mender'];
  if (hero.baseClass === 'mage' || hero.disciplines[0] === 'aether' || hero.disciplines[0] === 'umbral') {
    return ['guardian', 'mender'];
  }
  return ['guardian', 'mender'];
}
