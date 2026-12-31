import { defaultPortraitId } from '../data/art';
import { classDef, disciplineDef } from '../data/progression';
import { itemTemplate } from '../data/items';
import { resolveItem } from './gear';
import { quiverItem } from './ammo';
import { SPELLS } from '../data/spells';
import { REVIVE_SPELL_ID } from '../data/revival';
import { maxMpFor, isCaster, castStatValue, startingHp, storedMaxHp } from './resources';
import type { Attributes, Character, DisciplineId, HumanClassId, ItemInstance, RaceId } from './types';

export function emptyAura() {
  return { auraId: null, unlocked: false };
}

export function startingGear(race: RaceId, baseClass?: HumanClassId): string[] {
  if (race === 'elf') return ['wpn_wand', 'arm_robes'];
  if (baseClass === 'fighter') return ['wpn_short_sword', 'arm_leather', 'off_buckler', 'wpn_sling'];
  if (baseClass === 'cleric') return ['wpn_mace', 'arm_leather', 'wpn_sling'];
  if (baseClass === 'mage') return ['wpn_staff', 'arm_robes'];
  if (baseClass === 'rogue') return ['wpn_dagger', 'arm_leather', 'wpn_shortbow'];
  return ['wpn_dagger', 'arm_robes'];
}

/** Menders learn Kindle the Fallen at level 4, the same step as Clerics. */
export function menderSpells(level = 1): string[] {
  const spells = ['clr_minor_heal', 'clr_cure_poison', 'mag_light'];
  if (level >= 4) spells.push(REVIVE_SPELL_ID);
  return spells;
}

export function menderExploreSlots(level = 1): [string | null, string | null, string | null] {
  return level >= 4
    ? ['clr_minor_heal', 'mag_light', REVIVE_SPELL_ID]
    : ['clr_minor_heal', 'clr_cure_poison', 'mag_light'];
}

export function knownSpellsFor(character: Pick<Character, 'race' | 'baseClass' | 'disciplines' | 'level'>): string[] {
  const spells: string[] = [];
  if (character.race === 'human' && character.baseClass) {
    const def = classDef(character.baseClass);
    spells.push(...def.startingSpells);
    for (const later of def.laterSpells) {
      if (character.level >= later.level) spells.push(later.spellId);
    }
  }
  if (character.race === 'elf' && character.disciplines[0]) {
    const def = disciplineDef(character.disciplines[0]);
    spells.push(...def.startingSpells);
    for (const later of def.laterSpells) {
      if (character.level >= later.level) spells.push(later.spellId);
    }
  }
  return [...new Set(spells)];
}

export function refreshDerived(character: Character): Character {
  const hpInfo =
    character.race === 'elf' && character.disciplines[0]
      ? disciplineDef(character.disciplines[0])
      : classDef(character.baseClass ?? 'fighter');
  const gearBonus = equippedBonuses(character);
  const hpBase = character.hpBase ?? startingHp(hpInfo.baseHp, character.attributes.con);
  const levelHpGains = character.levelHpGains ?? Array.from({ length: Math.max(0, character.level - 1) }, () => hpInfo.hpPerLevel + Math.floor((character.attributes.con - 10) / 2));
  const maxHp = storedMaxHp(hpBase, levelHpGains, gearBonus.hp);
  const maxMp = (isCaster(character) ? maxMpFor(character.level, castStatValue(character)) : 0) + gearBonus.mp;
  const hpRatio = character.maxHp > 0 ? character.hp / character.maxHp : 1;
  const mpRatio = character.maxMp > 0 ? character.mp / character.maxMp : 1;
  return {
    ...character,
    hpBase,
    levelHpGains,
    maxHp,
    maxMp,
    hp: character.dead ? 0 : Math.min(maxHp, Math.max(1, Math.round(hpRatio * maxHp) || maxHp)),
    mp: Math.min(maxMp, Math.round(mpRatio * maxMp)),
    knownSpellIds: (
      character.mercRole === 'mender'
        ? menderSpells(character.level)
        : character.mercRole
          ? []
          : knownSpellsFor(character)
    ).filter((id) => !(character.lockedSpellIds ?? []).includes(id)),
  };
}

