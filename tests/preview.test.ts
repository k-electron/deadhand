// The number the player is shown is the number that lands.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, createWorld, step } from '../src/sim/combat';
import { TUNING } from '../src/sim/config';
import { director } from '../src/sim/director';
import { enemies } from '../src/sim/enemies';
import { biteDamage, HAND_ORDER, HAND_SPECS, HOLE_BITES } from '../src/sim/hands';
import { heartDamage, HEARTS_THROWN } from '../src/run/vices';
import { describeOffer, newRun } from '../src/run/run';
import { loadMeta } from '../src/run/save';
import type { Card, Foil, FrameInput, GameEvent, HandScore, HandType, Rank, RunState, Suit, World } from '../src/shared/types';

const F = 1 / 60;
const RANKS: Record<string, Rank> = { T: 10, J: 11, Q: 12, K: 13, A: 14 };
const FOILS: Record<string, Foil> = { l: 'loaded', p: 'lead', x: 'glass' };
const cards = (text: string): Card[] =>
  text.split(' ').map((s, i) => ({ id: 900 + i, rank: RANKS[s[0]!] ?? (Number(s[0]) as Rank), suit: s[1] as Suit, foil: s[2] ? FOILS[s[2]]! : null }));

const HANDS: Record<HandType, string> = {
  high: 'AH',
  pair: 'KH KD',
  twoPair: 'JH JD 4H 4D',
  three: '9H 9D 9H',
  straight: '5H 6D 7H 8D 9H',
  flush: '2H 6H 9H JH KH',
  fullHouse: 'QH QD QH 3D 3H',
  four: '7H 7D 7H 7D',
  straightFlush: '5D 6D 7D 8D 9D',
  royal: 'TD JD QD KD AD',
  five: 'AH AD AH AD AH',
};

const idle: FrameInput = {
  moveX: 0, moveY: 0, aimX: 790, aimY: 400, dash: false, toggle: [], best: false, clear: false, play: false, discard: false, sort: null,
};

const start = (vices: string[] = []): RunState => {
  const meta = loadMeta({ getItem: () => null, setItem: () => {}, removeItem: () => {} });
  const run = newRun({ character: 'gunslinger', stake: 0, seed: 'preview', daily: false, meta });
  run.vices = vices.map((id) => ({ id, n: 0 }));
  return run;
};

/** A room holding one thing that stands still and cannot be moved, and no sidearm to muddy the count. */
function range(run: RunState, held: Card[]): World {
  vi.spyOn(director, 'start').mockImplementation(() => {});
  vi.spyOn(director, 'update').mockReturnValue(false);
  vi.spyOn(enemies, 'update').mockImplementation(() => {});
  vi.spyOn(enemies, 'contactDamage').mockReturnValue(0);
  const w = createWorld(run, { id: 1, row: 2, col: 0, kind: 'fight', next: [] });
  w.obstacles = [];
  w.player.stats.gunDamage = 0;
  // Stand still and let the clock run.
  w.player.stats.idleTime = 1;
  const e = api.spawnEnemy(w, 'dealer', 790, 400, { spawnT: 0 });
  e.hp = e.maxHp = 1e9;
  w.hand.cards = held;
  w.hand.selected = held.map((c) => c.id);
  return w;
}

type Hit = Extract<GameEvent, { t: 'hit' }>;

function fire(run: RunState, type: HandType, prepare?: (w: World) => void): { score: HandScore; hits: Hit[] } {
  const w = range(run, cards(HANDS[type]));
  prepare?.(w);
  step(w, idle, F);
  const score = structuredClone(w.hand.preview!);
  step(w, { ...idle, play: true }, F);
  for (let i = 0; i < 10 / F; i++) step(w, idle, F);
  return { score, hits: w.events.filter((e): e is Hit => e.t === 'hit') };
}

afterEach(() => vi.restoreAllMocks());

/** Cards a lone target can dodge part of: a fan of pellets, or four cards whose outer two hunt elsewhere. */
const SPREAD: readonly HandType[] = ['three', 'twoPair'];

