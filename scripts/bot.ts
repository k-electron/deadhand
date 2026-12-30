/**
 * Headless balance bot: plays whole runs with simple policies and prints where they end.
 *   pnpm bot --runs 60 --policy smart,expert --seed bot --character gunslinger --stake 0 --jobs 4
 * --from N starts at seed N, so a long measurement can be split; --detail adds every hit source and vice.
 * Runs are spread over worker processes, each running a bundle of this file.
 * --out F writes the raw records, --merge F1,F2 reports them together, so a long measurement can be done in slices.
 * --set 'BOSS.patience=90;WAVES.opening.3.1=14' tries tuning numbers without editing them.
 * --probe hunt|hold|debt also plays a copy of every plain fight that could be that kind of room, as that kind.
 * --until 1 stops each run after that act, for tuning the early game quickly.
 * --climb goes up the stairs after a House win holding every Ace. --endless N stays at the table for up to N floors.
 * --week YYYY-Www plays that weekly table (its seed, character and law; --from and --seed then change nothing).
 * --doors never|always|auto|random sets who opens marked doors. auto (default): expert and smart open them when
 * healthy, the others never do.
 * --alt on|off forces the first or second boss of acts 1 and 2; --duel fights both from the same state at each.
 * Policies: gun (never plays a hand), novice (a first-timer: slow, short-sighted, random picks), mash (best hand on
 * cooldown), smart (dodges telegraphs, digs, aims), expert (smart with faster thinking and vice picks by synergy).
 * Bot results are evidence about these bots, not about people.
 */
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import type { Card, CharacterId, Enemy, FrameInput, HandScore, HandType, MapNode, Offer, RunState, World } from '../src/shared/types';
import { createWorld, finishRoom, step } from '../src/sim/combat';
import { objectiveFor, objectiveOf, spotlit, type Objective } from '../src/sim/director';
import { bossFor, detour } from '../src/sim/bosses';
import { chance, hashSeed, int, pick, range, type HasRng } from '../src/shared/rng';
import { TUNING } from '../src/sim/config';
import * as enemyConfig from '../src/sim/enemyConfig';
import { bestHand, HAND_ORDER, scoreHand } from '../src/sim/hands';
import * as runApi from '../src/run/run';
import { loadMeta } from '../src/run/save';
import { TIMES_MULT, viceById } from '../src/run/vices';

const { AI, BOSS, tempo } = enemyConfig;

type Policy = 'gun' | 'novice' | 'mash' | 'smart' | 'expert';
type Doors = 'never' | 'always' | 'auto' | 'random';
interface Job { policy: Policy; character: CharacterId; stake: number; seeds: string[]; alt?: 'on' | 'off'; duel?: boolean; set?: string; probe?: Objective; until?: number; doors?: Doors; climb?: boolean; endless?: number; week?: string; green?: boolean }

const DT = 1 / 60;
/** Frames between steering decisions: the same hands on the keys for every policy. */
const STEER = 3;
/** Frames between looks at the cards. */
const THINK: Record<Policy, number> = { gun: 6, novice: 21, mash: 6, smart: 6, expert: 2 };
/** Real seconds before a new bullet or a new windup is noticed: a person's reaction, the same for every policy. */
const REACT = 0.22;
/** How far off the bot may judge a bullet's heading, in radians. */
const MISJUDGE = 0.1;
/** Frames a thinking player stands still before committing cards, when nothing is urgent. */
const PONDER = 18;
const ROOM_LIMIT = 60 * 60 * 10;

// ---------- Records ----------

interface RoomLog { door?: boolean; obj: Objective | null; seed: string; depth: number; act: number; row: number; kind: string; boss: string | null; lost: number; world: number; real: number; died: boolean }
interface Result { aces: number; /** Set when the run climbed past the House: whether it beat the Founder. */ top?: boolean; /** Endless floors cleared, and the laws they were walked under. */ floors?: number; laws?: string[]; seed: string; won: boolean; act: number; row: number; fights: number[]; real: number; world: number; cause: string }
interface Out {
  results: Result[];
  rooms: RoomLog[];
  /** Both bosses of an act fought from the same state, under --duel. */
  duels: RoomLog[];
  hands: Record<string, number>;
  hits: Record<string, number>;
  /** Boss pattern casts, to set against the hits each one lands. */
  casts: Record<string, number>;
  vices: Record<string, { runs: number; wins: number }>;
}

const bump = (o: Record<string, number>, k: string, n = 1): void => void (o[k] = (o[k] ?? 0) + n);

// ---------- Seeing threats ----------

/** A circle moving in a straight line from time `from` to `to` (world seconds from now). */
interface Threat { x: number; y: number; vx: number; vy: number; r: number; from: number; to: number; soft: number; real?: boolean }

const RUSH: Partial<Record<string, { speed: number; len: number }>> = {
  chip: { speed: AI.chip.lungeSpeed, len: AI.chip.lunge },
  die: { speed: AI.die.dashSpeed, len: AI.die.dash },
  bouncer: { speed: AI.bouncer.chargeSpeed, len: AI.bouncer.charge },
  shark: { speed: AI.shark.lungeSpeed, len: AI.shark.lunge },
};

/** When a bullet will be stopped by a chip stack; cover only counts if it really is in the way. */
function blockedAt(w: World, x: number, y: number, vx: number, vy: number, r: number): number {
  const v2 = vx * vx + vy * vy;
  let first = Infinity;
  if (v2 < 1) return first;
  for (const o of w.obstacles) {
    if (o.dead) continue;
    const dx = x - o.x;
    const dy = y - o.y;
    const b = dx * vx + dy * vy;
    const c = dx * dx + dy * dy - (o.r + r) ** 2;
    const disc = b * b - v2 * c;
    if (disc <= 0) continue;
    const t = (-b - Math.sqrt(disc)) / v2;
    if (t >= 0 && t < first) first = t;
  }
  return first;
}

/** When each bullet appeared and each enemy took up its present state, in real seconds. */
interface Eyes { bullets: Map<number, number>; states: Map<number, { state: string; since: number }> }

/** Runs every frame, however rarely the bot decides, so reaction time does not depend on the think rate. */
function watch(w: World, eyes: Eyes): void {
  for (const b of w.bullets) if (!eyes.bullets.has(b.id)) eyes.bullets.set(b.id, w.realTime);
  for (const e of w.enemies) {
    if (eyes.states.get(e.id)?.state !== e.state) eyes.states.set(e.id, { state: e.state, since: w.realTime });
  }
}

function threats(w: World, eyes: Eyes): Threat[] {
  const out: Threat[] = [];
  const p = w.player;
  const reach = 560;
  for (const b of w.bullets) {
    if (b.dead || w.realTime - (eyes.bullets.get(b.id) ?? w.realTime) < REACT) continue;
    if (Math.abs(b.x - p.x) > reach || Math.abs(b.y - p.y) > reach) continue;
    // The same wrong guess for as long as the bullet lives.
    const off = (((b.id * 2654435761) % 1000) / 500 - 1) * MISJUDGE;
    const vx = b.vx * Math.cos(off) - b.vy * Math.sin(off);
    const vy = b.vx * Math.sin(off) + b.vy * Math.cos(off);
    out.push({ x: b.x, y: b.y, vx, vy, r: b.r, from: 0, to: Math.min(b.life, blockedAt(w, b.x, b.y, b.vx, b.vy, b.r)), soft: 16, real: b.own });
  }
  for (const e of w.enemies) {
    if (e.dead || e.spawnT > 0.25 || e.kind === 'cutpurse') continue;
    const r = e.r;
    const rush = RUSH[e.kind];
    const cos = Math.cos(e.angle);
    const sin = Math.sin(e.angle);
    const seen = w.realTime - (eyes.states.get(e.id)?.since ?? w.realTime) >= REACT;
    if (seen && (e.state === 'dash' || e.state === 'lunge')) {
      const speed = e.boss ? 520 : Math.hypot(e.vx, e.vy);
      out.push({ x: e.x, y: e.y, vx: cos * speed, vy: sin * speed, r, from: 0, to: e.stateT, soft: 26 });
      out.push({ x: e.x + cos * speed * e.stateT, y: e.y + sin * speed * e.stateT, vx: 0, vy: 0, r, from: e.stateT, to: 9, soft: 26 });
      continue;
    }
    const bossDash = e.boss && e.state === 'windup' && (e.data.dashes ?? 0) > 0;
    if (seen && e.state === 'windup' && (rush || bossDash)) {
      const speed = bossDash ? 520 : rush!.speed * tempo(w.depth);
      const len = bossDash ? 0.45 : rush!.len / tempo(w.depth);
      out.push({ x: e.x, y: e.y, vx: 0, vy: 0, r, from: 0, to: e.stateT, soft: 26 });
      out.push({ x: e.x, y: e.y, vx: cos * speed, vy: sin * speed, r, from: e.stateT, to: e.stateT + len, soft: 22 });
      continue;
    }
    if (seen && e.kind === 'collector' && e.state === 'aim') {
      const s = AI.collector.speed;
      out.push({ x: e.x, y: e.y, vx: cos * s, vy: sin * s, r: AI.collector.r, from: e.stateT, to: e.stateT + blockedAt(w, e.x, e.y, cos * s, sin * s, AI.collector.r), soft: 20 });
    }
    // The marked circle: be out of it by the time the chip is down.
    if (seen && e.kind === 'pitboss' && e.state === 'windup') {
      out.push({ x: e.data.tx!, y: e.data.ty!, vx: 0, vy: 0, r: AI.pitboss.radius, from: Math.max(0, e.stateT - 0.35), to: e.stateT + 0.05, soft: 16 });
    }
    if (seen && e.kind === 'cherry' && e.state === 'windup') {
      out.push({ x: e.x, y: e.y, vx: 0, vy: 0, r: 70, from: e.stateT, to: e.stateT + 0.5, soft: 30 });
    }
    out.push({ x: e.x, y: e.y, vx: e.vx, vy: e.vy, r, from: 0, to: 9, soft: e.boss ? 40 : 30 });
  }
  for (const key in w.director) {
    if (!key.startsWith('vt')) continue;
    const id = key.slice(2);
    const at = w.director[key]!;
    out.push({ x: w.director[`vx${id}`]!, y: w.director[`vy${id}`]!, vx: 0, vy: 0, r: AI.volatile.radius, from: at - 0.02, to: at + 0.05, soft: 10 });
  }
  return out;
}

