import { createCharacter } from './character';
import { rollPointBuy } from '../data/attributes';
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
  answerLightOffer,
  answerCareOffer,
  answerReadOffer,
  answerDrinkOffer,
  answerTorchOffer,
  orderMercSpell,
} from './explore';
import {
  acknowledgeCombat,
  combatAdvance,
  combatAdvanceEnemy,
  combatAttack,
  combatCast,
  combatDefend,
  combatFlee,
  combatAbility,
  combatItem,
  combatTimeout,
  combatPassTorch,
  combatBackup,
  setTurnTimer,
  carryHeroHome,
} from './combat';
import { swapSlots } from './party';
import { movePartySlot, reorderBlockReason } from './partyOrder';
import { cloneState, event, pushLog } from './stateUtil';
import { isPortraitId, isSheetHand } from '../data/sheet';
import { setTorchBearer, settleFallen } from './fallen';
import { passTorchForEquip, releaseTorchHands } from './equip';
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
  templeBuyDraught,
  trainLevelUp,
  respecAttributes,
  unequipItem,
  scrapItem,
} from './town';
import { fieldTrain, settleMercenaryTraining } from './training';
import { sendChat } from './partyChat';
import { findMember, replaceMember } from './party';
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
  unlockChest,
  askIdentify,
  acceptIdentify,
  declineIdentify,
} from './loot';
import { createNewGame } from './newGame';
import { HERO_CAP, deployHero, heroFromCharacter, persistActiveHero } from './heroes';
import { partyLeader } from './leader';
import {
  claimFreeMercenary,
  claimStarters,
  dismissMercenary,
  hireMercenary,
  recoverMercenary,
  repairRecoveredMercenaries,
  setMercField,
  setMercStance,
  setMercGuardLeader,
} from './mercenaries';
import type { ActionResult, Character, GameAction, GameState } from './types';

export function applyAction(state: GameState, action: GameAction): ActionResult {
  const result = applyActionInner(state, action);
  const arrivedInTown = result.state.screen === 'town' && (state.screen !== 'town' || action.type === 'LOAD_STATE');
  settleMercenaryTraining(result.state, arrivedInTown);
  if (arrivedInTown || action.type === 'LOAD_STATE') repairRecoveredMercenaries(result.state);
  persistActiveHero(result.state);
  return result;
}

