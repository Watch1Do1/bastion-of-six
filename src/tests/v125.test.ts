import { describe, expect, it } from 'vitest';
import { applyAction } from '../rules/reducer';
import { createNewGame } from '../rules/newGame';
import { createCharacter } from '../rules/character';
import { corridorBrightness, faceShade, visibleBrickCourses } from '../render/corridorLight';
import { corridorScale } from '../render/corridorView';
import { lightStepsPhrase, maybeOfferLight, maybeOfferTorch, tickLight } from '../rules/explore';
import { settleFallen } from '../rules/fallen';
import { deserializeState, serializeState } from '../rules/save';
import { repairRecoveredMercenaries } from '../rules/mercenaries';
import type { GameState, ItemInstance } from '../rules/types';

function company(): GameState {
  let state = createNewGame(64, 1);
  const hero = createCharacter({
    id: 'chr_hero',
    name: 'Aldric',
    race: 'human',
    baseClass: 'mage',
    attributes: { str: 9, dex: 12, con: 12, int: 16, faith: 10, luk: 10 },
    instanceIds: ['a', 'b', 'c', 'd'],
  });
  state = applyAction(state, { type: 'ADD_CHARACTER', character: hero }).state;
  state = applyAction(state, { type: 'FINISH_CREATION', now: 2 }).state;
  state = applyAction(state, { type: 'CLAIM_STARTERS' }).state;
  return state;
}

function member(state: GameState, name: string) {
  const found = state.party.find((slot) => slot?.name === name);
  if (!found) throw new Error(`missing ${name}`);
  return found;
}

function buckler(identified = true): ItemInstance {
  return { instanceId: 'warded_buckler', templateId: 'off_buckler', isIdentified: identified, quantity: 1 };
}

function litDelve(): GameState {
  let state = company();
  state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
  const hero = member(state, 'Aldric');
  const torch = hero.inventory.find((item) => item.templateId === 'con_torch');
  if (!torch) throw new Error('missing torch');
  state = applyAction(state, { type: 'USE_ITEM', characterId: hero.id, instanceId: torch.instanceId, targetId: hero.id }).state;
  return state;
}

describe('v12.5 corridor fidelity', () => {
  it('keeps standard perspective and shows about seven brick courses on the near wall', () => {
    expect(corridorScale(0)).toBe(1);
    expect(corridorScale(1)).toBeCloseTo(0.6);
    expect(visibleBrickCourses()).toBeGreaterThanOrEqual(6);
    expect(visibleBrickCourses()).toBeLessThanOrEqual(8);
  });

  it('darkens with depth, keeps torch depths readable, and shades side walls', () => {
    expect(corridorBrightness('torch', 0)).toBeGreaterThan(corridorBrightness('torch', 2));
    expect(corridorBrightness('torch', 2)).toBeGreaterThan(corridorBrightness('torch', 4));
    expect(corridorBrightness('torch', 3)).toBeGreaterThan(0.5);
    expect(corridorBrightness('dark', 1)).toBeGreaterThan(corridorBrightness('dark', 2));
    expect(corridorBrightness('dark', 3)).toBeGreaterThan(0.05);
    expect(corridorBrightness('light', 4)).toBeGreaterThan(corridorBrightness('torch', 4));
    expect(faceShade('side', 'torch')).toBeLessThan(faceShade('front', 'torch'));
  });
});

