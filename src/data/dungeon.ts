import type { Facing, TrapKind } from '../rules/types';
import { FACING_DELTA } from '../rules/types';

export interface SecretDoor {
  id: string;
  floor: number;
  x: number;
  y: number;
}

export interface TrapDef {
  id: string;
  floor: number;
  x: number;
  y: number;
  kind: TrapKind;
}

export interface ChestDef {
  id: string;
  floor: number;
  x: number;
  y: number;
  gold: number;
  items: string[];
  lootTableId: string;
  trap: TrapKind | null;
  hidden: boolean;
  kind: 'chest' | 'cache';
}

export interface FixedEncounter {
  id: string;
  floor: number;
  x: number;
  y: number;
  monsters: string[];
}

export const DUNGEON_ID = 'dng_sunken_ossuary';
export const DUNGEON_NAME = 'Sunken Ossuary';
export const CITY_NAME = 'Hearthwatch';

export const FLOOR_MAPS: string[][] = [
  [
    '################',
    '#S....##......##',
    '#...........C.##',
    '#.....##......##',
    '#.....###.######',
    '##.######.######',
    '##.####.....####',
    '#..T.##.....####',
    '#..........D...#',
    '#....##........#',
    '#....###.##..E.#',
    '###.####.##....#',
    '###.##....#....#',
    '###.....>.######',
    '######...#######',
    '################',
  ],
  [
    '################',
    '#<...##.......##',
    '#.............##',
    '#....##.....C.##',
    '##.####.......##',
    '##.########.####',
    '#.....#####.####',
    '#.....##......##',
    '#..P..........##',
    '#.....##..E...##',
    '#.....##......##',
    '####.######.####',
    '##............##',
    '##..T........>##',
    '##............##',
    '################',
  ],
  [
    '################',
    '#<...#....#....#',
    '#..............#',
    '#....#....#..C.#',
    '##.########....#',
    '##.##########.##',
    '#......##......#',
    '#......##...E..#',
    '#..P...........#',
    '#......##......#',
    '####.#######.###',
    '####.........###',
    '####........####',
    '####....B...####',
    '####........####',
    '################',
  ],
];

export const SECRET_DOORS: SecretDoor[] = [{ id: 'sec_f1_vault', floor: 0, x: 11, y: 8 }];

export const TRAPS: TrapDef[] = [
  { id: 'trap_f1_spikes', floor: 0, x: 3, y: 7, kind: 'spikes' },
  { id: 'trap_f2_dart', floor: 1, x: 3, y: 8, kind: 'poisonDart' },
  { id: 'trap_f2_spikes', floor: 1, x: 4, y: 13, kind: 'spikes' },
  { id: 'trap_f3_dart', floor: 2, x: 3, y: 8, kind: 'poisonDart' },
];

export const CHESTS: ChestDef[] = [
  { id: 'chest_f1', floor: 0, x: 12, y: 2, gold: 35, items: ['con_potion'], lootTableId: 'chest_f1', trap: 'poisonNeedle', hidden: false, kind: 'chest' },
  { id: 'chest_f2', floor: 1, x: 12, y: 3, gold: 55, items: ['wpn_spear', 'con_antidote'], lootTableId: 'chest_f2', trap: 'gas', hidden: false, kind: 'chest' },
  { id: 'chest_f3', floor: 2, x: 13, y: 3, gold: 80, items: ['arm_chain', 'con_ether'], lootTableId: 'chest_f3', trap: 'spikes', hidden: false, kind: 'chest' },
  { id: 'cache_f1', floor: 0, x: 3, y: 9, gold: 18, items: [], lootTableId: 'cache_f1', trap: 'poisonNeedle', hidden: true, kind: 'cache' },
  { id: 'cache_f2', floor: 1, x: 6, y: 8, gold: 28, items: [], lootTableId: 'cache_f2', trap: 'gas', hidden: true, kind: 'cache' },
  { id: 'cache_f3', floor: 2, x: 4, y: 8, gold: 40, items: [], lootTableId: 'cache_f3', trap: null, hidden: true, kind: 'cache' },
];

export const FIXED_ENCOUNTERS: FixedEncounter[] = [
  { id: 'fix_f1_vault', floor: 0, x: 13, y: 10, monsters: ['skeleton', 'wolf'] },
  { id: 'fix_f2_hall', floor: 1, x: 10, y: 9, monsters: ['orc', 'spider'] },
  { id: 'fix_f3_guard', floor: 2, x: 12, y: 7, monsters: ['plated', 'wisp'] },
];

export const BOSS_TILE = { floor: 2, x: 8, y: 13, monsters: ['boss_warden', 'skeleton'] };

