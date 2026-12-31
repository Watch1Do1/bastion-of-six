import { emptyParty } from './party';
import type { GameState, PartySlots } from './types';

export const ORDER_LOCKED_DURING_FIGHT = 'Order is locked during a fight';

/**
 * Co-op marching order is designed here and not built in this solo layer.
 * Each player can reorder only their own hero and mercenaries.
 * The leader sets the final order for the company.
 * An "Ask to move up" request goes to the leader as a Yes/No in party chat.
 */
export function partyOrderLocked(state: Pick<GameState, 'screen' | 'combat'>): boolean {
  return state.screen === 'combat' || !!state.combat;
}

/** Lift the occupant of fromIndex and insert them at toIndex, shifting the slots between. */
export function movePartySlot(party: PartySlots, fromIndex: number, toIndex: number): PartySlots {
  if (fromIndex < 0 || toIndex < 0 || fromIndex > 5 || toIndex > 5 || fromIndex === toIndex) return party;
  const moving = party[fromIndex];
  if (!moving) return party;
  const slots = [...party];
  slots.splice(fromIndex, 1);
  slots.splice(toIndex, 0, moving);
  const next = emptyParty();
  slots.forEach((slot, index) => {
    next[index] = slot ?? null;
  });
  return next;
}

export function reorderBlockReason(state: Pick<GameState, 'screen' | 'combat'>): string | null {
  return partyOrderLocked(state) ? ORDER_LOCKED_DURING_FIGHT : null;
}
