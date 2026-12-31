import {
  BOSS_TILE,
  FIXED_ENCOUNTERS,
  SECRET_DOORS,
  TRAPS,
  findStairsDown,
  findStart,
  tileAt,
} from '../data/dungeon';
import { FLOOR_WANDER, AMBUSH_TABLES, encounterChance, scaleEncounter } from '../data/monsters';
import { itemTemplate } from '../data/items';
import { AMBIENT_SIGHT, lightProfile, type LightProfile } from '../data/light';
import { identifyItem, revealNearbyCaches } from './loot';
import { poisonDurationFor } from './affixEffects';
import { spellDef } from '../data/spells';
import { beginCombat, carryHeroHome } from './combat';
import { applyWalkMp, campAmbushChance, campHpRegen, campMpRegen } from './resources';
import {
  canCampHere,
  clearWeakened,
  ensureTorchBearer,
  isFallen,
  restoreTorchHand,
  reviveMember,
  setTorchBearer,
  settleFallen,
  watchedAmbushChance,
  watchRecovery,
} from './fallen';
import { partyWiped } from './derived';
import { chance, pickOne, rollDie } from './rng';
import { cloneState, event, pushLog, rngOf, writeRng } from './stateUtil';
import type {
  ActionResult,
  DungeonRun,
  Facing,
  GameEvent,
  GameState,
  MoveDir,
  RevealedMap,
  TurnDir,
} from './types';
import { FACING_DELTA, MAP_SIZE } from './types';
import { closeOffers, postChat } from './partyChat';
import { SPELLS } from '../data/spells';
import { heroFallen, livingParty } from './derived';
import { partyLeader, partyLeaderName } from './leader';
import { closeCareOffer, closeDrinkOffer, closeReadOffer, maybeFieldOffers, maybeOfferCare, maybeOfferRead, rememberDecline } from './mercOffers';

function returnToTownSafe(state: GameState, now: number): void {
  const leaderId = partyLeader(state.party)?.id;
  const fallenMercs = partyMembers(state.party).filter((member) => member.id !== leaderId && isFallen(member));
  const heroRecord = state.heroes.find((entry) => entry.id === state.activeHeroId);
  if (heroRecord) {
    for (const merc of heroRecord.mercenaries) {
      const live = state.party.find((slot) => slot?.id === merc.character.id);
      if (live && isFallen(live)) {
        merc.needsRecovery = true;
        merc.character = { ...live, dead: true, hp: 0 };
      }
    }
    heroRecord.fieldIds = heroRecord.fieldIds.filter((id) => !heroRecord.mercenaries.find((merc) => merc.character.id === id)?.needsRecovery);
  }
  state.party = clearWeakened(state.party);
  state.screen = 'town';
  state.townBuilding = 'square';
  state.dungeon = null;
  state.combat = null;
  state.camp = null;
  state.tavernGuestId = null;
  state.lastSaveAt = now;
  state.party = mapParty(state.party, (c) => ({ ...c, activeMealBuff: null }));
  if (fallenMercs.length) {
    pushLog(state, `You climb back into Hearthwatch. ${fallenMercs.map((member) => member.name).join(', ')} still need the Stillwater Sanctum.`);
  } else {
    pushLog(state, 'You climb back into Hearthwatch.');
  }
}
import { findMember, mapParty, partyMembers, replaceMember, swapSlots } from './party';
import { itemLabel } from './gear';

function itemLabelSafe(item: { templateId: string; isIdentified: boolean; instanceId: string; quantity: number }): string {
  return itemLabel(item);
}

function emptyReveal(): boolean[][] {
  return Array.from({ length: MAP_SIZE }, () => Array.from({ length: MAP_SIZE }, () => false));
}

export function createDungeonRun(): DungeonRun {
  const revealed: RevealedMap = { 0: emptyReveal(), 1: emptyReveal(), 2: emptyReveal() };
  const start = findStart(0);
  const run: DungeonRun = {
    dungeonId: 'dng_sunken_ossuary',
    floorIndex: 0,
    x: start.x,
    y: start.y,
    facing: 1,
    revealed,
    openedSecrets: [],
    disarmedTraps: [],
    triggeredTraps: [],
    lootedChests: [],
    revealedCaches: [],
    defeatedFixed: [],
    steps: 0,
    lastStepAtMs: 0,
    rapidStepChain: 0,
    lightUntilStep: -1,
    lightKind: null,
    lightWarnShown: false,
    detectUntilStep: -1,
    trapSenseUntilStep: -1,
    magicSenseUntilStep: -1,
    consecutiveRestsOnFloor: 0,
    stepsSinceEncounter: 99,
    mealBuffId: null,
    expeditionFights: 0,
    fightsSinceGear: 0,
    expeditionGearFound: false,
    expeditionPartySize: 1,
    torchBearerId: null,
    expeditionGoldStart: 0,
    expeditionItemIds: [],
    expeditionGoldFound: 0,
    expeditionFinds: [],
    declinedOffers: [],
  };
  revealAround(run);
  return run;
}

export function secretKey(floor: number, x: number, y: number): string {
  return `${floor}:${x}:${y}`;
}

export function isSecretClosed(run: DungeonRun, floor: number, x: number, y: number): boolean {
  const door = SECRET_DOORS.find((d) => d.floor === floor && d.x === x && d.y === y);
  if (!door) return false;
  return !run.openedSecrets.includes(door.id);
}

export function isWalkable(run: DungeonRun, floor: number, x: number, y: number): boolean {
  const tile = tileAt(floor, x, y);
  if (tile === '#') return false;
  if (tile === 'D' && isSecretClosed(run, floor, x, y)) return false;
  return true;
}

function markSeen(run: DungeonRun, x: number, y: number): void {
  if (x < 0 || y < 0 || x >= MAP_SIZE || y >= MAP_SIZE) return;
  const floor = run.floorIndex;
  if (!run.revealed[floor]) run.revealed[floor] = emptyReveal();
  run.revealed[floor][y][x] = true;
}

function blocksSight(run: DungeonRun, floor: number, x: number, y: number): boolean {
  const tile = tileAt(floor, x, y);
  if (tile === '#') return true;
  if (tile === 'D' && isSecretClosed(run, floor, x, y)) return true;
  return false;
}

function revealSeenWalls(run: DungeonRun, x: number, y: number): void {
  for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
    const nx = x + dx;
    const ny = y + dy;
    if (blocksSight(run, run.floorIndex, nx, ny)) markSeen(run, nx, ny);
  }
}

