export type RaceId = 'human' | 'elf' | 'dwarf' | 'halfling';
export type HumanClassId = 'fighter' | 'cleric' | 'mage' | 'rogue' | 'ranger';
export type DisciplineId =
  | 'aether'
  | 'verdant'
  | 'umbral'
  | 'ironwork'
  | 'runecarving'
  | 'deepwatch'
  | 'skirmish'
  | 'legerdemain'
  | 'hearthcraft';
export type PromotionPathId = string;
export type Facing = 0 | 1 | 2 | 3; // N E S W
export type Screen =
  | 'title'
  | 'create'
  | 'select'
  | 'town'
  | 'dungeon'
  | 'combat'
  | 'camp'
  | 'chest'
  | 'loot'
  | 'defeat'
  | 'victory';
export type MercRole = 'guardian' | 'striker' | 'mender' | 'scout';
export type MercStance = 'aggressive' | 'balanced' | 'cautious';
export type ControllerKind = 'player' | 'ai';
export type PlaybackSpeed = 'normal' | 'fast' | 'step';
export type FightSpace = 'hallway' | 'room';
export type SurpriseSide = 'party' | 'enemy' | null;
export type TownBuilding = 'square' | 'inn' | 'temple' | 'store' | 'training' | 'tavern';
export type CapMode = 'soft' | 'hard' | 'uncapped';
export type WeaponReach = 'frontOnly' | 'frontOrPolearm' | 'ranged';
export type ItemCategory = 'weapon' | 'armor' | 'offhand' | 'consumable' | 'camp' | 'key';
export type ItemRarity = 'common' | 'fine' | 'rare' | 'relic';
export type MagicSchool = 'arcane' | 'divine' | 'aether' | 'verdant' | 'umbral' | 'runic';
export type SpellUse = 'utility' | 'combat' | 'both';
export type SpellEffectKind =
  | 'light'
  | 'detect'
  | 'heal'
  | 'cure'
  | 'identify'
  | 'damage'
  | 'control'
  | 'buff'
  | 'debuff'
  | 'ward'
  | 'swap'
  | 'regen'
  | 'resist'
  | 'holy'
  | 'revive';
export type SpellTarget =
  | 'self'
  | 'singleAlly'
  | 'party'
  | 'singleEnemy'
  | 'enemyGroup'
  | 'dungeon';
export type TrapKind = 'spikes' | 'poisonDart' | 'poisonNeedle' | 'gas';
export type StatusId =
  | 'poison'
  | 'graveoil'
  | 'bless'
  | 'ward'
  | 'slow'
  | 'defend'
  | 'sleep'
  | 'hold'
  | 'fear'
  | 'regen'
  | 'resist'
  | 'sanctuary'
  | 'hex'
  | 'weakened';
export type MonsterCategory = 'humanoid' | 'undead' | 'beast' | 'magical' | 'constructed' | 'boss';
export type MonsterSpecial = 'none' | 'poison' | 'pack' | 'drain' | 'bolt' | 'shock' | 'chill';
export type AffixStat = 'damage' | 'defense' | 'accuracy' | 'hp' | 'mp' | 'poisonResist';
export type CombatSide = 'party' | 'enemy';
export type CastStat = 'int' | 'faith';

export interface Attributes {
  str: number;
  dex: number;
  con: number;
  int: number;
  /** Faith. Cleric casting stat. */
  faith: number;
  luk: number;
}

export interface MealBuff {
  buffId: string;
  name: string;
  remainingExpeditions: number;
  accuracyBonus?: number;
  trapBonus?: number;
  mpRegenBonus?: number;
  defenseBonus?: number;
  /** Flat mana restored once when camp begins, while the meal still lasts. */
  campManaRestore?: number;
}

export interface AuraSlot {
  auraId: string | null;
  unlocked: boolean;
}

export interface GearAffix {
  id: string;
  label: string;
  kind: 'prefix' | 'suffix';
  stat: AffixStat;
  value: number;
}

export interface GeneratedGear {
  baseId: string;
  itemLevel: number;
  rarity: ItemRarity;
  name: string;
  unidentifiedName: string;
  category: ItemCategory;
  reach: WeaponReach;
  damageMin: number;
  damageMax: number;
  accuracyMod: number;
  defenseMod: number;
  hpBonus: number;
  mpBonus: number;
  poisonResist: number;
  affixes: GearAffix[];
  cursed: boolean;
  curseNote?: string;
  valueGold: number;
}

