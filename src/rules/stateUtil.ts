import type { GameEvent, GameState } from './types';

export function cloneState(state: GameState): GameState {
  return structuredClone(state);
}

export function pushLog(state: GameState, text: string, now = 0): void {
  state.log = [...state.log.slice(-80), { t: now, text }];
}

export function event(type: string, message?: string, payload?: Record<string, unknown>): GameEvent {
  return { type, message, payload };
}

export function rngOf(state: GameState) {
  return { seed: state.rngSeed, cursor: state.rngCursor };
}

export function writeRng(state: GameState, rng: { seed: number; cursor: number }): void {
  state.rngSeed = rng.seed;
  state.rngCursor = rng.cursor;
}

export function getCharacter(state: GameState, id: string) {
  return state.party.find((c) => c?.id === id) ?? undefined;
}

export function replaceCharacter(state: GameState, next: NonNullable<GameState['party'][number]>): void {
  state.party = state.party.map((c) => (c?.id === next.id ? next : c)) as GameState['party'];
}