function revealVisibleRoom(run: DungeonRun, startX: number, startY: number, depth: number): void {
  const floor = run.floorIndex;
  if (blocksSight(run, floor, startX, startY)) {
    markSeen(run, startX, startY);
    return;
  }
  const queue: { x: number; y: number }[] = [{ x: startX, y: startY }];
  const seen = new Set<string>([`${startX},${startY}`]);
  while (queue.length) {
    const cell = queue.shift()!;
    const dist = Math.max(Math.abs(cell.x - run.x), Math.abs(cell.y - run.y));
    if (dist > depth) continue;
    markSeen(run, cell.x, cell.y);
    revealSeenWalls(run, cell.x, cell.y);
    for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
      const nx = cell.x + dx;
      const ny = cell.y + dy;
      const key = `${nx},${ny}`;
      if (seen.has(key)) continue;
      if (Math.max(Math.abs(nx - run.x), Math.abs(ny - run.y)) > depth) continue;
      seen.add(key);
      if (blocksSight(run, floor, nx, ny)) {
        markSeen(run, nx, ny);
        continue;
      }
      queue.push({ x: nx, y: ny });
    }
  }
}

export function revealAround(run: DungeonRun): void {
  const floor = run.floorIndex;
  if (!run.revealed[floor]) run.revealed[floor] = emptyReveal();
  const depth = viewDepth(run);
  markSeen(run, run.x, run.y);
  revealSeenWalls(run, run.x, run.y);
  const forward = FACING_DELTA[run.facing];
  const left = FACING_DELTA[((run.facing + 3) % 4) as Facing];
  const right = FACING_DELTA[((run.facing + 1) % 4) as Facing];
  for (const side of [left, right]) {
    const sx = run.x + side.dx;
    const sy = run.y + side.dy;
    markSeen(run, sx, sy);
    if (!blocksSight(run, floor, sx, sy)) revealVisibleRoom(run, sx, sy, depth);
  }
  for (let i = 1; i <= depth; i++) {
    const x = run.x + forward.dx * i;
    const y = run.y + forward.dy * i;
    if (x < 0 || y < 0 || x >= MAP_SIZE || y >= MAP_SIZE) break;
    markSeen(run, x, y);
    if (blocksSight(run, floor, x, y)) break;
    revealSeenWalls(run, x, y);
    for (const side of [left, right]) {
      const sx = x + side.dx;
      const sy = y + side.dy;
      markSeen(run, sx, sy);
      if (!blocksSight(run, floor, sx, sy)) revealVisibleRoom(run, sx, sy, depth);
    }
  }
  if (run.detectUntilStep >= run.steps) {
    for (const door of SECRET_DOORS) {
      if (door.floor !== floor || run.openedSecrets.includes(door.id)) continue;
      const dist = Math.max(Math.abs(door.x - run.x), Math.abs(door.y - run.y));
      if (dist <= Math.max(depth, 3)) markSeen(run, door.x, door.y);
    }
  }
}

function applyWalkRegen(state: GameState, rapid: boolean): void {
  if (rapid) return;
  state.party = mapParty(state.party, (c) => {
    if (c.dead || c.maxMp <= 0) return c;
    const mealBonus = c.activeMealBuff?.mpRegenBonus ?? 0;
    const recovered = applyWalkMp(c, mealBonus);
    return { ...c, mp: recovered.mp, mpRegenCarry: recovered.mpRegenCarry };
  });
}

/** Trap poison lasts this many exploration steps unless camp, rest, or a cure ends it sooner. */
export const TRAP_POISON_STEPS = 12;

function poisonTick(state: GameState): void {
  state.party = mapParty(state.party, (c) => {
    if (c.dead || !c.statuses.some((s) => s.id === 'poison')) return c;
    const hp = Math.max(0, c.hp - 1);
    pushLog(state, `Poison bites ${c.name} for 1.`);
    const statuses = c.statuses
      .map((status) => (status.id === 'poison' ? { ...status, remaining: status.remaining - 1 } : status))
      .filter((status) => status.remaining > 0);
    if (!statuses.some((status) => status.id === 'poison')) pushLog(state, `The poison fades from ${c.name}.`);
    return { ...c, hp, dead: hp <= 0, statuses };
  });
  settleFallen(state);
}

function moveDelta(facing: Facing, dir: MoveDir): { dx: number; dy: number } {
  const forward = FACING_DELTA[facing];
  if (dir === 'forward') return forward;
  if (dir === 'back') return { dx: -forward.dx, dy: -forward.dy };
  if (dir === 'strafeLeft') {
    const left = ((facing + 3) % 4) as Facing;
    return FACING_DELTA[left];
  }
  const right = ((facing + 1) % 4) as Facing;
  return FACING_DELTA[right];
}

export function turnParty(state: GameState, dir: TurnDir): ActionResult {
  const next = cloneState(state);
  if (!next.dungeon || next.screen !== 'dungeon') return { state: next, events: [] };
  next.dungeon.facing = (dir === 'left' ? (next.dungeon.facing + 3) % 4 : (next.dungeon.facing + 1) % 4) as Facing;
  revealAround(next.dungeon);
  return { state: next, events: [event('turn', dir)] };
}

function maybeOpenSecret(run: DungeonRun, x: number, y: number): string | null {
  const door = SECRET_DOORS.find((d) => d.floor === run.floorIndex && d.x === x && d.y === y);
  if (!door) return null;
  if (run.openedSecrets.includes(door.id)) return null;
  const detected = run.detectUntilStep >= run.steps;
  if (!detected) return null;
  run.openedSecrets.push(door.id);
  return door.id;
}

function triggerTrap(state: GameState, events: GameEvent[]): void {
  const run = state.dungeon;
  if (!run) return;
  const trap = TRAPS.find((t) => t.floor === run.floorIndex && t.x === run.x && t.y === run.y);
  if (!trap) return;
  if (run.disarmedTraps.includes(trap.id) || run.triggeredTraps.includes(trap.id)) return;
  run.triggeredTraps.push(trap.id);
  let rng = rngOf(state);
  if (trap.kind === 'spikes') {
    const living = livingParty(state.party);
    const hit = pickOne(rng, living);
    rng = hit.rng;
    const dmgRoll = rollDie(rng, 6);
    rng = dmgRoll.rng;
    const dmg = dmgRoll.value + 2;
    state.party = mapParty(state.party, (c) => {
      if (c.id !== hit.value.id) return c;
      const hp = Math.max(0, c.hp - dmg);
      return { ...c, hp, dead: hp <= 0 };
    });
    pushLog(state, `Spikes hit ${hit.value.name} for ${dmg}.`);
    events.push(event('trap', 'spikes'));
  } else if (trap.kind === 'gas') {
    const dmgRoll = rollDie(rng, 4);
    rng = dmgRoll.rng;
    state.party = mapParty(state.party, (c) => {
      if (c.dead) return c;
      const hp = Math.max(0, c.hp - dmgRoll.value);
      return { ...c, hp, dead: hp <= 0 };
    });
    pushLog(state, `Gas hits the party for ${dmgRoll.value}.`);
    events.push(event('trap', 'gas'));
  } else {
    const living = livingParty(state.party);
    const hit = pickOne(rng, living);
    rng = hit.rng;
    const dmgRoll = rollDie(rng, 4);
    rng = dmgRoll.rng;
    state.party = mapParty(state.party, (c) => {
      if (c.id !== hit.value.id) return c;
      const hp = Math.max(0, c.hp - dmgRoll.value);
      return {
        ...c,
        hp,
        dead: hp <= 0,
        statuses: [...c.statuses.filter((s) => s.id !== 'poison'), { id: 'poison', remaining: poisonDurationFor(c, TRAP_POISON_STEPS), potency: 1 }],
      };
    });
    pushLog(state, trap.kind === 'poisonNeedle' ? `A poison needle hits ${hit.value.name} for ${dmgRoll.value}.` : `A poison dart hits ${hit.value.name} for ${dmgRoll.value}.`);
    events.push(event('trap', trap.kind));
  }
  writeRng(state, rng);
}

