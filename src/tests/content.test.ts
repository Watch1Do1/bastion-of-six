import { describe, expect, it } from 'vitest';
import { LEARNABLE_LISTS, SPELLS, playableSpells, spellsForLearner } from '../data/spells';
import { FLOOR_WANDER, MONSTERS, playableMonsters, scaleEncounter } from '../data/monsters';
import { LOOT_TABLES, combatLootTable, lootTable } from '../data/loot';
import { applyAction } from '../rules/reducer';
import { createNewGame } from '../rules/newGame';
import { createCharacter, knownSpellsFor } from '../rules/character';
import { beginCombat } from '../rules/combat';
import { createDungeonRun } from '../rules/explore';
import { generateGear, itemIsGear, resolveItem } from '../rules/gear';
import { chestHeldItems, prepareCombatSpoils, rollLootContents } from '../rules/loot';
import type { RngState } from '../rules/rng';

function createRng(seed: number): RngState {
  return { seed, cursor: 0 };
}
import { xpToReach } from '../data/progression';
import { characterAccuracy } from '../rules/derived';
import type { Character, GameState } from '../rules/types';

function hero(partial: Partial<Character> & Pick<Character, 'id' | 'name' | 'race'> & { baseClass?: Character['baseClass']; discipline?: Character['disciplines'][number] }): Character {
  return createCharacter({
    id: partial.id,
    name: partial.name,
    race: partial.race,
    baseClass: partial.baseClass,
    discipline: partial.discipline,
    attributes: { str: 14, dex: 14, con: 14, int: 16, faith: 16, luk: 10 },
    instanceIds: [`${partial.id}_a`, `${partial.id}_b`, `${partial.id}_c`],
  });
}

function fightState(members: Character[], seed = 11): GameState {
  let state = createNewGame(seed, 1);
  for (const member of members) state = applyAction(state, { type: 'ADD_CHARACTER', character: member }).state;
  state = applyAction(state, { type: 'FINISH_CREATION', now: 2 }).state;
  state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
  state.dungeon = createDungeonRun();
  return state;
}

function castNow(state: GameState, casterId: string, spellId: string, targetId?: string): GameState {
  state.selectedCharacterId = casterId;
  let guard = 0;
  while (state.combat && !state.combat.result && guard < 16) {
    const actor = state.combat.queue[state.combat.turnIndex];
    if (actor?.side === 'party' && actor.id === casterId && state.combat.waitingActorId === casterId) {
      return applyAction(state, { type: 'COMBAT_CAST', spellId, targetId, slotA: 0, slotB: 1 }).state;
    }
    if (actor?.side === 'party' && actor.id === casterId) {
      state = applyAction(state, { type: 'COMBAT_ADVANCE' }).state;
      guard += 1;
      continue;
    }
    if (actor?.side === 'party') {
      const member = state.party.find((c) => c?.id === actor.id);
      state = applyAction(state, member?.controller === 'ai' ? { type: 'COMBAT_ADVANCE' } : { type: 'COMBAT_DEFEND' }).state;
      guard += 1;
      continue;
    }
    state = applyAction(state, { type: 'COMBAT_ADVANCE' }).state;
    guard += 1;
  }
  return state;
}

