import { describe, expect, it } from 'vitest';
import { applyAction } from '../rules/reducer';
import { createNewGame } from '../rules/newGame';
import { createCharacter } from '../rules/character';
import { maybeOfferLight } from '../rules/explore';
import { stairsFaceCamera } from '../data/dungeon';
import { canStrikeFromSlot } from '../rules/derived';
import { leadershipAccuracy } from '../rules/fallen';
import { beginCombat } from '../rules/combat';
import { deserializeState, serializeState } from '../rules/save';
import { cardTone, hpBarTone, statusTooltip } from '../ui/partyStatus';
import type { Facing, GameState, TrapKind } from '../rules/types';

function company(seed = 71): GameState {
  let state = createNewGame(seed, 1);
  const hero = createCharacter({
    id: 'chr_hero',
    name: 'Borat',
    race: 'human',
    baseClass: 'fighter',
    attributes: { str: 16, dex: 14, con: 14, int: 9, faith: 10, luk: 12 },
    instanceIds: ['a', 'b', 'c', 'd'],
  });
  state = applyAction(state, { type: 'ADD_CHARACTER', character: hero }).state;
  state = applyAction(state, { type: 'FINISH_CREATION', now: 2 }).state;
  state = applyAction(state, { type: 'CLAIM_STARTERS' }).state;
  return state;
}

function darkDelve(seed = 71): GameState {
  let state = company(seed);
  state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
  state.dungeon!.lightKind = null;
  state.dungeon!.lightUntilStep = -1;
  maybeOfferLight(state);
  return state;
}

function openLightOffers(state: GameState) {
  return state.partyChat.filter((message) => message.offer === 'light' && message.offerOpen);
}

function member(state: GameState, name: string) {
  const found = state.party.find((slot) => slot?.name === name);
  if (!found) throw new Error(`missing ${name}`);
  return found;
}

describe('v12.7 light offers', () => {
  it('casts Light on Yes and dismisses on No, removing the buttons', () => {
    let yes = darkDelve();
    const hobb = member(yes, 'Hobb');
    expect(yes.lightOffer?.open).toBe(true);
    expect(openLightOffers(yes)).toHaveLength(1);
    const mp = hobb.mp;
    const offerId = yes.lightOffer?.id;
    yes = applyAction(yes, { type: 'ANSWER_LIGHT_OFFER', accept: true, offerId }).state;
    expect(member(yes, 'Hobb').mp).toBe(mp - 2);
    expect(yes.dungeon?.lightKind).toBe('mag_light');
    expect(yes.log.some((entry) => entry.text.includes('Hobb casts Light'))).toBe(true);
    expect(openLightOffers(yes)).toHaveLength(0);
    expect(yes.partyChat.some((message) => message.offer === 'light' && message.resolved === 'Light cast')).toBe(true);

    let no = darkDelve(72);
    const noId = no.lightOffer?.id;
    no = applyAction(no, { type: 'ANSWER_LIGHT_OFFER', accept: false, offerId: noId }).state;
    expect(no.dungeon?.lightKind).toBeNull();
    expect(openLightOffers(no)).toHaveLength(0);
    expect(no.partyChat.some((message) => message.offer === 'light' && message.resolved === 'Declined')).toBe(true);
  });

  it('keeps one offer per caster and resolves Yes after a re-post', () => {
    let state = darkDelve(73);
    const firstId = state.lightOffer?.id;
    expect(firstId).toBeTruthy();
    state.lightOffer = { ...state.lightOffer!, open: false };
    maybeOfferLight(state);
    expect(state.lightOffer?.open).toBe(true);
    expect(state.lightOffer?.id).not.toBe(firstId);
    expect(openLightOffers(state)).toHaveLength(1);
    expect(state.partyChat.filter((message) => message.offer === 'light' && message.offerId === firstId && message.offerOpen)).toHaveLength(0);

    const stale = applyAction(state, { type: 'ANSWER_LIGHT_OFFER', accept: true, offerId: firstId }).state;
    expect(stale.dungeon?.lightKind).toBe('mag_light');
    expect(openLightOffers(stale)).toHaveLength(0);
    expect(stale.partyChat.some((message) => message.resolved === 'Light cast')).toBe(true);

    let declined = darkDelve(74);
    declined.lightOffer = { ...declined.lightOffer!, open: false };
    maybeOfferLight(declined);
    const liveId = declined.lightOffer?.id;
    declined = applyAction(declined, { type: 'ANSWER_LIGHT_OFFER', accept: false, offerId: liveId }).state;
    expect(openLightOffers(declined)).toHaveLength(0);
    expect(declined.partyChat.some((message) => message.resolved === 'Declined')).toBe(true);
  });

  it('shows Already lit when Yes is clicked after a torch is lit, and does not offer while the torch is bright', () => {
    let state = darkDelve(75);
    const hero = member(state, 'Borat');
    const torch = hero.inventory.find((item) => item.templateId === 'con_torch');
    if (!torch) throw new Error('missing torch');
    state = applyAction(state, { type: 'USE_ITEM', characterId: hero.id, instanceId: torch.instanceId, targetId: hero.id }).state;
    expect(state.dungeon?.lightKind).toBe('torch');
    expect(state.lightOffer?.open ?? false).toBe(false);
    expect(openLightOffers(state)).toHaveLength(0);

    state.lightOffer = { id: 'stale_light', mercId: member(state, 'Hobb').id, spellId: 'mag_light', manaCost: 2, open: true };
    state.partyChat = [
      ...state.partyChat,
      {
        id: 'stale_chat',
        t: 1,
        fromId: member(state, 'Hobb').id,
        fromName: 'Hobb',
        text: 'Hobb: Shall I cast Light? (2 MP)',
        kind: 'offer',
        offer: 'light',
        offerOpen: true,
        offerId: 'stale_light',
      },
    ];
    const mp = member(state, 'Hobb').mp;
    state = applyAction(state, { type: 'ANSWER_LIGHT_OFFER', accept: true, offerId: 'stale_light' }).state;
    expect(member(state, 'Hobb').mp).toBe(mp);
    expect(openLightOffers(state)).toHaveLength(0);
    expect(state.partyChat.some((message) => message.resolved === 'Already lit')).toBe(true);
  });
});

