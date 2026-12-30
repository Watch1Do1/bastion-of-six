import type { MonsterCategory, MonsterSpecial } from '../rules/types';

export interface MonsterTemplate {
  templateId: string;
  name: string;
  hp: number;
  defense: number;
  accuracy: number;
  damageMin: number;
  damageMax: number;
  agility: number;
  xp: number;
  gold: number;
  undead: boolean;
  category: MonsterCategory;
  special: MonsterSpecial;
  specialNote: string;
  lootNote: string;
  tier: 1 | 2 | 3 | 4;
}

export const MONSTERS: Record<string, MonsterTemplate> = {
  rat: {
    templateId: 'rat',
    name: 'Crypt Rat',
    hp: 8,
    defense: 11,
    accuracy: 2,
    damageMin: 1,
    damageMax: 3,
    agility: 12,
    xp: 10,
    gold: 3,
    undead: false,
    category: 'beast',
    special: 'pack',
    specialNote: 'Pack hunters. A second rat in the fight adds a little bite.',
    lootNote: 'Mostly a purse. Gear turns up now and then.',
    tier: 1,
  },
  wolf: {
    templateId: 'wolf',
    name: 'Ossuary Wolf',
    hp: 14,
    defense: 12,
    accuracy: 3,
    damageMin: 2,
    damageMax: 5,
    agility: 13,
    xp: 16,
    gold: 4,
    undead: false,
    category: 'beast',
    special: 'pack',
    specialNote: 'Fast pack hunter. Extra wolves make the bite worse.',
    lootNote: 'Hides and a few coins.',
    tier: 1,
  },
  goblin: {
    templateId: 'goblin',
    name: 'Goblin Scout',
    hp: 12,
    defense: 12,
    accuracy: 3,
    damageMin: 2,
    damageMax: 5,
    agility: 11,
    xp: 14,
    gold: 6,
    undead: false,
    category: 'humanoid',
    special: 'none',
    specialNote: 'A plain skirmisher with a short blade.',
    lootNote: 'Often carries a few coins.',
    tier: 1,
  },
  bandit: {
    templateId: 'bandit',
    name: 'Road Bandit',
    hp: 16,
    defense: 13,
    accuracy: 3,
    damageMin: 2,
    damageMax: 6,
    agility: 10,
    xp: 18,
    gold: 9,
    undead: false,
    category: 'humanoid',
    special: 'none',
    specialNote: 'A tougher humanoid who fights for the purse.',
    lootNote: 'Better coin than goblins. Gear still uncommon.',
    tier: 1,
  },
  skeleton: {
    templateId: 'skeleton',
    name: 'Rattling Skeleton',
    hp: 14,
    defense: 13,
    accuracy: 3,
    damageMin: 2,
    damageMax: 6,
    agility: 9,
    xp: 18,
    gold: 5,
    undead: true,
    category: 'undead',
    special: 'none',
    specialNote: 'Undead. Ignores poison and sleep. Holy harm bites harder.',
    lootNote: 'Bone dust and a little coin.',
    tier: 1,
  },
  orc: {
    templateId: 'orc',
    name: 'Ossuary Orc',
    hp: 20,
    defense: 14,
    accuracy: 4,
    damageMin: 3,
    damageMax: 7,
    agility: 10,
    xp: 26,
    gold: 10,
    undead: false,
    category: 'humanoid',
    special: 'none',
    specialNote: 'A heavy humanoid with a hard swing.',
    lootNote: 'Deeper purses. Occasional gear.',
    tier: 2,
  },
  cultist: {
    templateId: 'cultist',
    name: 'Bone Cultist',
    hp: 16,
    defense: 13,
    accuracy: 4,
    damageMin: 3,
    damageMax: 6,
    agility: 11,
    xp: 24,
    gold: 12,
    undead: false,
    category: 'humanoid',
    special: 'bolt',
    specialNote: 'Sometimes hurls a bone-bolt instead of striking.',
    lootNote: 'Ritual scraps and coin.',
    tier: 2,
  },
  ghoul: {
    templateId: 'ghoul',
    name: 'Grave Ghoul',
    hp: 22,
    defense: 14,
    accuracy: 4,
    damageMin: 3,
    damageMax: 8,
    agility: 12,
    xp: 30,
    gold: 8,
    undead: true,
    category: 'undead',
    special: 'chill',
    specialNote: 'Undead. A hit can chill and slow a companion. Holy harm bites harder.',
    lootNote: 'Grave goods, rarely.',
    tier: 2,
  },
  spider: {
    templateId: 'spider',
    name: 'Vault Spider',
    hp: 15,
    defense: 13,
    accuracy: 4,
    damageMin: 2,
    damageMax: 5,
    agility: 14,
    xp: 22,
    gold: 4,
    undead: false,
    category: 'beast',
    special: 'poison',
    specialNote: 'A hit can poison. Fast, and hard to pin.',
    lootNote: 'Little coin. Venom is the real threat.',
    tier: 2,
  },
  plated: {
    templateId: 'plated',
    name: 'Plated Skeleton',
    hp: 26,
    defense: 16,
    accuracy: 4,
    damageMin: 3,
    damageMax: 8,
    agility: 8,
    xp: 34,
    gold: 8,
    undead: true,
    category: 'undead',
    special: 'none',
    specialNote: 'Armored undead. High Defense. Ignores poison and sleep. Weak to holy harm.',
    lootNote: 'Old mail sometimes survives the fall.',
    tier: 3,
  },
  wisp: {
    templateId: 'wisp',
    name: 'Cinder Wisp',
    hp: 18,
    defense: 14,
    accuracy: 5,
    damageMin: 3,
    damageMax: 7,
    agility: 15,
    xp: 32,
    gold: 6,
    undead: false,
    category: 'magical',
    special: 'shock',
    specialNote: 'A magical spark. Hits can add a shock of extra harm.',
    lootNote: 'Sometimes leaves a charged trinket.',
    tier: 3,
  },
  reliquary: {
    templateId: 'reliquary',
    name: 'Ossuary Reliquary',
    hp: 30,
    defense: 16,
    accuracy: 3,
    damageMin: 3,
    damageMax: 7,
    agility: 6,
    xp: 36,
    gold: 10,
    undead: false,
    category: 'constructed',
    special: 'none',
    specialNote: 'A slow construct with thick Defense.',
    lootNote: 'Worked stone and fittings.',
    tier: 3,
  },
  wight: {
    templateId: 'wight',
    name: 'Barrow Wight',
    hp: 28,
    defense: 15,
    accuracy: 5,
    damageMin: 4,
    damageMax: 9,
    agility: 11,
    xp: 40,
    gold: 14,
    undead: true,
    category: 'undead',
    special: 'drain',
    specialNote: 'Undead. A hit drinks a little life back. Weak to holy harm.',
    lootNote: 'Barrow coin and rare grave-gear.',
    tier: 3,
  },
  knight: {
    templateId: 'knight',
    name: 'Fallen Knight',
    hp: 32,
    defense: 16,
    accuracy: 5,
    damageMin: 4,
    damageMax: 10,
    agility: 10,
    xp: 44,
    gold: 18,
    undead: true,
    category: 'undead',
    special: 'none',
    specialNote: 'A heavy undead blade. Ignores poison and sleep. Weak to holy harm.',
    lootNote: 'The best ordinary chance at arms.',
    tier: 3,
  },
  boss_warden: {
    templateId: 'boss_warden',
    name: 'Warden of the Ossuary',
    hp: 136,
    defense: 12,
    accuracy: 9,
    damageMin: 16,
    damageMax: 23,
    agility: 12,
    xp: 240,
    gold: 120,
    undead: true,
    category: 'boss',
    special: 'drain',
    specialNote: 'Boss undead. Sweeps every hero in the front rank, and a lighter blow carries into the back rank. Drains once from the deepest wound and calls the dead. A company of five faces a hardier Warden. A company of six faces a still hardier Warden, and that Warden calls a second skeleton near a quarter health. Weak to holy harm.',
    lootNote: 'The Warden’s coffer always holds a good piece, and can hold a relic.',
    tier: 4,
  },
};