function checkFixedOrBoss(state: GameState): ActionResult | null {
  const run = state.dungeon;
  if (!run) return null;
  if (run.floorIndex === BOSS_TILE.floor && run.x === BOSS_TILE.x && run.y === BOSS_TILE.y) {
    if (!run.defeatedFixed.includes('boss_ossuary') && !state.bossDefeated) {
      return beginCombat(state, scaleEncounter(BOSS_TILE.monsters, state.dungeon?.expeditionPartySize ?? livingParty(state.party).length, true), 'boss', 'boss_ossuary');
    }
  }
  const fixed = FIXED_ENCOUNTERS.find((f) => f.floor === run.floorIndex && f.x === run.x && f.y === run.y);
  if (fixed && !run.defeatedFixed.includes(fixed.id)) {
    const size = run.expeditionPartySize || livingParty(state.party).length;
    return beginCombat(state, scaleEncounter(fixed.monsters, size), 'fixed', fixed.id, { baseIds: fixed.monsters, scaled: true });
  }
  return null;
}

function maybeWander(state: GameState): ActionResult | null {
  const run = state.dungeon;
  if (!run) return null;
  if (run.stepsSinceEncounter < 4) return null;
  let rng = rngOf(state);
  const chanceRoll = chance(rng, encounterChance(run.floorIndex, run.expeditionPartySize || livingParty(state.party).length));
  rng = chanceRoll.rng;
  writeRng(state, rng);
  if (!chanceRoll.hit) return null;
  const table = FLOOR_WANDER[run.floorIndex] ?? FLOOR_WANDER[0];
  const pick = pickOne(rngOf(state), table);
  writeRng(state, pick.rng);
  run.stepsSinceEncounter = 0;
  const size = run.expeditionPartySize || livingParty(state.party).length;
  return beginCombat(state, scaleEncounter(pick.value, size), 'wander', `wander_${run.steps}`, { baseIds: pick.value, scaled: true });
}

export function transitionAt(floorIndex: number, tile: string) {
  if (floorIndex === 0 && (tile === 'S' || tile === 'X')) {
    return {
      kind: 'exit' as const,
      description: 'Stairs climb up to Hearthwatch. Daylight waits above.',
      prompt: 'Climb to Hearthwatch?',
    };
  }
  if (tile === '>') {
    return {
      kind: 'descend' as const,
      description: 'A narrow stair spirals down into the dark.',
      prompt: 'Descend?',
    };
  }
  if (tile === '<') {
    return {
      kind: 'ascend' as const,
      description: 'Worn steps climb toward the floor above.',
      prompt: 'Ascend?',
    };
  }
  return null;
}

export function confirmTransition(state: GameState, now: number): ActionResult {
  const next = cloneState(state);
  const run = next.dungeon;
  const pending = next.pendingTransition;
  if (!run || !pending || next.screen !== 'dungeon') return { state: next, events: [] };
  next.pendingTransition = null;
  if (pending.kind === 'exit') {
    if (heroFallen(next.party) || partyWiped(next.party)) {
      carryHeroHome(next);
      next.lastSaveAt = now;
      return { state: next, events: [event('exit_dungeon')] };
    }
    returnToTownSafe(next, now);
    return { state: next, events: [event('exit_dungeon')] };
  }
  if (pending.kind === 'descend') {
    const dest = run.floorIndex + 1;
    changeFloor(next, dest);
    pushLog(next, `Stairs descend to floor ${dest + 1}.`);
    return { state: next, events: [event('stairs', 'down')] };
  }
  const dest = run.floorIndex - 1;
  if (dest < 0) {
    if (heroFallen(next.party) || partyWiped(next.party)) {
      carryHeroHome(next);
      next.lastSaveAt = now;
      return { state: next, events: [event('exit_dungeon')] };
    }
    returnToTownSafe(next, now);
    return { state: next, events: [event('exit_dungeon')] };
  }
  const stairs = findStairsDown(dest);
  run.floorIndex = dest;
  if (stairs) {
    run.x = stairs.x;
    run.y = stairs.y;
  }
  run.facing = 1;
  run.consecutiveRestsOnFloor = 0;
  run.stepsSinceEncounter = 99;
  revealAround(run);
  pushLog(next, `Stairs rise to floor ${dest + 1}.`);
  return { state: next, events: [event('stairs', 'up')] };
}

export function cancelTransition(state: GameState): ActionResult {
  const next = cloneState(state);
  if (!next.pendingTransition) return { state: next, events: [] };
  next.pendingTransition = null;
  pushLog(next, 'The company holds position.');
  return { state: next, events: [event('transition_cancel')] };
}

export function reopenTransition(state: GameState): ActionResult {
  const next = cloneState(state);
  const run = next.dungeon;
  if (!run || next.screen !== 'dungeon') return { state: next, events: [] };
  const pending = transitionAt(run.floorIndex, tileAt(run.floorIndex, run.x, run.y));
  if (!pending) return { state: next, events: [] };
  next.pendingTransition = pending;
  return { state: next, events: [event('transition_prompt', pending.kind)] };
}

function changeFloor(state: GameState, nextFloor: number): void {
  const run = state.dungeon;
  if (!run) return;
  run.floorIndex = nextFloor;
  const start = findStart(nextFloor);
  // When descending, arrive on the '<' tile of the next floor; when ascending, arrive on '>' of previous.
  if (nextFloor > 0) {
    const down = findStart(nextFloor);
    run.x = down.x;
    run.y = down.y;
  } else {
    run.x = start.x;
    run.y = start.y;
  }
  run.facing = 1;
  run.consecutiveRestsOnFloor = 0;
  run.stepsSinceEncounter = 99;
  revealAround(run);
}

