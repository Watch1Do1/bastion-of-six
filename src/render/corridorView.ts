import { CHESTS, dungeonFeatureLabel, isStairsTile, stairsFaceCamera, tileAt } from '../data/dungeon';
import { materialForFloor } from '../data/materials';
import { activeLight, isSecretClosed, isWalkable } from '../rules/explore';
import type { DungeonRun, Facing, GameState } from '../rules/types';
import { FACING_DELTA } from '../rules/types';
import { artImage, surfaceArt } from './artAssets';
import {
  corridorBrightness,
  faceShade,
  lightKindFor,
  tilesForFace,
  wallTilesAcross,
  type FaceKind,
  type LightKind,
} from './corridorLight';

type Pt = { x: number; y: number };

const FOCAL = 1.5;
const CELL_W = 0.9;
const CELL_H = 0.88;

const gradedCache = new Map<string, HTMLCanvasElement>();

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

function bilerp(quad: [Pt, Pt, Pt, Pt], u: number, v: number): Pt {
  const top = lerpPt(quad[0], quad[1], u);
  const bot = lerpPt(quad[3], quad[2], u);
  return lerpPt(top, bot, v);
}

function clampByte(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function gradeSurface(image: HTMLImageElement, kind: LightKind, face: FaceKind): HTMLCanvasElement | null {
  if (!image.complete || image.naturalWidth <= 0) return null;
  const key = `${kind}:${face}:${image.src}`;
  const cached = gradedCache.get(key);
  if (cached) return cached;
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const g = canvas.getContext('2d');
  if (!g) return null;
  g.drawImage(image, 0, 0);
  const pixels = g.getImageData(0, 0, canvas.width, canvas.height);
  const data = pixels.data;
  const lift = face === 'ceiling' ? 1.28 : face === 'floor' ? 1.08 : 1;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const gch = data[i + 1];
    const b = data[i + 2];
    const lum = 0.3 * r + 0.5 * gch + 0.2 * b;
    if (kind === 'dark') {
      data[i] = clampByte((lum * 0.78 + 22) * lift);
      data[i + 1] = clampByte((lum * 0.9 + 28) * lift);
      data[i + 2] = clampByte((lum * 0.94 + 30) * lift);
    } else if (kind === 'torch') {
      data[i] = clampByte((r * 1.16 + 18) * lift);
      data[i + 1] = clampByte((gch * 0.88 + 8) * lift);
      data[i + 2] = clampByte((b * 0.58 + 3) * lift);
    } else {
      data[i] = clampByte((r * 0.92 + lum * 0.28 + 28) * lift);
      data[i + 1] = clampByte((gch * 0.98 + lum * 0.22 + 22) * lift);
      data[i + 2] = clampByte((b * 0.78 + lum * 0.34 + 18) * lift);
    }
  }
  blendTileEdges(data, canvas.width, canvas.height, 28);
  g.putImageData(pixels, 0, 0);
  gradedCache.set(key, canvas);
  return canvas;
}

