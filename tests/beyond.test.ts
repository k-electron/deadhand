import { describe, expect, it } from 'vitest';
import { canGoUpstairs, chooseLaw, climb, completeNode, enterNode, LATE_SLOTS, LAWS, lawChoices, markedDoors, newRun, openStairs, playerStats, settle } from '../src/run/run';
import { generateMap } from '../src/run/map';
import { loadMeta, loadRun, saveMeta, saveRun, type StorageLike } from '../src/run/save';
import { bossFor } from '../src/sim/bosses';
import { api, createWorld, step } from '../src/sim/combat';
import { overtime } from '../src/sim/director';
import { BEYOND } from '../src/sim/enemyConfig';
import type { FrameInput, MetaState, RunState } from '../src/shared/types';

function memory(): StorageLike {
  const data = new Map<string, string>();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
}

/** A run that has just beaten the House with every Ace. */
function atTheTop(seed: string): { run: RunState; meta: MetaState } {
  const meta = loadMeta(memory());
  const run = newRun({ character: 'gunslinger', stake: 0, seed, daily: false, meta });
  run.act = 3;
  run.viceSlots = LATE_SLOTS;
  run.map = generateMap(run, 3, 0);
  run.aces = [1, 2, 3];
  run.visited = [1, 2, 3, 4, 5, 6, 7];
  run.stats.roomsCleared = 20;
  run.stats.kills = 500;
  return { run, meta };
}

describe('the fourth floor', () => {
  it('opens only with three Aces, after the House', () => {
    const { run } = atTheTop('aces');
    expect(canGoUpstairs(run)).toBe(true);
    run.aces = [1, 2];
    expect(canGoUpstairs(run)).toBe(false);
  });

  it('pays the House once and the climb on top, as one run', () => {
    const { run, meta } = atTheTop('climb');
    const house = settle(run, meta, true);
    expect(meta).toMatchObject({ runs: 1, wins: 1, markers: expect.any(Number) });
    const banked = { markers: meta.markers, kills: meta.totals.kills };
    expect(house.markers).toBeGreaterThan(0);

    openStairs(run);
    climb(run, 'upstairs');
    expect(bossFor(run)).toBe('founder');
    expect(markedDoors(run)).toEqual([]);
    expect(run.hp).toBe(run.maxHp);
    const boss = run.map.nodes.find((n) => n.kind === 'boss')!;
    run.nodeId = boss.id;
    run.visited = [boss.id];
    run.stats.roomsCleared += 5;
    run.stats.kills += 40;
    expect(completeNode(run)).toBe('victory');
    const top = settle(run, meta, true);
    expect(top.unlocked).toEqual(['The true ending']);
    expect(meta).toMatchObject({ runs: 1, wins: 1, upstairs: 1 });
    expect(meta.totals.kills).toBe(banked.kills! + 40);
    expect(meta.markers).toBeGreaterThan(banked.markers);
    expect(meta.history).toHaveLength(1);
    expect(meta.history[0]).toMatchObject({ won: true, beyond: 5 });
  });

  it('pays nothing for walking away from the stairs', () => {
    const { run, meta } = atTheTop('away');
    settle(run, meta, true);
    const before = structuredClone(meta);
    openStairs(run);
    expect(settle(run, meta, false).markers).toBe(0);
    expect(meta).toEqual(before);
  });

  it('waits at the stairs through a reload, and keeps what it has seen', () => {
    const { run, meta } = atTheTop('reload');
    const s = memory();
    openStairs(run);
    saveRun(s, run);
    expect(loadRun(s)).toEqual(run);
    climb(run, 'upstairs');
    saveRun(s, run);
    expect(loadRun(s)).toEqual(run);
    meta.upstairs = 2;
    meta.endless = { widow: 4 };
    saveMeta(s, meta);
    expect(loadMeta(s)).toMatchObject({ upstairs: 2, endless: { widow: 4 } });
  });

  it('deals the Founder a gold shot that moves while the player stands still', () => {
    const { run } = atTheTop('watch');
    openStairs(run);
    climb(run, 'upstairs');
    const boss = run.map.nodes.find((n) => n.kind === 'boss')!;
    enterNodeAnywhere(run, boss.id);
    const w = createWorld(run, boss);
    expect(w.arena).toEqual(BEYOND.arena);
    const idle: FrameInput = { moveX: 0, moveY: 0, aimX: 0, aimY: 0, dash: false, play: false, discard: false, best: false, clear: false, toggle: [], sort: null };
    const shot = { x: 100, y: 100, angle: 0, speed: 100, kind: 'slug' as const, r: 8, life: 5, damage: 1 };
    w.bullets.push(
      { id: 9001, vx: 100, vy: 0, spin: 0, dead: false, ...shot, own: true },
      { id: 9002, vx: 100, vy: 0, spin: 0, dead: false, ...shot, y: 300 },
    );
    for (let i = 0; i < 60; i++) step(w, idle, 1 / 60);
    const [mine, floors] = [9001, 9002].map((id) => w.bullets.find((b) => b.id === id)!);
    expect(mine!.x).toBeCloseTo(200, 0);
    expect(floors!.x).toBeLessThan(120);
  });
});

