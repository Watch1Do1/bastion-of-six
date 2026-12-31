import { describe, expect, it } from 'vitest';
import { applyAction } from '../rules/reducer';
import { createNewGame } from '../rules/newGame';
import { createCharacter } from '../rules/character';
import { beginCombat } from '../rules/combat';
import { arrowCount, QUIVER_SIZE } from '../rules/ammo';
import { itemCardModel, itemCardText } from '../rules/itemCard';
import { mercUpgradeHint, mercWouldUpgrade } from '../rules/mercGear';
import { deserializeState, serializeState } from '../rules/save';
import { findMember, partyMembers } from '../rules/party';
import { STORE_STOCK } from '../data/items';
import type { Character, GameState, ItemInstance } from '../rules/types';

function hero(baseClass: Character['baseClass'], name = 'Aldric'): Character {
  return createCharacter({
    id: 'chr_hero',
    name,
    race: 'human',
    baseClass,
    attributes: { str: 16, dex: 16, con: 14, int: 12, faith: 12, luk: 12 },
    instanceIds: ['a', 'b', 'c', 'd', 'e'],
  });
}

function town(baseClass: Character['baseClass'] = 'rogue', seed = 41): GameState {
  let state = createNewGame(seed, 1);
  state = applyAction(state, { type: 'ADD_CHARACTER', character: hero(baseClass) }).state;
  state = applyAction(state, { type: 'FINISH_CREATION', now: 2 }).state;
  return state;
}

function delve(baseClass: Character['baseClass'] = 'rogue', seed = 41): GameState {
  let state = town(baseClass, seed);
  state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
  return state;
}

function leader(state: GameState): Character {
  return partyMembers(state.party).find((member) => member.controller === 'player')!;
}

function equipBow(state: GameState): GameState {
  const rogue = leader(state);
  const bow = rogue.inventory.find((item) => item.templateId === 'wpn_shortbow')!;
  rogue.equipment.mainHand = bow.instanceId;
  delete rogue.equipment.offHand;
  return state;
}

function setArrows(state: GameState, count: number): void {
  const rogue = leader(state);
  const quiver = rogue.inventory.find((item) => item.templateId === 'con_arrows');
  if (!quiver) {
    if (count > 0) rogue.inventory.push({ instanceId: 'quiver', templateId: 'con_arrows', isIdentified: true, quantity: count });
    return;
  }
  if (count < 1) rogue.inventory = rogue.inventory.filter((item) => item.templateId !== 'con_arrows');
  else quiver.quantity = count;
}

function playUntilHero(state: GameState): GameState {
  let guard = 0;
  while (state.combat && !state.combat.result && !state.combat.waitingActorId && guard < 24) {
    state = applyAction(state, { type: 'COMBAT_ADVANCE' }).state;
    guard += 1;
  }
  return state;
}

function gift(templateId: string, instanceId: string): ItemInstance {
  return { instanceId, templateId, isIdentified: true, quantity: 1 };
}

