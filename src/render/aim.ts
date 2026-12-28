import type { Vec, World } from '../shared/types';
import { TUNING } from '../sim/config';
import { aimed } from './aim-point';
import type { Atlas } from './art/atlas';
import { C } from './palette';
import { Stamps } from './views';

const TAU = Math.PI * 2;

/** Reticle plus a faint printed outline of what the selected hand will do. */
export class Aim {
  readonly preview: Stamps;
  readonly reticle: Stamps;

  constructor(tex: Atlas) {
    this.preview = new Stamps(tex);
    this.reticle = new Stamps(tex);
  }

  clear(): void {
    for (const s of [this.preview, this.reticle]) { s.begin(); s.end(); }
  }

  private ray(x: number, y: number, angle: number, from: number, to: number): void {
    for (let d = from; d < to; d += 26) {
      this.preview.line(x + Math.cos(angle) * d, y + Math.sin(angle) * d, angle, Math.min(14, to - d), 3, C.bone, 0.34);
    }
  }

  private circle(x: number, y: number, r: number, spin: number): void {
    this.preview.put('px.ringThin', x, y, C.bone, 0.28, spin, r / 64);
    this.preview.put('px.disc', x, y, C.bone, 0.05, 0, r / 64);
  }

  /** `pointer` is the mouse in world units, used when it agrees with where the player is aiming. */
  update(w: World, pointer: Vec | null): void {
    this.preview.begin();
    this.reticle.begin();
    const p = w.player;
    let x = p.x + Math.cos(p.aim) * 150;
    let y = p.y + Math.sin(p.aim) * 150;
    if (pointer) {
      const off = Math.atan2(pointer.y - p.y, pointer.x - p.x) - p.aim;
      if (Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) < 0.12) { x = pointer.x; y = pointer.y; }
    }
    const A = TUNING.attack;
    const type = w.hand.preview?.type;
    const area = w.hand.preview?.area ?? 1;
    const spin = w.realTime * 0.4;
    switch (type) {
      case 'high':
        this.ray(p.x, p.y, p.aim, 30, 320);
        break;
      case 'pair':
        for (const side of [-1, 1]) this.ray(p.x, p.y, p.aim + side * A.pair.spread, 30, 190);
        break;
      case 'twoPair':
        for (const k of [-1.5, -0.5, 0.5, 1.5]) this.ray(p.x, p.y, p.aim + (k * A.twoPair.spread) / 1.5, 30, 230);
        break;
      case 'three': {
        const half = (A.three.cone * area) / 2;
        const reach = A.three.speed * A.three.life;
        for (const side of [-1, 1]) this.ray(p.x, p.y, p.aim + side * half, 30, reach);
        for (let i = 0; i <= 14; i++) {
          const a = p.aim - half + (i / 14) * half * 2;
          this.preview.line(p.x + Math.cos(a) * reach, p.y + Math.sin(a) * reach, a + Math.PI / 2, 12, 3, C.bone, 0.3);
        }
        break;
      }
      case 'straight':
      case 'straightFlush': {
        const half = (type === 'straight' ? A.straight.halfWidth : A.straightFlush.halfWidth) * area;
        const nx = -Math.sin(p.aim) * half, ny = Math.cos(p.aim) * half;
        for (const side of [-1, 1]) this.ray(p.x + nx * side, p.y + ny * side, p.aim, 24, 1500);
        this.preview.line(p.x, p.y, p.aim, 1500, half * 2, C.bone, 0.05);
        if (type === 'straightFlush') this.circle(p.x, p.y, 90, spin * 3);
        break;
      }
      case 'flush':
        this.circle(p.x, p.y, A.flush.radius * area, spin);
        break;
      case 'fullHouse': {
        const tx = p.x + Math.cos(p.aim) * A.fullHouse.offset, ty = p.y + Math.sin(p.aim) * A.fullHouse.offset;
        this.preview.put('fx.turret', tx, ty, 0xffffff, 0.3);
        this.circle(tx, ty, A.fullHouse.range, spin);
        break;
      }
      case 'four':
        this.circle(x, y, A.four.radius * area, spin);
        for (let i = 0; i < 3; i++) {
          const a = p.aim + (i * TAU) / 3;
          this.circle(x + Math.cos(a) * A.four.scatter * area, y + Math.sin(a) * A.four.scatter * area, A.four.radius * area, -spin);
        }
        break;
      case 'five':
        this.circle(x, y, A.five.radius * area, spin);
        this.preview.put('px.spiral', x, y, C.bone, 0.12, spin * 4, (A.five.radius * area) / 64);
        break;
      case 'royal':
        for (let i = 0; i < 3; i++) this.circle(p.x, p.y, 130 + i * 110, spin * (i % 2 ? -1 : 1));
        break;
    }
    if (aimed.drag && aimed.point) {
      // Dragged from Play: a heavy line out to where it will land, read at a glance past a thumb.
      const to = Math.hypot(x - p.x, y - p.y);
      const bearing = Math.atan2(y - p.y, x - p.x);
      for (let d = 30; d < to - 16; d += 22) this.preview.line(p.x + Math.cos(bearing) * d, p.y + Math.sin(bearing) * d, bearing, 13, 6, C.gold, 0.9);
    }
    this.reticle.put('ui.reticle', x, y, 0xffffff, 0.95, type ? spin * 3 : 0, aimed.drag ? 1.8 : type ? 1.2 : 1);
    this.preview.end();
    this.reticle.end();
  }
}
