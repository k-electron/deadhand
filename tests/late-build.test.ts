import { describe, expect, it } from 'vitest';
import { applyOffer, completeNode, moveVice, newRun, playerStats, resolvePick, rest, restOptions, rollRewards, sellVice } from '../src/run/run';
import { loadMeta, loadRun, saveRun, type StorageLike } from '../src/run/save';
import { ADDS_MULT, orderMatters, TIMES_MULT, VICES, viceById } from '../src/run/vices';
import type { ScoreCtx } from '../src/sim/api';
import { bestHand, biteDamage, HAND_ORDER, HAND_SPECS, HOLE_BITES, scoreHand } from '../src/sim/hands';
import type { Card, MapNode, Rank, RunState, Suit, World } from '../src/shared/types';

const card = (rank: Rank, suit: Suit = 'S', foil: Card['foil'] = null): Card => ({ id: rank * 10 + suit.charCodeAt(0), rank, suit, foil });

function memory(): StorageLike {
  const data = new Map<string, string>();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
}

function makeRun(...viceIds: string[]): RunState {
  const run = newRun({ character: 'gunslinger', stake: 0, seed: 'late', daily: false, meta: loadMeta(memory()) });
  for (const viceId of viceIds) expect(applyOffer(run, { kind: 'vice', viceId }).ok).toBe(true);
  return run;
}

const node = (run: RunState, kind: MapNode['kind']): MapNode => ({ ...run.map.nodes[0]!, kind });

describe('the order of vices', () => {
  /** Calls a score hook in every sort of moment it could care about, at a given mult. */
  function moments(id: string, mult: number): number[] {
    const hook = viceById(id)!.hooks.score!;
    const out: number[] = [];
    const scoring = [card(14, 'S'), card(14, 'H'), card(8, 'C'), card(8, 'D'), card(5, 'S')];
    for (const type of HAND_ORDER) for (let bits = 0; bits < 32; bits++) {
      const run = makeRun();
      run.gold = 200;
      const moving = bits & 1 ? 100 : 0;
      const world = {
        run, time: 10, goldEarned: 0, arena: { w: 1280, h: 800 }, bullets: [],
        player: { x: bits & 2 ? 20 : 640, y: 400, r: 13, vx: moving, vy: 0, hp: 1, maxHp: 5, blood: 4, stats: playerStats(run) },
        enemies: bits & 4 ? [{ x: 700, y: 400, r: 14, dead: false, spawnT: 0 }] : [],
      } as unknown as World;
      const c: ScoreCtx = {
        type, played: bits & 8 ? scoring : scoring.slice(0, 2), held: [card(13, 'D', bits & 16 ? 'glass' : null)], scoring,
        world, live: false, chips: 100, mult, critChance: 0, area: 1, knockback: 1, burn: false, gold: 0, blood: 0, repeat: 1,
      };
      hook(c, { n: bits & 16 ? HAND_ORDER.indexOf(type) + 1 : 40 });
      out.push(c.mult);
    }
    return out;
  }

  it('knows which vices add to the mult and which multiply it', () => {
    for (const v of VICES) {
      if (!v.hooks.score) {
        expect(ADDS_MULT.has(v.id) || TIMES_MULT.has(v.id), v.id).toBe(false);
        continue;
      }
      const from0 = moments(v.id, 0);
      const from1000 = moments(v.id, 1000);
      // Adding shows from nothing; multiplying shows as more than the thousand that went in coming out.
      expect(from0.some((m) => m > 0), v.id).toBe(ADDS_MULT.has(v.id));
      expect(from1000.some((m, i) => m - from0[i]! !== 1000), v.id).toBe(TIMES_MULT.has(v.id) || v.id === 'last_call');
    }
  });

  it('only matters with an addition and a multiplication held', () => {
    expect(orderMatters(makeRun())).toBe(false);
    expect(orderMatters(makeRun('rotgut', 'knuckles'))).toBe(false);
    expect(orderMatters(makeRun('borrowed_time', 'grudge', 'skim'))).toBe(false);
    expect(orderMatters(makeRun('borrowed_time', 'rotgut'))).toBe(true);
    const last = makeRun('last_call', 'rotgut');
    expect(orderMatters(last)).toBe(false);
    last.deck[0]!.foil = 'glass';
    expect(orderMatters(last)).toBe(true);
  });

  it('changes the score, and the preview agrees with the hand played', () => {
    const run = makeRun('borrowed_time', 'rotgut');
    const pair = [card(9, 'S'), card(9, 'H')];
    const before = scoreHand(pair, [], run, null, false);
    expect(before.mult).toBe(2 * 2.5 + 5);
    expect(moveVice(run, 1, -1)).toBe(true);
    const after = scoreHand(pair, [], run, null, false);
    expect(after.mult).toBe((2 + 5) * 2.5);
    expect(scoreHand(pair, [], run, null, true).damage).toBe(after.damage);
    expect(bestHand(pair, run, null)).toEqual(pair.map((c) => c.id));
  });

  it('keeps each vice’s counter with it, and sells the one now in that place', () => {
    const run = makeRun('body_count', 'rotgut', 'knuckles');
    run.vices[0]!.n = 17;
    expect(moveVice(run, 0, -1)).toBe(false);
    expect(moveVice(run, 2, 1)).toBe(false);
    expect(moveVice(run, 0, 1)).toBe(true);
    expect(run.vices.map((v) => [v.id, v.n])).toEqual([['rotgut', 0], ['body_count', 17], ['knuckles', 0]]);
    const storage = memory();
    saveRun(storage, run);
    expect(loadRun(storage)!.vices).toEqual(run.vices);
    sellVice(run, 0);
    expect(run.vices.map((v) => v.id)).toEqual(['body_count', 'knuckles']);
  });
});

