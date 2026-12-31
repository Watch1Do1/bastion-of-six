import { TEMPLE_UNCURSE_COST } from '../data/town';
import { attrMod } from '../data/attributes';
import { partyLeader } from './leader';
import { CHESTS, type ChestDef } from '../data/dungeon';
import { IDENTIFY_COST, isGear } from '../data/items';
import { generateGear, itemIsGear, itemLabel, resolveItem } from './gear';
import { EARLY_GEAR_FIGHT, GEAR_DROUGHT_CAP, combatLootTable, encounterCategory, lootTable, type LootTable } from '../data/loot';
import { characterAccuracy, characterDefense, livingParty, partyWiped, slotOf } from './derived';
import { FRONT_SLOTS } from './types';
import { isFallen, needsBothHands, noteFoundGold, noteFoundItem, settleFallen } from './fallen';
import { clearEquipNotice, equipBlockReason, equipDisplacementNote, noteEquipBlock, noteEquipSwap } from './equip';
import { equippedTemplate, refreshDerived } from './character';
import { makeId } from './ids';
import { findMember, mapParty, partyMembers, replaceMember } from './party';
import { chance, nextInt, pickOne, rollDie, type RngState } from './rng';
import { cloneState, event, pushLog, rngOf, writeRng } from './stateUtil';
import { closeOffers, postChat } from './partyChat';
import { considerMercGear } from './mercGear';
import { maybeFieldOffers } from './mercOffers';
import { poisonDurationFor } from './affixEffects';
import type {
  ActionResult,
  Character,
  ChestEncounter,
  GameState,
  ItemInstance,
  ItemRarity,
  LootSession,
  TrapKind,
} from './types';

function chestLog(chest: ChestEncounter, text: string): void {
  chest.log = [...chest.log.slice(-24), text];
}

export function visibleChestAt(state: GameState, x: number, y: number): ChestDef | null {
  const run = state.dungeon;
  if (!run) return null;
  const chest = CHESTS.find((c) => c.floor === run.floorIndex && c.x === x && c.y === y);
  if (!chest || run.lootedChests.includes(chest.id)) return null;
  if (chest.hidden && !cacheRevealed(state, chest.id)) return null;
  return chest;
}

export function cacheRevealed(state: GameState, cacheId: string): boolean {
  const run = state.dungeon;
  if (!run) return false;
  if (run.revealedCaches.includes(cacheId)) return true;
  return run.detectUntilStep >= run.steps;
}

function weightedPick(rng: RngState, table: LootTable): { rng: RngState; entry: LootTable['entries'][number] } {
  const total = table.entries.reduce((sum, e) => sum + e.weight, 0);
  const roll = nextInt(rng, 1, Math.max(1, total));
  let cursor = roll.value;
  for (const entry of table.entries) {
    cursor -= entry.weight;
    if (cursor <= 0) return { rng: roll.rng, entry };
  }
  return { rng: roll.rng, entry: table.entries[table.entries.length - 1] };
}

function rarityRank(rarity: ItemRarity): number {
  if (rarity === 'relic') return 3;
  if (rarity === 'rare') return 2;
  if (rarity === 'fine') return 1;
  return 0;
}

