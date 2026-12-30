import { SPELLS } from '../data/spells';
import type { Character, GameState } from './types';

export type SpellAim = 'enemy' | 'ally' | 'swap' | 'instant';

export function combatSpellBlock(state: GameState, caster: Character, spellId: string): string | null {
  const spell = SPELLS[spellId];
  if (!spell) return 'Unknown spell';
  if (caster.dead || caster.hp <= 0) return 'Fallen';
  if (state.screen !== 'combat' || !state.combat || state.combat.result) return 'Cast in battle';
  if (!spell.allowInCombat) return 'Exploration only';
  if (caster.controller === 'ai') return 'Companions act on their own';
  if (!state.combat.waitingActorId) return 'Wait for your turn';
  if (state.combat.waitingActorId !== caster.id) return 'Not this turn';
  if (!caster.knownSpellIds.includes(spellId)) return 'Not learned';
  if ((caster.lockedSpellIds ?? []).includes(spellId)) return 'Locked';
  if (caster.mp < spell.manaCost) return 'Not enough mana';
  if (spell.effectKinds.includes('swap')) return null;
  if (spell.targetType === 'singleEnemy' && !state.combat.enemies.some((enemy) => enemy.hp > 0)) return 'No target';
  if (spell.targetType === 'enemyGroup' && !state.combat.enemies.some((enemy) => enemy.hp > 0)) return 'No target';
  if (spell.targetType === 'singleAlly') {
    const revive = spell.effectKinds.includes('revive');
    const allies = state.party.filter((member) => member && (revive ? member.dead || member.hp <= 0 : !member.dead && member.hp > 0));
    if (allies.length === 0) return 'No target';
  }
  return null;
}

export function spellAim(spellId: string): SpellAim {
  const spell = SPELLS[spellId];
  if (!spell) return 'instant';
  if (spell.effectKinds.includes('swap')) return 'swap';
  if (spell.targetType === 'singleEnemy') return 'enemy';
  if (spell.targetType === 'singleAlly') return 'ally';
  return 'instant';
}

export function livingEnemyIds(state: GameState): string[] {
  return state.combat?.enemies.filter((enemy) => enemy.hp > 0).map((enemy) => enemy.id) ?? [];
}

/** One living foe can be taken as the target without a second click. */
export function autoEnemyTarget(state: GameState, spellId: string): string | null {
  if (spellAim(spellId) !== 'enemy') return null;
  const foes = livingEnemyIds(state);
  return foes.length === 1 ? foes[0] : null;
}

export function timeoutCast(
  spellId: string | null,
  targetId: string | null,
): { spellId: string; targetId: string } | null {
  if (!spellId || !targetId) return null;
  if (spellAim(spellId) !== 'enemy' && spellAim(spellId) !== 'ally') return null;
  return { spellId, targetId };
}
