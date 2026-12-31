import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { DISCIPLINES, HUMAN_CLASSES, atLevelCap, xpToReach } from '../data/progression';
import { IDENTIFY_COST, ITEMS, RARITY_LABEL, STORE_STOCK } from '../data/items';
import { itemIsGear, itemLabel, resolveItem } from '../rules/gear';
import { SPELLS, spellsForLearner } from '../data/spells';
import { CITY_NAME, DUNGEON_NAME } from '../data/dungeon';
import { GILDED_FLAGON, HEARTHWATCH_BUILDINGS, TEMPLE_CURE_COST } from '../data/town';
import { findMember, occupiedCount, partyMembers, slotOfMember } from '../rules/party';
import { createCharacter } from '../rules/character';
import { applyAction } from '../rules/reducer';
import {
  ATTR_KEYS,
  ATTRIBUTE_HELP,
  POINT_BUY_BUDGET,
  POINT_BUY_CAP,
  applyRaceModifiers,
  blankPointBuy,
  pointBuyCost,
  pointBuySpent,
  pointBuyStepBlock,
  raceBonusFor,
  rollPointBuy,
  suggestedBuild,
  suggestedHumanBonus,
  validatePointBuy,
  type AttrKey,
  type HumanBonus,
} from '../data/attributes';
import { abilitiesFor, abilityEffectText } from '../data/abilities';
import { martialAbilityBlockReason } from '../rules/combat';
import { partyLeader } from '../rules/leader';
import { TEMPLE_UNCURSE_COST } from '../data/town';
import { createTitleState } from '../rules/newGame';
import { hasSave, loadFromLocalStorage, saveToLocalStorage } from '../rules/save';
import { characterAccuracy, characterDefense, slotOf } from '../rules/derived';
import { campAmbushChance } from '../rules/resources';
import { canCampHere, fightAccuracyNotes, isFallen, oneHandedBackup, partyLit, watchedAmbushChance } from '../rules/fallen';
import { equippedTag, inventoryWithEquippedFirst, lightCastChoices, torchPassChoices, wornSlotOf } from '../rules/equip';
import { DRAUGHT_PRICE } from '../data/revival';
import { gearCompare, victorySpoilsView } from '../rules/loot';
import { mercUpgradeHint } from '../rules/mercGear';
import type { Character, CombatImpact, DisciplineId, GameAction, GameState, HumanClassId, ItemInstance, RaceId } from '../rules/types';
import { tileAt } from '../data/dungeon';
import { activeLight, lightStepCount, lightStepsLeft, lightStepsPhrase } from '../rules/explore';
import { INNKEEPER_PORTRAIT, SHEET_HANDS, paintedPortrait, portraitForCharacter, portraitOf, sheetHand } from '../data/sheet';
import { cardTone, hpBarTone, statusIcon, statusTooltip, woundTooltip } from './partyStatus';
import { ORDER_LOCKED_DURING_FIGHT, partyOrderLocked } from '../rules/partyOrder';
import { heroPortraitChoices, portraitChoicesFor } from '../data/art';
import { chestArtUrl, itemIconUrl, preloadArt, townArtUrl } from '../render/artAssets';
import { ItemArt } from './ItemArt';
import { ItemCard } from './ItemCard';
import { MONSTERS } from '../data/monsters';
import { PACK_SLOTS, carryCapacity, isEncumbered, packSlotsUsed, packWeight, torchCount } from '../rules/carry';
import { ammoLabel, bowNeedsArrows } from '../rules/ammo';
import { hallFinishFee, hpRollLine, learnedLine, readyToTrain } from '../rules/training';
import { drawAutomap, drawDungeonView, enemyHitsForState, type CombatView, type ViewFeedback } from '../render/dungeonView';
import { PLAYBACK_BEATS } from '../data/playback';
import { canStrikeFromSlot, strikeBlockReason } from '../rules/derived';
import { conMod, startingHp } from '../rules/resources';
import { SPELL_BOOK_TABS } from '../data/spells';
import { autoEnemyTarget, combatSpellBlock, spellAim, timeoutCast } from '../rules/combatSpell';
import tavernArt from '../assets/images/tavern_social_hub_1798498023821.jpg';
import fighterArt from '../assets/images/class_fighter_emblem.jpg';
import clericArt from '../assets/images/class_cleric_emblem.jpg';
import mageArt from '../assets/images/class_mage_emblem.jpg';
import rogueArt from '../assets/images/class_rogue_emblem.jpg';
import aetherArt from '../assets/images/disc_aether_emblem.jpg';
import verdantArt from '../assets/images/disc_verdant_emblem.jpg';
import umbralArt from '../assets/images/disc_umbral_emblem.jpg';

function dispatch(state: GameState, action: GameAction): GameState {
  return applyAction(state, action).state;
}

