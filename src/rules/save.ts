import { defaultQuickSlots } from './character';
import { heroFromCharacter } from './heroes';
import { emptyParty, normalizeParty } from './party';
import { SAVE_KEY, type Character, type GameState } from './types';

type CharacterAttributes = Character['attributes'] & { pie?: number };

export function serializeState(state: GameState): string {
  return JSON.stringify(state);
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
  if (!member.portraitId) member.portraitId = 'lantern';
  return member;
}

export function deserializeState(raw: string): GameState {
  const parsed = JSON.parse(raw) as GameState;
  if (parsed.version !== 1 || !Array.isArray(parsed.party)) {
    throw new Error('Save data is not a Bastion of Six party.');
  }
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
    hirePool: hero.hirePool ?? [],
    startersClaimed: !!hero.startersClaimed,
    gold: hero.gold ?? 0,
  }));
  if (parsed.activeHeroId === undefined) parsed.activeHeroId = parsed.heroes[0]?.id ?? null;
  if (parsed.tavernGuestId === undefined) parsed.tavernGuestId = null;
  if (parsed.lastCombatResult === undefined) parsed.lastCombatResult = null;
  if (parsed.chest === undefined) parsed.chest = null;
  if (parsed.loot === undefined) parsed.loot = null;
  if (parsed.pendingTransition === undefined) parsed.pendingTransition = null;
  if (typeof parsed.turnTimerSeconds !== 'number' || Number.isNaN(parsed.turnTimerSeconds)) {
    parsed.turnTimerSeconds = 25;
  }
  parsed.turnTimerSeconds = Math.max(0, Math.min(90, Math.round(parsed.turnTimerSeconds)));
  if (parsed.playbackSpeed !== 'fast') parsed.playbackSpeed = 'normal';
  if (parsed.showCombatDetails === undefined) parsed.showCombatDetails = false;
  if (parsed.pendingBossVictory === undefined) parsed.pendingBossVictory = false;
  if (parsed.lastCombatResult && parsed.lastCombatResult.coffer === undefined) {
    parsed.lastCombatResult.coffer = false;
  }
  if (parsed.dungeon && parsed.dungeon.revealedCaches === undefined) parsed.dungeon.revealedCaches = [];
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
    return deserializeState(raw);
  } catch {
    return null;
  }
}

export function hasSave(): boolean {
  return !!localStorage.getItem(SAVE_KEY);
}
