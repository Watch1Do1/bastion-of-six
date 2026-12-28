export interface RngState {
  seed: number;
  cursor: number;
}

function mulberry32(a: number): number {
  let t = (a + 0x6d2b79f5) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function nextFloat(rng: RngState): { rng: RngState; value: number } {
  const cursor = rng.cursor + 1;
  const mixed = (rng.seed + Math.imul(cursor, 0x9e3779b9)) | 0;
  return { rng: { seed: rng.seed, cursor }, value: mulberry32(mixed) };
}

export function nextInt(rng: RngState, min: number, max: number): { rng: RngState; value: number } {
  const rolled = nextFloat(rng);
  const span = max - min + 1;
  return { rng: rolled.rng, value: min + Math.floor(rolled.value * span) };
}

export function rollDie(rng: RngState, sides: number): { rng: RngState; value: number } {
  return nextInt(rng, 1, sides);
}

export function chance(rng: RngState, probability: number): { rng: RngState; hit: boolean } {
  const rolled = nextFloat(rng);
  return { rng: rolled.rng, hit: rolled.value < probability };
}

export function pickOne<T>(rng: RngState, items: T[]): { rng: RngState; value: T } {
  if (items.length === 0) {
    throw new Error('pickOne requires a non-empty list');
  }
  const rolled = nextInt(rng, 0, items.length - 1);
  return { rng: rolled.rng, value: items[rolled.value] };
}

export function cloneRng(seed: number, cursor: number): RngState {
  return { seed, cursor };
}
