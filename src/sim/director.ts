import type { Affix, BossKind, EnemyKind, Obstacle, Vec, World } from '../shared/types';
import { int, pick, range, shuffle, weighted } from '../shared/rng';
import type { CombatApi, DirectorModule } from './api';
import { AFFIXES, AI, BOSS, BOSS_STATS, ENEMY_STATS, SCALE, WAVES } from './enemyConfig';
import { clearRule, living, spawnAdd, spawnPoint, stepBlasts } from './bosses';

/** Chip stacks as [x, y] fractions of the arena measured from its centre, then radius. */
const LAYOUTS: readonly (readonly [number, number, number])[][] = [
  [],
  [[-0.28, -0.25, 42], [0.28, -0.25, 42], [-0.28, 0.25, 42], [0.28, 0.25, 42]],
  [[-0.25, 0, 55], [0.25, 0, 55]],
  [[0, -0.3, 48], [0, 0.3, 48]],
  [[-0.3, 0, 40], [0.3, 0, 40], [0, -0.3, 32], [0, 0.3, 32]],
  [[-0.3, -0.27, 32], [0.3, -0.27, 32], [-0.3, 0.27, 32], [0.3, 0.27, 32], [-0.18, 0, 28], [0.18, 0, 28]],
  [[-0.18, -0.21, 30], [0.18, -0.21, 30], [-0.18, 0.21, 30], [0.18, 0.21, 30], [0, -0.38, 40]],
  [[-0.32, -0.28, 34], [0.32, -0.28, 34], [-0.32, 0.28, 34], [0.32, 0.28, 34], [-0.36, 0, 28], [0.36, 0, 28], [0, -0.32, 44]],
];

/** Fills w.obstacles with a layout for this room. Boss rooms stay mostly open. */
export function layoutObstacles(w: World): Obstacle[] {
  const layout = w.kind === 'boss' ? LAYOUTS[int(w, 0, 1)]! : pick(w, LAYOUTS);
  w.obstacles = layout.map(([fx, fy, r]) => ({
    id: w.nextId++, x: w.arena.w * (0.5 + fx), y: w.arena.h * (0.5 + fy), r, hp: r, maxHp: r, dead: false,
  }));
  return w.obstacles;
}

const WEIGHT: Record<EnemyKind, number> = {
  chip: 5, die: 2.6, croupier: 2.8, cherry: 1.8, bouncer: 1.4, cutpurse: 0.6, shark: 1.8, roulette: 1.2, ante: 1.3, shill: 1.1,
  collector: 1.2, cooler: 0.8,
};
/** Most of one kind in a single wave, so no wave turns into an unreadable pile. */
const CAP: Partial<Record<EnemyKind, number>> = {
  die: 4, croupier: 4, cherry: 5, bouncer: 2, cutpurse: 1, shark: 3, roulette: 2, ante: 2, shill: 1, collector: 2, cooler: 1,
};
const ELITES: readonly EnemyKind[] = ['die', 'croupier', 'bouncer', 'shark', 'roulette', 'collector', 'ante'];
const KINDS = Object.keys(ENEMY_STATS) as EnemyKind[];
const BOSSES: readonly BossKind[] = ['dealer', 'snakeEyes', 'house'];

const unlocked = (w: World): EnemyKind[] => KINDS.filter((k) => ENEMY_STATS[k].depth <= w.depth);

/** Dice are held back in the very first room, then let in a few at a time. */
function capFor(w: World, kind: EnemyKind): number {
  if (kind === 'die' && w.depth === 1) return w.wave === w.waves ? 1 : 0;
  if (kind === 'die' && w.depth === 2) return 2;
  return CAP[kind] ?? Infinity;
}

function compose(w: World, budget: number): EnemyKind[] {
  const out: EnemyKind[] = [];
  const counts: Partial<Record<EnemyKind, number>> = {};
  let left = budget;
  // The last wave of the first room always brings its one die.
  if (w.depth === 1 && w.wave === w.waves) {
    out.push('die');
    counts.die = 1;
    left -= ENEMY_STATS.die.cost;
  }
  while (left >= 1) {
    const pool = unlocked(w).filter((k) => ENEMY_STATS[k].cost <= left && (counts[k] ?? 0) < capFor(w, k));
    const kind = weighted(w, pool.map((k) => [k, WEIGHT[k]] as const));
    counts[kind] = (counts[kind] ?? 0) + 1;
    left -= ENEMY_STATS[kind].cost;
    out.push(kind);
  }
  return out;
}

