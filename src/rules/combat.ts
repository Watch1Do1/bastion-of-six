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
  };
  next.screen = 'combat';
  next.camp = null;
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
  }
}

function combatLog(state: GameState, text: string): void {
  if (state.combat) state.combat.log = [...state.combat.log.slice(-80), text];
  pushLog(state, text);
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

export function combatAdvanceEnemy(state: GameState): ActionResult {
  const next = cloneState(state);
  const events: GameEvent[] = [];
  if (!next.combat || next.combat.result || next.screen !== 'combat') return { state: next, events };
  const settled = settleCombat(next, events);
  if (!settled.state.combat || settled.state.combat.result) return settled;
  const actor = currentActor(settled.state.combat);
  if (!actor || actor.side !== 'enemy') return settled;
  const enemy = settled.state.combat.enemies.find((e) => e.id === actor.id);
  if (!enemy || enemy.hp <= 0) {
    advanceTurn(settled.state);
    return settleCombat(settled.state, events);
  }
  resolveEnemyTurn(settled.state, enemy);
  advanceTurn(settled.state);
  return settleCombat(settled.state, events);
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
    noteImpact(state, target.id, 'party', -dmg, `-${dmg}`);
    if (after <= 0) combatLog(state, `${target.name} falls.`);
  } else {
    combatLog(state, `${enemy.name} misses ${target.name}.`);
    noteImpact(state, target.id, 'party', 0, 'miss');
  }
}

function requirePlayerTurn(state: GameState): Character | null {
  if (!state.combat) return null;
  const actor = currentActor(state.combat);
  if (!actor || actor.side !== 'party') return null;
  return findMember(state.party, actor.id) ?? null;
}

