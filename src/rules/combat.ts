import { spaceAt } from '../data/dungeon';
import { SURPRISE } from '../data/surprise';
import { monsterTemplate, scaledFightAward, wardenHitPoints } from '../data/monsters';
import { equippedBonuses } from './character';
import { spellDef } from '../data/spells';
import { itemTemplate } from '../data/items';
import { resolveAttackRoll, scaledWeaponDamage, statBonus } from './accuracy';
import { equippedTemplate } from './character';
import {
  attackStatValue,
  canStrikeFromSlot,
  strikeBlockReason,
  heroFallen,
  livingParty,
  partyWiped,
  slotOf,
} from './derived';
import {
  accuracyInFight,
  leadershipAccuracy,
  defenseInFight,
  ensureTorchBearer,
  isFallen,
  isTorchBearer,
  oneHandedBackup,
  roomDamageBonus,
  setTorchBearer,
  settleFallen,
  torchHandConflict,
  tryReviveFallenHero,
  applyExpeditionLoss,
} from './fallen';
import { resolveItem } from './gear';
import {
  WARDING_FIRST_BLOW,
  VIGOR_RECOVER,
  affixSpent,
  hasWornAffix,
  markAffix,
  ossuaryBonus,
  poisonDurationFor,
  spellManaCost,
} from './affixEffects';
import { isEncumbered } from './carry';
import {
  ARROW_LOW,
  addArrows,
  arrowCount,
  bowNeedsArrows,
  equippedBow,
  recoveredArrowCount,
  spendArrow,
} from './ammo';
import { postChat } from './partyChat';
import { noteReadyToTrain } from './partyChat';
import { autoFieldTrainMercenaries } from './training';
import {
  abilityById,
  abilityNeedsStrike,
  ambushBonus,
  graveOilBite,
  holdFastDefense,
  openGuardPenalty,
  standBetweenDefense,
  sunderingBonus,
} from '../data/abilities';
import { partyLeader, partyLeaderName } from './leader';
import { maybeFieldOffers } from './mercOffers';
import { SPELLS } from '../data/spells';
import { attrMod } from '../data/attributes';
import { makeId } from './ids';
import { chance, nextInt, pickOne, rollDie, type RngState } from './rng';
import { findMember, mapParty, partyMembers, swapSlots } from './party';
import { deployHero, persistActiveHero } from './heroes';
import { prepareCombatSpoils } from './loot';
import { cloneState, event, pushLog, rngOf, writeRng } from './stateUtil';
import type {
  ActionResult,
  Character,
  CombatState,
  EnemyInstance,
  GameEvent,
  GameState,
} from './types';
import { FRONT_SLOTS, adjacentSlots } from './types';

function spawnEnemies(rng: RngState, templateIds: string[]): { rng: RngState; enemies: EnemyInstance[] } {
  let cursor = rng;
  const enemies: EnemyInstance[] = [];
  for (const templateId of templateIds) {
    const tmpl = monsterTemplate(templateId);
    const idRoll = makeId(cursor, 'en');
    cursor = idRoll.rng;
    enemies.push({
      id: idRoll.id,
      templateId,
      name: tmpl.name,
      hp: tmpl.hp,
      maxHp: tmpl.hp,
      defense: tmpl.defense,
      accuracy: tmpl.accuracy,
      damageMin: tmpl.damageMin,
      damageMax: tmpl.damageMax,
      agility: tmpl.agility,
      xp: tmpl.xp,
      gold: tmpl.gold,
      undead: tmpl.undead,
      category: tmpl.category,
      special: tmpl.special,
      statuses: [],
      rank: enemies.length,
    });
  }
  return { rng: cursor, enemies };
}

export interface CombatStartOptions {
  /** Unscaled group for a fight that was scaled to the expedition party size. */
  baseIds?: string[];
  scaled?: boolean;
}

export function beginCombat(
  state: GameState,
  templateIds: string[],
  source: CombatState['source'],
  encounterId: string,
  options?: CombatStartOptions,
): ActionResult {
  const next = cloneState(state);
  const events: GameEvent[] = [];
  let rng = rngOf(next);
  const spawned = spawnEnemies(rng, templateIds);
  rng = spawned.rng;
  const partySize = next.dungeon?.expeditionPartySize || partyMembers(next.party).length || 1;
  if (source === 'boss') {
    const hp = wardenHitPoints(partySize);
    spawned.enemies = spawned.enemies.map((enemy) =>
      enemy.templateId === 'boss_warden' ? { ...enemy, hp, maxHp: hp } : enemy,
    );
  }
  const queue: CombatState['queue'] = [];
  partyMembers(next.party).forEach((c) => {
    if (c.dead || c.hp <= 0) return;
    const init = rollDie(rng, 6);
    rng = init.rng;
    const burden = isEncumbered(c) ? -40 : 0;
    const lead = c.controller === 'player' && !c.mercRole ? 2 : 0;
    queue.push({ side: 'party', id: c.id, initiative: c.attributes.dex + init.value + burden + lead });
  });
  for (const enemy of spawned.enemies) {
    const init = rollDie(rng, 6);
    rng = init.rng;
    const slow = enemy.statuses.find((s) => s.id === 'slow') ? -2 : 0;
    queue.push({ side: 'enemy', id: enemy.id, initiative: enemy.agility + init.value + slow });
  }
  queue.sort((a, b) => b.initiative - a.initiative);
  if (next.dungeon) ensureTorchBearer(next);
  const space = next.dungeon ? spaceAt(next.dungeon.floorIndex, next.dungeon.x, next.dungeon.y) : 'room';
  const surprise = rollSurprise(next, source, rng);
  rng = surprise.rng;
  writeRng(next, rng);
  const surpriseLine =
    surprise.side === 'enemy'
      ? 'The company surprises the enemy!'
      : surprise.side === 'party'
        ? 'The enemy surprises the company!'
        : '';
  next.combat = {
    encounterId,
    source,
    isBoss: source === 'boss',
    canFlee: source !== 'boss',
    enemies: spawned.enemies,
    queue,
    turnIndex: 0,
    round: 1,
    log: [
      ...(surpriseLine ? [surpriseLine] : []),
      `${spawned.enemies.map((e) => e.name).join(', ')} block the way!`,
      `Turn order: ${queue
        .map((ref) =>
          ref.side === 'party'
            ? (findMember(next.party, ref.id)?.name ?? 'Ally')
            : (spawned.enemies.find((e) => e.id === ref.id)?.name ?? 'Foe'),
        )
        .join(' → ')}`,
    ],
    fled: false,
    impacts: [],
    impactSeq: 0,
    result: null,
    phase: 'resolve',
    banner: surpriseLine || `${space === 'hallway' ? 'Hallway' : 'Room'}. Each companion acts when their turn comes.`,
    turnSeq: 0,
    waitingActorId: null,
    detailLog: [],
    lastActorId: null,
    lastTargetId: null,
    space,
    surprise: surprise.side,
    sinceHeroTurn: surpriseLine ? [surpriseLine] : [],
    recap: [],
    lastResultText: surpriseLine,
    lastTargetName: null,
    playbackQueue: [],
    fleeAttemptedRound: null,
    abilityUses: {},
    wardenCalled: false,
    wardenCalledAgain: false,
    ambushReady: {},
    markedEnemyId: null,
    interceptBy: null,
    arrowsSpent: {},
    xpBaseIds: options?.baseIds ? [...options.baseIds] : undefined,
    xpScaled: !!options?.scaled && source !== 'boss',
  };
  next.screen = 'combat';
  next.camp = null;
  next.pendingTransition = null;
  next.lastCombatResult = null;
  pushLog(next, next.combat.log[0]);
  if (leadershipAccuracy(next) > 0) {
    const line = 'The hero holds the front row. The company fights with +1 accuracy.';
    next.combat.log.push(line);
    pushLog(next, line);
  }
  events.push(event('combat_start', next.combat.log[0], { encounterId, source }));
  return settleCombat(next, events);
}

function currentActor(combat: CombatState) {
  return combat.queue[combat.turnIndex];
}

function livingEnemies(combat: CombatState): EnemyInstance[] {
  return combat.enemies.filter((e) => e.hp > 0);
}

function tickStatusesOnParty(character: Character): Character {
  const statuses = character.statuses
    .map((s) => (s.id === 'defend' ? s : { ...s, remaining: s.remaining - 1 }))
    .filter((s) => s.remaining > 0);
  let hp = character.hp;
  if (character.statuses.some((s) => s.id === 'poison' || s.id === 'graveoil') && !character.dead) {
    hp = Math.max(0, hp - 1);
  }
  const regen = character.statuses.find((s) => s.id === 'regen');
  if (regen && !character.dead && hp > 0) {
    hp = Math.min(character.maxHp, hp + regen.potency);
  }
  return { ...character, statuses, hp, dead: hp <= 0 ? true : character.dead };
}

function tickEnemyStatuses(enemy: EnemyInstance): EnemyInstance {
  const statuses = enemy.statuses
    .map((s) => ({ ...s, remaining: s.remaining - 1 }))
    .filter((s) => s.remaining > 0);
  let hp = enemy.hp;
  const poisoned = enemy.statuses.some((s) => s.id === 'poison') && !enemy.undead;
  const oil = enemy.statuses.find((s) => s.id === 'graveoil');
  if (oil && hp > 0) hp = Math.max(0, hp - Math.max(1, oil.potency));
  else if (poisoned && hp > 0) hp = Math.max(0, hp - 1);
  return { ...enemy, statuses, hp };
}

function openRound(state: GameState): void {
  const combat = state.combat;
  if (!combat) return;
  combat.turnIndex = 0;
  combat.phase = 'resolve';
  combat.waitingActorId = null;
  combat.banner = `Round ${combat.round}. Act when each turn comes.`;
}

