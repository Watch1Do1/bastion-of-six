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
  rollPointBuy,
  suggestedBuild,
  suggestedHumanBonus,
  validatePointBuy,
  type AttrKey,
  type HumanBonus,
} from '../data/attributes';
import { abilitiesFor, abilityEffectText } from '../data/abilities';
import { martialAbilityBlockReason } from '../rules/combat';
import { pathPreviewFor } from '../data/paths';
import { partyLeader } from '../rules/leader';
import { TEMPLE_UNCURSE_COST } from '../data/town';
import { createTitleState } from '../rules/newGame';
import { hasSave, loadFromLocalStorage, saveToLocalStorage } from '../rules/save';
import { characterAccuracy, characterDefense, slotOf } from '../rules/derived';
import { campAmbushChance } from '../rules/resources';
import { canCampHere, fightAccuracyNotes, oneHandedBackup, partyLit, watchedAmbushChance } from '../rules/fallen';
import { DRAUGHT_PRICE } from '../data/revival';
import { gearCompare } from '../rules/loot';
import type { Character, CombatImpact, DisciplineId, GameAction, GameState, GenderId, HumanClassId, ItemInstance, RaceId } from '../rules/types';
import { tileAt } from '../data/dungeon';
import { activeLight, lightStepsLeft } from '../rules/explore';
import { SHEET_HANDS, paintedPortrait, portraitForCharacter, portraitOf, sheetHand } from '../data/sheet';
import { heroPortraitChoices, portraitChoicesFor } from '../data/art';
import { chestArtUrl, itemIconUrl, preloadArt, townArtUrl } from '../render/artAssets';
import { MONSTERS } from '../data/monsters';
import { PACK_SLOTS, carryCapacity, isEncumbered, packSlotsUsed, packWeight, torchCount } from '../rules/carry';
import { hallFinishFee, readyToTrain } from '../rules/training';
import { drawAutomap, drawDungeonView, enemyHitsForState, type CombatView, type ViewFeedback } from '../render/dungeonView';
import { PLAYBACK_BEATS } from '../data/playback';
import { canStrikeFromSlot, strikeBlockReason } from '../rules/derived';
import { conMod, startingHp } from '../rules/resources';
import { SPELL_BOOK_TABS } from '../data/spells';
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