describe('the previewed damage', () => {
  it.each(HAND_ORDER)('%s lands exactly what it says on a lone target', (type) => {
    const run = start(['rotgut']);
    run.mods.damageMult = 0.25;
    const { score, hits } = fire(run, type);
    const spec = HAND_SPECS[type];
    expect(score.type).toBe(type);
    expect(score.hit).toBe(Math.round(Math.round(score.chips * score.mult * 1.25) * spec.share));
    const bites = hits.filter((h) => h.damage === biteDamage(h.crit ? score.critHit : score.hit));
    const full = type === 'five' ? hits.filter((h) => !bites.includes(h)) : hits;
    for (const h of full) expect(h.damage).toBe(h.crit ? score.critHit : score.hit);
    if (type === 'five') expect(bites).toHaveLength(HOLE_BITES);
    if (SPREAD.includes(type)) {
      expect(full.length).toBeGreaterThan(0);
      expect(full.length).toBeLessThanOrEqual(spec.hits);
    } else expect(full).toHaveLength(spec.hits);
  });

  it('shows what a crit will do', () => {
    const base = TUNING.score as { baseCrit: number };
    const was = base.baseCrit;
    base.baseCrit = 1;
    try {
      const run = start();
      run.mods.critMult = 0.3;
      const { score, hits } = fire(run, 'pair');
      expect(score.critChance).toBe(1);
      expect(score.critHit).toBe(Math.round(score.hit * 2.3));
      expect(hits.map((h) => h.damage)).toEqual([score.critHit, score.critHit]);
    } finally {
      base.baseCrit = was;
    }
  });

  it('includes foils and scoring vices', () => {
    const run = start(['rotgut', 'knuckles']);
    const w = range(run, cards('9Hl 9Dp'));
    step(w, idle, F);
    expect(w.hand.preview).toMatchObject({ chips: 12 + 18 + 30, mult: 2 + 4 + 5 + 8, hit: Math.round(60 * 19 * 0.7) });
  });

  it('knows what the hearts of Heart on Your Back will do', () => {
    const { score, hits } = fire(start(['heart_on_back']), 'high');
    const hearts = hits.filter((h) => h.damage === heartDamage(score));
    expect(hearts.length).toBeGreaterThan(0);
    expect(hearts.length).toBeLessThanOrEqual(HEARTS_THROWN);
    expect(hits.length).toBe(hearts.length + 1);
  });

  it('states a Trick in damage a hit', () => {
    const run = start();
    const text = describeOffer(run, { kind: 'trick', hand: 'fullHouse' }).text;
    // 54 x 7 and 76 x 9, at 12% a shot.
    expect(text).toContain('45 to 82 a hit, 27 shots');
  });
});

describe('a High Card straight after a High Card', () => {
  const after = (run: RunState, last: HandType): { score: HandScore; hits: Hit[] } => fire(run, 'high', (w) => { w.hand.last = last; });

  it('deals half from act 2, says so before the throw, and lands what it said', () => {
    const run = start();
    const full = after(run, 'pair').score;
    run.act = 2;
    const { score, hits } = after(run, 'high');
    expect(score.repeat).toBe(TUNING.score.repeatHigh);
    expect(score.damage).toBe(Math.round(full.damage * TUNING.score.repeatHigh));
    expect(hits.map((h) => h.damage)).toEqual([score.hit]);
  });

  it('is at full strength in act 1, after any other hand, and with the Needle', () => {
    const run = start();
    expect(after(run, 'high').score.repeat).toBeUndefined();
    run.act = 2;
    expect(after(run, 'pair').score.repeat).toBeUndefined();
    const needle = start(['needle']);
    needle.act = 2;
    expect(after(needle, 'high').score.repeat).toBeUndefined();
  });

  it('remembers what was thrown', () => {
    const run = start();
    run.act = 2;
    const w = range(run, cards('As Ad Kh'));
    const throwOne = (): HandScore => {
      w.hand.selected = [w.hand.cards.at(-1)!.id];
      step(w, idle, F);
      const score = structuredClone(w.hand.preview!);
      step(w, { ...idle, play: true }, F);
      return score;
    };
    expect(throwOne().repeat).toBeUndefined();
    expect(throwOne().repeat).toBe(TUNING.score.repeatHigh);
  });
});
