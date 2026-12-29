import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { DISCIPLINES, HUMAN_CLASSES, xpToReach } from '../data/progression';
import { IDENTIFY_COST, ITEMS, RARITY_LABEL, STORE_STOCK } from '../data/items';
import { itemIsGear, itemLabel, resolveItem } from '../rules/gear';
import { SPELLS, spellsForLearner } from '../data/spells';
import { CITY_NAME, DUNGEON_NAME } from '../data/dungeon';
import { GILDED_FLAGON, TAVERN_NAME, TEMPLE_CURE_COST, TEMPLE_REVIVE_COST } from '../data/town';
import { findMember, occupiedCount, partyMembers, slotOfMember } from '../rules/party';
import { createCharacter } from '../rules/character';
import { applyAction, rollAttributes } from '../rules/reducer';
import { createTitleState } from '../rules/newGame';
import { hasSave, loadFromLocalStorage, saveToLocalStorage } from '../rules/save';
import { characterAccuracy, characterDefense, slotOf } from '../rules/derived';
import { campAmbushChance } from '../rules/resources';
import { gearCompare } from '../rules/loot';
import type { Character, CombatImpact, DisciplineId, GameAction, GameState, HumanClassId, ItemInstance, RaceId } from '../rules/types';
import { tileAt } from '../data/dungeon';
import { drawAutomap, drawDungeonView, enemyHitsForState, type ViewFeedback } from '../render/dungeonView';
import tavernArt from '../assets/images/tavern_social_hub_1798498023821.jpg';
import mapArt from '../assets/images/overworld_region_map_1798498023731.jpg';
import dungeonArt from '../assets/images/dungeon_corridor_hero_1798498023986.jpg';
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

function spellIsHeal(spellId: string): boolean {
  return !!SPELLS[spellId]?.effectKinds.includes('heal');
}

type AllyPick =
  | { source: 'combat-cast'; spellId: string; prompt: string; heal: boolean }
  | { source: 'combat-item'; instanceId: string; prompt: string; heal: boolean }
  | { source: 'explore-cast'; casterId: string; spellId: string; prompt: string; heal: boolean }
  | { source: 'explore-item'; characterId: string; instanceId: string; prompt: string; heal: boolean };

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
  if (c.race === 'elf') {
    const disc = DISCIPLINES.find((d) => d.id === c.disciplines[0]);
    return `Elf · ${disc?.name ?? 'Aether'}`;
  }
  const cls = HUMAN_CLASSES.find((h) => h.id === c.baseClass);
  return `Human · ${cls?.name ?? 'Adventurer'}`;
}