/**
 * Hallway or room for each walkable tile. A tile is a room when at least five
 * of its eight neighbors are open; narrower passages are hallways.
 */
export const SPACE_MAPS: string[][] = [
  [
    '################',
    '#HRRRH##HRRRRH##',
    '#RRRRRHHRRRRRR##',
    '#RRRRR##RRRRRH##',
    '#HRRRH###H######',
    '##H######H######',
    '##H####HRRRH####',
    '#HRRH##RRRRR####',
    '#RRRRHHRRRRRRRH#',
    '#RRRR##RRRRRRRR#',
    '#HRRH###H##RRRR#',
    '###H####H##RRRR#',
    '###H##HRRH#HRRH#',
    '###HHHRRRH######',
    '######HRH#######',
    '################',
  ],
  [
    '################',
    '#HRRH##HRRRRRH##',
    '#RRRRHHRRRRRRR##',
    '#HRRH##RRRRRRR##',
    '##H####HRRRRRH##',
    '##H########H####',
    '#HRRRH#####H####',
    '#RRRRR##HRRRRH##',
    '#RRRRRHHRRRRRR##',
    '#RRRRR##RRRRRR##',
    '#HRRRH##HRRRRH##',
    '####R######R####',
    '##HRRRRRRRRRRH##',
    '##RRRRRRRRRRRR##',
    '##HRRRRRRRRRRH##',
    '################',
  ],
  [
    '################',
    '#HRRH#HRRH#HRRH#',
    '#RRRRRRRRRRRRRR#',
    '#HRRH#HRRH#RRRR#',
    '##H########HRRH#',
    '##H##########R##',
    '#HRRRRH##HRRRRH#',
    '#RRRRRR##RRRRRR#',
    '#RRRRRRHHRRRRRR#',
    '#HRRRRH##HRRRRH#',
    '####R#######R###',
    '####HRRRRRRRH###',
    '####RRRRRRRR####',
    '####RRRRRRRR####',
    '####HRRRRRRH####',
    '################',
  ],
];

export function spaceAt(floor: number, x: number, y: number): 'hallway' | 'room' {
  const mark = SPACE_MAPS[floor]?.[y]?.[x];
  return mark === 'H' ? 'hallway' : 'room';
}

/** Labels for stairs, doors, and the Hearthwatch stair. Floor-to-floor stairs stay up or down. */
export function dungeonFeatureLabel(floor: number, tile: string): string | null {
  if (floor === 0 && (tile === 'S' || tile === 'X')) return 'Stairs up to Hearthwatch';
  if (tile === '>') return 'Stairs down';
  if (tile === '<') return 'Stairs up';
  if (tile === 'D') return 'Door';
  if (tile === 'S' || tile === 'X') return 'Stairs up to Hearthwatch';
  return null;
}

export function tileAt(floor: number, x: number, y: number): string {
  if (x < 0 || y < 0 || x >= 16 || y >= 16) return '#';
  return FLOOR_MAPS[floor][y][x];
}

export function isStairsTile(tile: string): boolean {
  return tile === '>' || tile === '<' || tile === 'S' || tile === 'X';
}

/**
 * Stairs sit on one fixed side of their cell.
 * The default is the first wall in north, east, south, west order.
 * A stairs cell with no wall uses north.
 */
export function stairsFacing(floor: number, x: number, y: number): Facing | null {
  if (!isStairsTile(tileAt(floor, x, y))) return null;
  for (const facing of [0, 1, 2, 3] as Facing[]) {
    const delta = FACING_DELTA[facing];
    if (tileAt(floor, x + delta.dx, y + delta.dy) === '#') return facing;
  }
  return 0;
}

/** Stairs draw only when the camera faces the side the stairs belong to. */
export function stairsFaceCamera(floor: number, x: number, y: number, facing: Facing): boolean {
  return stairsFacing(floor, x, y) === facing;
}

/** Floor-1 exit uses the Hearthwatch arch. Other stairs use the up or down art. */
export function stairsArtId(floor: number, tile: string): string | null {
  if (tile === '>') return 'stairs_down';
  if (tile === 'S' || tile === 'X' || (floor === 0 && tile === '<')) return 'exit_hearthwatch';
  if (tile === '<') return 'stairs_up';
  return null;
}

export function findStart(floor: number): { x: number; y: number } {
  const mark = floor === 0 ? 'S' : '<';
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      if (FLOOR_MAPS[floor][y][x] === mark) return { x, y };
    }
  }
  return { x: 1, y: 1 };
}

export function findStairsDown(floor: number): { x: number; y: number } | null {
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      if (FLOOR_MAPS[floor][y][x] === '>') return { x, y };
    }
  }
  return null;
}
