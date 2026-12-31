// The contract between modules. Only types and tiny constants live here.
// Change it only with the lead's agreement: every module depends on it.

export type Suit = 'S' | 'H' | 'D' | 'C';
/** 11 = Jack, 12 = Queen, 13 = King, 14 = Ace. */
export type Rank = 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14;
export type Foil = 'gilded' | 'loaded' | 'lead' | 'wild' | 'glass' | 'ghost';
export interface Card { id: number; rank: Rank; suit: Suit; foil: Foil | null }
/** The two ways a hand can be sorted. */
export type SortOrder = 'rank' | 'suit';

export type HandType =
  | 'high' | 'pair' | 'twoPair' | 'three' | 'straight' | 'flush'
  | 'fullHouse' | 'four' | 'straightFlush' | 'royal' | 'five';

export interface HandScore {
  type: HandType;
  /** Subset of the played cards that score. */
  scoring: Card[];
  /** The suit the House had banned as it was thrown: cards of it are in `scoring` but count for nothing but their foil. */
  bannedSuit?: Suit;
  chips: number;
  mult: number;
  /** chips * mult * the run's damage multiplier: the hand's score, before crit. */
  damage: number;
  /** What each projectile or blow of the attack deals: `damage` times the hand's share. */
  hit: number;
  critHit: number;
  /** Set on a High Card thrown straight after another: the share of its score it deals, already in the figures. */
  repeat?: number;
  /** That share is the Pit Boss's doing: it has seen this kind of hand. */
  watched?: boolean;
  critChance: number;
  /** Size multiplier for the attack, 1 = normal. */
  area: number;
  knockback: number;
  burn: boolean;
  gold: number;
  blood: number;
  /** Ids of glass cards that shattered: remove them from the deck for good. */
  shattered: number[];
}

// ---------- Run (everything that survives between rooms) ----------

export type CharacterId = 'gunslinger' | 'counter' | 'widow' | 'cheat' | 'undertaker' | 'heiress';
export type SidearmId = 'peacemaker' | 'sawedoff' | 'derringer' | 'rifle' | 'twins' | 'letter';
export type VoucherId = string;
export interface OwnedVice { id: string; /** Free counter for vices that grow. */ n: number }

export interface RunStats {
  kills: number; handsPlayed: number; bestHit: number; goldEarned: number;
  damageTaken: number; roomsCleared: number; worldTime: number; realTime: number;
  handCounts: Partial<Record<HandType, number>>;
  /** Health lost to each kind of enemy. */
  hurtBy?: Partial<Record<Enemy['kind'], number>>;
}

export type NodeKind = 'fight' | 'elite' | 'shop' | 'rest' | 'event' | 'treasure' | 'boss';
export interface MapNode { id: number; row: number; col: number; kind: NodeKind; next: number[] }
export interface ActMap { act: 1 | 2 | 3; rows: number; nodes: MapNode[] }

/** What a run does once the House has fallen. */
export interface Beyond {
  /** `stairs`: the choice is still to be made. */
  mode: 'stairs' | 'upstairs' | 'endless';
  /** Floors cleared past the House. */
  floor: number;
  /** Endless play: a law has to be picked before the floor can be walked. */
  choosing: boolean;
  /** What was booked when the House fell, so nothing is paid twice. */
  counted: { rooms: number; kills: number; flushes: number; clean: number; dealer: number; contracts: number };
}

export type LawId = 'restless' | 'short' | 'onecut' | 'company' | 'lastwords' | 'colours' | 'double';

