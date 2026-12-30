import type { AffixStat, ItemCategory, ItemRarity, WeaponReach } from '../rules/types';

export interface GearBase {
  id: string;
  name: string;
  unidentifiedName: string;
  category: ItemCategory;
  reach: WeaponReach;
  damageMin: number;
  damageMax: number;
  accuracyMod: number;
  defenseMod: number;
  minItemLevel: number;
  valueGold: number;
  twoHanded?: boolean;
  hallwayAccuracy?: number;
  roomDamageBonus?: number;
}

export interface AffixDef {
  id: string;
  label: string;
  kind: 'prefix' | 'suffix';
  stat: AffixStat;
  min: number;
  max: number;
  minItemLevel: number;
  categories: ItemCategory[];
}

export interface RelicDef {
  id: string;
  name: string;
  unidentifiedName: string;
  category: ItemCategory;
  reach: WeaponReach;
  damageMin: number;
  damageMax: number;
  accuracyMod: number;
  defenseMod: number;
  hpBonus: number;
  mpBonus: number;
  lore: string;
  valueGold: number;
}

export const GEAR_BASES: GearBase[] = [
  { id: 'base_dagger', name: 'Dagger', unidentifiedName: 'Unknown Knife', category: 'weapon', reach: 'frontOnly', damageMin: 1, damageMax: 5, accuracyMod: 2, defenseMod: 0, minItemLevel: 1, valueGold: 42 },
  { id: 'base_sword', name: 'Short Sword', unidentifiedName: 'Unknown Blade', category: 'weapon', reach: 'frontOnly', damageMin: 2, damageMax: 7, accuracyMod: 1, defenseMod: 0, minItemLevel: 1, valueGold: 70 },
  { id: 'base_mace', name: 'Mace', unidentifiedName: 'Unknown Haft', category: 'weapon', reach: 'frontOnly', damageMin: 2, damageMax: 6, accuracyMod: 0, defenseMod: 0, minItemLevel: 1, valueGold: 64 },
  { id: 'base_spear', name: 'Spear', unidentifiedName: 'Unknown Haft', category: 'weapon', reach: 'frontOrPolearm', damageMin: 2, damageMax: 8, accuracyMod: 0, defenseMod: 0, minItemLevel: 2, valueGold: 88 },
  { id: 'base_greatsword', name: 'Greatsword', unidentifiedName: 'Unknown Great Blade', category: 'weapon', reach: 'frontOnly', damageMin: 4, damageMax: 11, accuracyMod: 0, defenseMod: 0, minItemLevel: 2, valueGold: 160, twoHanded: true, hallwayAccuracy: -3, roomDamageBonus: 2 },
  { id: 'base_battleaxe', name: 'Battleaxe', unidentifiedName: 'Unknown Great Axe', category: 'weapon', reach: 'frontOnly', damageMin: 3, damageMax: 12, accuracyMod: -1, defenseMod: 0, minItemLevel: 2, valueGold: 150, twoHanded: true, hallwayAccuracy: -3, roomDamageBonus: 2 },
  { id: 'base_bow', name: 'Shortbow', unidentifiedName: 'Unknown Bow', category: 'weapon', reach: 'ranged', damageMin: 2, damageMax: 7, accuracyMod: 1, defenseMod: 0, minItemLevel: 2, valueGold: 80, twoHanded: true },
  { id: 'base_wand', name: 'Aether Wand', unidentifiedName: 'Unknown Rod', category: 'weapon', reach: 'ranged', damageMin: 1, damageMax: 4, accuracyMod: 1, defenseMod: 0, minItemLevel: 1, valueGold: 74 },
  { id: 'base_leather', name: 'Leather Armor', unidentifiedName: 'Unknown Hide', category: 'armor', reach: 'frontOnly', damageMin: 0, damageMax: 0, accuracyMod: 0, defenseMod: 2, minItemLevel: 1, valueGold: 60 },
  { id: 'base_chain', name: 'Chain Shirt', unidentifiedName: 'Unknown Mail', category: 'armor', reach: 'frontOnly', damageMin: 0, damageMax: 0, accuracyMod: 0, defenseMod: 4, minItemLevel: 3, valueGold: 150 },
  { id: 'base_buckler', name: 'Buckler', unidentifiedName: 'Unknown Disc', category: 'offhand', reach: 'frontOnly', damageMin: 0, damageMax: 0, accuracyMod: 0, defenseMod: 1, minItemLevel: 1, valueGold: 40 },
  { id: 'base_shield', name: 'Kite Shield', unidentifiedName: 'Unknown Shield', category: 'offhand', reach: 'frontOnly', damageMin: 0, damageMax: 0, accuracyMod: 0, defenseMod: 2, minItemLevel: 3, valueGold: 96 },
];

