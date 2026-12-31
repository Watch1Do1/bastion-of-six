import {
  MERC_FIELD_CAP,
  MERC_RECOVERY_COST,
  MERC_ROLE_LABEL,
  MERC_ROLES,
  MERC_ROSTER_CAP,
  hireFeeFor,
  mercBackstory,
  mercName,
  starterRolesFor,
} from '../data/mercenaries';
import { isMercPortraitLook, mercPortraitId, mercPortraitLooks, portraitForOfferId } from '../data/art';
import { classDef } from '../data/progression';
import { levelHpGain } from './resources';
import { createCharacter, menderExploreSlots, menderSpells, refreshDerived } from './character';
import { activeHero, deployHero, findMerc, persistActiveHero } from './heroes';
import { makeId } from './ids';
import { findMember, partyMembers, replaceMember } from './party';
import { nextInt, pickOne, rollDie, type RngState } from './rng';
import { cloneState, event, pushLog, rngOf, writeRng } from './stateUtil';
import type {
  ActionResult,
  Character,
  GameState,
  MercOffer,
  MercRole,
  MercStance,
} from './types';

function rollMercAttributes(rng: RngState, role: MercRole): { rng: RngState; attributes: Character['attributes'] } {
  const roll = () => {
    const a = nextInt(rng, 8, 14);
    rng = a.rng;
    return a.value;
  };
  const attributes = { str: roll(), dex: roll(), con: roll(), int: roll(), faith: roll(), luk: roll() };
  if (role === 'guardian') {
    attributes.str += 2;
    attributes.con += 2;
  } else if (role === 'striker') {
    attributes.str += 2;
    attributes.dex += 1;
  } else if (role === 'mender') {
    attributes.faith += 3;
    attributes.int += 1;
  } else {
    attributes.dex += 3;
  }
  return { rng, attributes };
}

function gearFor(role: MercRole): { baseClass: Character['baseClass']; race: Character['race'] } {
  if (role === 'mender') return { race: 'human', baseClass: 'cleric' };
  if (role === 'scout') return { race: 'human', baseClass: 'rogue' };
  if (role === 'striker') return { race: 'human', baseClass: 'fighter' };
  return { race: 'human', baseClass: 'fighter' };
}

export function makeMercenary(
  rng: RngState,
  role: MercRole,
  level: number,
  nameIndex: number,
): { rng: RngState; character: Character; backstory: string } {
  const idRoll = makeId(rng, 'merc');
  rng = idRoll.rng;
  const rolled = rollMercAttributes(rng, role);
  rng = rolled.rng;
  const kit = gearFor(role);
  let character = createCharacter({
    id: idRoll.id,
    name: mercName(nameIndex),
    race: kit.race,
    baseClass: kit.baseClass,
    attributes: rolled.attributes,
    instanceIds: [0, 1, 2].map((i) => `${idRoll.id}_g${i}`),
  });
  const targetLevel = Math.max(1, level);
  const gains: number[] = [];
  const dieSize = classDef(kit.baseClass ?? 'fighter').hpDie;
  for (let lv = 2; lv <= targetLevel; lv += 1) {
    const die = rollDie(rng, dieSize);
    rng = die.rng;
    gains.push(levelHpGain(die.value, dieSize, character.attributes.con).gain);
  }
  character = {
    ...character,
    controller: 'ai',
    mercRole: role,
    portraitId: mercPortraitId(role),
    stance: 'balanced',
    guardLeader: false,
    level: targetLevel,
    levelHpGains: gains,
  };
  character = refreshDerived(character);
  if (role === 'mender') {
    character.knownSpellIds = menderSpells(character.level);
    character.combatQuickSlots = ['clr_minor_heal', 'clr_cure_poison', null];
    character.exploreQuickSlots = menderExploreSlots(character.level);
  } else {
    character.knownSpellIds = [];
    character.combatQuickSlots = [null, null, null];
    character.exploreQuickSlots = [null, null, null];
    character.maxMp = 0;
    character.mp = 0;
  }
  character.hp = character.maxHp;
  character.mp = character.maxMp;
  character.controller = 'ai';
  character.mercRole = role;
  character.portraitId = mercPortraitId(role);
  character.stance = 'balanced';
  if (role === 'scout') {
    character.inventory = [
      ...character.inventory,
      { instanceId: `${character.id}_torch`, templateId: 'con_torch', isIdentified: true, quantity: 1 },
    ];
  }
  return { rng, character, backstory: mercBackstory(role, nameIndex) };
}

