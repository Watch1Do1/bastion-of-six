import { describe, expect, it } from 'vitest';
import { MARTIAL_ABILITIES, abilitiesFor } from '../data/abilities';
import {
  POINT_BUY_BUDGET,
  applyRaceModifiers,
  blankPointBuy,
  pointBuySpent,
  pointBuyStepBlock,
  raceBonusFor,
  suggestedBuild,
  suggestedHumanBonus,
  validatePointBuy,
} from '../data/attributes';
import { GEAR_BASES } from '../data/gear';
import { ITEMS, itemTemplate } from '../data/items';
import { ELF_HYBRIDS, pathPreviewFor } from '../data/paths';
import { GILDED_FLAGON, TEMPLE_UNCURSE_COST } from '../data/town';
import { applyAction } from '../rules/reducer';
import { createNewGame } from '../rules/newGame';
import { createCharacter, menderSpells } from '../rules/character';
import { beginCombat } from '../rules/combat';
import { createDungeonRun } from '../rules/explore';
import { defaultFormation, partyLeader } from '../rules/leader';
import { characterDefense } from '../rules/derived';
import { walkMpRegen, applyWalkMp } from '../rules/resources';
import { deserializeState, serializeState } from '../rules/save';
import { resolveItem } from '../rules/gear';
import { settleFallen } from '../rules/fallen';
import type { Attributes, Character, GameState, HumanClassId, MealBuff } from '../rules/types';

function hero(id: string, name: string, baseClass: HumanClassId, attributes?: Attributes): Character {
  return createCharacter({
    id,
    name,
    race: 'human',
    baseClass,
    attributes: attributes ?? suggestedAfterRace(baseClass),
    instanceIds: [`${id}_a`, `${id}_b`, `${id}_c`, `${id}_d`],
  });
}

function suggestedAfterRace(baseClass: HumanClassId): Attributes {
  return applyRaceModifiers(suggestedBuild('human', baseClass), 'human', suggestedHumanBonus(baseClass));
}

function town(seed: number, character: Character): GameState {
  let state = createNewGame(seed, 1);
  state = applyAction(state, { type: 'ADD_CHARACTER', character }).state;
  state = applyAction(state, { type: 'FINISH_CREATION', now: 2 }).state;
  return state;
}

function unfield(state: GameState): GameState {
  for (const id of [...(state.heroes[0]?.fieldIds ?? [])]) {
    state = applyAction(state, { type: 'SET_MERC_FIELD', mercenaryId: id, fielded: false }).state;
  }
  return state;
}

function delve(state: GameState): GameState {
  state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
  state.dungeon = createDungeonRun();
  state.dungeon.expeditionPartySize = state.party.filter(Boolean).length || 1;
  return state;
}

function leaderOf(state: GameState): Character {
  const leader = partyLeader(state.party);
  if (!leader) throw new Error('missing leader');
  return leader;
}

function playUntilHero(state: GameState): GameState {
  let guard = 0;
  while (state.combat && !state.combat.result && !state.combat.waitingActorId && guard < 40) {
    guard += 1;
    state = applyAction(state, { type: 'COMBAT_ADVANCE' }).state;
  }
  return state;
}

