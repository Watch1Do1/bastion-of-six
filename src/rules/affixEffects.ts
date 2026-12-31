import type { Character, ItemInstance } from './types';

export const OSSUARY_UNDEAD_DAMAGE = 2;
export const VENOMWARD_POISON_SHORTEN = 2;
export const STEADY_FIRST_ACCURACY = 1;
export const WARDING_FIRST_BLOW = 1;
export const FOCUS_FIRST_SPELL = 1;
export const VIGOR_RECOVER = 1;

function wornPieces(character: Character): ItemInstance[] {
  const ids = [character.equipment.mainHand, character.equipment.offHand, character.equipment.armor];
  return ids
    .map((id) => (id ? character.inventory.find((item) => item.instanceId === id) : undefined))
    .filter((item): item is ItemInstance => !!item);
}

export function wornAffixIds(character: Character): Set<string> {
  const ids = new Set<string>();
  for (const item of wornPieces(character)) {
    for (const affix of item.generated?.affixes ?? []) ids.add(affix.id);
  }
  return ids;
}

export function hasWornAffix(character: Character, affixId: string): boolean {
  return wornAffixIds(character).has(affixId);
}

export function ossuaryBonus(character: Character, undead: boolean): number {
  if (!undead) return 0;
  const weapon = character.inventory.find((item) => item.instanceId === character.equipment.mainHand);
  if (!weapon?.generated?.affixes.some((affix) => affix.id === 'suf_ossuary')) return 0;
  return OSSUARY_UNDEAD_DAMAGE;
}

export function poisonDurationFor(character: Character, base: number): number {
  if (!hasWornAffix(character, 'suf_venomward')) return base;
  return Math.max(2, base - VENOMWARD_POISON_SHORTEN);
}

export function affixFlavor(affixId: string): string | null {
  if (affixId === 'suf_ossuary') return `+${OSSUARY_UNDEAD_DAMAGE} damage against the undead`;
  if (affixId === 'suf_venomward') return `Poison that takes hold fades ${VENOMWARD_POISON_SHORTEN} sooner`;
  if (affixId === 'suf_focus') return 'The first spell each fight costs 1 less mana';
  if (affixId === 'suf_vigor') return 'Once each fight, a wound below half health returns 1 health';
  if (affixId === 'suf_warding') return 'The first blow each fight is turned by 1';
  if (affixId === 'suf_steady') return 'The first strike each fight gains 1 accuracy';
  return null;
}

export function spellManaCost(character: Character, baseCost: number, spent: boolean): number {
  if (spent || !hasWornAffix(character, 'suf_focus')) return baseCost;
  return Math.max(1, baseCost - FOCUS_FIRST_SPELL);
}

export function markAffix(spent: Record<string, string[]> | undefined, characterId: string, affixId: string): Record<string, string[]> {
  const next = { ...(spent ?? {}) };
  const have = new Set(next[characterId] ?? []);
  have.add(affixId);
  next[characterId] = [...have];
  return next;
}

export function affixSpent(spent: Record<string, string[]> | undefined, characterId: string, affixId: string): boolean {
  return !!spent?.[characterId]?.includes(affixId);
}
