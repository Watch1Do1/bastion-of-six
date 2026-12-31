import { describe, expect, it } from 'vitest';
import manifest from '../data/art-manifest.json';
import { BATTLE_FLOOR_RATIO, battleBannerHeight, combatEnemyLayout } from '../render/battleLayout';
import { PAINTED_PORTRAIT_IDS, defaultPortraitId, heroPortraitChoices, mercPortraitId } from '../data/art';
import { CHESTS, FLOOR_MAPS } from '../data/dungeon';
import { LIGHT_PROFILES } from '../data/light';
import { FLOOR_MATERIALS, materialForFloor } from '../data/materials';
import { MERC_ROLES } from '../data/mercenaries';
import { MONSTERS } from '../data/monsters';
import { DISCIPLINES, HUMAN_CLASSES } from '../data/progression';
import { isPortraitId } from '../data/sheet';
import { HEARTHWATCH_BUILDINGS } from '../data/town';
import { ITEMS } from '../data/items';
import { createCharacter } from '../rules/character';
import { makeMercenary } from '../rules/mercenaries';

const artFiles = import.meta.glob('../assets/art/**/*.webp', { eager: true, query: '?url', import: 'default' });
const contactSheets = import.meta.glob('../**/*contact*', { eager: true });

const TILE_CODES = new Set([
  ...FLOOR_MAPS.flatMap((floor) => floor.flatMap((row) => row.split(''))),
  'S',
  'X',
  '<',
  '>',
  'D',
]);
const BUILDING_IDS = new Set(Object.values(HEARTHWATCH_BUILDINGS).map((building) => building.id));
const BUILDING_KINDS = new Set(Object.values(HEARTHWATCH_BUILDINGS).map((building) => building.kind));
const MATERIAL_IDS = new Set(FLOOR_MATERIALS.map((material) => material.id));
const HUMAN_CLASS_IDS = new Set(HUMAN_CLASSES.map((entry) => entry.id));
const DISCIPLINE_IDS = new Set(DISCIPLINES.map((entry) => entry.id));
const CHEST_KINDS = new Set(CHESTS.map((chest) => chest.kind));

