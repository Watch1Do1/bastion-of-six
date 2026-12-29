import { describe, expect, it } from 'vitest';
import { FIXED_ENCOUNTERS, FLOOR_MAPS, BOSS_TILE } from '../data/dungeon';
import {
  encounterGroupXp,
  expectedWanderXpPerHundredSteps,
  scaledFightAward,
} from '../data/monsters';
import { TYPICAL_PLAYTHROUGH_STEPS, xpToReach } from '../data/progression';
import { applyAction } from '../rules/reducer';
import { createNewGame } from '../rules/newGame';
import { createCharacter } from '../rules/character';
import { beginCombat, settleCombat } from '../rules/combat';
import { createDungeonRun } from '../rules/explore';
import { applyRaceModifiers, suggestedBuild, suggestedHumanBonus } from '../data/attributes';
import type { Character, GameState, HumanClassId } from '../rules/types';

function hero(id: string, name: string, baseClass: HumanClassId): Character {
  return createCharacter({
    id,
    name,
    race: 'human',
    baseClass,
    attributes: applyRaceModifiers(suggestedBuild('human', baseClass), 'human', suggestedHumanBonus(baseClass)),
    instanceIds: [`${id}_a`, `${id}_b`, `${id}_c`],
  });
}

function town(seed: number): GameState {
  let state = createNewGame(seed, 1);
  state = applyAction(state, { type: 'ADD_CHARACTER', character: hero('chr_f', 'Aldric', 'fighter') }).state;
  state = applyAction(state, { type: 'FINISH_CREATION', now: 2 }).state;
  return state;
}

function delve(state: GameState, partySize: number): GameState {
  if (partySize === 1) {
    for (const id of [...(state.heroes[0]?.fieldIds ?? [])]) {
      state = applyAction(state, { type: 'SET_MERC_FIELD', mercenaryId: id, fielded: false }).state;
    }
  }
  state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
  state.dungeon = createDungeonRun();
  state.dungeon.expeditionPartySize = partySize;
  state.dungeon.floorIndex = 0;
  return state;
}

function winFight(state: GameState): GameState {
  let guard = 0;
  while (state.combat && !state.combat.result && guard < 80) {
    guard += 1;
    if (state.combat.waitingActorId) {
      const target = state.combat.enemies.find((enemy) => enemy.hp > 0);
      state = applyAction(state, target ? { type: 'COMBAT_ATTACK', targetId: target.id } : { type: 'COMBAT_DEFEND' }).state;
    } else state = applyAction(state, { type: 'COMBAT_ADVANCE' }).state;
  }
  return state;
}

function openTiles(floor: number): number {
  return FLOOR_MAPS[floor].reduce((sum, row) => sum + [...row].filter((tile) => tile !== '#').length, 0);
}

function levelForXp(xp: number): number {
  let level = 1;
  while (level < 9 && xpToReach(level + 1) <= xp) level += 1;
  return level;
}

