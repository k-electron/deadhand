// What the mark that says who hit you reads, and where on the screen its parts can go. No drawing, so it can be tested.
import type { HitKind, Source } from '../shared/types';
import { ENEMY_INFO } from '../sim/enemies';
import { hudCorners, hudInsets } from './camera';

export interface Box { x: number; y: number; w: number; h: number }
export interface Point { x: number; y: number }

/** Real seconds the mark stays up, the end of it spent fading. */
export const MARK_S = 1.1;
const FADE_S = 0.3;
export const markAlpha = (age: number): number => Math.max(0, Math.min(1, (MARK_S - age) / FADE_S));

/** Who, and by what. A body needs no word: the mark is round the thing touching you. */
export function blameText(how: HitKind, kind: Source['kind']): string {
  const { name } = ENEMY_INFO[kind];
  return how === 'touch' ? name : `${name}, ${how !== 'blast' ? 'shot' : kind === 'pitboss' ? 'chip' : 'blast'}`;
}

/** What the HUD draws over the table, as screen boxes: nothing of the mark can be read under these. */
export function hudBoxes(w: number, h: number): Box[] {
  const { meters, bar } = hudCorners(w, h);
  const { top, bottom } = hudInsets(w, h);
  // A portrait screen stacks its HUD right across the top and bottom.
  if (h > w) return [{ x: 0, y: 0, w, h: top }, { x: 0, y: h - bottom, w, h: bottom }];
  const wide = h < 500 ? Math.min(320, w / 2 - 150) : 230;
  const corners: Box[] = [
    { x: 0, y: 0, w: meters.w - 60, h: meters.h + 14 },
    { x: w - 140, y: 0, w: 140, h: 60 },
    // The wave or objective badge, or a boss's bar, which a phone held sideways stretches wide; toasts drop below it.
    { x: w / 2 - wide, y: 0, w: wide * 2, h: Math.max(60, bar) },
    { x: w / 2 - 120, y: 0, w: 240, h: 94 },
  ];
  // A phone held sideways: thumb stick and deck on the left, the hand in the middle, the buttons on the right.
  if (h < 500) return [...corners, { x: 0, y: h - 200, w: 132, h: 200 }, { x: w / 2 - 250, y: h - 100, w: 500, h: 100 }, { x: w - 170, y: h - 155, w: 170, h: 155 }];
  return [...corners, { x: 0, y: h - bottom, w, h: bottom }];
}

const overlap = (ax: number, ay: number, aw: number, ah: number, b: Box): number =>
  Math.max(0, Math.min(ax + aw, b.x + b.w) - Math.max(ax, b.x)) * Math.max(0, Math.min(ay + ah, b.y + b.h) - Math.max(ay, b.y));

/** Whether a point, with `pad` of room round it, is on the screen and clear of the HUD. */
export function inView(x: number, y: number, pad: number, w: number, h: number, hud: readonly Box[]): boolean {
  if (x < pad || y < pad || x > w - pad || y > h - pad) return false;
  for (const b of hud) if (x > b.x - pad && x < b.x + b.w + pad && y > b.y - pad && y < b.y + b.h + pad) return false;
  return true;
}

/** The last place in view on the way from the player to something that is not: where the arrow to it goes. */
export function edgePoint(from: Point, to: Point, pad: number, w: number, h: number, hud: readonly Box[], out: Point): Point {
  const STEPS = 48;
  for (let i = STEPS; i >= 0; i--) {
    out.x = from.x + (to.x - from.x) * (i / STEPS);
    out.y = from.y + (to.y - from.y) * (i / STEPS);
    if (inView(out.x, out.y, pad, w, h, hud)) return out;
  }
  // The player is under the HUD too: hold the arrow inside the screen.
  out.x = Math.max(pad, Math.min(w - pad, to.x));
  out.y = Math.max(pad, Math.min(h - pad, to.y));
  return out;
}

const EDGE = 4;
const GAP = 5;
/** Right, left, over, under: then further out for a crowded spot, and well over for one down among the cards. */
const SIDES: readonly (readonly [number, number, number])[] = [
  [1, 0, 0], [-1, 0, 0], [0, -1, 0], [0, 1, 0], [1, 0, 34], [-1, 0, 34], [0, -1, 34], [0, 1, 34], [0, -1, 80], [0, -1, 130], [1, -1, 34], [-1, -1, 34], [1, -1, 80], [-1, -1, 80],
];

/**
 * Puts a `tw` by `th` name tag beside the mark of radius `r` at (cx, cy): clear of the HUD and of `player`, and on the
 * far side from the player where it can be. Writes its top left corner to `out` and returns the side taken, which
 * passed back as `last` keeps the tag from hopping about.
 */
export function placeTag(
  cx: number, cy: number, r: number, tw: number, th: number, player: Box,
  w: number, h: number, hud: readonly Box[], last: number, out: Point,
): number {
  const px = player.x + player.w / 2, py = player.y + player.h / 2;
  const away = Math.hypot(cx - px, cy - py) || 1;
  let best = 0, least = Infinity;
  for (let i = 0; i < SIDES.length; i++) {
    const [sx, sy, more] = SIDES[i]!;
    const off = r + GAP + more;
    const wantX = sx ? (sx > 0 ? cx + off : cx - off - tw) : cx - tw / 2;
    const wantY = sy ? (sy > 0 ? cy + off : cy - off - th) : cy - th / 2;
    const x = Math.max(EDGE, Math.min(w - EDGE - tw, wantX));
    const y = Math.max(EDGE, Math.min(h - EDGE - th, wantY));
    let cost = overlap(x, y, tw, th, player) * 4 + more * 3 + Math.hypot(x - wantX, y - wantY) * 8;
    for (const b of hud) cost += overlap(x, y, tw, th, b) * 6;
    cost += overlap(x, y, tw, th, { x: cx - r, y: cy - r, w: r * 2, h: r * 2 }) * 3;
    cost += Math.max(0, -(sx * (cx - px) + sy * (cy - py)) / away) * 120;
    if (i === last) cost -= 90;
    if (cost < least) {
      least = cost;
      best = i;
      out.x = x;
      out.y = y;
    }
  }
  return best;
}
