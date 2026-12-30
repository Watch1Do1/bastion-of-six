import { itemTemplate, STORE_STOCK } from '../data/items';
import { itemLabel, resolveItem } from './gear';
import {
  GILDED_FLAGON,
  TEMPLE_CURE_COST,
  TEMPLE_HEAL_PER_HP,
  TEMPLE_DRAUGHT_COST,
  menuItemById,
} from '../data/town';
import { atLevelCap, classDef, disciplineDef, xpToReach } from '../data/progression';
import { levelHpGain } from './resources';
import { rollDie } from './rng';
import { defaultQuickSlots, menderExploreSlots, menderSpells, refreshDerived } from './character';
import { spellDef } from '../data/spells';
import { makeId } from './ids';
import { findMember, mapParty, occupiedCount, partyMembers, replaceMember } from './party';
import { cloneState, event, pushLog, rngOf, writeRng } from './stateUtil';
import type { ActionResult, Character, GameState, TownBuilding } from './types';
import { createDungeonRun } from './explore';
import { refreshHirePool } from './mercenaries';
import { persistActiveHero } from './heroes';
import { partyLeader } from './leader';
import { applyRaceModifiers, clampAttributes, validatePointBuy, type HumanBonus } from '../data/attributes';
import { conMod, startingHp } from './resources';
import type { Attributes, HumanBonusChoice } from './types';
import { carryHeroHome } from './combat';
import { heroFallen, partyWiped } from './derived';
import { chooseTorchBearer, clearWeakened, ensureExpeditionLedger, isFallen, needsBothHands, snapshotExpedition, torchHeld } from './fallen';
import { REVIVE_ITEM_ID } from '../data/revival';

export function enterBuilding(state: GameState, building: TownBuilding): ActionResult {
  const next = cloneState(state);
  next.townBuilding = building;
  if (building !== 'tavern') next.tavernGuestId = null;
  if (building === 'tavern') {
    persistActiveHero(next);
    const hero = partyLeader(next.party);
    if (hero) {
      next.tavernGuestId = hero.id;
      next.selectedCharacterId = hero.id;
    }
    refreshHirePool(next);
  }
  return { state: next, events: [event('enter_building', building)] };
}

export function tavernEnter(state: GameState, characterId: string): ActionResult {
  const next = cloneState(state);
  const guest = findMember(next.party, characterId);
  if (!guest) {
    pushLog(next, 'No companion by that name waits outside.');
    return { state: next, events: [] };
  }
  next.townBuilding = 'tavern';
  next.tavernGuestId = guest.id;
  next.selectedCharacterId = guest.id;
  pushLog(next, `${guest.name} steps into ${GILDED_FLAGON.name}. The rest of the company waits outside.`);
  return { state: next, events: [event('tavern_enter', guest.name)] };
}

export function tavernLeave(state: GameState): ActionResult {
  const next = cloneState(state);
  const guest = findMember(next.party, next.tavernGuestId);
  next.tavernGuestId = null;
  next.townBuilding = 'square';
  if (guest) pushLog(next, `${guest.name} leaves ${GILDED_FLAGON.name} and rejoins the company.`);
  return { state: next, events: [event('tavern_leave')] };
}

export function innRest(state: GameState, now: number): ActionResult {
  const next = cloneState(state);
  next.party = mapParty(next.party, (c) => {
    if (c.dead) return c;
    return {
      ...c,
      hp: c.maxHp,
      mp: c.maxMp,
      statuses: c.statuses.filter((s) => s.id !== 'poison' && s.id !== 'weakened'),
    };
  });
  next.lastSaveAt = now;
  pushLog(next, 'The Lantern Lodge is quiet. The party wakes whole.');
  return { state: next, events: [event('inn_rest', 'Full recovery.')] };
}

