// Every tuning number for enemies, bosses and waves. Units: px, world seconds, radians.
import type { Affix, BossKind, EnemyKind } from '../shared/types';

interface EnemyStats { r: number; hp: number; speed: number; /** Threat points against a wave budget. */ cost: number; /** First depth it can appear. */ depth: number }

export const ENEMY_STATS: Record<EnemyKind, EnemyStats> = {
  chip: { r: 13, hp: 18, speed: 128, cost: 1, depth: 1 },
  die: { r: 16, hp: 34, speed: 72, cost: 2, depth: 1 },
  croupier: { r: 18, hp: 40, speed: 95, cost: 3, depth: 4 },
  cherry: { r: 16, hp: 26, speed: 112, cost: 2.5, depth: 3 },
  bouncer: { r: 28, hp: 60, speed: 62, cost: 5, depth: 4 },
  cutpurse: { r: 14, hp: 42, speed: 225, cost: 3, depth: 4 },
  shark: { r: 17, hp: 46, speed: 170, cost: 4, depth: 5 },
  roulette: { r: 24, hp: 55, speed: 0, cost: 4.5, depth: 6 },
  ante: { r: 23, hp: 52, speed: 70, cost: 4, depth: 8 },
  shill: { r: 17, hp: 38, speed: 85, cost: 4, depth: 9 },
  collector: { r: 16, hp: 34, speed: 90, cost: 4, depth: 10 },
  cooler: { r: 20, hp: 55, speed: 78, cost: 5, depth: 11 },
  // Act 3 only, marked doors included (see `capFor` in the director).
  usher: { r: 17, hp: 55, speed: 70, cost: 4, depth: 15 },
  pitboss: { r: 23, hp: 80, speed: 55, cost: 5, depth: 16 },
};

export const SCALE = {
  /** Multiplies the hp table: trash should outlast a thrown card or two, not a real hand. */
  hpBase: 1.8,
  /** Trash hp growth per map row, and the extra step on entering a new act. */
  hpPerDepth: 1.155,
  hpPerAct: 1.15,
  rowsPerAct: 7,
  hpPerStake: 0.1,
  countPerStake: 0.05,
  /**
   * How fast the floor moves (walking, rushing and bullets): at depth 1, what each row adds, and the ceiling.
   * The first act is where it speeds up. Rushes get shorter as they get faster, so their telegraphed lanes keep their length.
   */
  tempoBase: 1,
  tempoPerDepth: 0.05,
  tempoMax: 1.31,
  /** Windups are stretched this much on the first rows, while a new player is still learning to read them. */
  windupStretch: [1.8, 1.6, 1.35, 1.2, 1.1],
  bulletPerStake: 0.025,
};

export const hpScale = (depth: number, stake: number): number =>
  SCALE.hpBase *
  SCALE.hpPerDepth ** Math.max(0, depth - 1) *
  SCALE.hpPerAct ** Math.floor(Math.max(0, depth - 1) / SCALE.rowsPerAct) *
  (1 + SCALE.hpPerStake * stake);

export const tempo = (depth: number): number => Math.min(SCALE.tempoMax, SCALE.tempoBase + SCALE.tempoPerDepth * Math.max(0, depth - 1));
export const windupStretch = (depth: number): number => SCALE.windupStretch[Math.max(0, depth - 1)] ?? 1;

export type AttackGroup = 'melee' | 'ranged';

export const attackSlots = (group: AttackGroup, depth: number, stake: number): number =>
  AI.slots[group][Math.min(2, Math.floor((depth - 1) / SCALE.rowsPerAct))]! -
  (group === 'melee' && depth <= 2 ? 1 : 0) +
  Math.floor(stake / AI.slots.stakesPerSlot);

export const bulletScale = (stake: number): number => 1 + SCALE.bulletPerStake * stake;

/** Boss hp is set per act rather than by depth; only stakes raise it. */
export const BOSS_STATS: Record<BossKind, { r: number; hp: number; speed: number }> = {
  dealer: { r: 46, hp: 8000, speed: 80 },
  pilot: { r: 46, hp: 8000, speed: 70 },
  /** Per die. */
  snakeEyes: { r: 40, hp: 43000, speed: 90 },
  /** One body where Snake Eyes has two. */
  bookmaker: { r: 44, hp: 83000, speed: 95 },
  house: { r: 64, hp: 168000, speed: 45 },
  founder: { r: 52, hp: 185000, speed: 60 },
};

