import { itemLabel, resolveItem } from './gear';
import { equipBlockReason, equipDisplacementNote, equipSlot, noteEquipSwap } from './equip';
import { refreshDerived } from './character';
import { needsBothHands } from './fallen';
import { findMember, partyMembers, replaceMember } from './party';
import { postChat } from './partyChat';
import { pushLog } from './stateUtil';
import { ARROW_TEMPLATE, arrowCount, carriesBow, isBowItem } from './ammo';
import type { Character, GameState, ItemInstance } from './types';

function avgDamage(item: ItemInstance): number {
  const view = resolveItem(item);
  return (view.damageMin + view.damageMax) / 2 + (view.accuracyMod ?? 0) * 0.35;
}

function weaponScore(character: Character, item: ItemInstance): number {
  const view = resolveItem(item);
  if (isBowItem(item) && arrowCount(character) < 1) return 0;
  let score = avgDamage(item);
  const role = character.mercRole;
  const name = `${view.name} ${item.templateId}`.toLowerCase();
  if (role === 'scout') {
    if (view.reach === 'ranged') score *= 1.55;
    else if (view.twoHanded || needsBothHands(item)) score *= 0.45;
    else if (name.includes('dagger') || name.includes('short sword')) score *= 1.12;
  } else if (role === 'mender') {
    if (name.includes('staff') || name.includes('mace')) score *= 1.4;
    else score *= 0.8;
    if (view.twoHanded || needsBothHands(item)) score *= 0.55;
  } else if (role === 'striker') {
    score *= 1.15;
    if (view.twoHanded || needsBothHands(item)) score *= 1.08;
  } else if (role === 'guardian') {
    score *= 1.02;
  }
  return score;
}

function armorScore(item: ItemInstance): number {
  return resolveItem(item).defenseMod ?? 0;
}

function offhandScore(character: Character, item: ItemInstance): number {
  const defense = resolveItem(item).defenseMod ?? 0;
  if (character.mercRole === 'mender') return defense * 1.45;
  if (character.mercRole === 'guardian') return defense * 1.35;
  if (character.mercRole === 'scout') return defense * 0.35;
  return defense;
}

function worn(character: Character, slot: 'mainHand' | 'offHand' | 'armor'): ItemInstance | undefined {
  const id = character.equipment[slot];
  return id ? character.inventory.find((item) => item.instanceId === id) : undefined;
}

/** True when this mercenary would equip the item over what they already wear. */
export function mercWouldUpgrade(state: GameState, character: Character, item: ItemInstance): boolean {
  if (!character.mercRole || !item.isIdentified) return false;
  const slot = equipSlot(item);
  if (!slot) return false;
  if (equipBlockReason(state, character, item)) return false;
  if (slot === 'armor') {
    const current = worn(character, 'armor');
    return !current || armorScore(item) > armorScore(current);
  }
  if (slot === 'offHand') {
    const current = worn(character, 'offHand');
    return !current || offhandScore(character, item) > offhandScore(character, current);
  }
  const current = worn(character, 'mainHand');
  let next = weaponScore(character, item);
  let prev = current ? weaponScore(character, current) : 0;
  if (needsBothHands(item) || resolveItem(item).twoHanded) {
    const shield = worn(character, 'offHand');
    if (shield) next -= offhandScore(character, shield);
  }
  if (current && (needsBothHands(current) || resolveItem(current).twoHanded)) {
    const shield = worn(character, 'offHand');
    if (shield) prev -= offhandScore(character, shield);
  }
  return next > prev + 0.15;
}

export function mercUpgradeHint(state: GameState, item: ItemInstance): string | null {
  const names = partyMembers(state.party)
    .filter((member) => {
      if (!member.mercRole || member.dead) return false;
      if (item.templateId === ARROW_TEMPLATE) return carriesBow(member);
      return mercWouldUpgrade(state, member, item);
    })
    .map((member) => member.name);
  if (!names.length) return null;
  if (names.length === 1) return `${names[0]} could use this`;
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]} could use this`;
}

function shortName(item: ItemInstance): string {
  return itemLabel(item).replace(/^The\s+/i, '').toLowerCase();
}

function equipNow(state: GameState, character: Character, item: ItemInstance): void {
  const slot = equipSlot(item);
  if (!slot) return;
  const swap = equipDisplacementNote(character, item);
  if (resolveItem(item).twoHanded || needsBothHands(item)) delete character.equipment.offHand;
  character.equipment[slot] = item.instanceId;
  noteEquipSwap(state, character.id, item.instanceId, swap);
  const grown = refreshDerived(character);
  grown.hp = Math.min(grown.maxHp, Math.max(character.hp, character.hp + Math.max(0, grown.maxHp - character.maxHp)));
  grown.mp = Math.min(grown.maxMp, character.mp + Math.max(0, grown.maxMp - character.maxMp));
  state.party = replaceMember(state.party, grown);
}

/** After a mercenary receives gear, equip it when it suits the role. */
export function considerMercGear(state: GameState, characterId: string, instanceId: string): void {
  const character = findMember(state.party, characterId);
  const item = character?.inventory.find((entry) => entry.instanceId === instanceId);
  if (!character?.mercRole || !item || !equipSlot(item)) return;
  if (!item.isIdentified) {
    const line = `I'll keep the ${shortName(item)} packed until it's named.`;
    postChat(state, line, { fromId: character.id, kind: 'note' });
    return;
  }
  const block = equipBlockReason(state, character, item);
  if (mercWouldUpgrade(state, character, item) && !block) {
    equipNow(state, character, item);
    const view = resolveItem(item);
    const line =
      view.category === 'armor' || view.category === 'offhand'
        ? `Taking the ${shortName(item)}, it turns more blows.`
        : `Taking the ${shortName(item)}, it hits harder.`;
    postChat(state, line, { fromId: character.id, kind: 'note' });
    pushLog(state, `${character.name} equips ${itemLabel(item)}.`);
    return;
  }
  const line = block
    ? `I'll keep the ${shortName(item)} packed. ${block.reason}`
    : `Keeping the ${shortName(item)} packed. It isn't an upgrade.`;
  postChat(state, line, { fromId: character.id, kind: 'note' });
}