export interface HumanBonusChoice {
  kind: 'one' | 'two';
  keys: string[];
}

export interface ItemInstance {
  instanceId: string;
  templateId: string;
  isIdentified: boolean;
  quantity: number;
  generated?: GeneratedGear;
  /** Set when the Sanctum has broken a curse and the piece stays with the owner. */
  curseBroken?: boolean;
}

export interface StatusEffect {
  id: StatusId;
  remaining: number;
  potency: number;
}

export type PartySlot = Character | null;
export type PartySlots = [PartySlot, PartySlot, PartySlot, PartySlot, PartySlot, PartySlot];

export interface Character {
  id: string;
  name: string;
  race: RaceId;
  baseClass?: HumanClassId;
  /** First promotion path, chosen around Lv 10–12. Null until then. */
  promotedClass: PromotionPathId | null;
  disciplines: DisciplineId[];
  /** Elf/Dwarf/Halfling second discipline, woven at promotion. */
  secondaryDiscipline: DisciplineId | null;
  level: number;
  xp: number;
  attributes: Attributes;
  hp: number;
  maxHp: number;
  /** Level-1 hit points before gear: class or discipline base plus CON. */
  hpBase?: number;
  /** Stored gains for each level after the first. */
  levelHpGains?: number[];
  /** Last level-up roll, kept so the Mentors' Hall can show it. */
  lastHpRoll?: string;
  /** Last hall or field level, kept so the training card can show the summary. */
  lastLevelSummary?: {
    level: number;
    hpGain: number;
    roll: number;
    floored: number;
    die: number;
    conMod: number;
    spells: string[];
    arts: string[];
    maxHp: number;
    maxMp: number;
  };
  mp: number;
  maxMp: number;
  /** Linear 1–6 adjacency aura. Unlocks around Lv 16. */
  aura: AuraSlot;
  activeMealBuff: MealBuff | null;
  equipment: {
    mainHand?: string;
    offHand?: string;
    armor?: string;
  };
  inventory: ItemInstance[];
  knownSpellIds: string[];
  statuses: StatusEffect[];
  utilityReadyAtStep: Record<string, number>;
  combatQuickSlots: [string | null, string | null, string | null];
  exploreQuickSlots: [string | null, string | null, string | null];
  dead: boolean;
  /** Player heroes and later co-op guests act for themselves. Mercenaries use AI. */
  controller: ControllerKind;
  mercRole?: MercRole;
  stance?: MercStance;
  /** Healer stance: treat the party leader as the first patient. */
  guardLeader?: boolean;
  /** Handwriting used for filled values on this character's sheet. */
  sheetHand?: string;
  /** Placeholder portrait id. Fuller customization can replace this later. */
  portraitId?: string;
  /** Mercenary casts Light on their own when the corridor goes dark or a torch is nearly spent. */
  autoCastLight?: boolean;
  /** Field-trained in the dungeon. The hall still has to finish the lesson. */
  fieldTrained?: boolean;
  /** Hit points still owed from a field level, restored when hall training finishes. */
  fieldHpOwed?: number;
  /** Spells learned in the field that stay locked until hall training. */
  lockedSpellIds?: string[];
  /** Arts learned in the field that stay locked until hall training. */
  lockedArtIds?: string[];
  /** Shield set aside while this companion holds a lit torch. */
  stowedOffHand?: string;
  /** Fractional mana recovered while walking. */
  mpRegenCarry?: number;
  /** Rare +1 attribute gains already taken. Hook only; cap 2. */
  rareAttributeGains?: number;
  /** Promotion attribute points already spent. Hook only. */
  promotionAttributeSpend?: number;
  /** Old saves may respec once under the point-buy rules. */
  attributeRespecAvailable?: boolean;
  attributeRules?: 'pointbuy' | 'legacy';
  humanBonus?: HumanBonusChoice | null;
}