describe('v12.7 marching order', () => {
  it('persists a drag reorder and changes front and back effects', () => {
    let state = company(76);
    const heroId = 'chr_hero';
    const heroSlot = state.party.findIndex((slot) => slot?.id === heroId);
    expect(heroSlot).toBeGreaterThanOrEqual(0);
    expect(leadershipAccuracy(state)).toBe(heroSlot <= 2 ? 1 : 0);
    state = applyAction(state, { type: 'MOVE_PARTY', fromIndex: heroSlot, toIndex: 4 }).state;
    expect(state.party[4]?.id).toBe(heroId);
    expect(leadershipAccuracy(state)).toBe(0);
    const hero = member(state, 'Borat');
    expect(canStrikeFromSlot(hero, 4, 'hallway')).toBe(false);
    expect(canStrikeFromSlot(hero, 0, 'hallway')).toBe(true);
    const saved = deserializeState(serializeState(state));
    expect(saved.party[4]?.id).toBe(heroId);

    state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
    state = beginCombat(state, ['rat'], 'wander', 'order_lock').state;
    const locked = applyAction(state, { type: 'MOVE_PARTY', fromIndex: 4, toIndex: 0 }).state;
    expect(locked.party[4]?.id).toBe(heroId);
    expect(locked.log.some((entry) => entry.text === 'Order is locked during a fight')).toBe(true);
  });
});

describe('v12.7 stairs facing', () => {
  it('shows stairs in exactly one facing on each stairs cell', () => {
    const cells: Array<[number, number, number]> = [
      [0, 1, 1],
      [0, 8, 13],
      [1, 1, 1],
      [1, 13, 13],
      [2, 1, 1],
    ];
    for (const [floor, x, y] of cells) {
      const shown = ([0, 1, 2, 3] as Facing[]).filter((facing) => stairsFaceCamera(floor, x, y, facing));
      expect(shown).toHaveLength(1);
    }
  });
});