export function rollLootContents(
  rng: RngState,
  table: LootTable,
  opts: { forceGear?: boolean; noGear?: boolean; minRarity?: ItemRarity; luckMod?: number } = {},
): { rng: RngState; gold: number; items: ItemInstance[]; trap: TrapKind | null } {
  let cursor = rng;
  const goldRoll = nextInt(cursor, table.goldMin, table.goldMax);
  cursor = goldRoll.rng;
  const items: ItemInstance[] = [];
  const rolls = Math.max(table.itemRolls, opts.forceGear ? 1 : 0);
  let placedGear = false;
  for (let i = 0; i < rolls; i++) {
    const gearRoll = chance(cursor, opts.noGear ? 0 : table.gearChance);
    cursor = gearRoll.rng;
    const pick = weightedPick(cursor, table);
    cursor = pick.rng;
    const wantsGear =
      !opts.noGear &&
      ((!!opts.forceGear && !placedGear) || pick.entry.kind === 'gear' || gearRoll.hit);
    if (pick.entry.kind === 'nothing' && !wantsGear) continue;
    const idRoll = makeId(cursor, 'itm');
    cursor = idRoll.rng;
    if (wantsGear) {
      let made = generateGear(cursor, {
        itemLevel: table.itemLevel,
        relicChance: table.source === 'boss' ? 0.35 : table.floor >= 2 ? 0.04 : 0.015,
        luckMod: opts.luckMod ?? 0,
      });
      cursor = made.rng;
      if (opts.minRarity && !placedGear && rarityRank(made.gear.rarity) < rarityRank(opts.minRarity)) {
        const upgraded = generateGear(cursor, {
          itemLevel: table.itemLevel,
          forceRarity: opts.minRarity,
        });
        cursor = upgraded.rng;
        made = upgraded;
      }
      const hide = chance(cursor, pick.entry.unidentifiedChance || 0.5);
      cursor = hide.rng;
      items.push({
        instanceId: idRoll.id,
        templateId: made.templateId,
        isIdentified: !hide.hit,
        quantity: 1,
        generated: made.gear,
      });
      placedGear = true;
      continue;
    }
    const templateId = pick.entry.templateId ?? 'con_potion';
    const hide = chance(cursor, isGear(templateId) ? pick.entry.unidentifiedChance : Math.min(0.2, pick.entry.unidentifiedChance));
    cursor = hide.rng;
    items.push({
      instanceId: idRoll.id,
      templateId,
      isIdentified: !hide.hit,
      quantity: 1,
    });
  }
  let trap: TrapKind | null = null;
  if (table.trapChance >= 1) {
    trap = table.trapKinds[0] ?? null;
  } else if (table.trapChance > 0) {
    const trapped = chance(cursor, table.trapChance);
    cursor = trapped.rng;
    if (trapped.hit && table.trapKinds.length) {
      const kind = pickOne(cursor, table.trapKinds);
      cursor = kind.rng;
      trap = kind.value;
    }
  }
  if (opts.forceGear && !placedGear) {
    const idRoll = makeId(cursor, 'itm');
    cursor = idRoll.rng;
    let made = generateGear(cursor, {
      itemLevel: table.itemLevel,
      relicChance: table.source === 'boss' ? 0.35 : table.floor >= 2 ? 0.04 : 0.015,
      luckMod: opts.luckMod ?? 0,
    });
    cursor = made.rng;
    if (opts.minRarity && rarityRank(made.gear.rarity) < rarityRank(opts.minRarity)) {
      const upgraded = generateGear(cursor, {
        itemLevel: table.itemLevel,
        forceRarity: opts.minRarity,
      });
      cursor = upgraded.rng;
      made = upgraded;
    }
    items.push({
      instanceId: idRoll.id,
      templateId: made.templateId,
      isIdentified: false,
      quantity: 1,
      generated: made.gear,
    });
  }
  return { rng: cursor, gold: goldRoll.value, items, trap };
}

export function beginChestEncounter(state: GameState, chest: ChestEncounter): GameState {
  state.chest = chest;
  state.screen = 'chest';
  pushLog(state, `${chest.title} waits to be opened.`);
  return state;
}

export function beginLootSession(state: GameState, loot: LootSession): GameState {
  state.loot = loot;
  state.screen = 'loot';
  pushLog(state, `${loot.title}.`);
  return state;
}

export function chestHeldItems(chest: ChestEncounter): ItemInstance[] {
  return chest.sealedItems ?? chest.items;
}

export function chestHeldGold(chest: ChestEncounter): number {
  return chest.sealedGold ?? chest.gold;
}

/** What the victory panel may say before the spoils are searched. */
export function victorySpoilsView(state: GameState): {
  coffer: boolean;
  gold: number | null;
  items: ItemInstance[];
  lines: string[];
  action: string;
} {
  const result = state.combat?.result;
  const coffer = !!(result?.coffer || state.chest?.kind === 'coffer');
  if (coffer) {
    return {
      coffer: true,
      gold: null,
      items: [],
      lines: ['A coffer was left behind'],
      action: 'Open the coffer',
    };
  }
  return { coffer: false, gold: null, items: [], lines: ['A purse can be counted'], action: 'Search the spoils' };
}

/** Text the victory panel shows before Search the spoils or Open the coffer. */
export function victoryPanelText(state: GameState): string {
  const result = state.combat?.result;
  if (!result || result.kind !== 'victory') return '';
  const view = victorySpoilsView(state);
  return [
    'Victory',
    `${result.fallenEnemies.join(', ') || 'The foe'} defeated.`,
    `${result.xpEach} XP each`,
    ...view.lines,
    view.action,
    ...(result.fallenAllies.length ? [`Fallen: ${result.fallenAllies.join(', ')}.`] : []),
  ].join('\n');
}

