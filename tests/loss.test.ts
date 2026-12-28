import { describe, expect, it } from 'vitest';
import { LINES } from '../src/run/story';
import { newRun, reachable, settle, enterNode } from '../src/run/run';
import { loadMeta, saveMeta, type StorageLike } from '../src/run/save';
import type { MetaState, RunState } from '../src/shared/types';
import { runHeadline } from '../src/ui/cause';

const memory = (): StorageLike => {
  const held = new Map<string, string>();
  return { getItem: (k) => held.get(k) ?? null, setItem: (k, v) => { held.set(k, v); }, removeItem: (k) => { held.delete(k); } };
};
const fresh = (): MetaState => loadMeta(memory());

function lost(meta: MetaState, killedBy: RunState['killedBy'], hp: number): MetaState {
  const run = newRun({ character: 'gunslinger', stake: 0, seed: 'loss', daily: false, meta });
  enterNode(run, reachable(run)[0]!);
  run.hp = hp;
  if (killedBy) run.killedBy = killedBy;
  settle(run, meta, false);
  const s = memory();
  saveMeta(s, meta);
  return loadMeta(s);
}

const clerkSaysLeft = (meta: MetaState): boolean =>
  LINES.some((l) => l.text.startsWith('You left mid-hand') && !!l.when?.(meta));

describe('how a lost run is filed', () => {
  it('files a death to an ordinary shot as a death, not a walk-out', () => {
    // A bullet with no boss alive names no killer.
    const meta = lost(fresh(), { how: 'card', by: null }, 0);
    expect(meta.history[0]!.how).toBe('card');
    expect(runHeadline(meta.history[0]!)).toBe('Killed by a thrown card');
    expect(clerkSaysLeft(meta)).toBe(false);
  });

  it('keeps the walk-out, and the clerk who noticed', () => {
    const meta = lost(fresh(), undefined, 3);
    expect(meta.history[0]!.how).toBe('walked');
    expect(runHeadline(meta.history[0]!)).toBe('Walked away');
    expect(clerkSaysLeft(meta)).toBe(true);
  });

  it('claims neither for a record from before this was kept', () => {
    const meta = lost(fresh(), undefined, 3);
    delete meta.history[0]!.how;
    expect(runHeadline(meta.history[0]!)).toBe('Run lost');
    expect(clerkSaysLeft(meta)).toBe(false);
  });
});