function applyActionInner(state: GameState, action: GameAction): ActionResult {
  switch (action.type) {
    case 'NEW_GAME':
      return { state: createNewGame(action.seed, action.now), events: [event('new_game')] };
    case 'LOAD_STATE':
      return { state: cloneState(action.state), events: [event('load')] };
    case 'ADD_CHARACTER': {
      const next = cloneState(state);
      if (next.heroes.length >= HERO_CAP) {
        pushLog(next, 'Six heroes is the limit for one account.');
        return { state: next, events: [] };
      }
      const hero = heroFromCharacter(action.character, next.heroes.length === 0 ? next.gold || 120 : 80);
      next.heroes = [...next.heroes, hero];
      if (!next.activeHeroId) deployHero(next, hero.id);
      pushLog(next, `${action.character.name} is ready.`);
      return { state: next, events: [event('add_character', action.character.name)] };
    }
    case 'OPEN_CHARACTER_SELECT': {
      const next = cloneState(state);
      if (next.screen !== 'town' && next.screen !== 'select' && next.screen !== 'title') {
        pushLog(next, 'Heroes can be switched only in town.');
        return { state: next, events: [] };
      }
      persistActiveHero(next);
      next.screen = 'select';
      next.dungeon = null;
      next.combat = null;
      return { state: next, events: [event('select')] };
    }
    case 'PLAY_HERO': {
      const next = cloneState(state);
      if (next.screen !== 'select' && next.screen !== 'town' && next.screen !== 'create') {
        pushLog(next, 'Heroes can be switched only in town.');
        return { state: next, events: [] };
      }
      if (!next.heroes.some((hero) => hero.id === action.heroId)) return { state: next, events: [] };
      deployHero(next, action.heroId);
      next.screen = 'town';
      next.townBuilding = 'square';
      pushLog(next, `${partyLeader(next.party)?.name ?? 'The hero'} takes the lantern.`);
      return { state: next, events: [event('play_hero', action.heroId)] };
    }
    case 'BEGIN_CREATE_HERO': {
      const next = cloneState(state);
      if (next.heroes.length >= HERO_CAP) {
        pushLog(next, 'Six heroes is the limit for one account.');
        return { state: next, events: [] };
      }
      next.screen = 'create';
      return { state: next, events: [event('create_hero')] };
    }
    case 'HIRE_MERCENARY':
      return hireMercenary(state, action.offerId);
    case 'CLAIM_STARTERS':
      return claimStarters(state);
    case 'CLAIM_FREE_MERCENARY':
      return claimFreeMercenary(state);
    case 'SET_MERC_FIELD':
      return setMercField(state, action.mercenaryId, action.fielded);
    case 'SET_MERC_STANCE':
      return setMercStance(state, action.mercenaryId, action.stance);
    case 'SET_MERC_GUARD_LEADER':
      return setMercGuardLeader(state, action.mercenaryId, action.enabled);
    case 'DISMISS_MERCENARY':
      return dismissMercenary(state, action.mercenaryId);
    case 'TEMPLE_RECOVER_MERC':
      return recoverMercenary(state, action.mercenaryId);
    case 'SET_PLAYBACK_SPEED': {
      const next = cloneState(state);
      next.playbackSpeed = action.speed;
      return { state: next, events: [event('playback', action.speed)] };
    }
    case 'SET_COMBAT_DETAILS': {
      const next = cloneState(state);
      next.showCombatDetails = action.show;
      return { state: next, events: [event('combat_details')] };
    }
    case 'REMOVE_CHARACTER': {
      const next = cloneState(state);
      if (partyLeader(next.party)?.id === action.characterId || next.activeHeroId === action.characterId) {
        pushLog(next, 'The hero stays with this roster.');
        return { state: next, events: [] };
      }
      return dismissMercenary(next, action.characterId);
    }
    case 'REORDER_PARTY':
    case 'MOVE_PARTY': {
      const next = cloneState(state);
      const locked = reorderBlockReason(next);
      if (locked) {
        pushLog(next, locked);
        return { state: next, events: [] };
      }
      if (action.fromIndex < 0 || action.toIndex < 0 || action.fromIndex > 5 || action.toIndex > 5 || action.fromIndex === action.toIndex) {
        pushLog(next, 'That marching step is not open.');
        return { state: next, events: [] };
      }
      next.party = action.type === 'MOVE_PARTY'
        ? movePartySlot(next.party, action.fromIndex, action.toIndex)
        : swapSlots(next.party, action.fromIndex, action.toIndex);
      settleFallen(next);
      return { state: next, events: [event('reorder')] };
    }
    case 'FINISH_CREATION': {
      const next = cloneState(state);
      const hero = next.heroes[next.heroes.length - 1];
      if (!hero) {
        pushLog(next, 'Raise a hero before entering Hearthwatch.');
        return { state: next, events: [] };
      }
      deployHero(next, hero.id);
      const leader = partyLeader(next.party);
      if (leader && !leader.inventory.some((item) => item.templateId === 'camp_kit')) {
        leader.inventory.push(
          { instanceId: `${leader.id}_kit`, templateId: 'camp_kit', isIdentified: true, quantity: 2 },
          { instanceId: `${leader.id}_pot`, templateId: 'con_potion', isIdentified: true, quantity: leader.baseClass === 'mage' ? 3 : 2 },
          { instanceId: `${leader.id}_torch`, templateId: 'con_torch', isIdentified: true, quantity: 2 },
        );
        next.party = next.party.map((slot) => (slot?.id === leader.id ? leader : slot)) as typeof next.party;
      }
      next.screen = 'town';
      next.townBuilding = 'square';
      next.selectedCharacterId = hero.id;
      persistActiveHero(next);
      if (!hero.startersClaimed) {
        const claimed = claimStarters(next);
        claimed.state.screen = 'town';
        pushLog(claimed.state, `${hero.character.name} takes rooms in Hearthwatch.`, action.now);
        return { state: claimed.state, events: [event('enter_town')] };
      }
      pushLog(next, `${hero.character.name} takes rooms in Hearthwatch.`, action.now);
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
    case 'TEMPLE_BUY_DRAUGHT':
      return templeBuyDraught(state, action.characterId);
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
    case 'DISMISS_TOWN_NOTICE': {
      const next = cloneState(state);
      next.townNotice = null;
      return { state: next, events: [] };
    }
    case 'RESPEC_ATTRIBUTES':
      return respecAttributes(state, action.characterId, action.attributes, action.humanBonus);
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
      return disarmTrap(state, action.characterId);
    case 'OPEN_CHEST':
      return openChest(state, action.characterId, !!action.confirmed);
    case 'CANCEL_CHEST_OPEN': {
      const next = cloneState(state);
      next.pendingChestOpen = null;
      return { state: next, events: [] };
    }
    case 'INSPECT_CHEST':
      return inspectChest(state);
    case 'DISARM_CHEST':
      return disarmChest(state, action.characterId);
    case 'UNLOCK_CHEST':
      return unlockChest(state, action.characterId);
    case 'LEAVE_CHEST':
      return leaveChest(state);
    case 'LOOT_REVEAL_NEXT':
      return revealNextLoot(state);
    case 'LOOT_ASSIGN':
      return assignLoot(state, action.instanceId, action.characterId);
    case 'LOOT_EQUIP':
      return equipLoot(state, action.instanceId);
    case 'EQUIP_PASS_TORCH': {
      const next = cloneState(state);
      const problem = passTorchForEquip(next, action.bearerId);
      if (problem) {
        pushLog(next, problem);
        return { state: next, events: [] };
      }
      return action.fromLoot ? equipLoot(next, action.instanceId) : equipItem(next, action.characterId, action.instanceId);
    }
    case 'EQUIP_CAST_LIGHT': {
      const cast = castExplore(state, action.casterId, 'mag_light');
      if (cast.state.dungeon?.lightKind !== 'mag_light') return cast;
      releaseTorchHands(cast.state);
      return action.fromLoot ? equipLoot(cast.state, action.instanceId) : equipItem(cast.state, action.characterId, action.instanceId);
    }
    case 'DISMISS_EQUIP_NOTICE': {
      const next = cloneState(state);
      next.equipNotice = null;
      return { state: next, events: [] };
    }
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
      return startCamp(state, action.watchId);
    case 'SET_TORCH_BEARER': {
      const next = cloneState(state);
      if (!next.dungeon || next.screen !== 'dungeon') return { state: next, events: [] };
      const problem = setTorchBearer(next, action.characterId);
      if (problem) pushLog(next, problem);
      return { state: next, events: [event('torch_bearer', action.characterId)] };
    }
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
    case 'COMBAT_ABILITY':
      return combatAbility(state, action.abilityId, action.targetId);
    case 'COMBAT_PASS_TORCH':
      return combatPassTorch(state, action.characterId);
    case 'COMBAT_BACKUP':
      return combatBackup(state, action.instanceId);
    case 'COMBAT_ADVANCE_ENEMY':
      return combatAdvanceEnemy(state);
    case 'COMBAT_ADVANCE':
      return combatAdvance(state);
    case 'COMBAT_TIMEOUT':
      return combatTimeout(state, action.spellId, action.targetId);
    case 'SET_TURN_TIMER':
      return setTurnTimer(state, action.seconds);
    case 'SET_QUICK_SLOT':
      return setQuickSlot(state, action.characterId, action.mode, action.index, action.spellId);
    case 'GIVE_ITEM':
      return giveItem(state, action.fromId, action.toId, action.instanceId);
    case 'DROP_ITEM':
      return dropItem(state, action.characterId, action.instanceId);
    case 'SCRAP_ITEM':
      return scrapItem(state, action.characterId, action.instanceId);
    case 'ASK_IDENTIFY':
      return askIdentify(state, action.characterId, action.instanceId);
    case 'ACCEPT_IDENTIFY':
      return acceptIdentify(state, action.casterId);
    case 'DECLINE_IDENTIFY':
      return declineIdentify(state);
    case 'SEND_CHAT': {
      const next = cloneState(state);
      sendChat(next, action.text, action.fromId);
      return { state: next, events: [event('chat')] };
    }
    case 'ANSWER_LIGHT_OFFER':
      return answerLightOffer(state, action.accept, action.offerId);
    case 'ANSWER_CARE_OFFER':
      return answerCareOffer(state, action.accept, action.offerId);
    case 'ANSWER_READ_OFFER':
      return answerReadOffer(state, action.accept, action.offerId);
    case 'ANSWER_DRINK_OFFER':
      return answerDrinkOffer(state, action.accept, action.offerId);
    case 'ANSWER_TORCH_OFFER':
      return answerTorchOffer(state, action.accept);
    case 'SET_REDUCE_MOTION': {
      const next = cloneState(state);
      next.reduceMotion = action.enabled;
      return { state: next, events: [event('reduce_motion')] };
    }
    case 'SET_AUTO_LIGHT': {
      const next = cloneState(state);
      const member = findMember(next.party, action.characterId);
      if (!member) return { state: next, events: [] };
      next.party = replaceMember(next.party, { ...member, autoCastLight: action.enabled });
      pushLog(next, `${member.name} will ${action.enabled ? 'cast Light on their own when the dark closes' : 'ask before casting Light'}.`);
      return { state: next, events: [event('auto_light')] };
    }
    case 'ORDER_MERC_SPELL':
      return orderMercSpell(state, action.casterId, action.spellId);
    case 'FIELD_TRAIN':
      return fieldTrain(state, action.characterId);
    case 'ACK_COMBAT':
      return acknowledgeCombat(state);
    case 'RETURN_TO_TOWN':
      return returnToTown(state, action.now);
    case 'SELECT_CHARACTER': {
      const next = cloneState(state);
      next.selectedCharacterId = action.characterId;
      return { state: next, events: [] };
    }
    case 'SET_SHEET_HAND': {
      const next = cloneState(state);
      if (!isSheetHand(action.handId)) return { state: next, events: [] };
      next.party = next.party.map((member) =>
        member && member.id === action.characterId ? { ...member, sheetHand: action.handId } : member,
      ) as typeof next.party;
      return { state: next, events: [] };
    }
    case 'SET_PORTRAIT': {
      const next = cloneState(state);
      if (!isPortraitId(action.portraitId)) return { state: next, events: [] };
      next.party = next.party.map((member) =>
        member && member.id === action.characterId ? { ...member, portraitId: action.portraitId } : member,
      ) as typeof next.party;
      return { state: next, events: [] };
    }
    case 'DISMISS_END': {
      const next = cloneState(state);
      if ((next.screen === 'defeat' || next.lastCombatResult?.kind === 'defeat') && next.dungeon) {
        carryHeroHome(next);
      }
      next.screen = 'town';
      next.townBuilding = 'square';
      next.combat = null;
      return { state: next, events: [event('dismiss_end')] };
    }
    default:
      return { state, events: [] };
  }
}

export function rollAttributes(seed: number, cursor: number): { attributes: Character['attributes']; cursor: number } {
  const rolled = rollPointBuy(seed, cursor);
  return { attributes: rolled.attributes, cursor: rolled.cursor };
}

export { createCharacter };
