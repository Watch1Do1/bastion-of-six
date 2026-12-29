import { emptyParty } from './party';
import type { GameState } from './types';

export function createTitleState(seed: number, now: number): GameState {
  return {
    version: 1,
    screen: 'title',
    rngSeed: seed,
    rngCursor: 0,
    gold: 0,
    stash: [],
    party: emptyParty(),
    townBuilding: 'square',
    selectedCharacterId: null,
    tavernGuestId: null,
    dungeon: null,
    combat: null,
    camp: null,
    chest: null,
    loot: null,
    pendingTransition: null,
    combatCommandMode: 'planAhead',
    pendingBossVictory: false,
    log: [],
    lastSaveAt: null,
    lastCombatResult: null,
    bossDefeated: false,
    createdAt: now,
    leaderPeerId: 'local',
  };
}

export function createNewGame(seed: number, now: number): GameState {
  return {
    ...createTitleState(seed, now),
    screen: 'create',
    gold: 120,
    log: [{ t: now, text: 'A new company gathers at Hearthwatch.' }],
  };
}
