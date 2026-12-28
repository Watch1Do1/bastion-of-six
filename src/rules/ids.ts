import type { RngState } from './rng';
import { nextInt } from './rng';

export function makeId(rng: RngState, prefix: string): { rng: RngState; id: string } {
  const a = nextInt(rng, 0, 0xffff);
  const b = nextInt(a.rng, 0, 0xffff);
  return { rng: b.rng, id: `${prefix}_${a.value.toString(16)}${b.value.toString(16)}` };
}