export interface EnemyInstance {
  id: string;
  templateId: string;
  name: string;
  hp: number;
  maxHp: number;
  defense: number;
  accuracy: number;
  damageMin: number;
  damageMax: number;
  agility: number;
  xp: number;
  gold: number;
  undead: boolean;
  category: MonsterCategory;
  special: MonsterSpecial;
  statuses: StatusEffect[];
  /** Spawn order. In a hallway only the first few living foes can melee. */
  rank: number;
}

export interface CombatantRef {
  side: CombatSide;
  id: string;
  initiative: number;
}

export interface CombatImpact {
  seq: number;
  targetId: string;
  side: CombatSide;
  delta: number;
  text: string;
  attackerId?: string;
  attackerName?: string;
}

export interface CombatResult {
  kind: 'victory' | 'defeat';
  xpEach: number;
  xpTotal: number;
  gold: number;
  coffer: boolean;
  fallenEnemies: string[];
  fallenAllies: string[];
}

export interface ChestEncounter {
  id: string;
  kind: 'chest' | 'cache' | 'coffer';
  title: string;
  trap: TrapKind | null;
  trapKnown: boolean;
  disarmed: boolean;
  /** Coffers may be locked. Room chests stay unlocked. */
  locked?: boolean;
  lockKnown?: boolean;
  unlocked?: boolean;
  gold: number;
  items: ItemInstance[];
  /** Coffer contents stay here until the lid is opened. Visible gold and items stay empty before that. */
  sealedGold?: number;
  sealedItems?: ItemInstance[];
  log: string[];
  afterBoss: boolean;
}

export interface LootSession {
  title: string;
  gold: number;
  items: ItemInstance[];
  revealedCount: number;
  phase: 'gold' | 'items' | 'assign';
  assignments: Record<string, string>;
  afterBoss: boolean;
}

export type PartyCommand =
  | { kind: 'attack'; targetId: string }
  | { kind: 'cast'; spellId: string; targetId?: string; slotA?: number; slotB?: number }
  | { kind: 'defend' }
  | { kind: 'item'; instanceId: string; targetId?: string };

/** Default seconds for a companion's turn. 0 turns the timer off. */
export const DEFAULT_TURN_TIMER_SECONDS = 25;

export interface CombatState {
  encounterId: string;
  source: 'wander' | 'fixed' | 'ambush' | 'boss';
  isBoss: boolean;
  canFlee: boolean;
  enemies: EnemyInstance[];
  queue: CombatantRef[];
  turnIndex: number;
  round: number;
  log: string[];
  fled: boolean;
  impacts: CombatImpact[];
  impactSeq: number;
  result: CombatResult | null;
  phase: 'resolve';
  banner: string;
  /** Increments whenever a living companion's turn begins, so the UI can restart the countdown. */
  turnSeq: number;
  waitingActorId: string | null;
  detailLog: string[];
  lastActorId: string | null;
  lastTargetId: string | null;
  /** Hallway or room for this fight, taken from the tile where it started. */
  space: FightSpace;
  surprise: SurpriseSide;
  /** Lines logged since the hero last finished a turn. */
  sinceHeroTurn: string[];
  /** Snapshot shown before the hero acts. */
  recap: string[];
  /** Result text of the latest resolved action, kept after the turn banner changes. */
  lastResultText: string;
  lastTargetName: string | null;
  /** Resolved actions waiting to be shown, so a hit and a later poison tick can play separately. */
  playbackQueue: CombatPlaybackEvent[];
  /** Round in which the company already tried to flee. One attempt per round. */
  fleeAttemptedRound?: number | null;
  abilityUses?: Record<string, number>;
  wardenCalled?: boolean;
  /** Second skeleton, called only for a company of six near a quarter health. */
  wardenCalledAgain?: boolean;
  /** True after the acting hero has spent the half-turn weapon swap. */
  halfTurnUsed?: boolean;
  ambushReady?: Record<string, boolean>;
  markedEnemyId?: string | null;
  interceptBy?: string | null;
  pendingBlowBonus?: number;
  /** Unscaled encounter group. Scaled fights award XP from this group, not from the monsters that appeared. */
  xpBaseIds?: string[];
  /** True when monster count or encounter rate was scaled for the expedition party size. */
  xpScaled?: boolean;
  /** Affix flourishes already spent this fight, keyed by character id. */
  affixSpent?: Record<string, string[]>;
  /** Arrows each companion loosed this fight, keyed by character id. */
  arrowsSpent?: Record<string, number>;
}