export function templeHeal(state: GameState): ActionResult {
  const next = cloneState(state);
  let cost = 0;
  next.party = mapParty(next.party, (c) => {
    if (c.dead) return c;
    cost += Math.max(0, c.maxHp - c.hp) * TEMPLE_HEAL_PER_HP;
    return { ...c, hp: c.maxHp };
  });
  if (next.gold < cost) {
    pushLog(next, 'The Stillwater Sanctum asks more gold than you carry.');
    return { state: cloneState(state), events: [event('no_gold')] };
  }
  next.gold -= cost;
  pushLog(next, cost === 0 ? 'The Stillwater Sanctum finds no wounds to close.' : `The Stillwater Sanctum heals the living for ${cost} gold.`);
  return { state: next, events: [event('temple_heal')] };
}

export function templeRevive(state: GameState, _characterId: string): ActionResult {
  const next = cloneState(state);
  pushLog(next, 'The Stillwater Sanctum no longer raises the fallen for a flat fee. Use Kindle the Fallen, a Stillwater Draught, or the mercenary recovery fee.');
  return { state: next, events: [] };
}

export function templeBuyDraught(state: GameState, characterId: string): ActionResult {
  const next = cloneState(state);
  const buyer = findMember(next.party, characterId) ?? partyLeader(next.party);
  if (!buyer) return { state: next, events: [] };
  if (next.gold < TEMPLE_DRAUGHT_COST) {
    pushLog(next, 'A Stillwater Draught costs more gold than you have.');
    return { state: next, events: [] };
  }
  const idRoll = makeId(rngOf(next), 'itm');
  writeRng(next, idRoll.rng);
  next.gold -= TEMPLE_DRAUGHT_COST;
  buyer.inventory = [
    ...buyer.inventory,
    { instanceId: idRoll.id, templateId: REVIVE_ITEM_ID, isIdentified: true, quantity: 1 },
  ];
  next.party = replaceMember(next.party, buyer);
  pushLog(next, `${buyer.name} buys a Stillwater Draught for ${TEMPLE_DRAUGHT_COST} gold. It raises a fallen companion outside combat.`);
  return { state: next, events: [event('buy_draught')] };
}

export function templeCure(state: GameState): ActionResult {
  const next = cloneState(state);
  const poisoned = partyMembers(next.party).some((c) => c.statuses.some((s) => s.id === 'poison'));
  if (!poisoned) {
    pushLog(next, 'No venom remains in the party.');
    return { state: next, events: [] };
  }
  if (next.gold < TEMPLE_CURE_COST) {
    pushLog(next, 'The cure costs more gold than you have.');
    return { state: next, events: [] };
  }
  next.gold -= TEMPLE_CURE_COST;
  next.party = mapParty(next.party, (c) => ({ ...c, statuses: c.statuses.filter((s) => s.id !== 'poison') }));
  pushLog(next, 'The Stillwater Sanctum draws out the poison.');
  return { state: next, events: [event('temple_cure')] };
}

export function storeBuy(state: GameState, templateId: string, characterId: string): ActionResult {
  const next = cloneState(state);
  if (!STORE_STOCK.includes(templateId)) {
    pushLog(next, 'That ware is not on the shelf.');
    return { state: next, events: [] };
  }
  const tmpl = itemTemplate(templateId);
  if (next.gold < tmpl.baseValueGold) {
    pushLog(next, 'Not enough gold.');
    return { state: next, events: [] };
  }
  const buyer = findMember(next.party, characterId) ?? partyMembers(next.party)[0];
  if (!buyer) return { state: next, events: [] };
  let rng = rngOf(next);
  const idRoll = makeId(rng, 'itm');
  rng = idRoll.rng;
  writeRng(next, rng);
  next.gold -= tmpl.baseValueGold;
  const existing = buyer.inventory.find(
    (i) => i.templateId === templateId && tmpl.category !== 'weapon' && tmpl.category !== 'armor' && tmpl.category !== 'offhand',
  );
  if (existing && (tmpl.category === 'consumable' || tmpl.category === 'camp')) {
    buyer.inventory = buyer.inventory.map((i) =>
      i.instanceId === existing.instanceId ? { ...i, quantity: i.quantity + 1 } : i,
    );
  } else {
    buyer.inventory.push({ instanceId: idRoll.id, templateId, isIdentified: true, quantity: 1 });
  }
  next.party = replaceMember(next.party, buyer);
  pushLog(next, `${buyer.name} buys ${tmpl.name}.`);
  return { state: next, events: [event('buy', tmpl.name)] };
}

