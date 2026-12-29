import { createCharacter } from './character';
import {
  breakCamp,
  campTick,
  cancelTransition,
  castExplore,
  confirmTransition,
  disarmTrap,
  moveParty,
  reopenTransition,
  searchArea,
  startCamp,
  turnParty,
  useExploreItem,
} from './explore';
import {
  acknowledgeCombat,
  combatAdvance,
  combatAdvanceEnemy,
  combatAttack,
  combatCast,
  combatDefend,
  combatFlee,
  combatItem,
  combatConfirmTurn,
  combatResolveRound,
  combatSetCommand,
  setCombatCommandMode,
} from './combat';
import { firstEmptySlot, mapParty, occupiedCount, partyMembers, setSlot, swapSlots } from './party';
import { cloneState, event, pushLog } from './stateUtil';
import {
  enterBuilding,
  enterDungeon,
  equipItem,
  innRest,
  returnToTown,
  storeBuy,
  dropItem,
  giveItem,
  setQuickSlot,
  storeSell,
  tavernEnter,
  tavernLeave,
  tavernMeal,
  templeCure,
  templeHeal,
  templeRevive,
  trainLevelUp,
  unequipItem,
} from './town';
import {
  assignLoot,
  disarmChest,
  equipLoot,
  finishLoot,
  identifyItem,
  inspectChest,
  leaveChest,
  openChest,
  revealNextLoot,
  templeUncurse,
} from './loot';
import { createNewGame } from './newGame';
import type { ActionResult, Character, GameAction, GameState } from './types';

