import { describe, expect, it } from 'vitest';
import { applyAction } from '../rules/reducer';
import { createNewGame } from '../rules/newGame';
import { createCharacter } from '../rules/character';
import { beginCombat, settleCombat } from '../rules/combat';
import { createDungeonRun } from '../rules/explore';
import { chestHeldGold, chestHeldItems, victorySpoilsView } from '../rules/loot';
import { equippedTag, inventoryWithEquippedFirst } from '../rules/equip';
import { itemLabel } from '../rules/gear';
import { stairsArtId, stairsFaceCamera } from '../data/dungeon';
import { artUrl, setArtImageOverride } from '../render/artAssets';
import { drawCorridorView } from '../render/corridorView';
import type { GameState } from '../rules/types';

function company(seed = 81): GameState {
  let state = createNewGame(seed, 1);
  const hero = createCharacter({
    id: 'chr_hero',
    name: 'Borat',
    race: 'human',
    baseClass: 'fighter',
    attributes: { str: 16, dex: 14, con: 14, int: 9, faith: 10, luk: 12 },
    instanceIds: ['a', 'b', 'c', 'd'],
  });
  state = applyAction(state, { type: 'ADD_CHARACTER', character: hero }).state;
  state = applyAction(state, { type: 'FINISH_CREATION', now: 2 }).state;
  state = applyAction(state, { type: 'CLAIM_STARTERS' }).state;
  state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
  state.dungeon = createDungeonRun();
  return state;
}

function winBoss(seed: number): GameState {
  let state = company(seed);
  state.dungeon!.floorIndex = 2;
  state = beginCombat(state, ['boss_warden'], 'boss', `boss_${seed}`).state;
  for (const enemy of state.combat!.enemies) enemy.hp = 0;
  state = settleCombat(state, []).state;
  return state;
}

function spoken(state: GameState): string {
  return [
    ...(state.combat?.log ?? []),
    ...state.log.map((entry) => entry.text),
    ...(state.chest?.log ?? []),
    ...victorySpoilsView(state).lines,
  ].join('\n');
}

function recordingContext() {
  const drawn: string[] = [];
  const gradient = { addColorStop() {} };
  const ctx = new Proxy(
    {
      canvas: { width: 640, height: 360 },
      drawImage(image: { artId?: string }) {
        if (image?.artId) drawn.push(image.artId);
      },
      createRadialGradient() {
        return gradient;
      },
      measureText() {
        return { width: 0 };
      },
    },
    {
      get(target, prop, receiver) {
        if (prop in target) return Reflect.get(target, prop, receiver);
        return () => undefined;
      },
      set(target, prop, value, receiver) {
        return Reflect.set(target, prop, value, receiver);
      },
    },
  );
  return { ctx: ctx as unknown as CanvasRenderingContext2D, drawn };
}

describe('v12.8 coffer victory', () => {
  it('hides coffer contents until opened and keeps the same roll', () => {
    let state = winBoss(19);
    expect(state.combat?.result?.kind).toBe('victory');
    expect(state.combat?.result?.coffer).toBe(true);
    expect(state.combat?.result?.gold).toBe(0);
    expect(state.loot).toBeNull();
    expect(state.chest?.gold).toBe(0);
    expect(state.chest?.items).toEqual([]);
    const sealedItems = chestHeldItems(state.chest!);
    const sealedGold = chestHeldGold(state.chest!);
    expect(sealedGold).toBeGreaterThan(0);
    expect(sealedItems.length).toBeGreaterThan(0);

    const before = spoken(state);
    expect(before).not.toMatch(/nothing else/i);
    expect(before).not.toMatch(/no extra goods/i);
    expect(before).not.toContain(`${sealedGold} gold`);
    for (const item of sealedItems) expect(before).not.toContain(itemLabel(item));
    expect(victorySpoilsView(state).lines).toEqual(['A coffer was left behind']);
    expect(victorySpoilsView(state).gold).toBeNull();
    expect(state.combat?.log.some((line) => line.includes('A purse can be counted'))).toBe(false);

    const again = structuredClone(state);
    const held = chestHeldItems(again.chest!);
    expect(held.map((item) => item.instanceId)).toEqual(sealedItems.map((item) => item.instanceId));

    state = applyAction(state, { type: 'ACK_COMBAT' }).state;
    expect(state.screen).toBe('chest');
    expect(state.chest?.items).toEqual([]);
    expect(chestHeldItems(state.chest!).map((item) => item.instanceId)).toEqual(sealedItems.map((item) => item.instanceId));
    const chestTalk = [...(state.chest?.log ?? []), ...state.log.map((entry) => entry.text)].join('\n');
    expect(chestTalk).not.toMatch(/nothing else/i);
    for (const item of sealedItems) expect(chestTalk).not.toContain(itemLabel(item));

    state.chest!.locked = false;
    state.chest!.unlocked = true;
    state.chest!.disarmed = true;
    state.chest!.trap = null;
    state = applyAction(state, { type: 'OPEN_CHEST', characterId: 'chr_hero' }).state;
    expect(state.screen).toBe('loot');
    expect(state.loot?.gold).toBe(sealedGold);
    expect(state.loot?.items.map((item) => item.instanceId)).toEqual(sealedItems.map((item) => item.instanceId));
  });

  it('names only the purse when no coffer is left', () => {
    let found: GameState | null = null;
    for (let seed = 1; seed <= 40 && !found; seed++) {
      let state = company(seed * 3);
      state = beginCombat(state, ['rat'], 'wander', `rat_${seed}`).state;
      for (const enemy of state.combat!.enemies) enemy.hp = 0;
      state = settleCombat(state, []).state;
      if (state.combat?.result?.kind === 'victory' && !state.combat.result.coffer) found = state;
    }
    expect(found).toBeTruthy();
    const state = found!;
    expect(state.combat?.log.some((line) => line.includes('A purse can be counted'))).toBe(true);
    expect(victorySpoilsView(state).coffer).toBe(false);
    expect(victorySpoilsView(state).gold).toBeNull();
    expect(victorySpoilsView(state).lines).toEqual(['A purse can be counted']);
    expect(spoken(state)).not.toMatch(/nothing else was found/i);
    expect(spoken(state)).not.toContain(`${state.loot?.gold} gold`);
  });
});

