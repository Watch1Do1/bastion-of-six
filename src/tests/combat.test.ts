import { describe, expect, it } from 'vitest';
import {
  applyAccuracyCap,
  effectiveAccuracy,
  hitChance,
  resolveAttackRoll,
  scaledWeaponDamage,
  softCapAccuracy,
} from '../rules/accuracy';
import { campAmbushChance, maxMpFor, walkMpRegen, campMpRegen } from '../rules/resources';
import { adjacentSlots } from '../rules/types';
import { applyAction } from '../rules/reducer';
import { createNewGame } from '../rules/newGame';
import { createCharacter } from '../rules/character';
import { serializeState, deserializeState } from '../rules/save';
import { beginCombat } from '../rules/combat';
import { createDungeonRun } from '../rules/explore';

describe('accuracy caps and to-hit', () => {
  it('leaves accuracy linear through +10 and tapers after the soft cap', () => {
    expect(softCapAccuracy(8)).toBe(8);
    expect(softCapAccuracy(10)).toBe(10);
    expect(softCapAccuracy(16)).toBeGreaterThan(10);
    expect(softCapAccuracy(16)).toBeLessThan(16);
    expect(applyAccuracyCap(20, 'hard')).toBe(14);
  });

  it('treats natural 20 as auto-hit crit at 1.75x and natural 1 as auto-miss', () => {
    const crit = resolveAttackRoll(20, 0, 30, true);
    expect(crit.outcome).toBe('crit');
    expect(crit.damageMultiplier).toBe(1.75);
    const fumble = resolveAttackRoll(1, 20, 5, true);
    expect(fumble.outcome).toBe('fumble');
    expect(fumble.damageMultiplier).toBe(0);
  });

  it('applies the glancing band when a capped roll misses by 1 or 2', () => {
    const glance = resolveAttackRoll(8, 3, 13, true);
    expect(glance.total).toBe(11);
    expect(glance.outcome).toBe('glance');
    expect(glance.damageMultiplier).toBe(0.25);
    const miss = resolveAttackRoll(5, 3, 13, true);
    expect(miss.outcome).toBe('miss');
  });

  it('keeps hit chance vs appropriate threats inside the 58-80% band', () => {
    const lv1 = Math.round(effectiveAccuracy(1, 2, 1, 'soft'));
    const lv1Hit = hitChance(lv1, 12, false).hitPct;
    expect(lv1Hit).toBeGreaterThanOrEqual(58);
    expect(lv1Hit).toBeLessThanOrEqual(80);

    const lv4 = Math.round(effectiveAccuracy(4, 3, 1, 'soft'));
    const bossHit = hitChance(lv4, 16, false).hitPct;
    expect(bossHit).toBeGreaterThanOrEqual(50);
    expect(bossHit).toBeLessThanOrEqual(80);

    const lv12 = Math.round(effectiveAccuracy(12, 4, 3, 'soft'));
    const peer = hitChance(lv12, 22, false).hitPct;
    expect(peer).toBeGreaterThanOrEqual(50);
    expect(peer).toBeLessThanOrEqual(85);
  });

  it('scales damage with level and stats', () => {
    expect(scaledWeaponDamage(5, 4, 3)).toBeGreaterThan(scaledWeaponDamage(5, 1, 2));
  });
});

describe('resources and camp', () => {
  it('computes MaxMP from level and casting stat', () => {
    expect(maxMpFor(1, 14)).toBe(Math.round(14 + 3.5 + 28));
    expect(maxMpFor(5, 16)).toBe(Math.round(14 + 17.5 + 32));
  });

  it('regenerates mana faster while camping than walking', () => {
    expect(campMpRegen(40)).toBeGreaterThan(walkMpRegen(40));
  });

  it('escalates ambush risk with consecutive rests on the same floor', () => {
    const first = campAmbushChance(0, 0);
    const second = campAmbushChance(0, 1);
    const third = campAmbushChance(0, 2);
    expect(second).toBeGreaterThan(first);
    expect(third).toBeGreaterThan(second);
    expect(campAmbushChance(2, 0)).toBeGreaterThan(campAmbushChance(0, 0));
  });
});

describe('formation and persistence', () => {
  it('uses linear 1-6 adjacency', () => {
    expect(adjacentSlots(0)).toEqual([1]);
    expect(adjacentSlots(2)).toEqual([1, 3]);
    expect(adjacentSlots(5)).toEqual([4]);
  });

  it('round-trips save data and keeps promotion/aura fields', () => {
    let state = createNewGame(42, 1);
    const hero = createCharacter({
      id: 'chr_test',
      name: 'Aldric',
      race: 'human',
      baseClass: 'fighter',
      attributes: { str: 15, dex: 12, con: 14, int: 9, faith: 10, luk: 11 },
      instanceIds: ['a', 'b', 'c'],
    });
    state = applyAction(state, { type: 'ADD_CHARACTER', character: hero }).state;
    state = applyAction(state, { type: 'FINISH_CREATION', now: 2 }).state;
    const restored = deserializeState(serializeState(state));
    expect(restored.party).toHaveLength(6);
    expect(restored.party[0]?.promotedClass).toBeNull();
    expect(restored.party[0]?.aura.unlocked).toBe(false);
    expect(restored.party[0]?.secondaryDiscipline).toBeNull();
    expect(restored.party[1]).toBeNull();
    expect(restored.gold).toBe(120);
  });
});

