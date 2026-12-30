// Regressions from a sweep of the rules.
import { describe, expect, it } from 'vitest';
import { judge } from '../src/run/contracts';
import { EXTRA_DECKS } from '../src/run/decks';
import { rollEvent } from '../src/run/events';
import { rollTrick } from '../src/run/rewards';
import { climb, newRun, openStairs, PERKS, reachable, enterNode, settle } from '../src/run/run';
import { loadMeta, loadRun, saveRun, type StorageLike } from '../src/run/save';
import { viceById } from '../src/run/vices';
import { api, createWorld, step } from '../src/sim/combat';
import { objectiveFor } from '../src/sim/director';
import { scoreHand } from '../src/sim/hands';
import type { Card, FrameInput, MetaState, Rank, RunState, Suit, World } from '../src/shared/types';

const memory = (): StorageLike => {
  const held = new Map<string, string>();
  return { getItem: (k) => held.get(k) ?? null, setItem: (k, v) => { held.set(k, v); }, removeItem: (k) => { held.delete(k); } };
};
const fresh = (): MetaState => loadMeta(memory());
const begin = (seed = 'bugbash', meta = fresh()): RunState => newRun({ character: 'gunslinger', stake: 0, seed, daily: false, meta });
const card = (rank: Rank, suit: Suit, foil: Card['foil'] = null): Card => ({ id: rank * 10 + suit.charCodeAt(0), rank, suit, foil });
const idle: FrameInput = { moveX: 0, moveY: 0, aimX: 0, aimY: 0, dash: false, toggle: [], best: false, clear: false, play: false, discard: false, sort: null };

function room(run: RunState): World {
  const node = enterNode(run, reachable(run)[0]!);
  return createWorld(run, node);
}

describe('a suit that does not score', () => {
  const banned = (viceId: string, played: Card[], suit: Suit, held: Card[] = []) => {
    const run = begin();
    run.vices = [{ id: viceId, n: 0 }];
    const w = room(run);
    w.rule = { id: 'ban', name: '', text: '', t: 9, bannedSuit: suit };
    const bare = scoreHand(played, held, { ...run, vices: [] }, w, false);
    return { bare, with: scoreHand(played, held, run, w, false), run, w };
  };

  it('feeds no vice, not even through a wild card', () => {
    for (const [viceId, suit] of [['gravedigger', 'S'], ['nightstick', 'C'], ['sweetheart', 'H'], ['pawned_ring', 'D']] as const) {
      const r = banned(viceId, [card(9, suit, 'wild')], suit);
      expect([viceId, r.with.chips, r.with.mult, r.with.gold]).toEqual([viceId, r.bare.chips, r.bare.mult, r.bare.gold]);
      viceById(viceId)!.hooks.handPlayed?.(r.w, api, r.with, r.run.vices[0]!);
      expect(r.run.vices[0]!.n).toBe(0);
    }
  });

  it('throws no hearts off a banned Heart', () => {
    for (const foil of [null, 'wild'] as const) {
      const r = banned('heart_on_back', [card(9, 'H', foil)], 'H');
      viceById('heart_on_back')!.hooks.handPlayed!(r.w, api, r.with, r.run.vices[0]!);
      expect(r.w.shots).toHaveLength(0);
    }
  });

  it('is not paid for by Last Call', () => {
    const r = banned('last_call', [card(3, 'S')], 'H', [card(14, 'H', 'lead')]);
    expect(r.with.chips - r.bare.chips).toBe(30);
    expect(r.with.mult).toBe(r.bare.mult);
  });
});

it('keeps House colours in force in a room with an objective', () => {
  const run = begin();
  run.laws = ['colours'];
  run.act = 2;
  const node = run.map.nodes.find((n) => objectiveFor(run, n))!;
  run.nodeId = node.id;
  const w = createWorld(run, node);
  const suit = w.rule!.bannedSuit!;
  for (let i = 0; i < 120; i++) step(w, { ...idle, moveX: i < 60 ? 1 : -1 }, 1 / 60);
  expect(w.rule!.id).toMatch(/^obj:/);
  expect(w.rule!.bannedSuit).toBe(suit);
  expect(w.rule!.text).toContain('do not score here');
});