export function createCharacter(opts: {
  id: string;
  name: string;
  race: RaceId;
  baseClass?: HumanClassId;
  attributes: Attributes;
  instanceIds: string[];
  discipline?: DisciplineId;
}): Character {
  const gear = startingGear(opts.race, opts.baseClass);
  const inventory: ItemInstance[] = gear.map((templateId, i) => ({
    instanceId: opts.instanceIds[i] ?? `${opts.id}_itm_${i}`,
    templateId,
    isIdentified: true,
    quantity: 1,
  }));
  if (inventory.some((item) => item.templateId === 'wpn_shortbow')) {
    inventory.push(quiverItem(opts.id, opts.instanceIds[inventory.length] ?? `${opts.id}_quiver`));
  }
  const equipment: Character['equipment'] = {};
  for (const item of inventory) {
    const tmpl = itemTemplate(item.templateId);
    if (tmpl.category === 'weapon' && !equipment.mainHand) equipment.mainHand = item.instanceId;
    if (tmpl.category === 'armor' && !equipment.armor) equipment.armor = item.instanceId;
    if (tmpl.category === 'offhand' && !equipment.offHand) equipment.offHand = item.instanceId;
  }
  // Rogue starts with dagger equipped; bow stays in pack for back row.
  const draft: Character = {
    id: opts.id,
    name: opts.name,
    race: opts.race,
    baseClass: opts.race === 'human' ? opts.baseClass : undefined,
    promotedClass: null,
    disciplines: opts.race === 'elf' ? [opts.discipline ?? 'aether'] : [],
    secondaryDiscipline: null,
    level: 1,
    xp: 0,
    attributes: opts.attributes,
    hp: 1,
    maxHp: 1,
    hpBase: startingHp(
      opts.race === 'elf' ? disciplineDef(opts.discipline ?? 'aether').baseHp : classDef(opts.baseClass ?? 'fighter').baseHp,
      opts.attributes.con,
    ),
    levelHpGains: [],
    mp: 0,
    maxMp: 0,
    aura: emptyAura(),
    activeMealBuff: null,
    equipment,
    inventory,
    knownSpellIds: [],
    statuses: [],
    utilityReadyAtStep: {},
    combatQuickSlots: [null, null, null],
    exploreQuickSlots: [null, null, null],
    dead: false,
    controller: 'player',
    sheetHand: 'patrick',
    portraitId: defaultPortraitId({
      race: opts.race,
      baseClass: opts.race === 'human' ? opts.baseClass : undefined,
      disciplines: opts.race === 'elf' ? [opts.discipline ?? 'aether'] : [],
      mercRole: undefined,
    }),
    mpRegenCarry: 0,
    rareAttributeGains: 0,
    promotionAttributeSpend: 0,
    attributeRespecAvailable: false,
    attributeRules: 'pointbuy',
    humanBonus: null,
  };
  const ready = refreshDerived(draft);
  return { ...ready, hp: ready.maxHp, mp: ready.maxMp, ...defaultQuickSlots(ready.knownSpellIds) };
}

export function defaultQuickSlots(knownSpellIds: string[]): {
  combatQuickSlots: [string | null, string | null, string | null];
  exploreQuickSlots: [string | null, string | null, string | null];
} {
  const combat = knownSpellIds.filter((id) => SPELLS[id]?.allowInCombat).slice(0, 3);
  const explore = knownSpellIds.filter((id) => SPELLS[id]?.allowInExploration).slice(0, 3);
  return {
    combatQuickSlots: [combat[0] ?? null, combat[1] ?? null, combat[2] ?? null],
    exploreQuickSlots: [explore[0] ?? null, explore[1] ?? null, explore[2] ?? null],
  };
}

export function findItem(character: Character, instanceId: string | undefined): ItemInstance | undefined {
  if (!instanceId) return undefined;
  return character.inventory.find((i) => i.instanceId === instanceId);
}

export function equippedTemplate(character: Character, slot: 'mainHand' | 'offHand' | 'armor') {
  const inst = findItem(character, character.equipment[slot]);
  return inst ? resolveItem(inst) : null;
}

export function equippedBonuses(character: Character): { hp: number; mp: number; poisonResist: number } {
  let hp = 0;
  let mp = 0;
  let poisonResist = 0;
  for (const slot of ['mainHand', 'offHand', 'armor'] as const) {
    const worn = equippedTemplate(character, slot);
    if (!worn) continue;
    hp += worn.hpBonus;
    mp += worn.mpBonus;
    poisonResist += worn.poisonResist;
  }
  return { hp, mp, poisonResist };
}
