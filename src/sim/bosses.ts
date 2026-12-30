// Boss AI, plus the movement and bullet primitives that enemies.ts and director.ts share
// (they live here so the imports only ever point one way).
import type { BossKind, Bullet, Enemy, HandType, HouseRule, Source, Suit, Vec, World, Affix, EnemyKind } from '../shared/types';
import { chance, hashSeed, int, pick, range } from '../shared/rng';
import type { CombatApi } from './api';
import { AI, BEYOND, BOSS, BOSS_STATS, ENDLESS, SCALE, WAVES, bulletScale, tempo, type PressedKind } from './enemyConfig';
import { segmentDistSq } from './collide';

const TAU = Math.PI * 2;

// ---------- Primitives ----------

export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
export const dist = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);
export const angleTo = (a: Vec, b: Vec): number => Math.atan2(b.y - a.y, b.x - a.x);

/** What enemies go after: a decoy if one is standing, else the player. */
export const target = (w: World): Vec => w.effects.find((f) => f.kind === 'decoy' && !f.dead) ?? w.player;

/** Where the target will be when something moving at `speed` gets there; `k` scales the guess. */
export function lead(w: World, from: Vec, speed: number, k = 1): Vec {
  const goal = target(w);
  if (goal !== w.player) return goal;
  const t = Math.min(1.2, dist(from, goal) / speed) * k;
  return { x: clamp(goal.x + w.player.vx * t, 0, w.arena.w), y: clamp(goal.y + w.player.vy * t, 0, w.arena.h) };
}

export function enter(e: Enemy, state: string, len: number): void {
  e.state = state;
  e.stateT = len;
  e.stateLen = len;
}

export function telegraph(w: World, e: Enemy, kind: string): void {
  w.events.push({ t: 'telegraph', x: e.x, y: e.y, kind });
}

export const stop = (e: Enemy): void => {
  e.vx = 0;
  e.vy = 0;
};

const CELL = 32;
/** Scratch for the route search, reused to keep the step free of allocation. */
const from = new Int16Array(4096);
const queue = new Int16Array(4096);

/** The first chip stack a body of radius `r` would walk into on the straight line, if any. */
function inTheWay(w: World, a: Vec, b: Vec, r: number): boolean {
  return w.obstacles.some((o) => !o.dead && segmentDistSq(o.x, o.y, a.x, a.y, b.x, b.y) < (o.r + r * 0.8) ** 2);
}

/**
 * The next point on a way round the cover to `to`: a breadth-first search over a coarse grid from the goal back to the
 * walker, then the furthest step of it that can be walked straight. Null when there is no way.
 */
export function detour(w: World, at: Vec, to: Vec, r: number): Vec | null {
  const cols = Math.ceil(w.arena.w / CELL);
  const rows = Math.ceil(w.arena.h / CELL);
  const cell = (p: Vec): number => clamp(Math.floor(p.y / CELL), 0, rows - 1) * cols + clamp(Math.floor(p.x / CELL), 0, cols - 1);
  const centre = (i: number): Vec => ({ x: ((i % cols) + 0.5) * CELL, y: (Math.floor(i / cols) + 0.5) * CELL });
  const open = (i: number): boolean => {
    const x = ((i % cols) + 0.5) * CELL;
    const y = (Math.floor(i / cols) + 0.5) * CELL;
    return w.obstacles.every((o) => o.dead || (o.x - x) ** 2 + (o.y - y) ** 2 >= (o.r + r * 0.8) ** 2);
  };
  const start = cell(to);
  const goal = cell(at);
  from.fill(-1, 0, cols * rows);
  from[start] = start;
  queue[0] = start;
  for (let head = 0, tail = 1; head < tail; head++) {
    const i = queue[head]!;
    if (i === goal) {
      // Walk back towards the target for as long as the straight line stays clear.
      let step = from[i]!;
      let best = centre(step);
      for (let n = 0; n < 12 && !inTheWay(w, at, centre(step), r); n++) {
        best = centre(step);
        step = from[step]!;
      }
      return best;
    }
    const x = i % cols;
    for (const next of [x > 0 ? i - 1 : -1, x < cols - 1 ? i + 1 : -1, i - cols, i + cols]) {
      if (next < 0 || next >= cols * rows || from[next] !== -1 || (next !== goal && !open(next))) continue;
      from[next] = i;
      queue[tail++] = next;
    }
  }
  return null;
}

/** Heads for a point, going round walls of chip stacks and sliding past single ones. */
export function steer(w: World, e: Enemy, tx: number, ty: number, speed: number): void {
  if (inTheWay(w, e, { x: tx, y: ty }, e.r)) {
    // A route is worth keeping for a moment: searching every step for every walker is wasted work.
    if (!(w.time < e.data.routeT!) || Math.hypot(e.data.wx! - e.x, e.data.wy! - e.y) < CELL / 2) {
      const next = detour(w, e, { x: tx, y: ty }, e.r);
      e.data.wx = next?.x ?? tx;
      e.data.wy = next?.y ?? ty;
      e.data.routeT = w.time + 0.25;
    }
    tx = e.data.wx!;
    ty = e.data.wy!;
  }
  let dx = tx - e.x;
  let dy = ty - e.y;
  const d = Math.hypot(dx, dy);
  if (d < 2) return stop(e);
  dx /= d;
  dy /= d;
  for (const o of w.obstacles) {
    if (o.dead) continue;
    const od = Math.hypot(e.x - o.x, e.y - o.y) || 1;
    const gap = od - o.r - e.r;
    if (gap >= AI.avoidRange) continue;
    const nx = (e.x - o.x) / od;
    const ny = (e.y - o.y) / od;
    const into = -(dx * nx + dy * ny);
    if (into <= 0) continue;
    const k = clamp(1 - gap / AI.avoidRange, 0, 1);
    const cross = dy * nx - dx * ny;
    // Nearly head-on, pick a side by id so the choice cannot flicker.
    const side = Math.abs(cross) < 0.25 ? (e.id % 2 ? 1 : -1) : Math.sign(cross);
    dx += k * (nx * into - ny * side * 1.3);
    dy += k * (ny * into + nx * side * 1.3);
  }
  const n = Math.hypot(dx, dy) || 1;
  e.vx = (dx / n) * speed;
  e.vy = (dy / n) * speed;
}