export function storeSell(state: GameState, instanceId: string, characterId: string): ActionResult {
  const next = cloneState(state);
  const seller = findMember(next.party, characterId);
  if (!seller) return { state: next, events: [] };
  const item = seller.inventory.find((i) => i.instanceId === instanceId);
  if (!item) return { state: next, events: [] };
  const equipped = Object.values(seller.equipment).includes(instanceId);
  if (equipped) {
    pushLog(next, 'Unequip that piece before selling it.');
    return { state: next, events: [] };
  }
  const tmpl = resolveItem(item);
  if (tmpl.cursed && item.isIdentified && Object.values(seller.equipment).includes(instanceId)) {
    pushLog(next, 'A cursed piece must be unbound at the Stillwater Sanctum before it can be sold.');
    return { state: next, events: [] };
  }
  const value = Math.max(1, Math.round((item.isIdentified ? tmpl.baseValueGold : Math.round(tmpl.baseValueGold * 0.35)) * 0.5));
  seller.inventory = seller.inventory
    .map((i) => (i.instanceId === instanceId ? { ...i, quantity: i.quantity - 1 } : i))
    .filter((i) => i.quantity > 0);
  next.gold += value;
  next.party = replaceMember(next.party, seller);
  pushLog(next, `Sold ${itemLabel(item)} for ${value} gold.`);
  return { state: next, events: [event('sell', tmpl.name)] };
}

export function equipItem(state: GameState, characterId: string, instanceId: string): ActionResult {
  const next = cloneState(state);
  const character = findMember(next.party, characterId);
  if (!character) return { state: next, events: [] };
  const item = character.inventory.find((i) => i.instanceId === instanceId);
  if (!item) return { state: next, events: [] };
  const tmpl = resolveItem(item);
  const slot = tmpl.category === 'weapon' ? 'mainHand' : tmpl.category === 'armor' ? 'armor' : tmpl.category === 'offhand' ? 'offHand' : null;
  if (!slot) {
    pushLog(next, 'That cannot be equipped.');
    return { state: next, events: [] };
  }
  const wornId = character.equipment[slot];
  const worn = wornId ? character.inventory.find((i) => i.instanceId === wornId) : undefined;
  if (worn?.isIdentified && resolveItem(worn).cursed) {
    pushLog(next, `${character.name} cannot set aside a cursed piece. The Stillwater Sanctum can break it.`);
    return { state: next, events: [] };
  }
  if (tmpl.twoHanded || needsBothHands(item)) {
    const wornOff = character.equipment.offHand
      ? character.inventory.find((entry) => entry.instanceId === character.equipment.offHand)
      : undefined;
    if (wornOff?.isIdentified && resolveItem(wornOff).cursed) {
      pushLog(next, `${character.name} cannot set aside a cursed shield. The Stillwater Sanctum can break it.`);
      return { state: next, events: [] };
    }
    delete character.equipment.offHand;
  }
  if (slot === 'offHand' && character.equipment.mainHand) {
    const main = character.inventory.find((entry) => entry.instanceId === character.equipment.mainHand);
    if (needsBothHands(main)) {
      pushLog(next, `${character.name} needs both hands for that weapon.`);
      return { state: next, events: [] };
    }
  }
  if (next.dungeon && torchHeld(next) && next.dungeon.torchBearerId === character.id) {
    if (needsBothHands(item) || slot === 'offHand') {
      pushLog(next, `${character.name} is holding the torch and needs a free hand. Light spells need no hand.`);
      return { state: next, events: [] };
    }
  }
  character.equipment[slot] = instanceId;
  const grown = refreshDerived(character);
  grown.hp = Math.min(grown.maxHp, Math.max(character.hp, character.hp + Math.max(0, grown.maxHp - character.maxHp)));
  grown.mp = Math.min(grown.maxMp, character.mp + Math.max(0, grown.maxMp - character.maxMp));
  next.party = replaceMember(next.party, grown);
  pushLog(next, `${character.name} equips ${itemLabel(item)}.`);
  return { state: next, events: [event('equip', tmpl.name)] };
}