it('lets a hit the Rabbit’s Foot turns away cost nothing, wherever it sits', () => {
  for (const order of [['grudge', 'hot_streak', 'rabbit_foot'], ['rabbit_foot', 'grudge', 'hot_streak']]) {
    const run = begin();
    run.vices = order.map((id) => ({ id, n: id === 'hot_streak' ? 3 : 0 }));
    const w = room(run);
    expect(api.hurtPlayer(w, 1, 0, 0)).toBe(false);
    expect(run.vices.find((v) => v.id === 'grudge')!.n).toBe(0);
    viceById('hot_streak')!.hooks.roomEnd!(w, run.vices.find((v) => v.id === 'hot_streak')!);
    expect(run.vices.find((v) => v.id === 'hot_streak')!.n).toBe(4);
  }
});

it('never starts a run with less than one health, so a save gives the same run back', () => {
  const meta = fresh();
  meta.rooms = ['bar'];
  meta.drink = 'absinthe';
  meta.unlocked = ['drink:absinthe'];
  meta.mastery.heiress = 100_000;
  const run = newRun({ character: 'heiress', stake: 4, seed: 'low', daily: false, meta, sidegrade: true });
  expect(run.hp).toBe(1);
  const s = memory();
  saveRun(s, run);
  expect(loadRun(s)!.maxHp).toBe(run.maxHp);
});

it('counts what was booked at the House once in the contracts judged past it', () => {
  const meta = fresh();
  meta.totals.played = 30;
  const run = begin('beyond', meta);
  run.act = 3;
  run.stats.roomsCleared = 20;
  run.stats.kills = 100;
  run.tally = { clean: 2, dealer: 1 };
  run.stats.handCounts = { flush: 8 };
  settle(run, meta, true);
  openStairs(run);
  climb(run, 'endless');
  judge({ meta, run, room: null, end: null });
  // Four clean fights, two Dealers and fifteen Flushes are still ahead.
  expect(meta.contracts).not.toContain('untouched');
  expect(meta.contracts).not.toContain('lastdeal');
  expect(meta.progress.untouched).toBe(2);
  expect(meta.progress.lastdeal).toBe(1);
});

it('pays no markers for walking out of the first fight', () => {
  const meta = fresh();
  const run = begin('walk', meta);
  enterNode(run, reachable(run)[0]!);
  expect(settle(run, meta, false).markers).toBe(0);
});

it('tells a different event on each floor past the House', () => {
  const run = begin('floors');
  run.act = 3;
  openStairs(run);
  climb(run, 'endless');
  const seen = [0, 1, 2, 3].map((floor) => {
    run.beyond!.floor = floor;
    run.visited = [run.map.nodes.find((n) => n.row === 2)!.id];
    run.map.nodes.find((n) => n.row === 2)!.kind = 'event';
    return rollEvent(run).id;
  });
  expect(new Set(seen).size).toBe(4);
});

it('offers no Trick for a hand the deck cannot make', () => {
  const offered = (deckId: string, character: 'counter' | 'undertaker', vices: string[] = []) => {
    const run = begin();
    run.deck = EXTRA_DECKS[character].find((d) => d.id === deckId)!.build();
    run.vices = vices.map((id) => ({ id, n: 0 }));
    return new Set(Array.from({ length: 3000 }, () => rollTrick(run)));
  };
  const evens = offered('evens', 'counter');
  expect(['straight', 'straightFlush', 'royal'].filter((h) => evens.has(h as never))).toEqual([]);
  expect(offered('evens', 'counter', ['skeleton_key']).has('straight')).toBe(true);
  const bones = offered('boneyard', 'undertaker');
  expect(bones.has('royal')).toBe(false);
  expect(bones.has('straight')).toBe(true);
});

it('deals Old Flame no vice the deck cannot use', () => {
  const flame = PERKS.find((p) => p.id === 'old_flame')!;
  for (let i = 0; i < 300; i++) {
    const run = newRun({ character: 'gunslinger', stake: 0, seed: 'flame', daily: false, meta: fresh() });
    run.deck = run.deck.filter((c) => c.suit === 'S' && c.rank >= 6);
    run.rng = i;
    flame.apply(run, 1);
    expect(['sweetheart', 'pawned_ring', 'nightstick', 'small_fry']).not.toContain(run.vices[0]!.id);
  }
});