describe('formation and marching order', () => {
  it('keeps the hero as leader in any slot and defaults casters to the back', () => {
    let state = town(11, hero('chr_m', 'Soren', 'mage'));
    const mage = leaderOf(state);
    const slot = state.party.findIndex((member) => member?.id === mage.id);
    expect(mage.controller).toBe('player');
    expect(slot).toBeGreaterThanOrEqual(3);
    expect(state.party.some((member) => member && member.controller === 'ai' && state.party.indexOf(member) < 3)).toBe(true);

    const mageSlot = state.party.findIndex((member) => member?.id === mage.id);
    state = applyAction(state, { type: 'REORDER_PARTY', fromIndex: mageSlot, toIndex: 0 }).state;
    expect(state.party[0]?.id).toBe(mage.id);
    expect(partyLeader(state.party)?.id).toBe(mage.id);
  });

  it('moves only a fallen front member back and leaves living casters in place', () => {
    let state = delve(town(12, hero('chr_m', 'Soren', 'mage')));
    const mage = leaderOf(state);
    const mageSlot = state.party.findIndex((member) => member?.id === mage.id);
    const front = state.party.find((member) => member && member.id !== mage.id && state.party.indexOf(member) < 3);
    expect(front).toBeTruthy();
    state.party = state.party.map((member) => (member?.id === front!.id ? { ...member, hp: 0, dead: true } : member)) as typeof state.party;
    settleFallen(state);
    expect(state.party.findIndex((member) => member?.id === mage.id)).toBe(mageSlot);
    expect(state.party.findIndex((member) => member?.id === front!.id)).toBeGreaterThanOrEqual(3);
  });

  it('does not lower Defense for standing in the back rank', () => {
    const mage = hero('chr_m', 'Soren', 'mage');
    expect(characterDefense(mage, 0)).toBe(characterDefense(mage, 5));
  });

  it('places a lone hero in the first slot', () => {
    const next = defaultFormation([hero('chr_f', 'Aldric', 'fighter'), null, null, null, null, null]);
    expect(next[0]?.name).toBe('Aldric');
  });
});

describe('combat rules', () => {
  it('allows one flee attempt for the company each round and spends the turn on a failure', () => {
    let failed = false;
    for (let seed = 20; seed < 60 && !failed; seed += 1) {
      let state = delve(unfield(town(seed, hero('chr_f', 'Aldric', 'fighter'))));
      state = beginCombat(state, ['rat'], 'wander', `flee_${seed}`).state;
      state = playUntilHero(state);
      if (!state.combat?.waitingActorId) continue;
      const beforeTurn = state.combat.turnIndex;
      const beforeRound = state.combat.round;
      state = applyAction(state, { type: 'COMBAT_FLEE' }).state;
      if (state.screen === 'dungeon' && !state.combat) continue;
      failed = true;
      expect(state.combat?.fleeAttemptedRound).toBe(beforeRound);
      expect(state.log.some((line) => line.text.includes('retreat fails') || line.text.includes('loses this turn'))).toBe(true);
      const again = applyAction(state, { type: 'COMBAT_FLEE' }).state;
      expect(again.combat?.fleeAttemptedRound).toBe(beforeRound);
      expect(again.log.some((line) => line.text.includes('already tried to flee'))).toBe(true);
      expect(state.combat?.turnIndex !== beforeTurn || state.combat?.round !== beforeRound || !state.combat?.waitingActorId).toBe(true);
    }
    expect(failed).toBe(true);
  });

  it('keeps Defend up through the enemy actions until that character acts again', () => {
    let state = delve(town(21, hero('chr_f', 'Aldric', 'fighter')));
    state = beginCombat(state, ['rat', 'wolf'], 'wander', 'guard').state;
    state = playUntilHero(state);
    const actorId = state.combat!.waitingActorId!;
    state = applyAction(state, { type: 'COMBAT_DEFEND' }).state;
    const guarded = state.party.find((member) => member?.id === actorId);
    if (state.combat && state.combat.waitingActorId !== actorId) {
      expect(guarded?.statuses.some((status) => status.id === 'defend')).toBe(true);
    }
    let guard = 0;
    while (state.combat && !state.combat.result && state.combat.waitingActorId !== actorId && guard < 30) {
      guard += 1;
      const waiting = state.party.find((member) => member?.id === state.combat?.waitingActorId);
      if (waiting?.controller === 'player') state = applyAction(state, { type: 'COMBAT_DEFEND' }).state;
      else state = applyAction(state, { type: 'COMBAT_ADVANCE' }).state;
    }
    if (state.combat?.waitingActorId === actorId) {
      const again = state.party.find((member) => member?.id === actorId);
      expect(again?.statuses.some((status) => status.id === 'defend')).toBe(false);
    }
  });

  it('gives every member the same unscaled award instead of dividing by party size', () => {
    let company = delve(town(32, hero('chr_f', 'Aldric', 'fighter')));
    expect(company.dungeon?.expeditionPartySize).toBe(3);
    company = beginCombat(company, ['rat'], 'wander', 'xp_three', { baseIds: ['rat', 'rat'], scaled: true }).state;
    let guard = 0;
    while (company.combat && !company.combat.result && guard < 60) {
      guard += 1;
      if (company.combat.waitingActorId) {
        const target = company.combat.enemies.find((enemy) => enemy.hp > 0);
        company = applyAction(company, target ? { type: 'COMBAT_ATTACK', targetId: target.id } : { type: 'COMBAT_DEFEND' }).state;
      } else company = applyAction(company, { type: 'COMBAT_ADVANCE' }).state;
    }
    if (company.combat?.result?.kind === 'victory') {
      expect(company.combat.result.xpEach).toBe(20);
      const awards = company.party.filter(Boolean).map((member) => member!.xp);
      expect(new Set(awards).size).toBe(1);
    }
  });
});

