import { describe, expect, it } from 'vitest';
import { GILDED_FLAGON, TAVERNS } from '../data/town';
import { applyAction } from '../rules/reducer';
import { createNewGame } from '../rules/newGame';
import { createCharacter } from '../rules/character';
import { adjacentSlots } from '../rules/types';

function townState() {
  let state = createNewGame(5, 1);
  const a = createCharacter({
    id: 'chr_a',
    name: 'Aldric',
    race: 'human',
    baseClass: 'fighter',
    attributes: { str: 15, dex: 12, con: 14, int: 9, faith: 10, luk: 11 },
    instanceIds: ['a1', 'a2', 'a3'],
  });
  state = applyAction(state, { type: 'ADD_CHARACTER', character: a, slotIndex: 0 }).state;
  state = applyAction(state, { type: 'FINISH_CREATION', now: 2 }).state;
  return state;
}

describe('party slots and tavern', () => {
  it('keeps a fixed six-slot marching order with the hero as leader', () => {
    const state = townState();
    expect(state.party).toHaveLength(6);
    expect(state.party[0]?.name).toBe('Aldric');
    expect(state.party[0]?.controller).toBe('player');
    expect(state.heroes).toHaveLength(1);
    expect(adjacentSlots(4)).toEqual([1, 3, 5]);
  });

  it('seats the hero at The Gilded Flagon and serves a meal', () => {
    let state = townState();
    state = applyAction(state, { type: 'ENTER_BUILDING', building: 'tavern' }).state;
    expect(state.tavernGuestId).toBe('chr_a');
    state = applyAction(state, { type: 'TAVERN_MEAL', mealId: 'drink_ossuary_stout' }).state;
    expect(state.party[0]?.activeMealBuff?.name).toBe('Ossuary Dark Stout');
    expect(state.party[0]?.activeMealBuff?.remainingExpeditions).toBe(1);
  });

  it('stores The Gilded Flagon as a named tavern with drinks and food', () => {
    expect(TAVERNS[GILDED_FLAGON.id].name).toBe('The Gilded Flagon');
    expect(GILDED_FLAGON.menu.length).toBeGreaterThanOrEqual(8);
    expect(GILDED_FLAGON.menu.some((i) => i.kind === 'drink')).toBe(true);
    expect(GILDED_FLAGON.menu.some((i) => i.kind === 'food')).toBe(true);
    for (const item of GILDED_FLAGON.menu) {
      expect(item.flavor.length).toBeGreaterThan(20);
      expect(item.aftertaste.length).toBeGreaterThan(10);
      expect(item.flavor.toLowerCase()).not.toContain('+1');
      expect(item.flavor.toLowerCase()).not.toContain('accuracy');
    }
  });
});
