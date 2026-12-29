import { afterEach, describe, expect, it, vi } from 'vitest';
import { newRun } from '../src/run/run';
import { loadMeta } from '../src/run/save';
import type { Enemy, GameEvent, World } from '../src/shared/types';
import { api, createWorld, step } from '../src/sim/combat';
import { director } from '../src/sim/director';
import { AI, BOSS_STATS, ENEMY_STATS } from '../src/sim/enemyConfig';
import { ENEMY_INFO } from '../src/sim/enemies';
import { causeOfDeath } from '../src/ui/cause';

type Kind = Enemy['kind'];
type Hit = Extract<GameEvent, { t: 'playerHit' }>;

const still = { moveX: 0, moveY: 0, aimX: 0, aimY: 0, dash: false, toggle: [], best: false, clear: false, play: false, discard: false, sort: null };

/** A room with nothing in it and nothing arriving, unless `staffed`. */
function table(kind: 'fight' | 'boss' = 'fight', staffed = false): World {
  vi.spyOn(director, 'start').mockImplementation(() => {});
  if (!staffed) vi.spyOn(director, 'update').mockReturnValue(false);
  const run = newRun({ character: 'gunslinger', stake: 0, seed: 'blame', daily: false, meta: loadMeta({ getItem: () => null, setItem() {}, removeItem() {} }) });
  const w = createWorld(run, { id: 0, row: 0, col: 0, kind, next: [] });
  w.enemies = [];
  w.obstacles = [];
  w.player.hp = w.player.maxHp = 1e6;
  return w;
}

/** Walks on the spot, so that time runs and everything aimed at the player lands. */
function beaten(w: World, seconds: number): Hit[] {
  const hits: Hit[] = [];
  const { x, y } = w.player;
  for (let i = 0; i < seconds * 60; i++) {
    step(w, { ...still, moveX: 1 }, 1 / 60);
    Object.assign(w.player, { x, y });
    for (const e of w.events) if (e.t === 'playerHit') hits.push(e);
    w.events.length = 0;
  }
  return hits;
}

afterEach(() => vi.restoreAllMocks());

describe('who did it', () => {
  it.each([...Object.keys(ENEMY_STATS), ...Object.keys(BOSS_STATS)] as Kind[])('%s is named for every hit it lands', (kind) => {
    const w = table(kind in BOSS_STATS ? 'boss' : 'fight');
    const foe = api.spawnEnemy(w, kind, w.player.x + 160, w.player.y, { spawnT: 0 });
    foe.hp = foe.maxHp = 1e6;
    const hits = beaten(w, 40);
    // A cutpurse robs and a shill keeps off; everyone else must have been seen to land something.
    if (kind !== 'cutpurse' && kind !== 'shill') expect(hits.some((h) => h.by?.kind === kind)).toBe(true);
    for (const h of hits) {
      expect(h.by, `${h.how} at ${h.fromX}, ${h.fromY}`).not.toBeNull();
      expect(ENEMY_INFO[h.by!.kind].name).toBeTruthy();
    }
    const total = Object.values(w.run.stats.hurtBy ?? {}).reduce((a, b) => a + b, 0);
    expect(total).toBeCloseTo(w.run.stats.damageTaken);
  });

  it('remembers who fired a shot after they are gone, and where they stood', () => {
    const w = table();
    const foe = api.spawnEnemy(w, 'croupier', w.player.x + 200, w.player.y, { spawnT: 0 });
    w.acting = foe;
    api.spawnBullet(w, { x: foe.x, y: foe.y, angle: Math.PI, speed: 300 });
    w.acting = null;
    const at = { x: foe.x, y: foe.y };
    w.enemies = [];
    const [hit] = beaten(w, 3);
    expect(hit).toMatchObject({ how: 'pellet', by: { kind: 'croupier', ...at } });
  });

  it('blames a volatile corpse for its blast', () => {
    const w = table('fight', true);
    const foe = api.spawnEnemy(w, 'die', w.player.x + 60, w.player.y, { spawnT: 0, affixes: ['volatile'] });
    api.damageEnemy(w, foe, 1e6);
    const hits = beaten(w, AI.volatile.delay + 0.5);
    expect(hits.find((h) => h.how === 'blast')?.by?.kind).toBe('die');
    expect(w.fuses).toEqual({});
  });

  it('puts a name to the shot that ends the run', () => {
    const w = table();
    w.player.hp = 1;
    const foe = api.spawnEnemy(w, 'collector', w.player.x + 200, w.player.y, { spawnT: 0 });
    w.acting = foe;
    api.spawnBullet(w, { x: foe.x, y: foe.y, angle: Math.PI, speed: 500, kind: 'slug' });
    w.acting = null;
    beaten(w, 2);
    expect(w.run.killedBy).toEqual({ how: 'slug', by: 'collector' });
    expect(causeOfDeath(w.run.killedBy)).toContain('Collector');
  });
});
