import { emptyParty } from './party';
import type { GameState } from './types';

export function createTitleState(seed: number, now: number): GameState {
  return {
    version: 2,
    screen: 'title',
    rngSeed: seed,
    rngCursor: 0,
    gold: 0,
    stash: [],
    heroes: [],
    activeHeroId: null,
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
    pendingChestOpen: null,
    trapBanner: null,
    turnTimerSeconds: 25,
    playbackSpeed: 'normal',
    showCombatDetails: false,
    pendingBossVictory: false,
    log: [],
    lastSaveAt: null,
    lastCombatResult: null,
    expeditionLoss: null,
    bossDefeated: false,
    createdAt: now,
    leaderPeerId: 'local',
    partyChat: [],
    identifyRequest: null,
    lightOffer: null,
    careOffer: null,
    readOffer: null,
    drinkOffer: null,
    torchOffer: null,
    reduceMotion: false,
    equipNotice: null,
    equipSwapNote: null,
    ammoKitGranted: true,
  };
}

export function createNewGame(seed: number, now: number): GameState {
  return {
    ...createTitleState(seed, now),
    screen: 'create',
    gold: 120,
    log: [{ t: now, text: 'A new hero arrives at Hearthwatch.' }],
  };
}
