import { monsterTemplate } from '../data/monsters';
import { spellDef } from '../data/spells';
import { itemTemplate } from '../data/items';
import { resolveAttackRoll, scaledWeaponDamage, statBonus } from './accuracy';
import { equippedTemplate } from './character';
import {
  attackStatValue,
  canMeleeFromSlot,
  characterAccuracy,
  characterDefense,
  livingParty,
  partyWiped,
  slotOf,
} from './derived';
import { makeId } from './ids';
import { chance, nextInt, pickOne, rollDie, type RngState } from './rng';
import { findMember, mapParty, partyMembers, swapSlots } from './party';
import { prepareCombatSpoils } from './loot';
import { cloneState, event, pushLog, rngOf, writeRng } from './stateUtil';
import type {
  ActionResult,
  Character,
  CombatState,
  EnemyInstance,
  GameEvent,
  GameState,
  PartyCommand,
} from './types';
import { FRONT_SLOTS } from './types';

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
      statuses: [],
    });
  }
  return { rng: cursor, enemies };
}

export function defaultCommands(state: GameState): Record<string, PartyCommand> {
  const target = state.combat?.enemies.find((e) => e.hp > 0)?.id;
  const commands: Record<string, PartyCommand> = {};
  for (const member of livingParty(state.party)) {
    commands[member.id] = target ? { kind: 'attack', targetId: target } : { kind: 'defend' };
  }
  return commands;
}

export function beginCombat(
  state: GameState,
  templateIds: string[],
  source: CombatState['source'],
  encounterId: string,
): ActionResult {
  const next = cloneState(state);
  const events: GameEvent[] = [];
  let rng = rngOf(next);
  const spawned = spawnEnemies(rng, templateIds);
  rng = spawned.rng;
  const queue: CombatState['queue'] = [];
  partyMembers(next.party).forEach((c) => {
    if (c.dead || c.hp <= 0) return;
    const init = rollDie(rng, 6);
    rng = init.rng;
    queue.push({ side: 'party', id: c.id, initiative: c.attributes.dex + init.value });
  });
  for (const enemy of spawned.enemies) {
    const init = rollDie(rng, 6);
    rng = init.rng;
    const slow = enemy.statuses.find((s) => s.id === 'slow') ? -2 : 0;
    queue.push({ side: 'enemy', id: enemy.id, initiative: enemy.agility + init.value + slow });
  }
  queue.sort((a, b) => b.initiative - a.initiative);
  writeRng(next, rng);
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
    commandMode: next.combatCommandMode ?? 'planAhead',
    phase: (next.combatCommandMode ?? 'planAhead') === 'planAhead' ? 'command' : 'resolve',
    commands: {},
    actedThisRound: [],
    banner:
      (next.combatCommandMode ?? 'planAhead') === 'planAhead'
        ? 'Choose each companion’s action, then resolve the round.'
        : 'Each companion acts on their turn. Tentative orders stay editable until then.',
  };
  next.combat.commands = defaultCommands(next);
  next.screen = 'combat';
  next.camp = null;
  next.pendingTransition = null;
  next.lastCombatResult = null;
  pushLog(next, next.combat.log[0]);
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
    .map((s) => ({ ...s, remaining: s.remaining - 1 }))
    .filter((s) => s.remaining > 0);
  let hp = character.hp;
  if (character.statuses.some((s) => s.id === 'poison') && !character.dead) {
    hp = Math.max(0, hp - 1);
  }
  return { ...character, statuses, hp, dead: hp <= 0 ? true : character.dead };
}

function openCommandPhase(state: GameState): void {
  const combat = state.combat;
  if (!combat) return;
  combat.turnIndex = 0;
  combat.commands = defaultCommands(state);
  combat.actedThisRound = [];
  if (combat.commandMode === 'planAhead') {
    combat.phase = 'command';
    combat.banner = `Round ${combat.round}. Choose commands, then resolve.`;
  } else {
    combat.phase = 'resolve';
    combat.banner = `Round ${combat.round}. Act when each turn comes. Tentative orders stay editable.`;
  }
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
    state.party = mapParty(state.party, (c) => (c.dead ? c : tickStatusesOnParty(c)));
    if (livingEnemies(combat).length > 0 && !partyWiped(state.party)) {
      openCommandPhase(state);
    }
  }
}