/** Trims velocity so this step cannot leave the arena. True if a wall is in the way. */
export function keepInside(w: World, e: Enemy, dt: number): boolean {
  const m = e.r + AI.wallMargin;
  let hit = false;
  e.x = clamp(e.x, m, w.arena.w - m);
  e.y = clamp(e.y, m, w.arena.h - m);
  if (dt <= 0) return hit;
  const nx = e.x + e.vx * dt;
  const ny = e.y + e.vy * dt;
  if (nx < m || nx > w.arena.w - m) {
    e.vx = (clamp(nx, m, w.arena.w - m) - e.x) / dt;
    hit = true;
  }
  if (ny < m || ny > w.arena.h - m) {
    e.vy = (clamp(ny, m, w.arena.h - m) - e.y) / dt;
    hit = true;
  }
  return hit;
}

/** Bullet speed in this room; the first boss deals slower than the floor around it. */
const bulletPace = (w: World): number => heat * bulletScale(w.run.stake) * (w.kind === 'boss' && w.run.act === 1 ? BOSS.dealerTempo : tempo(w.depth));
/** A boss's own quickening, set only while it takes its turn (see updateBoss). */
let heat = 1;

export function shoot(w: World, api: CombatApi, x: number, y: number, angle: number, speed: number, kind: Bullet['kind'] = 'pellet', r = 7, life = 8): Bullet {
  return api.spawnBullet(w, { x, y, angle, speed: speed * bulletPace(w), kind, r, life, damage: 1 });
}

/** `n` bullets evenly round a circle; those within `gapWidth` of `gapAt` are left out. */
export function ring(w: World, api: CombatApi, from: Vec, n: number, speed: number, offset: number, kind: Bullet['kind'] = 'pellet', gaps: number[] = [], gapWidth = 0): void {
  for (let i = 0; i < n; i++) {
    const a = offset + (i / n) * TAU;
    if (gaps.some((g) => Math.abs(Math.atan2(Math.sin(a - g), Math.cos(a - g))) < gapWidth / 2)) continue;
    shoot(w, api, from.x, from.y, a, speed, kind);
  }
}

export function fan(w: World, api: CombatApi, from: Vec, angle: number, n: number, step: number, speed: number, kind: Bullet['kind'] = 'card', r = 8): void {
  for (let i = 0; i < n; i++) shoot(w, api, from.x, from.y, angle + (i - (n - 1) / 2) * step, speed, kind, r);
}

export const living = (w: World): number => w.enemies.reduce((n, e) => n + (e.dead ? 0 : 1), 0);

/** A free point at least AI.spawnClear from the player, near `near` if one can be found there. */
export function spawnPoint(w: World, r: number, near?: Vec, spread = 90): Vec {
  const m = r + 12;
  for (let i = 0; i < 60; i++) {
    const local = near && i < 20;
    const p = {
      x: clamp(local ? near.x + range(w, -spread, spread) : range(w, m, w.arena.w - m), m, w.arena.w - m),
      y: clamp(local ? near.y + range(w, -spread, spread) : range(w, m, w.arena.h - m), m, w.arena.h - m),
    };
    if (dist(p, w.player) < AI.spawnClear) continue;
    if (w.obstacles.some((o) => !o.dead && dist(p, o) < o.r + r + 4)) continue;
    return p;
  }
  return { x: w.player.x < w.arena.w / 2 ? w.arena.w - m : m, y: w.player.y < w.arena.h / 2 ? w.arena.h - m : m };
}

export function spawnAdd(w: World, api: CombatApi, kind: EnemyKind, r: number, near?: Vec, affixes: Affix[] = []): Enemy | null {
  if (living(w) >= WAVES.maxAlive) return null;
  const p = spawnPoint(w, r, near);
  return api.spawnEnemy(w, kind, p.x, p.y, { elite: affixes.length > 0, affixes, spawnT: AI.spawnT });
}

/** An enemy as the cause of something: a copy, since the enemy itself may die or walk on. */
export const sourceOf = (e: Enemy): Source => ({ id: e.id, kind: e.kind, x: e.x, y: e.y, elite: e.elite });

/** Volatile corpses: the blast outlives its enemy, so it is kept in the director's scratch space. */
export function queueBlast(w: World, e: Enemy): void {
  const { id, x, y } = e;
  w.fuses = { ...w.fuses, [id]: sourceOf(e) };
  w.director[`vt${id}`] = AI.volatile.delay;
  w.director[`vx${id}`] = x;
  w.director[`vy${id}`] = y;
  w.events.push({ t: 'telegraph', x, y, kind: 'volatile' });
}

/** Returns true while any blast is still pending. */
export function stepBlasts(w: World, api: CombatApi, dt: number): boolean {
  let pending = false;
  for (const key of Object.keys(w.director)) {
    if (!key.startsWith('vt')) continue;
    const id = key.slice(2);
    const left = w.director[key]! - dt;
    if (left > 0) {
      w.director[key] = left;
      pending = true;
      continue;
    }
    const x = w.director[`vx${id}`]!;
    const y = w.director[`vy${id}`]!;
    api.hostileBlast(w, x, y, AI.volatile.radius, 1, w.fuses?.[Number(id)] ?? null);
    delete w.fuses?.[Number(id)];
    delete w.director[key];
    delete w.director[`vx${id}`];
    delete w.director[`vy${id}`];
  }
  return pending;
}

// ---------- Hanging bullets ----------

/** `tag` keeps one batch of hanging shot apart from another, for a boss with two patterns in the air. */
function hang(e: Enemy, b: Bullet, tag = ''): void {
  const n = e.data[`hung${tag}`] ?? 0;
  e.data[`h${tag}${n}`] = b.id;
  e.data[`hung${tag}`] = n + 1;
}

function launch(w: World, e: Enemy, aim: (b: Bullet) => number, speed: number, tag = ''): void {
  const ids = new Set<number>();
  for (let i = 0; i < (e.data[`hung${tag}`] ?? 0); i++) ids.add(e.data[`h${tag}${i}`]!);
  e.data[`hung${tag}`] = 0;
  const v = speed * bulletPace(w);
  for (const b of w.bullets) {
    if (!ids.has(b.id)) continue;
    b.angle = aim(b);
    b.vx = Math.cos(b.angle) * v;
    b.vy = Math.sin(b.angle) * v;
  }
}

// ---------- Patterns ----------

