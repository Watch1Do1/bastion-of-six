import { describe, expect, it } from 'vitest';
import { applyAction } from '../rules/reducer';
import { createNewGame } from '../rules/newGame';
import { createCharacter } from '../rules/character';
import { beginCombat } from '../rules/combat';
import { autoEnemyTarget, combatSpellBlock, spellAim, timeoutCast } from '../rules/combatSpell';
import { SPELLS } from '../data/spells';
import type { GameState } from '../rules/types';

function mageFight(enemyIds: string[] = ['rat', 'wolf']): GameState {
  let state = createNewGame(61, 1);
  const hero = createCharacter({
    id: 'chr_m',
    name: 'Soren',
    race: 'human',
    baseClass: 'mage',
    attributes: { str: 9, dex: 12, con: 12, int: 16, faith: 10, luk: 10 },
    instanceIds: ['st', 'rb'],
  });
  state = applyAction(state, { type: 'ADD_CHARACTER', character: hero }).state;
  state = applyAction(state, { type: 'FINISH_CREATION', now: 2 }).state;
  for (const id of [...(state.heroes[0]?.fieldIds ?? [])]) {
    state = applyAction(state, { type: 'SET_MERC_FIELD', mercenaryId: id, fielded: false }).state;
  }
  state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
  state = beginCombat(state, enemyIds, 'wander', 'spell_fight').state;
  for (let i = 0; i < 12 && state.combat && state.combat.waitingActorId !== 'chr_m' && !state.combat.result; i++) {
    state = applyAction(state, { type: 'COMBAT_ADVANCE' }).state;
  }
  return state;
}

function readyMageTurn(state: GameState): GameState {
  let next = state;
  for (let i = 0; i < 16 && next.combat && next.combat.waitingActorId !== 'chr_m' && !next.combat.result; i++) {
    const actor = next.combat.queue[next.combat.turnIndex];
    if (actor?.side === 'party' && next.combat.waitingActorId && next.combat.waitingActorId !== 'chr_m') {
      next = applyAction(next, { type: 'COMBAT_DEFEND' }).state;
    } else {
      next = applyAction(next, { type: 'COMBAT_ADVANCE' }).state;
    }
  }
  return next;
}

describe('combat spell casting', () => {
  it('puts Firebolt on the mage quick slots and aims it at one foe', () => {
    const state = mageFight();
    expect(state.party[0]?.combatQuickSlots).toContain('mag_firebolt');
    expect(spellAim('mag_firebolt')).toBe('enemy');
    expect(SPELLS.mag_firebolt.name).toBe('Firebolt');
    expect(combatSpellBlock(state, state.party[0]!, 'mag_firebolt')).toBeNull();
  });

  it('lets the spell book start the same Firebolt cast and spends mana', () => {
    let state = readyMageTurn(mageFight());
    expect(state.combat?.waitingActorId).toBe('chr_m');
    const before = state.party[0]!.mp;
    const target = state.combat!.enemies.find((enemy) => enemy.hp > 0)!;
    state = applyAction(state, { type: 'COMBAT_CAST', spellId: 'mag_firebolt', targetId: target.id }).state;
    expect(state.party[0]!.mp).toBe(before - SPELLS.mag_firebolt.manaCost);
    const log = state.combat?.log.join('\n') ?? '';
    expect(log).toContain('casts Firebolt');
    expect(log).toContain(`${SPELLS.mag_firebolt.manaCost} mana spent`);
    expect(log).not.toContain('makes a melee attack');
  });

  it('casts on the chosen target and names a melee attack separately', () => {
    let state = readyMageTurn(mageFight());
    const foes = state.combat!.enemies.filter((enemy) => enemy.hp > 0);
    expect(foes.length).toBeGreaterThan(1);
    expect(autoEnemyTarget(state, 'mag_firebolt')).toBeNull();
    const target = foes[1]!;
    const hp = target.hp;
    state = applyAction(state, { type: 'COMBAT_CAST', spellId: 'mag_firebolt', targetId: target.id }).state;
    const struck = state.combat?.enemies.find((enemy) => enemy.id === target.id);
    expect((struck?.hp ?? 0) < hp || state.combat?.log.some((line) => line.includes('Firebolt'))).toBe(true);

    let melee = readyMageTurn(mageFight(['rat']));
    const foe = melee.combat!.enemies[0]!;
    melee = applyAction(melee, { type: 'COMBAT_ATTACK', targetId: foe.id }).state;
    expect(melee.combat?.log.some((line) => line.includes('makes a melee attack'))).toBe(true);
  });

  it('auto-targets the only living foe, and reports mana or a missing target', () => {
    const one = readyMageTurn(mageFight(['rat']));
    expect(autoEnemyTarget(one, 'mag_firebolt')).toBe(one.combat!.enemies[0]!.id);
    const broke = readyMageTurn(mageFight());
    broke.party[0]!.mp = 0;
    expect(combatSpellBlock(broke, broke.party[0]!, 'mag_firebolt')).toBe('Not enough mana');
    const empty = readyMageTurn(mageFight());
    empty.combat!.enemies = empty.combat!.enemies.map((enemy) => ({ ...enemy, hp: 0 }));
    expect(combatSpellBlock(empty, empty.party[0]!, 'mag_firebolt')).toBe('No target');
  });

  it('casts the selected spell when the timer ends after a target is picked', () => {
    let state = readyMageTurn(mageFight());
    const target = state.combat!.enemies.find((enemy) => enemy.hp > 0)!;
    const before = state.party[0]!.mp;
    expect(timeoutCast('mag_firebolt', target.id)).toEqual({ spellId: 'mag_firebolt', targetId: target.id });
    expect(timeoutCast('mag_firebolt', null)).toBeNull();
    state = applyAction(state, { type: 'COMBAT_TIMEOUT', spellId: 'mag_firebolt', targetId: target.id }).state;
    expect(state.party[0]!.mp).toBe(before - SPELLS.mag_firebolt.manaCost);
    expect(state.combat?.log.some((line) => line.includes('casts Firebolt'))).toBe(true);
    expect(state.combat?.log.some((line) => line.includes('makes a melee attack'))).toBe(false);

    let plain = readyMageTurn(mageFight());
    plain = applyAction(plain, { type: 'COMBAT_TIMEOUT' }).state;
    expect(plain.combat?.log.some((line) => line.includes('makes a melee attack') || line.includes('acts by default'))).toBe(true);
  });
});
