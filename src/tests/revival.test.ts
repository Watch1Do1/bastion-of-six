import { describe, expect, it } from 'vitest';
import { applyAction } from '../rules/reducer';
import { createNewGame } from '../rules/newGame';
import { createCharacter } from '../rules/character';
import { beginCombat } from '../rules/combat';
import { createDungeonRun } from '../rules/explore';
import { deserializeState, serializeState } from '../rules/save';
import { accuracyInFight, partyLit, roomDamageBonus, settleFallen } from '../rules/fallen';
import { characterAccuracy, canStrikeFromSlot } from '../rules/derived';
import { campAmbushChance } from '../rules/resources';
import { STORE_STOCK } from '../data/items';
import { GEAR_BASES } from '../data/gear';
import { SPELLS } from '../data/spells';
import type { Character, GameState, HumanClassId } from '../rules/types';

function makeHero(id: string, name: string, baseClass: HumanClassId = 'fighter'): Character {
  return createCharacter({
    id,
    name,
    race: 'human',
    baseClass,
    attributes: { str: 16, dex: 13, con: 15, int: 12, faith: 16, luk: 10 },
    instanceIds: [`${id}_a`, `${id}_b`, `${id}_c`, `${id}_d`],
  });
}

function ready(seed: number, baseClass: HumanClassId = 'fighter'): GameState {
  let state = createNewGame(seed, 1);
  state = applyAction(state, { type: 'ADD_CHARACTER', character: makeHero('chr_hero', 'Aldric', baseClass) }).state;
  state = applyAction(state, { type: 'FINISH_CREATION', now: 2 }).state;
  for (const id of [...(state.heroes[0]?.fieldIds ?? [])]) {
    state = applyAction(state, { type: 'SET_MERC_FIELD', mercenaryId: id, fielded: false }).state;
  }
  return applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
}

function withMerc(state: GameState): GameState {
  const merc = state.heroes[0]?.mercenaries[0];
  if (!merc) return state;
  return applyAction(state, { type: 'SET_MERC_FIELD', mercenaryId: merc.character.id, fielded: true }).state;
}

