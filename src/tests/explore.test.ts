import { describe, expect, it } from 'vitest';
import { applyAction } from '../rules/reducer';
import { createNewGame } from '../rules/newGame';
import { createCharacter } from '../rules/character';
import { isWalkable } from '../rules/explore';
import { FLOOR_MAPS, SECRET_DOORS } from '../data/dungeon';

function partyState() {
  let state = createNewGame(99, 1);
  const hero = createCharacter({
    id: 'chr_f',
    name: 'Aldric',
    race: 'human',
    baseClass: 'fighter',
    attributes: { str: 16, dex: 12, con: 14, int: 8, faith: 9, luk: 10 },
    instanceIds: ['s', 'l', 'b'],
  });
  const mage = createCharacter({
    id: 'chr_m',
    name: 'Soren',
    race: 'human',
    baseClass: 'mage',
    attributes: { str: 9, dex: 12, con: 11, int: 16, faith: 10, luk: 10 },
    instanceIds: ['st', 'rb'],
  });
  state = applyAction(state, { type: 'ADD_CHARACTER', character: hero }).state;
  state = applyAction(state, { type: 'ADD_CHARACTER', character: mage }).state;
  state = applyAction(state, { type: 'FINISH_CREATION', now: 2 }).state;
  state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
  return state;
}