function livingCaster(state: GameState): Character | undefined {
  const selected = findMember(state.party, state.selectedCharacterId);
  if (selected && !selected.dead && selected.knownSpellIds.length > 0) return selected;
  return partyMembers(state.party).find((c) => !c.dead && c.knownSpellIds.length > 0);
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

function spellNeedsEnemy(spellId: string): boolean {
  return SPELLS[spellId]?.targetType === 'singleEnemy';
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
  const [bookOpen, setBookOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [allyPick, setAllyPick] = useState<AllyPick | null>(null);
  const [campSetup, setCampSetup] = useState(false);
  const [watchId, setWatchId] = useState<string | null>(null);
  const [enemySpellId, setEnemySpellId] = useState<string | null>(null);
  const [swapPick, setSwapPick] = useState<SwapPick | null>(null);
  const [selectedEnemyId, setSelectedEnemyId] = useState<string | null>(null);
  const [remainMs, setRemainMs] = useState(0);
  const feedbackRef = useRef<ViewFeedback>(null);
  const prevRef = useRef(state);
  const viewRef = useRef<HTMLCanvasElement>(null);
  const mapRef = useRef<HTMLCanvasElement>(null);
  const selectedEnemyRef = useRef<string | null>(null);
  const combatTurnRef = useRef<number | undefined>(undefined);
  const combatMessageRef = useRef<string | null>(null);
  const combatViewRef = useRef<CombatView | null>(null);
  const playbackHoldingRef = useRef(false);
  feedbackRef.current = feedback;
  selectedEnemyRef.current = selectedEnemyId;
  const timerPaused = sheetOpen || optionsOpen;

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
          if (spellNeedsAlly(spellId)) {
            setAllyPick({
              source: 'combat-cast',
              spellId,
              prompt: spellIsRevive(spellId) ? `Choose a fallen companion for ${SPELLS[spellId].name}` : `Choose who receives ${SPELLS[spellId].name}`,
              heal: spellIsHeal(spellId),
              revive: spellIsRevive(spellId),
            });
            return;
          }
          if (spellNeedsEnemy(spellId)) {
            setEnemySpellId(spellId);
            return;
          }
          if (spellNeedsSwap(spellId)) {
            setSwapPick({ source: 'combat', casterId: actor.id, spellId, slotA: null });
            return;
          }
          act({ type: 'COMBAT_CAST', spellId, targetId: actor.id });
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
    if (combatTurnRef.current != null && seq !== combatTurnRef.current) setBookOpen(false);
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
        drawDungeonView(viewRef.current, state, t, feedbackRef.current, selectedEnemyRef.current, combatMessageRef.current, combatViewRef.current);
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
    <div className={`app-shell${playLock ? ' play-lock' : ''}`}>
      {state.screen !== 'title' && (
        <header className="topbar">
          <div className="brand">Bastion of Six</div>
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
      {state.screen === 'town' && <Town state={state} act={act} onOpenSheet={() => setSheetOpen(true)} />}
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
        />
      )}
      {sheetOpen && (
        <CharacterSheet
          state={state}
          act={act}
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
              if (spellNeedsAlly(spellId)) {
                setAllyPick({
                  source: 'combat-cast',
                  spellId,
                  prompt: `Choose who receives ${SPELLS[spellId].name}`,
                  heal: spellIsHeal(spellId),
                });
                return;
              }
              if (spellNeedsEnemy(spellId)) {
                setEnemySpellId(spellId);
                return;
              }
              if (spellNeedsSwap(spellId)) {
                setSwapPick({ source: 'combat', casterId, spellId, slotA: null });
                return;
              }
              act({ type: 'COMBAT_CAST', spellId, targetId: caster.id });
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
      {state.screen === 'loot' && state.loot && <LootScreen state={state} act={act} />}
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
  const [gender, setGender] = useState<GenderId>('female');
  const [portraitId, setPortraitId] = useState(() => heroPortraitChoices('human', 'fighter', undefined, 'female')[0]);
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
  const portraitChoices = heroPortraitChoices(race, klass, discipline, gender);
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
      gender,
    });
    character.humanBonus = race === 'human' ? { kind: humanBonus.kind, keys: humanBonus.kind === 'one' ? [humanBonus.key] : [...humanBonus.keys] } : null;
    character.gender = gender;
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
                setPortraitId(heroPortraitChoices(next, klass, discipline, gender)[0]);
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
                    setPortraitId(heroPortraitChoices('human', choice.id, undefined, gender)[0]);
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
                    setPortraitId(heroPortraitChoices('elf', undefined, choice.id, gender)[0]);
                  }}
                />
              ))}
            </div>
          </>
        )}
        <div className="row gender-pick">
          <span className="muted">Gender</span>
          {(['female', 'male'] as const).map((choice) => (
            <button
              key={choice}
              type="button"
              className={gender === choice ? 'primary' : ''}
              onClick={() => {
                setGender(choice);
                setPortraitId(heroPortraitChoices(race, klass, discipline, choice)[0]);
              }}
            >
              {choice === 'female' ? 'Female' : 'Male'}
            </button>
          ))}
        </div>
        <div className="portrait-choice-row">
          <span className="muted">Portrait</span>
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
          <p className="muted">Each attribute starts at 8. Spend all 24 points. Scores above 13 cost more. Creation stops at 16 before race. Each line says what that attribute does, and the cost of the next step.</p>
          <p className="gold">Points left {pointsLeft} · spent {spent} / {POINT_BUY_BUDGET}</p>
          {ATTR_KEYS.map((key) => (
            <div className="menu-item" key={key}>
              <span>
                <strong>{key === 'faith' ? 'FAITH' : key.toUpperCase()}</strong> {attrs[key]}
                <span className="muted"> · next step costs {attrs[key] >= POINT_BUY_CAP ? '—' : pointBuyCost(attrs[key] + 1) - pointBuyCost(attrs[key])}</span>
                <span className="muted"> · after race {finalAttrs[key]}</span>
                <div className="muted">{ATTRIBUTE_HELP[key]}</div>
              </span>
              <span className="row">
                <button onClick={() => bump(key, -1)} disabled={attrs[key] <= 8}>−</button>
                <button onClick={() => bump(key, 1)} disabled={attrs[key] >= POINT_BUY_CAP || spent + (pointBuyCost(attrs[key] + 1) - pointBuyCost(attrs[key])) > POINT_BUY_BUDGET}>+</button>
              </span>
            </div>
          ))}
          {race === 'human' && (
            <div className="stack">
              <p className="muted">Humans add +2 total: +2 to one attribute, or +1 to two different attributes.</p>
              <div className="row">
                <button className={humanKind === 'one' ? 'primary' : ''} onClick={() => setHumanKind('one')}>+2 to one</button>
                <button className={humanKind === 'two' ? 'primary' : ''} onClick={() => setHumanKind('two')}>+1 to two</button>
              </div>
              {humanKind === 'one' ? (
                <select value={humanOne} onChange={(e) => setHumanOne(e.target.value as AttrKey)}>
                  {ATTR_KEYS.map((key) => <option key={key} value={key}>{key.toUpperCase()}</option>)}
                </select>
              ) : (
                <div className="row">
                  <select value={humanTwo[0]} onChange={(e) => setHumanTwo([e.target.value as AttrKey, humanTwo[1]])}>
                    {ATTR_KEYS.map((key) => <option key={key} value={key}>{key.toUpperCase()}</option>)}
                  </select>
                  <select value={humanTwo[1]} onChange={(e) => setHumanTwo([humanTwo[0], e.target.value as AttrKey])}>
                    {ATTR_KEYS.map((key) => <option key={key} value={key}>{key.toUpperCase()}</option>)}
                  </select>
                </div>
              )}
            </div>
          )}
          {race === 'elf' && <p className="muted">Elf: +2 DEX, +2 INT, −2 STR, −2 CON. Applied after the buy. The result may reach 18.</p>}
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
}) {
  const revivePick = allyPick?.source === 'explore-cast' ? !!allyPick.revive || spellIsRevive(allyPick.spellId) : allyPick?.source === 'explore-item' && !!allyPick.revive;
  const suggested = allyPick?.heal && !revivePick ? mostWoundedAllyId(state) : undefined;
  return (
    <div className={`party-strip${allyPick ? ' targeting' : ''}`}>
      {Array.from({ length: 6 }).map((_, i) => {
        const c = state.party[i];
        if (!c) {
          return (
            <div key={i} className="slot-card muted empty-slot" aria-hidden="true" />
          );
        }
        const shownHp = displayHp?.[c.id] ?? c.hp;
        const impact = [...impacts].reverse().find((hit) => hit.targetId === c.id);
        const fieldHit = fieldHits?.[c.id];
        const fallen = shownHp <= 0 || c.dead;
        const valid = !!allyPick && (revivePick ? fallen : !c.dead && c.hp > 0);
        const weakened = !fallen && c.statuses.some((status) => status.id === 'weakened');
        const low = !fallen && shownHp / Math.max(1, c.maxHp) <= 0.35;
        return (
          <button
            key={c.id}
            className={`slot-card ${state.selectedCharacterId === c.id ? 'active' : ''} ${fallen ? 'dead' : ''} ${low ? 'low' : ''} ${impact && impact.delta < 0 ? 'struck' : ''} ${impact && impact.delta > 0 ? 'mended' : ''} ${impact && impact.delta === 0 ? 'marked' : ''} ${fieldHit ? 'struck' : ''} ${highlightActorId === c.id ? 'acting-now' : ''} ${highlightTargetId === c.id ? 'targeted-now' : ''} ${valid ? 'valid-target' : ''} ${suggested === c.id ? 'suggested-target' : ''}`}
            onClick={() => {
              if (allyPick && valid) {
                onPickAlly?.(c.id);
                return;
              }
              act({ type: 'SELECT_CHARACTER', characterId: c.id });
              if (openOnClick) onOpenSheet?.();
            }}
          >
            <div className="card-top">
              {onOpenSheet && (
                <span
                  className="sheet-link"
                  onClick={(e) => {
                    e.stopPropagation();
                    act({ type: 'SELECT_CHARACTER', characterId: c.id });
                    onOpenSheet();
                  }}
                >
                  Sheet
                </span>
              )}
              {(impact || fieldHit) && (
                <span className={`float-num ${impact ? (impact.delta < 0 ? 'hurt' : impact.delta > 0 ? 'heal' : 'status') : 'hurt'}`}>
                  {impact?.text ?? fieldHit}
                </span>
              )}
            </div>
            <div className={`slot-portrait${fallen ? ' fallen' : ''}`}>
              <img src={portraitForCharacter(c).src} alt="" />
            </div>
            <div className="who">
              {i + 1}. {c.name}
            </div>
            <div className="role-line">
              {classLabel(c)} · Lv {c.level}
            </div>
            {fallen && <div className="state-flag fallen">FALLEN</div>}
            {weakened && <div className="state-flag low-flag">WEAKENED</div>}
            {state.dungeon?.torchBearerId === c.id && state.dungeon.lightKind === 'torch' && state.dungeon.lightUntilStep >= state.dungeon.steps && (
              <div className="state-flag low-flag">TORCH</div>
            )}
            {low && <div className="state-flag low-flag">LOW HP</div>}
            {readyToTrain(c) && <div className="state-flag ready-flag">READY TO TRAIN</div>}
            {c.fieldTrained && <div className="state-flag low-flag">FIELD TRAINED</div>}
            {isEncumbered(c) && <div className="state-flag low-flag">ENCUMBERED</div>}
            {torchCount(c) > 0 && <div className="muted torch-count">Torches {torchCount(c)}</div>}
            <div className="bar hp">
              <span style={{ width: `${(shownHp / Math.max(1, c.maxHp)) * 100}%` }} />
            </div>
            <div className="hp-line">
              HP {shownHp}/{c.maxHp}
            </div>
            {c.maxMp > 0 && (
              <>
                <div className="bar mp">
                  <span style={{ width: `${(c.mp / Math.max(1, c.maxMp)) * 100}%` }} />
                </div>
                <div className="muted mp-line">
                  MP {c.mp}/{c.maxMp}
                </div>
              </>
            )}
          </button>
        );
      })}
    </div>
  );
}

