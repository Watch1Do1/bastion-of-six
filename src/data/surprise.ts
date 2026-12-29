/** Surprise odds for ordinary fights. Boss fights ignore this table. */
export const SURPRISE = {
  /** Baseline chance the party catches the enemy unready. */
  partyChance: 0.1,
  /** Baseline chance the enemy catches the party unready. */
  enemyChance: 0.1,
  scoutPartyBonus: 0.06,
  roguePartyBonus: 0.05,
  scoutAvoidBonus: 0.04,
  rogueAvoidBonus: 0.03,
  /** Extra chance the party is surprised while exploring without light. */
  darkEnemyBonus: 0.08,
  /** Camp ambushes already catch the party resting. */
  ambushEnemyBonus: 0.12,
  /** Later auras or spells can flip this on. */
  preventSurprise: false,
};
