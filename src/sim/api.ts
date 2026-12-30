import type { Card, Effect, Enemy, EnemyKind, BossKind, Affix, Bullet, HandScore, HandType, HitKind, PlayerStats, Shot, Source, Suit, World } from '../shared/types';

/**
 * Verbs the combat core offers to enemies and vices. They never touch each other's arrays directly.
 * Implemented in sim/combat.ts as `api`. Every verb emits the matching GameEvents itself.
 */
export interface CombatApi {
  /** Damages an enemy: applies armour, shields, damage numbers, burn, vampiric, death and kill hooks. */
  damageEnemy(w: World, e: Enemy, amount: number, opts?: { crit?: boolean; suit?: Suit | null; kx?: number; ky?: number; burn?: boolean; source?: 'gun' | 'hand' | 'vice' | 'burn' }): void;
  /** Tries to hurt the player; false if invulnerable or a vice prevented it. */
  hurtPlayer(w: World, amount: number, fromX: number, fromY: number, how?: HitKind, by?: Source | null): boolean;
  heal(w: World, amount: number): void;
  addGold(w: World, amount: number, x?: number, y?: number): void;
  drawCards(w: World, n: number): void;
  spawnShot(w: World, s: Partial<Shot> & { x: number; y: number; angle: number; speed: number; damage: number }): Shot;
  spawnEffect(w: World, e: Partial<Effect> & Pick<Effect, 'kind' | 'x' | 'y' | 'dur'>): Effect;
  spawnBullet(w: World, b: Partial<Bullet> & { x: number; y: number; angle: number; speed: number }): Bullet;
  spawnEnemy(w: World, kind: EnemyKind | BossKind, x: number, y: number, opts?: { elite?: boolean; affixes?: Affix[]; hpScale?: number; spawnT?: number }): Enemy;
  /** Friendly blast: damages enemies in radius now. */
  explode(w: World, x: number, y: number, r: number, damage: number, opts?: { knockback?: number; burn?: boolean; suit?: Suit | null }): void;
  /** Hostile blast: hurts the player in radius now. */
  hostileBlast(w: World, x: number, y: number, r: number, damage: number, by: Source | null): void;
  clearBullets(w: World, x: number, y: number, r: number): number;
  nearestEnemy(w: World, x: number, y: number, maxDist?: number, except?: number[]): Enemy | null;
  enemiesInRadius(w: World, x: number, y: number, r: number): Enemy[];
  /** True if a segment is blocked by a living obstacle. */
  blocked(w: World, x1: number, y1: number, x2: number, y2: number): boolean;
}

/** Mutable context while a hand is scored. Vices edit chips, mult and the rest. */
export interface ScoreCtx {
  type: HandType;
  played: Card[];
  scoring: Card[];
  /** Cards left in hand, not played. Empty when unknown. */
  held: Card[];
  chips: number; mult: number;
  critChance: number; area: number; knockback: number; burn: boolean; gold: number; blood: number;
  /** The share of its score a repeated hand deals: a High Card, or any kind under a Pit Boss. 1 otherwise. */
  repeat: number;
  /** Null outside combat. Never mutate the world from a score hook: it also runs for previews. */
  world: World | null;
  /** False for previews: no random rolls, no counters. */
  live: boolean;
}

/** `self.n` is the vice's own persistent counter. All hooks are optional. */
export interface ViceHooks {
  stats?(s: PlayerStats, self: { n: number }, run: World['run']): void;
  score?(c: ScoreCtx, self: { n: number }): void;
  /** Loosens hand detection. */
  rules?: { shortFlush?: boolean; shortStraight?: boolean; gapStraight?: boolean; twinSuits?: boolean };
  roomStart?(w: World, api: CombatApi, self: { n: number }): void;
  roomEnd?(w: World, self: { n: number }): void;
  handPlayed?(w: World, api: CombatApi, score: HandScore, self: { n: number }): void;
  kill?(w: World, api: CombatApi, e: Enemy, self: { n: number }): void;
  dash?(w: World, api: CombatApi, self: { n: number }): void;
  discard?(w: World, api: CombatApi, cards: Card[], self: { n: number }): void;
  /** Return false to cancel the damage. */
  hurt?(w: World, api: CombatApi, amount: number, self: { n: number }): boolean | void;
  /** Every step, dt in world seconds. */
  tick?(w: World, api: CombatApi, dt: number, self: { n: number }): void;
}
export type Rarity = 'common' | 'uncommon' | 'rare';
export interface ViceDef {
  id: string; name: string;
  /** Exactly what it does, with numbers. May use {n} for the counter. */
  desc: string;
  rarity: Rarity; price: number;
  /** Short key for the icon renderer: one of the suit letters or a simple noun. */
  icon: string;
  hooks: ViceHooks;
}

/** Implemented by sim/enemies.ts, called by the combat core. */
export interface EnemyModule {
  /** Fill in stats for a new enemy: radius, hp, first state. */
  init(w: World, e: Enemy): void;
  /** AI for one step. Sets velocity, fires bullets through api, changes state. The core integrates position and handles contact damage. */
  update(w: World, api: CombatApi, e: Enemy, dt: number): void;
  /** Called once as it dies. */
  onDeath(w: World, api: CombatApi, e: Enemy): void;
  /** Contact damage right now; 0 while harmless. */
  contactDamage(e: Enemy): number;
}
/** Implemented by sim/director.ts. */
export interface DirectorModule {
  start(w: World, api: CombatApi): void;
  /** Spawns waves. Returns true once the room is won. */
  update(w: World, api: CombatApi, dt: number): boolean;
}