export function prepareCombatSpoils(state: GameState): void {
  const combat = state.combat;
  if (!combat || !combat.result || combat.result.kind !== 'victory') return;
  if (state.chest || state.loot) return;
  const floor = state.dungeon?.floorIndex ?? 0;
  const category = encounterCategory(combat.enemies.map((e) => e.templateId));
  const table = combatLootTable(floor, category, combat.isBoss);
  let rng = rngOf(state);
  const run = state.dungeon;
  let giveGear = combat.isBoss;
  if (!combat.isBoss) {
    if (run) run.expeditionFights += 1;
    const drought = (run?.fightsSinceGear ?? 0) >= GEAR_DROUGHT_CAP - 1;
    const early = !!run && !run.expeditionGearFound && run.expeditionFights >= EARLY_GEAR_FIGHT;
    const gearRoll = chance(rng, table.gearChance);
    rng = gearRoll.rng;
    giveGear = drought || early || gearRoll.hit;
  }
  const rolled = rollLootContents(
    rng,
    table,
    {
      ...(combat.isBoss ? { forceGear: true, minRarity: 'fine' as const } : giveGear ? { forceGear: true } : { noGear: true }),
      luckMod: Math.max(0, attrMod(partyLeader(state.party)?.attributes.luk ?? 10)),
    },
  );
  rng = rolled.rng;
  let coffer = combat.isBoss || giveGear;
  if (!coffer) {
    const cofferRoll = chance(rng, table.cofferChance);
    rng = cofferRoll.rng;
    coffer = cofferRoll.hit;
  }
  writeRng(state, rng);
  if (run && !combat.isBoss) {
    if (giveGear) {
      run.fightsSinceGear = 0;
      run.expeditionGearFound = true;
    } else {
      run.fightsSinceGear += 1;
    }
  }
  const monsterGold = combat.enemies.reduce((sum, e) => sum + e.gold, 0);
  const purseGold = monsterGold + rolled.gold;
  combat.result.coffer = coffer;
  combat.result.gold = coffer ? 0 : purseGold;
  state.loot = {
    title: combat.result.coffer ? 'The coffer is opened' : 'A purse is counted',
    gold: purseGold,
    items: combat.result.coffer ? rolled.items : rolled.items.filter((item) => !itemIsGear(item)).slice(0, 1),
    revealedCount: 0,
    phase: 'gold',
    assignments: {},
    afterBoss: combat.isBoss,
  };
  if (combat.result.coffer) {
    state.chest = {
      id: `coffer_${combat.encounterId}`,
      kind: 'coffer',
      title: combat.isBoss ? 'The Warden’s coffer' : 'A battered coffer',
      trap: rolled.trap,
      trapKnown: false,
      disarmed: !rolled.trap,
      locked: false,
      lockKnown: false,
      unlocked: true,
      gold: 0,
      items: [],
      sealedGold: purseGold,
      sealedItems: rolled.items,
      log: ['The fallen leave a coffer behind.'],
      afterBoss: combat.isBoss,
    };
    const lockRoll = chance(rngOf(state), combat.isBoss ? 0.8 : 0.55);
    writeRng(state, lockRoll.rng);
    state.chest.locked = lockRoll.hit;
    state.chest.unlocked = !lockRoll.hit;
    if (lockRoll.hit) state.chest.log = [...state.chest.log, 'The lid is shut fast.'];
    if (!state.chest.trap) {
      const trapRoll = chance(rngOf(state), 0.28);
      writeRng(state, trapRoll.rng);
      if (trapRoll.hit) {
        state.chest.trap = 'poisonNeedle';
        state.chest.disarmed = false;
      }
    } else {
      state.chest.disarmed = false;
    }
    state.loot = null;
  }
}

export function openChest(state: GameState, characterId?: string, confirmed = false): ActionResult {
  const next = cloneState(state);
  if (next.screen === 'chest' && next.chest) return openEncounterChest(next, characterId, confirmed);
  const run = next.dungeon;
  if (!run || next.screen !== 'dungeon') return { state: next, events: [] };
  const chest = visibleChestAt(next, run.x, run.y);
  if (!chest) {
    pushLog(next, 'There is no chest here.');
    return { state: next, events: [] };
  }
  let rng = rngOf(next);
  const table = lootTable(chest.lootTableId);
  const rolled = rollLootContents(rng, table, { luckMod: Math.max(0, attrMod(partyLeader(next.party)?.attributes.luk ?? 10)) });
  rng = rolled.rng;
  writeRng(next, rng);
  beginChestEncounter(next, {
    id: chest.id,
    kind: chest.kind,
    title: chest.kind === 'cache' ? 'A hidden cache' : 'A bound chest',
    trap: chest.trap ?? rolled.trap,
    trapKnown: false,
    disarmed: false,
    locked: false,
    lockKnown: true,
    unlocked: true,
    gold: rolled.gold,
    items: rolled.items,
    log: [chest.kind === 'cache' ? 'Stones shift. A cache sits in the hollow.' : 'Iron bands hold the lid shut.'],
    afterBoss: false,
  });
  return { state: next, events: [event('chest_found', chest.id)] };
}

