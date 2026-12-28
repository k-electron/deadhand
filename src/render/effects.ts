import type { Effect, World } from '../shared/types';
import { TUNING } from '../sim/config';
import type { Atlas } from './art/atlas';
import { C, suitColor } from './palette';
import { Stamps } from './views';

const TAU = Math.PI * 2;

/** Player-made area effects. `ground` under the actors, `air` over them. */
export class Effects {
  readonly ground: Stamps;
  readonly air: Stamps;

  constructor(tex: Atlas) {
    this.ground = new Stamps(tex);
    this.air = new Stamps(tex);
  }

  clear(): void {
    for (const s of [this.ground, this.air]) { s.begin(); s.end(); }
  }

  update(w: World): void {
    this.ground.begin();
    this.air.begin();
    for (const f of w.effects) {
      if (f.dead) continue;
      if (f.data.hurt) this.hurtMark(f, w);
      else this.draw(f, w.time);
    }
    this.ground.end();
    this.air.end();
  }

  private band(f: Effect, angle: number, color: number, alpha: number, pulse: number): void {
    const g = this.air;
    const width = f.r * 2 * pulse;
    const sx = f.len / 128;
    g.put('px.band', f.x, f.y, C.black, alpha * 0.8, angle, sx, (width * 1.75) / 26, 0);
    g.put('px.band', f.x, f.y, color, alpha, angle, sx, (width * 1.35) / 26, 0);
    g.put('px.band', f.x, f.y, C.white, alpha, angle, sx, (width * 0.55) / 26, 0);
  }

  /** A thick streak beside the player pointing back at what hit them, and a burst where it was. */
  private hurtMark(f: Effect, w: World): void {
    const p = w.player;
    const fade = 1 - (f.t / f.dur) ** 2;
    const angle = Math.atan2(f.y - p.y, f.x - p.x);
    for (const [off, len] of [[-0.45, 44], [0, 70], [0.45, 44]] as const) {
      const x = p.x + Math.cos(angle + off) * 34;
      const y = p.y + Math.sin(angle + off) * 34;
      this.air.line(x, y, angle + off, len, 11, C.black, fade * 0.8);
      this.air.line(x, y, angle + off, len, 6, C.redLight, fade);
    }
    this.air.put('px.burst', f.x, f.y, C.redLight, fade, f.id, 0.55);
  }

