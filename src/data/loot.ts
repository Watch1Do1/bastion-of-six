import { monsterTemplate } from './monsters';
import type { MonsterCategory, TrapKind } from '../rules/types';

export type LootSource = 'wander' | 'fixed' | 'ambush' | 'boss' | 'chest' | 'cache' | 'coffer';

export interface LootEntry {
  kind: 'item' | 'gear' | 'nothing';
  templateId?: string;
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
  itemLevel: number;
  gearChance: number;
  trapChance: number;
  trapKinds: TrapKind[];
  entries: LootEntry[];
}

const CONSUMABLES: LootEntry[] = [
  { kind: 'item', templateId: 'con_potion', weight: 16, unidentifiedChance: 0.1 },
  { kind: 'item', templateId: 'con_antidote', weight: 10, unidentifiedChance: 0.08 },
  { kind: 'item', templateId: 'con_ether', weight: 8, unidentifiedChance: 0.08 },
  { kind: 'item', templateId: 'con_stillwater_draught', weight: 1, unidentifiedChance: 0.05 },
  { kind: 'nothing', weight: 18, unidentifiedChance: 0 },
];

function combatTable(
  floor: number,
  category: MonsterCategory,
  cofferChance: number,
  goldMin: number,
  goldMax: number,
  gearChance: number,
): LootTable {
  return {
    id: `combat_f${floor + 1}_${category}`,
    floor,
    source: 'coffer',
    category,
    cofferChance,
    goldMin,
    goldMax,
    itemRolls: 1,
    itemLevel: floor + 1,
    gearChance,
    trapChance: 0.28 + floor * 0.08,
    trapKinds: floor === 0 ? ['poisonNeedle', 'spikes'] : floor === 1 ? ['poisonNeedle', 'gas', 'poisonDart'] : ['gas', 'spikes', 'poisonNeedle'],
    entries: CONSUMABLES,
  };
}

/** Ordinary-fight drought cap. After nine misses, the tenth fight yields a piece. */
export const GEAR_DROUGHT_CAP = 10;
/** If the expedition has found no gear yet, fight 3 grants one. */
export const EARLY_GEAR_FIGHT = 3;