export function inspectChest(state: GameState): ActionResult {
  const next = cloneState(state);
  const chest = next.chest;
  if (!chest || next.screen !== 'chest') return { state: next, events: [] };
  const rogue = partyMembers(next.party).some((c) => c.baseClass === 'rogue' && !c.dead);
  let rng = rngOf(next);
  const notice = chance(rng, rogue ? 0.85 : 0.45);
  rng = notice.rng;
  writeRng(next, rng);
  if (!notice.hit) {
    chestLog(chest, 'The seams give nothing away.');
    pushLog(next, 'The seams give nothing away.');
    return { state: next, events: [event('inspect_chest')] };
  }
  chest.trapKnown = true;
  chest.lockKnown = true;
  const trapText = chest.trap && !chest.disarmed ? `A ${trapName(chest.trap)} is set in the lock.` : 'No trap shows in the seams.';
  const lockText = chest.locked && !chest.unlocked ? ' The lid is locked.' : '';
  const text = `${trapText}${lockText}`;
  chestLog(chest, text);
  pushLog(next, text);
  return { state: next, events: [event('inspect_chest', text)] };
}

export function unlockChest(state: GameState, characterId: string): ActionResult {
  const next = cloneState(state);
  const chest = next.chest;
  if (!chest || next.screen !== 'chest') return { state: next, events: [] };
  if (!chest.locked || chest.unlocked) {
    chestLog(chest, 'The lid is not locked.');
    return { state: next, events: [] };
  }
  const actor = livingParty(next.party).find((member) => member.id === characterId) ?? livingParty(next.party)[0];
  if (!actor) return { state: next, events: [] };
  const floor = next.dungeon?.floorIndex ?? 0;
  const dc = 11 + floor;
  const dex = Math.floor((actor.attributes.dex - 10) / 2);
  const luck = Math.max(0, attrMod(actor.attributes.luk));
  const skill = dex + (actor.baseClass === 'rogue' || actor.mercRole === 'scout' ? 4 : 0) + luck;
  let rng = rngOf(next);
  const die = rollDie(rng, 20);
  rng = die.rng;
  writeRng(next, rng);
  const total = die.value + skill;
  const line = `${actor.name} works the lock. d20 ${die.value} + ${skill} = ${total} vs ${dc}.`;
  chestLog(chest, line);
  pushLog(next, line);
  chest.lockKnown = true;
  if (total >= dc) {
    chest.unlocked = true;
    chestLog(chest, 'The lock gives.');
    pushLog(next, 'The lock gives.');
  } else {
    chestLog(chest, 'The lock holds.');
    pushLog(next, 'The lock holds.');
  }
  return { state: next, events: [event('unlock_chest')] };
}

export function disarmChest(state: GameState, characterId?: string): ActionResult {
  const next = cloneState(state);
  const chest = next.chest;
  if (!chest || next.screen !== 'chest') return { state: next, events: [] };
  if (!chest.trap || chest.disarmed) {
    chestLog(chest, 'There is no live trap to disarm.');
    return { state: next, events: [] };
  }
  const actor =
    (characterId ? livingParty(next.party).find((member) => member.id === characterId) : null) ??
    partyMembers(next.party).find((c) => (c.baseClass === 'rogue' || c.mercRole === 'scout') && !c.dead) ??
    livingParty(next.party)[0];
  if (!actor) return { state: next, events: [] };
  const floor = next.dungeon?.floorIndex ?? 0;
  const dc = 12 + floor;
  const dex = Math.floor((actor.attributes.dex - 10) / 2);
  const luck = Math.floor(attrMod(actor.attributes.luk) / 2);
  const skill =
    dex +
    (actor.baseClass === 'rogue' ? 4 : 0) +
    (actor.mercRole === 'scout' ? 3 : 0) +
    (actor.activeMealBuff?.trapBonus ?? 0) +
    luck;
  let rng = rngOf(next);
  const die = rollDie(rng, 20);
  rng = die.rng;
  writeRng(next, rng);
  const total = die.value + skill;
  const line = `${actor.name} works the trap. d20 ${die.value} + ${skill} = ${total} vs ${dc}.`;
  chestLog(chest, line);
  pushLog(next, line);
  if (die.value === 1 || total < dc) {
    chest.trapKnown = true;
    const wide = die.value === 1 || dc - total >= 5;
    const fail = wide ? 'The disarm fails badly. The trap springs.' : 'The disarm fails. The trap is still live.';
    chestLog(chest, fail);
    pushLog(next, fail);
    if (wide) springChestTrap(next, chest, actor.id);
    next.pendingChestOpen = null;
  } else {
    const disarmedName = trapName(chest.trap);
    chest.disarmed = true;
    chest.trap = null;
    chest.trapKnown = true;
    next.pendingChestOpen = null;
    const ok = `The ${disarmedName} is disarmed.`;
    chestLog(chest, ok);
    pushLog(next, ok);
  }
  settleFallen(next);
  if (partyWiped(next.party)) {
    next.screen = 'defeat';
    next.chest = null;
  }
  return { state: next, events: [event('disarm_chest')] };
}

function chestOpener(state: GameState, characterId?: string): Character | undefined {
  const living = livingParty(state.party);
  return (
    living.find((member) => member.id === characterId) ??
    living.find((member) => member.id === state.selectedCharacterId) ??
    partyLeader(state.party) ??
    living[0]
  );
}

