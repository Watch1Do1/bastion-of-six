import { describe, expect, it } from 'vitest';
import { SPELL_BOOK_TABS, SPELL_ROLE_ORDER, SPELLS, playableSpells } from '../data/spells';
import { applyAction } from '../rules/reducer';
import { createNewGame } from '../rules/newGame';
import { createCharacter } from '../rules/character';
import { beginCombat } from '../rules/combat';
import { createDungeonRun } from '../rules/explore';
import type { GameState } from '../rules/types';

function mageReady(): GameState {
  let state = createNewGame(44, 1);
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
  return state;
}

describe('spell book roles and quick slots', () => {
  it('keeps every spell in the fixed role order', () => {
    expect([...SPELL_ROLE_ORDER]).toEqual([
      'Damage',
      'Holy',
      'Control',
      'Debuff',
      'Healing',
      'Cure',
      'Protection',
      'Ward',
      'Light',
      'Detection',
      'Lore',
      'Spatial',
    ]);
    for (const spell of Object.values(SPELLS)) {
      expect(SPELL_ROLE_ORDER).toContain(spell.role);
    }
    expect(playableSpells().every((spell) => SPELL_ROLE_ORDER.includes(spell.role as (typeof SPELL_ROLE_ORDER)[number]))).toBe(true);
    expect(SPELL_BOOK_TABS.map((tab) => tab.id)).toEqual(['Attack', 'Control', 'Restore', 'Guard', 'Explore']);
    const grouped = SPELL_BOOK_TABS.flatMap((tab) => [...tab.roles]);
    expect([...grouped].sort()).toEqual([...SPELL_ROLE_ORDER].sort());
  });

  it('lets quick slots change in the dungeon and refuses the same change in combat', () => {
    let state = mageReady();
    state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
    state.dungeon = createDungeonRun();
    const before = state.party[0]?.combatQuickSlots[0] ?? null;
    state = applyAction(state, {
      type: 'SET_QUICK_SLOT',
      characterId: 'chr_m',
      mode: 'combat',
      index: 0,
      spellId: 'mag_firebolt',
    }).state;
    expect(state.party[0]?.combatQuickSlots[0]).toBe('mag_firebolt');

    state = beginCombat(state, ['rat'], 'wander', 'book_rat').state;
    expect(state.screen).toBe('combat');
    state = applyAction(state, {
      type: 'SET_QUICK_SLOT',
      characterId: 'chr_m',
      mode: 'combat',
      index: 0,
      spellId: null,
    }).state;
    expect(state.party[0]?.combatQuickSlots[0]).toBe('mag_firebolt');
    expect(state.log.some((line) => line.text.includes('outside combat'))).toBe(true);
    expect(before === 'mag_firebolt' || state.party[0]?.knownSpellIds.includes('mag_firebolt')).toBe(true);
  });
});