describe('v13.2 bow ammo', () => {
  it('sells a stackable quiver and starts bow users with one', () => {
    expect(STORE_STOCK).toContain('con_arrows');
    let state = town('rogue');
    const rogue = leader(state);
    expect(arrowCount(rogue)).toBe(QUIVER_SIZE);
    const fighter = town('fighter', 42);
    expect(arrowCount(leader(fighter))).toBe(0);
    const scout = partyMembers(fighter.party).find((member) => member.mercRole === 'scout');
    expect(scout && arrowCount(scout)).toBe(QUIVER_SIZE);
    const gold = state.gold;
    state = applyAction(state, { type: 'STORE_BUY', templateId: 'con_arrows', characterId: rogue.id }).state;
    expect(arrowCount(leader(state))).toBe(QUIVER_SIZE * 2);
    expect(state.gold).toBe(gold - 20);
    expect(leader(state).inventory.filter((item) => item.templateId === 'con_arrows')).toHaveLength(1);
  });

  it('spends one arrow per bow shot and leaves the sling unlimited', () => {
    let state = equipBow(delve('rogue', 43));
    state = beginCombat(state, ['rat'], 'wander', 'shot').state;
    state = playUntilHero(state);
    const before = arrowCount(leader(state));
    const target = state.combat!.enemies[0]!.id;
    state = applyAction(state, { type: 'COMBAT_ATTACK', targetId: target }).state;
    expect(arrowCount(leader(state))).toBe(before - 1);

    let slingState = delve('fighter', 44);
    const fighter = leader(slingState);
    const sling = fighter.inventory.find((item) => item.templateId === 'wpn_sling')!;
    fighter.equipment.mainHand = sling.instanceId;
    const card = itemCardText(itemCardModel(sling, fighter, fighter));
    expect(card).toContain('Stones: unlimited');
    slingState = beginCombat(slingState, ['rat'], 'wander', 'stone').state;
    slingState = playUntilHero(slingState);
    const foe = slingState.combat!.enemies[0]!.id;
    slingState = applyAction(slingState, { type: 'COMBAT_ATTACK', targetId: foe }).state;
    expect(arrowCount(leader(slingState))).toBe(0);
    expect(slingState.log.some((entry) => entry.text.includes('No arrows'))).toBe(false);
  });

  it('blocks a bow shot with no arrows and falls back on the timer', () => {
    let state = equipBow(delve('rogue', 45));
    setArrows(state, 0);
    state = beginCombat(state, ['rat'], 'wander', 'empty').state;
    state = playUntilHero(state);
    const waiting = state.combat!.waitingActorId;
    const target = state.combat!.enemies[0]!.id;
    const blocked = applyAction(state, { type: 'COMBAT_ATTACK', targetId: target }).state;
    expect(blocked.combat?.waitingActorId).toBe(waiting);
    expect(blocked.combat?.banner).toBe('No arrows');

    const front = applyAction(state, { type: 'COMBAT_TIMEOUT' }).state;
    expect(front.combat?.log.some((line) => line.includes('bashes with the bow'))).toBe(true);

    let back = equipBow(delve('rogue', 46));
    setArrows(back, 0);
    const slot = back.party.findIndex((member) => member?.id === leader(back).id);
    if (slot !== 5) back = applyAction(back, { type: 'REORDER_PARTY', fromIndex: slot, toIndex: 5 }).state;
    back = beginCombat(back, ['rat'], 'wander', 'back').state;
    back.combat!.space = 'hallway';
    back = playUntilHero(back);
    back = applyAction(back, { type: 'COMBAT_TIMEOUT' }).state;
    expect(back.party.find((member) => member?.id === 'chr_hero')?.statuses.some((status) => status.id === 'defend')).toBe(true);
  });

  it('recovers about half the arrows after a win and none after fleeing', () => {
    let state = equipBow(delve('rogue', 47));
    state = beginCombat(state, ['rat'], 'wander', 'recover').state;
    state.combat!.enemies[0]!.hp = 1;
    state.combat!.enemies[0]!.defense = 0;
    state = playUntilHero(state);
    const target = state.combat!.enemies[0]!.id;
    let shots = 0;
    while (state.combat && !state.combat.result && shots < 8) {
      state = playUntilHero(state);
      if (!state.combat || state.combat.result) break;
      state = applyAction(state, { type: 'COMBAT_ATTACK', targetId: state.combat.enemies.find((enemy) => enemy.hp > 0)?.id ?? target }).state;
      shots += 1;
    }
    expect(state.combat?.result?.kind).toBe('victory');
    const spent = state.combat?.arrowsSpent?.chr_hero ?? 0;
    expect(spent).toBeGreaterThan(0);
    const line = state.combat?.log.find((entry) => entry.includes('recovers'));
    const recovered = line ? Number(line.match(/recovers (\d+)/)?.[1] ?? 0) : 0;
    expect(recovered).toBeGreaterThanOrEqual(Math.max(0, Math.floor(spent / 2) - 1));
    expect(recovered).toBeLessThanOrEqual(Math.min(spent, Math.floor(spent / 2) + 1));
    expect(arrowCount(leader(state))).toBe(QUIVER_SIZE - spent + recovered);

    let fled = equipBow(delve('rogue', 48));
    fled = beginCombat(fled, ['rat'], 'wander', 'flee').state;
    fled.combat!.enemies[0]!.hp = 40;
    fled = playUntilHero(fled);
    if (fled.combat?.waitingActorId) {
      fled = applyAction(fled, { type: 'COMBAT_ATTACK', targetId: fled.combat.enemies[0]!.id }).state;
    }
    const afterShot = arrowCount(leader(fled));
    let guard = 0;
    while (fled.combat && !fled.combat.result && fled.screen === 'combat' && guard < 12) {
      fled = playUntilHero(fled);
      if (fled.combat?.waitingActorId) fled = applyAction(fled, { type: 'COMBAT_FLEE' }).state;
      else fled = applyAction(fled, { type: 'COMBAT_ADVANCE' }).state;
      guard += 1;
    }
    if (fled.screen === 'dungeon' && !fled.combat) {
      expect(arrowCount(leader(fled))).toBe(afterShot);
      expect(fled.log.some((entry) => entry.text.includes('recovers'))).toBe(false);
    }
  });

  it('switches a dry mercenary archer to a backup blade and does not treat an empty bow as an upgrade', () => {
    let state = town('fighter', 49);
    state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
    const scout = partyMembers(state.party).find((member) => member.mercRole === 'scout')!;
    const bow = scout.inventory.find((item) => item.templateId === 'wpn_shortbow')!;
    scout.equipment.mainHand = bow.instanceId;
    scout.inventory = scout.inventory.filter((item) => item.templateId !== 'con_arrows');
    expect(mercWouldUpgrade(state, scout, gift('wpn_shortbow', 'bow_empty'))).toBe(false);
    scout.inventory.push({ instanceId: 'spare', templateId: 'con_arrows', isIdentified: true, quantity: 4 });
    expect(mercUpgradeHint(state, gift('con_arrows', 'hint'))).toMatch(/could use this/);
    scout.inventory = scout.inventory.filter((item) => item.instanceId !== 'spare');

    state = beginCombat(state, ['rat'], 'wander', 'dry_merc').state;
    state.combat!.enemies[0]!.hp = 80;
    let guard = 0;
    while (state.combat && !state.combat.result && guard < 20) {
      const actor = state.combat.queue[state.combat.turnIndex];
      if (actor?.side === 'party' && actor.id === scout.id) {
        state = applyAction(state, { type: 'COMBAT_ADVANCE' }).state;
        const after = findMember(state.party, scout.id)!;
        expect(after.equipment.mainHand).not.toBe(bow.instanceId);
        expect(state.combat?.log.some((line) => line.includes(after.name) && line.includes('readies'))).toBe(true);
        break;
      }
      if (state.combat.waitingActorId) state = applyAction(state, { type: 'COMBAT_DEFEND' }).state;
      else state = applyAction(state, { type: 'COMBAT_ADVANCE' }).state;
      guard += 1;
    }
  });

  it('posts low and empty arrow lines, and grants a quiver to an old bow save once', () => {
    let state = town('fighter', 50);
    state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
    const scout = partyMembers(state.party).find((member) => member.mercRole === 'scout')!;
    const bow = scout.inventory.find((item) => item.templateId === 'wpn_shortbow')!;
    scout.equipment.mainHand = bow.instanceId;
    const quiver = scout.inventory.find((item) => item.templateId === 'con_arrows')!;
    quiver.quantity = 6;
    state = beginCombat(state, ['rat'], 'wander', 'low').state;
    state.combat!.enemies[0]!.hp = 90;
    let guard = 0;
    while (state.combat && !state.combat.result && guard < 30) {
      const actor = state.combat.queue[state.combat.turnIndex];
      if (actor?.side === 'party' && actor.id === scout.id) state = applyAction(state, { type: 'COMBAT_ADVANCE' }).state;
      else if (state.combat.waitingActorId) state = applyAction(state, { type: 'COMBAT_DEFEND' }).state;
      else state = applyAction(state, { type: 'COMBAT_ADVANCE' }).state;
      guard += 1;
      if (state.partyChat.some((message) => message.text === "I'm out of arrows.")) break;
    }
    expect(state.partyChat.some((message) => message.fromId === scout.id && message.text === 'Down to 5 arrows.')).toBe(true);
    expect(state.partyChat.some((message) => message.fromId === scout.id && message.text === "I'm out of arrows.")).toBe(true);

    const raw = JSON.parse(serializeState(town('rogue', 51))) as GameState;
    delete raw.ammoKitGranted;
    const savedRogue = raw.heroes[0]!.character;
    savedRogue.inventory = savedRogue.inventory.filter((item) => item.templateId !== 'con_arrows');
    const partyRogue = raw.party.find((member) => member?.id === savedRogue.id);
    if (partyRogue) partyRogue.inventory = partyRogue.inventory.filter((item) => item.templateId !== 'con_arrows');
    const loaded = deserializeState(JSON.stringify(raw));
    expect(arrowCount(loaded.heroes[0]!.character)).toBe(QUIVER_SIZE);
    const again = deserializeState(serializeState(loaded));
    expect(arrowCount(again.heroes[0]!.character)).toBe(QUIVER_SIZE);
  });

  it('shows the arrow count on a bow card', () => {
    const state = town('rogue', 52);
    const rogue = leader(state);
    const bow = rogue.inventory.find((item) => item.templateId === 'wpn_shortbow')!;
    expect(itemCardText(itemCardModel(bow, rogue, rogue))).toContain(`Arrows ${QUIVER_SIZE}`);
  });
});