function openEncounterChest(state: GameState, characterId?: string, confirmed = false): ActionResult {
  const chest = state.chest;
  if (!chest) return { state, events: [] };
  if (chest.locked && !chest.unlocked) {
    chestLog(chest, 'The lid is locked. Work the lock before opening it.');
    pushLog(state, 'The lid is locked. Work the lock before opening it.');
    return { state, events: [event('chest_locked')] };
  }
  const opener = chestOpener(state, characterId);
  if (chest.trap && !chest.disarmed && chest.trapKnown && !confirmed) {
    const prompt = `The ${trapName(chest.trap)} is still armed. Open anyway?`;
    state.pendingChestOpen = { characterId: opener?.id ?? characterId ?? '', prompt };
    chestLog(chest, prompt);
    return { state, events: [event('chest_trap_confirm')] };
  }
  if (chest.trap && !chest.disarmed) {
    springChestTrap(state, chest, opener?.id);
    chest.disarmed = true;
    settleFallen(state);
    if (partyWiped(state.party)) {
      state.screen = 'defeat';
      state.chest = null;
      state.loot = null;
      state.pendingChestOpen = null;
      return { state, events: [event('party_wipe')] };
    }
  }
  state.pendingChestOpen = null;
  if (chest.kind !== 'coffer' && state.dungeon) {
    state.dungeon.lootedChests = [...state.dungeon.lootedChests, chest.id];
  }
  beginLootSession(state, {
    title: chest.kind === 'coffer' ? 'The coffer yields its goods' : `${chest.title} is opened`,
    gold: chestHeldGold(chest),
    items: chestHeldItems(chest),
    revealedCount: 0,
    phase: 'gold',
    assignments: {},
    afterBoss: chest.afterBoss,
  });
  state.chest = null;
  return { state, events: [event('chest_open', chest.id)] };
}

export function leaveChest(state: GameState): ActionResult {
  const next = cloneState(state);
  if (!next.chest) return { state: next, events: [] };
  pushLog(next, 'The lid stays shut.');
  const afterBoss = next.chest.afterBoss;
  next.chest = null;
  next.loot = null;
  next.pendingChestOpen = null;
  next.screen = afterBoss ? 'victory' : next.dungeon ? 'dungeon' : 'town';
  return { state: next, events: [event('chest_leave')] };
}

export function revealNextLoot(state: GameState): ActionResult {
  const next = cloneState(state);
  const loot = next.loot;
  if (!loot || next.screen !== 'loot') return { state: next, events: [] };
  if (loot.phase === 'gold') {
    loot.phase = loot.items.length ? 'items' : 'assign';
    return { state: next, events: [event('loot_gold')] };
  }
  if (loot.phase === 'items') {
    loot.revealedCount = Math.min(loot.items.length, loot.revealedCount + 1);
    if (loot.revealedCount >= loot.items.length) loot.phase = 'assign';
  }
  return { state: next, events: [event('loot_reveal')] };
}

export function assignLoot(state: GameState, instanceId: string, characterId: string): ActionResult {
  const next = cloneState(state);
  const loot = next.loot;
  if (!loot || loot.phase !== 'assign') return { state: next, events: [] };
  if (!loot.items.some((i) => i.instanceId === instanceId)) return { state: next, events: [] };
  if (!findMember(next.party, characterId) || isFallen(findMember(next.party, characterId))) {
    pushLog(next, 'That companion cannot take the item.');
    return { state: next, events: [] };
  }
  loot.assignments = { ...loot.assignments, [instanceId]: characterId };
  return { state: next, events: [event('loot_assign')] };
}

export function equipLoot(state: GameState, instanceId: string): ActionResult {
  const next = cloneState(state);
  const loot = next.loot;
  if (!loot) return { state: next, events: [] };
  const characterId = loot.assignments[instanceId];
  const item = loot.items.find((i) => i.instanceId === instanceId);
  const character = findMember(next.party, characterId);
  if (!item || !character) {
    noteEquipBlock(next, characterId ?? '', instanceId, { reason: 'Assign the item before equipping it.', torch: false }, true);
    return { state: next, events: [] };
  }
  const tmpl = resolveItem(item);
  const block = equipBlockReason(next, character, item);
  if (block) {
    noteEquipBlock(next, character.id, instanceId, block, true);
    return { state: next, events: [] };
  }
  if (!character.inventory.some((i) => i.instanceId === instanceId)) {
    character.inventory.push(item);
  }
  const swapNote = equipDisplacementNote(character, item);
  if (needsBothHands(item) || tmpl.twoHanded) delete character.equipment.offHand;
  if (tmpl.category === 'weapon') character.equipment.mainHand = instanceId;
  if (tmpl.category === 'armor') character.equipment.armor = instanceId;
  if (tmpl.category === 'offhand') character.equipment.offHand = instanceId;
  clearEquipNotice(next);
  noteEquipSwap(next, character.id, instanceId, swapNote);
  const grown = refreshDerived(character);
  grown.hp = Math.min(grown.maxHp, character.hp + Math.max(0, grown.maxHp - character.maxHp));
  grown.mp = Math.min(grown.maxMp, character.mp + Math.max(0, grown.maxMp - character.maxMp));
  next.party = replaceMember(next.party, grown);
  pushLog(next, `${character.name} equips ${itemLabel(item)}.`);
  return { state: next, events: [event('loot_equip')] };
}