export function moveParty(state: GameState, dir: MoveDir, now: number): ActionResult {
  const next = cloneState(state);
  const events: GameEvent[] = [];
  const run = next.dungeon;
  if (!run || next.screen !== 'dungeon') return { state: next, events };
  if (next.pendingTransition) {
    pushLog(next, 'Decide the stair before moving on.');
    return { state: next, events: [] };
  }
  const delta = moveDelta(run.facing, dir);
  const nx = run.x + delta.dx;
  const ny = run.y + delta.dy;
  const opened = maybeOpenSecret(run, nx, ny);
  if (opened) {
    pushLog(next, 'A hidden door grinds open.');
    events.push(event('secret_opened', opened));
  }
  if (!isWalkable(run, run.floorIndex, nx, ny)) {
    pushLog(next, 'Stone blocks the way.');
    return { state: next, events: [event('blocked', 'Stone blocks the way.')] };
  }
  const rapid = now - run.lastStepAtMs < 350;
  run.rapidStepChain = rapid ? run.rapidStepChain + 1 : 0;
  run.lastStepAtMs = now;
  run.x = nx;
  run.y = ny;
  run.steps += 1;
  run.stepsSinceEncounter += 1;
  tickLight(next);
  maybeOfferTorch(next);
  maybeOfferLight(next);
  maybeFieldOffers(next);
  revealAround(run);
  applyWalkRegen(next, rapid || run.rapidStepChain > 0);
  poisonTick(next);
  events.push(event('move', dir, { x: nx, y: ny }));

  const tile = tileAt(run.floorIndex, nx, ny);
  const transition = transitionAt(run.floorIndex, tile);
  if (transition) {
    next.pendingTransition = transition;
    pushLog(next, transition.description);
    return { state: next, events: [...events, event('transition_prompt', transition.kind)] };
  }

  triggerTrap(next, events);
  settleFallen(next);
  if (partyWiped(next.party)) {
    pushLog(next, 'The whole company falls. The expedition is over.');
    carryHeroHome(next);
    return { state: next, events: [...events, event('party_wipe')] };
  }
  if (heroFallen(next.party)) {
    pushLog(next, `${partyLeaderName(next)} falls. The company can camp and raise them before the expedition ends.`);
  }
  const special = checkFixedOrBoss(next);
  if (special) return special;
  const wander = maybeWander(next);
  if (wander) return wander;
  return { state: next, events };
}

export function searchArea(state: GameState): ActionResult {
  const next = cloneState(state);
  const run = next.dungeon;
  if (!run) return { state: next, events: [] };
  const found: string[] = [];
  for (const door of SECRET_DOORS) {
    if (door.floor !== run.floorIndex) continue;
    const dist = Math.abs(door.x - run.x) + Math.abs(door.y - run.y);
    if (dist <= 1 && !run.openedSecrets.includes(door.id)) {
      run.detectUntilStep = Math.max(run.detectUntilStep, run.steps + 8);
      found.push('a seam in the masonry');
    }
  }
  for (const trap of TRAPS) {
    if (trap.floor !== run.floorIndex) continue;
    const dist = Math.abs(trap.x - run.x) + Math.abs(trap.y - run.y);
    if (dist <= 1) found.push(trap.kind === 'spikes' ? 'a pressure plate' : 'tiny dart holes');
  }
  found.push(...revealNearbyCaches(next));
  const rogue = partyMembers(next.party).some((c) => (c.baseClass === 'rogue' || c.mercRole === 'scout') && !c.dead);
  if (found.length === 0) {
    pushLog(next, rogue ? 'The rogue finds nothing new.' : 'You search the stones and find nothing.');
  } else {
    pushLog(next, `Search reveals ${found.join(' and ')}.`);
  }
  return { state: next, events: [event('search', found.join(','))] };
}

export function disarmTrap(state: GameState, characterId?: string): ActionResult {
  const next = cloneState(state);
  const run = next.dungeon;
  if (!run) return { state: next, events: [] };
  const trap = TRAPS.find(
    (t) =>
      t.floor === run.floorIndex &&
      Math.abs(t.x - run.x) + Math.abs(t.y - run.y) <= 1 &&
      !run.disarmedTraps.includes(t.id) &&
      !run.triggeredTraps.includes(t.id),
  );
  if (!trap) {
    pushLog(next, 'No armed trap within reach.');
    return { state: next, events: [] };
  }
  const chosen = characterId ? partyMembers(next.party).find((c) => c.id === characterId && !c.dead) : null;
  const rogue = chosen ?? partyMembers(next.party).find((c) => (c.baseClass === 'rogue' || c.mercRole === 'scout') && !c.dead);
  const meal = partyMembers(next.party).reduce((sum, c) => sum + (c.activeMealBuff?.trapBonus ?? 0), 0);
  let rng = rngOf(next);
  const sensed = run.trapSenseUntilStep >= run.steps ? 0.2 : 0;
  const heroLuck = Math.max(0, Math.floor(((partyLeader(next.party)?.attributes.luk ?? 10) - 10) / 2));
  const skilled = !!rogue && (rogue.baseClass === 'rogue' || rogue.mercRole === 'scout');
  const luck = rogue ? Math.max(0, Math.floor((rogue.attributes.luk - 10) / 2)) : heroLuck;
  const skill = (skilled ? 0.75 : 0.35) + meal * 0.1 + sensed + luck * 0.03;
  const rolled = chance(rng, skill);
  rng = rolled.rng;
  writeRng(next, rng);
  if (rolled.hit) {
    run.disarmedTraps.push(trap.id);
    pushLog(next, `The ${trap.kind === 'spikes' ? 'spike trap' : trap.kind === 'gas' ? 'gas vent' : trap.kind === 'poisonNeedle' ? 'needle trap' : 'dart trap'} is disarmed.`);
  } else {
    pushLog(next, 'The disarm fails. The trap is still live.');
  }
  return { state: next, events: [event('disarm', trap.id)] };
}

export { openChest } from './loot';