export const AFFIXES: AffixDef[] = [
  { id: 'pre_honed', label: 'Honed', kind: 'prefix', stat: 'damage', min: 1, max: 2, minItemLevel: 1, categories: ['weapon'] },
  { id: 'pre_heavy', label: 'Heavy', kind: 'prefix', stat: 'damage', min: 1, max: 3, minItemLevel: 3, categories: ['weapon'] },
  { id: 'pre_true', label: 'True-Edged', kind: 'prefix', stat: 'accuracy', min: 1, max: 1, minItemLevel: 2, categories: ['weapon'] },
  { id: 'pre_warded', label: 'Warded', kind: 'prefix', stat: 'defense', min: 1, max: 2, minItemLevel: 1, categories: ['armor', 'offhand'] },
  { id: 'pre_banded', label: 'Close-Banded', kind: 'prefix', stat: 'defense', min: 1, max: 2, minItemLevel: 3, categories: ['armor'] },
  { id: 'pre_vital', label: 'Vital', kind: 'prefix', stat: 'hp', min: 2, max: 4, minItemLevel: 2, categories: ['armor', 'offhand', 'weapon'] },
  { id: 'suf_ossuary', label: 'of the Ossuary', kind: 'suffix', stat: 'damage', min: 1, max: 2, minItemLevel: 2, categories: ['weapon'] },
  { id: 'suf_warding', label: 'of Warding', kind: 'suffix', stat: 'defense', min: 1, max: 2, minItemLevel: 1, categories: ['armor', 'offhand'] },
  { id: 'suf_vigor', label: 'of Vigor', kind: 'suffix', stat: 'hp', min: 2, max: 5, minItemLevel: 1, categories: ['armor', 'weapon', 'offhand'] },
  { id: 'suf_focus', label: 'of Focus', kind: 'suffix', stat: 'mp', min: 2, max: 4, minItemLevel: 2, categories: ['weapon', 'armor'] },
  { id: 'suf_venomward', label: 'of Venomward', kind: 'suffix', stat: 'poisonResist', min: 1, max: 1, minItemLevel: 2, categories: ['armor', 'offhand'] },
  { id: 'suf_steady', label: 'of the Steady Hand', kind: 'suffix', stat: 'accuracy', min: 1, max: 1, minItemLevel: 4, categories: ['weapon'] },
];

export const RELICS: RelicDef[] = [
  {
    id: 'wpn_warden_blade',
    name: 'Warden Blade',
    unidentifiedName: 'Unknown Blade',
    category: 'weapon',
    reach: 'frontOnly',
    damageMin: 5,
    damageMax: 12,
    accuracyMod: 1,
    defenseMod: 0,
    hpBonus: 2,
    mpBonus: 0,
    lore: 'The last blade the Warden trusted. It still remembers the stair.',
    valueGold: 360,
  },
  {
    id: 'arm_warden_mail',
    name: 'Warden Mail',
    unidentifiedName: 'Unknown Mail',
    category: 'armor',
    reach: 'frontOnly',
    damageMin: 0,
    damageMax: 0,
    accuracyMod: 0,
    defenseMod: 6,
    hpBonus: 4,
    mpBonus: 0,
    lore: 'Rings taken from the Warden’s watch. They sit cold and sure.',
    valueGold: 340,
  },
  {
    id: 'off_hearth_aegis',
    name: 'Hearthwatch Aegis',
    unidentifiedName: 'Unknown Shield',
    category: 'offhand',
    reach: 'frontOnly',
    damageMin: 0,
    damageMax: 0,
    accuracyMod: 0,
    defenseMod: 3,
    hpBonus: 3,
    mpBonus: 0,
    lore: 'A town shield carried down and never carried back up.',
    valueGold: 280,
  },
];

export const CURSE_NOTES = [
  'The piece clings. It will not leave the hand until the curse is broken.',
  'A cold hunger sits in the grip. The Stillwater Sanctum can break it.',
];

export function gearBase(id: string): GearBase {
  const found = GEAR_BASES.find((base) => base.id === id);
  if (!found) throw new Error(`Unknown gear base ${id}`);
  return found;
}

export function relicDef(id: string): RelicDef | undefined {
  return RELICS.find((relic) => relic.id === id);
}

export function rarityAffixCount(rarity: ItemRarity): number {
  if (rarity === 'fine') return 1;
  if (rarity === 'rare') return 3;
  return 0;
}