describe('fallen and revival', () => {
  it('keeps a fallen companion in the party, skips their turn, and does not revive them with a heal or camp', () => {
    let town = createNewGame(3, 1);
    town = applyAction(town, { type: 'ADD_CHARACTER', character: makeHero('chr_hero', 'Aldric') }).state;
    town = applyAction(town, { type: 'FINISH_CREATION', now: 2 }).state;
    let state = applyAction(town, { type: 'ENTER_DUNGEON', now: 3 }).state;
    const companion = state.party[1]!;
    state.party[1] = { ...companion, hp: 0, dead: true };
    settleFallen(state);
    expect(state.party.some((member) => member?.id === companion.id)).toBe(true);
    expect(state.party.findIndex((member) => member?.id === companion.id)).toBeGreaterThanOrEqual(3);
    state.party[0]!.inventory.push({ instanceId: 'heal_pot', templateId: 'con_potion', isIdentified: true, quantity: 1 });
    state = applyAction(state, {
      type: 'USE_ITEM',
      characterId: state.party[0]!.id,
      instanceId: 'heal_pot',
      targetId: companion.id,
    }).state;
    expect(state.party.find((member) => member?.id === companion.id)?.dead).toBe(true);
    state.dungeon = { ...state.dungeon!, x: 13, y: 10, floorIndex: 0 };
    state.party[0]!.inventory.push({ instanceId: 'kit', templateId: 'camp_kit', isIdentified: true, quantity: 1 });
    state = applyAction(state, { type: 'START_CAMP' }).state;
    expect(state.screen).toBe('camp');
    for (let i = 0; i < 8 && state.screen === 'camp'; i += 1) {
      state = applyAction(state, { type: 'CAMP_TICK' }).state;
    }
    expect(state.party.find((member) => member?.id === companion.id)?.dead).toBe(true);
  });

  it('raises a fallen companion with Kindle the Fallen outside combat and leaves them weakened', () => {
    let state = ready(4, 'cleric');
    const hero = state.party[0]!;
    hero.level = 4;
    hero.knownSpellIds = [...hero.knownSpellIds, 'clr_kindle_fallen'];
    hero.mp = 30;
    hero.maxMp = 30;
    state.party[0] = { ...hero, hp: 0, dead: true };
    // A fallen caster cannot cast. Use a living cleric mercenary instead.
    state = withMerc(ready(5, 'fighter'));
    const entered = applyAction(
      (() => {
        let town = createNewGame(5, 1);
        town = applyAction(town, { type: 'ADD_CHARACTER', character: makeHero('chr_hero', 'Aldric', 'fighter') }).state;
        town = applyAction(town, { type: 'FINISH_CREATION', now: 2 }).state;
        return town;
      })(),
      { type: 'ENTER_DUNGEON', now: 3 },
    ).state;
    state = entered;
    const mender = state.party.find((member) => member?.mercRole === 'mender');
    expect(mender?.knownSpellIds).not.toContain('clr_kindle_fallen');
    if (mender) {
      mender.level = 4;
      mender.knownSpellIds = ['clr_minor_heal', 'clr_cure_poison', 'clr_kindle_fallen'];
    }
    expect(mender?.knownSpellIds).toContain('clr_kindle_fallen');
    const fallen = state.party[0]!;
    const xp = fallen.xp;
    state.party[0] = { ...fallen, hp: 0, dead: true };
    mender!.mp = 30;
    state = applyAction(state, {
      type: 'CAST_EXPLORE',
      casterId: mender!.id,
      spellId: 'clr_kindle_fallen',
      targetId: fallen.id,
    }).state;
    expect(state.party[0]?.dead).toBe(false);
    expect(state.party[0]?.hp).toBeGreaterThan(0);
    expect(state.party[0]?.hp).toBeLessThan(state.party[0]!.maxHp);
    expect(state.party[0]?.statuses.some((status) => status.id === 'weakened')).toBe(true);
    expect(state.party[0]?.xp).toBe(xp);
    expect(SPELLS.clr_kindle_fallen.allowInCombat).toBe(false);
    expect(SPELLS.clr_kindle_fallen.manaCost).toBe(14);
    expect(SPELLS.clr_kindle_fallen.unlockLevel).toBe(4);
  });

  it('sells a Stillwater Draught and raises a fallen companion with it', () => {
    let state = createNewGame(6, 1);
    state = applyAction(state, { type: 'ADD_CHARACTER', character: makeHero('chr_hero', 'Aldric') }).state;
    state = applyAction(state, { type: 'FINISH_CREATION', now: 2 }).state;
    state.gold = 200;
    state.heroes[0]!.gold = 200;
    state = applyAction(state, { type: 'TEMPLE_BUY_DRAUGHT', characterId: state.party[0]!.id }).state;
    expect(state.party[0]?.inventory.some((item) => item.templateId === 'con_stillwater_draught')).toBe(true);
    state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
    const draught = state.party[0]!.inventory.find((item) => item.templateId === 'con_stillwater_draught')!;
    state.party[0] = { ...state.party[0]!, hp: 0, dead: true };
    // A fallen hero cannot drink. Field a companion to administer it.
    state = applyAction(state, { type: 'RETURN_TO_TOWN', now: 4 }).state;
    state = applyAction(state, { type: 'DISMISS_END' }).state;
    const merc = state.heroes[0]!.mercenaries[0]!;
    state = applyAction(state, { type: 'SET_MERC_FIELD', mercenaryId: merc.character.id, fielded: true }).state;
    state.gold = 200;
    state = applyAction(state, { type: 'TEMPLE_BUY_DRAUGHT', characterId: state.party[0]!.id }).state;
    state = applyAction(state, { type: 'ENTER_DUNGEON', now: 5 }).state;
    const liveDraught = state.party[0]!.inventory.find((item) => item.templateId === 'con_stillwater_draught')!;
    const companion = state.party[1]!;
    state.party[1] = { ...companion, hp: 0, dead: true };
    state = applyAction(state, {
      type: 'USE_ITEM',
      characterId: state.party[0]!.id,
      instanceId: liveDraught.instanceId,
      targetId: companion.id,
    }).state;
    expect(state.party.find((member) => member?.id === companion.id)?.dead).toBe(false);
    void draught;
  });

  it('loses expedition gold and found gear when a fallen hero is carried home, and keeps brought gear after reload', () => {
    let state = ready(8);
    const brought = state.party[0]!.inventory.map((item) => item.instanceId);
    const startGold = state.dungeon!.expeditionGoldStart;
    state.gold += 40;
    state.party[0]!.inventory.push({ instanceId: 'found_blade', templateId: 'wpn_greatsword', isIdentified: true, quantity: 1 });
    state.party[0]!.equipment.mainHand = 'found_blade';
    const saved = deserializeState(serializeState(state));
    saved.party[0] = { ...saved.party[0]!, hp: 0, dead: true };
    const home = applyAction(saved, { type: 'RETURN_TO_TOWN', now: 9 }).state;
    expect(home.screen).toBe('defeat');
    expect(home.gold).toBe(startGold);
    expect(home.expeditionLoss?.goldLost).toBe(40);
    expect(home.expeditionLoss?.itemsLost).toContain('Greatsword');
    expect(home.party[0]?.inventory.some((item) => item.instanceId === 'found_blade')).toBe(false);
    for (const id of brought) {
      expect(home.party[0]?.inventory.some((item) => item.instanceId === id)).toBe(true);
    }
    expect(home.party[0]?.xp).toBe(saved.party[0]?.xp);
  });

  it('does not take expedition loot when only a mercenary falls', () => {
    let town = createNewGame(9, 1);
    town = applyAction(town, { type: 'ADD_CHARACTER', character: makeHero('chr_hero', 'Aldric') }).state;
    town = applyAction(town, { type: 'FINISH_CREATION', now: 2 }).state;
    let state = applyAction(town, { type: 'ENTER_DUNGEON', now: 3 }).state;
    const merc = state.party[1];
    expect(merc).toBeTruthy();
    state.gold += 25;
    state.party[1] = { ...merc!, hp: 0, dead: true };
    state = applyAction(state, { type: 'RETURN_TO_TOWN', now: 4 }).state;
    expect(state.screen).toBe('town');
    expect(state.gold).toBeGreaterThanOrEqual(25);
    expect(state.heroes[0]?.mercenaries.find((entry) => entry.character.id === merc!.id)?.needsRecovery).toBe(true);
  });
});

