import { itemTemplate } from '../data/items';
import { SPELLS } from '../data/spells';
import { isFallen } from './fallen';
import { partyMembers } from './party';
import { closeOffers, postChat } from './partyChat';
import { pushLog } from './stateUtil';
import type { Character, GameState, ItemInstance } from './types';

function roomKey(state: GameState): string {
  const run = state.dungeon;
  if (!run) return 'town';
  return `${run.floorIndex}:${run.x}:${run.y}`;
}

export function declinedHere(state: GameState, kind: string): boolean {
  return (state.dungeon?.declinedOffers ?? []).includes(`${kind}@${roomKey(state)}`);
}

export function rememberDecline(state: GameState, kind: string): void {
  if (!state.dungeon) return;
  const key = `${kind}@${roomKey(state)}`;
  const current = state.dungeon.declinedOffers ?? [];
  if (!current.includes(key)) state.dungeon.declinedOffers = [...current, key];
}

function fieldScreen(state: GameState): boolean {
  return state.screen === 'dungeon' || state.screen === 'loot' || state.screen === 'chest' || state.screen === 'camp';
}

function healerFor(state: GameState, spellId: string): Character | undefined {
  const spell = SPELLS[spellId];
  return partyMembers(state.party).find((member) => {
    if (isFallen(member) || member.controller !== 'ai' || !member.knownSpellIds.includes(spellId)) return false;
    if (member.mp < (spell?.manaCost ?? 99)) return false;
    const readyAt = member.utilityReadyAtStep[spellId] ?? 0;
    return !state.dungeon || state.dungeon.steps >= readyAt;
  });
}

function hurtAlly(state: GameState): Character | undefined {
  return partyMembers(state.party)
    .filter((member) => !member.dead && member.hp > 0 && member.hp / Math.max(1, member.maxHp) < 0.5)
    .sort((a, b) => a.hp / Math.max(1, a.maxHp) - b.hp / Math.max(1, b.maxHp))[0];
}

function poisonedAlly(state: GameState): Character | undefined {
  return partyMembers(state.party).find(
    (member) => !member.dead && member.hp > 0 && member.statuses.some((status) => status.id === 'poison'),
  );
}

function unknownGear(state: GameState): { holder: Character; item: ItemInstance } | null {
  for (const holder of partyMembers(state.party)) {
    const item = holder.inventory.find((entry) => !entry.isIdentified);
    if (item) return { holder, item };
  }
  return null;
}

function identifyCaster(state: GameState): Character | undefined {
  return partyMembers(state.party).find(
    (member) => !isFallen(member) && member.knownSpellIds.includes('mag_identify') && member.mp >= 3,
  );
}

export function closeCareOffer(state: GameState, resolved?: string): void {
  if (state.careOffer?.open) state.careOffer = { ...state.careOffer, open: false };
  closeOffers(state, 'heal', resolved);
  closeOffers(state, 'cure', resolved);
}

export function closeReadOffer(state: GameState, resolved?: string): void {
  if (state.readOffer?.open) state.readOffer = { ...state.readOffer, open: false };
  closeOffers(state, 'read', resolved);
}

export function closeDrinkOffer(state: GameState, resolved?: string): void {
  if (state.drinkOffer?.open) state.drinkOffer = { ...state.drinkOffer, open: false };
  closeOffers(state, 'drink', resolved);
}

function ownPotion(member: Character, kind: 'heal' | 'cure') {
  if (member.controller !== 'ai' || isFallen(member)) return undefined;
  return member.inventory.find((item) => {
    if (!item.isIdentified || item.quantity < 1) return false;
    const tmpl = itemTemplate(item.templateId);
    return kind === 'heal' ? !!tmpl.healAmount : !!tmpl.curePoison;
  });
}