export const FLOOR_WANDER: Record<number, string[][]> = {
  0: [
    ['rat', 'rat'],
    ['goblin'],
    ['skeleton'],
    ['wolf'],
    ['bandit'],
    ['goblin', 'rat'],
    ['wolf', 'rat'],
  ],
  1: [
    ['orc'],
    ['cultist', 'cultist'],
    ['ghoul'],
    ['spider'],
    ['bandit', 'wolf'],
    ['orc', 'skeleton'],
    ['spider', 'spider'],
  ],
  2: [
    ['wight'],
    ['plated'],
    ['spider', 'spider'],
    ['wisp'],
    ['cultist', 'ghoul'],
    ['reliquary'],
    ['knight'],
    ['wight', 'ghoul'],
  ],
};

export const AMBUSH_TABLES: Record<number, string[][]> = {
  0: [
    ['goblin', 'rat'],
    ['wolf', 'wolf'],
    ['bandit'],
  ],
  1: [
    ['ghoul', 'skeleton'],
    ['orc', 'cultist'],
    ['spider', 'spider'],
  ],
  2: [
    ['wight', 'ghoul'],
    ['knight'],
    ['wisp', 'plated'],
  ],
};

/** Party of five faces a middle Warden. A full party of six faces the large Warden. Smaller parties keep the authored hit points. */
export const WARDEN_MID_PARTY_HP = 180;
export const WARDEN_LARGE_PARTY_HP = 228;
export const WARDEN_MID_PARTY_SIZE = 5;
export const WARDEN_LARGE_PARTY_SIZE = 6;

