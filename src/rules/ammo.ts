import { resolveItem } from './gear';
import { makeId } from './ids';
import { nextInt, type RngState } from './rng';
import type { Character, GameState, ItemInstance } from './types';

export const ARROW_TEMPLATE = 'con_arrows';
export const QUIVER_SIZE = 20;
export const ARROW_LOW = 5;

export function isBowItem(item: ItemInstance | null | undefined): boolean {
  if (!item) return false;
  const view = resolveItem(item);
  if (view.category !== 'weapon' || view.reach !== 'ranged') return false;
  return item.templateId.includes('bow') || item.generated?.baseId === 'base_bow' || view.name.toLowerCase().includes('bow');
}

export function isSlingItem(item: ItemInstance | null | undefined): boolean {
  if (!item) return false;
  return item.templateId === 'wpn_sling' || resolveItem(item).name.toLowerCase().includes('sling');
}

export function arrowCount(character: Character): number {
  return character.inventory
    .filter((item) => item.templateId === ARROW_TEMPLATE)
    .reduce((sum, item) => sum + Math.max(0, item.quantity), 0);
}

export function carriesBow(character: Character): boolean {
  return character.inventory.some((item) => isBowItem(item));
}

export function equippedBow(character: Character): ItemInstance | undefined {
  const item = character.inventory.find((entry) => entry.instanceId === character.equipment.mainHand);
  return item && isBowItem(item) ? item : undefined;
}

export function bowNeedsArrows(character: Character): boolean {
  return !!equippedBow(character) && arrowCount(character) < 1;
}

export function quiverItem(characterId: string, instanceId?: string): ItemInstance {
  return {
    instanceId: instanceId ?? `${characterId}_quiver`,
    templateId: ARROW_TEMPLATE,
    isIdentified: true,
    quantity: QUIVER_SIZE,
  };
}

/** One quiver for a bow user who has none. Safe to call more than once. */
export function ensureBowQuiver(character: Character): Character {
  if (!carriesBow(character) || arrowCount(character) > 0) return character;
  if (character.inventory.some((item) => item.instanceId === `${character.id}_quiver`)) return character;
  return { ...character, inventory: [...character.inventory, quiverItem(character.id)] };
}

export function grantMissingQuivers(state: GameState): void {
  const grant = (character: Character): Character => ensureBowQuiver(character);
  state.party = state.party.map((member) => (member ? grant(member) : member)) as GameState['party'];
  state.heroes = state.heroes.map((hero) => ({
    ...hero,
    character: grant(hero.character),
    mercenaries: hero.mercenaries.map((merc) => ({ ...merc, character: grant(merc.character) })),
  }));
}

export function spendArrow(character: Character): Character {
  let left = 1;
  const inventory = character.inventory
    .map((item) => {
      if (left < 1 || item.templateId !== ARROW_TEMPLATE || item.quantity < 1) return item;
      const take = Math.min(left, item.quantity);
      left -= take;
      return { ...item, quantity: item.quantity - take };
    })
    .filter((item) => item.quantity > 0);
  return { ...character, inventory };
}

export function addArrows(character: Character, count: number, rng: RngState): { character: Character; rng: RngState } {
  if (count < 1) return { character, rng };
  const existing = character.inventory.find((item) => item.templateId === ARROW_TEMPLATE);
  if (existing) {
    return {
      character: {
        ...character,
        inventory: character.inventory.map((item) =>
          item.instanceId === existing.instanceId ? { ...item, quantity: item.quantity + count } : item,
        ),
      },
      rng,
    };
  }
  const idRoll = makeId(rng, 'itm');
  return {
    character: {
      ...character,
      inventory: [...character.inventory, { instanceId: idRoll.id, templateId: ARROW_TEMPLATE, isIdentified: true, quantity: count }],
    },
    rng: idRoll.rng,
  };
}

/** About half the shots, rounded down, with a one-arrow spread. */
export function recoveredArrowCount(rng: RngState, spent: number): { rng: RngState; count: number } {
  if (spent < 1) return { rng, count: 0 };
  const half = Math.floor(spent / 2);
  const spread = nextInt(rng, -1, 1);
  const count = Math.max(0, Math.min(spent, half + spread.value));
  return { rng: spread.rng, count };
}

export function ammoLabel(character: Character): string | null {
  if (carriesBow(character) || arrowCount(character) > 0) return `Arrows ${arrowCount(character)}`;
  const sling = character.inventory.find((item) => item.instanceId === character.equipment.mainHand);
  if (isSlingItem(sling)) return 'Stones: unlimited';
  return null;
}
