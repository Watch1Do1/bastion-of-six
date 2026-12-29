import type { DisciplineId, HumanClassId, RaceId } from '../rules/types';

export interface PromotionPath {
  id: string;
  name: string;
  focus: string;
}

export interface ClassDef {
  id: HumanClassId;
  name: string;
  role: string;
  blurb: string;
  starterNote: string;
  hpPerLevel: number;
  /** Hit die rolled on each level after the first. */
  hpDie: number;
  baseHp: number;
  attackStat: 'str' | 'dex';
  startingSpells: string[];
  laterSpells: { level: number; spellId: string }[];
  promotions: [PromotionPath, PromotionPath];
  playable: boolean;
}

export interface DisciplineDef {
  id: DisciplineId;
  race: RaceId;
  name: string;
  role: string;
  blurb: string;
  starterNote: string;
  hpPerLevel: number;
  /** Hit die rolled on each level after the first. */
  hpDie: number;
  baseHp: number;
  attackStat: 'str' | 'dex' | 'int';
  startingSpells: string[];
  laterSpells: { level: number; spellId: string }[];
  promotions: [PromotionPath, PromotionPath];
  playable: boolean;
}

export const HUMAN_CLASSES: ClassDef[] = [
  {
    id: 'fighter',
    name: 'Fighter',
    role: 'Frontline Martial',
    blurb: 'Steel and a steady shield. Holds the front rank while the company works.',
    starterNote: 'Starts with a short sword, leather, buckler, and a sling for the back rank. No spells.',
    hpPerLevel: 8,
    hpDie: 12,
    baseHp: 16,
    attackStat: 'str',
    startingSpells: [],
    laterSpells: [],
    promotions: [
      { id: 'knight', name: 'Knight', focus: 'Pure tanking, armor mastery, defensive adjacency auras.' },
      { id: 'paladin', name: 'Paladin', focus: 'Hybrid martial/sacred kit, minor healing, undead bane.' },
    ],
    playable: true,
  },
  {
    id: 'cleric',
    name: 'Cleric',
    role: 'Divine Support',
    blurb: 'A quiet faith and a heavy mace. Mends wounds and draws poison from the blood.',
    starterNote: 'Starts with a mace and leather.',
    hpPerLevel: 6,
    hpDie: 10,
    baseHp: 12,
    attackStat: 'str',
    startingSpells: ['clr_minor_heal', 'clr_cure_poison'],
    laterSpells: [
      { level: 2, spellId: 'clr_heal' },
      { level: 2, spellId: 'clr_bless' },
      { level: 3, spellId: 'clr_smite' },
      { level: 3, spellId: 'clr_venom_ward' },
      { level: 4, spellId: 'clr_rebuke' },
      { level: 4, spellId: 'clr_mend_company' },
      { level: 4, spellId: 'clr_kindle_fallen' },
      { level: 5, spellId: 'clr_detect_magic' },
      { level: 5, spellId: 'clr_sanctuary' },
    ],
    promotions: [
      { id: 'high_priest', name: 'High Priest', focus: 'Potent group heals, resurrection efficiency, barrier spells.' },
      { id: 'inquisitor', name: 'Inquisitor', focus: 'Offensive radiance, silence/dispel, frontline mace proficiency.' },
    ],
    playable: true,
  },
  {
    id: 'mage',
    name: 'Mage',
    role: 'Arcane Control',
    blurb: 'Lantern, detection, and fire. Reads the dark so the company can walk it.',
    starterNote: 'Starts with a staff and robes.',
    hpPerLevel: 4,
    hpDie: 6,
    baseHp: 8,
    attackStat: 'dex',
    startingSpells: ['mag_light', 'mag_detect', 'mag_identify', 'mag_firebolt'],
    laterSpells: [
      { level: 2, spellId: 'mag_frostbind' },
      { level: 2, spellId: 'mag_detect_traps' },
      { level: 3, spellId: 'mag_ember_sweep' },
      { level: 3, spellId: 'mag_drowse' },
      { level: 4, spellId: 'mag_continual_light' },
      { level: 5, spellId: 'mag_stonebind' },
    ],
    promotions: [
      { id: 'archmage', name: 'Archmage', focus: 'Expanded mana pool, multi-target ruin spells, elemental pen.' },
      { id: 'chronomancer', name: 'Chronomancer', focus: 'Initiative manipulation, haste/slow, cooldown rewinding.' },
    ],
    playable: true,
  },
  {
    id: 'rogue',
    name: 'Rogue',
    role: 'Tactical Specialist',
    blurb: 'A knife, a bow, and patient hands. Finds the trap before the trap finds you.',
    starterNote: 'Starts with a dagger, leather, and shortbow. Best chance to inspect and disarm.',
    hpPerLevel: 5,
    hpDie: 8,
    baseHp: 10,
    attackStat: 'dex',
    startingSpells: [],
    laterSpells: [],
    promotions: [
      { id: 'master_thief', name: 'Master Thief', focus: 'Trap mastery, lockpicking, utility expertise.' },
      { id: 'assassin', name: 'Assassin', focus: 'Guaranteed crit setup, poisons, stealth back-line reach.' },
    ],
    playable: true,
  },
  {
    id: 'ranger',
    name: 'Ranger',
    role: 'Skirmisher & Scout',
    blurb: 'A scout who reads ground and distance before the company commits.',
    starterNote: 'Not yet available at creation.',
    hpPerLevel: 6,
    hpDie: 10,
    baseHp: 12,
    attackStat: 'dex',
    startingSpells: [],
    laterSpells: [],
    promotions: [
      { id: 'warden', name: 'Warden', focus: 'Defensive traps, terrain control, heavy anti-beast strikes.' },
      { id: 'beastmaster', name: 'Beastmaster', focus: 'Summoned flanking companion occupying zero party slots.' },
    ],
    playable: false,
  },
];