describe('v12.5 equip reasons', () => {
  it('shows why a torchbearer cannot loot-equip a shield, then passes the torch and equips it', () => {
    let state = litDelve();
    const hero = member(state, 'Aldric');
    const hobb = member(state, 'Hobb');
    expect(state.dungeon?.torchBearerId).toBe(hero.id);
    const shield = buckler();
    state.screen = 'loot';
    state.loot = {
      title: 'Spoils',
      gold: 0,
      items: [shield],
      revealedCount: 1,
      phase: 'assign',
      assignments: { [shield.instanceId]: hero.id },
      afterBoss: false,
    };
    state = applyAction(state, { type: 'LOOT_EQUIP', instanceId: shield.instanceId }).state;
    expect(member(state, 'Aldric').equipment.offHand).toBeUndefined();
    expect(state.equipNotice?.reason).toBe('Aldric is holding the torch. Pass the torch to equip a shield.');
    expect(state.equipNotice?.torch).toBe(true);
    expect(state.log.some((entry) => entry.text === state.equipNotice?.reason)).toBe(true);

    state = applyAction(state, {
      type: 'EQUIP_PASS_TORCH',
      characterId: hero.id,
      instanceId: shield.instanceId,
      bearerId: hobb.id,
      fromLoot: true,
    }).state;
    expect(state.dungeon?.torchBearerId).toBe(hobb.id);
    expect(member(state, 'Aldric').equipment.offHand).toBe(shield.instanceId);
    expect(state.equipNotice).toBeNull();
  });

  it('equips an off-hand from the sheet in town and in the field when no torch is held', () => {
    let town = company();
    const townHero = member(town, 'Aldric');
    townHero.inventory.push(buckler());
    town = applyAction(town, { type: 'EQUIP', characterId: townHero.id, instanceId: 'warded_buckler' }).state;
    expect(member(town, 'Aldric').equipment.offHand).toBe('warded_buckler');

    let field = company();
    field = applyAction(field, { type: 'ENTER_DUNGEON', now: 3 }).state;
    const fieldHero = member(field, 'Aldric');
    fieldHero.inventory.push(buckler());
    field = applyAction(field, { type: 'EQUIP', characterId: fieldHero.id, instanceId: 'warded_buckler' }).state;
    expect(member(field, 'Aldric').equipment.offHand).toBe('warded_buckler');
    expect(field.equipNotice).toBeNull();
  });

  it('lets an unidentified piece be worn, and still names a cursed worn piece and a two-handed weapon', () => {
    let state = company();
    const hero = member(state, 'Aldric');
    hero.inventory.push(buckler(false));
    state = applyAction(state, { type: 'EQUIP', characterId: hero.id, instanceId: 'warded_buckler' }).state;
    expect(member(state, 'Aldric').equipment.offHand).toBe('warded_buckler');
    expect(state.equipNotice).toBeNull();

    state = company();
    const wearer = member(state, 'Aldric');
    wearer.inventory.push({ instanceId: 'cursed_mail', templateId: 'arm_hollow_mail', isIdentified: true, quantity: 1 });
    wearer.equipment.armor = 'cursed_mail';
    wearer.inventory.push({ instanceId: 'plain_mail', templateId: 'arm_chain', isIdentified: true, quantity: 1 });
    state = applyAction(state, { type: 'EQUIP', characterId: wearer.id, instanceId: 'plain_mail' }).state;
    expect(state.equipNotice?.reason).toMatch(/cursed/);

    state = company();
    const archer = member(state, 'Aldric');
    archer.inventory.push({ instanceId: 'bow', templateId: 'wpn_shortbow', isIdentified: true, quantity: 1 });
    archer.equipment.mainHand = 'bow';
    archer.inventory.push(buckler());
    state = applyAction(state, { type: 'EQUIP', characterId: archer.id, instanceId: 'warded_buckler' }).state;
    expect(state.equipNotice?.reason).toMatch(/both hands/);
  });

  it('casts Light and equips the shield when the torchbearer knows the spell', () => {
    let state = litDelve();
    const hero = member(state, 'Aldric');
    expect(hero.knownSpellIds).toContain('mag_light');
    hero.inventory.push(buckler());
    state = applyAction(state, { type: 'EQUIP', characterId: hero.id, instanceId: 'warded_buckler' }).state;
    expect(state.equipNotice?.torch).toBe(true);
    const mp = member(state, 'Aldric').mp;
    state = applyAction(state, {
      type: 'EQUIP_CAST_LIGHT',
      characterId: hero.id,
      instanceId: 'warded_buckler',
      casterId: hero.id,
      fromLoot: false,
    }).state;
    expect(state.dungeon?.lightKind).toBe('mag_light');
    expect(member(state, 'Aldric').mp).toBe(mp - 2);
    expect(member(state, 'Aldric').equipment.offHand).toBe('warded_buckler');
  });
});

