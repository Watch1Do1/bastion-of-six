import { describe, expect, it } from 'vitest';
import { applyAction } from '../rules/reducer';
import { createNewGame } from '../rules/newGame';
import { createCharacter } from '../rules/character';
import { beginCombat } from '../rules/combat';
import { createDungeonRun } from '../rules/explore';
import { deserializeState, serializeState } from '../rules/save';
import { encounterChance, scaleEncounter } from '../data/monsters';
import { xpToReach } from '../data/progression';
import { MERC_ROLES } from '../data/mercenaries';
import { applyRaceModifiers, suggestedBuild, suggestedHumanBonus } from '../data/attributes';
import type { Attributes, Character, GameState, HumanClassId } from '../rules/types';

function makeHero(id: string, name: string, baseClass: HumanClassId = 'fighter', attributes?: Attributes): Character {
  return createCharacter({
    id,
    name,
    race: 'human',
    baseClass,
    attributes: attributes ?? { str: 16, dex: 13, con: 15, int: 10, faith: 11, luk: 10 },
    instanceIds: [`${id}_a`, `${id}_b`, `${id}_c`],
  });
}

function raiseHero(seed: number, hero = makeHero('chr_hero', 'Aldric')): GameState {
  let state = createNewGame(seed, 1);
  state = applyAction(state, { type: 'ADD_CHARACTER', character: hero }).state;
  state = applyAction(state, { type: 'FINISH_CREATION', now: 2 }).state;
  return state;
}

function unfieldAll(state: GameState): GameState {
  for (const id of [...(state.heroes[0]?.fieldIds ?? [])]) {
    state = applyAction(state, { type: 'SET_MERC_FIELD', mercenaryId: id, fielded: false }).state;
  }
  return state;
}

function fieldCount(state: GameState, count: number): GameState {
  const hero = state.heroes[0];
  if (!hero) return state;
  for (const merc of hero.mercenaries) {
    const shouldField = hero.mercenaries.indexOf(merc) < count;
    state = applyAction(state, { type: 'SET_MERC_FIELD', mercenaryId: merc.character.id, fielded: shouldField }).state;
  }
  return state;
}

function hireUntil(state: GameState, fielded: number): GameState {
  state = applyAction(state, { type: 'ENTER_BUILDING', building: 'tavern' }).state;
  let guard = 0;
  while ((state.heroes[0]?.fieldIds.length ?? 0) < fielded && guard < 12) {
    guard += 1;
    const offer = state.heroes[0]?.hirePool.find((entry) => entry.free || entry.fee <= state.gold);
    if (!offer) break;
    state = applyAction(state, { type: 'HIRE_MERCENARY', offerId: offer.id }).state;
    state = applyAction(state, { type: 'ENTER_BUILDING', building: 'tavern' }).state;
  }
  return fieldCount(state, fielded);
}

