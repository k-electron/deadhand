// Whether words are where they can be read, and for how long they have been: a line below the fold has not been read.

export interface Rect { left: number; top: number; right: number; bottom: number }

/** Nearly all of it: half a line is not read. */
export const READABLE = 0.9;

/** How much of `box` shows once every clip has had its cut, 0 to 1. */
export function shownShare(box: Rect, clips: readonly Rect[]): number {
  const area = Math.max(0, box.right - box.left) * Math.max(0, box.bottom - box.top);
  if (!area) return 0;
  let { left, top, right, bottom } = box;
  for (const c of clips) {
    left = Math.max(left, c.left);
    top = Math.max(top, c.top);
    right = Math.min(right, c.right);
    bottom = Math.min(bottom, c.bottom);
  }
  return (Math.max(0, right - left) * Math.max(0, bottom - top)) / area;
}

/** Whether `el` can be read now: inside the window and every scrolling box round it, with no dialog over it. */
export function onScreen(el: Element): boolean {
  if (document.hidden) return false;
  const dialog = document.querySelector('.modal');
  if (dialog && !dialog.contains(el)) return false;
  const clips: Rect[] = [{ left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight }];
  for (let p = el.parentElement; p; p = p.parentElement) {
    const style = getComputedStyle(p);
    if (style.overflowX !== 'visible' || style.overflowY !== 'visible') clips.push(p.getBoundingClientRect());
  }
  return shownShare(el.getBoundingClientRect(), clips) >= READABLE;
}

/** Seconds a line has spent where it could be read. */
export class ReadClock {
  seconds = 0;
  private last: number | null = null;

  /** `now` in milliseconds. The time since the last look counts only if it could be read then and can be now. */
  tick(now: number, readable: boolean): number {
    if (readable && this.last !== null) this.seconds += (now - this.last) / 1000;
    this.last = readable ? now : null;
    return this.seconds;
  }
}