describe('spell lists', () => {
  it('ships about 40 to 50 working spells, balanced across the five lists', () => {
    const playable = playableSpells();
    expect(playable.length).toBeGreaterThanOrEqual(40);
    expect(playable.length).toBeLessThanOrEqual(50);
    for (const learner of LEARNABLE_LISTS) {
      const list = spellsForLearner(learner);
      expect(list.length).toBeGreaterThanOrEqual(8);
      expect(list.length).toBeLessThanOrEqual(learner === 'cleric' ? 11 : 10);
      expect(list.every((spell) => spell.effectKinds.length > 0 && spell.effects.length > 0)).toBe(true);
    }
    expect(SPELLS.pal_lay_hands.promotionOnly).toBe(true);
    expect(spellsForLearner('mage').some((spell) => spell.school === 'aether')).toBe(false);
    expect(spellsForLearner('aether').some((spell) => spell.school === 'arcane')).toBe(false);
  });

  it('unlocks later spells by level and keeps starters', () => {
    const mage = hero({ id: 'm', name: 'Soren', race: 'human', baseClass: 'mage' });
    expect(mage.knownSpellIds).toEqual(expect.arrayContaining(['mag_light', 'mag_firebolt', 'mag_identify']));
    expect(mage.knownSpellIds).not.toContain('mag_stonebind');
    const grown = knownSpellsFor({ ...mage, level: 5 });
    expect(grown).toEqual(expect.arrayContaining(['mag_frostbind', 'mag_ember_sweep', 'mag_drowse', 'mag_continual_light', 'mag_stonebind']));
    const verdant = hero({ id: 'v', name: 'Lyra', race: 'elf', discipline: 'verdant' });
    expect(knownSpellsFor({ ...verdant, level: 4 })).toContain('ver_grove');
  });
});

describe('spell effects', () => {
  it('lets Ember Sweep damage every living foe', () => {
    const mage = hero({ id: 'chr_m', name: 'Soren', race: 'human', baseClass: 'mage' });
    mage.level = 3;
    mage.knownSpellIds = knownSpellsFor(mage);
    mage.mp = 30;
    mage.maxMp = 30;
    let state = fightState([mage], 4);
    state = beginCombat(state, ['rat', 'goblin'], 'wander', 'sweep').state;
    const before = state.combat!.enemies.map((e) => e.hp);
    state = castNow(state, 'chr_m', 'mag_ember_sweep');
    const after = state.combat?.enemies.map((e) => e.hp) ?? [0, 0];
    expect(after[0] + after[1]).toBeLessThan(before[0] + before[1]);
    expect(state.combat?.log.some((line) => line.includes('Ember Sweep'))).toBe(true);
  });

  it('puts a living foe to sleep and lets undead shrug it off', () => {
    const mage = hero({ id: 'chr_m', name: 'Soren', race: 'human', baseClass: 'mage' });
    mage.knownSpellIds = [...mage.knownSpellIds, 'mag_drowse'];
    mage.mp = 20;
    let state = fightState([mage], 8);
    state = beginCombat(state, ['goblin'], 'wander', 'sleep').state;
    const goblin = state.combat!.enemies[0].id;
    state = castNow(state, 'chr_m', 'mag_drowse', goblin);
    expect(state.combat?.enemies[0].statuses.some((s) => s.id === 'sleep') || state.combat?.log.some((line) => line.includes('asleep'))).toBe(true);

    let undead = fightState([mage], 9);
    undead = beginCombat(undead, ['skeleton'], 'wander', 'sleep_undead').state;
    undead = castNow(undead, 'chr_m', 'mag_drowse', undead.combat!.enemies[0].id);
    expect(undead.combat?.log.some((line) => line.includes('shrugs off sleep'))).toBe(true);
  });

  it('mends the company and marks traps from exploration casts', () => {
    const cleric = hero({ id: 'chr_c', name: 'Mira', race: 'human', baseClass: 'cleric' });
    cleric.level = 4;
    cleric.knownSpellIds = knownSpellsFor(cleric);
    cleric.mp = 30;
    cleric.hp = 4;
    let state = fightState([cleric], 5);
    state = beginCombat(state, ['rat'], 'wander', 'mend').state;
    state = castNow(state, 'chr_c', 'clr_mend_company', 'chr_c');
    expect(state.party[0]!.hp).toBeGreaterThan(4);

    const mage = hero({ id: 'chr_m', name: 'Soren', race: 'human', baseClass: 'mage' });
    mage.level = 2;
    mage.knownSpellIds = knownSpellsFor(mage);
    mage.mp = 20;
    let delve = fightState([mage], 6);
    delve = applyAction(delve, { type: 'CAST_EXPLORE', casterId: 'chr_m', spellId: 'mag_detect_traps' }).state;
    expect(delve.dungeon!.trapSenseUntilStep).toBeGreaterThanOrEqual(delve.dungeon!.steps);
  });

  it('makes holy harm hit undead harder than the living', () => {
    const cleric = hero({ id: 'chr_c', name: 'Mira', race: 'human', baseClass: 'cleric' });
    cleric.level = 3;
    cleric.knownSpellIds = knownSpellsFor(cleric);
    cleric.mp = 20;
    let living = fightState([cleric], 12);
    living = beginCombat(living, ['goblin'], 'wander', 'holy_live').state;
    living.combat!.enemies[0].hp = 40;
    living.combat!.enemies[0].maxHp = 40;
    living = castNow(living, 'chr_c', 'clr_smite', living.combat!.enemies[0].id);
    const livingLost = 40 - (living.combat?.enemies[0].hp ?? 40);

    let dead = fightState([cleric], 12);
    dead = beginCombat(dead, ['skeleton'], 'wander', 'holy_dead').state;
    dead.combat!.enemies[0].hp = 40;
    dead.combat!.enemies[0].maxHp = 40;
    dead = castNow(dead, 'chr_c', 'clr_smite', dead.combat!.enemies[0].id);
    const undeadLost = 40 - (dead.combat?.enemies[0].hp ?? 40);
    expect(undeadLost).toBeGreaterThan(livingLost);
  });
});

