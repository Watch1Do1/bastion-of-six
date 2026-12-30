import { describe, expect, it } from 'vitest';
import { spaceAt } from '../data/dungeon';
import { PLAYBACK_BEATS, beatTotal } from '../data/playback';
import { SURPRISE } from '../data/surprise';
import { applyAction } from '../rules/reducer';
import { createNewGame } from '../rules/newGame';
import { createCharacter } from '../rules/character';
import { beginCombat } from '../rules/combat';
import { createDungeonRun } from '../rules/explore';
import { deserializeState, serializeState } from '../rules/save';
import { canStrikeFromSlot } from '../rules/derived';
import { hpDieFloor, levelHpGain, startingHp } from '../rules/resources';
import { xpToReach } from '../data/progression';
import type { GameState } from '../rules/types';

function heroReady(seed: number, klass: 'fighter' | 'mage' = 'fighter'): GameState {
  let state = createNewGame(seed, 1);
  const hero = createCharacter({
    id: 'chr_f',
    name: 'Aldric',
    race: 'human',
    baseClass: klass,
    attributes: { str: 16, dex: 14, con: 14, int: 15, faith: 12, luk: 10 },
    instanceIds: ['a', 'b', 'c', 'd'],
  });
  state = applyAction(state, { type: 'ADD_CHARACTER', character: hero }).state;
  state = applyAction(state, { type: 'FINISH_CREATION', now: 2 }).state;
  for (const id of [...(state.heroes[0]?.fieldIds ?? [])]) {
    state = applyAction(state, { type: 'SET_MERC_FIELD', mercenaryId: id, fielded: false }).state;
  }
  state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
  state.dungeon = createDungeonRun();
  return state;
}