export function App() {
  const [state, setState] = useState<GameState>(() => createTitleState(Date.now() % 100000, Date.now()));
  const [saveExists, setSaveExists] = useState(() => hasSave());
  const [feedback, setFeedback] = useState<ViewFeedback>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [bookOpen, setBookOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [allyPick, setAllyPick] = useState<AllyPick | null>(null);
  const [enemySpellId, setEnemySpellId] = useState<string | null>(null);
  const [selectedEnemyId, setSelectedEnemyId] = useState<string | null>(null);
  const feedbackRef = useRef<ViewFeedback>(null);
  const prevRef = useRef(state);
  const viewRef = useRef<HTMLCanvasElement>(null);
  const mapRef = useRef<HTMLCanvasElement>(null);
  const selectedEnemyRef = useRef<string | null>(null);
  feedbackRef.current = feedback;
  selectedEnemyRef.current = selectedEnemyId;
  const overlayOpen = sheetOpen || bookOpen || optionsOpen;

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
        if (state.pendingTransition) act({ type: 'CANCEL_TRANSITION' });
        return;
      }
      if (allyPick && e.key >= '1' && e.key <= '6') {
        const slot = state.party[Number(e.key) - 1];
        if (slot && !slot.dead && slot.hp > 0) {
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
        if (e.key === 'c') act({ type: 'START_CAMP' });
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
          if (spellNeedsAlly(spellId)) {
            setAllyPick({
              source: 'explore-cast',
              casterId: caster.id,
              spellId,
              prompt: `Choose who receives ${SPELLS[spellId].name}`,
              heal: spellIsHeal(spellId),
            });
            return;
          }
          act({
            type: 'CAST_EXPLORE',
            casterId: caster.id,
            spellId,
            targetId: caster.id,
            slotA: 0,
            slotB: 3,
          });
        }
      }
      if (state.screen === 'combat' && state.combat && !state.combat.result && !allyPick) {
        if (e.key === '1' || e.key === '2' || e.key === '3') {
          const actorId = state.combat.waitingActorId;
          const actor = findMember(state.party, actorId);
          const spellId = actor?.combatQuickSlots[Number(e.key) - 1];
          if (!actor || !spellId) return;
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
          act({ type: 'COMBAT_CAST', spellId, targetId: actor.id, slotA: 0, slotB: 5 });
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state, sheetOpen, bookOpen, allyPick]);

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
        drawDungeonView(viewRef.current, state, t, feedbackRef.current, selectedEnemyRef.current);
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
      {state.screen === 'create' && <CreateParty state={state} act={act} setState={setState} />}
      {state.screen === 'town' && <Town state={state} act={act} onOpenSheet={() => setSheetOpen(true)} />}
      {(state.screen === 'dungeon' || state.screen === 'combat' || state.screen === 'camp') && (
        <DungeonHud
          state={state}
          act={act}
          viewRef={viewRef}
          mapRef={mapRef}
          onOpenSheet={() => setSheetOpen(true)}
          onOpenBook={() => setBookOpen(true)}
          overlayOpen={overlayOpen}
          allyPick={allyPick}
          setAllyPick={setAllyPick}
          enemySpellId={enemySpellId}
          setEnemySpellId={setEnemySpellId}
          selectedEnemyId={selectedEnemyId}
          setSelectedEnemyId={setSelectedEnemyId}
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
      {bookOpen && <SpellBook state={state} act={act} onClose={() => setBookOpen(false)} />}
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
        <p>Form a company of six. Take the lantern. Map the Sunken Ossuary.</p>
        <div className="stack" style={{ marginTop: '1.2rem' }}>
          <button className="primary" onClick={onNew}>
            New Company
          </button>
          <button onClick={onContinue} disabled={!saveExists}>
            Continue Saved Company
          </button>
        </div>
      </div>
    </div>
  );
}

function CreateParty({
  state,
  act,
  setState,
}: {
  state: GameState;
  act: (a: GameAction) => void;
  setState: (s: GameState | ((p: GameState) => GameState)) => void;
}) {
  const [name, setName] = useState('Aldric');
  const [race, setRace] = useState<RaceId>('human');
  const [klass, setKlass] = useState<HumanClassId>('fighter');
  const [discipline, setDiscipline] = useState<DisciplineId>('aether');
  const [attrs, setAttrs] = useState(() => rollAttributes(state.rngSeed, 1).attributes);
  const elfChoices = DISCIPLINES.filter((d) => d.race === 'elf' && d.playable);

  const add = () => {
    const id = `chr_${occupiedCount(state.party) + 1}_${Date.now().toString(16)}`;
    const character = createCharacter({
      id,
      name: name.trim() || 'Nameless',
      race,
      baseClass: race === 'human' ? klass : undefined,
      discipline: race === 'elf' ? discipline : undefined,
      attributes: attrs,
      instanceIds: [0, 1, 2].map((i) => `${id}_g${i}`),
    });
    act({ type: 'ADD_CHARACTER', character });
    setAttrs(rollAttributes(state.rngSeed + occupiedCount(state.party) + 3, 11).attributes);
  };

  const fillRecommended = () => {
    const roster: { name: string; race: RaceId; baseClass?: HumanClassId }[] = [
      { name: 'Aldric', race: 'human', baseClass: 'fighter' },
      { name: 'Branna', race: 'human', baseClass: 'fighter' },
      { name: 'Mira', race: 'human', baseClass: 'cleric' },
      { name: 'Soren', race: 'human', baseClass: 'mage' },
      { name: 'Lyra', race: 'elf' },
      { name: 'Pim', race: 'human', baseClass: 'rogue' },
    ];
    let next = state;
    roster.forEach((r, i) => {
      if (occupiedCount(next.party) >= 6) return;
      const rolled = rollAttributes(next.rngSeed + i * 9, 20 + i);
      const id = `chr_rec_${i}`;
      const character = createCharacter({
        id,
        name: r.name,
        race: r.race,
        baseClass: r.baseClass,
        discipline: r.race === 'elf' ? 'aether' : undefined,
        attributes: rolled.attributes,
        instanceIds: [0, 1, 2].map((n) => `${id}_g${n}`),
      });
      next = dispatch(next, { type: 'ADD_CHARACTER', character });
    });
    setState(next);
  };

  return (
    <div className="create-layout">
      <section className="panel">
        <h2>Raise Adventurers</h2>
        <p className="muted">Slots 1–3 fight in front. Slots 4–6 are the back row. Order matters.</p>
        <div className="row">
          <label>
            Name
            <input value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label>
            Race
            <select value={race} onChange={(e) => setRace(e.target.value as RaceId)}>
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
                  stats={`HP ${choice.baseHp} · +${choice.hpPerLevel}/level · Attacks with ${choice.attackStat.toUpperCase()}${
                    choice.id === 'cleric' ? ' · Casts with FAITH' : choice.id === 'mage' ? ' · Casts with INT' : ''
                  }`}
                  starters={
                    choice.startingSpells.length
                      ? `${choice.starterNote} Starts with ${choice.startingSpells.map((id) => SPELLS[id]?.name ?? id).join(', ')}.`
                      : choice.starterNote
                  }
                  later={`Later: ${choice.promotions[0].name} or ${choice.promotions[1].name}`}
                  onClick={() => setKlass(choice.id)}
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
                  stats={`HP ${choice.baseHp} · +${choice.hpPerLevel}/level · Attacks with ${choice.attackStat.toUpperCase()} · Casts with INT`}
                  starters={`Starts with ${choice.startingSpells.map((id) => SPELLS[id]?.name ?? id).join(', ')}`}
                  later={`Later weave: ${choice.promotions[0].name} or ${choice.promotions[1].name}`}
                  onClick={() => setDiscipline(choice.id)}
                />
              ))}
            </div>
          </>
        )}
        <div className="stat-grid" style={{ margin: '0.8rem 0' }}>
          {Object.entries(attrs).map(([k, v]) => (
            <div key={k}>
              <div className="muted">{k === 'faith' ? 'FAITH' : k.toUpperCase()}</div>
              <strong>{v}</strong>
            </div>
          ))}
        </div>
        <div className="row">
          <button onClick={() => setAttrs(rollAttributes(Date.now() % 99991, occupiedCount(state.party) + 5).attributes)}>
            Reroll Attributes
          </button>
          <button className="primary" onClick={add} disabled={occupiedCount(state.party) >= 6}>
            Add to Company
          </button>
          <button onClick={fillRecommended}>Fill Recommended Six</button>
        </div>
      </section>
      <section className="panel">
        <h3>Marching Order</h3>
        <PartyStrip state={state} act={act} />
        <div className="row" style={{ marginTop: '0.8rem' }}>
          <button
            className="primary"
            disabled={occupiedCount(state.party) === 0}
            onClick={() => act({ type: 'FINISH_CREATION', now: Date.now() })}
          >
            Enter Hearthwatch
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
  onOpenSheet,
  openOnClick = false,
  allyPick = null,
  onPickAlly,
}: {
  state: GameState;
  act: (a: GameAction) => void;
  impacts?: CombatImpact[];
  onOpenSheet?: () => void;
  openOnClick?: boolean;
  allyPick?: AllyPick | null;
  onPickAlly?: (id: string) => void;
}) {
  const suggested = allyPick?.heal ? mostWoundedAllyId(state) : undefined;
  return (
    <div className={`party-strip${allyPick ? ' targeting' : ''}`}>
      {Array.from({ length: 6 }).map((_, i) => {
        const c = state.party[i];
        if (!c) {
          return (
            <div key={i} className="slot-card muted">
              Slot {i + 1}
              <div>{i < 3 ? 'Front' : 'Back'}</div>
            </div>
          );
        }
        const impact = [...impacts].reverse().find((hit) => hit.targetId === c.id);
        const valid = !!allyPick && !c.dead && c.hp > 0;
        return (
          <button
            key={c.id}
            className={`slot-card ${state.selectedCharacterId === c.id ? 'active' : ''} ${c.dead ? 'dead' : ''} ${impact ? 'struck' : ''} ${valid ? 'valid-target' : ''} ${suggested === c.id ? 'suggested-target' : ''}`}
            onClick={() => {
              if (allyPick && valid) {
                onPickAlly?.(c.id);
                return;
              }
              act({ type: 'SELECT_CHARACTER', characterId: c.id });
              if (openOnClick) onOpenSheet?.();
            }}
          >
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
            {impact && <div className={`float-num ${impact.delta < 0 ? 'hurt' : impact.delta > 0 ? 'heal' : ''}`}>{impact.text}</div>}
            <div className="who">
              {i + 1}. {c.name}
            </div>
            <div className="muted">
              {classLabel(c)} · Lv {c.level}
            </div>
            <div className="bar hp">
              <span style={{ width: `${(c.hp / Math.max(1, c.maxHp)) * 100}%` }} />
            </div>
            <div className="muted">
              HP {c.hp}/{c.maxHp}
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
            backgroundImage: `url(${state.townBuilding === 'tavern' ? tavernArt : state.townBuilding === 'square' ? mapArt : dungeonArt})`,
          }}
        >
          <div className="caption">
            <h2 style={{ margin: 0 }}>{CITY_NAME}</h2>
            <div className="muted">Walled city above the Sunken Ossuary</div>
          </div>
        </div>
        {state.townBuilding === 'square' && (
          <div className="building-grid" style={{ marginTop: '0.8rem' }}>
            <button className="building-card" onClick={() => act({ type: 'ENTER_BUILDING', building: 'tavern' })}>
              <strong>{TAVERN_NAME}</strong>
              One companion takes a stool. The rest wait outside.
            </button>
            <button className="building-card" onClick={() => act({ type: 'ENTER_BUILDING', building: 'inn' })}>
              <strong>Inn</strong>
              Safe full recovery and the company ledger.
            </button>
            <button className="building-card" onClick={() => act({ type: 'ENTER_BUILDING', building: 'store' })}>
              <strong>Store</strong>
              Steel, leather, kits, and phials.
            </button>
            <button className="building-card" onClick={() => act({ type: 'ENTER_BUILDING', building: 'temple' })}>
              <strong>Temple</strong>
              Heal the living. Raise the fallen. Draw poison.
            </button>
            <button className="building-card" onClick={() => act({ type: 'ENTER_BUILDING', building: 'training' })}>
              <strong>Training Grounds</strong>
              Spend XP. Promotion rites come later.
            </button>
            <button className="building-card" onClick={() => act({ type: 'ENTER_DUNGEON', now: Date.now() })}>
              <strong>{DUNGEON_NAME}</strong>
              Descend. The leader holds the lantern.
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
                <h2>Inn</h2>
                <p>A night under a real roof restores every living companion. The inn is safe.</p>
                <div className="row">
                  <button className="primary" onClick={() => act({ type: 'INN_REST', now: Date.now() })}>
                    Rest and Recover
                  </button>
                  <button onClick={() => act({ type: 'INN_SAVE', now: Date.now() })}>Save Company</button>
                </div>
              </>
            )}
            {state.townBuilding === 'temple' && (
              <>
                <h2>Temple</h2>
                <div className="row">
                  <button className="primary" onClick={() => act({ type: 'TEMPLE_HEAL' })}>
                    Heal Party (1 gp per missing HP)
                  </button>
                  <button onClick={() => act({ type: 'TEMPLE_CURE' })}>Cure Poison ({TEMPLE_CURE_COST} gp)</button>
                </div>
                <div className="stack" style={{ marginTop: '0.6rem' }}>
                  {partyMembers(state.party)
                    .filter((c) => c.dead)
                    .map((c) => (
                      <button key={c.id} onClick={() => act({ type: 'TEMPLE_REVIVE', characterId: c.id })}>
                        Revive {c.name} ({TEMPLE_REVIVE_COST} gp)
                      </button>
                    ))}
                </div>
                <IdentifyList state={state} act={act} method="temple" />
              </>
            )}
            {state.townBuilding === 'store' && selected && (
              <>
                <h2>Store</h2>
                <p className="muted">Buying for {selected.name}. Select a portrait to change buyer.</p>
                {STORE_STOCK.map((id) => {
                  const tmpl = ITEMS[id];
                  return (
                    <div className="menu-item" key={id}>
                      <span>
                        {tmpl.name} <span className="muted">{tmpl.baseValueGold} gp</span>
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
                    <span className={rarityClass(item)}>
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
                      <button onClick={() => act({ type: 'EQUIP', characterId: selected.id, instanceId: item.instanceId })}>
                        Equip
                      </button>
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
                <h2>Training Grounds</h2>
                {partyMembers(state.party).map((c) => {
                  const need = xpToReach(c.level + 1);
                  return (
                    <div className="menu-item" key={c.id}>
                      <span>
                        {c.name} · Lv {c.level} · XP {c.xp}/{need}
                      </span>
                      <button
                        className="primary"
                        disabled={c.xp < need}
                        onClick={() => act({ type: 'TRAIN_LEVEL_UP', characterId: c.id })}
                      >
                        Level Up
                      </button>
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
        <h3>Company</h3>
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
  onOpenBook,
  overlayOpen,
  allyPick,
  setAllyPick,
  enemySpellId,
  setEnemySpellId,
  selectedEnemyId,
  setSelectedEnemyId,
}: {
  state: GameState;
  act: (a: GameAction) => void;
  viewRef: RefObject<HTMLCanvasElement | null>;
  mapRef: RefObject<HTMLCanvasElement | null>;
  onOpenSheet: () => void;
  onOpenBook: () => void;
  overlayOpen: boolean;
  allyPick: AllyPick | null;
  setAllyPick: (pick: AllyPick | null) => void;
  enemySpellId: string | null;
  setEnemySpellId: (id: string | null) => void;
  selectedEnemyId: string | null;
  setSelectedEnemyId: (id: string | null) => void;
}) {
  const run = state.dungeon;
  const livingEnemies = state.combat?.enemies.filter((e) => e.hp > 0) ?? [];
  const selectedTarget = selectedEnemyId && livingEnemies.some((e) => e.id === selectedEnemyId) ? selectedEnemyId : livingEnemies[0]?.id;
  const casters = partyMembers(state.party).filter((c) => !c.dead && c.knownSpellIds.length > 0);
  const now = () => Date.now();
  const actingId = state.combat?.waitingActorId;
  const actor = findMember(state.party, actingId ?? null);

  const facingName = useMemo(() => ['North', 'East', 'South', 'West'][run?.facing ?? 0], [run?.facing]);
  const turnRef = state.combat?.queue[state.combat.turnIndex];
  const resolving = state.screen === 'combat' && !!state.combat && !state.combat.result;
  const actingEnemy = resolving && turnRef?.side === 'enemy'
    ? state.combat?.enemies.find((e) => e.id === turnRef?.id)
    : null;
  const actingAlly = resolving && turnRef?.side === 'party' ? findMember(state.party, turnRef.id) : null;
  const autoAdvance = resolving && turnRef?.side === 'enemy';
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
    if (selectedTarget && selectedTarget !== selectedEnemyId) setSelectedEnemyId(selectedTarget);
  }, [selectedTarget, selectedEnemyId, setSelectedEnemyId]);

  useEffect(() => {
    if (!autoAdvance) return;
    const id = window.setTimeout(() => act({ type: 'COMBAT_ADVANCE' }), 700);
    return () => window.clearTimeout(id);
  }, [autoAdvance, state.combat?.turnIndex, state.combat?.round, state.combat?.impactSeq, state.combat?.phase]);

  useEffect(() => {
    const full = timerSeconds * 1000;
    remainRef.current = full;
    setRemainMs(full);
  }, [state.combat?.turnSeq, timerSeconds]);

  useEffect(() => {
    if (!actingAlly || !state.combat || state.combat.result || timerSeconds <= 0 || overlayOpen) return;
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
  }, [actingAlly?.id, state.combat?.turnSeq, timerSeconds, overlayOpen, state.combat?.result]);

  const clickEnemy = (enemyId: string) => {
    setSelectedEnemyId(enemyId);
    if (!actingAlly || allyPick) return;
    if (enemySpellId) {
      act({ type: 'COMBAT_CAST', spellId: enemySpellId, targetId: enemyId, slotA: 0, slotB: 5 });
      setEnemySpellId(null);
      return;
    }
    act({ type: 'COMBAT_ATTACK', targetId: enemyId });
  };

  const onViewClick = (event: { clientX: number; clientY: number; currentTarget: HTMLCanvasElement }) => {
    if (state.screen !== 'combat' || !state.combat || state.combat.result) return;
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
    <div className="dungeon-layout">
      <section className="dungeon-main">
        <div className={`view-wrap${state.screen === 'combat' ? ' combat-view' : ''}`}>
          <canvas ref={viewRef} width={960} height={540} onClick={onViewClick} />
          <div className="compass-banner">Facing {facingName}</div>
        </div>
        <div className="row heading-bar">
          <span className="gold">
            Facing {facingName} · ({run?.x},{run?.y})
          </span>
          <span className="muted">
            {DUNGEON_NAME} · Floor {(run?.floorIndex ?? 0) + 1}
          </span>
          {run && run.lightUntilStep >= run.steps && <span className="gold">Light</span>}
          {run && run.detectUntilStep >= run.steps && <span className="gold">Detect</span>}
        </div>
        {state.screen === 'dungeon' && (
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
              <button onClick={() => act({ type: 'DISARM' })}>Disarm</button>
              <button onClick={() => act({ type: 'OPEN_CHEST' })}>Open Chest</button>
              <button onClick={() => act({ type: 'START_CAMP' })}>Camp</button>
              {onTransition && !state.pendingTransition && (
                <button className="primary" onClick={() => act({ type: 'REOPEN_TRANSITION' })}>
                  Use stair
                </button>
              )}
              <button onClick={onOpenSheet}>Party</button>
              <button onClick={onOpenBook}>Spell Book</button>
            </div>
            <ExploreQuickSlots state={state} act={act} setAllyPick={setAllyPick} />
            <ExploreMagic state={state} act={act} casters={casters} setAllyPick={setAllyPick} />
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
                campAmbushChance(
                  run.floorIndex,
                  state.camp.ambushRolled
                    ? Math.max(0, run.consecutiveRestsOnFloor - 1)
                    : run.consecutiveRestsOnFloor,
                ) * 100,
              )}
              % after consecutive rests on this floor.
            </p>
            <button onClick={() => act({ type: 'BREAK_CAMP' })}>Break Camp</button>
          </div>
        )}
        {state.screen === 'combat' && state.combat && (
          <div className="panel combat-panel">
            {state.combat.result ? (
              <div className="combat-summary">
                <h3>{state.combat.result.kind === 'victory' ? 'Victory' : 'Defeat'}</h3>
                {state.combat.result.kind === 'victory' ? (
                  <p>
                    {state.combat.result.fallenEnemies.join(', ')} defeated. {state.combat.result.xpEach} XP each
                    ({state.combat.result.xpTotal} total).
                    {state.combat.result.coffer ? ' A coffer remains among the fallen.' : ' A purse can be counted.'}
                  </p>
                ) : (
                  <p>
                    The company falls. No XP, no gold.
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
                livingEnemies={livingEnemies}
                actingEnemy={actingEnemy}
                actingAlly={actingAlly}
                onOpenBook={onOpenBook}
                allyPick={allyPick}
                setAllyPick={setAllyPick}
                enemySpellId={enemySpellId}
                setEnemySpellId={setEnemySpellId}
                remainMs={remainMs}
                timerSeconds={timerSeconds}
                overlayOpen={overlayOpen}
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
        <PartyStrip
          state={state}
          act={act}
          impacts={state.combat?.impacts ?? []}
          onOpenSheet={onOpenSheet}
          allyPick={allyPick}
          onPickAlly={(id) => {
            if (!allyPick) return;
            resolveAllyPick(allyPick, id, act);
            setAllyPick(null);
          }}
        />
      </section>
      <aside className="panel dungeon-side">
        {state.screen === 'combat' && state.combat ? (
          <>
            <h3>Play-by-play</h3>
            <div className="log combat-log side-combat-log">
              <div className="muted">Newest first</div>
              {[...state.combat.log].reverse().map((line, i) => (
                <div key={`${state.combat!.log.length - i}-${line}`}>{line}</div>
              ))}
            </div>
          </>
        ) : (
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
            <Log state={state} />
          </>
        )}
      </aside>
    </div>
  );
}

function ExploreQuickSlots({
  state,
  act,
  setAllyPick,
}: {
  state: GameState;
  act: (a: GameAction) => void;
  setAllyPick: (pick: AllyPick | null) => void;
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
                if (spellNeedsAlly(spellId)) {
                  setAllyPick({
                    source: 'explore-cast',
                    casterId: caster.id,
                    spellId,
                    prompt: `Choose who receives ${SPELLS[spellId].name}`,
                    heal: spellIsHeal(spellId),
                  });
                  return;
                }
                act({
                  type: 'CAST_EXPLORE',
                  casterId: caster.id,
                  spellId,
                  targetId: caster.id,
                  slotA: 0,
                  slotB: 3,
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
  actingEnemy,
  actingAlly,
  onOpenBook,
  allyPick,
  setAllyPick,
  enemySpellId,
  setEnemySpellId,
  remainMs,
  timerSeconds,
  overlayOpen,
  onAttackEnemy,
}: {
  state: GameState;
  act: (a: GameAction) => void;
  actor: Character | null | undefined;
  selectedTarget: string | undefined;
  livingEnemies: { id: string; name: string; hp: number; maxHp: number }[];
  actingEnemy: { name: string } | null | undefined;
  actingAlly: Character | null | undefined;
  onOpenBook: () => void;
  allyPick: AllyPick | null;
  setAllyPick: (pick: AllyPick | null) => void;
  enemySpellId: string | null;
  setEnemySpellId: (id: string | null) => void;
  remainMs: number;
  timerSeconds: number;
  overlayOpen: boolean;
  onAttackEnemy: (id: string) => void;
}) {
  const combat = state.combat!;
  const canAct = !!actor && !!actingAlly && actor.id === actingAlly.id && !allyPick;
  const remainSec = Math.ceil(remainMs / 1000);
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
    act({ type: 'COMBAT_CAST', spellId, targetId: actor.id, slotA: 0, slotB: 5 });
  };
  return (
    <>
      <h3>
        Combat · Round {combat.round}
        {actingAlly ? ` · ${actingAlly.name}'s turn` : actingEnemy ? ` · ${actingEnemy.name} is acting` : ''}
      </h3>
      {actingAlly && timerSeconds > 0 && (
        <div className={`turn-timer${remainSec <= 5 ? ' urgent' : ''}`}>
          <span>
            {overlayOpen ? 'Timer paused' : `${remainSec}s`}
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
      <div className="turn-order">
        {combat.queue.map((ref, i) => {
          const name =
            ref.side === 'party'
              ? (findMember(state.party, ref.id)?.name ?? 'Ally')
              : (combat.enemies.find((e) => e.id === ref.id)?.name ?? 'Foe');
          const down =
            ref.side === 'party'
              ? !!findMember(state.party, ref.id)?.dead
              : (combat.enemies.find((e) => e.id === ref.id)?.hp ?? 0) <= 0;
          return (
            <span key={`${ref.id}-${i}`} className={`turn-chip${i === combat.turnIndex ? ' current' : ''}${down ? ' down' : ''}`}>
              {name}
            </span>
          );
        })}
      </div>
      <div className="enemy-picks">
        {livingEnemies.map((e) => (
          <button
            key={e.id}
            className={selectedTarget === e.id ? 'primary selected-foe' : ''}
            onClick={() => onAttackEnemy(e.id)}
          >
            {e.name} {e.hp}/{e.maxHp}
          </button>
        ))}
      </div>
      <div className="row combat-commit">
        <button onClick={() => act({ type: 'COMBAT_FLEE' })} disabled={!combat.canFlee || !actingAlly}>
          Flee
        </button>
      </div>
      {canAct && actor && (
        <div className="combat-actions">
          <button className="primary" disabled={!selectedTarget} onClick={() => selectedTarget && act({ type: 'COMBAT_ATTACK', targetId: selectedTarget })}>
            Attack
          </button>
          <button onClick={() => act({ type: 'COMBAT_DEFEND' })}>Defend</button>
          {actor.combatQuickSlots.map((spellId, i) => (
            <button
              key={`quick-${i}`}
              disabled={!spellId || actor.mp < (SPELLS[spellId ?? '']?.manaCost ?? 99)}
              onClick={() => spellId && beginSpell(spellId)}
            >
              {i + 1}. {spellId ? SPELLS[spellId]?.name ?? spellId : '—'}
            </button>
          ))}
          <CombatSpellPicker actor={actor} onCast={beginSpell} />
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
                Use {itemLabel(i)}
              </button>
            ))}
          <button onClick={onOpenBook}>Spell Book</button>
        </div>
      )}
      {actingEnemy && <p className="gold">Watching {actingEnemy.name} act…</p>}
      {!actingAlly && !actingEnemy && <p className="muted">Click a foe in the view or the list to attack on your turn.</p>}
    </>
  );
}

function CombatSpellPicker({
  actor,
  onCast,
}: {
  actor: Character;
  onCast: (spellId: string) => void;
}) {
  const spells = actor.knownSpellIds.filter((id) => SPELLS[id]?.allowInCombat);
  const [spellId, setSpellId] = useState(spells[0] ?? '');
  const spell = SPELLS[spells.includes(spellId) ? spellId : spells[0] ?? ''];
  if (!spells.length) return null;
  return (
    <span className="row combat-spell-pick">
      <select value={spell?.id ?? ''} onChange={(e) => setSpellId(e.target.value)}>
        {spells.map((id) => (
          <option key={id} value={id}>
            {SPELLS[id].name} ({SPELLS[id].manaCost})
          </option>
        ))}
      </select>
      <button disabled={!spell || actor.mp < spell.manaCost} onClick={() => spell && onCast(spell.id)}>
        Cast
      </button>
    </span>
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
        <p className="muted">Each companion has this long to act. If the clock runs out, they make a basic attack. The timer pauses while Party, Spell Book, or Options is open.</p>
      </div>
    </div>
  );
}

function SpellBook({
  state,
  act,
  onClose,
}: {
  state: GameState;
  act: (a: GameAction) => void;
  onClose: () => void;
}) {
  const casters = partyMembers(state.party).filter((c) => c.knownSpellIds.length > 0);
  const [casterId, setCasterId] = useState(state.selectedCharacterId && casters.some((c) => c.id === state.selectedCharacterId) ? state.selectedCharacterId : casters[0]?.id ?? '');
  const caster = casters.find((c) => c.id === casterId) ?? casters[0];
  const usage = (id: string) => {
    const spell = SPELLS[id];
    if (!spell) return '—';
    if (spell.allowInCombat && spell.allowInExploration) return 'Combat and exploration';
    if (spell.allowInCombat) return 'Combat';
    return 'Exploration';
  };
  return (
    <div className="overlay">
      <div className="overlay-card panel spell-book">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2>Spell Book</h2>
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
            <p className="muted">Assign three combat slots and three exploration slots. Keys 1–3 use them.</p>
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
            <div className="spell-book-list">
              {(['utility', 'both', 'combat'] as const).map((use) => {
                const rows = caster.knownSpellIds.filter((id) => SPELLS[id]?.use === use);
                if (!rows.length) return null;
                return (
                  <div key={use}>
                    <h3>{use === 'utility' ? 'Utility' : use === 'both' ? 'Utility and combat' : 'Combat'}</h3>
                    <table className="spell-table">
                      <thead>
                        <tr>
                          <th>Spell</th>
                          <th>Mana</th>
                          <th>Role</th>
                          <th>Tags</th>
                          <th>Effect</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((id) => {
                          const spell = SPELLS[id];
                          return (
                            <tr key={id}>
                              <td>{spell?.name ?? id}</td>
                              <td>{spell?.manaCost ?? '—'}</td>
                              <td>{spell?.role ?? '—'}</td>
                              <td>{spell?.effectKinds.join(', ') ?? usage(id)}</td>
                              <td>{spell?.description ?? ''}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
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
  const artKey = selected.race === 'elf' ? selected.disciplines[0] : selected.baseClass;
  const canManage = state.screen === 'town' || state.screen === 'dungeon';
  const equipped = (slotName: 'mainHand' | 'offHand' | 'armor') => {
    const id = selected.equipment[slotName];
    return selected.inventory.find((i) => i.instanceId === id);
  };
  return (
    <div className="overlay">
      <div className="overlay-card panel character-sheet">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2>Character Sheet</h2>
          <span className="gold">{state.gold} gp</span>
          <button onClick={onClose}>Close</button>
        </div>
        <div className="row">
          {members.map((c) => (
            <button key={c.id} className={c.id === selected.id ? 'primary' : ''} onClick={() => act({ type: 'SELECT_CHARACTER', characterId: c.id })}>
              {c.name}
            </button>
          ))}
        </div>
        <div className="sheet-columns">
          <div>
        <div className="sheet-head">
          {artKey && CLASS_ART[artKey] && <img src={CLASS_ART[artKey]} alt="" />}
          <div>
            <h3>{selected.name}</h3>
            <p className="muted">{classLabel(selected)}</p>
            <p>
              Level {selected.level} · XP {selected.xp}/{nextXp} to next
            </p>
            <p>
              HP {selected.hp}/{selected.maxHp} · MP {selected.mp}/{selected.maxMp}
            </p>
            <p>
              Accuracy {Math.round(characterAccuracy(selected))} · Defense {characterDefense(selected, slot)}
            </p>
          </div>
        </div>
        <div className="stat-grid">
          {Object.entries(selected.attributes).map(([k, v]) => (
            <div key={k}>
              <div className="muted">{k === 'faith' ? 'FAITH' : k.toUpperCase()}</div>
              <strong>{v}</strong>
            </div>
          ))}
        </div>
        <h3>Equipped</h3>
        {(['mainHand', 'offHand', 'armor'] as const).map((slotName) => {
          const item = equipped(slotName);
          return (
            <div className="menu-item" key={slotName}>
              <span>
                {slotName}: {item ? itemLabel(item) : '—'}
              </span>
              {item && canManage && (
                <button onClick={() => act({ type: 'UNEQUIP', characterId: selected.id, slot: slotName })}>Unequip</button>
              )}
            </div>
          );
        })}
        <h3>Buffs and conditions</h3>
        {selected.activeMealBuff && <p className="gold">Tavern aftertaste: {selected.activeMealBuff.name}</p>}
        {selected.statuses.length === 0 && !selected.activeMealBuff && <p className="muted">None.</p>}
        {selected.statuses.map((s) => (
          <p key={s.id}>
            {s.id} · {s.remaining} rounds
          </p>
        ))}
        {selected.dead && <p className="gold">Fallen</p>}
          </div>
          <div>
        <h3>Inventory</h3>
        {selected.inventory.map((item) => (
          <div className="menu-item" key={item.instanceId}>
            <span className={rarityClass(item)}>
              {itemLabel(item)} ×{item.quantity}
            </span>
            {canManage && (
              <span className="row">
                <button onClick={() => act({ type: 'EQUIP', characterId: selected.id, instanceId: item.instanceId })}>Equip</button>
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
                  Give
                </button>
                <button onClick={() => act({ type: 'DROP_ITEM', characterId: selected.id, instanceId: item.instanceId })}>Drop</button>
              </span>
            )}
          </div>
        ))}
        <h3>Spells</h3>
        <p className="muted">{selected.knownSpellIds.map((id) => SPELLS[id]?.name ?? id).join(', ') || 'None'}</p>
        {selected.knownSpellIds.length > 0 && <button onClick={onOpenBook}>Open Spell Book</button>}
          </div>
        </div>
      </div>
    </div>
  );
}

function ExploreMagic({
  state,
  act,
  casters,
  setAllyPick,
}: {
  state: GameState;
  act: (a: GameAction) => void;
  casters: Character[];
  setAllyPick: (pick: AllyPick | null) => void;
}) {
  const [casterId, setCasterId] = useState(casters[0]?.id ?? '');
  const caster = casters.find((c) => c.id === casterId) ?? casters[0];
  const spells = caster?.knownSpellIds.filter((id) => SPELLS[id]?.allowInExploration && id !== 'mag_identify') ?? [];
  const [spellId, setSpellId] = useState(spells[0] ?? '');
  const users = partyMembers(state.party).filter((c) => !c.dead);
  const chosen = spells.includes(spellId) ? spellId : spells[0];
  return (
    <div className="panel explore-tools">
      {caster && (
        <div className="row">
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
          <select value={chosen ?? ''} onChange={(e) => setSpellId(e.target.value)}>
            {spells.map((id) => (
              <option key={id} value={id}>
                {SPELLS[id].name} ({SPELLS[id].manaCost})
              </option>
            ))}
          </select>
          <button
            disabled={!spells.length}
            onClick={() => {
              if (!chosen) return;
              if (spellNeedsAlly(chosen)) {
                setAllyPick({
                  source: 'explore-cast',
                  casterId: caster.id,
                  spellId: chosen,
                  prompt: `Choose who receives ${SPELLS[chosen].name}`,
                  heal: spellIsHeal(chosen),
                });
                return;
              }
              act({
                type: 'CAST_EXPLORE',
                casterId: caster.id,
                spellId: chosen,
                targetId: caster.id,
                slotA: 0,
                slotB: 3,
              });
            }}
          >
            Cast
          </button>
          {caster?.knownSpellIds.includes('mag_identify') &&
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
                        casterId: caster.id,
                      })
                    }
                  >
                    Identify {itemLabel({ ...item, isIdentified: false })} ({user.name})
                  </button>
                )),
            )}
        </div>
      )}
      <div className="row" style={{ marginTop: caster ? '0.45rem' : 0 }}>
        {users.flatMap((user) =>
          user.inventory
            .filter((i) => resolveItem(i).usableInExploration && i.templateId !== 'camp_kit')
            .map((i) => (
              <button
                key={i.instanceId}
                onClick={() =>
                  setAllyPick({
                    source: 'explore-item',
                    characterId: user.id,
                    instanceId: i.instanceId,
                    prompt: `Choose who receives ${itemLabel(i)}`,
                    heal: !!resolveItem(i).healAmount,
                  })
                }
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
  const guest = findMember(state.party, state.tavernGuestId);
  const waiting = partyMembers(state.party).filter((c) => c.id !== guest?.id);
  const drinks = GILDED_FLAGON.menu.filter((item) => item.kind === 'drink');
  const food = GILDED_FLAGON.menu.filter((item) => item.kind === 'food');

  return (
    <>
      <h2>{GILDED_FLAGON.name}</h2>
      <p>{GILDED_FLAGON.greeting}</p>
      {!guest && (
        <div className="stack">
          <p className="muted">Who goes in?</p>
          {partyMembers(state.party).map((c) => (
            <button key={c.id} onClick={() => act({ type: 'TAVERN_ENTER', characterId: c.id })}>
              Send {c.name} inside
            </button>
          ))}
        </div>
      )}
      {guest && (
        <>
          <p>
            <strong>{guest.name}</strong> has the stool.
            {waiting.length > 0 && (
              <span className="muted"> Waiting outside: {waiting.map((c) => c.name).join(', ')}.</span>
            )}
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
        <h1>{state.screen === 'victory' ? 'The Warden Falls' : 'The Company Falls'}</h1>
        <p>
          {state.screen === 'victory'
            ? 'The Sunken Ossuary is quiet. Return to Hearthwatch with the spoils.'
            : 'The dark keeps what it takes. Survivors, if any, may seek the temple.'}
        </p>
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
        {state.screen === 'defeat' && (
          <button onClick={() => act({ type: 'RETURN_TO_TOWN', now: Date.now() })}>Carry the Fallen Home</button>
        )}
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

function IdentifyList({
  state,
  act,
  method,
}: {
  state: GameState;
  act: (a: GameAction) => void;
  method: 'store' | 'temple';
}) {
  const rows = partyMembers(state.party).flatMap((member) =>
    member.inventory
      .filter((item) => !item.isIdentified || (method === 'temple' && resolveItem(item).cursed))
      .map((item) => ({ member, item })),
  );
  if (rows.length === 0) return <p className="muted">No unknown or cursed pieces need attention.</p>;
  return (
    <div className="stack" style={{ marginTop: '0.7rem' }}>
      <h3>{method === 'temple' ? 'Identify and unbind' : 'Identify'}</h3>
      {rows.map(({ member, item }) => (
        <div className="menu-item" key={item.instanceId}>
          <span className={rarityClass(item)}>
            {member.name}: {itemLabel(item)}
          </span>
          <span className="row">
            {!item.isIdentified && (
              <button
                onClick={() =>
                  act({ type: 'IDENTIFY_ITEM', characterId: member.id, instanceId: item.instanceId, method })
                }
              >
                Identify ({IDENTIFY_COST[resolveItem(item).rarity] + (method === 'temple' ? 4 : 0)} gp)
              </button>
            )}
            {method === 'temple' && item.isIdentified && resolveItem(item).cursed && (
              <button onClick={() => act({ type: 'TEMPLE_UNCURSE', characterId: member.id, instanceId: item.instanceId })}>
                Break Curse (40 gp)
              </button>
            )}
          </span>
        </div>
      ))}
    </div>
  );
}

function ChestScreen({ state, act }: { state: GameState; act: (a: GameAction) => void }) {
  const chest = state.chest!;
  return (
    <div className="loot-layout">
      <section className="panel loot-panel">
        <p className="muted">A pause before the lid is lifted</p>
        <h2>{chest.title}</h2>
        <div className="chest-visual" aria-hidden="true">
          <div className="chest-lid" />
          <div className="chest-body" />
        </div>
        <p>
          {chest.trapKnown
            ? chest.trap && !chest.disarmed
              ? 'The lock is trapped. Disarm it, or open and take the risk.'
              : 'The lock looks clean.'
            : 'Inspect the seams before trusting the lock.'}
        </p>
        <div className="row">
          <button onClick={() => act({ type: 'INSPECT_CHEST' })}>Inspect</button>
          <button onClick={() => act({ type: 'DISARM_CHEST' })} disabled={!chest.trap || chest.disarmed}>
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
        <h3>Company</h3>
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