/** Past the House: the fourth floor and whatever follows. It plays by the third act's tables except where said. */
export const BEYOND = {
  /** A tighter room than the floors below, which is also how the table is told apart. */
  arena: { w: 1184, h: 760 },
  /** The first row up here is read as this many rows from the foot of the House. */
  depth: 18,
  /** The Founder's gold shot: real seconds, px per real second before the floor's tempo. */
  watch: { count: 4, speed: 105, r: 12, life: 10 },
};

/** The two characters who play by other rules. */
export const CHARACTER_RULES = {
  /** Cards for a kill. Elites and bosses also pay one for each share of their health taken off them. */
  undertaker: { kill: 1, eliteShare: 0.15, bossShare: 0.08 },
  /** Gold a hit costs the Daughter instead of health, by act. */
  heiress: { price: 40, perAct: 20 },
};

export const LAWS_IN_FIGHT = {
  /** The shots a fallen member of staff fires under Last words. */
  lastWords: { speed: 120, life: 2.5 },
};

/**
 * Endless play. Each floor's boss is one of the House's, at a health set by the floor alone, and the staff come from
 * `depthPerFloor` rows higher each time. Last orders are never called: the table is meant to win in the end.
 */
export const ENDLESS = {
  bosses: ['bookmaker', 'house', 'pilot', 'snakeEyes', 'dealer'] as const,
  bossHp: 130000,
  bossGrowth: 1.35,
  depthPerFloor: 2,
};

export const AFFIXES: readonly Affix[] = ['swift', 'armoured', 'splitting', 'vampiric', 'volatile'];

/**
 * Crews (`crews.ts`). From depth `fromDepth` on, this share of waves, by act, is a crew topped up with at most `chips`
 * chips in place of a draw at random. `jitter` is how far from its post a member may turn up.
 */
export const CREW = {
  fromDepth: 10,
  chance: [0, 0.4, 0.65] as const,
  chips: [0, 8, 10] as const,
  /** A marked door's waves are bigger to begin with, and keep more of that. */
  doorChips: [0, 16, 14] as const,
  jitter: 45,
  /** How far above or below the player a post reads well. */
  reach: 260,
};

/** What a crew's elite carries: two that work with what it already does. A wheel that never moves is never swift. */
export const ELITE_PAIRS: Partial<Record<EnemyKind, readonly (readonly Affix[])[]>> = {
  die: [['swift', 'volatile'], ['armoured', 'splitting'], ['swift', 'vampiric']],
  croupier: [['armoured', 'splitting'], ['armoured', 'volatile']],
  bouncer: [['swift', 'vampiric'], ['armoured', 'volatile'], ['armoured', 'splitting']],
  shark: [['swift', 'vampiric'], ['swift', 'volatile']],
  roulette: [['armoured', 'splitting'], ['armoured', 'volatile']],
  collector: [['armoured', 'splitting'], ['swift', 'volatile']],
  ante: [['armoured', 'vampiric'], ['swift', 'volatile']],
};

