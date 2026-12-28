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
    xp: 8,
    gold: 3,
    undead: false,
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
    xp: 12,
    gold: 6,
    undead: false,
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
    xp: 16,
    gold: 5,
    undead: true,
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
    xp: 24,
    gold: 10,
    undead: false,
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
    xp: 22,
    gold: 12,
    undead: false,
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
    xp: 28,
    gold: 8,
    undead: true,
    tier: 2,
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
    xp: 36,
    gold: 14,
    undead: true,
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
    xp: 40,
    gold: 18,
    undead: true,
    tier: 3,
  },
  boss_warden: {
    templateId: 'boss_warden',
    name: 'Warden of the Ossuary',
    hp: 78,
    defense: 16,
    accuracy: 6,
    damageMin: 5,
    damageMax: 11,
    agility: 12,
    xp: 220,
    gold: 120,
    undead: true,
    tier: 4,
  },
};

export const FLOOR_WANDER: Record<number, string[][]> = {
  0: [
    ['rat', 'rat'],
    ['goblin', 'goblin'],
    ['skeleton'],
    ['goblin', 'rat', 'rat'],
  ],
  1: [
    ['orc', 'goblin'],
    ['cultist', 'cultist'],
    ['ghoul'],
    ['orc', 'skeleton'],
  ],
  2: [
    ['wight', 'ghoul'],
    ['knight'],
    ['cultist', 'wight'],
    ['knight', 'skeleton'],
  ],
};

export const AMBUSH_TABLES: string[][] = [
  ['goblin', 'goblin', 'rat'],
  ['ghoul', 'skeleton'],
  ['orc', 'cultist'],
];

export function monsterTemplate(id: string): MonsterTemplate {
  const found = MONSTERS[id];
  if (!found) throw new Error(`Unknown monster ${id}`);
  return found;
}