/** Where each pattern's shots go, read by the attack and by the renderer's warning alike. */
export const SHOTS = {
  fan: { cards: 5, step: 0.25, offset: 0.1 },
  rings: { cards: 13, perPhase: 3 },
  dealt: { rows: 2, extra: 1, near: 90, apart: 70, cards: 11, spacing: 60, clear: 70, margin: 10 },
  riffle: { wide: 1.5, close: 1.15, volleys: 19, stray: 7 },
  bite: { wobble: 0.18 },
  trips: { sides: [-0.55, 0, 0.55], cards: 4, step: 0.1 },
  cross: { arms: 6, turn: 0.12 },
  five: { cards: 30, width: 0.8 },
  boxcars: { arms: 7, turn: 0.19 },
  snake: { cards: 34, width: 1, drift: 0.35 },
  roulette: { arms: 6, turn: 0.14 },
  shuffle: { cards: 17, step: 0.16, offset: 0.08 },
  volley: { cards: 5, step: 0.14, speed: 230 },
  jackpot: { cards: 34, doors: 0.5, width: 0.8, arms: 3, turn: 0.27 },
  wheel: { arms: 3, turn: 0.11 },
  horn: { cards: 3, step: 0.14 },
  odds: { cards: 3, extra: 2, step: 0.12 },
  hands: { volleys: 28, sweep: 0.085, back: 0.06 },
  interest: { cards: 24, radius: 240, door: 0.6 },
  collect: { cards: 5, extra: 2, step: 0.13 },
  watch: { step: 0.7 },
  dash: { speed: 520, time: 0.45, ring: 10, perPhase: 2 },
} as const;

/** The edge a wall comes from: the one farthest from the player, so it is seen coming. */
export function wallSide(w: World): Side {
  const far: [Side, number][] = [[0, w.player.x], [1, w.arena.w - w.player.x], [2, w.player.y * 1.6], [3, (w.arena.h - w.player.y) * 1.6]];
  return far.sort((a, b) => b[1] - a[1])[0]![0];
}

interface Ctx { w: World; api: CombatApi; e: Enemy; dt: number }
interface Pattern {
  name: string;
  windup: number;
  /** Seconds in the fire state. Dash patterns use it as the length of one dash. */
  fire: number;
  dashes?: number;
  /** Run as the windup begins, for choices the warning has to show. */
  prepare?(c: Ctx): void;
  start?(c: Ctx): void;
  tick?(c: Ctx): void;
}

/** Calls fn once per volley, `count` times, `interval` apart from `from` seconds into the state. */
function volleys(e: Enemy, interval: number, count: number, fn: (k: number) => void, from = 0): void {
  while (e.data.step! < count && e.data.clock! >= from + e.data.step! * interval) {
    fn(e.data.step!);
    e.data.step!++;
  }
}

const aimed = (w: World, e: Enemy): number => (e.angle = angleTo(e, target(w)));
const led = (w: World, e: Enemy, speed: number, k = 1): number => (e.angle = angleTo(e, lead(w, e, speed, k)));
const phase = (e: Enemy): number => e.data.phase ?? 0;

function dealLine(c: Ctx, dir: number, distance: number, count: number, spacing: number): void {
  const { w, api, e } = c;
  const cx = e.x + Math.cos(dir) * distance;
  const cy = e.y + Math.sin(dir) * distance;
  for (let i = 0; i < count; i++) {
    const off = (i - (count - 1) / 2) * spacing;
    const x = cx - Math.sin(dir) * off;
    const y = cy + Math.cos(dir) * off;
    const { margin: m, clear } = SHOTS.dealt;
    if (x < m || y < m || x > w.arena.w - m || y > w.arena.h - m || dist({ x, y }, w.player) < clear) continue;
    const b = shoot(w, api, x, y, dir, 0, 'card', 8, 7);
    hang(e, b);
  }
}

const DEALER: Record<string, Pattern> = {
  fan: {
    name: 'dealer:fan', windup: 0.7, fire: 2.2,
    tick: ({ w, api, e }) => volleys(e, 0.5, 3 + phase(e), (k) =>
      fan(w, api, e, k % 2 ? led(w, e, 200) : aimed(w, e) + SHOTS.fan.offset, SHOTS.fan.cards, SHOTS.fan.step, 200)),
  },
  rings: {
    name: 'dealer:rings', windup: 0.8, fire: 2.6,
    tick: ({ w, api, e }) => volleys(e, 0.6, 3 + phase(e), (k) => {
      const n = SHOTS.rings.cards + phase(e) * SHOTS.rings.perPhase;
      ring(w, api, e, n, 165, e.angle + (k % 2) * (Math.PI / n), 'card');
      if (k % 2 && phase(e) > 0) fan(w, api, e, angleTo(e, lead(w, e, 250)), 3, 0.09, 250);
    }),
  },
  dealt: {
    name: 'dealer:dealt', windup: 0.8, fire: 2.4,
    start: ({ w, e }) => {
      e.data.tx = w.player.x;
      e.data.ty = w.player.y;
    },
    tick: (c) => {
      const { w, e } = c;
      const dir = Math.atan2(e.data.ty! - e.y, e.data.tx! - e.x);
      const t = SHOTS.dealt;
      volleys(e, 0.3, t.rows + Math.min(phase(e), t.extra), (k) => dealLine(c, dir, t.near + k * t.apart, t.cards, t.spacing));
      if (e.data.clock! >= 1.3 && e.data.hung! > 0) {
        const at = lead(w, e, 270, 0.8);
        e.data.tx = at.x;
        e.data.ty = at.y;
        w.events.push({ t: 'telegraph', x: e.data.tx!, y: e.data.ty!, kind: 'collect' });
        launch(w, e, (b) => Math.atan2(e.data.ty! - b.y, e.data.tx! - b.x), 260);
      }
    },
  },
  summon: {
    name: 'dealer:summon', windup: 0.9, fire: 0.4,
    start: ({ w, api, e }) => {
      for (let i = 0; i < 3 + phase(e) && living(w) <= BOSS.maxAdds; i++) spawnAdd(w, api, 'chip', 13, e);
    },
  },
  riffle: {
    name: 'dealer:riffle', windup: 0.8, fire: 2.4,
    start: ({ w, e }) => void aimed(w, e),
    // Two streams close in from both flanks; the wedge between them is the safe place.
    tick: ({ w, api, e }) => volleys(e, 0.12, SHOTS.riffle.volleys, (k) => {
      const spread = SHOTS.riffle.wide - (k / SHOTS.riffle.volleys) * SHOTS.riffle.close;
      shoot(w, api, e.x, e.y, e.angle - spread, 210, 'card', 8);
      shoot(w, api, e.x, e.y, e.angle + spread, 210, 'card', 8);
      if (k % SHOTS.riffle.stray === SHOTS.riffle.stray - 1) shoot(w, api, e.x, e.y, e.angle, 190, 'card', 8);
    }),
  },
};