const DIRS = [
  ...Array.from({ length: 16 }, (_, i) => ({ x: Math.cos((i * Math.PI) / 8), y: Math.sin((i * Math.PI) / 8) })),
  { x: 0, y: 0 },
];
/** Look-ahead times and how much each matters. */
const SAMPLES: readonly (readonly [number, number])[] = [[0.05, 1], [0.1, 1], [0.17, 0.85], [0.26, 0.65], [0.37, 0.45], [0.5, 0.3], [0.68, 0.16], [0.9, 0.09]];

interface Move { x: number; y: number; risk: number; dash: boolean }
interface Want { x: number; y: number; range: number }

function riskOf(w: World, list: Threat[], dir: { x: number; y: number }, dash: boolean): { risk: number; imminent: boolean } {
  const p = w.player;
  const v = p.stats.moveSpeed;
  const still = !dir.x && !dir.y;
  const hurt = p.r * TUNING.player.hurtScale;
  let risk = 0;
  let imminent = false;
  for (const [t, weight] of SAMPLES) {
    let along: number;
    if (dash) along = TUNING.player.dashSpeed * Math.min(t, TUNING.player.dashTime) + v * Math.max(0, Math.min(t, 0.55) - TUNING.player.dashTime);
    else along = v * Math.min(t, 0.55);
    const x = Math.max(p.r, Math.min(w.arena.w - p.r, p.x + dir.x * along));
    const y = Math.max(p.r, Math.min(w.arena.h - p.r, p.y + dir.y * along));
    // Standing still the world all but stops, except in a Hold room's light.
    const wt = still && !spotlit(w) ? t * 0.12 : t;
    if (t <= p.invuln || (dash && t <= TUNING.player.dashTime)) continue;
    let worst = 0;
    let sum = 0;
    for (const h of list) {
      // Shot that keeps its own time comes on however still the player stands.
      const at = h.real ? t : wt;
      if (at < h.from || at > h.to) continue;
      const k = at - h.from;
      const dx = h.x + h.vx * k - x;
      const dy = h.y + h.vy * k - y;
      const lim = h.r + hurt + h.soft;
      if (dx > lim || dx < -lim || dy > lim || dy < -lim) continue;
      const gap = Math.sqrt(dx * dx + dy * dy) - h.r - hurt;
      if (gap >= h.soft) continue;
      const pen = gap < 3 ? 1000 : 60 * (1 - gap / h.soft);
      if (pen > worst) worst = pen;
      sum += pen * 0.15;
    }
    if (worst >= 1000 && t <= 0.2) imminent = true;
    risk += (worst + sum) * weight;
  }
  return { risk, imminent };
}

function chooseMove(w: World, eyes: Eyes, prev: { x: number; y: number }, want: Want | null, needCards: boolean, stalled: boolean): Move {
  const p = w.player;
  const v = p.stats.moveSpeed;
  // Drop what cannot reach the player inside the look-ahead, dash or no dash.
  const list = threats(w, eyes).filter((h) => {
    const reach = v * 0.55 + TUNING.player.dashSpeed * TUNING.player.dashTime + h.r + h.soft + p.r;
    return Math.abs(h.x - p.x) < reach + Math.abs(h.vx) * 0.9 && Math.abs(h.y - p.y) < reach + Math.abs(h.vy) * 0.9;
  });
  const hurtBadly = p.hp < p.maxHp;
  let best: Move = { x: 0, y: 0, risk: Infinity, dash: false };
  let bestTotal = Infinity;
  let bestImminent = false;
  for (const dir of DIRS) {
    const still = !dir.x && !dir.y;
    const { risk, imminent } = riskOf(w, list, dir, false);
    const x = Math.max(p.r, Math.min(w.arena.w - p.r, p.x + dir.x * v * 0.4));
    const y = Math.max(p.r, Math.min(w.arena.h - p.r, p.y + dir.y * v * 0.4));
    let pos = 0;
    for (const e of w.enemies) {
      if (e.dead) continue;
      const d = Math.hypot(e.x - x, e.y - y) - e.r;
      if (d < 230) pos += (230 - d) * (e.boss ? 0.3 : 0.09);
    }
    const m = 130;
    pos += (Math.max(0, m - x) + Math.max(0, m - y) + Math.max(0, x - w.arena.w + m) + Math.max(0, y - w.arena.h + m)) * 0.45;
    for (const o of w.obstacles) if (!o.dead && Math.hypot(o.x - x, o.y - y) < o.r + p.r + 6) pos += 40;
    for (const k of w.pickups) {
      if (k.dead) continue;
      const d = Math.hypot(k.x - p.x, k.y - p.y);
      const value = k.kind === 'heart' ? (hurtBadly ? 0.5 : 0) : 0.07;
      if (d < 420) pos += value * (Math.hypot(k.x - x, k.y - y) - d);
    }
    if (want) pos += 0.25 * Math.abs(Math.hypot(want.x - x, want.y - y) - want.range);
    pos += 0.02 * Math.hypot(x - w.arena.w / 2, y - w.arena.h / 2);
    pos -= 7 * (dir.x * prev.x + dir.y * prev.y);
    // The room's own demands: stay in the light; a debt is only paid while time moves.
    const room = objectiveOf(w);
    if (room === 'hold') pos += 0.7 * Math.max(0, Math.hypot(w.director.sx! - x, w.director.sy! - y) - w.director.sr! * 0.55);
    // Nothing changes until someone moves: a long stand-off gets broken.
    if (still && !spotlit(w)) pos += stalled ? 3000 : room === 'debt' ? 70 : needCards ? 30 : 12;
    const total = risk + pos;
    if (total < bestTotal) {
      bestTotal = total;
      bestImminent = imminent;
      best = { x: dir.x, y: dir.y, risk, dash: false };
    }
  }
  // Dash only when no walk gets out of the way in time.
  if (bestImminent && p.dashCharges > 0 && p.dashT <= 0) {
    for (const dir of DIRS) {
      if (!dir.x && !dir.y) continue;
      const { risk } = riskOf(w, list, dir, true);
      if (risk + 250 < best.risk) best = { x: dir.x, y: dir.y, risk, dash: true };
    }
  }
  return best;
}

// ---------- Aiming ----------

const live = (w: World): Enemy[] => w.enemies.filter((e) => !e.dead && e.spawnT <= 0);

const weight = (e: Enemy): number =>
  e.data.mark ? 14 : e.boss ? 8 : e.elite ? 4 : e.kind === 'shill' || e.kind === 'cooler' || e.kind === 'collector' || e.kind === 'roulette' || e.kind === 'usher' || e.kind === 'pitboss' ? 2.5 : 1 + e.r / 40;

function clusterTarget(w: World, radius: number): { e: Enemy; score: number } | null {
  const foes = live(w);
  let best: Enemy | null = null;
  let bestScore = -1;
  for (const e of foes) {
    let s = weight(e) * 0.5;
    for (const o of foes) if (Math.hypot(o.x - e.x, o.y - e.y) < radius + o.r) s += weight(o);
    s -= Math.hypot(e.x - w.player.x, e.y - w.player.y) / 500;
    if (s > bestScore) {
      bestScore = s;
      best = e;
    }
  }
  return best && { e: best, score: bestScore };
}