function affixesFor(w: World): Affix[] {
  const n = w.run.act === 1 ? 1 : w.run.act === 2 ? int(w, 1, 2) : 2;
  return shuffle(w, [...AFFIXES]).slice(0, n);
}

function spawnWave(w: World, api: CombatApi): void {
  w.wave++;
  const elite = w.kind === 'elite';
  const full = Math.min(WAVES.maxBudget, WAVES.budget + WAVES.budgetPerDepth * w.depth) * WAVES.actBudget[w.run.act - 1]!;
  let budget = (WAVES.opening[w.depth - 1]?.[1] ?? full) * (1 + SCALE.countPerStake * w.run.stake);
  if (elite) budget *= WAVES.eliteBudget;
  const before = living(w);
  // The second elite arrives with the second wave, deep enough into the run.
  if (elite && (w.wave === 1 || (w.wave === 2 && w.depth >= 8))) {
    const kind = pick(w, ELITES.filter((k) => ENEMY_STATS[k].depth <= w.depth));
    spawnAdd(w, api, kind, ENEMY_STATS[kind].r * AI.elite.r, undefined, affixesFor(w));
  }
  let anchor: Vec | undefined;
  const turn = range(w, 0, Math.PI * 2);
  compose(w, budget).slice(0, WAVES.maxAlive - living(w)).forEach((kind, i) => {
    // Knots of four, each on its own side of the player.
    if (i % 4 === 0) {
      const a = turn + (i / 4) * 2.4;
      const r = range(w, ...WAVES.ring);
      anchor = spawnPoint(w, 30, { x: w.player.x + Math.cos(a) * r, y: w.player.y + Math.sin(a) * r }, 70);
    }
    spawnAdd(w, api, kind, ENEMY_STATS[kind].r, anchor);
  });
  w.director.last = living(w) - before;
  w.director.t = 0;
  w.events.push({ t: 'wave', wave: w.wave, waves: w.waves });
}

function spawnBoss(w: World, api: CombatApi): void {
  const kind = BOSSES[w.run.act - 1]!;
  const xs = kind === 'snakeEyes' ? [0.28, 0.72] : [0.5];
  const made = xs.map((fx) => {
    const p = spawnPoint(w, BOSS_STATS[kind].r, { x: w.arena.w * fx, y: w.arena.h * 0.16 }, 50);
    return api.spawnEnemy(w, kind, p.x, p.y, { spawnT: AI.spawnT });
  });
  if (made.length === 2) {
    made[0]!.data.partner = made[1]!.id;
    made[1]!.data.partner = made[0]!.id;
  }
  w.wave = w.waves;
  w.events.push({ t: 'bossIntro', kind });
  w.events.push({ t: 'wave', wave: 1, waves: 1 });
}

function bossRoom(w: World, api: CombatApi, dt: number): boolean {
  if (!w.enemies.some((e) => e.boss && !e.dead)) {
    // The table folds: whatever staff is left walks out with the boss.
    for (const e of w.enemies) e.dead = true;
    clearRule(w);
    return true;
  }
  w.director.t = (w.director.t ?? 0) + dt;
  const late = Math.max(0, Math.ceil((w.time - BOSS.patience) / BOSS.addEvery[w.run.act - 1]!));
  const count = BOSS.addCount[w.run.act - 1]! + late;
  if (w.director.t >= BOSS.addEvery[w.run.act - 1]!) {
    w.director.t = 0;
    if (late > 0 || w.enemies.filter((e) => !e.boss && !e.dead).length < count) {
      for (let i = 0; i < count; i++) spawnAdd(w, api, w.run.act > 1 && i === 0 ? 'die' : 'chip', 16);
    }
  }
  return false;
}

export const director: DirectorModule = {
  start(w, api) {
    w.director = { t: 0, last: 0, purse: int(w, ...AI.gold.purse) };
    w.wave = 0;
    if (w.kind === 'boss') {
      w.waves = 1;
      spawnBoss(w, api);
    } else w.waves = WAVES.opening[w.depth - 1]?.[0] ?? (w.kind === 'elite' ? WAVES.eliteCount : WAVES.count);
  },

  update(w, api, dt) {
    const pending = stepBlasts(w, api, dt);
    if (w.kind === 'boss') return bossRoom(w, api, dt);
    const alive = living(w);
    w.director.t! += dt;
    if (w.wave >= w.waves) return alive === 0 && !pending;
    const t = w.director.t!;
    const thinned = alive <= Math.floor(w.director.last! * WAVES.remain) && t >= WAVES.breather;
    if (w.wave === 0 ? t >= WAVES.firstDelay : thinned || t >= WAVES.timeout) spawnWave(w, api);
    return false;
  },
};
