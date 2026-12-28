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
    log: [`${spawned.enemies.map((e) => e.name).join(', ')} block the way!`],
    fled: false,
  };
  next.screen = 'combat';
  next.camp = null;
  pushLog(next, next.combat.log[0]);
  events.push(event('combat_start', next.combat.log[0], { encounterId, source }));
  return advanceUntilPlayer(next, events);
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
  if (state.combat) state.combat.log = [...state.combat.log.slice(-40), text];
  pushLog(state, text);
}

function finishVictory(state: GameState, events: GameEvent[]): ActionResult {
  const combat = state.combat;
  if (!combat) return { state, events };
  const xp = combat.enemies.reduce((sum, e) => sum + e.xp, 0);
  const gold = combat.enemies.reduce((sum, e) => sum + e.gold, 0);
  const living = livingParty(state.party);
  const share = living.length ? Math.round(xp / living.length) : 0;
  state.party = mapParty(state.party, (c) => (c.dead || c.hp <= 0 ? c : { ...c, xp: c.xp + share }));
  state.gold += gold;
  if (combat.isBoss) {
    state.bossDefeated = true;
    state.screen = 'victory';
    combatLog(state, `The Warden falls. The ossuary yields ${gold} gold.`);
    events.push(event('boss_defeated', 'The Warden of the Ossuary is slain.'));
  } else {
    state.screen = state.dungeon ? 'dungeon' : 'town';
    combatLog(state, `Victory. ${share} XP each, ${gold} gold.`);
    events.push(event('combat_victory', `Victory. ${gold} gold.`));
  }
  if (state.dungeon && combat.source === 'fixed') {
    state.dungeon.defeatedFixed = [...state.dungeon.defeatedFixed, combat.encounterId];
  }
  if (state.dungeon && combat.source === 'boss') {
    state.dungeon.defeatedFixed = [...state.dungeon.defeatedFixed, combat.encounterId];
  }
  state.combat = null;
  return { state, events };
}

function finishDefeat(state: GameState, events: GameEvent[]): ActionResult {
  state.screen = 'defeat';
  state.combat = null;
  state.camp = null;
  pushLog(state, 'The party falls in the dark.');
  events.push(event('party_wipe', 'The party falls in the dark.'));
  return { state, events };
}

export function advanceUntilPlayer(state: GameState, events: GameEvent[]): ActionResult {
  let guard = 0;
  while (state.combat && guard < 40) {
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
    resolveEnemyTurn(state, enemy);
    advanceTurn(state);
  }
  if (state.combat && livingEnemies(state.combat).length === 0) return finishVictory(state, events);
  if (partyWiped(state.party)) return finishDefeat(state, events);
  return { state, events };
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
        ? 'glances'
        : result.outcome === 'hit'
          ? 'hits'
          : 'misses';
  combatLog(
    state,
    `${enemy.name} ${verb} ${target.name}${dmg ? ` for ${dmg}` : ''} (d20 ${die.value}+${enemy.accuracy} vs ${def}).`,
  );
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
  combatLog(
    next,
    `${actor.name} ${verb} ${enemy.name}${dmg ? ` for ${dmg}` : ''} (d20 ${die.value}+${Math.round(acc)} vs ${enemy.defense}).`,
  );
  advanceTurn(next);
  return advanceUntilPlayer(next, events);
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
      next.combat.enemies = next.combat.enemies.map((e) =>
        e.id === enemy.id ? { ...e, hp: Math.max(0, e.hp - dmg) } : e,
      );
      combatLog(next, `${caster.name} casts ${spell.name} on ${enemy.name} for ${dmg}.`);
    } else if (effect.type === 'heal') {
      const tid = targetId ?? caster.id;
      next.party = mapParty(next.party, (c) => (c.id === tid ? applyHeal(c, power) : c));
      combatLog(next, `${caster.name} casts ${spell.name}, restoring ${power} HP.`);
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
      combatLog(next, `${caster.name} raises an Arcane Ward.`);
    } else if (effect.type === 'slow' && targetId) {
      next.combat.enemies = next.combat.enemies.map((e) =>
        e.id === targetId
          ? { ...e, statuses: [...e.statuses.filter((s) => s.id !== 'slow'), { id: 'slow', remaining: effect.duration ?? 2, potency: 2 }] }
          : e,
      );
    } else if (effect.type === 'swapSlots' && slotA !== undefined && slotB !== undefined) {
      next.party = swapSlots(next.party, slotA, slotB);
      combatLog(next, `${caster.name} blink-swaps slots ${slotA + 1} and ${slotB + 1}.`);
    }
  }
  advanceTurn(next);
  return advanceUntilPlayer(next, events);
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
  combatLog(next, `${actor.name} uses ${tmpl.name}.`);
  advanceTurn(next);
  return advanceUntilPlayer(next, events);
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
  return advanceUntilPlayer(next, events);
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
  return advanceUntilPlayer(next, events);
}