/** The direction that puts the most on a line (or in a cone of half-angle `cone`) from the player. */
function lineAim(w: World, halfWidth: number, cone: number, range: number, speed: number): { x: number; y: number; score: number } | null {
  const p = w.player;
  const foes = live(w).map((e) => {
    const t = speed > 0 ? Math.hypot(e.x - p.x, e.y - p.y) / speed : 0;
    const x = e.x + e.vx * t;
    const y = e.y + e.vy * t;
    return { x, y, r: e.r, d: Math.hypot(x - p.x, y - p.y), a: Math.atan2(y - p.y, x - p.x), w: weight(e) };
  });
  let best: { x: number; y: number; score: number } | null = null;
  for (const f of foes) {
    if (f.d - f.r > range) continue;
    let score = 0;
    for (const o of foes) {
      if (o.d - o.r > range) continue;
      const off = Math.abs(Math.atan2(Math.sin(o.a - f.a), Math.cos(o.a - f.a)));
      if (cone > 0 ? off < cone + o.r / Math.max(o.d, 1) : off < 1.2 && Math.sin(off) * o.d < halfWidth + o.r) score += o.w;
    }
    score += f.w * 0.3 - f.d / 2000;
    if (!best || score > best.score) best = { x: f.x, y: f.y, score };
  }
  return best;
}

/** Where to aim this hand, or null when it would be wasted from here. */
function aimFor(w: World, s: HandScore): { x: number; y: number } | null {
  const A = TUNING.attack;
  const p = w.player;
  switch (s.type) {
    case 'high': return lineAim(w, 24, 0, A.high.speed * A.high.life, A.high.speed);
    case 'pair': return lineAim(w, 40, 0, 900, A.pair.speed);
    case 'twoPair': return lineAim(w, 0, A.twoPair.spread, 700, A.twoPair.speed);
    case 'three': return lineAim(w, 0, (A.three.cone * s.area) / 2, A.three.speed * A.three.life * 0.85, A.three.speed);
    case 'straight': return lineAim(w, A.straight.halfWidth * s.area, 0, 1600, 0);
    case 'flush': {
      const near = live(w).filter((e) => Math.hypot(e.x - p.x, e.y - p.y) < A.flush.radius * s.area + e.r - 25);
      const bullets = w.bullets.filter((b) => Math.hypot(b.x - p.x, b.y - p.y) < 140).length;
      if (near.reduce((n, e) => n + weight(e), 0) < 2.5 && bullets < 4) return null;
      return near[0] ?? { x: p.x + 1, y: p.y };
    }
    case 'fullHouse': return lineAim(w, 40, 0, A.fullHouse.range, 0);
    case 'royal': return live(w)[0] ?? null;
    default: {
      const t = clusterTarget(w, s.type === 'five' ? A.five.burstRadius : A.four.radius);
      return t && { x: t.e.x + t.e.vx * 0.5, y: t.e.y + t.e.vy * 0.5 };
    }
  }
}

// ---------- Cards ----------

const handLimit = (w: World): number => Math.min(w.player.stats.handSize, TUNING.hand.max);

/** Indexes worth holding on to when digging: a draw at a flush or straight, else the matched ranks. */
function coreOf(w: World): number[] {
  const cards = w.hand.cards;
  const banned = w.rule?.bannedHand;
  const all = cards.map((_, i) => i);
  let flush: number[] = [];
  for (const s of ['S', 'H', 'D', 'C'] as const) {
    const got = all.filter((i) => cards[i]!.suit === s || cards[i]!.foil === 'wild');
    if (got.length > flush.length) flush = got;
  }
  let straight: number[] = [];
  for (let lo = 1; lo <= 10; lo++) {
    const seen = new Map<number, number>();
    for (const i of all) {
      const r = cards[i]!.rank;
      const v = r === 14 && lo === 1 ? 1 : r;
      if (v >= lo && v < lo + 5) seen.set(v, i);
    }
    if (seen.size > straight.length) straight = [...seen.values()];
  }
  const groups = new Map<number, number[]>();
  for (const i of all) groups.set(cards[i]!.rank, [...(groups.get(cards[i]!.rank) ?? []), i]);
  const matched = [...groups.values()].filter((g) => g.length > 1).sort((a, b) => b.length - a.length);
  const top = matched[0]?.length ?? 0;
  if (flush.length >= 4 && banned !== 'flush') return flush.slice(0, 5);
  if (top >= 3 || matched.length >= 2) return matched.flat().slice(0, 5);
  if (straight.length >= 4 && banned !== 'straight') return straight;
  if (flush.length >= 3 && banned !== 'flush' && top < 2) return flush;
  return matched.flat();
}

interface Brain {
  cacheKey: string;
  best: number[];
  /** Frames left standing still before the pending decision is made. */
  ponder: number;
  pondered: boolean;
  /** Real time since the hand has been full. */
  fullSince: number;
  held: number;
  heldSince: number;
  /** Real time since the bot last took a step. */
  stillSince: number;
  move: Move;
  want: Want | null;
}

function bestIds(w: World, b: Brain): number[] {
  // A Pit Boss makes the last hand thrown matter.
  const watched = w.enemies.some((e) => e.kind === 'pitboss' && !e.dead && e.spawnT <= 0) ? `|${w.hand.last}` : '';
  const key = `${w.hand.cards.map((c) => c.id).join()}|${w.rule?.id ?? ''}${watched}`;
  if (key !== b.cacheKey) {
    b.cacheKey = key;
    b.best = bestHand(w.hand.cards, w.run, w);
  }
  return b.best;
}

const scoreOf = (w: World, ids: number[]): HandScore => {
  const played: Card[] = [];
  const held: Card[] = [];
  for (const c of w.hand.cards) (ids.includes(c.id) ? played : held).push(c);
  return scoreHand(played, held, w.run, w, false);
};

/** A plain straight, scored with the run's own vices: the yardstick for "good enough to play at once". */
const YARDSTICK: Card[] = ([[5, 'S'], [6, 'H'], [7, 'D'], [8, 'C'], [9, 'S']] as const).map(([rank, suit], i) => ({ id: -1 - i, rank, suit, foil: null }));
const strongDamage = (w: World): number => {
  const s = scoreHand(YARDSTICK, [], w.run, w, false);
  return (s.watched ? s.damage / s.repeat! : s.damage) * 0.85;
};

/** Fills the play up to five with cards that are not being saved, so the hand cycles. */
function withJunk(w: World, ids: number[], keep: number[]): number[] {
  const cards = w.hand.cards;
  const junk = cards
    .filter((c, i) => !ids.includes(c.id) && !keep.includes(i))
    .sort((a, b) => a.rank - b.rank)
    .slice(0, 5 - ids.length)
    .map((c) => c.id);
  if (!junk.length) return ids;
  const all = [...ids, ...junk];
  return scoreOf(w, all).damage >= scoreOf(w, ids).damage ? all : ids;
}

const toggles = (w: World, ids: number[]): number[] => w.hand.cards.map((c, i) => (ids.includes(c.id) ? i : -1)).filter((i) => i >= 0);