describe('walking recovery and healing', () => {
  it('recovers no hit points while walking and restores fractional mana with no minimum', () => {
    expect(walkMpRegen(50)).toBeCloseTo(0.2);
    expect(walkMpRegen(50, 0.12)).toBeCloseTo(0.224);
    const first = applyWalkMp({ mp: 10, maxMp: 50, mpRegenCarry: 0 });
    expect(first.mp).toBe(10);
    expect(first.mpRegenCarry).toBeCloseTo(0.2);
    let carry = 0;
    let mp = 10;
    for (let i = 0; i < 5; i += 1) {
      const next = applyWalkMp({ mp, maxMp: 50, mpRegenCarry: carry });
      mp = next.mp;
      carry = next.mpRegenCarry;
    }
    expect(mp).toBe(11);

    let state = delve(unfield(town(41, hero('chr_m', 'Soren', 'mage'))));
    const mage = leaderOf(state);
    const hp = mage.hp - 3;
    state.party = state.party.map((member) => (member?.id === mage.id ? { ...member, hp, mp: member.maxMp - 2, mpRegenCarry: 0 } : member)) as typeof state.party;
    const before = leaderOf(state);
    state = applyAction(state, { type: 'MOVE', dir: 'forward', now: 800 }).state;
    const after = leaderOf(state);
    expect(after.hp).toBe(before.hp);
    expect(after.mp + (after.mpRegenCarry ?? 0)).toBeGreaterThan(before.mp);
    expect(after.mp - before.mp).toBeLessThan(1);
  });

  it('adds the same level bonus to healing cast while exploring', () => {
    let state = delve(unfield(town(42, hero('chr_c', 'Mira', 'cleric'))));
    const cleric = leaderOf(state);
    cleric.level = 3;
    cleric.knownSpellIds = [...cleric.knownSpellIds, 'clr_minor_heal'];
    cleric.mp = 20;
    cleric.maxHp = 40;
    cleric.hp = 4;
    state.party = state.party.map((member) => (member?.id === cleric.id ? cleric : member)) as typeof state.party;
    const faith = cleric.attributes.faith;
    const expected = Math.round(6 + faith * 0.3 + 3 * 0.6);
    state = applyAction(state, { type: 'CAST_EXPLORE', casterId: cleric.id, spellId: 'clr_minor_heal', targetId: cleric.id }).state;
    expect(leaderOf(state).hp).toBe(4 + expected);
  });
});