export function castExplore(
  state: GameState,
  casterId: string,
  spellId: string,
  targetId?: string,
  slotA?: number,
  slotB?: number,
): ActionResult {
  const next = cloneState(state);
  const caster = findMember(next.party, casterId);
  const run = next.dungeon;
  // Utility casting is independent of movement: it never changes position, facing, or step timing.
  const fieldScreen = next.screen === 'dungeon' || next.screen === 'loot' || next.screen === 'chest' || next.screen === 'camp';
  if (!caster || isFallen(caster) || !run || !fieldScreen) return { state: next, events: [] };
  const spell = spellDef(spellId);
  if (!spell.allowInExploration) {
    pushLog(next, `${spell.name} is for battle.`);
    return { state: next, events: [] };
  }
  if (spell.effects.some((effect) => effect.type === 'swapSlots') && (slotA === undefined || slotB === undefined || slotA === slotB || slotA < 0 || slotB < 0 || slotA > 5 || slotB > 5)) {
    pushLog(next, `${spell.name} needs two different slots.`);
    return { state: next, events: [] };
  }
  if (!caster.knownSpellIds.includes(spellId)) {
    pushLog(next, `${caster.name} does not know ${spell.name}.`);
    return { state: next, events: [] };
  }
  const readyAt = caster.utilityReadyAtStep[spellId] ?? 0;
  if (run.steps < readyAt) {
    pushLog(next, `${spell.name} is still settling (${readyAt - run.steps} steps).`);
    return { state: next, events: [] };
  }
  if (caster.mp < spell.manaCost) {
    pushLog(next, `${caster.name} lacks the mana for ${spell.name}.`);
    return { state: next, events: [] };
  }
  caster.mp -= spell.manaCost;
  caster.utilityReadyAtStep = { ...caster.utilityReadyAtStep, [spellId]: run.steps + spell.cooldownSteps };
  for (const effect of spell.effects) {
    if (effect.type === 'light') {
      applyLight(run, spellId);
      if (run.lightKind !== 'torch' && run.torchBearerId) restoreTorchHand(next, run.torchBearerId);
      revealAround(run);
      maybeOfferLight(next);
    }
    if (effect.type === 'detectSecret') {
      run.detectUntilStep = Math.max(run.detectUntilStep, run.steps + (effect.duration ?? 20));
      revealNearbyCaches(next);
      revealAround(run);
    }
    if (effect.type === 'detectTrap') {
      run.trapSenseUntilStep = Math.max(run.trapSenseUntilStep, run.steps + (effect.duration ?? 20));
      pushLog(next, 'Armed traps nearby stand out on the stones.');
    }
    if (effect.type === 'detectMagic') {
      run.magicSenseUntilStep = Math.max(run.magicSenseUntilStep, run.steps + (effect.duration ?? 20));
      run.detectUntilStep = Math.max(run.detectUntilStep, run.steps + (effect.duration ?? 20));
      revealNearbyCaches(next);
      revealAround(run);
      const touched = partyMembers(next.party).flatMap((member) =>
        member.inventory.filter((item) => !item.isIdentified).map((item) => itemLabelSafe(item)),
      );
      pushLog(next, touched.length ? `Magic clings to ${touched.slice(0, 4).join(', ')}.` : 'No hidden magic answers nearby.');
    }
    if (effect.type === 'identify') {
      pushLog(next, 'Choose an unknown item to identify.');
    }
    if (effect.type === 'revive') {
      const tid = targetId ?? caster.id;
      const target = findMember(next.party, tid);
      if (!target || !isFallen(target)) {
        pushLog(next, 'Kindle the Fallen needs a fallen companion.');
        caster.mp += spell.manaCost;
        next.party = mapParty(next.party, (c) => (c.id === caster.id ? caster : c));
        return { state: next, events: [] };
      }
      next.party = mapParty(next.party, (c) => (c.id === tid ? reviveMember(c) : c.id === caster.id ? caster : c));
      pushLog(next, `${caster.name} kindles ${target.name}. They rise at low health, weakened until they rest. No experience is lost.`);
      return { state: next, events: [event('revive', target.name)] };
    }
    if (effect.type === 'heal') {
      const castStat = spell.castingStat === 'faith' ? caster.attributes.faith : caster.attributes.int;
      const power = Math.round(effect.baseValue + castStat * spell.scalingRatio + caster.level * 0.6);
      if (spell.targetType === 'party') {
        next.party = mapParty(next.party, (c) => (c.dead ? c : { ...c, hp: Math.min(c.maxHp, c.hp + power) }));
      } else {
        const tid = targetId ?? caster.id;
        next.party = mapParty(next.party, (c) =>
          c.id === tid && !c.dead ? { ...c, hp: Math.min(c.maxHp, c.hp + power) } : c,
        );
      }
    }
    if (effect.type === 'curePoison') {
      const tid = targetId ?? caster.id;
      next.party = mapParty(next.party, (c) =>
        c.id === tid ? { ...c, statuses: c.statuses.filter((s) => s.id !== 'poison') } : c,
      );
    }
    if (effect.type === 'regen') {
      const tid = targetId ?? caster.id;
      next.party = mapParty(next.party, (c) =>
        c.id === tid && !c.dead
          ? {
              ...c,
              statuses: [...c.statuses.filter((s) => s.id !== 'regen'), { id: 'regen', remaining: effect.duration ?? 3, potency: effect.baseValue }],
            }
          : c,
      );
    }
    if (effect.type === 'resist') {
      next.party = mapParty(next.party, (c) =>
        c.dead
          ? c
          : {
              ...c,
              statuses: [...c.statuses.filter((s) => s.id !== 'resist'), { id: 'resist', remaining: effect.duration ?? 8, potency: effect.baseValue }],
            },
      );
    }
    if (effect.type === 'swapSlots' && slotA !== undefined && slotB !== undefined) {
      next.party = swapSlots(next.party, slotA, slotB);
    }
  }
  // Keep the spent mana and cooldown, but leave any heal or cure that landed on the caster.
  next.party = mapParty(next.party, (c) =>
    c.id === caster.id ? { ...c, mp: caster.mp, utilityReadyAtStep: caster.utilityReadyAtStep } : c,
  );
  if (spell.effectKinds.includes('light') && next.dungeon) {
    const profile = activeLight(next.dungeon);
    pushLog(
      next,
      `${caster.name} casts ${spell.name}. ${profile.label} holds for about ${lightStepCount(lightStepsLeft(next.dungeon))}, out to ${profile.viewDepth} tiles.`,
    );
  } else {
    pushLog(next, `${caster.name} casts ${spell.name}.`);
  }
  maybeFieldOffers(next);
  return { state: next, events: [event('cast_explore', spell.name)] };
}

export function useExploreItem(state: GameState, characterId: string, instanceId: string, targetId?: string): ActionResult {
  const next = cloneState(state);
  const user = findMember(next.party, characterId);
  // Item use out of combat never blocks or interrupts a step.
  if (!user || (next.screen !== 'dungeon' && next.screen !== 'town')) return { state: next, events: [] };
  if (isFallen(user)) {
    pushLog(next, `${user.name} is fallen and cannot use an item.`);
    return { state: next, events: [] };
  }
  const item = user.inventory.find((i) => i.instanceId === instanceId);
  if (!item) return { state: next, events: [] };
  const tmpl = itemTemplate(item.templateId);
  if (!tmpl.usableInExploration) {
    pushLog(next, `${tmpl.name} cannot be used here.`);
    return { state: next, events: [] };
  }
  if (tmpl.revive) {
    if (next.screen !== 'dungeon' || !next.dungeon) {
      pushLog(next, `${tmpl.name} is for the dungeon, outside combat.`);
      return { state: next, events: [] };
    }
    const fallen = findMember(next.party, targetId ?? '');
    if (!fallen || !isFallen(fallen)) {
      pushLog(next, 'Choose a fallen companion for the Stillwater Draught.');
      return { state: next, events: [] };
    }
    user.inventory = user.inventory
      .map((i) => (i.instanceId === instanceId ? { ...i, quantity: i.quantity - 1 } : i))
      .filter((i) => i.quantity > 0);
    next.party = mapParty(next.party, (c) => (c.id === user.id ? user : c.id === fallen.id ? reviveMember(c) : c));
    pushLog(next, `${user.name} gives ${fallen.name} a Stillwater Draught. They rise at low health, weakened until they rest. No experience is lost.`);
    return { state: next, events: [event('revive', fallen.name)] };
  }
  if (tmpl.lightKind) {
    if (!next.dungeon || next.screen !== 'dungeon') {
      pushLog(next, `${tmpl.name} is for the dungeon.`);
      return { state: next, events: [] };
    }
    const current = activeLight(next.dungeon);
    const incoming = lightProfile(tmpl.lightKind);
    if (current.id !== 'ambient' && incoming.viewDepth < current.viewDepth && lightStepsLeft(next.dungeon) > incoming.durationSteps) {
      pushLog(next, `A stronger ${current.label.toLowerCase()} already holds the corridor.`);
      return { state: next, events: [] };
    }
  }
  user.inventory = user.inventory
    .map((i) => (i.instanceId === instanceId ? { ...i, quantity: i.quantity - 1 } : i))
    .filter((i) => i.quantity > 0);
  const tid = targetId ?? characterId;
  next.party = mapParty(next.party, (c) => {
    const base = c.id === user.id ? user : c;
    if (base.id !== tid) return base;
    if (isFallen(base) && (tmpl.healAmount || tmpl.restoreMp || tmpl.curePoison)) return base;
    let hp = base.hp;
    let mp = base.mp;
    let statuses = base.statuses;
    if (tmpl.healAmount) hp = Math.min(base.maxHp, hp + tmpl.healAmount);
    if (tmpl.restoreMp) mp = Math.min(base.maxMp, mp + tmpl.restoreMp);
    if (tmpl.curePoison) statuses = statuses.filter((s) => s.id !== 'poison');
    return { ...base, hp, mp, statuses };
  });
  if (tmpl.lightKind && next.dungeon) {
    applyLight(next.dungeon, tmpl.lightKind);
    if (tmpl.lightKind === 'torch') {
      const problem = setTorchBearer(next, user.id);
      if (problem) ensureTorchBearer(next);
    }
    revealAround(next.dungeon);
    maybeOfferLight(next);
    const profile = activeLight(next.dungeon);
    pushLog(
      next,
      `${user.name} lights a ${tmpl.name}. The corridor opens to about ${profile.viewDepth} tiles for ${lightStepCount(lightStepsLeft(next.dungeon))}.`,
    );
    return { state: next, events: [event('use_item', tmpl.name)] };
  }
  pushLog(next, `${user.name} uses ${tmpl.name}.`);
  return { state: next, events: [event('use_item', tmpl.name)] };
}