describe('the seventh slot', () => {
  it('comes from the act 2 boss, once, and the boss’s own vice can go in it', () => {
    const run = makeRun('rotgut', 'knuckles', 'razor', 'skim', 'getaway', 'full_tilt');
    rollRewards(run, node(run, 'boss'));
    expect(run.viceSlots).toBe(6);
    run.act = 2;
    rollRewards(run, node(run, 'elite'));
    expect(run.viceSlots).toBe(6);
    rollRewards(run, node(run, 'boss'));
    rollRewards(run, node(run, 'boss'));
    expect(run.viceSlots).toBe(7);
    expect(applyOffer(run, { kind: 'vice', viceId: 'short_stack' }).ok).toBe(true);
  });

  it('is kept by the save, and a run saved past that boss before there was a seventh gets it', () => {
    const storage = memory();
    const run = makeRun();
    run.act = 3;
    run.map.act = 3;
    rollRewards(run, node(run, 'boss'));
    expect(run.viceSlots).toBe(6);
    saveRun(storage, run);
    expect(loadRun(storage)!.viceSlots).toBe(7);
    run.viceSlots = 7;
    for (const v of VICES.slice(0, 7)) applyOffer(run, { kind: 'vice', viceId: v.id });
    saveRun(storage, run);
    expect(loadRun(storage)!.vices.length).toBe(7);
  });
});

describe('a run saved on the act 2 boss’s reward by the version before', () => {
  it('has seven slots when it reaches act 3', () => {
    const run = makeRun();
    run.act = 2;
    run.map.act = 2;
    run.nodeId = node(run, 'boss').id;
    run.map.nodes.find((n) => n.id === run.nodeId)!.kind = 'boss';
    expect(run.viceSlots).toBe(6);
    expect(completeNode(run)).toBe('nextAct');
    expect(run.viceSlots).toBe(7);
  });
});