describe('menders, curses, and gear', () => {
  it('lets a Mender learn Kindle the Fallen at level 4 and keeps it after the Hall', () => {
    expect(menderSpells(1)).not.toContain('clr_kindle_fallen');
    expect(menderSpells(4)).toContain('clr_kindle_fallen');
    let state = town(51, hero('chr_f', 'Aldric', 'fighter'));
    const mender = state.party.find((member) => member?.mercRole === 'mender');
    expect(mender).toBeTruthy();
    mender!.level = 3;
    mender!.xp = 9999;
    mender!.knownSpellIds = menderSpells(3);
    state.party = state.party.map((member) => (member?.id === mender!.id ? mender! : member)) as typeof state.party;
    state.screen = 'town';
    state = applyAction(state, { type: 'TRAIN_LEVEL_UP', characterId: mender!.id }).state;
    const grown = state.party.find((member) => member?.id === mender!.id);
    expect(grown?.level).toBe(4);
    expect(grown?.knownSpellIds).toContain('clr_kindle_fallen');
  });

  it('charges 70 gold to break a curse and leaves the cleansed item with its owner', () => {
    expect(TEMPLE_UNCURSE_COST).toBe(70);
    let state = town(52, hero('chr_f', 'Aldric', 'fighter'));
    const owner = leaderOf(state);
    owner.inventory.push({ instanceId: 'cursed_mail', templateId: 'arm_hollow_mail', isIdentified: true, quantity: 1 });
    state.party = state.party.map((member) => (member?.id === owner.id ? owner : member)) as typeof state.party;
    state.gold = 80;
    state.heroes[0]!.gold = 80;
    state = applyAction(state, { type: 'TEMPLE_UNCURSE', characterId: owner.id, instanceId: 'cursed_mail' }).state;
    const kept = leaderOf(state).inventory.find((item) => item.instanceId === 'cursed_mail');
    expect(state.gold).toBe(10);
    expect(kept?.curseBroken).toBe(true);
    expect(resolveItem(kept!).cursed).toBe(false);
  });

  it('keeps shop gear and generated bases on the same combat stats', () => {
    const pairs: Array<[string, string]> = [
      ['base_dagger', 'wpn_dagger'],
      ['base_sword', 'wpn_short_sword'],
      ['base_mace', 'wpn_mace'],
      ['base_spear', 'wpn_spear'],
      ['base_greatsword', 'wpn_greatsword'],
      ['base_battleaxe', 'wpn_battleaxe'],
      ['base_bow', 'wpn_shortbow'],
      ['base_wand', 'wpn_wand'],
      ['base_leather', 'arm_leather'],
      ['base_chain', 'arm_chain'],
      ['base_buckler', 'off_buckler'],
      ['base_shield', 'off_kite'],
    ];
    for (const [baseId, templateId] of pairs) {
      const base = GEAR_BASES.find((entry) => entry.id === baseId)!;
      const item = itemTemplate(templateId);
      expect(base.damageMin).toBe(item.damageMin);
      expect(base.damageMax).toBe(item.damageMax);
      expect(base.accuracyMod).toBe(item.accuracyMod);
      expect(base.defenseMod).toBe(item.defenseMod);
      expect(base.valueGold).toBe(item.baseValueGold);
    }
    expect(ITEMS.wpn_dagger.accuracyMod).toBe(2);
    expect(ITEMS.arm_chain.accuracyMod).toBe(0);
  });
});

