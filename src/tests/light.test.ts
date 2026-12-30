import { describe, expect, it } from 'vitest';
import { applyAction } from '../rules/reducer';
import { createNewGame } from '../rules/newGame';
import { createCharacter } from '../rules/character';
import { lightStepsLeft, revealAround, viewDepth } from '../rules/explore';
import { dungeonFeatureLabel } from '../data/dungeon';
import { deserializeState, serializeState } from '../rules/save';
import { transitionAt } from '../rules/explore';
import { LIGHT_PROFILES } from '../data/light';
import { accuracyInFight, partyLit } from '../rules/fallen';
import { characterAccuracy } from '../rules/derived';
import { STORE_STOCK } from '../data/items';
import { beginCombat } from '../rules/combat';
import { materialForFloor } from '../data/materials';

function fighterState() {
  let state = createNewGame(21, 1);
  const hero = createCharacter({
    id: 'chr_f',
    name: 'Aldric',
    race: 'human',
    baseClass: 'fighter',
    attributes: { str: 15, dex: 12, con: 14, int: 9, faith: 10, luk: 10 },
    instanceIds: ['sw', 'lb', 'bk'],
  });
  state = applyAction(state, { type: 'ADD_CHARACTER', character: hero }).state;
  state = applyAction(state, { type: 'FINISH_CREATION', now: 2 }).state;
  return state;
}

function mageState() {
  let state = createNewGame(22, 1);
  const hero = createCharacter({
    id: 'chr_m',
    name: 'Soren',
    race: 'human',
    baseClass: 'mage',
    attributes: { str: 9, dex: 12, con: 11, int: 16, faith: 10, luk: 10 },
    instanceIds: ['st', 'rb'],
  });
  state = applyAction(state, { type: 'ADD_CHARACTER', character: hero }).state;
  state = applyAction(state, { type: 'FINISH_CREATION', now: 2 }).state;
  state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
  return state;
}