export const AI = {
  spawnT: 0.7,
  spawnClear: 260,
  wallMargin: 2,
  avoidRange: 46,
  contact: 1,
  /**
   * Turn-taking. How many may be attacking at once, by act (melee: the first two rows have one fewer), one more every
   * `stakesPerSlot` stakes. `beat` is the least time between two warnings of a group.
   */
  slots: { melee: [3, 5, 8] as const, ranged: [2, 3, 5] as const, stakesPerSlot: 3, beat: 0.22, retry: [0.25, 0.6] as const },
  /** Chase aim-point wobble so swarms do not form a queue. */
  chaseOffset: 70,
  /** Hp multiplier by act. */
  elite: { hp: [3, 8, 9], r: 1.3 },
  swift: 1.45,
  splitChips: 3,
  gold: { chance: 0.25, purse: [10, 14] as const, elite: [4, 8] as const, boss: 30, bossPerAct: 10 },
  vampiric: { range: 300, healPerSecond: 0.012 },
  volatile: { delay: 0.6, radius: 110 },
  /** Cooldowns are multiplied by this: eager from the start, relentless deeper in. */
  haste: { start: 1.05, perDepth: 0.025, floor: 0.65 },
  /**
   * Where the staff stand. Shooters re-pick a bearing round the player every `think` seconds by scoring `spots` of them;
   * heavies stand `screen` of the way from you to a shooter; dice come round to the far side from the swarm.
   */
  roles: {
    think: 0.45, spots: 12, sight: 1, apart: 0.9, cover: 0.45, travel: 700,
    screen: 0.55, screenMin: 130, flankFrom: 1.5, flankReach: 0.8,
  },
  /** Most seconds of player movement a chaser cuts ahead by. */
  chaseLead: 0.6,
  chip: { pounce: 130, windup: 0.3, lunge: 0.26, lungeSpeed: 430, cooldown: 1.4 },
  die: { trigger: 340, windup: 0.6, dash: 0.55, dashSpeed: 600, recover: 0.6, pips: 4, pipSpeed: 180, doubleFrom: 8 },
  croupier: { near: 250, far: 400, cooldown: 1.2, windup: 0.6, recover: 0.4, cards: 5, spread: 0.2, speed: 185, r: 9 },
  cherry: { trigger: 90, fuse: 0.55, ring: 16, ringSpeed: 185 },
  bouncer: { trigger: 440, windup: 0.75, charge: 0.9, chargeSpeed: 500, recover: 0.8, wallStun: 1.6, slam: 14, slamSpeed: 165 },
  cutpurse: { steal: 10, stealPerAct: 6, fleeSpeed: 200, fleeFor: 8 },
  shark: { orbit: 215, orbitFor: 1.5, windup: 0.55, lunge: 0.48, lungeSpeed: 580, recover: 0.6, wake: 190 },
  roulette: { idle: 0.8, windup: 0.8, fire: 3, recover: 1.1, arms: 4, interval: 0.15, turn: 1.15, speed: 165 },
  shill: { aura: 170, keep: 330, cooldown: 2.4, windup: 0.6, speed: 200 },
  collector: { keep: 440, cooldown: 0.9, aim: 0.8, lock: 0.22, recover: 1.1, speed: 700, r: 9 },
  ante: { cooldown: 2.2, windup: 0.7, recover: 0.6, ring: 12, ringSpeed: 160, chips: 4 },
  cooler: { aura: 190, keep: 130, cooldown: 2.6, windup: 0.6, speed: 150 },
  /** `light` is the radius of its torch, where time runs for a player who stands still. */
  usher: { light: 170, keep: 100, cooldown: 3.6, windup: 0.7, speed: 150 },
  /** It marks where you stand, and `windup` world seconds later a chip lands there, `radius` wide. */
  pitboss: { keep: 330, range: 620, cooldown: 2, windup: 0.9, recover: 0.5, radius: 125 },
};

/**
 * Marked doors: an ordinary fight the player may choose to take harder. The staff come from `shift` rows higher up
 * (by act), which brings their kinds, speed, shorter warnings and more of them attacking at once; their health only
 * moves `hpShift` rows, so the room is dangerous rather than long. Every wave is led by a marked elite.
 */
export const DOOR = {
  /** Map rows (from 0) that hold one marked door each. */
  rows: [2, 4] as const,
  shift: [7, 6, 4] as const,
  hpShift: 1,
  /** How many rows up the size of a wave is read from, and how many waves there are. */
  budgetShift: 8,
  waves: 3,
  /** By act: the share of that size a wave really is. Fewer bodies, so the elite and its staff can still be read. */
  budget: [0.95, 0.8, 0.95] as const,
  /** Times the gold of a plain fight. */
  gold: 2,
};

/**
 * Rooms won some other way than clearing them. Offered to plain fights from the fourth row of the first act on, and chosen
 * by the run's seed and the room alone. `goal` is world seconds by act (unused by Hunt); `waves` bounds the staff sent.
 */
