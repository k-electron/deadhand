import { describe, expect, it } from 'vitest';
import { enterNode, markedDoors, newRun, reachable, rollRewards } from '../src/run/run';
import { generateMap } from '../src/run/map';
import { MAX_STAKE } from '../src/run/stakes';
import { loadMeta, loadRun, loadSession, saveRun, saveSession, type StorageLike } from '../src/run/save';
import { api, createWorld, finishRoom, step } from '../src/sim/combat';
import { overtime } from '../src/sim/director';
import { BOSS, DOOR } from '../src/sim/enemyConfig';
import type { FrameInput, MapNode, RunState } from '../src/shared/types';

function memory(): StorageLike {
  const data = new Map<string, string>();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
}
const start = (seed: string): RunState => newRun({ character: 'gunslinger', stake: 0, seed, daily: false, meta: loadMeta(memory()) });
const node = (run: RunState, id: number): MapNode => run.map.nodes.find((n) => n.id === id)!;
/** Stands the run one step below `id`, so it can be entered. */
function below(run: RunState, id: number): void {
  run.nodeId = run.map.nodes.find((n) => n.next.includes(id))!.id;
}

describe('marked doors', () => {
  it('puts at most one on each of its rows, on fights, the same every time', () => {
    for (let i = 0; i < 200; i++) {
      const run = start(`door-${i}`);
      const doors = markedDoors(run).map((id) => node(run, id));
      expect(doors.length).toBeGreaterThanOrEqual(1);
      expect(doors.every((n) => n.kind === 'fight' && (DOOR.rows as readonly number[]).includes(n.row))).toBe(true);
      expect(new Set(doors.map((n) => n.row)).size).toBe(doors.length);
      expect(markedDoors(start(`door-${i}`))).toEqual(markedDoors(run));
    }
  });

  it('is never forced: entering the room takes the ordinary table unless the door is asked for', () => {
    const run = start('plain');
    const [id] = markedDoors(run);
    below(run, id!);
    enterNode(run, id!);
    expect(run.door).toBeNull();
    expect(createWorld(run, node(run, id!)).marked).toBe(false);
    // Asking for a door where there is none changes nothing.
    const other = start('plain');
    enterNode(other, reachable(other)[0]!, true);
    expect(other.door).toBeNull();
  });

  it('brings staff from higher up, pays an Ace once, and pays better', () => {
    const run = start('open');
    const [id] = markedDoors(run);
    below(run, id!);
    const plain = structuredClone(run);
    enterNode(run, id!, true);
    enterNode(plain, id!);
    const hard = createWorld(run, node(run, id!));
    expect(hard.depth).toBe(createWorld(plain, node(plain, id!)).depth + DOOR.shift[0]);
    expect(run.aces).toEqual([]);
    hard.status = 'cleared';
    finishRoom(hard);
    expect(run.aces).toEqual([1]);
    const rich = rollRewards(run, node(run, id!));
    const poor = rollRewards(plain, node(plain, id!));
    expect(rich.choices.every((c) => c.kind === 'vice')).toBe(true);
    expect(rich.gold).toBeGreaterThan(poor.gold);
  });

  it('pays nothing for a loss, and survives a reload', () => {
    const run = start('lose');
    const [id] = markedDoors(run);
    below(run, id!);
    enterNode(run, id!, true);
    const s = memory();
    saveRun(s, run);
    expect(loadRun(s)).toEqual(run);
    const w = createWorld(loadRun(s)!, node(run, id!));
    expect(w.marked).toBe(true);
    w.status = 'dead';
    finishRoom(w);
    expect(w.run.aces).toEqual([]);
  });
});

