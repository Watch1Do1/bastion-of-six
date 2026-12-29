import type { Character } from './types';

export function maxMpFor(level: number, castStat: number): number {
  return Math.round(14 + level * 3.5 + castStat * 2);
}

export function conMod(con: number): number {
  return Math.floor((con - 10) / 2);
}

export function startingHp(baseHp: number, con: number): number {
  return Math.max(1, baseHp + conMod(con));
}

/** Die results below this still count as this value. About 40% of the die. */
export function hpDieFloor(die: number): number {
  return Math.max(1, Math.round(die * 0.4));
}

export function levelHpGain(dieRoll: number, die: number, con: number): { roll: number; floored: number; conMod: number; gain: number } {
  const floored = Math.max(hpDieFloor(die), dieRoll);
  const mod = conMod(con);
  return { roll: dieRoll, floored, conMod: mod, gain: Math.max(1, floored + mod) };
}

export function maxHpFor(
  level: number,
  con: number,
  hpPerLevel: number,
  baseHp: number,
): number {
  const mod = conMod(con);
  return Math.max(1, baseHp + (level - 1) * hpPerLevel + mod * level);
}

export function storedMaxHp(hpBase: number, levelHpGains: number[], gearHp: number): number {
  return Math.max(1, hpBase + levelHpGains.reduce((sum, gain) => sum + gain, 0) + gearHp);
}

export function walkMpRegen(maxMp: number, mealBonus = 0): number {
  return Math.max(1, Math.round(maxMp * 0.015 * (1 + mealBonus)));
}

export function campMpRegen(maxMp: number): number {
  return Math.max(1, Math.round(maxMp * 0.08));
}

export function campHpRegen(level: number): number {
  return Math.max(2, Math.round(3 + level * 0.8));
}

export function campAmbushChance(floorIndex: number, consecutiveRestsOnFloor: number): number {
  const floorDepth = floorIndex + 1;
  return Math.min(0.68, 0.12 + floorDepth * 0.06 + consecutiveRestsOnFloor * 0.06);
}

export function isCaster(character: Character): boolean {
  if (character.race === 'elf') return true;
  return character.baseClass === 'cleric' || character.baseClass === 'mage';
}

export function castStatValue(character: Character): number {
  if (character.baseClass === 'cleric') return character.attributes.faith;
  return character.attributes.int;
}
