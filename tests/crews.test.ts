import { describe, expect, it } from 'vitest';
import { newRun } from '../src/run/run';
import { generateMap } from '../src/run/map';
import { loadMeta } from '../src/run/save';
import { api, createWorld } from '../src/sim/combat';
import { director, WAVE_CAP } from '../src/sim/director';
import { enemies } from '../src/sim/enemies';
import { CREWS, type Crew } from '../src/sim/crews';
import { AI, BOSS, CREW, ELITE_PAIRS, ENEMY_STATS, OBJECTIVES, WAVES } from '../src/sim/enemyConfig';
import type { Enemy, EnemyKind, NodeKind, World } from '../src/shared/types';

const DT = 1 / 60;
/** Kinds the director may make an elite of. */
const CAN_LEAD: readonly EnemyKind[] = ['die', 'croupier', 'bouncer', 'shark', 'roulette', 'collector', 'ante'];

function room(act: 1 | 2 | 3, row: number, kind: NodeKind, seed = 'crew'): World {
  const meta = loadMeta({ getItem: () => null, setItem: () => {}, removeItem: () => {} });
  const run = newRun({ character: 'gunslinger', stake: 0, seed, daily: false, meta });
  run.act = act;
  run.map = generateMap(run, act, 0);
  const node = { ...run.map.nodes.find((n) => n.row === row)!, kind };
  return createWorld(run, node);
}

/** A room of this shape that asks for this objective: the seed is tried until one does. */
function asking(act: 1 | 2 | 3, row: number, objective: number): World {
  for (let i = 0; ; i++) {
    const w = room(act, row, 'fight', `crew-${i}`);
    if ((w.director.objective ?? 0) === objective) return w;
  }
}

interface Wave { crew: Crew | null; staff: Enemy[]; near: number }

/** Plays the director alone, clearing each wave a second after it lands. */
function waves(w: World, seconds = 90): Wave[] {
  const out: Wave[] = [];
  const seen = new Set<number>();
  const drawn = new Set<string>();
  let since = 0;
  for (let i = 0; i < seconds / DT && w.status === 'fighting'; i++) {
    w.time += DT;
    const done = director.update(w, api, DT);
    const fresh = w.enemies.filter((e) => !seen.has(e.id));
    for (const e of fresh) seen.add(e.id);
    if (w.events.some((e) => e.t === 'wave')) {
      const key = Object.keys(w.director).find((k) => k.startsWith('crew:') && !drawn.has(k));
      if (key) drawn.add(key);
      out.push({
        crew: CREWS.find((c) => key === `crew:${c.id}`) ?? null,
        staff: fresh,
        near: Math.min(...fresh.map((e) => Math.hypot(e.x - w.player.x, e.y - w.player.y))),
      });
      since = 0;
    }
    w.events.length = 0;
    if ((since += DT) > 1) {
      for (const e of w.enemies) e.dead = true;
      w.enemies = [];
    }
    if (done) break;
  }
  for (const [key, times] of Object.entries(w.director)) if (key.startsWith('crew:')) expect(times, key).toBe(1);
  return out;
}

const count = (crew: Crew, kind: EnemyKind): number => crew.posts.reduce((n, p) => n + (p.kind === kind ? p.n ?? 1 : 0), 0);
const cost = (crew: Crew): number => crew.posts.reduce((n, p) => n + ENEMY_STATS[p.kind].cost * (p.n ?? 1), 0);

