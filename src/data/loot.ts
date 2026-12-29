import { monsterTemplate } from './monsters';
import type { TrapKind } from '../rules/types';

export type MonsterCategory = 'vermin' | 'humanoid' | 'undead' | 'boss';
export type LootSource = 'wander' | 'fixed' | 'ambush' | 'boss' | 'chest' | 'cache' | 'coffer';

export interface LootEntry {
  templateId: string;
  weight: number;
  unidentifiedChance: number;
}

export interface LootTable {
  id: string;
  floor: number;
  source: LootSource;
  category?: MonsterCategory;
  cofferChance: number;
  goldMin: number;
  goldMax: number;
  itemRolls: number;
  trapChance: number;
  trapKinds: TrapKind[];
  entries: LootEntry[];
}

const FLOOR1_GEAR: LootEntry[] = [
  { templateId: 'con_potion', weight: 18, unidentifiedChance: 0.15 },
  { templateId: 'con_antidote', weight: 10, unidentifiedChance: 0.1 },
  { templateId: 'wpn_dagger', weight: 8, unidentifiedChance: 0.35 },
  { templateId: 'off_buckler', weight: 8, unidentifiedChance: 0.32 },
  { templateId: 'arm_leather', weight: 7, unidentifiedChance: 0.32 },
  { templateId: 'wpn_fine_sword', weight: 5, unidentifiedChance: 0.5 },
  { templateId: 'arm_fine_leather', weight: 4, unidentifiedChance: 0.5 },
  { templateId: 'wpn_grave_kissed', weight: 2, unidentifiedChance: 1 },
];

const FLOOR2_GEAR: LootEntry[] = [
  { templateId: 'con_potion', weight: 12, unidentifiedChance: 0.1 },
  { templateId: 'con_ether', weight: 10, unidentifiedChance: 0.1 },
  { templateId: 'wpn_spear', weight: 8, unidentifiedChance: 0.45 },
  { templateId: 'wpn_fine_spear', weight: 7, unidentifiedChance: 0.65 },
  { templateId: 'arm_chain', weight: 6, unidentifiedChance: 0.55 },
  { templateId: 'off_fine_buckler', weight: 6, unidentifiedChance: 0.6 },
  { templateId: 'wpn_ossuary_saber', weight: 4, unidentifiedChance: 0.8 },
  { templateId: 'arm_banded', weight: 3, unidentifiedChance: 0.8 },
  { templateId: 'arm_hollow_mail', weight: 2, unidentifiedChance: 1 },
];

const FLOOR3_GEAR: LootEntry[] = [
  { templateId: 'con_potion', weight: 10, unidentifiedChance: 0.05 },
  { templateId: 'con_ether', weight: 8, unidentifiedChance: 0.05 },
  { templateId: 'wpn_fine_sword', weight: 7, unidentifiedChance: 0.5 },
  { templateId: 'off_tower', weight: 6, unidentifiedChance: 0.7 },
  { templateId: 'arm_banded', weight: 6, unidentifiedChance: 0.7 },
  { templateId: 'wpn_ossuary_saber', weight: 5, unidentifiedChance: 0.75 },
  { templateId: 'wpn_warden_blade', weight: 2, unidentifiedChance: 0.85 },
  { templateId: 'wpn_grave_kissed', weight: 2, unidentifiedChance: 1 },
  { templateId: 'arm_hollow_mail', weight: 2, unidentifiedChance: 1 },
];

function combatTable(
  floor: number,
  category: MonsterCategory,
  cofferChance: number,
  goldMin: number,
  goldMax: number,
  itemRolls: number,
  entries: LootEntry[],
): LootTable {
  return {
    id: `combat_f${floor + 1}_${category}`,
    floor,
    source: 'coffer',
    category,
    cofferChance,
    goldMin,
    goldMax,
    itemRolls,
    trapChance: 0.28 + floor * 0.08,
    trapKinds: floor === 0 ? ['poisonNeedle', 'spikes'] : floor === 1 ? ['poisonNeedle', 'gas', 'poisonDart'] : ['gas', 'spikes', 'poisonNeedle'],
    entries,
  };
}