describe('monster traits', () => {
  it('ships 10 to 15 monster types across the four families', () => {
    const monsters = playableMonsters();
    expect(monsters.length).toBeGreaterThanOrEqual(10);
    expect(monsters.length).toBeLessThanOrEqual(15);
    const cats = new Set(monsters.map((m) => m.category));
    expect(cats.has('humanoid')).toBe(true);
    expect(cats.has('undead')).toBe(true);
    expect(cats.has('beast')).toBe(true);
    expect(cats.has('magical') || cats.has('constructed')).toBe(true);
    expect(FLOOR_WANDER[0].flat()).toEqual(expect.arrayContaining(['rat', 'goblin', 'skeleton', 'wolf', 'bandit']));
    expect(FLOOR_WANDER[2].flat()).toEqual(expect.arrayContaining(['spider', 'plated', 'wisp', 'cultist']));
    expect(MONSTERS.spider.special).toBe('poison');
    expect(MONSTERS.skeleton.undead).toBe(true);
    expect(MONSTERS.cultist.special).toBe('bolt');
  });

  it('poisons from a spider and trims a large pack for a small party', () => {
    expect(scaleEncounter(['goblin', 'rat', 'rat'], 2)).toHaveLength(2);
    expect(scaleEncounter(['goblin', 'rat', 'rat'], 6)).toHaveLength(4);
    const fighter = hero({ id: 'chr_f', name: 'Aldric', race: 'human', baseClass: 'fighter' });
    let state = fightState([fighter], 2);
    state = beginCombat(state, ['spider'], 'wander', 'spider').state;
    state.combat!.enemies[0].accuracy = 20;
    let poisoned = false;
    for (let i = 0; i < 12 && state.combat && !state.combat.result; i++) {
      const actor = state.combat.queue[state.combat.turnIndex];
      if (actor?.side === 'party') {
        const member = state.party.find((c) => c?.id === actor.id);
        state = applyAction(
          state,
          member?.controller === 'ai' || !state.combat.waitingActorId ? { type: 'COMBAT_ADVANCE' } : { type: 'COMBAT_DEFEND' },
        ).state;
      } else {
        state = applyAction(state, { type: 'COMBAT_ADVANCE' }).state;
      }
      poisoned = !!state.party[0]?.statuses.some((s) => s.id === 'poison') || poisoned;
    }
    expect(poisoned || state.combat?.log.some((line) => line.includes('poison'))).toBe(true);
  });
});