function spiral(c: Ctx, arms: number, interval: number, count: number, turn: number, speed: number, kind: Bullet['kind']): void {
  const { w, api, e } = c;
  volleys(e, interval, count, (k) => {
    for (let i = 0; i < arms; i++) shoot(w, api, e.x, e.y, e.angle + (i / arms) * TAU + k * turn, speed, kind);
  });
}

const DIE: Record<string, Pattern> = {
  f1: {
    name: 'snakeEyes:bite', windup: 0.7, fire: 1.6,
    tick: ({ w, api, e }) => volleys(e, 0.07, 22, (k) => void shoot(w, api, e.x, e.y, (k % 2 ? led(w, e, 240) : aimed(w, e)) + Math.sin(k * 1.1) * SHOTS.bite.wobble, 240, 'shard')),
  },
  f2: { name: 'snakeEyes:dash', windup: 0.7, fire: SHOTS.dash.time, dashes: 2 },
  f3: {
    name: 'snakeEyes:trips', windup: 0.75, fire: 1.7,
    tick: ({ w, api, e }) => volleys(e, 0.34, 5, (k) => {
      const a = k % 2 ? led(w, e, 200) : aimed(w, e);
      for (const side of SHOTS.trips.sides) fan(w, api, e, a + side, SHOTS.trips.cards, SHOTS.trips.step, 200, 'shard', 7);
    }),
  },
  f4: {
    name: 'snakeEyes:cross', windup: 0.8, fire: 2.2,
    tick: (c) => spiral(c, SHOTS.cross.arms, 0.13, 16 + phase(c.e), c.e.id % 2 ? SHOTS.cross.turn : -SHOTS.cross.turn, 175, 'pellet'),
  },
  f5: {
    name: 'snakeEyes:five', windup: 0.8, fire: 1.8,
    tick: ({ w, api, e }) => volleys(e, 0.5, 3 + (phase(e) > 0 ? 1 : 0), (k) => {
      const g = e.angle + k * 0.5;
      ring(w, api, e, SHOTS.five.cards, 170, k * 0.12, 'pellet', [g, g + Math.PI], SHOTS.five.width);
    }),
  },
  f6: {
    name: 'snakeEyes:boxcars', windup: 0.9, fire: 2.2,
    tick: (c) => spiral(c, SHOTS.boxcars.arms, 0.22, 10, c.e.id % 2 ? SHOTS.boxcars.turn : -SHOTS.boxcars.turn, 160, 'shard'),
  },
  snake: {
    name: 'snakeEyes:snake', windup: 1.1, fire: 3,
    start: ({ w, e }) => void aimed(w, e),
    // Rings with one slowly turning doorway, which begins on the player's side.
    tick: ({ w, api, e }) => volleys(e, 0.55, 5, (k) => ring(w, api, e, SHOTS.snake.cards, 155, 0, 'shard', [e.angle + k * (e.id % 2 ? SHOTS.snake.drift : -SHOTS.snake.drift)], SHOTS.snake.width)),
  },
};

export type Side = 0 | 1 | 2 | 3;
/** A line of bullets along one edge, moving inwards, with a single doorway at `gap` along the edge. */
function wall(c: Ctx, side: Side, gap: number): void {
  const { w, api } = c;
  const vertical = side < 2;
  const len = vertical ? w.arena.h : w.arena.w;
  for (let s = 10; s < len; s += 34) {
    if (Math.abs(s - gap) < 85) continue;
    const x = vertical ? (side === 0 ? 8 : w.arena.w - 8) : s;
    const y = vertical ? s : side === 2 ? 8 : w.arena.h - 8;
    shoot(w, api, x, y, [0, Math.PI, Math.PI / 2, -Math.PI / 2][side]!, 160, 'shard', 7, 11);
  }
}

function gridLines(c: Ctx, vertical: boolean): void {
  const { w, api, e } = c;
  const across = vertical ? w.arena.w : w.arena.h;
  const along = vertical ? w.arena.h : w.arena.w;
  for (let p = range(w, 60, 200); p < across - 40; p += 340) {
    const gap = range(w, 90, along - 90);
    for (let s = 14; s < along; s += 36) {
      if (Math.abs(s - gap) < 80) continue;
      const at = vertical ? { x: p, y: s } : { x: s, y: p };
      if (dist(at, w.player) < 75) continue;
      // Life covers the hang plus roughly one line spacing of drift.
      hang(e, shoot(w, api, at.x, at.y, 0, 0, 'slug', 7, 3.6));
    }
  }
}

const SUITS: readonly { s: Suit; name: string }[] = [
  { s: 'S', name: 'Spades' }, { s: 'H', name: 'Hearts' }, { s: 'D', name: 'Diamonds' }, { s: 'C', name: 'Clubs' },
];
const BANNABLE: readonly { h: HandType; name: string }[] = [
  { h: 'high', name: 'High Card' }, { h: 'pair', name: 'Pair' }, { h: 'twoPair', name: 'Two Pair' },
  { h: 'three', name: 'Three of a Kind' }, { h: 'straight', name: 'Straight' }, { h: 'flush', name: 'Flush' },
];

export function setRule(w: World, rule: HouseRule | null): void {
  if (!rule && !w.rule) return;
  w.rule = rule;
  w.events.push({ t: 'rule', rule });
}
/** The suit that House colours takes out of this room, if that law is in force. */
export function lawRule(run: World['run']): HouseRule | null {
  if (!run.laws.includes('colours')) return null;
  const { s, name } = pick({ rng: hashSeed(`${run.seed}:${run.act}:${run.beyond?.floor ?? 0}:${run.nodeId}:colours`) }, SUITS);
  // Never runs out: it is the room's rule, not one of the boss's.
  return { id: `law-${s}`, name: `${name} are banned`, text: `House colours: ${name} do not score here.`, t: Number.MAX_SAFE_INTEGER, bannedSuit: s };
}
export const clearRule = (w: World): void => setRule(w, lawRule(w.run));
/** A House Rule is up (the table may be showing something else). */
const banning = (w: World): boolean => !!(w.rule?.bannedSuit || w.rule?.bannedHand);
/** A boss's own House Rule is up, the kind that runs out: a law's standing ban is not one. */
const ruling = (w: World): boolean => !!w.rule?.id.startsWith('ban-');