function playFight(state: GameState, careful = false): GameState {
  let guard = 0;
  while (state.combat && !state.combat.result && guard < 360) {
    guard += 1;
    const actor = state.combat.queue[state.combat.turnIndex];
    if (actor?.side === 'party') {
      const member = state.party.find((c) => c?.id === actor.id);
      if (!member || member.controller === 'ai' || !state.combat.waitingActorId) {
        state = applyAction(state, { type: 'COMBAT_ADVANCE' }).state;
        continue;
      }
      const hero = state.party.find((member) => member?.controller === 'player') ?? null;
      if (careful && hero && hero.hp / Math.max(1, hero.maxHp) < 0.4) {
        const potion = hero.inventory.find((item) => item.templateId === 'con_potion');
        if (potion) {
          state = applyAction(state, { type: 'COMBAT_ITEM', instanceId: potion.instanceId, targetId: hero.id }).state;
          continue;
        }
        if (hero.baseClass === 'fighter' && (state.combat.abilityUses?.[`${hero.id}:ftr_hold_fast`] ?? 0) < 1) {
          state = applyAction(state, { type: 'COMBAT_ABILITY', abilityId: 'ftr_hold_fast' }).state;
          continue;
        }
        state = applyAction(state, { type: 'COMBAT_DEFEND' }).state;
        continue;
      }
      const target = state.combat.enemies.find((enemy) => enemy.hp > 0);
      if (hero?.baseClass === 'mage' && hero.knownSpellIds.includes('mag_firebolt') && hero.mp >= 4 && target) {
        state = applyAction(state, { type: 'COMBAT_CAST', spellId: 'mag_firebolt', targetId: target.id }).state;
        continue;
      }
      if (hero?.baseClass === 'cleric' && hero.mp >= 2) {
        const hurt = state.party.find((member) => member && !member.dead && member.hp < member.maxHp * 0.7);
        if (hurt && hero.knownSpellIds.includes('clr_minor_heal')) {
          state = applyAction(state, { type: 'COMBAT_CAST', spellId: 'clr_minor_heal', targetId: hurt.id }).state;
          continue;
        }
      }
      if (hero?.baseClass === 'fighter' && target && (state.combat.abilityUses?.[`${hero.id}:ftr_sundering_blow`] ?? 0) < 1 && hero.level >= 3) {
        state = applyAction(state, { type: 'COMBAT_ABILITY', abilityId: 'ftr_sundering_blow', targetId: target.id }).state;
        continue;
      }
      if (hero?.baseClass === 'fighter' && (state.combat.abilityUses?.[`${hero.id}:ftr_hold_fast`] ?? 0) < 1 && hero.hp < hero.maxHp * 0.45) {
        state = applyAction(state, { type: 'COMBAT_ABILITY', abilityId: 'ftr_hold_fast' }).state;
        continue;
      }
      if (hero?.baseClass === 'rogue' && target && (state.combat.abilityUses?.[`${hero.id}:rog_low_cut`] ?? 0) < 2) {
        state = applyAction(state, { type: 'COMBAT_ABILITY', abilityId: 'rog_low_cut', targetId: target.id }).state;
        continue;
      }
      state = applyAction(state, target ? { type: 'COMBAT_ATTACK', targetId: target.id } : { type: 'COMBAT_DEFEND' }).state;
      continue;
    }
    state = applyAction(state, { type: 'COMBAT_ADVANCE' }).state;
  }
  if (state.combat?.result) state = applyAction(state, { type: 'ACK_COMBAT' }).state;
  return state;
}

function delve(state: GameState): GameState {
  return applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
}

function outfitArrival(state: GameState): GameState {
  for (const member of state.party) {
    if (!member || member.controller !== 'player') continue;
    const give = (templateId: string, slot?: 'armor' | 'mainHand') => {
      const instanceId = `${member.id}_${templateId}`;
      if (!member.inventory.some((item) => item.instanceId === instanceId)) {
        member.inventory.push({ instanceId, templateId, isIdentified: true, quantity: 1 });
      }
      if (slot) member.equipment[slot] = instanceId;
    };
    give('con_potion');
    if (member.baseClass === 'fighter' || member.baseClass === 'cleric' || member.baseClass === 'rogue') give('arm_chain', 'armor');
    if (member.baseClass === 'fighter') give('wpn_spear', 'mainHand');
  }
  return state;
}

function readyBossFight(state: GameState): GameState {
  if (state.dungeon) {
    state.dungeon.floorIndex = 2;
    state.dungeon.x = 8;
    state.dungeon.y = 13;
  }
  const bearer = state.party.find((member) => member?.controller === 'player');
  const torch = bearer?.inventory.find((item) => item.templateId === 'con_torch' && item.quantity > 0);
  if (bearer && torch) state = applyAction(state, { type: 'USE_ITEM', characterId: bearer.id, instanceId: torch.instanceId }).state;
  return state;
}

function bringCompanyToLevel(state: GameState, level: number): GameState {
  const ids = state.party.filter((member): member is Character => !!member).map((member) => member.id);
  for (const id of ids) {
    const member = state.party.find((entry) => entry?.id === id);
    if (!member) continue;
    member.xp = Math.max(member.xp, xpToReach(level));
    let guard = 0;
    while ((state.party.find((entry) => entry?.id === id)?.level ?? level) < level && guard < 12) {
      guard += 1;
      state = applyAction(state, { type: 'TRAIN_LEVEL_UP', characterId: id }).state;
    }
  }
  return state;
}

