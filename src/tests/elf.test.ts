import { describe, expect, it } from 'vitest';
import { createCharacter } from '../rules/character';
import { applyAction } from '../rules/reducer';
import { createNewGame } from '../rules/newGame';
import { beginCombat } from '../rules/combat';
import { createDungeonRun } from '../rules/explore';

const attrs = { str: 10, dex: 12, con: 11, int: 15, faith: 10, luk: 11 };

describe('elf disciplines', () => {
  it('lets each elf discipline start with its own spells', () => {
    const aether = createCharacter({
      id: 'e1',
      name: 'Lyra',
      race: 'elf',
      discipline: 'aether',
      attributes: attrs,
      instanceIds: ['a', 'b'],
    });
    const verdant = createCharacter({
      id: 'e2',
      name: 'Sila',
      race: 'elf',
      discipline: 'verdant',
      attributes: attrs,
      instanceIds: ['c', 'd'],
    });
    const umbral = createCharacter({
      id: 'e3',
      name: 'Nim',
      race: 'elf',
      discipline: 'umbral',
      attributes: attrs,
      instanceIds: ['e', 'f'],
    });
    expect(aether.disciplines).toEqual(['aether']);
    expect(aether.knownSpellIds).toContain('aet_force_bolt');
    expect(verdant.disciplines).toEqual(['verdant']);
    expect(verdant.knownSpellIds).toEqual(expect.arrayContaining(['ver_bloom', 'ver_briar', 'ver_bark']));
    expect(verdant.knownSpellIds).not.toContain('aet_force_bolt');
    expect(umbral.knownSpellIds).toEqual(expect.arrayContaining(['umb_shade', 'umb_hush', 'umb_night_eye']));
    expect(umbral.maxMp).toBeGreaterThan(0);
  });
});

describe('paced combat', () => {
  it('logs the attack roll and waits for enemy turns to be advanced', () => {
    let state = createNewGame(11, 1);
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
    state = beginCombat(state, ['rat'], 'wander', 'test_rat').state;
    expect(state.combat?.log.some((line) => line.startsWith('Turn order:'))).toBe(true);
    let guard = 0;
    let sawRoll = false;
    while (state.screen === 'combat' && !state.combat?.result && guard < 50) {
      guard += 1;
      const actor = state.combat!.queue[state.combat!.turnIndex];
      if (actor?.side === 'party') {
        const member = state.party.find((c) => c?.id === actor.id);
        if (member?.controller === 'ai' || !state.combat?.waitingActorId) {
          state = applyAction(state, { type: 'COMBAT_ADVANCE' }).state;
        } else {
          const target = state.combat!.enemies.find((e) => e.hp > 0);
          state = applyAction(state, target ? { type: 'COMBAT_ATTACK', targetId: target.id } : { type: 'COMBAT_DEFEND' }).state;
        }
      } else {
        state = applyAction(state, { type: 'COMBAT_ADVANCE' }).state;
      }
      if (state.combat?.detailLog.some((line) => line.includes('d20') || line.includes('Natural'))) sawRoll = true;
    }
    expect(sawRoll).toBe(true);
    expect(state.combat?.result?.kind === 'victory' || state.combat?.result?.kind === 'defeat').toBe(true);
    if (state.combat?.result?.kind === 'victory') {
      if (state.combat.result.coffer) expect(state.combat.result.gold).toBe(0);
      else expect(state.combat.result.gold).toBeGreaterThan(0);
      const purseBefore = state.gold;
      state = applyAction(state, { type: 'ACK_COMBAT' }).state;
      expect(state.gold).toBe(purseBefore);
      expect(['chest', 'loot']).toContain(state.screen);
    } else if (state.combat?.result?.kind === 'defeat') {
      state = applyAction(state, { type: 'ACK_COMBAT' }).state;
      expect(state.screen).toBe('town');
      expect(state.party[0]?.hp).toBeGreaterThan(0);
    }
  });
});