describe('staying at the table', () => {
  it('asks for one new law a floor, and keeps them all', () => {
    const { run, meta } = atTheTop('stay');
    settle(run, meta, true);
    openStairs(run);
    climb(run, 'endless');
    for (let floor = 0; floor < 4; floor++) {
      expect(run.beyond).toMatchObject({ mode: 'endless', floor, choosing: true });
      const offered = lawChoices(run);
      expect(offered).toHaveLength(2);
      expect(offered.some((l) => run.laws.includes(l.id))).toBe(false);
      chooseLaw(run, offered[0]!.id);
      expect(run.laws).toHaveLength(floor + 1);
      run.nodeId = run.map.nodes.find((n) => n.kind === 'boss')!.id;
      run.visited = [run.nodeId];
      run.stats.roomsCleared++;
      expect(completeNode(run)).toBe('nextAct');
    }
    const s = memory();
    saveRun(s, run);
    expect(loadRun(s)).toEqual(run);
    settle(run, meta, false);
    expect(meta).toMatchObject({ runs: 1, wins: 1, upstairs: 0, endless: { gunslinger: 4 } });
  });

  it('refuses a law that was not offered', () => {
    const { run } = atTheTop('cheat');
    openStairs(run);
    climb(run, 'endless');
    const not = LAWS.find((l) => !lawChoices(run).includes(l))!;
    chooseLaw(run, not.id);
    expect(run.laws).toEqual([]);
  });

  it('puts the law on the table', () => {
    const { run } = atTheTop('laws');
    openStairs(run);
    climb(run, 'endless');
    const boss = run.map.nodes.find((n) => n.kind === 'boss')!;
    enterNodeAnywhere(run, boss.id);
    const plain = playerStats(run);
    const w = createWorld(run, boss);
    expect(w.rule).toBeNull();
    run.laws = ['restless', 'colours', 'double'];
    const hard = createWorld(run, boss);
    expect(hard.player.stats.idleTime).toBeGreaterThan(plain.idleTime);
    expect(hard.player.stats.damageMult).toBeGreaterThan(plain.damageMult);
    expect(hard.rule?.bannedSuit).toBeDefined();
    hard.player.invuln = 0;
    api.hurtPlayer(hard, 1, 0, 0);
    expect(hard.player.hp).toBe(run.hp - 2);
    // Last orders are not called here, however long the floor boss lasts.
    hard.time = 10_000;
    expect(overtime(hard)).toBe(1);
  });
});

/** Stands the run one step below a node, then enters it. */
function enterNodeAnywhere(run: RunState, id: number): void {
  run.nodeId = run.map.nodes.find((n) => n.next.includes(id))!.id;
  enterNode(run, id);
}