function consumeCampKit(state: GameState): boolean {
  for (const c of partyMembers(state.party)) {
    const kit = c.inventory.find((i) => i.templateId === 'camp_kit' && i.quantity > 0);
    if (kit) {
      c.inventory = c.inventory
        .map((i) => (i.instanceId === kit.instanceId ? { ...i, quantity: i.quantity - 1 } : i))
        .filter((i) => i.quantity > 0);
      return true;
    }
  }
  return false;
}

export function startCamp(state: GameState, watchId?: string | null): ActionResult {
  const next = cloneState(state);
  if (!next.dungeon || next.screen !== 'dungeon') return { state: next, events: [] };
  const blocked = canCampHere(next);
  if (blocked) {
    pushLog(next, blocked);
    return { state: next, events: [event('camp_blocked', blocked)] };
  }
  const living = livingParty(next.party);
  let watch: string | null = watchId ?? null;
  if (watch) {
    const watcher = living.find((member) => member.id === watch);
    if (!watcher) {
      pushLog(next, 'Only a living companion can stand watch.');
      return { state: next, events: [] };
    }
    if (living.length === 1) watch = null;
  }
  if (!consumeCampKit(next)) {
    pushLog(next, 'The party has no camp kit.');
    return { state: next, events: [event('no_kit')] };
  }
  next.screen = 'camp';
  next.camp = { ticksTotal: 8, ticksDone: 0, ambushRolled: false, interrupted: false, watchId: watch };
  next.party = mapParty(next.party, (c) => {
    const restore = c.activeMealBuff?.campManaRestore ?? 0;
    if (c.dead || restore <= 0 || c.maxMp <= 0) return c;
    const mp = Math.min(c.maxMp, c.mp + restore);
    if (mp > c.mp) pushLog(next, `${c.activeMealBuff?.name ?? 'The meal'} returns ${mp - c.mp} mana to ${c.name} as camp begins.`);
    return { ...c, mp };
  });
  const watcher = watch ? living.find((member) => member.id === watch) : null;
  pushLog(
    next,
    watcher
      ? `The party makes camp in the room. ${watcher.name} stands watch, recovers less, and the ambush chance drops.`
      : 'The party makes camp in the room. No watch is posted, so everyone recovers fully. A lone hero can still rest.',
  );
  return { state: next, events: [event('camp_start')] };
}

export function campTick(state: GameState): ActionResult {
  const next = cloneState(state);
  const events: GameEvent[] = [];
  if (!next.camp || !next.dungeon || next.screen !== 'camp') return { state: next, events };
  if (!next.camp.ambushRolled) {
    next.camp.ambushRolled = true;
    const risk = watchedAmbushChance(
      campAmbushChance(next.dungeon.floorIndex, next.dungeon.consecutiveRestsOnFloor),
      next.camp.watchId,
    );
    let rng = rngOf(next);
    const rolled = chance(rng, risk);
    rng = rolled.rng;
    writeRng(next, rng);
    next.dungeon.consecutiveRestsOnFloor += 1;
    if (rolled.hit) {
      next.camp.interrupted = true;
      const table = AMBUSH_TABLES[next.dungeon.floorIndex] ?? AMBUSH_TABLES[0];
      const tablePick = pickOne(rngOf(next), table);
      writeRng(next, tablePick.rng);
      pushLog(next, `Ambush! (${Math.round(risk * 100)}% risk)`);
      const size = next.dungeon.expeditionPartySize || livingParty(next.party).length;
      return beginCombat(next, scaleEncounter(tablePick.value, size), 'ambush', `ambush_${next.dungeon.steps}`, {
        baseIds: tablePick.value,
        scaled: true,
      });
    }
  }
  next.party = mapParty(next.party, (c) => {
    if (c.dead) return c;
    const watching = next.camp?.watchId === c.id;
    return {
      ...c,
      hp: Math.min(c.maxHp, c.hp + watchRecovery(campHpRegen(c.level), watching)),
      mp: Math.min(c.maxMp, c.mp + (c.maxMp > 0 ? watchRecovery(campMpRegen(c.maxMp), watching) : 0)),
    };
  });
  next.camp.ticksDone += 1;
  if (next.camp.ticksDone >= next.camp.ticksTotal) {
    next.party = clearWeakened(next.party);
    next.party = mapParty(next.party, (c) => ({ ...c, statuses: c.statuses.filter((status) => status.id !== 'poison') }));
    next.screen = 'dungeon';
    next.camp = null;
    pushLog(next, 'Camp breaks. The party is rested, if not entirely safe. Weakened companions recover their full strength, and poison fades.');
    events.push(event('camp_end'));
  }
  return { state: next, events };
}

export function breakCamp(state: GameState): ActionResult {
  const next = cloneState(state);
  if (!next.camp) return { state: next, events: [] };
  next.screen = 'dungeon';
  next.camp = null;
  pushLog(next, 'The party breaks camp early.');
  return { state: next, events: [event('camp_break')] };
}