export function unequipItem(state: GameState, characterId: string, slot: 'mainHand' | 'offHand' | 'armor'): ActionResult {
  const next = cloneState(state);
  next.party = mapParty(next.party, (c) => {
    if (c.id !== characterId) return c;
    const wornId = c.equipment[slot];
    const worn = wornId ? c.inventory.find((i) => i.instanceId === wornId) : undefined;
    if (worn?.isIdentified && resolveItem(worn).cursed) return c;
    const equipment = { ...c.equipment };
    delete equipment[slot];
    const grown = refreshDerived({ ...c, equipment });
    grown.hp = Math.min(grown.maxHp, c.hp);
    grown.mp = Math.min(grown.maxMp, c.mp);
    return grown;
  });
  return { state: next, events: [event('unequip', slot)] };
}

export function trainLevelUp(state: GameState, characterId: string): ActionResult {
  const next = cloneState(state);
  const character = findMember(next.party, characterId);
  if (!character) return { state: next, events: [] };
  if (atLevelCap(character.level)) {
    pushLog(next, `${character.name} is at max level. Promotion rites come later.`);
    return { state: next, events: [] };
  }
  const need = xpToReach(character.level + 1);
  if (character.xp < need) {
    pushLog(next, `${character.name} needs ${need - character.xp} more XP.`);
    return { state: next, events: [] };
  }
  let rng = rngOf(next);
  const bumped = { ...character, level: character.level + 1, attributes: { ...character.attributes } };
  const hpInfo =
    bumped.race === 'elf' && bumped.disciplines[0] ? disciplineDef(bumped.disciplines[0]) : classDef(bumped.baseClass ?? 'fighter');
  const die = rollDie(rng, hpInfo.hpDie);
  rng = die.rng;
  const rolled = levelHpGain(die.value, hpInfo.hpDie, bumped.attributes.con);
  const conText = `${rolled.conMod >= 0 ? '+' : ''}${rolled.conMod} CON`;
  const floorText = rolled.floored !== rolled.roll ? `, counted as ${rolled.floored}` : '';
  bumped.levelHpGains = [...(character.levelHpGains ?? []), rolled.gain];
  bumped.lastHpRoll = `Rolled ${rolled.roll} on d${hpInfo.hpDie}${floorText}, ${conText} = +${rolled.gain} HP`;
  writeRng(next, rng);
  const grown = refreshDerived(bumped);
  grown.hp = grown.maxHp;
  grown.mp = grown.maxMp;
  grown.lastHpRoll = bumped.lastHpRoll;
  if (character.mercRole) {
    grown.controller = 'ai';
    grown.mercRole = character.mercRole;
    grown.stance = character.stance ?? 'balanced';
    if (character.mercRole === 'mender') {
      grown.knownSpellIds = menderSpells(grown.level);
      grown.combatQuickSlots = ['clr_minor_heal', 'clr_cure_poison', null];
      grown.exploreQuickSlots = menderExploreSlots(grown.level);
    } else {
      grown.knownSpellIds = [];
      grown.combatQuickSlots = [null, null, null];
      grown.exploreQuickSlots = [null, null, null];
      grown.maxMp = 0;
      grown.mp = 0;
    }
  }
  const defaults = defaultQuickSlots(grown.knownSpellIds);
  grown.combatQuickSlots = grown.combatQuickSlots.map((id, i) => id ?? defaults.combatQuickSlots[i]) as Character['combatQuickSlots'];
  grown.exploreQuickSlots = grown.exploreQuickSlots.map((id, i) => id ?? defaults.exploreQuickSlots[i]) as Character['exploreQuickSlots'];
  next.party = replaceMember(next.party, grown);
  pushLog(next, `${grown.name} reaches level ${grown.level}. ${grown.lastHpRoll}.`);
  return { state: next, events: [event('level_up', grown.lastHpRoll ?? grown.name)] };
}

