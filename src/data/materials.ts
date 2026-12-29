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
    wallFront: [176, 132, 96],
    wallSide: [118, 84, 62],
    mortar: [72, 48, 34],
    floor: [112, 86, 58],
    ceiling: [62, 52, 46],
    fog: [18, 14, 12],
  },
  {
    id: 'barrow_brick',
    name: 'Barrow Brick',
    pattern: 'brick',
    wallFront: [148, 92, 78],
    wallSide: [96, 58, 52],
    mortar: [58, 36, 32],
    floor: [86, 70, 58],
    ceiling: [48, 40, 42],
    fog: [12, 10, 14],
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