function imposeRule(w: World, e: Enemy): void {
  const t = BOSS.rule.duration;
  if (chance(w, 0.5)) {
    const { s, name } = pick(w, SUITS);
    setRule(w, { id: `ban-${s}`, name: `${name} are banned`, text: `${name} do not score.`, t, bannedSuit: s });
  } else {
    const { h, name } = pick(w, BANNABLE);
    setRule(w, { id: `ban-${h}`, name: `No ${name}`, text: `${name} is banned at this table.`, t, bannedHand: h });
  }
  e.data.ruleT = t;
}

const HOUSE: Record<string, Pattern> = {
  edict: { name: 'house:edict', windup: 1.2, fire: 0.4, start: ({ w, e }) => imposeRule(w, e) },
  roulette: {
    name: 'house:roulette', windup: 0.9, fire: 3,
    start: ({ w, e }) => {
      e.data.turn = chance(w, 0.5) ? 1 : -1;
    },
    tick: (c) => {
      const { w, api, e } = c;
      spiral(c, SHOTS.roulette.arms + phase(e), 0.14, 21, e.data.turn! * SHOTS.roulette.turn, 175, 'pellet');
      if (e.data.step! % 6 === 3 && e.data.shot !== e.data.step) {
        e.data.shot = e.data.step!;
        fan(w, api, e, angleTo(e, lead(w, e, 250)), 3, 0.1, 250);
      }
    },
  },
  shuffle: {
    name: 'house:shuffle', windup: 0.8, fire: 2,
    tick: ({ w, api, e }) => volleys(e, 0.4, 5, (k) => fan(w, api, e, k % 2 ? led(w, e, 210) : aimed(w, e) + SHOTS.shuffle.offset, SHOTS.shuffle.cards, SHOTS.shuffle.step, 210)),
  },
  wall: {
    name: 'house:wall', windup: 1, fire: 3.8,
    start: ({ w, e }) => {
      e.data.side = wallSide(w);
      e.data.gap = e.data.side < 2 ? w.player.y : w.player.x;
    },
    tick: (c) => {
      const { w, e } = c;
      volleys(e, 1.1, 3, () => {
        const len = e.data.side! < 2 ? w.arena.h : w.arena.w;
        // The doorway only shifts as far as the player can run between walls.
        e.data.gap = clamp(e.data.gap! + range(w, -210, 210), 100, len - 100);
        wall(c, e.data.side as Side, e.data.gap);
        if (phase(e) > 0) fan(w, c.api, e, angleTo(e, lead(w, e, SHOTS.volley.speed)), SHOTS.volley.cards, SHOTS.volley.step, SHOTS.volley.speed);
      });
    },
  },
  grid: {
    name: 'house:grid', windup: 0.9, fire: 4.6,
    start: ({ w, e }) => {
      e.data.turn = chance(w, 0.5) ? 1 : -1;
      e.data.launched = 0;
    },
    tick: (c) => {
      const { w, e } = c;
      volleys(e, 2.2, 2, (k) => gridLines(c, k === 0));
      const due = e.data.launched! * 2.2 + 1.1;
      if (e.data.launched! < 2 && e.data.clock! >= due) {
        const dir = (e.data.launched === 0 ? 0 : Math.PI / 2) + (e.data.turn! > 0 ? 0 : Math.PI);
        launch(w, e, () => dir, 130);
        e.data.launched!++;
      }
    },
  },
  summon: {
    name: 'house:summon', windup: 1, fire: 0.4,
    start: ({ w, api, e }) => {
      const elites = w.enemies.filter((o) => !o.dead && !o.boss && o.elite).length;
      for (let i = elites; i < Math.min(2, phase(e)); i++) {
        const kind = pick(w, ['bouncer', 'shark', 'collector', 'croupier'] as const);
        spawnAdd(w, api, kind, 30, e, [pick(w, ['swift', 'armoured', 'splitting', 'volatile'] as const)]);
      }
    },
  },
  jackpot: {
    name: 'house:jackpot', windup: 1.1, fire: 3.4,
    tick: (c) => {
      const { w, api, e } = c;
      if (e.data.clock! >= (e.data.rings ?? 0) * 1.1 && (e.data.rings ?? 0) < 3) {
        const k = e.data.rings ?? 0;
        const g = angleTo(e, w.player) + (k % 2 ? SHOTS.jackpot.doors : -SHOTS.jackpot.doors);
        ring(w, api, e, SHOTS.jackpot.cards, 130, 0, 'card', [g, g + Math.PI], SHOTS.jackpot.width);
        e.data.rings = k + 1;
      }
      spiral(c, SHOTS.jackpot.arms, 0.12, 27, SHOTS.jackpot.turn, 200, 'pellet');
    },
    start: ({ e }) => {
      e.data.rings = 0;
    },
  },
};

/** The Pilot works his river: currents cross the deck, and you ride the gaps. */
const PILOT: Record<string, Pattern> = {
  current: {
    name: 'pilot:current', windup: 1, fire: 3.4,
    // The doorway of the next wall is always settled a wall ahead, so it can be marked.
    prepare: ({ w, e }) => {
      e.data.side = w.player.x < w.arena.w / 2 ? 1 : 0;
      e.data.gap = clamp(w.player.y + range(w, -190, 190), 100, w.arena.h - 100);
    },
    tick: (c) => {
      const { w, e } = c;
      volleys(e, 1.3, 2 + Math.min(phase(e), 1), () => {
        wall(c, e.data.side as Side, e.data.gap!);
        e.data.gap = clamp(e.data.gap! + range(w, -190, 190), 100, w.arena.h - 100);
      });
    },
  },
  wheel: {
    name: 'pilot:wheel', windup: 0.8, fire: 2.6,
    tick: (c) => spiral(c, SHOTS.wheel.arms + phase(c.e), 0.16, 16, SHOTS.wheel.turn, 155, 'pellet'),
  },
  horn: {
    name: 'pilot:horn', windup: 0.8, fire: 2,
    tick: ({ w, api, e }) => volleys(e, 0.65, 3 + phase(e), (k) => fan(w, api, e, k % 2 ? led(w, e, 200) : aimed(w, e), SHOTS.horn.cards, SHOTS.horn.step, 205)),
  },
};

