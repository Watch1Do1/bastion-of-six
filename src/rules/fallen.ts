import { spaceAt } from '../data/dungeon';
import {
  DARKNESS_ACCURACY,
  DRAUGHT_PRICE,
  REVIVE_HP_FRACTION,
  REVIVE_HP_MIN,
  REVIVE_ITEM_ID,
  REVIVE_SPELL_ID,
  REVIVE_SPELL_MANA,
  WATCH_AMBUSH_FACTOR,
  WATCH_RECOVERY_FACTOR,
  WEAKENED_ACCURACY,
  WEAKENED_DEFENSE,
} from '../data/revival';
import { resolveItem } from './gear';
import { STEADY_FIRST_ACCURACY, affixSpent, hasWornAffix } from './affixEffects';
import { characterAccuracy, characterDefense, livingParty, slotOf } from './derived';
import { partyLeader } from './leader';
import { findMember, mapParty, partyMembers } from './party';
import { closeOffers } from './partyChat';
import { pushLog } from './stateUtil';
import type { Character, DungeonRun, ExpeditionLoss, GameState, ItemInstance, PartySlots } from './types';
import { BACK_SLOTS } from './types';

export function isFallen(character: Character | null | undefined): boolean {
  return !!character && (character.dead || character.hp <= 0);
}

export function partyLit(state: GameState): boolean {
  const run = state.dungeon;
  return !!run && !!run.lightKind && run.lightUntilStep >= run.steps;
}

export function torchHeld(state: GameState): boolean {
  const run = state.dungeon;
  return !!run && run.lightKind === 'torch' && run.lightUntilStep >= run.steps;
}

export function isTorchBearer(state: GameState, characterId: string): boolean {
  return torchHeld(state) && state.dungeon?.torchBearerId === characterId;
}

export function needsBothHands(item: ItemInstance | null | undefined): boolean {
  if (!item) return false;
  const tmpl = resolveItem(item);
  if (tmpl.twoHanded) return true;
  return tmpl.category === 'weapon' && tmpl.reach === 'ranged' && (tmpl.templateId.includes('bow') || item.generated?.baseId === 'base_bow' || tmpl.name.toLowerCase().includes('bow'));
}

export function weaponOf(character: Character): ItemInstance | undefined {
  return character.inventory.find((item) => item.instanceId === character.equipment.mainHand);
}

export function offhandOf(character: Character): ItemInstance | undefined {
  return character.inventory.find((item) => item.instanceId === character.equipment.offHand);
}

export function torchHandConflict(character: Character): string | null {
  const weapon = weaponOf(character);
  if (needsBothHands(weapon)) return `${character.name} needs both hands for that weapon, and the torch takes one.`;
  if (character.equipment.offHand) return `${character.name} cannot hold a shield and the torch together.`;
  return null;
}

export function oneHandedBackup(character: Character): ItemInstance | undefined {
  return character.inventory.find((item) => {
    if (item.instanceId === character.equipment.mainHand) return false;
    const tmpl = resolveItem(item);
    return tmpl.category === 'weapon' && !needsBothHands(item);
  });
}

export function reviveHitPoints(character: Character): number {
  return Math.max(REVIVE_HP_MIN, Math.round(character.maxHp * REVIVE_HP_FRACTION));
}

export function reviveMember(character: Character): Character {
  return {
    ...character,
    dead: false,
    hp: Math.min(character.maxHp, reviveHitPoints(character)),
    statuses: [
      ...character.statuses.filter((status) => status.id !== 'weakened' && status.id !== 'poison'),
      { id: 'weakened', remaining: 99, potency: WEAKENED_ACCURACY },
    ],
  };
}

export function clearWeakened(party: PartySlots): PartySlots {
  return mapParty(party, (member) => ({
    ...member,
    statuses: member.statuses.filter((status) => status.id !== 'weakened'),
  }));
}

