import { defaultPortraitId, isMercPortraitLook, isPaintedPortraitId, mercPortraitId, portraitForOfferId } from '../data/art';
import { classDef, disciplineDef } from '../data/progression';
import { defaultQuickSlots, refreshDerived } from './character';
import { startingHp } from './resources';
import { heroFromCharacter } from './heroes';
import { emptyParty, normalizeParty } from './party';
import { clampAttributes } from '../data/attributes';
import { revealAround } from './explore';
import { repairRecoveredMercenaries } from './mercenaries';
import { grantMissingQuivers } from './ammo';
import { settleMercenaryTraining } from './training';
import { MAP_SIZE, SAVE_KEY, type Character, type GameState } from './types';

type CharacterAttributes = Character['attributes'] & { pie?: number };

function stripIdentityFields(member: Character): Character {
  const next = { ...member } as Character & { gender?: string; sex?: string };
  delete next.gender;
  delete next.sex;
  return next;
}

export function serializeState(state: GameState): string {
  const clean: GameState = {
    ...state,
    party: state.party.map((member) => (member ? stripIdentityFields(member) : member)) as GameState['party'],
    heroes: state.heroes.map((hero) => ({
      ...hero,
      character: stripIdentityFields(hero.character),
      mercenaries: hero.mercenaries.map((merc) => ({ ...merc, character: stripIdentityFields(merc.character) })),
    })),
  };
  return JSON.stringify(clean);
}

function normalizeCharacter(member: Character): Character {
  const attrs = member.attributes as CharacterAttributes;
  if (attrs.faith == null && attrs.pie != null) {
    attrs.faith = attrs.pie;
    delete attrs.pie;
  }
  if (!member.combatQuickSlots || !member.exploreQuickSlots) {
    const defaults = defaultQuickSlots(member.knownSpellIds ?? []);
    member.combatQuickSlots = member.combatQuickSlots ?? defaults.combatQuickSlots;
    member.exploreQuickSlots = member.exploreQuickSlots ?? defaults.exploreQuickSlots;
  }
  if (member.controller !== 'ai' && member.controller !== 'player') {
    member.controller = member.mercRole ? 'ai' : 'player';
  }
  if (!member.sheetHand) member.sheetHand = 'patrick';
  const legacy = member as Character & { gender?: string; sex?: string };
  delete legacy.gender;
  delete legacy.sex;
  if (member.mercRole) {
    if (!member.portraitId || (!isMercPortraitLook(member.mercRole, member.portraitId) && !isPaintedPortraitId(member.portraitId))) {
      member.portraitId = mercPortraitId(member.mercRole);
    }
  } else if (!member.portraitId) {
    member.portraitId = defaultPortraitId(member);
  }
  if (member.autoCastLight == null) member.autoCastLight = false;
  if (member.guardLeader == null) member.guardLeader = false;
  if (member.fieldTrained == null) member.fieldTrained = false;
  if (member.fieldHpOwed == null) member.fieldHpOwed = 0;
  if (!Array.isArray(member.lockedSpellIds)) member.lockedSpellIds = [];
  if (!Array.isArray(member.lockedArtIds)) member.lockedArtIds = [];
  if (member.mercRole === 'mender' && !member.knownSpellIds.includes('mag_light')) {
    member.knownSpellIds = [...member.knownSpellIds, 'mag_light'];
  }
  if (member.attributes) member.attributes = clampAttributes(member.attributes);
  if (member.rareAttributeGains == null) member.rareAttributeGains = 0;
  if (member.promotionAttributeSpend == null) member.promotionAttributeSpend = 0;
  if (member.mpRegenCarry == null) member.mpRegenCarry = 0;
  if (member.attributeRules !== 'pointbuy') {
    member.attributeRules = 'legacy';
    if (member.controller !== 'ai' && !member.mercRole && member.attributeRespecAvailable !== false) {
      member.attributeRespecAvailable = true;
    }
  }
  if (member.hpBase == null || !Array.isArray(member.levelHpGains)) {
    const info =
      member.race === 'elf' && member.disciplines?.[0]
        ? disciplineDef(member.disciplines[0])
        : classDef(member.baseClass ?? 'fighter');
    const mod = Math.floor(((member.attributes?.con ?? 10) - 10) / 2);
    member.hpBase = member.hpBase ?? startingHp(info.baseHp, member.attributes?.con ?? 10);
    if (!Array.isArray(member.levelHpGains)) {
      member.levelHpGains = Array.from({ length: Math.max(0, (member.level ?? 1) - 1) }, () => Math.max(1, info.hpPerLevel + mod));
    }
    const keptHp = member.hp;
    const keptMax = member.maxHp;
    const refreshed = refreshDerived(member);
    member.hpBase = refreshed.hpBase;
    member.levelHpGains = refreshed.levelHpGains;
    member.maxHp = refreshed.maxHp;
    member.hp = member.dead ? 0 : Math.min(refreshed.maxHp, keptHp > 0 ? keptHp : refreshed.hp);
    if (keptMax > 0 && refreshed.maxHp !== keptMax) {
      member.hp = member.dead ? 0 : Math.max(1, Math.min(refreshed.maxHp, Math.round((keptHp / keptMax) * refreshed.maxHp)));
    }
  }
  return member;
}

