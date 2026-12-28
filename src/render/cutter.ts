import { Graphics } from 'pixi.js';
import { C } from './palette';

/** `flash` whites out a shape for hit feedback; `rim` is its fattened silhouette, for outlines. */
export type Mode = 'art' | 'flash' | 'rim';

interface Cut {
  /** Outline width, 0 for none. */
  line?: number;
  lineColor?: number;
  /** Interior marking: not part of the silhouette. */
  detail?: boolean;
  jitter?: number;
  alpha?: number;
}

/** Draws flat printed shapes with slightly uneven, hand-cut edges. */
export class Cutter {
  readonly g = new Graphics();
  private s: number;

  constructor(private readonly mode: Mode = 'art', seed = 7) {
    this.s = seed;
  }

  rand(): number {
    this.s = (this.s * 48271) % 2147483647;
    return this.s / 2147483647;
  }

  private rough(pts: readonly number[], amp: number, closed: boolean): number[] {
    const out: number[] = [];
    const n = pts.length / 2;
    for (let i = 0; i < n; i++) {
      const ax = pts[i * 2], ay = pts[i * 2 + 1];
      out.push(ax + (this.rand() - 0.5) * amp, ay + (this.rand() - 0.5) * amp);
      if (!closed && i === n - 1) break;
      const bx = pts[((i + 1) % n) * 2], by = pts[((i + 1) % n) * 2 + 1];
      const len = Math.hypot(bx - ax, by - ay);
      const steps = Math.floor(len / 7);
      for (let k = 1; k < steps; k++) {
        const t = k / steps;
        const off = (this.rand() - 0.5) * amp * 1.4;
        out.push(ax + (bx - ax) * t - ((by - ay) / len) * off, ay + (by - ay) * t + ((bx - ax) / len) * off);
      }
    }
    return out;
  }

  poly(pts: readonly number[], fill: number, o: Cut = {}): this {
    const line = o.line ?? 2.5;
    const shape = this.rough(pts, o.jitter ?? 1.1, true);
    if (this.mode === 'rim') {
      if (o.detail) return this;
      this.g.poly(shape).fill(0xffffff).stroke({ width: line + 6, color: 0xffffff, join: 'round' });
      return this;
    }
    const color = this.mode === 'flash' ? (o.detail ? 0xf7b0a0 : C.white) : fill;
    this.g.poly(shape).fill({ color, alpha: o.alpha ?? 1 });
    if (line > 0) this.g.poly(shape).stroke({ width: line, color: o.lineColor ?? C.ink, join: 'round' });
    return this;
  }

  ellipse(x: number, y: number, rx: number, ry: number, fill: number, o: Cut = {}): this {
    const n = Math.max(10, Math.min(48, Math.round((rx + ry) / 1.8)));
    const pts: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      pts.push(x + Math.cos(a) * rx, y + Math.sin(a) * ry);
    }
    return this.poly(pts, fill, { jitter: Math.min(1, rx / 9), ...o });
  }

  circle(x: number, y: number, r: number, fill: number, o: Cut = {}): this {
    return this.ellipse(x, y, r, r, fill, o);
  }

  /** Rectangle centred on (x, y), rotated, with chamfered corners. */
  box(x: number, y: number, w: number, h: number, rot: number, fill: number, o: Cut = {}, bevel = 0): this {
    const hw = w / 2, hh = h / 2, b = Math.min(bevel, hw, hh);
    const local = b > 0
      ? [-hw + b, -hh, hw - b, -hh, hw, -hh + b, hw, hh - b, hw - b, hh, -hw + b, hh, -hw, hh - b, -hw, -hh + b]
      : [-hw, -hh, hw, -hh, hw, hh, -hw, hh];
    const cos = Math.cos(rot), sin = Math.sin(rot);
    const pts: number[] = [];
    for (let i = 0; i < local.length; i += 2) pts.push(x + local[i] * cos - local[i + 1] * sin, y + local[i] * sin + local[i + 1] * cos);
    return this.poly(pts, fill, o);
  }

  /** Open stroke. Interior by default. */
  stroke(pts: readonly number[], color: number, width: number, o: { solid?: boolean; alpha?: number } = {}): this {
    if (this.mode === 'rim' && !o.solid) return this;
    const rim = this.mode === 'rim';
    const c = rim ? 0xffffff : this.mode === 'flash' && color !== C.ink ? C.white : color;
    const p = this.rough(pts, 0.8, false);
    this.g.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) this.g.lineTo(p[i], p[i + 1]);
    this.g.stroke({ width: rim ? width + 6 : width, color: c, alpha: o.alpha ?? 1, cap: 'round', join: 'round' });
    return this;
  }

  /** Thick limb or stem: ink casing around a coloured core. */
  limb(pts: readonly number[], color: number, width: number): this {
    this.stroke(pts, C.ink, width + 4, { solid: true });
    if (this.mode !== 'rim') this.stroke(pts, color, width);
    return this;
  }

  /** Linocut shading: parallel gouge slivers, thick at one end. */
  gouge(x: number, y: number, dx: number, dy: number, n: number, gap: number, color: number, width = 2.2): this {
    if (this.mode !== 'art') return this;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    for (let i = 0; i < n; i++) {
      const k = 1 - Math.abs(i - (n - 1) / 2) / n;
      const sx = x + nx * gap * i, sy = y + ny * gap * i;
      this.g.poly([sx + (nx * width) / 2, sy + (ny * width) / 2, sx + dx * k, sy + dy * k, sx - (nx * width) / 2, sy - (ny * width) / 2]).fill(color);
    }
    return this;
  }

  suit(suit: 'S' | 'H' | 'D' | 'C', x: number, y: number, s: number, color: number, o: Cut = {}): this {
    const opt: Cut = { line: 0, detail: true, jitter: 0, ...o };
    if (suit === 'D') return this.poly([x, y - s, x + s * 0.72, y, x, y + s, x - s * 0.72, y], color, opt);
    if (suit === 'C') {
      this.circle(x, y - s * 0.45, s * 0.45, color, opt).circle(x - s * 0.5, y + s * 0.2, s * 0.45, color, opt).circle(x + s * 0.5, y + s * 0.2, s * 0.45, color, opt);
      return this.poly([x, y, x + s * 0.35, y + s, x - s * 0.35, y + s], color, opt);
    }
    const up = suit === 'H' ? 1 : -1;
    const pts: number[] = [];
    for (let i = 0; i < 24; i++) {
      const t = (i / 24) * Math.PI * 2;
      const hx = 16 * Math.sin(t) ** 3;
      const hy = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
      pts.push(x + (hx / 16) * s, y + (hy / 15) * s * up - (suit === 'S' ? s * 0.12 : 0));
    }
    this.poly(pts, color, opt);
    if (suit === 'S') this.poly([x, y + s * 0.2, x + s * 0.38, y + s * 1.05, x - s * 0.38, y + s * 1.05], color, opt);
    return this;
  }
}
