import { AFFIXES, CURSE_NOTES, GEAR_BASES, RELICS, gearBase, relicDef, type GearBase } from '../data/gear';
import { itemTemplate, type ItemTemplate } from '../data/items';
import { chance, nextInt, pickOne, type RngState } from './rng';
import type { GeneratedGear, ItemCategory, ItemInstance, ItemRarity } from './types';

function baseTraits(baseId: string | undefined): Pick<ItemTemplate, 'twoHanded' | 'hallwayAccuracy' | 'roomDamageBonus'> {
  if (!baseId) return {};
  const base = GEAR_BASES.find((entry) => entry.id === baseId);
  if (!base) return {};
  return {
    twoHanded: base.twoHanded,
    hallwayAccuracy: base.hallwayAccuracy,
    roomDamageBonus: base.roomDamageBonus,
  };
}

export interface ResolvedItem extends ItemTemplate {
  hpBonus: number;
  mpBonus: number;
  poisonResist: number;
  affixLines: string[];
  lore?: string;
}

export function resolveItem(item: ItemInstance): ResolvedItem {
  if (item.generated) {
    const gear = item.curseBroken ? { ...item.generated, cursed: false, curseNote: undefined } : item.generated;
    return {
      templateId: item.templateId,
      name: gear.name,
      unidentifiedName: gear.unidentifiedName,
      category: gear.category,
      rarity: gear.rarity,
      reach: gear.reach,
      damageMin: gear.damageMin,
      damageMax: gear.damageMax,
      accuracyMod: gear.accuracyMod,
      defenseMod: gear.defenseMod,
      usableInExploration: false,
      usableInCombat: false,
      baseValueGold: gear.valueGold,
      requiredLevel: 1,
      cursed: gear.cursed,
      curseNote: gear.curseNote,
      hpBonus: gear.hpBonus,
      mpBonus: gear.mpBonus,
      poisonResist: gear.poisonResist,
      affixLines: gear.affixes.map((affix) => `${affix.label} (${affix.stat} ${affix.value > 0 ? '+' : ''}${affix.value})`),
      lore: relicDef(gear.baseId)?.lore,
      ...baseTraits(gear.baseId),
    };
  }
  const tmpl = itemTemplate(item.templateId);
  return {
    ...tmpl,
    cursed: item.curseBroken ? false : tmpl.cursed,
    curseNote: item.curseBroken ? undefined : tmpl.curseNote,
    hpBonus: tmpl.hpBonus ?? relicDef(item.templateId)?.hpBonus ?? 0,
    mpBonus: tmpl.mpBonus ?? relicDef(item.templateId)?.mpBonus ?? 0,
    poisonResist: 0,
    affixLines: [],
    lore: relicDef(item.templateId)?.lore,
  };
}

export function itemLabel(item: ItemInstance): string {
  const view = resolveItem(item);
  return item.isIdentified ? view.name : view.unidentifiedName;
}

export function itemIsGear(item: ItemInstance): boolean {
  const cat = resolveItem(item).category;
  return cat === 'weapon' || cat === 'armor' || cat === 'offhand';
}

function basesFor(itemLevel: number, category?: ItemCategory): GearBase[] {
  const pool = GEAR_BASES.filter((base) => base.minItemLevel <= itemLevel && (!category || base.category === category));
  return pool.length ? pool : GEAR_BASES.filter((base) => !category || base.category === category);
}

function rollRarity(rng: RngState, itemLevel: number, relicChance: number, luckMod = 0): { rng: RngState; rarity: ItemRarity } {
  const relic = chance(rng, relicChance);
  if (relic.hit) return { rng: relic.rng, rarity: 'relic' };
  const roll = nextInt(relic.rng, 1, 100);
  const adjusted = roll.value - luckMod;
  if (adjusted <= 58) return { rng: roll.rng, rarity: 'common' };
  if (adjusted <= 88) return { rng: roll.rng, rarity: 'fine' };
  return { rng: roll.rng, rarity: itemLevel >= 2 ? 'rare' : 'fine' };
}

function applyAffixes(rng: RngState, gear: GeneratedGear, count: number): { rng: RngState; gear: GeneratedGear } {
  let cursor = rng;
  const used = new Set<string>();
  const next = { ...gear, affixes: [...gear.affixes] };
  for (let i = 0; i < count; i++) {
    const kind = i === 0 || next.affixes.every((a) => a.kind !== 'prefix') ? 'prefix' : i === 1 ? 'suffix' : cursor.cursor % 2 === 0 ? 'prefix' : 'suffix';
    const pool = AFFIXES.filter(
      (affix) =>
        affix.kind === kind &&
        affix.minItemLevel <= next.itemLevel &&
        affix.categories.includes(next.category) &&
        !used.has(affix.id) &&
        !next.affixes.some((have) => have.stat === affix.stat && affix.stat === 'accuracy'),
    );
    if (!pool.length) continue;
    const picked = pickOne(cursor, pool);
    cursor = picked.rng;
    const valueRoll = nextInt(cursor, picked.value.min, picked.value.max + Math.floor(next.itemLevel / 3));
    cursor = valueRoll.rng;
    const value = Math.min(picked.value.max + 1, valueRoll.value);
    used.add(picked.value.id);
    next.affixes.push({
      id: picked.value.id,
      label: picked.value.label,
      kind: picked.value.kind,
      stat: picked.value.stat,
      value: picked.value.stat === 'accuracy' ? 1 : value,
    });
    if (picked.value.stat === 'damage') {
      next.damageMin += Math.max(1, Math.floor(value / 2));
      next.damageMax += value;
    } else if (picked.value.stat === 'defense') next.defenseMod += value;
    else if (picked.value.stat === 'accuracy') next.accuracyMod = Math.min(2, next.accuracyMod + 1);
    else if (picked.value.stat === 'hp') next.hpBonus += value;
    else if (picked.value.stat === 'mp') next.mpBonus += value;
    else if (picked.value.stat === 'poisonResist') next.poisonResist += value;
    next.valueGold += 18 + value * 8;
  }
  const prefix = next.affixes.find((a) => a.kind === 'prefix');
  const suffix = next.affixes.find((a) => a.kind === 'suffix');
  const baseName = gearBase(next.baseId).name;
  next.name = [prefix?.label, baseName, suffix?.label].filter(Boolean).join(' ');
  return { rng: cursor, gear: next };
}