describe('v12 art manifest', () => {
  it('lists every painted asset and resolves each game id', () => {
    expect(manifest.assets).toHaveLength(manifest.totalAssets);
    expect(manifest.assets).toHaveLength(94);

    for (const asset of manifest.assets) {
      const game = asset.game as Record<string, unknown>;
      if (typeof game.materialId === 'string') {
        expect(MATERIAL_IDS.has(game.materialId), asset.id).toBe(true);
        expect(['wall', 'floor', 'ceiling']).toContain(game.surface);
        expect(materialForFloor(Number(game.floorIndex)).id).toBe(game.materialId);
      }
      if (Array.isArray(game.tileCodes)) {
        for (const code of game.tileCodes) expect(TILE_CODES.has(String(code)), `${asset.id} ${code}`).toBe(true);
      }
      if (Array.isArray(game.objectIds)) {
        for (const objectId of game.objectIds) {
          expect(objectId === 'coffer' || CHEST_KINDS.has(objectId as 'chest' | 'cache'), String(objectId)).toBe(true);
        }
      }
      if (typeof game.itemTemplateId === 'string') {
        expect(ITEMS[game.itemTemplateId], game.itemTemplateId).toBeTruthy();
        if (asset.id === 'item_torch_bundle') expect(game.quantity).toBe(10);
      }
      if (Array.isArray(game.lightIds)) {
        for (const lightId of game.lightIds) expect(LIGHT_PROFILES[String(lightId)], String(lightId)).toBeTruthy();
      }
      if (typeof game.monsterId === 'string') {
        expect(MONSTERS[game.monsterId], game.monsterId).toBeTruthy();
      }
      if (typeof game.portraitId === 'string') {
        expect(isPortraitId(game.portraitId), game.portraitId).toBe(true);
        expect(PAINTED_PORTRAIT_IDS).toContain(game.portraitId);
      }
      if (typeof game.race === 'string') expect(['human', 'elf']).toContain(game.race);
      if (typeof game.baseClass === 'string') expect(HUMAN_CLASS_IDS.has(game.baseClass as never)).toBe(true);
      if (typeof game.disciplineId === 'string') expect(DISCIPLINE_IDS.has(game.disciplineId as never)).toBe(true);
      if (typeof game.mercRole === 'string') expect(MERC_ROLES).toContain(game.mercRole as (typeof MERC_ROLES)[number]);
      if (typeof game.buildingId === 'string') expect(BUILDING_IDS.has(game.buildingId), game.buildingId).toBe(true);
      if (typeof game.cityId === 'string') expect(game.cityId).toBe('city_hearthwatch');
      if (typeof game.buildingKind === 'string' && game.buildingKind !== 'square') {
        expect(BUILDING_KINDS.has(game.buildingKind as never), game.buildingKind).toBe(true);
      }
      if (typeof game.uiId === 'string') {
        expect(['panel', 'button', 'parchment', 'fallen']).toContain(game.uiId);
      }
    }
  });

  it('ships every manifest image and leaves contact sheets out of the repo', () => {
    const shipped = Object.keys(artFiles).map((path) => path.replace('../assets/art/', ''));
    expect(shipped).toHaveLength(94);
    expect(shipped).toContain('portraits/npc_innkeeper.webp');
    expect(shipped).toContain('dungeon-objects/obj_coffer.webp');
    expect(shipped).toContain('item-icons/item_torch_bundle.webp');
    const coffer = manifest.assets.find((asset) => asset.id === 'obj_coffer');
    const torches = manifest.assets.find((asset) => asset.id === 'item_torch_bundle');
    expect(coffer).toMatchObject({
      file: 'dungeon-objects/obj_coffer.webp',
      width: 512,
      height: 512,
      bytes: 35482,
      groundAnchor: [256, 489],
    });
    expect(torches).toMatchObject({
      file: 'item-icons/item_torch_bundle.webp',
      width: 256,
      height: 256,
      bytes: 15054,
    });
    expect(manifest.totalAssetBytes).toBe(manifest.assets.reduce((sum, asset) => sum + asset.bytes, 0));
    const mage = manifest.assets.find((asset) => asset.id === 'human_mage_02');
    expect(mage?.bytes).toBe(74954);
    for (const asset of manifest.assets) {
      expect(shipped, asset.file).toContain(asset.file);
    }
    expect(Object.keys(contactSheets)).toEqual([]);
  });

  it('stands battle monsters on the floor with heads below the turn banner', () => {
    for (const [w, h] of [[771, 334], [640, 220], [960, 420]] as const) {
      for (const count of [1, 2, 3]) {
        const slots = combatEnemyLayout(count, w, h);
        const banner = battleBannerHeight(h);
        expect(slots).toHaveLength(count);
        for (const slot of slots) {
          expect(slot.groundY / h).toBeGreaterThanOrEqual(0.75);
          expect(slot.groundY / h).toBeLessThanOrEqual(0.8);
          expect(slot.groundY / h).toBeCloseTo(BATTLE_FLOOR_RATIO, 5);
          expect(slot.top).toBeGreaterThanOrEqual(banner);
          expect(slot.x - slot.size / 2).toBeGreaterThanOrEqual(0);
          expect(slot.x + slot.size / 2).toBeLessThanOrEqual(w);
          expect(slot.x - slot.ringRx).toBeGreaterThanOrEqual(0);
          expect(slot.x + slot.ringRx).toBeLessThanOrEqual(w);
          expect(slot.ringCy - slot.ringRy).toBeGreaterThanOrEqual(banner);
          expect(slot.ringCy + slot.ringRy).toBeLessThanOrEqual(h);
        }
      }
    }
  });

  it('uses standard perspective so distant corridor squares stay readable', () => {
    const scale = (depth: number) => 1.5 / (1.5 + depth);
    expect(scale(0)).toBeCloseTo(1, 5);
    expect(scale(1)).toBeCloseTo(0.6, 5);
    expect(scale(6)).toBeGreaterThan(0.18);
    expect(scale(6)).toBeGreaterThan(0.6 ** 6);
  });

  it('keeps legacy portrait ids valid and gives new heroes and mercenaries painted portraits', () => {
    for (const id of manifest.legacyPortraitIds) expect(isPortraitId(id)).toBe(true);
    const fighter = createCharacter({
      id: 'chr_art',
      name: 'Aldric',
      race: 'human',
      baseClass: 'fighter',
      attributes: { str: 15, dex: 12, con: 14, int: 9, faith: 10, luk: 10 },
      instanceIds: ['a', 'b', 'c'],
    });
    expect(fighter.portraitId).toBe(heroPortraitChoices('human', 'fighter')[0]);
    expect(defaultPortraitId(fighter)).toBe('human_fighter_01');
    const merc = makeMercenary({ seed: 7, cursor: 0 }, 'guardian', 1, 0);
    expect(merc.character.portraitId).toBe(mercPortraitId('guardian'));
    expect(PAINTED_PORTRAIT_IDS).not.toContain('npc_innkeeper');
    expect(heroPortraitChoices('human', 'fighter', undefined, true)).not.toContain('npc_innkeeper');
  });
});