/** Decides what to do with the cards: fills in selection, play, discard and aim. */
function playCards(w: World, b: Brain, input: FrameInput, urgent: boolean): void {
  const h = w.hand;
  const p = w.player;
  const foes = live(w);
  b.want = null;
  if (!foes.length || !h.cards.length) return;
  // The Undertaker's hand may never fill by waiting. After a few seconds with nothing new, what he holds is all there is.
  if (h.cards.length !== b.held) { b.held = h.cards.length; b.heldSince = w.realTime; }
  const full = h.cards.length >= handLimit(w) || (w.run.character === 'undertaker' && w.realTime - b.heldSince > 4);
  if (!full) b.fullSince = w.realTime;
  const ids = bestIds(w, b);
  if (!ids.length) {
    if (full && h.discardsLeft > 0) {
      input.clear = true;
      input.toggle = toggles(w, h.cards.slice(0, 5).map((c) => c.id));
      input.discard = true;
    }
    return;
  }
  const score = scoreOf(w, ids);
  const rank = HAND_ORDER.indexOf(score.type);
  // A hand the Pit Boss has seen is no big hand, whatever its name.
  const strong = (rank >= HAND_ORDER.indexOf('straight') && !score.watched) || (rank >= HAND_ORDER.indexOf('pair') && score.damage >= strongDamage(w));
  const crowd = foes.filter((e) => Math.hypot(e.x - p.x, e.y - p.y) < 140 + e.r).length;
  const pressed = urgent || crowd >= 4;
  const core = coreOf(w);
  let aim = aimFor(w, score);
  // A nova or a shotgun has to be walked into range.
  if (!aim && (score.type === 'flush' || score.type === 'three')) {
    const t = clusterTarget(w, 150);
    if (t) b.want = { x: t.e.x, y: t.e.y, range: score.type === 'flush' ? 150 : 220 };
    if (pressed || w.realTime - b.fullSince > 4) aim = t && t.e;
  } else if (!aim) aim = clusterTarget(w, 100)?.e ?? null;

  let action: 'play' | 'discard' | null = null;
  let chosen = ids;
  // Enough to clear what is left: no need to hold out for better.
  const finishing = w.kind !== 'boss' && w.wave >= w.waves && foes.length <= 2 && (rank >= 1 || full);
  // The best that can be thrown without touching what is being saved.
  const spare = (): number[] => {
    const rest = h.cards.filter((_, i) => !core.includes(i));
    if (!rest.length) return ids;
    const top = bestHand(rest, w.run, w);
    return top.length ? top : ids;
  };
  if (strong || finishing) {
    if (aim) action = 'play';
  } else if (pressed && (rank >= 1 || full)) {
    action = 'play';
    // Under light pressure a made pair outside the draw is enough.
    if (!urgent && core.length >= 4) {
      chosen = spare();
      aim = aimFor(w, scoreOf(w, chosen)) ?? clusterTarget(w, 100)?.e ?? null;
    }
  } else if (!full) {
    if (rank >= HAND_ORDER.indexOf('three') && core.length < 4 && h.cards.length >= 6) action = 'play';
  } else if (h.discardsLeft > 0 && rank < HAND_ORDER.indexOf('three') && core.length < h.cards.length) {
    action = 'discard';
    chosen = h.cards
      .filter((_, i) => !core.includes(i))
      .sort((a, c) => a.rank - c.rank)
      .slice(0, 5)
      .map((c) => c.id);
  } else {
    action = 'play';
    if (core.length < h.cards.length) {
      chosen = spare();
      aim = aimFor(w, scoreOf(w, chosen)) ?? clusterTarget(w, 100)?.e ?? null;
    }
  }

  if (!action || !chosen.length || (action === 'play' && !aim)) return;
  if (!b.pondered && !urgent) {
    b.ponder = PONDER;
    b.pondered = true;
    return;
  }
  b.pondered = false;
  if (process.env.WHY) console.error(action, strong ? 'strong' : finishing ? 'fin' : pressed ? (urgent ? 'urgent' : 'crowd') : full ? 'full' : 'wait', scoreOf(w, chosen).type, `core${core.length}`, `n${h.cards.length}`, `d${h.discardsLeft}`);
  if (action === 'play') {
    chosen = withJunk(w, chosen, core);
    input.play = true;
    input.aimX = aim!.x;
    input.aimY = aim!.y;
  } else input.discard = true;
  input.clear = true;
  input.toggle = toggles(w, chosen);
}

// ---------- The first-timer ----------

/** Degrees either side of the nearest enemy that a first-timer's cursor lands. */
const NOVICE_AIM = 15;

interface Novice { rng: HasRng; next: number; turn: number; dx: number; dy: number; still: boolean; need: number; x: number; y: number; round: number }

const newNovice = (seed: string): Novice => ({ rng: { rng: hashSeed(seed) }, next: 0, turn: 0, dx: 1, dy: 0, still: false, need: 4, x: 0, y: 0, round: 0 });

/**
 * Looks up every third of a second or so, only minds what is already close, holds a heading until something
 * makes them change it, hardly ever dashes and throws the best hand as soon as there are a few cards.
 */
function noviceFrame(w: World, n: Novice, f: number, input: FrameInput): void {
  const p = w.player;
  const foes = live(w);
  if (f >= n.next) {
    n.next = f + int(n.rng, 18, 24);
    let ax = 0;
    let ay = 0;
    for (const b of w.bullets) {
      const dx = p.x - b.x;
      const dy = p.y - b.y;
      const d = Math.hypot(dx, dy) || 1;
      if (d > 100 || dx * b.vx + dy * b.vy < 0) continue;
      // Sidestep: out of its path, on whichever side they already are.
      const side = dx * b.vy - dy * b.vx > 0 ? 1 : -1;
      const v = Math.hypot(b.vx, b.vy) || 1;
      ax += (side * b.vy) / v + (0.5 * dx) / d;
      ay += (-side * b.vx) / v + (0.5 * dy) / d;
    }
    for (const e of foes) {
      const d = Math.hypot(p.x - e.x, p.y - e.y) || 1;
      if (d - e.r > 90) continue;
      ax += ((p.x - e.x) / d) * 1.3;
      ay += ((p.y - e.y) / d) * 1.3;
    }
    const scared = Math.hypot(ax, ay) > 0.2;
    const ahead = { x: p.x + n.dx * 110, y: p.y + n.dy * 110 };
    const wall = ahead.x < 40 || ahead.y < 40 || ahead.x > w.arena.w - 40 || ahead.y > w.arena.h - 40;
    n.turn -= 1;
    if (scared) {
      // Straight away from it, leaning towards the middle so they are not pinned at once.
      const a = Math.atan2(ay, ax);
      n.dx = Math.cos(a) + ((w.arena.w / 2 - p.x) / w.arena.w) * 1.2;
      n.dy = Math.sin(a) + ((w.arena.h / 2 - p.y) / w.arena.h) * 1.2;
      if (p.dashCharges > 0 && chance(n.rng, 0.1)) input.dash = true;
    } else if (wall || n.turn <= 0) {
      const a = Math.atan2(w.arena.h / 2 - p.y, w.arena.w / 2 - p.x) + range(n.rng, -1.2, 1.2);
      n.dx = Math.cos(a);
      n.dy = Math.sin(a);
      n.turn = int(n.rng, 3, 7);
    }
    // Stopping to read the cards.
    n.still = !scared && w.hand.cards.length >= 4 && chance(n.rng, 0.15);
    // They have read the banner: get to the light and stay there, or go after the marked one.
    if (!scared) {
      const mark = foes.find((e) => e.data.mark);
      const goal = objectiveOf(w) === 'hold' ? { x: w.director.sx!, y: w.director.sy!, stop: w.director.sr! * 0.6 } : mark && { x: mark.x, y: mark.y, stop: 220 };
      if (goal && Math.hypot(goal.x - p.x, goal.y - p.y) > goal.stop) {
        // Walking into a stack of chips and getting nowhere, anyone goes round it.
        if (Math.hypot(p.x - n.x, p.y - n.y) < 8) n.round = 3;
        const a = Math.atan2(goal.y - p.y, goal.x - p.x) + (n.round-- > 0 ? 1.5 : 0);
        n.dx = Math.cos(a);
        n.dy = Math.sin(a);
        n.still = false;
      } else if (goal && objectiveOf(w) === 'hold') n.still = true;
    }

    n.x = p.x;
    n.y = p.y;
    const h = w.hand;
    if (foes.length) {
      if (h.selected.length) {
        input.play = true;
        n.need = int(n.rng, 4, 5);
      } else if (h.cards.length >= n.need) input.best = true;
    }
  }
  if (input.play && foes.length) {
    const marked = foes.find((e) => e.data.mark && Math.hypot(e.x - p.x, e.y - p.y) < 420);
    const near = marked ?? foes.reduce((a, c) => (Math.hypot(c.x - p.x, c.y - p.y) < Math.hypot(a.x - p.x, a.y - p.y) ? c : a));
    const a = Math.atan2(near.y - p.y, near.x - p.x) + range(n.rng, -NOVICE_AIM, NOVICE_AIM) * (Math.PI / 180);
    const d = Math.hypot(near.x - p.x, near.y - p.y);
    input.aimX = p.x + Math.cos(a) * d;
    input.aimY = p.y + Math.sin(a) * d;
  }
  if (!n.still) {
    input.moveX = n.dx;
    input.moveY = n.dy;
  }
}

// ---------- A room ----------

