const modules = import.meta.glob<string>('../assets/art/**/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
});

const urls = new Map<string, string>();
for (const [path, url] of Object.entries(modules)) {
  const file = path.split('/').pop() ?? '';
  urls.set(file.replace(/\.webp$/, ''), url);
}

const images = new Map<string, HTMLImageElement>();
const loading = new Set<string>();
let imageOverride: ((id: string) => HTMLImageElement | null) | null = null;

/** Test seam so a render check can supply a loaded image without a browser decode. */
export function setArtImageOverride(fn: ((id: string) => HTMLImageElement | null) | null): void {
  imageOverride = fn;
}

export type ArtGroup = 'common' | 'town' | 'dungeon';

const GROUPS: Record<ArtGroup, string[]> = {
  common: [
    'panel_wood',
    'button_brass',
    'button_brass_hover',
    'button_brass_pressed',
    'parchment',
    'fallen_overlay',
    'human_fighter_01',
    'human_fighter_02',
    'human_cleric_01',
    'human_cleric_02',
    'human_mage_01',
    'human_mage_02',
    'human_rogue_01',
    'human_rogue_02',
    'elf_aether_01',
    'elf_aether_02',
    'elf_verdant_01',
    'elf_verdant_02',
    'elf_umbral_01',
    'elf_umbral_02',
    'merc_guardian',
    'merc_guardian_m',
    'merc_striker',
    'merc_striker_f',
    'merc_mender',
    'merc_mender_f',
    'merc_scout',
    'merc_scout_m',
    'item_torch_bundle',
  ],
  town: ['city_hearthwatch', 'lodge_lantern', 'outfitter_brass_needle', 'sanctum_stillwater', 'mentors_sixfold', 'npc_innkeeper'],
  dungeon: [
    'ossuary_clay_wall',
    'ossuary_clay_floor',
    'ossuary_clay_ceiling',
    'barrow_brick_wall',
    'barrow_brick_floor',
    'barrow_brick_ceiling',
    'warden_stone_wall',
    'warden_stone_floor',
    'warden_stone_ceiling',
    'stairs_up',
    'stairs_down',
    'door_wood',
    'exit_hearthwatch',
    'chest',
    'obj_coffer',
    'light_torch',
    'rat',
    'wolf',
    'goblin',
    'bandit',
    'skeleton',
    'orc',
    'cultist',
    'ghoul',
    'spider',
    'plated',
    'wisp',
    'reliquary',
    'wight',
    'knight',
    'boss_warden',
  ],
};

export function artUrl(id: string): string | undefined {
  return urls.get(id);
}

export function artImage(id: string): HTMLImageElement | null {
  if (imageOverride) return imageOverride(id);
  const ready = images.get(id);
  if (ready?.complete && ready.naturalWidth > 0) return ready;
  if (typeof Image === 'undefined') return null;
  if (!loading.has(id)) {
    const url = urls.get(id);
    if (!url) return null;
    loading.add(id);
    const image = new Image();
    image.decoding = 'async';
    image.src = url;
    images.set(id, image);
  }
  return null;
}

export function preloadArt(group: ArtGroup): void {
  for (const id of GROUPS[group]) artImage(id);
}

export function surfaceArt(materialId: string, surface: 'wall' | 'floor' | 'ceiling'): HTMLImageElement | null {
  return artImage(`${materialId}_${surface}`);
}

export function monsterArt(templateId: string): HTMLImageElement | null {
  return artImage(templateId);
}

export function itemIconUrl(templateId: string, quantity = 1): string | undefined {
  if (templateId === 'con_torch' && quantity >= 10) return artUrl('item_torch_bundle');
  return undefined;
}

export function chestArtUrl(kind: string | undefined): string | undefined {
  if (kind === 'coffer') return artUrl('obj_coffer');
  return artUrl('chest');
}

export function townArtUrl(building: string): string | undefined {
  if (building === 'square') return artUrl('city_hearthwatch');
  if (building === 'inn') return artUrl('lodge_lantern');
  if (building === 'store') return artUrl('outfitter_brass_needle');
  if (building === 'temple') return artUrl('sanctum_stillwater');
  if (building === 'training') return artUrl('mentors_sixfold');
  return undefined;
}