describe('dungeon maps', () => {
  it('authors three 16x16 floors with a secret door, two trap types, stairs, and a boss', () => {
    expect(FLOOR_MAPS).toHaveLength(3);
    for (const floor of FLOOR_MAPS) {
      expect(floor).toHaveLength(16);
      expect(floor.every((row) => row.length === 16)).toBe(true);
    }
    expect(SECRET_DOORS.length).toBeGreaterThanOrEqual(1);
    expect(FLOOR_MAPS[0].join('')).toContain('T');
    expect(FLOOR_MAPS[1].join('')).toContain('P');
    expect(FLOOR_MAPS[2].join('')).toContain('B');
    expect(FLOOR_MAPS[0].join('')).toContain('>');
    expect(FLOOR_MAPS[0].join('')).toContain('S');
    expect(FLOOR_MAPS[1].join('')).toContain('<');
    expect(FLOOR_MAPS[1].join('')).toContain('>');
    expect(FLOOR_MAPS[2].join('')).toContain('<');
  });

  it('reveals the entrance neighborhood as soon as the company enters', () => {
    const state = partyState();
    const run = state.dungeon!;
    const revealed = run.revealed[0];
    expect(revealed[run.y][run.x]).toBe(true);
    expect(revealed[run.y][run.x + 1]).toBe(true);
  });

  it('blocks movement into walls and lets the party step forward from the entrance', () => {
    let state = partyState();
    const run = state.dungeon!;
    expect(isWalkable(run, 0, run.x, run.y)).toBe(true);
    const blocked = applyAction(state, { type: 'MOVE', dir: 'back', now: 10 }).state;
    expect(blocked.dungeon?.x).toBe(run.x);
    state = applyAction(state, { type: 'MOVE', dir: 'forward', now: 400 }).state;
    expect(state.dungeon?.x).toBe(run.x + 1);
  });

  it('keeps a secret door closed until Detect reveals it', () => {
    const state = partyState();
    const run = state.dungeon!;
    expect(isWalkable(run, 0, 11, 8)).toBe(false);
    const detected = applyAction(state, {
      type: 'CAST_EXPLORE',
      casterId: 'chr_m',
      spellId: 'mag_detect',
    }).state;
    expect(detected.dungeon!.detectUntilStep).toBeGreaterThanOrEqual(detected.dungeon!.steps);
  });

  it('lets utility casts and item use happen without blocking or moving the party', () => {
    let state = partyState();
    const start = { x: state.dungeon!.x, y: state.dungeon!.y, facing: state.dungeon!.facing };
    state = applyAction(state, { type: 'CAST_EXPLORE', casterId: 'chr_m', spellId: 'mag_light' }).state;
    expect(state.dungeon?.x).toBe(start.x);
    expect(state.dungeon?.y).toBe(start.y);
    expect(state.dungeon?.facing).toBe(start.facing);
    expect(state.screen).toBe('dungeon');
    state = applyAction(state, { type: 'MOVE', dir: 'forward', now: 800 }).state;
    expect(state.dungeon?.x).toBe(start.x + 1);
    const potion = state.party[0]?.inventory.find((i) => i.templateId === 'con_potion');
    expect(potion).toBeTruthy();
    const beforeItem = { x: state.dungeon!.x, y: state.dungeon!.y };
    state = applyAction(state, {
      type: 'USE_ITEM',
      characterId: 'chr_f',
      instanceId: potion!.instanceId,
      targetId: 'chr_f',
    }).state;
    expect(state.dungeon?.x).toBe(beforeItem.x);
    expect(state.dungeon?.y).toBe(beforeItem.y);
    state = applyAction(state, { type: 'MOVE', dir: 'forward', now: 1400 }).state;
    expect(state.dungeon?.x).toBe(beforeItem.x + 1);
  });

  it('asks before leaving a stair or the Hearthwatch exit, and never auto-changes floors', () => {
    let state = partyState();
    expect(state.pendingTransition).toBeNull();
    state.dungeon!.x = 8;
    state.dungeon!.y = 12;
    state.dungeon!.facing = 2;
    state = applyAction(state, { type: 'MOVE', dir: 'forward', now: 2000 }).state;
    expect(state.dungeon?.floorIndex).toBe(0);
    expect(state.pendingTransition?.kind).toBe('descend');
    expect(state.pendingTransition?.prompt).toBe('Descend?');
    state = applyAction(state, { type: 'CANCEL_TRANSITION' }).state;
    expect(state.dungeon?.y).toBe(13);
    expect(state.pendingTransition).toBeNull();
    state = applyAction(state, { type: 'REOPEN_TRANSITION' }).state;
    state = applyAction(state, { type: 'CONFIRM_TRANSITION', now: 2100 }).state;
    expect(state.dungeon?.floorIndex).toBe(1);
    expect(state.pendingTransition).toBeNull();
    state.dungeon!.facing = 0;
    state = applyAction(state, { type: 'MOVE', dir: 'forward', now: 2500 }).state;
    expect(state.dungeon?.floorIndex).toBe(1);
    state.dungeon!.x = 1;
    state.dungeon!.y = 1;
    state = applyAction(state, { type: 'REOPEN_TRANSITION' }).state;
    expect(state.pendingTransition?.prompt).toBe('Ascend?');
    state = applyAction(state, { type: 'CONFIRM_TRANSITION', now: 2600 }).state;
    expect(state.dungeon?.floorIndex).toBe(0);
    state.dungeon!.x = 1;
    state.dungeon!.y = 2;
    state.dungeon!.facing = 0;
    state = applyAction(state, { type: 'MOVE', dir: 'forward', now: 3000 }).state;
    expect(state.screen).toBe('dungeon');
    expect(state.pendingTransition?.prompt).toBe('Return to Hearthwatch?');
    state = applyAction(state, { type: 'CONFIRM_TRANSITION', now: 3100 }).state;
    expect(state.screen).toBe('town');
  });

  it('can walk the stair round trip down to floor 3 and back', () => {
    let state = partyState();
    const go = (floor: number, x: number, y: number, facing: 0 | 1 | 2 | 3, now: number) => {
      state.dungeon!.floorIndex = floor;
      state.dungeon!.x = x;
      state.dungeon!.y = y;
      state.dungeon!.facing = facing;
      state = applyAction(state, { type: 'MOVE', dir: 'forward', now }).state;
      expect(state.pendingTransition).toBeTruthy();
      state = applyAction(state, { type: 'CONFIRM_TRANSITION', now: now + 1 }).state;
    };
    go(0, 8, 12, 2, 4000);
    expect(state.dungeon?.floorIndex).toBe(1);
    go(1, 13, 12, 2, 4100);
    expect(state.dungeon?.floorIndex).toBe(2);
    state = applyAction(state, { type: 'REOPEN_TRANSITION' }).state;
    expect(state.pendingTransition?.kind).toBe('ascend');
    state = applyAction(state, { type: 'CONFIRM_TRANSITION', now: 4200 }).state;
    expect(state.dungeon?.floorIndex).toBe(1);
    state.dungeon!.x = 1;
    state.dungeon!.y = 1;
    state = applyAction(state, { type: 'REOPEN_TRANSITION' }).state;
    expect(state.pendingTransition?.kind).toBe('ascend');
    state = applyAction(state, { type: 'CONFIRM_TRANSITION', now: 4300 }).state;
    expect(state.dungeon?.floorIndex).toBe(0);
  });
});

