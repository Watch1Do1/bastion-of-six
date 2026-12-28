import type { CastStat, MagicSchool, SpellTarget } from '../rules/types';

export interface SpellDef {
  id: string;
  name: string;
  school: MagicSchool;
  manaCost: number;
  cooldownSteps: number;
  allowInExploration: boolean;
  allowInCombat: boolean;
  targetType: SpellTarget;
  castingStat: CastStat;
  scalingRatio: number;
  description: string;
  effects: Array<{
    type: 'damage' | 'heal' | 'buff' | 'light' | 'detectSecret' | 'swapSlots' | 'curePoison' | 'slow';
    baseValue: number;
    duration?: number;
    statusId?: string;
  }>;
}

export const SPELLS: Record<string, SpellDef> = {
  mag_light: {
    id: 'mag_light',
    name: 'Light',
    school: 'arcane',
    manaCost: 2,
    cooldownSteps: 8,
    allowInExploration: true,
    allowInCombat: false,
    targetType: 'dungeon',
    castingStat: 'int',
    scalingRatio: 0,
    description: 'Push back the dark for a stretch of corridors.',
    effects: [{ type: 'light', baseValue: 4, duration: 48 }],
  },
  mag_detect: {
    id: 'mag_detect',
    name: 'Detect Secret Doors',
    school: 'arcane',
    manaCost: 3,
    cooldownSteps: 10,
    allowInExploration: true,
    allowInCombat: false,
    targetType: 'dungeon',
    castingStat: 'int',
    scalingRatio: 0,
    description: 'Reveal hidden doors on the automap for a short time.',
    effects: [{ type: 'detectSecret', baseValue: 1, duration: 24 }],
  },
  mag_firebolt: {
    id: 'mag_firebolt',
    name: 'Firebolt',
    school: 'arcane',
    manaCost: 4,
    cooldownSteps: 0,
    allowInExploration: false,
    allowInCombat: true,
    targetType: 'singleEnemy',
    castingStat: 'int',
    scalingRatio: 0.45,
    description: 'A lance of flame against one foe.',
    effects: [{ type: 'damage', baseValue: 7 }],
  },
  mag_frostbind: {
    id: 'mag_frostbind',
    name: 'Frostbind',
    school: 'arcane',
    manaCost: 5,
    cooldownSteps: 0,
    allowInExploration: false,
    allowInCombat: true,
    targetType: 'singleEnemy',
    castingStat: 'int',
    scalingRatio: 0.35,
    description: 'Ice shards that slow a foe.',
    effects: [
      { type: 'damage', baseValue: 5 },
      { type: 'slow', baseValue: 2, duration: 2, statusId: 'slow' },
    ],
  },
  clr_minor_heal: {
    id: 'clr_minor_heal',
    name: 'Minor Heal',
    school: 'divine',
    manaCost: 2,
    cooldownSteps: 6,
    allowInExploration: true,
    allowInCombat: true,
    targetType: 'singleAlly',
    castingStat: 'faith',
    scalingRatio: 0.3,
    description: 'A small restoration of flesh.',
    effects: [{ type: 'heal', baseValue: 6 }],
  },
  clr_heal: {
    id: 'clr_heal',
    name: 'Heal',
    school: 'divine',
    manaCost: 6,
    cooldownSteps: 4,
    allowInExploration: true,
    allowInCombat: true,
    targetType: 'singleAlly',
    castingStat: 'faith',
    scalingRatio: 0.45,
    description: 'A stronger mending prayer.',
    effects: [{ type: 'heal', baseValue: 14 }],
  },
  clr_cure_poison: {
    id: 'clr_cure_poison',
    name: 'Cure Poison',
    school: 'divine',
    manaCost: 3,
    cooldownSteps: 4,
    allowInExploration: true,
    allowInCombat: true,
    targetType: 'singleAlly',
    castingStat: 'faith',
    scalingRatio: 0,
    description: 'Draw venom from a companion.',
    effects: [{ type: 'curePoison', baseValue: 1 }],
  },
  clr_bless: {
    id: 'clr_bless',
    name: 'Bless',
    school: 'divine',
    manaCost: 4,
    cooldownSteps: 0,
    allowInExploration: false,
    allowInCombat: true,
    targetType: 'party',
    castingStat: 'faith',
    scalingRatio: 0,
    description: 'Steady the party’s aim for a few rounds.',
    effects: [{ type: 'buff', baseValue: 2, duration: 3, statusId: 'bless' }],
  },
  clr_smite: {
    id: 'clr_smite',
    name: 'Smite',
    school: 'divine',
    manaCost: 5,
    cooldownSteps: 0,
    allowInExploration: false,
    allowInCombat: true,
    targetType: 'singleEnemy',
    castingStat: 'faith',
    scalingRatio: 0.4,
    description: 'Sacred force, harsher against the undead.',
    effects: [{ type: 'damage', baseValue: 6 }],
  },
  aet_force_bolt: {
    id: 'aet_force_bolt',
    name: 'Force Bolt',
    school: 'aether',
    manaCost: 4,
    cooldownSteps: 0,
    allowInExploration: false,
    allowInCombat: true,
    targetType: 'singleEnemy',
    castingStat: 'int',
    scalingRatio: 0.5,
    description: 'A kinetic bolt that ignores armor’s comfort.',
    effects: [{ type: 'damage', baseValue: 6 }],
  },
  aet_lantern: {
    id: 'aet_lantern',
    name: 'Aether Lantern',
    school: 'aether',
    manaCost: 4,
    cooldownSteps: 8,
    allowInExploration: true,
    allowInCombat: false,
    targetType: 'dungeon',
    castingStat: 'int',
    scalingRatio: 0.2,
    description: 'Light the way and sense hidden seams in the stone.',
    effects: [
      { type: 'light', baseValue: 4, duration: 40 },
      { type: 'detectSecret', baseValue: 1, duration: 20 },
    ],
  },
  aet_blink: {
    id: 'aet_blink',
    name: 'Blink Swap',
    school: 'aether',
    manaCost: 3,
    cooldownSteps: 2,
    allowInExploration: true,
    allowInCombat: true,
    targetType: 'party',
    castingStat: 'int',
    scalingRatio: 0,
    description: 'Trade two party slots in a blink of space.',
    effects: [{ type: 'swapSlots', baseValue: 1 }],
  },
  aet_ward: {
    id: 'aet_ward',
    name: 'Arcane Ward',
    school: 'aether',
    manaCost: 5,
    cooldownSteps: 0,
    allowInExploration: false,
    allowInCombat: true,
    targetType: 'singleAlly',
    castingStat: 'int',
    scalingRatio: 0.2,
    description: 'A kinetic shell that raises Defense.',
    effects: [{ type: 'buff', baseValue: 3, duration: 3, statusId: 'ward' }],
  },
};

export function spellDef(id: string): SpellDef {
  const found = SPELLS[id];
  if (!found) throw new Error(`Unknown spell ${id}`);
  return found;
}