export function deserializeState(raw: string): GameState {
  const parsed = JSON.parse(raw) as GameState;
  const version = (parsed as { version?: number }).version;
  if ((version !== 1 && version !== 2 && version !== 6) || !Array.isArray(parsed.party)) {
    throw new Error('Save data is not a Bastion of Six party.');
  }
  parsed.version = 2;
  parsed.party = normalizeParty(parsed.party).map((member) => (member ? normalizeCharacter(member) : member)) as GameState['party'];
  if (!Array.isArray(parsed.heroes)) {
    const members = parsed.party.filter((member): member is Character => !!member);
    parsed.heroes = members.map((member, index) => heroFromCharacter(member, index === 0 ? parsed.gold ?? 0 : 0));
    parsed.activeHeroId = parsed.heroes[0]?.id ?? null;
    parsed.party = emptyParty();
    if (parsed.heroes[0]) parsed.party[0] = parsed.heroes[0].character;
    parsed.dungeon = null;
    parsed.combat = null;
    parsed.camp = null;
    parsed.chest = null;
    parsed.loot = null;
    parsed.screen = parsed.heroes.length ? 'select' : 'title';
    parsed.gold = parsed.heroes[0]?.gold ?? 0;
  }
  parsed.heroes = parsed.heroes.map((hero) => ({
    ...hero,
    character: normalizeCharacter(hero.character),
    mercenaries: (hero.mercenaries ?? []).map((merc) => ({
      ...merc,
      character: normalizeCharacter(merc.character),
      stance: merc.stance ?? 'balanced',
      needsRecovery: !!merc.needsRecovery,
    })),
    fieldIds: hero.fieldIds ?? [],
    hirePool: (hero.hirePool ?? []).map((offer) => ({
      ...offer,
      portraitId: isMercPortraitLook(offer.role, offer.portraitId)
        ? offer.portraitId
        : portraitForOfferId(offer.role, offer.id),
    })),
    startersClaimed: !!hero.startersClaimed,
    gold: hero.gold ?? 0,
  }));
  if (parsed.activeHeroId === undefined) parsed.activeHeroId = parsed.heroes[0]?.id ?? null;
  if (parsed.tavernGuestId === undefined) parsed.tavernGuestId = null;
  if (parsed.lastCombatResult === undefined) parsed.lastCombatResult = null;
  if (parsed.chest === undefined) parsed.chest = null;
  if (parsed.loot === undefined) parsed.loot = null;
  if (parsed.pendingTransition === undefined) parsed.pendingTransition = null;
  if (parsed.pendingChestOpen === undefined) parsed.pendingChestOpen = null;
  if (parsed.trapBanner === undefined) parsed.trapBanner = null;
  if (typeof parsed.turnTimerSeconds !== 'number' || Number.isNaN(parsed.turnTimerSeconds)) {
    parsed.turnTimerSeconds = 25;
  }
  parsed.turnTimerSeconds = Math.max(0, Math.min(90, Math.round(parsed.turnTimerSeconds)));
  if (parsed.playbackSpeed !== 'fast' && parsed.playbackSpeed !== 'step') parsed.playbackSpeed = 'normal';
  if (parsed.showCombatDetails === undefined) parsed.showCombatDetails = false;
  if (parsed.pendingBossVictory === undefined) parsed.pendingBossVictory = false;
  if (parsed.lastCombatResult && parsed.lastCombatResult.coffer === undefined) {
    parsed.lastCombatResult.coffer = false;
  }
  if (parsed.dungeon && parsed.dungeon.revealedCaches === undefined) parsed.dungeon.revealedCaches = [];
  if (parsed.dungeon && !parsed.dungeon.revealed) {
    const blank = () => Array.from({ length: MAP_SIZE }, () => Array.from({ length: MAP_SIZE }, () => false));
    parsed.dungeon.revealed = { 0: blank(), 1: blank(), 2: blank() };
    revealAround(parsed.dungeon);
  }
  if (parsed.dungeon?.revealed) {
    for (const floor of Object.keys(parsed.dungeon.revealed)) {
      const grid = parsed.dungeon.revealed[Number(floor)];
      if (!Array.isArray(grid)) continue;
      for (let y = 0; y < grid.length; y++) {
        if (!Array.isArray(grid[y])) continue;
        for (let x = 0; x < grid[y].length; x++) grid[y][x] = !!grid[y][x];
      }
    }
  }
  if (parsed.dungeon && parsed.dungeon.trapSenseUntilStep === undefined) parsed.dungeon.trapSenseUntilStep = -1;
  if (parsed.dungeon && parsed.dungeon.magicSenseUntilStep === undefined) parsed.dungeon.magicSenseUntilStep = -1;
  if (parsed.dungeon && parsed.dungeon.expeditionFights === undefined) parsed.dungeon.expeditionFights = 0;
  if (parsed.dungeon && parsed.dungeon.fightsSinceGear === undefined) parsed.dungeon.fightsSinceGear = 0;
  if (parsed.dungeon && parsed.dungeon.expeditionGearFound === undefined) parsed.dungeon.expeditionGearFound = false;
  if (parsed.dungeon && parsed.dungeon.expeditionPartySize === undefined) {
    parsed.dungeon.expeditionPartySize = parsed.party.filter(Boolean).length || 1;
  }
  if (parsed.dungeon && parsed.dungeon.lightKind === undefined) parsed.dungeon.lightKind = parsed.dungeon.lightUntilStep >= parsed.dungeon.steps ? 'mag_light' : null;
  if (parsed.dungeon && parsed.dungeon.lightWarnShown === undefined) parsed.dungeon.lightWarnShown = false;
  if (parsed.dungeon && parsed.dungeon.torchBearerId === undefined) parsed.dungeon.torchBearerId = parsed.party.find((member) => member && !member.dead)?.id ?? null;
  if (parsed.dungeon && !Array.isArray(parsed.dungeon.expeditionItemIds)) {
    const ids: string[] = [];
    for (const member of parsed.party) {
      if (!member) continue;
      for (const item of member.inventory ?? []) ids.push(item.instanceId);
    }
    for (const item of parsed.stash ?? []) ids.push(item.instanceId);
    parsed.dungeon.expeditionItemIds = ids;
    parsed.dungeon.expeditionGoldStart = parsed.gold ?? 0;
    parsed.dungeon.expeditionGoldFound = 0;
    parsed.dungeon.expeditionFinds = [];
  }
  if (parsed.camp && parsed.camp.watchId === undefined) parsed.camp.watchId = null;
  if (parsed.expeditionLoss === undefined) parsed.expeditionLoss = null;
  if (parsed.combat) {
    parsed.combat.impacts = parsed.combat.impacts ?? [];
    parsed.combat.impactSeq = parsed.combat.impactSeq ?? 0;
    parsed.combat.result = parsed.combat.result ?? null;
    parsed.combat.phase = 'resolve';
    parsed.combat.banner = parsed.combat.banner ?? '';
    parsed.combat.turnSeq = parsed.combat.turnSeq ?? 1;
    parsed.combat.waitingActorId = parsed.combat.waitingActorId ?? null;
    parsed.combat.detailLog = parsed.combat.detailLog ?? [];
    parsed.combat.lastActorId = parsed.combat.lastActorId ?? null;
    parsed.combat.lastTargetId = parsed.combat.lastTargetId ?? null;
    parsed.combat.space = parsed.combat.space ?? 'room';
    parsed.combat.surprise = parsed.combat.surprise ?? null;
    parsed.combat.sinceHeroTurn = parsed.combat.sinceHeroTurn ?? [];
    parsed.combat.recap = parsed.combat.recap ?? [];
    parsed.combat.lastResultText = parsed.combat.lastResultText ?? parsed.combat.banner ?? '';
    parsed.combat.lastTargetName = parsed.combat.lastTargetName ?? null;
    parsed.combat.playbackQueue = parsed.combat.playbackQueue ?? [];
    parsed.combat.fleeAttemptedRound = parsed.combat.fleeAttemptedRound ?? null;
    parsed.combat.abilityUses = parsed.combat.abilityUses ?? {};
    parsed.combat.wardenCalled = !!parsed.combat.wardenCalled;
    parsed.combat.wardenCalledAgain = !!parsed.combat.wardenCalledAgain;
    parsed.combat.ambushReady = parsed.combat.ambushReady ?? {};
    parsed.combat.markedEnemyId = parsed.combat.markedEnemyId ?? null;
    parsed.combat.interceptBy = parsed.combat.interceptBy ?? null;
    parsed.combat.xpScaled = !!parsed.combat.xpScaled;
    parsed.combat.xpBaseIds = parsed.combat.xpBaseIds ?? undefined;
    parsed.combat.enemies = parsed.combat.enemies.map((enemy, index) => ({ ...enemy, rank: enemy.rank ?? index }));
    parsed.combat.halfTurnUsed = !!parsed.combat.halfTurnUsed;
    parsed.combat.arrowsSpent = parsed.combat.arrowsSpent ?? {};
  }
  if (!Array.isArray(parsed.partyChat)) parsed.partyChat = [];
  if (parsed.identifyRequest === undefined) parsed.identifyRequest = null;
  if (parsed.lightOffer === undefined) parsed.lightOffer = null;
  if (parsed.careOffer === undefined) parsed.careOffer = null;
  if (parsed.readOffer === undefined) parsed.readOffer = null;
  if (parsed.drinkOffer === undefined) parsed.drinkOffer = null;
  if (parsed.dungeon && !Array.isArray(parsed.dungeon.declinedOffers)) parsed.dungeon.declinedOffers = [];
  if (parsed.torchOffer === undefined) parsed.torchOffer = null;
  if (parsed.reduceMotion === undefined) parsed.reduceMotion = false;
  parsed.equipNotice = null;
  if (parsed.equipSwapNote === undefined) parsed.equipSwapNote = null;
  if (parsed.chest) {
    parsed.chest.locked = !!parsed.chest.locked;
    parsed.chest.lockKnown = !!parsed.chest.lockKnown;
    parsed.chest.unlocked = parsed.chest.unlocked ?? !parsed.chest.locked;
  }
  if (!parsed.ammoKitGranted) {
    grantMissingQuivers(parsed);
    parsed.ammoKitGranted = true;
  }
  return parsed;
}

export function saveToLocalStorage(state: GameState): void {
  localStorage.setItem(SAVE_KEY, serializeState(state));
}

export function loadFromLocalStorage(): GameState | null {
  const raw = localStorage.getItem(SAVE_KEY);
  if (!raw) return null;
  try {
    const state = deserializeState(raw);
    settleMercenaryTraining(state, state.screen === 'town');
    repairRecoveredMercenaries(state);
    return state;
  } catch {
    return null;
  }
}

export function hasSave(): boolean {
  return !!localStorage.getItem(SAVE_KEY);
}