export const OBJECTIVES = {
  fromRow: 3,
  chance: 0.6,
  waves: 6,
  /** No new wave while this many are still standing. */
  crowd: 22,
  timeout: 9,
  /** `budget` scales each wave, by act: these rooms ask for something on top of staying alive. */
  hold: { goal: [9, 11, 13] as const, budget: [0.6, 0.6, 0.6] as const, r: 165, move: 6, margin: 210, near: 260, far: 420 },
  debt: { goal: [18, 22, 26] as const, budget: [0.7, 0.9, 0.9] as const },
  /**
   * The mark is an elite croupier with this much of one's health, keeps further off, and deals only `cards` at a time,
   * `cooldown` times as far apart: it is there to be caught. It cannot be burst: its health is in `legs`, and as each
   * one empties it vanishes and turns up across the table `vanish` seconds later.
   */
  hunt: {
    budget: [0.5, 0.75, 0.75] as const, hp: 0.9, keep: 1.5, legs: 3, vanish: 0.9, cards: 3, cooldown: 1.8,
    /** By act: who turns up to stand in the way each time the mark slips. */
    guard: [[], ['bouncer', 'die'], ['bouncer', 'collector']] as const,
  },
};

/** The bosses that press by their own numbers: every one but the Founder. */
export type PressedKind = Exclude<BossKind, 'founder'>;
interface Staff { every: number; send: readonly EnemyKind[] }

export const BOSS = {
  introIdle: 1.2,
  /** Idle and recovery are multiplied by this in each successive phase. */
  phaseHaste: [1, 0.85, 0.7],
  /** Per boss: the Dealer is the first one anybody meets, so it leaves long gaps between its deals. */
  idle: { dealer: 3, pilot: 3, snakeEyes: 0.3, bookmaker: 0.3, house: 0.3, founder: 0.05 },
  recover: { dealer: 2.8, pilot: 2.8, snakeEyes: 0.7, bookmaker: 0.7, house: 0.7, founder: 0.2 },
  /**
   * How each boss presses. `phases` are the shares of its health at which the second and third begin; by phase, `haste`
   * multiplies its pauses (idle and recovery) and `speed` its shot. The
   * Founder is not listed: he keeps `phaseHaste` and `founderPace`.
   */
  press: {
    dealer: { phases: [0.75, 0.45], haste: [1, 0.55, 0.4], speed: [1, 1.2, 1.35] },
    pilot: { phases: [0.75, 0.45], haste: [1, 0.55, 0.4], speed: [1, 1.2, 1.35] },
    snakeEyes: { phases: [0.66, 0.33], haste: [1, 0.85, 0.6], speed: [1, 1.15, 1.2] },
    bookmaker: { phases: [0.66, 0.33], haste: [1, 0.85, 0.7], speed: [1, 1.15, 1.2] },
    house: { phases: [0.66, 0.33], haste: [1, 0.75, 0.6], speed: [1, 1.12, 1.22] },
  },
  /**
   * Who each boss sends for, by phase, every `every` world seconds, while fewer than that many are still standing.
   * The Founder is not listed: he keeps `addEvery` and `addCount`.
   */
  staff: {
    dealer: [
      { every: 90, send: ['chip'] },
      { every: 5, send: ['die', 'chip', 'chip', 'chip', 'chip', 'chip', 'chip', 'chip', 'chip', 'chip'] },
      { every: 4.5, send: ['die', 'die', 'chip', 'chip', 'chip', 'chip', 'chip', 'chip', 'chip', 'chip', 'chip', 'chip'] },
    ],
    pilot: [
      { every: 90, send: ['chip'] },
      { every: 5, send: ['die', 'chip', 'chip', 'chip', 'chip', 'chip', 'chip', 'chip', 'chip', 'chip'] },
      { every: 4.5, send: ['die', 'die', 'chip', 'chip', 'chip', 'chip', 'chip', 'chip', 'chip', 'chip', 'chip', 'chip'] },
    ],
    snakeEyes: [
      { every: 8, send: ['die', 'chip', 'chip', 'chip'] },
      { every: 7, send: ['die', 'chip', 'chip', 'chip', 'chip', 'chip'] },
      { every: 7, send: ['die', 'die', 'chip', 'chip', 'chip'] },
    ],
    bookmaker: [
      { every: 8, send: ['die', 'chip', 'chip', 'chip'] },
      { every: 7, send: ['die', 'chip', 'chip', 'chip', 'chip', 'chip'] },
      { every: 7, send: ['die', 'die', 'chip', 'chip', 'chip', 'chip'] },
    ],
    house: [
      { every: 8, send: ['die', 'chip', 'chip', 'chip'] },
      { every: 8, send: ['die', 'chip', 'chip', 'chip'] },
      { every: 8, send: ['die', 'die', 'chip', 'chip', 'chip'] },
    ],
  } satisfies Record<PressedKind, readonly Staff[]> as Record<PressedKind, readonly Staff[]>,
  /**
   * The second hand: from the phase that has one, every `every` world seconds (0 is none) a small aimed fan is flicked
   * over whatever else the boss is doing, `warn` seconds after its lines are drawn.
   */
  flick: {
    dealer: [0, 0, 4], pilot: [0, 0, 4], snakeEyes: [0, 0, 3.5], bookmaker: [0, 0, 4], house: [0, 5, 3.5],
  } satisfies Record<PressedKind, readonly number[]> as Record<PressedKind, readonly number[]>,
  /** The flicked fan itself. The aim holds still for the last `lock` seconds of the warning. */
  second: { warn: 0.8, lock: 0.3, cards: 3, step: 0.14, speed: 230, clear: 150 },
  /** Speed of the first boss's shot, in place of the floor's tempo. */
  dealerTempo: 0.85,
  /** And the last boss's patterns are this much faster than their own numbers say. */
  founderPace: 1.35,
  collectEvery: 0.3,
  phaseRecover: 2,
  phases: [0.66, 0.33],
  maxAdds: 8,
  /**
   * Last orders: from `from` world seconds on, hands and vices hit harder in any room, by `perSecond` more each
   * second. Only boss fights and the odd room of mending elites get there; a slow build finishes in about four world
   * minutes instead of ten. It depends on nothing but the clock of this fight, and the room says so.
   */
  overtime: { from: 195, perSecond: 0.25 },
  /**
   * World seconds before a boss loses patience. After that every delivery of staff comes on top of the last,
   * one bigger each time, so a room nobody can finish does not go on for ever.
   */
  patience: 150,
  /** By act. The first boss sends few: its fight is long enough to learn without a crowd in it. */
  addEvery: [90, 8, 8],
  addCount: [1, 4, 4],
  /** The Founder's second, overlapping ring: seconds between them by phase (0 is none), then how it flies. */
  overlap: { every: [4, 2, 1.1] as const, hang: 0.7, speed: 240 },
  /**
   * The first boss as it plays until it has been beaten once: none of `press`, `staff` or `flick`, a longer fight, and
   * `heal` health handed back each time it changes its game.
   */
  first: { hp: 17000, heal: 6 },
  /** Health the first boss hands back each time it changes its game: it forgives a mistake. */
  dealerHeal: 1,
  rule: { duration: 10, cooldown: 9 },
  /** The Pilot (act 1) and the Bookmaker (act 2), second bosses for those acts. */
  alternates: true,
  /** Share of runs that meet the second boss of an act. */
  alternate: { chance: 0.5 },
  snake: { signatureChance: 0.18, signatureEvery: 5, secondPhase: 0.5 },
};

