import { describe, expect, it } from 'vitest';
import manifest from '../data/art-manifest.json';
import {
  PAINTED_PORTRAIT_IDS,
  heroPortraitChoices,
  mercPortraitId,
  mercPortraitLooks,
  portraitChoicesFor,
  portraitForOfferId,
} from '../data/art';
import { MERC_ROLES } from '../data/mercenaries';
import { applyAction } from '../rules/reducer';
import { createCharacter } from '../rules/character';
import { createNewGame } from '../rules/newGame';
import { deserializeState, serializeState } from '../rules/save';
import type { Character, GameState, HumanClassId } from '../rules/types';

function makeHero(id: string, name: string, baseClass: HumanClassId = 'fighter'): Character {
  return createCharacter({
    id,
    name,
    race: 'human',
    baseClass,
    attributes: { str: 16, dex: 13, con: 15, int: 10, faith: 11, luk: 10 },
    instanceIds: [`${id}_a`, `${id}_b`, `${id}_c`],
  });
}

function raiseHero(seed: number): GameState {
  let state = createNewGame(seed, 1);
  state = applyAction(state, { type: 'ADD_CHARACTER', character: makeHero('chr_hero', 'Aldric') }).state;
  state = applyAction(state, { type: 'FINISH_CREATION', now: 2 }).state;
  return state;
}

function openTavern(seed: number): GameState {
  return applyAction(raiseHero(seed), { type: 'ENTER_BUILDING', building: 'tavern' }).state;
}

describe('v12.6 mercenary portraits', () => {
  it('gives each mercenary role two portrait looks and lists them in the player show-all picker', () => {
    expect(PAINTED_PORTRAIT_IDS).toEqual(expect.arrayContaining([
      'merc_guardian',
      'merc_guardian_m',
      'merc_mender',
      'merc_mender_f',
      'merc_scout',
      'merc_scout_m',
      'merc_striker',
      'merc_striker_f',
    ]));
    for (const role of MERC_ROLES) {
      expect(mercPortraitLooks(role)).toHaveLength(2);
      expect(mercPortraitLooks(role)[0]).toBe(mercPortraitId(role));
    }
    const showAll = heroPortraitChoices('human', 'fighter', undefined, true);
    for (const role of MERC_ROLES) {
      for (const id of mercPortraitLooks(role)) expect(showAll).toContain(id);
    }
    expect(showAll).not.toContain('npc_innkeeper');
    expect(manifest.counts.portraits).toBe(23);
    expect(manifest.assets.find((asset) => asset.id === 'merc_mender')?.bytes).toBe(71176);
    expect(manifest.assets.find((asset) => asset.id === 'elf_umbral_01')?.bytes).toBe(53108);
    expect(manifest.assets.find((asset) => asset.id === 'merc_guardian_m')?.bytes).toBe(67652);
    expect(manifest.totalAssetBytes).toBe(manifest.assets.reduce((sum, asset) => sum + asset.bytes, 0));
  });

  it('picks a seeded hire portrait that stays with the offer and the hired mercenary', () => {
    const first = openTavern(21);
    const second = openTavern(21);
    const offers = first.heroes[0]?.hirePool ?? [];
    expect(offers).toHaveLength(4);
    expect(offers.map((offer) => offer.portraitId)).toEqual(second.heroes[0]?.hirePool.map((offer) => offer.portraitId));
    for (const offer of offers) {
      expect(mercPortraitLooks(offer.role)).toContain(offer.portraitId);
      expect(offer).not.toHaveProperty('gender');
      expect(offer).not.toHaveProperty('sex');
    }

    const seen = new Set<string>();
    for (let seed = 1; seed <= 40; seed += 1) {
      for (const offer of openTavern(seed).heroes[0]?.hirePool ?? []) {
        if (offer.portraitId) seen.add(offer.portraitId);
      }
    }
    for (const role of MERC_ROLES) {
      for (const id of mercPortraitLooks(role)) expect(seen.has(id), id).toBe(true);
    }

    let state = first;
    state.gold = 400;
    const offer = state.heroes[0]!.hirePool.find((entry) => entry.role === 'guardian')!;
    const face = offer.portraitId;
    state = applyAction(state, { type: 'HIRE_MERCENARY', offerId: offer.id }).state;
    const hired = state.heroes[0]!.mercenaries.find((merc) => merc.role === 'guardian' && merc.character.portraitId === face);
    expect(hired?.character.portraitId).toBe(face);
    const reloaded = deserializeState(serializeState(state));
    expect(reloaded.heroes[0]?.mercenaries.find((merc) => merc.character.id === hired?.character.id)?.character.portraitId).toBe(face);
    expect(reloaded.party.find((member) => member?.id === hired?.character.id)?.portraitId).toBe(face);
  });

  it('lets the player change a hired mercenary portrait on the sheet and keeps it in the save', () => {
    let state = raiseHero(4);
    state = applyAction(state, { type: 'CLAIM_STARTERS' }).state;
    const merc = state.heroes[0]!.mercenaries[0]!;
    expect(portraitChoicesFor(merc.character)).toEqual(mercPortraitLooks(merc.role));
    const nextLook = mercPortraitLooks(merc.role).find((id) => id !== merc.character.portraitId)!;
    state = applyAction(state, { type: 'SET_PORTRAIT', characterId: merc.character.id, portraitId: nextLook }).state;
    expect(state.party.find((member) => member?.id === merc.character.id)?.portraitId).toBe(nextLook);
    const saved = deserializeState(serializeState(state));
    expect(saved.heroes[0]?.mercenaries.find((entry) => entry.character.id === merc.character.id)?.character.portraitId).toBe(nextLook);
    expect(saved.party.find((member) => member?.id === merc.character.id)?.portraitId).toBe(nextLook);
    expect(saved.heroes[0]?.mercenaries.find((entry) => entry.character.id === merc.character.id)?.character).not.toHaveProperty('gender');
    expect(saved.heroes[0]?.mercenaries.find((entry) => entry.character.id === merc.character.id)?.character).not.toHaveProperty('sex');
  });

  it('migrates existing mercenaries to their role default and fills missing hire-offer portraits', () => {
    let state = raiseHero(8);
    state = applyAction(state, { type: 'CLAIM_STARTERS' }).state;
    state = applyAction(state, { type: 'ENTER_BUILDING', building: 'tavern' }).state;
    const raw = JSON.parse(serializeState(state)) as GameState;
    for (const merc of raw.heroes[0]!.mercenaries) delete merc.character.portraitId;
    for (const member of raw.party) {
      if (member?.mercRole) delete member.portraitId;
    }
    for (const offer of raw.heroes[0]!.hirePool) delete offer.portraitId;
    const loaded = deserializeState(JSON.stringify(raw));
    for (const merc of loaded.heroes[0]!.mercenaries) {
      expect(merc.character.portraitId).toBe(mercPortraitId(merc.role));
    }
    for (const offer of loaded.heroes[0]!.hirePool) {
      expect(offer.portraitId).toBe(portraitForOfferId(offer.role, offer.id));
    }
    const again = deserializeState(serializeState(loaded));
    expect(again.heroes[0]?.hirePool.map((offer) => offer.portraitId)).toEqual(
      loaded.heroes[0]?.hirePool.map((offer) => offer.portraitId),
    );
  });
});
