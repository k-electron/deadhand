import { describe, expect, it } from 'vitest';
import { newRun } from '../src/run/run';
import { loadMeta, type StorageLike } from '../src/run/save';
import { api, createWorld, step } from '../src/sim/combat';
import { director } from '../src/sim/director';
import { AI, BOSS, DOOR } from '../src/sim/enemyConfig';
import type { FrameInput, GameEvent, MapNode, World } from '../src/shared/types';

const DT = 1 / 60;
const memory = (): StorageLike => ({ getItem: () => null, setItem: () => {}, removeItem: () => {} });

function room(act: 1 | 2 | 3, kind: 'boss' | 'fight', seed = 'press', door = false): World {
  const run = newRun({ character: 'gunslinger', stake: 0, seed, daily: false, meta: loadMeta(memory()) });
  run.act = act;
  const node: MapNode = { id: 999, row: kind === 'boss' ? 6 : 4, col: 0, kind, next: [] };
  run.door = door ? node.id : null;
  return createWorld(run, node);
}

/** Walks a small circle, so that world time passes, without ever being hurt. */
let turn = 0;
function walk(w: World, seconds: number, seen: (events: GameEvent[]) => void): void {
  for (let i = 0; i < seconds / DT && w.status === 'fighting'; i++) {
    turn += DT * 2;
    const input: FrameInput = { moveX: Math.cos(turn), moveY: Math.sin(turn), aimX: 0, aimY: 0, dash: false, toggle: [], best: false, clear: false, play: false, discard: false, sort: null };
    w.player.invuln = 9;
    step(w, input, DT);
    seen(w.events);
    w.events.length = 0;
  }
}

describe('how bosses press', () => {
  it.each([1, 2, 3] as const)('the boss of act %i calls in the staff of its phase, well away from the player', (act) => {
    const w = room(act, 'boss');
    walk(w, 2, () => {});
    const boss = w.enemies.find((e) => e.boss)!;
    for (const e of w.enemies) if (!e.boss) e.dead = true;
    boss.data.phase = 2;
    w.director.t = 1000;
    director.update(w, api, DT);
    const staff = w.enemies.filter((e) => !e.boss && !e.dead);
    expect(staff).toHaveLength(BOSS.staff[boss.kind as keyof typeof BOSS.staff][2]!.send.length);
    for (const e of staff) expect(Math.hypot(e.x - w.player.x, e.y - w.player.y)).toBeGreaterThanOrEqual(AI.spawnClear);
  });

  it('keeps the first phase to one pattern at a time, and flicks a second fan late on, after its aim has stopped', () => {
    const w = room(1, 'boss');
    let flicks = 0;
    const count = (events: GameEvent[]): void => void (flicks += events.filter((e) => e.t === 'telegraph' && e.kind === 'flick').length);
    walk(w, 30, count);
    expect(flicks).toBe(0);
    const boss = w.enemies.find((e) => e.boss)!;
    boss.hp = boss.maxHp * 0.3;
    let held = 0;
    let warned = 0;
    for (let i = 0; i < 20 / DT && w.status === 'fighting'; i++) {
      const before = { left: boss.data.flick ?? 0, aim: boss.data.aim };
      walk(w, DT, count);
      const left = boss.data.flick ?? 0;
      if (left <= 0) continue;
      if (before.left <= 0) warned = left;
      else if (before.left <= BOSS.second.lock) {
        expect(boss.data.aim).toBe(before.aim);
        held++;
      }
    }
    expect(flicks).toBeGreaterThan(1);
    expect(warned).toBeGreaterThanOrEqual(0.7);
    expect(held).toBeGreaterThan(0);
  });

  it('sends smaller waves behind a marked door than the same room would at full size', () => {
    const share = DOOR.budget as unknown as number[];
    const was = [...share];
    const bodies = (): number => {
      let n = 0;
      for (let i = 0; i < 20; i++) {
        const w = room(2, 'fight', `door-${i}`, true);
        director.start(w, api);
        for (let t = 0; t < 1 && w.wave === 0; t += DT) director.update(w, api, DT);
        n += w.enemies.length;
      }
      return n;
    };
    try {
      const now = bodies();
      share.fill(1);
      expect(now).toBeLessThan(bodies() * 0.95);
    } finally {
      share.splice(0, 3, ...was);
    }
  });
});
