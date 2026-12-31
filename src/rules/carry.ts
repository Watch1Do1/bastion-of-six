import { resolveItem } from './gear';
import type { Character, ItemInstance } from './types';

export const PACK_SLOTS = 12;

export function itemWeight(item: ItemInstance): number {
  const view = resolveItem(item);
  if (item.templateId === 'con_arrows') return Math.max(1, Math.ceil(Math.max(1, item.quantity) / 10));
  const each =
    view.category === 'armor' ? 6 : view.category === 'weapon' ? 3 : view.category === 'offhand' ? 3 : view.category === 'camp' ? 2 : 1;
  return each * Math.max(1, item.quantity);
}

export function packSlotsUsed(character: Character): number {
  return character.inventory.length;
}

export function packWeight(character: Character): number {
  return character.inventory.reduce((sum, item) => sum + itemWeight(item), 0);
}

export function carryCapacity(character: Character): number {
  return 18 + Math.max(0, character.attributes.str);
}

export function isEncumbered(character: Character): boolean {
  return packSlotsUsed(character) > PACK_SLOTS || packWeight(character) > carryCapacity(character);
}

export function offTypeGear(character: Character, item: ItemInstance): boolean {
  const view = resolveItem(item);
  if (view.category !== 'weapon' && view.category !== 'armor' && view.category !== 'offhand') return false;
  if (character.mercRole === 'guardian') return view.category === 'weapon' && view.reach === 'ranged';
  if (character.mercRole === 'mender') return view.twoHanded === true || view.reach === 'ranged';
  if (character.baseClass === 'mage' || character.disciplines[0] === 'aether') {
    return view.category === 'armor' && (view.defenseMod ?? 0) >= 3;
  }
  if (character.baseClass === 'fighter' || character.mercRole === 'striker') {
    return view.templateId === 'wpn_wand' || view.templateId === 'wpn_staff';
  }
  if (character.baseClass === 'cleric') return view.reach === 'ranged' && view.templateId.includes('bow');
  return false;
}

export function wearingOffType(character: Character): boolean {
  const worn = [character.equipment.mainHand, character.equipment.offHand, character.equipment.armor];
  return worn.some((id) => {
    const item = character.inventory.find((entry) => entry.instanceId === id);
    return !!item && offTypeGear(character, item);
  });
}

export function scrapValue(item: ItemInstance): number {
  const view = resolveItem(item);
  const base = item.isIdentified ? view.baseValueGold : Math.round(view.baseValueGold * 0.35);
  return Math.max(1, Math.round(base * 0.15)) * Math.max(1, item.quantity);
}

export function torchCount(character: Character): number {
  return character.inventory
    .filter((item) => item.templateId === 'con_torch')
    .reduce((sum, item) => sum + item.quantity, 0);
}