describe('combat loop', () => {
  it('can start a fight and resolve a player attack', () => {
    let state = createNewGame(7, 1);
    const fighter = createCharacter({
      id: 'chr_f',
      name: 'Aldric',
      race: 'human',
      baseClass: 'fighter',
      attributes: { str: 16, dex: 12, con: 14, int: 8, faith: 9, luk: 10 },
      instanceIds: ['s', 'l', 'b'],
    });
    state = applyAction(state, { type: 'ADD_CHARACTER', character: fighter }).state;
    state = applyAction(state, { type: 'FINISH_CREATION', now: 2 }).state;
    state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
    state.dungeon = createDungeonRun();
    const started = beginCombat(state, ['rat'], 'wander', 'test_rat');
    expect(started.state.screen).toBe('combat');
    expect(started.state.combat?.enemies.length).toBe(1);
    expect(started.state.combat?.phase).toBe('command');
    expect(started.state.combat?.commandMode).toBe('planAhead');
    const target = started.state.combat!.enemies[0].id;
    let current = applyAction(started.state, { type: 'COMBAT_RESOLVE_ROUND' }).state;
    let guard = 0;
    while (current.screen === 'combat' && !current.combat?.result && guard < 40) {
      guard += 1;
      if (current.combat!.phase === 'command') {
        current = applyAction(current, { type: 'COMBAT_RESOLVE_ROUND' }).state;
        continue;
      }
      current = applyAction(current, { type: 'COMBAT_ADVANCE' }).state;
    }
    expect(['combat', 'dungeon', 'defeat']).toContain(current.screen);
    expect(target).toBeTruthy();
  });

  it('lets on-your-turn combat keep tentative orders editable until the actor confirms', () => {
    let state = createNewGame(7, 1);
    const fighter = createCharacter({
      id: 'chr_f',
      name: 'Aldric',
      race: 'human',
      baseClass: 'fighter',
      attributes: { str: 16, dex: 18, con: 14, int: 8, faith: 9, luk: 10 },
      instanceIds: ['s', 'l', 'b'],
    });
    state = applyAction(state, { type: 'ADD_CHARACTER', character: fighter }).state;
    state = applyAction(state, { type: 'FINISH_CREATION', now: 2 }).state;
    state = applyAction(state, { type: 'SET_COMBAT_COMMAND_MODE', mode: 'onYourTurn' }).state;
    state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
    state.dungeon = createDungeonRun();
    state = beginCombat(state, ['rat', 'rat'], 'wander', 'test_rats').state;
    expect(state.combat?.commandMode).toBe('onYourTurn');
    expect(state.combat?.phase).toBe('resolve');
    const first = state.combat!.enemies[0].id;
    const second = state.combat!.enemies[1].id;
    state = applyAction(state, {
      type: 'COMBAT_SET_COMMAND',
      characterId: 'chr_f',
      command: { kind: 'attack', targetId: first },
    }).state;
    state = applyAction(state, {
      type: 'COMBAT_SET_COMMAND',
      characterId: 'chr_f',
      command: { kind: 'attack', targetId: second },
    }).state;
    expect(state.combat?.commands.chr_f).toEqual({ kind: 'attack', targetId: second });
  });

  it('retargets a planned attack when the mark dies before the order resolves', () => {
    let state = createNewGame(3, 1);
    const fighter = createCharacter({
      id: 'chr_a',
      name: 'Aldric',
      race: 'human',
      baseClass: 'fighter',
      attributes: { str: 18, dex: 18, con: 16, int: 8, faith: 9, luk: 12 },
      instanceIds: ['s', 'l', 'b'],
    });
    const second = createCharacter({
      id: 'chr_b',
      name: 'Branna',
      race: 'human',
      baseClass: 'fighter',
      attributes: { str: 18, dex: 8, con: 16, int: 8, faith: 9, luk: 12 },
      instanceIds: ['s2', 'l2', 'b2'],
    });
    state = applyAction(state, { type: 'ADD_CHARACTER', character: fighter }).state;
    state = applyAction(state, { type: 'ADD_CHARACTER', character: second }).state;
    state = applyAction(state, { type: 'FINISH_CREATION', now: 2 }).state;
    state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
    state.dungeon = createDungeonRun();
    state = beginCombat(state, ['rat', 'rat'], 'wander', 'test_rats').state;
    const mark = state.combat!.enemies[0].id;
    state.combat!.enemies[0].hp = 1;
    state = applyAction(state, {
      type: 'COMBAT_SET_COMMAND',
      characterId: 'chr_a',
      command: { kind: 'attack', targetId: mark },
    }).state;
    state = applyAction(state, {
      type: 'COMBAT_SET_COMMAND',
      characterId: 'chr_b',
      command: { kind: 'attack', targetId: mark },
    }).state;
    state = applyAction(state, { type: 'COMBAT_RESOLVE_ROUND' }).state;
    if (state.combat) state.combat.enemies[0].hp = 0;
    let guard = 0;
    while (state.combat && !state.combat.result && state.combat.phase === 'resolve' && guard < 12) {
      guard += 1;
      state = applyAction(state, { type: 'COMBAT_ADVANCE' }).state;
    }
    expect(state.combat?.log.some((line) => line.includes('is down') && line.includes('instead'))).toBe(true);
  });
});