function asHumanBonus(choice: HumanBonusChoice | null | undefined): HumanBonus | null {
  if (!choice) return null;
  const keys = choice.keys.filter((key): key is HumanBonus extends { kind: 'one'; key: infer K } ? K : never =>
    key === 'str' || key === 'dex' || key === 'con' || key === 'int' || key === 'faith' || key === 'luk',
  );
  if (choice.kind === 'one' && keys[0]) return { kind: 'one', key: keys[0] };
  if (choice.kind === 'two' && keys[0] && keys[1] && keys[0] !== keys[1]) return { kind: 'two', keys: [keys[0], keys[1]] };
  return null;
}

export function respecAttributes(
  state: GameState,
  characterId: string,
  attributes: Attributes,
  humanBonus?: HumanBonusChoice | null,
): ActionResult {
  const next = cloneState(state);
  const character = findMember(next.party, characterId);
  if (!character || character.controller !== 'player' || character.mercRole) {
    pushLog(next, 'Only the hero may take the free respec.');
    return { state: next, events: [] };
  }
  if (!character.attributeRespecAvailable) {
    pushLog(next, 'This hero has already taken the free respec, or was raised under the new rules.');
    return { state: next, events: [] };
  }
  const problem = validatePointBuy(attributes);
  if (problem) {
    pushLog(next, problem);
    return { state: next, events: [] };
  }
  const bonus = character.race === 'human' ? asHumanBonus(humanBonus) : null;
  if (character.race === 'human' && !bonus) {
    pushLog(next, 'Humans take +2 to one attribute, or +1 to two different attributes.');
    return { state: next, events: [] };
  }
  const oldCon = character.attributes.con;
  const finalAttrs = clampAttributes(applyRaceModifiers(attributes, character.race, bonus));
  const info =
    character.race === 'elf' && character.disciplines[0] ? disciplineDef(character.disciplines[0]) : classDef(character.baseClass ?? 'fighter');
  const delta = conMod(finalAttrs.con) - conMod(oldCon);
  const rebuilt: Character = {
    ...character,
    attributes: finalAttrs,
    hpBase: startingHp(info.baseHp, finalAttrs.con),
    levelHpGains: (character.levelHpGains ?? []).map((gain) => Math.max(1, gain + delta)),
    attributeRespecAvailable: false,
    attributeRules: 'pointbuy',
    humanBonus: character.race === 'human' ? humanBonus ?? null : null,
  };
  const grown = refreshDerived(rebuilt);
  grown.hp = grown.maxHp;
  grown.mp = grown.maxMp;
  next.party = replaceMember(next.party, grown);
  pushLog(next, `${grown.name} resettles under the new attribute rules. The free respec is spent.`);
  return { state: next, events: [event('respec', grown.name)] };
}