export const LOOT_TABLES: LootTable[] = [
  combatTable(0, 'vermin', 0.28, 4, 10, 1, FLOOR1_GEAR),
  combatTable(0, 'humanoid', 0.42, 8, 16, 1, FLOOR1_GEAR),
  combatTable(0, 'undead', 0.48, 7, 15, 1, FLOOR1_GEAR),
  combatTable(1, 'vermin', 0.3, 6, 12, 1, FLOOR2_GEAR),
  combatTable(1, 'humanoid', 0.5, 12, 22, 1, FLOOR2_GEAR),
  combatTable(1, 'undead', 0.55, 11, 20, 2, FLOOR2_GEAR),
  combatTable(2, 'vermin', 0.32, 8, 14, 1, FLOOR3_GEAR),
  combatTable(2, 'humanoid', 0.58, 16, 28, 2, FLOOR3_GEAR),
  combatTable(2, 'undead', 0.62, 15, 26, 2, FLOOR3_GEAR),
  {
    id: 'combat_boss',
    floor: 2,
    source: 'boss',
    category: 'boss',
    cofferChance: 1,
    goldMin: 90,
    goldMax: 130,
    itemRolls: 2,
    trapChance: 0.35,
    trapKinds: ['gas', 'poisonNeedle'],
    entries: [
      { templateId: 'wpn_warden_blade', weight: 8, unidentifiedChance: 0.4 },
      { templateId: 'arm_warden_mail', weight: 8, unidentifiedChance: 0.4 },
      { templateId: 'off_tower', weight: 5, unidentifiedChance: 0.5 },
      { templateId: 'con_potion', weight: 4, unidentifiedChance: 0 },
    ],
  },
  {
    id: 'chest_f1',
    floor: 0,
    source: 'chest',
    cofferChance: 1,
    goldMin: 28,
    goldMax: 40,
    itemRolls: 2,
    trapChance: 1,
    trapKinds: ['poisonNeedle'],
    entries: FLOOR1_GEAR,
  },
  {
    id: 'chest_f2',
    floor: 1,
    source: 'chest',
    cofferChance: 1,
    goldMin: 42,
    goldMax: 60,
    itemRolls: 2,
    trapChance: 1,
    trapKinds: ['gas'],
    entries: FLOOR2_GEAR,
  },
  {
    id: 'chest_f3',
    floor: 2,
    source: 'chest',
    cofferChance: 1,
    goldMin: 64,
    goldMax: 88,
    itemRolls: 2,
    trapChance: 1,
    trapKinds: ['spikes'],
    entries: FLOOR3_GEAR,
  },
  {
    id: 'cache_f1',
    floor: 0,
    source: 'cache',
    cofferChance: 1,
    goldMin: 16,
    goldMax: 26,
    itemRolls: 1,
    trapChance: 0.4,
    trapKinds: ['poisonNeedle'],
    entries: FLOOR1_GEAR,
  },
  {
    id: 'cache_f2',
    floor: 1,
    source: 'cache',
    cofferChance: 1,
    goldMin: 24,
    goldMax: 36,
    itemRolls: 2,
    trapChance: 0.5,
    trapKinds: ['gas', 'poisonDart'],
    entries: FLOOR2_GEAR,
  },
  {
    id: 'cache_f3',
    floor: 2,
    source: 'cache',
    cofferChance: 1,
    goldMin: 34,
    goldMax: 50,
    itemRolls: 2,
    trapChance: 0.55,
    trapKinds: ['spikes', 'gas'],
    entries: FLOOR3_GEAR,
  },
];

export function lootTable(id: string): LootTable {
  const found = LOOT_TABLES.find((t) => t.id === id);
  if (!found) throw new Error(`Unknown loot table ${id}`);
  return found;
}

export function monsterCategory(templateId: string): MonsterCategory {
  if (templateId === 'boss_warden') return 'boss';
  if (templateId === 'rat') return 'vermin';
  return monsterTemplate(templateId).undead ? 'undead' : 'humanoid';
}

export function combatLootTable(floor: number, category: MonsterCategory, boss: boolean): LootTable {
  if (boss) return lootTable('combat_boss');
  return lootTable(`combat_f${floor + 1}_${category === 'boss' ? 'undead' : category}`);
}

export function encounterCategory(templateIds: string[]): MonsterCategory {
  if (templateIds.includes('boss_warden')) return 'boss';
  const cats = templateIds.map(monsterCategory);
  if (cats.includes('undead')) return 'undead';
  if (cats.includes('humanoid')) return 'humanoid';
  return 'vermin';
}
