import type { Attributes, HumanClassId, RaceId, DisciplineId } from '../rules/types';

export const ATTR_KEYS = ['str', 'dex', 'con', 'int', 'faith', 'luk'] as const;
export type AttrKey = (typeof ATTR_KEYS)[number];

export const POINT_BUY_START = 8;
export const POINT_BUY_BUDGET = 24;
export const POINT_BUY_CAP = 16;
export const ATTRIBUTE_HARD_CAP = 18;
export const ATTRIBUTE_FLOOR = 3;
export const RARE_ATTRIBUTE_CAP = 2;
export const PROMOTION_ATTRIBUTE_POINTS = 2;

/** Total point cost to raise one attribute from 8 to this score. */
export const POINT_BUY_COST: Record<number, number> = {
  8: 0,
  9: 1,
  10: 2,
  11: 3,
  12: 4,
  13: 5,
  14: 7,
  15: 9,
  16: 12,
};

export const ATTRIBUTE_HELP: Record<AttrKey, string> = {
  str: 'Strength. Melee attacks and weapon damage for fighters and clerics.',
  dex: 'Dexterity. Defense, initiative, and attacks for rogues, mages, and Umbral elves.',
  con: 'Constitution. Starting hit points and every later hit-point roll.',
  int: 'Intellect. Mage and elf casting, and mana.',
  faith: 'Faith. Cleric casting and mana.',
  luk: 'Luck. Trap work, shrugging off poison, chill, and drain, and a small lift to found gear. No bonus to critical hits.',
};

export function attrMod(score: number): number {
  return Math.floor((score - 10) / 2);
}

export function pointBuyCost(score: number): number {
  return POINT_BUY_COST[score] ?? 99;
}

export function pointBuySpent(attrs: Attributes): number {
  return ATTR_KEYS.reduce((sum, key) => sum + pointBuyCost(attrs[key]), 0);
}

export function blankPointBuy(): Attributes {
  return { str: 8, dex: 8, con: 8, int: 8, faith: 8, luk: 8 };
}

export function validatePointBuy(attrs: Attributes): string | null {
  for (const key of ATTR_KEYS) {
    const score = attrs[key];
    if (!Number.isInteger(score) || score < POINT_BUY_START || score > POINT_BUY_CAP) {
      return 'Each attribute must be bought from 8 to 16.';
    }
  }
  if (pointBuySpent(attrs) !== POINT_BUY_BUDGET) return 'Spend all 24 creation points.';
  return null;
}

export type HumanBonus =
  | { kind: 'one'; key: AttrKey }
  | { kind: 'two'; keys: [AttrKey, AttrKey] };

export function raceBonusFor(key: AttrKey, race: RaceId, humanBonus?: HumanBonus | null): number {
  if (race === 'elf') {
    if (key === 'dex' || key === 'int') return 2;
    if (key === 'str' || key === 'con') return -2;
    return 0;
  }
  if (race === 'human' && humanBonus) {
    if (humanBonus.kind === 'one') return humanBonus.key === key ? 2 : 0;
    const hits = (humanBonus.keys[0] === key ? 1 : 0) + (humanBonus.keys[1] === key ? 1 : 0);
    return hits;
  }
  return 0;
}

export function pointBuyStepBlock(attrs: Attributes, key: AttrKey, delta: 1 | -1): string | null {
  if (delta < 0) return attrs[key] <= POINT_BUY_START ? 'min 8' : null;
  if (attrs[key] >= POINT_BUY_CAP) return 'max 16 from points';
  const extra = pointBuyCost(attrs[key] + 1) - pointBuyCost(attrs[key]);
  if (pointBuySpent(attrs) + extra > POINT_BUY_BUDGET) return `needs ${extra} point${extra === 1 ? '' : 's'}`;
  return null;
}