function advanceTurn(state: GameState): void {
  const combat = state.combat;
  if (!combat) return;
  combat.turnIndex += 1;
  if (combat.turnIndex >= combat.queue.length) {
    combat.turnIndex = 0;
    combat.round += 1;
    combat.queue = combat.queue.filter((ref) => {
      if (ref.side === 'party') {
        const c = findMember(state.party, ref.id);
        return !!c && !c.dead && c.hp > 0;
      }
      const e = combat.enemies.find((en) => en.id === ref.id);
      return !!e && e.hp > 0;
    });
    state.party = mapParty(state.party, (c) => {
      if (c.dead) return c;
      const before = c.hp;
      const next = tickStatusesOnParty(c);
      if (next.hp < before) {
        combatLog(state, `Poison bites ${c.name} for ${before - next.hp}.`);
        noteImpact(state, c.id, 'party', next.hp - before, `-${before - next.hp}`, undefined, 'Poison');
        noteActor(state, null, c.id, c.name);
        setBanner(state, `Poison bites ${c.name} for ${before - next.hp}.`, 'Poison');
        if (next.hp <= 0) combatLog(state, `${c.name} falls and is pulled back from the fighting line.`);
      } else if (next.hp > before) {
        combatLog(state, `${c.name} recovers ${next.hp - before} from living growth.`);
        noteImpact(state, c.id, 'party', next.hp - before, `+${next.hp - before}`);
        noteActor(state, null, c.id, c.name);
        setBanner(state, `${c.name} recovers ${next.hp - before} from living growth.`, 'Living growth');
      }
      return next;
    });
    combat.enemies = combat.enemies.map((enemy) => {
      if (enemy.hp <= 0) return enemy;
      const before = enemy.hp;
      const next = tickEnemyStatuses(enemy);
      if (next.hp < before) {
        maybeCallTheDead(state);
        const bite = enemy.statuses.some((status) => status.id === 'graveoil') ? 'Grave-oil' : 'Poison';
        combatLog(state, `${bite} bites ${enemy.name} for ${before - next.hp}.`);
        noteImpact(state, enemy.id, 'enemy', next.hp - before, `-${before - next.hp}`, undefined, bite);
        noteActor(state, null, enemy.id, enemy.name);
        setBanner(state, `${bite} bites ${enemy.name} for ${before - next.hp}.`, bite);
        if (next.hp <= 0) combatLog(state, `${enemy.name} falls.`);
      }
      return next;
    });
    settleFallen(state);
    if (livingEnemies(combat).length > 0 && !partyWiped(state.party)) {
      openRound(state);
    }
  }
}

function combatLog(state: GameState, text: string): void {
  if (state.combat) {
    state.combat.log = [...state.combat.log.slice(-80), text];
    state.combat.sinceHeroTurn = [...(state.combat.sinceHeroTurn ?? []).slice(-11), text];
  }
  pushLog(state, text);
}

function combatDetail(state: GameState, text: string): void {
  if (state.combat) state.combat.detailLog = [...state.combat.detailLog.slice(-80), text];
}

function actorNameOf(state: GameState, actorId: string | null): string {
  if (!actorId) return 'The fight';
  const member = findMember(state.party, actorId);
  if (member) return member.name;
  return state.combat?.enemies.find((enemy) => enemy.id === actorId)?.name ?? 'The fight';
}

function noteActor(state: GameState, actorId: string | null, targetId: string | null, targetName: string | null): void {
  if (!state.combat) return;
  state.combat.lastActorId = actorId;
  state.combat.lastTargetId = targetId;
  state.combat.lastTargetName = targetName;
}

function setBanner(state: GameState, text: string, actorName?: string): void {
  if (!state.combat) return;
  state.combat.banner = text;
  state.combat.lastResultText = text;
  const actorId = state.combat.lastActorId;
  state.combat.playbackQueue = [
    ...(state.combat.playbackQueue ?? []).slice(-24),
    {
      actorId,
      actorName: actorName ?? actorNameOf(state, actorId),
      targetId: state.combat.lastTargetId,
      targetName: state.combat.lastTargetName,
      text,
      impactSeq: state.combat.impactSeq,
    },
  ];
}

function hitFloat(outcome: string, dmg: number): string {
  if (outcome === 'crit') return dmg > 0 ? `CRIT ${dmg}` : 'CRIT';
  if (outcome === 'glance') return dmg > 0 ? `GLANCE ${dmg}` : 'GLANCE';
  if (dmg <= 0) return 'MISS';
  return `-${dmg}`;
}

function noteImpact(
  state: GameState,
  targetId: string,
  side: 'party' | 'enemy',
  delta: number,
  text: string,
  attackerId?: string,
  attackerName?: string,
): void {
  if (!state.combat) return;
  const seq = state.combat.impactSeq + 1;
  state.combat.impactSeq = seq;
  state.combat.lastTargetId = targetId;
  state.combat.impacts = [...state.combat.impacts.slice(-12), { seq, targetId, side, delta, text, attackerId, attackerName }];
}

function rollPhrase(
  die: number,
  accuracy: number,
  defense: number,
  outcome: string,
): string {
  const total = die + Math.round(accuracy);
  if (die === 20) return `Natural 20: automatic hit and critical (1.75×).`;
  if (die === 1) return `Natural 1: automatic miss.`;
  if (outcome === 'glance') {
    return `d20 ${die} + ${Math.round(accuracy)} = ${total} vs Defense ${defense}. Glancing blow, missed by ${defense - total}.`;
  }
  if (outcome === 'miss' || outcome === 'fumble') {
    return `d20 ${die} + ${Math.round(accuracy)} = ${total} vs Defense ${defense}. Miss.`;
  }
  return `d20 ${die} + ${Math.round(accuracy)} = ${total} vs Defense ${defense}. Hit.`;
}

function rollSurprise(
  state: GameState,
  source: CombatState['source'],
  rng: ReturnType<typeof rngOf>,
): { rng: ReturnType<typeof rngOf>; side: CombatState['surprise'] } {
  if (source === 'boss' || SURPRISE.preventSurprise) return { rng, side: null };
  const members = partyMembers(state.party).filter((c) => !c.dead && c.hp > 0);
  const scout = members.some((c) => c.mercRole === 'scout');
  const rogue = partyLeader(state.party)?.baseClass === 'rogue';
  const lit = !!state.dungeon && !!state.dungeon.lightKind && state.dungeon.lightUntilStep >= state.dungeon.steps;
  let partyChance = SURPRISE.partyChance + (scout ? SURPRISE.scoutPartyBonus : 0) + (rogue ? SURPRISE.roguePartyBonus : 0);
  let enemyChance = SURPRISE.enemyChance - (scout ? SURPRISE.scoutAvoidBonus : 0) - (rogue ? SURPRISE.rogueAvoidBonus : 0);
  if (!lit) enemyChance += SURPRISE.darkEnemyBonus;
  if (source === 'ambush') enemyChance += SURPRISE.ambushEnemyBonus;
  partyChance = Math.max(0.02, Math.min(0.32, partyChance));
  enemyChance = Math.max(0.02, Math.min(0.4, enemyChance));
  const roll = chance(rng, partyChance);
  if (roll.hit) return { rng: roll.rng, side: 'enemy' };
  const caught = chance(roll.rng, enemyChance / Math.max(0.01, 1 - partyChance));
  if (caught.hit) return { rng: caught.rng, side: 'party' };
  return { rng: caught.rng, side: null };
}

function finishVictory(state: GameState, events: GameEvent[]): ActionResult {
  const combat = state.combat;
  if (!combat) return { state, events };
  const appearedXp = combat.enemies.reduce((sum, e) => sum + e.xp, 0);
  const gold = combat.enemies.reduce((sum, e) => sum + e.gold, 0);
  const living = livingParty(state.party);
  // Every member receives the same award. Scaled fights pay from the unscaled group.
  // Bosses and other unscaled fights pay the full XP of the foes that fought, except a summoned skeleton.
  // Fallen companions still receive the award, so a revival costs no experience.
  const partySize = state.dungeon?.expeditionPartySize || partyMembers(state.party).length || 1;
  const floorIndex = state.dungeon?.floorIndex ?? 0;
  const scaledSource = combat.source === 'wander' || combat.source === 'fixed' || combat.source === 'ambush' ? combat.source : null;
  const awardBasis =
    combat.xpScaled && scaledSource && combat.xpBaseIds?.length
      ? scaledFightAward(combat.xpBaseIds, floorIndex, partySize, scaledSource)
      : appearedXp;
  const share = living.length || partyMembers(state.party).some((member) => isFallen(member)) ? awardBasis : 0;
  const recipients = partyMembers(state.party).length || 1;
  const xp = share * recipients;
  state.party = mapParty(state.party, (c) => ({ ...c, xp: c.xp + share }));
  noteReadyToTrain(state);
  autoFieldTrainMercenaries(state);
  const result = {
    kind: 'victory' as const,
    xpEach: share,
    xpTotal: xp,
    gold,
    coffer: false,
    fallenEnemies: combat.enemies.map((e) => e.name),
    fallenAllies: partyMembers(state.party).filter((c) => c.dead || c.hp <= 0).map((c) => c.name),
  };
  settleFallen(state);
  const heroWasFallen = heroFallen(state.party);
  if (heroWasFallen && !tryReviveFallenHero(state)) {
    return finishDefeat(state, events);
  }
  result.fallenAllies = partyMembers(state.party).filter((c) => c.dead || c.hp <= 0).map((c) => c.name);
  combat.result = result;
  combat.banner = 'Victory.';
  state.lastCombatResult = result;
  prepareCombatSpoils(state);
  const spoils = state.combat?.result ?? result;
  combatLog(
    state,
    spoils.coffer
      ? `Victory. ${share} XP each.`
      : `Victory. ${share} XP each. A purse can be counted.`,
  );
  recoverArrows(state);
  if (combat.isBoss) {
    state.bossDefeated = true;
    state.pendingBossVictory = true;
    combatLog(state, 'The Warden falls.');
    events.push(event('boss_defeated', 'The Warden of the Ossuary is slain.'));
  }
  state.screen = 'combat';
  events.push(event('combat_victory', 'Victory.'));
  if (state.dungeon && (combat.source === 'fixed' || combat.source === 'boss')) {
    state.dungeon.defeatedFixed = [...state.dungeon.defeatedFixed, combat.encounterId];
  }
  return { state, events };
}

function finishDefeat(state: GameState, events: GameEvent[]): ActionResult {
  const combat = state.combat;
  const result = {
    kind: 'defeat' as const,
    xpEach: 0,
    xpTotal: 0,
    gold: 0,
    coffer: false,
    fallenEnemies: combat?.enemies.filter((e) => e.hp <= 0).map((e) => e.name) ?? [],
    fallenAllies: partyMembers(state.party).filter((c) => c.dead || c.hp <= 0).map((c) => c.name),
  };
  state.lastCombatResult = result;
  state.camp = null;
  if (combat) {
    combat.result = result;
    combat.banner = partyWiped(state.party) ? 'The company falls.' : 'The hero falls.';
    combatLog(
      state,
      partyWiped(state.party)
        ? 'Defeat. The whole company falls. The expedition ends.'
        : `Defeat. ${partyLeaderName(state)} is still fallen, and no one can raise them. The expedition ends.`,
    );
    state.screen = 'combat';
  } else {
    state.screen = 'defeat';
    pushLog(state, 'The party falls in the dark.');
  }
  events.push(event('party_wipe', 'The party falls in the dark.'));
  return { state, events };
}