function Town({
  state,
  act,
  onOpenSheet,
}: {
  state: GameState;
  act: (a: GameAction) => void;
  onOpenSheet: () => void;
}) {
  const selected = findMember(state.party, state.selectedCharacterId) ?? partyMembers(state.party)[0];
  return (
    <div className="town-layout">
      <section>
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
                  const pack = id === 'con_torch' ? 10 : 1;
                  const icon = itemIconUrl(id, pack);
                  return (
                    <div className="menu-item" key={id}>
                      <span className="store-ware">
                        {icon && <img className="item-icon" src={icon} alt="" />}
                        {pack > 1 ? `Bundle of ${pack} torches` : tmpl.name}{' '}
                        <span className="muted">{tmpl.baseValueGold * pack} gp</span>
                      </span>
                      <button onClick={() => act({ type: 'STORE_BUY', templateId: id, characterId: selected.id })}>
                        Buy
                      </button>
                    </div>
                  );
                })}
                <h3>Pack</h3>
                {selected.inventory.map((item) => (
                  <div className="menu-item" key={item.instanceId}>
                    <span className={`${rarityClass(item)} store-ware`}>
                      {itemIconUrl(item.templateId, item.quantity) && (
                        <img className="item-icon" src={itemIconUrl(item.templateId, item.quantity)} alt="" />
                      )}
                      {itemLabel(item)} ×{item.quantity}
                      {item.isIdentified ? ` · ${RARITY_LABEL[resolveItem(item).rarity]}` : ' · Unknown'}
                    </span>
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
                      {itemIsGear(item) && !Object.values(selected.equipment).includes(item.instanceId) && (
                        <button onClick={() => act({ type: 'EQUIP', characterId: selected.id, instanceId: item.instanceId })}>
                          Equip
                        </button>
                      )}
                      <button
                        onClick={() =>
                          act({ type: 'STORE_SELL', instanceId: item.instanceId, characterId: selected.id })
                        }
                      >
                        Sell
                      </button>
                    </span>
                  </div>
                ))}
              </>
            )}
            {state.townBuilding === 'training' && (
              <>
                <h2>{HEARTHWATCH_BUILDINGS.training.name}</h2>
                <p className="building-kind">{HEARTHWATCH_BUILDINGS.training.genericType}</p>
                {partyMembers(state.party).map((c) => {
                  const capped = atLevelCap(c.level);
                  const need = xpToReach(c.level + 1);
                  const finish = !!c.fieldTrained;
                  const fee = hallFinishFee(c);
                  return (
                    <div className="menu-item" key={c.id}>
                      <span>
                        {c.name} · Lv {c.level} · {capped ? 'Max level' : `XP ${c.xp}/${need}`}
                        {readyToTrain(c) && <span className="ready-flag"> Ready to train</span>}
                        {finish && <span className="ready-flag"> Finish field training · {fee} gp</span>}
                      </span>
                      <button
                        className="primary"
                        disabled={finish ? state.gold < fee : capped || c.xp < need}
                        onClick={() => act({ type: 'TRAIN_LEVEL_UP', characterId: c.id })}
                      >
                        {finish ? `Finish training (${fee} gp)` : capped ? 'Max level' : 'Level Up'}
                      </button>
                      {c.lastHpRoll && <p className="gold hp-roll">{c.lastHpRoll}</p>}
                      <PathPreview character={c} />
                      {c.attributeRespecAvailable && c.controller === 'player' && !c.mercRole && (
                        <RespecPanel character={c} act={act} />
                      )}
                      <p className="muted">Rare attribute gains {c.rareAttributeGains ?? 0} / 2. Promotion spend {c.promotionAttributeSpend ?? 0}. Both stay closed for now.</p>
                    </div>
                  );
                })}
              </>
            )}
            {state.townBuilding === 'tavern' && (
              <TavernPanel state={state} act={act} />
            )}
          </div>
        )}
      </section>
      <aside className="panel">
        <h3>Hero and Companions</h3>
        <button className="primary" onClick={onOpenSheet}>Open Character Sheet</button>
        <PartyStrip state={state} act={act} onOpenSheet={onOpenSheet} openOnClick />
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
  const [exploreMode, setExploreMode] = useState<'leader' | 'party'>('leader');
  const [disarmWho, setDisarmWho] = useState('');
  const [chatText, setChatText] = useState('');
  const [sideTab, setSideTab] = useState<'log' | 'chat'>('log');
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
        setEnemySpellId(null);
        act({ type: 'COMBAT_TIMEOUT' });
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
    if (enemySpellId) {
      act({ type: 'COMBAT_CAST', spellId: enemySpellId, targetId: enemyId, slotA: 0, slotB: 5 });
      setEnemySpellId(null);
      return;
    }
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
          <span className="muted">Torches {partyMembers(state.party).reduce((sum, member) => sum + torchCount(member), 0)}</span>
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
            resolveAllyPick(allyPick, id, act);
            setAllyPick(null);
          }}
        />
      </aside>
      <section className="dungeon-main">
        {state.screen === 'combat' && state.combat && (
          <div className="turn-ribbon">
            {state.combat.queue.map((entry, index) => {
              const name = entry.side === 'party'
                ? partyMembers(state.party).find((member) => member.id === entry.id)?.name ?? 'Ally'
                : state.combat?.enemies.find((enemy) => enemy.id === entry.id)?.name ?? 'Foe';
              return (
                <span key={`${entry.id}-${index}`} className={index === state.combat?.turnIndex ? 'now' : ''}>
                  {name}
                </span>
              );
            })}
          </div>
        )}
        <div className={`view-wrap${state.screen === 'combat' ? ' combat-view' : ''}${playMode === 'party' ? ' follower-view' : ''}`}>
          <canvas ref={viewRef} width={960} height={540} onClick={onViewClick} />
          {state.screen !== 'combat' && <div className="compass-banner">Facing {facingName}</div>}
          {playMode === 'party' && (
            <div className="follow-banner">Following {partyLeader(state.party)?.name ?? 'the leader'}</div>
          )}
        </div>
        {state.screen === 'combat' && state.combat && (
          <div className="enemy-stage">
            {livingEnemies.map((enemy) => {
              const def = MONSTERS[enemy.templateId];
              return (
                <button key={enemy.id} className={selectedTarget === enemy.id ? 'primary' : ''} onClick={() => clickEnemy(enemy.id)}>
                  <strong>{enemy.name}</strong>
                  <span>{shownEnemy[enemy.id] ?? enemy.hp}/{enemy.maxHp}</span>
                  <span className="muted">{def?.undead ? 'Undead · weak to holy harm' : def?.specialNote ?? 'No weakness identified yet'}</span>
                </button>
              );
            })}
          </div>
        )}
        <div className="row heading-bar">
          <span className="gold">
            Facing {facingName} · ({run?.x},{run?.y})
          </span>
          <span className="muted">
            {DUNGEON_NAME} · Floor {(run?.floorIndex ?? 0) + 1}
          </span>
          {run && partyLit(state) && (
            <span className={lightStepsLeft(run) <= activeLight(run).warningSteps ? 'light-warn' : 'gold'}>
              {activeLight(run).label} · {lightStepsLeft(run) === 0 ? 'last step' : `${lightStepsLeft(run)} steps`}
              {run.lightKind === 'torch' && run.torchBearerId
                ? ` · ${partyMembers(state.party).find((member) => member.id === run.torchBearerId)?.name ?? 'Bearer'} holds it`
                : ' · light spells need no hand'}
            </span>
          )}
          {run && !partyLit(state) && (
            <span className="light-warn">Dark · −4 accuracy{state.screen === 'combat' ? ' in this fight' : ` · ${activeLight(run).viewDepth} tiles`}</span>
          )}
          {run && run.detectUntilStep >= run.steps && <span className="gold">Detect</span>}
          {state.screen !== 'combat' && (
            <span className="row mode-toggle">
              <button className={exploreMode === 'leader' ? 'primary' : ''} onClick={() => setExploreMode('leader')}>Leader</button>
              <button className={exploreMode === 'party' ? 'primary' : ''} onClick={() => setExploreMode('party')}>Party</button>
            </span>
          )}
        </div>
        {state.screen === 'dungeon' && playMode === 'leader' && (
          <>
            <div className="cmd-grid">
              <button onClick={() => act({ type: 'TURN', dir: 'left' })}>Turn Left</button>
              <button className="primary" onClick={() => act({ type: 'MOVE', dir: 'forward', now: now() })}>
                Forward
              </button>
              <button onClick={() => act({ type: 'TURN', dir: 'right' })}>Turn Right</button>
              <button onClick={() => act({ type: 'MOVE', dir: 'strafeLeft', now: now() })}>Strafe Left</button>
              <button onClick={() => act({ type: 'MOVE', dir: 'back', now: now() })}>Back</button>
              <button onClick={() => act({ type: 'MOVE', dir: 'strafeRight', now: now() })}>Strafe Right</button>
            </div>
            <div className="row dungeon-actions">
              <button onClick={() => act({ type: 'SEARCH' })}>Search</button>
              <label className="row">
                Disarm as
                <select value={chosenDisarmer} onChange={(e) => setDisarmWho(e.target.value)}>
                  {living.map((member) => (
                    <option key={member.id} value={member.id}>{member.name}</option>
                  ))}
                </select>
              </label>
              <button onClick={() => act({ type: 'DISARM', characterId: chosenDisarmer })}>Disarm</button>
              <button onClick={() => act({ type: 'OPEN_CHEST' })}>Open Chest</button>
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
                  Use stair
                </button>
              )}
            </div>
          </>
        )}
        {state.screen === 'dungeon' && playMode === 'party' && (
          <PartyUtilities
            state={state}
            act={act}
            chosenDisarmer={chosenDisarmer}
            setDisarmWho={setDisarmWho}
            living={living}
            onCamp={() => setCampSetup(true)}
            onOpenSheet={onOpenSheet}
            setAllyPick={setAllyPick}
          />
        )}
        {state.screen === 'dungeon' && (
          <>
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
            <CompanyOrder state={state} act={act} />
            {playMode === 'party' && <ExploreQuickSlots state={state} act={act} setAllyPick={setAllyPick} setSwapPick={setSwapPick} />}
            {playMode === 'party' && <ExploreItems state={state} act={act} setAllyPick={setAllyPick} />}
          </>
        )}
        {state.pendingTransition && (
          <div className="transition-prompt panel">
            <p>{state.pendingTransition.description}</p>
            <h3>{state.pendingTransition.prompt}</h3>
            <div className="row">
              <button className="primary" onClick={() => act({ type: 'CONFIRM_TRANSITION', now: now() })}>
                Yes
              </button>
              <button onClick={() => act({ type: 'CANCEL_TRANSITION' })}>No</button>
            </div>
          </div>
        )}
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
              {partyMembers(state.party).filter((member) => readyToTrain(member) || member.fieldTrained).map((member) => (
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
        {state.screen === 'combat' && state.combat && (
          <div
            className="panel combat-panel"
            onClick={() => {
              if (state.playbackSpeed === 'step' && holding) advanceBeat();
            }}
          >
            {state.combat.result && playbackDone ? (
              <div className="combat-summary">
                <h3>{state.combat.result.kind === 'victory' ? 'Victory' : 'Defeat'}</h3>
                {state.combat.result.kind === 'victory' ? (
                  <p>
                    {state.combat.result.fallenEnemies.join(', ')} defeated. {state.combat.result.xpEach} XP each.
                    {state.combat.result.coffer ? ' A coffer remains among the fallen.' : ' A purse can be counted.'}
                  </p>
                ) : (
                  <p>
                    {partyLeader(state.party)?.name ?? 'The hero'} is still fallen, or the whole company has fallen. The expedition ends, and the hero is carried back to Hearthwatch. Gold and loot found on this expedition are lost. Experience stays.
                    {state.combat.result.fallenEnemies.length > 0
                      ? ` Downed foes: ${state.combat.result.fallenEnemies.join(', ')}.`
                      : ''}
                  </p>
                )}
                {state.combat.result.fallenAllies.length > 0 && (
                  <p>Fallen: {state.combat.result.fallenAllies.join(', ')}.</p>
                )}
                <button className="primary" onClick={() => act({ type: 'ACK_COMBAT' })}>
                  Continue
                </button>
              </div>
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
                setSwapPick={setSwapPick}
                remainMs={remainMs}
                timerSeconds={timerSeconds}
                timerPaused={timerPaused}
                onAttackEnemy={clickEnemy}
              />
            )}
          </div>
        )}
        {allyPick && (
          <div className="target-prompt panel">
            <strong>{allyPick.prompt}</strong>
            <span className="muted">Click a party card or press its slot number. Esc cancels.</span>
            <button onClick={() => setAllyPick(null)}>Cancel</button>
          </div>
        )}
        {swapPick && (
          <div className="target-prompt panel">
            <strong>
              {swapPick.slotA == null ? 'Choose the first slot' : `Slot ${swapPick.slotA + 1} chosen. Choose the second slot`} for {SPELLS[swapPick.spellId]?.name ?? 'the swap'}.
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
        {state.screen === 'combat' && actor && (
          <div className="hero-loadout panel">
            <strong>{actor.name}</strong>
            <span>Main {actor.inventory.find((item) => item.instanceId === actor.equipment.mainHand) ? itemLabel(actor.inventory.find((item) => item.instanceId === actor.equipment.mainHand)!) : '—'}</span>
            <span>Backup {oneHandedBackup(actor) ? itemLabel(oneHandedBackup(actor)!) : '—'}</span>
            <span>Off-hand {actor.inventory.find((item) => item.instanceId === actor.equipment.offHand) ? itemLabel(actor.inventory.find((item) => item.instanceId === actor.equipment.offHand)!) : '—'}</span>
            <span>
              Quick{' '}
              {actor.inventory
                .filter((item) => resolveItem(item).usableInCombat && item.instanceId !== actor.equipment.mainHand)
                .slice(0, 3)
                .map((item) => itemLabel(item))
                .join(', ') || '—'}
            </span>
            <span>HP {actor.hp}/{actor.maxHp} · MP {actor.mp}/{actor.maxMp}</span>
          </div>
        )}
      </section>
      <aside className="panel dungeon-side">
        {playMode === 'leader' && (
          <>
            <h3>Automap</h3>
            <p className="gold map-caption">
              Facing {facingName} · ({run?.x},{run?.y})
            </p>
            <div className="automap">
              <canvas ref={mapRef} width={256} height={256} />
            </div>
            <ul className="map-legend">
              <li><span className="glyph exit" /> Exit to Hearthwatch</li>
              <li><span className="glyph down" /> Stairs down</li>
              <li><span className="glyph up" /> Stairs up</li>
            </ul>
            <p className="muted map-help">Arrow shows facing. Map stays centered on the party. WASD move, Q/E strafe. 1–3 quick cast.</p>
          </>
        )}
        {state.screen === 'combat' && state.combat && (
          <div className="row side-tabs">
            <button className={sideTab === 'log' ? 'primary' : ''} onClick={() => setSideTab('log')}>Log</button>
            <button className={sideTab === 'chat' ? 'primary' : ''} onClick={() => setSideTab('chat')}>Chat</button>
            <button onClick={() => act({ type: 'SET_COMBAT_DETAILS', show: !state.showCombatDetails })}>
              {state.showCombatDetails ? 'Hide dice' : 'Show dice'}
            </button>
          </div>
        )}
        {state.screen === 'combat' && state.combat && sideTab === 'log' ? (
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
        ) : state.screen !== 'combat' && playMode === 'leader' ? (
          <Log state={state} />
        ) : null}
        {(state.screen !== 'combat' || sideTab === 'chat' || playMode !== 'battle') && (
          <PartyChatPanel state={state} act={act} chatText={chatText} setChatText={setChatText} />
        )}
      </aside>
    </div>
  );
}

function PartyChatPanel({
  state,
  act,
  chatText,
  setChatText,
}: {
  state: GameState;
  act: (a: GameAction) => void;
  chatText: string;
  setChatText: (text: string) => void;
}) {
  const casters = partyMembers(state.party).filter(
    (member) => !member.dead && member.knownSpellIds.includes('mag_identify') && member.mp >= 3,
  );
  return (
    <div className="party-chat">
      <h3>Party chat</h3>
      <div className="chat-log">
        {(state.partyChat ?? []).length === 0 && <p className="muted">Notes and quick replies stay with the company.</p>}
        {[...(state.partyChat ?? [])].reverse().map((message) => (
          <div key={message.id} className={`chat-line ${message.kind}`}>
            <strong>{message.fromName}</strong> {message.text}
            {message.offer === 'light' && message.offerOpen && (
              <span className="row">
                <button className="primary" onClick={() => act({ type: 'ANSWER_LIGHT_OFFER', accept: true })}>Yes</button>
                <button onClick={() => act({ type: 'ANSWER_LIGHT_OFFER', accept: false })}>No</button>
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
        ))}
      </div>
      <div className="row">
        {['Wait here', "I'm ready", 'Need healing'].map((line) => (
          <button key={line} onClick={() => act({ type: 'SEND_CHAT', text: line })}>{line}</button>
        ))}
      </div>
      <form
        className="row"
        onSubmit={(event) => {
          event.preventDefault();
          act({ type: 'SEND_CHAT', text: chatText });
          setChatText('');
        }}
      >
        <input value={chatText} onChange={(e) => setChatText(e.target.value)} placeholder="Party note" />
        <button type="submit">Send</button>
      </form>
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
  setAllyPick,
}: {
  state: GameState;
  act: (a: GameAction) => void;
  chosenDisarmer: string;
  setDisarmWho: (id: string) => void;
  living: Character[];
  onCamp: () => void;
  onOpenSheet: () => void;
  setAllyPick: (pick: AllyPick | null) => void;
}) {
  const lightCaster = living.find((member) => member.knownSpellIds.includes('mag_light') && member.mp >= (SPELLS.mag_light?.manaCost ?? 2));
  const torch = living.flatMap((member) => member.inventory.map((item) => ({ member, item }))).find((entry) => entry.item.templateId === 'con_torch');
  const mercs = living.filter((member) => member.controller === 'ai');
  return (
    <div className="utility-grid panel">
      <button
        className="primary"
        disabled={!lightCaster}
        onClick={() => lightCaster && act({ type: 'CAST_EXPLORE', casterId: lightCaster.id, spellId: 'mag_light' })}
      >
        Cast Light
      </button>
      <button
        disabled={!torch && state.dungeon?.lightKind !== 'torch'}
        onClick={() => {
          if (state.dungeon?.lightKind === 'torch') {
            const next = living.find((member) => member.id !== state.dungeon?.torchBearerId);
            if (next) act({ type: 'SET_TORCH_BEARER', characterId: next.id });
            return;
          }
          if (torch) act({ type: 'USE_ITEM', characterId: torch.member.id, instanceId: torch.item.instanceId, targetId: torch.member.id });
        }}
      >
        Light / Pass Torch
      </button>
      <button onClick={() => act({ type: 'SEARCH' })}>Search</button>
      <label>
        Disarm as
        <select value={chosenDisarmer} onChange={(e) => setDisarmWho(e.target.value)}>
          {living.map((member) => (
            <option key={member.id} value={member.id}>{member.name}</option>
          ))}
        </select>
      </label>
      <button onClick={() => act({ type: 'DISARM', characterId: chosenDisarmer })}>Disarm</button>
      <button onClick={() => act({ type: 'OPEN_CHEST' })}>Open Chest</button>
      <button onClick={onCamp}>Camp</button>
      <button onClick={onOpenSheet}>Use Item</button>
      <button onClick={onOpenSheet}>Trade</button>
      <button onClick={onCamp}>Field Train</button>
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
              Auto-cast Light when dark
            </label>
          )}
        </div>
      ))}
      <ExploreItems state={state} act={act} setAllyPick={setAllyPick} />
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
        <span className="muted">Order</span>
        {state.party.map((member, index) =>
          member ? (
            <span key={member.id} className="march-slot">
              {index + 1}.{member.name}{partyLeader(state.party)?.id === member.id ? '*' : ''}{index < 3 ? 'F' : 'B'}
              {index > 0 && (
                <button onClick={() => act({ type: 'REORDER_PARTY', fromIndex: index, toIndex: index - 1 })}>‹</button>
              )}
              {index < 5 && (
                <button onClick={() => act({ type: 'REORDER_PARTY', fromIndex: index, toIndex: index + 1 })}>›</button>
              )}
            </span>
          ) : null,
        )}
        {!bearer && <span className="muted">no torch</span>}
      </div>
    </div>
  );
}