describe('hit points, hallways, surprise, and playback', () => {
  it('starts with class HP plus the constitution modifier', () => {
    const hero = createCharacter({
      id: 'chr_hp',
      name: 'Aldric',
      race: 'human',
      baseClass: 'fighter',
      attributes: { str: 16, dex: 12, con: 14, int: 8, faith: 9, luk: 10 },
      instanceIds: ['a', 'b', 'c', 'd'],
    });
    expect(hero.hpBase).toBe(startingHp(16, 14));
    expect(hero.maxHp).toBe(hero.hpBase);
    expect(hero.levelHpGains).toEqual([]);
  });

  it('rolls level HP, keeps the floor, and stores the gain', () => {
    expect(hpDieFloor(12)).toBe(5);
    expect(levelHpGain(1, 12, 14).gain).toBe(7);
    let state = heroReady(3);
    const hero = state.party[0]!;
    hero.xp = xpToReach(2);
    state.screen = 'town';
    state.townBuilding = 'training';
    const before = hero.maxHp;
    state = applyAction(state, { type: 'TRAIN_LEVEL_UP', characterId: hero.id }).state;
    const grown = state.party[0]!;
    expect(grown.level).toBe(2);
    expect(grown.levelHpGains).toHaveLength(1);
    expect(grown.maxHp).toBe(before + (grown.levelHpGains?.[0] ?? 0));
    expect(grown.lastHpRoll).toMatch(/Rolled \d+ on d12/);
    const again = deserializeState(serializeState(state));
    expect(again.party[0]?.levelHpGains).toEqual(grown.levelHpGains);
    expect(again.party[0]?.maxHp).toBe(grown.maxHp);
  });

  it('rebuilds an older save without changing stored hit points', () => {
    const state = heroReady(4);
    const raw = JSON.parse(serializeState(state)) as Omit<GameState, 'version'> & { version: number };
    const member = raw.party[0]!;
    const kept = member.maxHp;
    delete (member as { hpBase?: number }).hpBase;
    delete (member as { levelHpGains?: number[] }).levelHpGains;
    raw.version = 6;
    const loaded = deserializeState(JSON.stringify(raw));
    expect(loaded.party[0]?.maxHp).toBe(kept);
    expect(loaded.party[0]?.hpBase).toBeGreaterThan(0);
  });

  it('marks the entrance as a hallway and the vault fight as a room', () => {
    expect(spaceAt(0, 1, 1)).toBe('hallway');
    expect(spaceAt(0, 13, 10)).toBe('room');
    expect(spaceAt(2, 8, 13)).toBe('room');
  });

  it('blocks back-rank melee in a hallway and allows it in a room', () => {
    const hero = createCharacter({
      id: 'chr_f',
      name: 'Aldric',
      race: 'human',
      baseClass: 'fighter',
      attributes: { str: 16, dex: 12, con: 14, int: 8, faith: 9, luk: 10 },
      instanceIds: ['a', 'b', 'c', 'd'],
    });
    expect(canStrikeFromSlot(hero, 4, 'hallway')).toBe(false);
    const spear = { instanceId: 'spear_back', templateId: 'wpn_spear', isIdentified: true, quantity: 1 };
    hero.inventory.push(spear);
    hero.equipment.mainHand = spear.instanceId;
    expect(canStrikeFromSlot(hero, 4, 'hallway')).toBe(true);
    hero.equipment.mainHand = hero.inventory.find((item) => item.templateId === 'wpn_short_sword')!.instanceId;
    expect(canStrikeFromSlot(hero, 4, 'room')).toBe(true);
    const sling = hero.inventory.find((item) => item.templateId === 'wpn_sling')!;
    hero.equipment.mainHand = sling.instanceId;
    expect(canStrikeFromSlot(hero, 4, 'hallway')).toBe(true);
  });

  it('never surprises either side in the boss fight', () => {
    let state = heroReady(9);
    state.dungeon = { ...createDungeonRun(), floorIndex: 2, x: 8, y: 13 };
    state = beginCombat(state, ['boss_warden', 'skeleton'], 'boss', 'boss_surprise').state;
    expect(state.combat?.surprise).toBeNull();
    expect(state.combat?.space).toBe('room');
  });

  it('keeps ordinary surprise uncommon and records a banner when it happens', () => {
    let surprised = 0;
    let caught = 0;
    for (let seed = 1; seed <= 80; seed += 1) {
      const state = beginCombat(heroReady(seed), ['rat'], 'wander', `sur_${seed}`).state;
      if (state.combat?.surprise === 'enemy') surprised += 1;
      if (state.combat?.surprise === 'party') caught += 1;
      if (state.combat?.surprise) {
        expect(state.combat.log[0]).toMatch(/surprises/);
      }
    }
    expect(surprised + caught).toBeGreaterThan(0);
    expect(surprised + caught).toBeLessThan(40);
    expect(SURPRISE.partyChance).toBe(0.1);
    expect(SURPRISE.enemyChance).toBe(0.1);
  });

  it('queues each resolved action for playback and accepts step speed', () => {
    expect(beatTotal('normal')).toBe(3100);
    expect(PLAYBACK_BEATS.normal).toEqual({ announce: 900, target: 800, result: 1400 });
    let state = heroReady(11);
    state = applyAction(state, { type: 'SET_PLAYBACK_SPEED', speed: 'step' }).state;
    expect(state.playbackSpeed).toBe('step');
    state = beginCombat(state, ['rat'], 'wander', 'play_rat').state;
    let guard = 0;
    while (state.combat && !state.combat.waitingActorId && guard < 8) {
      guard += 1;
      state = applyAction(state, { type: 'COMBAT_ADVANCE' }).state;
    }
    const target = state.combat!.enemies.find((enemy) => enemy.hp > 0)!.id;
    state = applyAction(state, { type: 'COMBAT_ATTACK', targetId: target }).state;
    expect(state.combat?.playbackQueue.length).toBeGreaterThan(0);
    expect(state.combat?.lastResultText.length).toBeGreaterThan(0);
    const last = state.combat!.playbackQueue[state.combat!.playbackQueue.length - 1]!;
    expect(last.actorName.length).toBeGreaterThan(0);
    expect(last.targetName).toBeTruthy();
  });

  it('snapshots a recap before the hero acts and keeps heal impacts inside the playback event', () => {
    let state = heroReady(11, 'mage');
    state = beginCombat(state, ['rat'], 'wander', 'recap_rat').state;
    let guard = 0;
    while (state.combat && !state.combat.waitingActorId && !state.combat.result && guard < 12) {
      guard += 1;
      state = applyAction(state, { type: 'COMBAT_ADVANCE' }).state;
    }
    if (state.combat?.waitingActorId) {
      expect(Array.isArray(state.combat.recap)).toBe(true);
    }
    const potion = state.party[0]!.inventory.find((item) => item.templateId === 'con_potion');
    if (state.combat?.waitingActorId && potion) {
      state.party[0] = { ...state.party[0]!, hp: Math.max(1, state.party[0]!.hp - 3) };
      const beforeSeq = state.combat.impactSeq;
      state = applyAction(state, { type: 'COMBAT_ITEM', instanceId: potion.instanceId, targetId: state.party[0]!.id }).state;
      const event = state.combat?.playbackQueue.find((entry) => entry.impactSeq > beforeSeq);
      expect(event?.impactSeq).toBeGreaterThan(beforeSeq);
      expect(state.combat?.impacts.some((hit) => hit.seq === event?.impactSeq && hit.delta > 0)).toBe(true);
    }
  });
});