describe('generated gear and drop rates', () => {
  it('rolls rarity, affixes, and tiny accuracy bonuses', () => {
    let rng = createRng(21);
    const rarities = new Set<string>();
    let rareName = '';
    for (let i = 0; i < 80; i++) {
      const made = generateGear(rng, { itemLevel: 4, forceRarity: i % 5 === 0 ? 'rare' : undefined });
      rng = made.rng;
      rarities.add(made.gear.rarity);
      expect(made.gear.accuracyMod).toBeLessThanOrEqual(2);
      if (made.gear.rarity === 'rare') {
        expect(made.gear.affixes.length).toBeGreaterThanOrEqual(2);
        rareName = made.gear.name;
      }
    }
    expect(rarities.has('rare')).toBe(true);
    expect(rareName.split(' ').length).toBeGreaterThan(1);
    const relic = generateGear(createRng(3), { itemLevel: 5, forceRarity: 'relic' });
    expect(relic.gear.rarity).toBe('relic');
    expect(resolveItem({ instanceId: 'r', templateId: relic.templateId, isIdentified: true, quantity: 1, generated: relic.gear }).lore).toBeTruthy();
  });

  it('yields about one ordinary-fight piece every 5 to 7 fights, with drought and early-find protection', () => {
    const runs = 200;
    const fightsPerRun = 24;
    let fights = 0;
    let gearFights = 0;
    let longestDrought = 0;
    let lateFirstFind = 0;
    let rarePlus = 0;
    let gearPieces = 0;
    let fightsWithoutGear = 0;
    for (let seed = 1; seed <= runs; seed++) {
      let state = fightState([hero({ id: 'chr_f', name: 'Aldric', race: 'human', baseClass: 'fighter' })], seed * 17);
      let drought = 0;
      let firstFind: number | null = null;
      for (let fight = 0; fight < fightsPerRun; fight++) {
        const floor = Math.min(2, Math.floor(fight / 8));
        state.dungeon!.floorIndex = floor;
        const group = FLOOR_WANDER[floor][fight % FLOOR_WANDER[floor].length];
        state = beginCombat(state, group, 'wander', `drop_${seed}_${fight}`).state;
        for (const enemy of state.combat!.enemies) enemy.hp = 0;
        state.combat!.result = {
          kind: 'victory',
          xpEach: 1,
          xpTotal: 1,
          gold: 0,
          coffer: false,
          fallenEnemies: state.combat!.enemies.map((enemy) => enemy.name),
          fallenAllies: [],
        };
        prepareCombatSpoils(state);
        const items = (state.chest ? chestHeldItems(state.chest) : null) ?? state.loot?.items ?? [];
        const gear = items.filter(itemIsGear);
        fights += 1;
        if (gear.length) {
          gearFights += 1;
          drought = 0;
          if (firstFind == null) firstFind = fight + 1;
          for (const item of gear) {
            gearPieces += 1;
            const rarity = resolveItem(item).rarity;
            if (rarity === 'rare' || rarity === 'relic') rarePlus += 1;
          }
        } else {
          fightsWithoutGear += 1;
          drought += 1;
          longestDrought = Math.max(longestDrought, drought);
        }
        state.chest = null;
        state.loot = null;
        state.combat = null;
        state.screen = 'dungeon';
      }
      if (firstFind == null || firstFind > 3) lateFirstFind += 1;
    }
    const fightsPerPiece = fights / gearFights;
    expect(fightsPerPiece).toBeGreaterThanOrEqual(5);
    expect(fightsPerPiece).toBeLessThanOrEqual(7);
    expect(longestDrought).toBeLessThanOrEqual(10);
    expect(lateFirstFind).toBe(0);
    expect(fightsWithoutGear / fights).toBeGreaterThan(0.7);
    expect(rarePlus / gearPieces).toBeLessThan(0.2);
    expect(combatLootTable(0, 'beast', false).gearChance).toBeLessThan(0.2);
    expect(LOOT_TABLES.some((table) => table.id === 'chest_f1' && table.gearChance >= 0.6)).toBe(true);
  });

  it('keeps room chests as a strong gear source and always gives the boss a good piece', () => {
    let chestGear = 0;
    let rng = createRng(99);
    for (let i = 0; i < 240; i++) {
      const rolled = rollLootContents(rng, lootTable('chest_f1'));
      rng = rolled.rng;
      if (rolled.items.some(itemIsGear)) chestGear += 1;
    }
    expect(chestGear / 240).toBeGreaterThan(0.7);

    for (let seed = 1; seed <= 40; seed++) {
      let state = fightState([hero({ id: 'chr_f', name: 'Aldric', race: 'human', baseClass: 'fighter' })], seed * 31);
      state = beginCombat(state, ['boss_warden'], 'boss', `boss_${seed}`).state;
      state.combat!.enemies[0].hp = 0;
      state.combat!.result = {
        kind: 'victory',
        xpEach: 1,
        xpTotal: 1,
        gold: 0,
        coffer: false,
        fallenEnemies: ['Warden of the Ossuary'],
        fallenAllies: [],
      };
      prepareCombatSpoils(state);
      const items = state.chest ? chestHeldItems(state.chest) : [];
      const gear = items.filter(itemIsGear);
      expect(state.combat?.result?.coffer).toBe(true);
      expect(gear.length).toBeGreaterThan(0);
      expect(gear.some((item) => resolveItem(item).rarity !== 'common')).toBe(true);
    }
  });

  it('does not let generated accuracy shove a starter fighter out of the hit band by itself', () => {
    const fighter = hero({ id: 'chr_f', name: 'Aldric', race: 'human', baseClass: 'fighter' });
    const before = Math.round(characterAccuracy(fighter));
    const made = generateGear(createRng(9), { itemLevel: 3, category: 'weapon', forceRarity: 'rare' });
    fighter.inventory.push({
      instanceId: 'gen1',
      templateId: made.templateId,
      isIdentified: true,
      quantity: 1,
      generated: made.gear,
    });
    fighter.equipment.mainHand = 'gen1';
    expect(Math.abs(Math.round(characterAccuracy(fighter)) - before)).toBeLessThanOrEqual(2);
  });
});

