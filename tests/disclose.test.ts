// What a player is told on the way in: only true things, and nothing they cannot use yet.
import { describe, expect, it } from 'vitest';
import { loadMeta, type StorageLike } from '../src/run/save';
import { characterHint, doorSighted, emptyHandText, newcomer, stepHint, weeklyOpen, worthShowing, WEEKLY_AFTER, type HintContext, type Step } from '../src/ui/disclose';
import type { CharacterId } from '../src/shared/types';

const memory = (): StorageLike => {
  const data = new Map<string, string>();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
};
const fresh = () => loadMeta(memory());

const context = (patch: Partial<HintContext>): HintContext => ({
  character: 'gunslinger', held: 8, device: 'keys', drag: 'on the left',
  move: 'WASD', prev: 'LB', next: 'RB', toggle: 'A', best: 'E', play: 'F', dash: 'Space', mouse: true, ...patch,
});
const DEVICES = ['keys', 'pad', 'touch'] as const;
const EVERY: CharacterId[] = ['gunslinger', 'counter', 'widow', 'cheat', 'undertaker', 'heiress'];

describe('first-fight hints', () => {
  it('never says moving deals cards while the hand is the full one a fight opens with', () => {
    for (const character of EVERY) for (const device of DEVICES) {
      expect(stepHint('move', context({ character, device }))).not.toMatch(/card|deal|draw/i);
    }
  });

  it('never tells the Undertaker that moving is how he gets cards', () => {
    for (const device of DEVICES) for (const held of [0, 3, 8]) for (const step of ['move', 'pick', 'play', 'deal', 'dash'] as Step[]) {
      expect(stepHint(step, context({ character: 'undertaker', device, held }))).not.toMatch(/mov\w+ deals|move to draw/i);
    }
    expect(stepHint('deal', context({ character: 'undertaker' }))).toMatch(/kills draw/i);
    expect(emptyHandText('undertaker', 'other')).toMatch(/kills/i);
    expect(emptyHandText('gunslinger', 'other')).toMatch(/move/i);
  });

  it('does not ask for a pick from an empty hand', () => {
    expect(stepHint('pick', context({ held: 0 }))).toMatch(/^No cards/);
  });

  it('tells the two with other rules theirs, with the price a hit costs now', () => {
    expect(characterHint('heiress', 60)).toContain('60 gold');
    expect(characterHint('undertaker', 0)).toMatch(/kill/i);
    expect(characterHint('gunslinger', 0)).toBeNull();
  });
});

describe('what a new player is shown', () => {
  it('keeps the weekly table shut until a few runs have ended', () => {
    const meta = fresh();
    expect(weeklyOpen(meta)).toBe(false);
    expect(weeklyOpen({ ...meta, runs: WEEKLY_AFTER - 1 })).toBe(false);
    expect(weeklyOpen({ ...meta, runs: WEEKLY_AFTER })).toBe(true);
    // A table already sat at stays open, whatever the count says.
    expect(weeklyOpen({ ...meta, weekly: { '2026-W53': { won: false, rooms: 2, seconds: 30 } } })).toBe(true);
  });

  it('draws a meter or a rack once it holds something, or once a run has ended', () => {
    const meta = fresh();
    expect(newcomer(meta)).toBe(true);
    expect(worthShowing(meta, new Set(), 'blood', false)).toBe(false);
    expect(worthShowing(meta, new Set(), 'blood', true)).toBe(true);
    expect(worthShowing(meta, new Set(['blood']), 'blood', false)).toBe(true);
    expect(worthShowing({ ...meta, runs: 1 }, new Set(), 'blood', false)).toBe(true);
  });
});

describe('marked doors on a first run', () => {
  it('stay on the map once one has been a step away, though the walk has gone past it', () => {
    const node = (id: number, next: number[]) => ({ id, row: id, col: 0, kind: 'fight' as const, next });
    const map = { act: 1 as const, rows: 4, nodes: [node(0, [1]), node(1, [2, 3]), node(2, []), node(3, [])] };
    expect(doorSighted({ map, visited: [0] }, [2])).toBe(false);
    expect(doorSighted({ map, visited: [0, 1] }, [2])).toBe(true);
    expect(doorSighted({ map, visited: [0, 1, 3] }, [2])).toBe(true);
  });
});