export function applyRaceModifiers(attrs: Attributes, race: RaceId, humanBonus?: HumanBonus | null): Attributes {
  const next = { ...attrs };
  if (race === 'elf') {
    next.dex += 2;
    next.int += 2;
    next.str -= 2;
    next.con -= 2;
  } else if (race === 'human' && humanBonus) {
    if (humanBonus.kind === 'one') next[humanBonus.key] += 2;
    else {
      next[humanBonus.keys[0]] += 1;
      next[humanBonus.keys[1]] += 1;
    }
  }
  for (const key of ATTR_KEYS) {
    next[key] = Math.max(ATTRIBUTE_FLOOR, Math.min(ATTRIBUTE_HARD_CAP, next[key]));
  }
  return next;
}

export function clampAttributes(attrs: Attributes): Attributes {
  const next = { ...attrs };
  for (const key of ATTR_KEYS) {
    next[key] = Math.max(ATTRIBUTE_FLOOR, Math.min(ATTRIBUTE_HARD_CAP, Math.round(next[key] ?? 8)));
  }
  return next;
}

const SUGGESTED: Record<string, Attributes> = {
  fighter: { str: 16, dex: 12, con: 14, int: 8, faith: 8, luk: 9 },
  cleric: { str: 12, dex: 8, con: 14, int: 8, faith: 16, luk: 9 },
  mage: { str: 8, dex: 14, con: 12, int: 16, faith: 8, luk: 9 },
  rogue: { str: 8, dex: 16, con: 12, int: 9, faith: 8, luk: 14 },
  aether: { str: 8, dex: 14, con: 12, int: 16, faith: 8, luk: 9 },
  verdant: { str: 8, dex: 12, con: 14, int: 16, faith: 8, luk: 9 },
  umbral: { str: 8, dex: 16, con: 12, int: 14, faith: 8, luk: 9 },
};

export function suggestedBuild(race: RaceId, baseClass?: HumanClassId, discipline?: DisciplineId): Attributes {
  if (race === 'elf') return { ...(SUGGESTED[discipline ?? 'aether'] ?? SUGGESTED.aether) };
  return { ...(SUGGESTED[baseClass ?? 'fighter'] ?? SUGGESTED.fighter) };
}

export function suggestedHumanBonus(baseClass?: HumanClassId): HumanBonus {
  if (baseClass === 'cleric') return { kind: 'two', keys: ['faith', 'con'] };
  if (baseClass === 'mage') return { kind: 'two', keys: ['int', 'dex'] };
  if (baseClass === 'rogue') return { kind: 'two', keys: ['dex', 'luk'] };
  return { kind: 'two', keys: ['str', 'con'] };
}

/** Seeded legal point-buy spread. Same generator family as mercenary rolls. */
export function rollPointBuy(seed: number, cursor: number): { attributes: Attributes; cursor: number } {
  let c = cursor;
  const next = () => {
    const value = Math.abs(seed + c * 17) % 100;
    c += 1;
    return value;
  };
  const attrs = blankPointBuy();
  let guard = 0;
  while (pointBuySpent(attrs) < POINT_BUY_BUDGET && guard < 80) {
    guard += 1;
    const key = ATTR_KEYS[next() % ATTR_KEYS.length];
    const raised = attrs[key] + 1;
    if (raised > POINT_BUY_CAP) continue;
    const extra = pointBuyCost(raised) - pointBuyCost(attrs[key]);
    if (pointBuySpent(attrs) + extra > POINT_BUY_BUDGET) continue;
    attrs[key] = raised;
  }
  // If the roll stalled with points left, spend them on the lowest scores that still fit.
  guard = 0;
  while (pointBuySpent(attrs) < POINT_BUY_BUDGET && guard < 40) {
    guard += 1;
    const key = [...ATTR_KEYS].sort((a, b) => attrs[a] - attrs[b])[0];
    const raised = attrs[key] + 1;
    if (raised > POINT_BUY_CAP) break;
    const extra = pointBuyCost(raised) - pointBuyCost(attrs[key]);
    if (pointBuySpent(attrs) + extra > POINT_BUY_BUDGET) break;
    attrs[key] = raised;
  }
  return { attributes: attrs, cursor: c };
}