describe('v12.7 chest traps', () => {
  const rooms: Array<{ floor: number; x: number; y: number; trap: TrapKind; hit: string }> = [
    { floor: 0, x: 12, y: 2, trap: 'poisonNeedle', hit: 'needle' },
    { floor: 1, x: 12, y: 3, trap: 'gas', hit: 'Gas hits' },
    { floor: 2, x: 13, y: 3, trap: 'spikes', hit: 'Spikes catch' },
  ];

  function atChest(floor: number, x: number, y: number, seed: number): GameState {
    let state = company(seed);
    state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
    state.dungeon!.floorIndex = floor;
    state.dungeon!.x = x;
    state.dungeon!.y = y;
    state = applyAction(state, { type: 'OPEN_CHEST' }).state;
    expect(state.screen).toBe('chest');
    return state;
  }

  it('springs undetected and detected traps on room chests and coffers', () => {
    for (const room of rooms) {
      let hidden = atChest(room.floor, room.x, room.y, 80 + room.floor);
      expect(hidden.chest?.trap).toBe(room.trap);
      const opener = member(hidden, 'Borat');
      const hp = opener.hp;
      hidden = applyAction(hidden, { type: 'OPEN_CHEST', characterId: opener.id }).state;
      expect(hidden.screen).toBe('loot');
      expect(hidden.trapBanner).toContain(room.hit);
      if (room.trap === 'gas') {
        expect(hidden.party.some((slot) => slot && slot.hp < slot.maxHp)).toBe(true);
      } else {
        expect(member(hidden, 'Borat').hp).toBeLessThan(hp);
      }
      if (room.trap === 'poisonNeedle') {
        expect(member(hidden, 'Borat').statuses.some((status) => status.id === 'poison')).toBe(true);
      }

      let known = atChest(room.floor, room.x, room.y, 90 + room.floor);
      known.chest!.trapKnown = true;
      known = applyAction(known, { type: 'OPEN_CHEST', characterId: 'chr_hero' }).state;
      expect(known.screen).toBe('chest');
      expect(known.pendingChestOpen?.prompt).toContain('still armed');
      known = applyAction(known, { type: 'OPEN_CHEST', characterId: 'chr_hero', confirmed: true }).state;
      expect(known.screen).toBe('loot');
      expect(known.trapBanner).toContain(room.hit);

      let coffer = company(100 + room.floor);
      coffer.screen = 'chest';
      coffer.chest = {
        id: `coffer_${room.trap}`,
        kind: 'coffer',
        title: 'A battered coffer',
        trap: room.trap,
        trapKnown: false,
        disarmed: false,
        locked: false,
        lockKnown: true,
        unlocked: true,
        gold: 3,
        items: [],
        log: [],
        afterBoss: false,
      };
      coffer = applyAction(coffer, { type: 'OPEN_CHEST', characterId: 'chr_hero' }).state;
      expect(coffer.trapBanner).toContain(room.hit);
    }
  });

  it('leaves the trap quiet after a successful disarm', () => {
    let state = atChest(0, 12, 2, 7);
    const hero = member(state, 'Borat');
    state.party = state.party.map((slot) =>
      slot?.id === hero.id ? { ...slot, baseClass: 'rogue', attributes: { ...slot.attributes, dex: 18, luk: 18 } } : slot,
    ) as typeof state.party;
    let disarmed = false;
    for (let attempt = 0; attempt < 12 && state.chest && !state.chest.disarmed; attempt++) {
      state = applyAction(state, { type: 'DISARM_CHEST', characterId: 'chr_hero' }).state;
      disarmed = !!state.chest?.disarmed;
    }
    expect(disarmed).toBe(true);
    const hp = member(state, 'Borat').hp;
    state = applyAction(state, { type: 'OPEN_CHEST', characterId: 'chr_hero' }).state;
    expect(state.screen).toBe('loot');
    expect(member(state, 'Borat').hp).toBe(hp);
    expect(state.trapBanner ?? '').not.toContain('needle');
  });
});

describe('v12.7 party status', () => {
  it('marks poison, wounds, and fallen cards', () => {
    const state = company(77);
    const hero = member(state, 'Borat');
    expect(cardTone({ ...hero, statuses: [{ id: 'poison', remaining: 2, potency: 1 }] })).toBe('poison');
    expect(cardTone({ ...hero, hp: Math.floor(hero.maxHp * 0.4) })).toBe('wounded');
    expect(cardTone({ ...hero, hp: Math.floor(hero.maxHp * 0.2) })).toBe('critical');
    expect(cardTone({ ...hero, hp: 0, dead: true })).toBe('fallen');
    expect(hpBarTone(Math.floor(hero.maxHp * 0.2), hero.maxHp, false)).toBe('critical');
    expect(statusTooltip({ id: 'poison', remaining: 2, potency: 1 })).toBe('Poisoned: 2 steps left');
  });
});
