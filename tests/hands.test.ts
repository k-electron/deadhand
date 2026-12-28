import { describe, expect, it } from 'vitest';
import { bestHand, evaluate, HAND_ORDER, HAND_SPECS, scoreHand, type HandRules } from '../src/sim/hands';
import type { Card, Foil, HandType, Rank, RunState, Suit, World } from '../src/shared/types';

const RANKS: Record<string, Rank> = { '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9, T: 10, J: 11, Q: 12, K: 13, A: 14 };
const FOILS: Record<string, Foil> = { g: 'gilded', l: 'loaded', p: 'lead', w: 'wild', x: 'glass', h: 'ghost' };

/** "AS KHw": rank, suit, optional foil letter. */
const cards = (text: string): Card[] =>
  text.split(' ').map((s, i) => ({ id: i + 1, rank: RANKS[s[0]!]!, suit: s[1] as Suit, foil: s[2] ? FOILS[s[2]]! : null }));

const run = (): RunState => ({
  version: 3, door: null, aces: [], beyond: null, laws: [], weekly: null, sidearm: 'peacemaker', deckId: 'standard', sidegrade: false, drink: null, grip: null, locked: [], tally: {}, done: [], seed: 't', rng: 1, daily: false, character: 'gunslinger', stake: 0, act: 1,
  map: { act: 1, rows: 6, nodes: [] }, nodeId: null, visited: [], hp: 6, maxHp: 6, blood: 0, gold: 0,
  deck: [], nextCardId: 100, vices: [], viceSlots: 6,
  handLevels: Object.fromEntries(HAND_ORDER.map((h) => [h, 1])) as Record<HandType, number>,
  mods: {}, removalsBought: 0,
  stats: { kills: 0, handsPlayed: 0, bestHit: 0, goldEarned: 0, damageTaken: 0, roomsCleared: 0, worldTime: 0, realTime: 0, handCounts: {} },
});

describe('evaluate', () => {
  const table: [string, HandType, number, HandRules?][] = [
    ['KS', 'high', 1],
    ['2S 9H KD', 'high', 1],
    ['9S 9H 2D KC 4S', 'pair', 2],
    ['9S 9H 4D 4C KS', 'twoPair', 4],
    ['7S 7H 7D 2C KS', 'three', 3],
    ['5S 6H 7D 8C 9S', 'straight', 5],
    ['AS 2H 3D 4C 5S', 'straight', 5],
    ['TS JH QD KC AS', 'straight', 5],
    ['QS KH AD 2C 3S', 'high', 1],
    ['2H 5H 7H 9H KH', 'flush', 5],
    ['2H 5Sw 7H 9H KH', 'flush', 5],
    ['7S 7H 7D 2C 2S', 'fullHouse', 5],
    ['7S 7H 7D 7C 2S', 'four', 4],
    ['5S 6S 7S 8S 9S', 'straightFlush', 5],
    ['AH 2H 3H 4H 5H', 'straightFlush', 5],
    ['TD JD QD KD AD', 'royal', 5],
    ['7S 7H 7D 7C 7S', 'five', 5],
    ['2H 5H 7H 9H', 'high', 1],
    ['2H 5H 7H 9H KS', 'flush', 4, { shortFlush: true }],
    ['5S 6H 7D 8C KS', 'straight', 4, { shortStraight: true }],
    ['AS 2H 3D 4C', 'straight', 4, { shortStraight: true }],
    ['3S 5H 6D 8C 9S', 'straight', 5, { gapStraight: true }],
    ['3S 6H 7D 8C 9S', 'high', 1, { gapStraight: true }],
    ['2H 5D 7H 9D KH', 'flush', 5, { twinSuits: true }],
    ['2S 5C 7S 9C KH', 'high', 1, { twinSuits: true }],
    // A short straight flush needs both rules to loosen, in the same suit.
    ['5S 6S 7S 8S', 'straightFlush', 4, { shortFlush: true, shortStraight: true }],
    ['5S 6S 7S 8S', 'flush', 4, { shortFlush: true }],
  ];
  it.each(table)('%s is %s', (text, type, scoring, rules) => {
    const got = evaluate(cards(text), rules);
    expect(got.type).toBe(type);
    expect(got.scoring).toHaveLength(scoring);
  });
});

describe('scoreHand', () => {
  const score = (text: string, r = run(), world: World | null = null, live = false) =>
    scoreHand(cards(text), [], r, world, live);

  it('adds chips only for scoring cards', () => {
    const s = score('KS KH AD 2C 3S');
    expect(s).toMatchObject({ type: 'pair', chips: HAND_SPECS.pair.chips + 20, mult: 2, damage: 64 });
  });

  it('counts an ace as 11 and applies Trick levels', () => {
    const r = run();
    r.handLevels.high = 3;
    const { chips, mult, levelChips, levelMult } = HAND_SPECS.high;
    expect(score('AS', r)).toMatchObject({ chips: chips + 2 * levelChips + 11, mult: mult + 2 * levelMult });
  });

  it('applies suits and foils of scoring cards', () => {
    expect(score('9S 9C')).toMatchObject({ burn: true });
    expect(score('9S 9C').critChance).toBeGreaterThan(score('9H 9D').critChance);
    expect(score('9H 9D')).toMatchObject({ blood: 1, gold: 1, burn: false });
    expect(score('9Sp 9Sl')).toMatchObject({ chips: 12 + 18 + 30, mult: 6 });
    expect(score('9Sx 9Sg')).toMatchObject({ mult: 4, gold: 3 });
    expect(score('9Sp 2Sl')).toMatchObject({ type: 'high', mult: 1 });
    expect(score('9Sw')).toMatchObject({ blood: 1, gold: 1, burn: true });
  });

  it('gives a banned suit no chips or suit effect', () => {
    const world = { rule: { id: 'r', name: 'R', text: '', t: 9, bannedSuit: 'H' }, player: { stats: { damageMult: 2, areaMult: 1 } } } as World;
    const s = score('9H 9S', run(), world);
    expect(s).toMatchObject({ chips: 12 + 9, blood: 0, damage: (12 + 9) * 2 * 2 });
  });

  it('shatters glass only on a live hand, about one time in four', () => {
    const r = run();
    let shattered = 0;
    for (let i = 0; i < 400; i++) {
      expect(score('9Sx', r).shattered).toEqual([]);
      shattered += score('9Sx', r, null, true).shattered.length;
    }
    expect(shattered).toBeGreaterThan(60);
    expect(shattered).toBeLessThan(140);
  });
});

describe('bestHand', () => {
  const nine = cards('2H 5H 7H 9H KH KS KD 3C 4C');

  it('picks the most damaging cards and nothing extra', () => {
    expect(bestHand(nine, run(), null).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5]);
    expect(bestHand(cards('2S 9H'), run(), null)).toEqual([2]);
  });

  it('avoids a banned hand', () => {
    const world = { rule: { id: 'r', name: 'R', text: '', t: 9, bannedHand: 'flush' }, player: { stats: { damageMult: 1, areaMult: 1, critMult: 2 } } } as World;
    const ids = bestHand(nine, run(), world);
    expect(evaluate(nine.filter((c) => ids.includes(c.id))).type).toBe('three');
  });

  it('is fast on a full hand with a full row of vices', () => {
    const r = run();
    r.vices = ['rotgut', 'razor', 'deep_pockets', 'last_call', 'gravedigger', 'two_faced'].map((id) => ({ id, n: 0 }));
    bestHand(nine, r, null);
    const start = performance.now();
    for (let i = 0; i < 100; i++) bestHand(nine, r, null);
    // The target is 3ms; the slack keeps a busy machine from failing the suite.
    expect((performance.now() - start) / 100).toBeLessThan(10);
  });
});
