// Geometry and the enemy lookup grid.
import type { Enemy, Obstacle, Vec } from '../shared/types';
import { TUNING } from './config';

export function segmentDistSq(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = dx * dx + dy * dy;
  const t = len > 0 ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len)) : 0;
  const ex = x1 + dx * t - px;
  const ey = y1 + dy * t - py;
  return ex * ex + ey * ey;
}

export function clampToArena(o: Vec, r: number, arena: { w: number; h: number }): void {
  o.x = Math.max(r, Math.min(arena.w - r, o.x));
  o.y = Math.max(r, Math.min(arena.h - r, o.y));
}

/** Moves a circle to the edge of any obstacle it overlaps, which makes motion slide around it. */
export function pushOut(o: Vec, r: number, obstacles: Obstacle[]): void {
  for (const b of obstacles) {
    if (b.dead) continue;
    const dx = o.x - b.x;
    const dy = o.y - b.y;
    const min = r + b.r;
    const d2 = dx * dx + dy * dy;
    if (d2 >= min * min) continue;
    const d = Math.sqrt(d2);
    o.x = d > 0 ? b.x + (dx / d) * min : b.x + min;
    o.y = d > 0 ? b.y + (dy / d) * min : b.y;
  }
}

export function obstacleAt(obstacles: Obstacle[], x: number, y: number, r: number): Obstacle | null {
  for (const b of obstacles) {
    if (!b.dead && (x - b.x) ** 2 + (y - b.y) ** 2 < (r + b.r) ** 2) return b;
  }
  return null;
}

/** Uniform grid over enemy centres. Rebuilt whenever enemies have moved. */
export class Grid {
  private cells: Enemy[][] = [];
  private cols = 0;
  private rows = 0;
  private maxR = 0;

  rebuild(enemies: Enemy[], arena: { w: number; h: number }): void {
    const size = TUNING.separation.cell;
    this.cols = Math.ceil(arena.w / size);
    this.rows = Math.ceil(arena.h / size);
    while (this.cells.length < this.cols * this.rows) this.cells.push([]);
    for (const c of this.cells) c.length = 0;
    this.maxR = 0;
    for (const e of enemies) {
      if (e.dead) continue;
      if (e.r > this.maxR) this.maxR = e.r;
      this.cells[this.row(e.y) * this.cols + this.col(e.x)]!.push(e);
    }
  }

  /** Fills `out` with every enemy that could overlap the circle. */
  query(x: number, y: number, r: number, out: Enemy[]): Enemy[] {
    out.length = 0;
    const reach = r + this.maxR;
    const x0 = this.col(x - reach);
    const x1 = this.col(x + reach);
    const y1 = this.row(y + reach);
    for (let cy = this.row(y - reach); cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        for (const e of this.cells[cy * this.cols + cx]!) out.push(e);
      }
    }
    return out;
  }

  private col(x: number): number {
    return Math.max(0, Math.min(this.cols - 1, Math.floor(x / TUNING.separation.cell)));
  }

  private row(y: number): number {
    return Math.max(0, Math.min(this.rows - 1, Math.floor(y / TUNING.separation.cell)));
  }
}

export function compact<T extends { dead: boolean }>(xs: T[]): void {
  let n = 0;
  for (const x of xs) if (!x.dead) xs[n++] = x;
  xs.length = n;
}
