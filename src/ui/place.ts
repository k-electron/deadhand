// Where to put a few words about a thing, worked out from the thing's own box. No DOM here, so it can be tested.

export interface Box { left: number; top: number; right: number; bottom: number }
export type Side = 'above' | 'below' | 'left' | 'right';

export interface Placed {
  side: Side;
  left: number;
  top: number;
  /** How far along the edge facing the target its pointer sits, from that edge's left or top. */
  arrow: number;
}

/** Buttons this close to the target are its neighbours, which it must not hide while any other side will do. */
const NEXT_TO = 16;
/** Kept between the pointer and a corner. */
const CORNER = 12;

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const area = (a: Box, b: Box): number =>
  Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
const apart = (a: Box, b: Box): number =>
  Math.hypot(Math.max(0, a.left - b.right, b.left - a.right), Math.max(0, a.top - b.bottom, b.top - a.bottom));

/**
 * A `width` by `height` note beside `target`, inside `bounds`. The first side in `order` that stays on screen and
 * hides none of `others` wins; failing that, the one that hides least, neighbours of the target counting most.
 * With `keep`, the note may also stand beside `keep.read` (the sentence the target is in), which it hides only when
 * there is nowhere else on screen, and it would rather not hide `keep.spare`. Its pointer still aims at the target.
 */
export function place(
  target: Box, width: number, height: number, bounds: Box, others: readonly Box[] = [],
  order: readonly Side[] = ['above', 'below', 'right', 'left'], gap = 10,
  keep?: { read: Box; spare?: readonly Box[] },
): Placed {
  const midX = (target.left + target.right) / 2;
  const midY = (target.top + target.bottom) / 2;
  const across = (): number => clamp(midX - width / 2, bounds.left, bounds.right - width);
  const down = (): number => clamp(midY - height / 2, bounds.top, bounds.bottom - height);
  let best: Placed | null = null;
  let least = Infinity;
  const anchors: Box[] = [target];
  if (keep) {
    anchors.push({
      left: Math.min(target.left, keep.read.left), top: Math.min(target.top, keep.read.top),
      right: Math.max(target.right, keep.read.right), bottom: Math.max(target.bottom, keep.read.bottom),
    });
  }
  for (const [side, from] of anchors.flatMap((a) => order.map((s) => [s, a] as const))) {
    const left = side === 'left' ? from.left - gap - width : side === 'right' ? from.right + gap : across();
    const top = side === 'above' ? from.top - gap - height : side === 'below' ? from.bottom + gap : down();
    const box: Box = { left, top, right: left + width, bottom: top + height };
    const over = Math.max(0, bounds.left - left) + Math.max(0, box.right - bounds.right)
      + Math.max(0, bounds.top - top) + Math.max(0, box.bottom - bounds.bottom);
    let cost = over > 0.5 ? 1e12 + over : 0;
    if (keep) {
      const lost = area(box, keep.read);
      if (lost > 0) cost += 1e9 + lost * 100;
      for (const face of keep.spare ?? []) cost += area(box, face) * 3;
    }
    for (const other of others) {
      const hidden = area(box, other);
      if (hidden > 0) cost += apart(other, target) <= NEXT_TO ? 1e7 + hidden * 100 : hidden;
    }
    if (cost >= least) continue;
    least = cost;
    const along = side === 'above' || side === 'below' ? midX - left : midY - top;
    const length = side === 'above' || side === 'below' ? width : height;
    best = { side, left, top, arrow: clamp(along, CORNER, length - CORNER) };
  }
  const found = best!;
  // Nowhere at all on screen (a note taller than the window): what can be read matters more than where it points.
  if (least >= 1e12) {
    found.left = clamp(found.left, bounds.left, Math.max(bounds.left, bounds.right - width));
    found.top = clamp(found.top, bounds.top, Math.max(bounds.top, bounds.bottom - height));
  }
  return found;
}

/** Where a box that points at nothing can go: a spot that lies on nothing, the right-hand side first, then the left and the middle. */
export function clear(width: number, height: number, bounds: Box, taken: readonly Box[]): { left: number; top: number; free: boolean } {
  const lefts = [bounds.right - width, bounds.left, (bounds.left + bounds.right - width) / 2];
  for (let left = bounds.right - width - 24; left > bounds.left; left -= 24) lefts.push(left);
  const last = Math.max(bounds.top, bounds.bottom - height);
  // From just under a screen's heading downwards, then the strip above that.
  const under = Math.min(bounds.top + 56, last);
  let best = { left: lefts[0]!, top: under, free: false };
  let least = Infinity;
  const tops: number[] = [];
  for (let step = 0; step <= last - bounds.top; step += 12) tops.push(under + step > last ? under + step - (last - bounds.top) : under + step);
  // Those steps can straddle a gap only just tall enough, so then try hard under and over each thing.
  tops.push(...taken.flatMap((t) => [t.bottom, t.top - height]).filter((top) => top <= last));
  for (const top of tops) {
    if (top < bounds.top) continue;
    for (const left of lefts) {
      const box = { left, top, right: left + width, bottom: top + height };
      const cost = taken.reduce((sum, other) => sum + area(box, other), 0);
      if (cost < least) {
        least = cost;
        best = { left, top, free: !cost };
        if (!cost) return best;
      }
    }
  }
  return best;
}

/**
 * How many columns to lay `count` things in when `fit` of them would go across: as few rows as will hold them,
 * filled as evenly as that allows. One column fewer where that saves leaving a single thing on its own; where it
 * would not (seven things, three across), the last one is left for the style sheet to centre.
 */
export function columns(count: number, fit: number): number {
  if (count <= 1) return 1;
  const most = Math.max(1, Math.min(fit, count));
  const cols = Math.ceil(count / Math.ceil(count / most));
  for (let fewer = cols; fewer >= 2; fewer--) if (count % fewer !== 1) return fewer;
  return cols;
}