export const WAVES = {
  maxAlive: 90,
  /** Waves in a room. */
  count: 5,
  eliteCount: 5,
  /**
   * The first two acts are a ramp: [waves, threat budget] by depth, in place of the figures below. Depth 7 is the first
   * boss, so its entry is never read.
   */
  opening: [[2, 7], [2, 7], [3, 8], [3, 11], [4, 12], [4, 15], [0, 0], [4, 22], [4, 26], [4, 30], [5, 29], [5, 33], [5, 36]],
  /** Threat points per wave: base + perDepth * depth. */
  budget: 20,
  budgetPerDepth: 1.25,
  maxBudget: 35,
  /** Act 2 is where a run is meant to be tested hardest. */
  actBudget: [1.15, 1.35, 1.3] as const,
  /**
   * By act. Past the first, an elite room's waves are nearly as big as a plain fight's, or as big, and its elites come
   * on top: it pays more, so it has to ask more.
   */
  eliteBudget: [0.75, 0.9, 0.9] as const,
  /** Next wave once this fraction of the last is left (and a short breather has passed), or after timeout. */
  remain: 0.15,
  breather: 2,
  timeout: 15,
  firstDelay: 0.3,
  /** Waves close in from this far around the player, so shots cross. */
  ring: [280, 480] as const,
};

/** What one point of damage costs a character whose gold is their skin; 0 for everyone else. */
export const hitPrice = (run: { character: string; act: number }): number =>
  (run.character === 'heiress' ? CHARACTER_RULES.heiress.price + CHARACTER_RULES.heiress.perAct * (run.act - 1) : 0);
