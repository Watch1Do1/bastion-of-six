/** Glint strokes in the 256px item painting. Each stroke follows a cutting edge or head. */
export interface HonedStroke {
  points: [number, number][];
  width: number;
}

export const HONED_GLINTS: Record<string, HonedStroke[]> = {
  item_dagger: [{ width: 3, points: [[206, 26], [184, 44], [160, 68], [138, 92], [120, 112]] }],
  item_short_sword: [{ width: 3, points: [[188, 26], [168, 50], [148, 76], [130, 102], [118, 122]] }],
  item_greatsword: [{ width: 3.5, points: [[210, 18], [186, 44], [160, 72], [136, 100], [110, 134]] }],
  item_saber: [{ width: 3, points: [[214, 18], [198, 44], [178, 74], [154, 106], [128, 136], [112, 152]] }],
  item_warden_blade: [{ width: 3, points: [[208, 18], [186, 44], [162, 74], [138, 104], [114, 138]] }],
  item_grave_blade: [{ width: 3, points: [[106, 118], [124, 140], [146, 166], [170, 192], [196, 216], [214, 232]] }],
  item_spear: [{ width: 3, points: [[194, 18], [176, 36], [160, 54], [152, 72]] }],
  item_battleaxe: [
    { width: 3.5, points: [[136, 14], [124, 26], [114, 42], [108, 60], [107, 76], [112, 88]] },
    { width: 3.5, points: [[188, 20], [190, 38], [210, 52], [232, 58], [226, 76], [216, 94], [204, 110]] },
  ],
  item_mace: [{ width: 4, points: [[152, 28], [172, 36], [188, 50], [176, 64]] }],
  item_shortbow: [{ width: 3, points: [[148, 18], [158, 52], [162, 88], [154, 128], [136, 168], [116, 204]] }],
  item_wand: [{ width: 3, points: [[148, 32], [160, 42], [156, 58]] }],
  item_staff: [{ width: 3, points: [[206, 20], [192, 38], [180, 56]] }],
  item_sling: [{ width: 3, points: [[92, 72], [118, 92], [148, 100], [168, 82]] }],
};

const TEMPLATE_ART: Record<string, string> = {
  wpn_dagger: 'item_dagger',
  wpn_short_sword: 'item_short_sword',
  wpn_fine_sword: 'item_short_sword',
  wpn_mace: 'item_mace',
  wpn_spear: 'item_spear',
  wpn_fine_spear: 'item_spear',
  wpn_greatsword: 'item_greatsword',
  wpn_battleaxe: 'item_battleaxe',
  wpn_shortbow: 'item_shortbow',
  wpn_wand: 'item_wand',
  wpn_staff: 'item_staff',
  wpn_sling: 'item_sling',
  wpn_ossuary_saber: 'item_saber',
  wpn_warden_blade: 'item_warden_blade',
  wpn_grave_kissed: 'item_grave_blade',
  base_dagger: 'item_dagger',
  base_sword: 'item_short_sword',
  base_mace: 'item_mace',
  base_spear: 'item_spear',
  base_greatsword: 'item_greatsword',
  base_battleaxe: 'item_battleaxe',
  base_bow: 'item_shortbow',
  base_wand: 'item_wand',
};

export function weaponArtId(templateId: string, baseId?: string): string | undefined {
  if (baseId && TEMPLATE_ART[baseId]) return TEMPLATE_ART[baseId];
  return TEMPLATE_ART[templateId];
}

export function honedGlintFor(templateId: string, baseId?: string): HonedStroke[] {
  const artId = weaponArtId(templateId, baseId);
  return artId ? (HONED_GLINTS[artId] ?? []) : [];
}
