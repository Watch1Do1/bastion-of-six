import type { CapMode } from './types';

/** Soft-cap curve from the Combat Lab: linear through +10, then diminishing returns toward ~16. */
export function softCapAccuracy(raw: number): number {
  if (raw <= 10) return raw;
  const excess = raw - 10;
  return 10 + Math.log2(1 + excess) * 2.1;
}

export function hardCapAccuracy(raw: number, cap = 14): number {
  return Math.min(cap, raw);
}

export function applyAccuracyCap(raw: number, mode: CapMode = 'soft'): number {
  if (mode === 'uncapped') return raw;
  if (mode === 'hard') return hardCapAccuracy(raw);
  return softCapAccuracy(raw);
}

export function levelAccuracy(level: number): number {
  return level * 0.85;
}

export function statBonus(stat: number): number {
  return Math.floor((stat - 10) / 2);
}

export function rawAccuracy(level: number, statMod: number, gearAcc: number): number {
  return levelAccuracy(level) + statMod + gearAcc;
}

export function effectiveAccuracy(
  level: number,
  statMod: number,
  gearAcc: number,
  mode: CapMode = 'soft',
): number {
  return applyAccuracyCap(rawAccuracy(level, statMod, gearAcc), mode);
}

export type AttackOutcome = 'crit' | 'hit' | 'glance' | 'miss' | 'fumble';

export interface AttackResolution {
  die: number;
  accuracy: number;
  total: number;
  defense: number;
  outcome: AttackOutcome;
  damageMultiplier: number;
}

export function resolveAttackRoll(
  die: number,
  accuracyBonus: number,
  defense: number,
  glancing = true,
): AttackResolution {
  const accuracy = Math.round(accuracyBonus);
  const total = die + accuracy;
  if (die === 20) {
    return { die, accuracy, total, defense, outcome: 'crit', damageMultiplier: 1.75 };
  }
  if (die === 1) {
    return { die, accuracy, total, defense, outcome: 'fumble', damageMultiplier: 0 };
  }
  if (total >= defense) {
    return { die, accuracy, total, defense, outcome: 'hit', damageMultiplier: 1 };
  }
  if (glancing && defense - total <= 2) {
    return { die, accuracy, total, defense, outcome: 'glance', damageMultiplier: 0.25 };
  }
  return { die, accuracy, total, defense, outcome: 'miss', damageMultiplier: 0 };
}

/** Hit chance treating glance as a connecting blow for "did something happen" rates, and separately as full hits. */
export function hitChance(
  accuracyBonus: number,
  defense: number,
  glancing = true,
): { hitPct: number; connectPct: number; critPct: number; missPct: number } {
  const accuracy = Math.round(accuracyBonus);
  let hits = 0;
  let connects = 0;
  for (let d = 1; d <= 20; d++) {
    const result = resolveAttackRoll(d, accuracy, defense, glancing);
    if (result.outcome === 'crit' || result.outcome === 'hit') {
      hits += 1;
      connects += 1;
    } else if (result.outcome === 'glance') {
      connects += 1;
    }
  }
  return {
    hitPct: Math.round((hits / 20) * 100),
    connectPct: Math.round((connects / 20) * 100),
    critPct: 5,
    missPct: Math.round(((20 - connects) / 20) * 100),
  };
}

export function scaledWeaponDamage(
  baseWeapon: number,
  level: number,
  statMod: number,
): number {
  return Math.max(1, Math.round(baseWeapon + level * 1.15 + statMod * 1.4));
}