describe('three Aces in every run', () => {
  /** Plain, daily and weekly runs at every stake, each looked at in all three acts. */
  function* acts(): Generator<RunState> {
    const meta = loadMeta(memory());
    for (let i = 0; i < 1500; i++) {
      const week = i % 10 === 9 ? `2027-W${String(1 + (i % 52)).padStart(2, '0')}` : undefined;
      const daily = i % 10 === 8;
      const run = newRun({ character: 'gunslinger', stake: i % (MAX_STAKE + 1), seed: daily ? `daily-${i}` : `aces-${i}`, daily, meta, week });
      for (const act of [1, 2, 3] as const) {
        run.act = act;
        if (act > 1) run.map = generateMap(run, act, run.stake);
        yield run;
      }
    }
  }

  it('has a marked door in every act that some way from the start leads to', () => {
    for (const run of acts()) {
      const doors = new Set(markedDoors(run));
      const leads = (n: MapNode): boolean => doors.has(n.id) || n.next.some((id) => leads(node(run, id)));
      expect(run.map.nodes.some((n) => n.row === 0 && leads(n)), `${run.seed} act ${run.act} stake ${run.stake}`).toBe(true);
    }
  });

  it('forces nobody: every marked room is a fight, and entering it takes the ordinary one unless the door is asked for', () => {
    for (const run of acts()) {
      for (const id of markedDoors(run)) {
        expect(node(run, id).kind).toBe('fight');
        below(run, id);
        enterNode(run, id);
        expect(run.door).toBeNull();
      }
    }
  });
});

describe('winning the Ace', () => {
  const still: FrameInput = { moveX: 0, moveY: 0, aimX: 0, aimY: 0, dash: false, play: false, discard: false, toggle: [], best: false, sort: null, clear: false };

  it('is lost to a player killed by the last blast, though that empties the room', () => {
    const run = start('boom');
    const id = markedDoors(run)[0]!;
    below(run, id);
    enterNode(run, id, true);
    const w = createWorld(run, node(run, id));
    w.wave = w.waves;
    w.player.hp = 1;
    const foe = api.spawnEnemy(w, 'bouncer', w.player.x, w.player.y, { elite: true, affixes: ['volatile'], spawnT: 0 });
    api.damageEnemy(w, foe, 1e9, { source: 'gun' });
    for (let i = 0; i < 5000 && w.status === 'fighting'; i++) step(w, still, 1 / 60);
    expect(w.status).toBe('dead');
    finishRoom(w);
    expect(run).toMatchObject({ hp: 0, aces: [] });
  });

  it('keeps through a reload that a second door in an act won no second Ace', () => {
    const run = start('twice');
    const s = memory();
    saveSession(s, run, { id: 'reward', gold: 30, choices: [{ kind: 'gold', amount: 1 }], taken: false, spare: true }, null);
    expect(loadSession(s, run)?.screen).toMatchObject({ spare: true });
  });
});

describe('last orders', () => {
  it('changes nothing until late, then lets hands hit a boss harder', () => {
    const run = start('slow');
    const w = createWorld(run, run.map.nodes.find((n) => n.kind === 'boss')!);
    const boss = w.enemies.find((e) => e.boss)!;
    boss.spawnT = 0;
    const hit = (source: 'hand' | 'gun'): number => {
      const before = boss.hp;
      api.damageEnemy(w, boss, 100, { source });
      return before - boss.hp;
    };
    w.time = BOSS.overtime.from;
    expect(overtime(w)).toBe(1);
    expect(hit('hand')).toBe(100);
    w.time = BOSS.overtime.from + 10;
    expect(hit('hand')).toBeCloseTo(100 * (1 + 10 * BOSS.overtime.perSecond));
    // A gun-only player gets no help.
    expect(hit('gun')).toBe(100);
  });

  it('is called in any room that runs that long, so nothing that mends itself can hold a player for good', () => {
    const run = start('slow');
    const id = markedDoors(run)[0]!;
    below(run, id);
    enterNode(run, id, true);
    const w = createWorld(run, node(run, id));
    w.time = BOSS.overtime.from + 10;
    const foe = api.spawnEnemy(w, 'bouncer', 100, 100, { spawnT: 0 });
    foe.hp = foe.maxHp = 1000;
    api.damageEnemy(w, foe, 100, { source: 'hand' });
    expect(1000 - foe.hp).toBeCloseTo(100 * (1 + 10 * BOSS.overtime.perSecond));
  });
});