export function settleCombat(state: GameState, events: GameEvent[]): ActionResult {
  let guard = 0;
  while (state.combat && !state.combat.result && guard < 40) {
    guard += 1;
    settleFallen(state);
    if (partyWiped(state.party)) return finishDefeat(state, events);
    if (livingEnemies(state.combat).length === 0) return finishVictory(state, events);
    const actor = currentActor(state.combat);
    if (!actor) {
      state.combat.turnIndex = 0;
      continue;
    }
    if (actor.side === 'party') {
      const c = findMember(state.party, actor.id);
      if (!c || c.dead || c.hp <= 0) {
        advanceTurn(state);
        continue;
      }
      if (state.combat.surprise === 'party' && state.combat.round === 1) {
        state.combat.waitingActorId = null;
        noteActor(state, c.id, null, null);
        state.combat.banner = `${c.name} is surprised and loses this turn.`;
        state.combat.lastResultText = state.combat.banner;
        return { state, events };
      }
      clearGuard(state, c.id);
      if (c.statuses.some((s) => s.id === 'sleep' || s.id === 'hold')) {
        combatLog(state, `${c.name} cannot act.`);
        noteImpact(state, c.id, 'party', 0, 'HELD');
        noteActor(state, c.id, c.id, c.name);
        setBanner(state, `${c.name} cannot act.`);
        advanceTurn(state);
        continue;
      }
      if (c.controller === 'ai') {
        state.combat.waitingActorId = null;
        state.combat.banner = `${c.name} is acting.`;
        return { state, events };
      }
      if (state.combat.waitingActorId !== c.id) {
        state.combat.waitingActorId = c.id;
        state.combat.halfTurnUsed = false;
        state.combat.turnSeq += 1;
        state.combat.recap = [...(state.combat.sinceHeroTurn ?? [])];
        state.combat.sinceHeroTurn = [];
      }
      state.selectedCharacterId = c.id;
      state.combat.banner = `${c.name}'s turn.`;
      return { state, events };
    }
    const enemy = state.combat.enemies.find((e) => e.id === actor.id);
    if (!enemy || enemy.hp <= 0) {
      advanceTurn(state);
      continue;
    }
    if (enemy.statuses.some((s) => s.id === 'sleep' || s.id === 'hold')) {
      combatLog(state, `${enemy.name} cannot act.`);
      advanceTurn(state);
      continue;
    }
    state.combat.waitingActorId = null;
    return { state, events };
  }
  settleFallen(state);
  if (state.combat && !state.combat.result && partyWiped(state.party)) {
    return finishDefeat(state, events);
  }
  if (state.combat && !state.combat.result && livingEnemies(state.combat).length === 0) {
    return finishVictory(state, events);
  }
  return { state, events };
}

export function combatAdvance(state: GameState): ActionResult {
  const next = cloneState(state);
  const events: GameEvent[] = [];
  if (!next.combat || next.combat.result || next.screen !== 'combat') return { state: next, events };
  const settled = settleCombat(next, events);
  if (!settled.state.combat || settled.state.combat.result) return settled;
  const actor = currentActor(settled.state.combat);
  if (!actor) return settled;
  if (actor.side === 'party') {
    const member = findMember(settled.state.party, actor.id);
    if (!member || member.dead || member.hp <= 0) {
      advanceTurn(settled.state);
      return settleCombat(settled.state, events);
    }
    if (settled.state.combat.surprise === 'party' && settled.state.combat.round === 1) {
      combatLog(settled.state, `${member.name} is surprised and loses this turn.`);
      noteActor(settled.state, member.id, null, null);
      setBanner(settled.state, `${member.name} is surprised and loses this turn.`);
      advanceTurn(settled.state);
      return settleCombat(settled.state, events);
    }
    if (member.controller === 'ai') {
      resolveMercTurn(settled.state, member);
      advanceTurn(settled.state);
      return settleCombat(settled.state, events);
    }
    return settled;
  }
  const enemy = settled.state.combat.enemies.find((e) => e.id === actor.id);
  if (!enemy || enemy.hp <= 0) {
    advanceTurn(settled.state);
    return settleCombat(settled.state, events);
  }
  if (settled.state.combat.surprise === 'enemy' && settled.state.combat.round === 1) {
    combatLog(settled.state, `${enemy.name} is surprised and loses this turn.`);
    noteActor(settled.state, enemy.id, null, null);
    setBanner(settled.state, `${enemy.name} is surprised and loses this turn.`);
    advanceTurn(settled.state);
    return settleCombat(settled.state, events);
  }
  if (enemy.statuses.some((s) => s.id === 'sleep' || s.id === 'hold')) {
    combatLog(settled.state, `${enemy.name} cannot act.`);
    noteImpact(settled.state, enemy.id, 'enemy', 0, 'HELD');
    noteActor(settled.state, enemy.id, enemy.id, enemy.name);
    setBanner(settled.state, `${enemy.name} cannot act.`);
    advanceTurn(settled.state);
    return settleCombat(settled.state, events);
  }
  resolveEnemyTurn(settled.state, enemy);
  advanceTurn(settled.state);
  return settleCombat(settled.state, events);
}

export function combatAdvanceEnemy(state: GameState): ActionResult {
  return combatAdvance(state);
}

export function setTurnTimer(state: GameState, seconds: number): ActionResult {
  const next = cloneState(state);
  const clamped = Math.max(0, Math.min(90, Math.round(seconds)));
  next.turnTimerSeconds = clamped;
  pushLog(next, clamped === 0 ? 'Turn timer off.' : `Turn timer: ${clamped} seconds.`);
  return { state: next, events: [event('turn_timer', String(clamped))] };
}

export function defaultTurnTarget(state: GameState): EnemyInstance | undefined {
  return state.combat?.enemies.find((enemy) => enemy.hp > 0);
}

export function combatTimeout(state: GameState, spellId?: string, targetId?: string): ActionResult {
  const next = cloneState(state);
  const events: GameEvent[] = [];
  if (!next.combat || next.combat.result || next.screen !== 'combat') return { state: next, events };
  const settled = settleCombat(next, events);
  if (!settled.state.combat || settled.state.combat.result) return settled;
  const actor = requirePlayerTurn(settled.state);
  if (!actor) return settled;
  if (spellId && targetId) {
    combatLog(settled.state, `Time ran out. ${actor.name} casts the chosen spell.`);
    applyCast(settled.state, actor, spellId, targetId);
  } else {
    const target = defaultTurnTarget(settled.state);
    combatLog(settled.state, `Time ran out. ${actor.name} acts by default.`);
    const fresh = findMember(settled.state.party, actor.id) ?? actor;
    if (bowNeedsArrows(fresh)) applyEmptyBowFallback(settled.state, fresh, target?.id);
    else if (target) applyAttack(settled.state, fresh, target.id);
    else applyDefend(settled.state, fresh);
  }
  if (settled.state.combat) settled.state.combat.waitingActorId = null;
  advanceTurn(settled.state);
  return settleCombat(settled.state, events);
}

export function acknowledgeCombat(state: GameState): ActionResult {
  const next = cloneState(state);
  if (!next.combat?.result) {
    return { state: next, events: [] };
  }
  if (next.combat.result.kind === 'defeat') {
    carryHeroHome(next);
    next.screen = 'defeat';
    return { state: next, events: [event('combat_ack')] };
  }
  next.combat = null;
  if (next.chest) {
    next.screen = 'chest';
    maybeFieldOffers(next);
    return { state: next, events: [event('combat_ack')] };
  }
  if (next.loot) {
    next.screen = 'loot';
    maybeFieldOffers(next);
    return { state: next, events: [event('combat_ack')] };
  }
  next.screen = next.pendingBossVictory ? 'victory' : next.dungeon ? 'dungeon' : 'town';
  maybeFieldOffers(next);
  return { state: next, events: [event('combat_ack')] };
}

function enemyCanMelee(state: GameState, enemy: EnemyInstance): boolean {
  if (!state.combat || state.combat.space !== 'hallway') return true;
  if (enemy.special === 'bolt') return true;
  const living = livingEnemies(state.combat).slice().sort((a, b) => a.rank - b.rank);
  return living.findIndex((entry) => entry.id === enemy.id) < 3;
}

function resolveEnemyTurn(state: GameState, enemy: EnemyInstance): void {
  if (!enemyCanMelee(state, enemy)) {
    combatLog(state, `${enemy.name} hangs back. The hallway is too narrow to strike.`);
    noteActor(state, enemy.id, null, null);
    setBanner(state, `${enemy.name} hangs back. The hallway is too narrow to strike.`);
    return;
  }
  if (enemy.templateId === 'boss_warden') {
    const living = livingParty(state.party);
    if (living.length === 0) return;
    const front = living.filter((member) => FRONT_SLOTS.includes(slotOf(state.party, member.id)));
    const targets = front.length > 0 ? front : living;
    const line =
      targets.length > 1
        ? `${enemy.name} sweeps the front rank.`
        : `${enemy.name} strikes at ${targets[0]!.name}.`;
    combatLog(state, line);
    setBanner(state, line, enemy.name);
    let drained = 0;
    let drainedFrom: Character | null = null;
    for (const member of targets) {
      const stillUp = state.party.find((entry) => entry?.id === member.id);
      if (!stillUp || stillUp.hp <= 0 || stillUp.dead) continue;
      const dealt = resolveEnemyStrike(state, enemy, member.id, false);
      if (dealt > drained) {
        drained = dealt;
        drainedFrom = stillUp;
      }
    }
    const back = livingParty(state.party).filter((member) => !FRONT_SLOTS.includes(slotOf(state.party, member.id)));
    if (back.length > 0 && front.length > 0) {
      combatLog(state, `${enemy.name}'s sweep carries into the back rank.`);
      for (const member of back) {
        const stillUp = state.party.find((entry) => entry?.id === member.id);
        if (!stillUp || stillUp.hp <= 0 || stillUp.dead) continue;
        const dealt = resolveEnemyStrike(state, enemy, member.id, false, 0.22);
        if (dealt > drained) {
          drained = dealt;
          drainedFrom = stillUp;
        }
      }
    }
    if (drained > 0 && drainedFrom && state.combat) {
      const shrug = chance(rngOf(state), Math.max(0, attrMod(drainedFrom.attributes.luk)) * 0.04);
      writeRng(state, shrug.rng);
      if (!shrug.hit) {
        state.combat.enemies = state.combat.enemies.map((entry) =>
          entry.id === enemy.id ? { ...entry, hp: Math.min(entry.maxHp, entry.hp + Math.max(1, Math.round(drained / 3))) } : entry,
        );
        combatLog(state, `${enemy.name} drinks a little life from the wound.`);
      }
    }
    return;
  }
  resolveEnemyStrike(state, enemy, null, true);
}