export function finishLoot(state: GameState): ActionResult {
  const next = cloneState(state);
  const loot = next.loot;
  if (!loot || next.screen !== 'loot') return { state: next, events: [] };
  if (loot.phase !== 'assign') {
    pushLog(next, 'Wait until every find has been shown.');
    return { state: next, events: [] };
  }
  const fallback = livingParty(next.party)[0] ?? partyMembers(next.party)[0];
  for (const item of loot.items) {
    const holderId = loot.assignments[item.instanceId] ?? fallback?.id;
    const holder = findMember(next.party, holderId);
    if (!holder) continue;
    const alreadyHeld = holder.inventory.some((i) => i.instanceId === item.instanceId);
    if (!alreadyHeld) {
      holder.inventory.push(item);
      next.party = replaceMember(next.party, holder);
    }
    if (holder.mercRole && !alreadyHeld) considerMercGear(next, holder.id, item.instanceId);
  }
  next.gold += loot.gold;
  noteFoundGold(next, loot.gold);
  for (const item of loot.items) noteFoundItem(next, item);
  pushLog(next, `${loot.gold} gold is counted into the company purse.`);
  const afterBoss = loot.afterBoss;
  next.loot = null;
  next.screen = afterBoss ? 'victory' : next.dungeon ? 'dungeon' : 'town';
  maybeFieldOffers(next);
  return { state: next, events: [event('loot_finish')] };
}

export function identifyItem(
  state: GameState,
  characterId: string,
  instanceId: string,
  method: 'spell' | 'store' | 'temple',
  casterId?: string,
): ActionResult {
  const next = cloneState(state);
  const holder = findMember(next.party, characterId);
  const item = holder?.inventory.find((i) => i.instanceId === instanceId) ?? next.loot?.items.find((i) => i.instanceId === instanceId);
  if (!item) return { state: next, events: [] };
  if (item.isIdentified) {
    pushLog(next, 'That item is already known.');
    return { state: next, events: [] };
  }
  const tmpl = resolveItem(item);
  if (method === 'temple') {
    pushLog(next, 'The Stillwater Sanctum does not name unknown gear. Take it to The Brass Needle.');
    return { state: next, events: [] };
  }
  if (method === 'spell') {
    const caster = findMember(next.party, casterId ?? characterId);
    if (!caster || isFallen(caster) || !caster.knownSpellIds.includes('mag_identify') || caster.mp < 3) {
      pushLog(next, 'No one here can cast Identify.');
      return { state: next, events: [] };
    }
    caster.mp -= 3;
    next.party = replaceMember(next.party, caster);
    pushLog(next, `${caster.name} reads the item.`);
  } else {
    if (next.screen === 'town' && next.townBuilding !== 'store') {
      pushLog(next, 'Unknown gear is named at The Brass Needle.');
      return { state: next, events: [] };
    }
    const cost = IDENTIFY_COST[tmpl.rarity];
    if (next.gold < cost) {
      pushLog(next, 'Not enough gold to identify that.');
      return { state: next, events: [] };
    }
    next.gold -= cost;
    pushLog(next, `The Brass Needle names the item for ${cost} gold.`);
  }
  item.isIdentified = true;
  if (holder) {
    holder.inventory = holder.inventory.map((i) => (i.instanceId === instanceId ? { ...i, isIdentified: true } : i));
    next.party = replaceMember(next.party, holder);
  }
  if (next.loot) {
    next.loot.items = next.loot.items.map((i) => (i.instanceId === instanceId ? { ...i, isIdentified: true } : i));
  }
  const curse = tmpl.cursed ? ` It is cursed. ${tmpl.curseNote ?? ''}` : '';
  pushLog(next, `${tmpl.unidentifiedName} is ${tmpl.name}.${curse}`);
  if (next.identifyRequest?.instanceId === instanceId) {
    next.identifyRequest = { ...next.identifyRequest, open: false };
  }
  if (holder?.mercRole) considerMercGear(next, holder.id, instanceId);
  maybeFieldOffers(next);
  return { state: next, events: [event('identify', tmpl.name)] };
}

