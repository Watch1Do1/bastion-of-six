import type { LightProfile } from '../data/light';

export type LightKind = 'dark' | 'torch' | 'light';
export type FaceKind = 'front' | 'side' | 'floor' | 'ceiling';

/** Ossuary wall texture holds about seven brick courses. */
export const WALL_BRICK_COURSES = 7;
/**
 * Depth-0 walls extend past the canvas. The visible band is 1 / (2 * CELL_H)
 * of the projected wall, so 1.75 tiles shows about seven courses.
 */
export const WALL_TILES_PER_CELL = 1.7;
/** Side walls foreshorten, so the horizontal tile count stays a little lower than the course count. */
export const WALL_TILES_ACROSS = 0.72;
export const FLOOR_TILES_PER_CELL = 0.26;
export const CEILING_TILES_PER_CELL = 0.72;
export const NEAR_WALL_VISIBLE_FRACTION = 1 / (2 * 0.88);

export function brickCoursesPerWall(): number {
  return WALL_BRICK_COURSES * WALL_TILES_PER_CELL;
}

export function visibleBrickCourses(): number {
  return brickCoursesPerWall() * NEAR_WALL_VISIBLE_FRACTION;
}

export function lightKindFor(profile: LightProfile): LightKind {
  if (profile.id === 'ambient') return 'dark';
  if (profile.id === 'combat') return 'light';
  if (profile.id === 'torch') return 'torch';
  if (profile.warmth <= 0.28 && profile.viewDepth <= 4) return 'dark';
  return 'light';
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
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

/** Near walls stay dimly textured; the far end settles on near-black brown instead of a flat black slab. */
const DARK_CURVE: Array<[number, number]> = [
  [0, 1.22],
  [0.8, 1.05],
  [1.2, 0.72],
  [1.6, 0.42],
  [2.05, 0.24],
  [2.55, 0.16],
  [3.2, 0.12],
  [5, 0.08],
];

const TORCH_CURVE: Array<[number, number]> = [
  [0, 1.08],
  [1, 1.0],
  [2, 0.86],
  [3, 0.7],
  [3.6, 0.58],
  [4.2, 0.48],
  [4.8, 0.26],
  [5.5, 0.12],
  [6.4, 0.05],
];

const LIGHT_CURVE: Array<[number, number]> = [
  [0, 1.16],
  [1, 1.12],
  [2, 1.08],
  [3, 1.02],
  [4, 0.96],
  [5, 0.88],
  [6, 0.78],
  [6.6, 0.5],
  [7.2, 0.22],
  [8, 0.08],
];

export function corridorBrightness(kind: LightKind, depth: number, lat = 0, flicker = 1): number {
  const base = curve(depth, kind === 'dark' ? DARK_CURVE : kind === 'torch' ? TORCH_CURVE : LIGHT_CURVE);
  const lateral = Math.max(0, Math.abs(lat) - 0.5);
  const side = kind === 'light' ? Math.max(0.84, 1 - lateral * 0.05) : kind === 'torch' ? Math.max(0.72, 1 - lateral * 0.08) : Math.max(0.64, 1 - lateral * 0.1);
  return Math.max(0, base * side * flicker);
}

export function faceShade(face: FaceKind, kind: LightKind): number {
  if (face === 'side') return kind === 'dark' ? 0.9 : 0.86;
  if (face === 'ceiling') return kind === 'light' ? 0.94 : kind === 'torch' ? 0.92 : 0.78;
  if (face === 'floor') return kind === 'torch' ? 1.12 : kind === 'light' ? 1.08 : 1.18;
  return 1;
}

export function tilesForFace(face: FaceKind): number {
  if (face === 'floor') return FLOOR_TILES_PER_CELL;
  if (face === 'ceiling') return CEILING_TILES_PER_CELL;
  return WALL_TILES_PER_CELL;
}

export function wallTilesAcross(): number {
  return WALL_TILES_ACROSS;
}