function resolveEnemyStrike(
  state: GameState,
  enemy: EnemyInstance,
  forcedTargetId: string | null,
  drainOnHit: boolean,
  damageScale = 1,
): number {
  let rng = rngOf(state);
  const living = livingParty(state.party);
  if (living.length === 0) return 0;
  let target: Character;
  if (forcedTargetId) {
    const forced = living.find((member) => member.id === forcedTargetId);
    if (!forced) return 0;
    target = forced;
  } else {
    const front = living.filter((c) => FRONT_SLOTS.includes(slotOf(state.party, c.id)));
    const preferFront = chance(rng, 0.75);
    rng = preferFront.rng;
    const pool = preferFront.hit && front.length > 0 ? front : living;
    const picked = pickOne(rng, pool);
    rng = picked.rng;
    target = picked.value;
  }
  const hero = partyLeader(state.party);
  const interceptor = state.combat?.interceptBy ? living.find((c) => c.id === state.combat?.interceptBy) : undefined;
  if (interceptor && target.id !== interceptor.id && adjacentSlots(slotOf(state.party, interceptor.id)).includes(slotOf(state.party, target.id))) {
    target = interceptor;
    combatLog(state, `${interceptor.name} stands between the blow and an ally.`);
  }
  const guardian = living.find((c) => c.mercRole === 'guardian' && c.id !== hero?.id);
  if (hero && target.id === hero.id && guardian) {
    const guardChance = guardian.stance === 'cautious' ? 0.8 : guardian.stance === 'aggressive' ? 0.35 : 0.6;
    const intercept = chance(rng, guardChance);
    rng = intercept.rng;
    if (intercept.hit) target = guardian;
  }
  const slot = slotOf(state.party, target.id);
  const die = rollDie(rng, 20);
  rng = die.rng;
  const def = defenseInFight(target, slot);
  const fear = enemy.statuses.find((s) => s.id === 'fear')?.potency ?? 0;
  const hex = enemy.statuses.find((s) => s.id === 'hex')?.potency ?? 0;
  const slow = enemy.statuses.some((s) => s.id === 'slow') ? 2 : 0;
  const accuracy = enemy.accuracy - fear - hex - slow;
  const result = resolveAttackRoll(die.value, accuracy, def, true);
  let dmg = 0;
  const casting = enemy.special === 'bolt' ? chance(rng, 0.4) : { rng, hit: false };
  rng = casting.rng;
  if (result.damageMultiplier > 0 || casting.hit) {
    const raw = nextInt(rng, enemy.damageMin, enemy.damageMax);
    rng = raw.rng;
    const pack = enemy.special === 'pack' && (state.combat?.enemies.filter((e) => e.hp > 0 && e.templateId === enemy.templateId).length ?? 0) > 1 ? 1 : 0;
    const shock = enemy.special === 'shock' ? 2 : 0;
    const bolt = casting.hit ? 2 : 0;
    dmg = Math.max(1, Math.round((raw.value + pack + shock + bolt) * (casting.hit ? 1 : result.damageMultiplier) * damageScale));
  }
  if (dmg > 0 && hasWornAffix(target, 'suf_warding') && !affixSpent(state.combat?.affixSpent, target.id, 'suf_warding')) {
    dmg = Math.max(1, dmg - WARDING_FIRST_BLOW);
    if (state.combat) state.combat.affixSpent = markAffix(state.combat.affixSpent, target.id, 'suf_warding');
  }
  writeRng(state, rng);
  const before = target.hp;
  if (dmg > 0) {
    state.party = mapParty(state.party, (c) => {
      if (c.id !== target.id) return c;
      const hp = Math.max(0, c.hp - dmg);
      let statuses = c.statuses;
      const warded = c.statuses.some((s) => s.id === 'resist') || equippedBonuses(c).poisonResist > 0;
      const luckShrug = Math.max(0, attrMod(c.attributes.luk)) * 0.04;
      if (enemy.special === 'poison' && !warded) {
        const shrug = chance(rng, luckShrug);
        rng = shrug.rng;
        if (!shrug.hit) statuses = [...statuses.filter((s) => s.id !== 'poison'), { id: 'poison', remaining: poisonDurationFor(c, 6), potency: 1 }];
      }
      if (enemy.special === 'chill') {
        const shrug = chance(rng, luckShrug);
        rng = shrug.rng;
        if (!shrug.hit) statuses = [...statuses.filter((s) => s.id !== 'slow'), { id: 'slow', remaining: 2, potency: 2 }];
      }
      const wounded = { ...c, hp, dead: hp <= 0, statuses };
      if (
        hp > 0 &&
        hp * 2 < c.maxHp &&
        hasWornAffix(c, 'suf_vigor') &&
        !affixSpent(state.combat?.affixSpent, c.id, 'suf_vigor')
      ) {
        wounded.hp = Math.min(c.maxHp, hp + VIGOR_RECOVER);
        if (state.combat) state.combat.affixSpent = markAffix(state.combat.affixSpent, c.id, 'suf_vigor');
      }
      return wounded;
    });
    settleFallen(state);
    if (drainOnHit && enemy.special === 'drain' && state.combat) {
      const shrug = chance(rngOf(state), Math.max(0, attrMod(target.attributes.luk)) * 0.04);
      writeRng(state, shrug.rng);
      if (!shrug.hit) {
        state.combat.enemies = state.combat.enemies.map((e) =>
          e.id === enemy.id ? { ...e, hp: Math.min(e.maxHp, e.hp + Math.max(1, Math.round(dmg / 3))) } : e,
        );
      }
    }
  }
  combatDetail(state, rollPhrase(die.value, accuracy, def, casting.hit ? 'hit' : result.outcome));
  noteActor(state, enemy.id, target.id, target.name);
  if (dmg > 0 && enemy.special === 'poison') {
    combatLog(state, `${target.name} may be poisoned.`);
    noteImpact(state, target.id, 'party', 0, 'POISON');
  }
  if (drainOnHit && dmg > 0 && enemy.special === 'drain') combatLog(state, `${enemy.name} drinks a little life from the wound.`);
  if (dmg > 0 && enemy.special === 'chill') {
    combatLog(state, `${target.name} is chilled and slowed.`);
    noteImpact(state, target.id, 'party', 0, 'SLOW');
  }
  if (dmg > 0 && enemy.special === 'shock') combatLog(state, `The shock rides the hit.`);
  if (dmg > 0) {
    const after = Math.max(0, before - dmg);
    const blow = enemy.special === 'bolt' && casting.hit ? 'blasts' : enemy.category === 'beast' ? 'bites' : 'hits';
    combatLog(state, `${enemy.name} ${blow} ${target.name} for ${dmg}.`);
    noteImpact(state, target.id, 'party', -dmg, `-${dmg}`, enemy.id, enemy.name);
    setBanner(state, `${enemy.name} ${blow} ${target.name} for ${dmg}.`);
    if (after <= 0) combatLog(state, `${target.name} falls.`);
  } else {
    combatLog(state, `${enemy.name} misses ${target.name}.`);
    noteImpact(state, target.id, 'party', 0, 'MISS', enemy.id, enemy.name);
    setBanner(state, `${enemy.name} misses ${target.name}.`);
  }
  return dmg;
}

function hpRatio(member: Character): number {
  return member.hp / Math.max(1, member.maxHp);
}

function expectedBasicDamage(merc: Character): number {
  const weapon = equippedTemplate(merc, 'mainHand');
  const base = weapon ? (weapon.damageMin + weapon.damageMax) / 2 : 3;
  return scaledWeaponDamage(base, merc.level, statBonus(attackStatValue(merc)));
}

function triageScore(state: GameState, member: Character): number {
  const front = FRONT_SLOTS.includes(slotOf(state.party, member.id));
  return hpRatio(member) - (front ? 0.12 : 0);
}

function pickHealTarget(state: GameState, merc: Character, living: Character[], threshold: number): Character | undefined {
  const leader = partyLeader(state.party);
  const candidates = living.filter((member) => hpRatio(member) < threshold);
  if (!candidates.length) return undefined;
  if (merc.guardLeader && leader && candidates.some((member) => member.id === leader.id)) return leader;
  return [...candidates].sort((a, b) => {
    const delta = triageScore(state, a) - triageScore(state, b);
    if (Math.abs(hpRatio(a) - hpRatio(b)) <= 0.05 && leader) {
      if (a.id === leader.id) return -1;
      if (b.id === leader.id) return 1;
    }
    if (Math.abs(delta) > 0.001) return delta;
    if (leader && a.id === leader.id) return -1;
    if (leader && b.id === leader.id) return 1;
    return hpRatio(a) - hpRatio(b);
  })[0];
}

function pickFoe(merc: Character, foes: EnemyInstance[]): EnemyInstance {
  const reach = expectedBasicDamage(merc);
  const finishable = foes.filter((enemy) => enemy.hp <= reach).sort((a, b) => a.hp - b.hp);
  if (finishable.length) return finishable[0];
  const wounded = foes.filter((enemy) => enemy.hp / Math.max(1, enemy.maxHp) < 0.5).sort((a, b) => a.hp - b.hp);
  if (wounded.length) return wounded[0];
  return [...foes].sort((a, b) => a.hp - b.hp)[0];
}

function damageSpellFor(merc: Character): string | null {
  const known = merc.knownSpellIds
    .map((id) => SPELLS[id])
    .filter((spell) => spell && spell.allowInCombat && spell.effectKinds.includes('damage') && spell.targetType === 'singleEnemy')
    .sort((a, b) => a.manaCost - b.manaCost);
  return known[0]?.id ?? null;
}

function resolveMercTurn(state: GameState, merc: Character): void {
  if (!state.combat) return;
  const stance = merc.stance ?? 'balanced';
  const living = livingParty(state.party);
  const foes = livingEnemies(state.combat);
  if (!foes.length) return;
  if (state.combat) state.combat.lastActorId = merc.id;
  const poisoned = living.find((c) => c.statuses.some((s) => s.id === 'poison'));
  const low = merc.hp / Math.max(1, merc.maxHp);
  if (merc.mercRole === 'mender') {
    if (poisoned && merc.knownSpellIds.includes('clr_cure_poison') && merc.mp >= 3) {
      applyCast(state, merc, 'clr_cure_poison', poisoned.id);
      return;
    }
    const threshold = stance === 'aggressive' ? 0.45 : stance === 'cautious' ? 0.85 : 0.7;
    const hurt = pickHealTarget(state, merc, living, threshold);
    if (hurt && merc.knownSpellIds.includes('clr_minor_heal') && merc.mp >= 2) {
      applyCast(state, merc, 'clr_minor_heal', hurt.id);
      return;
    }
  }
  const drinker = findMember(state.party, merc.id) ?? merc;
  if (maybeDrinkPotion(state, drinker)) return;
  if (stance === 'cautious' && low < 0.35) {
    applyDefend(state, merc);
    return;
  }
  if (merc.mercRole === 'guardian' && stance !== 'aggressive') {
    const hero = partyLeader(state.party);
    if (hero && hero.hp / Math.max(1, hero.maxHp) < 0.45 && stance === 'cautious') {
      applyDefend(state, merc);
      return;
    }
  }
  const slot = slotOf(state.party, merc.id);
  const space = state.combat.space ?? 'room';
  const armed = findMember(state.party, merc.id) ?? merc;
  if (bowNeedsArrows(armed)) switchFromEmptyBow(state, armed);
  chooseMercWeapon(state, findMember(state.party, merc.id) ?? merc, slot, space);
  const ready = findMember(state.party, merc.id) ?? merc;
  if (bowNeedsArrows(ready)) {
    applyDefend(state, ready);
    return;
  }
  if (!canStrikeFromSlot(ready, slot, space) || (isTorchBearer(state, ready.id) && torchHandConflict(ready))) {
    applyDefend(state, ready);
    return;
  }
  const target = pickFoe(ready, foes);
  const spellId = damageSpellFor(ready);
  const spell = spellId ? SPELLS[spellId] : null;
  const canFinish = target.hp <= expectedBasicDamage(ready);
  if (spell && ready.mp >= spell.manaCost && !canFinish) {
    applyCast(state, ready, spell.id, target.id);
    return;
  }
  applyAttack(state, ready, target.id);
}

