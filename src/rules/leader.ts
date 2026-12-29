import { emptyParty, partyMembers } from './party';
import type { Character, GameState, PartySlots } from './types';
import { BACK_SLOTS, FRONT_SLOTS } from './types';

/** The played hero, wherever they stand in the marching order. */
export function partyLeader(party: PartySlots): Character | undefined {
  return partyMembers(party).find((member) => member.controller === 'player' && !member.mercRole);
}

export function partyLeaderName(state: GameState): string {
  return partyLeader(state.party)?.name ?? state.heroes.find((hero) => hero.id === state.activeHeroId)?.character.name ?? 'The hero';
}

export function isBacklineCaster(character: Character): boolean {
  if (character.mercRole === 'mender') return true;
  if (character.race === 'elf') return true;
  return character.baseClass === 'mage' || character.baseClass === 'cleric';
}

/**
 * With companions, casters default toward the back and martial companions toward the front.
 * A lone hero stays in the first slot. The hero can still be moved anywhere afterward.
 */
export function defaultFormation(party: PartySlots): PartySlots {
  const members = partyMembers(party);
  if (members.length <= 1) {
    const next = emptyParty();
    if (members[0]) next[0] = members[0];
    return next;
  }
  const front = members.filter((member) => !isBacklineCaster(member));
  const back = members.filter((member) => isBacklineCaster(member));
  const next = emptyParty();
  let frontIndex = 0;
  for (const member of front) {
    while (frontIndex < 6 && next[frontIndex]) frontIndex += 1;
    if (frontIndex < 6) next[frontIndex] = member;
  }
  let backIndex = 5;
  for (const member of back) {
    while (backIndex >= 0 && next[backIndex]) backIndex -= 1;
    if (backIndex >= 0) next[backIndex] = member;
  }
  return next;
}

export function formationIds(party: PartySlots): Array<string | null> {
  return party.map((slot) => slot?.id ?? null);
}

export function restoreFormation(party: PartySlots, order: Array<string | null> | undefined): PartySlots | null {
  if (!order || order.length !== 6) return null;
  const members = partyMembers(party);
  const ids = new Set(members.map((member) => member.id));
  const placed = order.filter((id): id is string => !!id);
  if (placed.length !== members.length || placed.some((id) => !ids.has(id))) return null;
  const next = emptyParty();
  order.forEach((id, index) => {
    if (!id) return;
    next[index] = members.find((member) => member.id === id) ?? null;
  });
  return next;
}

export function xpShareForParty(xp: number, partySize: number): number {
  if (xp <= 0) return 0;
  return Math.max(1, Math.round(xp / Math.max(1, partySize)));
}

export { BACK_SLOTS, FRONT_SLOTS };
