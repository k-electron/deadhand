// One act: six rows of rooms and a boss. Edges between neighbouring rows are built as a monotone
// staircase, so they never cross and every room has a way in and a way out. The staircase takes one
// step at a time, which gives as many rooms two ways on as lines that do not cross allow.
//
// The choices are made by what stands side by side. Rows 0, 2 and 4 are all fights bar an elite, so no
// route through an act has fewer than three; in the rows between, neighbours are different kinds of room.
import { int, pick, shuffle, weighted, type HasRng } from '../shared/rng';
import type { ActMap, MapNode, NodeKind } from '../shared/types';

const ROOM_ROWS = 6;
const BOSS_ROW = ROOM_ROWS;
const LAST_ROW = ROOM_ROWS - 1;
const SHOP_ROW = 3;
/** Past the first, the rows that are fights with an elite beside them. The marked doors stand in these. */
const ELITE_ROWS = [2, 4] as const;

function link(rng: HasRng, from: MapNode[], to: MapNode[]): void {
  const steps = to.length - 1;
  const extra = new Set(shuffle(rng, from.map((_, i) => i)).slice(0, steps % from.length));
  let j = 0;
  from.forEach((n, i) => {
    n.next.push(to[j]!.id);
    for (let k = Math.floor(steps / from.length) + (extra.has(i) ? 1 : 0); k > 0; k--) n.next.push(to[++j]!.id);
  });
}

/** The fewest rooms that put one of them within a step of every room in `from`. */
function cover(from: MapNode[]): Set<number> {
  const got = new Set<number>();
  // The furthest way on is shared with the most later rooms, so this takes as few as possible.
  for (const n of from) if (!n.next.some((id) => got.has(id))) got.add(n.next[n.next.length - 1]!);
  return got;
}

type Palette = readonly (readonly [NodeKind, number])[];
/** What stands in the rows between the fights, besides the shop or rest the row is sure to offer. */
const MIXED: Readonly<Record<number, Palette>> = {
  1: [['fight', 50], ['event', 36], ['shop', 14]],
  [SHOP_ROW]: [['fight', 45], ['event', 30], ['elite', 9], ['treasure', 8], ['rest', 8]],
  [LAST_ROW]: [['fight', 55], ['event', 32], ['shop', 13]],
};

/** Gives a row its kinds: the fixed ones first, then each other room something its neighbours are not. */
function fill(rng: HasRng, row: MapNode[], palette: Palette, fixed: Set<number>, kind: NodeKind, spent: Set<NodeKind>): void {
  const done = new Set<MapNode>();
  for (const n of row) if (fixed.has(n.id)) { n.kind = kind; done.add(n); }
  row.forEach((n, col) => {
    if (done.has(n)) return;
    const beside = [row[col - 1], row[col + 1]].filter((o) => o && done.has(o)).map((o) => o!.kind);
    n.kind = weighted(rng, palette.filter(([k]) => !beside.includes(k) && !spent.has(k)));
    done.add(n);
    // One free reward an act is plenty.
    if (n.kind === 'treasure') spent.add('treasure');
  });
}

/** Turns `count` of a row of fights into elites, never one that is the only way on from somewhere. */
function placeElites(rng: HasRng, row: MapNode[], before: MapNode[], count: number): void {
  const only = new Set(before.filter((n) => n.next.length === 1).map((n) => n.next[0]!));
  let free = row.filter((n) => !only.has(n.id));
  for (let i = 0; i < count && free.length; i++) {
    const n = pick(rng, free);
    n.kind = 'elite';
    // Two elites never stand side by side, so there is a plain table beside each.
    free = free.filter((o) => Math.abs(o.col - n.col) > 1);
  }
}

/** A short floor past the House: every step offers a choice, and there is room to breathe before the boss. */
const CLIMB: readonly (readonly NodeKind[])[] = [['fight', 'elite'], ['shop', 'rest'], ['elite', 'fight', 'event'], ['rest', 'shop']];

export function generateClimb(rng: HasRng): ActMap {
  const nodes: MapNode[] = [];
  const rows = CLIMB.map((kinds, row) => shuffle(rng, [...kinds]).map((kind, col) => {
    const node: MapNode = { id: nodes.length, row, col, kind, next: [] };
    nodes.push(node);
    return node;
  }));
  const boss: MapNode = { id: nodes.length, row: rows.length, col: 0, kind: 'boss', next: [] };
  nodes.push(boss);
  for (let row = 0; row < rows.length - 1; row++) link(rng, rows[row]!, rows[row + 1]!);
  for (const n of rows[rows.length - 1]!) n.next.push(boss.id);
  return { act: 3, rows: rows.length + 1, nodes };
}

export function generateMap(rng: HasRng, act: 1 | 2 | 3, stake: number): ActMap {
  const nodes: MapNode[] = [];
  const rows: MapNode[][] = [];
  for (let row = 0; row < ROOM_ROWS; row++) {
    const width = int(rng, 3, 4);
    rows.push(Array.from({ length: width }, (_, col) => {
      const node: MapNode = { id: nodes.length, row, col, kind: 'fight', next: [] };
      nodes.push(node);
      return node;
    }));
  }
  const boss: MapNode = { id: nodes.length, row: BOSS_ROW, col: 0, kind: 'boss', next: [] };
  nodes.push(boss);
  for (let row = 0; row < LAST_ROW; row++) link(rng, rows[row]!, rows[row + 1]!);
  for (const n of rows[LAST_ROW]!) n.next.push(boss.id);

  const spent = new Set<NodeKind>();
  fill(rng, rows[1]!, MIXED[1]!, new Set(), 'fight', spent);
  fill(rng, rows[SHOP_ROW]!, MIXED[SHOP_ROW]!, cover(rows[SHOP_ROW - 1]!), 'shop', spent);
  fill(rng, rows[LAST_ROW]!, MIXED[LAST_ROW]!, cover(rows[LAST_ROW - 1]!), 'rest', spent);
  for (const row of ELITE_ROWS) placeElites(rng, rows[row]!, rows[row - 1]!, stake >= 5 ? 2 : 1);

  if (!nodes.some((n) => n.kind === 'event')) {
    const spare = rows[1]!.filter((n) => n.kind === 'fight');
    if (spare.length) pick(rng, spare).kind = 'event';
  }
  return { act, rows: ROOM_ROWS + 1, nodes };
}