export const DISCIPLINES: DisciplineDef[] = [
  {
    id: 'aether',
    race: 'elf',
    name: 'Aether',
    role: 'Kinetic & Astral',
    blurb: 'Kinetic force and lantern-light. Bolts, wards, and a clear corridor.',
    starterNote: 'Starts with Force Bolt, Aether Lantern, and Arcane Ward.',
    hpPerLevel: 5,
    hpDie: 8,
    baseHp: 10,
    attackStat: 'int',
    startingSpells: ['aet_force_bolt', 'aet_lantern', 'aet_ward'],
    laterSpells: [
      { level: 2, spellId: 'aet_blink' },
      { level: 3, spellId: 'aet_true_sight' },
      { level: 3, spellId: 'aet_rift_pulse' },
      { level: 4, spellId: 'aet_phase_step' },
      { level: 4, spellId: 'aet_anchor' },
      { level: 5, spellId: 'aet_starlit' },
    ],
    promotions: [
      { id: 'aether_verdant', name: 'Aether + Verdant', focus: 'Living Ward: regenerating force shields & mana-to-HP siphons.' },
      { id: 'aether_umbral', name: 'Aether + Umbral', focus: 'Riftwalker: gravity pulls, phase evasion, piercing void lances.' },
    ],
    playable: true,
  },
  {
    id: 'verdant',
    race: 'elf',
    name: 'Verdant',
    role: 'Living & Growth',
    blurb: 'Living growth. Mends allies, lashes with briars, and hardens skin.',
    starterNote: 'Starts with Verdant Bloom, Briar Lash, and Barkskin.',
    hpPerLevel: 5,
    hpDie: 8,
    baseHp: 11,
    attackStat: 'int',
    startingSpells: ['ver_bloom', 'ver_briar', 'ver_bark'],
    laterSpells: [
      { level: 2, spellId: 'ver_sap_mend' },
      { level: 2, spellId: 'ver_entangle' },
      { level: 3, spellId: 'ver_living_pulse' },
      { level: 3, spellId: 'ver_venom_thorn' },
      { level: 4, spellId: 'ver_grove' },
      { level: 5, spellId: 'ver_deep_root' },
    ],
    promotions: [
      { id: 'verdant_aether', name: 'Verdant + Aether', focus: 'Sylvan Conduit: harmonic mana sharing across adjacent slots.' },
      { id: 'verdant_umbral', name: 'Verdant + Umbral', focus: 'Blightweaver: decay DoTs, parasitic drains, corpse detonation.' },
    ],
    playable: true,
  },
  {
    id: 'umbral',
    race: 'elf',
    name: 'Umbral',
    role: 'Shadow & Mind',
    blurb: 'Shadow and quiet minds. Dark bolts, slowed foes, and night sight.',
    starterNote: 'Starts with Shade Bolt, Mind Hush, and Night Eye.',
    hpPerLevel: 5,
    hpDie: 8,
    baseHp: 10,
    attackStat: 'dex',
    startingSpells: ['umb_shade', 'umb_hush', 'umb_night_eye'],
    laterSpells: [
      { level: 2, spellId: 'umb_dread' },
      { level: 2, spellId: 'umb_shadow_step' },
      { level: 3, spellId: 'umb_veil' },
      { level: 3, spellId: 'umb_sleep_hex' },
      { level: 4, spellId: 'umb_gloom_sight' },
      { level: 5, spellId: 'umb_wither' },
    ],
    promotions: [
      { id: 'umbral_aether', name: 'Umbral + Aether', focus: 'Astral Shade: spectral clones, phase-skip initiative tricks.' },
      { id: 'umbral_verdant', name: 'Umbral + Verdant', focus: 'Briar Stalker: paralytic thorns, blind clouds, bleed synergy.' },
    ],
    playable: true,
  },
  {
    id: 'ironwork',
    race: 'dwarf',
    name: 'Ironwork',
    role: 'Heavy Vanguard',
    blurb: 'Plate, hammer, and a held corridor.',
    starterNote: 'Not yet available at creation.',
    hpPerLevel: 8,
    hpDie: 12,
    baseHp: 16,
    attackStat: 'str',
    startingSpells: [],
    laterSpells: [],
    promotions: [
      { id: 'bastion_forgemaster', name: 'Bastion Forgemaster', focus: 'Self-repairing armor plates and permanent gear tempering.' },
      { id: 'ironwork_runecarving', name: 'Ironwork + Runecarving', focus: 'Runed plate that retaliates with shock damage when struck.' },
    ],
    playable: false,
  },
  {
    id: 'runecarving',
    race: 'dwarf',
    name: 'Runecarving',
    role: 'Tactical Enchanter',
    blurb: 'Marks stone and steel with working runes.',
    starterNote: 'Not yet available at creation.',
    hpPerLevel: 5,
    hpDie: 8,
    baseHp: 11,
    attackStat: 'int',
    startingSpells: [],
    laterSpells: [],
    promotions: [
      { id: 'grand_runesmith', name: 'Grand Runesmith', focus: 'Dual active runes on allies and explosive ward detonations.' },
      { id: 'runecarving_deepwatch', name: 'Runecarving + Deepwatch', focus: 'Trap-triggering alarm glyphs and subterranean tremor waves.' },
    ],
    playable: false,
  },
  {
    id: 'deepwatch',
    race: 'dwarf',
    name: 'Deepwatch',
    role: 'Tunnel Sentinel',
    blurb: 'Watches the dark mouths of a tunnel.',
    starterNote: 'Not yet available at creation.',
    hpPerLevel: 6,
    hpDie: 10,
    baseHp: 13,
    attackStat: 'dex',
    startingSpells: [],
    laterSpells: [],
    promotions: [
      { id: 'seismic_warden', name: 'Seismic Warden', focus: 'Prevents enemy retreats and interrupts casting lines.' },
      { id: 'deepwatch_ironwork', name: 'Deepwatch + Ironwork', focus: 'Immovable anchor blocking corridor flanks.' },
    ],
    playable: false,
  },
  {
    id: 'skirmish',
    race: 'halfling',
    name: 'Skirmish',
    role: 'Evasive Striker',
    blurb: 'A light step and a sudden strike.',
    starterNote: 'Not yet available at creation.',
    hpPerLevel: 5,
    hpDie: 8,
    baseHp: 10,
    attackStat: 'dex',
    startingSpells: [],
    laterSpells: [],
    promotions: [
      { id: 'giant_slayer', name: 'Giant-Slayer', focus: 'Bonus crit window and armor pierce against large bosses.' },
      { id: 'skirmish_legerdemain', name: 'Skirmish + Legerdemain', focus: 'Smoke-screen strikes that swap target threat cleanly.' },
    ],
    playable: false,
  },
  {
    id: 'legerdemain',
    race: 'halfling',
    name: 'Legerdemain',
    role: 'Sleight & Traps',
    blurb: 'Quick hands for locks, traps, and misdirection.',
    starterNote: 'Not yet available at creation.',
    hpPerLevel: 5,
    hpDie: 8,
    baseHp: 10,
    attackStat: 'dex',
    startingSpells: [],
    laterSpells: [],
    promotions: [
      { id: 'master_delver', name: 'Master Delver', focus: 'Double loot identification speed and zero-fail common traps.' },
      { id: 'legerdemain_hearthcraft', name: 'Legerdemain + Hearthcraft', focus: 'Combat apothecary tossing potent alchemical flasks.' },
    ],
    playable: false,
  },
  {
    id: 'hearthcraft',
    race: 'halfling',
    name: 'Hearthcraft',
    role: 'Morale & Provision',
    blurb: 'Keeps the company fed, warm, and willing.',
    starterNote: 'Not yet available at creation.',
    hpPerLevel: 5,
    hpDie: 8,
    baseHp: 11,
    attackStat: 'dex',
    startingSpells: [],
    laterSpells: [],
    promotions: [
      { id: 'grand_quartermaster', name: 'Grand Quartermaster', focus: 'Extends food buffs into multi-floor expeditions.' },
      { id: 'hearthcraft_skirmish', name: 'Hearthcraft + Skirmish', focus: 'Banner-bearer granting momentum buffs on kill.' },
    ],
    playable: false,
  },
];

