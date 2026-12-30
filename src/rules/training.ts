import { abilitiesFor } from '../data/abilities';
import { atLevelCap, classDef, disciplineDef, xpToReach } from '../data/progression';
import { defaultQuickSlots, knownSpellsFor, menderExploreSlots, menderSpells, refreshDerived } from './character';
import { findMember, replaceMember } from './party';
import { levelHpGain } from './resources';
import { cloneState, event, pushLog, rngOf, writeRng } from './stateUtil';
import { rollDie } from './rng';
import { postChat } from './partyChat';
import type { ActionResult, Character, GameState } from './types';

export function readyToTrain(character: Character): boolean {
  if (character.fieldTrained) return false;
  if (atLevelCap(character.level)) return false;
  return character.xp >= xpToReach(character.level + 1);
}

export function hallFinishFee(character: Character): number {
  return Math.max(8, character.level * 6);
}

function newlyUnlocked(before: Character, afterLevel: number): { spells: string[]; arts: string[] } {
  const probe = { ...before, level: afterLevel };
  const spells = knownSpellsFor(probe).filter((id) => !before.knownSpellIds.includes(id) && !(before.lockedSpellIds ?? []).includes(id));
  const arts = abilitiesFor(before.baseClass, afterLevel)
    .filter((ability) => before.level < ability.unlockLevel)
    .map((ability) => ability.id);
  return { spells, arts };
}

function applyLevel(state: GameState, character: Character, hpFraction: number, lockNew: boolean): Character {
  let rng = rngOf(state);
  const bumped = { ...character, level: character.level + 1, attributes: { ...character.attributes } };
  const hpInfo =
    bumped.race === 'elf' && bumped.disciplines[0] ? disciplineDef(bumped.disciplines[0]) : classDef(bumped.baseClass ?? 'fighter');
  const die = rollDie(rng, hpInfo.hpDie);
  rng = die.rng;
  const rolled = levelHpGain(die.value, hpInfo.hpDie, bumped.attributes.con);
  const gained = Math.max(1, Math.round(rolled.gain * hpFraction));
  const owed = Math.max(0, rolled.gain - gained);
  const conText = `${rolled.conMod >= 0 ? '+' : ''}${rolled.conMod} CON`;
  const floorText = rolled.floored !== rolled.roll ? `, counted as ${rolled.floored}` : '';
  bumped.levelHpGains = [...(character.levelHpGains ?? []), gained];
  bumped.lastHpRoll = `Rolled ${rolled.roll} on d${hpInfo.hpDie}${floorText}, ${conText} = +${rolled.gain} HP${
    hpFraction < 1 ? `, field training keeps +${gained}` : ''
  }`;
  writeRng(state, rng);
  const unlocked = newlyUnlocked(character, bumped.level);
  if (lockNew) {
    bumped.fieldTrained = true;
    bumped.fieldHpOwed = owed;
    bumped.lockedSpellIds = [...(character.lockedSpellIds ?? []), ...unlocked.spells];
    bumped.lockedArtIds = [...(character.lockedArtIds ?? []), ...unlocked.arts];
  }
  const grown = refreshDerived(bumped);
  grown.hp = grown.maxHp;
  grown.mp = grown.maxMp;
  grown.lastHpRoll = bumped.lastHpRoll;
  grown.fieldTrained = bumped.fieldTrained;
  grown.fieldHpOwed = bumped.fieldHpOwed;
  grown.lockedSpellIds = bumped.lockedSpellIds;
  grown.lockedArtIds = bumped.lockedArtIds;
  if (character.mercRole) {
    grown.controller = 'ai';
    grown.mercRole = character.mercRole;
    grown.stance = character.stance ?? 'balanced';
    if (character.mercRole === 'mender') {
      grown.knownSpellIds = menderSpells(grown.level).filter((id) => !(grown.lockedSpellIds ?? []).includes(id));
      grown.combatQuickSlots = ['clr_minor_heal', 'clr_cure_poison', null];
      grown.exploreQuickSlots = menderExploreSlots(grown.level);
    }
  }
  const usable = grown.knownSpellIds.filter((id) => !(grown.lockedSpellIds ?? []).includes(id));
  const defaults = defaultQuickSlots(usable);
  grown.combatQuickSlots = grown.combatQuickSlots.map((id, i) => id ?? defaults.combatQuickSlots[i]) as Character['combatQuickSlots'];
  grown.exploreQuickSlots = grown.exploreQuickSlots.map((id, i) => id ?? defaults.exploreQuickSlots[i]) as Character['exploreQuickSlots'];
  return grown;
}

export function fieldTrain(state: GameState, characterId: string): ActionResult {
  const next = cloneState(state);
  if (next.screen !== 'camp') {
    pushLog(next, 'Field training happens at camp.');
    return { state: next, events: [] };
  }
  const character = findMember(next.party, characterId);
  if (!character) return { state: next, events: [] };
  if (character.fieldTrained) {
    pushLog(next, `${character.name} already field-trained. Finish the lesson at the Sixfold Hall.`);
    return { state: next, events: [] };
  }
  if (!readyToTrain(character)) {
    pushLog(next, `${character.name} is not ready to train.`);
    return { state: next, events: [] };
  }
  const grown = applyLevel(next, character, 0.75, true);
  next.party = replaceMember(next.party, grown);
  const line = `${grown.name} field-trains to level ${grown.level}. ${grown.lastHpRoll}. New spells and arts stay locked until the Sixfold Hall finishes the training.`;
  pushLog(next, line);
  postChat(next, line, { kind: 'note' });
  return { state: next, events: [event('field_train', grown.name)] };
}

export function finishFieldTraining(state: GameState, character: Character): Character | null {
  if (!character.fieldTrained) return null;
  const fee = hallFinishFee(character);
  if (state.gold < fee) {
    pushLog(state, `Finishing ${character.name}'s field training costs ${fee} gold.`);
    return null;
  }
  state.gold -= fee;
  const owed = character.fieldHpOwed ?? 0;
  const gains = [...(character.levelHpGains ?? [])];
  if (gains.length) gains[gains.length - 1] = (gains[gains.length - 1] ?? 0) + owed;
  const cleared = refreshDerived({
    ...character,
    levelHpGains: gains,
    fieldTrained: false,
    fieldHpOwed: 0,
    lockedSpellIds: [],
    lockedArtIds: [],
  });
  cleared.hp = cleared.maxHp;
  cleared.mp = cleared.maxMp;
  cleared.fieldTrained = false;
  cleared.fieldHpOwed = 0;
  cleared.lockedSpellIds = [];
  cleared.lockedArtIds = [];
  pushLog(state, `${cleared.name} finishes field training at the Sixfold Hall for ${fee} gold. The temporary penalty is gone.`);
  return cleared;
}

export function grantFullLevel(state: GameState, character: Character): Character {
  return applyLevel(state, character, 1, false);
}