function playRoom(run: RunState, node: MapNode, policy: Policy, out: Out): World {
  const w = createWorld(run, node);
  const b: Brain = { cacheKey: '', best: [], ponder: 0, pondered: false, fullSince: 0, held: 0, heldSince: 0, stillSince: 0, move: { x: 0, y: 0, risk: 0, dash: false }, want: null };
  const think = THINK[policy];
  const eyes: Eyes = { bullets: new Map(), states: new Map() };
  const novice = policy === 'novice' ? newNovice(`${run.seed}:${run.act}:${node.id}:novice`) : null;
  const source = new Map<number, string>();
  /** Where the player was a while ago, to notice walking into a wall of chips and going nowhere. */
  const last = { x: w.player.x, y: w.player.y, at: 0, round: 0 };
  let pattern = '';
  let seen = 0;
  for (let f = 0; f < ROOM_LIMIT && w.status === 'fighting'; f++) {
    const input: FrameInput = { moveX: 0, moveY: 0, aimX: w.arena.w / 2, aimY: w.arena.h / 2, dash: false, toggle: [], best: false, clear: false, play: false, discard: false, sort: null };
    const h = w.hand;
    const steer = !novice && f % STEER === 0;
    if (steer) {
      // With only a few stragglers left, go to them: the sidearm cannot lead a distant, circling target.
      let want = b.want;
      const mark = w.enemies.find((e) => e.data.mark && !e.dead);
      if (!want && mark) want = { x: mark.x, y: mark.y, range: 240 };
      if (!want && objectiveOf(w) !== 'hold') {
        const foes = live(w);
        if (foes.length && foes.length <= 6) {
          const close = foes.reduce((a, c) => (Math.hypot(c.x - w.player.x, c.y - w.player.y) < Math.hypot(a.x - w.player.x, a.y - w.player.y) ? c : a));
          want = { x: close.x, y: close.y, range: 200 };
        }
      }
      if (w.realTime - last.at > 6) {
        if (Math.hypot(w.player.x - last.x, w.player.y - last.y) < 12) last.round = w.realTime + 3;
        Object.assign(last, { x: w.player.x, y: w.player.y, at: w.realTime });
      }
      if (w.realTime < last.round) {
        const foes = live(w);
        const at = foes[0] && detour(w, w.player, foes[0], w.player.r);
        if (at) want = { x: at.x, y: at.y, range: 0 };
      }
      b.move = chooseMove(w, eyes, b.move, want, h.cards.length < handLimit(w), w.realTime - b.stillSince > 1.5);
      input.dash = b.move.dash;
    }
    if (!novice && f % think === 0) {
      const urgent = b.move.risk > 250;
      if (policy === 'mash') {
        const t = clusterTarget(w, 150);
        if (t) {
          if (h.selected.length) input.play = true;
          else if (h.cards.length >= 3) input.best = true;
        }
      } else if (policy !== 'gun' && b.ponder <= 0) playCards(w, b, input, urgent);
    }
    if (policy === 'mash') {
      const t = clusterTarget(w, 150);
      if (t) {
        input.aimX = t.e.x;
        input.aimY = t.e.y;
      }
    }
    const pondering = b.ponder > 0 && b.move.risk < 100;
    if (b.ponder > 0) b.ponder -= 1;
    if (novice) noviceFrame(w, novice, f, input);
    else if (!pondering) {
      input.moveX = b.move.x;
      input.moveY = b.move.y;
    }

    const near = w.bullets.filter((s) => Math.abs(s.x - w.player.x) < 90 && Math.abs(s.y - w.player.y) < 90);
    const before = w.enemies.slice();
    step(w, input, DT);
    watch(w, eyes);
    if (input.moveX || input.moveY) b.stillSince = w.realTime;

    // Remember who fired each new bullet, so a hit can be blamed on someone.
    let newest = seen;
    for (const s of w.bullets) {
      if (s.id <= seen) continue;
      newest = Math.max(newest, s.id);
      let who: Enemy | undefined;
      let best = 90 * 90;
      for (const e of before) {
        const d = (e.x - s.x) ** 2 + (e.y - s.y) ** 2;
        if (d < best) {
          best = d;
          who = e;
        }
      }
      source.set(s.id, !who || who.boss ? pattern || 'unknown' : who.kind);
    }
    seen = newest;
    for (const ev of w.events) {
      if (ev.t === 'telegraph' && ev.kind.includes(':')) {
        pattern = ev.kind;
        bump(out.casts, ev.kind);
      }
      if (ev.t === 'handPlayed') bump(out.hands, ev.score.type);
      if (ev.t !== 'playerHit') continue;
      const alive = new Set(w.bullets);
      const p = w.player;
      const gone = near.filter((s) => !alive.has(s) && Math.hypot(s.x - p.x, s.y - p.y) < 45);
      let who = gone[0] && source.get(gone[0].id);
      if (!who) {
        let best = Infinity;
        for (const e of before) {
          const d = Math.hypot(e.x - p.x, e.y - p.y) - e.r;
          if (d < best) {
            best = d;
            who = e.boss ? pattern || e.kind : e.kind;
          }
        }
        if (best > 25) who = before.some((e) => e.boss) ? pattern : 'blast';
      }
      bump(out.hits, who ?? 'unknown');
    }
    w.events.length = 0;
  }
  finishRoom(w);
  return w;
}

// ---------- Choices between fights ----------

/** Rough strength of each vice on its own, and the kind of play it rewards. */
const VICE_INFO: Record<string, [number, ...string[]]> = {
  knuckles: [85, 'pair'], sawed_off: [65, 'three'], razor: [75, 'long'], rotgut: [85], gravedigger: [55, 'S'], sweetheart: [45, 'H'],
  pawned_ring: [45, 'D', 'gold'], nightstick: [55, 'C'], court_bribe: [45], boot_ace: [55], small_fry: [40], short_stack: [50, 'pair'],
  full_tilt: [60, 'long'], skim: [50, 'gold'], hot_feet: [90], poker_face: [30], quick_draw: [30, 'dash'], getaway: [95, 'dash'],
  cold_sweat: [60], close_talker: [75], long_con: [55], cornered_rat: [20], burn_evidence: [65, 'discard'], sunk_cost: [70, 'discard'],
  marked_sleeve: [85, 'discard'], slow_burn: [70], deep_pockets: [100, 'long'], itchy_fingers: [110], grudge: [50], rabbit_foot: [105],
  hush_money: [80], fat_wallet: [55, 'gold'], body_count: [85], broken_record: [70, 'pair'], variety_act: [70], last_call: [75],
  powder_trail: [85], transfusion: [65, 'H'], aces_eights: [20], hired_gun: [70], hot_streak: [60], stopped_watch: [25],
  borrowed_time: [50], nine_fingers: [110, 'long'], skeleton_key: [65, 'long'], two_faced: [85, 'long'], heart_on_back: [65, 'H'],
  empty_chair: [70], cutthroat_waltz: [45, 'dash'], loaded_dice: [95], silk_glove: [70], revolving_door: [115], death_mark: [50], needle: [20],
};
const TAG_HANDS: Record<string, HandType[]> = { pair: ['pair', 'twoPair'], three: ['three', 'fullHouse'], long: ['straight', 'flush'] };

function viceValue(run: RunState, id: string, policy: Policy): number {
  if (policy !== 'expert') return 90;
  const [base, ...tags] = VICE_INFO[id] ?? [50];
  let value = base;
  const total = Math.max(1, Object.values(run.stats.handCounts).reduce((a, b) => a + b, 0));
  for (const tag of tags) {
    const mates = run.vices.filter((v) => v.id !== id && VICE_INFO[v.id]?.slice(1).includes(tag)).length;
    value += 30 * Math.min(2, mates);
    const share = (TAG_HANDS[tag] ?? []).reduce((n, h) => n + (run.stats.handCounts[h] ?? 0), 0) / total;
    value += 60 * share;
  }
  if (id === 'empty_chair') value -= 15 * run.vices.length;
  return value;
}

function offerValue(run: RunState, o: Offer, policy: Policy): number {
  switch (o.kind) {
    case 'vice': {
      if (run.vices.length >= run.viceSlots) return 0;
      return viceValue(run, o.viceId, policy);
    }
    case 'maxHp': return 80;
    case 'heal': return run.hp <= run.maxHp - 2 ? 40 + 30 * (run.maxHp - run.hp) : 5;
    case 'trick': {
      const total = Math.max(1, Object.values(run.stats.handCounts).reduce((a, b) => a + b, 0));
      const share = (run.stats.handCounts[o.hand] ?? 0) / total;
      return 25 + 140 * share + (['flush', 'straight', 'fullHouse', 'three'].includes(o.hand) ? 20 : 0);
    }
    case 'card': return o.card.foil === 'wild' || o.card.foil === 'loaded' || o.card.foil === 'glass' ? 40 : 25;
    case 'gold': return 20;
  }
}

/** Which card to have twice: a foiled one first, then the rank there is most of, towards Five of a Kind. */
function toCopy(run: RunState, sorted: readonly Card[]): Card | undefined {
  const copies = (c: Card): number => run.deck.filter((o) => o.rank === c.rank).length;
  const foiled = (c: Card): number => (c.foil && c.foil !== 'gilded' ? 1 : 0);
  return [...sorted].sort((a, b) => foiled(b) - foiled(a) || copies(b) - copies(a) || b.rank - a.rank)[0];
}

