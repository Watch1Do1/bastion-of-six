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
  const b = createCharacter({
    id: 'chr_b',
    name: 'Mira',
    race: 'human',
    baseClass: 'cleric',
    attributes: { str: 10, dex: 11, con: 12, int: 10, faith: 16, luk: 10 },
    instanceIds: ['b1', 'b2'],
  });
  state = applyAction(state, { type: 'ADD_CHARACTER', character: a, slotIndex: 0 }).state;
  state = applyAction(state, { type: 'ADD_CHARACTER', character: b, slotIndex: 4 }).state;
  state = applyAction(state, { type: 'FINISH_CREATION', now: 2 }).state;
  return state;
}

describe('party slots and tavern', () => {
  it('keeps a fixed six-slot marching order with empty slots', () => {
    const state = townState();
    expect(state.party).toHaveLength(6);
    expect(state.party[0]?.name).toBe('Aldric');
    expect(state.party[4]?.name).toBe('Mira');
    expect(state.party[1]).toBeNull();
    expect(adjacentSlots(4)).toEqual([3, 5]);
  });

  it('lets only one character enter The Gilded Flagon and receive a meal', () => {
    let state = townState();
    state = applyAction(state, { type: 'ENTER_BUILDING', building: 'tavern' }).state;
    expect(state.tavernGuestId).toBeNull();
    state = applyAction(state, { type: 'TAVERN_ENTER', characterId: 'chr_b' }).state;
    expect(state.tavernGuestId).toBe('chr_b');
    state = applyAction(state, { type: 'TAVERN_MEAL', mealId: 'drink_ossuary_stout' }).state;
    expect(state.party[4]?.activeMealBuff?.name).toBe('Ossuary Dark Stout');
    expect(state.party[4]?.activeMealBuff?.remainingExpeditions).toBe(1);
    expect(state.party[0]?.activeMealBuff).toBeNull();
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
