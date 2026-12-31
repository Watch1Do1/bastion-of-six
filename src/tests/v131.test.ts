import { describe, expect, it } from 'vitest';
import { HONED_GLINTS, honedGlintFor, weaponArtId } from '../data/honedGlint';
import { ITEMS } from '../data/items';

describe('v13.1 honed glint anchors', () => {
  it('gives every weapon base a glint that stays on the 256px painting', () => {
    const weapons = Object.values(ITEMS).filter((item) => item.category === 'weapon');
    expect(weapons.length).toBeGreaterThan(8);
    for (const weapon of weapons) {
      const artId = weaponArtId(weapon.templateId);
      expect(artId, weapon.templateId).toBeTruthy();
      const strokes = honedGlintFor(weapon.templateId);
      expect(strokes.length, weapon.templateId).toBeGreaterThan(0);
      for (const stroke of strokes) {
        expect(stroke.points.length).toBeGreaterThan(1);
        for (const [x, y] of stroke.points) {
          expect(x).toBeGreaterThanOrEqual(0);
          expect(x).toBeLessThanOrEqual(256);
          expect(y).toBeGreaterThanOrEqual(0);
          expect(y).toBeLessThanOrEqual(256);
        }
      }
    }
  });

  it('puts the battleaxe glint on both heads, not down the haft', () => {
    const strokes = HONED_GLINTS.item_battleaxe;
    expect(strokes).toHaveLength(2);
    for (const stroke of strokes) {
      for (const [, y] of stroke.points) expect(y).toBeLessThan(120);
    }
    const generated = honedGlintFor('wpn_battleaxe', 'base_battleaxe');
    expect(generated).toEqual(strokes);
  });
});