export interface CombatPlaybackEvent {
  actorId: string | null;
  actorName: string;
  targetId: string | null;
  targetName: string | null;
  text: string;
  impactSeq: number;
}

export interface PendingTransition {
  kind: 'descend' | 'ascend' | 'exit';
  prompt: string;
  description: string;
}

export interface CampState {
  ticksTotal: number;
  ticksDone: number;
  ambushRolled: boolean;
  interrupted: boolean;
  /** Living companion posted on watch, or null when the whole party rests. */
  watchId: string | null;
}

export interface ExpeditionFind {
  instanceId: string;
  name: string;
}

export interface ExpeditionLoss {
  goldLost: number;
  goldKept: number;
  itemsLost: string[];
  xpKept: boolean;
}

export interface RevealedMap {
  [floor: number]: boolean[][];
}

export interface DungeonRun {
  dungeonId: string;
  floorIndex: number;
  x: number;
  y: number;
  facing: Facing;
  revealed: RevealedMap;
  openedSecrets: string[];
  disarmedTraps: string[];
  triggeredTraps: string[];
  lootedChests: string[];
  revealedCaches: string[];
  defeatedFixed: string[];
  steps: number;
  lastStepAtMs: number;
  rapidStepChain: number;
  lightUntilStep: number;
  /** Active light source id from the light table, or null when only ambient sight remains. */
  lightKind: string | null;
  /** True after the fading warning has been logged for the current light. */
  lightWarnShown: boolean;
  detectUntilStep: number;
  trapSenseUntilStep: number;
  magicSenseUntilStep: number;
  consecutiveRestsOnFloor: number;
  stepsSinceEncounter: number;
  mealBuffId: string | null;
  /** Ordinary victories this expedition, used for the early gear find. */
  expeditionFights: number;
  /** Ordinary victories since the last equipment find. */
  fightsSinceGear: number;
  expeditionGearFound: boolean;
  /** Locked when the expedition starts. Mercenaries count fully. */
  expeditionPartySize: number;
  /** Companion holding a lit torch. Light spells need no bearer. */
  torchBearerId: string | null;
  /** Purse at the moment the expedition began. */
  expeditionGoldStart: number;
  /** Item instance ids carried in when the expedition began. */
  expeditionItemIds: string[];
  /** Gold found on this expedition, kept for the carried-home summary. */
  expeditionGoldFound: number;
  /** Named finds from this expedition. */
  expeditionFinds: ExpeditionFind[];
  /** Offers the player declined in a room, keyed as kind@floor:x:y. */
  declinedOffers?: string[];
}

export interface GameLogEntry {
  t: number;
  text: string;
}

export interface MercenaryRecord {
  character: Character;
  role: MercRole;
  backstory: string;
  stance: MercStance;
  hireFee: number;
  needsRecovery: boolean;
}

export interface MercOffer {
  id: string;
  name: string;
  role: MercRole;
  level: number;
  fee: number;
  backstory: string;
  free: boolean;
  portraitId?: string;
}

export interface HeroRecord {
  id: string;
  character: Character;
  gold: number;
  mercenaries: MercenaryRecord[];
  fieldIds: string[];
  startersClaimed: boolean;
  hirePool: MercOffer[];
  /** Last marching order, so the hero can stand in any slot. */
  formation?: Array<string | null>;
}

export interface PartyChatMessage {
  id: string;
  t: number;
  fromId: string | null;
  fromName: string;
  text: string;
  kind: 'note' | 'chat' | 'offer' | 'system';
  /** Open offer the party can answer. */
  offer?: 'light' | 'identify' | 'torch' | 'heal' | 'cure' | 'read' | 'drink';
  offerOpen?: boolean;
  /** Ties the Yes/No buttons to one posted offer. */
  offerId?: string;
  /** Short line that replaces the buttons after the offer is answered. */
  resolved?: string;
}

export interface IdentifyRequest {
  ownerId: string;
  instanceId: string;
  requesterId: string;
  open: boolean;
}

export interface LightOffer {
  id?: string;
  mercId: string;
  spellId: string;
  manaCost: number;
  open: boolean;
}

