import { PAINTED_PORTRAIT_IDS, PORTRAIT_LABELS, defaultPortraitId, isPaintedPortraitId } from './art';
import type { Character } from '../rules/types';

export type SheetHandId = 'caveat' | 'patrick' | 'kalam' | 'indie' | 'architect';
export type PortraitId = string;

export interface SheetHandDef {
  id: SheetHandId;
  label: string;
  cssFamily: string;
}

export interface PortraitDef {
  id: PortraitId;
  label: string;
  src: string;
}

export const SHEET_HANDS: SheetHandDef[] = [
  { id: 'patrick', label: 'Steady Hand', cssFamily: '"Patrick Hand", cursive' },
  { id: 'caveat', label: 'Quick Quill', cssFamily: '"Caveat", cursive' },
  { id: 'kalam', label: 'Field Notes', cssFamily: '"Kalam", cursive' },
  { id: 'indie', label: 'Round Script', cssFamily: '"Indie Flower", cursive' },
  { id: 'architect', label: 'Drafting Hand', cssFamily: '"Architects Daughter", cursive' },
];

export const PORTRAITS: PortraitDef[] = [
  { id: 'lantern', label: 'Lantern', src: new URL('../assets/portraits/lantern.svg', import.meta.url).href },
  { id: 'tower', label: 'Tower', src: new URL('../assets/portraits/tower.svg', import.meta.url).href },
  { id: 'oak', label: 'Oak', src: new URL('../assets/portraits/oak.svg', import.meta.url).href },
  { id: 'river', label: 'River', src: new URL('../assets/portraits/river.svg', import.meta.url).href },
  { id: 'needle', label: 'Needle', src: new URL('../assets/portraits/needle.svg', import.meta.url).href },
  { id: 'sixfold', label: 'Sixfold', src: new URL('../assets/portraits/sixfold.svg', import.meta.url).href },
];

export const DEFAULT_SHEET_HAND: SheetHandId = 'patrick';
export const DEFAULT_PORTRAIT: PortraitId = 'lantern';

export function sheetHand(id: string | undefined): SheetHandDef {
  return SHEET_HANDS.find((hand) => hand.id === id) ?? SHEET_HANDS[0];
}

const PAINTED_PORTRAITS: PortraitDef[] = PAINTED_PORTRAIT_IDS.map((id) => ({
  id,
  label: PORTRAIT_LABELS[id],
  src: new URL(`../assets/art/portraits/${id}.webp`, import.meta.url).href,
}));

export function portraitOf(id: string | undefined): PortraitDef {
  return (
    PAINTED_PORTRAITS.find((portrait) => portrait.id === id) ??
    PORTRAITS.find((portrait) => portrait.id === id) ??
    PORTRAITS[0]
  );
}

export function portraitForCharacter(character: Character): PortraitDef {
  if (character.portraitId && isPaintedPortraitId(character.portraitId)) return portraitOf(character.portraitId);
  return portraitOf(defaultPortraitId(character));
}

export function paintedPortrait(id: string): PortraitDef | undefined {
  return PAINTED_PORTRAITS.find((portrait) => portrait.id === id);
}

export const INNKEEPER_PORTRAIT: PortraitDef = {
  id: 'npc_innkeeper',
  label: 'Innkeeper',
  src: new URL('../assets/art/portraits/npc_innkeeper.webp', import.meta.url).href,
};

export function isSheetHand(id: string): id is SheetHandId {
  return SHEET_HANDS.some((hand) => hand.id === id);
}

export function isPortraitId(id: string): boolean {
  return PORTRAITS.some((portrait) => portrait.id === id) || isPaintedPortraitId(id);
}
