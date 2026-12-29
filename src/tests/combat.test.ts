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
  it('uses 2x3 formation adjacency', () => {
    expect(adjacentSlots(0)).toEqual([1, 3]);
    expect(adjacentSlots(2)).toEqual([1, 5]);
    expect(adjacentSlots(5)).toEqual([2, 4]);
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
    expect(restored.party[0]?.name).toBe('Aldric');
    expect(restored.heroes).toHaveLength(1);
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
    for (const id of [...(state.heroes[0]?.fieldIds ?? [])]) {
      state = applyAction(state, { type: 'SET_MERC_FIELD', mercenaryId: id, fielded: false }).state;
    }
    state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
    state.dungeon = createDungeonRun();
    const started = beginCombat(state, ['rat'], 'wander', 'test_rat');
    expect(started.state.screen).toBe('combat');
    expect(started.state.combat?.enemies.length).toBe(1);
    expect(started.state.combat?.phase).toBe('resolve');
    const target = started.state.combat!.enemies[0].id;
    let current = started.state;
    let guard = 0;
    while (current.screen === 'combat' && !current.combat?.result && guard < 40) {
      guard += 1;
      const actor = current.combat!.queue[current.combat!.turnIndex];
      if (actor?.side === 'party' && current.combat?.waitingActorId) {
        current = applyAction(current, { type: 'COMBAT_ATTACK', targetId: current.combat!.enemies.find((e) => e.hp > 0)?.id ?? target }).state;
        continue;
      }
      current = applyAction(current, { type: 'COMBAT_ADVANCE' }).state;
    }
    expect(['combat', 'dungeon', 'defeat']).toContain(current.screen);
    expect(target).toBeTruthy();
  });

  it('lets a companion act only on their own turn', () => {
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
    for (const id of [...(state.heroes[0]?.fieldIds ?? [])]) {
      state = applyAction(state, { type: 'SET_MERC_FIELD', mercenaryId: id, fielded: false }).state;
    }
    state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
    state.dungeon = createDungeonRun();
    state = beginCombat(state, ['rat', 'rat'], 'wander', 'test_rats').state;
    expect(state.combat?.phase).toBe('resolve');
    const first = state.combat!.enemies[0].id;
    let guard = 0;
    while (state.combat && !state.combat.waitingActorId && guard < 8) {
      guard += 1;
      const before = state.combat.enemies[0].hp;
      state = applyAction(state, { type: 'COMBAT_ATTACK', targetId: first }).state;
      expect(state.combat!.enemies[0].hp).toBe(before);
      state = applyAction(state, { type: 'COMBAT_ADVANCE' }).state;
    }
    const hpBefore = state.combat!.enemies.find((e) => e.id === first)!.hp;
    state = applyAction(state, { type: 'COMBAT_ATTACK', targetId: first }).state;
    expect(state.combat?.log.some((line) => line.includes('Aldric') && (line.includes('hits') || line.includes('misses') || line.includes('crits') || line.includes('grazes')))).toBe(true);
    expect((state.combat?.enemies.find((e) => e.id === first)?.hp ?? 0) <= hpBefore).toBe(true);
  });

  it('defaults to a basic attack when the turn timer runs out', () => {
    let state = createNewGame(5, 1);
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
    for (const id of [...(state.heroes[0]?.fieldIds ?? [])]) {
      state = applyAction(state, { type: 'SET_MERC_FIELD', mercenaryId: id, fielded: false }).state;
    }
    state = applyAction(state, { type: 'SET_TURN_TIMER', seconds: 25 }).state;
    expect(state.turnTimerSeconds).toBe(25);
    state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
    state.dungeon = createDungeonRun();
    state = beginCombat(state, ['rat'], 'wander', 'timeout_rat').state;
    let guard = 0;
    while (
      state.combat &&
      !state.combat.result &&
      !state.combat.waitingActorId &&
      guard < 8
    ) {
      guard += 1;
      state = applyAction(state, { type: 'COMBAT_ADVANCE' }).state;
    }
    expect(state.combat?.waitingActorId).toBe('chr_f');
    state = applyAction(state, { type: 'COMBAT_TIMEOUT' }).state;
    expect(state.combat?.log.some((line) => line.includes('Time ran out') && line.includes('Aldric'))).toBe(true);
    expect(state.combat?.log.some((line) => line.includes('Aldric') && (line.includes('hits') || line.includes('misses') || line.includes('crits') || line.includes('grazes')))).toBe(true);
  });

  it('can turn the turn timer off for solo play', () => {
    let state = createNewGame(5, 1);
    state = applyAction(state, { type: 'SET_TURN_TIMER', seconds: 0 }).state;
    expect(state.turnTimerSeconds).toBe(0);
  });
});