function chooseMercWeapon(state: GameState, merc: Character, slot: number, space: 'hallway' | 'room'): void {
  const torchBound = isTorchBearer(state, merc.id);
  const current = merc.inventory.find((item) => item.instanceId === merc.equipment.mainHand);
  const currentTmpl = current ? resolveItem(current) : null;
  const wantsBackup =
    torchBound ||
    (space === 'hallway' && !!currentTmpl?.hallwayAccuracy) ||
    !canStrikeFromSlot(merc, slot, space);
  if (!wantsBackup && canStrikeFromSlot(merc, slot, space)) return;
  const spear = merc.inventory.find((item) => resolveItem(item).reach === 'frontOrPolearm' && !resolveItem(item).twoHanded);
  const ranged = merc.inventory.find(
    (item) =>
      resolveItem(item).reach === 'ranged' &&
      !(torchBound && resolveItem(item).twoHanded) &&
      (!equippedBow({ ...merc, equipment: { ...merc.equipment, mainHand: item.instanceId } }) || arrowCount(merc) > 0),
  );
  const backup = oneHandedBackup(merc);
  const pick =
    space === 'hallway' && slot >= 3 && spear
      ? spear
      : space === 'hallway' && currentTmpl?.hallwayAccuracy && backup
        ? backup
        : !canStrikeFromSlot(merc, slot, space) && ranged
          ? ranged
          : backup;
  if (!pick || merc.equipment.mainHand === pick.instanceId) return;
  const equipment = { ...merc.equipment, mainHand: pick.instanceId };
  if (resolveItem(pick).twoHanded || torchBound) delete equipment.offHand;
  const next = { ...merc, equipment };
  state.party = state.party.map((member) => (member?.id === merc.id ? next : member)) as typeof state.party;
  combatLog(state, `${merc.name} readies ${resolveItem(pick).name}.`);
}

export function carryHeroHome(state: GameState): void {
  if (state.expeditionLoss && !state.dungeon) {
    state.screen = 'defeat';
    return;
  }
  const loss = applyExpeditionLoss(state);
  const hero = partyLeader(state.party);
  if (hero) {
    state.party = mapParty(state.party, (member) =>
      member.id === hero.id ? { ...member, dead: false, hp: Math.max(1, Math.round(member.maxHp * 0.25)), statuses: [] } : member,
    );
  }
  const heroRecord = state.heroes.find((entry) => entry.id === state.activeHeroId);
  if (heroRecord) {
    for (const merc of heroRecord.mercenaries) {
      const live = state.party.find((slot) => slot?.id === merc.character.id);
      if ((live && (live.dead || live.hp <= 0)) || merc.character.dead || merc.character.hp <= 0) {
        merc.needsRecovery = true;
        merc.character = { ...(live ?? merc.character), dead: true, hp: 0 };
      }
    }
    heroRecord.fieldIds = heroRecord.fieldIds.filter((id) => !heroRecord.mercenaries.find((merc) => merc.character.id === id)?.needsRecovery);
  }
  state.screen = 'defeat';
  state.townBuilding = 'square';
  state.dungeon = null;
  state.combat = null;
  state.camp = null;
  state.chest = null;
  state.loot = null;
  state.pendingTransition = null;
  if (state.activeHeroId) {
    persistActiveHero(state);
    deployHero(state, state.activeHeroId);
  }
  const lostGear = loss.itemsLost.length ? loss.itemsLost.join(', ') : 'no found gear';
  pushLog(
    state,
    `${hero?.name ?? 'The hero'} is carried back to Hearthwatch. Lost ${loss.goldLost} gold found on this expedition, and ${lostGear}. Experience and gear brought in are kept.`,
  );
}

function requirePlayerTurn(state: GameState): Character | null {
  if (!state.combat || state.combat.phase !== 'resolve') return null;
  const actor = currentActor(state.combat);
  if (!actor || actor.side !== 'party') return null;
  const member = findMember(state.party, actor.id) ?? null;
  if (!member || member.controller === 'ai') return null;
  if (state.combat.surprise === 'party' && state.combat.round === 1) return null;
  return member;
}

function noteArrowChat(state: GameState, actor: Character, left: number): void {
  if (actor.controller !== 'ai') return;
  if (left === ARROW_LOW) postChat(state, 'Down to 5 arrows.', { fromId: actor.id, kind: 'note' });
  if (left === 0) postChat(state, "I'm out of arrows.", { fromId: actor.id, kind: 'note' });
}

function recoverArrows(state: GameState): void {
  const combat = state.combat;
  if (!combat) return;
  let rng = rngOf(state);
  for (const [characterId, spent] of Object.entries(combat.arrowsSpent ?? {})) {
    if (spent < 1) continue;
    const member = findMember(state.party, characterId);
    if (!member) continue;
    const recovered = recoveredArrowCount(rng, spent);
    rng = recovered.rng;
    if (recovered.count < 1) continue;
    const added = addArrows(member, recovered.count, rng);
    rng = added.rng;
    state.party = state.party.map((slot) => (slot?.id === characterId ? added.character : slot)) as typeof state.party;
    const line = `${member.name} recovers ${recovered.count} arrow${recovered.count === 1 ? '' : 's'}.`;
    combatLog(state, line);
  }
  writeRng(state, rng);
}

function switchFromEmptyBow(state: GameState, merc: Character): void {
  const backup = oneHandedBackup(merc);
  if (!backup || merc.equipment.mainHand === backup.instanceId) return;
  const equipment = { ...merc.equipment, mainHand: backup.instanceId };
  const next = { ...merc, equipment };
  state.party = state.party.map((member) => (member?.id === merc.id ? next : member)) as typeof state.party;
  combatLog(state, `${merc.name} readies ${resolveItem(backup).name}.`);
}

function applyEmptyBowFallback(state: GameState, actor: Character, targetId: string | undefined): void {
  const slot = slotOf(state.party, actor.id);
  if (!FRONT_SLOTS.includes(slot) || !targetId) {
    applyDefend(state, actor);
    return;
  }
  applyAttack(state, actor, targetId, true);
}

function applyAttack(state: GameState, actor: Character, targetId: string, bowBash = false): void {
  if (!state.combat) return;
  const slot = slotOf(state.party, actor.id);
  const space = state.combat.space ?? 'room';
  if (!bowBash && bowNeedsArrows(actor)) {
    combatLog(state, 'No arrows');
    noteActor(state, actor.id, null, null);
    setBanner(state, 'No arrows');
    return;
  }
  if (isTorchBearer(state, actor.id)) {
    const conflict = torchHandConflict(actor);
    if (conflict) {
      combatLog(state, `${conflict} Switch to a one-handed weapon, or pass the torch.`);
      noteActor(state, actor.id, null, null);
      setBanner(state, conflict);
      applyDefend(state, actor);
      return;
    }
  }
  if (bowBash && !FRONT_SLOTS.includes(slot)) {
    applyDefend(state, actor);
    return;
  }
  if (!bowBash && !canStrikeFromSlot(actor, slot, space)) {
    const reason = strikeBlockReason(actor, slot, space) ?? `${actor.name} cannot strike from here.`;
    combatLog(state, reason);
    noteActor(state, actor.id, null, null);
    setBanner(state, reason);
    applyDefend(state, actor);
    return;
  }
  const enemy = state.combat.enemies.find((e) => e.id === targetId && e.hp > 0);
  if (!enemy) {
    applyDefend(state, actor);
    return;
  }
  let rng = rngOf(state);
  const die = rollDie(rng, 20);
  rng = die.rng;
  const acc = accuracyInFight(state, actor);
  if (hasWornAffix(actor, 'suf_steady') && !affixSpent(state.combat.affixSpent, actor.id, 'suf_steady')) {
    state.combat.affixSpent = markAffix(state.combat.affixSpent, actor.id, 'suf_steady');
  }
  const forcedCrit =
    !!state.combat.ambushReady?.[actor.id] || state.combat.markedEnemyId === enemy.id;
  const guardPenalty = state.combat.markedEnemyId === enemy.id ? openGuardPenalty() : 0;
  const rolled = resolveAttackRoll(die.value, acc, enemy.defense - guardPenalty, true);
  const result =
    forcedCrit && rolled.damageMultiplier > 0
      ? { ...rolled, outcome: 'crit' as const, damageMultiplier: Math.max(rolled.damageMultiplier, 1.75) }
      : rolled;
  if (forcedCrit && result.damageMultiplier > 0) {
    if (state.combat.ambushReady) state.combat.ambushReady[actor.id] = false;
    if (state.combat.markedEnemyId === enemy.id) state.combat.markedEnemyId = null;
  }
  let dmg = 0;
  if (result.damageMultiplier > 0) {
    const weapon = equippedTemplate(actor, 'mainHand');
    const torchClub = actor.inventory.find((item) => item.instanceId === actor.equipment.mainHand)?.templateId === 'con_torch';
    const base = bowBash ? 2 : torchClub ? 2.5 : weapon ? (weapon.damageMin + weapon.damageMax) / 2 : 3;
    const scaled = scaledWeaponDamage(base, actor.level, statBonus(attackStatValue(actor))) + roomDamageBonus(actor, space);
    const variance = nextInt(rng, 85, 115);
    rng = variance.rng;
    dmg = Math.max(1, Math.round(scaled * (variance.value / 100) * result.damageMultiplier));
    if (torchClub && state.dungeon?.lightKind === 'torch' && (state.dungeon.lightUntilStep ?? -1) >= (state.dungeon.steps ?? 0)) {
      dmg += 2;
    }
    if (state.combat.pendingBlowBonus) dmg += state.combat.pendingBlowBonus;
    dmg += ossuaryBonus(actor, enemy.undead);
  }
  state.combat.pendingBlowBonus = 0;
  writeRng(state, rng);
  if (!bowBash && equippedBow(actor)) {
    const spent = spendArrow(actor);
    state.party = state.party.map((slot) => (slot?.id === actor.id ? spent : slot)) as typeof state.party;
    state.combat.arrowsSpent = { ...(state.combat.arrowsSpent ?? {}), [actor.id]: (state.combat.arrowsSpent?.[actor.id] ?? 0) + 1 };
    noteArrowChat(state, spent, arrowCount(spent));
  }
  const before = enemy.hp;
  if (dmg > 0) {
    state.combat.enemies = state.combat.enemies.map((e) =>
      e.id === enemy.id
        ? { ...e, hp: Math.max(0, e.hp - dmg), statuses: e.statuses.filter((s) => s.id !== 'sleep') }
        : e,
    );
    maybeCallTheDead(state);
  }
  const verb =
    result.outcome === 'crit'
      ? 'crits'
      : result.outcome === 'glance'
        ? 'grazes'
        : result.outcome === 'hit'
          ? 'hits'
          : 'misses';
  combatDetail(state, rollPhrase(die.value, acc, enemy.defense, result.outcome));
  noteActor(state, actor.id, enemy.id, enemy.name);
  const stroke = bowBash ? 'bashes with the bow' : 'makes a melee attack';
  if (dmg > 0) {
    const after = Math.max(0, before - dmg);
    combatLog(state, `${actor.name} ${stroke} and ${verb} ${enemy.name} for ${dmg}.`);
    noteImpact(state, enemy.id, 'enemy', -dmg, hitFloat(result.outcome, dmg), actor.id, actor.name);
    setBanner(state, `${actor.name} ${verb} ${enemy.name} for ${dmg}.`);
    if (after <= 0) combatLog(state, `${enemy.name} falls.`);
  } else {
    combatLog(state, `${actor.name} ${stroke} and misses ${enemy.name}.`);
    noteImpact(state, enemy.id, 'enemy', 0, 'MISS', actor.id, actor.name);
    setBanner(state, `${actor.name} misses ${enemy.name}.`);
  }
}