export function askIdentify(state: GameState, characterId: string, instanceId: string): ActionResult {
  const next = cloneState(state);
  const holder = findMember(next.party, characterId);
  const item = holder?.inventory.find((entry) => entry.instanceId === instanceId);
  if (!holder || !item || item.isIdentified) return { state: next, events: [] };
  const casters = partyMembers(next.party).filter(
    (member) => !isFallen(member) && member.knownSpellIds.includes('mag_identify') && member.mp >= 3,
  );
  next.identifyRequest = { ownerId: holder.id, instanceId, requesterId: holder.id, open: true };
  const names = casters.map((member) => member.name).join(', ') || 'no caster here';
  const text = `${holder.name} asks the party to identify ${itemLabel({ ...item, isIdentified: false })}. Casters who can answer: ${names}.`;
  pushLog(next, text);
  postChat(next, text, { fromId: holder.id, kind: 'offer', offer: 'identify', offerOpen: true });
  return { state: next, events: [event('ask_identify')] };
}

export function acceptIdentify(state: GameState, casterId: string): ActionResult {
  const request = state.identifyRequest;
  if (!request?.open) {
    const next = cloneState(state);
    pushLog(next, 'No identify request is open.');
    return { state: next, events: [] };
  }
  const caster = findMember(state.party, casterId);
  if (!caster || isFallen(caster)) {
    const next = cloneState(state);
    pushLog(next, 'A fallen companion cannot identify that.');
    return { state: next, events: [] };
  }
  const result = identifyItem(state, request.ownerId, request.instanceId, 'spell', casterId);
  if (result.state.identifyRequest) result.state.identifyRequest = { ...result.state.identifyRequest, open: false };
  closeOffers(result.state, 'identify');
  const answered = findMember(result.state.party, casterId);
  if (answered) postChat(result.state, `${answered.name} answers the identify request.`, { fromId: answered.id, kind: 'note' });
  return result;
}

export function declineIdentify(state: GameState): ActionResult {
  const next = cloneState(state);
  if (next.identifyRequest) next.identifyRequest = { ...next.identifyRequest, open: false };
  closeOffers(next, 'identify');
  pushLog(next, 'The identify request is set aside.');
  return { state: next, events: [] };
}

export function templeUncurse(state: GameState, characterId: string, instanceId: string): ActionResult {
  const next = cloneState(state);
  const holder = findMember(next.party, characterId);
  const item = holder?.inventory.find((i) => i.instanceId === instanceId);
  if (!holder || !item) return { state: next, events: [] };
  const tmpl = resolveItem(item);
  if (!item.isIdentified || !tmpl.cursed) {
    pushLog(next, 'No curse is named on that item.');
    return { state: next, events: [] };
  }
  if (next.gold < TEMPLE_UNCURSE_COST) {
    pushLog(next, `Breaking a curse costs ${TEMPLE_UNCURSE_COST} gold.`);
    return { state: next, events: [] };
  }
  next.gold -= TEMPLE_UNCURSE_COST;
  holder.inventory = holder.inventory.map((entry) => {
    if (entry.instanceId !== instanceId) return entry;
    if (entry.generated) {
      return {
        ...entry,
        curseBroken: true,
        generated: {
          ...entry.generated,
          cursed: false,
          curseNote: undefined,
          name: entry.generated.name.replace(/^Ill-Omened /, ''),
        },
      };
    }
    return { ...entry, curseBroken: true };
  });
  next.party = replaceMember(next.party, holder);
  pushLog(next, `The Stillwater Sanctum breaks the curse on ${tmpl.name}. ${holder.name} keeps the cleansed piece.`);
  return { state: next, events: [event('uncurse', tmpl.name)] };
}

export function gearCompare(character: Character, slotIndex: number, item: ItemInstance) {
  const tmpl = resolveItem(item);
  if (!item.isIdentified) {
    return { known: false as const, lines: ['Identify this piece to compare it.'] };
  }
  const slot = tmpl.category === 'weapon' ? 'mainHand' : tmpl.category === 'armor' ? 'armor' : tmpl.category === 'offhand' ? 'offHand' : null;
  if (!slot) return { known: true as const, lines: ['Not worn gear.'] };
  const currentId = character.equipment[slot];
  const current = currentId ? character.inventory.find((i) => i.instanceId === currentId) : undefined;
  const beforeAcc = Math.round(characterAccuracy(character));
  const beforeDef = characterDefense(character, slotIndex);
  const beforeDmg = equippedTemplate(character, 'mainHand');
  const preview: Character = {
    ...character,
    equipment: { ...character.equipment, [slot]: item.instanceId },
    inventory: character.inventory.some((i) => i.instanceId === item.instanceId)
      ? character.inventory
      : [...character.inventory, item],
  };
  const afterAcc = Math.round(characterAccuracy(preview));
  const afterDef = characterDefense(preview, slotIndex);
  const lines = [
    deltaLine('Accuracy', beforeAcc, afterAcc),
    deltaLine('Defense', beforeDef, afterDef),
  ];
  if (tmpl.category === 'weapon') {
    lines.push(
      `Damage ${beforeDmg ? `${beforeDmg.damageMin}–${beforeDmg.damageMax}` : '1–3'} → ${tmpl.damageMin}–${tmpl.damageMax}`,
    );
  }
  if (tmpl.hpBonus) lines.push(`Max HP +${tmpl.hpBonus}`);
  if (tmpl.mpBonus) lines.push(`Max MP +${tmpl.mpBonus}`);
  if (tmpl.poisonResist) lines.push('Turns aside poison');
  for (const line of tmpl.affixLines) lines.push(line);
  if (tmpl.lore) lines.push(tmpl.lore);
  if (current && !current.isIdentified) lines.unshift('Currently worn piece is still unknown.');
  if (tmpl.cursed) lines.push(tmpl.curseNote ?? 'Cursed.');
  return { known: true as const, lines, beforeAcc, afterAcc, beforeDef, afterDef };
}