export function activeLight(run: DungeonRun): LightProfile {
  if (run.lightUntilStep >= run.steps && run.lightKind) return lightProfile(run.lightKind);
  return AMBIENT_SIGHT;
}

export function lightStepsLeft(run: DungeonRun): number {
  if (!run.lightKind || run.lightUntilStep < run.steps) return 0;
  return run.lightUntilStep - run.steps;
}

export function lightStepCount(left: number): string {
  if (left === 1) return '1 step';
  return `${left} steps`;
}

export function lightStepsPhrase(left: number): string {
  if (left <= 0) return 'last step';
  return `${lightStepCount(left)} of light left`;
}

export function applyLight(run: DungeonRun, kind: string): void {
  const profile = lightProfile(kind);
  const current = activeLight(run);
  const remaining = lightStepsLeft(run);
  const incomingLastsLonger = profile.durationSteps >= remaining;
  if (current.id === 'ambient' || profile.viewDepth > current.viewDepth || profile.id === run.lightKind || incomingLastsLonger) {
    run.lightKind = profile.id;
    run.lightUntilStep = run.steps + profile.durationSteps;
    run.lightWarnShown = false;
  }
}

export function tickLight(state: GameState): void {
  const run = state.dungeon;
  if (!run || !run.lightKind) return;
  if (run.lightUntilStep >= run.steps) {
    const profile = lightProfile(run.lightKind);
    const left = run.lightUntilStep - run.steps;
    if (left <= profile.warningSteps && !run.lightWarnShown) {
      run.lightWarnShown = true;
      pushLog(state, `${profile.label} is fading. About ${lightStepCount(left)} of light ${left === 1 ? 'remains' : 'remain'}.`);
      if (run.lightKind === 'torch') maybeOfferTorch(state);
    }
    return;
  }
  const label = lightProfile(run.lightKind).label;
  const bearer = run.torchBearerId;
  run.lightKind = null;
  run.lightWarnShown = false;
  pushLog(state, `${label} goes out. The dark closes in to about ${AMBIENT_SIGHT.viewDepth} tiles.`);
  restoreTorchHand(state, bearer);
  closeTorchOffer(state);
  maybeOfferLight(state);
  maybeFieldOffers(state);
}

export function viewDepth(run: DungeonRun): number {
  return activeLight(run).viewDepth;
}

function lightSpellFor(member: { knownSpellIds: string[]; lockedSpellIds?: string[] }): string | null {
  return (
    member.knownSpellIds.find((id) => {
      if ((member.lockedSpellIds ?? []).includes(id)) return false;
      return SPELLS[id]?.effects.some((effect) => effect.type === 'light');
    }) ?? null
  );
}

function spareTorch(state: GameState): { holderId: string; holderName: string; instanceId: string } | null {
  for (const member of partyMembers(state.party)) {
    if (isFallen(member)) continue;
    const item = member.inventory.find((entry) => entry.templateId === 'con_torch' && entry.quantity > 0);
    if (item) return { holderId: member.id, holderName: member.name, instanceId: item.instanceId };
  }
  return null;
}

function closeTorchOffer(state: GameState): void {
  if (state.torchOffer?.open) state.torchOffer = { ...state.torchOffer, open: false };
  closeOffers(state, 'torch');
}

export function maybeOfferTorch(state: GameState): void {
  const run = state.dungeon;
  if (!run || state.screen !== 'dungeon') return;
  const torchLow = run.lightKind === 'torch' && lightStepsLeft(run) > 0 && lightStepsLeft(run) <= lightProfile('torch').warningSteps;
  if (!torchLow) {
    closeTorchOffer(state);
    return;
  }
  const spare = spareTorch(state);
  if (!spare) {
    closeTorchOffer(state);
    return;
  }
  if (state.torchOffer?.open && state.torchOffer.holderId === spare.holderId && state.torchOffer.instanceId === spare.instanceId) return;
  closeTorchOffer(state);
  state.torchOffer = { holderId: spare.holderId, instanceId: spare.instanceId, open: true };
  const text = `${spare.holderName}: The torch is fading. Shall I light the next one?`;
  postChat(state, text, { fromId: spare.holderId, kind: 'offer', offer: 'torch', offerOpen: true });
  pushLog(state, text);
}

export function answerTorchOffer(state: GameState, accept: boolean): ActionResult {
  const next = cloneState(state);
  const offer = next.torchOffer;
  if (!offer?.open) return { state: next, events: [] };
  next.torchOffer = { ...offer, open: false };
  closeOffers(next, 'torch');
  if (!accept) {
    postChat(next, 'The company keeps the fading torch for now.', { kind: 'system' });
    return { state: next, events: [] };
  }
  const holder = findMember(next.party, offer.holderId);
  const torch = holder?.inventory.find((item) => item.instanceId === offer.instanceId && item.templateId === 'con_torch');
  if (!holder || isFallen(holder) || !torch) {
    const spare = spareTorch(next);
    if (!spare) {
      pushLog(next, 'No spare torch is left to light.');
      return { state: next, events: [] };
    }
    return useExploreItem(next, spare.holderId, spare.instanceId, spare.holderId);
  }
  return useExploreItem(next, holder.id, torch.instanceId, holder.id);
}

const LIGHT_OFFER_TORCH_STEPS = 10;

function clearLightOffer(state: GameState, resolved?: string): void {
  if (state.lightOffer?.open) state.lightOffer = { ...state.lightOffer, open: false };
  closeOffers(state, 'light', resolved);
}

function lightCastBlock(state: GameState, casterId: string, spellId: string): string | null {
  const caster = findMember(state.party, casterId);
  const run = state.dungeon;
  if (!caster || isFallen(caster)) return 'That companion cannot cast.';
  const spell = SPELLS[spellId];
  if (!spell) return 'That spell is not ready.';
  if (caster.mp < spell.manaCost) return 'Not enough mana';
  const readyAt = caster.utilityReadyAtStep[spellId] ?? 0;
  if (run && run.steps < readyAt) return `${spell.name} is still settling.`;
  if (run?.lightKind && run.lightUntilStep >= run.steps) {
    const torchLow = run.lightKind === 'torch' && lightStepsLeft(run) <= LIGHT_OFFER_TORCH_STEPS;
    if (!torchLow) return 'Already lit';
  }
  return null;
}