export { menderExploreSlots, menderSpells };

export function refreshHirePool(state: GameState): void {
  persistActiveHero(state);
  const hero = activeHero(state);
  if (!hero) return;
  let rng = rngOf(state);
  const offers: MercOffer[] = [];
  MERC_ROLES.forEach((role, index) => {
    const levelRoll = nextInt(rng, Math.max(1, hero.character.level - 1), hero.character.level + 1);
    rng = levelRoll.rng;
    const nameIndex = (rng.cursor + index * 3 + hero.character.level) % 16;
    const portraitPick = pickOne(rng, mercPortraitLooks(role));
    rng = portraitPick.rng;
    offers.push({
      id: `offer_${hero.id}_${role}_${rng.cursor}`,
      name: mercName(nameIndex + index),
      role,
      level: levelRoll.value,
      fee: hireFeeFor(levelRoll.value, role),
      backstory: mercBackstory(role, nameIndex),
      free: false,
      portraitId: portraitPick.value,
    });
  });
  const broke = (hero.gold <= 0 || state.gold <= 0) && hero.mercenaries.length === 0;
  if (broke && offers[0]) offers[0] = { ...offers[0], fee: 0, free: true };
  hero.hirePool = offers;
  writeRng(state, rng);
}

function addMercToHero(state: GameState, role: MercRole, level: number, fee: number, field: boolean): string | null {
  const hero = activeHero(state);
  if (!hero) return null;
  if (hero.mercenaries.length >= MERC_ROSTER_CAP) {
    pushLog(state, 'This hero already keeps eight mercenaries.');
    return null;
  }
  let rng = rngOf(state);
  const made = makeMercenary(rng, role, level, hero.mercenaries.length + rng.cursor);
  writeRng(state, made.rng);
  hero.mercenaries.push({
    character: made.character,
    role,
    backstory: made.backstory,
    stance: 'balanced',
    hireFee: fee,
    needsRecovery: false,
  });
  if (field && hero.fieldIds.length < MERC_FIELD_CAP) hero.fieldIds.push(made.character.id);
  return made.character.id;
}

export function claimStarters(state: GameState): ActionResult {
  const next = cloneState(state);
  persistActiveHero(next);
  const hero = activeHero(next);
  if (!hero) return { state: next, events: [] };
  if (hero.startersClaimed) {
    pushLog(next, 'The starter companions have already been claimed.');
    return { state: next, events: [] };
  }
  const roles = starterRolesFor(hero.character);
  for (const role of roles) addMercToHero(next, role, 1, 0, true);
  hero.startersClaimed = true;
  deployHero(next, hero.id);
  const names = hero.fieldIds
    .map((id) => findMerc(hero, id)?.character.name)
    .filter(Boolean)
    .join(' and ');
  pushLog(next, `${names} agree to walk with ${hero.character.name} for no fee.`);
  if (roles.includes('mender')) {
    pushLog(next, 'No other mercenary role knows Light, so the Mender knows a basic Light spell.');
  }
  return { state: next, events: [event('starters', names)] };
}

export function claimFreeMercenary(state: GameState): ActionResult {
  const next = cloneState(state);
  persistActiveHero(next);
  const hero = activeHero(next);
  if (!hero) return { state: next, events: [] };
  if (hero.mercenaries.length > 0) {
    pushLog(next, 'A free companion is offered only when this hero has none.');
    return { state: next, events: [] };
  }
  if (hero.gold > 0) {
    pushLog(next, 'The free stool is for a hero with an empty purse.');
    return { state: next, events: [] };
  }
  const role = starterRolesFor(hero.character)[0];
  addMercToHero(next, role, Math.max(1, hero.character.level), 0, true);
  deployHero(next, hero.id);
  pushLog(next, `A ${MERC_ROLE_LABEL[role]} takes the job for nothing. The Flagon will not see a hero walk down alone and broke.`);
  return { state: next, events: [event('free_merc')] };
}

