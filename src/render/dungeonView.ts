import { CHESTS, SECRET_DOORS, TRAPS, dungeonFeatureLabel, tileAt } from '../data/dungeon';
import { COMBAT_SIGHT, type LightProfile } from '../data/light';
import { materialForFloor, type FloorMaterial } from '../data/materials';
import { monsterTemplate } from '../data/monsters';
import type { MonsterCategory } from '../rules/types';
import { activeLight, isSecretClosed, isWalkable, viewDepth } from '../rules/explore';
import { artImage, monsterArt, preloadArt, surfaceArt } from './artAssets';
import type { DungeonRun, Facing, GameState } from '../rules/types';

export interface CombatView {
  showResult: boolean;
  enemyHp: Record<string, number>;
  actorId: string | null;
  targetId: string | null;
  impactFrom: number;
  impactTo: number;
}
import { FACING_DELTA } from '../rules/types';

function leftOf(facing: Facing): Facing {
  return ((facing + 3) % 4) as Facing;
}
function rightOf(facing: Facing): Facing {
  return ((facing + 1) % 4) as Facing;
}

function shade(
  depth: number,
  profile: LightProfile,
  base: [number, number, number],
  face: 'front' | 'side' | 'floor' | 'ceiling' | 'edge' = 'front',
): string {
  const reach = Math.max(1, profile.viewDepth);
  const dist = Math.min(1, depth / (reach + 0.35));
  const floor = profile.id === 'ambient' ? 0.62 : 0.5;
  const falloff = Math.max(floor, profile.clarity * (1 - dist * (0.28 + (1 - profile.clarity) * 0.18)));
  let r = base[0] * falloff;
  let g = base[1] * falloff;
  let b = base[2] * falloff;
  if (profile.warmth < 0.55) {
    r *= 0.82;
    g *= 0.9;
    b = Math.min(255, b * 1.12);
  } else {
    r = Math.min(255, r * (0.92 + profile.warmth * 0.06));
    g = Math.min(255, g * (0.94 + profile.warmth * 0.03));
    b = Math.min(255, b * 1.04);
  }
  if (face === 'side') {
    r *= 0.86;
    g *= 0.86;
    b *= 0.88;
  } else if (face === 'ceiling') {
    r *= 0.78;
    g *= 0.78;
    b *= 0.82;
  } else if (face === 'floor') {
    r *= 1.04;
    g *= 0.98;
  } else if (face === 'edge') {
    r = Math.min(255, r * 1.28 + 18);
    g = Math.min(255, g * 1.22 + 14);
    b = Math.min(255, b * 1.12 + 10);
  }
  return `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;
}

function drawTexturedQuad(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  points: [number, number][],
  shadeFill: string,
  shadeAlpha: number,
) {
  const [tl, tr, br, bl] = points;
  const minX = Math.min(tl[0], tr[0], br[0], bl[0]);
  const minY = Math.min(tl[1], tr[1], br[1], bl[1]);
  const maxX = Math.max(tl[0], tr[0], br[0], bl[0]);
  const maxY = Math.max(tl[1], tr[1], br[1], bl[1]);
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(tl[0], tl[1]);
  ctx.lineTo(tr[0], tr[1]);
  ctx.lineTo(br[0], br[1]);
  ctx.lineTo(bl[0], bl[1]);
  ctx.closePath();
  ctx.clip();
  const pattern = ctx.createPattern(image, 'repeat');
  if (pattern) {
    const scale = Math.max(0.28, Math.min(1.35, Math.max(maxX - minX, maxY - minY) / 260));
    pattern.setTransform(new DOMMatrix().translate(minX, minY).scale(scale));
    ctx.fillStyle = pattern;
    ctx.fillRect(minX, minY, Math.max(1, maxX - minX), Math.max(1, maxY - minY));
  } else {
    ctx.drawImage(image, minX, minY, Math.max(1, maxX - minX), Math.max(1, maxY - minY));
  }
  ctx.globalAlpha = shadeAlpha;
  ctx.fillStyle = shadeFill;
  ctx.fillRect(minX, minY, Math.max(1, maxX - minX), Math.max(1, maxY - minY));
  ctx.restore();
}

function drawSprite(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  cx: number,
  groundY: number,
  height: number,
  alpha: number,
) {
  const width = height * (image.width / Math.max(1, image.height));
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(image, cx - width / 2, groundY - height, width, height);
  ctx.restore();
}

function drawQuad(
  ctx: CanvasRenderingContext2D,
  points: [number, number][],
  fill: string,
  stroke?: string,
) {
  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1]);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.25;
    ctx.stroke();
  }
}

function drawWall(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  x3: number,
  y3: number,
  x4: number,
  y4: number,
  fill: string,
  mortar: string,
  edge: string,
  material: FloorMaterial,
  depth: number,
) {
  const wallArt = surfaceArt(material.id, 'wall');
  if (wallArt) {
    drawTexturedQuad(
      ctx,
      wallArt,
      [
        [x1, y1],
        [x2, y2],
        [x3, y3],
        [x4, y4],
      ],
      fill,
      depth >= 2 ? 0.14 : 0.08,
    );
  } else {
    drawQuad(
      ctx,
      [
        [x1, y1],
        [x2, y2],
        [x3, y3],
        [x4, y4],
      ],
      fill,
    );
  }
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.lineTo(x3, y3);
  ctx.lineTo(x4, y4);
  ctx.closePath();
  ctx.clip();
  ctx.strokeStyle = mortar;
  ctx.globalAlpha = wallArt ? 0.16 : 0.55;
  const minX = Math.min(x1, x2, x3, x4);
  const maxX = Math.max(x1, x2, x3, x4);
  const minY = Math.min(y1, y2, y3, y4);
  const maxY = Math.max(y1, y2, y3, y4);
  const height = Math.max(8, maxY - minY);
  if (material.pattern === 'brick') {
    const row = Math.max(7, height / 8);
    let rowIndex = 0;
    for (let y = minY + row; y < maxY - 2; y += row) {
      ctx.beginPath();
      ctx.moveTo(minX, y);
      ctx.lineTo(maxX, y);
      ctx.stroke();
      const brick = Math.max(12, (maxX - minX) / 5);
      const offset = rowIndex % 2 === 0 ? 0 : brick / 2;
      for (let x = minX + offset; x < maxX; x += brick) {
        ctx.beginPath();
        ctx.moveTo(x, y - row);
        ctx.lineTo(x, y);
        ctx.stroke();
      }
      rowIndex += 1;
    }
  } else if (material.pattern === 'clay') {
    const row = Math.max(12, height / 4.5);
    for (let y = minY + row; y < maxY - 3; y += row) {
      ctx.beginPath();
      ctx.moveTo(minX, y);
      ctx.lineTo(maxX, y + (depth % 2 === 0 ? 1 : -1));
      ctx.stroke();
    }
    const block = Math.max(22, (maxX - minX) / 3);
    for (let x = minX + block; x < maxX - 4; x += block) {
      ctx.beginPath();
      ctx.moveTo(x, minY);
      ctx.lineTo(x + 2, maxY);
      ctx.stroke();
    }
  } else {
    ctx.globalAlpha = 0.4;
    for (let i = 0; i < 7; i++) {
      const y = minY + ((i + 1) * height) / 8;
      ctx.beginPath();
      ctx.moveTo(minX, y);
      ctx.lineTo(maxX, y + ((i * 3 + depth) % 5) - 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 0.28;
    for (let i = 0; i < 5; i++) {
      const x = minX + ((i + 1) * (maxX - minX)) / 6;
      ctx.beginPath();
      ctx.moveTo(x, minY);
      ctx.lineTo(x + ((i + depth) % 3) - 1, maxY);
      ctx.stroke();
    }
  }
  ctx.restore();
  ctx.strokeStyle = edge;
  ctx.lineWidth = depth <= 1 ? 2.4 : 1.6;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.lineTo(x3, y3);
  ctx.lineTo(x4, y4);
  ctx.closePath();
  ctx.stroke();
}

function drawOpening(
  ctx: CanvasRenderingContext2D,
  side: 'left' | 'right',
  near: { l: number; r: number; t: number; b: number },
  far: { l: number; r: number; t: number; b: number },
  material: FloorMaterial,
  profile: LightProfile,
  depth: number,
  farBlocked: boolean,
) {
  const nearX = side === 'left' ? near.l : near.r;
  const farX = side === 'left' ? far.l : far.r;
  const outward = side === 'left' ? -1 : 1;
  const spanNear = Math.max(48, (near.r - near.l) * 0.42);
  const spanFar = Math.max(28, (far.r - far.l) * 0.42);
  const outerNear = nearX + outward * spanNear;
  const outerFar = farX + outward * spanFar;
  const floorColor = shade(depth, profile, material.floor, 'floor');
  const ceilColor = shade(depth, profile, material.ceiling, 'ceiling');
  const wallColor = shade(depth + 1, profile, material.wallFront, 'front');
  const mortar = shade(depth, profile, material.mortar, 'side');
  const edge = shade(depth, profile, material.wallFront, 'edge');
  const floorArt = surfaceArt(material.id, 'floor');
  const ceilArt = surfaceArt(material.id, 'ceiling');
  const floorLineNear = near.b - (near.b - near.t) * 0.34;
  const floorLineFar = far.b - (far.b - far.t) * 0.34;
  const ceilLineNear = near.t + (near.b - near.t) * 0.24;
  const ceilLineFar = far.t + (far.b - far.t) * 0.24;
  const ceilQuad: [number, number][] = [
    [nearX, near.t],
    [farX, far.t],
    [farX, ceilLineFar],
    [nearX, ceilLineNear],
  ];
  const floorQuad: [number, number][] = [
    [nearX, floorLineNear],
    [farX, floorLineFar],
    [farX, far.b],
    [nearX, near.b],
  ];
  const backQuad: [number, number][] = [
    [nearX, ceilLineNear],
    [farX, ceilLineFar],
    [farX, floorLineFar],
    [nearX, floorLineNear],
  ];
  if (ceilArt) drawTexturedQuad(ctx, ceilArt, ceilQuad, ceilColor, 0.08);
  else drawQuad(ctx, ceilQuad, ceilColor);
  if (floorArt) drawTexturedQuad(ctx, floorArt, floorQuad, floorColor, 0.06);
  else drawQuad(ctx, floorQuad, floorColor);
  if (farBlocked) {
    drawWall(ctx, nearX, ceilLineNear, farX, ceilLineFar, farX, floorLineFar, nearX, floorLineNear, wallColor, mortar, edge, material, depth + 1);
  } else {
    drawQuad(ctx, backQuad, shade(depth + 2, profile, material.fog, 'ceiling'));
    if (floorArt) drawTexturedQuad(ctx, floorArt, floorQuad, shade(depth + 1, profile, material.floor, 'floor'), 0.1);
  }
  if (!farBlocked) {
    const deeperNear = outerNear + outward * spanNear * 0.55;
    const deeperFar = outerFar + outward * spanFar * 0.55;
    const deeperFloor: [number, number][] = [
      [outerNear, floorLineNear],
      [outerFar, floorLineFar],
      [deeperFar, floorLineFar - (far.b - far.t) * 0.06],
      [deeperNear, floorLineNear - (near.b - near.t) * 0.06],
    ];
    if (floorArt) drawTexturedQuad(ctx, floorArt, deeperFloor, shade(depth + 1, profile, material.floor, 'floor'), 0.12);
    else drawQuad(ctx, deeperFloor, shade(depth + 1, profile, material.floor, 'floor'));
    drawWall(
      ctx,
      deeperNear,
      ceilLineNear,
      deeperFar,
      ceilLineFar,
      deeperFar,
      floorLineFar,
      deeperNear,
      floorLineNear,
      shade(depth + 2, profile, material.wallFront, 'front'),
      mortar,
      edge,
      material,
      depth + 2,
    );
  }
  const jamb = Math.max(7, spanNear * 0.1);
  drawWall(ctx, nearX, near.t, nearX + outward * jamb, near.t, nearX + outward * jamb, near.b, nearX, near.b, wallColor, mortar, edge, material, depth);
  drawWall(ctx, farX, far.t, farX + outward * jamb * 0.75, far.t, farX + outward * jamb * 0.75, far.b, farX, far.b, wallColor, mortar, edge, material, depth + 1);
}

function drawSurfacePattern(
  ctx: CanvasRenderingContext2D,
  nearL: number,
  nearR: number,
  farL: number,
  farR: number,
  nearY: number,
  farY: number,
  stroke: string,
  kind: 'floor' | 'ceiling',
) {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(nearL, nearY);
  ctx.lineTo(nearR, nearY);
  ctx.lineTo(farR, farY);
  ctx.lineTo(farL, farY);
  ctx.closePath();
  ctx.clip();
  ctx.strokeStyle = stroke;
  ctx.globalAlpha = kind === 'floor' ? 0.38 : 0.28;
  ctx.lineWidth = 1;
  const midY = (nearY + farY) / 2;
  ctx.beginPath();
  ctx.moveTo((nearL + farL) / 2, nearY);
  ctx.lineTo((nearL + farL) / 2, farY);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(nearL, midY);
  ctx.lineTo(nearR, midY);
  ctx.stroke();
  if (kind === 'ceiling') {
    ctx.beginPath();
    ctx.moveTo(nearL, nearY);
    ctx.lineTo(farR, farY);
    ctx.stroke();
  }
  ctx.restore();
}

export type ViewFeedback = { kind: 'move' | 'turn' | 'bump'; startedAt: number } | null;

export interface EnemyHit {
  id: string;
  x: number;
  y: number;
  r: number;
}

export function fitCanvasToWrap(canvas: HTMLCanvasElement): void {
  const wrap = canvas.parentElement;
  if (!wrap) return;
  const w = Math.max(280, Math.floor(wrap.clientWidth));
  const h = Math.max(140, Math.floor(wrap.clientHeight));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
}

export function combatEnemyLayout(count: number, w: number, h: number): { x: number; y: number; r: number }[] {
  const n = Math.max(1, count);
  const spread = n <= 1 ? 0 : Math.min(0.24, 0.68 / (n - 1));
  const start = 0.5 - ((n - 1) * spread) / 2;
  const y = h * 0.58;
  const r = Math.max(56, Math.min(w, h) * 0.22);
  return Array.from({ length: count }, (_, i) => ({
    x: w * (start + i * spread),
    y,
    r,
  }));
}

function drawBattleBackdrop(ctx: CanvasRenderingContext2D, w: number, h: number, timeMs: number): void {
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#1c2834');
  sky.addColorStop(0.58, '#243444');
  sky.addColorStop(1, '#141c24');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  const brickW = Math.max(42, w / 16);
  const brickH = Math.max(22, h / 14);
  for (let row = 0; row < Math.ceil((h * 0.68) / brickH); row++) {
    const offset = row % 2 === 0 ? 0 : brickW / 2;
    for (let col = -1; col < Math.ceil(w / brickW) + 1; col++) {
      const shade = 28 + ((row * 7 + col * 3) % 9);
      ctx.fillStyle = `rgb(${shade + 8}, ${shade + 16}, ${shade + 24})`;
      ctx.fillRect(col * brickW + offset + 1, row * brickH + 1, brickW - 2, brickH - 2);
    }
  }
  ctx.fillStyle = '#1a242e';
  ctx.fillRect(0, h * 0.66, w, h * 0.34);
  ctx.strokeStyle = 'rgba(170, 190, 210, 0.16)';
  ctx.lineWidth = 1;
  for (let y = h * 0.68; y < h; y += 16) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  for (let x = 0; x < w; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, h * 0.66);
    ctx.lineTo(x + 18, h);
    ctx.stroke();
  }
  const torch = 0.12 + Math.sin(timeMs / 220) * 0.03;
  ctx.fillStyle = `rgba(232, 176, 84, ${torch})`;
  ctx.beginPath();
  ctx.ellipse(w * 0.12, h * 0.28, 18, 28, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(w * 0.88, h * 0.28, 18, 28, 0, 0, Math.PI * 2);
  ctx.fill();
  const glow = ctx.createRadialGradient(w / 2, h * 0.4, 20, w / 2, h * 0.48, h * 0.72);
  glow.addColorStop(0, 'rgba(150, 180, 210, 0.18)');
  glow.addColorStop(1, 'rgba(8, 12, 18, 0.42)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);
}

export function enemyHitsForState(state: GameState, w: number, h: number): EnemyHit[] {
  const enemies = state.combat?.enemies.filter((e) => e.hp > 0) ?? [];
  const slots = combatEnemyLayout(enemies.length, w, h);
  return enemies.map((enemy, i) => ({ id: enemy.id, ...slots[i] }));
}

export function drawDungeonView(
  canvas: HTMLCanvasElement,
  state: GameState,
  timeMs: number,
  feedback: ViewFeedback = null,
  selectedEnemyId: string | null = null,
  combatMessage: string | null = null,
  combatView: CombatView | null = null,
  spellAiming = false,
): void {
  const ctx = canvas.getContext('2d');
  const run = state.dungeon;
  if (!ctx || !run) return;
  preloadArt('dungeon');
  fitCanvasToWrap(canvas);
  const w = canvas.width;
  const h = canvas.height;
  const age = feedback ? timeMs - feedback.startedAt : 9999;
  const shake = feedback?.kind === 'bump' && age < 280 ? Math.sin(age / 18) * (1 - age / 280) * 10 : 0;
  ctx.save();
  ctx.translate(shake, feedback?.kind === 'move' && age < 220 ? (1 - age / 220) * 6 : 0);
  if (state.combat) {
    drawBattleBackdrop(ctx, w, h, timeMs);
    drawEnemies(ctx, state, w, h, timeMs, selectedEnemyId, combatView, spellAiming);
    const line = combatMessage || state.combat.banner;
    if (line) drawCombatBanner(ctx, line, w);
    ctx.restore();
    return;
  }
  const combatLit = false;
  const profile = activeLight(run);
  const lit = combatLit || profile.id !== 'ambient';
  const depthMax = combatLit ? COMBAT_SIGHT.viewDepth : viewDepth(run);
  const material = materialForFloor(run.floorIndex);
  const flicker = lit ? 0.97 + Math.sin(timeMs / 180) * 0.02 + Math.sin(timeMs / 73) * 0.012 : 1;

  ctx.fillStyle = shade(depthMax, profile, material.fog, 'ceiling');
  ctx.fillRect(0, 0, w, h);

  const cx = w / 2;
  const cy = h / 2;
  const fwd = FACING_DELTA[run.facing];

  const plane = (depth: number) => {
    const scale = 1.16 / (1 + depth * 0.56);
    const halfW = w * 0.5 * scale;
    const halfH = h * 0.5 * scale;
    return {
      l: cx - halfW,
      r: cx + halfW,
      t: cy - halfH * 0.9,
      b: cy + halfH * 1.08,
      scale,
    };
  };

  let maxVisible = 0;
  for (let d = 0; d <= depthMax; d++) {
    const cellX = run.x + fwd.dx * d;
    const cellY = run.y + fwd.dy * d;
    maxVisible = d;
    if (!isWalkable(run, run.floorIndex, cellX + fwd.dx, cellY + fwd.dy)) break;
  }

  for (let d = maxVisible; d >= 0; d--) {
    const cellX = run.x + fwd.dx * d;
    const cellY = run.y + fwd.dy * d;
    const left = FACING_DELTA[leftOf(run.facing)];
    const right = FACING_DELTA[rightOf(run.facing)];
    const near = plane(d);
    const far = plane(d + 1);
    const wallColor = shade(d, profile, material.wallFront, 'front');
    const wallDark = shade(d, profile, material.wallSide, 'side');
    const mortar = shade(d, profile, material.mortar, 'side');
    const edge = shade(d, profile, material.wallFront, 'edge');
    const floorColor = shade(d, profile, material.floor, 'floor');
    const ceilColor = shade(d, profile, material.ceiling, 'ceiling');

    const ceilingArt = surfaceArt(material.id, 'ceiling');
    const floorArt = surfaceArt(material.id, 'floor');
    const ceilingQuad: [number, number][] = [
      [near.l, near.t],
      [near.r, near.t],
      [far.r, far.t],
      [far.l, far.t],
    ];
    const floorQuad: [number, number][] = [
      [near.l, near.b],
      [near.r, near.b],
      [far.r, far.b],
      [far.l, far.b],
    ];
    if (ceilingArt) drawTexturedQuad(ctx, ceilingArt, ceilingQuad, ceilColor, lit ? 0.16 : 0.22);
    else {
      drawQuad(ctx, ceilingQuad, ceilColor);
      drawSurfacePattern(ctx, near.l, near.r, far.l, far.r, near.t, far.t, mortar, 'ceiling');
    }
    if (floorArt) drawTexturedQuad(ctx, floorArt, floorQuad, floorColor, lit ? 0.12 : 0.2);
    else {
      drawQuad(ctx, floorQuad, floorColor);
      drawSurfacePattern(ctx, near.l, near.r, far.l, far.r, near.b, far.b, mortar, 'floor');
    }

    const leftBlocked = !isWalkable(run, run.floorIndex, cellX + left.dx, cellY + left.dy);
    const rightBlocked = !isWalkable(run, run.floorIndex, cellX + right.dx, cellY + right.dy);
    const frontBlocked = !isWalkable(run, run.floorIndex, cellX + fwd.dx, cellY + fwd.dy);

    if (leftBlocked) {
      drawWall(ctx, near.l, near.t, far.l, far.t, far.l, far.b, near.l, near.b, wallDark, mortar, edge, material, d);
    } else {
      const sideX = cellX + left.dx;
      const sideY = cellY + left.dy;
      const farBlocked = !isWalkable(run, run.floorIndex, sideX + left.dx, sideY + left.dy);
      drawOpening(ctx, 'left', near, far, material, profile, d, farBlocked);
    }
    if (rightBlocked) {
      drawWall(ctx, near.r, near.t, far.r, far.t, far.r, far.b, near.r, near.b, wallDark, mortar, edge, material, d);
    } else {
      const sideX = cellX + right.dx;
      const sideY = cellY + right.dy;
      const farBlocked = !isWalkable(run, run.floorIndex, sideX + right.dx, sideY + right.dy);
      drawOpening(ctx, 'right', near, far, material, profile, d, farBlocked);
    }

    const tile = tileAt(run.floorIndex, cellX, cellY);
    const feature = dungeonFeatureLabel(run.floorIndex, tile);
    if (d > 0 && (tile === '>' || tile === '<')) {
      drawStairs(ctx, tile === '>', cx, far, profile, d, feature ?? (tile === '>' ? 'Stairs down' : 'Stairs up'), d <= 1);
    }
    if (d > 0 && (tile === 'S' || tile === 'X' || tile === 'D')) {
      drawExitDoor(ctx, cx, far, profile, d, feature ?? 'Door', d <= 1);
    }
    const chest = CHESTS.find((c) => c.floor === run.floorIndex && c.x === cellX && c.y === cellY);
    const cacheVisible = chest && (!chest.hidden || run.revealedCaches.includes(chest.id) || run.detectUntilStep >= run.steps);
    if (chest && cacheVisible && !run.lootedChests.includes(chest.id) && d <= 3) {
      const chestArt = artImage('chest');
      const height = Math.max(22, (far.r - far.l) * 0.28);
      if (chestArt) drawSprite(ctx, chestArt, cx, far.b - 4, height, Math.max(0.5, 1 - d * 0.12));
      else {
        ctx.fillStyle = '#a06a28';
        const cw = Math.max(18, (far.r - far.l) * 0.2);
        ctx.fillRect(cx - cw / 2, far.b - cw * 0.7, cw, cw * 0.55);
        ctx.strokeStyle = '#e0c070';
        ctx.strokeRect(cx - cw / 2, far.b - cw * 0.7, cw, cw * 0.55);
      }
    }
    const trap = TRAPS.find((t) => t.floor === run.floorIndex && t.x === cellX && t.y === cellY);
    if (trap && (run.triggeredTraps.includes(trap.id) || run.disarmedTraps.includes(trap.id))) {
      ctx.fillStyle = trap.kind === 'spikes' ? '#8a3830' : trap.kind === 'gas' ? '#6a8a40' : '#386080';
      ctx.fillRect(cx - 10, far.b - 12, 20, 7);
    }

    if (frontBlocked) {
      const secret = isSecretClosed(run, run.floorIndex, cellX + fwd.dx, cellY + fwd.dy);
      const detected = run.detectUntilStep >= run.steps;
      const fill = secret && detected ? shade(d, profile, [168, 132, 72], 'front') : wallColor;
      drawWall(ctx, far.l, far.t, far.r, far.t, far.r, far.b, far.l, far.b, fill, mortar, edge, material, d);
      if (secret && detected) {
        ctx.strokeStyle = '#f0d080';
        ctx.lineWidth = 3;
        ctx.strokeRect(far.l + 10, far.t + 10, far.r - far.l - 20, far.b - far.t - 20);
      }
      break;
    }
  }

  const fog = ctx.createLinearGradient(0, 0, 0, h);
  const fogAlpha = lit ? 0.18 + (1 - profile.clarity) * 0.12 : 0.16;
  fog.addColorStop(0, `rgba(${material.fog[0]},${material.fog[1]},${material.fog[2]},${fogAlpha})`);
  fog.addColorStop(0.45, 'rgba(0,0,0,0)');
  fog.addColorStop(1, `rgba(${material.fog[0]},${material.fog[1]},${material.fog[2]},${fogAlpha * 0.7})`);
  ctx.fillStyle = fog;
  ctx.fillRect(0, 0, w, h);

  const glow = ctx.createRadialGradient(cx, h * 0.62, h * 0.08, cx, h * 0.55, h * (lit ? 0.92 : 0.62));
  if (lit) {
    const warm = profile.warmth;
    glow.addColorStop(0, `rgba(${Math.round(210 + warm * 30)}, ${Math.round(150 + warm * 40)}, ${Math.round(80 + warm * 20)}, ${0.16 * flicker})`);
    glow.addColorStop(0.45, `rgba(120, 130, 150, ${0.05 * flicker})`);
    glow.addColorStop(1, 'rgba(8, 12, 22, 0.28)');
  } else {
    glow.addColorStop(0, 'rgba(90, 100, 112, 0.06)');
    glow.addColorStop(0.55, 'rgba(8, 12, 20, 0.12)');
    glow.addColorStop(1, 'rgba(4, 8, 16, 0.34)');
  }
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  const vig = ctx.createRadialGradient(cx, cy, h * 0.34, cx, cy, h * 0.95);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, lit ? 'rgba(0,0,0,0.16)' : 'rgba(4,8,16,0.22)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);

  const standing = tileAt(run.floorIndex, run.x, run.y);
  if (!state.combat && dungeonFeatureLabel(run.floorIndex, standing)) {
    drawStandingFeature(ctx, standing, w, h, run.floorIndex);
  }

  drawCompass(ctx, run.facing, w, feedback, age);
  if (!state.combat && feedback && age < 420) {
    ctx.fillStyle = feedback.kind === 'bump' ? 'rgba(180, 60, 48, 0.82)' : 'rgba(20, 16, 12, 0.72)';
    const label = feedback.kind === 'bump' ? 'WALL' : feedback.kind === 'turn' ? 'TURNED' : 'STEP';
    ctx.font = 'bold 18px Cinzel, serif';
    ctx.textAlign = 'center';
    ctx.fillRect(w / 2 - 54, h - 42, 108, 28);
    ctx.fillStyle = '#f4ead4';
    ctx.fillText(label, w / 2, h - 22);
  }
  ctx.restore();
}

function drawCombatBanner(ctx: CanvasRenderingContext2D, line: string, w: number) {
  ctx.font = 'bold 15px Cinzel, serif';
  const boxX = w * 0.06;
  const boxW = w * 0.72;
  const maxWidth = boxW - 24;
  const words = line.split(/\s+/);
  const rows: string[] = [];
  let current = '';
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (ctx.measureText(next).width > maxWidth && current) {
      rows.push(current);
      current = word;
    } else {
      current = next;
    }
  }
  if (current) rows.push(current);
  const shown = rows.slice(0, 3);
  if (rows.length > 3) shown[2] = `${shown[2].replace(/[.\s]*$/, '')}…`;
  const lineH = 18;
  const boxH = 14 + shown.length * lineH;
  ctx.fillStyle = 'rgba(12, 10, 8, 0.9)';
  ctx.fillRect(boxX, 8, boxW, boxH);
  ctx.strokeStyle = '#c9a227';
  ctx.strokeRect(boxX, 8, boxW, boxH);
  ctx.save();
  ctx.beginPath();
  ctx.rect(boxX, 8, boxW, boxH);
  ctx.clip();
  ctx.fillStyle = '#ffe08a';
  ctx.textAlign = 'center';
  shown.forEach((row, index) => {
    ctx.fillText(row, boxX + boxW / 2, 24 + index * lineH);
  });
  ctx.restore();
}

function drawCompass(
  ctx: CanvasRenderingContext2D,
  facing: Facing,
  w: number,
  feedback: ViewFeedback,
  age: number,
) {
  const labels = ['N', 'E', 'S', 'W'];
  const cx = w - 70;
  const cy = 62;
  ctx.fillStyle = 'rgba(12, 10, 8, 0.82)';
  ctx.beginPath();
  ctx.arc(cx, cy, 46, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = feedback?.kind === 'turn' && age < 360 ? '#f0d080' : '#c9a227';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  labels.forEach((label, i) => {
    const angle = -Math.PI / 2 + i * (Math.PI / 2);
    ctx.fillStyle = i === facing ? '#ffe08a' : '#b3a48a';
    ctx.font = i === facing ? 'bold 16px Cinzel, serif' : '13px Cinzel, serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, cx + Math.cos(angle) * 30, cy + Math.sin(angle) * 30 + 5);
  });
  const dir = FACING_DELTA[facing];
  ctx.strokeStyle = '#ffe08a';
  ctx.fillStyle = '#ffe08a';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(cx - dir.dx * 8, cy - dir.dy * 8);
  ctx.lineTo(cx + dir.dx * 20, cy + dir.dy * 20);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx + dir.dx * 26, cy + dir.dy * 26);
  ctx.lineTo(cx + dir.dx * 12 - dir.dy * 8, cy + dir.dy * 12 + dir.dx * 8);
  ctx.lineTo(cx + dir.dx * 12 + dir.dy * 8, cy + dir.dy * 12 - dir.dx * 8);
  ctx.closePath();
  ctx.fill();
}

function drawStandingFeature(
  ctx: CanvasRenderingContext2D,
  tile: string,
  w: number,
  h: number,
  floorIndex: number,
) {
  const cx = w / 2;
  const feature = dungeonFeatureLabel(floorIndex, tile);
  const label = feature ?? '';
  if (!label) return;
  const boxW = Math.max(264, label.length * 9 + 28);
  ctx.fillStyle = 'rgba(12, 10, 8, 0.82)';
  ctx.fillRect(cx - boxW / 2, h - 78, boxW, 28);
  ctx.strokeStyle = '#c9a227';
  ctx.strokeRect(cx - boxW / 2, h - 78, boxW, 28);
  ctx.fillStyle = tile === '<' ? '#d8f0ff' : '#ffe08a';
  ctx.font = 'bold 14px Cinzel, serif';
  ctx.textAlign = 'center';
  ctx.fillText(label, cx, h - 58);
}

function drawStairs(
  ctx: CanvasRenderingContext2D,
  down: boolean,
  cx: number,
  far: { l: number; r: number; t: number; b: number; scale: number },
  profile: LightProfile,
  d: number,
  label: string,
  showLabel: boolean,
) {
  const stairsArt = artImage(down ? 'stairs_down' : 'stairs_up');
  if (stairsArt) {
    const height = Math.max(36, (far.b - far.t) * 0.7);
    drawSprite(ctx, stairsArt, cx, far.b - 2, height, Math.max(0.62, 1 - d * 0.08));
    if (showLabel) {
      ctx.fillStyle = down ? '#f0d080' : '#d8f0ff';
      ctx.font = `${Math.max(12, 16 * far.scale * 2)}px Cinzel, serif`;
      ctx.textAlign = 'center';
      ctx.fillText(label, cx, far.t + 18);
    }
    return;
  }
  const width = Math.max(36, (far.r - far.l) * 0.46);
  const left = cx - width / 2;
  const steps = 5;
  const stepH = Math.max(5, 9 * far.scale * 2);
  const base = down ? far.b - 8 : far.b - 8 - steps * stepH;
  for (let i = 0; i < steps; i++) {
    const y = down ? far.b - 10 - i * stepH : base + i * stepH;
    const inset = down ? i * 3 : (steps - 1 - i) * 3;
    ctx.fillStyle = shade(d, profile, down ? [92, 74, 42] : [168, 148, 92]);
    ctx.fillRect(left + inset, y, width - inset * 2, stepH - 1);
    ctx.strokeStyle = shade(d, profile, [40, 32, 20]);
    ctx.strokeRect(left + inset, y, width - inset * 2, stepH - 1);
  }
  ctx.fillStyle = down ? '#f0d080' : '#d8f0ff';
  ctx.font = `${Math.max(11, 15 * far.scale * 2)}px Cinzel, serif`;
  ctx.textAlign = 'center';
  if (showLabel) ctx.fillText(label, cx, far.t + 18);
}

function drawExitDoor(
  ctx: CanvasRenderingContext2D,
  cx: number,
  far: { l: number; r: number; t: number; b: number; scale: number },
  profile: LightProfile,
  d: number,
  label = 'Door',
  showLabel = false,
) {
  const doorArt = artImage(label === 'Door' ? 'door_wood' : 'exit_hearthwatch');
  if (doorArt) {
    const height = Math.max(48, (far.b - far.t) * 0.82);
    drawSprite(ctx, doorArt, cx, far.b - 2, height, Math.max(0.7, 1 - d * 0.08));
    if (showLabel) {
      ctx.fillStyle = '#ffe08a';
      ctx.font = `${Math.max(12, 15 * far.scale * 2)}px Cinzel, serif`;
      ctx.textAlign = 'center';
      ctx.fillText(label, cx, far.b - height - 8);
    }
    return;
  }
  const dw = Math.max(28, (far.r - far.l) * 0.28);
  const dh = Math.max(40, (far.b - far.t) * 0.62);
  const x = cx - dw / 2;
  const y = far.b - dh - 6;
  ctx.fillStyle = shade(d, profile, [92, 64, 36]);
  ctx.fillRect(x, y, dw, dh);
  ctx.strokeStyle = '#e0c070';
  ctx.lineWidth = 2;
  ctx.strokeRect(x, y, dw, dh);
  ctx.fillStyle = 'rgba(255, 220, 140, 0.35)';
  ctx.fillRect(x + 4, y + 4, dw - 8, dh * 0.35);
  ctx.fillStyle = '#ffe08a';
  ctx.beginPath();
  ctx.arc(x + dw - 8, y + dh * 0.55, 2.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.font = `${Math.max(11, 14 * far.scale * 2)}px Cinzel, serif`;
  ctx.textAlign = 'center';
  if (showLabel) ctx.fillText(label, cx, y - 6);
}

function categoryColors(category: MonsterCategory): { head: string; body: string } {
  if (category === 'undead' || category === 'boss') return { head: '#ddd6c4', body: '#8d9284' };
  if (category === 'beast') return { head: '#c4a46a', body: '#8a6230' };
  if (category === 'magical') return { head: '#9ad7ff', body: '#3d6f9c' };
  if (category === 'constructed') return { head: '#b7b1a4', body: '#6a6458' };
  return { head: '#d08a62', body: '#7a3c28' };
}

function drawMonsterShape(ctx: CanvasRenderingContext2D, category: MonsterCategory, templateId: string) {
  const colors = categoryColors(category);
  const kind = monsterTemplate(templateId).category;
  ctx.fillStyle = colors.head;
  if (kind === 'beast') {
    ctx.beginPath();
    ctx.ellipse(0, -10, 22, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = colors.body;
    ctx.beginPath();
    ctx.moveTo(-16, -18);
    ctx.lineTo(-8, -34);
    ctx.lineTo(0, -18);
    ctx.fill();
    ctx.fillRect(-18, -8, 36, 16);
  } else if (kind === 'magical') {
    ctx.beginPath();
    ctx.arc(0, -18, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(180, 220, 255, 0.45)';
    ctx.beginPath();
    ctx.arc(0, -18, 24, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'constructed') {
    ctx.fillStyle = colors.body;
    ctx.fillRect(-20, -36, 40, 48);
    ctx.fillStyle = colors.head;
    ctx.fillRect(-12, -48, 24, 14);
  } else if (kind === 'undead' || kind === 'boss') {
    ctx.beginPath();
    ctx.ellipse(0, -28, 14, 16, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = colors.body;
    ctx.fillRect(-12, -12, 24, 40);
    ctx.fillRect(-20, -8, 8, 22);
    ctx.fillRect(12, -8, 8, 22);
  } else {
    ctx.beginPath();
    ctx.ellipse(0, -28, 16, 18, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = colors.body;
    ctx.fillRect(-18, -12, 36, 42);
  }
  ctx.fillStyle = '#1a1010';
  ctx.fillRect(-8, kind === 'beast' ? -16 : -32, 5, 5);
  ctx.fillRect(4, kind === 'beast' ? -16 : -32, 5, 5);
}

function drawEnemies(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  w: number,
  h: number,
  timeMs: number,
  selectedEnemyId: string | null,
  combatView: CombatView | null = null,
  spellAiming = false,
) {
  const enemies = state.combat?.enemies.filter((e) => (combatView?.enemyHp[e.id] ?? e.hp) > 0) ?? [];
  const slots = combatEnemyLayout(enemies.length, w, h);
  enemies.forEach((enemy, i) => {
    const impact = !combatView?.showResult
      ? undefined
      : [...(state.combat?.impacts ?? [])].reverse().find((hit) => {
          if (hit.targetId !== enemy.id) return false;
          if (!combatView) return hit.seq === state.combat?.impactSeq;
          return hit.seq > combatView.impactFrom && hit.seq <= combatView.impactTo;
        });
    const fresh = !!impact;
    const shake = fresh ? Math.sin(timeMs / 28) * 7 : 0;
    const slot = slots[i];
    const x = slot.x + shake;
    const y = slot.y + Math.sin(timeMs / 300 + i) * 3;
    const scale = 1;
    const selected = selectedEnemyId === enemy.id;
    const attacking = combatView ? combatView.actorId === enemy.id : state.combat?.lastActorId === enemy.id;
    const targeted = combatView?.targetId === enemy.id;
    const monster = monsterArt(enemy.templateId);
    const size = Math.min(enemy.templateId === 'boss_warden' ? 360 : 290, Math.max(170, h * 0.72));
    ctx.save();
    ctx.translate(x, y);
    if (selected || attacking || targeted || spellAiming) {
      ctx.strokeStyle = spellAiming ? '#7ec8ff' : attacking ? '#ff8a70' : targeted ? '#9ad0ff' : '#ffe08a';
      ctx.lineWidth = spellAiming || attacking || targeted ? 4 : 3;
      ctx.beginPath();
      ctx.ellipse(0, -size * 0.48, size * 0.42, size * 0.5, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (fresh) {
      ctx.fillStyle = 'rgba(255, 210, 120, 0.28)';
      ctx.beginPath();
      ctx.ellipse(0, -size * 0.4, size * 0.34, size * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    if (monster) {
      ctx.drawImage(monster, -size / 2, -size, size, size);
    } else {
      ctx.scale(scale, scale);
      drawMonsterShape(ctx, enemy.category ?? (enemy.undead ? 'undead' : 'humanoid'), enemy.templateId);
    }
    ctx.restore();
    if (fresh && impact) {
      ctx.fillStyle = impact.text.startsWith('MISS')
        ? '#f4f4f4'
        : impact.text.startsWith('+')
          ? '#b6f0b8'
          : impact.text.startsWith('CRIT')
            ? '#ffe08a'
            : /^-?\d/.test(impact.text) || impact.text.startsWith('GLANCE')
              ? '#ffd0c4'
              : '#ffe08a';
      ctx.font = 'bold 22px Cinzel, serif';
      ctx.strokeStyle = '#1a1010';
      ctx.lineWidth = 4;
      ctx.strokeText(impact.text, x, Math.max(22, y - 36 * scale));
      ctx.fillText(impact.text, x, Math.max(22, y - 36 * scale));
    }
  });
}

export function drawAutomap(canvas: HTMLCanvasElement, run: DungeonRun): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const size = canvas.width;
  const view = 9;
  const cell = size / view;
  const originX = run.x - Math.floor(view / 2);
  const originY = run.y - Math.floor(view / 2);
  ctx.fillStyle = '#d9c297';
  ctx.fillRect(0, 0, size, size);
  const revealed = run.revealed[run.floorIndex];
  for (let vy = 0; vy < view; vy++) {
    for (let vx = 0; vx < view; vx++) {
      const x = originX + vx;
      const y = originY + vy;
      if (x < 0 || y < 0 || x > 15 || y > 15) continue;
      if (!revealed?.[y]?.[x]) {
        ctx.fillStyle = '#3a2c1c';
        ctx.fillRect(vx * cell, vy * cell, cell - 1, cell - 1);
        continue;
      }
      const walk = isWalkable(run, run.floorIndex, x, y);
      ctx.fillStyle = walk ? '#efdfb8' : '#6c5638';
      ctx.fillRect(vx * cell, vy * cell, cell - 1, cell - 1);
      const tile = tileAt(run.floorIndex, x, y);
      if (tile === '>') drawMapGlyph(ctx, vx * cell, vy * cell, cell, 'down');
      if (tile === '<') drawMapGlyph(ctx, vx * cell, vy * cell, cell, 'up');
      if (tile === 'S' || tile === 'X') drawMapGlyph(ctx, vx * cell, vy * cell, cell, 'exit');
      const secret = SECRET_DOORS.find((d) => d.floor === run.floorIndex && d.x === x && d.y === y);
      if (secret && run.detectUntilStep >= run.steps && !run.openedSecrets.includes(secret.id)) {
        ctx.strokeStyle = '#f0d080';
        ctx.strokeRect(vx * cell + 2, vy * cell + 2, cell - 5, cell - 5);
      }
      const trap = TRAPS.find((t) => t.floor === run.floorIndex && t.x === x && t.y === y);
      if (trap && run.trapSenseUntilStep >= run.steps && !run.disarmedTraps.includes(trap.id) && !run.triggeredTraps.includes(trap.id)) {
        ctx.fillStyle = '#e07070';
        ctx.fillRect(vx * cell + cell * 0.35, vy * cell + cell * 0.35, cell * 0.3, cell * 0.3);
      }
      const cache = CHESTS.find((c) => c.floor === run.floorIndex && c.x === x && c.y === y);
      if (
        cache &&
        !run.lootedChests.includes(cache.id) &&
        (!cache.hidden || run.revealedCaches.includes(cache.id) || run.detectUntilStep >= run.steps)
      ) {
        ctx.fillStyle = cache.hidden ? '#c9a227' : '#a06a28';
        ctx.fillRect(vx * cell + 5, vy * cell + 5, cell - 11, cell - 11);
      }
    }
  }
  const px = (run.x - originX) * cell + cell / 2;
  const py = (run.y - originY) * cell + cell / 2;
  const dir = FACING_DELTA[run.facing];
  const angle = Math.atan2(dir.dy, dir.dx);
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(angle);
  ctx.fillStyle = '#a52f25';
  ctx.strokeStyle = '#3b2116';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(cell * 0.48, 0);
  ctx.lineTo(-cell * 0.34, cell * 0.32);
  ctx.lineTo(-cell * 0.14, 0);
  ctx.lineTo(-cell * 0.34, -cell * 0.32);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = '#49351f';
  ctx.font = '12px Cinzel, serif';
  ctx.textAlign = 'center';
  ctx.fillText('N', size / 2, 12);
  ctx.fillStyle = '#6a3a18';
  ctx.font = 'bold 12px Cinzel, serif';
  ctx.fillText(['N', 'E', 'S', 'W'][run.facing], px + dir.dx * cell * 0.72, py + dir.dy * cell * 0.72 + 4);
}

function drawMapGlyph(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  cell: number,
  kind: 'down' | 'up' | 'exit',
) {
  const cx = x + cell / 2;
  ctx.save();
  if (kind === 'down') {
    ctx.fillStyle = '#e0a040';
    ctx.beginPath();
    ctx.moveTo(cx, y + cell - 5);
    ctx.lineTo(x + 5, y + 6);
    ctx.lineTo(x + cell - 5, y + 6);
    ctx.closePath();
    ctx.fill();
  } else if (kind === 'up') {
    ctx.fillStyle = '#7ec8e0';
    ctx.beginPath();
    ctx.moveTo(cx, y + 5);
    ctx.lineTo(x + 5, y + cell - 6);
    ctx.lineTo(x + cell - 5, y + cell - 6);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.fillStyle = '#d8c070';
    ctx.fillRect(x + 6, y + 5, cell - 12, cell - 10);
    ctx.fillStyle = '#3a2a18';
    ctx.fillRect(x + cell / 2 - 1, y + 8, 2, cell - 16);
  }
  ctx.restore();
}
