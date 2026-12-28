import type { Character, PartySlot, PartySlots } from './types';

export const PARTY_SLOT_COUNT = 6;

export function emptyParty(): PartySlots {
  return [null, null, null, null, null, null];
}

export function isPartySlots(value: unknown): value is PartySlots {
  return Array.isArray(value) && value.length === PARTY_SLOT_COUNT;
}

/** Accept a legacy compact roster or a 6-slot array and always return six slots. */
export function normalizeParty(raw: unknown): PartySlots {
  const slots = emptyParty();
  if (!Array.isArray(raw)) return slots;
  if (raw.length === PARTY_SLOT_COUNT) {
    for (let i = 0; i < PARTY_SLOT_COUNT; i++) {
      const entry = raw[i] as PartySlot | undefined;
      slots[i] = entry ?? null;
    }
    return slots;
  }
  const compact = raw.filter((entry): entry is Character => !!entry && typeof entry === 'object' && 'id' in entry);
  compact.slice(0, PARTY_SLOT_COUNT).forEach((character, index) => {
    slots[index] = character;
  });
  return slots;
}

export function partyMembers(party: PartySlots): Character[] {
  return party.filter((slot): slot is Character => slot !== null);
}

export function occupiedCount(party: PartySlots): number {
  return partyMembers(party).length;
}

export function firstEmptySlot(party: PartySlots): number {
  return party.findIndex((slot) => slot === null);
}

export function findMember(party: PartySlots, characterId: string | null | undefined): Character | undefined {
  if (!characterId) return undefined;
  return party.find((slot) => slot?.id === characterId) ?? undefined;
}

export function slotOfMember(party: PartySlots, characterId: string): number {
  return party.findIndex((slot) => slot?.id === characterId);
}

export function mapParty(party: PartySlots, fn: (character: Character, slotIndex: number) => Character): PartySlots {
  return party.map((slot, index) => (slot ? fn(slot, index) : null)) as PartySlots;
}

export function setSlot(party: PartySlots, slotIndex: number, character: Character | null): PartySlots {
  const next = [...party] as PartySlots;
  next[slotIndex] = character;
  return next;
}

export function swapSlots(party: PartySlots, slotA: number, slotB: number): PartySlots {
  const next = [...party] as PartySlots;
  const tmp = next[slotA];
  next[slotA] = next[slotB];
  next[slotB] = tmp;
  return next;
}

export function replaceMember(party: PartySlots, character: Character): PartySlots {
  return mapParty(party, (member) => (member.id === character.id ? character : member));
}
