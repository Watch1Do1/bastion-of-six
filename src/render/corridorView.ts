import { CHESTS, dungeonFeatureLabel, tileAt } from '../data/dungeon';
import type { LightProfile } from '../data/light';
import { materialForFloor } from '../data/materials';
import { activeLight, isSecretClosed, isWalkable } from '../rules/explore';
import type { DungeonRun, Facing, GameState } from '../rules/types';
import { FACING_DELTA } from '../rules/types';
import { artImage, surfaceArt } from './artAssets';

type Pt = { x: number; y: number };
type Face = 'front' | 'side' | 'floor' | 'ceiling';

const FOCAL = 1.5;
const CELL_W = 0.9;
const CELL_H = 0.88;

export function corridorScale(depth: number): number {
  return FOCAL / (FOCAL + Math.max(0, depth));
}

function rightOf(facing: Facing): Facing {
  return ((facing + 1) % 4) as Facing;
}

function project(lat: number, vert: number, depth: number, w: number, h: number): Pt {
  const scale = corridorScale(depth);
  return {
    x: w / 2 + lat * w * CELL_W * scale,
    y: h / 2 + vert * h * CELL_H * scale,
  };
}

function cellAt(run: DungeonRun, depth: number, lat: number): { x: number; y: number } {
  const fwd = FACING_DELTA[run.facing];
  const right = FACING_DELTA[rightOf(run.facing)];
  return {
    x: run.x + fwd.dx * depth + right.dx * lat,
    y: run.y + fwd.dy * depth + right.dy * lat,
  };
}

function openCell(run: DungeonRun, depth: number, lat: number): boolean {
  if (depth < 0) return false;
  const cell = cellAt(run, depth, lat);
  return isWalkable(run, run.floorIndex, cell.x, cell.y);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpPt(a: Pt, b: Pt, t: number): Pt {
  return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) };
}

function curve(depth: number, points: Array<[number, number]>): number {
  if (depth <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [d1, v1] = points[i];
    const [d0, v0] = points[i - 1];
    if (depth <= d1) {
      const t = (depth - d0) / Math.max(0.0001, d1 - d0);
      return lerp(v0, v1, t);
    }
  }
  return points[points.length - 1][1];
}

const DARK_CURVE: Array<[number, number]> = [
  [0, 0.78],
  [1, 0.7],
  [1.5, 0.48],
  [1.85, 0.3],
  [2.2, 0.16],
  [2.8, 0.08],
  [3.4, 0.04],
];
const TORCH_CURVE: Array<[number, number]> = [
  [0, 1.15],
  [1, 1.05],
  [2, 0.86],
  [3, 0.62],
  [3.6, 0.36],
  [4.2, 0.18],
  [4.8, 0.09],
  [5.6, 0.045],
];
const LIGHT_CURVE: Array<[number, number]> = [
  [0, 1.22],
  [1, 1.2],
  [2, 1.17],
  [3, 1.13],
  [4, 1.08],
  [5, 1],
  [6, 0.82],
  [6.5, 0.48],
  [7.1, 0.16],
  [8, 0.06],
];

function lightKind(profile: LightProfile): 'dark' | 'torch' | 'light' {
  if (profile.id === 'ambient') return 'dark';
  if (profile.id === 'torch') return 'torch';
  return 'light';
}

function brightnessAt(depth: number, lat: number, profile: LightProfile, flicker: number): number {
  const kind = lightKind(profile);
  const base = curve(depth, kind === 'dark' ? DARK_CURVE : kind === 'torch' ? TORCH_CURVE : LIGHT_CURVE);
  const lateral = Math.max(0, Math.abs(lat) - 0.5);
  const side = kind === 'light' ? Math.max(0.72, 1 - lateral * 0.08) : Math.max(0.6, 1 - lateral * 0.1);
  return Math.max(0, base * side * flicker);
}

function tintFor(profile: LightProfile): [number, number, number] {
  const kind = lightKind(profile);
  if (kind === 'dark') return [0.62, 0.77, 0.83];
  if (kind === 'torch') return [1.32, 0.94, 0.55];
  return [1.3, 1.25, 1.1];
}

function faceShade(face: Face, profile?: LightProfile): number {
  const dark = profile ? lightKind(profile) === 'dark' : false;
  if (face === 'side') return dark ? 0.92 : 0.78;
  if (face === 'ceiling') return dark ? 0.88 : 0.72;
  if (face === 'floor') return dark ? 1.45 : 0.96;
  return 1;
}