export function combatAttack(state: GameState, targetId: string): ActionResult {
  const next = cloneState(state);
  const events: GameEvent[] = [];
  const actor = requirePlayerTurn(next);
  if (!actor || !next.combat) return { state: next, events: [event('invalid', 'No actor')] };
  const slot = slotOf(next.party, actor.id);
  const awkwardReach = !canMeleeFromSlot(actor, slot);
  const enemy = next.combat.enemies.find((e) => e.id === targetId && e.hp > 0);
  if (!enemy) return { state: next, events: [event('invalid', 'No target')] };
  let rng = rngOf(next);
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
    combatLog(next, `${actor.name} strikes awkwardly from the back row.`);
  }
  writeRng(next, rng);
  const before = enemy.hp;
  if (dmg > 0) {
    next.combat.enemies = next.combat.enemies.map((e) =>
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
  combatLog(next, `${actor.name} attacks ${enemy.name}.`);
  combatLog(next, rollPhrase(die.value, acc, enemy.defense, result.outcome));
  if (dmg > 0) {
    const after = Math.max(0, before - dmg);
    combatLog(next, `${actor.name} ${verb} ${enemy.name} for ${dmg}. HP ${before} → ${after}.`);
    noteImpact(next, enemy.id, 'enemy', -dmg, `-${dmg}`);
    if (after <= 0) combatLog(next, `${enemy.name} falls.`);
  } else {
    combatLog(next, `${actor.name} misses ${enemy.name}.`);
    noteImpact(next, enemy.id, 'enemy', 0, 'miss');
  }
  advanceTurn(next);
  return settleCombat(next, events);
}

function applyHeal(target: Character, amount: number): Character {
  if (target.dead) return target;
  return { ...target, hp: Math.min(target.maxHp, target.hp + amount) };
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
  const spell = spellDef(spellId);
  if (!spell.allowInCombat) {
    combatLog(next, `${spell.name} cannot be cast in combat.`);
    return { state: next, events };
  }
  if (!actor.knownSpellIds.includes(spellId) || actor.mp < spell.manaCost) {
    combatLog(next, `${actor.name} cannot cast ${spell.name}.`);
    return { state: next, events };
  }
  if (spell.targetType === 'singleEnemy') {
    const enemy = next.combat.enemies.find((e) => e.id === targetId && e.hp > 0);
    if (!enemy) {
      combatLog(next, 'No valid foe.');
      return { state: next, events };
    }
  }
  next.party = mapParty(next.party, (c) => (c.id === actor.id ? { ...c, mp: c.mp - spell.manaCost } : c));
  const caster = findMember(next.party, actor.id)!;
  const castStat = spell.castingStat === 'faith' ? caster.attributes.faith : caster.attributes.int;
  const power = Math.round(spell.effects[0].baseValue + castStat * spell.scalingRatio + caster.level * 0.6);

  for (const effect of spell.effects) {
    if (effect.type === 'damage') {
      const enemy = next.combat.enemies.find((e) => e.id === targetId && e.hp > 0);
      if (!enemy) {
        combatLog(next, 'No valid foe.');
        return { state: next, events };
      }
      let dmg = power;
      if (spell.id === 'clr_smite' && enemy.undead) dmg = Math.round(dmg * 1.4);
      const before = enemy.hp;
      next.combat.enemies = next.combat.enemies.map((e) =>
        e.id === enemy.id ? { ...e, hp: Math.max(0, e.hp - dmg) } : e,
      );
      const after = Math.max(0, before - dmg);
      combatLog(next, `${caster.name} casts ${spell.name} on ${enemy.name} for ${dmg}. HP ${before} → ${after}.`);
      noteImpact(next, enemy.id, 'enemy', -dmg, `-${dmg}`);
      if (after <= 0) combatLog(next, `${enemy.name} falls.`);
    } else if (effect.type === 'heal') {
      const tid = targetId ?? caster.id;
      const target = findMember(next.party, tid);
      const before = target?.hp ?? 0;
      next.party = mapParty(next.party, (c) => (c.id === tid ? applyHeal(c, power) : c));
      const after = findMember(next.party, tid)?.hp ?? before;
      combatLog(next, `${caster.name} casts ${spell.name} on ${target?.name ?? 'an ally'}, restoring ${after - before} HP. HP ${before} → ${after}.`);
      noteImpact(next, tid, 'party', after - before, `+${after - before}`);
    } else if (effect.type === 'curePoison') {
      const tid = targetId ?? caster.id;
      next.party = mapParty(next.party, (c) =>
        c.id === tid ? { ...c, statuses: c.statuses.filter((s) => s.id !== 'poison') } : c,
      );
      combatLog(next, `${caster.name} draws the poison from an ally.`);
    } else if (effect.type === 'buff' && effect.statusId === 'bless') {
      next.party = mapParty(next.party, (c) =>
        c.dead
          ? c
          : {
              ...c,
              statuses: [...c.statuses.filter((s) => s.id !== 'bless'), { id: 'bless', remaining: effect.duration ?? 3, potency: effect.baseValue }],
            },
      );
      combatLog(next, `${caster.name} blesses the party.`);
    } else if (effect.type === 'buff' && effect.statusId === 'ward') {
      const tid = targetId ?? caster.id;
      next.party = mapParty(next.party, (c) =>
        c.id === tid
          ? {
              ...c,
              statuses: [...c.statuses.filter((s) => s.id !== 'ward'), { id: 'ward', remaining: effect.duration ?? 3, potency: effect.baseValue }],
            }
          : c,
      );
      combatLog(next, `${caster.name} casts ${spell.name} on ${findMember(next.party, tid)?.name ?? 'an ally'}. Defense rises.`);
    } else if (effect.type === 'slow' && targetId) {
      next.combat.enemies = next.combat.enemies.map((e) =>
        e.id === targetId
          ? { ...e, statuses: [...e.statuses.filter((s) => s.id !== 'slow'), { id: 'slow', remaining: effect.duration ?? 2, potency: 2 }] }
          : e,
      );
      const slowed = next.combat.enemies.find((e) => e.id === targetId);
      combatLog(next, `${slowed?.name ?? 'The foe'} is slowed.`);
    } else if (effect.type === 'swapSlots' && slotA !== undefined && slotB !== undefined) {
      next.party = swapSlots(next.party, slotA, slotB);
      combatLog(next, `${caster.name} blink-swaps slots ${slotA + 1} and ${slotB + 1}.`);
    }
  }
  advanceTurn(next);
  return settleCombat(next, events);
}

export function combatItem(state: GameState, instanceId: string, targetId?: string): ActionResult {
  const next = cloneState(state);
  const events: GameEvent[] = [];
  const actor = requirePlayerTurn(next);
  if (!actor || !next.combat) return { state: next, events };
  const item = actor.inventory.find((i) => i.instanceId === instanceId);
  if (!item) return { state: next, events };
  const tmpl = itemTemplate(item.templateId);
  if (!tmpl.usableInCombat) {
    combatLog(next, `${tmpl.name} cannot be used now.`);
    return { state: next, events };
  }
  const tid = targetId ?? actor.id;
  const before = findMember(next.party, tid);
  const hpBefore = before?.hp ?? 0;
  const mpBefore = before?.mp ?? 0;
  next.party = mapParty(next.party, (c) => {
    if (c.id === actor.id) {
      const inventory = c.inventory
        .map((i) => (i.instanceId === instanceId ? { ...i, quantity: i.quantity - 1 } : i))
        .filter((i) => i.quantity > 0);
      return { ...c, inventory };
    }
    return c;
  });
  next.party = mapParty(next.party, (c) => {
    if (c.id !== tid) return c;
    let hp = c.hp;
    let mp = c.mp;
    let statuses = c.statuses;
    if (tmpl.healAmount) hp = Math.min(c.maxHp, hp + tmpl.healAmount);
    if (tmpl.restoreMp) mp = Math.min(c.maxMp, mp + tmpl.restoreMp);
    if (tmpl.curePoison) statuses = statuses.filter((s) => s.id !== 'poison');
    return { ...c, hp, mp, statuses };
  });
  const healed = findMember(next.party, tid);
  const hpAfter = healed?.hp ?? hpBefore;
  const mpAfter = healed?.mp ?? mpBefore;
  combatLog(
    next,
    `${actor.name} uses ${tmpl.name} on ${healed?.name ?? actor.name}.${tmpl.healAmount ? ` HP ${hpBefore} → ${hpAfter}.` : ''}${tmpl.restoreMp ? ` MP ${mpBefore} → ${mpAfter}.` : ''}`,
  );
  if (tmpl.healAmount && healed) noteImpact(next, healed.id, 'party', hpAfter - hpBefore, `+${hpAfter - hpBefore}`);
  advanceTurn(next);
  return settleCombat(next, events);
}

export function combatDefend(state: GameState): ActionResult {
  const next = cloneState(state);
  const events: GameEvent[] = [];
  const actor = requirePlayerTurn(next);
  if (!actor) return { state: next, events };
  next.party = mapParty(next.party, (c) =>
    c.id === actor.id
      ? { ...c, statuses: [...c.statuses.filter((s) => s.id !== 'defend'), { id: 'defend', remaining: 1, potency: 3 }] }
      : c,
  );
  combatLog(next, `${actor.name} braces behind a guard.`);
  advanceTurn(next);
  return settleCombat(next, events);
}

export function combatFlee(state: GameState): ActionResult {
  const next = cloneState(state);
  const events: GameEvent[] = [];
  if (!next.combat) return { state: next, events };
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
  combatLog(next, 'The retreat fails!');
  const actor = requirePlayerTurn(next);
  if (actor) advanceTurn(next);
  return settleCombat(next, events);
}