/** The Bookmaker runs a race: lanes fill, one stays open, and he rides you down between heats. */
const BOOKMAKER: Record<string, Pattern> = {
  heats: {
    name: 'bookmaker:heats', windup: 1.1, fire: 3.6,
    prepare: ({ w, e }) => {
      e.data.side = w.player.x < w.arena.w / 2 ? 1 : 0;
      e.data.lane = clamp(Math.floor((w.player.y / w.arena.h) * 5) + int(w, -1, 1), 0, 4);
    },
    tick: (c) => {
      const { w, api, e } = c;
      const tall = w.arena.h / 5;
      volleys(e, 1.2, 3, () => {
        for (let lane = 0; lane < 5; lane++) {
          if (lane === e.data.lane) continue;
          for (let n = 0; n < 3; n++) {
            shoot(w, api, e.data.side ? w.arena.w - 8 : 8, (lane + 0.25 + n * 0.25) * tall, e.data.side ? Math.PI : 0, 240, 'slug', 7, 8);
          }
        }
        // The open lane moves one over at most, so it can always be reached.
        e.data.lane = clamp(e.data.lane! + int(w, -1, 1), 0, 4);
      });
    },
  },
  odds: {
    name: 'bookmaker:odds', windup: 0.8, fire: 2.2,
    tick: ({ w, api, e }) => volleys(e, 0.4, 5 + phase(e), (k) => fan(w, api, e, k % 2 ? led(w, e, 240) : aimed(w, e), SHOTS.odds.cards + (k % 2) * SHOTS.odds.extra, SHOTS.odds.step, 240)),
  },
  finish: { name: 'bookmaker:finish', windup: 0.8, fire: SHOTS.dash.time, dashes: 3 },
  runners: {
    name: 'bookmaker:runners', windup: 0.9, fire: 0.4,
    start: ({ w, api, e }) => {
      for (let i = 0; i < 3 + phase(e) && living(w) <= BOSS.maxAdds; i++) spawnAdd(w, api, i ? 'chip' : 'die', 16, e);
    },
  },
};

/** A ring of cards hung round wherever the player is standing, open at `gap`, waiting to be sent in. */
function closingRing(w: World, api: CombatApi, e: Enemy, gap: number, tag = ''): void {
  const at = { x: w.player.x, y: w.player.y };
  for (let i = 0; i < SHOTS.interest.cards; i++) {
    const a = (i / SHOTS.interest.cards) * TAU;
    if (Math.abs(Math.atan2(Math.sin(a - gap), Math.cos(a - gap))) < SHOTS.interest.door) continue;
    const x = at.x + Math.cos(a) * SHOTS.interest.radius;
    const y = at.y + Math.sin(a) * SHOTS.interest.radius;
    if (x < 8 || y < 8 || x > w.arena.w - 8 || y > w.arena.h - 8) continue;
    hang(e, shoot(w, api, x, y, a + Math.PI, 0, 'card', 8, 5), tag);
  }
  w.events.push({ t: 'telegraph', x: at.x, y: at.y, kind: 'collect' });
}

/**
 * The Founder's patterns overlap, more as he weakens: a ring closes round the player on a clock of its own, over
 * whatever else he is doing. The cards hang long enough to find the gap before they move.
 */
function overlap(c: Ctx): void {
  const { w, api, e } = c;
  const t = BOSS.overlap;
  if (e.data.shut! > 0 && (e.data.shut = e.data.shut! - c.dt) <= 0) {
    launch(w, e, (b) => Math.atan2(e.data.oy! - b.y, e.data.ox! - b.x), t.speed, 'o');
  }
  const every = t.every[phase(e)]!;
  if ((e.data.lap = (e.data.lap ?? every) - c.dt) > 0) return;
  e.data.lap = every;
  e.data.shut = t.hang;
  e.data.ox = w.player.x;
  e.data.oy = w.player.y;
  closingRing(w, api, e, range(w, 0, TAU), 'o');
}

/** Which boss's own numbers these are; the Founder has none, nor has the first boss for someone yet to beat it. */
const pressed = (e: Enemy): PressedKind | null => (e.kind in BOSS.press && !e.data.gentle ? (e.kind as PressedKind) : null);
const press = (e: Enemy): (typeof BOSS.press)[PressedKind] | undefined => BOSS.press[pressed(e)!];

/**
 * The second hand: a small fan at where the player is heading, on a clock of its own, over whatever else the boss is
 * doing. Its bearing is drawn first and holds still at the end, so it is stepped out of like any other aimed shot.
 */
function second(c: Ctx): void {
  const { w, api, e } = c;
  const clock = BOSS.flick[pressed(e)!];
  if (!clock) return;
  const t = BOSS.second;
  // Never thrown from on top of the player: walking up to the boss calls it off, lines and all.
  const close = dist(e, w.player) < t.clear;
  if (e.data.flick! > 0) {
    if (close) e.data.flick = 0;
    else {
      if (e.data.flick! > t.lock) e.data.aim = angleTo(e, lead(w, e, t.speed, 0.6));
      if ((e.data.flick = e.data.flick! - c.dt) <= 0) fan(w, api, e, e.data.aim!, t.cards, t.step, t.speed);
    }
    return;
  }
  const every = clock[phase(e)]!;
  if (!every || (e.data.flickT = (e.data.flickT ?? every / 2) - c.dt) > 0 || close) return;
  e.data.flickT = every;
  e.data.flick = t.warn;
  e.data.aim = angleTo(e, lead(w, e, t.speed, 0.6));
  telegraph(w, e, 'flick');
}

/**
 * The man who built the place. Two hands sweep opposite ways, his interest closes round wherever you are, and his
 * gold shot keeps its own time: it is the one thing in the House that does not wait for you.
 */