describe('attributes, tavern, paths, and abilities', () => {
  it('spends 24 points, applies race bonuses, and leaves Luck off critical hits', () => {
    const fighter = suggestedBuild('human', 'fighter');
    expect(validatePointBuy(fighter)).toBeNull();
    expect(pointBuySpent(fighter)).toBe(POINT_BUY_BUDGET);
    const human = applyRaceModifiers(fighter, 'human', { kind: 'two', keys: ['str', 'con'] });
    expect(human.str).toBe(fighter.str + 1);
    expect(human.con).toBe(fighter.con + 1);
    const one = applyRaceModifiers(fighter, 'human', { kind: 'one', key: 'str' });
    expect(one.str).toBe(Math.min(18, fighter.str + 2));
    const elf = applyRaceModifiers(suggestedBuild('elf', undefined, 'aether'), 'elf');
    expect(elf.dex).toBe(suggestedBuild('elf', undefined, 'aether').dex + 2);
    expect(elf.str).toBe(suggestedBuild('elf', undefined, 'aether').str - 2);
  });

  it('shows race chips and explains a blocked point-buy step', () => {
    expect(raceBonusFor('str', 'human', { kind: 'one', key: 'str' })).toBe(2);
    expect(raceBonusFor('con', 'human', { kind: 'two', keys: ['str', 'con'] })).toBe(1);
    expect(raceBonusFor('dex', 'elf')).toBe(2);
    expect(raceBonusFor('str', 'elf')).toBe(-2);
    expect(raceBonusFor('luk', 'elf')).toBe(0);
    const start = blankPointBuy();
    expect(pointBuyStepBlock(start, 'luk', -1)).toBe('min 8');
    expect(pointBuyStepBlock(start, 'str', 1)).toBeNull();
    const capped = { ...start, str: 16 };
    expect(pointBuyStepBlock(capped, 'str', 1)).toBe('max 16 from points');
    const spent = suggestedBuild('human', 'fighter');
    expect(pointBuySpent(spent)).toBe(POINT_BUY_BUDGET);
    expect(pointBuyStepBlock(spent, 'luk', 1)).toMatch(/^needs \d+ points?$/);
  });

  it('gives an old save one clean respec and clamps scores to 18', () => {
    let state = town(61, hero('chr_f', 'Aldric', 'fighter'));
    const raw = JSON.parse(serializeState(state)) as GameState;
    const strip = (character: Character) => {
      character.attributes = { str: 19, dex: 14, con: 15, int: 9, faith: 10, luk: 12 };
      delete character.attributeRules;
      delete character.attributeRespecAvailable;
    };
    strip(raw.heroes[0]!.character);
    raw.party = raw.party.map((member) => {
      if (member && member.controller === 'player') strip(member);
      return member;
    }) as GameState['party'];
    const loaded = deserializeState(JSON.stringify(raw));
    const loadedHero = partyLeader(loaded.party) ?? loaded.heroes[0]!.character;
    expect(loadedHero.attributes.str).toBe(18);
    expect(loadedHero.attributeRespecAvailable).toBe(true);
    const buy = suggestedBuild('human', 'fighter');
    const respecced = applyAction(loaded, {
      type: 'RESPEC_ATTRIBUTES',
      characterId: loadedHero.id,
      attributes: buy,
      humanBonus: { kind: 'two', keys: ['str', 'con'] },
    }).state;
    const after = partyLeader(respecced.party)!;
    expect(after.attributeRespecAvailable).toBe(false);
    expect(after.attributes.str).toBe(buy.str + 1);
    const again = applyAction(respecced, {
      type: 'RESPEC_ATTRIBUTES',
      characterId: after.id,
      attributes: buy,
      humanBonus: { kind: 'two', keys: ['str', 'con'] },
    }).state;
    expect(again.log.some((line) => line.text.includes('already taken the free respec'))).toBe(true);
  });

  it('keeps every tavern dish from being strictly worse than a cheaper one', () => {
    const score = (buff: MealBuff | (typeof GILDED_FLAGON.menu)[number]['buff']) => ({
      accuracyBonus: buff.accuracyBonus ?? 0,
      defenseBonus: buff.defenseBonus ?? 0,
      trapBonus: buff.trapBonus ?? 0,
      mpRegenBonus: buff.mpRegenBonus ?? 0,
    });
    const dominates = (better: ReturnType<typeof score>, worse: ReturnType<typeof score>) => {
      const keys = Object.keys(better) as Array<keyof typeof better>;
      return keys.every((key) => better[key] >= worse[key]) && keys.some((key) => better[key] > worse[key]);
    };
    for (const item of GILDED_FLAGON.menu) {
      for (const other of GILDED_FLAGON.menu) {
        if (other.price >= item.price) continue;
        expect(dominates(score(other.buff), score(item.buff))).toBe(false);
      }
    }
  });

  it('shows Mentors Hall paths and replaces the old elf hybrid names', () => {
    const fighter = pathPreviewFor({ race: 'human', baseClass: 'fighter', disciplines: [] });
    expect(fighter.map((path) => path.name)).toEqual(['Knight', 'Paladin']);
    expect(fighter[0]?.auras.some((aura) => aura.name === 'Shield Wall')).toBe(true);
    const elf = pathPreviewFor({ race: 'elf', disciplines: ['aether'] });
    expect(elf[0]?.auras.some((aura) => aura.name === 'Steady Ground')).toBe(true);
    expect(ELF_HYBRIDS.map((hybrid) => hybrid.name)).toEqual(['Aether + Verdant', 'Aether + Umbral', 'Verdant + Umbral']);
    const blob = JSON.stringify({ fighter, elf, ELF_HYBRIDS });
    expect(blob).not.toMatch(/Living Ward|Riftwalker|Sylvan Conduit|Blightweaver|Astral Shade|Briar Stalker/);
  });

  it('unlocks martial arts across levels 1 to 5 and lets grave-oil bite the undead', () => {
    expect(abilitiesFor('fighter', 1).map((ability) => ability.id)).toEqual(['ftr_hold_fast']);
    expect(abilitiesFor('fighter', 5)).toHaveLength(3);
    expect(abilitiesFor('rogue', 1).map((ability) => ability.id)).toEqual(['rog_low_cut']);
    expect(abilitiesFor('rogue', 5)).toHaveLength(3);
    expect(MARTIAL_ABILITIES.every((ability) => ability.usesPerFight >= 1)).toBe(true);

    let state = delve(unfield(town(71, hero('chr_r', 'Nim', 'rogue'))));
    state.dungeon!.x = 13;
    state.dungeon!.y = 10;
    state = beginCombat(state, ['skeleton'], 'wander', 'oil').state;
    state.combat!.space = 'room';
    state = playUntilHero(state);
    const target = state.combat!.enemies[0]!;
    let cut = false;
    for (let i = 0; i < 12 && state.combat && !state.combat.result; i += 1) {
      state = playUntilHero(state);
      if (!state.combat?.waitingActorId) {
        state = applyAction(state, { type: 'COMBAT_ADVANCE' }).state;
        continue;
      }
      const before = state.combat.enemies[0]?.hp ?? 0;
      state = applyAction(state, { type: 'COMBAT_ABILITY', abilityId: 'rog_low_cut', targetId: target.id }).state;
      const struck = state.combat?.enemies.find((enemy) => enemy.id === target.id);
      if (struck && struck.hp < before && struck.statuses.some((status) => status.id === 'graveoil')) {
        cut = true;
        break;
      }
      if (state.combat?.result) break;
    }
    expect(cut || state.combat?.result?.kind === 'victory').toBe(true);
    if (cut && state.combat) {
      const hp = state.combat.enemies.find((enemy) => enemy.id === target.id)?.hp ?? 0;
      let rounds = 0;
      while (state.combat && !state.combat.result && rounds < 8) {
        rounds += 1;
        if (state.combat.waitingActorId) state = applyAction(state, { type: 'COMBAT_DEFEND' }).state;
        else state = applyAction(state, { type: 'COMBAT_ADVANCE' }).state;
      }
      const later = state.combat?.enemies.find((enemy) => enemy.id === target.id);
      if (later && later.hp > 0) expect(later.hp).toBeLessThanOrEqual(hp);
      expect(state.log.some((line) => line.text.includes('grave-oil') || line.text.includes('Grave-oil'))).toBe(true);
    }
  });

  it('blocks a back-rank melee art in a hallway', () => {
    let state = delve(unfield(town(72, hero('chr_r', 'Nim', 'rogue'))));
    const rogue = leaderOf(state);
    const slot = state.party.findIndex((member) => member?.id === rogue.id);
    if (slot !== 5) state = applyAction(state, { type: 'REORDER_PARTY', fromIndex: slot, toIndex: 5 }).state;
    state = beginCombat(state, ['rat'], 'wander', 'hall').state;
    state.combat!.space = 'hallway';
    state = playUntilHero(state);
    if (state.combat?.waitingActorId === rogue.id) {
      const waiting = state.combat.waitingActorId;
      state = applyAction(state, { type: 'COMBAT_ABILITY', abilityId: 'rog_low_cut', targetId: state.combat.enemies[0]!.id }).state;
      expect(state.log.some((line) => line.text.includes('back rank') || line.text.includes('hallway'))).toBe(true);
      expect(state.combat?.waitingActorId).toBe(waiting);
      expect(state.party.find((member) => member?.id === rogue.id)?.statuses.some((status) => status.id === 'defend')).toBe(false);
    }
  });

  it('has the Warden call one skeleton near half health without scaling the boss', () => {
    let state = delve(town(81, hero('chr_f', 'Aldric', 'fighter')));
    state = beginCombat(state, ['boss_warden', 'skeleton'], 'boss', 'warden').state;
    const warden = state.combat!.enemies.find((enemy) => enemy.templateId === 'boss_warden')!;
    expect(warden.maxHp).toBe(136);
    expect(state.combat!.enemies).toHaveLength(2);
    state.party = state.party.map((member) => (member ? { ...member, hp: 80, maxHp: 80 } : member)) as typeof state.party;
    warden.hp = Math.floor(warden.maxHp / 2);
    state = playUntilHero(state);
    let guard = 0;
    while (state.combat && !state.combat.wardenCalled && !state.combat.result && guard < 20) {
      guard += 1;
      if (state.combat.waitingActorId) {
        state = applyAction(state, { type: 'COMBAT_ATTACK', targetId: warden.id }).state;
      } else state = applyAction(state, { type: 'COMBAT_ADVANCE' }).state;
    }
    expect(state.combat?.wardenCalled).toBe(true);
    expect(state.combat?.enemies.some((enemy) => enemy.name === 'Risen Skeleton')).toBe(true);
    expect(state.combat?.enemies.find((enemy) => enemy.name === 'Risen Skeleton')?.xp).toBe(0);
    expect(state.combat?.log.some((line) => line.includes('calls the dead'))).toBe(true);
    const risen = state.combat!.enemies.filter((enemy) => enemy.name === 'Risen Skeleton').length;
    expect(risen).toBe(1);
  });
});

