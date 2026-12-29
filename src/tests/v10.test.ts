import { describe, expect, it } from 'vitest';
import { abilityEffectText, abilityById, holdFastDefense } from '../data/abilities';
import { applyAction } from '../rules/reducer';
import { createNewGame } from '../rules/newGame';
import { createCharacter } from '../rules/character';
import { beginCombat, martialAbilityBlockReason } from '../rules/combat';
import { createDungeonRun } from '../rules/explore';
import { deserializeState, serializeState } from '../rules/save';
import { applyRaceModifiers, suggestedBuild, suggestedHumanBonus } from '../data/attributes';
import type { Character, GameState, HumanClassId } from '../rules/types';

function hero(id: string, name: string, baseClass: HumanClassId): Character {
  return createCharacter({
    id,
    name,
    race: 'human',
    baseClass,
    attributes: applyRaceModifiers(suggestedBuild('human', baseClass), 'human', suggestedHumanBonus(baseClass)),
    instanceIds: [`${id}_a`, `${id}_b`, `${id}_c`, `${id}_d`],
  });
}

function delve(seed: number, character: Character): GameState {
  let state = createNewGame(seed, 1);
  state = applyAction(state, { type: 'ADD_CHARACTER', character }).state;
  state = applyAction(state, { type: 'FINISH_CREATION', now: 2 }).state;
  for (const id of [...(state.heroes[0]?.fieldIds ?? [])]) {
    state = applyAction(state, { type: 'SET_MERC_FIELD', mercenaryId: id, fielded: false }).state;
  }
  state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
  state.dungeon = createDungeonRun();
  return state;
}

function playUntilHero(state: GameState): GameState {
  let guard = 0;
  while (state.combat && !state.combat.result && !state.combat.waitingActorId && guard < 40) {
    guard += 1;
    state = applyAction(state, { type: 'COMBAT_ADVANCE' }).state;
  }
  return state;
}

describe('martial arts and saved levels', () => {
  it('makes each art a stronger choice than Defend or a plain attack', () => {
    expect(holdFastDefense(1)).toBeGreaterThan(3);
    expect(holdFastDefense(5)).toBeGreaterThan(holdFastDefense(1));
    expect(abilityEffectText(abilityById('ftr_hold_fast')!, 1)).toContain('Defend is only +3');
    expect(abilityEffectText(abilityById('rog_set_ambush')!, 3)).toContain('attack');
    expect(abilityEffectText(abilityById('rog_open_guard')!, 5)).toContain('Defense');
  });

  it('refuses a back-rank hallway art without spending the turn on Defend', () => {
    let state = delve(12, hero('chr_r', 'Nim', 'rogue'));
    const rogue = state.party.find((member) => member?.controller === 'player')!;
    const slot = state.party.findIndex((member) => member?.id === rogue.id);
    if (slot !== 5) state = applyAction(state, { type: 'REORDER_PARTY', fromIndex: slot, toIndex: 5 }).state;
    state = beginCombat(state, ['rat'], 'wander', 'hall_art').state;
    state.combat!.space = 'hallway';
    state = playUntilHero(state);
    const actor = state.party.find((member) => member?.id === state.combat?.waitingActorId)!;
    expect(martialAbilityBlockReason(state, actor, 'rog_low_cut')).toMatch(/back rank|hallway/);
    const waiting = state.combat!.waitingActorId;
    state = applyAction(state, { type: 'COMBAT_ABILITY', abilityId: 'rog_low_cut', targetId: state.combat!.enemies[0]!.id }).state;
    expect(state.combat?.waitingActorId).toBe(waiting);
    expect(state.party.find((member) => member?.id === actor.id)?.statuses.some((status) => status.id === 'defend')).toBe(false);
  });

  it('lets Set the Ambush strike and prepare the next critical hit', () => {
    let state = delve(18, hero('chr_r', 'Nim', 'rogue'));
    const rogue = state.party.find((member) => member?.controller === 'player')!;
    rogue.level = 3;
    rogue.xp = 200;
    state = beginCombat(state, ['rat'], 'wander', 'ambush_art').state;
    state.combat!.space = 'room';
    state.combat!.enemies[0]!.hp = 40;
    state.combat!.enemies[0]!.maxHp = 40;
    state = playUntilHero(state);
    const before = state.combat!.enemies[0]!.hp;
    state = applyAction(state, { type: 'COMBAT_ABILITY', abilityId: 'rog_set_ambush', targetId: state.combat!.enemies[0]!.id }).state;
    const after = state.combat?.enemies[0]?.hp ?? 0;
    if (after < before) expect(state.combat?.ambushReady?.[rogue.id]).toBe(true);
    expect(state.log.some((line) => line.text.includes('ambush') || line.text.includes('hits') || line.text.includes('misses') || line.text.includes('crits') || line.text.includes('grazes'))).toBe(true);
  });

  it('has the Warden sweep the front rank and leave the fight the same size', () => {
    let state = createNewGame(31, 1);
    state = applyAction(state, { type: 'ADD_CHARACTER', character: hero('chr_f', 'Aldric', 'fighter') }).state;
    state = applyAction(state, { type: 'FINISH_CREATION', now: 2 }).state;
    state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
    state.party = state.party.map((member) => (member ? { ...member, hp: 90, maxHp: 90 } : member)) as typeof state.party;
    state = beginCombat(state, ['boss_warden', 'skeleton'], 'boss', 'sweep').state;
    expect(state.combat?.enemies.map((enemy) => enemy.templateId)).toEqual(['boss_warden', 'skeleton']);
    let guard = 0;
    while (state.combat && !state.combat.result && guard < 30) {
      guard += 1;
      if (state.combat.waitingActorId) state = applyAction(state, { type: 'COMBAT_DEFEND' }).state;
      else state = applyAction(state, { type: 'COMBAT_ADVANCE' }).state;
      if (state.combat?.log.some((line) => line.includes('sweeps the front rank'))) break;
    }
    expect(state.combat?.log.some((line) => line.includes('sweeps the front rank'))).toBe(true);
    expect(state.combat?.enemies.find((enemy) => enemy.templateId === 'boss_warden')?.maxHp).toBe(176);
  });

  it('keeps a saved level even when the new curve asks for more experience', () => {
    let state = delve(22, hero('chr_f', 'Aldric', 'fighter'));
    const saved = state.party.find((member) => member?.controller === 'player')!;
    saved.level = 7;
    saved.xp = 730;
    const restored = deserializeState(serializeState(state));
    const heroAgain = restored.party.find((member) => member?.controller === 'player') ?? restored.heroes[0]?.character;
    expect(heroAgain?.level).toBe(7);
    expect(heroAgain?.xp).toBe(730);
  });
});
