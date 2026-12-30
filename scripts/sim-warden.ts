/**
 * Level-6 Warden simulation.
 *
 * Each cell is one hero calling, at the given party size, fought  in the Warden's room with a lit torch.
 * Arrival gear: a potion for the hero; Chain Shirt for Fighter, Cleric, and Rogue; Spear for the Fighter.
 * Mercenaries keep their own gear and are raised to the hero's level.
 *
 * Party of 1 unfields the two starting mercenaries.
 * Party of 3 fields those two starters.
 * Parties of 4 to 6 hire from the Flagon. Entering the tavern refreshes the board, and the sim
 * always takes the first offer, which is a Guardian. Extra seats are therefore Guardians.
 *
 * Usage: npm run sim:warden -- 6 100
 */
import { applyAction } from '../src/rules/reducer';
import { createNewGame } from '../src/rules/newGame';
import { createCharacter } from '../src/rules/character';
import { beginCombat } from '../src/rules/combat';
import { xpToReach } from '../src/data/progression';
import { applyRaceModifiers, suggestedBuild, suggestedHumanBonus } from '../src/data/attributes';
import type { Character, DisciplineId, GameState, HumanClassId } from '../src/rules/types';

type Archetype =
  | { key: string; race: 'human'; baseClass: HumanClassId }
  | { key: string; race: 'elf'; discipline: DisciplineId };

const ARCHETYPES: Archetype[] = [
  { key: 'fighter', race: 'human', baseClass: 'fighter' },
  { key: 'cleric', race: 'human', baseClass: 'cleric' },
  { key: 'mage', race: 'human', baseClass: 'mage' },
  { key: 'rogue', race: 'human', baseClass: 'rogue' },
  { key: 'aether', race: 'elf', discipline: 'aether' },
  { key: 'verdant', race: 'elf', discipline: 'verdant' },
  { key: 'umbral', race: 'elf', discipline: 'umbral' },
];

function makeHero(arch: Archetype): Character {
  if (arch.race === 'elf') {
    const bought = suggestedBuild('elf', undefined, arch.discipline);
    return createCharacter({
      id: `chr_${arch.key}`,
      name: 'Aldric',
      race: 'elf',
      discipline: arch.discipline,
      attributes: applyRaceModifiers(bought, 'elf'),
      instanceIds: [`chr_${arch.key}_a`, `chr_${arch.key}_b`, `chr_${arch.key}_c`],
    });
  }
  const bought = suggestedBuild('human', arch.baseClass);
  return createCharacter({
    id: `chr_${arch.key}`,
    name: 'Aldric',
    race: 'human',
    baseClass: arch.baseClass,
    attributes: applyRaceModifiers(bought, 'human', suggestedHumanBonus(arch.baseClass)),
    instanceIds: [`chr_${arch.key}_a`, `chr_${arch.key}_b`, `chr_${arch.key}_c`],
  });
}

