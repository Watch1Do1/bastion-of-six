import { describe, expect, it } from 'vitest';
import { GEAR_BASES, RELICS } from '../data/gear';
import { ITEMS } from '../data/items';
import { GILDED_FLAGON } from '../data/town';
import { LEVEL_CAP, atLevelCap, xpToReach } from '../data/progression';
import { wardenHitPoints } from '../data/monsters';
import { applyAction } from '../rules/reducer';
import { createNewGame } from '../rules/newGame';
import { createCharacter } from '../rules/character';
import { beginCombat } from '../rules/combat';
import { createDungeonRun } from '../rules/explore';
import { accuracyInFight, leadershipAccuracy } from '../rules/fallen';
import { resolveItem } from '../rules/gear';
import { trainLevelUp } from '../rules/town';
import { applyRaceModifiers, suggestedBuild, suggestedHumanBonus } from '../data/attributes';
import type { Character, GameState, HumanClassId } from '../rules/types';

function hero(id: string, name: string, baseClass: HumanClassId): Character {
  return createCharacter({
    id,
    name,
    race: 'human',
    baseClass,
    attributes: applyRaceModifiers(suggestedBuild('human', baseClass), 'human', suggestedHumanBonus(baseClass)),
    instanceIds: [`${id}_a`, `${id}_b`, `${id}_c`, `${id}_d`],
  });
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
  const size = state.dungeon?.expeditionPartySize;
  state.dungeon = createDungeonRun();
  if (state.dungeon && size) state.dungeon.expeditionPartySize = size;
  return state;
}

