export type WallPattern = 'brick' | 'rough' | 'clay';

export interface FloorMaterial {
  id: string;
  name: string;
  pattern: WallPattern;
  wallFront: [number, number, number];
  wallSide: [number, number, number];
  mortar: [number, number, number];
  floor: [number, number, number];
  ceiling: [number, number, number];
  fog: [number, number, number];
}

/** Per-floor wall sets. Later towns or player-built dungeons can swap these. */
export const FLOOR_MATERIALS: FloorMaterial[] = [
  {
    id: 'ossuary_clay',
    name: 'Ossuary Clay',
    pattern: 'clay',
    wallFront: [148, 128, 112],
    wallSide: [96, 82, 72],
    mortar: [58, 48, 42],
    floor: [92, 80, 68],
    ceiling: [52, 50, 52],
    fog: [12, 14, 18],
  },
  {
    id: 'barrow_brick',
    name: 'Barrow Brick',
    pattern: 'brick',
    wallFront: [128, 96, 88],
    wallSide: [82, 62, 58],
    mortar: [48, 38, 36],
    floor: [74, 66, 60],
    ceiling: [42, 40, 44],
    fog: [10, 12, 16],
  },
  {
    id: 'warden_stone',
    name: 'Warden Stone',
    pattern: 'rough',
    wallFront: [132, 138, 146],
    wallSide: [78, 84, 94],
    mortar: [42, 46, 54],
    floor: [74, 78, 84],
    ceiling: [36, 40, 48],
    fog: [8, 10, 16],
  },
];

export function materialForFloor(floorIndex: number): FloorMaterial {
  return FLOOR_MATERIALS[Math.max(0, Math.min(FLOOR_MATERIALS.length - 1, floorIndex))] ?? FLOOR_MATERIALS[0];
}
