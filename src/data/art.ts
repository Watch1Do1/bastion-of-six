import type { Character, DisciplineId, HumanClassId, MercRole, RaceId } from '../rules/types';

export const LEGACY_PORTRAIT_IDS = ['lantern', 'tower', 'oak', 'river', 'needle', 'sixfold'] as const;

export const PAINTED_PORTRAIT_IDS = [
  'human_fighter_01',
  'human_fighter_02',
  'human_cleric_01',
  'human_cleric_02',
  'human_mage_01',
  'human_mage_02',
  'human_rogue_01',
  'human_rogue_02',
  'elf_aether_01',
  'elf_aether_02',
  'elf_verdant_01',
  'elf_verdant_02',
  'elf_umbral_01',
  'elf_umbral_02',
  'merc_guardian',
  'merc_guardian_m',
  'merc_striker',
  'merc_striker_f',
  'merc_mender',
  'merc_mender_f',
  'merc_scout',
  'merc_scout_m',
] as const;

export type PaintedPortraitId = (typeof PAINTED_PORTRAIT_IDS)[number];

export function isPaintedPortraitId(id: string): id is PaintedPortraitId {
  return (PAINTED_PORTRAIT_IDS as readonly string[]).includes(id);
}

const ELF_PORTRAITS: Record<'aether' | 'verdant' | 'umbral', [PaintedPortraitId, PaintedPortraitId]> = {
  aether: ['elf_aether_01', 'elf_aether_02'],
  verdant: ['elf_verdant_01', 'elf_verdant_02'],
  umbral: ['elf_umbral_01', 'elf_umbral_02'],
};

const HUMAN_PORTRAITS: Record<'fighter' | 'cleric' | 'mage' | 'rogue', [PaintedPortraitId, PaintedPortraitId]> = {
  fighter: ['human_fighter_01', 'human_fighter_02'],
  cleric: ['human_cleric_01', 'human_cleric_02'],
  mage: ['human_mage_01', 'human_mage_02'],
  rogue: ['human_rogue_01', 'human_rogue_02'],
};

export function heroPortraitChoices(
  race: RaceId,
  baseClass?: HumanClassId,
  discipline?: DisciplineId,
  showAll = false,
): PaintedPortraitId[] {
  if (showAll) return [...PAINTED_PORTRAIT_IDS];
  return race === 'elf'
    ? [...ELF_PORTRAITS[discipline === 'verdant' || discipline === 'umbral' ? discipline : 'aether']]
    : [...HUMAN_PORTRAITS[baseClass === 'cleric' || baseClass === 'mage' || baseClass === 'rogue' ? baseClass : 'fighter']];
}

export function mercPortraitId(role: MercRole): PaintedPortraitId {
  return `merc_${role}`;
}

const MERC_PORTRAIT_LOOKS: Record<MercRole, [PaintedPortraitId, PaintedPortraitId]> = {
  guardian: ['merc_guardian', 'merc_guardian_m'],
  mender: ['merc_mender', 'merc_mender_f'],
  scout: ['merc_scout', 'merc_scout_m'],
  striker: ['merc_striker', 'merc_striker_f'],
};

export function mercPortraitLooks(role: MercRole): PaintedPortraitId[] {
  return [...MERC_PORTRAIT_LOOKS[role]];
}

export function isMercPortraitLook(role: MercRole, id: string | undefined): id is PaintedPortraitId {
  return !!id && (MERC_PORTRAIT_LOOKS[role] as readonly string[]).includes(id);
}

/** Stable face for a hire offer that was saved before portraits were stored on the board. */
export function portraitForOfferId(role: MercRole, offerId: string): PaintedPortraitId {
  const looks = MERC_PORTRAIT_LOOKS[role];
  let hash = 0;
  for (let i = 0; i < offerId.length; i += 1) hash = (hash * 31 + offerId.charCodeAt(i)) >>> 0;
  return looks[hash % looks.length];
}

export function defaultPortraitId(character: Pick<Character, 'race' | 'baseClass' | 'disciplines' | 'mercRole'>): string {
  if (character.mercRole) return mercPortraitId(character.mercRole);
  return heroPortraitChoices(character.race, character.baseClass, character.disciplines[0])[0];
}

export function portraitChoicesFor(character: Character, showAll = false): string[] {
  if (showAll) return [...PAINTED_PORTRAIT_IDS];
  if (character.mercRole) {
    const looks = mercPortraitLooks(character.mercRole);
    if (character.portraitId && isPaintedPortraitId(character.portraitId) && !looks.includes(character.portraitId)) {
      return [...looks, character.portraitId];
    }
    return looks;
  }
  const choices = heroPortraitChoices(character.race, character.baseClass, character.disciplines[0]);
  if (character.portraitId && isPaintedPortraitId(character.portraitId) && !choices.includes(character.portraitId)) {
    return [...choices, character.portraitId];
  }
  return choices;
}

export const PORTRAIT_LABELS: Record<PaintedPortraitId, string> = {
  human_fighter_01: 'Fighter I',
  human_fighter_02: 'Fighter II',
  human_cleric_01: 'Cleric I',
  human_cleric_02: 'Cleric II',
  human_mage_01: 'Mage I',
  human_mage_02: 'Mage II',
  human_rogue_01: 'Rogue I',
  human_rogue_02: 'Rogue II',
  elf_aether_01: 'Aether I',
  elf_aether_02: 'Aether II',
  elf_verdant_01: 'Verdant I',
  elf_verdant_02: 'Verdant II',
  elf_umbral_01: 'Umbral I',
  elf_umbral_02: 'Umbral II',
  merc_guardian: 'Guardian',
  merc_guardian_m: 'Guardian II',
  merc_striker: 'Striker',
  merc_striker_f: 'Striker II',
  merc_mender: 'Mender',
  merc_mender_f: 'Mender II',
  merc_scout: 'Scout',
  merc_scout_m: 'Scout II',
};