function ExploreQuickSlots({
  state,
  act,
  setAllyPick,
  setSwapPick,
}: {
  state: GameState;
  act: (a: GameAction) => void;
  setAllyPick: (pick: AllyPick | null) => void;
  setSwapPick: (pick: SwapPick | null) => void;
}) {
  const casters = partyMembers(state.party).filter((c) => !c.dead && c.exploreQuickSlots.some(Boolean));
  if (casters.length === 0) return null;
  return (
    <div className="quick-slots panel">
      {casters.map((caster) => (
        <div className="row" key={caster.id}>
          <span className="muted">{caster.name}</span>
          {caster.exploreQuickSlots.map((spellId, i) => (
            <button
              key={`${caster.id}-${i}`}
              disabled={!spellId || caster.mp < (SPELLS[spellId]?.manaCost ?? 99)}
              onClick={() => {
                if (!spellId) return;
                act({ type: 'SELECT_CHARACTER', characterId: caster.id });
                if (spellId === 'mag_identify') {
                  const owner = partyMembers(state.party).find((c) => c.inventory.some((item) => !item.isIdentified));
                  const item = owner?.inventory.find((entry) => !entry.isIdentified);
                  if (owner && item) {
                    act({
                      type: 'IDENTIFY_ITEM',
                      characterId: owner.id,
                      instanceId: item.instanceId,
                      method: 'spell',
                      casterId: caster.id,
                    });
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
              }}
            >
              {i + 1}. {spellId ? SPELLS[spellId]?.name ?? spellId : '—'}
            </button>
          ))}
        </div>
      ))}
      <p className="muted">Ally spells ask who receives them. Keys 1–3 cast the selected caster’s slots.</p>
    </div>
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
  setSwapPick,
  remainMs,
  timerSeconds,
  timerPaused,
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
  setSwapPick: (pick: SwapPick | null) => void;
  remainMs: number;
  timerSeconds: number;
  timerPaused: boolean;
  onAttackEnemy: (id: string) => void;
}) {
  const combat = state.combat!;
  const canAct = !!actor && !!actingAlly && actingAlly.controller !== 'ai' && actor.id === actingAlly.id && !allyPick && !holding;
  const remainSec = Math.ceil(remainMs / 1000);
  const [panel, setPanel] = useState<'none' | 'spells' | 'items'>('none');
  const beginSpell = (spellId: string) => {
    if (!actor) return;
    if (spellNeedsAlly(spellId)) {
      setAllyPick({
        source: 'combat-cast',
        spellId,
        prompt: `Choose who receives ${SPELLS[spellId].name}`,
        heal: spellIsHeal(spellId),
      });
      return;
    }
    if (spellNeedsEnemy(spellId)) {
      setEnemySpellId(spellId);
      return;
    }
    if (spellNeedsSwap(spellId)) {
      setSwapPick({ source: 'combat', casterId: actor.id, spellId, slotA: null });
      return;
    }
    act({ type: 'COMBAT_CAST', spellId, targetId: actor.id });
  };
  const attackerId = actorId;
  const markedTargetId = targetId;
  const slot = actor ? slotOf(state.party, actor.id) : -1;
  const strikeReason = actor && slot >= 0 ? strikeBlockReason(actor, slot, combat.space ?? 'room') : null;
  const canStrike = !!actor && slot >= 0 && canStrikeFromSlot(actor, slot, combat.space ?? 'room');
  return (
    <>
      <p className="fight-space">{combat.space === 'hallway' ? 'Hallway' : 'Room'}</p>
      {actor && fightAccuracyNotes(state, actor).map((note) => (
        <p className="light-warn" key={note} title={note}>{note}</p>
      ))}
      {combat.space === 'hallway' && (
        <p className="muted">Hallway: spears can strike from the back. Two-handed weapons are clumsier here. A weapon swap is a half turn.</p>
      )}
      {combat.space === 'room' && (
        <p className="muted">Room: every rank can strike, and a greatsword or battleaxe hits harder.</p>
      )}
      {beat !== 'idle' && (
        <p className="beat-label">{beat === 'open' ? 'Encounter' : beat === 'announce' ? 'Actor' : beat === 'target' ? 'Target' : 'Result'}</p>
      )}
      <p className="action-message" onClick={onAdvance}>{actionMessage || combat.banner}</p>
      {state.playbackSpeed === 'step' && holding && <p className="muted">Press Space or click to continue.</p>}
      {canAct && strikeReason && <p className="muted">{strikeReason}</p>}
      {actingAlly && actingAlly.controller !== 'ai' && timerSeconds > 0 && !holding && (
        <div className={`turn-timer${remainSec <= 5 ? ' urgent' : ''}`}>
          <span>
            {timerPaused ? 'Timer paused' : `${remainSec}s`}
          </span>
          <div className="turn-timer-bar">
            <span style={{ width: `${Math.max(0, Math.min(100, (remainMs / (timerSeconds * 1000)) * 100))}%` }} />
          </div>
        </div>
      )}
      {enemySpellId && (
        <div className="target-prompt inline">
          <strong>Choose who receives {SPELLS[enemySpellId]?.name ?? 'the spell'}</strong>
          <button onClick={() => setEnemySpellId(null)}>Cancel</button>
        </div>
      )}
      <div className="enemy-picks">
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
        <div className="combat-actions">
          <button className="primary" disabled={!selectedTarget || !canStrike} onClick={() => selectedTarget && act({ type: 'COMBAT_ATTACK', targetId: selectedTarget })}>
            Attack
          </button>
          <button className={panel === 'spells' ? 'primary' : ''} onClick={() => setPanel(panel === 'spells' ? 'none' : 'spells')}>
            Spells
          </button>
          <button className={panel === 'items' ? 'primary' : ''} onClick={() => setPanel(panel === 'items' ? 'none' : 'items')}>
            Item
          </button>
          <button onClick={() => act({ type: 'COMBAT_DEFEND' })}>Defend</button>
          <button onClick={() => act({ type: 'COMBAT_FLEE' })} disabled={!combat.canFlee || combat.fleeAttemptedRound === combat.round}>
            Flee
          </button>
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
          <button onClick={() => act({ type: 'COMBAT_BACKUP' })}>Swap Weapon (½ turn)</button>
        </div>
      )}
      {canAct && actor && abilitiesFor(actor.baseClass, actor.level, actor.lockedArtIds).length > 0 && (
        <ul className="ability-notes">
          {abilitiesFor(actor.baseClass, actor.level, actor.lockedArtIds).map((ability) => {
            const blocked = martialAbilityBlockReason(state, actor, ability.id);
            return (
              <li key={ability.id}>
                <strong>{ability.name}.</strong> {abilityEffectText(ability, actor.level)}
                {blocked ? ` ${blocked}` : ''}
              </li>
            );
          })}
        </ul>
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
      {canAct && actor && panel === 'spells' && (
        <div className="combat-actions">
          {actor.combatQuickSlots.map((spellId, i) => (
            <button
              key={`quick-${i}`}
              disabled={!spellId || actor.mp < (SPELLS[spellId ?? '']?.manaCost ?? 99)}
              onClick={() => spellId && beginSpell(spellId)}
            >
              {i + 1}. {spellId ? SPELLS[spellId]?.name ?? spellId : '—'}
            </button>
          ))}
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
        <p className="muted">Each companion has this long to act. If the clock runs out, they make a basic attack. The timer pauses while Party or Options is open. The Spell Book keeps the clock running.</p>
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
    if (!spell.allowInCombat) return 'Exploration only';
    if (state.combat?.result) return 'Fight over';
    if (caster.controller === 'ai') return 'Companions act on their own';
    if (!state.combat?.waitingActorId) return 'Wait for your turn';
    if (state.combat.waitingActorId !== caster.id) return 'Not this turn';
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
                    disabled={!!blocked}
                    onClick={() => onCast(caster.id, id)}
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
}: {
  state: GameState;
  act: (a: GameAction) => void;
  onClose: () => void;
  onOpenBook: () => void;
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
  const portraitChoices = portraitChoicesFor(selected);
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
            <PathPreview character={selected} />
            <h3>Equipped</h3>
            {(['mainHand', 'offHand', 'armor'] as const).map((slotName) => {
              const item = equipped(slotName);
              return (
                <div className="menu-item" key={slotName}>
                  <span>
                    {slotName === 'mainHand' ? 'Main hand' : slotName === 'offHand' ? 'Off hand' : 'Armor'}: <span className="sheet-ink">{item ? itemLabel(item) : '—'}</span>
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
          </div>
          <div>
            <h3>Inventory</h3>
            <p className="sheet-note">
              Pack {packSlotsUsed(selected)}/{PACK_SLOTS} · Weight {packWeight(selected)}/{carryCapacity(selected)}
              {isEncumbered(selected) ? ' · Encumbered' : ''}
              {torchCount(selected) ? ` · Torches ${torchCount(selected)}` : ''}
              {` · Party torches ${partyMembers(state.party).reduce((sum, member) => sum + torchCount(member), 0)}`}
            </p>
            {readyToTrain(selected) && <p className="ready-flag">Ready to train</p>}
            {selected.fieldTrained && <p className="sheet-note">Field trained. Finish the lesson at the Sixfold Hall for {hallFinishFee(selected)} gp.</p>}
            {selected.inventory.map((item) => (
              <div className="menu-item" key={item.instanceId}>
                <span className={`${rarityClass(item)} store-ware`}>
                  {itemIconUrl(item.templateId, item.quantity) && (
                    <img className="item-icon" src={itemIconUrl(item.templateId, item.quantity)} alt="" />
                  )}
                  <span className="sheet-ink">{itemLabel(item)}</span> ×{item.quantity}
                </span>
                {canManage && (
                  <span className="row">
                    {itemIsGear(item) && !Object.values(selected.equipment).includes(item.instanceId) && (
                      <button onClick={() => act({ type: 'EQUIP', characterId: selected.id, instanceId: item.instanceId })}>Equip</button>
                    )}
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
            ))}
            <h3>Spells</h3>
            <p className="sheet-ink">{selected.knownSpellIds.map((id) => SPELLS[id]?.name ?? id).join(', ') || 'None'}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

function ExploreItems({
  state,
  act,
  setAllyPick,
}: {
  state: GameState;
  act: (a: GameAction) => void;
  setAllyPick: (pick: AllyPick | null) => void;
}) {
  const users = partyMembers(state.party).filter((c) => !c.dead);
  const identifier = users.find((member) => member.knownSpellIds.includes('mag_identify'));
  return (
    <div className="panel explore-tools">
      <div className="row">
        {identifier &&
          users.flatMap((user) =>
            user.inventory
              .filter((item) => !item.isIdentified)
              .map((item) => (
                <button
                  key={item.instanceId}
                  onClick={() =>
                    act({
                      type: 'IDENTIFY_ITEM',
                      characterId: user.id,
                      instanceId: item.instanceId,
                      method: 'spell',
                      casterId: identifier.id,
                    })
                  }
                >
                  Identify {itemLabel({ ...item, isIdentified: false })} ({user.name})
                </button>
              )),
          )}
      </div>
      <div className="row" style={{ marginTop: '0.45rem' }}>
        {users.flatMap((user) =>
          user.inventory
            .filter((i) => resolveItem(i).usableInExploration && i.templateId !== 'camp_kit')
            .map((i) => (
              <button
                key={i.instanceId}
                onClick={() => {
                  if (resolveItem(i).lightKind) {
                    act({ type: 'USE_ITEM', characterId: user.id, instanceId: i.instanceId, targetId: user.id });
                    return;
                  }
                  setAllyPick({
                    source: 'explore-item',
                    characterId: user.id,
                    instanceId: i.instanceId,
                    prompt: resolveItem(i).revive ? `Choose a fallen companion for ${itemLabel(i)}` : `Choose who receives ${itemLabel(i)}`,
                    heal: !!resolveItem(i).healAmount,
                    revive: !!resolveItem(i).revive,
                  });
                }}
              >
                {user.name}: {itemLabel(i)}
              </button>
            )),
        )}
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
      <h2>{GILDED_FLAGON.name}</h2>
      <p className="building-kind">Tavern</p>
      <p>The hero takes a stool. Mercenaries wait by the hiring board. Each hero keeps a separate purse.</p>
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
          {hero.hirePool.map((offer) => (
            <div className="menu-item" key={offer.id}>
              <span>
                <strong>{offer.name}</strong> · {offer.role} · Lv {offer.level} · {offer.free ? 'Free' : `${offer.fee} gp`}
                <div>{offer.backstory}</div>
              </span>
              <button onClick={() => act({ type: 'HIRE_MERCENARY', offerId: offer.id })}>Hire</button>
            </div>
          ))}
          <h3>This Hero’s Mercenaries</h3>
          {hero.mercenaries.map((merc) => (
            <div className="menu-item" key={merc.character.id}>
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
  return `rarity-${resolveItem(item).rarity}`;
}

function learnerOf(character: Character): string {
  if (character.race === 'elf') return character.disciplines[0] ?? 'aether';
  return character.baseClass ?? 'fighter';
}

function PathPreview({ character }: { character: Character }) {
  const paths = pathPreviewFor(character);
  if (!paths.length) return null;
  return (
    <div className="path-preview">
      <h3>Coming later</h3>
      <p className="muted">Promotion paths and auras are shown here only. They are not open yet. Auras will touch the 2×3 neighbors: beside you, and the slot in front or behind.</p>
      {paths.map((path) => (
        <div key={path.id} className="path-card">
          <strong>{path.name}</strong>
          <p className="muted">{path.focus}</p>
          {path.auras.map((aura) => (
            <p key={aura.name} className="muted">{aura.name}: {aura.effect}</p>
          ))}
        </div>
      ))}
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
  return (
    <div className="stack">
      <p className="gold">One free respec under the new attribute rules.</p>
      {ATTR_KEYS.map((key) => (
        <div className="row" key={key}>
          <span>{key.toUpperCase()} {attrs[key]}</span>
          <button onClick={() => setAttrs((current) => ({ ...current, [key]: Math.max(8, current[key] - 1) }))}>−</button>
          <button
            onClick={() =>
              setAttrs((current) => {
                const nextScore = current[key] + 1;
                if (nextScore > 16) return current;
                const next = { ...current, [key]: nextScore };
                return pointBuySpent(next) > 24 ? current : next;
              })
            }
          >
            +
          </button>
        </div>
      ))}
      {character.race === 'human' && (
        <div className="row">
          <button className={humanKind === 'one' ? 'primary' : ''} onClick={() => setHumanKind('one')}>+2 to one</button>
          <button className={humanKind === 'two' ? 'primary' : ''} onClick={() => setHumanKind('two')}>+1 to two</button>
          {humanKind === 'one' ? (
            <select value={humanOne} onChange={(e) => setHumanOne(e.target.value as AttrKey)}>
              {ATTR_KEYS.map((key) => <option key={key} value={key}>{key}</option>)}
            </select>
          ) : (
            <>
              <select value={humanTwo[0]} onChange={(e) => setHumanTwo([e.target.value as AttrKey, humanTwo[1]])}>
                {ATTR_KEYS.map((key) => <option key={key} value={key}>{key}</option>)}
              </select>
              <select value={humanTwo[1]} onChange={(e) => setHumanTwo([humanTwo[0], e.target.value as AttrKey])}>
                {ATTR_KEYS.map((key) => <option key={key} value={key}>{key}</option>)}
              </select>
            </>
          )}
        </div>
      )}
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
    <div className="loot-layout">
      <section className="panel loot-panel">
        <p className="muted">A pause before the lid is lifted</p>
        <h2>{chest.title}</h2>
        <div className="chest-visual" aria-hidden="true">
          {art ? <img className="chest-art" src={art} alt="" /> : (
            <>
              <div className="chest-lid" />
              <div className="chest-body" />
            </>
          )}
        </div>
        <p>
          {chest.trapKnown
            ? chest.trap && !chest.disarmed
              ? 'The lock is trapped. Disarm it, or open and take the risk.'
              : 'The lock looks clean.'
            : 'Inspect the seams before trusting the lock.'}
          {chest.lockKnown && chest.locked && !chest.unlocked ? ' The lid is locked.' : ''}
        </p>
        <label className="row">
          Who tries
          <select value={who} onChange={(e) => setWho(e.target.value)}>
            {living.map((member) => (
              <option key={member.id} value={member.id}>{member.name}</option>
            ))}
          </select>
        </label>
        <div className="row">
          <button onClick={() => act({ type: 'INSPECT_CHEST' })}>Inspect</button>
          {chest.locked && !chest.unlocked && (
            <button onClick={() => act({ type: 'UNLOCK_CHEST', characterId: who })}>Work the lock</button>
          )}
          <button onClick={() => act({ type: 'DISARM_CHEST', characterId: who })} disabled={!chest.trap || chest.disarmed}>
            Attempt Disarm
          </button>
          <button className="primary" onClick={() => act({ type: 'OPEN_CHEST' })}>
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
        <PartyStrip state={state} act={act} />
      </aside>
    </div>
  );
}

function LootScreen({ state, act }: { state: GameState; act: (a: GameAction) => void }) {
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
        <div className="gold-count">
          <span className="muted">Gold</span>
          <strong>{goldShown}</strong>
        </div>
        <div className="loot-reveal-list">
          {shownItems.map((item, i) => (
            <button
              key={item.instanceId}
              className={`loot-card ${rarityClass(item)} ${current?.instanceId === item.instanceId ? 'active' : ''}`}
              onClick={() => setSelectedItem(item.instanceId)}
              style={{ animationDelay: `${i * 40}ms` }}
            >
              <strong>{itemLabel(item)}</strong>
              <span>
                {item.isIdentified ? RARITY_LABEL[resolveItem(item).rarity] : 'Unidentified'}
              </span>
            </button>
          ))}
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
                <button className={rarityClass(item)} onClick={() => setSelectedItem(item.instanceId)}>
                  {itemLabel(item)}
                </button>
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
        {current && (
          <div className={`loot-card ${rarityClass(current)}`}>
            <strong>{itemLabel(current)}</strong>
            <span>{current.isIdentified ? RARITY_LABEL[resolveItem(current).rarity] : 'Unknown until identified'}</span>
          </div>
        )}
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
              .filter((c) => !c.dead && c.knownSpellIds.includes('mag_identify') && c.mp >= 3)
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
              <button className="primary" onClick={() => act({ type: 'LOOT_EQUIP', instanceId: current.instanceId })}>
                Equip Now
              </button>
            )}
          </div>
        )}
        <PartyStrip state={state} act={act} />
      </aside>
    </div>
  );
}