/** Expert only: trade a weak vice for a clearly better one. */
function makeRoom(run: RunState, offer: Offer, policy: Policy): boolean {
  if (policy !== 'expert' || offer.kind !== 'vice' || run.vices.length < run.viceSlots) return false;
  const worst = run.vices.map((v, i) => ({ i, value: viceValue(run, v.id, policy) })).sort((a, b) => a.value - b.value)[0]!;
  if (viceValue(run, offer.viceId, policy) < worst.value + 30) return false;
  runApi.sellVice(run, worst.i);
  return true;
}

function takeReward(run: RunState, choices: Offer[], policy: Policy): void {
  const value = (o: Offer): number => {
    if (o.kind === 'vice' && policy === 'expert' && run.vices.length >= run.viceSlots) return viceValue(run, o.viceId, policy) - 60;
    return offerValue(run, o, policy);
  };
  const best = [...choices].sort((a, b) => value(b) - value(a))[0];
  if (!best || value(best) <= 0) return;
  makeRoom(run, best, policy);
  runApi.applyOffer(run, best);
}

/** Whether this player would open a marked door in their present state. */
function opens(run: RunState, policy: Policy, doors: Doors, whim: HasRng | null): boolean {
  if (doors === 'never') return false;
  if (doors === 'always') return true;
  if (doors === 'random') return chance(whim ?? { rng: hashSeed(`${run.seed}:${run.act}:${run.visited.length}:door`) }, 0.5);
  if (policy === 'expert') return run.hp >= run.maxHp - 2;
  return policy === 'smart' && run.hp >= run.maxHp - 1;
}

function chooseNode(run: RunState, keen: boolean): MapNode {
  const marked = keen && !run.aces.includes(run.act) ? runApi.markedDoors(run) : [];
  const byId = new Map(run.map.nodes.map((n) => [n.id, n]));
  const missing = run.maxHp - run.hp;
  const value = (n: MapNode): number => {
    switch (n.kind) {
      case 'fight': return marked.includes(n.id) ? 11 : run.hp <= 2 ? 1 : 5;
      case 'elite': return missing <= 1 ? 9 : missing <= 2 ? 4 : -8;
      case 'rest': return run.hp <= run.maxHp / 2 ? 14 : missing >= 2 ? 8 : 3;
      case 'treasure': return 10;
      case 'shop': return run.gold >= 100 ? 9 : run.gold >= 60 ? 6 : 2;
      case 'event': return run.hp <= 2 ? 6 : 4;
      case 'boss': return 0;
    }
  };
  const memo = new Map<number, number>();
  const path = (n: MapNode): number => {
    let got = memo.get(n.id);
    if (got === undefined) {
      got = value(n) + (n.next.length ? 0.8 * Math.max(...n.next.map((id) => path(byId.get(id)!))) : 0);
      memo.set(n.id, got);
    }
    return got;
  };
  return runApi.reachable(run).map((id) => byId.get(id)!).sort((a, b) => path(b) - path(a))[0]!;
}

function eventChoice(run: RunState, id: string): number {
  const missing = run.maxHp - run.hp;
  const g = run.gold;
  const slot = run.vices.length < run.viceSlots;
  switch (id) {
    case 'blood_bank': return missing >= 2 && g >= 40 ? 1 : 2;
    case 'tattooist': return g >= 30 ? 0 : 2;
    case 'notary': return run.maxHp >= 6 && slot ? 0 : 1;
    case 'fence': return g >= 55 && slot ? 1 : 2;
    case 'furnace': return g >= 20 ? 1 : 2;
    case 'monte': return g >= 30 && slot ? 0 : 2;
    case 'widow': return missing >= 1 && g >= 15 ? 1 : 2;
    case 'tailor': return g >= 70 ? 0 : 2;
    case 'locker': return run.hp >= 4 ? 0 : 1;
    case 'confession': return missing >= 3 && g >= 30 ? 0 : 2;
    case 'bookie': return g >= 55 ? 0 : 2;
    case 'marked_deck': return g >= 25 ? 1 : 2;
    default: return 2;
  }
}

function visitShop(run: RunState, policy: Policy): boolean {
  const shop = runApi.rollShop(run);
  const wanted = shop.items
    .map((item, i) => {
      const o = item.offer;
      const value = o.kind === 'vice' && policy === 'expert' && run.vices.length >= run.viceSlots
        ? viceValue(run, o.viceId, policy) - 60 : offerValue(run, o, policy);
      return { i, value };
    })
    .sort((a, b) => b.value - a.value);
  for (const { i, value } of wanted) {
    const item = shop.items[i]!;
    if (value < 45 || run.gold < item.price) continue;
    makeRoom(run, item.offer, policy);
    runApi.buy(run, shop, i);
  }
  return run.gold >= shop.removalPrice + 30 && runApi.buyRemoval(run, shop).ok;
}

/** Writes tuning numbers given as `TABLE.path=json` into the tables of this process. */
function override(set: string | undefined): void {
  const roots: Record<string, unknown> = { ...enemyConfig, TUNING };
  for (const pair of set ? set.split(';') : []) {
    const [path, value] = pair.split('=') as [string, string];
    const keys = path.split('.');
    const last = keys.pop()!;
    let at = roots as Record<string, unknown>;
    for (const key of keys) at = at[key] as Record<string, unknown>;
    if (at?.[last] === undefined) throw new Error(`no such number: ${path}`);
    at[last] = JSON.parse(value);
  }
}

// ---------- Bosses ----------

function force(alt: Job['alt']): void {
  if (!alt) return;
  (BOSS as { alternates: boolean }).alternates = true;
  (BOSS.alternate as { chance: number }).chance = alt === 'on' ? 1 : 0;
}

/** Fights each of the act's two bosses on a copy of the run, so both get the same hp, deck and vices. */
function duel(run: RunState, node: MapNode, job: Job, seed: string, out: Out): void {
  const was = { alternates: BOSS.alternates, chance: BOSS.alternate.chance };
  for (const alt of ['off', 'on'] as const) {
    force(alt);
    const copy = structuredClone(run);
    const scratch: Out = { results: [], rooms: [], duels: [], hands: {}, hits: {}, casts: {}, vices: {} };
    const hp = copy.hp;
    const boss = bossFor(copy);
    const w = playRoom(copy, node, job.policy, scratch);
    out.duels.push({ obj: null, seed, depth: w.depth, act: copy.act, row: node.row, kind: node.kind, boss, lost: hp - copy.hp, world: w.time, real: w.realTime, died: w.status !== 'cleared' });
  }
  (BOSS as { alternates: boolean }).alternates = was.alternates;
  (BOSS.alternate as { chance: number }).chance = was.chance;
}

/** Plays a copy of this fight as an objective room of the asked kind: the seed is nudged until the room draws it. */
function probe(run: RunState, node: MapNode, job: Job, seed: string, out: Out): void {
  const copy = structuredClone(run);
  for (let i = 0; objectiveFor(copy, node) !== job.probe; i++) copy.seed = `${run.seed}~${i}`;
  const scratch: Out = { results: [], rooms: [], duels: [], hands: {}, hits: {}, casts: {}, vices: {} };
  const hp = copy.hp;
  const w = playRoom(copy, node, job.policy, scratch);
  out.duels.push({ obj: objectiveOf(w), seed, depth: w.depth, act: copy.act, row: node.row, kind: node.kind, boss: null, lost: hp - copy.hp, world: w.time, real: w.realTime, died: w.status !== 'cleared' });
}

// ---------- A run ----------