function combatLog(state: GameState, text: string): void {
  if (state.combat) state.combat.log = [...state.combat.log.slice(-80), text];
  pushLog(state, text);
}

function setBanner(state: GameState, text: string): void {
  if (state.combat) state.combat.banner = text;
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
): void {
  if (!state.combat) return;
  const seq = state.combat.impactSeq + 1;
  state.combat.impactSeq = seq;
  state.combat.impacts = [...state.combat.impacts.slice(-12), { seq, targetId, side, delta, text }];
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

function finishVictory(state: GameState, events: GameEvent[]): ActionResult {
  const combat = state.combat;
  if (!combat) return { state, events };
  const xp = combat.enemies.reduce((sum, e) => sum + e.xp, 0);
  const gold = combat.enemies.reduce((sum, e) => sum + e.gold, 0);
  const living = livingParty(state.party);
  const share = living.length ? Math.round(xp / living.length) : 0;
  state.party = mapParty(state.party, (c) => (c.dead || c.hp <= 0 ? c : { ...c, xp: c.xp + share }));
  const result = {
    kind: 'victory' as const,
    xpEach: share,
    xpTotal: xp,
    gold,
    coffer: false,
    fallenEnemies: combat.enemies.map((e) => e.name),
    fallenAllies: partyMembers(state.party).filter((c) => c.dead || c.hp <= 0).map((c) => c.name),
  };
  combat.result = result;
  combat.banner = 'Victory.';
  state.lastCombatResult = result;
  prepareCombatSpoils(state);
  const spoils = state.combat?.result ?? result;
  combatLog(
    state,
    spoils.coffer
      ? `Victory. ${share} XP each (${xp} total). A coffer remains.`
      : `Victory. ${share} XP each (${xp} total). A purse can be counted.`,
  );
  if (combat.isBoss) {
    state.bossDefeated = true;
    state.pendingBossVictory = true;
    combatLog(state, 'The Warden falls. The ossuary still holds a coffer.');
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
    combat.banner = 'The company falls.';
    combatLog(state, `Defeat. Fallen: ${result.fallenAllies.join(', ') || 'the whole company'}. No spoils.`);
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
    if (livingEnemies(state.combat).length === 0) return finishVictory(state, events);
    if (partyWiped(state.party)) return finishDefeat(state, events);
    if (state.combat.phase === 'command') return { state, events };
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
      if (state.combat.commandMode === 'onYourTurn') refreshStaleTentative(state, c);
      return { state, events };
    }
    const enemy = state.combat.enemies.find((e) => e.id === actor.id);
    if (!enemy || enemy.hp <= 0) {
      advanceTurn(state);
      continue;
    }
    return { state, events };
  }
  if (state.combat && !state.combat.result && livingEnemies(state.combat).length === 0) {
    return finishVictory(state, events);
  }
  if (partyWiped(state.party)) return finishDefeat(state, events);
  return { state, events };
}

export function combatSetCommand(state: GameState, characterId: string, command: PartyCommand): ActionResult {
  const next = cloneState(state);
  if (!next.combat || next.combat.result) return { state: next, events: [] };
  const member = findMember(next.party, characterId);
  if (!member || member.dead || member.hp <= 0) return { state: next, events: [] };
  if (next.combat.commandMode === 'planAhead') {
    if (next.combat.phase !== 'command') return { state: next, events: [] };
  } else {
    if (next.combat.actedThisRound.includes(characterId)) return { state: next, events: [] };
  }
  next.combat.commands = { ...next.combat.commands, [characterId]: command };
  next.selectedCharacterId = characterId;
  return { state: next, events: [event('combat_command', command.kind)] };
}

export function combatResolveRound(state: GameState): ActionResult {
  const next = cloneState(state);
  const events: GameEvent[] = [];
  if (!next.combat || next.combat.result || next.combat.phase !== 'command' || next.combat.commandMode !== 'planAhead') {
    return { state: next, events };
  }
  for (const member of livingParty(next.party)) {
    if (!next.combat.commands[member.id]) {
      next.combat.commands[member.id] = defaultCommands(next)[member.id];
    }
  }
  next.combat.phase = 'resolve';
  next.combat.turnIndex = 0;
  next.combat.banner = 'The round begins.';
  combatLog(next, `Round ${next.combat.round} resolves.`);
  return settleCombat(next, events);
}