export const LOOT_TABLES: LootTable[] = [
  combatTable(0, 'beast', 0.18, 4, 10, 0.1),
  combatTable(0, 'humanoid', 0.2, 8, 16, 0.11),
  combatTable(0, 'undead', 0.2, 7, 15, 0.11),
  combatTable(0, 'magical', 0.18, 6, 12, 0.1),
  combatTable(0, 'constructed', 0.18, 6, 12, 0.1),
  combatTable(1, 'beast', 0.2, 6, 12, 0.11),
  combatTable(1, 'humanoid', 0.22, 12, 22, 0.12),
  combatTable(1, 'undead', 0.22, 11, 20, 0.12),
  combatTable(1, 'magical', 0.2, 10, 18, 0.11),
  combatTable(1, 'constructed', 0.2, 10, 18, 0.11),
  combatTable(2, 'beast', 0.22, 8, 14, 0.12),
  combatTable(2, 'humanoid', 0.24, 16, 28, 0.13),
  combatTable(2, 'undead', 0.24, 15, 26, 0.13),
  combatTable(2, 'magical', 0.22, 14, 24, 0.12),
  combatTable(2, 'constructed', 0.22, 14, 24, 0.12),
  {
    id: 'combat_boss',
    floor: 2,
    source: 'boss',
    category: 'boss',
    cofferChance: 1,
    goldMin: 90,
    goldMax: 130,
    itemRolls: 2,
    itemLevel: 5,
    gearChance: 1,
    trapChance: 0.35,
    trapKinds: ['gas', 'poisonNeedle'],
    entries: [
      { kind: 'gear', weight: 10, unidentifiedChance: 0.45 },
      { kind: 'item', templateId: 'con_potion', weight: 4, unidentifiedChance: 0 },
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
    itemLevel: 2,
    gearChance: 0.7,
    trapChance: 1,
    trapKinds: ['poisonNeedle'],
    entries: [
      { kind: 'gear', weight: 12, unidentifiedChance: 0.55 },
      { kind: 'item', templateId: 'con_potion', weight: 6, unidentifiedChance: 0.1 },
    ],
  },
  {
    id: 'chest_f2',
    floor: 1,
    source: 'chest',
    cofferChance: 1,
    goldMin: 42,
    goldMax: 60,
    itemRolls: 2,
    itemLevel: 3,
    gearChance: 0.75,
    trapChance: 1,
    trapKinds: ['gas'],
    entries: [
      { kind: 'gear', weight: 12, unidentifiedChance: 0.65 },
      { kind: 'item', templateId: 'con_antidote', weight: 5, unidentifiedChance: 0.1 },
    ],
  },
  {
    id: 'chest_f3',
    floor: 2,
    source: 'chest',
    cofferChance: 1,
    goldMin: 64,
    goldMax: 88,
    itemRolls: 2,
    itemLevel: 4,
    gearChance: 0.8,
    trapChance: 1,
    trapKinds: ['spikes'],
    entries: [
      { kind: 'gear', weight: 12, unidentifiedChance: 0.7 },
      { kind: 'item', templateId: 'con_ether', weight: 5, unidentifiedChance: 0.05 },
    ],
  },
  {
    id: 'cache_f1',
    floor: 0,
    source: 'cache',
    cofferChance: 1,
    goldMin: 16,
    goldMax: 26,
    itemRolls: 1,
    itemLevel: 2,
    gearChance: 0.45,
    trapChance: 0.4,
    trapKinds: ['poisonNeedle'],
    entries: [
      { kind: 'gear', weight: 8, unidentifiedChance: 0.5 },
      { kind: 'item', templateId: 'con_potion', weight: 8, unidentifiedChance: 0.1 },
    ],
  },
  {
    id: 'cache_f2',
    floor: 1,
    source: 'cache',
    cofferChance: 1,
    goldMin: 24,
    goldMax: 36,
    itemRolls: 2,
    itemLevel: 3,
    gearChance: 0.5,
    trapChance: 0.5,
    trapKinds: ['gas', 'poisonDart'],
    entries: [
      { kind: 'gear', weight: 8, unidentifiedChance: 0.6 },
      { kind: 'item', templateId: 'con_ether', weight: 7, unidentifiedChance: 0.1 },
    ],
  },
  {
    id: 'cache_f3',
    floor: 2,
    source: 'cache',
    cofferChance: 1,
    goldMin: 34,
    goldMax: 50,
    itemRolls: 2,
    itemLevel: 4,
    gearChance: 0.55,
    trapChance: 0.55,
    trapKinds: ['spikes', 'gas'],
    entries: [
      { kind: 'gear', weight: 9, unidentifiedChance: 0.65 },
      { kind: 'item', templateId: 'con_potion', weight: 6, unidentifiedChance: 0.05 },
    ],
  },
];

export function lootTable(id: string): LootTable {
  const found = LOOT_TABLES.find((t) => t.id === id);
  if (!found) throw new Error(`Unknown loot table ${id}`);
  return found;
}

export function monsterCategory(templateId: string): MonsterCategory {
  return monsterTemplate(templateId).category;
}

export function combatLootTable(floor: number, category: MonsterCategory, boss: boolean): LootTable {
  if (boss) return lootTable('combat_boss');
  const key = category === 'boss' ? 'undead' : category;
  return lootTable(`combat_f${floor + 1}_${key}`);
}

export function encounterCategory(templateIds: string[]): MonsterCategory {
  if (templateIds.includes('boss_warden')) return 'boss';
  const cats = templateIds.map(monsterCategory);
  if (cats.includes('undead')) return 'undead';
  if (cats.includes('constructed')) return 'constructed';
  if (cats.includes('magical')) return 'magical';
  if (cats.includes('humanoid')) return 'humanoid';
  return 'beast';
}