function playRun(seed: string, job: Job, out: Out): void {
  const meta = loadMeta({ getItem: () => null, setItem: () => {}, removeItem: () => {} });
  const run = runApi.newRun({ character: job.character, stake: job.stake, seed, daily: false, meta, week: job.week });
  // The bots stand for people past their first evening, unless told otherwise.
  if (job.green) run.green = true;
  else delete run.green;
  const { policy } = job;
  const fights = [0, 0, 0];
  const sharp = policy === 'smart' || policy === 'expert';
  const settlePick = (o: { pick?: { action: 'remove' | 'duplicate' | 'foil'; count: number } }): void => {
    for (let i = 0; o.pick && i < o.pick.count; i++) {
      const sorted = [...run.deck].sort((a, b) => a.rank - b.rank);
      const card = o.pick.action === 'remove' ? sorted[0] : o.pick.action === 'foil' ? sorted.reverse().find((c) => !c.foil) : toCopy(run, sorted);
      if (card) runApi.resolvePick(run, o.pick, card.id);
    }
  };
  const finish = (won: boolean, row: number, cause: string): void => {
    out.results.push({ aces: run.aces.length, top: run.beyond?.mode === 'upstairs' ? won && cause === '-' : undefined, floors: run.beyond?.mode === 'endless' ? run.beyond.floor : undefined, laws: run.laws, seed, won, act: run.act, row, fights, real: run.stats.realTime, world: run.stats.worldTime, cause });
    for (const v of run.vices) {
      const got = (out.vices[viceById(v.id)!.id] ??= { runs: 0, wins: 0 });
      got.runs++;
      if (won) got.wins++;
    }
  };
  // A first-timer takes whatever catches their eye.
  const whim = policy === 'novice' ? { rng: hashSeed(`${seed}:whim`) } : null;
  const reward = (choices: Offer[]): void => {
    if (!whim) return takeReward(run, choices, policy);
    if (choices.length) runApi.applyOffer(run, pick(whim, choices));
  };
  const doors = job.doors ?? 'auto';
  let house = false;
  const takeLaw = (): void => {
    const [law] = run.beyond?.choosing ? runApi.lawChoices(run) : [];
    if (law) runApi.chooseLaw(run, law.id);
  };
  for (;;) {
    // A player who knows left from right puts the additions first. Stable, so counters stay with their vices.
    if (sharp) run.vices.sort((a, b) => Number(TIMES_MULT.has(a.id)) - Number(TIMES_MULT.has(b.id)));
    const open = opens(run, policy, doors, whim);
    const node = runApi.enterNode(run, whim ? pick(whim, runApi.reachable(run)) : chooseNode(run, open).id, open);
    if (node.kind === 'fight' || node.kind === 'elite' || node.kind === 'boss') {
      const hp = run.hp;
      if (job.duel && node.kind === 'boss' && run.act < 3) duel(run, node, job, seed, out);
      if (job.probe && node.kind === 'fight' && (run.act > 1 || node.row >= enemyConfig.OBJECTIVES.fromRow)) probe(run, node, job, seed, out);
      const boss = node.kind === 'boss' ? bossFor(run) : null;
      const w = playRoom(run, node, policy, out);
      out.rooms.push({ door: w.marked, obj: objectiveOf(w), seed, depth: w.depth, act: run.act, row: node.row, kind: node.kind, boss, lost: hp - run.hp, world: w.time, real: w.realTime, died: w.status !== 'cleared' });
      if (node.kind !== 'boss') fights[run.act - 1]!++;
      // A run that dies on the stairs had still beaten the House.
      if (w.status !== 'cleared') return finish(house, node.row, w.status === 'fighting' ? 'stuck' : node.kind);
      if (node.kind !== 'boss' || run.act !== 3 || run.beyond?.mode === 'endless') {
        const { gold, choices } = runApi.rollRewards(run, node);
        run.gold += gold;
        reward(choices);
      }
    } else if (node.kind === 'treasure') {
      const { gold, choices } = runApi.rollRewards(run, node);
      run.gold += gold;
      reward(choices);
    } else if (node.kind === 'shop') {
      if (whim) {
        const shop = runApi.rollShop(run);
        for (let i = 0; i < shop.items.length; i++) if (chance(whim, 0.4)) runApi.buy(run, shop, i);
      } else if (visitShop(run, policy)) settlePick({ pick: { action: 'remove', count: 1 } });
    } else if (node.kind === 'rest') {
      // Healthy, and with a foiled card worth having twice: copy it rather than add a foil.
      const copy = sharp && runApi.restOptions(run).length > 3 && run.deck.some((c) => c.foil && c.foil !== 'gilded');
      settlePick(runApi.rest(run, run.hp <= run.maxHp - 2 ? 0 : copy ? 3 : 2));
    } else {
      const ev = runApi.rollEvent(run);
      let i = whim ? int(whim, 0, ev.choices.length - 1) : eventChoice(run, ev.id);
      if (!ev.choices[i] || ev.choices[i]!.disabled) i = ev.choices.findLastIndex((c) => !c.disabled);
      settlePick(runApi.chooseEvent(run, ev, i));
      if (run.hp <= 0) return finish(false, node.row, 'event');
    }
    const stairs = node.kind === 'boss' && runApi.canGoUpstairs(run);
    const next = runApi.completeNode(run);
    const over = next === 'victory' && !run.beyond;
    if (over && ((stairs && job.climb) || job.endless)) {
      house = true;
      runApi.openStairs(run);
      runApi.climb(run, stairs && job.climb ? 'upstairs' : 'endless');
      takeLaw();
      continue;
    }
    if (run.beyond?.mode === 'endless') {
      if (run.beyond.floor >= job.endless!) return finish(true, 0, 'cap');
      takeLaw();
    }
    if (next === 'victory') return finish(true, 7, '-');
    if (next === 'nextAct' && !run.beyond && run.act > job.until!) return finish(false, 0, 'until');
  }
}

function runJob(job: Job): Out {
  const out: Out = { results: [], rooms: [], duels: [], hands: {}, hits: {}, casts: {}, vices: {} };
  override(job.set);
  force(job.alt);
  for (const seed of job.seeds) playRun(seed, job, out);
  return out;
}

// ---------- Workers and report ----------

const BUNDLE = process.env.BOT_BUNDLE ?? 'node_modules/.cache/deadhand-bot.mjs';

const arg = (name: string, fallback: string): string => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] ?? fallback : fallback;
};

function inWorker(job: Job): Promise<Out> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [BUNDLE], {
      env: { ...process.env, BOT_JOB: JSON.stringify(job) }, stdio: ['ignore', 'pipe', 'inherit'],
    });
    let text = '';
    child.stdout.on('data', (d) => (text += d));
    child.on('close', (code) => (code === 0 ? resolve(JSON.parse(text) as Out) : reject(new Error(`bot worker exited ${code}`))));
  });
}

const mean = (xs: number[]): number => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const pct = (n: number, of: number): string => `${of ? Math.round((100 * n) / of) : 0}%`;