function maybeOfferDrink(state: GameState): void {
  if (!state.dungeon || !fieldScreen(state) || state.combat) return;
  if (declinedHere(state, 'drink')) return;
  const poisoned = partyMembers(state.party).find(
    (member) => member.controller === 'ai' && !member.dead && member.statuses.some((status) => status.id === 'poison') && ownPotion(member, 'cure'),
  );
  const hurt = partyMembers(state.party)
    .filter((member) => member.controller === 'ai' && !member.dead && member.hp > 0 && member.hp / Math.max(1, member.maxHp) < 0.5 && ownPotion(member, 'heal'))
    .sort((a, b) => a.hp / Math.max(1, a.maxHp) - b.hp / Math.max(1, b.maxHp))[0];
  const drinker = poisoned ?? hurt;
  if (!drinker) {
    if (state.drinkOffer?.open) closeDrinkOffer(state);
    return;
  }
  const kind = poisoned ? 'cure' : 'heal';
  const potion = ownPotion(drinker, kind);
  if (!potion) return;
  if (state.drinkOffer?.open && state.drinkOffer.mercId === drinker.id && state.drinkOffer.instanceId === potion.instanceId) return;
  closeDrinkOffer(state);
  const offerId = `drink_${drinker.id}_${potion.instanceId}_${state.dungeon.steps}`;
  state.drinkOffer = { id: offerId, mercId: drinker.id, instanceId: potion.instanceId, kind, open: true };
  const noun = kind === 'cure' ? itemTemplate(potion.templateId).name : 'Healing Potion';
  const text = `${drinker.name}: drink ${kind === 'cure' ? `an ${noun}` : `a ${noun}`}? (${drinker.hp}/${drinker.maxHp} HP)`;
  postChat(state, text, { fromId: drinker.id, kind: 'offer', offer: 'drink', offerOpen: true, offerId });
  pushLog(state, text);
}

export function maybeOfferCare(state: GameState): void {
  if (!state.dungeon || !fieldScreen(state) || state.combat) return;
  const poisoned = poisonedAlly(state);
  const hurt = hurtAlly(state);
  if (poisoned && !declinedHere(state, 'cure')) {
    const caster = healerFor(state, 'clr_cure_poison');
    if (caster) {
      if (state.careOffer?.open && state.careOffer.kind === 'cure' && state.careOffer.targetId === poisoned.id) return;
      closeCareOffer(state);
      const spell = SPELLS.clr_cure_poison;
      const offerId = `cure_${caster.id}_${poisoned.id}_${state.dungeon.steps}`;
      state.careOffer = { id: offerId, mercId: caster.id, spellId: spell.id, targetId: poisoned.id, kind: 'cure', open: true };
      const text = `Shall I cure ${poisoned.name}'s poison? (${spell.manaCost} MP)`;
      postChat(state, text, { fromId: caster.id, kind: 'offer', offer: 'cure', offerOpen: true, offerId });
      pushLog(state, text);
      return;
    }
  }
  if (hurt && !declinedHere(state, 'heal')) {
    const caster = healerFor(state, 'clr_minor_heal');
    if (caster) {
      if (state.careOffer?.open && state.careOffer.kind === 'heal' && state.careOffer.targetId === hurt.id) return;
      closeCareOffer(state);
      const spell = SPELLS.clr_minor_heal;
      const offerId = `heal_${caster.id}_${hurt.id}_${state.dungeon.steps}`;
      state.careOffer = { id: offerId, mercId: caster.id, spellId: spell.id, targetId: hurt.id, kind: 'heal', open: true };
      const text = `Shall I heal ${hurt.name}? (${spell.manaCost} MP)`;
      postChat(state, text, { fromId: caster.id, kind: 'offer', offer: 'heal', offerOpen: true, offerId });
      pushLog(state, text);
      return;
    }
  }
  if (state.careOffer?.open) closeCareOffer(state);
  maybeOfferDrink(state);
}

export function maybeOfferRead(state: GameState): void {
  if (!state.dungeon || !fieldScreen(state) || state.combat) return;
  if (declinedHere(state, 'read')) return;
  const found = unknownGear(state);
  const caster = identifyCaster(state);
  if (!found || !caster) {
    if (state.readOffer?.open) closeReadOffer(state);
    return;
  }
  if (state.readOffer?.open && state.readOffer.instanceId === found.item.instanceId) return;
  closeReadOffer(state);
  const offerId = `read_${caster.id}_${found.item.instanceId}_${state.dungeon.steps}`;
  state.readOffer = {
    id: offerId,
    casterId: caster.id,
    ownerId: found.holder.id,
    instanceId: found.item.instanceId,
    open: true,
  };
  const text = 'Shall I identify the unknown gear? (3 MP)';
  postChat(state, text, { fromId: caster.id, kind: 'offer', offer: 'read', offerOpen: true, offerId });
  pushLog(state, text);
}

export function maybeFieldOffers(state: GameState): void {
  maybeOfferCare(state);
  maybeOfferRead(state);
}