export interface RunState {
  version: 3;
  /** Which run this is, given by the caller when it starts. Nothing in play reads it. Runs saved before lack it. */
  id?: string;
  /** The marked door open right now: the node being fought behind it, or null. */
  door: number | null;
  /** Acts whose marked door has been won. All of `ACE_ACTS` open the fourth floor. */
  aces: number[];
  /** Null until the House falls on this run and the run goes on. */
  beyond: Beyond | null;
  /** House laws in force. */
  laws: LawId[];
  /** The act 1 boss has never been beaten on this device: it plays its gentle game (`BOSS.first`). */
  green?: true;
  /** The week this run is playing the weekly table of, or null. */
  weekly: string | null;
  sidearm: SidearmId;
  /** Starting deck chosen for the character; 'standard' is the character's own. */
  deckId: string;
  /** Whether the character's mastery side-grade is in play. */
  sidegrade: boolean;
  /** The Bar's drink and the Gunsmith's grip, or null. */
  drink: string | null;
  grip: string | null;
  /** Reward keys (`vice:id`, `event:id`, `foil:id`) kept out of this run's pools. */
  locked: string[];
  /** Counters for contracts and mastery; see run/contracts.ts. */
  tally: Record<string, number>;
  /** Contract ids completed during this run. */
  done: string[];
  seed: string;
  /** Serialisable RNG state; see shared/rng.ts. */
  rng: number;
  daily: boolean;
  character: CharacterId;
  stake: number;
  act: 1 | 2 | 3;
  map: ActMap;
  /** Node the player stands on, null at the start of an act. */
  nodeId: number | null;
  visited: number[];
  hp: number; maxHp: number;
  blood: number;
  gold: number;
  deck: Card[];
  nextCardId: number;
  vices: OwnedVice[];
  viceSlots: number;
  handLevels: Record<HandType, number>;
  /** Permanent stat modifiers from perks, characters, stakes, events. */
  mods: Partial<PlayerStats>;
  removalsBought: number;
  stats: RunStats;
  /** What landed the killing blow, for the end screen. `by` is the enemy, or the boss in the room. */
  killedBy?: { how: HitKind; by: Enemy['kind'] | null };
}

/** Everything a room needs that is derived from the run. Base values in sim/config.ts. */
export interface PlayerStats {
  moveSpeed: number;
  handSize: number;
  drawInterval: number;
  discards: number;
  dashCharges: number;
  dashRecharge: number;
  gunDamage: number;
  gunInterval: number;
  /** World speed while standing still, 0..1. */
  idleTime: number;
  pickupRadius: number;
  damageMult: number;
  goldMult: number;
  critMult: number;
  areaMult: number;
}

// ---------- Rewards, shop, events ----------

export type Offer =
  | { kind: 'vice'; viceId: string }
  | { kind: 'trick'; hand: HandType }
  | { kind: 'card'; card: Card }
  | { kind: 'gold'; amount: number }
  | { kind: 'heal'; amount: number }
  | { kind: 'maxHp'; amount: number };

export interface ShopItem { offer: Offer; price: number; sold: boolean }
export interface ShopState { items: ShopItem[]; removalPrice: number; removalUsed: boolean; rerollPrice: number }

export interface EventChoice {
  label: string;
  /** Plain statement of the cost and gain. Always truthful, odds included. */
  detail: string;
  disabled?: string;
}
export interface EventView { id: string; title: string; text: string; choices: EventChoice[] }
export interface EventOutcome { text: string; /** Card pick the UI must resolve before leaving. */ pick?: CardPick }
export interface CardPick { action: 'remove' | 'duplicate' | 'foil'; foil?: Foil; count: number }

// ---------- Combat world ----------

export interface Vec { x: number; y: number }

export type EnemyKind =
  | 'chip' | 'die' | 'croupier' | 'cherry' | 'bouncer' | 'cutpurse' | 'shark'
  | 'roulette' | 'shill' | 'collector' | 'ante' | 'cooler' | 'usher' | 'pitboss';
export type BossKind = 'dealer' | 'pilot' | 'snakeEyes' | 'bookmaker' | 'house' | 'founder';
export type Affix = 'swift' | 'armoured' | 'splitting' | 'vampiric' | 'volatile';

