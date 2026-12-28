// The map is a set of decisions: how often there is one, and how often it is between different things.
import { describe, expect, it } from 'vitest';
import { generateMap } from '../src/run/map';
import type { ActMap, MapNode } from '../src/shared/types';

const SEEDS = 2000;

/** The fewest fights on any way from `n` to the boss. */
function fewestFights(map: ActMap, n: MapNode, memo = new Map<number, number>()): number {
  let got = memo.get(n.id);
  if (got === undefined) {
    const rest = n.next.length ? Math.min(...n.next.map((id) => fewestFights(map, map.nodes[id]!, memo))) : 0;
    memo.set(n.id, (got = rest + (n.kind === 'fight' || n.kind === 'elite' ? 1 : 0)));
  }
  return got;
}

describe('map choices', () => {
  it.each([[1, 0], [2, 0], [3, 0], [1, 5], [2, 5], [3, 5]] as const)('act %i, stake %i: most rooms are a real decision, on every seed fair', (act, stake) => {
    let rooms = 0;
    let forked = 0;
    let differing = 0;
    for (let i = 0; i < SEEDS; i++) {
      const map = generateMap({ rng: (i * 2654435761 + act) >>> 0 }, act, stake);
      for (const n of map.nodes) {
        // The last row only leads to the boss.
        if (n.row >= map.rows - 2) continue;
        const ways = n.next.map((id) => map.nodes[id]!);
        rooms++;
        if (ways.length > 1) forked++;
        if (new Set(ways.map((w) => w.kind)).size > 1) differing++;
        expect(ways.some((w) => w.kind !== 'elite')).toBe(true);
      }
      for (const n of map.nodes.filter((o) => o.row === 0)) expect(fewestFights(map, n)).toBeGreaterThanOrEqual(3);
      expect(map.nodes.filter((o) => o.kind === 'treasure').length).toBeLessThanOrEqual(1);
      // Both rows that hold a marked door still have a plain table to hang it on.
      for (const row of [2, 4]) expect(map.nodes.some((o) => o.row === row && o.kind === 'fight')).toBe(true);
    }
    expect(forked / rooms).toBeGreaterThanOrEqual(0.6);
    expect(differing / rooms).toBeGreaterThanOrEqual(0.5);
  });
});
