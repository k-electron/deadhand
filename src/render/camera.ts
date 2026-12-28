import type { Container } from 'pixi.js';
import type { Vec, World } from '../shared/types';

const RAIL = 70;
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/**
 * Screen pixels the HUD covers, measured on the real layouts: the card hand and buttons along the bottom,
 * the meters and wave badge along the top of a portrait screen, and the thumb controls down the sides of a
 * phone held sideways.
 */
export function hudInsets(w: number, h: number): { top: number; bottom: number; side: number } {
  if (h > w) return { top: 200, bottom: clamp(h * 0.24, 205, 225), side: 0 };
  if (h < 500) return { top: 60, bottom: 100, side: 140 };
  return { top: 56, bottom: clamp(h * 0.2, 90, 150), side: 0 };
}

/**
 * What hangs from the top of the screen, measured on the real layouts: the meters in the left corner (their width and
 * depth) and the depth of a boss's bar in the middle.
 */
export function hudCorners(w: number, h: number): { meters: { w: number; h: number }; bar: number } {
  if (h > w) return { meters: { w: 264, h: 126 }, bar: 200 };
  if (h < 500) return { meters: { w: 232, h: 106 }, bar: 54 };
  return { meters: { w: 250, h: 126 }, bar: 72 };
}

const clampCentre = (v: number, lo: number, hi: number): number => (lo > hi ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, v)));

export class Camera {
  x = 0;
  y = 0;
  zoom = 1;
  private w = 1;
  private h = 1;
  private base = 1;
  private trauma = 0;
  private punchAmt = 0;
  private clock = 0;
  private snap = true;

  resize(w: number, h: number): void {
    this.w = Math.max(1, w);
    this.h = Math.max(1, h);
    // Portrait trades width for height so an 800-tall arena is not lost in black bars.
    this.base = w >= h ? Math.max(0.55, Math.min(w / 1280, h / 720)) : Math.max(0.55, Math.min(1.4, Math.max(w / 620, h / 1150)));
  }

  reset(): void {
    this.trauma = 0;
    this.punchAmt = 0;
    this.snap = true;
  }

  shake(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  punch(amount: number): void {
    this.punchAmt = Math.min(0.09, this.punchAmt + amount);
  }

  follow(world: Container, w: World, dt: number, strength: number, motion: boolean): void {
    this.clock += dt;
    this.trauma = Math.max(0, this.trauma - dt * 1.6);
    this.punchAmt *= Math.exp(-dt * 9);
    const p = w.player;
    // The zoom punch is a jolt like any other, so the shake slider scales it too.
    this.zoom = this.base * (1 + (motion ? this.punchAmt * strength : 0));
    const halfW = this.w / 2 / this.base, halfH = this.h / 2 / this.base;
    const ahead = motion ? 80 : 30;
    let fx = p.x + Math.cos(p.aim) * ahead;
    let fy = p.y + Math.sin(p.aim) * ahead;
    // In a boss fight, lean toward the boss, but never so far that the player nears an edge.
    let n = 0, bx = 0, by = 0;
    for (const e of w.enemies) if (e.boss && !e.dead) { n++; bx += e.x; by += e.y; }
    if (n) {
      const lean = (d: number, room: number): number => Math.max(-room, Math.min(room, d * 0.5));
      fx = p.x + lean(bx / n - p.x, halfW * 0.5);
      fy = p.y + lean(by / n - p.y, halfH * 0.55);
    }
    // Frame the player in the part of the screen the HUD leaves clear, and let every wall scroll into it.
    const hud = hudInsets(this.w, this.h);
    const top = hud.top / this.base, bottom = hud.bottom / this.base, side = hud.side / this.base;
    const tx = clampCentre(fx, halfW - RAIL - side, w.arena.w - halfW + RAIL + side);
    let ty = clampCentre(fy + (bottom - top) / 2, halfH - RAIL - top - (n ? 60 : 0), w.arena.h - halfH + RAIL + bottom);
    const { meters, bar } = hudCorners(this.w, this.h);
    // A boss high on the table is brought out from under its own bar, for as long as the player stays clear of the hand.
    let crown = Infinity;
    for (const e of w.enemies) if (e.boss && !e.dead) crown = Math.min(crown, e.y - e.r * 1.4);
    const clear = crown + halfH - bar / this.base;
    if (clear < ty) ty = Math.max(clear, Math.min(ty, p.y - halfH + (hud.bottom + 48) / this.base));
    // Leaning to a far boss never slides the player under the hand.
    if (n) ty = Math.max(ty, p.y - halfH + (hud.bottom + 24) / this.base);
    // A player who walks in under the meters is let down from beneath them.
    const reach = 36;
    if ((p.x - tx) * this.base + this.w / 2 < meters.w + reach * this.base) ty = Math.min(ty, p.y + halfH - meters.h / this.base - reach);
    const k = this.snap ? 1 : 1 - Math.exp(-dt * 7);
    this.snap = false;
    this.x += (tx - this.x) * k;
    this.y += (ty - this.y) * k;

    const s = motion ? this.trauma * this.trauma * strength : 0;
    const t = this.clock * 34;
    world.scale.set(this.zoom);
    world.pivot.set(this.x, this.y);
    world.position.set(
      this.w / 2 + 18 * s * Math.sin(t * 1.7) * Math.cos(t * 0.6),
      this.h / 2 + 18 * s * Math.sin(t * 2.3 + 1),
    );
    world.rotation = 0.022 * s * Math.sin(t * 1.1);
  }

  /** Centres a fixed scene that covers the screen. */
  cover(world: Container, w: number, h: number): void {
    this.x = w / 2;
    this.y = h / 2;
    this.zoom = Math.max(this.base, this.w / w, this.h / h);
    world.scale.set(this.zoom);
    world.pivot.set(this.x, this.y);
    world.position.set(this.w / 2, this.h / 2);
    world.rotation = 0;
  }

  toWorld(sx: number, sy: number): Vec {
    return { x: (sx - this.w / 2) / this.zoom + this.x, y: (sy - this.h / 2) / this.zoom + this.y };
  }

  toScreen(x: number, y: number): Vec {
    return { x: (x - this.x) * this.zoom + this.w / 2, y: (y - this.y) * this.zoom + this.h / 2 };
  }
}