function lightPaint(profile: LightProfile, brightness: number, face: Face): { mul: [number, number, number]; lift: number; cool: boolean } {
  const tint = tintFor(profile);
  const lit = Math.max(lightKind(profile) === 'dark' ? 0.28 : 0.07, brightness * faceShade(face, profile));
  const mul: [number, number, number] = [
    Math.min(1, lit * tint[0]),
    Math.min(1, lit * tint[1]),
    Math.min(1, lit * tint[2]),
  ];
  const lift = lit > 1 ? Math.min(0.28, (lit - 1) * 0.45) : 0;
  return { mul, lift, cool: lightKind(profile) === 'dark' };
}

function clipQuad(ctx: CanvasRenderingContext2D, quad: [Pt, Pt, Pt, Pt]) {
  ctx.beginPath();
  ctx.moveTo(quad[0].x, quad[0].y);
  ctx.lineTo(quad[1].x, quad[1].y);
  ctx.lineTo(quad[2].x, quad[2].y);
  ctx.lineTo(quad[3].x, quad[3].y);
  ctx.closePath();
  ctx.clip();
}

function drawMappedQuad(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement | null,
  quad: [Pt, Pt, Pt, Pt],
  paint: { mul: [number, number, number]; lift: number; cool: boolean },
  fallback: string,
) {
  const xs = quad.map((p) => p.x);
  const ys = quad.map((p) => p.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const maxX = Math.max(...xs);
  const maxY = Math.max(...ys);
  if (maxX < -2 || minX > ctx.canvas.width + 2 || maxY < -2 || minY > ctx.canvas.height + 2) return;
  if (maxX - minX < 0.4 || maxY - minY < 0.4) return;
  ctx.save();
  clipQuad(ctx, quad);
  ctx.fillStyle = fallback;
  ctx.fillRect(minX - 1, minY - 1, maxX - minX + 2, maxY - minY + 2);
  if (image && image.complete && image.naturalWidth > 0) {
    const strips = 16;
    const [tl, tr, br, bl] = quad;
    for (let i = 0; i < strips; i++) {
      const t0 = i / strips;
      const t1 = (i + 1) / strips;
      const a = lerpPt(tl, bl, t0);
      const b = lerpPt(tr, br, t0);
      const c = lerpPt(tr, br, t1);
      const d = lerpPt(tl, bl, t1);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.lineTo(c.x, c.y);
      ctx.lineTo(d.x, d.y);
      ctx.closePath();
      ctx.clip();
      const sw = image.naturalWidth;
      const sh = Math.max(1, image.naturalHeight * (t1 - t0));
      const sy = image.naturalHeight * t0;
      const dx1 = b.x - a.x;
      const dy1 = b.y - a.y;
      const dx2 = d.x - a.x;
      const dy2 = d.y - a.y;
      try {
        ctx.transform(dx1 / sw, dy1 / sw, dx2 / sh, dy2 / sh, a.x, a.y);
        ctx.drawImage(image, 0, sy, sw, sh, 0, 0, sw, sh);
      } catch {
        /* keep the fallback fill */
      }
      ctx.restore();
    }
  }
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = `rgb(${Math.round(paint.mul[0] * 255)}, ${Math.round(paint.mul[1] * 255)}, ${Math.round(paint.mul[2] * 255)})`;
  ctx.fillRect(minX - 1, minY - 1, maxX - minX + 2, maxY - minY + 2);
  if (paint.lift > 0) {
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = paint.lift;
    ctx.fillStyle = '#ffe2b0';
    ctx.fillRect(minX - 1, minY - 1, maxX - minX + 2, maxY - minY + 2);
  }
  if (paint.cool) {
    ctx.globalCompositeOperation = 'multiply';
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = '#9eb4c4';
    ctx.fillRect(minX - 1, minY - 1, maxX - minX + 2, maxY - minY + 2);
    ctx.globalAlpha = 1;
  }
  ctx.restore();
  ctx.save();
  ctx.strokeStyle = 'rgba(28, 18, 12, 0.38)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(quad[0].x, quad[0].y);
  ctx.lineTo(quad[1].x, quad[1].y);
  ctx.lineTo(quad[2].x, quad[2].y);
  ctx.lineTo(quad[3].x, quad[3].y);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

function floorQuad(lat: number, depth: number, w: number, h: number): [Pt, Pt, Pt, Pt] {
  return [
    project(lat - 0.5, 1, depth, w, h),
    project(lat + 0.5, 1, depth, w, h),
    project(lat + 0.5, 1, depth + 1, w, h),
    project(lat - 0.5, 1, depth + 1, w, h),
  ];
}

function ceilingQuad(lat: number, depth: number, w: number, h: number): [Pt, Pt, Pt, Pt] {
  return [
    project(lat - 0.5, -1, depth, w, h),
    project(lat + 0.5, -1, depth, w, h),
    project(lat + 0.5, -1, depth + 1, w, h),
    project(lat - 0.5, -1, depth + 1, w, h),
  ];
}

function frontQuad(lat: number, depth: number, w: number, h: number): [Pt, Pt, Pt, Pt] {
  return [
    project(lat - 0.5, -1, depth, w, h),
    project(lat + 0.5, -1, depth, w, h),
    project(lat + 0.5, 1, depth, w, h),
    project(lat - 0.5, 1, depth, w, h),
  ];
}

function sideQuad(latEdge: number, depth: number, w: number, h: number): [Pt, Pt, Pt, Pt] {
  return [
    project(latEdge, -1, depth, w, h),
    project(latEdge, -1, depth + 1, w, h),
    project(latEdge, 1, depth + 1, w, h),
    project(latEdge, 1, depth, w, h),
  ];
}

function drawSpriteOnFloor(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement | null,
  x: number,
  groundY: number,
  height: number,
  alpha: number,
) {
  if (!image || !image.complete || image.naturalWidth <= 0 || height < 4) return;
  const width = height * (image.naturalWidth / Math.max(1, image.naturalHeight));
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.drawImage(image, x - width / 2, groundY - height, width, height);
  ctx.restore();
}

function drawCellFeature(
  ctx: CanvasRenderingContext2D,
  run: DungeonRun,
  depth: number,
  lat: number,
  w: number,
  h: number,
  profile: LightProfile,
  flicker: number,
) {
  const cell = cellAt(run, depth, lat);
  const tile = tileAt(run.floorIndex, cell.x, cell.y);
  const bright = brightnessAt(depth + 0.55, lat, profile, flicker);
  if (bright < 0.03) return;
  const foot = project(lat, 1, depth + 0.62, w, h);
  const head = project(lat, -1, depth + 0.62, w, h);
  const span = Math.max(8, foot.y - head.y);
  const alpha = Math.max(0.18, Math.min(1, bright));
  if (tile === '>' || tile === '<') {
    if (tile === '<') {
      ctx.save();
      ctx.fillStyle = `rgba(8, 10, 14, ${0.55 * alpha})`;
      const opening = span * 0.28;
      ctx.fillRect(foot.x - opening, head.y + span * 0.08, opening * 2, span * 0.22);
      ctx.restore();
    }
    drawSpriteOnFloor(ctx, artImage(tile === '>' ? 'stairs_down' : 'stairs_up'), foot.x, foot.y, span * 0.78, alpha);
  }
  if (tile === 'D' || tile === 'S' || tile === 'X') {
    const art = tile === 'D' ? artImage('door_wood') : artImage('exit_hearthwatch');
    drawSpriteOnFloor(ctx, art, foot.x, foot.y, span * 0.86, alpha);
  }
  const chest = CHESTS.find((entry) => entry.floor === run.floorIndex && entry.x === cell.x && entry.y === cell.y);
  const visible = chest && (!chest.hidden || run.revealedCaches.includes(chest.id) || run.detectUntilStep >= run.steps);
  if (chest && visible && !run.lootedChests.includes(chest.id)) {
    drawSpriteOnFloor(ctx, artImage('chest'), foot.x, foot.y - 1, span * 0.42, alpha);
  }
}

export function drawCorridorView(ctx: CanvasRenderingContext2D, state: GameState, timeMs: number): void {
  const run = state.dungeon;
  if (!run) return;
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  const profile = activeLight(run);
  const material = materialForFloor(run.floorIndex);
  const maxDepth = 8;
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const flicker = profile.id === 'torch' && !reduced ? 1 + Math.sin(timeMs / 240) * 0.05 : 1;
  const wallArt = surfaceArt(material.id, 'wall');
  const floorArt = surfaceArt(material.id, 'floor');
  const ceilArt = surfaceArt(material.id, 'ceiling');

  ctx.fillStyle = '#1b1612';
  ctx.fillRect(0, 0, w, h);

  for (let depth = maxDepth; depth >= 0; depth--) {
    for (let lat = -4; lat <= 4; lat++) {
      if (!openCell(run, depth, lat)) continue;
      const bright = brightnessAt(depth + 0.5, lat, profile, flicker);
      drawMappedQuad(ctx, ceilArt, ceilingQuad(lat, depth, w, h), lightPaint(profile, bright, 'ceiling'), '#2a2622');
      drawMappedQuad(ctx, floorArt, floorQuad(lat, depth, w, h), lightPaint(profile, bright, 'floor'), '#3a322c');
    }
    for (let lat = -4; lat <= 4; lat++) {
      if (openCell(run, depth, lat)) continue;
      const frontOpen = openCell(run, depth - 1, lat);
      const leftOpen = openCell(run, depth, lat - 1);
      const rightOpen = openCell(run, depth, lat + 1);
      if (!frontOpen && !leftOpen && !rightOpen) continue;
      const bright = Math.max(0.02, brightnessAt(depth + 0.15, lat, profile, flicker));
      const secretCell = cellAt(run, depth, lat);
      const secret = tileAt(run.floorIndex, secretCell.x, secretCell.y) === 'D' && isSecretClosed(run, run.floorIndex, secretCell.x, secretCell.y);
      if (leftOpen) {
        drawMappedQuad(ctx, wallArt, sideQuad(lat - 0.5, depth, w, h), lightPaint(profile, bright, 'side'), '#4a4038');
      }
      if (rightOpen) {
        drawMappedQuad(ctx, wallArt, sideQuad(lat + 0.5, depth, w, h), lightPaint(profile, bright, 'side'), '#4a4038');
      }
      if (frontOpen && depth >= 1) {
        drawMappedQuad(ctx, wallArt, frontQuad(lat, depth, w, h), lightPaint(profile, bright, 'front'), '#5a4c42');
        if (secret && run.detectUntilStep >= run.steps) {
          const face = frontQuad(lat, depth, w, h);
          ctx.save();
          ctx.strokeStyle = '#f0d080';
          ctx.lineWidth = 2;
          ctx.strokeRect(
            Math.min(face[0].x, face[3].x) + 6,
            Math.min(face[0].y, face[1].y) + 6,
            Math.abs(face[1].x - face[0].x) - 12,
            Math.abs(face[3].y - face[0].y) - 12,
          );
          ctx.restore();
        }
      }
    }
    for (let lat = -3; lat <= 3; lat++) {
      if (!openCell(run, depth, lat)) continue;
      drawCellFeature(ctx, run, depth, lat, w, h, profile, flicker);
    }
  }

  const fade = ctx.createRadialGradient(w / 2, h * 0.58, h * 0.18, w / 2, h * 0.52, Math.hypot(w, h) * (lightKind(profile) === 'dark' ? 0.7 : lightKind(profile) === 'torch' ? 0.86 : 1.05));
  if (lightKind(profile) === 'dark') {
    fade.addColorStop(0, 'rgba(18, 28, 36, 0)');
    fade.addColorStop(0.55, 'rgba(12, 16, 20, 0.08)');
    fade.addColorStop(1, 'rgba(16, 14, 12, 0.42)');
  } else if (lightKind(profile) === 'torch') {
    fade.addColorStop(0, `rgba(224, 162, 74, ${0.08 * flicker})`);
    fade.addColorStop(0.62, 'rgba(27, 22, 18, 0)');
    fade.addColorStop(1, 'rgba(27, 22, 18, 0.28)');
  } else {
    fade.addColorStop(0, 'rgba(255, 244, 214, 0.05)');
    fade.addColorStop(0.75, 'rgba(27, 22, 18, 0)');
    fade.addColorStop(1, 'rgba(27, 22, 18, 0.12)');
  }
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, w, h);

  const standing = tileAt(run.floorIndex, run.x, run.y);
  const label = dungeonFeatureLabel(run.floorIndex, standing);
  if (label) {
    const boxW = Math.max(264, label.length * 9 + 28);
    ctx.fillStyle = 'rgba(12, 10, 8, 0.82)';
    ctx.fillRect(w / 2 - boxW / 2, h - 78, boxW, 28);
    ctx.strokeStyle = '#c9a227';
    ctx.strokeRect(w / 2 - boxW / 2, h - 78, boxW, 28);
    ctx.fillStyle = standing === '<' || standing === 'S' || standing === 'X' ? '#d8f0ff' : '#ffe08a';
    ctx.font = 'bold 14px Cinzel, serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, w / 2, h - 58);
  }
}