export function combatAdvance(state: GameState): ActionResult {
  const next = cloneState(state);
  const events: GameEvent[] = [];
  if (!next.combat || next.combat.result || next.screen !== 'combat') return { state: next, events };
  if (next.combat.phase !== 'resolve') return { state: next, events };
  const settled = settleCombat(next, events);
  if (!settled.state.combat || settled.state.combat.result) return settled;
  if (settled.state.combat.phase !== 'resolve') return settled;
  const actor = currentActor(settled.state.combat);
  if (!actor) return settled;
  if (actor.side === 'party') {
    const member = findMember(settled.state.party, actor.id);
    if (!member || member.dead || member.hp <= 0) {
      advanceTurn(settled.state);
      return settleCombat(settled.state, events);
    }
    if (settled.state.combat.commandMode === 'onYourTurn') {
      refreshStaleTentative(settled.state, member);
      return settled;
    }
    executePartyCommand(settled.state, member);
    settled.state.combat.actedThisRound = [...settled.state.combat.actedThisRound, member.id];
    advanceTurn(settled.state);
    return settleCombat(settled.state, events);
  }
  const enemy = settled.state.combat.enemies.find((e) => e.id === actor.id);
  if (!enemy || enemy.hp <= 0) {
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

export function combatConfirmTurn(state: GameState): ActionResult {
  const next = cloneState(state);
  const events: GameEvent[] = [];
  if (!next.combat || next.combat.result || next.combat.commandMode !== 'onYourTurn') return { state: next, events };
  const settled = settleCombat(next, events);
  if (!settled.state.combat || settled.state.combat.result) return settled;
  const actor = currentActor(settled.state.combat);
  if (!actor || actor.side !== 'party') return settled;
  const member = findMember(settled.state.party, actor.id);
  if (!member || member.dead || member.hp <= 0) {
    advanceTurn(settled.state);
    return settleCombat(settled.state, events);
  }
  refreshStaleTentative(settled.state, member);
  executePartyCommand(settled.state, member);
  settled.state.combat.actedThisRound = [...settled.state.combat.actedThisRound, member.id];
  advanceTurn(settled.state);
  return settleCombat(settled.state, events);
}

export function setCombatCommandMode(state: GameState, mode: GameState['combatCommandMode']): ActionResult {
  const next = cloneState(state);
  next.combatCommandMode = mode;
  pushLog(
    next,
    mode === 'planAhead'
      ? 'Combat commands: plan the whole round, then resolve.'
      : 'Combat commands: each companion acts on their own turn.',
  );
  return { state: next, events: [event('combat_mode', mode)] };
}

export function acknowledgeCombat(state: GameState): ActionResult {
  const next = cloneState(state);
  if (!next.combat?.result) {
    return { state: next, events: [] };
  }
  if (next.combat.result.kind === 'defeat') {
    next.screen = 'defeat';
    next.combat = null;
    pushLog(next, 'The party falls in the dark.');
    return { state: next, events: [event('combat_ack')] };
  }
  next.combat = null;
  if (next.chest) {
    next.screen = 'chest';
    return { state: next, events: [event('combat_ack')] };
  }
  if (next.loot) {
    next.screen = 'loot';
    return { state: next, events: [event('combat_ack')] };
  }
  next.screen = next.pendingBossVictory ? 'victory' : next.dungeon ? 'dungeon' : 'town';
  return { state: next, events: [event('combat_ack')] };
}

function resolveEnemyTurn(state: GameState, enemy: EnemyInstance): void {
  let rng = rngOf(state);
  const living = livingParty(state.party);
  if (living.length === 0) return;
  const front = living.filter((c) => FRONT_SLOTS.includes(slotOf(state.party, c.id)));
  const preferFront = chance(rng, 0.75);
  rng = preferFront.rng;
  const pool = preferFront.hit && front.length > 0 ? front : living;
  const picked = pickOne(rng, pool);
  rng = picked.rng;
  const target = picked.value;
  const slot = slotOf(state.party, target.id);
  const die = rollDie(rng, 20);
  rng = die.rng;
  const def = characterDefense(target, slot);
  const result = resolveAttackRoll(die.value, enemy.accuracy, def, true);
  let dmg = 0;
  if (result.damageMultiplier > 0) {
    const raw = nextInt(rng, enemy.damageMin, enemy.damageMax);
    rng = raw.rng;
    dmg = Math.max(1, Math.round(raw.value * result.damageMultiplier));
  }
  writeRng(state, rng);
  const before = target.hp;
  if (dmg > 0) {
    state.party = mapParty(state.party, (c) => {
      if (c.id !== target.id) return c;
      const hp = Math.max(0, c.hp - dmg);
      return { ...c, hp, dead: hp <= 0 };
    });
  }
  const verb =
    result.outcome === 'crit'
      ? 'critically hits'
      : result.outcome === 'glance'
        ? 'grazes'
        : result.outcome === 'hit'
          ? 'hits'
          : 'misses';
  combatLog(state, `${enemy.name} attacks ${target.name}.`);
  combatLog(state, rollPhrase(die.value, enemy.accuracy, def, result.outcome));
  if (dmg > 0) {
    const after = Math.max(0, before - dmg);
    combatLog(state, `${enemy.name} ${verb} ${target.name} for ${dmg}. HP ${before} → ${after}.`);
    noteImpact(state, target.id, 'party', -dmg, hitFloat(result.outcome, dmg));
    setBanner(state, `${enemy.name} ${verb} ${target.name} for ${dmg}.`);
    if (after <= 0) combatLog(state, `${target.name} falls.`);
  } else {
    combatLog(state, `${enemy.name} misses ${target.name}.`);
    noteImpact(state, target.id, 'party', 0, 'MISS');
    setBanner(state, `${enemy.name} misses ${target.name}.`);
  }
}

function requirePlayerTurn(state: GameState): Character | null {
  if (!state.combat || state.combat.phase !== 'resolve') return null;
  const actor = currentActor(state.combat);
  if (!actor || actor.side !== 'party') return null;
  return findMember(state.party, actor.id) ?? null;
}

function nearestLivingEnemy(combat: CombatState, fromId?: string): EnemyInstance | undefined {
  const living = livingEnemies(combat);
  if (living.length === 0) return undefined;
  if (!fromId) return living[0];
  const fromIndex = combat.enemies.findIndex((e) => e.id === fromId);
  if (fromIndex < 0) return living[0];
  return [...living].sort((a, b) => {
    const da = Math.abs(combat.enemies.findIndex((e) => e.id === a.id) - fromIndex);
    const db = Math.abs(combat.enemies.findIndex((e) => e.id === b.id) - fromIndex);
    return da - db;
  })[0];
}

function nearestLivingAlly(state: GameState, fromId: string): Character | undefined {
  const living = livingParty(state.party);
  if (living.length === 0) return undefined;
  const fromSlot = slotOf(state.party, fromId);
  return [...living].sort((a, b) => Math.abs(slotOf(state.party, a.id) - fromSlot) - Math.abs(slotOf(state.party, b.id) - fromSlot))[0];
}

function retargetCommand(state: GameState, actor: Character, command: PartyCommand, announce: boolean): PartyCommand {
  const combat = state.combat;
  if (!combat) return command;
  if (command.kind === 'attack') {
    if (livingEnemies(combat).some((e) => e.id === command.targetId)) return command;
    const fallen = combat.enemies.find((e) => e.id === command.targetId);
    const next = nearestLivingEnemy(combat, command.targetId);
    if (!next) return { kind: 'defend' };
    if (announce) {
      combatLog(
        state,
        `${actor.name}'s mark ${fallen?.name ?? 'the foe'} is down. ${actor.name} turns on ${next.name} instead.`,
      );
    }
    return { kind: 'attack', targetId: next.id };
  }
  if (command.kind === 'cast') {
    const spell = spellDef(command.spellId);
    if (spell.targetType === 'singleEnemy') {
      if (command.targetId && livingEnemies(combat).some((e) => e.id === command.targetId)) return command;
      const fallen = combat.enemies.find((e) => e.id === command.targetId);
      const next = nearestLivingEnemy(combat, command.targetId);
      if (!next) return { kind: 'defend' };
      if (announce) {
        combatLog(
          state,
          `${actor.name}'s mark ${fallen?.name ?? 'the foe'} is down. ${spell.name} shifts to ${next.name}.`,
        );
      }
      return { ...command, targetId: next.id };
    }
    if (spell.targetType === 'singleAlly' && command.targetId) {
      const ally = findMember(state.party, command.targetId);
      if (ally && !ally.dead && ally.hp > 0) return command;
      const next = nearestLivingAlly(state, command.targetId);
      if (!next) return command;
      if (announce) {
        combatLog(state, `${ally?.name ?? 'An ally'} is down. ${actor.name} turns ${spell.name} to ${next.name}.`);
      }
      return { ...command, targetId: next.id };
    }
  }
  if (command.kind === 'item' && command.targetId) {
    const ally = findMember(state.party, command.targetId);
    if (ally && !ally.dead && ally.hp > 0) return command;
    const next = nearestLivingAlly(state, command.targetId);
    if (!next) return command;
    if (announce) combatLog(state, `${ally?.name ?? 'An ally'} is down. ${actor.name} uses the item on ${next.name}.`);
    return { ...command, targetId: next.id };
  }
  return command;
}

function refreshStaleTentative(state: GameState, actor: Character): void {
  const combat = state.combat;
  if (!combat) return;
  const current = combat.commands[actor.id] ?? defaultCommands(state)[actor.id];
  const next = retargetCommand(state, actor, current, true);
  combat.commands = { ...combat.commands, [actor.id]: next };
  combat.banner = `${actor.name}'s turn. Confirm or change the order.`;
}

function executePartyCommand(state: GameState, actor: Character): void {
  const combat = state.combat;
  if (!combat) return;
  const planned = combat.commands[actor.id] ?? defaultCommands(state)[actor.id];
  const command = combat.commandMode === 'planAhead' ? retargetCommand(state, actor, planned, true) : planned;
  combat.commands = { ...combat.commands, [actor.id]: command };
  if (!command || command.kind === 'defend') {
    applyDefend(state, actor);
    return;
  }
  if (command.kind === 'attack') {
    const living = livingEnemies(combat);
    const targetId = living.some((e) => e.id === command.targetId) ? command.targetId : living[0]?.id;
    if (!targetId) {
      applyDefend(state, actor);
      return;
    }
    applyAttack(state, actor, targetId);
    return;
  }
  if (command.kind === 'cast') {
    applyCast(state, actor, command.spellId, command.targetId, command.slotA, command.slotB);
    return;
  }
  applyItem(state, actor, command.instanceId, command.targetId);
}

function applyAttack(state: GameState, actor: Character, targetId: string): void {
  if (!state.combat) return;
  const slot = slotOf(state.party, actor.id);
  const awkwardReach = !canMeleeFromSlot(actor, slot);
  const enemy = state.combat.enemies.find((e) => e.id === targetId && e.hp > 0);
  if (!enemy) {
    applyDefend(state, actor);
    return;
  }
  let rng = rngOf(state);
  const die = rollDie(rng, 20);
  rng = die.rng;
  const acc = characterAccuracy(actor) + (awkwardReach ? -4 : 0);
  const result = resolveAttackRoll(die.value, acc, enemy.defense, true);
  let dmg = 0;
  if (result.damageMultiplier > 0) {
    const weapon = equippedTemplate(actor, 'mainHand');
    const base = weapon ? (weapon.damageMin + weapon.damageMax) / 2 : 3;
    const scaled = scaledWeaponDamage(base, actor.level, statBonus(attackStatValue(actor)));
    const variance = nextInt(rng, 85, 115);
    rng = variance.rng;
    const reachScale = awkwardReach ? 0.5 : 1;
    dmg = Math.max(1, Math.round(scaled * (variance.value / 100) * result.damageMultiplier * reachScale));
  }
  if (awkwardReach) {
    combatLog(state, `${actor.name} strikes awkwardly from the back row.`);
  }
  writeRng(state, rng);
  const before = enemy.hp;
  if (dmg > 0) {
    state.combat.enemies = state.combat.enemies.map((e) =>
      e.id === enemy.id ? { ...e, hp: Math.max(0, e.hp - dmg) } : e,
    );
  }
  const verb =
    result.outcome === 'crit'
      ? 'crits'
      : result.outcome === 'glance'
        ? 'grazes'
        : result.outcome === 'hit'
          ? 'hits'
          : 'misses';
  combatLog(state, `${actor.name} attacks ${enemy.name}.`);
  combatLog(state, rollPhrase(die.value, acc, enemy.defense, result.outcome));
  if (dmg > 0) {
    const after = Math.max(0, before - dmg);
    combatLog(state, `${actor.name} ${verb} ${enemy.name} for ${dmg}. HP ${before} → ${after}.`);
    noteImpact(state, enemy.id, 'enemy', -dmg, hitFloat(result.outcome, dmg));
    setBanner(state, `${actor.name} ${verb} ${enemy.name} for ${dmg}.`);
    if (after <= 0) combatLog(state, `${enemy.name} falls.`);
  } else {
    combatLog(state, `${actor.name} misses ${enemy.name}.`);
    noteImpact(state, enemy.id, 'enemy', 0, 'MISS');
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
  if (!actor.knownSpellIds.includes(spellId) || actor.mp < spell.manaCost) {
    combatLog(state, `${actor.name} cannot cast ${spell.name}.`);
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
  state.party = mapParty(state.party, (c) => (c.id === actor.id ? { ...c, mp: c.mp - spell.manaCost } : c));
  const caster = findMember(state.party, actor.id)!;
  const castStat = spell.castingStat === 'faith' ? caster.attributes.faith : caster.attributes.int;
  const power = Math.round(spell.effects[0].baseValue + castStat * spell.scalingRatio + caster.level * 0.6);

  for (const effect of spell.effects) {
    if (effect.type === 'damage') {
      const enemy = state.combat.enemies.find((e) => e.id === targetId && e.hp > 0);
      if (!enemy) {
        combatLog(state, 'No valid foe.');
        return;
      }
      let dmg = power;
      if (spell.id === 'clr_smite' && enemy.undead) dmg = Math.round(dmg * 1.4);
      const before = enemy.hp;
      state.combat.enemies = state.combat.enemies.map((e) =>
        e.id === enemy.id ? { ...e, hp: Math.max(0, e.hp - dmg) } : e,
      );
      const after = Math.max(0, before - dmg);
      combatLog(state, `${caster.name} casts ${spell.name} on ${enemy.name} for ${dmg}. HP ${before} → ${after}.`);
      noteImpact(state, enemy.id, 'enemy', -dmg, `-${dmg}`);
      setBanner(state, `${caster.name} casts ${spell.name} on ${enemy.name} for ${dmg}.`);
      if (after <= 0) combatLog(state, `${enemy.name} falls.`);
    } else if (effect.type === 'heal') {
      const tid = targetId ?? caster.id;
      const target = findMember(state.party, tid);
      const before = target?.hp ?? 0;
      state.party = mapParty(state.party, (c) => (c.id === tid ? applyHeal(c, power) : c));
      const after = findMember(state.party, tid)?.hp ?? before;
      combatLog(state, `${caster.name} casts ${spell.name} on ${target?.name ?? 'an ally'}, restoring ${after - before} HP. HP ${before} → ${after}.`);
      noteImpact(state, tid, 'party', after - before, `+${after - before}`);
      setBanner(state, `${caster.name} heals ${target?.name ?? 'an ally'} for ${after - before}.`);
    } else if (effect.type === 'curePoison') {
      const tid = targetId ?? caster.id;
      state.party = mapParty(state.party, (c) =>
        c.id === tid ? { ...c, statuses: c.statuses.filter((s) => s.id !== 'poison') } : c,
      );
      combatLog(state, `${caster.name} draws the poison from an ally.`);
      setBanner(state, `${caster.name} draws the poison from an ally.`);
    } else if (effect.type === 'buff' && effect.statusId === 'bless') {
      state.party = mapParty(state.party, (c) =>
        c.dead
          ? c
          : {
              ...c,
              statuses: [...c.statuses.filter((s) => s.id !== 'bless'), { id: 'bless', remaining: effect.duration ?? 3, potency: effect.baseValue }],
            },
      );
      combatLog(state, `${caster.name} blesses the party.`);
      setBanner(state, `${caster.name} blesses the party.`);
    } else if (effect.type === 'buff' && effect.statusId === 'ward') {
      const tid = targetId ?? caster.id;
      state.party = mapParty(state.party, (c) =>
        c.id === tid
          ? {
              ...c,
              statuses: [...c.statuses.filter((s) => s.id !== 'ward'), { id: 'ward', remaining: effect.duration ?? 3, potency: effect.baseValue }],
            }
          : c,
      );
      combatLog(state, `${caster.name} casts ${spell.name} on ${findMember(state.party, tid)?.name ?? 'an ally'}. Defense rises.`);
      setBanner(state, `${caster.name} wards ${findMember(state.party, tid)?.name ?? 'an ally'}.`);
    } else if (effect.type === 'slow' && targetId) {
      state.combat.enemies = state.combat.enemies.map((e) =>
        e.id === targetId
          ? { ...e, statuses: [...e.statuses.filter((s) => s.id !== 'slow'), { id: 'slow', remaining: effect.duration ?? 2, potency: 2 }] }
          : e,
      );
      const slowed = state.combat.enemies.find((e) => e.id === targetId);
      combatLog(state, `${slowed?.name ?? 'The foe'} is slowed.`);
    } else if (effect.type === 'swapSlots' && slotA !== undefined && slotB !== undefined) {
      state.party = swapSlots(state.party, slotA, slotB);
      combatLog(state, `${caster.name} blink-swaps slots ${slotA + 1} and ${slotB + 1}.`);
      setBanner(state, `${caster.name} blink-swaps two companions.`);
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
  const hpBefore = before?.hp ?? 0;
  const mpBefore = before?.mp ?? 0;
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
  const mpAfter = healed?.mp ?? mpBefore;
  combatLog(
    state,
    `${actor.name} uses ${tmpl.name} on ${healed?.name ?? actor.name}.${tmpl.healAmount ? ` HP ${hpBefore} → ${hpAfter}.` : ''}${tmpl.restoreMp ? ` MP ${mpBefore} → ${mpAfter}.` : ''}`,
  );
  setBanner(state, `${actor.name} uses ${tmpl.name} on ${healed?.name ?? actor.name}.`);
  if (tmpl.healAmount && healed) noteImpact(state, healed.id, 'party', hpAfter - hpBefore, `+${hpAfter - hpBefore}`);
}

function applyDefend(state: GameState, actor: Character): void {
  state.party = mapParty(state.party, (c) =>
    c.id === actor.id
      ? { ...c, statuses: [...c.statuses.filter((s) => s.id !== 'defend'), { id: 'defend', remaining: 1, potency: 3 }] }
      : c,
  );
  combatLog(state, `${actor.name} braces behind a guard.`);
  setBanner(state, `${actor.name} braces behind a guard.`);
}

export function combatAttack(state: GameState, targetId: string): ActionResult {
  const next = cloneState(state);
  const events: GameEvent[] = [];
  const actor = requirePlayerTurn(next);
  if (!actor || !next.combat) return { state: next, events: [event('invalid', 'No actor')] };
  applyAttack(next, actor, targetId);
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
  advanceTurn(next);
  return settleCombat(next, events);
}

export function combatItem(state: GameState, instanceId: string, targetId?: string): ActionResult {
  const next = cloneState(state);
  const events: GameEvent[] = [];
  const actor = requirePlayerTurn(next);
  if (!actor || !next.combat) return { state: next, events };
  applyItem(next, actor, instanceId, targetId);
  advanceTurn(next);
  return settleCombat(next, events);
}

export function combatDefend(state: GameState): ActionResult {
  const next = cloneState(state);
  const events: GameEvent[] = [];
  const actor = requirePlayerTurn(next);
  if (!actor) return { state: next, events };
  applyDefend(next, actor);
  advanceTurn(next);
  return settleCombat(next, events);
}

export function combatFlee(state: GameState): ActionResult {
  const next = cloneState(state);
  const events: GameEvent[] = [];
  if (!next.combat) return { state: next, events };
  const waitingForPlan = next.combat.commandMode === 'planAhead' && next.combat.phase === 'command';
  const waitingForTurn =
    next.combat.commandMode === 'onYourTurn' && currentActor(next.combat)?.side === 'party';
  if (!waitingForPlan && !waitingForTurn) {
    combatLog(next, 'Wait for a planning window before fleeing.');
    return { state: next, events };
  }
  if (!next.combat.canFlee) {
    combatLog(next, 'There is no fleeing the Warden.');
    return { state: next, events };
  }
  let rng = rngOf(next);
  const living = livingParty(next.party);
  const avgDex = living.reduce((s, c) => s + c.attributes.dex, 0) / Math.max(1, living.length);
  const chanceToFlee = Math.min(0.85, 0.4 + statBonus(avgDex) * 0.05);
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
  combatLog(next, 'The retreat fails! The round must still be fought.');
  next.combat.banner = 'The retreat fails!';
  return { state: next, events };
}