export interface TorchOffer {
  holderId: string;
  instanceId: string;
  open: boolean;
}

export interface CareOffer {
  id: string;
  mercId: string;
  spellId: string;
  targetId: string;
  kind: 'heal' | 'cure';
  open: boolean;
}

export interface ReadOffer {
  id: string;
  casterId: string;
  ownerId: string;
  instanceId: string;
  open: boolean;
}

export interface DrinkOffer {
  id: string;
  mercId: string;
  instanceId: string;
  kind: 'heal' | 'cure';
  open: boolean;
}

export const SAVE_VERSION = 2;

export interface GameState {
  version: 2;
  screen: Screen;
  rngSeed: number;
  rngCursor: number;
  gold: number;
  stash: ItemInstance[];
  /** Owned heroes. Each keeps a separate purse, pack, and mercenary roster. */
  heroes: HeroRecord[];
  activeHeroId: string | null;
  /** Fixed marching order. The hero leads the company and may stand in any slot. */
  party: PartySlots;
  townBuilding: TownBuilding;
  selectedCharacterId: string | null;
  /** The single character currently inside The Gilded Flagon. Others wait outside. */
  tavernGuestId: string | null;
  dungeon: DungeonRun | null;
  combat: CombatState | null;
  camp: CampState | null;
  chest: ChestEncounter | null;
  loot: LootSession | null;
  pendingTransition: PendingTransition | null;
  /** Known chest trap waiting on Open anyway, Disarm, or Cancel. */
  pendingChestOpen?: { characterId: string; prompt: string } | null;
  /** Trap result kept on screen after the chest gives way to loot. */
  trapBanner?: string | null;
  /** Seconds allowed for each companion turn. 0 disables the timer. Host-chosen for later co-op. */
  turnTimerSeconds: number;
  playbackSpeed: PlaybackSpeed;
  showCombatDetails: boolean;
  pendingBossVictory: boolean;
  log: GameLogEntry[];
  lastSaveAt: number | null;
  lastCombatResult: CombatResult | null;
  /** Set when a fallen hero is carried home and expedition gains are lost. */
  expeditionLoss: ExpeditionLoss | null;
  bossDefeated: boolean;
  createdAt: number;
  /** Leader peer for later co-op. Solo uses 'local'. */
  leaderPeerId: string;
  /** Local party notes and quick replies. Ready for later co-op peers. */
  partyChat: PartyChatMessage[];
  identifyRequest: IdentifyRequest | null;
  lightOffer: LightOffer | null;
  /** Post-fight heal or cure offer. Mana is spent only after Yes. */
  careOffer?: CareOffer | null;
  /** Identify offer posted when unknown gear is picked up. */
  readOffer?: ReadOffer | null;
  /** Out-of-combat potion offer. A mercenary drinks only after Yes. */
  drinkOffer?: DrinkOffer | null;
  /** Spare-torch offer posted when the lit torch is about to run out. */
  torchOffer?: TorchOffer | null;
  /** Player asked to cut camera motion. System prefers-reduced-motion still applies on its own. */
  reduceMotion?: boolean;
  /** Short arrival note after mercenaries finish training in town. */
  townNotice?: string | null;
  /** Why the last equip click failed, shown beside that item. */
  equipNotice?: {
    instanceId: string;
    characterId: string;
    reason: string;
    torch: boolean;
    fromLoot: boolean;
  } | null;
  /** Inline note when equipping stows something else. */
  equipSwapNote?: {
    characterId: string;
    instanceId: string;
    text: string;
  } | null;
  /** Old saves receive one quiver for each bow user, once. */
  ammoKitGranted?: boolean;
}

export interface GameEvent {
  type: string;
  message?: string;
  payload?: Record<string, unknown>;
}

export interface ActionResult {
  state: GameState;
  events: GameEvent[];
}

export type MoveDir = 'forward' | 'back' | 'strafeLeft' | 'strafeRight';
export type TurnDir = 'left' | 'right';

