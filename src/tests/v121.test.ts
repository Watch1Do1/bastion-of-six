import { describe, expect, it } from 'vitest';
import { applyAction } from '../rules/reducer';
import { createNewGame } from '../rules/newGame';
import { createCharacter } from '../rules/character';
import { deserializeState, serializeState } from '../rules/save';
import { heroPortraitChoices } from '../data/art';
import { isEncumbered } from '../rules/carry';
import { xpToReach } from '../data/progression';
import type { GameState } from '../rules/types';

function heroState(baseClass: 'fighter' | 'mage' | 'rogue' = 'fighter', seed = 21): GameState {
  let state = createNewGame(seed, 1);
  const hero = createCharacter({
    id: 'chr_hero',
    name: 'Aldric',
    race: 'human',
    baseClass,
    attributes: { str: 15, dex: 12, con: 14, int: 14, faith: 10, luk: 12 },
    instanceIds: ['a', 'b', 'c', 'd'],
  });
  state = applyAction(state, { type: 'ADD_CHARACTER', character: hero }).state;
  state = applyAction(state, { type: 'FINISH_CREATION', now: 2 }).state;
  return state;
}

describe('v12.1 rules', () => {
  it('shows both portraits for the calling, and every portrait when asked', () => {
    expect(heroPortraitChoices('human', 'fighter')).toEqual(['human_fighter_01', 'human_fighter_02']);
    expect(heroPortraitChoices('elf', undefined, 'umbral')).toEqual(['elf_umbral_01', 'elf_umbral_02']);
    expect(heroPortraitChoices('human', 'fighter', undefined, true)).toContain('human_cleric_01');
    expect(heroPortraitChoices('human', 'fighter', undefined, true)).toContain('merc_scout');
    const state = heroState();
    expect(state.party.find((member) => member?.id === 'chr_hero')).not.toHaveProperty('sex');
    expect(state.party.find((member) => member?.id === 'chr_hero')).not.toHaveProperty('gender');
    expect(state.version).toBe(2);
  });

  it('rewrites older saves to version 2 and fills the new fields', () => {
    const state = heroState();
    const raw = JSON.parse(serializeState(state)) as Omit<GameState, 'version'> & { version: number };
    raw.version = 6;
    delete (raw as { partyChat?: unknown }).partyChat;
    const member = raw.party.find((entry) => entry?.id === 'chr_hero')!;
    const legacyHero = member as typeof member & { gender?: string; sex?: string };
    legacyHero.gender = 'male';
    legacyHero.sex = 'female';
    delete member.autoCastLight;
    const loaded = deserializeState(JSON.stringify(raw));
    const loadedHero = loaded.party.find((entry) => entry?.id === 'chr_hero');
    expect(loaded.version).toBe(2);
    expect(loaded.partyChat).toEqual([]);
    expect(loadedHero).not.toHaveProperty('gender');
    expect(loadedHero).not.toHaveProperty('sex');
    expect(loadedHero?.autoCastLight).toBe(false);
    expect(loadedHero?.lockedSpellIds).toEqual([]);
  });

  it('sells torches in packs of ten', () => {
    let state = heroState();
    state.gold = 200;
    const before = state.party.find((member) => member?.id === 'chr_hero')!.inventory.find((item) => item.templateId === 'con_torch')?.quantity ?? 0;
    state = applyAction(state, { type: 'ENTER_BUILDING', building: 'store' }).state;
    state = applyAction(state, { type: 'STORE_BUY', templateId: 'con_torch', characterId: 'chr_hero' }).state;
    const after = state.party.find((member) => member?.id === 'chr_hero')!.inventory.find((item) => item.templateId === 'con_torch')?.quantity ?? 0;
    expect(after).toBe(before + 10);
    expect(state.gold).toBe(120);
  });

  it('stows the shield when a torch is lit and restores it when the torch is passed', () => {
    let state = heroState();
    state = applyAction(state, { type: 'CLAIM_STARTERS' }).state;
    state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
    const hero = state.party.find((member) => member?.id === 'chr_hero')!;
    expect(hero.equipment.offHand).toBeTruthy();
    const torch = hero.inventory.find((item) => item.templateId === 'con_torch')!;
    state = applyAction(state, { type: 'USE_ITEM', characterId: hero.id, instanceId: torch.instanceId, targetId: hero.id }).state;
    const lit = state.party.find((member) => member?.id === 'chr_hero')!;
    expect(lit.equipment.offHand).toBeUndefined();
    expect(lit.stowedOffHand).toBeTruthy();
    const other = state.party.find((member) => member && member.id !== 'chr_hero' && !member.dead)!;
    state = applyAction(state, { type: 'SET_TORCH_BEARER', characterId: other.id }).state;
    const restored = state.party.find((member) => member?.id === 'chr_hero')!;
    expect(restored.equipment.offHand).toBeTruthy();
    expect(restored.stowedOffHand).toBeUndefined();
  });

  it('lets the chosen companion disarm and springs an armed chest when it is opened', () => {
    let state = heroState('rogue', 7);
    state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
    state.dungeon!.x = 12;
    state.dungeon!.y = 2;
    state = applyAction(state, { type: 'OPEN_CHEST' }).state;
    expect(state.chest?.trap).toBe('poisonNeedle');
    const hp = state.party.reduce((sum, member) => sum + (member?.hp ?? 0), 0);
    state = applyAction(state, { type: 'OPEN_CHEST' }).state;
    const after = state.party.reduce((sum, member) => sum + (member?.hp ?? 0), 0);
    expect(after).toBeLessThan(hp);
    expect(state.log.some((entry) => entry.text.includes('needle') || entry.text.includes('Poisoned'))).toBe(true);

    let again = heroState('rogue', 7);
    again = applyAction(again, { type: 'ENTER_DUNGEON', now: 3 }).state;
    again.dungeon!.x = 12;
    again.dungeon!.y = 2;
    again = applyAction(again, { type: 'OPEN_CHEST' }).state;
    again = applyAction(again, { type: 'DISARM_CHEST', characterId: 'chr_hero' }).state;
    expect(again.chest?.log.some((line) => line.includes('Aldric') && line.includes('d20'))).toBe(true);
  });

  it('keeps a locked coffer shut until the lock is worked', () => {
    let state = heroState();
    state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
    state.screen = 'chest';
    state.chest = {
      id: 'coffer_test',
      kind: 'coffer',
      title: 'A battered coffer',
      trap: null,
      trapKnown: true,
      disarmed: true,
      locked: true,
      lockKnown: true,
      unlocked: false,
      gold: 4,
      items: [],
      log: [],
      afterBoss: false,
    };
    state = applyAction(state, { type: 'OPEN_CHEST' }).state;
    expect(state.screen).toBe('chest');
    expect(state.chest?.log.some((line) => line.includes('locked'))).toBe(true);
  });

  it('marks a packed hero encumbered and lets field scrap turn an item into gold', () => {
    let state = heroState();
    state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
    const hero = state.party.find((member) => member?.id === 'chr_hero')!;
    for (let i = 0; i < 14; i++) {
      hero.inventory.push({ instanceId: `junk_${i}`, templateId: 'con_potion', isIdentified: true, quantity: 1 });
    }
    expect(isEncumbered(hero)).toBe(true);
    const gold = state.gold;
    state = applyAction(state, { type: 'SCRAP_ITEM', characterId: hero.id, instanceId: 'junk_0' }).state;
    expect(state.gold).toBeGreaterThan(gold);
    expect(state.party.find((member) => member?.id === 'chr_hero')?.inventory.some((item) => item.instanceId === 'junk_0')).toBe(false);
  });

  it('field-trains at camp for a partial level and finishes the lesson at the hall', () => {
    let state = heroState();
    state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
    state.dungeon!.x = 13;
    state.dungeon!.y = 10;
    state.party.find((member) => member?.id === 'chr_hero')!.xp = xpToReach(2);
    state = applyAction(state, { type: 'START_CAMP' }).state;
    expect(state.screen).toBe('camp');
    const beforeMax = state.party.find((member) => member?.id === 'chr_hero')!.maxHp;
    state = applyAction(state, { type: 'FIELD_TRAIN', characterId: 'chr_hero' }).state;
    const trained = state.party.find((member) => member?.id === 'chr_hero')!;
    expect(trained.level).toBe(2);
    expect(trained.fieldTrained).toBe(true);
    expect(trained.maxHp).toBeGreaterThan(beforeMax);
    const fieldMax = trained.maxHp;
    state = applyAction(state, { type: 'BREAK_CAMP' }).state;
    state.gold = 100;
    state.screen = 'town';
    state = applyAction(state, { type: 'TRAIN_LEVEL_UP', characterId: 'chr_hero' }).state;
    const finished = state.party.find((member) => member?.id === 'chr_hero')!;
    expect(finished.fieldTrained).toBe(false);
    expect(finished.maxHp).toBeGreaterThanOrEqual(fieldMax);
    expect(state.gold).toBeLessThan(100);
  });

  it('posts an identify request and lets the first caster answer it', () => {
    let state = heroState('mage');
    state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
    const mage = state.party.find((member) => member?.id === 'chr_hero')!;
    mage.inventory.push({ instanceId: 'unknown_blade', templateId: 'wpn_fine_sword', isIdentified: false, quantity: 1 });
    const mp = mage.mp;
    state = applyAction(state, { type: 'ASK_IDENTIFY', characterId: 'chr_hero', instanceId: 'unknown_blade' }).state;
    expect(state.identifyRequest?.open).toBe(true);
    expect(state.partyChat.some((message) => message.offer === 'identify')).toBe(true);
    state = applyAction(state, { type: 'ACCEPT_IDENTIFY', casterId: 'chr_hero' }).state;
    const identified = state.party.find((member) => member?.id === 'chr_hero')!;
    expect(identified.inventory.find((item) => item.instanceId === 'unknown_blade')?.isIdentified).toBe(true);
    expect(identified.mp).toBe(mp - 3);
    expect(state.identifyRequest?.open).toBe(false);
  });

  it('gives the Mender Light and offers it when the corridor goes dark', () => {
    let state = heroState();
    state = applyAction(state, { type: 'CLAIM_STARTERS' }).state;
    const mender = state.party.find((member) => member?.mercRole === 'mender');
    expect(mender?.knownSpellIds).toContain('mag_light');
    expect(state.log.some((entry) => entry.text.includes('basic Light'))).toBe(true);
    state = applyAction(state, { type: 'ENTER_DUNGEON', now: 3 }).state;
    state.dungeon!.stepsSinceEncounter = 0;
    state = applyAction(state, { type: 'MOVE', dir: 'forward', now: 40 }).state;
    if (state.screen === 'dungeon') {
      expect(state.lightOffer?.open || state.partyChat.some((message) => message.offer === 'light')).toBe(true);
    }
  });
});