export function settleFallen(state: GameState): void {
  const fallenNow = partyMembers(state.party).filter((member) => isFallen(member));
  for (const member of fallenNow) {
    if (!member.dead || member.hp > 0) {
      state.party = mapParty(state.party, (entry) => (entry.id === member.id ? { ...entry, hp: 0, dead: true } : entry));
    }
  }
  state.party = moveFallenBack(state.party);
  for (const member of partyMembers(state.party)) {
    if (isFallen(member) && state.dungeon?.torchBearerId === member.id) {
      passFallenTorch(state, member);
    }
  }
  clearFallenOffers(state);
}

/** Drop offers a fallen companion can no longer answer, and identify asks they can no longer make. */
export function clearFallenOffers(state: GameState): void {
  const fallenIds = new Set(partyMembers(state.party).filter((member) => isFallen(member)).map((member) => member.id));
  if (state.lightOffer?.open && fallenIds.has(state.lightOffer.mercId)) {
    state.lightOffer = { ...state.lightOffer, open: false };
    closeOffers(state, 'light');
  }
  if (state.torchOffer?.open && fallenIds.has(state.torchOffer.holderId)) {
    state.torchOffer = { ...state.torchOffer, open: false };
    closeOffers(state, 'torch');
  }
  if (state.identifyRequest?.open && fallenIds.has(state.identifyRequest.requesterId)) {
    state.identifyRequest = { ...state.identifyRequest, open: false };
    closeOffers(state, 'identify');
  }
  state.partyChat = (state.partyChat ?? []).map((message) =>
    message.offerOpen && message.fromId && fallenIds.has(message.fromId) ? { ...message, offerOpen: false } : message,
  );
}

/**
 * Fallen companions move to an empty back slot when one is free.
 * Living members, including a caster already in the back, keep their places.
 */
export function moveFallenBack(party: PartySlots): PartySlots {
  const next = [...party] as PartySlots;
  const livingLeft = next.some((member) => member && !isFallen(member));
  if (!livingLeft) return next;
  for (let index = 0; index < next.length; index += 1) {
    const member = next[index];
    if (!member || !isFallen(member) || BACK_SLOTS.includes(index)) continue;
    let dest = -1;
    for (let back = 5; back >= 3; back -= 1) {
      if (!next[back]) {
        dest = back;
        break;
      }
    }
    if (dest < 0) continue;
    next[dest] = member;
    next[index] = null;
  }
  return next;
}

function passFallenTorch(state: GameState, fallen: Character): void {
  const run = state.dungeon;
  if (!run || run.lightKind !== 'torch') return;
  const nextBearer = chooseTorchBearer(state, fallen.id);
  if (!nextBearer) {
    run.torchBearerId = null;
    run.lightKind = null;
    run.lightUntilStep = -1;
    pushLog(state, `${fallen.name} falls and the torch goes out. No one is left to hold it.`);
    return;
  }
  run.torchBearerId = nextBearer.id;
  freeTorchHand(state, nextBearer.id);
  pushLog(state, `${fallen.name} falls. ${nextBearer.name} takes the torch.`);
}

export function chooseTorchBearer(state: GameState, excludeId?: string): Character | null {
  const living = livingParty(state.party).filter((member) => member.id !== excludeId);
  if (!living.length) return null;
  const back = living.filter((member) => BACK_SLOTS.includes(slotOf(state.party, member.id)));
  const pool = back.length ? back : living;
  return pool[pool.length - 1] ?? living[0];
}

export function ensureTorchBearer(state: GameState): void {
  const run = state.dungeon;
  if (!run) return;
  const current = run.torchBearerId ? findMember(state.party, run.torchBearerId) : null;
  if (current && !isFallen(current)) {
    freeTorchHand(state, current.id);
    return;
  }
  const chosen = chooseTorchBearer(state);
  run.torchBearerId = chosen?.id ?? null;
  if (chosen) freeTorchHand(state, chosen.id);
}

