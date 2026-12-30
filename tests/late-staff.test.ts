// Act 3's two late staff, each turning one of the game's rules against the player: the Usher and the Pit Boss.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { scoreHand } from '../src/sim/hands';
import { api, createWorld, step } from '../src/sim/combat';
import { director, spotlit, torchOn } from '../src/sim/director';
import { AI, DOOR, ENEMY_STATS } from '../src/sim/enemyConfig';
import { enemies } from '../src/sim/enemies';
import { loadMeta } from '../src/run/save';
import { newRun } from '../src/run/run';
import type { Card, EnemyKind, FrameInput, GameEvent, Rank, RunState, Suit, World } from '../src/shared/types';

const F = 1 / 60;
const LATE: EnemyKind[] = ['usher', 'pitboss'];

const idle: FrameInput = {
  moveX: 0, moveY: 0, aimX: 790, aimY: 400, dash: false, toggle: [], best: false, clear: false, play: false, discard: false, sort: null,
};

const start = (seed = 'late', act: 1 | 2 | 3 = 3, vices: string[] = []): RunState => {
  const meta = loadMeta({ getItem: () => null, setItem: () => {}, removeItem: () => {} });
  const run = newRun({ character: 'gunslinger', stake: 0, seed, daily: false, meta });
  run.act = act;
  run.vices = vices.map((id) => ({ id, n: 0 }));
  return run;
};

/** A room where nothing moves or bites, the player stands still and the clock can all but stop. */
function room(run: RunState): World {
  vi.spyOn(director, 'start').mockImplementation(() => {});
  vi.spyOn(director, 'update').mockReturnValue(false);
  vi.spyOn(enemies, 'update').mockImplementation(() => {});
  vi.spyOn(enemies, 'contactDamage').mockReturnValue(0);
  const w = createWorld(run, { id: 1, row: 2, col: 0, kind: 'fight', next: [] });
  w.obstacles = [];
  w.player.stats.gunDamage = 0;
  return w;
}

afterEach(() => vi.restoreAllMocks());

describe('the Usher', () => {
  const still = (w: World): number => {
    for (let i = 0; i < 60; i++) step(w, idle, F);
    const was = w.time;
    for (let i = 0; i < 60; i++) step(w, idle, F);
    return w.time - was;
  };

  it('keeps time running for a player standing still in its light, until it dies', () => {
    const w = room(start());
    const e = api.spawnEnemy(w, 'usher', w.player.x + 100, w.player.y, { spawnT: 0 });
    expect(torchOn(w)).toBe(e);
    expect(still(w)).toBeCloseTo(1, 1);
    e.dead = true;
    expect(torchOn(w)).toBeUndefined();
    expect(still(w)).toBeLessThan(0.1);
  });

  it('has no hold on a player outside the light', () => {
    const w = room(start());
    api.spawnEnemy(w, 'usher', w.player.x + AI.usher.light + 30, w.player.y, { spawnT: 0 });
    expect(spotlit(w)).toBe(false);
    expect(still(w)).toBeLessThan(0.1);
  });
});

const RANKS: Record<string, Rank> = { J: 11, Q: 12, K: 13, A: 14 };
const cards = (text: string): Card[] =>
  text.split(' ').map((s, i) => ({ id: 900 + i, rank: RANKS[s[0]!] ?? (Number(s[0]) as Rank), suit: s[1] as Suit, foil: null }));

/** Throws a pair at a lone target and says what was promised and what landed on it. */
function pair(w: World): { hit: number; watched: boolean | undefined; landed: number[] } {
  const target = w.enemies[0]!;
  w.hand.cards = cards('KH KD');
  w.hand.selected = w.hand.cards.map((c) => c.id);
  step(w, idle, F);
  const score = w.hand.preview!;
  w.events.length = 0;
  step(w, { ...idle, play: true }, F);
  for (let i = 0; i < 10 / F; i++) step(w, idle, F);
  const landed = w.events.filter((e): e is Extract<GameEvent, { t: 'hit' }> => e.t === 'hit')
    .filter((e) => Math.hypot(e.x - target.x, e.y - target.y) < 60)
    .map((e) => (e.crit ? e.damage / w.player.stats.critMult : e.damage));
  return { hit: score.hit, watched: score.watched, landed };
}

function range(run: RunState): World {
  const w = room(run);
  w.player.stats.idleTime = 1;
  const e = api.spawnEnemy(w, 'chip', 790, 400, { spawnT: 0 });
  e.hp = e.maxHp = 1e9;
  return w;
}

