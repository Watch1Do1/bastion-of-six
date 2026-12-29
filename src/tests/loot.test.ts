import { describe, expect, it } from 'vitest';
import { applyAction } from '../rules/reducer';
import { createNewGame } from '../rules/newGame';
import { createCharacter } from '../rules/character';
import { characterAccuracy, characterDefense } from '../rules/derived';
import { LOOT_TABLES } from '../data/loot';
import { itemTemplate } from '../data/items';
import { HUMAN_CLASSES } from '../data/progression';
import { gearCompare } from '../rules/loot';

function delve(seed = 21) {
  let state = createNewGame(seed, 1);
  const fighter = createCharacter({
    id: 'chr_f',
    name: 'Aldric',
    race: 'human',
    baseClass: 'fighter',
    attributes: { str: 16, dex: 12, con: 14, int: 8, faith: 9, luk: 10 },
    instanceIds: ['s', 'l', 'b'],
  });
  const rogue = createCharacter({
    id: 'chr_r',
    name: 'Pim',
    race: 'human',
    baseClass: 'rogue',
    attributes: { str: 10, dex: 16, con: 12, int: 11, faith: 9, luk: 13 },
    instanceIds: ['d', 'h', 'bow'],
  });
  const mage = createCharacter({
    id: 'chr_m',
    name: 'Soren',
    race: 'human',
    baseClass: 'mage',
    attributes: { str: 9, dex: 12, con: 11, int: 16, faith: 10, luk: 10 },
    instanceIds: ['st', 'rb'],
  });
  state = applyAction(state, { type: 'ADD_CHARACTER', character: fighter }).state;
  state = applyAction(state, { type: 'ADD_CHARACTER', character: rogue }).state;
  state = applyAction(state, { type: 'ADD_CHARACTER', character: mage }).state;
  state = applyAction(state, { type: 'FINISH_CREATION', now: 2 }).state;
  state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
  return state;
}

describe('loot tables and economy', () => {
  it('keeps loot tables for each floor, monster category, chest, and cache', () => {
    expect(LOOT_TABLES.some((t) => t.id === 'combat_f1_vermin')).toBe(true);
    expect(LOOT_TABLES.some((t) => t.id === 'combat_f3_undead')).toBe(true);
    expect(LOOT_TABLES.some((t) => t.id === 'combat_boss')).toBe(true);
    expect(LOOT_TABLES.some((t) => t.id === 'chest_f1')).toBe(true);
    expect(LOOT_TABLES.some((t) => t.id === 'cache_f2')).toBe(true);
    expect(itemTemplate('wpn_fine_sword').accuracyMod).toBeGreaterThan(itemTemplate('wpn_short_sword').accuracyMod);
    expect(itemTemplate('arm_chain').baseValueGold).toBeGreaterThan(120);
    for (const klass of HUMAN_CLASSES.filter((c) => c.playable)) {
      expect(klass.blurb.length).toBeGreaterThan(12);
      expect(klass.promotions).toHaveLength(2);
    }
  });

  it('makes a fine blade change accuracy within the live combat numbers', () => {
    const fighter = createCharacter({
      id: 'chr_f',
      name: 'Aldric',
      race: 'human',
      baseClass: 'fighter',
      attributes: { str: 16, dex: 12, con: 14, int: 8, faith: 9, luk: 10 },
      instanceIds: ['s', 'l', 'b'],
    });
    const before = Math.round(characterAccuracy(fighter));
    const fine = { instanceId: 'fine1', templateId: 'wpn_fine_sword', isIdentified: true, quantity: 1 };
    fighter.inventory.push(fine);
    fighter.equipment.mainHand = fine.instanceId;
    expect(Math.round(characterAccuracy(fighter))).toBeGreaterThan(before);
    expect(characterDefense(fighter, 0)).toBeGreaterThan(10);
  });
});

describe('chests and spoils', () => {
  it('opens the floor chest as an encounter and logs a disarm roll', () => {
    let state = delve(7);
    state.dungeon!.x = 12;
    state.dungeon!.y = 2;
    state = applyAction(state, { type: 'OPEN_CHEST' }).state;
    expect(state.screen).toBe('chest');
    expect(state.chest?.trap).toBe('poisonNeedle');
    state = applyAction(state, { type: 'INSPECT_CHEST' }).state;
    state = applyAction(state, { type: 'DISARM_CHEST' }).state;
    expect(state.chest?.log.some((line) => line.includes('d20'))).toBe(true);
    if (state.chest && !state.chest.disarmed) {
      state.chest.disarmed = true;
    }
    state = applyAction(state, { type: 'OPEN_CHEST' }).state;
    expect(state.screen).toBe('loot');
    expect(state.loot?.phase).toBe('gold');
    state = applyAction(state, { type: 'LOOT_REVEAL_NEXT' }).state;
    while (state.loot && state.loot.phase !== 'assign') {
      state = applyAction(state, { type: 'LOOT_REVEAL_NEXT' }).state;
    }
    const item = state.loot!.items[0];
    state = applyAction(state, { type: 'LOOT_ASSIGN', instanceId: item.instanceId, characterId: 'chr_f' }).state;
    const purse = state.gold;
    state = applyAction(state, { type: 'LOOT_FINISH' }).state;
    expect(state.gold).toBeGreaterThan(purse);
    expect(state.screen).toBe('dungeon');
    expect(state.party[0]?.inventory.some((i) => i.instanceId === item.instanceId)).toBe(true);
  });

  it('hides a cache until search, then identifies an unknown blade', () => {
    let state = delve(11);
    state.dungeon!.x = 3;
    state.dungeon!.y = 9;
    const blocked = applyAction(state, { type: 'OPEN_CHEST' }).state;
    expect(blocked.screen).toBe('dungeon');
    state = applyAction(state, { type: 'SEARCH' }).state;
    expect(state.dungeon?.revealedCaches).toContain('cache_f1');
    state = applyAction(state, { type: 'OPEN_CHEST' }).state;
    expect(state.screen).toBe('chest');

    const mystery = { instanceId: 'unk1', templateId: 'wpn_fine_sword', isIdentified: false, quantity: 1 };
    state.party[2]!.inventory.push(mystery);
    const compare = gearCompare(state.party[0]!, 0, mystery);
    expect(compare.known).toBe(false);
    state = applyAction(state, {
      type: 'IDENTIFY_ITEM',
      characterId: 'chr_m',
      instanceId: 'unk1',
      method: 'spell',
      casterId: 'chr_m',
    }).state;
    expect(state.party[2]?.inventory.find((i) => i.instanceId === 'unk1')?.isIdentified).toBe(true);
    const known = gearCompare(state.party[0]!, 0, { ...mystery, isIdentified: true });
    expect(known.known).toBe(true);
    expect(known.lines.some((line) => line.includes('Accuracy'))).toBe(true);
  });
});