export function freeTorchHand(state: GameState, characterId: string): void {
  if (!torchHeld(state) || state.dungeon?.torchBearerId !== characterId) return;
  state.party = mapParty(state.party, (member) => {
    if (member.id !== characterId) return member;
    const equipment = { ...member.equipment };
    const notes: string[] = [];
    const weapon = member.inventory.find((item) => item.instanceId === equipment.mainHand);
    if (needsBothHands(weapon)) {
      delete equipment.mainHand;
      notes.push('sets aside a two-handed weapon');
    }
    if (equipment.offHand) {
      member.stowedOffHand = equipment.offHand;
      delete equipment.offHand;
      notes.push('sets the shield aside');
    }
    if (!equipment.mainHand) {
      const backup = oneHandedBackup({ ...member, equipment });
      if (backup) {
        equipment.mainHand = backup.instanceId;
        notes.push(`draws ${resolveItem(backup).name}`);
      }
    }
    if (notes.length) pushLog(state, `${member.name} ${notes.join(' and ')} to keep a hand free for the torch.`);
    return { ...member, equipment, stowedOffHand: member.stowedOffHand };
  });
}

export function restoreTorchHand(state: GameState, characterId: string | null | undefined): void {
  if (!characterId) return;
  state.party = mapParty(state.party, (member) => {
    if (member.id !== characterId || !member.stowedOffHand) return member;
    const shield = member.inventory.find((item) => item.instanceId === member.stowedOffHand);
    if (!shield || member.equipment.offHand) return { ...member, stowedOffHand: undefined };
    pushLog(state, `${member.name} takes the shield back in hand.`);
    return { ...member, equipment: { ...member.equipment, offHand: shield.instanceId }, stowedOffHand: undefined };
  });
}

export function setTorchBearer(state: GameState, characterId: string): string | null {
  const run = state.dungeon;
  const member = findMember(state.party, characterId);
  if (!run || !member || isFallen(member)) return 'That companion cannot take the torch.';
  const previous = run.torchBearerId;
  run.torchBearerId = member.id;
  if (previous && previous !== member.id) restoreTorchHand(state, previous);
  if (torchHeld(state)) freeTorchHand(state, member.id);
  pushLog(state, `${member.name} will carry the torch. A torch takes one hand: no two-handed weapon, bow, or shield while holding it. Light spells need no hand.`);
  return null;
}

export function snapshotExpedition(state: GameState): void {
  const run = state.dungeon;
  if (!run) return;
  const ids = new Set<string>();
  for (const member of partyMembers(state.party)) {
    for (const item of member.inventory) ids.add(item.instanceId);
  }
  for (const item of state.stash) ids.add(item.instanceId);
  run.expeditionGoldStart = state.gold;
  run.expeditionItemIds = [...ids];
  run.expeditionGoldFound = 0;
  run.expeditionFinds = [];
}

export function ensureExpeditionLedger(state: GameState): void {
  const run = state.dungeon;
  if (!run) return;
  if (!Array.isArray(run.expeditionItemIds)) snapshotExpedition(state);
  if (typeof run.expeditionGoldStart !== 'number') run.expeditionGoldStart = state.gold;
  if (typeof run.expeditionGoldFound !== 'number') run.expeditionGoldFound = 0;
  if (!Array.isArray(run.expeditionFinds)) run.expeditionFinds = [];
  if (run.torchBearerId === undefined) run.torchBearerId = chooseTorchBearer(state)?.id ?? null;
}

export function noteFoundGold(state: GameState, amount: number): void {
  if (!state.dungeon || amount <= 0) return;
  ensureExpeditionLedger(state);
  state.dungeon.expeditionGoldFound = (state.dungeon.expeditionGoldFound ?? 0) + amount;
}

export function noteFoundItem(state: GameState, item: ItemInstance): void {
  if (!state.dungeon) return;
  ensureExpeditionLedger(state);
  if (state.dungeon.expeditionItemIds?.includes(item.instanceId)) return;
  const name = item.isIdentified ? resolveItem(item).name : resolveItem(item).unidentifiedName;
  state.dungeon.expeditionFinds = [...(state.dungeon.expeditionFinds ?? []), { instanceId: item.instanceId, name }];
}

