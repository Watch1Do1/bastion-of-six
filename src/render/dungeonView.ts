import { CHESTS, SECRET_DOORS, TRAPS, tileAt } from '../data/dungeon';
import { isSecretClosed, isWalkable, viewDepth } from '../rules/explore';
import type { DungeonRun, Facing, GameState } from '../rules/types';
import { FACING_DELTA } from '../rules/types';

function leftOf(facing: Facing): Facing {
  return ((facing + 3) % 4) as Facing;
}
function rightOf(facing: Facing): Facing {
  return ((facing + 1) % 4) as Facing;
}

function shade(depth: number, light: number, base: [number, number, number]): string {
  const falloff = Math.max(0.38, light - depth * 0.11);
  const r = Math.round(Math.min(255, base[0] * falloff));
  const g = Math.round(Math.min(255, base[1] * falloff));
  const b = Math.round(Math.min(255, base[2] * falloff));
  return `rgb(${r},${g},${b})`;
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
) {
  drawQuad(
    ctx,
    [
      [x1, y1],
      [x2, y2],
      [x3, y3],
      [x4, y4],
    ],
    fill,
    mortar,
  );
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.lineTo(x3, y3);
  ctx.lineTo(x4, y4);
  ctx.closePath();
  ctx.clip();
  ctx.strokeStyle = mortar;
  ctx.globalAlpha = 0.45;
  const minY = Math.min(y1, y2, y3, y4);
  const maxY = Math.max(y1, y2, y3, y4);
  const step = Math.max(10, (maxY - minY) / 7);
  for (let y = minY + step; y < maxY - 4; y += step) {
    ctx.beginPath();
    ctx.moveTo(Math.min(x1, x4), y);
    ctx.lineTo(Math.max(x2, x3), y);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawDungeonView(
  canvas: HTMLCanvasElement,
  state: GameState,
  timeMs: number,
): void {
  const ctx = canvas.getContext('2d');
  const run = state.dungeon;
  if (!ctx || !run) return;
  const w = canvas.width;
  const h = canvas.height;
  const lit = run.lightUntilStep >= run.steps;
  const depthMax = viewDepth(run);
  const flicker = 0.96 + Math.sin(timeMs / 180) * 0.025 + Math.sin(timeMs / 73) * 0.015;
  const light = (lit ? 1.18 : 1.02) * flicker;

  ctx.fillStyle = '#1a1612';
  ctx.fillRect(0, 0, w, h);

  const cx = w / 2;
  const cy = h / 2;
  const fwd = FACING_DELTA[run.facing];

  const plane = (depth: number) => {
    const scale = 1 / (1 + depth * 0.58);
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
    const wallColor = shade(d, light, [186, 162, 128]);
    const wallDark = shade(d, light, [142, 118, 90]);
    const mortar = shade(d, light * 0.9, [72, 56, 40]);
    const floorColor = shade(d, light, [118, 92, 64]);
    const ceilColor = shade(d, light * 0.85, [78, 70, 62]);

    drawQuad(
      ctx,
      [
        [near.l, near.t],
        [near.r, near.t],
        [far.r, far.t],
        [far.l, far.t],
      ],
      ceilColor,
    );
    drawQuad(
      ctx,
      [
        [near.l, near.b],
        [near.r, near.b],
        [far.r, far.b],
        [far.l, far.b],
      ],
      floorColor,
      mortar,
    );

    const leftBlocked = !isWalkable(run, run.floorIndex, cellX + left.dx, cellY + left.dy);
    const rightBlocked = !isWalkable(run, run.floorIndex, cellX + right.dx, cellY + right.dy);
    const frontBlocked = !isWalkable(run, run.floorIndex, cellX + fwd.dx, cellY + fwd.dy);

    if (leftBlocked) {
      drawWall(ctx, near.l, near.t, far.l, far.t, far.l, far.b, near.l, near.b, wallDark, mortar);
    } else {
      drawQuad(
        ctx,
        [
          [near.l, near.t],
          [far.l, far.t],
          [far.l, far.b],
          [near.l, near.b],
        ],
        shade(d + 1, light * 0.75, [54, 44, 34]),
      );
    }
    if (rightBlocked) {
      drawWall(ctx, near.r, near.t, far.r, far.t, far.r, far.b, near.r, near.b, wallDark, mortar);
    } else {
      drawQuad(
        ctx,
        [
          [near.r, near.t],
          [far.r, far.t],
          [far.r, far.b],
          [near.r, near.b],
        ],
        shade(d + 1, light * 0.75, [54, 44, 34]),
      );
    }

    const tile = tileAt(run.floorIndex, cellX, cellY);
    if (tile === '>' || tile === '<') {
      ctx.fillStyle = shade(d, light, [196, 164, 72]);
      const sw = (far.r - far.l) * 0.42;
      ctx.fillRect(cx - sw / 2, far.b - 16 * far.scale * 2, sw, 10);
      ctx.fillStyle = '#2a2010';
      ctx.font = `${Math.max(11, 16 * far.scale * 2)}px Cinzel, serif`;
      ctx.textAlign = 'center';
      ctx.fillText(tile === '>' ? 'STAIRS DOWN' : 'STAIRS UP', cx, far.b - 20);
    }
    if (tile === 'X') {
      ctx.fillStyle = '#e0c060';
      ctx.fillRect(cx - 14, far.t + 12, 28, far.b - far.t - 28);
    }
    const chest = CHESTS.find((c) => c.floor === run.floorIndex && c.x === cellX && c.y === cellY);
    if (chest && !run.lootedChests.includes(chest.id) && d <= 3) {
      ctx.fillStyle = '#a06a28';
      const cw = Math.max(18, (far.r - far.l) * 0.2);
      ctx.fillRect(cx - cw / 2, far.b - cw * 0.7, cw, cw * 0.55);
      ctx.strokeStyle = '#e0c070';
      ctx.strokeRect(cx - cw / 2, far.b - cw * 0.7, cw, cw * 0.55);
    }
    const trap = TRAPS.find((t) => t.floor === run.floorIndex && t.x === cellX && t.y === cellY);
    if (trap && (run.triggeredTraps.includes(trap.id) || run.disarmedTraps.includes(trap.id))) {
      ctx.fillStyle = trap.kind === 'spikes' ? '#8a3830' : '#386080';
      ctx.fillRect(cx - 10, far.b - 12, 20, 7);
    }

    if (frontBlocked) {
      const secret = isSecretClosed(run, run.floorIndex, cellX + fwd.dx, cellY + fwd.dy);
      const detected = run.detectUntilStep >= run.steps;
      const fill = secret && detected ? shade(d, light, [168, 132, 72]) : wallColor;
      drawWall(ctx, far.l, far.t, far.r, far.t, far.r, far.b, far.l, far.b, fill, mortar);
      if (secret && detected) {
        ctx.strokeStyle = '#f0d080';
        ctx.lineWidth = 3;
        ctx.strokeRect(far.l + 10, far.t + 10, far.r - far.l - 20, far.b - far.t - 20);
      }
      break;
    }
  }

  const glow = ctx.createRadialGradient(w * 0.16, h * 0.38, 8, w * 0.16, h * 0.38, w * 0.42);
  glow.addColorStop(0, `rgba(255, 176, 78, ${lit ? 0.2 : 0.14})`);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = '#c9843a';
  ctx.beginPath();
  ctx.ellipse(w * 0.12, h * 0.4, 7, 11, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f0d080';
  ctx.beginPath();
  ctx.ellipse(w * 0.12, h * 0.38, 3, 5, 0, 0, Math.PI * 2);
  ctx.fill();

  if (!lit) {
    ctx.fillStyle = 'rgba(8,6,4,0.1)';
    ctx.fillRect(0, 0, w, h);
  }

  const vig = ctx.createRadialGradient(cx, cy, h * 0.32, cx, cy, h * 0.86);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.22)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);

  if (state.combat) {
    drawEnemies(ctx, state, w, h, timeMs);
  }
}

function drawEnemies(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  w: number,
  h: number,
  timeMs: number,
) {
  const enemies = state.combat?.enemies.filter((e) => e.hp > 0) ?? [];
  enemies.forEach((enemy, i) => {
    const x = w * (0.32 + i * 0.18);
    const y = h * 0.54 + Math.sin(timeMs / 300 + i) * 4;
    const scale = enemy.templateId === 'boss_warden' ? 1.4 : 1.1;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.fillStyle = enemy.undead ? '#ddd6c4' : '#b45a38';
    ctx.beginPath();
    ctx.ellipse(0, -28, 16, 18, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = enemy.undead ? '#b0b6a4' : '#7a3c28';
    ctx.fillRect(-18, -12, 36, 42);
    ctx.fillStyle = '#1a1010';
    ctx.fillRect(-8, -32, 5, 5);
    ctx.fillRect(4, -32, 5, 5);
    ctx.restore();
    ctx.fillStyle = '#f4ead4';
    ctx.font = '13px Cinzel, serif';
    ctx.textAlign = 'center';
    ctx.fillText(enemy.name, x, y + 52);
    const pct = enemy.hp / enemy.maxHp;
    ctx.fillStyle = '#2a1810';
    ctx.fillRect(x - 30, y + 58, 60, 7);
    ctx.fillStyle = '#c4453c';
    ctx.fillRect(x - 30, y + 58, 60 * pct, 7);
  });
}

export function drawAutomap(canvas: HTMLCanvasElement, run: DungeonRun): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const size = canvas.width;
  const cell = size / 16;
  ctx.fillStyle = '#12100e';
  ctx.fillRect(0, 0, size, size);
  const revealed = run.revealed[run.floorIndex];
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      if (!revealed?.[y]?.[x]) continue;
      const walk = isWalkable(run, run.floorIndex, x, y);
      ctx.fillStyle = walk ? '#8a7350' : '#3a3024';
      ctx.fillRect(x * cell, y * cell, cell - 0.5, cell - 0.5);
      const tile = tileAt(run.floorIndex, x, y);
      if (tile === '>' || tile === '<') {
        ctx.fillStyle = '#e0c060';
        ctx.fillRect(x * cell + 3, y * cell + 3, cell - 6, cell - 6);
      }
      if (tile === 'X') {
        ctx.fillStyle = '#6ab0c9';
        ctx.fillRect(x * cell + 3, y * cell + 3, cell - 6, cell - 6);
      }
      const secret = SECRET_DOORS.find((d) => d.floor === run.floorIndex && d.x === x && d.y === y);
      if (secret && run.detectUntilStep >= run.steps && !run.openedSecrets.includes(secret.id)) {
        ctx.strokeStyle = '#f0d080';
        ctx.strokeRect(x * cell + 1, y * cell + 1, cell - 3, cell - 3);
      }
    }
  }
  ctx.fillStyle = '#ffe08a';
  const px = run.x * cell + cell / 2;
  const py = run.y * cell + cell / 2;
  ctx.beginPath();
  ctx.arc(px, py, cell * 0.28, 0, Math.PI * 2);
  ctx.fill();
  const dir = FACING_DELTA[run.facing];
  ctx.strokeStyle = '#ffe08a';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(px, py);
  ctx.lineTo(px + dir.dx * cell * 0.45, py + dir.dy * cell * 0.45);
  ctx.stroke();
}