export function hireMercenary(state: GameState, offerId: string): ActionResult {
  const next = cloneState(state);
  persistActiveHero(next);
  const hero = activeHero(next);
  if (!hero) return { state: next, events: [] };
  if (next.screen !== 'town') {
    pushLog(next, 'Hiring happens at the Flagon.');
    return { state: next, events: [] };
  }
  const offer = hero.hirePool.find((entry) => entry.id === offerId);
  if (!offer) {
    pushLog(next, 'That name is no longer on the board.');
    return { state: next, events: [] };
  }
  if (hero.mercenaries.length >= MERC_ROSTER_CAP) {
    pushLog(next, 'This hero already keeps eight mercenaries.');
    return { state: next, events: [] };
  }
  if (!offer.free && next.gold < offer.fee) {
    pushLog(next, 'The hiring fee is more than this purse holds.');
    return { state: next, events: [] };
  }
  if (!offer.free) {
    next.gold -= offer.fee;
    hero.gold = next.gold;
  }
  const hiredId = addMercToHero(next, offer.role, offer.level, offer.fee, hero.fieldIds.length < MERC_FIELD_CAP);
  const hired = hiredId ? findMerc(hero, hiredId) : undefined;
  if (hired) {
    hired.character.portraitId = isMercPortraitLook(offer.role, offer.portraitId)
      ? offer.portraitId
      : portraitForOfferId(offer.role, offer.id);
  }
  hero.hirePool = hero.hirePool.filter((entry) => entry.id !== offerId);
  deployHero(next, hero.id);
  pushLog(next, `${offer.name} the ${MERC_ROLE_LABEL[offer.role]} is hired${offer.free ? ' for no fee' : ` for ${offer.fee} gold`}.`);
  if (offer.role === 'mender') {
    pushLog(next, 'No other mercenary role knows Light, so the Mender knows a basic Light spell.');
  }
  return { state: next, events: [event('hire', offer.name)] };
}

export function setMercField(state: GameState, mercenaryId: string, fielded: boolean): ActionResult {
  const next = cloneState(state);
  persistActiveHero(next);
  const hero = activeHero(next);
  if (!hero || next.screen !== 'town') {
    pushLog(next, 'Field places are chosen in town.');
    return { state: next, events: [] };
  }
  const merc = findMerc(hero, mercenaryId);
  if (!merc) return { state: next, events: [] };
  if (fielded) {
    if (merc.needsRecovery) {
      pushLog(next, `${merc.character.name} still needs the Stillwater Sanctum before another delve.`);
      return { state: next, events: [] };
    }
    if (hero.fieldIds.includes(mercenaryId)) return { state: next, events: [] };
    if (hero.fieldIds.length >= MERC_FIELD_CAP) {
      pushLog(next, 'Only five mercenaries can take the field.');
      return { state: next, events: [] };
    }
    hero.fieldIds.push(mercenaryId);
  } else {
    hero.fieldIds = hero.fieldIds.filter((id) => id !== mercenaryId);
  }
  deployHero(next, hero.id);
  pushLog(next, fielded ? `${merc.character.name} will take the field.` : `${merc.character.name} stays in town.`);
  return { state: next, events: [event('field', mercenaryId)] };
}

export function setMercStance(state: GameState, mercenaryId: string, stance: MercStance): ActionResult {
  const next = cloneState(state);
  persistActiveHero(next);
  const hero = activeHero(next);
  const merc = hero ? findMerc(hero, mercenaryId) : undefined;
  if (!hero || !merc) return { state: next, events: [] };
  merc.stance = stance;
  merc.character = { ...merc.character, stance };
  const live = findMember(next.party, mercenaryId);
  if (live) next.party = replaceMember(next.party, { ...live, stance });
  pushLog(next, `${merc.character.name} takes a ${stance} stance.`);
  return { state: next, events: [event('stance', stance)] };
}