export function expeditionLossPreview(state: GameState): ExpeditionLoss {
  ensureExpeditionLedger(state);
  const startGold = state.dungeon?.expeditionGoldStart ?? state.gold;
  const keptGold = Math.min(state.gold, startGold);
  const lostGold = Math.max(0, state.gold - keptGold);
  const brought = new Set(state.dungeon?.expeditionItemIds ?? []);
  const lostItems: string[] = [];
  const seen = new Set<string>();
  const consider = (item: ItemInstance) => {
    if (brought.has(item.instanceId) || seen.has(item.instanceId)) return;
    seen.add(item.instanceId);
    lostItems.push(item.isIdentified ? resolveItem(item).name : resolveItem(item).unidentifiedName);
  };
  for (const member of partyMembers(state.party)) member.inventory.forEach(consider);
  state.stash.forEach(consider);
  state.loot?.items.forEach(consider);
  (state.chest?.sealedItems ?? state.chest?.items)?.forEach(consider);
  return {
    goldLost: lostGold,
    goldKept: keptGold,
    itemsLost: lostItems,
    xpKept: true,
  };
}

export function applyExpeditionLoss(state: GameState): ExpeditionLoss {
  const loss = expeditionLossPreview(state);
  const brought = new Set(state.dungeon?.expeditionItemIds ?? []);
  const strip = (member: Character): Character => {
    const inventory = member.inventory.filter((item) => brought.has(item.instanceId));
    const equipment = { ...member.equipment };
    if (equipment.mainHand && !inventory.some((item) => item.instanceId === equipment.mainHand)) delete equipment.mainHand;
    if (equipment.offHand && !inventory.some((item) => item.instanceId === equipment.offHand)) delete equipment.offHand;
    if (equipment.armor && !inventory.some((item) => item.instanceId === equipment.armor)) delete equipment.armor;
    return { ...member, inventory, equipment };
  };
  state.party = mapParty(state.party, strip);
  state.stash = state.stash.filter((item) => brought.has(item.instanceId));
  state.gold = loss.goldKept;
  state.loot = null;
  state.chest = null;
  state.expeditionLoss = loss;
  return loss;
}

export function livingMender(state: GameState): Character | undefined {
  return livingParty(state.party).find(
    (member) =>
      (member.mercRole === 'mender' || member.knownSpellIds.includes(REVIVE_SPELL_ID)) &&
      member.knownSpellIds.includes(REVIVE_SPELL_ID) &&
      member.mp >= REVIVE_SPELL_MANA,
  );
}

export function carrierWithDraught(state: GameState): { member: Character; item: ItemInstance } | undefined {
  for (const member of livingParty(state.party)) {
    const item = member.inventory.find((entry) => entry.templateId === REVIVE_ITEM_ID && entry.quantity > 0);
    if (item) return { member, item };
  }
  return undefined;
}

/** After a won fight, a living Mender or a carried draught can raise a fallen hero. */
export function tryReviveFallenHero(state: GameState): boolean {
  const hero = partyLeader(state.party);
  if (!hero || !isFallen(hero)) return true;
  if (livingParty(state.party).length === 0) return false;
  const mender = livingMender(state);
  if (mender) {
    state.party = mapParty(state.party, (member) => {
      if (member.id === mender.id) return { ...member, mp: member.mp - REVIVE_SPELL_MANA };
      if (member.id === hero.id) return reviveMember(member);
      return member;
    });
    pushLog(state, `${mender.name} calls ${hero.name} back with Kindle the Fallen. ${hero.name} rises weakened, with no loss of experience.`);
    return true;
  }
  const draught = carrierWithDraught(state);
  if (draught) {
    state.party = mapParty(state.party, (member) => {
      if (member.id === draught.member.id) {
        return {
          ...member,
          inventory: member.inventory
            .map((item) => (item.instanceId === draught.item.instanceId ? { ...item, quantity: item.quantity - 1 } : item))
            .filter((item) => item.quantity > 0),
        };
      }
      if (member.id === hero.id) return reviveMember(member);
      return member;
    });
    pushLog(state, `${draught.member.name} spends a Stillwater Draught. ${hero.name} rises weakened, with no loss of experience.`);
    return true;
  }
  return false;
}