function EquipNotice({
  state,
  act,
  instanceId,
}: {
  state: GameState;
  act: (action: GameAction) => void;
  instanceId: string;
}) {
  const notice = state.equipNotice;
  const noticeRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!notice || notice.instanceId !== instanceId) return;
    noticeRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [notice, instanceId]);
  if (!notice || notice.instanceId !== instanceId) return null;
  const passes = notice.torch ? torchPassChoices(state, notice.characterId) : [];
  const casters = notice.torch ? lightCastChoices(state) : [];
  return (
    <div className="equip-notice" role="status" ref={noticeRef}>
      <p>{notice.reason}</p>
      {notice.torch && (passes.length > 0 || casters.length > 0) && (
        <div className="row">
          {passes.map((member) => (
            <button
              key={member.id}
              type="button"
              onClick={() =>
                act({
                  type: 'EQUIP_PASS_TORCH',
                  characterId: notice.characterId,
                  instanceId: notice.instanceId,
                  bearerId: member.id,
                  fromLoot: notice.fromLoot,
                })
              }
            >
              Pass torch to {member.name} and equip
            </button>
          ))}
          {casters.map((caster) => (
            <button
              key={caster.id}
              type="button"
              onClick={() =>
                act({
                  type: 'EQUIP_CAST_LIGHT',
                  characterId: notice.characterId,
                  instanceId: notice.instanceId,
                  casterId: caster.id,
                  fromLoot: notice.fromLoot,
                })
              }
            >
              {caster.id === notice.characterId || casters.length === 1 ? 'Cast Light instead' : `Cast Light instead (${caster.name})`}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function EquipSwapNote({ state, instanceId }: { state: GameState; instanceId: string }) {
  const note = state.equipSwapNote;
  if (!note || note.instanceId !== instanceId) return null;
  return (
    <p className="equip-swap-note" role="status">
      {note.text}
    </p>
  );
}

function livingCaster(state: GameState): Character | undefined {
  const selected = findMember(state.party, state.selectedCharacterId);
  if (selected && !isFallen(selected) && selected.knownSpellIds.length > 0) return selected;
  return partyMembers(state.party).find((c) => !isFallen(c) && c.knownSpellIds.length > 0);
}

function livingAllies(state: GameState): Character[] {
  return partyMembers(state.party).filter((c) => !c.dead && c.hp > 0);
}

function mostWoundedAllyId(state: GameState): string | undefined {
  return [...livingAllies(state)].sort((a, b) => a.hp / Math.max(1, a.maxHp) - b.hp / Math.max(1, b.maxHp))[0]?.id;
}

function spellNeedsAlly(spellId: string): boolean {
  return SPELLS[spellId]?.targetType === 'singleAlly';
}

function spellNeedsSwap(spellId: string): boolean {
  return !!SPELLS[spellId]?.effectKinds.includes('swap');
}

type SwapPick = {
  source: 'combat' | 'explore';
  casterId: string;
  spellId: string;
  slotA: number | null;
};

function spellIsHeal(spellId: string): boolean {
  return !!SPELLS[spellId]?.effectKinds.includes('heal') && !spellIsRevive(spellId);
}

function spellIsRevive(spellId: string): boolean {
  return !!SPELLS[spellId]?.effectKinds.includes('revive');
}

type AllyPick =
  | { source: 'combat-cast'; spellId: string; prompt: string; heal: boolean; revive?: boolean }
  | { source: 'combat-item'; instanceId: string; prompt: string; heal: boolean }
  | { source: 'explore-cast'; casterId: string; spellId: string; prompt: string; heal: boolean; revive?: boolean }
  | { source: 'explore-item'; characterId: string; instanceId: string; prompt: string; heal: boolean; revive?: boolean };

function resolveAllyPick(pick: AllyPick, targetId: string, act: (a: GameAction) => void) {
  if (pick.source === 'combat-cast') {
    act({ type: 'COMBAT_CAST', spellId: pick.spellId, targetId, slotA: 0, slotB: 5 });
    return;
  }
  if (pick.source === 'combat-item') {
    act({ type: 'COMBAT_ITEM', instanceId: pick.instanceId, targetId });
    return;
  }
  if (pick.source === 'explore-cast') {
    act({ type: 'CAST_EXPLORE', casterId: pick.casterId, spellId: pick.spellId, targetId, slotA: 0, slotB: 3 });
    return;
  }
  act({ type: 'USE_ITEM', characterId: pick.characterId, instanceId: pick.instanceId, targetId });
}

const CLASS_ART: Record<string, string> = {
  fighter: fighterArt,
  cleric: clericArt,
  mage: mageArt,
  rogue: rogueArt,
  aether: aetherArt,
  verdant: verdantArt,
  umbral: umbralArt,
};

function ChoiceCard({
  selected,
  art,
  name,
  blurb,
  role,
  stats,
  starters,
  later,
  onClick,
}: {
  selected: boolean;
  art: string;
  name: string;
  blurb: string;
  role: string;
  stats: string;
  starters: string;
  later: string;
  onClick: () => void;
}) {
  return (
    <button type="button" className={selected ? 'choice-card discipline-card primary' : 'choice-card discipline-card'} onClick={onClick}>
      <img src={art} alt="" />
      <strong>{name}</strong>
      <span>{blurb}</span>
      <span className="muted">{role}</span>
      <span className="choice-stats">{stats}</span>
      <span className="muted">{starters}</span>
      <span className="choice-later">{later}</span>
    </button>
  );
}

function roleTitle(c: Character): string {
  if (c.mercRole) return c.mercRole[0].toUpperCase() + c.mercRole.slice(1);
  if (c.race === 'elf') {
    const disc = DISCIPLINES.find((d) => d.id === c.disciplines[0]);
    return disc?.name ?? 'Elf';
  }
  return HUMAN_CLASSES.find((h) => h.id === c.baseClass)?.name ?? 'Hero';
}

function equippedItem(c: Character, instanceId: string | null | undefined): ItemInstance | undefined {
  if (!instanceId) return undefined;
  return c.inventory.find((item) => item.instanceId === instanceId);
}

function weaknessLine(templateId: string): string {
  const def = MONSTERS[templateId];
  if (!def) return 'No weakness identified yet';
  if (def.undead) return 'Undead · weak to holy harm';
  return def.specialNote || 'No weakness identified yet';
}

function gearStrongAgainst(item: ItemInstance | undefined, templateId: string | undefined): boolean {
  if (!item || !templateId) return false;
  const def = MONSTERS[templateId];
  if (!def) return false;
  const resolved = resolveItem(item);
  const hay = `${resolved.name} ${resolved.affixLines?.join(' ') ?? ''}`.toLowerCase();
  const note = `${def.specialNote} ${def.undead ? 'holy' : ''}`.toLowerCase();
  if (def.undead && (hay.includes('holy') || hay.includes('silver'))) return true;
  const weak = note.match(/weak to ([^.]+)/);
  if (!weak) return false;
  return weak[1]
    .split(/[^a-z]+/)
    .filter((word) => word.length > 3)
    .some((word) => hay.includes(word));
}

function classLabel(c: Character): string {
  if (c.mercRole) {
    const role = c.mercRole[0].toUpperCase() + c.mercRole.slice(1);
    return `${role} · ${c.stance ?? 'balanced'}`;
  }
  if (c.race === 'elf') {
    const disc = DISCIPLINES.find((d) => d.id === c.disciplines[0]);
    return `Elf · ${disc?.name ?? 'Aether'}`;
  }
  const cls = HUMAN_CLASSES.find((h) => h.id === c.baseClass);
  return `Human · ${cls?.name ?? 'Hero'}`;
}

export function App() {
  const [state, setState] = useState<GameState>(() => createTitleState(Date.now() % 100000, Date.now()));
  const [saveExists, setSaveExists] = useState(() => hasSave());
  const [feedback, setFeedback] = useState<ViewFeedback>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [itemCardId, setItemCardId] = useState<string | null>(null);
  const [bookOpen, setBookOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [allyPick, setAllyPick] = useState<AllyPick | null>(null);
  const [campSetup, setCampSetup] = useState(false);
  const [exploreMode, setExploreMode] = useState<'leader' | 'party'>('leader');
  const [watchId, setWatchId] = useState<string | null>(null);
  const [enemySpellId, setEnemySpellId] = useState<string | null>(null);
  const [spellTargetId, setSpellTargetId] = useState<string | null>(null);
  const [spellNote, setSpellNote] = useState<string | null>(null);
  const [swapPick, setSwapPick] = useState<SwapPick | null>(null);
  const [selectedEnemyId, setSelectedEnemyId] = useState<string | null>(null);
  const [remainMs, setRemainMs] = useState(0);
  const feedbackRef = useRef<ViewFeedback>(null);
  const prevRef = useRef(state);
  const viewRef = useRef<HTMLCanvasElement>(null);
  const mapRef = useRef<HTMLCanvasElement>(null);
  const selectedEnemyRef = useRef<string | null>(null);
  const spellAimRef = useRef(false);
  spellAimRef.current = !!enemySpellId && spellAim(enemySpellId) === 'enemy';
  const combatTurnRef = useRef<number | undefined>(undefined);
  const combatMessageRef = useRef<string | null>(null);
  const combatViewRef = useRef<CombatView | null>(null);
  const playbackHoldingRef = useRef(false);
  feedbackRef.current = feedback;
  selectedEnemyRef.current = selectedEnemyId;
  const timerPaused = sheetOpen || optionsOpen;

  const beginCombatSpell = (spellId: string) => {
    const actor = findMember(state.party, state.combat?.waitingActorId ?? null);
    if (!actor || state.screen !== 'combat') return;
    const blocked = combatSpellBlock(state, actor, spellId);
    const spellName = SPELLS[spellId]?.name ?? 'That spell';
    if (blocked) {
      setSpellNote(`${spellName}: ${blocked}.`);
      return;
    }
    setSpellNote(null);
    setSpellTargetId(null);
    setBookOpen(false);
    const aim = spellAim(spellId);
    if (aim === 'swap') {
      setEnemySpellId(spellId);
      setSwapPick({ source: 'combat', casterId: actor.id, spellId, slotA: null });
      return;
    }
    if (aim === 'ally') {
      setEnemySpellId(spellId);
      setAllyPick({
        source: 'combat-cast',
        spellId,
        prompt: `${spellName}: choose a target`,
        heal: spellIsHeal(spellId),
        revive: spellIsRevive(spellId),
      });
      return;
    }
    if (aim === 'enemy') {
      const only = autoEnemyTarget(state, spellId);
      if (only) {
        setEnemySpellId(null);
        act({ type: 'COMBAT_CAST', spellId, targetId: only });
        return;
      }
      setEnemySpellId(spellId);
      return;
    }
    setEnemySpellId(null);
    act({ type: 'COMBAT_CAST', spellId, targetId: actor.id });
  };

  const act = (action: GameAction) => {
    setState((prev) => {
      const next = dispatch(prev, action);
      if (
        action.type === 'INN_SAVE' ||
        action.type === 'INN_REST' ||
        action.type === 'RETURN_TO_TOWN' ||
        (action.type === 'CONFIRM_TRANSITION' && next.screen === 'town')
      ) {
        saveToLocalStorage(next);
        setSaveExists(true);
      }
      return next;
    });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (e.key === 'Escape') {
        setSheetOpen(false);
        setBookOpen(false);
        setOptionsOpen(false);
        setAllyPick(null);
        setEnemySpellId(null);
        setSpellTargetId(null);
        setSpellNote(null);
        setSwapPick(null);
        if (state.pendingTransition) act({ type: 'CANCEL_TRANSITION' });
        return;
      }
      if (swapPick && e.key >= '1' && e.key <= '6') {
        const slot = Number(e.key) - 1;
        if (swapPick.slotA == null) setSwapPick({ ...swapPick, slotA: slot });
        else if (swapPick.slotA !== slot) {
          if (swapPick.source === 'combat') {
            act({ type: 'COMBAT_CAST', spellId: swapPick.spellId, targetId: swapPick.casterId, slotA: swapPick.slotA, slotB: slot });
          } else {
            act({ type: 'CAST_EXPLORE', casterId: swapPick.casterId, spellId: swapPick.spellId, targetId: swapPick.casterId, slotA: swapPick.slotA, slotB: slot });
          }
          setSwapPick(null);
        }
        return;
      }
      if (allyPick && e.key >= '1' && e.key <= '6') {
        const slot = state.party[Number(e.key) - 1];
        const revivePick = allyPick.source === 'explore-cast' ? !!allyPick.revive || spellIsRevive(allyPick.spellId) : allyPick.source === 'explore-item' && !!allyPick.revive;
        if (slot && (revivePick ? slot.dead || slot.hp <= 0 : !slot.dead && slot.hp > 0)) {
          resolveAllyPick(allyPick, slot.id, act);
          setAllyPick(null);
        }
        return;
      }
      if (e.key === 'p' || e.key === 'P') {
        if (state.screen === 'town' || state.screen === 'dungeon' || state.screen === 'combat') {
          setSheetOpen(true);
        }
        return;
      }
      if (e.key === 'b' || e.key === 'B') {
        if (state.screen === 'town' || state.screen === 'dungeon' || state.screen === 'combat') {
          setBookOpen(true);
        }
        return;
      }
      if (state.pendingTransition) {
        if (e.key === 'y' || e.key === 'Y' || e.key === 'Enter') act({ type: 'CONFIRM_TRANSITION', now: Date.now() });
        if (e.key === 'n' || e.key === 'N') act({ type: 'CANCEL_TRANSITION' });
        return;
      }
      if (state.screen === 'dungeon' && !sheetOpen && !bookOpen) {
        const now = Date.now();
        if (e.key === 'w' || e.key === 'ArrowUp') act({ type: 'MOVE', dir: 'forward', now });
        if (e.key === 's' || e.key === 'ArrowDown') act({ type: 'MOVE', dir: 'back', now });
        if (e.key === 'a' || e.key === 'ArrowLeft') act({ type: 'TURN', dir: 'left' });
        if (e.key === 'd' || e.key === 'ArrowRight') act({ type: 'TURN', dir: 'right' });
        if (e.key === 'q') act({ type: 'MOVE', dir: 'strafeLeft', now });
        if (e.key === 'e') act({ type: 'MOVE', dir: 'strafeRight', now });
        if (e.key === 'c') setCampSetup(true);
        if (e.key === 'f') act({ type: 'SEARCH' });
        if (!allyPick && (e.key === '1' || e.key === '2' || e.key === '3')) {
          const caster = livingCaster(state);
          const spellId = caster?.exploreQuickSlots[Number(e.key) - 1];
          if (!caster || !spellId) return;
          if (spellId === 'mag_identify') {
            const owner = partyMembers(state.party).find((c) => c.inventory.some((i) => !i.isIdentified));
            const item = owner?.inventory.find((i) => !i.isIdentified);
            if (owner && item) {
              act({ type: 'IDENTIFY_ITEM', characterId: owner.id, instanceId: item.instanceId, method: 'spell', casterId: caster.id });
            }
            return;
          }
          if (spellNeedsSwap(spellId)) {
            setSwapPick({ source: 'explore', casterId: caster.id, spellId, slotA: null });
            return;
          }
          if (spellNeedsAlly(spellId)) {
            setAllyPick({
              source: 'explore-cast',
              casterId: caster.id,
              spellId,
              prompt: spellIsRevive(spellId) ? `Choose a fallen companion for ${SPELLS[spellId].name}` : `Choose who receives ${SPELLS[spellId].name}`,
              heal: spellIsHeal(spellId),
              revive: spellIsRevive(spellId),
            });
            return;
          }
          act({
            type: 'CAST_EXPLORE',
            casterId: caster.id,
            spellId,
            targetId: caster.id,
          });
        }
      }
      if (state.screen === 'combat' && state.combat && !state.combat.result && !allyPick && !sheetOpen && !bookOpen && !optionsOpen && !playbackHoldingRef.current) {
        if (e.key === '1' || e.key === '2' || e.key === '3') {
          const actorId = state.combat.waitingActorId;
          const actor = findMember(state.party, actorId);
          const spellId = actor?.combatQuickSlots[Number(e.key) - 1];
          if (!actor || !spellId) return;
          beginCombatSpell(spellId);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state, sheetOpen, bookOpen, optionsOpen, allyPick, swapPick]);

  useEffect(() => {
    const seq = state.combat?.turnSeq;
    if (state.screen !== 'combat') {
      combatTurnRef.current = undefined;
      return;
    }
    if (combatTurnRef.current != null && seq !== combatTurnRef.current) {
      setBookOpen(false);
      setEnemySpellId(null);
      setSpellTargetId(null);
      setAllyPick(null);
      setSwapPick(null);
    }
    if (state.combat?.result) setBookOpen(false);
    combatTurnRef.current = seq;
  }, [state.screen, state.combat?.turnSeq, state.combat?.result]);

  useEffect(() => {
    if (state.screen !== 'camp') return;
    const id = window.setInterval(() => act({ type: 'CAMP_TICK' }), 550);
    return () => window.clearInterval(id);
  }, [state.screen]);

  useEffect(() => {
    const prev = prevRef.current;
    prevRef.current = state;
    if (!prev.dungeon || !state.dungeon || prev.screen === 'title') return;
    const startedAt = performance.now();
    if (prev.dungeon.facing !== state.dungeon.facing) setFeedback({ kind: 'turn', startedAt });
    else if (prev.dungeon.x !== state.dungeon.x || prev.dungeon.y !== state.dungeon.y) {
      setFeedback({ kind: 'move', startedAt });
    } else if (
      state.log.length > prev.log.length &&
      state.log[state.log.length - 1]?.text === 'Stone blocks the way.'
    ) {
      setFeedback({ kind: 'bump', startedAt });
    }
  }, [state]);

  useEffect(() => {
    let raf = 0;
    const loop = (t: number) => {
      if (viewRef.current && state.dungeon && (state.screen === 'dungeon' || state.screen === 'combat' || state.screen === 'camp')) {
        const systemReduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
        drawDungeonView(viewRef.current, state, t, feedbackRef.current, selectedEnemyRef.current, combatMessageRef.current, combatViewRef.current, spellAimRef.current, !!state.reduceMotion || systemReduce);
      }
      if (mapRef.current && state.dungeon) drawAutomap(mapRef.current, state.dungeon);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [state]);

  const playLock =
    state.screen === 'dungeon' ||
    state.screen === 'combat' ||
    state.screen === 'camp' ||
    state.screen === 'chest' ||
    state.screen === 'loot';

  useEffect(() => {
    document.body.classList.toggle('play-lock-body', playLock);
    return () => document.body.classList.remove('play-lock-body');
  }, [playLock]);

  useEffect(() => {
    preloadArt('common');
    if (state.screen === 'town' || state.screen === 'create' || state.screen === 'select' || state.screen === 'title') {
      preloadArt('town');
    }
    if (state.screen === 'dungeon' || state.screen === 'combat' || state.screen === 'camp' || state.screen === 'chest' || state.screen === 'loot') {
      preloadArt('dungeon');
    }
  }, [state.screen]);

  return (
    <div className={`app-shell${playLock ? ' play-lock' : ''}${state.reduceMotion ? ' reduce-motion' : ''}`}>
      {state.screen !== 'title' && (
        <header className={`topbar${playLock ? ' play-top' : ''}`}>
          <div className="brand">Bastion of Six</div>
          {playLock && state.dungeon ? (
            <>
              <div className="top-sep" />
              <div className="location">
                <b>{DUNGEON_NAME}</b>
                <span>
                  Floor {state.dungeon.floorIndex + 1} · {state.screen === 'combat' ? 'Battle' : state.screen === 'camp' ? 'Camp' : 'Exploring'}
                </span>
              </div>
              <div className="mode-badge">
                {state.screen === 'combat'
                  ? 'Battle'
                  : exploreMode === 'party'
                    ? `Following ${partyLeader(state.party)?.name ?? 'the leader'}`
                    : 'You lead'}
              </div>
              <div className="top-right">
                {state.screen === 'dungeon' && (
                  <span className="mode-toggle">
                    <button className={exploreMode === 'leader' ? 'primary' : ''} onClick={() => setExploreMode('leader')}>Leader</button>
                    <button className={`mode-party${exploreMode === 'party' ? ' primary' : ''}`} onClick={() => setExploreMode('party')}>Follow</button>
                  </span>
                )}
                <div className="torch-status">
                  <b>
                    {state.dungeon.lightKind === 'torch'
                      ? `${partyMembers(state.party).find((member) => member.id === state.dungeon?.torchBearerId)?.name ?? 'Bearer'}’s torch`
                      : partyLit(state)
                        ? activeLight(state.dungeon).label
                        : 'Dark'}
                  </b>
                  <span>
                    {partyLit(state)
                      ? lightStepsPhrase(lightStepsLeft(state.dungeon))
                      : 'No light'}
                  </span>
                </div>
                <span className="gold">{state.gold} gp</span>
                <button onClick={() => setSheetOpen(true)}>Party</button>
                <button onClick={() => setBookOpen(true)}>Spell Book</button>
                <button onClick={() => setOptionsOpen(true)}>Options</button>
              </div>
            </>
          ) : (
            <div className="row">
              <span className="gold">{state.gold} gp</span>
              <span className="muted">{CITY_NAME}</span>
              {state.lastSaveAt && <span className="muted">Saved</span>}
              {(state.screen === 'town' || state.screen === 'dungeon' || state.screen === 'combat' || state.screen === 'camp') && (
                <>
                  <button onClick={() => setSheetOpen(true)}>Party (P)</button>
                  <button onClick={() => setBookOpen(true)}>Spell Book (B)</button>
                  <button onClick={() => setOptionsOpen(true)}>Options</button>
                </>
              )}
            </div>
          )}
        </header>
      )}
      {state.screen === 'title' && (
        <Title
          saveExists={saveExists}
          onNew={() => {
            setState((prev) => dispatch(prev, { type: 'NEW_GAME', seed: Date.now() % 1000000, now: Date.now() }));
          }}
          onContinue={() => {
            const loaded = loadFromLocalStorage();
            if (loaded) setState(loaded);
          }}
        />
      )}
      {state.screen === 'create' && <CreateParty state={state} act={act} />}
      {state.screen === 'select' && <CharacterSelect state={state} act={act} />}
      {state.screen === 'town' && <Town state={state} act={act} onOpenSheet={() => setSheetOpen(true)} onOpenItem={setItemCardId} />}
      {(state.screen === 'dungeon' || state.screen === 'combat' || state.screen === 'camp') && (
        <DungeonHud
          state={state}
          act={act}
          viewRef={viewRef}
          mapRef={mapRef}
          onOpenSheet={() => setSheetOpen(true)}
          timerPaused={timerPaused}
          onRemainMs={setRemainMs}
          allyPick={allyPick}
          setAllyPick={setAllyPick}
          enemySpellId={enemySpellId}
          setEnemySpellId={setEnemySpellId}
          spellTargetId={spellTargetId}
          setSpellTargetId={setSpellTargetId}
          spellNote={spellNote}
          setSpellNote={setSpellNote}
          beginCombatSpell={beginCombatSpell}
          selectedEnemyId={selectedEnemyId}
          setSelectedEnemyId={setSelectedEnemyId}
          combatMessageRef={combatMessageRef}
          combatViewRef={combatViewRef}
          playbackHoldingRef={playbackHoldingRef}
          campSetup={campSetup}
          setCampSetup={setCampSetup}
          watchId={watchId}
          setWatchId={setWatchId}
          swapPick={swapPick}
          setSwapPick={setSwapPick}
          exploreMode={exploreMode}
        />
      )}
      {sheetOpen && (
        <CharacterSheet
          state={state}
          act={act}
          onOpenItem={setItemCardId}
          onClose={() => setSheetOpen(false)}
          onOpenBook={() => {
            setSheetOpen(false);
            setBookOpen(true);
          }}
        />
      )}
      {bookOpen && (
        <SpellBook
          state={state}
          act={act}
          remainMs={remainMs}
          timerSeconds={state.turnTimerSeconds}
          onClose={() => setBookOpen(false)}
          onCast={(casterId, spellId) => {
            setBookOpen(false);
            const caster = findMember(state.party, casterId);
            if (!caster) return;
            act({ type: 'SELECT_CHARACTER', characterId: casterId });
            if (state.screen === 'combat') {
              beginCombatSpell(spellId);
              return;
            }
            if (spellId === 'mag_identify') {
              const owner = partyMembers(state.party).find((member) => member.inventory.some((item) => !item.isIdentified));
              const item = owner?.inventory.find((entry) => !entry.isIdentified);
              if (owner && item) {
                act({
                  type: 'IDENTIFY_ITEM',
                  characterId: owner.id,
                  instanceId: item.instanceId,
                  method: 'spell',
                  casterId,
                });
              }
              return;
            }
            if (spellNeedsAlly(spellId)) {
              setAllyPick({
                source: 'explore-cast',
                casterId,
                spellId,
                prompt: spellIsRevive(spellId) ? `Choose a fallen companion for ${SPELLS[spellId].name}` : `Choose who receives ${SPELLS[spellId].name}`,
                heal: spellIsHeal(spellId),
                revive: spellIsRevive(spellId),
              });
              return;
            }
            if (spellNeedsSwap(spellId)) {
              setSwapPick({ source: 'explore', casterId, spellId, slotA: null });
              return;
            }
            act({
              type: 'CAST_EXPLORE',
              casterId,
              spellId,
              targetId: caster.id,
            });
          }}
        />
      )}
      {optionsOpen && <OptionsPanel state={state} act={act} onClose={() => setOptionsOpen(false)} />}
      {state.screen === 'chest' && state.chest && <ChestScreen state={state} act={act} />}
      {state.screen === 'loot' && state.loot && <LootScreen state={state} act={act} onOpenItem={setItemCardId} />}
      {itemCardId && (
        <ItemCard
          state={state}
          act={act}
          instanceId={itemCardId}
          comparerId={state.selectedCharacterId}
          onClose={() => setItemCardId(null)}
        />
      )}
      {(state.screen === 'defeat' || state.screen === 'victory') && (
        <EndScreen state={state} act={act} />
      )}
    </div>
  );
}

function Title({
  saveExists,
  onNew,
  onContinue,
}: {
  saveExists: boolean;
  onNew: () => void;
  onContinue: () => void;
}) {
  return (
    <div className="title-screen">
      <div className="title-card">
        <p className="muted">A first-person delve beneath Hearthwatch</p>
        <h1>Bastion of Six</h1>
        <p>Raise a hero. Hire companions at the Flagon. Map the Sunken Ossuary.</p>
        <div className="stack" style={{ marginTop: '1.2rem' }}>
          <button className="primary" onClick={onNew}>
            New Hero
          </button>
          <button onClick={onContinue} disabled={!saveExists}>
            Continue Saved Heroes
          </button>
        </div>
      </div>
    </div>
  );
}

function CreateParty({
  state,
  act,
}: {
  state: GameState;
  act: (a: GameAction) => void;
}) {
  const [name, setName] = useState('Aldric');
  const [race, setRace] = useState<RaceId>('human');
  const [klass, setKlass] = useState<HumanClassId>('fighter');
  const [discipline, setDiscipline] = useState<DisciplineId>('aether');
  const [showAllPortraits, setShowAllPortraits] = useState(false);
  const [portraitId, setPortraitId] = useState(() => heroPortraitChoices('human', 'fighter')[0]);
  const [attrs, setAttrs] = useState(() => blankPointBuy());
  const [humanKind, setHumanKind] = useState<'one' | 'two'>('two');
  const [humanOne, setHumanOne] = useState<AttrKey>('str');
  const [humanTwo, setHumanTwo] = useState<[AttrKey, AttrKey]>(['str', 'con']);
  const [rollCursor, setRollCursor] = useState(1);
  const elfChoices = DISCIPLINES.filter((d) => d.race === 'elf' && d.playable);
  const humanBonus: HumanBonus = humanKind === 'one' ? { kind: 'one', key: humanOne } : { kind: 'two', keys: humanTwo };
  const finalAttrs = applyRaceModifiers(attrs, race, race === 'human' ? humanBonus : null);
  const spent = pointBuySpent(attrs);
  const buyProblem = validatePointBuy(attrs);
  const portraitChoices = heroPortraitChoices(race, klass, discipline, showAllPortraits);
  const chosenPortrait = portraitChoices.includes(portraitId as (typeof portraitChoices)[number]) ? portraitId : portraitChoices[0];
  const pointsLeft = POINT_BUY_BUDGET - spent;

  const bump = (key: AttrKey, delta: number) => {
    setAttrs((current) => {
      const nextScore = current[key] + delta;
      if (nextScore < 8 || nextScore > POINT_BUY_CAP) return current;
      const next = { ...current, [key]: nextScore };
      if (pointBuySpent(next) > POINT_BUY_BUDGET) return current;
      return next;
    });
  };

  const add = () => {
    const id = `chr_${occupiedCount(state.party) + 1}_${Date.now().toString(16)}`;
    const character = createCharacter({
      id,
      name: name.trim() || 'Nameless',
      race,
      baseClass: race === 'human' ? klass : undefined,
      discipline: race === 'elf' ? discipline : undefined,
      attributes: finalAttrs,
      instanceIds: [0, 1, 2].map((i) => `${id}_g${i}`),
    });
    character.humanBonus = race === 'human' ? { kind: humanBonus.kind, keys: humanBonus.kind === 'one' ? [humanBonus.key] : [...humanBonus.keys] } : null;
    character.portraitId = chosenPortrait;
    act({ type: 'ADD_CHARACTER', character });
    setAttrs(blankPointBuy());
  };

  return (
    <div className="create-layout">
      <section className="panel">
        <h2>Raise a Hero</h2>
        <p className="muted">You play one hero at a time. Companions are hired later at The Gilded Flagon.</p>
        <div className="row">
          <label>
            Name
            <input value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label>
            Race
            <select
              value={race}
              onChange={(e) => {
                const next = e.target.value as RaceId;
                setRace(next);
                setPortraitId(heroPortraitChoices(next, klass, discipline)[0]);
              }}
            >
              <option value="human">Human</option>
              <option value="elf">Elf</option>
            </select>
          </label>
        </div>
        {race === 'human' && (
          <>
            <p className="muted">Humans choose one class at creation. Later, each class can walk one of two paths.</p>
            <div className="choice-grid human-grid">
              {HUMAN_CLASSES.filter((c) => c.playable).map((choice) => (
                <ChoiceCard
                  key={choice.id}
                  selected={klass === choice.id}
                  art={CLASS_ART[choice.id]}
                  name={choice.name}
                  blurb={choice.blurb}
                  role={choice.role}
                  stats={`HP ${startingHp(choice.baseHp, attrs.con)} (${choice.baseHp} base, ${conMod(attrs.con) >= 0 ? '+' : ''}${conMod(attrs.con)} from CON) · d${choice.hpDie} each level · Attacks with ${choice.attackStat.toUpperCase()}${
                    choice.id === 'cleric' ? ' · Casts with FAITH' : choice.id === 'mage' ? ' · Casts with INT' : ''
                  }`}
                  starters={
                    choice.startingSpells.length
                      ? `${choice.starterNote} Starts with ${choice.startingSpells.map((id) => SPELLS[id]?.name ?? id).join(', ')}.`
                      : choice.starterNote
                  }
                  later={`Coming later at the Mentors' Hall: ${choice.promotions[0].name} or ${choice.promotions[1].name}`}
                  onClick={() => {
                    setKlass(choice.id);
                    setPortraitId(heroPortraitChoices('human', choice.id)[0]);
                  }}
                />
              ))}
            </div>
          </>
        )}
        {race === 'elf' && (
          <>
            <p className="muted">Elves choose one discipline at creation. The choice sets their starter spells.</p>
            <div className="choice-grid discipline-grid">
              {elfChoices.map((choice) => (
                <ChoiceCard
                  key={choice.id}
                  selected={discipline === choice.id}
                  art={CLASS_ART[choice.id]}
                  name={choice.name}
                  blurb={choice.blurb}
                  role={choice.role}
                  stats={`HP ${startingHp(choice.baseHp, attrs.con)} (${choice.baseHp} base, ${conMod(attrs.con) >= 0 ? '+' : ''}${conMod(attrs.con)} from CON) · d${choice.hpDie} each level · Attacks with ${choice.attackStat.toUpperCase()} · Casts with INT`}
                  starters={`Starts with ${choice.startingSpells.map((id) => SPELLS[id]?.name ?? id).join(', ')}`}
                  later={`Coming later: a second discipline, ${choice.promotions[0].name} or ${choice.promotions[1].name}`}
                  onClick={() => {
                    setDiscipline(choice.id);
                    setPortraitId(heroPortraitChoices('elf', undefined, choice.id)[0]);
                  }}
                />
              ))}
            </div>
          </>
        )}
        <div className="portrait-choice-row">
          <span className="muted">Portrait</span>
          <button type="button" className={showAllPortraits ? 'primary' : ''} onClick={() => setShowAllPortraits((open) => !open)}>
            Show all portraits
          </button>
          {portraitChoices.map((id) => {
            const portrait = paintedPortrait(id);
            if (!portrait) return null;
            return (
              <button
                key={id}
                type="button"
                className={`portrait-choice${chosenPortrait === id ? ' selected' : ''}`}
                onClick={() => setPortraitId(id)}
              >
                <img src={portrait.src} alt={portrait.label} />
                <span>{portrait.label}</span>
              </button>
            );
          })}
        </div>
        <div className="point-buy" style={{ margin: '0.8rem 0' }}>
          <p className="point-rule">Points raise an attribute to 16. Your race bonus can take it to 18, the most any attribute can start at.</p>
          <p className="gold">Points left {pointsLeft} · spent {spent} / {POINT_BUY_BUDGET}</p>
          <RaceBonusPicker
            race={race}
            humanKind={humanKind}
            setHumanKind={setHumanKind}
            humanOne={humanOne}
            setHumanOne={setHumanOne}
            humanTwo={humanTwo}
            setHumanTwo={setHumanTwo}
          />
          {ATTR_KEYS.map((key) => {
            const bonus = raceBonusFor(key, race, race === 'human' ? humanBonus : null);
            const lowerWhy = pointBuyStepBlock(attrs, key, -1);
            const raiseWhy = pointBuyStepBlock(attrs, key, 1);
            const nextCost = attrs[key] >= POINT_BUY_CAP ? null : pointBuyCost(attrs[key] + 1) - pointBuyCost(attrs[key]);
            return (
              <div className="attr-row" key={key}>
                <div className="attr-main">
                  <div className="attr-name">
                    <strong>{key === 'faith' ? 'FAITH' : key.toUpperCase()}</strong>
                    {bonus !== 0 && <span className={`race-chip${bonus < 0 ? ' loss' : ''}`}>{bonus > 0 ? `+${bonus}` : `−${Math.abs(bonus)}`}</span>}
                  </div>
                  <div className="attr-final">{finalAttrs[key]}</div>
                  <div className="attr-small">
                    base {attrs[key]} · race {bonus > 0 ? `+${bonus}` : bonus < 0 ? `−${Math.abs(bonus)}` : '0'}
                    {nextCost != null ? ` · next step costs ${nextCost}` : ''}
                  </div>
                  <div className="muted">{ATTRIBUTE_HELP[key]}</div>
                </div>
                <div className="attr-step">
                  <button type="button" onClick={() => bump(key, -1)} disabled={!!lowerWhy} aria-label={`Lower ${key}`}>−</button>
                  <button type="button" onClick={() => bump(key, 1)} disabled={!!raiseWhy} aria-label={`Raise ${key}`}>+</button>
                  {(lowerWhy || raiseWhy) && (
                    <span className="step-why">{[lowerWhy && `− ${lowerWhy}`, raiseWhy && `+ ${raiseWhy}`].filter(Boolean).join(' · ')}</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <div className="row">
          <button
            onClick={() => {
              setAttrs(suggestedBuild(race, klass, discipline));
              if (race === 'human') {
                const bonus = suggestedHumanBonus(klass);
                if (bonus.kind === 'one') {
                  setHumanKind('one');
                  setHumanOne(bonus.key);
                } else {
                  setHumanKind('two');
                  setHumanTwo(bonus.keys);
                }
              }
            }}
          >
            Suggested build
          </button>
          <button
            onClick={() => {
              const rolled = rollPointBuy(state.rngSeed + rollCursor * 13, rollCursor);
              setRollCursor((n) => n + 1);
              setAttrs(rolled.attributes);
            }}
          >
            Roll for me
          </button>
          <button
            className="primary"
            disabled={state.heroes.length >= 6 || !!buyProblem || (race === 'human' && humanKind === 'two' && humanTwo[0] === humanTwo[1])}
            onClick={() => {
              add();
              act({ type: 'FINISH_CREATION', now: Date.now() });
            }}
          >
            Enter Hearthwatch
          </button>
        </div>
        {buyProblem && <p className="muted">{buyProblem}</p>}
      </section>
      <section className="panel">
        <h3>One Hero at a Time</h3>
        <p className="muted">This hero keeps a private purse and pack. Two starter companions join for no fee. More can be hired at The Gilded Flagon.</p>
        {state.heroes.length > 0 && (
          <button onClick={() => act({ type: 'OPEN_CHARACTER_SELECT' })}>Back to Heroes</button>
        )}
      </section>
    </div>
  );
}

function RaceBonusPicker({
  race,
  humanKind,
  setHumanKind,
  humanOne,
  setHumanOne,
  humanTwo,
  setHumanTwo,
}: {
  race: RaceId;
  humanKind: 'one' | 'two';
  setHumanKind: (kind: 'one' | 'two') => void;
  humanOne: AttrKey;
  setHumanOne: (key: AttrKey) => void;
  humanTwo: [AttrKey, AttrKey];
  setHumanTwo: (keys: [AttrKey, AttrKey]) => void;
}) {
  if (race === 'elf') {
    return (
      <div className="race-bonus">
        <p className="race-bonus-title">Elf bonuses</p>
        <p className="muted">+2 DEX, +2 INT, −2 STR, −2 CON. These apply after the points.</p>
      </div>
    );
  }
  return (
    <div className="race-bonus">
      <p className="race-bonus-title">Human bonus</p>
      <div className="seg-choice" role="group" aria-label="Human bonus">
        <button type="button" className={humanKind === 'one' ? 'selected' : ''} aria-pressed={humanKind === 'one'} onClick={() => setHumanKind('one')}>+2 to one</button>
        <button type="button" className={humanKind === 'two' ? 'selected' : ''} aria-pressed={humanKind === 'two'} onClick={() => setHumanKind('two')}>+1 to two</button>
      </div>
      {humanKind === 'one' ? (
        <label className="race-pick">
          Attribute
          <select value={humanOne} onChange={(e) => setHumanOne(e.target.value as AttrKey)}>
            {ATTR_KEYS.map((key) => <option key={key} value={key}>{key.toUpperCase()}</option>)}
          </select>
        </label>
      ) : (
        <div className="race-pick-row">
          <label className="race-pick">
            First attribute
            <select value={humanTwo[0]} onChange={(e) => setHumanTwo([e.target.value as AttrKey, humanTwo[1]])}>
              {ATTR_KEYS.map((key) => <option key={key} value={key}>{key.toUpperCase()}</option>)}
            </select>
          </label>
          <label className="race-pick">
            Second attribute
            <select value={humanTwo[1]} onChange={(e) => setHumanTwo([humanTwo[0], e.target.value as AttrKey])}>
              {ATTR_KEYS.map((key) => <option key={key} value={key}>{key.toUpperCase()}</option>)}
            </select>
          </label>
        </div>
      )}
    </div>
  );
}

function CharacterSelect({ state, act }: { state: GameState; act: (a: GameAction) => void }) {
  return (
    <div className="create-layout">
      <section className="panel">
        <h2>Choose a Hero</h2>
        <p className="muted">Each hero keeps a separate purse, pack, and mercenary roster. Switching happens only in town.</p>
        <div className="stack">
          {state.heroes.map((hero) => (
            <button key={hero.id} className="choice-card" onClick={() => act({ type: 'PLAY_HERO', heroId: hero.id })}>
              <strong>{hero.character.name}</strong>
              <span>{classLabel(hero.character)} · Lv {hero.character.level}</span>
              <span className="muted">{hero.gold} gp · {hero.mercenaries.length} mercenaries</span>
            </button>
          ))}
        </div>
        <div className="row" style={{ marginTop: '0.8rem' }}>
          <button className="primary" disabled={state.heroes.length >= 6} onClick={() => act({ type: 'BEGIN_CREATE_HERO' })}>
            Raise Another Hero
          </button>
        </div>
      </section>
    </div>
  );
}

function PartyStrip({
  state,
  act,
  impacts = [],
  fieldHits = {},
  displayHp,
  highlightActorId = null,
  highlightTargetId = null,
  onOpenSheet,
  openOnClick = false,
  allyPick = null,
  onPickAlly,
  collapseEmpty = false,
  reorder = false,
}: {
  state: GameState;
  act: (a: GameAction) => void;
  impacts?: CombatImpact[];
  fieldHits?: Record<string, string>;
  displayHp?: Record<string, number>;
  highlightActorId?: string | null;
  highlightTargetId?: string | null;
  onOpenSheet?: () => void;
  openOnClick?: boolean;
  allyPick?: AllyPick | null;
  onPickAlly?: (id: string) => void;
  collapseEmpty?: boolean;
  reorder?: boolean;
}) {
  const revivePick = allyPick?.source === 'explore-cast' ? !!allyPick.revive || spellIsRevive(allyPick.spellId) : allyPick?.source === 'explore-item' && !!allyPick.revive;
  const suggested = allyPick?.heal && !revivePick ? mostWoundedAllyId(state) : undefined;
  const emptyCount = state.party.filter((member) => !member).length;
  const locked = reorder && partyOrderLocked(state);
  const dragRef = useRef<{ from: number; id: string; x: number; y: number; active: boolean; pointer: number } | null>(null);
  const [drag, setDrag] = useState<{ from: number; x: number; y: number; drop: number | null } | null>(null);

  const slotAtPoint = (x: number, y: number): number | null => {
    const node = document.elementFromPoint(x, y);
    const card = node instanceof Element ? node.closest('[data-slot]') : null;
    if (!card || card.classList.contains('open-slots')) return null;
    const slot = Number(card.getAttribute('data-slot'));
    return Number.isInteger(slot) ? slot : null;
  };

  const finishDrag = (x: number, y: number) => {
    const current = dragRef.current;
    dragRef.current = null;
    setDrag(null);
    if (!current?.active || locked) return false;
    const drop = slotAtPoint(x, y);
    if (drop == null || drop === current.from) return true;
    act({ type: 'MOVE_PARTY', fromIndex: current.from, toIndex: drop });
    return true;
  };

  const renderSlot = (i: number) => {
    const c = state.party[i];
    if (!c) {
      if (collapseEmpty) return null;
      return (
        <div key={i} className={`slot-card empty-slot${drag?.drop === i ? ' drop-target' : ''}`} data-slot={reorder ? i : undefined}>
          <span>Empty slot · Hire at the Gilded Flagon</span>
        </div>
      );
    }
    const shownHp = displayHp?.[c.id] ?? c.hp;
    const impact = [...impacts].reverse().find((hit) => hit.targetId === c.id);
    const fieldHit = fieldHits?.[c.id];
    const fallen = shownHp <= 0 || c.dead;
    const valid = !!allyPick && (revivePick ? fallen : !c.dead && c.hp > 0);
    const tone = cardTone(c, shownHp);
    const barTone = hpBarTone(shownHp, c.maxHp, fallen);
    const wounded = !fallen && shownHp < c.maxHp;
    return (
      <div
        key={c.id}
        role="button"
        tabIndex={0}
        data-slot={reorder ? i : undefined}
        title={locked ? ORDER_LOCKED_DURING_FIGHT : undefined}
        className={`ally-card slot-card tone-${tone} ${state.selectedCharacterId === c.id ? 'active' : ''} ${fallen ? 'dead' : ''} ${impact && impact.delta < 0 ? 'struck' : ''} ${impact && impact.delta > 0 ? 'mended' : ''} ${impact && impact.delta === 0 ? 'marked' : ''} ${fieldHit ? 'struck' : ''} ${highlightActorId === c.id ? 'acting-now' : ''} ${highlightTargetId === c.id ? 'targeted-now' : ''} ${valid ? 'valid-target' : ''} ${suggested === c.id ? 'suggested-target' : ''} ${drag?.from === i ? 'dragging' : ''} ${drag?.drop === i ? 'drop-target' : ''}`}
        onPointerDown={(event) => {
          if (!reorder || locked || allyPick || event.button !== 0) return;
          if ((event.target as HTMLElement).closest('button')) return;
          dragRef.current = { from: i, id: c.id, x: event.clientX, y: event.clientY, active: false, pointer: event.pointerId };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          const current = dragRef.current;
          if (!current || current.pointer !== event.pointerId) return;
          const moved = Math.hypot(event.clientX - current.x, event.clientY - current.y) > 6;
          if (!current.active && !moved) return;
          current.active = true;
          setDrag({ from: current.from, x: event.clientX, y: event.clientY, drop: slotAtPoint(event.clientX, event.clientY) });
        }}
        onPointerUp={(event) => {
          if ((event.target as HTMLElement).closest('button')) return;
          const dragged = finishDrag(event.clientX, event.clientY);
          if (dragged) return;
          if (allyPick && valid) {
            onPickAlly?.(c.id);
            return;
          }
          act({ type: 'SELECT_CHARACTER', characterId: c.id });
          if (openOnClick) onOpenSheet?.();
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' && event.key !== ' ') return;
          event.preventDefault();
          act({ type: 'SELECT_CHARACTER', characterId: c.id });
          if (openOnClick) onOpenSheet?.();
        }}
      >
        <img src={portraitForCharacter(c).src} alt="" />
        <div className="ally-info">
          <div className="ally-name">
            <b>{c.name}</b>
            {reorder && (
              <span className="order-nudge">
                <button
                  type="button"
                  aria-label={`Move ${c.name} up`}
                  disabled={locked || i === 0}
                  title={locked ? ORDER_LOCKED_DURING_FIGHT : 'Move up'}
                  onClick={() => act({ type: 'MOVE_PARTY', fromIndex: i, toIndex: i - 1 })}
                >
                  ↑
                </button>
                <button
                  type="button"
                  aria-label={`Move ${c.name} down`}
                  disabled={locked || i === 5}
                  title={locked ? ORDER_LOCKED_DURING_FIGHT : 'Move down'}
                  onClick={() => act({ type: 'MOVE_PARTY', fromIndex: i, toIndex: i + 1 })}
                >
                  ↓
                </button>
              </span>
            )}
          </div>
          <div className="ally-tags">
            <span className={`kind ${c.mercRole ? 'merc' : 'co-op'}`}>{c.mercRole ? 'Mercenary' : 'Co-op'}</span>
            <span className="ally-role">
              {roleTitle(c)}
              {partyLeader(state.party)?.id === c.id ? ' · Party leader' : ''}
            </span>
          </div>
          <div className="status-icons">
            {fallen && <span className="status-icon fallen" title="Fallen">☠</span>}
            {!fallen && shownHp / Math.max(1, c.maxHp) < 0.5 && (
              <span className="status-icon wounded" title={woundTooltip(shownHp, c.maxHp)}>✚</span>
            )}
            {c.statuses.map((status) => (
              <span key={status.id} className={`status-icon ${status.id}`} title={statusTooltip(status)}>
                {statusIcon(status.id)}
              </span>
            ))}
          </div>
          {(impact || fieldHit) && (
            <span className={`float-num ${impact ? (impact.delta < 0 ? 'hurt' : impact.delta > 0 ? 'heal' : 'status') : 'hurt'}`}>
              {impact?.text ?? fieldHit}
            </span>
          )}
          <div className="bar-row">
            <span className="bl">HP</span>
            <span className={`bar hp tone-${barTone}`}>
              <span className="fill" style={{ width: `${(shownHp / Math.max(1, c.maxHp)) * 100}%` }} />
            </span>
            <span className="bv">{shownHp} / {c.maxHp}</span>
          </div>
          {c.maxMp > 0 ? (
            <div className="bar-row">
              <span className="bl">MP</span>
              <span className="bar mp">
                <span className="fill" style={{ width: `${(c.mp / Math.max(1, c.maxMp)) * 100}%` }} />
              </span>
              <span className="bv">{c.mp} / {c.maxMp}</span>
            </div>
          ) : (
            <div className="no-mp">No mana</div>
          )}
          {fallen && <div className="state-flag fallen">FALLEN</div>}
          {readyToTrain(c) && !c.mercRole && <div className="state-flag ready-flag">READY TO TRAIN</div>}
          {wounded && <div className="heal-hint">Click to heal / target</div>}
          {fallen && <div className="heal-hint">Fallen · Click to view</div>}
        </div>
      </div>
    );
  };

  return (
    <div className={`party-strip${allyPick ? ' targeting' : ''}${reorder ? ' reorderable' : ''}`}>
      {reorder && <div className="row-label">Front row</div>}
      {[0, 1, 2].map((slot) => renderSlot(slot))}
      {reorder && (
        <div className="row-divider">
          <span>Back row</span>
        </div>
      )}
      {[3, 4, 5].map((slot) => renderSlot(slot))}
      {collapseEmpty && emptyCount > 0 && (
        <div className="slot-card empty-slot open-slots">
          <span>+{emptyCount} open slot{emptyCount === 1 ? '' : 's'} · Hire at the Gilded Flagon</span>
        </div>
      )}
      {drag && state.party[drag.from] && (
        <div className="party-drag-ghost" style={{ left: drag.x + 12, top: drag.y + 12 }}>
          {state.party[drag.from]?.name}
        </div>
      )}
    </div>
  );
}

function Town({
  state,
  act,
  onOpenSheet,
  onOpenItem,
}: {
  state: GameState;
  act: (a: GameAction) => void;
  onOpenSheet: () => void;
  onOpenItem: (instanceId: string) => void;
}) {
  const selected = findMember(state.party, state.selectedCharacterId) ?? partyMembers(state.party)[0];
  return (
    <div className="town-layout">
      <section className={`town-scene${state.townBuilding === 'training' ? ' training-hall' : ''}`}>
        {state.townNotice && (
          <div className="town-notice">
            <p>{state.townNotice}</p>
            <button onClick={() => act({ type: 'DISMISS_TOWN_NOTICE' })}>Close</button>
          </div>
        )}
        <div
          className="hero-banner"
          style={{
            backgroundImage: `url(${
              state.townBuilding === 'tavern'
                ? tavernArt
                : townArtUrl(state.townBuilding ?? 'square') ?? townArtUrl('square')
            })`,
          }}
        >
          <div className="caption">
            <h2 style={{ margin: 0 }}>{CITY_NAME}</h2>
            <div className="muted">Walled city above the Sunken Ossuary</div>
          </div>
        </div>
        {state.townBuilding === 'square' && (
          <div className="building-grid" style={{ marginTop: '0.8rem' }}>
            {(['tavern', 'inn', 'store', 'temple', 'training'] as const).map((kind) => {
              const building = HEARTHWATCH_BUILDINGS[kind];
              return (
                <button key={kind} className="building-card" onClick={() => act({ type: 'ENTER_BUILDING', building: kind })}>
                  <strong>{building.name}</strong>
                  <span className="building-kind">{building.genericType}</span>
                  {building.blurb}
                </button>
              );
            })}
            <button className="building-card" onClick={() => act({ type: 'ENTER_DUNGEON', now: Date.now() })}>
              <strong>{DUNGEON_NAME}</strong>
              Descend. Light a torch or cast a light spell.
            </button>
            <button className="building-card" onClick={() => act({ type: 'OPEN_CHARACTER_SELECT' })}>
              <strong>Heroes</strong>
              Switch heroes only here in town.
            </button>
          </div>
        )}
        {state.townBuilding !== 'square' && (
          <div className="panel" style={{ marginTop: '0.8rem' }}>
            <button
              onClick={() =>
                act(state.townBuilding === 'tavern' ? { type: 'TAVERN_LEAVE' } : { type: 'ENTER_BUILDING', building: 'square' })
              }
            >
              Back to Square
            </button>
            {state.townBuilding === 'inn' && (
              <>
                <h2>{HEARTHWATCH_BUILDINGS.inn.name}</h2>
                <p className="building-kind">{HEARTHWATCH_BUILDINGS.inn.genericType}</p>
                <p>A night under a real roof restores every living companion. The lodge is safe.</p>
                <div className="row">
                  <button className="primary" onClick={() => act({ type: 'INN_REST', now: Date.now() })}>
                    Rest and Recover
                  </button>
                  <button onClick={() => act({ type: 'INN_SAVE', now: Date.now() })}>Save Hero</button>
                </div>
              </>
            )}
            {state.townBuilding === 'temple' && (
              <>
                <h2>{HEARTHWATCH_BUILDINGS.temple.name}</h2>
                <p className="building-kind">{HEARTHWATCH_BUILDINGS.temple.genericType}</p>
                <div className="row">
                  <button className="primary" onClick={() => act({ type: 'TEMPLE_HEAL' })}>
                    Heal Party (1 gp per missing HP)
                  </button>
                  <button onClick={() => act({ type: 'TEMPLE_CURE' })}>Cure Poison ({TEMPLE_CURE_COST} gp)</button>
                  <button onClick={() => act({ type: 'TEMPLE_BUY_DRAUGHT', characterId: partyLeader(state.party)?.id ?? '' })}>
                    Stillwater Draught ({DRAUGHT_PRICE} gp)
                  </button>
                </div>
                <p className="muted">A Stillwater Draught raises a fallen companion outside combat. Healing and rest do not. A mercenary still fallen at the end of a run needs the recovery fee below.</p>
                <div className="stack" style={{ marginTop: '0.6rem' }}>
                  {(state.heroes.find((hero) => hero.id === state.activeHeroId)?.mercenaries ?? [])
                    .filter((merc) => merc.needsRecovery)
                    .map((merc) => (
                      <button key={merc.character.id} onClick={() => act({ type: 'TEMPLE_RECOVER_MERC', mercenaryId: merc.character.id })}>
                        Recover {merc.character.name} (18 gp)
                      </button>
                    ))}
                </div>
                <CurseList state={state} act={act} />
              </>
            )}
            {state.townBuilding === 'store' && selected && (
              <>
                <h2>{HEARTHWATCH_BUILDINGS.store.name}</h2>
                <p className="building-kind">{HEARTHWATCH_BUILDINGS.store.genericType}</p>
                <p className="muted">Buying for {selected.name}. Select a portrait to change buyer. Unknown gear is named here.</p>
                {STORE_STOCK.map((id) => {
                  const tmpl = ITEMS[id];
                  const pack = id === 'con_torch' ? 10 : id === 'con_arrows' ? 20 : 1;
                  const icon = itemIconUrl(id, pack);
                  const ware = id === 'con_arrows' ? 'Quiver of Arrows (20)' : pack > 1 ? `Bundle of ${pack} torches` : tmpl.name;
                  return (
                    <div className="menu-item" key={id}>
                      <span className="store-ware">
                        {icon && <img className="item-icon" src={icon} alt="" />}
                        {ware}{' '}
                        <span className="muted">{tmpl.baseValueGold * pack} gp</span>
                      </span>
                      <button onClick={() => act({ type: 'STORE_BUY', templateId: id, characterId: selected.id })}>
                        Buy
                      </button>
                    </div>
                  );
                })}
                <h3>Pack</h3>
                {inventoryWithEquippedFirst(selected).map((item) => {
                  const tag = equippedTag(selected, item.instanceId);
                  const slot = wornSlotOf(selected, item.instanceId);
                  return (
                  <div className={`equip-row${tag ? ' equipped' : ''}`} key={item.instanceId}>
                    <div className="menu-item">
                      <button type="button" className={`${rarityClass(item)} store-ware item-open${tag ? ' equipped-name' : ''}`} onClick={() => onOpenItem(item.instanceId)}>
                        <ItemArt item={item} />
                        {itemLabel(item)} ×{item.quantity}
                        {item.isIdentified ? ` · ${RARITY_LABEL[resolveItem(item).rarity]}` : ' · Unknown'}
                        {tag && <span className="equip-slot-tag">{tag}</span>}
                      </button>
                      {mercUpgradeHint(state, item) && <div className="merc-hint">{mercUpgradeHint(state, item)}</div>}
                      <span className="row">
                        {!item.isIdentified && (
                          <button
                            onClick={() =>
                              act({
                                type: 'IDENTIFY_ITEM',
                                characterId: selected.id,
                                instanceId: item.instanceId,
                                method: 'store',
                              })
                            }
                          >
                            Identify ({IDENTIFY_COST[resolveItem(item).rarity]} gp)
                          </button>
                        )}
                        {tag && slot ? (
                          <button onClick={() => act({ type: 'UNEQUIP', characterId: selected.id, slot })}>Unequip</button>
                        ) : itemIsGear(item) ? (
                          <button onClick={() => act({ type: 'EQUIP', characterId: selected.id, instanceId: item.instanceId })}>
                            Equip
                          </button>
                        ) : null}
                        <button
                          onClick={() =>
                            act({ type: 'STORE_SELL', instanceId: item.instanceId, characterId: selected.id })
                          }
                        >
                          Sell
                        </button>
                      </span>
                    </div>
                    <EquipNotice state={state} act={act} instanceId={item.instanceId} />
                    <EquipSwapNote state={state} instanceId={item.instanceId} />
                  </div>
                  );
                })}
              </>
            )}
            {state.townBuilding === 'training' && <HallTraining state={state} act={act} />}
            {state.townBuilding === 'tavern' && (
              <TavernPanel state={state} act={act} />
            )}
          </div>
        )}
      </section>
      <aside className="panel town-party">
        <div className="town-party-head">
          <h3>Party</h3>
          <button className="primary" onClick={onOpenSheet}>Open Character Sheet</button>
        </div>
        <PartyStrip state={state} act={act} onOpenSheet={onOpenSheet} openOnClick collapseEmpty reorder />
        {selected && (
          <div style={{ marginTop: '0.8rem' }}>
            <h3>{selected.name}</h3>
            <p className="muted">{classLabel(selected)}</p>
            <div className="stat-grid">
              {Object.entries(selected.attributes).map(([k, v]) => (
                <div key={k}>
                  <div className="muted">{k === 'faith' ? 'FAITH' : k.toUpperCase()}</div>
                  <strong>{v}</strong>
                </div>
              ))}
            </div>
            <p>
              ACC {Math.round(characterAccuracy(selected))} · DEF{' '}
              {characterDefense(selected, slotOfMember(state.party, selected.id))}
            </p>
            {selected.activeMealBuff && <p className="gold">Meal: {selected.activeMealBuff.name}</p>}
            <p className="muted">Known: {selected.knownSpellIds.map((id) => SPELLS[id]?.name ?? id).join(', ') || '—'}</p>
          </div>
        )}
        <Log state={state} />
      </aside>
    </div>
  );
}

function DungeonHud({
  state,
  act,
  viewRef,
  mapRef,
  onOpenSheet,
  timerPaused,
  onRemainMs,
  allyPick,
  setAllyPick,
  enemySpellId,
  setEnemySpellId,
  spellTargetId,
  setSpellTargetId,
  spellNote,
  setSpellNote,
  beginCombatSpell,
  selectedEnemyId,
  setSelectedEnemyId,
  combatMessageRef,
  combatViewRef,
  playbackHoldingRef,
  campSetup,
  setCampSetup,
  watchId,
  setWatchId,
  swapPick,
  setSwapPick,
  exploreMode,
}: {
  state: GameState;
  act: (a: GameAction) => void;
  viewRef: RefObject<HTMLCanvasElement | null>;
  mapRef: RefObject<HTMLCanvasElement | null>;
  onOpenSheet: () => void;
  timerPaused: boolean;
  onRemainMs: (ms: number) => void;
  allyPick: AllyPick | null;
  setAllyPick: (pick: AllyPick | null) => void;
  enemySpellId: string | null;
  setEnemySpellId: (id: string | null) => void;
  spellTargetId: string | null;
  setSpellTargetId: (id: string | null) => void;
  spellNote: string | null;
  setSpellNote: (note: string | null) => void;
  beginCombatSpell: (spellId: string) => void;
  selectedEnemyId: string | null;
  setSelectedEnemyId: (id: string | null) => void;
  combatMessageRef: RefObject<string | null>;
  combatViewRef: RefObject<CombatView | null>;
  playbackHoldingRef: RefObject<boolean>;
  campSetup: boolean;
  setCampSetup: (open: boolean) => void;
  watchId: string | null;
  setWatchId: (id: string | null) => void;
  swapPick: SwapPick | null;
  setSwapPick: (pick: SwapPick | null) => void;
  exploreMode: 'leader' | 'party';
}) {
  const run = state.dungeon;
  const [beat, setBeat] = useState<'idle' | 'open' | 'announce' | 'target' | 'result'>('idle');
  const [played, setPlayed] = useState(0);
  const [actionMessage, setActionMessage] = useState('');
  const [shownParty, setShownParty] = useState<Record<string, number>>({});
  const [shownEnemy, setShownEnemy] = useState<Record<string, number>>({});
  const livingEnemies = state.combat?.enemies.filter((e) => (shownEnemy[e.id] ?? e.hp) > 0) ?? [];
  const selectedTarget = selectedEnemyId && livingEnemies.some((e) => e.id === selectedEnemyId) ? selectedEnemyId : livingEnemies[0]?.id;
  const now = () => Date.now();
  const actingId = state.combat?.waitingActorId;
  const actor = findMember(state.party, actingId ?? null);

  const facingName = useMemo(() => ['North', 'East', 'South', 'West'][run?.facing ?? 0], [run?.facing]);
  const [disarmWho, setDisarmWho] = useState('');
  const [battleIntro, setBattleIntro] = useState<string | null>(null);
  const [chatText, setChatText] = useState('');
  const living = partyMembers(state.party).filter((member) => !member.dead && member.hp > 0);
  const chosenDisarmer = living.some((member) => member.id === disarmWho) ? disarmWho : living.find((member) => member.baseClass === 'rogue' || member.mercRole === 'scout')?.id ?? living[0]?.id ?? '';
  const playMode = state.screen === 'combat' ? 'battle' : exploreMode;
  const turnRef = state.combat?.queue[state.combat.turnIndex];
  const resolving = state.screen === 'combat' && !!state.combat && !state.combat.result;
  const actingAlly = resolving && turnRef?.side === 'party' ? findMember(state.party, turnRef.id) : null;
  const actingMerc = !!actingAlly && actingAlly.controller === 'ai';
  const surprisedTurn =
    resolving && state.combat?.surprise === 'party' && state.combat.round === 1 && turnRef?.side === 'party';
  const beats = state.playbackSpeed === 'fast' ? PLAYBACK_BEATS.fast : PLAYBACK_BEATS.normal;
  const encounterRef = useRef<string | null>(null);
  const beatRef = useRef(beat);
  beatRef.current = beat;
  const queue = state.combat?.playbackQueue ?? [];
  const currentEvent = queue[played] ?? null;
  const encounterReady = !!state.combat && encounterRef.current === state.combat.encounterId;
  const playbackDone = encounterReady && beat === 'idle' && played >= queue.length;
  const holding = state.screen === 'combat' && !!state.combat && !playbackDone;
  playbackHoldingRef.current = holding;
  const showCombatHits = beat === 'result';
  const autoAdvance = resolving && playbackDone && (turnRef?.side === 'enemy' || actingMerc || surprisedTurn);
  const previousSeq = played > 0 ? queue[played - 1]?.impactSeq ?? 0 : 0;
  const currentImpacts =
    showCombatHits && currentEvent
      ? (state.combat?.impacts ?? []).filter((hit) => hit.seq > previousSeq && hit.seq <= currentEvent.impactSeq)
      : [];
  const heroWaiting = !!state.combat?.waitingActorId && playbackDone && !state.combat?.result;
  const recap = state.combat?.recap ?? [];
  const displayMessage = (() => {
    if (!state.combat || state.screen !== 'combat') return '';
    if (beat !== 'idle') return actionMessage;
    if (state.combat.result && playbackDone) return state.combat.result.kind === 'victory' ? 'Victory.' : 'The hero falls.';
    if (heroWaiting) {
      return recap.length
        ? `Since your last turn: ${recap.slice(-6).join(' ')}`
        : `${findMember(state.party, state.combat.waitingActorId)?.name ?? 'The hero'}'s turn.`;
    }
    return actionMessage || state.combat.banner;
  })();
  combatMessageRef.current = displayMessage || null;
  combatViewRef.current = state.combat
    ? {
        showResult: beat === 'result' || playbackDone,
        enemyHp: shownEnemy,
        actorId: beat === 'idle' ? (heroWaiting ? state.combat.waitingActorId : state.combat.lastActorId) : currentEvent?.actorId ?? null,
        targetId: beat === 'target' || beat === 'result' ? currentEvent?.targetId ?? null : null,
        impactFrom: beat === 'result' ? previousSeq : Number.POSITIVE_INFINITY,
        impactTo: beat === 'result' ? currentEvent?.impactSeq ?? 0 : 0,
      }
    : null;
  const standingTile = run ? tileAt(run.floorIndex, run.x, run.y) : '';
  const onTransition = !!run && (
    (run.floorIndex === 0 && (standingTile === 'S' || standingTile === 'X')) ||
    standingTile === '>' ||
    standingTile === '<'
  );
  const timerSeconds = state.turnTimerSeconds;
  const [remainMs, setRemainMs] = useState(timerSeconds * 1000);
  const remainRef = useRef(remainMs);
  remainRef.current = remainMs;
  const spellChoiceRef = useRef({ spellId: enemySpellId, targetId: spellTargetId });
  spellChoiceRef.current = { spellId: enemySpellId, targetId: spellTargetId };

  useEffect(() => {
    onRemainMs(remainMs);
  }, [remainMs, onRemainMs]);

  useEffect(() => {
    if (selectedTarget && selectedTarget !== selectedEnemyId) setSelectedEnemyId(selectedTarget);
  }, [selectedTarget, selectedEnemyId, setSelectedEnemyId]);

  const snapshotHp = () => {
    const partyHp: Record<string, number> = {};
    for (const member of partyMembers(state.party)) partyHp[member.id] = member.hp;
    const enemyHp: Record<string, number> = {};
    for (const enemy of state.combat?.enemies ?? []) enemyHp[enemy.id] = enemy.hp;
    setShownParty(partyHp);
    setShownEnemy(enemyHp);
  };

  const revealEvent = (index: number) => {
    const event = queue[index];
    if (!event || !state.combat) return;
    const previousSeq = index > 0 ? queue[index - 1]?.impactSeq ?? 0 : 0;
    const hits = state.combat.impacts.filter((hit) => hit.seq > previousSeq && hit.seq <= event.impactSeq);
    setShownParty((prev) => {
      const next = { ...prev };
      for (const hit of hits) {
        if (hit.side !== 'party') continue;
        const base = next[hit.targetId] ?? 0;
        next[hit.targetId] = Math.max(0, base + hit.delta);
      }
      return next;
    });
    setShownEnemy((prev) => {
      const next = { ...prev };
      for (const hit of hits) {
        if (hit.side !== 'enemy') continue;
        const base = next[hit.targetId] ?? 0;
        next[hit.targetId] = Math.max(0, base + hit.delta);
      }
      return next;
    });
  };

  const advanceBeat = () => {
    const current = beatRef.current;
    if (current === 'open') {
      if (queue.length > played) {
        setBeat('announce');
        setActionMessage(`${queue[played].actorName} acts.`);
      } else {
        setBeat('idle');
      }
      return;
    }
    if (current === 'announce') {
      const event = queue[played];
      setBeat('target');
      setActionMessage(event?.targetName ? `${event.actorName} turns to ${event.targetName}.` : `${event?.actorName ?? 'Someone'} readies.`);
      return;
    }
    if (current === 'target') {
      revealEvent(played);
      setBeat('result');
      setActionMessage(queue[played]?.text ?? state.combat?.lastResultText ?? '');
      return;
    }
    if (current === 'result') {
      const nextPlayed = played + 1;
      setPlayed(nextPlayed);
      if (nextPlayed < queue.length) {
        setBeat('announce');
        setActionMessage(`${queue[nextPlayed].actorName} acts.`);
      } else {
        snapshotHp();
        setBeat('idle');
      }
    }
  };

  useEffect(() => {
    if (state.screen !== 'combat' || !state.combat) {
      encounterRef.current = null;
      combatMessageRef.current = null;
      combatViewRef.current = null;
      setBeat('idle');
      setPlayed(0);
      return;
    }
    if (encounterRef.current === state.combat.encounterId) return;
    encounterRef.current = state.combat.encounterId;
    snapshotHp();
    setPlayed(0);
    setBeat('open');
    const opening =
      state.combat.surprise === 'enemy'
        ? 'The company surprises the enemy!'
        : state.combat.surprise === 'party'
          ? 'The enemy surprises the company!'
          : state.combat.space === 'hallway'
            ? 'Hallway. Only the front three can strike in melee.'
            : 'Room. Anyone can strike.';
    setActionMessage(opening);
  }, [state.screen, state.combat?.encounterId]);

  useEffect(() => {
    if (beat !== 'idle' || !state.combat) return;
    if (played < queue.length) {
      setBeat('announce');
      setActionMessage(`${queue[played].actorName} acts.`);
    }
  }, [beat, played, queue.length, state.combat]);

  useEffect(() => {
    if (beat === 'idle' || state.playbackSpeed === 'step') return;
    const wait = beat === 'open' ? beats.result : beats[beat];
    const id = window.setTimeout(() => advanceBeat(), wait);
    return () => window.clearTimeout(id);
  }, [beat, played, state.playbackSpeed, beats.announce, beats.target, beats.result]);

  useEffect(() => {
    if (state.playbackSpeed !== 'step' || beat === 'idle' || state.screen !== 'combat') return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== ' ' && event.key !== 'Enter') return;
      event.preventDefault();
      advanceBeat();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state.playbackSpeed, beat, played, queue.length]);

  useEffect(() => {
    if (!state.combat || state.screen !== 'combat') {
      combatMessageRef.current = null;
      combatViewRef.current = null;
      playbackHoldingRef.current = false;
    }
  }, [state.combat, state.screen, combatMessageRef, combatViewRef, playbackHoldingRef]);

  useEffect(() => {
    if (state.screen !== 'combat' || !state.combat) {
      setBattleIntro(null);
      return;
    }
    const names = state.combat.enemies.map((enemy) => enemy.name).join(', ');
    setBattleIntro(names || state.combat.banner || 'Encounter');
    const id = window.setTimeout(() => setBattleIntro(null), 1350);
    return () => window.clearTimeout(id);
  }, [state.screen, state.combat?.encounterId]);

  useEffect(() => {
    if (!autoAdvance) return;
    const id = window.setTimeout(() => act({ type: 'COMBAT_ADVANCE' }), 40);
    return () => window.clearTimeout(id);
  }, [autoAdvance, state.combat?.turnIndex, state.combat?.round, state.combat?.playbackQueue?.length, state.combat?.phase]);

  useEffect(() => {
    const full = timerSeconds * 1000;
    remainRef.current = full;
    setRemainMs(full);
  }, [state.combat?.turnSeq, timerSeconds]);

  useEffect(() => {
    if (!actingAlly || actingAlly.controller === 'ai' || holding || !state.combat || state.combat.result || timerSeconds <= 0 || timerPaused) return;
    const started = Date.now();
    const startRemain = remainRef.current;
    const id = window.setInterval(() => {
      const left = Math.max(0, startRemain - (Date.now() - started));
      setRemainMs(left);
      if (left <= 0) {
        window.clearInterval(id);
        setAllyPick(null);
        const pending = timeoutCast(spellChoiceRef.current.spellId, spellChoiceRef.current.targetId);
        setEnemySpellId(null);
        setSpellTargetId(null);
        if (pending) act({ type: 'COMBAT_TIMEOUT', spellId: pending.spellId, targetId: pending.targetId });
        else act({ type: 'COMBAT_TIMEOUT' });
      }
    }, 200);
    return () => window.clearInterval(id);
  }, [actingAlly?.id, actingAlly?.controller, holding, state.combat?.turnSeq, timerSeconds, timerPaused, state.combat?.result]);

  const clickEnemy = (enemyId: string) => {
    if (holding && state.playbackSpeed === 'step') {
      advanceBeat();
      return;
    }
    setSelectedEnemyId(enemyId);
    if (!actingAlly || actingAlly.controller === 'ai' || holding || allyPick) return;
    if (enemySpellId && spellAim(enemySpellId) === 'enemy') {
      setSpellTargetId(enemyId);
      act({ type: 'COMBAT_CAST', spellId: enemySpellId, targetId: enemyId, slotA: 0, slotB: 5 });
      setEnemySpellId(null);
      setSpellTargetId(null);
      return;
    }
    if (enemySpellId || allyPick) return;
    if (bowNeedsArrows(actingAlly)) return;
    act({ type: 'COMBAT_ATTACK', targetId: enemyId });
  };

  const onViewClick = (event: { clientX: number; clientY: number; currentTarget: HTMLCanvasElement }) => {
    if (state.screen !== 'combat' || !state.combat || state.combat.result) return;
    if (holding && state.playbackSpeed === 'step') {
      advanceBeat();
      return;
    }
    const canvas = event.currentTarget;
    const rect = canvas.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * canvas.width;
    const y = ((event.clientY - rect.top) / rect.height) * canvas.height;
    const hit = enemyHitsForState(state, canvas.width, canvas.height).find((entry) => {
      const dx = x - entry.x;
      const dy = y - entry.y;
      return dx * dx + dy * dy <= entry.r * entry.r;
    });
    if (hit) clickEnemy(hit.id);
  };

  return (
    <div className={`dungeon-layout mode-${playMode}`}>
      <aside className="party-column panel">
        <div className="section-head">
          <h3>Party</h3>
          <span>{occupiedCount(state.party)} of 6</span>
        </div>
        <PartyStrip
          state={state}
          act={act}
          impacts={currentImpacts}
          displayHp={state.screen === 'combat' ? shownParty : undefined}
          highlightActorId={beat === 'idle' ? (heroWaiting ? state.combat?.waitingActorId ?? null : state.combat?.lastActorId ?? null) : currentEvent?.actorId ?? null}
          highlightTargetId={beat === 'target' || beat === 'result' ? currentEvent?.targetId ?? null : null}
          onOpenSheet={onOpenSheet}
          openOnClick
          allyPick={allyPick}
          onPickAlly={(id) => {
            if (!allyPick) return;
            if (allyPick.source === 'combat-cast') setSpellTargetId(id);
            resolveAllyPick(allyPick, id, act);
            setAllyPick(null);
            setEnemySpellId(null);
            setSpellTargetId(null);
          }}
          collapseEmpty
          reorder
        />
        <div className="party-foot">{state.screen === 'combat' ? ORDER_LOCKED_DURING_FIGHT : 'Drag a card to change marching order'}</div>
      </aside>
      <section className="dungeon-main">
        {state.screen === 'combat' && state.combat && (
          <div className="turn-ribbon portraits">
            <div className="ribbon-label">Turn<br />order</div>
            {state.combat.queue.map((entry, index) => {
              const member = entry.side === 'party' ? partyMembers(state.party).find((item) => item.id === entry.id) : undefined;
              const enemy = entry.side === 'enemy' ? state.combat?.enemies.find((item) => item.id === entry.id) : undefined;
              const name = member?.name ?? enemy?.name ?? 'Foe';
              return (
                <span key={`${entry.id}-${index}`} style={{ display: 'contents' }}>
                  {index > 0 && <span className="turn-arrow">›</span>}
                  <button
                    type="button"
                    className={`turn${index === state.combat?.turnIndex ? ' current' : ''}${entry.side === 'enemy' ? ' enemy' : ''}`}
                    title={name}
                  >
                    {member ? <img src={portraitForCharacter(member).src} alt={name} /> : <span>{name.slice(0, 1)}</span>}
                  </button>
                </span>
              );
            })}
            <span className="round-label">Round {state.combat.round}</span>
          </div>
        )}
        <div className={`view-wrap${state.screen === 'combat' ? ' combat-view' : ''}${playMode === 'party' ? ' follower-view' : ''}`}>
          <canvas ref={viewRef} width={960} height={540} onClick={onViewClick} />
          {state.screen !== 'combat' && playMode === 'leader' && (
            <div className="compass">
              <div className="compass-rose" aria-hidden="true">
                <span className={`n${facingName === 'North' ? ' on' : ''}`}>N</span>
                <span className={`e${facingName === 'East' ? ' on' : ''}`}>E</span>
                <span className={`s${facingName === 'South' ? ' on' : ''}`}>S</span>
                <span className={`w${facingName === 'West' ? ' on' : ''}`}>W</span>
              </div>
              <div>
                <b>Facing {facingName}</b>
                <span>Floor {(run?.floorIndex ?? 0) + 1} · {run?.x}, {run?.y}</span>
              </div>
            </div>
          )}
          {playMode === 'leader' && state.screen === 'dungeon' && <div className="view-note">The party moves together behind you.</div>}
          {playMode === 'party' && (
            <div className="follow-banner">
              <b>Following {partyLeader(state.party)?.name ?? 'the leader'}</b>
              <span>Facing {facingName} · {partyLeader(state.party)?.name ?? 'The leader'} chooses the route</span>
            </div>
          )}
          {battleIntro && (
            <div className="battle-intro">
              <strong>{battleIntro}</strong>
            </div>
          )}
          {state.screen === 'combat' && state.combat?.result && playbackDone && (
            <CombatResultPanel state={state} act={act} />
          )}
          {state.screen === 'combat' && state.combat && !(state.combat.result && playbackDone) && (
            <div className="enemy-stage plates">
              {livingEnemies.map((enemy) => {
                const hp = shownEnemy[enemy.id] ?? enemy.hp;
                return (
                  <button
                    key={enemy.id}
                    type="button"
                    className={`enemy-plate${selectedTarget === enemy.id ? ' selected' : ''}${enemySpellId && spellAim(enemySpellId) === 'enemy' ? ' spell-target' : ''}`}
                    onClick={() => clickEnemy(enemy.id)}
                  >
                    <h3>
                      {enemy.name}
                      {enemySpellId && spellAim(enemySpellId) === 'enemy' ? <span className="target-inline">Spell target</span> : selectedTarget === enemy.id && <span className="target-inline">Target</span>}
                    </h3>
                    <div className="bar hp">
                      <span className="fill" style={{ width: `${(hp / Math.max(1, enemy.maxHp)) * 100}%` }} />
                      <span className="bl">HP</span>
                      <span className="bv">{hp} / {enemy.maxHp}</span>
                    </div>
                    <div className="weak">{weaknessLine(enemy.templateId)}</div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
        {state.screen !== 'dungeon' && <div className="row heading-bar">
          <span className="gold">
            Facing {facingName} · ({run?.x},{run?.y})
          </span>
          <span className="muted">
            {DUNGEON_NAME} · Floor {(run?.floorIndex ?? 0) + 1}
          </span>
          {run && partyLit(state) && (
            <span className={lightStepsLeft(run) <= activeLight(run).warningSteps ? 'light-warn' : 'gold'}>
              {activeLight(run).label} · {lightStepsLeft(run) === 0 ? 'last step' : lightStepCount(lightStepsLeft(run))}
              {run.lightKind === 'torch' && run.torchBearerId
                ? ` · ${partyMembers(state.party).find((member) => member.id === run.torchBearerId)?.name ?? 'Bearer'} holds it`
                : ' · light spells need no hand'}
            </span>
          )}
          {run && !partyLit(state) && (
            <span className="light-warn">Dark · −4 accuracy{state.screen === 'combat' ? ' in this fight' : ` · ${activeLight(run).viewDepth} tiles`}</span>
          )}
          {run && run.detectUntilStep >= run.steps && <span className="gold">Detect</span>}
        </div>}
        {state.screen === 'dungeon' && playMode === 'leader' && (() => {
          const hero = findMember(state.party, state.selectedCharacterId) ?? partyLeader(state.party);
          const main = hero ? equippedItem(hero, hero.equipment.mainHand) : undefined;
          const off = hero ? equippedItem(hero, hero.equipment.offHand) : undefined;
          return (
            <div className="leader-dock">
              <section className="explore-hero wood-panel">
                <div className="ex-portrait">{hero && <img src={portraitForCharacter(hero).src} alt="" />}</div>
                <div className="ex-details">
                  <div className="lead-inline">You lead</div>
                  <h1>{hero?.name ?? 'Hero'}</h1>
                  <div className="sub">{hero ? `${classLabel(hero)} · Level ${hero.level}` : ''}</div>
                  {hero && (
                    <div className="ex-bars">
                      <div className="vital-bar hp">
                        <span className="fill" style={{ width: `${(hero.hp / Math.max(1, hero.maxHp)) * 100}%` }} />
                        <span className="bl">HP</span>
                        <span className="bv">{hero.hp} / {hero.maxHp}</span>
                      </div>
                      {hero.maxMp > 0 ? (
                        <div className="vital-bar mp">
                          <span className="fill" style={{ width: `${(hero.mp / Math.max(1, hero.maxMp)) * 100}%` }} />
                          <span className="bl">MP</span>
                          <span className="bv">{hero.mp} / {hero.maxMp}</span>
                        </div>
                      ) : (
                        <div className="vital-bar mp"><span className="bl">MP</span><span className="bv">No mana</span></div>
                      )}
                    </div>
                  )}
                  <div className="ex-loadout">
                    <span>{main ? itemLabel(main) : 'Empty hand'}</span>
                    <span>{off ? itemLabel(off) : 'No off-hand'}</span>
                    <span>Pack {hero ? packSlotsUsed(hero) : 0} / {PACK_SLOTS}</span>
                  </div>
                  <div className="ex-status">
                    {hero && slotOf(state.party, hero.id) < 3 ? 'Front row' : 'Back row'}
                    {hero && partyLeader(state.party)?.id === hero.id ? ' · Leadership +1 accuracy' : ''}
                  </div>
                </div>
              </section>
              <section className="movement wood-panel">
                <div className="section-head"><h2>Move the party</h2><span>Arrow keys also work</span></div>
                <div className="move-content">
                  <div className="turn-controls">
                    <button className="move-btn" onClick={() => act({ type: 'TURN', dir: 'left' })}><span>Turn Left</span><kbd>Q</kbd></button>
                    <button className="move-btn" onClick={() => act({ type: 'TURN', dir: 'right' })}><span>Turn Right</span><kbd>E</kbd></button>
                  </div>
                  <div className="move-pad">
                    <div />
                    <button className="move-btn forward" onClick={() => act({ type: 'MOVE', dir: 'forward', now: now() })}><span>Forward</span><kbd>W</kbd></button>
                    <div />
                    <button className="move-btn" onClick={() => act({ type: 'MOVE', dir: 'strafeLeft', now: now() })}><span>Strafe Left</span><kbd>A</kbd></button>
                    <button className="move-btn" onClick={() => act({ type: 'MOVE', dir: 'back', now: now() })}><span>Back</span><kbd>S</kbd></button>
                    <button className="move-btn" onClick={() => act({ type: 'MOVE', dir: 'strafeRight', now: now() })}><span>Strafe Right</span><kbd>D</kbd></button>
                  </div>
                </div>
                <div className="leader-actions">
                  <button onClick={() => act({ type: 'SEARCH' })}>Search</button>
                  <button onClick={() => act({ type: 'DISARM', characterId: chosenDisarmer })}>Disarm</button>
                  <button onClick={() => act({ type: 'OPEN_CHEST' })}>Inspect chest</button>
                  <button onClick={() => setCampSetup(true)}>Camp</button>
                  {(() => {
                    const torch = partyMembers(state.party)
                      .filter((member) => !member.dead && member.hp > 0)
                      .flatMap((member) => member.inventory.map((item) => ({ member, item })))
                      .find((entry) => entry.item.templateId === 'con_torch');
                    if (!torch) return null;
                    return (
                      <button
                        onClick={() =>
                          act({
                            type: 'USE_ITEM',
                            characterId: torch.member.id,
                            instanceId: torch.item.instanceId,
                            targetId: torch.member.id,
                          })
                        }
                      >
                        Light Torch
                      </button>
                    );
                  })()}
                  {onTransition && !state.pendingTransition && (
                    <button className="primary" onClick={() => act({ type: 'REOPEN_TRANSITION' })}>
                      {standingTile === 'S' || standingTile === 'X' ? 'Climb to Hearthwatch' : standingTile === '<' ? 'Climb stairs' : 'Descend stairs'}
                    </button>
                  )}
                </div>
              </section>
            </div>
          );
        })()}
        {state.screen === 'dungeon' && playMode === 'party' && (() => {
          const hero = findMember(state.party, state.selectedCharacterId) ?? partyLeader(state.party);
          const main = hero ? equippedItem(hero, hero.equipment.mainHand) : undefined;
          const backup = hero ? oneHandedBackup(hero) : undefined;
          const off = hero ? equippedItem(hero, hero.equipment.offHand) : undefined;
          const nextXp = hero ? xpToReach(hero.level + 1) : 0;
          return (
            <div className="party-stack">
              <section className="party-hero wood-panel">
                <div className="ph-top">
                  <div className="ph-portrait">{hero && <img src={portraitForCharacter(hero).src} alt="" />}</div>
                  <div className="ph-details">
                    <div className="your-label">Your hero</div>
                    <h1>{hero?.name ?? 'Hero'}</h1>
                    <div className="sub">{hero ? `${classLabel(hero)} · Level ${hero.level}` : ''}</div>
                    {hero && (
                      <>
                        <div className="vital-bar hp">
                          <span className="fill" style={{ width: `${(hero.hp / Math.max(1, hero.maxHp)) * 100}%` }} />
                          <span className="bl">HP</span>
                          <span className="bv">{hero.hp} / {hero.maxHp}</span>
                        </div>
                        {hero.maxMp > 0 ? (
                          <div className="vital-bar mp">
                            <span className="fill" style={{ width: `${(hero.mp / Math.max(1, hero.maxMp)) * 100}%` }} />
                            <span className="bl">MP</span>
                            <span className="bv">{hero.mp} / {hero.maxMp}</span>
                          </div>
                        ) : (
                          <div className="vital-bar mp"><span className="bl">MP</span><span className="bv">No mana</span></div>
                        )}
                      </>
                    )}
                  </div>
                </div>
                {hero && (
                  <div className="xp">
                    <div>
                      <span>Experience · Level {hero.level}</span>
                      <b>{readyToTrain(hero) ? 'Ready to train' : `${hero.xp} / ${nextXp || hero.xp}`}</b>
                    </div>
                    <div className="xp-track"><i style={{ width: `${Math.min(100, nextXp ? (hero.xp / nextXp) * 100 : 100)}%` }} /></div>
                  </div>
                )}
                <div className="ph-gear">
                  <span>{main ? itemLabel(main) : 'Empty hand'}</span>
                  <span>{backup ? itemLabel(backup) : 'No backup'}</span>
                  <span>{off ? itemLabel(off) : 'No off-hand'}</span>
                  <span>Pack {hero ? packSlotsUsed(hero) : 0} / {PACK_SLOTS}</span>
                </div>
                <button className="sheet-btn" onClick={onOpenSheet}>Character sheet</button>
              </section>
              <PartyUtilities
                state={state}
                act={act}
                chosenDisarmer={chosenDisarmer}
                setDisarmWho={setDisarmWho}
                living={living}
                onCamp={() => setCampSetup(true)}
                onOpenSheet={onOpenSheet}
              />
            </div>
          );
        })()}
        {state.screen === 'dungeon' && <CompanyOrder state={state} act={act} />}
        {state.screen === 'camp' && state.camp && run && (
          <div className="panel">
            <h3>Camp</h3>
            <p>
              Resting… {state.camp.ticksDone}/{state.camp.ticksTotal}. Ambush risk{' '}
              {Math.round(
                watchedAmbushChance(
                  campAmbushChance(
                    run.floorIndex,
                    state.camp.ambushRolled
                      ? Math.max(0, run.consecutiveRestsOnFloor - 1)
                      : run.consecutiveRestsOnFloor,
                  ),
                  state.camp.watchId,
                ) * 100,
              )}
              % after consecutive rests on this floor.
              {state.camp.watchId
                ? ` ${partyMembers(state.party).find((member) => member.id === state.camp?.watchId)?.name ?? 'A companion'} is on watch and recovers less.`
                : ' No watch is posted, so everyone recovers fully.'}
            </p>
            <p className="muted">Camp is only for rooms. Fallen companions do not rise from rest. A revival prayer or a Stillwater Draught is needed, and the party can camp first to regain mana.</p>
            <div className="row field-train-row">
              {partyMembers(state.party).filter((member) => !member.mercRole && (readyToTrain(member) || member.fieldTrained)).map((member) => (
                <button
                  key={member.id}
                  className="primary"
                  disabled={!!member.fieldTrained}
                  onClick={() => act({ type: 'FIELD_TRAIN', characterId: member.id })}
                >
                  {member.fieldTrained ? `${member.name} field-trained` : `Field Train ${member.name}`}
                </button>
              ))}
            </div>
            <button onClick={() => act({ type: 'BREAK_CAMP' })}>Break Camp</button>
          </div>
        )}
        {state.screen === 'combat' && actor && (
          <BattleHero
            state={state}
            actor={actor}
            targetId={selectedTarget}
            remainMs={remainMs}
            timerSeconds={timerSeconds}
            timerPaused={timerPaused}
            showTimer={!!actingAlly && actingAlly.controller !== 'ai' && !holding && timerSeconds > 0}
          />
        )}
        {state.screen === 'combat' && state.combat && (
          <div
            className="panel combat-panel"
            onClick={() => {
              if (state.playbackSpeed === 'step' && holding) advanceBeat();
            }}
          >
            {state.combat.result && playbackDone ? (
              <p className="muted combat-result-note">
                {state.combat.result.kind === 'victory' ? 'The fight is won. Continue on the victory panel.' : 'The fight is lost.'}
              </p>
            ) : (
              <CombatOrders
                state={state}
                act={act}
                actor={actor}
                selectedTarget={selectedTarget}
                livingEnemies={livingEnemies.map((enemy) => ({ ...enemy, hp: shownEnemy[enemy.id] ?? enemy.hp }))}
                actingAlly={actingAlly}
                holding={holding}
                actionMessage={displayMessage}
                beat={beat}
                actorId={beat === 'idle' ? (heroWaiting ? state.combat.waitingActorId : state.combat.lastActorId) : currentEvent?.actorId ?? null}
                targetId={beat === 'target' || beat === 'result' ? currentEvent?.targetId ?? null : null}
                onAdvance={() => {
                  if (state.playbackSpeed === 'step' && holding) advanceBeat();
                }}
                allyPick={allyPick}
                setAllyPick={setAllyPick}
                enemySpellId={enemySpellId}
                setEnemySpellId={setEnemySpellId}
                spellTargetId={spellTargetId}
                spellNote={spellNote}
                setSpellNote={setSpellNote}
                beginCombatSpell={beginCombatSpell}
                onAttackEnemy={clickEnemy}
              />
            )}
          </div>
        )}
      </section>
      <aside className={`panel dungeon-side${state.screen === 'combat' ? ' journal' : ''}`}>
        {playMode === 'leader' && (
          <div className="parchment-map">
            <h3>Automap</h3>
            <p className="map-caption">
              {DUNGEON_NAME} · {(run?.floorIndex ?? 0) + 1} · Facing {facingName}
            </p>
            <div className="automap">
              <canvas ref={mapRef} width={256} height={256} />
            </div>
            <ul className="map-legend">
              <li><span className="glyph exit" /> Stairs up to Hearthwatch</li>
              <li><span className="glyph down" /> Stairs down</li>
              <li><span className="glyph up" /> Stairs up</li>
            </ul>
          </div>
        )}
        {state.screen === 'combat' && state.combat && (
          <>
            <div className="journal-title">
              <h3>Play-by-play</h3>
              <button onClick={() => act({ type: 'SET_COMBAT_DETAILS', show: !state.showCombatDetails })}>
                {state.showCombatDetails ? 'Hide dice' : 'Show dice'}
              </button>
            </div>
            <div className="log combat-log side-combat-log">
              <div className="muted">Newest first</div>
              {[...state.combat.log].reverse().map((line, i) => (
                <div key={`${state.combat!.log.length - i}-${line}`}>{line}</div>
              ))}
              {state.showCombatDetails &&
                [...state.combat.detailLog].reverse().map((line, i) => (
                  <div className="muted" key={`detail-${state.combat!.detailLog.length - i}-${line}`}>
                    {line}
                  </div>
                ))}
            </div>
          </>
        )}
        <PartyChatPanel
          state={state}
          act={act}
          chatText={chatText}
          setChatText={setChatText}
          quickReplies={playMode === 'party'}
        />
      </aside>
      {(state.pendingTransition || campSetup || allyPick || swapPick) && (
        <div className="confirm-modal" role="dialog" aria-modal="true">
          {state.pendingTransition && (
            <div className="transition-prompt panel">
              <p>{state.pendingTransition.description}</p>
              <h3>{state.pendingTransition.prompt}</h3>
              <div className="row">
                <button className="primary" onClick={() => act({ type: 'CONFIRM_TRANSITION', now: now() })}>
                  {state.pendingTransition.kind === 'exit' ? 'Climb to Hearthwatch' : 'Yes'}
                </button>
                <button onClick={() => act({ type: 'CANCEL_TRANSITION' })}>No</button>
              </div>
            </div>
          )}
          {campSetup && (
            <div className="panel camp-setup">
              <h3>Camp</h3>
              <p className="muted">
                Camp only in a room. A hallway is too narrow. You may post one living companion on watch. The watcher recovers less, and the ambush chance drops. A lone hero can rest with no watch.
              </p>
              {canCampHere(state) && <p className="light-warn">{canCampHere(state)}</p>}
              <div className="row">
                <button className={!watchId ? 'primary' : ''} onClick={() => setWatchId(null)}>No watch</button>
                {partyMembers(state.party).filter((member) => !member.dead && member.hp > 0).map((member) => (
                  <button key={member.id} className={watchId === member.id ? 'primary' : ''} onClick={() => setWatchId(member.id)}>
                    {member.name} watches
                  </button>
                ))}
              </div>
              <div className="row">
                <button
                  className="primary"
                  disabled={!!canCampHere(state)}
                  onClick={() => {
                    act({ type: 'START_CAMP', watchId });
                    setCampSetup(false);
                  }}
                >
                  Make Camp
                </button>
                <button onClick={() => setCampSetup(false)}>Cancel</button>
              </div>
            </div>
          )}
          {allyPick && (
            <div className="target-prompt panel">
              <strong>{allyPick.prompt}</strong>
              <span className="muted">Click a party card or press its slot number. Esc or Cancel goes back.</span>
              <button onClick={() => { setAllyPick(null); setEnemySpellId(null); setSpellTargetId(null); }}>Cancel</button>
            </div>
          )}
          {swapPick && (
            <div className="target-prompt panel">
              <strong>
                {SPELLS[swapPick.spellId]?.name ?? 'Swap'}: {swapPick.slotA == null ? 'choose the first slot' : `slot ${swapPick.slotA + 1} chosen. Choose the second slot`}. Needs two slots.
              </strong>
              <span className="muted">Press a slot number from 1 to 6, or use the buttons. Esc cancels.</span>
              <div className="row">
                {Array.from({ length: 6 }).map((_, index) => (
                  <button
                    key={index}
                    disabled={swapPick.slotA === index}
                    onClick={() => {
                      if (swapPick.slotA == null) setSwapPick({ ...swapPick, slotA: index });
                      else if (swapPick.slotA !== index) {
                        if (swapPick.source === 'combat') {
                          act({ type: 'COMBAT_CAST', spellId: swapPick.spellId, targetId: swapPick.casterId, slotA: swapPick.slotA, slotB: index });
                        } else {
                          act({ type: 'CAST_EXPLORE', casterId: swapPick.casterId, spellId: swapPick.spellId, targetId: swapPick.casterId, slotA: swapPick.slotA, slotB: index });
                        }
                        setSwapPick(null);
                      }
                    }}
                  >
                    {index + 1}. {state.party[index]?.name ?? 'Empty'}
                  </button>
                ))}
              </div>
              <button onClick={() => setSwapPick(null)}>Cancel</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function PartyChatPanel({
  state,
  act,
  chatText,
  setChatText,
  quickReplies = false,
}: {
  state: GameState;
  act: (a: GameAction) => void;
  chatText: string;
  setChatText: (text: string) => void;
  quickReplies?: boolean;
}) {
  const casters = partyMembers(state.party).filter(
    (member) => !isFallen(member) && member.knownSpellIds.includes('mag_identify') && member.mp >= 3,
  );
  return (
    <div className="party-chat">
      <h3>Party chat</h3>
      <div className="chat-log">
        {(state.partyChat ?? []).length === 0 && <p className="muted">Notes and quick replies stay with the company.</p>}
        {[...(state.partyChat ?? [])].reverse().map((message) => {
          const speaker = partyMembers(state.party).find((member) => member.name === message.fromName);
          return (
          <div key={message.id} className={`chat-line ${message.kind}`}>
            {speaker ? <img src={portraitForCharacter(speaker).src} alt="" /> : <span className="chat-avatar" aria-hidden="true" />}
            <div className="chat-body">
            <strong>{message.fromName}</strong> {message.text}
            {message.offer === 'light' && message.offerOpen && (
              <span className="row">
                <button className="primary" onClick={() => act({ type: 'ANSWER_LIGHT_OFFER', accept: true, offerId: message.offerId ?? message.id })}>Yes</button>
                <button onClick={() => act({ type: 'ANSWER_LIGHT_OFFER', accept: false, offerId: message.offerId ?? message.id })}>No</button>
              </span>
            )}
            {message.offer === 'light' && !message.offerOpen && message.resolved && (
              <div className="offer-resolved">{message.resolved}</div>
            )}
            {(message.offer === 'heal' || message.offer === 'cure') && message.offerOpen && (
              <span className="row">
                <button className="primary" onClick={() => act({ type: 'ANSWER_CARE_OFFER', accept: true, offerId: message.offerId ?? message.id })}>Yes</button>
                <button onClick={() => act({ type: 'ANSWER_CARE_OFFER', accept: false, offerId: message.offerId ?? message.id })}>No</button>
              </span>
            )}
            {(message.offer === 'heal' || message.offer === 'cure') && !message.offerOpen && message.resolved && (
              <div className="offer-resolved">{message.resolved}</div>
            )}
            {message.offer === 'read' && message.offerOpen && (
              <span className="row">
                <button className="primary" onClick={() => act({ type: 'ANSWER_READ_OFFER', accept: true, offerId: message.offerId ?? message.id })}>Yes</button>
                <button onClick={() => act({ type: 'ANSWER_READ_OFFER', accept: false, offerId: message.offerId ?? message.id })}>No</button>
              </span>
            )}
            {message.offer === 'read' && !message.offerOpen && message.resolved && (
              <div className="offer-resolved">{message.resolved}</div>
            )}
            {message.offer === 'drink' && message.offerOpen && (
              <span className="row">
                <button className="primary" onClick={() => act({ type: 'ANSWER_DRINK_OFFER', accept: true, offerId: message.offerId ?? message.id })}>Yes</button>
                <button onClick={() => act({ type: 'ANSWER_DRINK_OFFER', accept: false, offerId: message.offerId ?? message.id })}>No</button>
              </span>
            )}
            {message.offer === 'drink' && !message.offerOpen && message.resolved && (
              <div className="offer-resolved">{message.resolved}</div>
            )}
            {message.offer === 'torch' && message.offerOpen && (
              <span className="row">
                <button className="primary" onClick={() => act({ type: 'ANSWER_TORCH_OFFER', accept: true })}>Light the next torch</button>
                <button onClick={() => act({ type: 'ANSWER_TORCH_OFFER', accept: false })}>Not yet</button>
              </span>
            )}
            {message.offer === 'identify' && message.offerOpen && (
              <span className="row">
                {casters.map((caster) => (
                  <button key={caster.id} className="primary" onClick={() => act({ type: 'ACCEPT_IDENTIFY', casterId: caster.id })}>
                    {caster.name} identifies
                  </button>
                ))}
                <button onClick={() => act({ type: 'DECLINE_IDENTIFY' })}>Set aside</button>
              </span>
            )}
            </div>
          </div>
          );
        })}
      </div>
      {quickReplies && (
        <div className="quick-replies">
          {['Wait here', "I'm ready", 'Need healing'].map((line) => (
            <button key={line} onClick={() => act({ type: 'SEND_CHAT', text: line })}>{line}</button>
          ))}
        </div>
      )}
      <form
        className="chat-form"
        onSubmit={(event) => {
          event.preventDefault();
          act({ type: 'SEND_CHAT', text: chatText });
          setChatText('');
        }}
      >
        <input value={chatText} onChange={(e) => setChatText(e.target.value)} placeholder="Message the party…" />
        <button type="submit">Send</button>
      </form>
      {quickReplies && <div className="chat-help">Only your party can read these messages.</div>}
    </div>
  );
}

function PartyUtilities({
  state,
  act,
  chosenDisarmer,
  setDisarmWho,
  living,
  onCamp,
  onOpenSheet,
}: {
  state: GameState;
  act: (a: GameAction) => void;
  chosenDisarmer: string;
  setDisarmWho: (id: string) => void;
  living: Character[];
  onCamp: () => void;
  onOpenSheet: () => void;
}) {
  const lightCaster = living.find((member) => member.knownSpellIds.includes('mag_light') && member.mp >= (SPELLS.mag_light?.manaCost ?? 2));
  const torch = living.flatMap((member) => member.inventory.map((item) => ({ member, item }))).find((entry) => entry.item.templateId === 'con_torch');
  const mercs = living.filter((member) => member.controller === 'ai');
  const hero = findMember(state.party, state.selectedCharacterId) ?? partyLeader(state.party);
  const bearer = living.find((member) => member.id === state.dungeon?.torchBearerId);
  const [disarmOpen, setDisarmOpen] = useState(false);
  const tiles: { key: string; title: string; sub: string; className?: string; disabled?: boolean; onClick: () => void }[] = [
    {
      key: 'light',
      title: 'Cast Light',
      sub: lightCaster ? `Light the corridor · ${SPELLS.mag_light?.manaCost ?? 2} MP` : 'No caster ready',
      disabled: !lightCaster,
      onClick: () => lightCaster && act({ type: 'CAST_EXPLORE', casterId: lightCaster.id, spellId: 'mag_light' }),
    },
    {
      key: 'torch',
      title: 'Light / Pass Torch',
      sub: bearer && state.dungeon?.lightKind === 'torch' ? `${bearer.name} holds the torch` : 'Light or pass a torch',
      disabled: !torch && state.dungeon?.lightKind !== 'torch',
      onClick: () => {
        if (state.dungeon?.lightKind === 'torch') {
          const next = living.find((member) => member.id !== state.dungeon?.torchBearerId);
          if (next) act({ type: 'SET_TORCH_BEARER', characterId: next.id });
          return;
        }
        if (torch) act({ type: 'USE_ITEM', characterId: torch.member.id, instanceId: torch.item.instanceId, targetId: torch.member.id });
      },
    },
    { key: 'search', title: 'Search', sub: 'Look for traps and secrets', onClick: () => act({ type: 'SEARCH' }) },
    {
      key: 'disarm',
      title: 'Disarm',
      sub: 'Choose who disarms',
      className: 'attention',
      onClick: () => setDisarmOpen((open) => !open),
    },
    { key: 'chest', title: 'Open Chest', sub: 'Inspect the coffer', className: 'warning', onClick: () => act({ type: 'OPEN_CHEST' }) },
    { key: 'camp', title: 'Camp', sub: 'Rest with the party', onClick: onCamp },
    { key: 'item', title: 'Use Item', sub: 'Potions and packed gear', onClick: onOpenSheet },
    { key: 'trade', title: 'Trade', sub: 'Visible gear on this mission', onClick: onOpenSheet },
    {
      key: 'train',
      title: 'Field Train',
      sub: hero && readyToTrain(hero) ? `Ready to reach level ${hero.level + 1}` : 'Train at camp',
      className: hero && readyToTrain(hero) ? 'ready' : '',
      onClick: onCamp,
    },
  ];
  return (
    <div className="party-actions">
      <section className="utilities wood-panel">
        <div className="section-head">
          <h2>What will {hero?.name ?? 'the hero'} do?</h2>
          <span>Act while the leader moves</span>
        </div>
        <div className="utility-grid">
          {tiles.map((tile) => (
            <button key={tile.key} className={`utility ${tile.className ?? ''}`} disabled={tile.disabled} onClick={tile.onClick}>
              <span className="utility-text">
                <b>{tile.title}</b>
                <small>{tile.sub}</small>
              </span>
            </button>
          ))}
          {disarmOpen && (
            <div className="disarm-picker">
              <strong>Who disarms?</strong>
              {living.map((member) => (
                <button
                  key={member.id}
                  className={chosenDisarmer === member.id ? 'primary' : ''}
                  onClick={() => {
                    setDisarmWho(member.id);
                    act({ type: 'DISARM', characterId: member.id });
                    setDisarmOpen(false);
                  }}
                >
                  {member.name}
                </button>
              ))}
              <button onClick={() => setDisarmOpen(false)}>Cancel</button>
            </div>
          )}
        </div>
        <p className="training-note"><b>Field Train:</b> gain 75% of the new HP now. Finish training in town to clear the temporary penalty.</p>
      </section>
      {mercs.length > 0 && (
        <section className="merc-panel wood-panel">
          <h3>Mercenary orders</h3>
          {mercs.map((merc) => (
            <div key={merc.id} className="merc-orders">
              <span>{merc.name}</span>
              {merc.knownSpellIds.filter((id) => SPELLS[id]?.allowInExploration).map((spellId) => (
                <button key={spellId} onClick={() => act({ type: 'ORDER_MERC_SPELL', casterId: merc.id, spellId })}>
                  Order {SPELLS[spellId]?.name ?? spellId}
                </button>
              ))}
              {merc.knownSpellIds.some((id) => SPELLS[id]?.effects.some((effect) => effect.type === 'light')) && (
                <label>
                  <input
                    type="checkbox"
                    checked={!!merc.autoCastLight}
                    onChange={(e) => act({ type: 'SET_AUTO_LIGHT', characterId: merc.id, enabled: e.target.checked })}
                  />
                  Auto-light when dark
                </label>
              )}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

function CompanyOrder({ state, act }: { state: GameState; act: (a: GameAction) => void }) {
  const run = state.dungeon;
  if (!run) return null;
  const bearer = partyMembers(state.party).find((member) => member.id === run.torchBearerId);
  return (
    <div className="company-order panel">
      <div className="row">
        <span className="muted">Torch</span>
        {partyMembers(state.party).filter((member) => !member.dead && member.hp > 0).map((member) => (
          <button key={member.id} className={run.torchBearerId === member.id ? 'primary' : ''} onClick={() => act({ type: 'SET_TORCH_BEARER', characterId: member.id })}>
            {member.name}
          </button>
        ))}
        {!bearer && <span className="muted">no torch</span>}
      </div>
    </div>
  );
}

function BattleHero({
  state,
  actor,
  targetId,
  remainMs,
  timerSeconds,
  timerPaused,
  showTimer,
}: {
  state: GameState;
  actor: Character;
  targetId: string | undefined;
  remainMs: number;
  timerSeconds: number;
  timerPaused: boolean;
  showTimer: boolean;
}) {
  const target = state.combat?.enemies.find((enemy) => enemy.id === targetId);
  const main = equippedItem(actor, actor.equipment.mainHand);
  const backup = oneHandedBackup(actor) ?? undefined;
  const off = equippedItem(actor, actor.equipment.offHand);
  const quick = actor.inventory
    .filter((item) => resolveItem(item).usableInCombat && item.instanceId !== actor.equipment.mainHand && item.instanceId !== actor.equipment.offHand)
    .slice(0, 2);
  const slots: { label: string; item?: ItemInstance; detail: string }[] = [
    { label: 'Main hand', item: main, detail: main ? itemLabel(main) : 'Empty' },
    { label: 'Backup', item: backup, detail: backup ? itemLabel(backup) : 'Empty' },
    { label: 'Off-hand', item: off, detail: off ? itemLabel(off) : 'Empty' },
    { label: 'Quick item', item: quick[0], detail: quick[0] ? itemLabel(quick[0]) : 'Empty' },
    { label: 'Quick item', item: quick[1], detail: quick[1] ? itemLabel(quick[1]) : 'Empty' },
  ];
  const remainSec = Math.ceil(remainMs / 1000);
  const front = slotOf(state.party, actor.id) < 3;
  return (
    <section className="battle-hero wood-panel">
      <div className="hero-main">
        <div className="hero-portrait">
          <img src={portraitForCharacter(actor).src} alt="" />
          <div className="you">Your hero</div>
        </div>
        <div className="hero-details">
          <div className="identity">
            <div>
              <h1>{actor.name}</h1>
              <div className="sub">{classLabel(actor)} · Level {actor.level}</div>
            </div>
            {showTimer && (
              <div className={`timer${remainSec <= 10 ? ' warn' : ''}${remainMs > Math.max(0, timerSeconds * 1000 - 1200) ? ' pulse' : ''}`}>
                <div className="timer-line">{timerPaused ? 'Timer paused' : remainSec <= 10 ? `Hurry · ${remainSec}s` : `Your turn · ${remainSec}s`}</div>
                <div className="timer-track">
                  <i style={{ width: `${Math.max(0, Math.min(100, (remainMs / Math.max(1, timerSeconds * 1000)) * 100))}%` }} />
                </div>
              </div>
            )}
          </div>
          <div className="hero-vitals">
            <div className="vital-bar hp">
              <span className="fill" style={{ width: `${(actor.hp / Math.max(1, actor.maxHp)) * 100}%` }} />
              <span className="bl">HP</span>
              <span className="bv">{actor.hp} / {actor.maxHp}</span>
            </div>
            {actor.maxMp > 0 ? (
              <div className="vital-bar mp">
                <span className="fill" style={{ width: `${(actor.mp / Math.max(1, actor.maxMp)) * 100}%` }} />
                <span className="bl">MP</span>
                <span className="bv">{actor.mp} / {actor.maxMp}</span>
              </div>
            ) : (
              <div className="vital-bar mp"><span className="bl">MP</span><span className="bv">No mana</span></div>
            )}
          </div>
          <div className="status">
            <span className="chip">{front ? 'Front row' : 'Back row'}</span>
            {partyLeader(state.party)?.id === actor.id && <span className="chip good">Leadership +1 accuracy</span>}
            {actor.statuses.map((status) => (
              <span key={status.id} className="chip">{status.id}</span>
            ))}
            {isEncumbered(actor) && <span className="chip">Encumbered</span>}
            {ammoLabel(actor) && <span className="chip">{ammoLabel(actor)}</span>}
          </div>
          <div className="loadout">
            {slots.map((slot, index) => {
              const strong = gearStrongAgainst(slot.item, target?.templateId);
              return (
                <div key={`${slot.label}-${index}`} className={`slot${strong ? ' strong' : ''}`}>
                  <div className="slot-label">{slot.label}</div>
                  <div className="item-name">{slot.detail}</div>
                  {strong ? <div className="badge">Strong vs this foe</div> : <div className="item-detail">{slot.item ? 'Ready' : '—'}</div>}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}

function CombatOrders({
  state,
  act,
  actor,
  selectedTarget,
  livingEnemies,
  actingAlly,
  holding,
  actionMessage,
  beat,
  actorId,
  targetId,
  onAdvance,
  allyPick,
  setAllyPick,
  enemySpellId,
  setEnemySpellId,
  spellTargetId,
  spellNote,
  setSpellNote,
  beginCombatSpell,
  onAttackEnemy,
}: {
  state: GameState;
  act: (a: GameAction) => void;
  actor: Character | null | undefined;
  selectedTarget: string | undefined;
  livingEnemies: { id: string; name: string; hp: number; maxHp: number }[];
  actingAlly: Character | null | undefined;
  holding: boolean;
  actionMessage: string;
  beat: 'idle' | 'open' | 'announce' | 'target' | 'result';
  actorId: string | null;
  targetId: string | null;
  onAdvance: () => void;
  allyPick: AllyPick | null;
  setAllyPick: (pick: AllyPick | null) => void;
  enemySpellId: string | null;
  setEnemySpellId: (id: string | null) => void;
  spellTargetId: string | null;
  spellNote: string | null;
  setSpellNote: (note: string | null) => void;
  beginCombatSpell: (spellId: string) => void;
  onAttackEnemy: (id: string) => void;
}) {
  const combat = state.combat!;
  const canAct = !!actor && !!actingAlly && actingAlly.controller !== 'ai' && actor.id === actingAlly.id && !holding;
  const [panel, setPanel] = useState<'none' | 'spells' | 'items' | 'arts'>('none');
  const beginSpell = (spellId: string) => {
    setPanel('none');
    beginCombatSpell(spellId);
  };
  const attackerId = actorId;
  const markedTargetId = targetId;
  const slot = actor ? slotOf(state.party, actor.id) : -1;
  const strikeReason = actor && slot >= 0 ? strikeBlockReason(actor, slot, combat.space ?? 'room') : null;
  const canStrike = !!actor && slot >= 0 && canStrikeFromSlot(actor, slot, combat.space ?? 'room');
  const noArrows = !!actor && bowNeedsArrows(actor);
  return (
    <>
      <p className="action-message" onClick={onAdvance}>
        {combat.space === 'hallway' ? 'Hallway' : 'Room'}
        {beat !== 'idle' ? ` · ${beat === 'open' ? 'Encounter' : beat === 'announce' ? 'Actor' : beat === 'target' ? 'Target' : 'Result'}` : ''}
        {' · '}
        {actionMessage || combat.banner}
        {state.playbackSpeed === 'step' && holding ? ' · Press Space or click to continue.' : ''}
      </p>
      {actor && fightAccuracyNotes(state, actor).length > 0 && (
        <p className="light-warn">{fightAccuracyNotes(state, actor).join(' · ')}</p>
      )}
      {canAct && strikeReason && <p className="muted">{strikeReason}</p>}
      {spellNote && <p className="light-warn spell-note">{spellNote}</p>}
      {enemySpellId && spellAim(enemySpellId) === 'enemy' && (
        <div className="target-prompt inline spell-banner">
          <strong>{SPELLS[enemySpellId]?.name ?? 'Spell'}: choose a target</strong>
          <span className="muted">Click a foe. Esc or Cancel goes back.</span>
          <button onClick={() => { setEnemySpellId(null); setSpellNote(null); }}>Cancel</button>
        </div>
      )}
      <div className="enemy-picks" hidden>
        {livingEnemies.map((e) => (
          <button
            key={e.id}
            className={`${selectedTarget === e.id ? 'primary selected-foe' : ''} ${attackerId === e.id ? 'attacker' : ''} ${markedTargetId === e.id ? 'targeted-foe' : ''}`}
            onClick={() => onAttackEnemy(e.id)}
          >
            {e.name} {e.hp}/{e.maxHp}
          </button>
        ))}
      </div>
      {canAct && actor && (
        <nav className="actions">
          <button
            className="action-tile primary"
            disabled={!enemySpellId && (!selectedTarget || !canStrike || noArrows)}
            onClick={() => {
              if (enemySpellId) {
                if (spellTargetId) {
                  act({ type: 'COMBAT_CAST', spellId: enemySpellId, targetId: spellTargetId });
                  setEnemySpellId(null);
                  return;
                }
                setSpellNote(`${SPELLS[enemySpellId]?.name ?? 'Spell'} is selected. Choose a target, or Cancel.`);
                return;
              }
              if (selectedTarget) act({ type: 'COMBAT_ATTACK', targetId: selectedTarget });
            }}
          >
            <span className="key">1</span>
            <span className="act-name">Attack</span>
            <span className="act-sub">{enemySpellId ? 'Spell selected' : noArrows ? 'No arrows' : equippedItem(actor, actor.equipment.mainHand) ? itemLabel(equippedItem(actor, actor.equipment.mainHand)!) : 'Unarmed'}</span>
          </button>
          <button className={`action-tile${panel === 'arts' ? ' active' : ''}`} onClick={() => setPanel(panel === 'arts' ? 'none' : 'arts')}>
            <span className="key">2</span>
            <span className="act-name">Art</span>
            <span className="act-sub">{abilitiesFor(actor.baseClass, actor.level, actor.lockedArtIds).length || 'None'}</span>
          </button>
          <button className={`action-tile${panel === 'spells' || enemySpellId ? ' active' : ''}`} onClick={() => setPanel(panel === 'spells' ? 'none' : 'spells')}>
            <span className="key">3</span>
            <span className="act-name">{enemySpellId ? SPELLS[enemySpellId]?.name ?? 'Spells' : 'Spells'}</span>
            <span className="act-sub">{enemySpellId ? 'Selected' : actor.maxMp > 0 ? `${actor.mp} MP` : 'None'}</span>
          </button>
          <button className={`action-tile${panel === 'items' ? ' active' : ''}`} onClick={() => setPanel(panel === 'items' ? 'none' : 'items')}>
            <span className="key">4</span>
            <span className="act-name">Item</span>
            <span className="act-sub">Pack {packSlotsUsed(actor)} / {PACK_SLOTS}</span>
          </button>
          <button className="action-tile" onClick={() => act({ type: 'COMBAT_BACKUP' })}>
            <span className="key">5</span>
            <span className="act-name">Swap Weapon (½ turn)</span>
            <span className="act-sub">{oneHandedBackup(actor) ? itemLabel(oneHandedBackup(actor)!) : 'No backup'}</span>
          </button>
          <button className="action-tile" onClick={() => act({ type: 'COMBAT_DEFEND' })}>
            <span className="key">6</span>
            <span className="act-name">Defend</span>
            <span className="act-sub">Hold the line</span>
          </button>
          <button className="action-tile" onClick={() => act({ type: 'COMBAT_FLEE' })} disabled={!combat.canFlee || combat.fleeAttemptedRound === combat.round}>
            <span className="key">7</span>
            <span className="act-name">Flee</span>
            <span className="act-sub">Leave battle</span>
          </button>
        </nav>
      )}
      {canAct && actor && panel === 'arts' && (
        <div className="action-extra">
          {abilitiesFor(actor.baseClass, actor.level, actor.lockedArtIds).length === 0 && <span className="muted">No arts ready.</span>}
          {abilitiesFor(actor.baseClass, actor.level, actor.lockedArtIds).map((ability) => {
            const used = combat.abilityUses?.[`${actor.id}:${ability.id}`] ?? 0;
            const left = Math.max(0, ability.usesPerFight - used);
            const blocked = martialAbilityBlockReason(state, actor, ability.id);
            return (
              <button
                key={ability.id}
                disabled={!!blocked}
                title={blocked ?? abilityEffectText(ability, actor.level)}
                onClick={() => act({ type: 'COMBAT_ABILITY', abilityId: ability.id, targetId: selectedTarget ?? undefined })}
              >
                {ability.name} ({left})
              </button>
            );
          })}
        </div>
      )}
      {canAct && actor && state.dungeon?.lightKind === 'torch' && (
        <div className="combat-actions">
          <span className="muted">Pass the torch (costs this turn):</span>
          {partyMembers(state.party).filter((member) => !member.dead && member.hp > 0 && member.id !== state.dungeon?.torchBearerId).map((member) => (
            <button key={member.id} onClick={() => act({ type: 'COMBAT_PASS_TORCH', characterId: member.id })}>
              {member.name}
            </button>
          ))}
        </div>
      )}
      {canAct && actor && !allyPick && (
        <div className="quick-spells">
          {actor.combatQuickSlots.map((spellId, i) => {
            const blocked = spellId ? combatSpellBlock(state, actor, spellId) : 'Empty';
            const selected = !!spellId && enemySpellId === spellId;
            return (
              <button
                key={`quick-bar-${i}`}
                className={`quick-spell${selected ? ' selected' : ''}`}
                disabled={!spellId}
                title={blocked ?? SPELLS[spellId ?? '']?.name ?? 'Quick spell'}
                onClick={() => {
                  if (!spellId) return;
                  if (blocked) {
                    setSpellNote(`${SPELLS[spellId]?.name ?? 'Spell'}: ${blocked}.`);
                    return;
                  }
                  beginSpell(spellId);
                }}
              >
                {i + 1}. {spellId ? SPELLS[spellId]?.name ?? spellId : '—'}
                {selected ? ' · Selected' : blocked && spellId ? ` · ${blocked}` : ''}
              </button>
            );
          })}
        </div>
      )}
      {canAct && actor && panel === 'spells' && !enemySpellId && (
        <div className="spellbook-panel">
          <h3>Spells</h3>
          <p>Choose a spell to start the cast. {actor.name} · {actor.mp} / {actor.maxMp} MP</p>
          {actor.knownSpellIds.filter((spellId) => SPELLS[spellId]?.allowInCombat).map((spellId) => {
            const spell = SPELLS[spellId];
            if (!spell) return null;
            const blocked = combatSpellBlock(state, actor, spellId);
            return (
              <button
                key={spellId}
                className={`spell-row${blocked ? ' unavailable' : ''}${enemySpellId === spellId ? ' selected' : ''}`}
                onClick={() => beginSpell(spellId)}
              >
                <span><b>{spell.name}</b><span> {spell.description}</span></span>
                <span>{spell.manaCost} MP</span>
                {blocked && <em>{blocked}</em>}
              </button>
            );
          })}
          <div className="action-extra">
            {actor.combatQuickSlots.map((spellId, i) => {
              const blocked = spellId ? combatSpellBlock(state, actor, spellId) : 'Empty';
              return (
                <button
                  key={`quick-${i}`}
                  disabled={!spellId}
                  onClick={() => spellId && beginSpell(spellId)}
                >
                  {i + 1}. {spellId ? SPELLS[spellId]?.name ?? spellId : '—'}{blocked && spellId ? ` · ${blocked}` : ''}
                </button>
              );
            })}
            <button onClick={() => setPanel('none')}>Back</button>
          </div>
        </div>
      )}
      {canAct && actor && panel === 'items' && (
        <div className="combat-actions">
          {actor.inventory.filter((i) => resolveItem(i).usableInCombat).length === 0 && <span className="muted">No usable items.</span>}
          {actor.inventory
            .filter((i) => resolveItem(i).usableInCombat)
            .map((i) => (
              <button
                key={i.instanceId}
                onClick={() =>
                  setAllyPick({
                    source: 'combat-item',
                    instanceId: i.instanceId,
                    prompt: `Choose who receives ${itemLabel(i)}`,
                    heal: !!resolveItem(i).healAmount,
                  })
                }
              >
                {itemLabel(i)}
              </button>
            ))}
        </div>
      )}
    </>
  );
}

function CombatResultPanel({
  state,
  act,
}: {
  state: GameState;
  act: (action: GameAction) => void;
}) {
  const result = state.combat?.result;
  if (!result) return null;
  const victory = result.kind === 'victory';
  const spoils = victory ? victorySpoilsView(state) : null;
  const art = spoils?.coffer ? chestArtUrl('coffer') : chestArtUrl('chest');
  return (
    <div className={`combat-result-panel${victory ? '' : ' defeat'}`} role="dialog" aria-label={victory ? 'Victory' : 'Defeat'}>
      <h2>{victory ? 'Victory' : 'Defeat'}</h2>
      {victory && spoils ? (
        <>
          <p className="result-foes">{result.fallenEnemies.join(', ') || 'The foe'} defeated.</p>
          <p className="result-xp">{result.xpEach} XP each</p>
          {(state.combat?.log ?? []).filter((line) => / recovers \d+ arrows?\./.test(line)).map((line) => (
            <p key={line} className="result-recover">{line}</p>
          ))}
          <div className="result-spoils">
            {art && <img src={art} alt="" />}
            <div>
              <b>{spoils.coffer ? 'A coffer was left behind' : 'A purse can be counted'}</b>
            </div>
          </div>
        </>
      ) : (
        <p>
          {partyLeader(state.party)?.name ?? 'The hero'} is still fallen, or the whole company has fallen. The expedition ends, and the hero is carried back to Hearthwatch. Gold and loot found on this expedition are lost. Experience stays.
        </p>
      )}
      {result.fallenAllies.length > 0 && (
        <p className="result-fallen">
          Fallen: {result.fallenAllies.join(', ')}. Revive them with a Stillwater Draught or Kindle the Fallen.
        </p>
      )}
      <button className="primary result-continue" onClick={() => act({ type: 'ACK_COMBAT' })}>
        {victory && spoils ? spoils.action : 'Continue'}
      </button>
    </div>
  );
}

function OptionsPanel({
  state,
  act,
  onClose,
}: {
  state: GameState;
  act: (a: GameAction) => void;
  onClose: () => void;
}) {
  return (
    <div className="overlay">
      <div className="overlay-card panel">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2>Options</h2>
          <button onClick={onClose}>Close</button>
        </div>
        <div className="mode-picker">
          <p className="muted">Turn timer</p>
          {[0, 15, 25, 40].map((seconds) => (
            <button
              key={seconds}
              className={state.turnTimerSeconds === seconds ? 'primary' : ''}
              onClick={() => act({ type: 'SET_TURN_TIMER', seconds })}
            >
              {seconds === 0 ? 'Off' : `${seconds}s`}
            </button>
          ))}
        </div>
        <p className="muted">Each companion has this long to act. If the clock runs out, a chosen spell with a picked target is cast. Otherwise they make a basic attack. The timer pauses while Party or Options is open. The Spell Book keeps the clock running.</p>
        <div className="mode-picker">
          <p className="muted">Combat playback</p>
          <button className={state.playbackSpeed === 'normal' ? 'primary' : ''} onClick={() => act({ type: 'SET_PLAYBACK_SPEED', speed: 'normal' })}>
            Normal
          </button>
          <button className={state.playbackSpeed === 'fast' ? 'primary' : ''} onClick={() => act({ type: 'SET_PLAYBACK_SPEED', speed: 'fast' })}>
            Fast
          </button>
          <button className={state.playbackSpeed === 'step' ? 'primary' : ''} onClick={() => act({ type: 'SET_PLAYBACK_SPEED', speed: 'step' })}>
            Step by step
          </button>
        </div>
        <p className="muted">Normal play is about 1.9 seconds an action: the actor, then the target, then the result. Fast is under a second. Step by step waits for Space or a click. The turn timer starts after playback finishes.</p>
        <div className="mode-picker">
          <p className="muted">Motion</p>
          <button className={!state.reduceMotion ? 'primary' : ''} onClick={() => act({ type: 'SET_REDUCE_MOTION', enabled: false })}>
            Full motion
          </button>
          <button className={state.reduceMotion ? 'primary' : ''} onClick={() => act({ type: 'SET_REDUCE_MOTION', enabled: true })}>
            Reduce motion
          </button>
        </div>
        <p className="muted">Reduce motion stops torch flicker and hit shake. A step never shakes the view. The system reduced-motion setting is followed even when Full motion is selected.</p>
        <div className="mode-picker">
          <p className="muted">Combat log</p>
          <button className={!state.showCombatDetails ? 'primary' : ''} onClick={() => act({ type: 'SET_COMBAT_DETAILS', show: false })}>
            Plain language
          </button>
          <button className={state.showCombatDetails ? 'primary' : ''} onClick={() => act({ type: 'SET_COMBAT_DETAILS', show: true })}>
            Show dice
          </button>
        </div>
      </div>
    </div>
  );
}

function spellBlockReason(state: GameState, caster: Character, spellId: string): string | null {
  const spell = SPELLS[spellId];
  if (!spell) return 'Unknown spell';
  if (caster.dead || caster.hp <= 0) return 'Fallen';
  if (state.screen === 'combat') {
    return combatSpellBlock(state, caster, spellId);
  } else if (state.screen === 'dungeon') {
    if (!spell.allowInExploration) return 'Combat only';
    const readyAt = caster.utilityReadyAtStep[spellId] ?? 0;
    if (state.dungeon && state.dungeon.steps < readyAt) return `Settling · ${readyAt - state.dungeon.steps} steps`;
  } else {
    return 'Cast in the field';
  }
  if (caster.mp < spell.manaCost) return 'Not enough mana';
  if (spellId === 'mag_identify') {
    const unknown = partyMembers(state.party).some((member) => member.inventory.some((item) => !item.isIdentified));
    if (!unknown) return 'Nothing to identify';
  }
  return null;
}

function SpellBook({
  state,
  act,
  remainMs,
  timerSeconds,
  onClose,
  onCast,
}: {
  state: GameState;
  act: (a: GameAction) => void;
  remainMs: number;
  timerSeconds: number;
  onClose: () => void;
  onCast: (casterId: string, spellId: string) => void;
}) {
  const casters = partyMembers(state.party).filter((c) => c.knownSpellIds.length > 0);
  const actingId = state.screen === 'combat' ? state.combat?.waitingActorId : null;
  const preferredId =
    (actingId && casters.some((c) => c.id === actingId) && actingId) ||
    (state.selectedCharacterId && casters.some((c) => c.id === state.selectedCharacterId) ? state.selectedCharacterId : casters[0]?.id ?? '');
  const [casterId, setCasterId] = useState(preferredId);
  const caster = casters.find((c) => c.id === casterId) ?? casters[0];
  const knownTabs = SPELL_BOOK_TABS.filter((tab) =>
    caster?.knownSpellIds.some((id) => (tab.roles as readonly string[]).includes(SPELLS[id]?.role ?? '')),
  );
  const [role, setRole] = useState(knownTabs[0]?.id ?? 'Attack');
  const activeTab = knownTabs.find((tab) => tab.id === role) ?? knownTabs[0] ?? SPELL_BOOK_TABS[0];
  const rows = caster?.knownSpellIds.filter((id) => (activeTab.roles as readonly string[]).includes(SPELLS[id]?.role ?? '')) ?? [];
  const canAssign = state.screen !== 'combat';
  const remainSec = Math.ceil(remainMs / 1000);
  const showTimer = state.screen === 'combat' && timerSeconds > 0 && !!state.combat && !state.combat.result;
  return (
    <div className="overlay">
      <div className="overlay-card spell-book parchment-book">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div>
            <p className="sheet-kicker">Hearthwatch spell book</p>
            <h2>Spell Book</h2>
          </div>
          {showTimer && (
            <div className={`turn-timer book-timer${remainSec <= 5 ? ' urgent' : ''}`}>
              <span>{remainSec}s</span>
              <div className="turn-timer-bar">
                <span style={{ width: `${Math.max(0, Math.min(100, (remainMs / (timerSeconds * 1000)) * 100))}%` }} />
              </div>
            </div>
          )}
          <button onClick={onClose}>Close</button>
        </div>
        {casters.length === 0 && <p>No caster stands with the company.</p>}
        {caster && (
          <>
            <label>
              Caster
              <select value={caster.id} onChange={(e) => setCasterId(e.target.value)}>
                {casters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <p className="muted">
              {state.screen === 'combat'
                ? 'Quick slots 1–3 are the fast cast. Every other spell is chosen here. The clock keeps running.'
                : 'Choose a spell to cast it, or set the three quick slots below.'}
            </p>
            {canAssign ? (
              <div className="slot-assign">
                {(['combat', 'explore'] as const).map((mode) => (
                  <div key={mode}>
                    <h3>{mode === 'combat' ? 'Combat slots' : 'Exploration slots'}</h3>
                    {(mode === 'combat' ? caster.combatQuickSlots : caster.exploreQuickSlots).map((spellId, i) => (
                      <label key={`${mode}-${i}`}>
                        Slot {i + 1}
                        <select
                          value={spellId ?? ''}
                          onChange={(e) =>
                            act({
                              type: 'SET_QUICK_SLOT',
                              characterId: caster.id,
                              mode,
                              index: i as 0 | 1 | 2,
                              spellId: e.target.value || null,
                            })
                          }
                        >
                          <option value="">Empty</option>
                          {caster.knownSpellIds
                            .filter((id) => (mode === 'combat' ? SPELLS[id]?.allowInCombat : SPELLS[id]?.allowInExploration))
                            .map((id) => (
                              <option key={id} value={id}>
                                {SPELLS[id]?.name ?? id}
                              </option>
                            ))}
                        </select>
                      </label>
                    ))}
                  </div>
                ))}
              </div>
            ) : (
              <p className="muted">Quick slots can be changed outside combat.</p>
            )}
            <div className="spell-role-tabs">
              {SPELL_BOOK_TABS.map((tab) => {
                const count = caster.knownSpellIds.filter((id) => (tab.roles as readonly string[]).includes(SPELLS[id]?.role ?? '')).length;
                return (
                  <button
                    key={tab.id}
                    className={tab.id === activeTab.id ? 'primary' : ''}
                    disabled={count === 0}
                    onClick={() => setRole(tab.id)}
                  >
                    {tab.id}
                  </button>
                );
              })}
            </div>
            <div className="spell-book-list">
              <h3>{activeTab.id}</h3>
              {rows.length === 0 && <p className="muted">No spells in this section yet.</p>}
              {rows.map((id) => {
                const spell = SPELLS[id];
                const blocked = spellBlockReason(state, caster, id);
                return (
                  <button
                    key={id}
                    className={`spell-entry${blocked ? ' unavailable' : ''}`}
                    onClick={() => {
                      if (blocked) return;
                      onCast(caster.id, id);
                    }}
                  >
                    <strong>{spell?.name ?? id}</strong>
                    <span>
                      {spell?.manaCost ?? '—'} mana · {spell?.allowInCombat && spell.allowInExploration ? 'Combat and exploration' : spell?.allowInCombat ? 'Combat' : 'Exploration'}
                    </span>
                    <span>{spell?.description ?? ''}</span>
                    {blocked && <em>{blocked}</em>}
                  </button>
                );
              })}
              <p className="muted">
                Still to learn:{' '}
                {spellsForLearner(learnerOf(caster))
                  .filter((spell) => !caster.knownSpellIds.includes(spell.id))
                  .map((spell) => `${spell.name} (Lv ${spell.unlockLevel})`)
                  .join(', ') || 'none'}
              </p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function CharacterSheet({
  state,
  act,
  onClose,
  onOpenBook,
  onOpenItem,
}: {
  state: GameState;
  act: (a: GameAction) => void;
  onClose: () => void;
  onOpenBook: () => void;
  onOpenItem: (instanceId: string) => void;
}) {
  const members = partyMembers(state.party);
  const selected = findMember(state.party, state.selectedCharacterId) ?? members[0];
  const [giveTo, setGiveTo] = useState(members.find((c) => c.id !== selected?.id)?.id ?? '');
  if (!selected) return null;
  const slot = slotOfMember(state.party, selected.id);
  const nextXp = xpToReach(selected.level + 1);
  const canManage = state.screen === 'town' || state.screen === 'dungeon' || state.screen === 'camp';
  const onMission = state.screen === 'dungeon' || state.screen === 'camp';
  const partyKnowsSpells = members.some((member) => member.knownSpellIds.length > 0);
  const equipped = (slotName: 'mainHand' | 'offHand' | 'armor') => {
    const id = selected.equipment[slotName];
    return selected.inventory.find((i) => i.instanceId === id);
  };
  const hand = sheetHand(selected.sheetHand);
  const portrait = portraitForCharacter(selected);
  const [showAllPortraits, setShowAllPortraits] = useState(false);
  const portraitChoices = portraitChoicesFor(selected, showAllPortraits);
  return (
    <div className="overlay">
      <div className="overlay-card character-sheet parchment" style={{ ['--sheet-hand' as string]: hand.cssFamily }}>
        <div className="sheet-banner">
          <div>
            <p className="sheet-kicker">Hearthwatch field record</p>
            <h2>Character Sheet</h2>
          </div>
          <span className="sheet-ink">{state.gold} gp</span>
          {partyKnowsSpells && (
            <button className="primary" onClick={onOpenBook}>
              Spell Book
            </button>
          )}
          <button onClick={onClose}>Close</button>
        </div>
        <div className="row sheet-party">
          {members.map((c) => (
            <button key={c.id} className={c.id === selected.id ? 'primary' : ''} onClick={() => act({ type: 'SELECT_CHARACTER', characterId: c.id })}>
              {c.name}
            </button>
          ))}
        </div>
        <div className="sheet-columns">
          <div>
            <div className="sheet-head">
              <div className={`portrait-frame${selected.dead || selected.hp <= 0 ? ' fallen' : ''}`}>
                <img src={portrait.src} alt={`${selected.name} portrait`} />
              </div>
              <div className="sheet-identity">
                <div className="sheet-field">
                  <span>Name</span>
                  <span className="sheet-ink">{selected.name}</span>
                </div>
                <div className="sheet-field">
                  <span>Calling</span>
                  <span className="sheet-ink">{classLabel(selected)}</span>
                </div>
                <div className="sheet-meters">
                  <div className="sheet-field">
                    <span>Level</span>
                    <span className="sheet-ink">{selected.level}</span>
                  </div>
                  <div className="sheet-field">
                    <span>Experience</span>
                    <span className="sheet-ink">
                      {atLevelCap(selected.level) ? 'Max level' : `${selected.xp}/${nextXp}`}
                    </span>
                  </div>
                  <div className="sheet-field">
                    <span>Health</span>
                    <span className="sheet-ink">
                      {selected.hp}/{selected.maxHp}
                    </span>
                  </div>
                  <div className="sheet-field">
                    <span>Mana</span>
                    <span className="sheet-ink">
                      {selected.mp}/{selected.maxMp}
                    </span>
                  </div>
                  <div className="sheet-field">
                    <span>Accuracy</span>
                    <span className="sheet-ink">{Math.round(characterAccuracy(selected))}</span>
                  </div>
                  <div className="sheet-field">
                    <span>Defense</span>
                    <span className="sheet-ink">{characterDefense(selected, slot)}</span>
                  </div>
                </div>
              </div>
            </div>
            <div className="portrait-picks">
              <span>Portrait</span>
              <button type="button" className={showAllPortraits ? 'primary' : ''} onClick={() => setShowAllPortraits((open) => !open)}>
                Show all portraits
              </button>
              {portraitChoices.map((id) => {
                const choice = paintedPortrait(id) ?? portraitOf(id);
                return (
                  <button
                    key={choice.id}
                    className={choice.id === portrait.id ? 'primary' : ''}
                    title={choice.label}
                    onClick={() => act({ type: 'SET_PORTRAIT', characterId: selected.id, portraitId: choice.id })}
                  >
                    <img src={choice.src} alt={choice.label} />
                  </button>
                );
              })}
            </div>
            <label className="hand-pick">
              Hand
              <select
                value={hand.id}
                onChange={(e) => act({ type: 'SET_SHEET_HAND', characterId: selected.id, handId: e.target.value })}
              >
                {SHEET_HANDS.map((choice) => (
                  <option key={choice.id} value={choice.id}>
                    {choice.label}
                  </option>
                ))}
              </select>
            </label>
            <div className="stat-grid ink-boxes">
              {Object.entries(selected.attributes).map(([k, v]) => (
                <div key={k}>
                  <div className="stat-label">{k === 'faith' ? 'FAITH' : k.toUpperCase()}</div>
                  <strong className="sheet-ink">{v}</strong>
                </div>
              ))}
            </div>
            <div className="attr-help">
              {ATTR_KEYS.map((key) => (
                <p key={key} className="sheet-note">{ATTRIBUTE_HELP[key]}</p>
              ))}
            </div>
            <h3>Equipped</h3>
            {(['mainHand', 'offHand', 'armor'] as const).map((slotName) => {
              const item = equipped(slotName);
              return (
                <div className="menu-item" key={slotName}>
                  <span>
                    {slotName === 'mainHand' ? 'Main hand' : slotName === 'offHand' ? 'Off hand' : 'Armor'}:{' '}
                    {item ? (
                      <button type="button" className="item-open sheet-ink" onClick={() => onOpenItem(item.instanceId)}>
                        <ItemArt item={item} />
                        {itemLabel(item)}
                      </button>
                    ) : (
                      <span className="sheet-ink">—</span>
                    )}
                  </span>
                  {item && canManage && (
                    <button onClick={() => act({ type: 'UNEQUIP', characterId: selected.id, slot: slotName })}>Unequip</button>
                  )}
                </div>
              );
            })}
            <h3>Buffs and conditions</h3>
            {selected.activeMealBuff && <p className="sheet-ink">Tavern aftertaste: {selected.activeMealBuff.name}</p>}
            {selected.statuses.length === 0 && !selected.activeMealBuff && <p className="sheet-note">None marked.</p>}
            {selected.statuses.map((s) => (
              <p key={s.id} className="sheet-ink">
                {s.id} · {s.remaining} rounds
              </p>
            ))}
            {selected.dead && <p className="sheet-ink">Fallen</p>}
            {selected.mercRole && (
              <div className="row">
                {(['aggressive', 'balanced', 'cautious'] as const).map((stance) => (
                  <button
                    key={stance}
                    className={selected.stance === stance ? 'primary' : ''}
                    onClick={() => act({ type: 'SET_MERC_STANCE', mercenaryId: selected.id, stance })}
                  >
                    {stance}
                  </button>
                ))}
              </div>
            )}
            {selected.mercRole === 'mender' && (
              <label className="guard-leader">
                <input
                  type="checkbox"
                  checked={!!selected.guardLeader}
                  onChange={(event) =>
                    act({ type: 'SET_MERC_GUARD_LEADER', mercenaryId: selected.id, enabled: event.target.checked })
                  }
                />
                Guard the leader
              </label>
            )}
          </div>
          <div>
            <h3>Inventory</h3>
            <p className="sheet-note">
              Pack {packSlotsUsed(selected)}/{PACK_SLOTS} · Weight {packWeight(selected)}/{carryCapacity(selected)}
              {isEncumbered(selected) ? ' · Encumbered' : ''}
              {torchCount(selected) ? ` · Torches ${torchCount(selected)}` : ''}
              {ammoLabel(selected) ? ` · ${ammoLabel(selected)}` : ''}
              {` · Party torches ${partyMembers(state.party).reduce((sum, member) => sum + torchCount(member), 0)}`}
            </p>
            {readyToTrain(selected) && <p className="ready-flag">Ready to train</p>}
            {selected.fieldTrained && (
              <p className="sheet-note">
                {selected.mercRole
                  ? 'Field trained. The lesson finishes when the company returns to Hearthwatch.'
                  : `Field trained. Finish the lesson at the Sixfold Hall for {hallFinishFee(selected)} gp.`}
              </p>
            )}
            {inventoryWithEquippedFirst(selected).map((item) => {
              const tag = equippedTag(selected, item.instanceId);
              const slot = wornSlotOf(selected, item.instanceId);
              return (
              <div className={`equip-row${tag ? ' equipped' : ''}`} key={item.instanceId}>
              <div className="menu-item">
                <button type="button" className={`${rarityClass(item)} store-ware item-open${tag ? ' equipped-name' : ''}`} onClick={() => onOpenItem(item.instanceId)}>
                  <ItemArt item={item} />
                  <span className="sheet-ink">{itemLabel(item)}</span> ×{item.quantity}
                  {tag && <span className="equip-slot-tag">{tag}</span>}
                </button>
                {canManage && (
                  <span className="row">
                    {tag && slot ? (
                      <button onClick={() => act({ type: 'UNEQUIP', characterId: selected.id, slot })}>Unequip</button>
                    ) : itemIsGear(item) ? (
                      <button onClick={() => act({ type: 'EQUIP', characterId: selected.id, instanceId: item.instanceId })}>Equip</button>
                    ) : null}
                    {resolveItem(item).usableInExploration && (
                      <button
                        onClick={() =>
                          act({
                            type: 'USE_ITEM',
                            characterId: selected.id,
                            instanceId: item.instanceId,
                            targetId: selected.id,
                          })
                        }
                      >
                        Use
                      </button>
                    )}
                    <select value={giveTo} onChange={(e) => setGiveTo(e.target.value)}>
                      {members
                        .filter((c) => c.id !== selected.id && !c.dead)
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                    </select>
                    <button
                      disabled={!giveTo}
                      onClick={() => act({ type: 'GIVE_ITEM', fromId: selected.id, toId: giveTo, instanceId: item.instanceId })}
                    >
                      {onMission ? 'Trade' : 'Give'}
                    </button>
                    {!item.isIdentified && onMission && (
                      <button onClick={() => act({ type: 'ASK_IDENTIFY', characterId: selected.id, instanceId: item.instanceId })}>
                        Ask to identify
                      </button>
                    )}
                    {onMission && (
                      <button onClick={() => act({ type: 'SCRAP_ITEM', characterId: selected.id, instanceId: item.instanceId })}>
                        Scrap
                      </button>
                    )}
                    <button onClick={() => act({ type: 'DROP_ITEM', characterId: selected.id, instanceId: item.instanceId })}>Drop</button>
                  </span>
                )}
              </div>
              <EquipNotice state={state} act={act} instanceId={item.instanceId} />
              <EquipSwapNote state={state} instanceId={item.instanceId} />
              </div>
              );
            })}
            <h3>Spells</h3>
            <p className="sheet-ink">{selected.knownSpellIds.map((id) => SPELLS[id]?.name ?? id).join(', ') || 'None'}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

function TavernPanel({ state, act }: { state: GameState; act: (a: GameAction) => void }) {
  const guest = findMember(state.party, state.tavernGuestId) ?? partyLeader(state.party) ?? state.party.find(Boolean);
  const drinks = GILDED_FLAGON.menu.filter((item) => item.kind === 'drink');
  const food = GILDED_FLAGON.menu.filter((item) => item.kind === 'food');
  const hero = state.heroes.find((entry) => entry.id === state.activeHeroId);

  return (
    <>
      <div className="innkeeper">
        <img src={INNKEEPER_PORTRAIT.src} alt="Innkeeper of The Gilded Flagon" />
        <div>
          <h2>{GILDED_FLAGON.name}</h2>
          <p className="building-kind">Tavern</p>
          <p>The innkeeper nods from behind the bar. The hero takes a stool. Mercenaries wait by the hiring board. Each hero keeps a separate purse.</p>
        </div>
      </div>
      {hero && (
        <div className="hire-board">
          <h3>Hiring Board</h3>
          <p className="muted">Roster {hero.mercenaries.length}/8 · Field {hero.fieldIds.length}/5. One fee, no wages.</p>
          {!hero.startersClaimed && (
            <button className="primary" onClick={() => act({ type: 'CLAIM_STARTERS' })}>
              Take two starter companions for free
            </button>
          )}
          {hero.gold <= 0 && hero.mercenaries.length === 0 && (
            <button onClick={() => act({ type: 'CLAIM_FREE_MERCENARY' })}>Ask for a free companion</button>
          )}
          {hero.hirePool.map((offer) => {
            const face = portraitOf(offer.portraitId ?? `merc_${offer.role}`);
            return (
              <div className="menu-item hire-offer" key={offer.id}>
                <img src={face.src} alt="" />
                <span>
                  <strong>{offer.name}</strong> · {offer.role} · Lv {offer.level} · {offer.free ? 'Free' : `${offer.fee} gp`}
                  <div>{offer.backstory}</div>
                </span>
                <button onClick={() => act({ type: 'HIRE_MERCENARY', offerId: offer.id })}>Hire</button>
              </div>
            );
          })}
          <h3>This Hero’s Mercenaries</h3>
          {hero.mercenaries.map((merc) => (
            <div className="menu-item hire-offer" key={merc.character.id}>
              <img src={portraitForCharacter(merc.character).src} alt="" />
              <span>
                <strong>{merc.character.name}</strong> · {merc.role} · Lv {merc.character.level}
                {merc.needsRecovery ? ' · needs recovery' : ''}
                <div className="muted">{merc.backstory}</div>
                <div className="row">
                  {(['aggressive', 'balanced', 'cautious'] as const).map((stance) => (
                    <button
                      key={stance}
                      className={merc.stance === stance ? 'primary' : ''}
                      onClick={() => act({ type: 'SET_MERC_STANCE', mercenaryId: merc.character.id, stance })}
                    >
                      {stance}
                    </button>
                  ))}
                </div>
              </span>
              <span className="row">
                <button onClick={() => act({ type: 'SET_MERC_FIELD', mercenaryId: merc.character.id, fielded: !hero.fieldIds.includes(merc.character.id) })}>
                  {hero.fieldIds.includes(merc.character.id) ? 'Keep in town' : 'Take into the field'}
                </button>
                <button onClick={() => act({ type: 'DISMISS_MERCENARY', mercenaryId: merc.character.id })}>Dismiss</button>
              </span>
            </div>
          ))}
        </div>
      )}
      {guest && (
        <>
          <p>
            <strong>{guest.name}</strong> has the stool.
          </p>
          {guest.activeMealBuff && (
            <p className="muted">Still with them from earlier: {guest.activeMealBuff.name}.</p>
          )}
          <h3>Drinks</h3>
          {drinks.map((item) => (
            <TavernRow key={item.id} item={item} onOrder={() => act({ type: 'TAVERN_MEAL', mealId: item.id })} />
          ))}
          <h3>Food</h3>
          {food.map((item) => (
            <TavernRow key={item.id} item={item} onOrder={() => act({ type: 'TAVERN_MEAL', mealId: item.id })} />
          ))}
        </>
      )}
    </>
  );
}

function TavernRow({
  item,
  onOrder,
}: {
  item: (typeof GILDED_FLAGON.menu)[number];
  onOrder: () => void;
}) {
  return (
    <div className="menu-item tavern-item">
      <span>
        <strong>{item.name}</strong> <span className="muted">{item.price} gp</span>
        <div>{item.flavor}</div>
        <div className="aftertaste">{item.aftertaste}</div>
      </span>
      <button onClick={onOrder}>Order</button>
    </div>
  );
}

function Log({ state }: { state: GameState }) {
  return (
    <div className="log" style={{ marginTop: '0.7rem' }}>
      {state.log.slice(-12).map((entry, i) => (
        <div key={i}>{entry.text}</div>
      ))}
    </div>
  );
}

function EndScreen({ state, act }: { state: GameState; act: (a: GameAction) => void }) {
  return (
    <div className="end-screen">
      <div className="title-card">
        <h1>{state.screen === 'victory' ? 'The Warden Falls' : 'The Hero Falls'}</h1>
        <p>
          {state.screen === 'victory'
            ? 'The Sunken Ossuary is quiet. Return to Hearthwatch with the spoils.'
            : 'The hero is carried back to Hearthwatch. Fallen mercenaries need the Stillwater Sanctum.'}
        </p>
        {state.expeditionLoss && (
          <div className="loss-summary">
            <h2>Carried home</h2>
            <p>Gold found on this expedition lost: {state.expeditionLoss.goldLost}. Purse kept: {state.expeditionLoss.goldKept}.</p>
            <p>
              Loot found on this expedition lost:{' '}
              {state.expeditionLoss.itemsLost.length ? state.expeditionLoss.itemsLost.join(', ') : 'none'}.
            </p>
            <p>Experience is kept. Everything brought into the dungeon is kept.</p>
          </div>
        )}
        {state.lastCombatResult && (
          <p>
            {state.lastCombatResult.kind === 'victory'
              ? `${state.lastCombatResult.xpEach} XP each. The spoils were counted after the fight.`
              : `Fallen: ${state.lastCombatResult.fallenAllies.join(', ') || 'the whole company'}. No spoils.`}
          </p>
        )}
        <button className="primary" onClick={() => act({ type: 'DISMISS_END' })}>
          Return to Town
        </button>
      </div>
    </div>
  );
}

function rarityClass(item: ItemInstance): string {
  if (!item.isIdentified) return 'rarity-unknown';
  const affixes = item.generated?.affixes.length ?? 0;
  if (affixes >= 2) return 'affix-name-two';
  if (affixes === 1) return 'affix-name-one';
  return `rarity-${resolveItem(item).rarity}`;
}

function learnerOf(character: Character): string {
  if (character.race === 'elf') return character.disciplines[0] ?? 'aether';
  return character.baseClass ?? 'fighter';
}

function HallTraining({ state, act }: { state: GameState; act: (a: GameAction) => void }) {
  const hero = partyMembers(state.party).find((member) => !member.mercRole && member.controller === 'player') ?? partyLeader(state.party);
  if (!hero) return null;
  const capped = atLevelCap(hero.level);
  const need = xpToReach(hero.level + 1);
  const finish = !!hero.fieldTrained;
  const fee = hallFinishFee(hero);
  const ready = finish || readyToTrain(hero);
  const span = Math.max(1, need - xpToReach(hero.level));
  const filled = capped ? 1 : Math.max(0, Math.min(1, (hero.xp - xpToReach(hero.level)) / span));
  const summary = hero.lastLevelSummary?.level === hero.level ? hero.lastLevelSummary : null;
  return (
    <div className="train-card">
      <h2>{HEARTHWATCH_BUILDINGS.training.name}</h2>
      <p className="building-kind">{HEARTHWATCH_BUILDINGS.training.genericType}</p>
      <h3>{finish ? `${hero.name} is ready to finish level ${hero.level}` : ready && !capped ? `${hero.name} is ready for level ${hero.level + 1}` : capped ? `${hero.name} is at the level cap` : `${hero.name} is level ${hero.level}`}</h3>
      <div className="train-xp" aria-label="Experience">
        <span style={{ width: `${Math.round(filled * 100)}%` }} />
      </div>
      <p className="train-xp-label">{capped ? 'Max level' : `${hero.xp} / ${need} XP`}</p>
      {!ready && !capped && <p>Needs {Math.max(0, need - hero.xp)} more XP to reach level {hero.level + 1}.</p>}
      {finish && <p>Field training is unfinished. The hall clears the penalty for {fee} gp.</p>}
      <button
        className="primary train-go"
        disabled={finish ? state.gold < fee : !ready || capped}
        onClick={() => act({ type: 'TRAIN_LEVEL_UP', characterId: hero.id })}
      >
        {finish ? `Finish training (${fee} gp)` : capped ? 'Max level' : `Train to level ${hero.level + 1}`}
      </button>
      {summary && (
        <div className="train-summary">
          <p>{hpRollLine(hero)}</p>
          <p>{learnedLine(hero)}</p>
          <p>HP {hero.maxHp} · MP {hero.maxMp} · Level {hero.level}</p>
        </div>
      )}
      {hero.attributeRespecAvailable && <RespecPanel character={hero} act={act} />}
    </div>
  );
}


function RespecPanel({ character, act }: { character: Character; act: (a: GameAction) => void }) {
  const [attrs, setAttrs] = useState(() => suggestedBuild(character.race, character.baseClass, character.disciplines[0]));
  const [humanKind, setHumanKind] = useState<'one' | 'two'>('two');
  const [humanOne, setHumanOne] = useState<AttrKey>('str');
  const [humanTwo, setHumanTwo] = useState<[AttrKey, AttrKey]>(['str', 'con']);
  const bonus: HumanBonus = humanKind === 'one' ? { kind: 'one', key: humanOne } : { kind: 'two', keys: humanTwo };
  const problem = validatePointBuy(attrs);
  const finalAttrs = applyRaceModifiers(attrs, character.race, character.race === 'human' ? bonus : null);
  return (
    <div className="stack point-buy">
      <p className="gold">One free respec under the new attribute rules.</p>
      <p className="point-rule">Points raise an attribute to 16. Your race bonus can take it to 18, the most any attribute can start at.</p>
      <RaceBonusPicker
        race={character.race}
        humanKind={humanKind}
        setHumanKind={setHumanKind}
        humanOne={humanOne}
        setHumanOne={setHumanOne}
        humanTwo={humanTwo}
        setHumanTwo={setHumanTwo}
      />
      {ATTR_KEYS.map((key) => {
        const raceBonus = raceBonusFor(key, character.race, character.race === 'human' ? bonus : null);
        const lowerWhy = pointBuyStepBlock(attrs, key, -1);
        const raiseWhy = pointBuyStepBlock(attrs, key, 1);
        return (
          <div className="attr-row" key={key}>
            <div className="attr-main">
              <div className="attr-name">
                <strong>{key.toUpperCase()}</strong>
                {raceBonus !== 0 && <span className={`race-chip${raceBonus < 0 ? ' loss' : ''}`}>{raceBonus > 0 ? `+${raceBonus}` : `−${Math.abs(raceBonus)}`}</span>}
              </div>
              <div className="attr-final">{finalAttrs[key]}</div>
              <div className="attr-small">base {attrs[key]} · race {raceBonus > 0 ? `+${raceBonus}` : raceBonus < 0 ? `−${Math.abs(raceBonus)}` : '0'}</div>
            </div>
            <div className="attr-step">
              <button type="button" disabled={!!lowerWhy} onClick={() => setAttrs((current) => ({ ...current, [key]: current[key] - 1 }))}>−</button>
              <button type="button" disabled={!!raiseWhy} onClick={() => setAttrs((current) => ({ ...current, [key]: current[key] + 1 }))}>+</button>
              {(lowerWhy || raiseWhy) && (
                <span className="step-why">{[lowerWhy && `− ${lowerWhy}`, raiseWhy && `+ ${raiseWhy}`].filter(Boolean).join(' · ')}</span>
              )}
            </div>
          </div>
        );
      })}
      <button
        className="primary"
        disabled={!!problem || (character.race === 'human' && humanKind === 'two' && humanTwo[0] === humanTwo[1])}
        onClick={() =>
          act({
            type: 'RESPEC_ATTRIBUTES',
            characterId: character.id,
            attributes: attrs,
            humanBonus: character.race === 'human' ? { kind: bonus.kind, keys: bonus.kind === 'one' ? [bonus.key] : [...bonus.keys] } : null,
          })
        }
      >
        Take the free respec
      </button>
      {problem && <p className="muted">{problem}</p>}
    </div>
  );
}

function CurseList({
  state,
  act,
}: {
  state: GameState;
  act: (a: GameAction) => void;
}) {
  const rows = partyMembers(state.party).flatMap((member) =>
    member.inventory
      .filter((item) => item.isIdentified && resolveItem(item).cursed)
      .map((item) => ({ member, item })),
  );
  if (rows.length === 0) return <p className="muted">No cursed pieces need unbinding.</p>;
  return (
    <div className="stack" style={{ marginTop: '0.7rem' }}>
      <h3>Break curses</h3>
      {rows.map(({ member, item }) => (
        <div className="menu-item" key={item.instanceId}>
          <span className={rarityClass(item)}>
            {member.name}: {itemLabel(item)}
          </span>
          <button onClick={() => act({ type: 'TEMPLE_UNCURSE', characterId: member.id, instanceId: item.instanceId })}>
            Break Curse ({TEMPLE_UNCURSE_COST} gp)
          </button>
        </div>
      ))}
    </div>
  );
}

function ChestScreen({ state, act }: { state: GameState; act: (a: GameAction) => void }) {
  const chest = state.chest!;
  const living = partyMembers(state.party).filter((member) => !member.dead && member.hp > 0);
  const [who, setWho] = useState(living.find((member) => member.baseClass === 'rogue' || member.mercRole === 'scout')?.id ?? living[0]?.id ?? '');
  const art = chestArtUrl(chest.kind);
  return (
    <div className="loot-layout chest-layout">
      <section className="panel loot-panel chest-panel">
        <p className="muted">A pause before the lid is lifted</p>
        <h2>{chest.title}</h2>
        <div className="chest-stage">
          <div className="chest-visual" aria-hidden="true">
            {art ? <img className="chest-art" src={art} alt="" /> : (
              <>
                <div className="chest-lid" />
                <div className="chest-body" />
              </>
            )}
          </div>
        </div>
        {state.trapBanner && <p className="trap-banner">{state.trapBanner}</p>}
        <p className="chest-status">
          {chest.trapKnown
            ? chest.trap && !chest.disarmed
              ? 'The lock is trapped. Disarm it, or open and take the risk.'
              : 'The lock looks clean.'
            : 'Inspect the seams before trusting the lock.'}
          {chest.lockKnown && chest.locked && !chest.unlocked ? ' The lid is locked.' : ''}
        </p>
        <div className="who-tries">
          <span>Who tries</span>
          <div className="who-chips">
            {living.map((member) => (
              <button
                key={member.id}
                type="button"
                className={`who-chip${who === member.id ? ' selected' : ''}`}
                onClick={() => setWho(member.id)}
              >
                <img src={portraitForCharacter(member).src} alt="" />
                <span>{member.name}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="chest-actions">
          <button onClick={() => act({ type: 'INSPECT_CHEST' })}>Inspect</button>
          {chest.locked && !chest.unlocked && (
            <button onClick={() => act({ type: 'UNLOCK_CHEST', characterId: who })}>Work the lock</button>
          )}
          <button onClick={() => act({ type: 'DISARM_CHEST', characterId: who })} disabled={!chest.trap || chest.disarmed}>
            Attempt Disarm
          </button>
          <button className="primary" onClick={() => act({ type: 'OPEN_CHEST', characterId: who })}>
            Open
          </button>
          {chest.kind !== 'coffer' && (
            <button onClick={() => act({ type: 'LEAVE_CHEST' })}>Leave Shut</button>
          )}
        </div>
        <div className="log chest-log">
          {[...chest.log].reverse().map((line, i) => (
            <div key={`${chest.log.length - i}-${line}`}>{line}</div>
          ))}
        </div>
      </section>
      <aside className="panel">
        <h3>Hero and Companions</h3>
        <PartyStrip state={state} act={act} collapseEmpty />
        <PartyChatPanel state={state} act={act} chatText="" setChatText={() => undefined} />
      </aside>
      {state.pendingChestOpen && (
        <div className="confirm-modal" role="dialog" aria-modal="true">
          <div className="panel">
            <h3>{state.pendingChestOpen.prompt}</h3>
            <div className="row">
              <button className="primary" onClick={() => act({ type: 'OPEN_CHEST', characterId: state.pendingChestOpen?.characterId, confirmed: true })}>
                Open anyway
              </button>
              <button onClick={() => act({ type: 'DISARM_CHEST', characterId: who })}>Disarm</button>
              <button onClick={() => act({ type: 'CANCEL_CHEST_OPEN' })}>Cancel</button>
            </div>
            <div className="who-chips">
              {living.map((member) => (
                <button key={member.id} type="button" className={`who-chip${who === member.id ? ' selected' : ''}`} onClick={() => setWho(member.id)}>
                  {member.name}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function LootScreen({ state, act, onOpenItem }: { state: GameState; act: (a: GameAction) => void; onOpenItem: (instanceId: string) => void }) {
  const loot = state.loot!;
  const [goldShown, setGoldShown] = useState(0);
  const [selectedItem, setSelectedItem] = useState<string | null>(loot.items[0]?.instanceId ?? null);
  const [compareId, setCompareId] = useState(state.selectedCharacterId ?? partyMembers(state.party)[0]?.id ?? '');

  useEffect(() => {
    setGoldShown(0);
  }, [loot.title, loot.gold]);

  useEffect(() => {
    if (loot.phase !== 'gold') {
      setGoldShown(loot.gold);
      return;
    }
    if (goldShown >= loot.gold) return;
    const step = Math.max(1, Math.ceil(loot.gold / 18));
    const id = window.setTimeout(() => setGoldShown((n) => Math.min(loot.gold, n + step)), 45);
    return () => window.clearTimeout(id);
  }, [loot.phase, loot.gold, goldShown]);

  useEffect(() => {
    if (loot.phase === 'assign') return;
    if (loot.phase === 'gold' && goldShown < loot.gold) return;
    const id = window.setTimeout(() => act({ type: 'LOOT_REVEAL_NEXT' }), loot.phase === 'gold' ? 350 : 700);
    return () => window.clearTimeout(id);
  }, [loot.phase, loot.revealedCount, goldShown, loot.gold]);

  const shownItems = loot.phase === 'gold' ? [] : loot.items.slice(0, Math.max(loot.revealedCount, loot.phase === 'assign' ? loot.items.length : 0));
  const current = shownItems.find((item) => item.instanceId === selectedItem) ?? shownItems[shownItems.length - 1];
  const comparer = partyMembers(state.party).find((c) => c.id === compareId) ?? partyMembers(state.party)[0];
  const comparison = current && comparer ? gearCompare(comparer, slotOf(state.party, comparer.id), current) : null;

  return (
    <div className="loot-layout">
      <section className="panel loot-panel">
        <p className="muted">Spoils, shown one at a time</p>
        <h2>{loot.title}</h2>
        {state.trapBanner && <p className="trap-banner">{state.trapBanner}</p>}
        <div className="gold-count">
          <span className="muted">Gold</span>
          <strong>{goldShown}</strong>
        </div>
        <div className="loot-reveal-list">
          {shownItems.map((item, i) => {
            const holder = partyMembers(state.party).find((member) => member.inventory.some((piece) => piece.instanceId === item.instanceId));
            const tag = holder ? equippedTag(holder, item.instanceId) : null;
            return (
            <button
              key={item.instanceId}
              className={`loot-card ${rarityClass(item)} ${current?.instanceId === item.instanceId ? 'active' : ''}${tag ? ' equipped' : ''}`}
              onClick={() => {
                setSelectedItem(item.instanceId);
                onOpenItem(item.instanceId);
              }}
              style={{ animationDelay: `${i * 40}ms` }}
            >
              <ItemArt item={item} />
              <strong>{itemLabel(item)}</strong>
              <span>
                {item.isIdentified ? RARITY_LABEL[resolveItem(item).rarity] : 'Unidentified'}
                {tag ? ` · ${tag}` : ''}
              </span>
            </button>
            );
          })}
          {loot.phase === 'items' && loot.revealedCount < loot.items.length && (
            <div className="loot-card pending">Something else waits in the dark…</div>
          )}
        </div>
        {loot.phase !== 'assign' && (
          <button className="primary" onClick={() => act({ type: 'LOOT_REVEAL_NEXT' })}>
            Reveal Next
          </button>
        )}
        {loot.phase === 'assign' && (
          <div className="assign-block">
            <h3>Hand out the finds</h3>
            {loot.items.map((item) => (
              <div className="menu-item" key={item.instanceId}>
                <button className={rarityClass(item)} onClick={() => {
                  setSelectedItem(item.instanceId);
                  onOpenItem(item.instanceId);
                }}>
                  <ItemArt item={item} />
                  {itemLabel(item)}
                </button>
                {mercUpgradeHint(state, item) && <div className="merc-hint">{mercUpgradeHint(state, item)}</div>}
                <select
                  value={loot.assignments[item.instanceId] ?? ''}
                  onChange={(e) => act({ type: 'LOOT_ASSIGN', instanceId: item.instanceId, characterId: e.target.value })}
                >
                  <option value="">Assign to…</option>
                  {partyMembers(state.party)
                    .filter((c) => !c.dead)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
              </div>
            ))}
            <button className="primary" onClick={() => act({ type: 'LOOT_FINISH' })}>
              Take the Spoils
            </button>
          </div>
        )}
      </section>
      <aside className="panel loot-side">
        <h3>Compare and equip</h3>
        <label>
          Compare for
          <select value={comparer?.id ?? ''} onChange={(e) => setCompareId(e.target.value)}>
            {partyMembers(state.party).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        {current && (() => {
          const holder = comparer && comparer.inventory.some((piece) => piece.instanceId === current.instanceId) ? comparer : partyMembers(state.party).find((member) => member.inventory.some((piece) => piece.instanceId === current.instanceId));
          const tag = holder ? equippedTag(holder, current.instanceId) : null;
          const slot = holder ? wornSlotOf(holder, current.instanceId) : null;
          return (
          <div className={`loot-card ${rarityClass(current)}${tag ? ' equipped' : ''}`}>
            <button type="button" className="item-open" onClick={() => onOpenItem(current.instanceId)}>
              <ItemArt item={current} />
              <strong>{itemLabel(current)}</strong>
            </button>
            <span>{current.isIdentified ? RARITY_LABEL[resolveItem(current).rarity] : 'Unknown until identified'}</span>
            {tag && <span className="equip-slot-tag">{tag}</span>}
            {mercUpgradeHint(state, current) && <div className="merc-hint">{mercUpgradeHint(state, current)}</div>}
            {tag && slot && holder && (
              <button onClick={() => act({ type: 'UNEQUIP', characterId: holder.id, slot })}>Unequip</button>
            )}
          </div>
          );
        })()}
        {comparison && (
          <ul className="delta-list">
            {comparison.lines.map((line) => {
              const up = line.includes('(+');
              const down = /\(-[1-9]/.test(line);
              return (
                <li key={line} className={up ? 'delta-up' : down ? 'delta-down' : ''}>
                  {line}
                </li>
              );
            })}
          </ul>
        )}
        {loot.phase === 'assign' && current && !current.isIdentified && (
          <div className="row">
            {partyMembers(state.party)
              .filter((c) => !isFallen(c) && c.knownSpellIds.includes('mag_identify') && c.mp >= 3)
              .map((caster) => (
                <button
                  key={caster.id}
                  onClick={() =>
                    act({
                      type: 'IDENTIFY_ITEM',
                      characterId: caster.id,
                      instanceId: current.instanceId,
                      method: 'spell',
                      casterId: caster.id,
                    })
                  }
                >
                  Identify with {caster.name}
                </button>
              ))}
          </div>
        )}
        {loot.phase === 'assign' && current && (
          <div className="row">
            <button
              onClick={() =>
                comparer && act({ type: 'LOOT_ASSIGN', instanceId: current.instanceId, characterId: comparer.id })
              }
            >
              Assign to {comparer?.name}
            </button>
            {itemIsGear(current) && (
              <button
                className="primary"
                onClick={() => {
                  if (comparer && !loot.assignments[current.instanceId]) {
                    act({ type: 'LOOT_ASSIGN', instanceId: current.instanceId, characterId: comparer.id });
                  }
                  act({ type: 'LOOT_EQUIP', instanceId: current.instanceId });
                }}
              >
                Equip Now
              </button>
            )}
          </div>
        )}
        {current && <EquipNotice state={state} act={act} instanceId={current.instanceId} />}
        {current && <EquipSwapNote state={state} instanceId={current.instanceId} />}
        <PartyStrip state={state} act={act} collapseEmpty />
        <PartyChatPanel state={state} act={act} chatText="" setChatText={() => undefined} />
      </aside>
    </div>
  );
}