describe('progression sanity', () => {
  it('lets a three-floor delve reach a level where later spells appear', () => {
    const fights = 24;
    const xpEach = 22 * fights;
    let level = 1;
    while (xpToReach(level + 1) <= xpEach && level < 9) level += 1;
    expect(level).toBeGreaterThanOrEqual(4);
    expect(level).toBeLessThanOrEqual(6);
    const mage = hero({ id: 'm', name: 'Soren', race: 'human', baseClass: 'mage' });
    expect(knownSpellsFor({ ...mage, level }).length).toBeGreaterThan(mage.knownSpellIds.length);
  });

  it('simulates wander loot and XP for a short delve', () => {
    let state = fightState([hero({ id: 'chr_f', name: 'Aldric', race: 'human', baseClass: 'fighter' })], 44);
    let gear = 0;
    let xp = 0;
    for (let floor = 0; floor < 3; floor++) {
      state.dungeon!.floorIndex = floor;
      for (let fight = 0; fight < 8; fight++) {
        xp += 18 + floor * 8;
        state = beginCombat(state, ['goblin'], 'wander', `delve_${floor}_${fight}`).state;
        state.combat!.enemies[0].hp = 0;
        state.combat!.result = {
          kind: 'victory',
          xpEach: 1,
          xpTotal: 1,
          gold: 0,
          coffer: false,
          fallenEnemies: ['Goblin Scout'],
          fallenAllies: [],
        };
        prepareCombatSpoils(state);
        const items = (state.chest ? chestHeldItems(state.chest) : null) ?? state.loot?.items ?? [];
        if (items.some(itemIsGear)) gear += 1;
        state.chest = null;
        state.loot = null;
        state.combat = null;
        state.screen = 'dungeon';
      }
    }
    expect(xp).toBeGreaterThan(200);
    expect(gear).toBeGreaterThanOrEqual(3);
    expect(gear).toBeLessThanOrEqual(8);
  });
});