export function tavernMeal(state: GameState, mealId: string): ActionResult {
  const next = cloneState(state);
  const guest = findMember(next.party, next.tavernGuestId);
  if (!guest) {
    pushLog(next, 'Someone must take a stool before the kitchen will serve.');
    return { state: next, events: [] };
  }
  const item = menuItemById(GILDED_FLAGON, mealId);
  if (!item) return { state: next, events: [] };
  if (next.gold < item.price) {
    pushLog(next, 'The Flagon does not run a tab for empty purses.');
    return { state: next, events: [] };
  }
  next.gold -= item.price;
  guest.activeMealBuff = {
    buffId: item.id,
    name: item.name,
    remainingExpeditions: 1,
    ...item.buff,
  };
  next.party = replaceMember(next.party, guest);
  pushLog(next, `${guest.name} orders ${item.name}. ${item.flavor}`);
  return { state: next, events: [event('meal', item.name, { characterId: guest.id })] };
}

export function enterDungeon(state: GameState): ActionResult {
  const next = cloneState(state);
  if (occupiedCount(next.party) === 0) {
    pushLog(next, 'No party stands ready.');
    return { state: next, events: [] };
  }
  if (partyMembers(next.party).every((c) => c.dead)) {
    pushLog(next, 'The dead cannot delve.');
    return { state: next, events: [] };
  }
  next.dungeon = createDungeonRun();
  next.dungeon.expeditionPartySize = Math.max(1, occupiedCount(next.party));
  next.dungeon.mealBuffId = partyMembers(next.party).find((c) => c.activeMealBuff)?.activeMealBuff?.buffId ?? null;
  snapshotExpedition(next);
  ensureExpeditionLedger(next);
  next.dungeon.torchBearerId = chooseTorchBearer(next)?.id ?? partyLeader(next.party)?.id ?? null;
  next.expeditionLoss = null;
  next.screen = 'dungeon';
  next.combat = null;
  next.camp = null;
  next.pendingTransition = null;
  next.tavernGuestId = null;
  pushLog(next, 'The party steps into the dim Sunken Ossuary. A torch or a light spell will open the corridor.');
  return { state: next, events: [event('enter_dungeon')] };
}

function equippedSlotOf(character: Character, instanceId: string): 'mainHand' | 'offHand' | 'armor' | null {
  if (character.equipment.mainHand === instanceId) return 'mainHand';
  if (character.equipment.offHand === instanceId) return 'offHand';
  if (character.equipment.armor === instanceId) return 'armor';
  return null;
}

function cursedWorn(character: Character, instanceId: string): boolean {
  const slot = equippedSlotOf(character, instanceId);
  if (!slot) return false;
  const worn = character.inventory.find((i) => i.instanceId === instanceId);
  return !!(worn?.isIdentified && resolveItem(worn).cursed);
}

export function giveItem(state: GameState, fromId: string, toId: string, instanceId: string): ActionResult {
  const next = cloneState(state);
  if (next.screen !== 'town' && next.screen !== 'dungeon') return { state: next, events: [] };
  const from = findMember(next.party, fromId);
  const to = findMember(next.party, toId);
  if (!from || !to || from.id === to.id || to.dead) {
    pushLog(next, 'That handoff cannot be made.');
    return { state: next, events: [] };
  }
  const item = from.inventory.find((i) => i.instanceId === instanceId);
  if (!item) return { state: next, events: [] };
  if (cursedWorn(from, instanceId)) {
    pushLog(next, `${from.name} cannot pass on a cursed piece. The Stillwater Sanctum can break it.`);
    return { state: next, events: [] };
  }
  if (to.controller === 'ai' && item.isIdentified && resolveItem(item).rarity === 'relic') {
    pushLog(next, 'Relics stay with the hero.');
    return { state: next, events: [] };
  }
  const slot = equippedSlotOf(from, instanceId);
  if (slot) delete from.equipment[slot];
  from.inventory = from.inventory.filter((i) => i.instanceId !== instanceId);
  to.inventory = [...to.inventory, item];
  next.party = replaceMember(replaceMember(next.party, from), to);
  pushLog(next, `${from.name} gives ${itemLabel(item)} to ${to.name}.`);
  return { state: next, events: [event('give_item', item.templateId)] };
}

