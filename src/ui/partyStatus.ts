import type { Character, StatusEffect, StatusId } from '../rules/types';

export type CardTone = 'fallen' | 'critical' | 'poison' | 'wounded' | 'ok';

const STATUS_LABEL: Record<StatusId, string> = {
  poison: 'Poisoned',
  graveoil: 'Grave-oil',
  bless: 'Blessed',
  ward: 'Warded',
  slow: 'Slowed',
  defend: 'Defending',
  sleep: 'Asleep',
  hold: 'Held',
  fear: 'Afraid',
  regen: 'Regenerating',
  resist: 'Resistant',
  sanctuary: 'Sanctuary',
  hex: 'Hexed',
  weakened: 'Weakened',
};

const STATUS_ICON: Record<StatusId, string> = {
  poison: '💧',
  graveoil: '🛢',
  bless: '✦',
  ward: '◈',
  slow: '❄',
  defend: '⛨',
  sleep: '☾',
  hold: '✊',
  fear: '!',
  regen: '✚',
  resist: '◇',
  sanctuary: '✧',
  hex: '☠',
  weakened: '▽',
};

export function hpRatio(hp: number, maxHp: number): number {
  return hp / Math.max(1, maxHp);
}

export function cardTone(character: Pick<Character, 'hp' | 'maxHp' | 'dead' | 'statuses'>, shownHp = character.hp): CardTone {
  if (character.dead || shownHp <= 0) return 'fallen';
  const ratio = hpRatio(shownHp, character.maxHp);
  if (ratio < 0.25) return 'critical';
  if (character.statuses.some((status) => status.id === 'poison')) return 'poison';
  if (ratio < 0.5) return 'wounded';
  return 'ok';
}

export function hpBarTone(shownHp: number, maxHp: number, fallen: boolean): 'fallen' | 'critical' | 'wounded' | 'ok' {
  if (fallen || shownHp <= 0) return 'fallen';
  const ratio = hpRatio(shownHp, maxHp);
  if (ratio < 0.25) return 'critical';
  if (ratio < 0.5) return 'wounded';
  return 'ok';
}

export function statusTooltip(status: StatusEffect): string {
  const label = STATUS_LABEL[status.id] ?? status.id;
  if (status.id === 'poison') return `${label}: ${status.remaining} step${status.remaining === 1 ? '' : 's'} left`;
  if (status.remaining > 0) return `${label}: ${status.remaining} left`;
  return label;
}

export function statusIcon(id: StatusId): string {
  return STATUS_ICON[id] ?? '•';
}

export function woundTooltip(shownHp: number, maxHp: number): string {
  const ratio = hpRatio(shownHp, maxHp);
  if (ratio < 0.25) return `Critical: ${shownHp} / ${maxHp} HP`;
  return `Wounded: ${shownHp} / ${maxHp} HP`;
}