function report(job: Job, parts: Out[], seconds: number, detail: boolean): void {
  const results = parts.flatMap((p) => p.results);
  const rooms = parts.flatMap((p) => p.rooms);
  const merge = (pickOne: (p: Out) => Record<string, number>): Record<string, number> => {
    const all: Record<string, number> = {};
    for (const p of parts) for (const [k, n] of Object.entries(pickOne(p))) bump(all, k, n);
    return all;
  };
  const hands = merge((p) => p.hands);
  const hits = merge((p) => p.hits);
  const casts = merge((p) => p.casts);
  const n = results.length;
  const share = (f: (r: Result) => boolean): string => pct(results.filter(f).length, n);
  console.log(`\n== ${job.policy} x${n} (${job.character}, stake ${job.stake}) in ${seconds.toFixed(1)}s`);
  console.log(`won ${share((r) => r.won)} | died act1 ${share((r) => !r.won && r.act === 1)} act2 ${share((r) => !r.won && r.act === 2)} act3 ${share((r) => !r.won && r.act === 3)} | stuck ${share((r) => r.cause === 'stuck')}`);
  const stuck = results.filter((r) => r.cause === 'stuck');
  if (stuck.length) console.log(`stuck seeds: ${stuck.map((r) => `${r.seed} (act ${r.act} row ${r.row})`).join(', ')}`);
  const wins = results.filter((r) => r.won);
  const fightsIn = (act: number): string => {
    const done = results.filter((r) => r.won || r.act > act);
    return mean(done.map((r) => r.fights[act - 1]!)).toFixed(1);
  };
  console.log(`won runs: ${(mean(wins.map((r) => r.real)) / 60).toFixed(1)} fight min real, ${(mean(wins.map((r) => r.world)) / 60).toFixed(1)} world | non-boss fights per finished act ${fightsIn(1)} / ${fightsIn(2)} / ${fightsIn(3)}`);
  const fought = (seed: string): RoomLog[] => rooms.filter((l) => l.seed === seed && l.act === 1);
  const nth = (k: number): string => {
    const got = results.map((r) => fought(r.seed)[k]).filter((l) => l !== undefined);
    return `${pct(got.filter((l) => !l.died).length, got.length)} (hp lost ${mean(got.map((l) => l.lost)).toFixed(1)})`;
  };
  const reached = results.map((r) => (r.act > 1 || r.won ? 7 : r.row + 1)).sort((a, b) => a - b);
  const beat = results.filter((r) => r.act > 1 || r.won).length;
  const bossFights = rooms.filter((l) => l.act === 1 && l.kind === 'boss');
  console.log(`act 1: first fight cleared ${nth(0)}, second ${nth(1)} | median row reached ${reached[Math.floor(n / 2)]} of 7 | boss beaten by ${pct(beat, n)} of runs (${pct(bossFights.filter((l) => !l.died).length, bossFights.length)} of those who met it)`);
  console.log('room         n   hp lost  died  world s');
  for (const act of [1, 2, 3]) {
    for (const kind of ['fight', 'elite', 'boss']) {
      const rows = rooms.filter((l) => l.act === act && l.kind === kind);
      if (!rows.length) continue;
      console.log(`a${act} ${kind.padEnd(5)} ${String(rows.length).padStart(5)}  ${mean(rows.map((l) => l.lost)).toFixed(2).padStart(6)}  ${pct(rows.filter((l) => l.died).length, rows.length).padStart(4)}  ${mean(rows.map((l) => l.world)).toFixed(0).padStart(5)}`);
    }
  }
  const line = (label: string, rows: RoomLog[]): void => {
    if (!rows.length) return;
    console.log(`${label.padEnd(16)} ${String(rows.length).padStart(5)}  lost ${mean(rows.map((l) => l.lost)).toFixed(2).padStart(5)}  died ${pct(rows.filter((l) => l.died).length, rows.length).padStart(4)}  ${mean(rows.map((l) => l.world)).toFixed(0).padStart(4)} world s`);
  };
  console.log(`reached act 2 ${share((r) => r.won || r.act > 1)} | reached act 3 ${share((r) => r.won || r.act > 2)}`);
  for (const row of [0, 1, 2, 3, 4, 5]) line(`a1 row ${row + 1}`, rooms.filter((l) => l.act === 1 && l.row === row && (l.kind === 'fight' || l.kind === 'elite')));
  for (const act of [1, 2, 3]) line(`a${act} marked door`, rooms.filter((l) => l.door && l.act === act));
  const climbed = results.filter((r) => r.top !== undefined);
  if (climbed.length) console.log(`upstairs: ${climbed.length} climbed, ${climbed.filter((r) => r.top).length} beat the Founder`);
  const stayed = results.filter((r) => r.floors !== undefined).map((r) => r.floors!).sort((a, b) => a - b);
  if (stayed.length) console.log(`endless: ${stayed.length} stayed, floors cleared ${stayed.join(' ')} (median ${stayed[stayed.length >> 1]})`);
  if (results.some((r) => r.aces)) console.log(`aces held at the end: ${[0, 1, 2, 3].map((n) => `${n}:${share((r) => r.aces === n)}`).join(' ')} | every door ${share((r) => r.aces === 3)}`);
  line('a1 rows 4-6', rooms.filter((l) => l.act === 1 && l.row >= 3 && l.row <= 5 && (l.kind === 'fight' || l.kind === 'elite')));
  for (const obj of ['hold', 'hunt', 'debt'] as const) for (const act of [1, 2, 3]) line(`a${act} ${obj}`, rooms.filter((l) => l.obj === obj && l.act === act));
  for (const boss of ['dealer', 'pilot', 'snakeEyes', 'bookmaker', 'house'] as const) line(boss, rooms.filter((l) => l.boss === boss));
  for (const obj of ['hold', 'hunt', 'debt'] as const) for (const act of [1, 2, 3]) line(`probe a${act} ${obj}`, parts.flatMap((p) => p.duels).filter((l) => l.obj === obj && l.act === act));
  for (const boss of ['dealer', 'pilot', 'snakeEyes', 'bookmaker']) line(`duel ${boss}`, parts.flatMap((p) => p.duels).filter((l) => l.boss === boss));
  const depths = [...new Set(rooms.filter((l) => l.kind === 'fight').map((l) => l.depth))].sort((a, b) => a - b);
  const bossTimes = rooms.filter((l) => l.kind === 'boss').map((l) => l.world).sort((a, b) => a - b);
  if (bossTimes.length) console.log(`boss fights world s: median ${bossTimes[Math.floor(bossTimes.length / 2)]!.toFixed(0)}, 95th ${bossTimes[Math.floor(bossTimes.length * 0.95)]!.toFixed(0)}, longest ${bossTimes.at(-1)!.toFixed(0)}, over 240s ${bossTimes.filter((t) => t > 240).length} of ${bossTimes.length}`);
  console.log(`fight hp lost by depth: ${depths.map((d) => `${d}:${mean(rooms.filter((l) => l.depth === d && l.kind === 'fight').map((l) => l.lost)).toFixed(1)}`).join(' ')}`);
  console.log(`fight world s by depth: ${depths.map((d) => `${d}:${mean(rooms.filter((l) => l.depth === d && l.kind === 'fight').map((l) => l.world)).toFixed(0)}`).join(' ')}`);
  const played = Object.values(hands).reduce((a, b) => a + b, 0);
  if (played) {
    const above = HAND_ORDER.slice(3).reduce((s, h) => s + (hands[h] ?? 0), 0);
    console.log(`hands (${pct(above, played)} above Two Pair): ${HAND_ORDER.filter((h) => hands[h]).map((h) => `${h} ${pct(hands[h]!, played)}`).join(', ')}`);
  }
  const total = Object.values(hits).reduce((a, b) => a + b, 0);
  const kinds: Record<string, number> = {};
  for (const [k, v] of Object.entries(hits)) bump(kinds, k.split(':')[0]!, v);
  const top = (o: Record<string, number>): [string, number][] => Object.entries(o).sort((a, b) => b[1] - a[1]);
  console.log(`hits by source: ${top(kinds).slice(0, detail ? 30 : 7).map(([k, v]) => `${k} ${pct(v, total)}`).join(', ')}`);
  console.log(`boss hits per cast: ${top(casts).map(([k, c]) => `${k.replace('snakeEyes', 'se')} ${((hits[k] ?? 0) / c).toFixed(2)}`).join(', ')}`);
  if (detail) {
    const vices: Record<string, { runs: number; wins: number }> = {};
    for (const p of parts) {
      for (const [id, v] of Object.entries(p.vices)) {
        const got = (vices[id] ??= { runs: 0, wins: 0 });
        got.runs += v.runs;
        got.wins += v.wins;
      }
    }
    console.log(`vices at run end (win rate): ${Object.entries(vices).sort((a, b) => b[1].runs - a[1].runs).map(([id, v]) => `${id} ${v.runs} ${pct(v.wins, v.runs)}`).join(', ')}`);
  }
}

async function main(): Promise<void> {
  const runs = Number(arg('runs', '60'));
  const jobs = Math.max(1, Number(arg('jobs', '4')));
  const prefix = arg('seed', 'bot');
  const character = arg('character', 'gunslinger') as CharacterId;
  const stake = Number(arg('stake', '0'));
  const detail = process.argv.includes('--detail');
  const merge = arg('merge', '');
  if (merge) {
    const loaded = merge.split(',').map((f) => JSON.parse(readFileSync(f, 'utf8')) as { job: Job; parts: Out[] });
    for (const policy of new Set(loaded.map((l) => l.job.policy))) {
      const same = loaded.filter((l) => l.job.policy === policy);
      report(same[0]!.job, same.flatMap((l) => l.parts), 0, detail);
    }
    return;
  }
  const alt = arg('alt', '') as Job['alt'] | '';
  const out = arg('out', '');
  const from = Number(arg('from', '0'));
  execFileSync('node_modules/.bin/rolldown', ['scripts/bot.ts', '--file', BUNDLE, '--platform', 'node', '--format', 'esm'], { stdio: 'ignore' });
  for (const policy of arg('policy', 'gun,novice,mash,smart,expert').split(',') as Policy[]) {
    const started = performance.now();
    const base: Job = { policy, character, stake, seeds: [], alt: alt || undefined, set: arg('set', '') || undefined, duel: process.argv.includes('--duel'), probe: (arg('probe', '') || undefined) as Objective | undefined, until: Number(arg('until', '3')), doors: arg('doors', 'auto') as Doors, climb: process.argv.includes('--climb'), endless: Number(arg('endless', '0')) || undefined, week: arg('week', '') || undefined, green: policy === 'novice' || process.argv.includes('--green') };
    // More slices than workers, so one long run does not leave the other cores idle.
    const slices = Math.min(runs, jobs * 3);
    const queue = Array.from({ length: slices }, (_, j) => Array.from({ length: runs }, (__, i) => `${prefix}-${from + i}`).filter((_s, i) => i % slices === j));
    const parts: Out[] = [];
    await Promise.all(Array.from({ length: jobs }, async () => {
      for (let seeds = queue.shift(); seeds; seeds = queue.shift()) parts.push(await inWorker({ ...base, seeds }));
    }));
    if (out) writeFileSync(out.replace('%', policy), JSON.stringify({ job: base, parts }));
    else report(base, parts, (performance.now() - started) / 1000, detail);
  }
}

const job = process.env.BOT_JOB;
if (job) process.stdout.write(JSON.stringify(runJob(JSON.parse(job) as Job)));
else void main();
