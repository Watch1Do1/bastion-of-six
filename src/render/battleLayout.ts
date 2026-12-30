import manifest from '../data/art-manifest.json';

/** Feet sit on this floor line, measured down the battle stage. */
export const BATTLE_FLOOR_RATIO = 0.78;

const ANCHOR_Y_RATIO = 0.96;
const HEAD_GAP = 4;
const EDGE_PAD = 3;
const RING_PAD = 5;

export interface MonsterAnchor {
  ax: number;
  ay: number;
  width: number;
  height: number;
}

export interface EnemySlot {
  x: number;
  y: number;
  r: number;
  size: number;
  groundY: number;
  top: number;
  ringRx: number;
  ringRy: number;
  ringCy: number;
}

const MONSTER_ANCHORS = new Map<string, MonsterAnchor>();
for (const asset of manifest.assets) {
  if (asset.category !== 'monsters' || !('groundAnchor' in asset) || !asset.groundAnchor) continue;
  const anchor = asset.groundAnchor as number[];
  MONSTER_ANCHORS.set(asset.id, {
    ax: anchor[0],
    ay: anchor[1],
    width: asset.width,
    height: asset.height,
  });
}

export function battleBannerHeight(h: number): number {
  return Math.max(18, Math.min(24, Math.round(h * 0.065)));
}

export function monsterAnchor(templateId: string): MonsterAnchor {
  return MONSTER_ANCHORS.get(templateId) ?? { ax: 256, ay: 489, width: 512, height: 512 };
}

export function combatEnemyLayout(count: number, w: number, h: number): EnemySlot[] {
  const n = Math.max(1, count);
  const bannerH = battleBannerHeight(h);
  const groundY = h * BATTLE_FLOOR_RATIO;
  const topLimit = bannerH + HEAD_GAP;
  const maxByHeight = Math.max(28, (groundY - topLimit) / ANCHOR_Y_RATIO);
  const margin = EDGE_PAD + RING_PAD;
  const slotW = Math.max(24, (w - margin * 2) / n);
  const maxByWidth = Math.max(28, slotW - RING_PAD * 2);
  const size = Math.min(maxByHeight, maxByWidth);
  const top = groundY - ANCHOR_Y_RATIO * size;
  const bodyBottom = Math.min(h - EDGE_PAD, groundY + (1 - ANCHOR_Y_RATIO) * size);
  const ringCy = (top + bodyBottom) / 2;
  const ringRy = Math.max(12, Math.min((bodyBottom - top) / 2 + 3, ringCy - topLimit, h - EDGE_PAD - ringCy));
  return Array.from({ length: count }, (_, i) => {
    const x = margin + slotW * (i + 0.5);
    const ringRx = Math.max(12, Math.min(size * 0.46, x - EDGE_PAD, w - EDGE_PAD - x));
    const hitR = Math.max(22, Math.min(slotW * 0.46, size * 0.42));
    return {
      x,
      y: ringCy,
      r: hitR,
      size,
      groundY,
      top,
      ringRx,
      ringRy,
      ringCy,
    };
  });
}

export function spriteDrawBox(
  slot: EnemySlot,
  anchor: MonsterAnchor,
  imageWidth: number,
  imageHeight: number,
): { dx: number; dy: number; dw: number; dh: number } {
  const iw = imageWidth || anchor.width;
  const ih = imageHeight || anchor.height;
  const dh = slot.size;
  const dw = slot.size * (iw / Math.max(1, ih));
  const dx = slot.x - (anchor.ax / Math.max(1, anchor.width)) * dw;
  const dy = slot.groundY - (anchor.ay / Math.max(1, anchor.height)) * dh;
  return { dx, dy, dw, dh };
}