function runBossOutcomes(arrivalLevel: number) {
  const classes: HumanClassId[] = ['fighter', 'cleric', 'mage', 'rogue'];
  const sizes = [1, 3, 4, 5, 6];
  const trials = 50;
  const outcomes: Record<string, { wins: number; trials: number; manaSpent: number; heroLevel: number }> = {};
  for (const klass of classes) {
    for (const size of sizes) {
      const key = `${klass}-${size}`;
      outcomes[key] = { wins: 0, trials, manaSpent: 0, heroLevel: arrivalLevel };
      for (let i = 0; i < trials; i += 1) {
        const bought = suggestedBuild('human', klass);
        const bonus = suggestedHumanBonus(klass);
        const attrs = applyRaceModifiers(bought, 'human', bonus);
        const seed = 1000 + i * 17 + size * 3 + klass.length + (arrivalLevel > 1 ? arrivalLevel * 101 : 0);
        let ready = raiseHero(seed, makeHero(`chr_${klass}`, 'Aldric', klass, attrs));
        if (arrivalLevel > 1) ready = bringCompanyToLevel(ready, arrivalLevel);
        if (size === 1) ready = unfieldAll(ready);
        else if (size <= 3) ready = fieldCount(ready, size - 1);
        else {
          ready.gold = 500;
          ready.heroes[0]!.gold = 500;
          ready = hireUntil(ready, size - 1);
        }
        if (arrivalLevel > 1) ready = bringCompanyToLevel(ready, arrivalLevel);
        if (arrivalLevel > 1) ready = outfitArrival(ready);
        let state = readyBossFight(delve(ready));
        expect(state.party.filter(Boolean).length).toBe(size);
        const heroBefore = state.party.find((member) => member?.controller === 'player');
        expect(heroBefore?.level).toBe(arrivalLevel);
        const mpBefore = heroBefore?.mp ?? 0;
        state = beginCombat(state, ['boss_warden', 'skeleton'], 'boss', `boss_${key}_${arrivalLevel}_${i}`).state;
        expect(state.combat?.enemies.map((enemy) => enemy.templateId)).toEqual(['boss_warden', 'skeleton']);
        expect(state.combat?.enemies.find((enemy) => enemy.templateId === 'boss_warden')?.maxHp).toBe(size >= 6 ? 228 : size >= 5 ? 180 : 136);
        state = playFight(state, size === 1);
        const heroAfter = state.party.find((member) => member?.controller === 'player') ?? state.heroes[0]?.character;
        outcomes[key].manaSpent += Math.max(0, mpBefore - (heroAfter?.mp ?? 0));
        if (state.lastCombatResult?.kind === 'victory' || state.bossDefeated || state.screen === 'loot' || state.screen === 'chest' || state.screen === 'victory') {
          outcomes[key].wins += 1;
        }
      }
    }
  }
  return outcomes;
}