  private draw(f: Effect, time: number): void {
    const color = suitColor(f.suit);
    const k = Math.min(1, f.t / (f.dur || 1));
    const g = this.ground;
    const a = this.air;
    switch (f.kind) {
      case 'beam': {
        const fade = 1 - k ** 3;
        this.band(f, f.angle, color, fade, 1.15 - k * 0.5);
        a.put('px.burst', f.x, f.y, color, fade, time * 3, (f.r * 2.6) / 66);
        a.put('px.burst', f.x, f.y, C.white, fade, -time * 3, (f.r * 1.4) / 66);
        break;
      }
      case 'sweep': {
        for (let i = 3; i > 0; i--) {
          a.put('px.band', f.x, f.y, color, 0.2 * (1 - i / 4), f.angle - i * 0.13, f.len / 128, (f.r * 2.4) / 26, 0);
        }
        this.band(f, f.angle, color, Math.min(1, (f.dur - f.t) * 5), 1 + Math.sin(time * 40) * 0.08);
        a.put('px.burst', f.x, f.y, color, 0.9, time * 9, (f.r * 2.2) / 66);
        break;
      }
      case 'nova': {
        const fade = 1 - k * k;
        const s = f.r / 62;
        if (f.data.royal) {
          // Solid ink, not a wash: translucent gold over the felt printed as mud.
          g.put('px.rays', f.x, f.y, 0x5a4019, Math.min(1, fade * 2.5), time * 0.8, 2 + k * 5);
          a.put('px.ringThin', f.x, f.y, C.gold, fade * 0.9, 0, f.r / 64);
          a.put('px.ringThin', f.x, f.y, C.white, fade * 0.7, 1, (f.r * 0.84) / 64);
          a.put('px.ringThin', f.x, f.y, C.gold, fade * 0.5, 2, (f.r * 0.68) / 64);
          a.put('suit.S', f.x, f.y - 70 - k * 40, C.gold, fade, 0, 3 + k * 2);
        } else {
          a.put('px.ring', f.x, f.y, C.black, fade * 0.8, 0.4, s * 1.07);
          a.put('px.ring', f.x, f.y, color, fade, 0, s);
          a.put('px.ringThin', f.x, f.y, C.white, fade, 0, s * 0.92);
          for (let i = 0; i < 12; i++) {
            const an = (i / 12) * TAU + k;
            a.put(`suit.${f.suit ?? (['S', 'H', 'D', 'C'] as const)[i % 4]}`, f.x + Math.cos(an) * f.r, f.y + Math.sin(an) * f.r, color, fade, an + Math.PI / 2, 1.1);
          }
        }
        break;
      }
      case 'turret': {
        const left = f.dur - f.t;
        const pop = Math.min(1, f.t * 6);
        g.put('px.disc', f.x, f.y, C.black, 0.6, 0, 38 / 64, 24 / 64);
        g.put('px.dashRing', f.x, f.y, color, Math.min(1, left), time * 0.8, (30 + 18 * (left / f.dur)) / 64);
        const alpha = left < 1 ? 0.45 + 0.55 * left : 1;
        a.put('fx.turret', f.x, f.y, 0xffffff, alpha, 0, pop * 1.75);
        a.put('fx.barrel', f.x, f.y - 10, 0xffffff, alpha, f.angle, pop * 1.7);
        // Muzzle flash just after each shot, so it reads as firing.
        if ((f.data.timer ?? 0) > TUNING.attack.fullHouse.interval * 0.7) {
          a.put('px.burst', f.x + Math.cos(f.angle) * 30, f.y - 10 + Math.sin(f.angle) * 30, C.white, alpha, f.angle, 0.3);
        }
        break;
      }
      case 'meteor': {
        const p = Math.min(1, f.t / (f.dur || 1));
        g.put('px.disc', f.x, f.y, C.black, 0.25 + p * 0.3, 0, (f.r * (0.25 + p * 0.45)) / 64);
        g.put('px.ringThin', f.x, f.y, C.black, 0.8, 0, (f.r + 3) / 64);
        g.put('px.ringThin', f.x, f.y, color, 1, 0, f.r / 64);
        g.put('px.dashRing', f.x, f.y, C.bone, 0.8, time * 3, (f.r * (1.7 - p * 0.7)) / 64);
        // Only the last half second of flight is on screen, so staggered chips arrive in turn.
        const fall = Math.max(0, 1 - (f.dur - f.t) / 0.55);
        if (fall > 0) {
          const h = (1 - fall * fall) * 420;
          a.put('sh.tail', f.x + h * 0.25 + 14, f.y - h - 58, color, 0.8, Math.PI / 2 + 0.24, 2, 5);
          a.put('fx.meteor', f.x + h * 0.25, f.y - h, 0xffffff, 1, fall * 7, 1.3);
        }
        break;
      }
      case 'blackhole': {
        const open = Math.min(1, f.t * 5);
        g.put('px.disc', f.x, f.y, C.black, 0.42, 0, (f.r * 0.72 * open) / 64);
        g.put('px.spiral', f.x, f.y, color, 0.45, time * 2.4, (f.r * open) / 64);
        g.put('px.spiral', f.x, f.y, C.bone, 0.6, time * 4.4 + 0.8, (f.r * 0.62 * open) / 64);
        for (let i = 0; i < 3; i++) {
          const q = 1 - ((time * 0.9 + i / 3) % 1);
          g.put('px.ringThin', f.x, f.y, C.bone, (1 - q) * 0.55, 0, (f.r * q * open) / 64);
        }
        a.put('px.disc', f.x, f.y, C.black, 0.96, 0, (44 * open * (1 + k * 0.4)) / 64);
        a.put('px.ring', f.x, f.y, color, 1, -time * 6, (44 * open * (1 + k * 0.4)) / 62);
        a.put('suit.S', f.x, f.y, C.bone, 1, time * 5, 1.6 * open);
        break;
      }
      case 'blast': {
        const hostile = !!f.data.hostile;
        const c = hostile ? C.red : color;
        const grow = 1 - (1 - k) ** 3;
        // The filled blast radius is a warning, so only hostile blasts keep it.
        if (hostile) g.put('px.disc', f.x, f.y, c, (1 - k) * 0.34, 0, f.r / 64);
        a.put('px.burst', f.x, f.y, C.black, (1 - k) * 0.7, f.id, (f.r * (0.55 + grow * 0.55)) / 62);
        a.put('px.burst', f.x, f.y, c, 1 - k * k, f.id, (f.r * (0.5 + grow * 0.5)) / 66);
        a.put('px.burst', f.x, f.y, C.white, Math.max(0, 1 - k * 2), f.id + 1, (f.r * 0.45) / 66);
        a.put('px.ringThin', f.x, f.y, hostile ? C.redLight : C.bone, 1 - k, 0, (f.r * (0.6 + grow * 0.5)) / 64);
        break;
      }
      case 'burnZone': {
        const fade = Math.min(1, (f.dur - f.t) * 2);
        g.put('px.splat', f.x, f.y, 0x2f6b39, 0.55 * fade, f.id, f.r / 26);
        const n = Math.max(5, Math.min(18, Math.round(f.r / 7)));
        for (let i = 0; i < n; i++) {
          const an = i * 2.4 + f.id;
          const d = f.r * 0.85 * Math.sqrt((i + 0.5) / n);
          const s = (0.6 + 0.3 * Math.sin(time * 11 + i * 1.7)) * fade;
          g.put('px.flame', f.x + Math.cos(an) * d, f.y + Math.sin(an) * d, i % 3 ? 0x6fbf73 : C.bone, 0.9 * fade, 0, s);
        }
        break;
      }
      case 'decoy':
        g.put('px.disc', f.x, f.y + 20, C.black, 0.45, 0, 24 / 64, 11 / 64);
        g.put('px.dashRing', f.x, f.y + 18, C.boneDim, 0.7, time, 30 / 64, 17 / 64);
        a.put('fx.decoy', f.x, f.y, 0xffffff, Math.min(0.95, (f.dur - f.t) * 3), Math.sin(time * 3) * 0.06);
        break;
    }
  }
}
