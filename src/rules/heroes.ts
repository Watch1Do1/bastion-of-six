import { emptyParty, partyMembers } from './party';
import type { Character, GameState, HeroRecord, MercenaryRecord } from './types';

export const HERO_CAP = 6;

export function activeHero(state: GameState): HeroRecord | undefined {
  return state.heroes.find((hero) => hero.id === state.activeHeroId);
}

export function persistActiveHero(state: GameState): void {
  const hero = activeHero(state);
  if (!hero) return;
  const liveHero = state.party[0];
  if (liveHero && liveHero.id === hero.id) hero.character = liveHero;
  hero.gold = state.gold;
  for (const member of partyMembers(state.party)) {
    if (member.id === hero.id) continue;
    const merc = hero.mercenaries.find((entry) => entry.character.id === member.id);
    if (merc) {
      merc.character = member;
      merc.stance = member.stance ?? merc.stance;
    }
  }
}

export function deployHero(state: GameState, heroId: string): void {
  if (state.activeHeroId && state.activeHeroId !== heroId) persistActiveHero(state);
  const hero = state.heroes.find((entry) => entry.id === heroId);
  if (!hero) return;
  state.activeHeroId = hero.id;
  state.gold = hero.gold;
  state.party = emptyParty();
  state.party[0] = { ...hero.character, controller: 'player', dead: hero.character.hp <= 0 ? hero.character.dead : false };
  const field = hero.fieldIds.filter((id) => {
    const merc = hero.mercenaries.find((entry) => entry.character.id === id);
    return !!merc && !merc.needsRecovery;
  }).slice(0, 5);
  hero.fieldIds = field;
  field.forEach((id, index) => {
    const merc = hero.mercenaries.find((entry) => entry.character.id === id);
    if (!merc) return;
    state.party[index + 1] = {
      ...merc.character,
      controller: 'ai',
      mercRole: merc.role,
      stance: merc.stance,
      dead: merc.character.hp <= 0,
    };
  });
  state.selectedCharacterId = hero.character.id;
  state.tavernGuestId = null;
}

export function heroFromCharacter(character: Character, gold: number): HeroRecord {
  return {
    id: character.id,
    character: { ...character, controller: 'player' },
    gold,
    mercenaries: [],
    fieldIds: [],
    startersClaimed: false,
    hirePool: [],
  };
}

export function findMerc(hero: HeroRecord, mercenaryId: string): MercenaryRecord | undefined {
  return hero.mercenaries.find((entry) => entry.character.id === mercenaryId);
}

export function isMercenary(character: Character | null | undefined): boolean {
  return !!character && (character.controller === 'ai' || !!character.mercRole);
}