describe('copying a card', () => {
  it('is a fourth thing a rest room offers from act 2, beside the others', () => {
    const run = makeRun();
    expect(restOptions(run).map((o) => o.label)).toHaveLength(3);
    run.act = 2;
    run.map.act = 2;
    run.hp = 1;
    expect(restOptions(run).map((o) => o.label)).toEqual(['Sleep it off', 'Burn a card', 'Touch up a card', 'Copy a card']);
    const out = rest(run, 3);
    expect(out.pick).toEqual({ action: 'duplicate', count: 1 });
    expect(run.hp).toBe(1);
    const source = run.deck[0]!;
    source.foil = 'glass';
    const size = run.deck.length;
    resolvePick(run, out.pick!, source.id);
    const copy = run.deck.at(-1)!;
    expect(run.deck).toHaveLength(size + 1);
    expect(copy).toEqual({ ...source, id: copy.id });
    expect(copy.id).not.toBe(source.id);
    const storage = memory();
    saveRun(storage, run);
    expect(loadRun(storage)!.deck).toEqual(run.deck);
  });
});

describe('vices that grow with the run', () => {
  const faces = [card(12, 'D'), card(12, 'H')];
  const world = (run: RunState) => ({ run, player: { hp: 4, stats: playerStats(run) } }) as unknown as World;

  it('pays Court Bribe by the act, and nothing extra in the first', () => {
    const run = makeRun('court_bribe');
    const chips = () => scoreHand(faces, [], run, world(run), false).chips;
    const bare = scoreHand(faces, [], makeRun(), null, false).chips;
    expect(chips()).toBe(bare + 60);
    run.act = 3;
    expect(chips()).toBe(bare + 180);
  });

  it('gives Sweetheart Deal mult for the health you have, only with a Heart scoring', () => {
    const run = makeRun('sweetheart');
    expect(scoreHand(faces, [], run, world(run), false).mult).toBe(2 + 4);
    expect(scoreHand([card(9, 'S'), card(9, 'C')], [], run, world(run), false).mult).toBe(2);
  });

  it('grows Pawned Ring with each Diamond played, to a limit, and Body Count no further than +40', () => {
    const run = makeRun('pawned_ring', 'body_count');
    const [ring, count] = run.vices as [RunState['vices'][number], RunState['vices'][number]];
    const before = scoreHand(faces, [], run, null, false);
    viceById('pawned_ring')!.hooks.handPlayed!(world(run), {} as never, before, ring);
    expect(ring.n).toBe(1);
    expect(scoreHand(faces, [], run, null, false).chips).toBe(before.chips + 1);
    // A Diamond the House has banned scores nothing, so it adds nothing.
    viceById('pawned_ring')!.hooks.handPlayed!({ ...world(run), rule: { bannedSuit: 'D' } } as never, {} as never, before, ring);
    expect(ring.n).toBe(1);
    ring.n = 80;
    viceById('pawned_ring')!.hooks.handPlayed!(world(run), {} as never, before, ring);
    expect(ring.n).toBe(80);
    count.n = 5000;
    expect(scoreHand(faces, [], run, null, false).mult).toBe(2 + 40);
  });

  it('keeps a Straight Flush over a Full House, and under a Royal and five of a kind, hit for hit counted', () => {
    const run = makeRun();
    const total = (cards: Card[]) => {
      const s = scoreHand(cards, [], run, null, false);
      const spec = HAND_SPECS[s.type];
      return s.hit * spec.hits + (s.type === 'five' ? biteDamage(s.hit) * HOLE_BITES : 0);
    };
    const d = (ranks: Rank[]) => ranks.map((r) => card(r, 'D'));
    const straightFlush = total(d([5, 6, 7, 8, 9]));
    expect(straightFlush).toBeGreaterThan(1.4 * total([card(12, 'H'), card(12, 'D'), card(12, 'C'), card(3, 'S'), card(3, 'H')]));
    expect(total(d([10, 11, 12, 13, 14]))).toBeGreaterThan(straightFlush);
    expect(total([card(9, 'H'), card(9, 'D'), card(9, 'C'), card(9, 'S'), { ...card(9, 'H'), id: 1 }])).toBeGreaterThan(straightFlush);
  });
});