export function maybeOfferLight(state: GameState): void {
  const run = state.dungeon;
  if (!run || (state.screen !== 'dungeon' && state.screen !== 'chest' && state.screen !== 'loot')) return;
  if (state.lightOffer?.open) {
    const offered = findMember(state.party, state.lightOffer.mercId);
    if (!offered || isFallen(offered)) {
      state.lightOffer = { ...state.lightOffer, open: false };
      closeOffers(state, 'light');
    }
  }
  const dark = !run.lightKind || run.lightUntilStep < run.steps;
  const torchLow = run.lightKind === 'torch' && lightStepsLeft(run) <= LIGHT_OFFER_TORCH_STEPS;
  if (!dark && !torchLow) {
    clearLightOffer(state);
    return;
  }
  if (state.torchOffer?.open) return;
  const caster = partyMembers(state.party).find((member) => {
    if (isFallen(member) || member.controller !== 'ai') return false;
    const spellId = lightSpellFor(member);
    return !!spellId && member.mp >= (SPELLS[spellId]?.manaCost ?? 99);
  });
  if (!caster) {
    if (state.lightOffer?.open) {
      state.lightOffer = { ...state.lightOffer, open: false };
      closeOffers(state, 'light');
    }
    return;
  }
  const spellId = lightSpellFor(caster);
  if (!spellId) return;
  const spell = SPELLS[spellId];
  if (caster.autoCastLight) {
    const cast = castExplore(state, caster.id, spellId);
    state.dungeon = cast.state.dungeon;
    state.party = cast.state.party;
    state.log = cast.state.log;
    state.rngSeed = cast.state.rngSeed;
    state.rngCursor = cast.state.rngCursor;
    clearLightOffer(state, 'Light cast');
    state.lightOffer = null;
    postChat(state, `${caster.name} casts ${spell.name} without being asked.`, { fromId: caster.id, kind: 'note' });
    pushLog(state, `${caster.name} casts ${spell.name} without being asked.`);
    return;
  }
  const openChat = (state.partyChat ?? []).some((message) => message.offer === 'light' && message.offerOpen);
  if (state.lightOffer?.open && state.lightOffer.mercId === caster.id && openChat) return;
  clearLightOffer(state);
  const offerId = `light_${caster.id}_${state.partyChat?.length ?? 0}_${state.rngCursor}_${run.steps}_${Date.now()}`;
  state.lightOffer = { id: offerId, mercId: caster.id, spellId, manaCost: spell.manaCost, open: true };
  const text = `Shall I cast ${spell.name}? (${spell.manaCost} MP)`;
  postChat(state, text, { fromId: caster.id, kind: 'offer', offer: 'light', offerOpen: true, offerId });
  pushLog(state, text);
}

export function answerLightOffer(state: GameState, accept: boolean, offerId?: string): ActionResult {
  const next = cloneState(state);
  const offer = next.lightOffer;
  const openMessages = (next.partyChat ?? []).filter((message) => message.offer === 'light' && message.offerOpen);
  const clicked = offerId ? openMessages.find((message) => message.offerId === offerId || message.id === offerId) : openMessages[0];
  if (!clicked && !offer?.open) {
    clearLightOffer(next, accept ? 'Light cast' : 'Declined');
    return { state: next, events: [] };
  }
  if (!accept) {
    if (offer?.open) next.lightOffer = { ...offer, open: false };
    closeOffers(next, 'light', 'Declined');
    return { state: next, events: [event('light_declined')] };
  }
  const casterId = offer?.mercId ?? clicked?.fromId;
  const spellId = offer?.spellId ?? 'mag_light';
  if (!casterId) {
    closeOffers(next, 'light', 'That companion cannot cast.');
    return { state: next, events: [] };
  }
  const blocked = lightCastBlock(next, casterId, spellId);
  if (blocked) {
    if (offer?.open) next.lightOffer = { ...offer, open: false };
    closeOffers(next, 'light', blocked);
    pushLog(next, blocked);
    return { state: next, events: [event('light_blocked', blocked)] };
  }
  if (offer?.open) next.lightOffer = { ...offer, open: false };
  closeOffers(next, 'light', 'Light cast');
  const cast = castExplore(next, casterId, spellId);
  const caster = findMember(cast.state.party, casterId);
  if (caster && !cast.state.log.some((line) => line.text.startsWith(`${caster.name} casts Light`))) {
    pushLog(cast.state, `${caster.name} casts Light`);
  }
  maybeOfferLight(cast.state);
  return cast;
}

export function answerCareOffer(state: GameState, accept: boolean, offerId?: string): ActionResult {
  const next = cloneState(state);
  const offer = next.careOffer;
  if (!offer?.open || (offerId && offer.id !== offerId)) return { state: next, events: [] };
  if (!accept) {
    rememberDecline(next, offer.kind);
    closeCareOffer(next, 'Declined');
    maybeOfferCare(next);
    maybeOfferRead(next);
    return { state: next, events: [event('care_declined')] };
  }
  closeCareOffer(next, offer.kind === 'cure' ? 'Poison cured' : 'Healed');
  const cast = castExplore(next, offer.mercId, offer.spellId, offer.targetId);
  maybeOfferCare(cast.state);
  maybeOfferRead(cast.state);
  return cast;
}

export function answerReadOffer(state: GameState, accept: boolean, offerId?: string): ActionResult {
  const next = cloneState(state);
  const offer = next.readOffer;
  if (!offer?.open || (offerId && offer.id !== offerId)) return { state: next, events: [] };
  if (!accept) {
    rememberDecline(next, 'read');
    closeReadOffer(next, 'Declined');
    return { state: next, events: [event('read_declined')] };
  }
  closeReadOffer(next, 'Identified');
  const named = identifyItem(next, offer.ownerId, offer.instanceId, 'spell', offer.casterId);
  maybeOfferRead(named.state);
  return named;
}

export function answerDrinkOffer(state: GameState, accept: boolean, offerId?: string): ActionResult {
  const next = cloneState(state);
  const offer = next.drinkOffer;
  if (!offer?.open || (offerId && offer.id !== offerId)) return { state: next, events: [] };
  if (!accept) {
    rememberDecline(next, 'drink');
    closeDrinkOffer(next, 'Declined');
    return { state: next, events: [event('drink_declined')] };
  }
  const merc = findMember(next.party, offer.mercId);
  const potion = merc?.inventory.find((item) => item.instanceId === offer.instanceId);
  if (!merc || merc.controller !== 'ai' || !potion || isFallen(merc)) {
    closeDrinkOffer(next, 'No potion in that pack');
    return { state: next, events: [] };
  }
  const tmpl = itemTemplate(potion.templateId);
  merc.inventory = merc.inventory
    .map((item) => (item.instanceId === potion.instanceId ? { ...item, quantity: item.quantity - 1 } : item))
    .filter((item) => item.quantity > 0);
  if (tmpl.healAmount) merc.hp = Math.min(merc.maxHp, merc.hp + tmpl.healAmount);
  if (tmpl.curePoison) merc.statuses = merc.statuses.filter((status) => status.id !== 'poison');
  next.party = replaceMember(next.party, merc);
  closeDrinkOffer(next, 'Drank');
  pushLog(next, `${merc.name} drinks ${tmpl.name}.`);
  maybeFieldOffers(next);
  return { state: next, events: [event('drink', tmpl.name)] };
}

export function orderMercSpell(state: GameState, casterId: string, spellId: string): ActionResult {
  const caster = findMember(state.party, casterId);
  if (!caster || isFallen(caster) || caster.controller !== 'ai') {
    const next = cloneState(state);
    pushLog(next, 'Only a mercenary can be ordered to cast.');
    return { state: next, events: [] };
  }
  return castExplore(state, casterId, spellId);
}
