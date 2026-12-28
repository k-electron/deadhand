// Which finger is the stick and how far it is pushing. No DOM, so the awkward cases can be tested.

/** Travel for a full push, in pixels. */
export const REACH = 52;
/** Movement under this many pixels is a finger at rest. */
export const DEADZONE = 7;
/** A finger that has travelled this far is driving, and no other takes over from it. */
const CLAIM = 16;
/** The anchor follows a finger this far past a full push, so turning back never means unwinding a long drag. */
const SLACK = 8;
/** Near an edge there is less room to drag: a full push needs only what there is, but never less than this. */
const LEAST = 18;
const MARGIN = 6;

export interface Screen { w: number; h: number }
export interface Thumb {
  id: number;
  /** Where the stick's centre is. */
  ax: number; ay: number;
  /** What it is pushing, each -1..1 with length at most 1. */
  stick: { x: number; y: number };
  claimed: boolean;
  /** The screen has turned under it: wherever it is next seen becomes the centre. */
  lost: boolean;
}

const reach = (room: number): number => Math.max(LEAST, Math.min(REACH, room - MARGIN));

function push(t: Thumb, x: number, y: number, screen: Screen): void {
  let dx = x - t.ax;
  let dy = y - t.ay;
  // Each side of the anchor has its own room, so a drag that began at the edge can still go that way.
  const rx = reach(dx < 0 ? t.ax : screen.w - t.ax);
  const ry = reach(dy < 0 ? t.ay : screen.h - t.ay);
  const k = Math.hypot(dx / rx, dy / ry);
  const len = Math.hypot(dx, dy);
  if (k > 1) {
    const past = len - len / k;
    if (past > SLACK) {
      const follow = (past - SLACK) / len;
      t.ax += dx * follow;
      t.ay += dy * follow;
      dx = x - t.ax;
      dy = y - t.ay;
    }
  }
  const amount = Math.min(1, k);
  if (Math.hypot(dx, dy) < DEADZONE) { t.stick.x = 0; t.stick.y = 0; return; }
  const n = Math.hypot(dx, dy);
  t.stick.x = (dx / n) * amount;
  t.stick.y = (dy / n) * amount;
}

/**
 * The first finger down is the stick at once. Until it has really moved it can be overtaken by one that does,
 * so a palm or a resting finger never locks the thumb out.
 */
export class StickTracker {
  private readonly fingers = new Map<number, Thumb>();
  private current: number | null = null;

  get driver(): Thumb | null {
    return this.current === null ? null : (this.fingers.get(this.current) ?? null);
  }

  down(id: number, x: number, y: number, screen: Screen): void {
    const thumb: Thumb = { id, ax: x, ay: y, stick: { x: 0, y: 0 }, claimed: false, lost: false };
    this.fingers.set(id, thumb);
    push(thumb, x, y, screen);
    this.current ??= id;
  }

  /** True when what the stick shows or pushes may have changed. */
  move(id: number, x: number, y: number, screen: Screen): boolean {
    const t = this.fingers.get(id);
    if (!t) return false;
    if (t.lost) {
      t.lost = false;
      t.ax = x;
      t.ay = y;
    }
    const travelled = Math.hypot(x - t.ax, y - t.ay);
    const driver = this.driver;
    if (driver !== t) {
      if (travelled <= CLAIM || driver?.claimed) return false;
      this.current = id;
    }
    if (travelled > CLAIM) t.claimed = true;
    push(t, x, y, screen);
    return true;
  }

  /** True when the finger that left was the stick. The others have to move before one takes its place. */
  up(id: number): boolean {
    this.fingers.delete(id);
    if (this.current !== id) return false;
    this.current = null;
    return true;
  }

  lose(): void {
    for (const t of this.fingers.values()) {
      t.lost = true;
      t.stick.x = 0;
      t.stick.y = 0;
    }
  }
}
