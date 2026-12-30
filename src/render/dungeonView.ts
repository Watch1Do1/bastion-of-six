import { CHESTS, SECRET_DOORS, TRAPS, tileAt } from '../data/dungeon';
import { monsterTemplate } from '../data/monsters';
import type { MonsterCategory } from '../rules/types';
import { isWalkable } from '../rules/explore';
import { monsterArt, preloadArt } from './artAssets';
import { battleBannerHeight, combatEnemyLayout, monsterAnchor, spriteDrawBox } from './battleLayout';
import { drawCorridorView } from './corridorView';
import type { DungeonRun, GameState } from '../rules/types';

export { combatEnemyLayout } from './battleLayout';

export interface CombatView {
  showResult: boolean;
  enemyHp: Record<string, number>;
  actorId: string | null;
  targetId: string | null;
  impactFrom: number;
  impactTo: number;
}
import { FACING_DELTA } from '../rules/types';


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

function drawBattleBackdrop(ctx: CanvasRenderingContext2D, w: number, h: number, timeMs: number): void {
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#1c2834');
  sky.addColorStop(0.58, '#243444');
  sky.addColorStop(1, '#141c24');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  const brickW = Math.max(42, w / 16);
  const brickH = Math.max(22, h / 14);
  for (let row = 0; row < Math.ceil((h * 0.78) / brickH); row++) {
    const offset = row % 2 === 0 ? 0 : brickW / 2;
    for (let col = -1; col < Math.ceil(w / brickW) + 1; col++) {
      const shade = 28 + ((row * 7 + col * 3) % 9);
      ctx.fillStyle = `rgb(${shade + 8}, ${shade + 16}, ${shade + 24})`;
      ctx.fillRect(col * brickW + offset + 1, row * brickH + 1, brickW - 2, brickH - 2);
    }
  }
  const floorY = h * 0.78;
  ctx.fillStyle = '#1a242e';
  ctx.fillRect(0, floorY, w, h - floorY);
  ctx.strokeStyle = 'rgba(196, 168, 112, 0.42)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, floorY + 0.5);
  ctx.lineTo(w, floorY + 0.5);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(170, 190, 210, 0.16)';
  ctx.lineWidth = 1;
  for (let y = floorY + 14; y < h; y += 16) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  for (let x = 0; x < w; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, floorY);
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
    if (line) drawCombatBanner(ctx, line, w, h);
    ctx.restore();
    return;
  }
  drawCorridorView(ctx, state, timeMs);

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

function drawCombatBanner(ctx: CanvasRenderingContext2D, line: string, w: number, h: number) {
  const bannerH = battleBannerHeight(h);
  ctx.fillStyle = 'rgba(12, 10, 8, 0.94)';
  ctx.fillRect(0, 0, w, bannerH);
  ctx.strokeStyle = '#c9a227';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, bannerH - 0.5);
  ctx.lineTo(w, bannerH - 0.5);
  ctx.stroke();
  ctx.font = 'bold 13px Cinzel, serif';
  ctx.fillStyle = '#ffe08a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const maxWidth = w - 16;
  let shown = line;
  if (ctx.measureText(shown).width > maxWidth) {
    while (shown.length > 1 && ctx.measureText(`${shown}…`).width > maxWidth) shown = shown.slice(0, -1);
    shown = `${shown.trimEnd()}…`;
  }
  ctx.fillText(shown, w / 2, bannerH / 2 + 0.5);
  ctx.textBaseline = 'alphabetic';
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
    const shake = fresh ? Math.sin(timeMs / 28) * 5 : 0;
    const slot = slots[i];
    const x = Math.min(w - slot.ringRx - 3, Math.max(slot.ringRx + 3, slot.x + shake));
    const selected = selectedEnemyId === enemy.id;
    const attacking = combatView ? combatView.actorId === enemy.id : state.combat?.lastActorId === enemy.id;
    const targeted = combatView?.targetId === enemy.id;
    const monster = monsterArt(enemy.templateId);
    const anchor = monsterAnchor(enemy.templateId);
    ctx.save();
    ctx.fillStyle = 'rgba(8, 10, 14, 0.38)';
    ctx.beginPath();
    ctx.ellipse(x, slot.groundY + 2, slot.size * 0.28, Math.max(4, slot.size * 0.045), 0, 0, Math.PI * 2);
    ctx.fill();
    if (selected || attacking || targeted || spellAiming) {
      ctx.strokeStyle = spellAiming ? '#7ec8ff' : attacking ? '#ff8a70' : targeted ? '#9ad0ff' : '#ffe08a';
      ctx.lineWidth = spellAiming || attacking || targeted ? 4 : 3;
      ctx.beginPath();
      ctx.ellipse(x, slot.ringCy, slot.ringRx, slot.ringRy, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (fresh) {
      ctx.fillStyle = 'rgba(255, 210, 120, 0.28)';
      ctx.beginPath();
      ctx.ellipse(x, slot.ringCy, slot.ringRx * 0.82, slot.ringRy * 0.82, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    if (monster && monster.complete && monster.naturalWidth > 0) {
      const box = spriteDrawBox(slot, anchor, monster.naturalWidth, monster.naturalHeight);
      const dx = box.dx + (x - slot.x);
      ctx.drawImage(monster, dx, box.dy, box.dw, box.dh);
    } else {
      const shapeScale = Math.max(0.7, slot.size / 180);
      ctx.translate(x, slot.groundY);
      ctx.scale(shapeScale, shapeScale);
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
      const textY = Math.max(battleBannerHeight(h) + 18, slot.top + 16);
      ctx.strokeText(impact.text, x, textY);
      ctx.fillText(impact.text, x, textY);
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
