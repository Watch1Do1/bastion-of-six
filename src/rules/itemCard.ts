import { itemWeight } from './carry';
import { affixFlavor } from './affixEffects';
import { ARROW_TEMPLATE, arrowCount, isBowItem, isSlingItem } from './ammo';
import { itemLabel, resolveItem } from './gear';
import type { Character, ItemInstance } from './types';

export interface ItemCardModel {
  name: string;
  identified: boolean;
  unknown: boolean;
  cursedHidden: boolean;
  affixCount: number;
  nameTone: 'plain' | 'one' | 'two' | 'unknown';
  overlays: string[];
  stats: string[];
  affixLines: string[];
  flavorLines: string[];
  comparison: string | null;
  unknownLine: string | null;
}

const REACH_LABEL: Record<string, string> = {
  frontOnly: 'Front rank',
  frontOrPolearm: 'Front rank or polearm',
  ranged: 'Ranged',
};

export function itemIsCursed(item: ItemInstance): boolean {
  return !!resolveItem(item).cursed;
}

/** Cursed pieces hide every affix clue until they are identified. */
export function itemShowsAffixVisuals(item: ItemInstance): boolean {
  if (itemIsCursed(item) && !item.isIdentified) return false;
  return true;
}

export function itemAffixOverlays(item: ItemInstance): string[] {
  if (!itemShowsAffixVisuals(item)) return [];
  return (item.generated?.affixes ?? []).map((affix) => affix.id);
}

export function itemAffixCount(item: ItemInstance): number {
  if (!item.isIdentified) return 0;
  return item.generated?.affixes.length ?? 0;
}

function signed(value: number): string {
  return value > 0 ? `+${value}` : `${value}`.replace('-', '−');
}

function wornInSlot(character: Character, item: ItemInstance): ItemInstance | undefined {
  const view = resolveItem(item);
  const slot = view.category === 'weapon' ? 'mainHand' : view.category === 'armor' ? 'armor' : view.category === 'offhand' ? 'offHand' : null;
  if (!slot) return undefined;
  const id = character.equipment[slot];
  if (!id || id === item.instanceId) return undefined;
  return character.inventory.find((piece) => piece.instanceId === id);
}

export function itemComparison(character: Character, item: ItemInstance): string | null {
  if (!item.isIdentified) return null;
  const view = resolveItem(item);
  if (view.category !== 'weapon' && view.category !== 'armor' && view.category !== 'offhand') return null;
  const worn = wornInSlot(character, item);
  if (!worn) return 'Nothing equipped in that slot.';
  if (!worn.isIdentified) return `Worn piece is still unknown.`;
  const other = resolveItem(worn);
  const bits: string[] = [];
  if (view.category === 'weapon') {
    const damage = view.damageMax - other.damageMax;
    const accuracy = view.accuracyMod - other.accuracyMod;
    if (damage) bits.push(`${signed(damage)} damage`);
    if (accuracy) bits.push(`${signed(accuracy)} accuracy`);
  } else {
    const defense = view.defenseMod - other.defenseMod;
    if (defense) bits.push(`${signed(defense)} defense`);
  }
  const hp = (view.hpBonus ?? 0) - (other.hpBonus ?? 0);
  const mp = (view.mpBonus ?? 0) - (other.mpBonus ?? 0);
  if (hp) bits.push(`${signed(hp)} health`);
  if (mp) bits.push(`${signed(mp)} mana`);
  const against = itemLabel(worn);
  if (!bits.length) return `Even with ${against}.`;
  return `${bits.join(', ')} vs. ${against}`;
}

function statLines(item: ItemInstance): string[] {
  const view = resolveItem(item);
  const lines: string[] = [];
  if (view.category === 'weapon') {
    lines.push(`Damage ${view.damageMin}–${view.damageMax}`);
    lines.push(`Accuracy ${signed(view.accuracyMod)}`);
    lines.push(view.twoHanded ? 'Both hands' : 'One hand');
    lines.push(`Reach: ${REACH_LABEL[view.reach] ?? view.reach}`);
    if (view.hallwayAccuracy) lines.push(`Hallway accuracy ${signed(view.hallwayAccuracy)}`);
    if (view.roomDamageBonus) lines.push(`Room damage ${signed(view.roomDamageBonus)}`);
  }
  if (view.category === 'armor' || view.category === 'offhand') {
    lines.push(`Defense ${signed(view.defenseMod)}`);
  }
  if (view.hpBonus) lines.push(`Health ${signed(view.hpBonus)}`);
  if (view.mpBonus) lines.push(`Mana ${signed(view.mpBonus)}`);
  if (view.poisonResist) lines.push('Turns aside poison');
  if (item.templateId === ARROW_TEMPLATE) lines.push(`Arrows ${item.quantity}`);
  lines.push(`Weight ${itemWeight(item)}`);
  lines.push(`Value ${item.templateId === ARROW_TEMPLATE ? view.baseValueGold * Math.max(1, item.quantity) : view.baseValueGold} gold`);
  if (view.cursed) lines.push(view.curseNote ?? 'Cursed.');
  if (view.lore) lines.push(view.lore);
  return lines;
}

export function itemCardModel(item: ItemInstance, character: Character | null, owner: Character | null = character): ItemCardModel {
  const overlays = itemAffixOverlays(item);
  const cursedHidden = itemIsCursed(item) && !item.isIdentified;
  if (!item.isIdentified) {
    return {
      name: itemLabel(item),
      identified: false,
      unknown: true,
      cursedHidden,
      affixCount: 0,
      nameTone: 'unknown',
      overlays,
      stats: [],
      affixLines: [],
      flavorLines: [],
      comparison: null,
      unknownLine: 'Unknown properties',
    };
  }
  const view = resolveItem(item);
  const affixes = item.generated?.affixes ?? [];
  const affixCount = affixes.length;
  const stats = statLines(item);
  if (isBowItem(item) && owner) stats.unshift(`Arrows ${arrowCount(owner)}`);
  if (isSlingItem(item)) stats.unshift('Stones: unlimited');
  return {
    name: view.name,
    identified: true,
    unknown: false,
    cursedHidden: false,
    affixCount,
    nameTone: affixCount >= 2 ? 'two' : affixCount === 1 ? 'one' : 'plain',
    overlays,
    stats,
    affixLines: affixes.map((affix) => `${affix.label} (${affix.stat} ${signed(affix.value)})`),
    flavorLines: affixes.map((affix) => affixFlavor(affix.id)).filter((line): line is string => !!line),
    comparison: character ? itemComparison(character, item) : null,
    unknownLine: null,
  };
}

/** Text a card is allowed to show. Used by tests so hidden stats cannot leak. */
export function itemCardText(model: ItemCardModel): string {
  return [model.name, model.unknownLine, ...model.stats, ...model.affixLines, ...model.flavorLines, model.comparison]
    .filter(Boolean)
    .join('\n');
}