export function wardenHitPoints(partySize: number): number {
  if (partySize >= WARDEN_LARGE_PARTY_SIZE) return WARDEN_LARGE_PARTY_HP;
  if (partySize >= WARDEN_MID_PARTY_SIZE) return WARDEN_MID_PARTY_HP;
  return MONSTERS.boss_warden.hp;
}

export function monsterTemplate(id: string): MonsterTemplate {
  const found = MONSTERS[id];
  if (!found) throw new Error(`Unknown monster ${id}`);
  return found;
}

export function playableMonsters(): MonsterTemplate[] {
  return Object.values(MONSTERS);
}

/** Party size changes how many monsters appear. Monster stats stay fixed. The Warden’s base stats stay fixed for parties of one to four. */
export function scaleEncounter(templateIds: string[], partySize: number, boss = false): string[] {
  if (boss) return [...templateIds];
  const size = Math.max(1, partySize);
  const base = [...templateIds];
  if (size <= 1) return base.slice(0, 1);
  if (size <= 3) return base.slice(0, Math.min(2, base.length));
  if (size === 4) return base;
  const extra = base[0];
  return extra ? [...base, extra] : base;
}

export function encounterChance(floorIndex: number, partySize: number): number {
  const base = 0.08 + floorIndex * 0.02;
  const size = Math.max(1, partySize);
  if (size <= 1) return base * 0.72;
  if (size <= 3) return base;
  return Math.min(0.22, base * 1.28);
}

/** A party of three sets the exploration pace. Size 2 and 3 share that encounter rate. */
export const XP_PACE_PARTY_SIZE = 3;

/**
 * After a wander fight, the next steps cannot start another wander check.
 * stepsSinceEncounter is cleared to 0, then three steps land below the threshold of 4.
 */
export const WANDER_GRACE_STEPS = 3;

export function encounterGroupXp(templateIds: string[]): number {
  return templateIds.reduce((sum, id) => sum + monsterTemplate(id).xp, 0);
}

/** Expected steps between wander fights, including the grace after the previous fight. */
export function wanderStepsPerFight(floorIndex: number, partySize: number): number {
  return WANDER_GRACE_STEPS + 1 / encounterChance(floorIndex, partySize);
}

/**
 * XP each member receives for a scaled fight.
 * The award starts from the unscaled group, so extra or missing monsters do not change it.
 * Wander fights also offset the encounter-rate multiplier, including the shared grace between fights,
 * so XP per step stays near the pace of a party of three.
 * Fixed fights and ambushes always happen, so they pay the unscaled group with no rate offset.
 */
export function scaledFightAward(
  baseIds: string[],
  floorIndex: number,
  partySize: number,
  source: 'wander' | 'fixed' | 'ambush',
): number {
  const groupXp = encounterGroupXp(baseIds);
  if (groupXp <= 0) return 0;
  if (source !== 'wander') return groupXp;
  const reference = wanderStepsPerFight(floorIndex, XP_PACE_PARTY_SIZE);
  const actual = wanderStepsPerFight(floorIndex, partySize);
  return Math.max(1, Math.round((groupXp * actual) / reference));
}

/** Expected wander XP for one character over 100 exploration steps, including the post-fight grace. */
export function expectedWanderXpPerHundredSteps(floorIndex: number, partySize: number): number {
  const table = FLOOR_WANDER[floorIndex] ?? FLOOR_WANDER[0];
  const averageAward =
    table.reduce((sum, group) => sum + scaledFightAward(group, floorIndex, partySize, 'wander'), 0) / table.length;
  return (100 / wanderStepsPerFight(floorIndex, partySize)) * averageAward;
}