export type GameAction =
  | { type: 'NEW_GAME'; seed: number; now: number }
  | { type: 'LOAD_STATE'; state: GameState }
  | { type: 'ADD_CHARACTER'; character: Character; slotIndex?: number }
  | { type: 'REMOVE_CHARACTER'; characterId: string }
  | { type: 'REORDER_PARTY'; fromIndex: number; toIndex: number }
  | { type: 'MOVE_PARTY'; fromIndex: number; toIndex: number }
  | { type: 'OPEN_CHARACTER_SELECT' }
  | { type: 'PLAY_HERO'; heroId: string }
  | { type: 'BEGIN_CREATE_HERO' }
  | { type: 'HIRE_MERCENARY'; offerId: string }
  | { type: 'CLAIM_STARTERS' }
  | { type: 'CLAIM_FREE_MERCENARY' }
  | { type: 'SET_MERC_FIELD'; mercenaryId: string; fielded: boolean }
  | { type: 'SET_MERC_STANCE'; mercenaryId: string; stance: MercStance }
  | { type: 'SET_MERC_GUARD_LEADER'; mercenaryId: string; enabled: boolean }
  | { type: 'DISMISS_MERCENARY'; mercenaryId: string }
  | { type: 'TEMPLE_RECOVER_MERC'; mercenaryId: string }
  | { type: 'SET_PLAYBACK_SPEED'; speed: PlaybackSpeed }
  | { type: 'SET_COMBAT_DETAILS'; show: boolean }
  | { type: 'TAVERN_ENTER'; characterId: string }
  | { type: 'TAVERN_LEAVE' }
  | { type: 'FINISH_CREATION'; now: number }
  | { type: 'ENTER_BUILDING'; building: TownBuilding }
  | { type: 'INN_REST'; now: number }
  | { type: 'INN_SAVE'; now: number }
  | { type: 'TEMPLE_HEAL' }
  | { type: 'TEMPLE_REVIVE'; characterId: string }
  | { type: 'TEMPLE_BUY_DRAUGHT'; characterId: string }
  | { type: 'TEMPLE_CURE' }
  | { type: 'STORE_BUY'; templateId: string; characterId: string }
  | { type: 'STORE_SELL'; instanceId: string; characterId: string }
  | { type: 'EQUIP'; characterId: string; instanceId: string }
  | { type: 'UNEQUIP'; characterId: string; slot: 'mainHand' | 'offHand' | 'armor' }
  | { type: 'TRAIN_LEVEL_UP'; characterId: string }
  | { type: 'DISMISS_TOWN_NOTICE' }
  | { type: 'FIELD_TRAIN'; characterId: string }
  | { type: 'TAVERN_MEAL'; mealId: string }
  | { type: 'ENTER_DUNGEON'; now: number }
  | { type: 'MOVE'; dir: MoveDir; now: number }
  | { type: 'CONFIRM_TRANSITION'; now: number }
  | { type: 'CANCEL_TRANSITION' }
  | { type: 'REOPEN_TRANSITION' }
  | { type: 'TURN'; dir: TurnDir }
  | { type: 'SEARCH' }
  | { type: 'DISARM'; characterId?: string }
  | { type: 'OPEN_CHEST'; characterId?: string; confirmed?: boolean }
  | { type: 'CANCEL_CHEST_OPEN' }
  | { type: 'INSPECT_CHEST' }
  | { type: 'DISARM_CHEST'; characterId?: string }
  | { type: 'UNLOCK_CHEST'; characterId: string }
  | { type: 'LEAVE_CHEST' }
  | { type: 'LOOT_REVEAL_NEXT' }
  | { type: 'LOOT_ASSIGN'; instanceId: string; characterId: string }
  | { type: 'LOOT_EQUIP'; instanceId: string }
  | { type: 'EQUIP_PASS_TORCH'; characterId: string; instanceId: string; bearerId: string; fromLoot: boolean }
  | { type: 'EQUIP_CAST_LIGHT'; characterId: string; instanceId: string; casterId: string; fromLoot: boolean }
  | { type: 'DISMISS_EQUIP_NOTICE' }
  | { type: 'LOOT_FINISH' }
  | { type: 'IDENTIFY_ITEM'; characterId: string; instanceId: string; method: 'spell' | 'store' | 'temple'; casterId?: string }
  | { type: 'TEMPLE_UNCURSE'; characterId: string; instanceId: string }
  | { type: 'CAST_EXPLORE'; casterId: string; spellId: string; targetId?: string; slotA?: number; slotB?: number; instanceId?: string }
  | { type: 'USE_ITEM'; characterId: string; instanceId: string; targetId?: string }
  | { type: 'START_CAMP'; watchId?: string | null }
  | { type: 'CAMP_TICK' }
  | { type: 'BREAK_CAMP' }
  | { type: 'SET_TORCH_BEARER'; characterId: string }
  | { type: 'COMBAT_ATTACK'; targetId: string }
  | { type: 'COMBAT_PASS_TORCH'; characterId: string }
  | { type: 'COMBAT_BACKUP'; instanceId?: string }
  | { type: 'COMBAT_CAST'; spellId: string; targetId?: string; slotA?: number; slotB?: number }
  | { type: 'COMBAT_ITEM'; instanceId: string; targetId?: string }
  | { type: 'COMBAT_DEFEND' }
  | { type: 'COMBAT_FLEE' }
  | { type: 'COMBAT_ABILITY'; abilityId: string; targetId?: string }
  | { type: 'RESPEC_ATTRIBUTES'; characterId: string; attributes: Attributes; humanBonus?: HumanBonusChoice | null }
  | { type: 'COMBAT_ADVANCE_ENEMY' }
  | { type: 'COMBAT_ADVANCE' }
  | { type: 'COMBAT_TIMEOUT'; spellId?: string; targetId?: string }
  | { type: 'SET_TURN_TIMER'; seconds: number }
  | { type: 'ACK_COMBAT' }
  | { type: 'SET_QUICK_SLOT'; characterId: string; mode: 'combat' | 'explore'; index: 0 | 1 | 2; spellId: string | null }
  | { type: 'GIVE_ITEM'; fromId: string; toId: string; instanceId: string }
  | { type: 'DROP_ITEM'; characterId: string; instanceId: string }
  | { type: 'SCRAP_ITEM'; characterId: string; instanceId: string }
  | { type: 'ASK_IDENTIFY'; characterId: string; instanceId: string }
  | { type: 'ACCEPT_IDENTIFY'; casterId: string }
  | { type: 'DECLINE_IDENTIFY' }
  | { type: 'SEND_CHAT'; text: string; fromId?: string }
  | { type: 'ANSWER_LIGHT_OFFER'; accept: boolean; offerId?: string }
  | { type: 'ANSWER_CARE_OFFER'; accept: boolean; offerId?: string }
  | { type: 'ANSWER_READ_OFFER'; accept: boolean; offerId?: string }
  | { type: 'ANSWER_DRINK_OFFER'; accept: boolean; offerId?: string }
  | { type: 'ANSWER_TORCH_OFFER'; accept: boolean }
  | { type: 'SET_REDUCE_MOTION'; enabled: boolean }
  | { type: 'SET_AUTO_LIGHT'; characterId: string; enabled: boolean }
  | { type: 'ORDER_MERC_SPELL'; casterId: string; spellId: string }
  | { type: 'RETURN_TO_TOWN'; now: number }
  | { type: 'SELECT_CHARACTER'; characterId: string }
  | { type: 'SET_SHEET_HAND'; characterId: string; handId: string }
  | { type: 'SET_PORTRAIT'; characterId: string; portraitId: string }
  | { type: 'DISMISS_END' };

export const FACING_DELTA: Record<Facing, { dx: number; dy: number }> = {
  0: { dx: 0, dy: -1 },
  1: { dx: 1, dy: 0 },
  2: { dx: 0, dy: 1 },
  3: { dx: -1, dy: 0 },
};

export const SAVE_KEY = 'bastion-of-six-save-v1';
export const MAP_SIZE = 16;
export const FRONT_SLOTS = [0, 1, 2];
export const BACK_SLOTS = [3, 4, 5];

/** 2x3 adjacency: same-row neighbors plus the slot directly in front or behind. Empty slots do not pass through. */
export function adjacentSlots(slotIndex: number): number[] {
  const table: Record<number, number[]> = {
    0: [1, 3],
    1: [0, 2, 4],
    2: [1, 5],
    3: [0, 4],
    4: [1, 3, 5],
    5: [2, 4],
  };
  return table[slotIndex] ?? [];
}