function deltaLine(label: string, before: number, after: number): string {
  const delta = after - before;
  const sign = delta > 0 ? `+${delta}` : `${delta}`;
  return `${label} ${before} → ${after} (${sign})`;
}

function trapName(kind: TrapKind): string {
  if (kind === 'poisonNeedle') return 'poison needle';
  if (kind === 'poisonDart') return 'dart trap';
  if (kind === 'gas') return 'gas vent';
  return 'spike trap';
}

function springChestTrap(state: GameState, chest: ChestEncounter, openerId?: string): void {
  if (!chest.trap) return;
  chest.trapKnown = true;
  let rng = rngOf(state);
  const living = livingParty(state.party);
  if (living.length === 0) return;
  if (chest.trap === 'gas') {
    const dmgRoll = rollDie(rng, 4);
    rng = dmgRoll.rng;
    const front = living.filter((member) => FRONT_SLOTS.includes(slotOf(state.party, member.id)));
    const victims = front.length > 0 ? front : living;
    const poisonedIds = new Set<string>();
    for (const member of victims) {
      const poisoned = chance(rng, 0.45);
      rng = poisoned.rng;
      if (poisoned.hit) poisonedIds.add(member.id);
    }
    const victimIds = new Set(victims.map((member) => member.id));
    state.party = mapParty(state.party, (c) => {
      if (c.dead || !victimIds.has(c.id)) return c;
      const hp = Math.max(0, c.hp - dmgRoll.value);
      return {
        ...c,
        hp,
        dead: hp <= 0,
        statuses: poisonedIds.has(c.id)
          ? [...c.statuses.filter((s) => s.id !== 'poison'), { id: 'poison' as const, remaining: poisonDurationFor(c, 10), potency: 1 }]
          : c.statuses,
      };
    });
    const names = victims.map((member) => member.name).join(', ');
    const text = `Gas hits the front row for ${dmgRoll.value}. ${names}.`;
    chestLog(chest, text);
    pushLog(state, text);
    state.trapBanner = text;
  } else {
    const opener = living.find((member) => member.id === openerId) ?? living[0]!;
    const die = chest.trap === 'spikes' ? 6 : 4;
    const dmgRoll = rollDie(rng, die);
    rng = dmgRoll.rng;
    const dmg = chest.trap === 'spikes' ? dmgRoll.value + 2 : dmgRoll.value;
    const poison = chest.trap === 'poisonNeedle' || chest.trap === 'poisonDart';
    state.party = mapParty(state.party, (c) => {
      if (c.id !== opener.id) return c;
      const hp = Math.max(0, c.hp - dmg);
      return {
        ...c,
        hp,
        dead: hp <= 0,
        statuses: poison
          ? [...c.statuses.filter((s) => s.id !== 'poison'), { id: 'poison' as const, remaining: poisonDurationFor(c, 12), potency: 1 }]
          : c.statuses,
      };
    });
    const text =
      chest.trap === 'poisonNeedle'
        ? `The needle pricks ${opener.name}. Poisoned.`
        : chest.trap === 'poisonDart'
          ? `The dart strikes ${opener.name}. Poisoned.`
          : `Spikes catch ${opener.name} for ${dmg}.`;
    chestLog(chest, text);
    pushLog(state, text);
    state.trapBanner = text;
  }
  writeRng(state, rng);
  settleFallen(state);
}

export function revealNearbyCaches(state: GameState): string[] {
  const run = state.dungeon;
  if (!run) return [];
  const found: string[] = [];
  for (const chest of CHESTS) {
    if (!chest.hidden || chest.floor !== run.floorIndex) continue;
    if (run.lootedChests.includes(chest.id) || run.revealedCaches.includes(chest.id)) continue;
    const dist = Math.abs(chest.x - run.x) + Math.abs(chest.y - run.y);
    if (dist <= 1 || run.detectUntilStep >= run.steps) {
      run.revealedCaches.push(chest.id);
      found.push(chest.kind === 'cache' ? 'a hidden cache' : 'a chest');
    }
  }
  return found;
}

export function slotOfMemberSafe(state: GameState, characterId: string): number {
  return slotOf(state.party, characterId);
}