describe('the Pit Boss', () => {
  const pitBoss = (w: World) => {
    const e = api.spawnEnemy(w, 'pitboss', 100, 100, { spawnT: 0 });
    e.hp = e.maxHp = 1e9;
    return e;
  };

  it('halves a kind of hand thrown twice running, only while it lives, and the preview says what lands', () => {
    const w = range(start());
    const boss = pitBoss(w);
    const first = pair(w);
    expect(first.watched).toBeUndefined();
    const second = pair(w);
    expect(second.watched).toBe(true);
    expect(second.hit).toBeCloseTo(first.hit / 2, -0.5);
    expect(second.landed.length).toBeGreaterThan(0);
    for (const n of second.landed) expect(Math.abs(n - second.hit)).toBeLessThanOrEqual(1);
    boss.dead = true;
    const after = pair(w);
    expect(after.watched).toBeUndefined();
    expect(after.hit).toBe(first.hit);
  });

  it('leaves a different kind of hand alone', () => {
    const w = range(start());
    pitBoss(w);
    w.hand.last = 'flush';
    expect(pair(w).watched).toBeUndefined();
  });

  it('is not minded by the High Card of a player with the Needle', () => {
    for (const [vices, share] of [[[], 0.5], [['needle'], 1]] as const) {
      const w = range(start('late', 3, [...vices]));
      pitBoss(w);
      w.hand.last = 'high';
      expect(scoreHand(cards('AH'), [], w.run, w, false).repeat ?? 1).toBe(share);
    }
  });

  it('drops its chip on the spot it marked, not on the player who has left', () => {
    const run = start();
    const w = createWorld(run, { id: 1, row: 2, col: 0, kind: 'fight', next: [] });
    vi.spyOn(director, 'update').mockReturnValue(false);
    w.obstacles = [];
    w.enemies = [];
    const drops: { x: number; y: number }[] = [];
    vi.spyOn(api, 'hostileBlast').mockImplementation((_, x, y) => void drops.push({ x, y }));
    const e = api.spawnEnemy(w, 'pitboss', w.player.x + 300, w.player.y, { spawnT: 0 });
    let marked: { x: number; y: number } | null = null;
    let at = 0;
    for (let i = 0; i < 12 / F && !drops.length; i++) {
      enemies.update(w, api, e, F);
      if (e.state !== 'windup') continue;
      marked ??= { x: e.data.tx!, y: e.data.ty! };
      at += F;
      w.player.x -= 3;
    }
    expect(drops).toEqual([marked]);
    expect(at).toBeGreaterThan(0.8);
  });
});

/** Every kind a room sends out, clearing each wave as it lands. */
function sent(run: RunState, row: number, kind: 'fight' | 'elite', door: boolean): Set<EnemyKind> {
  const node = { id: 1, row, col: 0, kind, next: [] };
  run.map.nodes = [node];
  run.door = door ? node.id : null;
  const w = createWorld(run, node);
  const out = new Set<EnemyKind>();
  for (let i = 0; i < 4000 && w.status === 'fighting'; i++) {
    director.update(w, api, F * 6);
    for (const e of w.enemies) {
      out.add(e.kind as EnemyKind);
      e.dead = true;
    }
    w.enemies = [];
    if (w.wave >= w.waves && i > 600) break;
  }
  return out;
}

describe('where they are seen', () => {
  it('nowhere before act 3, marked doors included', () => {
    for (const act of [1, 2] as const) {
      expect(DOOR.shift[act - 1]).toBeGreaterThan(0);
      for (let i = 0; i < 60; i++) {
        const got = sent(start(`early-${i}`, act), i % 6, i % 3 ? 'fight' : 'elite', i % 3 === 1);
        for (const kind of LATE) expect(got.has(kind), `${kind} in act ${act}, seed ${i}`).toBe(false);
      }
    }
  });

  it('the Usher from act 3’s first row, the Pit Boss from its second', () => {
    expect(ENEMY_STATS.usher.depth).toBe(15);
    expect(ENEMY_STATS.pitboss.depth).toBe(16);
    const rows = [0, 1, 4].map((row) => {
      const got = new Set<EnemyKind>();
      for (let i = 0; i < 40; i++) for (const k of sent(start(`act3-${i}`), row, 'fight', false)) got.add(k);
      return LATE.filter((k) => got.has(k));
    });
    expect(rows).toEqual([['usher'], LATE, LATE]);
  });
});