function applyHeal(target: Character, amount: number): Character {
  if (target.dead) return target;
  return { ...target, hp: Math.min(target.maxHp, target.hp + amount) };
}

function applyCast(
  state: GameState,
  actor: Character,
  spellId: string,
  targetId?: string,
  slotA?: number,
  slotB?: number,
): void {
  if (!state.combat) return;
  const spell = spellDef(spellId);
  if (!spell.allowInCombat) {
    combatLog(state, `${spell.name} cannot be cast in combat.`);
    applyDefend(state, actor);
    return;
  }
  const manaCost = spellManaCost(actor, spell.manaCost, affixSpent(state.combat.affixSpent, actor.id, 'suf_focus'));
  if (!actor.knownSpellIds.includes(spellId) || actor.mp < manaCost) {
    combatLog(state, `${actor.name} cannot cast ${spell.name}.`);
    applyDefend(state, actor);
    return;
  }
  if (spell.effects.some((effect) => effect.type === 'swapSlots') && (slotA === undefined || slotB === undefined || slotA === slotB || slotA < 0 || slotB < 0 || slotA > 5 || slotB > 5)) {
    combatLog(state, `${spell.name} needs two different slots.`);
    applyDefend(state, actor);
    return;
  }
  if (spell.targetType === 'singleEnemy') {
    const living = livingEnemies(state.combat);
    const enemy = living.find((e) => e.id === targetId) ?? living[0];
    if (!enemy) {
      combatLog(state, 'No valid foe.');
      applyDefend(state, actor);
      return;
    }
    targetId = enemy.id;
  }
  state.party = mapParty(state.party, (c) => (c.id === actor.id ? { ...c, mp: c.mp - manaCost } : c));
  if (manaCost < spell.manaCost) state.combat.affixSpent = markAffix(state.combat.affixSpent, actor.id, 'suf_focus');
  const caster = findMember(state.party, actor.id)!;
  combatLog(state, `${caster.name} casts ${spell.name}. ${manaCost} mana spent.`);
  noteActor(state, caster.id, targetId ?? null, targetId ? actorNameOf(state, targetId) : null);
  const castStat = spell.castingStat === 'faith' ? caster.attributes.faith : caster.attributes.int;
  const powerFor = (base: number) => Math.round(base + castStat * spell.scalingRatio + caster.level * 0.6);
  const holy = spell.effectKinds.includes('holy');

  const hurtEnemy = (enemyId: string, base: number) => {
    const enemy = state.combat!.enemies.find((e) => e.id === enemyId && e.hp > 0);
    if (!enemy) return;
    let dmg = powerFor(base);
    if (holy && enemy.undead) dmg = Math.round(dmg * 1.45);
    else if (holy) dmg = Math.round(dmg * 0.7);
    const before = enemy.hp;
    state.combat!.enemies = state.combat!.enemies.map((e) =>
      e.id === enemy.id ? { ...e, hp: Math.max(0, e.hp - dmg), statuses: e.statuses.filter((s) => s.id !== 'sleep') } : e,
    );
    const after = Math.max(0, before - dmg);
    maybeCallTheDead(state);
    combatLog(state, `${caster.name} casts ${spell.name} on ${enemy.name} for ${dmg}.`);
    noteImpact(state, enemy.id, 'enemy', -dmg, `-${dmg}`, caster.id, caster.name);
    noteActor(state, caster.id, enemy.id, enemy.name);
    setBanner(state, `${caster.name} casts ${spell.name} on ${enemy.name} for ${dmg}.`);
    if (after <= 0) combatLog(state, `${enemy.name} falls.`);
  };

  const markEnemy = (enemyId: string, status: 'slow' | 'sleep' | 'hold' | 'fear' | 'hex' | 'poison', duration: number, potency: number) => {
    const enemy = state.combat!.enemies.find((e) => e.id === enemyId && e.hp > 0);
    if (!enemy) return;
    if (enemy.undead && (status === 'sleep' || status === 'poison')) {
      combatLog(state, `${enemy.name} is undead and shrugs off ${status === 'sleep' ? 'sleep' : 'venom'}.`);
      return;
    }
    state.combat!.enemies = state.combat!.enemies.map((e) =>
      e.id === enemyId
        ? { ...e, statuses: [...e.statuses.filter((s) => s.id !== status), { id: status, remaining: duration, potency }] }
        : e,
    );
    const label = status === 'hex' ? 'HEX' : status === 'fear' ? 'FEAR' : status === 'hold' ? 'HOLD' : status === 'sleep' ? 'SLEEP' : status === 'poison' ? 'POISON' : 'SLOW';
    combatLog(state, `${enemy.name} is ${status === 'hex' ? 'hexed' : status === 'fear' ? 'afraid' : status === 'hold' ? 'held' : status === 'sleep' ? 'asleep' : status === 'poison' ? 'poisoned' : 'slowed'}.`);
    noteImpact(state, enemy.id, 'enemy', 0, label);
    noteActor(state, caster.id, enemy.id, enemy.name);
    setBanner(state, `${enemy.name} is ${label.toLowerCase()}.`);
  };

  for (const effect of spell.effects) {
    if (effect.type === 'damage') {
      if (spell.targetType === 'enemyGroup') {
        for (const enemy of livingEnemies(state.combat)) hurtEnemy(enemy.id, effect.baseValue);
      } else if (targetId) {
        hurtEnemy(targetId, effect.baseValue);
      }
    } else if (effect.type === 'heal') {
      const power = powerFor(effect.baseValue);
      if (spell.targetType === 'party') {
        for (const ally of livingParty(state.party)) {
          const before = ally.hp;
          const healed = applyHeal(ally, power);
          state.party = mapParty(state.party, (c) => (c.id === ally.id ? healed : c));
          const gained = healed.hp - before;
          if (gained > 0) noteImpact(state, ally.id, 'party', gained, `+${gained}`);
        }
        combatLog(state, `${caster.name} casts ${spell.name} over the company.`);
        noteActor(state, caster.id, null, 'the company');
        setBanner(state, `${caster.name} mends the company.`);
      } else {
        const tid = spell.targetType === 'self' ? caster.id : (targetId ?? caster.id);
        const target = findMember(state.party, tid);
        const before = target?.hp ?? 0;
        state.party = mapParty(state.party, (c) => (c.id === tid ? applyHeal(c, power) : c));
        const after = findMember(state.party, tid)?.hp ?? before;
        combatLog(state, `${caster.name} heals ${target?.name ?? 'an ally'} for ${after - before}.`);
        noteImpact(state, tid, 'party', after - before, `+${after - before}`);
        noteActor(state, caster.id, tid, target?.name ?? 'an ally');
        setBanner(state, `${caster.name} heals ${target?.name ?? 'an ally'} for ${after - before}.`);
      }
    } else if (effect.type === 'curePoison') {
      const tid = targetId ?? caster.id;
      state.party = mapParty(state.party, (c) =>
        c.id === tid ? { ...c, statuses: c.statuses.filter((s) => s.id !== 'poison') } : c,
      );
      combatLog(state, `${caster.name} draws the poison from an ally.`);
      noteImpact(state, tid, 'party', 0, 'CURED');
      noteActor(state, caster.id, tid, findMember(state.party, tid)?.name ?? 'an ally');
      setBanner(state, `${caster.name} draws the poison from an ally.`);
    } else if (effect.type === 'buff' && (effect.statusId === 'bless' || effect.statusId === 'sanctuary' || effect.statusId === 'resist')) {
      const status = effect.statusId;
      state.party = mapParty(state.party, (c) =>
        c.dead
          ? c
          : {
              ...c,
              statuses: [...c.statuses.filter((s) => s.id !== status), { id: status, remaining: effect.duration ?? 3, potency: effect.baseValue }],
            },
      );
      combatLog(state, `${caster.name} casts ${spell.name}.`);
      for (const ally of livingParty(state.party)) noteImpact(state, ally.id, 'party', 0, status.toUpperCase());
      noteActor(state, caster.id, null, 'the company');
      setBanner(state, `${caster.name} casts ${spell.name}.`);
    } else if (effect.type === 'buff' && effect.statusId === 'ward') {
      const tid = spell.targetType === 'self' ? caster.id : (targetId ?? caster.id);
      state.party = mapParty(state.party, (c) =>
        c.id === tid
          ? {
              ...c,
              statuses: [...c.statuses.filter((s) => s.id !== 'ward'), { id: 'ward', remaining: effect.duration ?? 3, potency: effect.baseValue }],
            }
          : c,
      );
      combatLog(state, `${caster.name} casts ${spell.name} on ${findMember(state.party, tid)?.name ?? 'an ally'}. Defense rises.`);
      noteImpact(state, tid, 'party', 0, 'WARD');
      noteActor(state, caster.id, tid, findMember(state.party, tid)?.name ?? 'an ally');
      setBanner(state, `${caster.name} wards ${findMember(state.party, tid)?.name ?? 'an ally'}.`);
    } else if (effect.type === 'regen') {
      const tid = targetId ?? caster.id;
      state.party = mapParty(state.party, (c) =>
        c.id === tid && !c.dead
          ? {
              ...c,
              statuses: [...c.statuses.filter((s) => s.id !== 'regen'), { id: 'regen', remaining: effect.duration ?? 3, potency: effect.baseValue }],
            }
          : c,
      );
      combatLog(state, `${caster.name} sets living growth on ${findMember(state.party, tid)?.name ?? 'an ally'}.`);
      noteImpact(state, tid, 'party', 0, 'REGEN');
      noteActor(state, caster.id, tid, findMember(state.party, tid)?.name ?? 'an ally');
      setBanner(state, `${caster.name} sets living growth on ${findMember(state.party, tid)?.name ?? 'an ally'}.`);
    } else if (effect.type === 'resist') {
      state.party = mapParty(state.party, (c) =>
        c.dead
          ? c
          : {
              ...c,
              statuses: [...c.statuses.filter((s) => s.id !== 'resist'), { id: 'resist', remaining: effect.duration ?? 6, potency: effect.baseValue }],
            },
      );
      combatLog(state, `${caster.name} wards the company against venom.`);
      for (const ally of livingParty(state.party)) noteImpact(state, ally.id, 'party', 0, 'RESIST');
      noteActor(state, caster.id, null, 'the company');
      setBanner(state, `${caster.name} wards the company against venom.`);
    } else if ((effect.type === 'slow' || effect.type === 'sleep' || effect.type === 'hold' || effect.type === 'fear' || effect.type === 'hex' || effect.type === 'poison') && (targetId || spell.targetType === 'enemyGroup')) {
      const status = effect.type === 'slow' ? 'slow' : effect.type;
      const targets = spell.targetType === 'enemyGroup' ? livingEnemies(state.combat).map((e) => e.id) : targetId ? [targetId] : [];
      for (const id of targets) markEnemy(id, status, effect.duration ?? 2, effect.baseValue);
    } else if (effect.type === 'swapSlots' && slotA !== undefined && slotB !== undefined) {
      state.party = swapSlots(state.party, slotA, slotB);
      combatLog(state, `${caster.name} shifts slots ${slotA + 1} and ${slotB + 1}.`);
      noteActor(state, caster.id, null, null);
      setBanner(state, `${caster.name} shifts two companions.`);
    }
  }
}

