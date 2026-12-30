import type { MealBuff } from '../rules/types';

export type TavernItemKind = 'drink' | 'food';

export interface TavernMenuItem {
  id: string;
  name: string;
  kind: TavernItemKind;
  price: number;
  /** What the dish or drink is. This is the headline. */
  flavor: string;
  /** Quiet side effect of eating or drinking. Never the headline. */
  aftertaste: string;
  buff: Omit<MealBuff, 'remainingExpeditions' | 'name' | 'buffId'> & { buffId?: string };
}

export interface TavernDef {
  id: string;
  name: string;
  cityId: string;
  greeting: string;
  menu: TavernMenuItem[];
}

export const GILDED_FLAGON: TavernDef = {
  id: 'tavern_gilded_flagon',
  name: 'The Gilded Flagon',
  cityId: 'city_hearthwatch',
  greeting:
    'The hero takes a stool. Mercenaries wait by the hiring board. The hearth is warm, and the stew is honest.',
  menu: [
    {
      id: 'drink_ossuary_stout',
      name: 'Ossuary Dark Stout',
      kind: 'drink',
      price: 6,
      flavor: 'A black stout with a bitter head, poured slow from a cask that never quite warms.',
      aftertaste: 'The weight of it steadies the hand for the next delve.',
      buff: { accuracyBonus: 1 },
    },
    {
      id: 'drink_honeyed_mead',
      name: 'Honeyed Mead',
      kind: 'drink',
      price: 7,
      flavor: 'Gold mead cut with orchard honey, served in a thick cup that keeps the heat.',
      aftertaste: 'The sweetness leaves the well of magic a little quicker to refill on the march, and a camp starts with a fuller cup.',
      buff: { mpRegenBonus: 0.12, campManaRestore: 4 },
    },
    {
      id: 'drink_hearth_cider',
      name: 'Hearthwatch Cider',
      kind: 'drink',
      price: 5,
      flavor: 'Dry cider from the south orchards, sharp enough to cut road dust.',
      aftertaste: 'A clean finish that keeps the shoulders loose under armor.',
      buff: { defenseBonus: 1 },
    },
    {
      id: 'drink_lantern_tea',
      name: 'Lantern Tea',
      kind: 'drink',
      price: 4,
      flavor: 'Bitter leaf and citrus peel, steeped until the cup smells like lamp oil and rain.',
      aftertaste: 'The warmth lingers, and small workings come back a touch sooner while walking. A camp opens with a little mana already returned.',
      buff: { mpRegenBonus: 0.08, campManaRestore: 2 },
    },
    {
      id: 'drink_mulled_wine',
      name: 'Spiced Mulled Wine',
      kind: 'drink',
      price: 8,
      flavor: 'Red wine, clove, and orange rind, kept hot on the hob by the door.',
      aftertaste: 'It sits warm in the chest, and the next quiet working comes back a touch sooner. Camp begins with a small return of mana.',
      buff: { defenseBonus: 1, mpRegenBonus: 0.04, campManaRestore: 2 },
    },
    {
      id: 'food_mushroom_barley',
      name: 'Mushroom-and-Barley Stew',
      kind: 'food',
      price: 10,
      flavor: 'Barley, brown mushrooms, and onion, simmered until the spoon stands.',
      aftertaste: 'A full bowl leaves the body slower to chill, and the hands steadier with a hidden plate.',
      buff: { defenseBonus: 1, trapBonus: 1 },
    },
    {
      id: 'food_roast_boar',
      name: 'Roast Boar Plate',
      kind: 'food',
      price: 14,
      flavor: 'A thick cut of boar with crackling, mustard, and a heel of dark bread.',
      aftertaste: 'The meal sits heavy and sure; blows land a little truer, and the shoulders stay set.',
      buff: { accuracyBonus: 1, defenseBonus: 1 },
    },
    {
      id: 'food_pickled_roots',
      name: 'Pickled River Roots',
      kind: 'food',
      price: 8,
      flavor: 'Sharp roots and vinegar, served cold with salt and a scrap of rye.',
      aftertaste: 'The bite wakes the fingers, useful when a floor plate needs careful hands.',
      buff: { trapBonus: 2 },
    },
    {
      id: 'food_smoked_trout',
      name: 'Smoked Ossuary Trout',
      kind: 'food',
      price: 11,
      flavor: 'River trout smoked over apple wood, with butter and a wedge of lemon.',
      aftertaste: 'Light and clean; the mind stays clearer for quiet casting on the road down, and a camp starts with a generous return of mana.',
      buff: { mpRegenBonus: 0.18, campManaRestore: 6 },
    },
    {
      id: 'food_bread_cheese',
      name: 'Brown Bread and Soft Cheese',
      kind: 'food',
      price: 6,
      flavor: 'A warm loaf, soft cheese, and a dish of last summer’s plum jam.',
      aftertaste: 'Simple fare that keeps a delver patient with locks and hidden seams.',
      buff: { trapBonus: 1 },
    },
  ],
};