export function setMercGuardLeader(state: GameState, mercenaryId: string, enabled: boolean): ActionResult {
  const next = cloneState(state);
  persistActiveHero(next);
  const hero = activeHero(next);
  const merc = hero ? findMerc(hero, mercenaryId) : undefined;
  if (!hero || !merc || merc.character.mercRole !== 'mender') return { state: next, events: [] };
  merc.character = { ...merc.character, guardLeader: enabled };
  const live = findMember(next.party, mercenaryId);
  if (live) next.party = replaceMember(next.party, { ...live, guardLeader: enabled });
  pushLog(next, enabled ? `${merc.character.name} will guard the leader.` : `${merc.character.name} returns to ordinary triage.`);
  return { state: next, events: [event('guard_leader', enabled ? 'on' : 'off')] };
}

export function dismissMercenary(state: GameState, mercenaryId: string): ActionResult {
  const next = cloneState(state);
  persistActiveHero(next);
  const hero = activeHero(next);
  const merc = hero ? findMerc(hero, mercenaryId) : undefined;
  if (!hero || !merc || next.screen !== 'town') {
    pushLog(next, 'A mercenary can be dismissed only in town.');
    return { state: next, events: [] };
  }
  const returned = merc.character.inventory.filter((item) => !item.templateId.startsWith('camp_'));
  hero.character = {
    ...hero.character,
    inventory: [...hero.character.inventory, ...returned],
  };
  hero.mercenaries = hero.mercenaries.filter((entry) => entry.character.id !== mercenaryId);
  hero.fieldIds = hero.fieldIds.filter((id) => id !== mercenaryId);
  deployHero(next, hero.id);
  pushLog(next, `${merc.character.name} leaves. Their gear returns to ${hero.character.name}.`);
  return { state: next, events: [event('dismiss_merc', merc.character.name)] };
}

export function recoverMercenary(state: GameState, mercenaryId: string): ActionResult {
  const next = cloneState(state);
  persistActiveHero(next);
  const hero = activeHero(next);
  const merc = hero ? findMerc(hero, mercenaryId) : undefined;
  if (!hero || !merc) return { state: next, events: [] };
  if (!merc.needsRecovery && !merc.character.dead) {
    pushLog(next, `${merc.character.name} does not need recovery.`);
    return { state: next, events: [] };
  }
  if (next.gold < MERC_RECOVERY_COST) {
    pushLog(next, 'The Stillwater Sanctum asks a small fee to set a fallen mercenary right.');
    return { state: next, events: [] };
  }
  next.gold -= MERC_RECOVERY_COST;
  hero.gold = next.gold;
  merc.needsRecovery = false;
  merc.character = {
    ...merc.character,
    dead: false,
    hp: Math.max(1, Math.round(merc.character.maxHp * 0.5)),
    statuses: [],
  };
  if (!hero.fieldIds.includes(mercenaryId) && hero.fieldIds.length < MERC_FIELD_CAP) hero.fieldIds.push(mercenaryId);
  deployHero(next, hero.id);
  pushLog(next, `${merc.character.name} is fit to march again for ${MERC_RECOVERY_COST} gold.`);
  return { state: next, events: [event('recover_merc', merc.character.name)] };
}

/**
 * A recovered roster record can outlive the party copy if recovery never redeployed.
 * In town, a fallen party merc whose roster no longer needs recovery is put back from the roster.
 */
export function repairRecoveredMercenaries(state: GameState): void {
  if (state.screen !== 'town') return;
  const hero = activeHero(state);
  if (!hero) return;
  let redeploy = false;
  for (const member of partyMembers(state.party)) {
    if (member.id === hero.id || !member.mercRole) continue;
    if (!member.dead && member.hp > 0) continue;
    const merc = findMerc(hero, member.id);
    if (!merc || merc.needsRecovery) continue;
    if (merc.character.dead || merc.character.hp <= 0) {
      merc.character = {
        ...merc.character,
        dead: false,
        hp: Math.max(1, Math.round(merc.character.maxHp * 0.5)),
        statuses: [],
      };
    }
    if (!hero.fieldIds.includes(member.id) && hero.fieldIds.length < MERC_FIELD_CAP) hero.fieldIds.push(member.id);
    redeploy = true;
  }
  if (redeploy) deployHero(state, hero.id);
}