export interface Enemy extends Vec {
  id: number;
  kind: EnemyKind | BossKind;
  boss: boolean;
  affixes: Affix[];
  elite: boolean;
  vx: number; vy: number;
  r: number;
  hp: number; maxHp: number;
  /** Fades in for this many world seconds: harmless and untargetable while > 0. */
  spawnT: number;
  /** AI state name, e.g. 'chase' | 'windup' | 'dash' | 'aim'. The renderer keys telegraphs off it. */
  state: string;
  /** World seconds left in the state, and its full length, for telegraph progress. */
  stateT: number; stateLen: number;
  /** Facing or aim, radians. */
  angle: number;
  /** World seconds of hit flash left. */
  flash: number;
  burn: number;
  /** 0..1 slow; decays. */
  slow: number;
  shielded: boolean;
  gold: number;
  /** AI scratch space: cooldowns, die face, phase, linked ids. */
  data: Record<string, number>;
  dead: boolean;
}

/** Enemy projectiles. */
/** Who did it, and where they stood when they did: they may be gone by the time it lands. */
export interface Source extends Vec { id: number; kind: Enemy['kind']; elite: boolean }
export type HitKind = 'touch' | 'blast' | Bullet['kind'];

export interface Bullet extends Vec {
  id: number; vx: number; vy: number; r: number;
  kind: 'pellet' | 'card' | 'shard' | 'slug';
  life: number; angle: number; spin: number;
  damage: number; dead: boolean;
  /** Keeps its own time: it moves in real seconds, whether or not the player does. */
  own?: boolean;
  /** Who fired it. */
  by?: Source | null;
}

/** Player projectiles. */
export interface Shot extends Vec {
  id: number; vx: number; vy: number; r: number;
  kind: 'gun' | 'card' | 'homing' | 'ricochet' | 'pellet' | 'turret' | 'extra';
  suit: Suit | null;
  damage: number; crit: boolean;
  pierce: number; bounces: number; knockback: number; burn: boolean;
  life: number; angle: number;
  hit: number[]; targetId: number | null; dead: boolean;
}

/** Timed player-made area effects, all in world time. t counts up to dur. */
export interface Effect extends Vec {
  id: number;
  kind: 'beam' | 'nova' | 'turret' | 'meteor' | 'sweep' | 'blackhole' | 'blast' | 'burnZone' | 'decoy';
  t: number; dur: number;
  r: number;
  angle: number;
  len: number;
  damage: number; crit: boolean; knockback: number; burn: boolean;
  suit: Suit | null;
  hit: number[];
  data: Record<string, number>;
  dead: boolean;
}

export interface Pickup extends Vec {
  id: number; kind: 'gold' | 'heart' | 'card'; value: number;
  vx: number; vy: number; life: number; dead: boolean;
}
export interface Obstacle extends Vec { id: number; r: number; hp: number; maxHp: number; dead: boolean }

export interface PlayerState extends Vec {
  vx: number; vy: number; r: number;
  aim: number;
  hp: number; maxHp: number;
  invuln: number;
  dashT: number; dashX: number; dashY: number;
  dashCharges: number; dashTimer: number;
  gunTimer: number;
  blood: number;
  stats: PlayerStats;
}

export interface HandState {
  /** Left to right as shown. */
  cards: Card[];
  /** Kept in this order, cards joining where they belong; null leaves them where they are and adds on the right. */
  order: SortOrder | null;
  /** Ids in the order they came to hand: what a kept order must not change goes by this. */
  dealt: number[];
  selected: number[];
  draw: Card[];
  discard: Card[];
  /** Ghost cards on their way back. */
  returning: { card: Card; t: number }[];
  drawTimer: number;
  /** Set while something stops the draw (a cooler nearby). */
  drawBlocked: boolean;
  discardsLeft: number;
  discardKills: number;
  /** The last hand thrown in this room. */
  last?: HandType;
  /** Score of the current selection, or null. Recomputed on change. */
  preview: HandScore | null;
}

export interface HouseRule { id: string; name: string; text: string; t: number; bannedSuit?: Suit; bannedHand?: HandType }