describe('experience pace', () => {
  it('keeps expected XP per character per 100 steps within about 15% across party sizes', () => {
    const sizes = [1, 2, 3, 4, 5, 6];
    const byFloor: Record<number, Record<number, number>> = {};
    for (let floor = 0; floor < 3; floor += 1) {
      byFloor[floor] = {};
      for (const size of sizes) {
        byFloor[floor][size] = expectedWanderXpPerHundredSteps(floor, size);
      }
      const values = sizes.map((size) => byFloor[floor][size]);
      const low = Math.min(...values);
      const high = Math.max(...values);
      expect(high / low).toBeLessThanOrEqual(1.15);
    }

    const overall: Record<number, number> = {};
    const steps = [0, 1, 2].reduce((sum, floor) => sum + openTiles(floor), 0);
    for (const size of sizes) {
      const wander = [0, 1, 2].reduce(
        (sum, floor) => sum + (openTiles(floor) * expectedWanderXpPerHundredSteps(floor, size)) / 100,
        0,
      );
      overall[size] = (wander / steps) * 100;
    }
    const overallValues = sizes.map((size) => overall[size]);
    expect(Math.max(...overallValues) / Math.min(...overallValues)).toBeLessThanOrEqual(1.15);

    const clear: Record<number, { xp: number; level: number }> = {};
    for (const size of sizes) {
      let xp = 0;
      for (let floor = 0; floor < 3; floor += 1) {
        xp += (openTiles(floor) * expectedWanderXpPerHundredSteps(floor, size)) / 100;
        const fixed = FIXED_ENCOUNTERS.find((encounter) => encounter.floor === floor);
        if (fixed) xp += scaledFightAward(fixed.monsters, floor, size, 'fixed');
      }
      xp += encounterGroupXp(BOSS_TILE.monsters);
      clear[size] = { xp: Math.round(xp), level: levelForXp(xp) };
    }

    const typical: Record<number, { arrivalXp: number; arrivalLevel: number; finishXp: number; finishLevel: number }> = {};
    for (const size of sizes) {
      let xp = 0;
      for (let floor = 0; floor < 3; floor += 1) {
        xp += (TYPICAL_PLAYTHROUGH_STEPS[floor] * expectedWanderXpPerHundredSteps(floor, size)) / 100;
        const fixed = FIXED_ENCOUNTERS.find((encounter) => encounter.floor === floor);
        if (fixed) xp += scaledFightAward(fixed.monsters, floor, size, 'fixed');
      }
      const arrivalLevel = levelForXp(xp);
      const finishXp = xp + encounterGroupXp(BOSS_TILE.monsters);
      typical[size] = {
        arrivalXp: Math.round(xp),
        arrivalLevel,
        finishXp: Math.round(finishXp),
        finishLevel: levelForXp(finishXp),
      };
      expect(arrivalLevel).toBeGreaterThanOrEqual(5);
      expect(arrivalLevel).toBeLessThanOrEqual(6);
      expect(levelForXp(finishXp)).toBeGreaterThanOrEqual(6);
      expect(levelForXp(finishXp)).toBeLessThanOrEqual(7);
    }

    console.log('xp per 100 steps', {
      floor1: byFloor[0],
      floor2: byFloor[1],
      floor3: byFloor[2],
      overall,
      fullClear: clear,
      typical,
      typicalSteps: TYPICAL_PLAYTHROUGH_STEPS,
      openTiles: [openTiles(0), openTiles(1), openTiles(2)],
    });
  });

  it('pays a scaled wander fight from the unscaled group and gives a boss fight in full', () => {
    let lone = delve(town(41), 1);
    lone = beginCombat(lone, ['rat'], 'wander', 'xp_lone', { baseIds: ['rat', 'rat'], scaled: true }).state;
    lone = winFight(lone);
    expect(lone.combat?.result?.kind).toBe('victory');
    expect(lone.combat?.result?.xpEach).toBe(scaledFightAward(['rat', 'rat'], 0, 1, 'wander'));
    expect(lone.combat?.result?.xpEach).toBeGreaterThan(20);

    let company = delve(town(42), 3);
    company = beginCombat(company, ['rat', 'rat'], 'wander', 'xp_three', { baseIds: ['rat', 'rat'], scaled: true }).state;
    company = winFight(company);
    expect(company.combat?.result?.kind).toBe('victory');
    expect(company.combat?.result?.xpEach).toBe(20);
    expect(company.party.filter(Boolean).every((member) => member!.xp === 20)).toBe(true);

    let boss = delve(town(43), 3);
    boss.dungeon!.floorIndex = 2;
    boss = beginCombat(boss, ['boss_warden', 'skeleton'], 'boss', 'xp_boss').state;
    const warden = boss.combat!.enemies.find((enemy) => enemy.templateId === 'boss_warden')!;
    warden.hp = Math.floor(warden.maxHp / 2);
    let guard = 0;
    while (boss.combat && !boss.combat.wardenCalled && !boss.combat.result && guard < 20) {
      guard += 1;
      if (boss.combat.waitingActorId) {
        boss = applyAction(boss, { type: 'COMBAT_ATTACK', targetId: warden.id }).state;
      } else boss = applyAction(boss, { type: 'COMBAT_ADVANCE' }).state;
    }
    expect(boss.combat?.enemies.find((enemy) => enemy.name === 'Risen Skeleton')?.xp).toBe(0);
    for (const enemy of boss.combat?.enemies ?? []) enemy.hp = 0;
    boss = settleCombat(boss, []).state;
    expect(boss.combat?.result?.kind).toBe('victory');
    expect(boss.combat?.result?.xpEach).toBe(258);
    expect(boss.party.filter(Boolean).every((member) => member!.xp === 258)).toBe(true);
  });
});