function applyItem(state: GameState, actor: Character, instanceId: string, targetId?: string): void {
  const item = actor.inventory.find((i) => i.instanceId === instanceId);
  if (!item) {
    applyDefend(state, actor);
    return;
  }
  const tmpl = itemTemplate(item.templateId);
  if (!tmpl.usableInCombat) {
    combatLog(state, `${tmpl.name} cannot be used now.`);
    applyDefend(state, actor);
    return;
  }
  const tid = targetId ?? actor.id;
  const before = findMember(state.party, tid);
  if (before && isFallen(before) && (tmpl.healAmount || tmpl.restoreMp || tmpl.curePoison)) {
    combatLog(state, `${before.name} is fallen. A draught or a healing prayer will not raise them.`);
    applyDefend(state, actor);
    return;
  }
  const hpBefore = before?.hp ?? 0;
  state.party = mapParty(state.party, (c) => {
    if (c.id === actor.id) {
      const inventory = c.inventory
        .map((i) => (i.instanceId === instanceId ? { ...i, quantity: i.quantity - 1 } : i))
        .filter((i) => i.quantity > 0);
      return { ...c, inventory };
    }
    return c;
  });
  state.party = mapParty(state.party, (c) => {
    if (c.id !== tid) return c;
    let hp = c.hp;
    let mp = c.mp;
    let statuses = c.statuses;
    if (tmpl.healAmount) hp = Math.min(c.maxHp, hp + tmpl.healAmount);
    if (tmpl.restoreMp) mp = Math.min(c.maxMp, mp + tmpl.restoreMp);
    if (tmpl.curePoison) statuses = statuses.filter((s) => s.id !== 'poison');
    return { ...c, hp, mp, statuses };
  });
  const healed = findMember(state.party, tid);
  const hpAfter = healed?.hp ?? hpBefore;
  const drank = actor.id === tid && !!(tmpl.healAmount || tmpl.curePoison);
  combatLog(
    state,
    drank
      ? `${actor.name} drinks ${tmpl.name}${tmpl.healAmount ? ` and restores ${hpAfter - hpBefore}` : ''}.`
      : `${actor.name} uses ${tmpl.name} on ${healed?.name ?? actor.name}${tmpl.healAmount ? ` and restores ${hpAfter - hpBefore}` : ''}.`,
  );
  if (tmpl.healAmount && healed) noteImpact(state, healed.id, 'party', hpAfter - hpBefore, `+${hpAfter - hpBefore}`);
  else if (tmpl.curePoison && healed) noteImpact(state, healed.id, 'party', 0, 'CURED');
  noteActor(state, actor.id, tid, healed?.name ?? actor.name);
  setBanner(
    state,
    drank
      ? `${actor.name} drinks ${tmpl.name}${tmpl.healAmount ? ` and restores ${hpAfter - hpBefore}` : ''}.`
      : tmpl.healAmount
        ? `${actor.name} uses ${tmpl.name} on ${healed?.name ?? actor.name} and restores ${hpAfter - hpBefore}.`
        : `${actor.name} uses ${tmpl.name} on ${healed?.name ?? actor.name}.`,
  );
}

function healThreshold(merc: Character): number {
  const stance = merc.stance ?? 'balanced';
  return stance === 'aggressive' ? 0.45 : stance === 'cautious' ? 0.85 : 0.7;
}

function healerWouldTreat(state: GameState, patient: Character): boolean {
  const living = livingParty(state.party);
  return living.some((healer) => {
    if (isFallen(healer) || !healer.knownSpellIds.includes('clr_minor_heal') || healer.mp < 2) return false;
    return pickHealTarget(state, healer, living, healThreshold(healer))?.id === patient.id;
  });
}

function someoneCanCure(state: GameState): boolean {
  return livingParty(state.party).some(
    (member) => !isFallen(member) && member.knownSpellIds.includes('clr_cure_poison') && member.mp >= 3,
  );
}

function fightAlmostWon(state: GameState): boolean {
  if (!state.combat) return false;
  const foes = livingEnemies(state.combat);
  if (!foes.length) return true;
  return foes.every((enemy) => enemy.hp <= 2) || foes.reduce((sum, enemy) => sum + enemy.hp, 0) <= 3;
}

function packPotion(merc: Character, kind: 'heal' | 'cure') {
  return merc.inventory.find((item) => {
    if (!item.isIdentified || item.quantity < 1) return false;
    const tmpl = itemTemplate(item.templateId);
    return kind === 'heal' ? !!tmpl.healAmount : !!tmpl.curePoison;
  });
}

/** Drink from this mercenary's own pack when a healer will not cover them. */
function maybeDrinkPotion(state: GameState, merc: Character): boolean {
  if (!state.combat || fightAlmostWon(state)) return false;
  const poisoned = merc.statuses.some((status) => status.id === 'poison');
  if (poisoned && !someoneCanCure(state)) {
    const antidote = packPotion(merc, 'cure');
    if (antidote) {
      applyItem(state, merc, antidote.instanceId, merc.id);
      return true;
    }
  }
  const ratio = merc.hp / Math.max(1, merc.maxHp);
  if (ratio >= 0.3 || ratio >= 0.85) return false;
  if (merc.maxHp - merc.hp < 4) return false;
  if (healerWouldTreat(state, merc)) return false;
  const potion = packPotion(merc, 'heal');
  if (!potion) return false;
  applyItem(state, merc, potion.instanceId, merc.id);
  return true;
}

function clearGuard(state: GameState, characterId: string): void {
  state.party = mapParty(state.party, (member) =>
    member.id === characterId ? { ...member, statuses: member.statuses.filter((status) => status.id !== 'defend') } : member,
  );
  if (state.combat?.interceptBy === characterId) state.combat.interceptBy = null;
}

function applyDefend(state: GameState, actor: Character, potency = 3, line?: string): void {
  state.party = mapParty(state.party, (c) =>
    c.id === actor.id
      ? { ...c, statuses: [...c.statuses.filter((s) => s.id !== 'defend'), { id: 'defend', remaining: 99, potency }] }
      : c,
  );
  const text = line ?? `${actor.name} braces behind a guard.`;
  combatLog(state, text);
  noteImpact(state, actor.id, 'party', 0, 'GUARD');
  noteActor(state, actor.id, actor.id, actor.name);
  setBanner(state, text);
}

function abilityUsesLeft(state: GameState, actor: Character, abilityId: string): number {
  const ability = abilityById(abilityId);
  if (!ability || !state.combat) return 0;
  const used = state.combat.abilityUses?.[`${actor.id}:${abilityId}`] ?? 0;
  return Math.max(0, ability.usesPerFight - used);
}

function spendAbility(state: GameState, actor: Character, abilityId: string): void {
  if (!state.combat) return;
  const key = `${actor.id}:${abilityId}`;
  state.combat.abilityUses = { ...(state.combat.abilityUses ?? {}), [key]: (state.combat.abilityUses?.[key] ?? 0) + 1 };
}

function raiseWardenSkeleton(state: GameState, warden: EnemyInstance, line: string): void {
  const combat = state.combat;
  if (!combat) return;
  let rng = rngOf(state);
  const spawned = spawnEnemies(rng, ['skeleton']);
  rng = spawned.rng;
  writeRng(state, rng);
  const risen = spawned.enemies[0];
  if (!risen) return;
  risen.rank = combat.enemies.length;
  risen.name = 'Risen Skeleton';
  risen.xp = 0;
  combat.enemies = [...combat.enemies, risen];
  const init = rollDie(rngOf(state), 6);
  writeRng(state, init.rng);
  combat.queue = [...combat.queue, { side: 'enemy', id: risen.id, initiative: risen.agility + init.value }];
  combatLog(state, line);
  noteActor(state, warden.id, risen.id, risen.name);
  setBanner(state, line, warden.name);
}

function maybeCallTheDead(state: GameState): void {
  const combat = state.combat;
  if (!combat) return;
  const warden = combat.enemies.find((enemy) => enemy.templateId === 'boss_warden' && enemy.hp > 0);
  if (!warden) return;
  if (!combat.wardenCalled && warden.hp <= warden.maxHp / 2) {
    combat.wardenCalled = true;
    raiseWardenSkeleton(state, warden, 'The Warden of the Ossuary calls the dead. A skeleton rises to fight.');
  }
  const partySize = state.dungeon?.expeditionPartySize || partyMembers(state.party).length || 1;
  if (partySize >= 6 && !combat.wardenCalledAgain && warden.hp <= warden.maxHp / 4) {
    combat.wardenCalledAgain = true;
    raiseWardenSkeleton(state, warden, 'The Warden of the Ossuary calls again. A second skeleton rises to fight.');
  }
}