describe('dungeon light and sight', () => {
  it('starts a new hero with two torches and sells more at the Outfitter', () => {
    const state = fighterState();
    const torches = state.party[0]?.inventory.find((item) => item.templateId === 'con_torch');
    expect(torches?.quantity).toBe(2);
    expect(STORE_STOCK).toContain('con_torch');
  });

  it('keeps unlit sight short and lets a torch open a shorter, briefer light than a good spell', () => {
    let state = fighterState();
    state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
    expect(viewDepth(state.dungeon!)).toBe(1);
    const torch = state.party[0]!.inventory.find((item) => item.templateId === 'con_torch')!;
    state = applyAction(state, {
      type: 'USE_ITEM',
      characterId: 'chr_f',
      instanceId: torch.instanceId,
      targetId: 'chr_f',
    }).state;
    expect(viewDepth(state.dungeon!)).toBe(LIGHT_PROFILES.torch.viewDepth);
    expect(lightStepsLeft(state.dungeon!)).toBe(LIGHT_PROFILES.torch.durationSteps);
    expect(LIGHT_PROFILES.torch.viewDepth).toBeLessThan(LIGHT_PROFILES.mag_light.viewDepth);
    expect(LIGHT_PROFILES.torch.durationSteps).toBeLessThan(LIGHT_PROFILES.mag_light.durationSteps);
  });

  it('spends light only on exploration steps and warns before it goes out', () => {
    let state = mageState();
    state = applyAction(state, { type: 'CAST_EXPLORE', casterId: 'chr_m', spellId: 'mag_light' }).state;
    expect(viewDepth(state.dungeon!)).toBe(6);
    const startLeft = lightStepsLeft(state.dungeon!);
    state = applyAction(state, { type: 'TURN', dir: 'left' }).state;
    expect(lightStepsLeft(state.dungeon!)).toBe(startLeft);
    state = applyAction(state, { type: 'TURN', dir: 'right' }).state;
    state.dungeon!.stepsSinceEncounter = 0;
    state.dungeon!.lightUntilStep = state.dungeon!.steps + LIGHT_PROFILES.mag_light.warningSteps;
    state = applyAction(state, { type: 'MOVE', dir: 'forward', now: 400 }).state;
    expect(state.screen).toBe('dungeon');
    expect(state.log.some((entry) => entry.text.includes('fading'))).toBe(true);
    state.dungeon!.stepsSinceEncounter = 0;
    state.dungeon!.lightUntilStep = state.dungeon!.steps;
    state = applyAction(state, { type: 'MOVE', dir: 'forward', now: 900 }).state;
    expect(state.screen).toBe('dungeon');
    expect(state.dungeon?.lightKind).toBeNull();
    expect(viewDepth(state.dungeon!)).toBe(1);
    expect(state.log.some((entry) => entry.text.includes('goes out'))).toBe(true);
  });

  it('does not spend light during combat', () => {
    let state = mageState();
    state = applyAction(state, { type: 'CAST_EXPLORE', casterId: 'chr_m', spellId: 'mag_light' }).state;
    const left = lightStepsLeft(state.dungeon!);
    const steps = state.dungeon!.steps;
    state = beginCombat(state, ['wolf'], 'wander', 'light_combat').state;
    expect(state.screen).toBe('combat');
    for (let i = 0; i < 6 && state.combat && !state.combat.result; i++) {
      const actor = state.combat.queue[state.combat.turnIndex];
      if (actor?.side === 'party' && state.combat.waitingActorId) state = applyAction(state, { type: 'COMBAT_DEFEND' }).state;
      else state = applyAction(state, { type: 'COMBAT_ADVANCE' }).state;
    }
    expect(state.dungeon?.steps).toBe(steps);
    expect(lightStepsLeft(state.dungeon!)).toBe(left);
  });

  it('reveals only what the current light can see, and gives each floor its own wall set', () => {
    let state = mageState();
    const run = state.dungeon!;
    expect(run.revealed[0][run.y][run.x + 1]).toBe(true);
    expect(run.revealed[0][run.y][run.x + 2]).toBe(false);
    state = applyAction(state, { type: 'CAST_EXPLORE', casterId: 'chr_m', spellId: 'mag_light' }).state;
    expect(state.dungeon!.revealed[0][state.dungeon!.y][state.dungeon!.x + 4]).toBe(true);
    expect(materialForFloor(0).id).not.toBe(materialForFloor(1).id);
    expect(materialForFloor(1).pattern).not.toBe(materialForFloor(2).pattern);
  });

  it('sees one square ahead in the dark, about three with a torch, and farther with a light spell', () => {
    let state = fighterState();
    state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
    expect(viewDepth(state.dungeon!)).toBe(1);
    expect(state.dungeon!.revealed[0][1][2]).toBe(true);
    expect(state.dungeon!.revealed[0][1][3]).toBe(false);
    const torch = state.party[0]!.inventory.find((item) => item.templateId === 'con_torch')!;
    state = applyAction(state, { type: 'USE_ITEM', characterId: 'chr_f', instanceId: torch.instanceId, targetId: 'chr_f' }).state;
    expect(viewDepth(state.dungeon!)).toBe(3);
    expect(state.dungeon!.revealed[0][1][4]).toBe(true);
    expect(state.dungeon!.revealed[0][1][5]).toBe(false);
  });

  it('reveals a square by stepping on it and keeps walls from revealing the far side', () => {
    let state = fighterState();
    state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
    const torch = state.party[0]!.inventory.find((item) => item.templateId === 'con_torch')!;
    state = applyAction(state, { type: 'USE_ITEM', characterId: 'chr_f', instanceId: torch.instanceId, targetId: 'chr_f' }).state;
    state.dungeon!.x = 5;
    state.dungeon!.y = 1;
    state.dungeon!.facing = 1;
    revealAround(state.dungeon!);
    expect(state.dungeon!.revealed[0][1][6]).toBe(true);
    expect(state.dungeon!.revealed[0][1][9]).toBe(false);
    state.dungeon!.stepsSinceEncounter = 0;
    state = applyAction(state, { type: 'MOVE', dir: 'forward', now: 40 }).state;
    expect(state.dungeon?.x).toBe(5);
    state.dungeon!.x = 4;
    state.dungeon!.y = 2;
    state.dungeon!.facing = 1;
    revealAround(state.dungeon!);
    expect(state.dungeon!.revealed[0][2][4]).toBe(true);
    state = applyAction(state, { type: 'MOVE', dir: 'forward', now: 80 }).state;
    expect(state.dungeon!.revealed[0][state.dungeon!.y][state.dungeon!.x]).toBe(true);
  });

  it('keeps already revealed squares when an older save is loaded', () => {
    let state = fighterState();
    state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
    state.dungeon!.revealed[0][8][8] = true;
    const loaded = deserializeState(serializeState(state));
    expect(loaded?.dungeon?.revealed[0][8][8]).toBe(true);
    expect(loaded?.dungeon?.revealed[0][1][1]).toBe(true);
  });

  it('names the Hearthwatch stair as a climb up, and keeps floor stairs as up or down', () => {
    expect(dungeonFeatureLabel(0, 'S')).toBe('Stairs up to Hearthwatch');
    expect(dungeonFeatureLabel(0, 'X')).toBe('Stairs up to Hearthwatch');
    expect(dungeonFeatureLabel(0, '>')).toBe('Stairs down');
    expect(dungeonFeatureLabel(1, '<')).toBe('Stairs up');
    expect(dungeonFeatureLabel(0, 'D')).toBe('Door');
    expect(transitionAt(0, 'S')?.prompt).toBe('Climb to Hearthwatch?');
    expect(transitionAt(0, '>')?.prompt).toBe('Descend?');
    expect(transitionAt(1, '<')?.prompt).toBe('Ascend?');
  });

  it('keeps the darkness accuracy penalty while the party can still see one square', () => {
    let state = fighterState();
    state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
    const hero = state.party[0]!;
    expect(partyLit(state)).toBe(false);
    expect(viewDepth(state.dungeon!)).toBe(1);
    expect(accuracyInFight(state, hero)).toBeCloseTo(characterAccuracy(hero) - 3);
  });
});

describe('character sheet marks', () => {
  it('saves handwriting and portrait on the character', () => {
    let state = fighterState();
    state = applyAction(state, { type: 'SET_SHEET_HAND', characterId: state.party[0]!.id, handId: 'kalam' }).state;
    state = applyAction(state, { type: 'SET_PORTRAIT', characterId: state.party[0]!.id, portraitId: 'tower' }).state;
    expect(state.party[0]?.sheetHand).toBe('kalam');
    expect(state.party[0]?.portraitId).toBe('tower');
    expect(state.heroes[0]?.character.sheetHand).toBe('kalam');
    expect(state.heroes[0]?.character.portraitId).toBe('tower');
  });
});
