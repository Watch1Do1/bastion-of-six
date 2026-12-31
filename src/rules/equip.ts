import { spellDef } from '../data/spells';
import { itemLabel, resolveItem } from './gear';
import { isFallen, needsBothHands, restoreTorchHand, setTorchBearer, torchHeld } from './fallen';
import { partyMembers } from './party';
import { pushLog } from './stateUtil';
import type { Character, GameState, ItemInstance } from './types';

export type WornSlot = 'mainHand' | 'offHand' | 'armor';

export interface EquipNotice {
  instanceId: string;
  characterId: string;
  reason: string;
  torch: boolean;
  fromLoot: boolean;
}

export interface EquipBlock {
  reason: string;
  torch: boolean;
}

function wornItem(character: Character, instanceId: string | undefined): ItemInstance | undefined {
  if (!instanceId) return undefined;
  return character.inventory.find((item) => item.instanceId === instanceId);
}

function cursedWorn(item: ItemInstance | undefined): boolean {
  return !!item?.isIdentified && !!resolveItem(item).cursed;
}

export function wornSlotOf(character: Character, instanceId: string): WornSlot | null {
  if (character.equipment.mainHand === instanceId) return 'mainHand';
  if (character.equipment.offHand === instanceId) return 'offHand';
  if (character.equipment.armor === instanceId) return 'armor';
  return null;
}

/** Slot tag for an equipped row. Two-handed weapons read as both hands. */
export function equippedTag(character: Character, instanceId: string): string | null {
  const slot = wornSlotOf(character, instanceId);
  if (!slot) return null;
  if (slot === 'armor') return 'Armor';
  if (slot === 'offHand') return 'Off hand';
  const item = character.inventory.find((entry) => entry.instanceId === instanceId);
  return item && needsBothHands(item) ? 'Both hands' : 'Main hand';
}

export function inventoryWithEquippedFirst(character: Character): ItemInstance[] {
  const order = [character.equipment.mainHand, character.equipment.offHand, character.equipment.armor];
  const worn = order
    .map((id) => (id ? character.inventory.find((item) => item.instanceId === id) : undefined))
    .filter((item): item is ItemInstance => !!item);
  const wornIds = new Set(worn.map((item) => item.instanceId));
  return [...worn, ...character.inventory.filter((item) => !wornIds.has(item.instanceId))];
}

function wornPiece(character: Character, instanceId: string | undefined): ItemInstance | undefined {
  if (!instanceId) return undefined;
  return character.inventory.find((item) => item.instanceId === instanceId);
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}`;
}

/** Note shown when putting an item on stows something else. Call before the equipment changes. */
export function equipDisplacementNote(character: Character, item: ItemInstance): string | null {
  const stowed: string[] = [];
  const twoHands = needsBothHands(item) || !!resolveItem(item).twoHanded;
  if (twoHands) {
    const main = wornPiece(character, character.equipment.mainHand);
    const off = wornPiece(character, character.equipment.offHand);
    if (main && main.instanceId !== item.instanceId) stowed.push(itemLabel(main));
    if (off && off.instanceId !== item.instanceId) stowed.push(itemLabel(off));
    if (!stowed.length) return null;
    return `${itemLabel(item)} takes both hands. ${joinNames(stowed)} stowed.`;
  }
  const slot = equipSlot(item);
  if (!slot) return null;
  const previous = wornPiece(character, character.equipment[slot]);
  if (!previous || previous.instanceId === item.instanceId) return null;
  return `${itemLabel(item)} replaces ${itemLabel(previous)}. ${itemLabel(previous)} stowed.`;
}

export function equipSlot(item: ItemInstance): 'mainHand' | 'offHand' | 'armor' | null {
  const tmpl = resolveItem(item);
  if (tmpl.category === 'weapon' || item.templateId === 'con_torch') return 'mainHand';
  if (tmpl.category === 'armor') return 'armor';
  if (tmpl.category === 'offhand') return 'offHand';
  return null;
}

export function equipBlockReason(
  state: GameState,
  character: Character,
  item: ItemInstance,
  options?: { replacing?: boolean },
): EquipBlock | null {
  const tmpl = resolveItem(item);
  const slot = equipSlot(item);
  if (!slot) return { reason: 'That cannot be equipped.', torch: false };
  if (!item.isIdentified) {
    return { reason: `${itemLabelSafe(item)} is unidentified. Identify it before equipping.`, torch: false };
  }
  const worn = wornItem(character, character.equipment[slot]);
  if (options?.replacing !== false && cursedWorn(worn) && worn?.instanceId !== item.instanceId) {
    return {
      reason: `${character.name} cannot set aside a cursed piece. The Stillwater Sanctum can break it.`,
      torch: false,
    };
  }
  if (tmpl.twoHanded || needsBothHands(item)) {
    const wornOff = wornItem(character, character.equipment.offHand);
    if (cursedWorn(wornOff)) {
      return {
        reason: `${character.name} cannot set aside a cursed shield. The Stillwater Sanctum can break it.`,
        torch: false,
      };
    }
  }
  if (slot === 'offHand' && character.equipment.mainHand) {
    const main = wornItem(character, character.equipment.mainHand);
    if (needsBothHands(main)) {
      return { reason: `${character.name} needs both hands for that weapon.`, torch: false };
    }
  }
  if (state.dungeon && torchHeld(state) && state.dungeon.torchBearerId === character.id) {
    if (needsBothHands(item) || slot === 'offHand') {
      const noun = slot === 'offHand' ? 'a shield' : 'that weapon';
      return {
        reason: `${character.name} is holding the torch. Pass the torch to equip ${noun}.`,
        torch: true,
      };
    }
  }
  return null;
}

function itemLabelSafe(item: ItemInstance): string {
  const tmpl = resolveItem(item);
  return item.isIdentified ? tmpl.name : tmpl.unidentifiedName;
}

export function torchPassChoices(state: GameState, characterId: string): Character[] {
  if (!state.dungeon || !torchHeld(state)) return [];
  return partyMembers(state.party).filter((member) => !isFallen(member) && member.id !== characterId);
}

export function lightCastChoices(state: GameState): Character[] {
  const run = state.dungeon;
  if (!run || (state.screen !== 'dungeon' && state.screen !== 'loot' && state.screen !== 'chest' && state.screen !== 'camp')) return [];
  const spell = spellDef('mag_light');
  return partyMembers(state.party).filter((member) => {
    if (isFallen(member) || !member.knownSpellIds.includes('mag_light')) return false;
    if (member.mp < spell.manaCost) return false;
    const readyAt = member.utilityReadyAtStep['mag_light'] ?? 0;
    return run.steps >= readyAt;
  });
}

export function noteEquipBlock(state: GameState, characterId: string, instanceId: string, block: EquipBlock, fromLoot: boolean): void {
  state.equipNotice = {
    instanceId,
    characterId,
    reason: block.reason,
    torch: block.torch,
    fromLoot,
  };
  pushLog(state, block.reason);
}

export function clearEquipNotice(state: GameState): void {
  state.equipNotice = null;
}

export function noteEquipSwap(state: GameState, characterId: string, instanceId: string, text: string | null): void {
  state.equipSwapNote = text ? { characterId, instanceId, text } : null;
  if (text) pushLog(state, text);
}

export function releaseTorchHands(state: GameState): void {
  if (!state.dungeon || torchHeld(state)) return;
  const bearer = state.dungeon.torchBearerId;
  if (bearer) restoreTorchHand(state, bearer);
}

export function passTorchForEquip(state: GameState, bearerId: string): string | null {
  return setTorchBearer(state, bearerId);
}