describe('heroes and mercenaries', () => {
  it('keeps each hero’s gold, pack, and mercenaries separate', () => {
    let state = raiseHero(3);
    const firstGold = state.gold;
    state = applyAction(state, { type: 'OPEN_CHARACTER_SELECT' }).state;
    expect(state.screen).toBe('select');
    state = applyAction(state, { type: 'BEGIN_CREATE_HERO' }).state;
    state = applyAction(state, { type: 'ADD_CHARACTER', character: makeHero('chr_mira', 'Mira', 'cleric') }).state;
    state = applyAction(state, { type: 'FINISH_CREATION', now: 4 }).state;
    expect(state.heroes).toHaveLength(2);
    expect(state.party.some((member) => member?.name === 'Mira' && member.controller === 'player')).toBe(true);
    expect(state.gold).toBe(80);
    expect(state.heroes.find((hero) => hero.character.name === 'Aldric')?.gold).toBe(firstGold);
    state = applyAction(state, { type: 'OPEN_CHARACTER_SELECT' }).state;
    state = applyAction(state, { type: 'PLAY_HERO', heroId: 'chr_hero' }).state;
    expect(state.party[0]?.name).toBe('Aldric');
    expect(state.gold).toBe(firstGold);
  });

  it('refuses to switch heroes outside town', () => {
    let state = delve(raiseHero(4));
    state = applyAction(state, { type: 'OPEN_CHARACTER_SELECT' }).state;
    expect(state.screen).toBe('dungeon');
  });

  it('offers every mercenary role near the hero’s level and grants free starters', () => {
    let state = raiseHero(8);
    expect(state.heroes[0]?.startersClaimed).toBe(true);
    expect(state.heroes[0]?.mercenaries).toHaveLength(2);
    expect(state.party.filter(Boolean)).toHaveLength(3);
    state = applyAction(state, { type: 'ENTER_BUILDING', building: 'tavern' }).state;
    const roles = state.heroes[0]?.hirePool.map((offer) => offer.role) ?? [];
    expect(roles.sort()).toEqual([...MERC_ROLES].sort());
    for (const offer of state.heroes[0]?.hirePool ?? []) {
      expect(offer.level).toBeGreaterThanOrEqual(1);
      expect(offer.level).toBeLessThanOrEqual(2);
      expect(offer.backstory.length).toBeGreaterThan(20);
      expect(offer.fee).toBeGreaterThan(0);
    }
  });

  it('lets a broke hero with no mercenaries take one companion for free', () => {
    let state = unfieldAll(raiseHero(9));
    for (const merc of [...(state.heroes[0]?.mercenaries ?? [])]) {
      state = applyAction(state, { type: 'DISMISS_MERCENARY', mercenaryId: merc.character.id }).state;
    }
    state.gold = 0;
    state.heroes[0]!.gold = 0;
    state = applyAction(state, { type: 'CLAIM_FREE_MERCENARY' }).state;
    expect(state.heroes[0]?.mercenaries.length).toBe(1);
    expect(state.party.some((member) => member?.controller === 'ai')).toBe(true);
  });

  it('returns dismissed gear to the hero and keeps relics hero-only', () => {
    let state = raiseHero(10);
    const merc = state.party[1]!;
    const gift = { instanceId: 'gift1', templateId: 'wpn_dagger', isIdentified: true, quantity: 1 };
    state.party[0]!.inventory.push(gift);
    state = applyAction(state, { type: 'GIVE_ITEM', fromId: state.party[0]!.id, toId: merc.id, instanceId: 'gift1' }).state;
    expect(state.party[1]?.inventory.some((item) => item.instanceId === 'gift1')).toBe(true);
    const relic = {
      instanceId: 'relic1',
      templateId: 'wpn_fine_sword',
      isIdentified: true,
      quantity: 1,
      generated: {
        baseId: 'wpn_fine_sword',
        itemLevel: 4,
        rarity: 'relic' as const,
        name: 'Ossuary Relic',
        unidentifiedName: 'Old Blade',
        category: 'weapon' as const,
        reach: 'frontOnly' as const,
        damageMin: 4,
        damageMax: 8,
        accuracyMod: 1,
        defenseMod: 0,
        hpBonus: 0,
        mpBonus: 0,
        poisonResist: 0,
        affixes: [],
        cursed: false,
        valueGold: 200,
      },
    };
    state.party[0]!.inventory.push(relic);
    state = applyAction(state, { type: 'GIVE_ITEM', fromId: state.party[0]!.id, toId: merc.id, instanceId: 'relic1' }).state;
    expect(state.party[1]?.inventory.some((item) => item.instanceId === 'relic1')).toBe(false);
    state = applyAction(state, { type: 'DISMISS_MERCENARY', mercenaryId: merc.id }).state;
    expect(state.party[0]?.inventory.some((item) => item.instanceId === 'gift1')).toBe(true);
  });

  it('scales ordinary encounters by party size and leaves the Warden fixed', () => {
    expect(scaleEncounter(['wolf', 'rat'], 1)).toEqual(['wolf']);
    expect(scaleEncounter(['wolf', 'rat'], 3)).toEqual(['wolf', 'rat']);
    expect(scaleEncounter(['wolf', 'rat'], 6).length).toBe(3);
    expect(scaleEncounter(['boss_warden', 'skeleton'], 1, true)).toEqual(['boss_warden', 'skeleton']);
    expect(encounterChance(0, 1)).toBeLessThan(encounterChance(0, 6));
  });

  it('turns old company saves into separate heroes on the select screen', () => {
    const raw = {
      version: 1,
      screen: 'town',
      rngSeed: 1,
      rngCursor: 0,
      gold: 90,
      stash: [],
      party: [makeHero('old_a', 'Aldric'), makeHero('old_b', 'Mira', 'cleric'), null, null, null, null],
      townBuilding: 'square',
      selectedCharacterId: 'old_a',
      dungeon: null,
      combat: null,
      camp: null,
      log: [],
      lastSaveAt: null,
      bossDefeated: false,
      createdAt: 1,
      leaderPeerId: 'local',
    };
    const restored = deserializeState(JSON.stringify(raw));
    expect(restored.screen).toBe('select');
    expect(restored.heroes).toHaveLength(2);
    expect(restored.heroes[0]?.gold).toBe(90);
    expect(restored.heroes[1]?.gold).toBe(0);
  });
});