export const AURA_DEFS = [
  { id: 'knight_aegis', name: "Knight's Aegis", unlockLevel: 16, effect: '+2 Defense to adjacent slots.' },
  { id: 'paladin_bulwark', name: "Paladin's Bulwark", unlockLevel: 16, effect: '+15% resist to adjacent slots.' },
  { id: 'verdant_pulse', name: 'Verdant Pulse', unlockLevel: 16, effect: 'Restore HP to adjacent allies each round.' },
  { id: 'umbral_veil', name: 'Umbral Veil', unlockLevel: 16, effect: 'Reduce enemy aggro weight.' },
  { id: 'field_cadence', name: 'Field Cadence', unlockLevel: 16, effect: '+1 Accuracy and +2 Initiative to neighbors.' },
];

export function xpToReach(level: number): number {
  if (level <= 1) return 0;
  return Math.round(45 * Math.pow(level - 1, 1.55));
}

export function classDef(id: HumanClassId): ClassDef {
  const found = HUMAN_CLASSES.find((c) => c.id === id);
  if (!found) throw new Error(`Unknown class ${id}`);
  return found;
}

export function disciplineDef(id: DisciplineId): DisciplineDef {
  const found = DISCIPLINES.find((d) => d.id === id);
  if (!found) throw new Error(`Unknown discipline ${id}`);
  return found;
}
