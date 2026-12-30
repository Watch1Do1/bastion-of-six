import { describe, expect, it } from 'vitest';
import { applyAction } from '../rules/reducer';
import { createNewGame } from '../rules/newGame';
import { createCharacter, refreshDerived } from '../rules/character';
import { xpToReach } from '../data/progression';
import type { Character, GameState } from '../rules/types';

function company(): GameState {
  let state = createNewGame(64, 1);
  const hero = createCharacter({
    id: 'chr_hero',
    name: 'Aldric',
    race: 'human',
    baseClass: 'fighter',
    attributes: { str: 15, dex: 12, con: 14, int: 9, faith: 10, luk: 10 },
    instanceIds: ['a', 'b', 'c', 'd'],
  });
  state = applyAction(state, { type: 'ADD_CHARACTER', character: hero }).state;
  state = applyAction(state, { type: 'FINISH_CREATION', now: 2 }).state;
  state = applyAction(state, { type: 'CLAIM_STARTERS' }).state;
  return state;
}

function member(state: GameState, name: string): Character {
  const found = state.party.find((slot) => slot?.name === name);
  if (!found) throw new Error(`missing ${name}`);
  return found;
}

describe('v12.4 mercenary training', () => {
  it('field-trains a ready mercenary in the dungeon and leaves the hero waiting', () => {
    let state = company();
    state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
    const scout = refreshDerived({ ...member(state, 'Corin'), level: 2, xp: xpToReach(3), levelHpGains: [4] });
    state.party = state.party.map((slot) => (slot?.id === scout.id ? scout : slot)) as typeof state.party;
    const hero = member(state, 'Aldric');
    hero.xp = xpToReach(2);
    const beforeMax = scout.maxHp;
    state = applyAction(state, { type: 'TURN', dir: 'right' }).state
    const trained = member(state, 'Corin');
    expect(trained.level).toBe(3);
    expect(trained.fieldTrained).toBe(true);
    expect(trained.lockedArtIds).toContain('rog_set_ambush');
    const gained = trained.levelHpGains?.[trained.levelHpGains.length - 1] ?? 0;
    const full = gained + (trained.fieldHpOwed ?? 0);
    expect(gained).toBe(Math.max(1, Math.round(full * 0.75)));
    expect(trained.maxHp).toBeGreaterThan(beforeMax);
    expect(trained.maxHp).toBe(beforeMax + gained);
    expect(member(state, 'Aldric').level).toBe(1);
    expect(state.log.some((entry) => entry.text === 'Corin field-trains to level 3.')).toBe(true);
    expect(state.log.some((entry) => entry.text.includes('Corin') && entry.text.includes('ready to train'))).toBe(false);
  });

  it('finishes mercenary training for free when the company returns to town', () => {
    let state = company();
    state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
    const scout = member(state, 'Corin');
    scout.level = 2;
    scout.xp = xpToReach(3);
    scout.levelHpGains = [4];
    state = applyAction(state, { type: 'TURN', dir: 'right' }).state
    const field = member(state, 'Corin');
    const fieldMax = field.maxHp;
    const owed = field.fieldHpOwed ?? 0;
    const gold = state.gold;
    state = applyAction(state, { type: 'RETURN_TO_TOWN', now: 4 }).state;
    const finished = member(state, 'Corin');
    expect(state.screen).toBe('town');
    expect(finished.level).toBe(3);
    expect(finished.fieldTrained).toBe(false);
    expect(finished.lockedArtIds ?? []).toEqual([]);
    expect(finished.maxHp).toBe(fieldMax + owed);
    expect(finished.hp).toBe(finished.maxHp);
    expect(state.gold).toBe(gold);
    expect(state.townNotice).toMatch(/Corin reached level 3 \(\+\d+ HP\)\./);
  });

  it('fully trains a mercenary in town when the field lesson never started', () => {
    let state = company();
    state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
    const mender = refreshDerived({ ...member(state, 'Hobb'), level: 3, xp: xpToReach(4), levelHpGains: [3, 3] });
    state.party = state.party.map((slot) => (slot?.id === mender.id ? mender : slot)) as typeof state.party;
    const before = mender.maxHp;
    const gold = state.gold;
    state = applyAction(state, { type: 'RETURN_TO_TOWN', now: 4 }).state;
    const grown = member(state, 'Hobb');
    expect(grown.level).toBe(4);
    expect(grown.fieldTrained).toBeFalsy();
    expect(grown.knownSpellIds).toContain('clr_kindle_fallen');
    expect(grown.maxHp).toBeGreaterThan(before);
    expect(state.gold).toBe(gold);
    expect(state.townNotice).toMatch(/Hobb reached level 4 \(\+\d+ HP\)\./);
  });
});