export function dropItem(state: GameState, characterId: string, instanceId: string): ActionResult {
  const next = cloneState(state);
  if (next.screen !== 'town' && next.screen !== 'dungeon') return { state: next, events: [] };
  const character = findMember(next.party, characterId);
  if (!character) return { state: next, events: [] };
  const item = character.inventory.find((i) => i.instanceId === instanceId);
  if (!item) return { state: next, events: [] };
  if (cursedWorn(character, instanceId)) {
    pushLog(next, `${character.name} cannot drop a cursed piece. The Stillwater Sanctum can break it.`);
    return { state: next, events: [] };
  }
  const slot = equippedSlotOf(character, instanceId);
  if (slot) delete character.equipment[slot];
  character.inventory = character.inventory.filter((i) => i.instanceId !== instanceId);
  next.stash = [...next.stash, item];
  next.party = replaceMember(next.party, character);
  pushLog(next, `${character.name} sets ${itemLabel(item)} aside in the company stash.`);
  return { state: next, events: [event('drop_item', item.templateId)] };
}

export function setQuickSlot(
  state: GameState,
  characterId: string,
  mode: 'combat' | 'explore',
  index: 0 | 1 | 2,
  spellId: string | null,
): ActionResult {
  const next = cloneState(state);
  if (next.screen === 'combat') {
    pushLog(next, 'Quick slots can be changed outside combat.');
    return { state: next, events: [] };
  }
  const character = findMember(next.party, characterId);
  if (!character) return { state: next, events: [] };
  if (spellId) {
    const spell = spellDef(spellId);
    if (!character.knownSpellIds.includes(spellId)) {
      pushLog(next, `${character.name} does not know that spell.`);
      return { state: next, events: [] };
    }
    if (mode === 'combat' && !spell.allowInCombat) {
      pushLog(next, `${spell.name} is not a combat spell.`);
      return { state: next, events: [] };
    }
    if (mode === 'explore' && !spell.allowInExploration) {
      pushLog(next, `${spell.name} is not an exploration spell.`);
      return { state: next, events: [] };
    }
  }
  const slots = mode === 'combat' ? [...character.combatQuickSlots] : [...character.exploreQuickSlots];
  slots[index] = spellId;
  if (mode === 'combat') character.combatQuickSlots = slots as Character['combatQuickSlots'];
  else character.exploreQuickSlots = slots as Character['exploreQuickSlots'];
  next.party = replaceMember(next.party, character);
  return { state: next, events: [event('quick_slot', spellId ?? 'clear')] };
}

export function returnToTown(state: GameState, now: number): ActionResult {
  const next = cloneState(state);
  if (heroFallen(next.party) || partyWiped(next.party) || next.lastCombatResult?.kind === 'defeat') {
    carryHeroHome(next);
    next.lastSaveAt = now;
    return { state: next, events: [event('return_town')] };
  }
  const heroRecord = next.heroes.find((entry) => entry.id === next.activeHeroId);
  if (heroRecord) {
    for (const merc of heroRecord.mercenaries) {
      const live = next.party.find((slot) => slot?.id === merc.character.id);
      if (live && isFallen(live)) {
        merc.needsRecovery = true;
        merc.character = { ...live, dead: true, hp: 0 };
      }
    }
    heroRecord.fieldIds = heroRecord.fieldIds.filter((id) => !heroRecord.mercenaries.find((merc) => merc.character.id === id)?.needsRecovery);
  }
  next.party = clearWeakened(next.party);
  next.screen = 'town';
  next.townBuilding = 'square';
  next.dungeon = null;
  next.combat = null;
  next.camp = null;
  next.tavernGuestId = null;
  next.lastSaveAt = now;
  next.party = mapParty(next.party, (c) => ({ ...c, activeMealBuff: null }));
  pushLog(next, 'Hearthwatch receives the survivors.');
  return { state: next, events: [event('return_town')] };
}
