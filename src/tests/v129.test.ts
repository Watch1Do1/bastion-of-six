import { describe, expect, it } from 'vitest';
import { applyAction } from '../rules/reducer';
import { createNewGame } from '../rules/newGame';
import { createCharacter } from '../rules/character';
import { beginCombat, settleCombat } from '../rules/combat';
import { maybeOfferCare, maybeOfferRead } from '../rules/mercOffers';
import { mercUpgradeHint, mercWouldUpgrade } from '../rules/mercGear';
import { victoryPanelText, victorySpoilsView } from '../rules/loot';
import { itemLabel } from '../rules/gear';
import { deserializeState, serializeState } from '../rules/save';
import { findMember, partyMembers } from '../rules/party';
import type { Character, GameState, HumanClassId, ItemInstance } from '../rules/types';

function heroOf(baseClass: HumanClassId, name = 'Aldric'): Character {
  return createCharacter({
    id: 'chr_hero',
    name,
    race: 'human',
    baseClass,
    attributes: { str: 16, dex: 14, con: 14, int: 15, faith: 12, luk: 10 },
    instanceIds: ['a', 'b', 'c', 'd'],
  });
}

function company(baseClass: HumanClassId = 'fighter', seed = 91): GameState {
  let state = createNewGame(seed, 1);
  state = applyAction(state, { type: 'ADD_CHARACTER', character: heroOf(baseClass) }).state;
  state = applyAction(state, { type: 'FINISH_CREATION', now: 2 }).state;
  state = applyAction(state, { type: 'CLAIM_STARTERS' }).state;
  state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
  return state;
}

function memberByRole(state: GameState, role: Character['mercRole']): Character {
  const found = partyMembers(state.party).find((member) => member.mercRole === role);
  if (!found) throw new Error(`missing ${role}`);
  return found;
}

function gift(templateId: string, instanceId: string, identified = true): ItemInstance {
  return { instanceId, templateId, isIdentified: identified, quantity: 1 };
}

function give(state: GameState, toId: string, item: ItemInstance): GameState {
  const hero = partyMembers(state.party).find((member) => member.controller === 'player')!;
  hero.inventory.push(item);
  return applyAction(state, { type: 'GIVE_ITEM', fromId: hero.id, toId, instanceId: item.instanceId }).state;
}

function forceTurn(state: GameState, actorId: string): GameState {
  if (!state.combat) throw new Error('no combat');
  state.combat.surprise = null;
  state.combat.queue = [
    { side: 'party', id: actorId, initiative: 99 },
    ...state.combat.queue.filter((entry) => entry.id !== actorId),
  ];
  state.combat.turnIndex = 0;
  state.combat.waitingActorId = null;
  return applyAction(state, { type: 'COMBAT_ADVANCE' }).state;
}