const FOUNDER: Record<string, Pattern> = {
  hands: {
    name: 'founder:hands', windup: 1, fire: 3.2,
    // Both hands start well to one side of the player.
    prepare: ({ w, e }) => {
      e.data.turn = chance(w, 0.5) ? 1 : -1;
      e.angle = angleTo(e, target(w)) + e.data.turn * 1.2;
    },
    tick: ({ w, api, e }) => volleys(e, 0.11, SHOTS.hands.volleys, (k) => {
      shoot(w, api, e.x, e.y, e.angle + k * SHOTS.hands.sweep * e.data.turn!, 230 * BOSS.founderPace, 'shard');
      shoot(w, api, e.x, e.y, e.angle + Math.PI - k * SHOTS.hands.back * e.data.turn!, 165 * BOSS.founderPace, 'card', 8);
      if (phase(e) > 1 && k % 2) shoot(w, api, e.x, e.y, e.angle + Math.PI / 2 + k * SHOTS.hands.sweep * e.data.turn!, 195 * BOSS.founderPace, 'pellet');
    }),
  },
  interest: {
    name: 'founder:interest', windup: 1.1, fire: 3.2,
    start: ({ w, e }) => {
      e.data.gapAt = range(w, 0, TAU);
      e.data.launched = 0;
    },
    tick: (c) => {
      const { w, api, e } = c;
      const count = 2 + Math.min(phase(e), 1);
      const every = 1.1;
      volleys(e, every, count, (k) => {
        e.data.tx = w.player.x;
        e.data.ty = w.player.y;
        closingRing(w, api, e, e.data.gapAt! + k * 2.2);
      });
      if (e.data.launched! < count && e.data.clock! >= e.data.launched! * every + 0.65) {
        launch(w, e, (b) => Math.atan2(e.data.ty! - b.y, e.data.tx! - b.x), 130 * BOSS.founderPace);
        e.data.launched!++;
      }
    },
  },
  collect: {
    name: 'founder:collect', windup: 0.8, fire: 2.2,
    tick: ({ w, api, e }) => volleys(e, BOSS.collectEvery, 5 + phase(e), (k) => fan(w, api, e, k % 2 ? led(w, e, 235 * BOSS.founderPace) : aimed(w, e), SHOTS.collect.cards + (k % 2) * SHOTS.collect.extra, SHOTS.collect.step, 235 * BOSS.founderPace)),
  },
  watch: {
    name: 'founder:watch', windup: 1.2, fire: 0.4,
    start: ({ w, api, e }) => {
      const t = BEYOND.watch;
      for (let i = 0; i < t.count + phase(e) - 1; i++) {
        const b = shoot(w, api, e.x, e.y, angleTo(e, w.player) + (i - (t.count + phase(e) - 2) / 2) * SHOTS.watch.step, t.speed, 'slug', t.r, t.life);
        b.own = true;
      }
      if (!banning(w)) setRule(w, { id: 'obj:watch', name: 'His own time', text: 'The gold shot moves whether you do or not.', t: 0 });
    },
  },
  edict: { name: 'founder:edict', windup: 1.2, fire: 0.4, start: ({ w, e }) => imposeRule(w, e) },
  summon: {
    name: 'founder:summon', windup: 1, fire: 0.4,
    start: ({ w, api, e }) => {
      for (let i = 0; i < 2 + phase(e) && living(w) <= BOSS.maxAdds; i++) spawnAdd(w, api, i ? 'chip' : 'collector', 16, e, i ? [] : ['swift']);
    },
  },
};

const DEALER_DECK = [['fan', 'rings', 'dealt'], ['fan', 'rings', 'dealt', 'riffle', 'summon'], ['fan', 'rings', 'dealt', 'riffle', 'summon']];
const HOUSE_DECK = [['roulette', 'shuffle', 'wall'], ['roulette', 'shuffle', 'wall', 'grid', 'summon'], ['roulette', 'wall', 'grid', 'jackpot', 'summon']];
const FOUNDER_DECK = [['hands', 'interest', 'collect'], ['hands', 'interest', 'collect', 'watch', 'summon'], ['hands', 'interest', 'watch', 'edict', 'summon', 'collect']];
const DECKS: Record<BossKind, Record<string, Pattern>> = { dealer: DEALER, pilot: PILOT, snakeEyes: DIE, bookmaker: BOOKMAKER, house: HOUSE, founder: FOUNDER };
const patterns = (e: Enemy): Record<string, Pattern> => DECKS[e.kind as BossKind];
/** Every pattern is in play from the first phase for a boss without its own running order. */
const ORDERS: Partial<Record<BossKind, readonly (readonly string[])[]>> = { dealer: DEALER_DECK, house: HOUSE_DECK, founder: FOUNDER_DECK };

// ---------- Behaviour ----------

const BOSSES: readonly (readonly [BossKind, BossKind])[] = [['dealer', 'pilot'], ['snakeEyes', 'bookmaker'], ['house', 'house']];

/** Whether this act is run by its second boss. Fixed by the seed, so a map may say so beforehand. */
export function hasSecondBoss(run: Pick<World['run'], 'seed' | 'act'>): boolean {
  return BOSS.alternates && run.act < 3 && chance({ rng: hashSeed(`${run.seed}:${run.act}:boss`) }, BOSS.alternate.chance);
}

export function bossFor(run: Pick<World['run'], 'seed' | 'act' | 'beyond'>): BossKind {
  if (run.beyond?.mode === 'upstairs') return 'founder';
  // A fixed round, begun wherever the seed says.
  if (run.beyond?.mode === 'endless') return ENDLESS.bosses[((hashSeed(run.seed) >>> 0) + run.beyond.floor) % ENDLESS.bosses.length]!;
  return BOSSES[run.act - 1]![hasSecondBoss(run) ? 1 : 0];
}

export const isBoss = (kind: Enemy['kind']): kind is BossKind => kind in DECKS;

export function initBoss(w: World, e: Enemy): void {
  const s = BOSS_STATS[e.kind as BossKind];
  e.boss = true;
  e.r = s.r;
  const endless = w.run.beyond?.mode === 'endless' ? w.run.beyond.floor : null;
  // Split between the two dice where there are two.
  const gentle = w.run.green && w.run.act === 1;
  if (gentle) e.data.gentle = 1;
  const hp = endless === null ? (gentle ? BOSS.first.hp : s.hp) : ENDLESS.bossHp * ENDLESS.bossGrowth ** endless / (e.kind === 'snakeEyes' ? 2 : 1);
  e.maxHp = e.hp = Math.round(hp * (1 + SCALE.hpPerStake * w.run.stake));
  e.data.phase = 0;
  e.data.ruleCd = 7;
  // Split between the two dice.
  e.gold = Math.round((AI.gold.boss + AI.gold.bossPerAct * w.run.act) / (e.kind === 'snakeEyes' ? 2 : 1));
  enter(e, 'spawn', AI.spawnT);
}

export function bossDeath(w: World, api: CombatApi, e: Enemy): void {
  const other = w.enemies.some((o) => o !== e && o.boss && !o.dead);
  if (other) return;
  api.clearBullets(w, e.x, e.y, w.arena.w + w.arena.h);
  if (e.kind === 'house' || e.kind === 'founder') clearRule(w);
}

const partnerOf = (w: World, e: Enemy): Enemy | undefined => w.enemies.find((o) => o.id === e.data.partner && !o.dead);