describe('v12.5 fallen offers and torch wording', () => {
  it('says one step, and offers the next torch when the lit torch is low', () => {
    expect(lightStepsPhrase(1)).toBe('1 step of light left');
    expect(lightStepsPhrase(2)).toBe('2 steps of light left');
    let state = litDelve();
    const hero = member(state, 'Aldric');
    expect(hero.inventory.some((item) => item.templateId === 'con_torch')).toBe(true);
    state.dungeon!.lightUntilStep = state.dungeon!.steps + 1;
    state.dungeon!.lightWarnShown = false;
    tickLight(state);
    maybeOfferTorch(state);
    expect(state.log.some((entry) => entry.text.includes('1 step of light remains'))).toBe(true);
    expect(state.torchOffer?.open).toBe(true);
    expect(state.partyChat.some((message) => message.offer === 'torch' && message.offerOpen)).toBe(true);
    const lit = applyAction(state, { type: 'ANSWER_TORCH_OFFER', accept: true }).state;
    expect(lit.dungeon?.lightKind).toBe('torch');
    expect(lit.torchOffer?.open).toBe(false);
  });

  it('does not let a fallen mender offer or cast Light, and clears a stale offer when they fall', () => {
    let state = company();
    state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
    const mender = state.party.find((slot) => slot?.mercRole === 'mender');
    if (!mender) throw new Error('missing mender');
    expect(mender.knownSpellIds).toContain('mag_light');
    state.party = state.party.map((slot) => (slot?.id === mender.id ? { ...slot, hp: 0, dead: true } : slot)) as typeof state.party;
    state.dungeon!.lightKind = null;
    state.dungeon!.lightUntilStep = -1;
    state.dungeon!.stepsSinceEncounter = 0;
    settleFallen(state);
    maybeOfferLight(state);
    expect(state.lightOffer?.open ?? false).toBe(false);
    expect(state.partyChat.some((message) => message.fromId === mender.id && message.offer === 'light' && message.offerOpen)).toBe(false);
    const cast = applyAction(state, { type: 'CAST_EXPLORE', casterId: mender.id, spellId: 'mag_light' }).state;
    expect(cast.dungeon?.lightKind).not.toBe('mag_light');

    state = company();
    state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
    const livingMender = state.party.find((slot) => slot?.mercRole === 'mender');
    if (!livingMender) throw new Error('missing mender');
    state.lightOffer = { mercId: livingMender.id, spellId: 'mag_light', manaCost: 2, open: true };
    state.partyChat = [{
      id: 'offer_mender',
      t: 1,
      fromId: livingMender.id,
      fromName: livingMender.name,
      text: `${livingMender.name}: Shall I cast Light? (2 MP)`,
      kind: 'offer',
      offer: 'light',
      offerOpen: true,
    }];
    state.party = state.party.map((slot) => (slot?.id === livingMender.id ? { ...slot, hp: 0, dead: false } : slot)) as typeof state.party;
    settleFallen(state);
    expect(state.lightOffer?.open).toBe(false);
    expect(state.partyChat.find((message) => message.id === 'offer_mender')?.offerOpen).toBe(false);
    const answered = applyAction(state, { type: 'ANSWER_LIGHT_OFFER', accept: true }).state;
    expect(answered.dungeon?.lightKind).not.toBe('mag_light');
  });

  it('stores the reduce motion option', () => {
    let state = company();
    state = applyAction(state, { type: 'SET_REDUCE_MOTION', enabled: true }).state;
    expect(state.reduceMotion).toBe(true);
  });
});

describe('v12.5 mercenary recovery', () => {
  it('puts a recovered mercenary back in the field, alive, at half health', () => {
    let state = company();
    state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
    const merc = state.party.find((slot) => slot?.mercRole);
    if (!merc) throw new Error('missing mercenary');
    const half = Math.max(1, Math.round(merc.maxHp * 0.5));
    state.party = state.party.map((slot) => (slot?.id === merc.id ? { ...slot, hp: 0, dead: true } : slot)) as typeof state.party;
    state = applyAction(state, { type: 'RETURN_TO_TOWN', now: 4 }).state;
    expect(state.screen).toBe('town');
    expect(state.heroes[0]?.mercenaries.find((entry) => entry.character.id === merc.id)?.needsRecovery).toBe(true);
    state.gold = Math.max(state.gold, 18);
    state = applyAction(state, { type: 'TEMPLE_RECOVER_MERC', mercenaryId: merc.id }).state;
    const live = state.party.find((slot) => slot?.id === merc.id);
    expect(live?.dead).toBe(false);
    expect(live?.hp).toBe(half);
    expect(state.heroes[0]?.fieldIds).toContain(merc.id);
    expect(state.heroes[0]?.mercenaries.find((entry) => entry.character.id === merc.id)?.needsRecovery).toBe(false);
    expect(state.heroes[0]?.mercenaries.find((entry) => entry.character.id === merc.id)?.character.hp).toBe(half);
  });

  it('redeploys a recovered mercenary whose town party copy is still fallen', () => {
    let state = company();
    state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
    const merc = state.party.find((slot) => slot?.mercRole);
    if (!merc) throw new Error('missing mercenary');
    const half = Math.max(1, Math.round(merc.maxHp * 0.5));
    state.party = state.party.map((slot) => (slot?.id === merc.id ? { ...slot, hp: 0, dead: true } : slot)) as typeof state.party;
    state = applyAction(state, { type: 'RETURN_TO_TOWN', now: 4 }).state;
    const hero = state.heroes[0]!;
    const record = hero.mercenaries.find((entry) => entry.character.id === merc.id)!;
    record.needsRecovery = false;
    record.character = { ...record.character, dead: false, hp: half, statuses: [] };
    hero.fieldIds = hero.fieldIds.filter((id) => id !== merc.id);
    state.party = state.party.map((slot) => (slot?.id === merc.id ? { ...slot, hp: 0, dead: true } : slot)) as typeof state.party;
    const loaded = deserializeState(serializeState(state));
    repairRecoveredMercenaries(loaded);
    const live = loaded.party.find((slot) => slot?.id === merc.id);
    expect(live?.dead).toBe(false);
    expect(live?.hp).toBe(half);
    expect(loaded.heroes[0]?.fieldIds).toContain(merc.id);
  });
});