describe('expedition mana', () => {
  it('reports mana spent and recovered across a short floor 1 delve', () => {
    let state = delve(unfield(town(91, hero('chr_m', 'Soren', 'mage'))));
    const start = leaderOf(state);
    const startMp = start.mp;
    state = applyAction(state, { type: 'CAST_EXPLORE', casterId: start.id, spellId: 'mag_light' }).state;
    const afterLight = leaderOf(state).mp;
    let now = 1000;
    for (let step = 0; step < 12; step += 1) {
      now += 500;
      const moved = applyAction(state, { type: 'MOVE', dir: 'forward', now }).state;
      if (moved.dungeon?.x === state.dungeon?.x && moved.dungeon?.y === state.dungeon?.y) {
        state = applyAction(state, { type: 'TURN', dir: 'right' }).state;
      } else state = moved;
      if (state.screen === 'combat') break;
    }
    let fights = 0;
    const afterWalk = leaderOf(state);
    const walkRecovered = afterWalk.mp + (afterWalk.mpRegenCarry ?? 0) - afterLight;
    let spent = startMp - afterLight;
    while (fights < 3) {
      if (state.screen !== 'combat') {
        state.screen = 'dungeon';
        state.combat = null;
        state = beginCombat(state, ['rat'], 'wander', `mana_${fights}`).state;
      }
      let guard = 0;
      while (state.combat && !state.combat.result && guard < 40) {
        guard += 1;
        if (state.combat.waitingActorId) {
          const caster = leaderOf(state);
          const target = state.combat.enemies.find((enemy) => enemy.hp > 0);
          if (caster.mp >= 4 && target) state = applyAction(state, { type: 'COMBAT_CAST', spellId: 'mag_firebolt', targetId: target.id }).state;
          else state = applyAction(state, target ? { type: 'COMBAT_ATTACK', targetId: target.id } : { type: 'COMBAT_DEFEND' }).state;
        } else state = applyAction(state, { type: 'COMBAT_ADVANCE' }).state;
      }
      if (state.combat?.result) state = applyAction(state, { type: 'ACK_COMBAT' }).state;
      if (state.screen === 'loot' || state.screen === 'chest') {
        while (state.loot) state = applyAction(state, { type: state.loot.phase === 'assign' ? 'LOOT_FINISH' : 'LOOT_REVEAL_NEXT' }).state;
        if (state.screen === 'chest') state = applyAction(state, { type: 'LEAVE_CHEST' }).state;
      }
      fights += 1;
      if (state.screen === 'defeat' || state.screen === 'town') break;
      state.screen = 'dungeon';
    }
    const end = partyLeader(state.party) ?? state.heroes[0]!.character;
    const fightSpent = Math.max(0, afterWalk.mp - end.mp);
    console.log('expedition mana', {
      startMp,
      lightSpent: spent,
      walkRecovered: Number(walkRecovered.toFixed(2)),
      fightSpent,
      endMp: end.mp,
      fights,
      screen: state.screen,
    });
    expect(afterLight).toBe(startMp - 2);
    expect(fights).toBeGreaterThan(0);
  });
});