function blendTileEdges(data: Uint8ClampedArray, width: number, height: number, blend: number) {
  const copy = new Uint8ClampedArray(data);
  const at = (x: number, y: number) => (y * width + x) * 4;
  for (let y = 0; y < height; y++) {
    for (let i = 0; i < blend; i++) {
      const t = i / blend;
      const left = at(i, y);
      const right = at(width - 1 - i, y);
      for (let c = 0; c < 3; c++) {
        const avg = (copy[left + c] + copy[right + c]) / 2;
        data[left + c] = Math.round(avg * (1 - t) + copy[left + c] * t);
        data[right + c] = Math.round(avg * (1 - t) + copy[right + c] * t);
      }
    }
  }
  copy.set(data);
  for (let x = 0; x < width; x++) {
    for (let i = 0; i < blend; i++) {
      const t = i / blend;
      const top = at(x, i);
      const bot = at(x, height - 1 - i);
      for (let c = 0; c < 3; c++) {
        const avg = (copy[top + c] + copy[bot + c]) / 2;
        data[top + c] = Math.round(avg * (1 - t) + copy[top + c] * t);
        data[bot + c] = Math.round(avg * (1 - t) + copy[bot + c] * t);
      }
    }
  }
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

function drawImagePatch(
  ctx: CanvasRenderingContext2D,
  image: CanvasImageSource,
  imageW: number,
  imageH: number,
  patch: [Pt, Pt, Pt, Pt],
  srcU0: number,
  srcV0: number,
  srcU1: number,
  srcV1: number,
) {
  const [tl, tr, br, bl] = patch;
  const edge = Math.hypot(bl.x - tl.x, bl.y - tl.y);
  const strips = Math.max(6, Math.min(28, Math.ceil(edge / 7)));
  const pad = edge > 1 ? 0.45 / edge : 0;
  ctx.imageSmoothingEnabled = true;
  for (let i = 0; i < strips; i++) {
    const t0 = Math.max(0, i / strips - pad);
    const t1 = Math.min(1, (i + 1) / strips + pad);
    const a = lerpPt(tl, bl, t0);
    const b = lerpPt(tr, br, t0);
    const c = lerpPt(tr, br, t1);
    const d = lerpPt(tl, bl, t1);
    const sw = Math.max(1, imageW * (srcU1 - srcU0));
    const sh = Math.max(1, imageH * (srcV1 - srcV0) * (t1 - t0));
    const sx = imageW * srcU0;
    const sy = imageH * (srcV0 + (srcV1 - srcV0) * t0);
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(c.x, c.y);
    ctx.lineTo(d.x, d.y);
    ctx.closePath();
    ctx.clip();
    const dx1 = b.x - a.x;
    const dy1 = b.y - a.y;
    const dx2 = d.x - a.x;
    const dy2 = d.y - a.y;
    try {
      ctx.transform(dx1 / sw, dy1 / sw, dx2 / sh, dy2 / sh, a.x, a.y);
      ctx.drawImage(image, sx, sy, sw, sh, 0, 0, sw, sh);
    } catch {
      /* keep the fallback fill */
    }
    ctx.restore();
  }
}

function paintLit(
  ctx: CanvasRenderingContext2D,
  patch: [Pt, Pt, Pt, Pt],
  lit: number,
  kind: LightKind,
) {
  const pxs = patch.map((p) => p.x);
  const pys = patch.map((p) => p.y);
  const x = Math.min(...pxs) - 1;
  const y = Math.min(...pys) - 1;
  const w = Math.max(...pxs) - Math.min(...pxs) + 2;
  const h = Math.max(...pys) - Math.min(...pys) + 2;
  ctx.globalCompositeOperation = 'multiply';
  const channel = Math.min(1, lit);
  ctx.fillStyle = `rgb(${Math.round(channel * 255)}, ${Math.round(channel * 255)}, ${Math.round(channel * 255)})`;
  ctx.fillRect(x, y, w, h);
  if (lit > 1) {
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = Math.min(0.28, (lit - 1) * 0.55);
    ctx.fillStyle = kind === 'torch' ? '#ffb15a' : kind === 'light' ? '#fff4d8' : '#d5e4ee';
    ctx.fillRect(x, y, w, h);
  }
}

function drawTiledFace(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement | null,
  quad: [Pt, Pt, Pt, Pt],
  uv: { u0: number; v0: number; u1: number; v1: number },
  kind: LightKind,
  face: FaceKind,
  depthAt: (u: number, v: number) => number,
  lat: number,
  flicker: number,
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

  const graded = image ? gradeSurface(image, kind, face) : null;
  const shade = faceShade(face, kind);
  const uStart = Math.min(uv.u0, uv.u1);
  const uEnd = Math.max(uv.u0, uv.u1);
  const vStart = Math.min(uv.v0, uv.v1);
  const vEnd = Math.max(uv.v0, uv.v1);
  const uSpan = Math.max(0.0001, uv.u1 - uv.u0);
  const vSpan = Math.max(0.0001, uv.v1 - uv.v0);

  const i0 = Math.floor(uStart);
  const i1 = Math.ceil(uEnd);
  const j0 = Math.floor(vStart);
  const j1 = Math.ceil(vEnd);

  for (let iu = i0; iu < i1; iu++) {
    for (let jv = j0; jv < j1; jv++) {
      const tileU0 = Math.max(uStart, iu);
      const tileU1 = Math.min(uEnd, iu + 1);
      const tileV0 = Math.max(vStart, jv);
      const tileV1 = Math.min(vEnd, jv + 1);
      if (tileU1 - tileU0 < 0.002 || tileV1 - tileV0 < 0.002) continue;
      const bands = face === 'floor' || face === 'ceiling' ? 3 : 2;
      for (let band = 0; band < bands; band++) {
        const bandV0 = tileV0 + ((tileV1 - tileV0) * band) / bands;
        const bandV1 = tileV0 + ((tileV1 - tileV0) * (band + 1)) / bands;
        const qu0 = (tileU0 - uv.u0) / uSpan;
        const qu1 = (tileU1 - uv.u0) / uSpan;
        const qv0 = (bandV0 - uv.v0) / vSpan;
        const qv1 = (bandV1 - uv.v0) / vSpan;
        const patch: [Pt, Pt, Pt, Pt] = [
          bilerp(quad, qu0, qv0),
          bilerp(quad, qu1, qv0),
          bilerp(quad, qu1, qv1),
          bilerp(quad, qu0, qv1),
        ];
        const depth = depthAt((qu0 + qu1) / 2, (qv0 + qv1) / 2);
        const bright = corridorBrightness(kind, depth, lat, flicker) * shade;
        ctx.save();
        clipQuad(ctx, patch);
        ctx.fillStyle = fallback;
        const pxs = patch.map((p) => p.x);
        const pys = patch.map((p) => p.y);
        ctx.fillRect(Math.min(...pxs) - 1, Math.min(...pys) - 1, Math.max(...pxs) - Math.min(...pxs) + 2, Math.max(...pys) - Math.min(...pys) + 2);
        if (graded) {
          drawImagePatch(
            ctx,
            graded,
            graded.width,
            graded.height,
            patch,
            tileU0 - iu,
            bandV0 - jv,
            tileU1 - iu,
            bandV1 - jv,
          );
        }
        paintLit(ctx, patch, bright, kind);
        ctx.restore();
      }
    }
  }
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

function fillQuad(ctx: CanvasRenderingContext2D, quad: [Pt, Pt, Pt, Pt], fill: string) {
  ctx.beginPath();
  ctx.moveTo(quad[0].x, quad[0].y);
  ctx.lineTo(quad[1].x, quad[1].y);
  ctx.lineTo(quad[2].x, quad[2].y);
  ctx.lineTo(quad[3].x, quad[3].y);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

/** Down stairs are a floor opening. Up stairs rise against the wall the stairs face. */
function drawStairsGeometry(
  ctx: CanvasRenderingContext2D,
  down: boolean,
  depth: number,
  lat: number,
  w: number,
  h: number,
  alpha: number,
) {
  const floor = floorQuad(lat, depth, w, h);
  ctx.save();
  ctx.globalAlpha = alpha;
  if (down) {
    const hole: [Pt, Pt, Pt, Pt] = [
      bilerp(floor, 0.28, 0.38),
      bilerp(floor, 0.72, 0.38),
      bilerp(floor, 0.78, 0.86),
      bilerp(floor, 0.22, 0.86),
    ];
    fillQuad(ctx, hole, 'rgba(6, 7, 10, 0.92)');
    ctx.strokeStyle = 'rgba(196, 168, 112, 0.7)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    for (let step = 1; step <= 3; step++) {
      const v = 0.42 + step * 0.12;
      const left = bilerp(floor, 0.32, v);
      const right = bilerp(floor, 0.68, v);
      ctx.beginPath();
      ctx.moveTo(left.x, left.y);
      ctx.lineTo(right.x, right.y);
      ctx.strokeStyle = `rgba(18, 16, 14, ${0.85 - step * 0.12})`;
      ctx.stroke();
    }
  } else {
    for (let step = 0; step < 4; step++) {
      const near = 0.42 + step * 0.12;
      const far = near + 0.1;
      const band: [Pt, Pt, Pt, Pt] = [
        bilerp(floor, 0.22, far),
        bilerp(floor, 0.78, far),
        bilerp(floor, 0.78, near),
        bilerp(floor, 0.22, near),
      ];
      const shade = 92 + step * 16;
      fillQuad(ctx, band, `rgb(${shade}, ${shade - 18}, ${shade - 36})`);
    }
    const wall = frontQuad(lat, depth + 1, w, h);
    const rise: [Pt, Pt, Pt, Pt] = [
      bilerp(wall, 0.28, 0.42),
      bilerp(wall, 0.72, 0.42),
      bilerp(wall, 0.72, 0.78),
      bilerp(wall, 0.28, 0.78),
    ];
    fillQuad(ctx, rise, 'rgba(48, 40, 32, 0.55)');
  }
  ctx.restore();
}

function drawCellFeature(
  ctx: CanvasRenderingContext2D,
  run: DungeonRun,
  depth: number,
  lat: number,
  w: number,
  h: number,
  kind: LightKind,
  flicker: number,
) {
  const cell = cellAt(run, depth, lat);
  const tile = tileAt(run.floorIndex, cell.x, cell.y);
  const bright = corridorBrightness(kind, depth + 0.55, lat, flicker);
  if (bright < 0.05) return;
  const foot = project(lat, 1, depth + 0.62, w, h);
  const head = project(lat, -1, depth + 0.62, w, h);
  const span = Math.max(8, foot.y - head.y);
  const alpha = Math.max(0.22, Math.min(1, bright));
  if (isStairsTile(tile) && stairsFaceCamera(run.floorIndex, cell.x, cell.y, run.facing)) {
    drawStairsGeometry(ctx, tile === '>', depth, lat, w, h, alpha);
  }
  if (tile === 'D') {
    drawSpriteOnFloor(ctx, artImage('door_wood'), foot.x, foot.y, span * 0.86, alpha);
  }
  const chest = CHESTS.find((entry) => entry.floor === run.floorIndex && entry.x === cell.x && entry.y === cell.y);
  const visible = chest && (!chest.hidden || run.revealedCaches.includes(chest.id) || run.detectUntilStep >= run.steps);
  if (chest && visible && !run.lootedChests.includes(chest.id)) {
    drawSpriteOnFloor(ctx, artImage('chest'), foot.x, foot.y - 1, span * 0.42, alpha);
  }
}

export function drawCorridorView(ctx: CanvasRenderingContext2D, state: GameState, timeMs: number, reduceMotion = false): void {
  const run = state.dungeon;
  if (!run) return;
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  const profile = activeLight(run);
  const kind = lightKindFor(profile);
  const material = materialForFloor(run.floorIndex);
  const maxDepth = 8;
  const flicker = profile.id === 'torch' && !reduceMotion ? 1 + Math.sin(timeMs / 240) * 0.05 : 1;
  const wallArt = surfaceArt(material.id, 'wall');
  const floorArt = surfaceArt(material.id, 'floor');
  const ceilArt = surfaceArt(material.id, 'ceiling');
  const wallTiles = tilesForFace('front');
  const wallAcross = wallTilesAcross();
  const floorTiles = tilesForFace('floor');
  const ceilTiles = tilesForFace('ceiling');

  ctx.fillStyle = '#1b1612';
  ctx.fillRect(0, 0, w, h);

  for (let depth = maxDepth; depth >= 0; depth--) {
    for (let lat = -4; lat <= 4; lat++) {
      if (!openCell(run, depth, lat)) continue;
      drawTiledFace(
        ctx,
        ceilArt,
        ceilingQuad(lat, depth, w, h),
        {
          u0: (lat - 0.5) * ceilTiles,
          v0: depth * ceilTiles,
          u1: (lat + 0.5) * ceilTiles,
          v1: (depth + 1) * ceilTiles,
        },
        kind,
        'ceiling',
        (_u, v) => depth + v,
        lat,
        flicker,
        '#2a241e',
      );
      drawTiledFace(
        ctx,
        floorArt,
        floorQuad(lat, depth, w, h),
        {
          u0: (lat - 0.5) * floorTiles,
          v0: depth * floorTiles,
          u1: (lat + 0.5) * floorTiles,
          v1: (depth + 1) * floorTiles,
        },
        kind,
        'floor',
        (_u, v) => depth + v,
        lat,
        flicker,
        '#3a3028',
      );
    }
    for (let lat = -4; lat <= 4; lat++) {
      if (openCell(run, depth, lat)) continue;
      const frontOpen = openCell(run, depth - 1, lat);
      const leftOpen = openCell(run, depth, lat - 1);
      const rightOpen = openCell(run, depth, lat + 1);
      if (!frontOpen && !leftOpen && !rightOpen) continue;
      const secretCell = cellAt(run, depth, lat);
      const secret = tileAt(run.floorIndex, secretCell.x, secretCell.y) === 'D' && isSecretClosed(run, run.floorIndex, secretCell.x, secretCell.y);
      if (leftOpen) {
        drawTiledFace(
          ctx,
          wallArt,
          sideQuad(lat - 0.5, depth, w, h),
          { u0: depth * wallAcross, v0: 0, u1: (depth + 1) * wallAcross, v1: wallTiles },
          kind,
          'side',
          (u) => depth + u,
          lat,
          flicker,
          '#4a3c32',
        );
      }
      if (rightOpen) {
        drawTiledFace(
          ctx,
          wallArt,
          sideQuad(lat + 0.5, depth, w, h),
          { u0: depth * wallAcross, v0: 0, u1: (depth + 1) * wallAcross, v1: wallTiles },
          kind,
          'side',
          (u) => depth + u,
          lat,
          flicker,
          '#4a3c32',
        );
      }
      if (frontOpen && depth >= 1) {
        drawTiledFace(
          ctx,
          wallArt,
          frontQuad(lat, depth, w, h),
          {
            u0: (lat - 0.5) * wallAcross,
            v0: 0,
            u1: (lat + 0.5) * wallAcross,
            v1: wallTiles,
          },
          kind,
          'front',
          () => depth,
          lat,
          flicker,
          '#5a483c',
        );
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
      drawCellFeature(ctx, run, depth, lat, w, h, kind, flicker);
    }
  }

  const fade = ctx.createRadialGradient(w / 2, h * 0.52, h * 0.18, w / 2, h * 0.5, Math.hypot(w, h) * (kind === 'dark' ? 0.7 : kind === 'torch' ? 0.92 : 1.12));
  if (kind === 'dark') {
    fade.addColorStop(0, 'rgba(18, 24, 28, 0)');
    fade.addColorStop(0.55, 'rgba(12, 16, 18, 0.12)');
    fade.addColorStop(1, 'rgba(14, 16, 18, 0.42)');
  } else if (kind === 'torch') {
    fade.addColorStop(0, `rgba(224, 140, 64, ${0.06 * flicker})`);
    fade.addColorStop(0.55, 'rgba(27, 22, 18, 0)');
    fade.addColorStop(1, 'rgba(18, 12, 8, 0.34)');
  } else {
    fade.addColorStop(0, 'rgba(255, 244, 214, 0.05)');
    fade.addColorStop(0.72, 'rgba(27, 22, 18, 0)');
    fade.addColorStop(1, 'rgba(28, 24, 18, 0.14)');
  }
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, w, h);

  const standing = tileAt(run.floorIndex, run.x, run.y);
  const stairsHere = isStairsTile(standing) && stairsFaceCamera(run.floorIndex, run.x, run.y, run.facing);
  const label = stairsHere || standing === 'D' ? dungeonFeatureLabel(run.floorIndex, standing) : null;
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