function phaseFor(w: World, e: Enemy): number {
  const f = e.hp / e.maxHp;
  if (e.kind === 'snakeEyes') return !partnerOf(w, e) ? 2 : f < BOSS.snake.secondPhase ? 1 : 0;
  return (press(e)?.phases ?? BOSS.phases).filter((t) => f <= t).length;
}

const haste = (e: Enemy): number => (press(e)?.haste ?? BOSS.phaseHaste)[phase(e)]!;

function begin(c: Ctx, id: string): void {
  const { w, e } = c;
  const p = patterns(e)[id]!;
  e.data.pattern = Object.keys(patterns(e)).indexOf(id);
  e.data.dashes = p.dashes ?? 0;
  aimed(w, e);
  p.prepare?.(c);
  enter(e, 'windup', Math.max(0.7, p.windup));
  telegraph(w, e, p.name);
}

const patternOf = (e: Enemy): Pattern => Object.values(patterns(e))[e.data.pattern!]!;
/** What a boss is winding up or throwing, or threw last: for whoever has to draw it. */
export const patternName = (e: Enemy): string | undefined => (e.data.pattern === undefined ? undefined : patternOf(e).name);

function choose(c: Ctx): void {
  const { w, e } = c;
  if (e.kind === 'house' && !ruling(w) && e.data.ruleCd! <= 0) return begin(c, 'edict');
  const ids = Object.keys(patterns(e));
  const deck = ORDERS[e.kind as BossKind]?.[phase(e)] ?? ids;
  const fresh = deck.filter((id) => ids.indexOf(id) !== e.data.pattern);
  begin(c, pick(w, fresh));
}

/** The lower-numbered die rolls for both, once both are ready. */
function roll(c: Ctx): void {
  const { w, e } = c;
  const mate = partnerOf(w, e);
  if (mate && (mate.id < e.id || mate.state !== 'idle' || mate.stateT > 0)) return;
  const dice = mate ? [e, mate] : [e];
  e.data.since = (e.data.since ?? 0) + 1;
  const forced = e.data.since >= BOSS.snake.signatureEvery || chance(w, BOSS.snake.signatureChance);
  const faces = dice.map(() => (forced ? 1 : int(w, 1, 6)));
  const signature = faces.every((f) => f === 1) && (mate !== undefined || forced);
  if (signature) e.data.since = 0;
  dice.forEach((die, i) => {
    die.data.face = faces[i]!;
    begin({ ...c, e: die }, signature ? 'snake' : `f${faces[i]}`);
  });
}

function drift(c: Ctx): void {
  const { w, e } = c;
  const speed = BOSS_STATS[e.kind as BossKind].speed;
  if (e.kind === 'house') return steer(w, e, w.arena.w / 2, w.arena.h * 0.32, speed);
  const keep = e.kind === 'dealer' || e.kind === 'pilot' ? 330 : 250;
  // Circle the player at a comfortable distance; the two dice take opposite ways round.
  const a = angleTo(w.player, e) + (e.id % 2 ? 0.45 : -0.45);
  steer(w, e, clamp(w.player.x + Math.cos(a) * keep, e.r, w.arena.w - e.r), clamp(w.player.y + Math.sin(a) * keep, e.r, w.arena.h - e.r), speed);
}

export function updateBoss(w: World, api: CombatApi, e: Enemy, dt: number): void {
  heat = press(e)?.speed[phase(e)] ?? 1;
  act({ w, api, e, dt });
  heat = 1;
}

function act(c: Ctx): void {
  const { w, api, e, dt } = c;
  if (e.state === 'spawn') enter(e, 'idle', BOSS.introIdle);

  if (e.kind === 'house' || e.kind === 'founder') {
    if (w.rule && ruling(w)) {
      e.data.ruleT = (e.data.ruleT ?? w.rule.t) - dt;
      w.rule.t = Math.max(0, e.data.ruleT);
      if (e.data.ruleT <= 0) {
        clearRule(w);
        e.data.ruleCd = BOSS.rule.cooldown;
      }
    } else e.data.ruleCd! -= dt;
  }

  const next = phaseFor(w, e);
  if (next > phase(e)) {
    e.data.phase = next;
    e.data.hung = e.data.hungo = e.data.shut = e.data.flick = 0;
    delete e.data.flickT;
    w.events.push({ t: 'bossPhase', phase: next + 1 });
    if (w.run.act === 1) api.heal(w, e.data.gentle ? BOSS.first.heal : BOSS.dealerHeal);
    api.clearBullets(w, e.x, e.y, w.arena.w + w.arena.h);
    stop(e);
    enter(e, 'recover', BOSS.phaseRecover);
    return;
  }

  if (e.kind === 'founder') overlap(c);
  else second(c);

  e.stateT -= dt;
  if (e.state === 'idle') {
    drift(c);
    if (e.stateT > 0) return;
    if (e.kind === 'snakeEyes') roll(c);
    else choose(c);
  } else if (e.state === 'windup') {
    stop(e);
    const p = patternOf(e);
    // Aim follows the player, then holds still for the last moment so it can be sidestepped.
    if (e.stateT > 0.2) {
      if (p.dashes) led(w, e, SHOTS.dash.speed);
      else aimed(w, e);
    }
    if (e.stateT > 0) return;
    e.data.clock = 0;
    e.data.step = 0;
    enter(e, p.dashes ? 'dash' : 'fire', p.fire);
    p.start?.(c);
  } else if (e.state === 'fire') {
    stop(e);
    e.data.clock! += dt;
    patternOf(e).tick?.(c);
    if (e.stateT <= 0) enter(e, 'recover', BOSS.recover[e.kind as BossKind] * haste(e));
  } else if (e.state === 'dash') {
    const p = patternOf(e);
    e.vx = Math.cos(e.angle) * SHOTS.dash.speed;
    e.vy = Math.sin(e.angle) * SHOTS.dash.speed;
    if (e.stateT > 0) return;
    stop(e);
    ring(w, api, e, SHOTS.dash.ring + phase(e) * SHOTS.dash.perPhase, 145, e.angle, 'shard');
    e.data.dashes!--;
    if (e.data.dashes! > 0) {
      enter(e, 'windup', 0.7);
      telegraph(w, e, p.name);
    } else enter(e, 'recover', BOSS.recover[e.kind as BossKind] * haste(e));
  } else {
    stop(e);
    if (e.stateT <= 0) enter(e, 'idle', BOSS.idle[e.kind as BossKind] * haste(e));
  }
}