describe('v12.8 stairs art', () => {
  it('draws the stairs image only when facing the stairs side', () => {
    expect(stairsArtId(0, 'S')).toBe('exit_hearthwatch');
    expect(stairsArtId(1, '<')).toBe('stairs_up');
    expect(stairsArtId(0, '>')).toBe('stairs_down');
    expect(artUrl('exit_hearthwatch')).toBeTruthy();
    expect(artUrl('stairs_up')).toBeTruthy();
    expect(artUrl('stairs_down')).toBeTruthy();

    const stairsIds = new Set(['exit_hearthwatch', 'stairs_up', 'stairs_down']);
    setArtImageOverride((id) => {
      if (!stairsIds.has(id)) return null;
      return { artId: id, complete: true, naturalWidth: 96, naturalHeight: 128, src: id } as unknown as HTMLImageElement;
    });
    try {
      const state = company(4);
      state.dungeon!.x = 1;
      state.dungeon!.y = 1;
      state.dungeon!.facing = 0;
      state.dungeon!.lightKind = 'mag_light';
      state.dungeon!.lightUntilStep = 999;
      expect(stairsFaceCamera(0, 1, 1, 0)).toBe(true);
      const facing = recordingContext();
      drawCorridorView(facing.ctx, state, 0, true);
      expect(facing.drawn).toContain('exit_hearthwatch');

      state.dungeon!.facing = 1;
      const away = recordingContext();
      drawCorridorView(away.ctx, state, 0, true);
      expect(away.drawn).not.toContain('exit_hearthwatch');
      expect(away.drawn).not.toContain('stairs_up');
    } finally {
      setArtImageOverride(null);
    }
  });
});

describe('v12.8 equipped gear', () => {
  it('marks a two-handed equip, stows the old hands, and sorts worn gear first', () => {
    let state = company(12);
    state.screen = 'town';
    state.dungeon = null;
    const hero = state.party[0]!;
    hero.inventory.push({
      instanceId: 'great',
      templateId: 'wpn_greatsword',
      isIdentified: true,
      quantity: 1,
      generated: {
        baseId: 'base_greatsword',
        name: 'True-Edged Greatsword of Vigor',
        unidentifiedName: 'Unknown Great Blade',
        category: 'weapon',
        rarity: 'fine',
        itemLevel: 2,
        reach: 'frontOnly',
        damageMin: 4,
        damageMax: 11,
        accuracyMod: 1,
        defenseMod: 0,
        hpBonus: 0,
        mpBonus: 0,
        poisonResist: 0,
        cursed: false,
        valueGold: 160,
        affixes: [],
      },
    });
    state.party[0] = hero;
    state = applyAction(state, { type: 'EQUIP', characterId: hero.id, instanceId: 'great' }).state;
    const worn = state.party[0]!;
    expect(worn.equipment.mainHand).toBe('great');
    expect(worn.equipment.offHand).toBeUndefined();
    expect(equippedTag(worn, 'great')).toBe('Both hands');
    expect(inventoryWithEquippedFirst(worn)[0]?.instanceId).toBe('great');
    expect(state.equipSwapNote?.text).toBe('True-Edged Greatsword of Vigor takes both hands. Short Sword and Buckler stowed.');
  });
});