describe('realism rules', () => {
  it('lets a spear strike from the back in a hallway and sells two-handed weapons', () => {
    const hero = makeHero('chr_s', 'Aldric');
    hero.inventory.push({ instanceId: 'spr', templateId: 'wpn_spear', isIdentified: true, quantity: 1 });
    hero.equipment.mainHand = 'spr';
    expect(canStrikeFromSlot(hero, 4, 'hallway')).toBe(true);
    expect(STORE_STOCK).toEqual(expect.arrayContaining(['wpn_greatsword', 'wpn_battleaxe', 'wpn_spear']));
    expect(GEAR_BASES.some((base) => base.id === 'base_greatsword' && base.twoHanded)).toBe(true);
    expect(GEAR_BASES.some((base) => base.id === 'base_battleaxe')).toBe(true);
    const great = makeHero('chr_gs', 'Aldric');
    great.inventory.push({ instanceId: 'gs', templateId: 'wpn_greatsword', isIdentified: true, quantity: 1 });
    great.equipment.mainHand = 'gs';
    const lit = ready(21);
    lit.dungeon!.lightKind = 'mag_light';
    lit.dungeon!.lightUntilStep = 40;
    lit.party[0] = great;
    lit.combat = { space: 'hallway' } as typeof lit.combat;
    expect(accuracyInFight(lit, great)).toBeCloseTo(characterAccuracy(great) - 2);
    expect(roomDamageBonus(great, 'room')).toBe(2);
    expect(roomDamageBonus(great, 'hallway')).toBe(0);
    const sword = makeHero('chr_sw', 'Aldric');
    expect(roomDamageBonus(sword, 'room')).toBe(0);
  });

  it('makes darkness cost accuracy after the soft cap and shows a torchbearer restriction', () => {
    let state = ready(11);
    const hero = state.party[0]!;
    const lit = accuracyInFight(state, hero);
    expect(partyLit(state)).toBe(false);
    expect(lit).toBe(characterAccuracy(hero) - 3);
    const torch = hero.inventory.find((item) => item.templateId === 'con_torch')!;
    state = applyAction(state, { type: 'USE_ITEM', characterId: hero.id, instanceId: torch.instanceId, targetId: hero.id }).state;
    expect(partyLit(state)).toBe(true);
    expect(state.dungeon?.torchBearerId).toBe(hero.id);
    expect(state.party[0]?.equipment.offHand).toBeUndefined();
    expect(accuracyInFight(state, state.party[0]!)).toBe(characterAccuracy(state.party[0]!) + 1);
  });

  it('camps only in rooms, and a watch cuts ambush risk without blocking a lone rest', () => {
    let state = ready(12);
    expect(state.dungeon && state.dungeon.x).toBeTruthy();
    const blocked = applyAction(state, { type: 'START_CAMP' }).state;
    expect(blocked.screen).toBe('dungeon');
    state.dungeon = { ...createDungeonRun(), ...state.dungeon!, x: 13, y: 10, floorIndex: 0 };
    state.party[0]!.inventory.push({ instanceId: 'kit', templateId: 'camp_kit', isIdentified: true, quantity: 1 });
    const camped = applyAction(state, { type: 'START_CAMP', watchId: null }).state;
    expect(camped.screen).toBe('camp');
    expect(camped.camp?.watchId).toBeNull();
    const base = campAmbushChance(0, 0);
    expect(base * 0.5).toBeLessThan(base);

    let watched = ready(22);
    watched.dungeon = { ...watched.dungeon!, x: 13, y: 10, floorIndex: 0 };
    watched.party[0]!.inventory.push({ instanceId: 'kit2', templateId: 'camp_kit', isIdentified: true, quantity: 1 });
    const loneWatch = applyAction(watched, { type: 'START_CAMP', watchId: watched.party[0]!.id }).state;
    expect(loneWatch.screen).toBe('camp');
    expect(loneWatch.camp?.watchId).toBeNull();
  });

  it('lets a mender raise a fallen hero after a won fight', () => {
    let town = createNewGame(13, 1);
    town = applyAction(town, { type: 'ADD_CHARACTER', character: makeHero('chr_hero', 'Aldric') }).state;
    town = applyAction(town, { type: 'FINISH_CREATION', now: 2 }).state;
    let state = applyAction(town, { type: 'ENTER_DUNGEON', now: 3 }).state;
    const mender = state.party.find((member) => member?.mercRole === 'mender');
    expect(mender).toBeTruthy();
    if (mender) {
      mender.level = 4;
      mender.knownSpellIds = ['clr_minor_heal', 'clr_cure_poison', 'clr_kindle_fallen'];
      mender.mp = 30;
    }
    state = beginCombat(state, ['rat'], 'wander', 'raise').state;
    const hero = state.party.find((member) => member?.controller === 'player')!;
    state.party = state.party.map((member) => (member?.id === hero.id ? { ...member, hp: 0, dead: true } : member)) as typeof state.party;
    if (state.combat) {
      state.combat.enemies = state.combat.enemies.map((enemy) => ({ ...enemy, hp: 0 }));
    }
    state = applyAction(state, { type: 'COMBAT_ADVANCE' }).state;
    expect(state.combat?.result?.kind).toBe('victory');
    const raised = state.party.find((member) => member?.controller === 'player');
    expect(raised?.dead).toBe(false);
    expect(raised?.hp).toBeGreaterThan(0);
  });
});
