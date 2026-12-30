import { classDef, disciplineDef } from '../data/progression';
import { equippedTemplate } from './character';
import { effectiveAccuracy, statBonus } from './accuracy';
import { partyMembers } from './party';
import type { Character, PartySlots, WeaponReach } from './types';
import { partyLeader } from './leader';
import { BACK_SLOTS, FRONT_SLOTS } from './types';
import { isEncumbered, wearingOffType } from './carry';

export function attackStatValue(character: Character): number {
  if (character.race === 'elf' && character.disciplines[0]) {
    const def = disciplineDef(character.disciplines[0]);
    if (def.attackStat === 'int') return character.attributes.int;
    if (def.attackStat === 'dex') return character.attributes.dex;
    return character.attributes.str;
  }
  const def = classDef(character.baseClass ?? 'fighter');
  return def.attackStat === 'dex' ? character.attributes.dex : character.attributes.str;
}

export function characterAccuracy(character: Character): number {
  const weapon = equippedTemplate(character, 'mainHand');
  const meal = character.activeMealBuff?.accuracyBonus ?? 0;
  const bless = character.statuses.find((s) => s.id === 'bless')?.potency ?? 0;
  const slow = character.statuses.find((s) => s.id === 'slow')?.potency ?? 0;
  const burden = wearingOffType(character) ? -1 : 0;
  const gear = (weapon?.accuracyMod ?? 0) + meal + bless - slow + burden;
  return effectiveAccuracy(character.level, statBonus(attackStatValue(character)), gear, 'soft');
}

export function characterDefense(character: Character, slotIndex: number): number {
  const armor = equippedTemplate(character, 'armor');
  const off = equippedTemplate(character, 'offHand');
  const dex = statBonus(character.attributes.dex);
  const ward = character.statuses.find((s) => s.id === 'ward')?.potency ?? 0;
  const sanctuary = character.statuses.find((s) => s.id === 'sanctuary')?.potency ?? 0;
  const defend = character.statuses.find((s) => s.id === 'defend')?.potency ?? 0;
  const meal = character.activeMealBuff?.defenseBonus ?? 0;
  void slotIndex;
  const burden = (isEncumbered(character) ? -1 : 0) + (wearingOffType(character) ? -1 : 0);
  return 10 + dex + (armor?.defenseMod ?? 0) + (off?.defenseMod ?? 0) + ward + sanctuary + defend + meal + burden;
}

export function weaponReach(character: Character): WeaponReach {
  return equippedTemplate(character, 'mainHand')?.reach ?? 'frontOnly';
}

export function canMeleeFromSlot(character: Character, slotIndex: number): boolean {
  const reach = weaponReach(character);
  if (FRONT_SLOTS.includes(slotIndex)) return true;
  if (BACK_SLOTS.includes(slotIndex) && (reach === 'frontOrPolearm' || reach === 'ranged')) return true;
  return false;
}

/**
 * Hallways limit ordinary melee to the front three.
 * A spear or staff can still thrust from the back rank.
 * Rooms let every slot strike. Ranged weapons work from any slot.
 */
export function canStrikeFromSlot(character: Character, slotIndex: number, space: 'hallway' | 'room'): boolean {
  if (weaponReach(character) === 'ranged') return true;
  if (space === 'room') return true;
  if (weaponReach(character) === 'frontOrPolearm') return true;
  return FRONT_SLOTS.includes(slotIndex);
}

export function strikeBlockReason(character: Character, slotIndex: number, space: 'hallway' | 'room'): string | null {
  if (canStrikeFromSlot(character, slotIndex, space)) return null;
  return `${character.name} is in the back rank. In a hallway only the front three can strike in melee, unless they carry a spear. Use a spear, a ranged weapon, a spell, an item, or Defend.`;
}

export function livingParty(party: PartySlots): Character[] {
  return partyMembers(party).filter((c) => !c.dead && c.hp > 0);
}

export function partyWiped(party: PartySlots): boolean {
  return livingParty(party).length === 0;
}

/** True when the hero is at 0 HP. The expedition continues if anyone else still stands. */
export function heroFallen(party: PartySlots): boolean {
  const hero = partyLeader(party);
  return !hero || hero.dead || hero.hp <= 0;
}

export function slotOf(party: PartySlots, characterId: string): number {
  return party.findIndex((c) => c?.id === characterId);
}