describe('crews', () => {
  it('uses only staff on the floor by then, within the caps and a wave of the third act', () => {
    expect(new Set(CREWS.map((c) => c.id)).size).toBe(CREWS.length);
    for (const crew of CREWS) {
      expect(crew.from, crew.id).toBeGreaterThanOrEqual(CREW.fromDepth);
      for (const p of crew.posts) {
        expect(ENEMY_STATS[p.kind].depth, `${crew.id} ${p.kind}`).toBeLessThanOrEqual(crew.from);
        expect(count(crew, p.kind), `${crew.id} ${p.kind}`).toBeLessThanOrEqual(WAVE_CAP[p.kind] ?? Infinity);
        if (!p.rank) continue;
        expect(CAN_LEAD, crew.id).toContain(p.kind);
        expect(ELITE_PAIRS[p.kind]?.length, p.kind).toBeGreaterThan(0);
      }
      expect(crew.posts.some((p) => p.rank === 1) && crew.posts.some((p) => p.rank === 2), crew.id).toBe(true);
      expect(cost(crew), crew.id).toBeLessThanOrEqual(WAVES.maxBudget * WAVES.actBudget[2]);
    }
  });

  it('comes from the third row of the second act on, never twice in a room and never on top of the player', () => {
    let crews = 0;
    let all = 0;
    for (let i = 0; i < 40; i++) {
      for (const [act, row] of [[1, 4], [2, 1], [2, 2], [3, 0]] as const) {
        const w = room(act, row, 'fight', `crew-${i}`);
        if (w.director.objective) continue;
        for (const wave of waves(w)) {
          expect(wave.near).toBeGreaterThanOrEqual(AI.spawnClear);
          if (act === 1 || (act === 2 && row < 2)) expect(wave.crew).toBeNull();
          else {
            all++;
            if (!wave.crew) continue;
            crews++;
            const extra = wave.staff.length - wave.crew.posts.reduce((n, p) => n + (p.n ?? 1), 0);
            expect(extra).toBeLessThanOrEqual(CREW.chips[act - 1]!);
          }
        }
      }
    }
    expect(crews / all).toBeGreaterThan(0.4);
    expect(crews / all).toBeLessThan(0.7);
  });

  it('deals the same room from the same seed', () => {
    const picture = (w: World) => waves(w).map((v) => [v.crew?.id, v.staff.map((e) => [e.kind, Math.round(e.x), Math.round(e.y), e.affixes])]);
    for (const kind of ['fight', 'elite'] as const) {
      expect(picture(room(3, 2, kind, 'twice'))).toEqual(picture(room(3, 2, kind, 'twice')));
    }
  });

  it('puts an elite at the head of a crew from act 2, and two of them on the first wave of act 3', () => {
    for (let i = 0; i < 20; i++) {
      for (const act of [1, 2, 3] as const) {
        const [first] = waves(room(act, 2, 'elite', `elite-${i}`), 3);
        const elites = first!.staff.filter((e) => e.elite);
        expect(elites).toHaveLength(act === 3 ? 2 : 1);
        expect(first!.crew === null).toBe(act === 1);
        if (act > 1) for (const e of elites) expect(ELITE_PAIRS[e.kind as EnemyKind]!.map(String)).toContain(String(e.affixes));
      }
    }
  });

  it('sends the endless floors one elite, at the head of nobody', () => {
    for (let i = 0; i < 10; i++) {
      const w = room(3, 2, 'elite', `endless-${i}`);
      w.run.beyond = { mode: 'endless' } as never;
      const [first] = waves(w, 3);
      expect(first!.staff.filter((e) => e.elite)).toHaveLength(1);
      expect(first!.crew).toBeNull();
    }
  });

  it('crews every wave of a Debt after its first, and none of a Hold', () => {
    const debt = waves(asking(3, 1, 3), 60);
    expect(debt.length).toBeGreaterThan(1);
    expect(debt.slice(1).every((w) => w.crew)).toBe(true);
    expect(waves(asking(3, 1, 1), 60).every((w) => !w.crew)).toBe(true);
  });

  it.each([1, 2, 3] as const)('act %i: the mark turns up with its guard each time it slips', (act) => {
    const w = asking(act, act === 1 ? 3 : 2, 2);
    for (let i = 0; i < 2 / DT; i++) director.update(w, api, DT);
    const mark = w.enemies.find((e) => e.data.mark)!;
    const before = new Set(w.enemies.map((e) => e.id));
    mark.data.slips!--;
    director.update(w, api, DT);
    const guard = w.enemies.filter((e) => !before.has(e.id));
    expect(guard.map((e) => e.kind)).toEqual(OBJECTIVES.hunt.guard[act - 1]);
    for (const e of guard) expect(Math.hypot(e.x - w.player.x, e.y - w.player.y)).toBeGreaterThanOrEqual(AI.spawnClear);
  });
});

describe('the Founder', () => {
  it('hangs his extra ring long enough to find the way out of it', () => {
    expect(BOSS.overlap.hang).toBeGreaterThanOrEqual(0.6);
    const meta = loadMeta({ getItem: () => null, setItem: () => {}, removeItem: () => {} });
    const run = newRun({ character: 'gunslinger', stake: 0, seed: 'top', daily: false, meta });
    run.act = 3;
    run.beyond = { mode: 'upstairs', floor: 0, choosing: false, counted: { rooms: 0, kills: 0, flushes: 0, handsPlayed: 0, damageTaken: 0, worldTime: 0, realTime: 0 } } as never;
    const w = createWorld(run, { id: 1, row: 4, col: 0, kind: 'boss', next: [] });
    const boss = w.enemies.find((e) => e.boss)!;
    expect(boss.kind).toBe('founder');
    boss.spawnT = 0;
    let hung = -1;
    for (let i = 0; i < 20 / DT && hung < 0; i++) {
      w.time += DT;
      enemies.update(w, api, boss, DT);
      if (boss.data.hungo) hung = w.time;
    }
    const ring = w.bullets.filter((b) => b.kind === 'card' && !b.vx && !b.vy);
    expect(ring.length).toBeGreaterThan(8);
    while (boss.data.hungo) {
      w.time += DT;
      enemies.update(w, api, boss, DT);
    }
    expect(w.time - hung).toBeGreaterThanOrEqual(BOSS.overlap.hang - DT);
    expect(ring.every((b) => b.vx || b.vy)).toBe(true);
  });
});