/** Future cities register their own taverns here. */
export const TAVERNS: Record<string, TavernDef> = {
  [GILDED_FLAGON.id]: GILDED_FLAGON,
};

export const TAVERN_NAME = GILDED_FLAGON.name;
export const TAVERN_MENU = GILDED_FLAGON.menu;

export function tavernById(id: string): TavernDef {
  const found = TAVERNS[id];
  if (!found) throw new Error(`Unknown tavern ${id}`);
  return found;
}

export function menuItemById(tavern: TavernDef, itemId: string): TavernMenuItem | undefined {
  return tavern.menu.find((item) => item.id === itemId);
}

export const INN_REST_COST = 0;
export const TEMPLE_HEAL_PER_HP = 1;
export const TEMPLE_UNCURSE_COST = 70;
export const TEMPLE_DRAUGHT_COST = 90;
export const TEMPLE_CURE_COST = 20;

export type BuildingKind = 'inn' | 'temple' | 'store' | 'training' | 'tavern';

export interface TownBuildingDef {
  id: string;
  cityId: string;
  kind: BuildingKind;
  name: string;
  genericType: string;
  blurb: string;
}

export const HEARTHWATCH_BUILDINGS: Record<Exclude<BuildingKind, never>, TownBuildingDef> = {
  tavern: {
    id: 'tavern_gilded_flagon',
    cityId: 'city_hearthwatch',
    kind: 'tavern',
    name: 'The Gilded Flagon',
    genericType: 'Tavern',
    blurb: 'Hire mercenaries, or take a meal before the next delve.',
  },
  inn: {
    id: 'lodge_lantern',
    cityId: 'city_hearthwatch',
    kind: 'inn',
    name: 'The Lantern Lodge',
    genericType: 'Lodge',
    blurb: 'Safe full recovery and this hero’s ledger.',
  },
  store: {
    id: 'outfitter_brass_needle',
    cityId: 'city_hearthwatch',
    kind: 'store',
    name: 'The Brass Needle',
    genericType: 'Outfitter',
    blurb: 'Steel, leather, kits, phials, and naming of unknown gear.',
  },
  temple: {
    id: 'sanctum_stillwater',
    cityId: 'city_hearthwatch',
    kind: 'temple',
    name: 'The Stillwater Sanctum',
    genericType: 'Sanctum',
    blurb: 'Heal the living, recover fallen mercenaries, and break curses.',
  },
  training: {
    id: 'mentors_sixfold',
    cityId: 'city_hearthwatch',
    kind: 'training',
    name: 'The Sixfold Hall',
    genericType: "Mentors' Hall",
    blurb: 'Spend XP. Promotion rites come later.',
  },
};

export function buildingOf(kind: BuildingKind): TownBuildingDef {
  return HEARTHWATCH_BUILDINGS[kind];
}