export type WorldStatus = 'fighting' | 'cleared' | 'dead';

export interface World {
  run: RunState;
  status: WorldStatus;
  /** World seconds since the room began. */
  time: number;
  realTime: number;
  /** Current world speed, 0..1. */
  timeScale: number;
  /** World seconds of forced full speed left. */
  burst: number;
  /** Real seconds of hit-stop left. */
  hitstop: number;
  arena: { w: number; h: number };
  kind: NodeKind;
  /** This fight is behind a marked door. */
  marked?: boolean;
  /** 1.. for difficulty: (act - 1) * 7 + row + 1, plus a marked door's shift. */
  depth: number;
  obstacles: Obstacle[];
  player: PlayerState;
  hand: HandState;
  enemies: Enemy[];
  bullets: Bullet[];
  /** The enemy whose move, or death, is being worked out: whatever it lets loose is its own. */
  acting?: Enemy | null;
  /** Corpses about to go off, by enemy id. */
  fuses?: Record<number, Source>;
  shots: Shot[];
  effects: Effect[];
  pickups: Pickup[];
  wave: number; waves: number;
  /** Director scratch space. */
  director: Record<string, number>;
  rule: HouseRule | null;
  /** The practice table: no thrown hand ever crits, so what is shown is what lands. */
  noCrit?: boolean;
  /** Combat RNG state, separate from run.rng. */
  rng: number;
  nextId: number;
  kills: number;
  goldEarned: number;
  /** Drained by the controller every frame and handed to renderer, audio and UI. */
  events: GameEvent[];
}

/** Input for one frame. Aim is a world position. Edge-triggered flags are true for one frame. */
export interface FrameInput {
  moveX: number; moveY: number;
  aimX: number; aimY: number;
  dash: boolean;
  /** Toggle these hand indexes. */
  toggle: number[];
  /** Toggle these cards, by id: a press on a card means that card, wherever it has got to. */
  toggleIds?: number[];
  best: boolean;
  clear: boolean;
  play: boolean;
  discard: boolean;
  /** Sort order to apply to the hand. One already kept in order is kept in this one from now on. */
  sort: SortOrder | null;
}

export type GameEvent =
  | { t: 'shoot'; x: number; y: number }
  | { t: 'handPlayed'; score: HandScore; x: number; y: number; angle: number }
  | { t: 'handDenied'; reason: string }
  | { t: 'draw'; card: Card }
  | { t: 'reshuffle' }
  | { t: 'discard'; count: number }
  | { t: 'select'; index: number; on: boolean }
  | { t: 'hit'; x: number; y: number; damage: number; crit: boolean; enemyId: number; suit: Suit | null }
  | { t: 'kill'; x: number; y: number; kind: EnemyKind | BossKind; elite: boolean; boss: boolean }
  | { t: 'spawn'; x: number; y: number; kind: EnemyKind | BossKind }
  | { t: 'telegraph'; x: number; y: number; kind: string }
  | { t: 'enemyShoot'; x: number; y: number }
  | { t: 'explosion'; x: number; y: number; r: number; hostile: boolean }
  /** `x`, `y` is the player; `fromX`, `fromY` the shot, body or middle of the blast that landed. */
  | { t: 'playerHit'; x: number; y: number; damage: number; how: HitKind; by: Source | null; fromX: number; fromY: number }
  | { t: 'playerDied' }
  | { t: 'dash'; x: number; y: number; dx: number; dy: number }
  | { t: 'heal'; amount: number }
  | { t: 'gold'; amount: number; x: number; y: number }
  | { t: 'goldStolen'; amount: number }
  | { t: 'bulletCleared'; x: number; y: number }
  | { t: 'shatter'; card: Card }
  | { t: 'viceTriggered'; viceId: string; text?: string }
  | { t: 'wave'; wave: number; waves: number }
  | { t: 'bossIntro'; kind: BossKind }
  | { t: 'bossPhase'; phase: number }
  | { t: 'rule'; rule: HouseRule | null }
  | { t: 'cleared' };