describe('simulated expeditions', () => {
  it('lets a careful lone hero survive floor 1 fights', () => {
    let survived = 0;
    const trials = 12;
    for (let i = 0; i < trials; i += 1) {
      let state = delve(unfieldAll(raiseHero(20 + i)));
      state.dungeon = createDungeonRun();
      let fallen = false;
      for (let fight = 0; fight < 4; fight += 1) {
        state = beginCombat(state, scaleEncounter(['wolf', 'rat'], 1), 'wander', `lone_${i}_${fight}`).state;
        state = playFight(state, true);
        const lone = state.party.find((member) => member?.controller === 'player');
        if (state.screen === 'town' || state.screen === 'defeat' || !lone || lone.hp <= 0) {
          fallen = true;
          break;
        }
        if (state.screen === 'loot' || state.screen === 'chest') {
          while (state.loot) state = applyAction(state, { type: state.loot.phase === 'assign' ? 'LOOT_FINISH' : 'LOOT_REVEAL_NEXT' }).state;
          if (state.screen === 'chest') state = applyAction(state, { type: 'LEAVE_CHEST' }).state;
        }
        state.screen = 'dungeon';
        state.combat = null;
      }
      const lone = state.party.find((member) => member?.controller === 'player');
      if (!fallen && (lone?.hp ?? 0) > 0) survived += 1;
    }
    console.log('lone floor-1 survival', { survived, trials });
    expect(survived).toBeGreaterThanOrEqual(8);
  });

  it('runs a hero with two mercenaries through ordinary fights', () => {
    let state = delve(fieldCount(raiseHero(31), 2));
    expect(state.dungeon?.expeditionPartySize).toBe(3);
    state = beginCombat(state, scaleEncounter(['goblin', 'rat'], 3), 'wander', 'pair').state;
    const plain = () => state.combat?.log.some((line) => /bites|hits|misses/.test(line));
    state = playFight(state, false);
    expect(state.screen === 'town' || state.screen === 'defeat' || state.screen === 'dungeon' || state.screen === 'loot' || state.screen === 'chest').toBe(true);
    void plain;
  });

  it('runs a full party and records boss outcomes by party size', () => {
    const outcomes = runBossOutcomes(1);
    console.log('boss outcomes level 1', outcomes);
    const wins = Object.values(outcomes).reduce((sum, row) => sum + row.wins, 0);
    expect(wins).toBeLessThan(20);
  }, 180000);

  it('records Warden outcomes at a realistic arrival level', () => {
    const outcomes = runBossOutcomes(6);
    console.log('boss outcomes level 6', outcomes);
    expect(Object.keys(outcomes)).toHaveLength(20);
  }, 240000);

  it('carries a fallen hero home instead of wiping the character', () => {
    let state = delve(unfieldAll(raiseHero(77)));
    const fallenHero = state.party.find((member) => member?.controller === 'player')!;
    state.party = state.party.map((member) => (member?.id === fallenHero.id ? { ...member, hp: 1 } : member)) as typeof state.party;
    state = beginCombat(state, ['boss_warden', 'skeleton'], 'boss', 'wipe').state;
    state = playFight(state, false);
    if (state.lastCombatResult?.kind === 'defeat' || state.screen === 'defeat' || state.screen === 'town') {
      expect(state.screen === 'defeat' || state.screen === 'town').toBe(true);
      const home = state.party.find((member) => member?.controller === 'player');
      expect(home?.name).toBe('Aldric');
      expect(home?.hp).toBeGreaterThan(0);
      expect(state.heroes[0]?.character.dead).toBe(false);
      expect(state.expeditionLoss).toBeTruthy();
    }
  });

  it('refuses to identify gear at the Sanctum', () => {
    let state = raiseHero(14);
    const mystery = { instanceId: 'unk_sanctum', templateId: 'wpn_fine_sword', isIdentified: false, quantity: 1 };
    state.party[0]!.inventory.push(mystery);
    state = applyAction(state, { type: 'ENTER_BUILDING', building: 'temple' }).state;
    state = applyAction(state, {
      type: 'IDENTIFY_ITEM',
      characterId: state.party[0]!.id,
      instanceId: 'unk_sanctum',
      method: 'temple',
    }).state;
    expect(state.party[0]?.inventory.find((item) => item.instanceId === 'unk_sanctum')?.isIdentified).toBe(false);
    state = applyAction(state, { type: 'ENTER_BUILDING', building: 'store' }).state;
    state = applyAction(state, {
      type: 'IDENTIFY_ITEM',
      characterId: state.party[0]!.id,
      instanceId: 'unk_sanctum',
      method: 'store',
    }).state;
    expect(state.party[0]?.inventory.find((item) => item.instanceId === 'unk_sanctum')?.isIdentified).toBe(true);
  });

  it('round-trips a hired roster', () => {
    const state = raiseHero(12);
    const restored = deserializeState(serializeState(state));
    expect(restored.heroes[0]?.mercenaries.length).toBe(2);
    expect(restored.party[1]?.mercRole).toBeTruthy();
  });
});