export function martialAbilityBlockReason(state: GameState, actor: Character, abilityId: string): string | null {
  if (!state.combat) return 'No fight is underway.';
  const ability = abilityById(abilityId);
  const allowed =
    (actor.baseClass === 'fighter' || actor.baseClass === 'rogue') &&
    !!ability &&
    ability.classes.includes(actor.baseClass) &&
    actor.level >= ability.unlockLevel &&
    !(actor.lockedArtIds ?? []).includes(abilityId);
  if (!allowed || !ability) return `${actor.name} does not know that art.`;
  if (abilityUsesLeft(state, actor, abilityId) <= 0) return `${ability.name} is spent for this fight.`;
  if (!abilityNeedsStrike(abilityId)) return null;
  const slot = slotOf(state.party, actor.id);
  const space = state.combat.space ?? 'room';
  if (!canStrikeFromSlot(actor, slot, space)) {
    return strikeBlockReason(actor, slot, space) ?? `${actor.name} cannot strike from this slot.`;
  }
  if (isTorchBearer(state, actor.id) && torchHandConflict(actor)) {
    return torchHandConflict(actor);
  }
  if (bowNeedsArrows(actor)) return 'No arrows';
  if (!livingEnemies(state.combat).length) return 'No foe is left to strike.';
  return null;
}

function applyAbility(state: GameState, actor: Character, abilityId: string, targetId?: string): boolean {
  if (!state.combat) return false;
  const blocked = martialAbilityBlockReason(state, actor, abilityId);
  if (blocked) {
    combatLog(state, blocked);
    setBanner(state, blocked);
    return false;
  }
  const ability = abilityById(abilityId)!;
  if (abilityId === 'ftr_hold_fast') {
    spendAbility(state, actor, abilityId);
    const guard = holdFastDefense(actor.level);
    applyDefend(state, actor, guard, `${actor.name} holds fast. +${guard} Defense until the next turn.`);
    return true;
  }
  if (abilityId === 'ftr_stand_between') {
    spendAbility(state, actor, abilityId);
    state.combat.interceptBy = actor.id;
    const guard = standBetweenDefense(actor.level);
    applyDefend(state, actor, guard, `${actor.name} stands between the company and incoming blows.`);
    return true;
  }
  const enemy = state.combat.enemies.find((entry) => entry.id === targetId && entry.hp > 0) ?? livingEnemies(state.combat)[0];
  if (!enemy) {
    combatLog(state, 'No foe is left to strike.');
    return false;
  }
  spendAbility(state, actor, abilityId);
  if (abilityId === 'ftr_sundering_blow') state.combat.pendingBlowBonus = sunderingBonus(actor.level);
  if (abilityId === 'rog_set_ambush') state.combat.pendingBlowBonus = ambushBonus(actor.level);
  const before = enemy.hp;
  applyAttack(state, actor, enemy.id);
  const struck = state.combat.enemies.find((entry) => entry.id === enemy.id);
  const connected = !!struck && struck.hp < before;
  if (abilityId === 'rog_low_cut') {
    if (struck && struck.hp > 0 && connected) {
      const bite = graveOilBite(actor.level);
      state.combat.enemies = state.combat.enemies.map((entry) =>
        entry.id === enemy.id
          ? { ...entry, statuses: [...entry.statuses.filter((status) => status.id !== 'graveoil'), { id: 'graveoil', remaining: 3, potency: bite }] }
          : entry,
      );
      combatLog(state, `${actor.name} leaves grave-oil on ${enemy.name}. It bites for ${bite} and harms the living and the undead.`);
    } else if (struck && struck.hp <= 0) {
      combatLog(state, `${enemy.name} falls before the grave-oil can settle.`);
    }
  }
  if (abilityId === 'rog_set_ambush' && connected) {
    state.combat.ambushReady = { ...(state.combat.ambushReady ?? {}), [actor.id]: true };
    combatLog(state, `${actor.name} sets an ambush. The next connecting strike is a critical hit.`);
  }
  if (abilityId === 'rog_open_guard' && connected && struck && struck.hp > 0) {
    state.combat.markedEnemyId = enemy.id;
    combatLog(state, `${actor.name} opens ${enemy.name}'s guard. The foe is easier to hit, and the next hit is a critical hit.`);
  }
  void ability;
  return true;
}

export function combatAttack(state: GameState, targetId: string): ActionResult {
  const next = cloneState(state);
  const events: GameEvent[] = [];
  const actor = requirePlayerTurn(next);
  if (!actor || !next.combat) return { state: next, events: [event('invalid', 'No actor')] };
  if (bowNeedsArrows(actor)) {
    combatLog(next, 'No arrows');
    setBanner(next, 'No arrows');
    return { state: next, events: [event('invalid', 'No arrows')] };
  }
  applyAttack(next, actor, targetId);
  next.combat.waitingActorId = null;
  advanceTurn(next);
  return settleCombat(next, events);
}

export function combatCast(
  state: GameState,
  spellId: string,
  targetId?: string,
  slotA?: number,
  slotB?: number,
): ActionResult {
  const next = cloneState(state);
  const events: GameEvent[] = [];
  const actor = requirePlayerTurn(next);
  if (!actor || !next.combat) return { state: next, events };
  applyCast(next, actor, spellId, targetId, slotA, slotB);
  next.combat.waitingActorId = null;
  advanceTurn(next);
  return settleCombat(next, events);
}

export function combatItem(state: GameState, instanceId: string, targetId?: string): ActionResult {
  const next = cloneState(state);
  const events: GameEvent[] = [];
  const actor = requirePlayerTurn(next);
  if (!actor || !next.combat) return { state: next, events };
  applyItem(next, actor, instanceId, targetId);
  next.combat.waitingActorId = null;
  advanceTurn(next);
  return settleCombat(next, events);
}

export function combatDefend(state: GameState): ActionResult {
  const next = cloneState(state);
  const events: GameEvent[] = [];
  const actor = requirePlayerTurn(next);
  if (!actor || !next.combat) return { state: next, events };
  applyDefend(next, actor);
  next.combat.waitingActorId = null;
  advanceTurn(next);
  return settleCombat(next, events);
}

export function combatPassTorch(state: GameState, characterId: string): ActionResult {
  const next = cloneState(state);
  const events: GameEvent[] = [];
  const actor = requirePlayerTurn(next);
  if (!actor || !next.combat) return { state: next, events };
  if (!next.dungeon || next.dungeon.lightKind !== 'torch') {
    combatLog(next, 'No torch is lit.');
    return { state: next, events };
  }
  const problem = setTorchBearer(next, characterId);
  if (problem) {
    combatLog(next, problem);
    return { state: next, events };
  }
  combatLog(next, `${actor.name} passes the torch. Passing it costs this turn.`);
  noteActor(next, actor.id, characterId, findMember(next.party, characterId)?.name ?? 'an ally');
  setBanner(next, `${actor.name} passes the torch.`);
  next.combat.waitingActorId = null;
  advanceTurn(next);
  return settleCombat(next, events);
}

export function combatBackup(state: GameState, instanceId?: string): ActionResult {
  const next = cloneState(state);
  const events: GameEvent[] = [];
  const actor = requirePlayerTurn(next);
  if (!actor || !next.combat) return { state: next, events };
  if (next.combat.halfTurnUsed) {
    combatLog(next, `${actor.name} already swapped a weapon this turn.`);
    return { state: next, events };
  }
  const backup =
    (instanceId ? actor.inventory.find((item) => item.instanceId === instanceId) : null) ?? oneHandedBackup(actor);
  if (!backup) {
    combatLog(next, `${actor.name} has no backup weapon.`);
    return { state: next, events };
  }
  const equipment = { ...actor.equipment, mainHand: backup.instanceId };
  next.party = mapParty(next.party, (member) => (member.id === actor.id ? { ...member, equipment } : member));
  next.combat.halfTurnUsed = true;
  combatLog(next, `${actor.name} draws ${resolveItem(backup).name}. The swap is a half turn.`);
  noteActor(next, actor.id, actor.id, actor.name);
  setBanner(next, `${actor.name} draws ${resolveItem(backup).name}.`);
  return { state: next, events };
}

export function combatAbility(state: GameState, abilityId: string, targetId?: string): ActionResult {
  const next = cloneState(state);
  const events: GameEvent[] = [];
  const actor = requirePlayerTurn(next);
  if (!actor || !next.combat) return { state: next, events };
  const used = applyAbility(next, actor, abilityId, targetId);
  if (!used) return { state: next, events };
  next.combat.waitingActorId = null;
  advanceTurn(next);
  return settleCombat(next, events);
}

export function combatFlee(state: GameState): ActionResult {
  const next = cloneState(state);
  const events: GameEvent[] = [];
  if (!next.combat) return { state: next, events };
  if (next.combat.fleeAttemptedRound === next.combat.round) {
    combatLog(next, 'The company already tried to flee this round.');
    return { state: next, events };
  }
  const waitingForTurn = currentActor(next.combat)?.side === 'party';
  if (!waitingForTurn) {
    combatLog(next, 'Wait for a companion’s turn before fleeing.');
    return { state: next, events };
  }
  if (!next.combat.canFlee) {
    combatLog(next, 'There is no fleeing the Warden.');
    return { state: next, events };
  }
  const fleer = requirePlayerTurn(next);
  next.combat.fleeAttemptedRound = next.combat.round;
  let rng = rngOf(next);
  const living = livingParty(next.party);
  const avgDex = living.reduce((s, c) => s + c.attributes.dex, 0) / Math.max(1, living.length);
  const burden = living.some((member) => isEncumbered(member)) ? 0.18 : 0;
  const chanceToFlee = Math.min(0.85, 0.4 + statBonus(avgDex) * 0.05 - burden);
  const rolled = chance(rng, chanceToFlee);
  rng = rolled.rng;
  writeRng(next, rng);
  if (rolled.hit) {
    combatLog(next, 'The party breaks away!');
    next.screen = 'dungeon';
    next.combat = null;
    events.push(event('fled', 'The party breaks away!'));
    return { state: next, events };
  }
  combatLog(next, `The retreat fails. ${fleer?.name ?? 'The companion'} loses this turn.`);
  noteActor(next, fleer?.id ?? next.combat.waitingActorId, null, null);
  setBanner(next, 'The retreat fails!');
  if (next.combat) next.combat.waitingActorId = null;
  advanceTurn(next);
  return settleCombat(next, events);
}