// ---------- Meta progress and settings ----------

/** One finished run, newest first in the Library. */
export interface RunRecord {
  character: CharacterId; sidearm: SidearmId; stake: number; won: boolean; daily: boolean;
  act: number; rooms: number; bestHit: number; seed: string;
  /** Enemy or boss kind that ended it. Null for a win, a walk-out, or a blow from nothing in particular. */
  killer: EnemyKind | BossKind | null;
  /**
   * Losses only: what struck the last blow, 'walked' when the player left, or 'closed' when an upgrade ended the run.
   * Records from before this lack it.
   */
  how?: HitKind | 'walked' | 'closed';
  /** Rooms won past the House, when the run went on. */
  beyond?: number;
  weekly?: boolean;
  /** The run's own id, and when it was booked (epoch milliseconds). Records from before these lack them. */
  id?: string;
  at?: number;
}

/** What was picked at setup last, offered again next time. */
export interface Loadout { character: CharacterId; sidearm: SidearmId; deckId: string; sidegrade: boolean }

/** What booking a run added to the career, so that two copies of one career can tell a payment from a second one. */
export interface Paid {
  markers?: number; xp?: number; runs?: number; wins?: number; played?: number; losses?: number;
  kills?: number; flushes?: number; clean?: number; dealer?: number; upstairs?: number;
}
/** A run that has been booked. The climb past the House is booked apart, under the run's id and a `+`. */
export interface Ended {
  id: string;
  /** Its place in the order of booking: one above the highest before it. No clock is involved. */
  n: number;
  character: CharacterId;
  paid: Paid;
}

/** Terms met on screen and, of those, the ones read since. See src/codex. */
export interface Codex { met: string[]; read: string[] }

export interface MetaState {
  /** META_VERSION in run/save.ts. */
  version: number;
  /** Reward keys the player owns: `vice:id`, `sidearm:id`, `foil:id`, `event:id`, `deck:id`, `drink:id`. */
  unlocked: string[];
  /** Completed contract ids. */
  contracts: string[];
  /** Best value reached on each open contract. */
  progress: Record<string, number>;
  /** Up to three contracts the player keeps in view. */
  pinned: string[];
  /** Career counters, such as kills and runs played. */
  totals: Record<string, number>;
  /** Mastery experience per character. */
  mastery: Partial<Record<CharacterId, number>>;
  /** Restored Parlour rooms. */
  rooms: string[];
  drink: string | null;
  grip: string | null;
  last: Loadout;
  history: RunRecord[];
  /** Parlour lines already said, so none repeats until the rest are used. */
  heard: string[];
  markers: number;
  perks: Record<string, number>;
  characters: CharacterId[];
  /** Highest stake unlocked per character. */
  stakes: Partial<Record<CharacterId, number>>;
  seenVices: string[];
  /** Missing until this career is first opened by a build with the Codex. */
  codex?: Codex;
  /** The newest runs that are over and what each paid. Missing until one is booked. */
  ended?: Ended[];
  runs: number; wins: number; bestAct: number; bestHit: number;
  /** UTC date -> best rooms cleared. */
  daily: Record<string, number>;
  /** Week (YYYY-Www) -> best showing at that week's table. */
  weekly: Record<string, { won: boolean; rooms: number; seconds: number }>;
  /** Times the fourth floor has been cleared. */
  upstairs: number;
  /** Deepest floor past the House reached in endless play, per character. */
  endless: Partial<Record<CharacterId, number>>;
  tutorialDone: boolean;
}
export interface Settings {
  master: number; music: number; sfx: number;
  shake: number;
  reducedMotion: boolean;
  /** Four-colour suits are the default; this adds bigger suit glyphs. */
  bigSuits: boolean;
  damageNumbers: boolean;
  /** The order the hand is held in; 'off' adds new cards on the right. */
  autoSort: SortOrder | 'off';
}