export function applyAction(state: GameState, action: GameAction): ActionResult {
  switch (action.type) {
    case 'NEW_GAME':
      return { state: createNewGame(action.seed, action.now), events: [event('new_game')] };
    case 'LOAD_STATE':
      return { state: cloneState(action.state), events: [event('load')] };
    case 'ADD_CHARACTER': {
      const next = cloneState(state);
      const slot = action.slotIndex ?? firstEmptySlot(next.party);
      if (slot < 0 || slot > 5 || next.party[slot]) {
        pushLog(next, 'That marching slot is already filled.');
        return { state: next, events: [] };
      }
      next.party = setSlot(next.party, slot, action.character);
      next.selectedCharacterId = action.character.id;
      return { state: next, events: [event('add_character', action.character.name)] };
    }
    case 'REMOVE_CHARACTER': {
      const next = cloneState(state);
      const slot = next.party.findIndex((c) => c?.id === action.characterId);
      if (slot >= 0) next.party = setSlot(next.party, slot, null);
      return { state: next, events: [event('remove_character')] };
    }
    case 'REORDER_PARTY': {
      const next = cloneState(state);
      if (action.fromIndex < 0 || action.toIndex < 0 || action.fromIndex > 5 || action.toIndex > 5) {
        return { state: next, events: [] };
      }
      next.party = swapSlots(next.party, action.fromIndex, action.toIndex);
      return { state: next, events: [event('reorder')] };
    }
    case 'FINISH_CREATION': {
      const next = cloneState(state);
      if (occupiedCount(next.party) === 0) {
        pushLog(next, 'Raise at least one adventurer.');
        return { state: next, events: [] };
      }
      next.screen = 'town';
      next.townBuilding = 'square';
      const leader = partyMembers(next.party)[0];
      next.selectedCharacterId = leader.id;
      leader.inventory.push(
        { instanceId: `${leader.id}_kit`, templateId: 'camp_kit', isIdentified: true, quantity: 2 },
        { instanceId: `${leader.id}_pot`, templateId: 'con_potion', isIdentified: true, quantity: 2 },
      );
      next.party = mapParty(next.party, (c) => (c.id === leader.id ? leader : c));
      pushLog(next, 'The company takes rooms in Hearthwatch.', action.now);
      return { state: next, events: [event('enter_town')] };
    }
    case 'TAVERN_ENTER':
      return tavernEnter(state, action.characterId);
    case 'TAVERN_LEAVE':
      return tavernLeave(state);
    case 'ENTER_BUILDING':
      return enterBuilding(state, action.building);
    case 'INN_REST':
      return innRest(state, action.now);
    case 'INN_SAVE': {
      const next = cloneState(state);
      next.lastSaveAt = action.now;
      pushLog(next, 'The ledger is sealed. The company is recorded.');
      return { state: next, events: [event('save')] };
    }
    case 'TEMPLE_HEAL':
      return templeHeal(state);
    case 'TEMPLE_REVIVE':
      return templeRevive(state, action.characterId);
    case 'TEMPLE_CURE':
      return templeCure(state);
    case 'STORE_BUY':
      return storeBuy(state, action.templateId, action.characterId);
    case 'STORE_SELL':
      return storeSell(state, action.instanceId, action.characterId);
    case 'EQUIP':
      return equipItem(state, action.characterId, action.instanceId);
    case 'UNEQUIP':
      return unequipItem(state, action.characterId, action.slot);
    case 'TRAIN_LEVEL_UP':
      return trainLevelUp(state, action.characterId);
    case 'TAVERN_MEAL':
      return tavernMeal(state, action.mealId);
    case 'ENTER_DUNGEON':
      return enterDungeon(state);
    case 'MOVE':
      return moveParty(state, action.dir, action.now);
    case 'CONFIRM_TRANSITION':
      return confirmTransition(state, action.now);
    case 'CANCEL_TRANSITION':
      return cancelTransition(state);
    case 'REOPEN_TRANSITION':
      return reopenTransition(state);
    case 'TURN':
      return turnParty(state, action.dir);
    case 'SEARCH':
      return searchArea(state);
    case 'DISARM':
      return disarmTrap(state);
    case 'OPEN_CHEST':
      return openChest(state);
    case 'INSPECT_CHEST':
      return inspectChest(state);
    case 'DISARM_CHEST':
      return disarmChest(state);
    case 'LEAVE_CHEST':
      return leaveChest(state);
    case 'LOOT_REVEAL_NEXT':
      return revealNextLoot(state);
    case 'LOOT_ASSIGN':
      return assignLoot(state, action.instanceId, action.characterId);
    case 'LOOT_EQUIP':
      return equipLoot(state, action.instanceId);
    case 'LOOT_FINISH':
      return finishLoot(state);
    case 'IDENTIFY_ITEM':
      return identifyItem(state, action.characterId, action.instanceId, action.method, action.casterId);
    case 'TEMPLE_UNCURSE':
      return templeUncurse(state, action.characterId, action.instanceId);
    case 'CAST_EXPLORE':
      return castExplore(state, action.casterId, action.spellId, action.targetId, action.slotA, action.slotB);
    case 'USE_ITEM':
      return useExploreItem(state, action.characterId, action.instanceId, action.targetId);
    case 'START_CAMP':
      return startCamp(state);
    case 'CAMP_TICK':
      return campTick(state);
    case 'BREAK_CAMP':
      return breakCamp(state);
    case 'COMBAT_ATTACK':
      return combatAttack(state, action.targetId);
    case 'COMBAT_CAST':
      return combatCast(state, action.spellId, action.targetId, action.slotA, action.slotB);
    case 'COMBAT_ITEM':
      return combatItem(state, action.instanceId, action.targetId);
    case 'COMBAT_DEFEND':
      return combatDefend(state);
    case 'COMBAT_FLEE':
      return combatFlee(state);
    case 'COMBAT_ADVANCE_ENEMY':
      return combatAdvanceEnemy(state);
    case 'COMBAT_ADVANCE':
      return combatAdvance(state);
    case 'COMBAT_SET_COMMAND':
      return combatSetCommand(state, action.characterId, action.command);
    case 'COMBAT_RESOLVE_ROUND':
      return combatResolveRound(state);
    case 'COMBAT_CONFIRM_TURN':
      return combatConfirmTurn(state);
    case 'SET_COMBAT_COMMAND_MODE':
      return setCombatCommandMode(state, action.mode);
    case 'SET_QUICK_SLOT':
      return setQuickSlot(state, action.characterId, action.mode, action.index, action.spellId);
    case 'GIVE_ITEM':
      return giveItem(state, action.fromId, action.toId, action.instanceId);
    case 'DROP_ITEM':
      return dropItem(state, action.characterId, action.instanceId);
    case 'ACK_COMBAT':
      return acknowledgeCombat(state);
    case 'RETURN_TO_TOWN':
      return returnToTown(state, action.now);
    case 'SELECT_CHARACTER': {
      const next = cloneState(state);
      next.selectedCharacterId = action.characterId;
      return { state: next, events: [] };
    }
    case 'DISMISS_END': {
      const next = cloneState(state);
      next.screen = 'town';
      next.townBuilding = 'square';
      next.dungeon = null;
      next.combat = null;
      return { state: next, events: [event('dismiss_end')] };
    }
    default:
      return { state, events: [] };
  }
}

export function rollAttributes(seed: number, cursor: number): { attributes: Character['attributes']; cursor: number } {
  let c = cursor;
  const roll = () => {
    const a = 1 + ((seed + c * 17) % 6);
    c += 1;
    const b = 1 + ((seed + c * 31) % 6);
    c += 1;
    const d = 1 + ((seed + c * 13) % 6);
    c += 1;
    return a + b + d;
  };
  return {
    attributes: { str: roll(), dex: roll(), con: roll(), int: roll(), faith: roll(), luk: roll() },
    cursor: c,
  };
}

export { createCharacter };