export const LEADERSHIP_ACCURACY = 1;

/** The hero steadies the company while standing in the front row. */
export function leadershipAccuracy(state: GameState): number {
  const hero = partyLeader(state.party);
  if (!hero || hero.dead || hero.hp <= 0) return 0;
  const slot = state.party.findIndex((member) => member?.id === hero.id);
  return slot >= 0 && slot <= 2 ? LEADERSHIP_ACCURACY : 0;
}

export function accuracyInFight(state: GameState, character: Character): number {
  let accuracy = characterAccuracy(character) + leadershipAccuracy(state);
  if (character.statuses.some((status) => status.id === 'weakened')) accuracy -= WEAKENED_ACCURACY;
  if (state.dungeon && !partyLit(state)) accuracy -= DARKNESS_ACCURACY;
  const space = state.combat?.space ?? (state.dungeon ? spaceAt(state.dungeon.floorIndex, state.dungeon.x, state.dungeon.y) : 'room');
  const weapon = weaponOf(character);
  const hallwayPenalty = weapon ? resolveItem(weapon).hallwayAccuracy : undefined;
  if (space === 'hallway' && hallwayPenalty) accuracy += hallwayPenalty;
  if (
    state.combat &&
    hasWornAffix(character, 'suf_steady') &&
    !affixSpent(state.combat.affixSpent, character.id, 'suf_steady')
  ) {
    accuracy += STEADY_FIRST_ACCURACY;
  }
  return accuracy;
}

export function defenseInFight(character: Character, slotIndex: number): number {
  const base = characterDefense(character, slotIndex);
  return character.statuses.some((status) => status.id === 'weakened') ? base - WEAKENED_DEFENSE : base;
}

export function roomDamageBonus(character: Character, space: 'hallway' | 'room'): number {
  const weapon = weaponOf(character);
  if (space !== 'room' || !weapon) return 0;
  return resolveItem(weapon).roomDamageBonus ?? 0;
}

export function fightAccuracyNotes(state: GameState, character: Character): string[] {
  const notes: string[] = [];
  if (leadershipAccuracy(state) > 0) notes.push(`Leadership: +${LEADERSHIP_ACCURACY} accuracy while the hero holds the front row`);
  if (state.dungeon && !partyLit(state)) notes.push(`Dark: −${DARKNESS_ACCURACY} accuracy`);
  const space = state.combat?.space;
  const weapon = weaponOf(character);
  const hallwayPenalty = weapon ? resolveItem(weapon).hallwayAccuracy : undefined;
  if (space === 'hallway' && hallwayPenalty) {
    notes.push(`Hallway: ${hallwayPenalty} accuracy with a two-handed weapon`);
  }
  if (character.statuses.some((status) => status.id === 'weakened')) notes.push(`Weakened: −${WEAKENED_ACCURACY} accuracy, −${WEAKENED_DEFENSE} defense`);
  if (isTorchBearer(state, character.id)) notes.push('Torchbearer: one hand holds the light');
  return notes;
}

export function campSiteOk(run: DungeonRun): boolean {
  return spaceAt(run.floorIndex, run.x, run.y) === 'room';
}

export function watchedAmbushChance(base: number, watchId: string | null | undefined): number {
  return watchId ? base * WATCH_AMBUSH_FACTOR : base;
}

export function watchRecovery(amount: number, watching: boolean): number {
  if (!watching) return amount;
  return Math.max(1, Math.round(amount * WATCH_RECOVERY_FACTOR));
}

export function canCampHere(state: GameState): string | null {
  if (!state.dungeon) return 'Camp is for the dungeon.';
  if (!campSiteOk(state.dungeon)) return 'Camp only in a room. A hallway is too narrow and too open.';
  if (livingParty(state.party).length === 0) return 'No one is left to make camp.';
  return null;
}

export { DRAUGHT_PRICE, REVIVE_ITEM_ID, REVIVE_SPELL_ID, REVIVE_SPELL_MANA };
