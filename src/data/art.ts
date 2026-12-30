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
  'merc_striker',
  'merc_mender',
  'merc_scout',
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

export type PortraitGender = 'male' | 'female';

/** Painted set: the first portrait of each calling is female, the second is male. */
export function portraitGender(id: string): PortraitGender | null {
  if (id.endsWith('_01')) return 'female';
  if (id.endsWith('_02')) return 'male';
  return null;
}

export function heroPortraitChoices(
  race: RaceId,
  baseClass?: HumanClassId,
  discipline?: DisciplineId,
  gender?: PortraitGender,
): PaintedPortraitId[] {
  const all =
    race === 'elf'
      ? [...ELF_PORTRAITS[discipline === 'verdant' || discipline === 'umbral' ? discipline : 'aether']]
      : [...HUMAN_PORTRAITS[baseClass === 'cleric' || baseClass === 'mage' || baseClass === 'rogue' ? baseClass : 'fighter']];
  if (!gender) return all;
  return all.filter((id) => portraitGender(id) === gender);
}

export function mercPortraitId(role: MercRole): PaintedPortraitId {
  return `merc_${role}`;
}

export function defaultPortraitId(character: Pick<Character, 'race' | 'baseClass' | 'disciplines' | 'mercRole' | 'gender'>): string {
  if (character.mercRole) return mercPortraitId(character.mercRole);
  return heroPortraitChoices(character.race, character.baseClass, character.disciplines[0], character.gender)[0];
}

export function portraitChoicesFor(character: Character): string[] {
  if (character.mercRole) return [mercPortraitId(character.mercRole)];
  return heroPortraitChoices(character.race, character.baseClass, character.disciplines[0], character.gender);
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
  merc_striker: 'Striker',
  merc_mender: 'Mender',
  merc_scout: 'Scout',
};