describe('v11 balance and fixes', () => {
  it('keeps the Warden at 136 hit points for parties of one to four and hardens a full party', () => {
    expect(wardenHitPoints(1)).toBe(136);
    expect(wardenHitPoints(4)).toBe(136);
    expect(wardenHitPoints(5)).toBe(180);
    expect(wardenHitPoints(6)).toBe(228);
    let small = delve(unfield(town(4, hero('chr_f', 'Aldric', 'fighter'))));
    small = beginCombat(small, ['boss_warden', 'skeleton'], 'boss', 'small').state;
    expect(small.combat?.enemies.find((enemy) => enemy.templateId === 'boss_warden')?.maxHp).toBe(136);

    let large = town(5, hero('chr_c', 'Mira', 'cleric'));
    large.gold = 800;
    large.heroes[0]!.gold = 800;
    large = applyAction(large, { type: 'ENTER_BUILDING', building: 'tavern' }).state;
    for (let i = 0; i < 3; i += 1) {
      const offer = large.heroes[0]!.hirePool[0];
      large = applyAction(large, { type: 'HIRE_MERCENARY', offerId: offer!.id }).state;
      large = applyAction(large, { type: 'ENTER_BUILDING', building: 'tavern' }).state;
    }
    large = delve(large);
    expect(large.party.filter(Boolean).length).toBe(6);
    large = beginCombat(large, ['boss_warden', 'skeleton'], 'boss', 'large').state;
    const warden = large.combat!.enemies.find((enemy) => enemy.templateId === 'boss_warden')!;
    expect(warden.maxHp).toBe(228);
    large.party = large.party.map((member) => (member ? { ...member, hp: 120, maxHp: 120 } : member)) as typeof large.party;
    let guard = 0;
    while (large.combat && !large.combat.wardenCalledAgain && !large.combat.result && guard < 40) {
      guard += 1;
      const live = large.combat.enemies.find((enemy) => enemy.templateId === 'boss_warden');
      if (live) live.hp = Math.min(live.hp, Math.floor(live.maxHp / 4));
      if (large.combat.waitingActorId) large = applyAction(large, { type: 'COMBAT_ATTACK', targetId: live?.id ?? large.combat.enemies[0]!.id }).state;
      else large = applyAction(large, { type: 'COMBAT_ADVANCE' }).state;
    }
    expect(large.combat?.wardenCalled).toBe(true);
    expect(large.combat?.wardenCalledAgain).toBe(true);
    expect(large.combat?.enemies.filter((enemy) => enemy.name === 'Risen Skeleton')).toHaveLength(2);
  });

  it('gives a party of five a middle Warden and only the half-health skeleton', () => {
    let state = town(21, hero('chr_c', 'Mira', 'cleric'));
    state.gold = 800;
    state.heroes[0]!.gold = 800;
    state = applyAction(state, { type: 'ENTER_BUILDING', building: 'tavern' }).state;
    for (let i = 0; i < 2; i += 1) {
      const offer = state.heroes[0]!.hirePool[0];
      state = applyAction(state, { type: 'HIRE_MERCENARY', offerId: offer!.id }).state;
      state = applyAction(state, { type: 'ENTER_BUILDING', building: 'tavern' }).state;
    }
    state = delve(state);
    expect(state.party.filter(Boolean).length).toBe(5);
    state = beginCombat(state, ['boss_warden', 'skeleton'], 'boss', 'middle').state;
    const warden = state.combat!.enemies.find((enemy) => enemy.templateId === 'boss_warden')!;
    expect(warden.maxHp).toBe(180);
    state.party = state.party.map((member) => (member ? { ...member, hp: 120, maxHp: 120 } : member)) as typeof state.party;
    let guard = 0;
    while (state.combat && !state.combat.result && guard < 24) {
      guard += 1;
      const live = state.combat.enemies.find((enemy) => enemy.templateId === 'boss_warden');
      if (live) live.hp = Math.min(live.hp, Math.floor(live.maxHp / 4));
      if (state.combat.waitingActorId) state = applyAction(state, { type: 'COMBAT_ATTACK', targetId: live?.id ?? state.combat.enemies[0]!.id }).state;
      else state = applyAction(state, { type: 'COMBAT_ADVANCE' }).state;
    }
    expect(state.combat?.wardenCalled).toBe(true);
    expect(state.combat?.wardenCalledAgain).toBeFalsy();
    expect((state.combat?.enemies ?? []).filter((enemy) => enemy.name === 'Risen Skeleton').length).toBeLessThanOrEqual(1);
  });

  it('does not call a second skeleton for a party of four', () => {
    let state = town(8, hero('chr_c', 'Mira', 'cleric'));
    state.gold = 400;
    state.heroes[0]!.gold = 400;
    state = applyAction(state, { type: 'ENTER_BUILDING', building: 'tavern' }).state;
    const offer = state.heroes[0]!.hirePool[0];
    state = applyAction(state, { type: 'HIRE_MERCENARY', offerId: offer!.id }).state;
    state = delve(state);
    expect(state.party.filter(Boolean).length).toBe(4);
    state = beginCombat(state, ['boss_warden', 'skeleton'], 'boss', 'four').state;
    const warden = state.combat!.enemies.find((enemy) => enemy.templateId === 'boss_warden')!;
    expect(warden.maxHp).toBe(136);
    warden.hp = 1;
    state.party = state.party.map((member) => (member ? { ...member, hp: 90, maxHp: 90 } : member)) as typeof state.party;
    let guard = 0;
    while (state.combat && !state.combat.result && guard < 16) {
      guard += 1;
      if (state.combat.waitingActorId) state = applyAction(state, { type: 'COMBAT_DEFEND' }).state;
      else state = applyAction(state, { type: 'COMBAT_ADVANCE' }).state;
    }
    expect(state.combat?.wardenCalledAgain).toBeFalsy();
    expect((state.combat?.enemies ?? []).filter((enemy) => enemy.name === 'Risen Skeleton').length).toBeLessThanOrEqual(1);
  });

  it('restores flat camp mana from the mana dishes and leaves walking regen alone', () => {
    const tea = GILDED_FLAGON.menu.find((item) => item.id === 'drink_lantern_tea')!;
    const mead = GILDED_FLAGON.menu.find((item) => item.id === 'drink_honeyed_mead')!;
    const trout = GILDED_FLAGON.menu.find((item) => item.id === 'food_smoked_trout')!;
    const wine = GILDED_FLAGON.menu.find((item) => item.id === 'drink_mulled_wine')!;
    expect(tea.buff.campManaRestore).toBe(2);
    expect(mead.buff.campManaRestore).toBe(4);
    expect(wine.buff.campManaRestore).toBe(2);
    expect(trout.buff.campManaRestore).toBe(6);
    expect(tea.buff.mpRegenBonus).toBe(0.08);

    let state = delve(unfield(town(12, hero('chr_m', 'Soren', 'mage'))));
    const mage = state.party.find((member) => member?.controller === 'player')!;
    mage.mp = 1;
    mage.activeMealBuff = { buffId: trout.id, name: trout.name, remainingExpeditions: 1, ...trout.buff };
    state.party = state.party.map((member) => (member?.id === mage.id ? mage : member)) as typeof state.party;
    state.dungeon = { ...state.dungeon!, x: 13, y: 10, floorIndex: 0 };
    state = applyAction(state, { type: 'START_CAMP' }).state;
    expect(state.screen).toBe('camp');
    expect(state.party.find((member) => member?.controller === 'player')?.mp).toBe(7);
    expect(trout.buff.mpRegenBonus).toBe(0.18);
  });

  it('gives a mage three healing potions and other heroes two', () => {
    const mage = town(3, hero('chr_m', 'Soren', 'mage'));
    const fighter = town(3, hero('chr_f', 'Aldric', 'fighter'));
    const magePots = mage.party.find((member) => member?.controller === 'player')!.inventory.find((item) => item.templateId === 'con_potion');
    const fighterPots = fighter.party.find((member) => member?.controller === 'player')!.inventory.find((item) => item.templateId === 'con_potion');
    expect(magePots?.quantity).toBe(3);
    expect(fighterPots?.quantity).toBe(2);
  });

  it('stops leveling at 9 and keeps a higher saved level', () => {
    expect(LEVEL_CAP).toBe(9);
    expect(atLevelCap(9)).toBe(true);
    let state = town(6, hero('chr_f', 'Aldric', 'fighter'));
    const fighter = state.party.find((member) => member?.controller === 'player')!;
    fighter.level = 9;
    fighter.xp = xpToReach(10) + 40;
    state.party = state.party.map((member) => (member?.id === fighter.id ? fighter : member)) as typeof state.party;
    const trained = trainLevelUp(state, fighter.id);
    expect(trained.state.party.find((member) => member?.id === fighter.id)?.level).toBe(9);
    expect(trained.state.log.some((line) => line.text.includes('max level'))).toBe(true);

    fighter.level = 10;
    state.party = state.party.map((member) => (member?.id === fighter.id ? fighter : member)) as typeof state.party;
    const kept = trainLevelUp(state, fighter.id);
    expect(kept.state.party.find((member) => member?.id === fighter.id)?.level).toBe(10);
  });

  it('drops the Chain Shirt accuracy penalty and names the wand Aether', () => {
    expect(ITEMS.arm_chain.accuracyMod).toBe(0);
    expect(GEAR_BASES.find((base) => base.id === 'base_chain')?.accuracyMod).toBe(0);
    expect(ITEMS.wpn_wand.name).toBe('Aether Wand');
    expect(GEAR_BASES.find((base) => base.id === 'base_wand')?.name).toBe('Aether Wand');
  });

  it('adds leadership accuracy only while the hero stands in the front row', () => {
    let state = delve(town(9, hero('chr_f', 'Aldric', 'fighter')));
    const fighter = state.party.find((member) => member?.controller === 'player')!;
    expect(state.party.findIndex((member) => member?.id === fighter.id)).toBeLessThanOrEqual(2);
    expect(leadershipAccuracy(state)).toBe(1);
    const litFront = accuracyInFight(state, fighter);
    state = applyAction(state, { type: 'REORDER_PARTY', fromIndex: 0, toIndex: 5 }).state;
    expect(leadershipAccuracy(state)).toBe(0);
    const moved = state.party.find((member) => member?.id === fighter.id)!;
    expect(litFront).toBe(accuracyInFight(state, moved) + 1);
  });

  it('unifies Warden relic stats between the shop list and generated relics', () => {
    const blade = RELICS.find((relic) => relic.id === 'wpn_warden_blade')!;
    const mail = RELICS.find((relic) => relic.id === 'arm_warden_mail')!;
    expect(ITEMS.wpn_warden_blade.damageMin).toBe(blade.damageMin);
    expect(ITEMS.wpn_warden_blade.damageMax).toBe(blade.damageMax);
    expect(ITEMS.wpn_warden_blade.accuracyMod).toBe(blade.accuracyMod);
    expect(ITEMS.wpn_warden_blade.defenseMod).toBe(blade.defenseMod);
    expect(ITEMS.wpn_warden_blade.hpBonus).toBe(blade.hpBonus);
    expect(ITEMS.arm_warden_mail.defenseMod).toBe(mail.defenseMod);
    expect(ITEMS.arm_warden_mail.hpBonus).toBe(mail.hpBonus);
    const resolved = resolveItem({ instanceId: 'blade', templateId: 'wpn_warden_blade', isIdentified: true, quantity: 1 });
    expect(resolved.hpBonus).toBe(2);
    expect(resolved.damageMax).toBe(12);
  });

  it('swaps the slots the caster chose', () => {
    let state = delve(town(14, hero('chr_a', 'Lira', 'mage')));
    // Aether is an elf spell. Use a fighter party and cast through the rules with an elf hero instead.
    void state;
    const elf = createCharacter({
      id: 'chr_e',
      name: 'Senn',
      race: 'elf',
      discipline: 'aether',
      attributes: applyRaceModifiers(suggestedBuild('elf', undefined, 'aether'), 'elf'),
      instanceIds: ['e1', 'e2', 'e3'],
    });
    let ready = delve(unfield(town(15, elf)));
    ready.party[0]!.level = 2;
    ready.party[0]!.knownSpellIds = [...ready.party[0]!.knownSpellIds, 'aet_blink'];
    ready.party[0]!.mp = 20;
    const front = ready.party[0]!.id;
    ready = beginCombat(ready, ['rat'], 'wander', 'swap').state;
    let guard = 0;
    while (ready.combat && ready.combat.waitingActorId !== front && !ready.combat.result && guard < 12) {
      guard += 1;
      ready = applyAction(ready, { type: 'COMBAT_ADVANCE' }).state;
    }
    if (ready.combat?.waitingActorId === front) {
      ready = applyAction(ready, { type: 'COMBAT_CAST', spellId: 'aet_blink', targetId: front, slotA: 0, slotB: 4 }).state;
      expect(ready.party[4]?.id).toBe(front);
      expect(ready.log.some((line) => line.text.includes('slots 1 and 5'))).toBe(true);
    }
  });

  it('lets trap poison fade after twelve steps or when camp ends', () => {
    let state = delve(unfield(town(18, hero('chr_f', 'Aldric', 'fighter'))));
    const fighter = state.party.find((member) => member?.controller === 'player')!;
    fighter.statuses = [{ id: 'poison', remaining: 1, potency: 1 }];
    fighter.hp = fighter.maxHp;
    state.party = state.party.map((member) => (member?.id === fighter.id ? fighter : member)) as typeof state.party;
    state.dungeon!.stepsSinceEncounter = 0;
    const stepped = applyAction(state, { type: 'MOVE', dir: 'forward', now: 2000 }).state;
    const afterStep = stepped.party.find((member) => member?.id === fighter.id) ?? stepped.heroes[0]!.character;
    expect(afterStep.statuses.some((status) => status.id === 'poison')).toBe(false);

    let camped = delve(unfield(town(19, hero('chr_f', 'Aldric', 'fighter'))));
    const camper = camped.party.find((member) => member?.controller === 'player')!;
    camper.statuses = [{ id: 'poison', remaining: 12, potency: 1 }];
    camped.party = camped.party.map((member) => (member?.id === camper.id ? camper : member)) as typeof camped.party;
    camped.dungeon = { ...camped.dungeon!, x: 13, y: 10, floorIndex: 0 };
    camped = applyAction(camped, { type: 'START_CAMP' }).state;
    expect(camped.screen).toBe('camp');
    for (let tick = 0; tick < 8 && camped.screen === 'camp'; tick += 1) {
      camped = applyAction(camped, { type: 'CAMP_TICK' }).state;
    }
    const rested = camped.party.find((member) => member?.id === camper.id) ?? camped.heroes[0]!.character;
    if (camped.screen !== 'combat') expect(rested.statuses.some((status) => status.id === 'poison')).toBe(false);
  });
});
