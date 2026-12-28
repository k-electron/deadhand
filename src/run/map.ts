// One act: six rows of rooms and a boss. Edges between neighbouring rows are built as a monotone
// staircase, so they never cross and every room has a way in and a way out.
import { chance, int, pick, random, shuffle, weighted, type HasRng } from '../shared/rng';
import type { ActMap, MapNode, NodeKind } from '../shared/types';

const ROOM_ROWS = 6;
const BOSS_ROW = ROOM_ROWS;
const SHOP_ROW = 3;
const LAST_ROW = ROOM_ROWS - 1;

function link(rng: HasRng, from: MapNode[], to: MapNode[]): void {
  let i = 0;
  let j = 0;
  const a = from.length - 1;
  const b = to.length - 1;
  from[0]!.next.push(to[0]!.id);
  while (i < a || j < b) {
    const skew = i / a - j / b;
    if (i < a && j < b && (Math.abs(skew) > 0.34 ? false : chance(rng, 0.55))) {
      i++;
      j++;
    } else if (j >= b || (i < a && (skew < 0 || (skew === 0 && random(rng) < 0.5)))) i++;
    else j++;
    from[i]!.next.push(to[j]!.id);
  }
}

/** Every room in these rows is a fight, so no route through an act has fewer than three. */
const COMBAT_ROWS: readonly number[] = [0, 2, 4];

function roomKind(rng: HasRng, row: number, stake: number): NodeKind {
  const elite: [NodeKind, number] = ['elite', stake >= 5 ? 28 : 14];
  if (row === 0) return 'fight';
  if (COMBAT_ROWS.includes(row)) return weighted(rng, [['fight', 80], elite]);
  const weights: [NodeKind, number][] = [['fight', 62], ['event', 24]];
  if (row === 1 || row === LAST_ROW) weights.push(['shop', 7]);
  if (row === SHOP_ROW) weights.push(elite, ['treasure', 9], ['rest', 7]);
  return weighted(rng, weights);
}

/** Makes sure every room in `from` has at least one exit of the given kind. */
function cover(nodes: MapNode[], from: MapNode[], kind: NodeKind): void {
  for (const n of from) {
    if (n.next.some((id) => nodes[id]!.kind === kind)) continue;
    // The furthest exit is shared with the most later rooms, so this converts as few as possible.
    nodes[n.next[n.next.length - 1]!]!.kind = kind;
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
      const node: MapNode = { id: nodes.length, row, col, kind: roomKind(rng, row, stake), next: [] };
      nodes.push(node);
      return node;
    }));
  }
  const boss: MapNode = { id: nodes.length, row: BOSS_ROW, col: 0, kind: 'boss', next: [] };
  nodes.push(boss);
  for (let row = 0; row < LAST_ROW; row++) link(rng, rows[row]!, rows[row + 1]!);
  for (const n of rows[LAST_ROW]!) n.next.push(boss.id);

  cover(nodes, rows[SHOP_ROW - 1]!, 'shop');
  cover(nodes, rows[LAST_ROW - 1]!, 'rest');

  const wantElites = stake >= 5 ? 3 : 1;
  const middle = shuffle(rng, rows.slice(2, LAST_ROW).flat());
  let elites = middle.filter((n) => n.kind === 'elite').length;
  for (const n of middle) {
    if (elites >= wantElites) break;
    if (n.kind === 'fight' || n.kind === 'event' || n.kind === 'treasure') {
      n.kind = 'elite';
      elites++;
    }
  }
  if (!nodes.some((n) => n.kind === 'event')) {
    const spare = rows[1]!.filter((n) => n.kind === 'fight');
    if (spare.length) pick(rng, spare).kind = 'event';
  }
  return { act, rows: ROOM_ROWS + 1, nodes };
}