describe('v12.9 smarter mercenaries', () => {
  it('equips a better gift, stows the old weapon, and says so in party chat', () => {
    let state = company();
    const scout = memberByRole(state, 'scout');
    const oldMain = scout.equipment.mainHand;
    state = give(state, scout.id, gift('wpn_fine_sword', 'fine1'));
    const after = findMember(state.party, scout.id)!;
    expect(after.equipment.mainHand).toBe('fine1');
    expect(after.inventory.some((item) => item.instanceId === oldMain)).toBe(true);
    expect(state.partyChat.some((message) => message.fromId === scout.id && /hits harder/.test(message.text))).toBe(true);
  });

  it('keeps a gift that is not an upgrade and says so briefly', () => {
    let state = company();
    const mender = memberByRole(state, 'mender');
    const worn = mender.equipment.mainHand;
    state = give(state, mender.id, gift('wpn_dagger', 'dag1'));
    const after = findMember(state.party, mender.id)!;
    expect(after.equipment.mainHand).toBe(worn);
    expect(after.inventory.some((item) => item.instanceId === 'dag1')).toBe(true);
    expect(state.partyChat.some((message) => /isn't an upgrade/.test(message.text))).toBe(true);
  });

  it('lets a scout prefer a bow and keeps a mender on mace and shield', () => {
    let state = company();
    const scout = memberByRole(state, 'scout');
    const mender = memberByRole(state, 'mender');
    expect(mercWouldUpgrade(state, scout, gift('wpn_shortbow', 'bow1'))).toBe(true);
    expect(mercWouldUpgrade(state, scout, gift('wpn_greatsword', 'gs1'))).toBe(false);
    expect(mercWouldUpgrade(state, mender, gift('wpn_greatsword', 'gs2'))).toBe(false);
    state = give(state, mender.id, gift('off_buckler', 'buk1'));
    const after = findMember(state.party, mender.id)!;
    expect(after.equipment.offHand).toBe('buk1');
    expect(after.equipment.mainHand).toBe(mender.equipment.mainHand);
  });

  it('respects the torch hand and shows who could use a find', () => {
    let state = company();
    const scout = memberByRole(state, 'scout');
    state.dungeon!.torchBearerId = scout.id;
    state.dungeon!.lightKind = 'torch';
    state.dungeon!.lightUntilStep = 40;
    const blade = gift('wpn_greatsword', 'gs3');
    expect(mercWouldUpgrade(state, scout, blade)).toBe(false);
    state = give(state, scout.id, blade);
    expect(findMember(state.party, scout.id)?.inventory.some((item) => item.instanceId === 'gs3')).toBe(true);
    expect(findMember(state.party, scout.id)?.equipment.mainHand).not.toBe('gs3');
    const hintState = company('fighter', 92);
    const bow = gift('wpn_shortbow', 'bow2');
    expect(mercUpgradeHint(hintState, bow)).toMatch(/could use this/);
  });

  it('auto-equips loot assigned to a mercenary', () => {
    let state = company();
    const scout = memberByRole(state, 'scout');
    const item = gift('wpn_fine_sword', 'loot1');
    state.screen = 'loot';
    state.loot = {
      title: 'Spoils',
      gold: 0,
      items: [item],
      revealedCount: 1,
      phase: 'assign',
      assignments: { loot1: scout.id },
      afterBoss: false,
    };
    state = applyAction(state, { type: 'LOOT_FINISH' }).state;
    expect(findMember(state.party, scout.id)?.equipment.mainHand).toBe('loot1');
  });

  it('offers healing after a fight and spends mana only on Yes', () => {
    let state = company();
    const hero = partyMembers(state.party).find((member) => member.controller === 'player')!;
    const mender = memberByRole(state, 'mender');
    state = beginCombat(state, ['rat'], 'wander', 'fight_heal').state;
    for (const enemy of state.combat!.enemies) enemy.hp = 0;
    state = settleCombat(state, []).state;
    hero.hp = Math.max(1, Math.floor(hero.maxHp * 0.4));
    const liveHero = findMember(state.party, hero.id)!;
    liveHero.hp = hero.hp;
    state = applyAction(state, { type: 'ACK_COMBAT' }).state;
    if (state.screen === 'loot') {
      state.loot!.phase = 'assign';
      state = applyAction(state, { type: 'LOOT_FINISH' }).state;
    }
    maybeOfferCare(state);
    expect(state.careOffer?.open).toBe(true);
    expect(state.careOffer?.kind).toBe('heal');
    const mp = findMember(state.party, mender.id)!.mp;
    const declined = applyAction(state, { type: 'ANSWER_CARE_OFFER', accept: false, offerId: state.careOffer?.id }).state;
    expect(findMember(declined.party, mender.id)!.mp).toBe(mp);
    expect(declined.partyChat.some((message) => message.offer === 'heal' && message.resolved === 'Declined')).toBe(true);
    maybeOfferCare(declined);
    expect(declined.careOffer?.open).toBeFalsy();

    let yes = company('fighter', 93);
    const hurt = partyMembers(yes.party).find((member) => member.controller === 'player')!;
    hurt.hp = Math.max(1, Math.floor(hurt.maxHp * 0.4));
    maybeOfferCare(yes);
    const healer = memberByRole(yes, 'mender');
    const before = healer.mp;
    const hpBefore = hurt.hp;
    yes = applyAction(yes, { type: 'ANSWER_CARE_OFFER', accept: true, offerId: yes.careOffer?.id }).state;
    expect(findMember(yes.party, healer.id)!.mp).toBe(before - 2);
    expect(findMember(yes.party, hurt.id)!.hp).toBeGreaterThan(hpBefore);
  });

  it('offers to cure poison and does not repeat a declined offer in the same room', () => {
    let state = company('fighter', 94);
    const hero = partyMembers(state.party).find((member) => member.controller === 'player')!;
    hero.statuses = [{ id: 'poison', remaining: 3, potency: 1 }];
    maybeOfferCare(state);
    expect(state.careOffer?.kind).toBe('cure');
    const mp = memberByRole(state, 'mender').mp;
    state = applyAction(state, { type: 'ANSWER_CARE_OFFER', accept: false, offerId: state.careOffer?.id }).state;
    expect(memberByRole(state, 'mender').mp).toBe(mp);
    maybeOfferCare(state);
    expect(state.partyChat.filter((message) => message.offer === 'cure' && message.offerOpen)).toHaveLength(0);
  });

  it('offers Identify when unknown gear is picked up, without spending mana first', () => {
    let state = company('mage', 95);
    const hero = partyMembers(state.party).find((member) => member.controller === 'player')!;
    hero.inventory.push(gift('wpn_short_sword', 'unk1', false));
    maybeOfferRead(state);
    expect(state.readOffer?.open).toBe(true);
    const mp = hero.mp;
    const declined = applyAction(state, { type: 'ANSWER_READ_OFFER', accept: false, offerId: state.readOffer?.id }).state;
    expect(findMember(declined.party, hero.id)!.mp).toBe(mp);
    maybeOfferRead(declined);
    expect(declined.readOffer?.open).toBeFalsy();

    let yes = company('mage', 96);
    const caster = partyMembers(yes.party).find((member) => member.controller === 'player')!;
    caster.inventory.push(gift('arm_leather', 'unk2', false));
    maybeOfferRead(yes);
    const before = caster.mp;
    yes = applyAction(yes, { type: 'ANSWER_READ_OFFER', accept: true, offerId: yes.readOffer?.id }).state;
    expect(findMember(yes.party, caster.id)!.mp).toBe(before - 3);
    expect(findMember(yes.party, caster.id)!.inventory.find((item) => item.instanceId === 'unk2')?.isIdentified).toBe(true);
  });

  it('triages the lowest HP, favors the front row, and uses the leader as a tiebreaker', () => {
    let state = company('fighter', 97);
    const hero = partyMembers(state.party).find((member) => member.controller === 'player')!;
    const scout = memberByRole(state, 'scout');
    const mender = memberByRole(state, 'mender');
    for (const slot of state.party) {
      if (!slot) continue;
      if (slot.id === hero.id) slot.hp = Math.round(slot.maxHp * 0.62);
      if (slot.id === scout.id) slot.hp = Math.round(slot.maxHp * 0.4);
    }
    // Keep the hero in front and the scout in back when the slots allow it.
    const heroSlot = state.party.findIndex((slot) => slot?.id === hero.id);
    const scoutSlot = state.party.findIndex((slot) => slot?.id === scout.id);
    if (heroSlot > 2 && scoutSlot <= 2) {
      const swap = state.party[heroSlot];
      state.party[heroSlot] = state.party[scoutSlot];
      state.party[scoutSlot] = swap;
    }
    state = beginCombat(state, ['wolf'], 'wander', 'triage').state;
    const scoutHp = findMember(state.party, scout.id)!.hp;
    state = forceTurn(state, mender.id);
    expect(findMember(state.party, scout.id)!.hp).toBeGreaterThan(scoutHp);

    let front = company('fighter', 98);
    const frontHero = partyMembers(front.party).find((member) => member.controller === 'player')!;
    const frontScout = memberByRole(front, 'scout');
    const frontMender = memberByRole(front, 'mender');
    frontHero.hp = Math.round(frontHero.maxHp * 0.54);
    frontScout.hp = Math.round(frontScout.maxHp * 0.48);
    const heroIndex = front.party.findIndex((slot) => slot?.id === frontHero.id);
    const scoutIndex = front.party.findIndex((slot) => slot?.id === frontScout.id);
    if (heroIndex > 2) {
      const held = front.party[0];
      front.party[0] = front.party[heroIndex];
      front.party[heroIndex] = held;
    }
    if (scoutIndex <= 2) {
      const back = front.party.findIndex((slot, index) => index >= 3 && !slot);
      if (back >= 3) {
        front.party[back] = front.party[scoutIndex];
        front.party[scoutIndex] = null;
      }
    }
    front = beginCombat(front, ['wolf'], 'wander', 'front').state;
    const heroHp = findMember(front.party, frontHero.id)!.hp;
    front = forceTurn(front, frontMender.id);
    expect(findMember(front.party, frontHero.id)!.hp).toBeGreaterThan(heroHp);

    let tie = company('fighter', 99);
    const tieHero = partyMembers(tie.party).find((member) => member.controller === 'player')!;
    const tieScout = memberByRole(tie, 'scout');
    const tieMender = memberByRole(tie, 'mender');
    tieHero.hp = Math.round(tieHero.maxHp * 0.5);
    tieScout.hp = Math.round(tieScout.maxHp * 0.5);
    tie = beginCombat(tie, ['wolf'], 'wander', 'tie').state;
    const tieHp = findMember(tie.party, tieHero.id)!.hp;
    tie = forceTurn(tie, tieMender.id);
    expect(findMember(tie.party, tieHero.id)!.hp).toBeGreaterThan(tieHp);
  });

  it('lets Guard the leader put the leader first', () => {
    let state = company('fighter', 100);
    const mender = memberByRole(state, 'mender');
    state = applyAction(state, { type: 'SET_MERC_GUARD_LEADER', mercenaryId: mender.id, enabled: true }).state;
    expect(findMember(state.party, mender.id)?.guardLeader).toBe(true);
    const hero = partyMembers(state.party).find((member) => member.controller === 'player')!;
    const scout = memberByRole(state, 'scout');
    hero.hp = Math.round(hero.maxHp * 0.6);
    scout.hp = Math.round(scout.maxHp * 0.35);
    state = beginCombat(state, ['wolf'], 'wander', 'guard').state;
    const heroHp = findMember(state.party, hero.id)!.hp;
    state = forceTurn(state, mender.id);
    expect(findMember(state.party, hero.id)!.hp).toBeGreaterThan(heroHp);
    const saved = deserializeState(serializeState(state));
    expect(findMember(saved.party, mender.id)?.guardLeader).toBe(true);
  });

  it('finishes a wounded foe and does not spend mana on one a basic attack would kill', () => {
    let state = company('fighter', 101);
    state.dungeon!.lightKind = 'mag_light';
    state.dungeon!.lightUntilStep = 80;
    state.dungeon!.torchBearerId = null;
    const scout = memberByRole(state, 'scout');
    scout.knownSpellIds = ['mag_firebolt'];
    scout.mp = 8;
    scout.maxMp = 8;
    state = beginCombat(state, ['rat', 'wolf'], 'wander', 'finish').state;
    const rat = state.combat!.enemies.find((enemy) => enemy.templateId === 'rat')!;
    const wolf = state.combat!.enemies.find((enemy) => enemy.templateId === 'wolf')!;
    rat.hp = 1;
    wolf.hp = wolf.maxHp;
    const mp = scout.mp;
    state = forceTurn(state, scout.id);
    expect(state.combat!.enemies.find((enemy) => enemy.id === rat.id)!.hp).toBe(0);
    expect(findMember(state.party, scout.id)!.mp).toBe(mp);

    let dry = company('fighter', 102);
    dry.dungeon!.lightKind = 'mag_light';
    dry.dungeon!.lightUntilStep = 80;
    dry.dungeon!.torchBearerId = null;
    const dryScout = memberByRole(dry, 'scout');
    dryScout.knownSpellIds = ['mag_firebolt'];
    dryScout.mp = 0;
    dryScout.maxMp = 8;
    dry = beginCombat(dry, ['wolf'], 'wander', 'dry').state;
    const before = dry.combat!.enemies[0].hp;
    dry = forceTurn(dry, dryScout.id);
    expect(dry.combat!.enemies[0].hp).toBeLessThanOrEqual(before);
    expect(dry.combat!.log.some((line) => /melee attack/.test(line))).toBe(true);
  });

  it('hides purse and coffer contents on the victory panel until they are searched', () => {
    let purse: GameState | null = null;
    for (let seed = 1; seed <= 40 && !purse; seed++) {
      let state = company('fighter', seed + 20);
      state = beginCombat(state, ['wolf'], 'wander', `wolf_${seed}`).state;
      for (const enemy of state.combat!.enemies) enemy.hp = 0;
      state = settleCombat(state, []).state;
      if (state.combat?.result?.kind === 'victory' && !state.combat.result.coffer) purse = state;
    }
    expect(purse).toBeTruthy();
    const before = victoryPanelText(purse!);
    expect(before).toContain('A purse can be counted');
    expect(before).toContain('Search the spoils');
    expect(before).not.toMatch(/\d+ gold/);
    expect(victorySpoilsView(purse!).gold).toBeNull();
    for (const item of purse!.loot?.items ?? []) expect(before).not.toContain(itemLabel(item));
    const rolledGold = purse!.loot!.gold;
    const rolledItems = purse!.loot!.items.map((item) => item.instanceId);
    const purseLog = purse!.combat!.log.join('\n');
    expect(purseLog).toMatch(/Victory\. \d+ XP each\. A purse can be counted\./);
    expect(purseLog).not.toContain(`${rolledGold} gold`);
    for (const item of purse!.loot?.items ?? []) expect(purseLog).not.toContain(itemLabel(item));
    const searched = applyAction(purse!, { type: 'ACK_COMBAT' }).state;
    expect(searched.screen).toBe('loot');
    expect(searched.loot?.gold).toBe(rolledGold);
    expect(searched.loot?.items.map((item) => item.instanceId)).toEqual(rolledItems);

    let coffer: GameState | null = null;
    for (let seed = 1; seed <= 50 && !coffer; seed++) {
      let state = company('fighter', seed + 80);
      state = beginCombat(state, ['wolf'], 'wander', `coffer_${seed}`).state;
      for (const enemy of state.combat!.enemies) enemy.hp = 0;
      state = settleCombat(state, []).state;
      if (state.combat?.result?.coffer) coffer = state;
    }
    expect(coffer).toBeTruthy();
    const cofferText = victoryPanelText(coffer!);
    expect(cofferText).toContain('A coffer was left behind');
    expect(cofferText).toContain('Open the coffer');
    expect(cofferText).not.toMatch(/\d+ gold/);
    const sealed = coffer!.chest?.sealedItems ?? [];
    for (const item of sealed) expect(cofferText).not.toContain(itemLabel(item));
    expect(cofferText).not.toContain(`${coffer!.chest?.sealedGold} gold`);
  });

  it('drinks a healing potion below the threshold and skips a nearly full bar', () => {
    let state = company('fighter', 110);
    state.dungeon!.lightKind = 'mag_light';
    state.dungeon!.lightUntilStep = 80;
    state.dungeon!.torchBearerId = null;
    const mender = memberByRole(state, 'mender');
    mender.mp = 0;
    const scout = memberByRole(state, 'scout');
    scout.inventory.push({ instanceId: 'pot_low', templateId: 'con_potion', isIdentified: true, quantity: 1 });
    scout.hp = Math.max(1, Math.floor(scout.maxHp * 0.25));
    const lowHp = scout.hp;
    state = beginCombat(state, ['wolf'], 'wander', 'drink_low').state;
    state.combat!.enemies[0].hp = state.combat!.enemies[0].maxHp;
    state = forceTurn(state, scout.id);
    expect(findMember(state.party, scout.id)!.hp).toBeGreaterThan(lowHp);
    expect(findMember(state.party, scout.id)!.inventory.some((item) => item.instanceId === 'pot_low')).toBe(false);
    expect(state.combat!.log.some((line) => /drinks Healing Potion/.test(line))).toBe(true);

    let full = company('fighter', 111);
    full.dungeon!.lightKind = 'mag_light';
    full.dungeon!.lightUntilStep = 80;
    full.dungeon!.torchBearerId = null;
    memberByRole(full, 'mender').mp = 0;
    const hale = memberByRole(full, 'scout');
    hale.inventory.push({ instanceId: 'pot_full', templateId: 'con_potion', isIdentified: true, quantity: 1 });
    hale.hp = Math.max(1, hale.maxHp - 1);
    full = beginCombat(full, ['wolf'], 'wander', 'drink_full').state;
    full = forceTurn(full, hale.id);
    expect(findMember(full.party, hale.id)!.inventory.some((item) => item.instanceId === 'pot_full')).toBe(true);
  });

  it('leaves the potion corked when a healer can treat that mercenary first', () => {
    let state = company('fighter', 112);
    state.dungeon!.lightKind = 'mag_light';
    state.dungeon!.lightUntilStep = 80;
    state.dungeon!.torchBearerId = null;
    const mender = memberByRole(state, 'mender');
    expect(mender.mp).toBeGreaterThanOrEqual(2);
    const scout = memberByRole(state, 'scout');
    scout.inventory.push({ instanceId: 'pot_wait', templateId: 'con_potion', isIdentified: true, quantity: 1 });
    scout.hp = Math.max(1, Math.floor(scout.maxHp * 0.25));
    for (const member of state.party) {
      if (member && member.id !== scout.id) member.hp = member.maxHp;
    }
    state = beginCombat(state, ['wolf'], 'wander', 'drink_wait').state;
    state.combat!.enemies[0].hp = state.combat!.enemies[0].maxHp;
    state = forceTurn(state, scout.id);
    expect(findMember(state.party, scout.id)!.inventory.some((item) => item.instanceId === 'pot_wait')).toBe(true);
  });

  it('does not waste a potion when the fight is almost won, and never drinks from another pack', () => {
    let state = company('fighter', 113);
    state.dungeon!.lightKind = 'mag_light';
    state.dungeon!.lightUntilStep = 80;
    state.dungeon!.torchBearerId = null;
    memberByRole(state, 'mender').mp = 0;
    const scout = memberByRole(state, 'scout');
    scout.inventory.push({ instanceId: 'pot_end', templateId: 'con_potion', isIdentified: true, quantity: 1 });
    scout.hp = Math.max(1, Math.floor(scout.maxHp * 0.2));
    state = beginCombat(state, ['rat'], 'wander', 'drink_end').state;
    state.combat!.enemies[0].hp = 1;
    state = forceTurn(state, scout.id);
    expect(findMember(state.party, scout.id)!.inventory.some((item) => item.instanceId === 'pot_end')).toBe(true);

    let other = company('fighter', 114);
    other.dungeon!.lightKind = 'mag_light';
    other.dungeon!.lightUntilStep = 80;
    other.dungeon!.torchBearerId = null;
    memberByRole(other, 'mender').mp = 0;
    const hero = partyMembers(other.party).find((member) => member.controller === 'player')!;
    hero.inventory.push({ instanceId: 'pot_hero', templateId: 'con_potion', isIdentified: true, quantity: 1 });
    const needy = memberByRole(other, 'scout');
    needy.hp = Math.max(1, Math.floor(needy.maxHp * 0.2));
    other = beginCombat(other, ['wolf'], 'wander', 'drink_other').state;
    other.combat!.enemies[0].hp = other.combat!.enemies[0].maxHp;
    other = forceTurn(other, needy.id);
    expect(findMember(other.party, hero.id)!.inventory.some((item) => item.instanceId === 'pot_hero')).toBe(true);
    expect(findMember(other.party, needy.id)!.hp).toBe(needy.hp);
  });

  it('offers a drink out of combat only when no healer has the mana, and does not drink until Yes', () => {
    let state = company('fighter', 115);
    const mender = memberByRole(state, 'mender');
    mender.mp = 0;
    const scout = memberByRole(state, 'scout');
    scout.inventory.push({ instanceId: 'pot_offer', templateId: 'con_potion', isIdentified: true, quantity: 1 });
    scout.hp = Math.max(1, Math.floor(scout.maxHp * 0.4));
    const hp = scout.hp;
    maybeOfferCare(state);
    expect(state.drinkOffer?.open).toBe(true);
    expect(state.partyChat.some((message) => message.text.includes(`${scout.name}: drink a Healing Potion?`))).toBe(true);
    expect(findMember(state.party, scout.id)!.hp).toBe(hp);
    state = applyAction(state, { type: 'ANSWER_DRINK_OFFER', accept: true, offerId: state.drinkOffer?.id }).state;
    expect(findMember(state.party, scout.id)!.hp).toBeGreaterThan(hp);
    expect(state.log.some((entry) => entry.text.includes('drinks Healing Potion'))).toBe(true);
  });
});