const BASE_TEMPLATE: Record<string, string> = {
  base_dagger: 'wpn_dagger',
  base_sword: 'wpn_short_sword',
  base_mace: 'wpn_mace',
  base_spear: 'wpn_spear',
  base_greatsword: 'wpn_greatsword',
  base_battleaxe: 'wpn_battleaxe',
  base_bow: 'wpn_shortbow',
  base_wand: 'wpn_wand',
  base_leather: 'arm_leather',
  base_chain: 'arm_chain',
  base_buckler: 'off_buckler',
  base_shield: 'off_kite',
};

export function generateGear(
  rng: RngState,
  opts: { itemLevel: number; category?: ItemCategory; relicChance?: number; forceRarity?: ItemRarity; luckMod?: number },
): { rng: RngState; gear: GeneratedGear; templateId: string } {
  const rarityRoll = opts.forceRarity
    ? { rng, rarity: opts.forceRarity }
    : rollRarity(rng, opts.itemLevel, opts.relicChance ?? 0, opts.luckMod ?? 0);
  let cursor = rarityRoll.rng;
  if (rarityRoll.rarity === 'relic') {
    const relicPick = pickOne(cursor, RELICS);
    cursor = relicPick.rng;
    const relic = relicPick.value;
    return {
      rng: cursor,
      templateId: relic.id,
      gear: {
        baseId: relic.id,
        itemLevel: opts.itemLevel,
        rarity: 'relic',
        name: relic.name,
        unidentifiedName: relic.unidentifiedName,
        category: relic.category,
        reach: relic.reach,
        damageMin: relic.damageMin,
        damageMax: relic.damageMax,
        accuracyMod: Math.min(1, relic.accuracyMod),
        defenseMod: relic.defenseMod,
        hpBonus: relic.hpBonus,
        mpBonus: relic.mpBonus,
        poisonResist: 0,
        affixes: [],
        cursed: false,
        valueGold: relic.valueGold,
      },
    };
  }
  const basePick = pickOne(cursor, basesFor(opts.itemLevel, opts.category));
  cursor = basePick.rng;
  const base = basePick.value;
  let gear: GeneratedGear = {
    baseId: base.id,
    itemLevel: opts.itemLevel,
    rarity: rarityRoll.rarity,
    name: base.name,
    unidentifiedName: base.unidentifiedName,
    category: base.category,
    reach: base.reach,
    damageMin: base.damageMin + Math.floor((opts.itemLevel - 1) / 2),
    damageMax: base.damageMax + Math.floor(opts.itemLevel / 2),
    accuracyMod: Math.min(2, base.accuracyMod),
    defenseMod: base.defenseMod,
    hpBonus: 0,
    mpBonus: 0,
    poisonResist: 0,
    affixes: [],
    cursed: false,
    valueGold: base.valueGold + opts.itemLevel * 8,
  };
  const affixCount = rarityRoll.rarity === 'rare' ? 3 : rarityRoll.rarity === 'fine' ? (opts.itemLevel >= 3 ? 2 : 1) : 0;
  if (affixCount > 0) {
    const applied = applyAffixes(cursor, gear, affixCount);
    cursor = applied.rng;
    gear = applied.gear;
  }
  const curseRoll = chance(cursor, opts.itemLevel >= 3 ? 0.08 : 0.04);
  cursor = curseRoll.rng;
  if (curseRoll.hit && rarityRoll.rarity !== 'common') {
    const note = pickOne(cursor, CURSE_NOTES);
    cursor = note.rng;
    gear.cursed = true;
    gear.curseNote = note.value;
    gear.accuracyMod = Math.min(gear.accuracyMod, 0);
    gear.name = `Ill-Omened ${gear.name}`;
  }
  gear.accuracyMod = Math.min(2, gear.accuracyMod);
  return { rng: cursor, gear, templateId: BASE_TEMPLATE[base.id] ?? base.id };
}

export function gearFromTemplate(templateId: string): GeneratedGear | null {
  const relic = relicDef(templateId);
  if (!relic) return null;
  return {
    baseId: relic.id,
    itemLevel: 5,
    rarity: 'relic',
    name: relic.name,
    unidentifiedName: relic.unidentifiedName,
    category: relic.category,
    reach: relic.reach,
    damageMin: relic.damageMin,
    damageMax: relic.damageMax,
    accuracyMod: relic.accuracyMod,
    defenseMod: relic.defenseMod,
    hpBonus: relic.hpBonus,
    mpBonus: relic.mpBonus,
    poisonResist: 0,
    affixes: [],
    cursed: false,
    valueGold: relic.valueGold,
  };
}