function raiseHero(seed: number, hero: Character): GameState {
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

function giveItem(character: Character, templateId: string, slot?: 'armor' | 'mainHand') {
  const instanceId = `${character.id}_${templateId}`;
  if (!character.inventory.some((item) => item.instanceId === instanceId)) {
    character.inventory.push({ instanceId, templateId, isIdentified: true, quantity: 1 });
  }
  if (slot) character.equipment[slot] = instanceId;
}

function outfitTypical(state: GameState, level: number): GameState {
  if (level < 5) {
    for (const member of state.party) {
      if (!member) continue;
      giveItem(member, 'con_potion');
    }
    return state;
  }
  for (const member of state.party) {
    if (!member || member.controller !== 'player') continue;
    giveItem(member, 'con_potion');
    if (member.baseClass === 'fighter' || member.baseClass === 'cleric' || member.baseClass === 'rogue') {
      giveItem(member, 'arm_chain', 'armor');
    }
    if (member.baseClass === 'fighter') giveItem(member, 'wpn_spear', 'mainHand');
  }
  return state;
}

function lineupOf(state: GameState): string {
  return state.party
    .map((member, index) => {
      if (!member) return null;
      const role = member.controller === 'player' ? (member.baseClass ?? member.disciplines[0] ?? 'hero') : (member.mercRole ?? 'merc');
      const row = index < 3 ? 'front' : 'back';
      return `${role} (${row})`;
    })
    .filter(Boolean)
    .join(', ');
}

function livingFoes(state: GameState) {
  return state.combat?.enemies.filter((enemy) => enemy.hp > 0) ?? [];
}

function usesLeft(state: GameState, hero: Character, abilityId: string, max: number) {
  return max - (state.combat?.abilityUses?.[`${hero.id}:${abilityId}`] ?? 0);
}

function playFight(state: GameState): { rounds: number; won: boolean } {
  let guard = 0;
  while (state.combat && !state.combat.result && guard < 480) {
    guard += 1;
    const actorRef = state.combat.queue[state.combat.turnIndex];
    if (actorRef?.side === 'party') {
      const member = state.party.find((c) => c?.id === actorRef.id);
      if (!member || member.controller === 'ai' || !state.combat.waitingActorId) {
        state = applyAction(state, { type: 'COMBAT_ADVANCE' }).state;
        continue;
      }
      const hero = state.party.find((entry) => entry?.controller === 'player') ?? null;
      const foes = livingFoes(state);
      const target = [...foes].sort((a, b) => a.hp - b.hp)[0];
      if (hero && hero.hp / Math.max(1, hero.maxHp) < 0.38) {
        const potion = hero.inventory.find((item) => item.templateId === 'con_potion' && item.quantity > 0);
        if (potion) {
          state = applyAction(state, { type: 'COMBAT_ITEM', instanceId: potion.instanceId, targetId: hero.id }).state;
          continue;
        }
      }
      if (hero?.disciplines[0] === 'verdant' && hero.knownSpellIds.includes('ver_grove') && hero.mp >= 6 && !state.combat.groveCast?.[hero.id]) {
        state.combat.groveCast = { ...(state.combat.groveCast ?? {}), [hero.id]: true };
        state = applyAction(state, { type: 'COMBAT_CAST', spellId: 'ver_grove', targetId: hero.id }).state;
        continue;
      }
      if (hero?.baseClass === 'cleric' || hero?.disciplines[0] === 'verdant') {
        const hurtMembers = state.party.filter((entry) => entry && !entry.dead && entry.hp > 0 && entry.hp < entry.maxHp * 0.7);
        if (hero.baseClass === 'cleric' && hero.knownSpellIds.includes('clr_mend_company') && hero.mp >= 8 && hurtMembers.length >= 2) {
          state = applyAction(state, { type: 'COMBAT_CAST', spellId: 'clr_mend_company', targetId: hero.id }).state;
          continue;
        }
        const hurt = hurtMembers[0];
        const heal = hero.knownSpellIds.includes('clr_heal') ? 'clr_heal' : hero.knownSpellIds.includes('clr_minor_heal') ? 'clr_minor_heal' : hero.knownSpellIds.includes('ver_bloom') ? 'ver_bloom' : null;
        const cost = heal === 'clr_heal' ? 6 : heal === 'ver_bloom' ? 3 : 2;
        if (hurt && heal && hero.mp >= cost) {
          state = applyAction(state, { type: 'COMBAT_CAST', spellId: heal, targetId: hurt.id }).state;
          continue;
        }
      }
      if (hero && target) {
        const bolt =
          hero.knownSpellIds.includes('mag_firebolt') ? 'mag_firebolt'
          : hero.knownSpellIds.includes('aet_force_bolt') ? 'aet_force_bolt'
          : hero.knownSpellIds.includes('umb_shade') ? 'umb_shade'
          : hero.knownSpellIds.includes('ver_briar') ? 'ver_briar'
          : hero.knownSpellIds.includes('clr_smite') ? 'clr_smite'
          : null;
        const boltCost = bolt === 'clr_smite' ? 5 : 4;
        if (bolt && hero.mp >= boltCost && (hero.baseClass === 'mage' || hero.race === 'elf' || (hero.baseClass === 'cleric' && target.undead))) {
          if (hero.baseClass === 'mage' && foes.length >= 2 && hero.knownSpellIds.includes('mag_ember_sweep') && hero.mp >= 7) {
            state = applyAction(state, { type: 'COMBAT_CAST', spellId: 'mag_ember_sweep', targetId: target.id }).state;
            continue;
          }
          state = applyAction(state, { type: 'COMBAT_CAST', spellId: bolt, targetId: target.id }).state;
          continue;
        }
      }
      if (hero?.baseClass === 'fighter' && target && hero.level >= 5 && usesLeft(state, hero, 'ftr_stand_between', 1) > 0) {
        const hurtAlly = state.party.some((entry) => entry && entry.id !== hero.id && !entry.dead && entry.hp > 0 && entry.hp < entry.maxHp * 0.55);
        if (hurtAlly) {
          state = applyAction(state, { type: 'COMBAT_ABILITY', abilityId: 'ftr_stand_between' }).state;
          continue;
        }
      }
      if (hero?.baseClass === 'fighter' && target && hero.level >= 3 && usesLeft(state, hero, 'ftr_sundering_blow', 1) > 0) {
        state = applyAction(state, { type: 'COMBAT_ABILITY', abilityId: 'ftr_sundering_blow', targetId: target.id }).state;
        continue;
      }
      if (hero?.baseClass === 'fighter' && hero.hp < hero.maxHp * 0.5 && usesLeft(state, hero, 'ftr_hold_fast', 2) > 0) {
        state = applyAction(state, { type: 'COMBAT_ABILITY', abilityId: 'ftr_hold_fast' }).state;
        continue;
      }
      if (hero?.baseClass === 'rogue' && target && hero.level >= 5 && usesLeft(state, hero, 'rog_open_guard', 1) > 0) {
        state = applyAction(state, { type: 'COMBAT_ABILITY', abilityId: 'rog_open_guard', targetId: target.id }).state;
        continue;
      }
      if (hero?.baseClass === 'rogue' && target && hero.level >= 3 && usesLeft(state, hero, 'rog_set_ambush', 1) > 0) {
        state = applyAction(state, { type: 'COMBAT_ABILITY', abilityId: 'rog_set_ambush' }).state;
        continue;
      }
      if (hero?.baseClass === 'rogue' && target && usesLeft(state, hero, 'rog_low_cut', 2) > 0) {
        state = applyAction(state, { type: 'COMBAT_ABILITY', abilityId: 'rog_low_cut', targetId: target.id }).state;
        continue;
      }
      state = applyAction(state, target ? { type: 'COMBAT_ATTACK', targetId: target.id } : { type: 'COMBAT_DEFEND' }).state;
      continue;
    }
    state = applyAction(state, { type: 'COMBAT_ADVANCE' }).state;
  }
  const rounds = state.combat?.round ?? 0;
  const won = state.combat?.result?.kind === 'victory' || state.lastCombatResult?.kind === 'victory' || state.bossDefeated;
  return { rounds, won: !!won };
}

function run(level: number, trials: number) {
  const sizes = [1, 3, 4, 5, 6];
  const rows: Record<string, { wins: number; trials: number; rounds: number; maxRounds: number; lineup: string }> = {};
  for (const arch of ARCHETYPES) {
    for (const size of sizes) {
      const key = `${arch.key}-${size}`;
      rows[key] = { wins: 0, trials, rounds: 0, maxRounds: 0, lineup: '' };
      for (let i = 0; i < trials; i += 1) {
        let ready = raiseHero(4000 + i * 19 + size * 7 + arch.key.length * 13 + level * 101, makeHero(arch));
        ready.gold = 800;
        ready.heroes[0]!.gold = 800;
        if (level > 1) ready = bringCompanyToLevel(ready, level);
        if (size === 1) ready = unfieldAll(ready);
        else if (size <= 3) ready = fieldCount(ready, size - 1);
        else ready = hireUntil(ready, size - 1);
        if (level > 1) ready = bringCompanyToLevel(ready, level);
        ready = outfitTypical(ready, level);
        let state = applyAction(ready, { type: 'ENTER_DUNGEON', now: 3 }).state;
        if (state.dungeon) {
          state.dungeon.floorIndex = 2;
          state.dungeon.x = 8;
          state.dungeon.y = 13;
        }
        if (i === 0) rows[key].lineup = lineupOf(state);
        const bearer = state.party.find((member) => member?.controller === 'player');
        const torch = bearer?.inventory.find((item) => item.templateId === 'con_torch' && item.quantity > 0);
        if (bearer && torch) {
          state = applyAction(state, { type: 'USE_ITEM', characterId: bearer.id, instanceId: torch.instanceId }).state;
        }
        state = beginCombat(state, ['boss_warden', 'skeleton'], 'boss', `boss_${key}_${level}_${i}`).state;
        const result = playFight(state);
        rows[key].rounds += result.rounds;
        rows[key].maxRounds = Math.max(rows[key].maxRounds, result.rounds);
        if (result.won) rows[key].wins += 1;
      }
    }
  }
  console.log(JSON.stringify({ level, trials, rows }, null, 2));
}

const level = Number(process.argv[2] ?? 6);
const trials = Number(process.argv[3] ?? 100);
run(level, trials);
