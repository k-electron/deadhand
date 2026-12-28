import type { GameEvent, Enemy, World } from '../shared/types';
import { AI, OBJECTIVES } from '../sim/enemyConfig';
import type { Atlas } from './art/atlas';
import { C } from './palette';
import { Stamps } from './views';

interface Mark { x: number; y: number; r: number; at: number; dur: number; kind: 'blast' | 'collect' }

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

/**
 * Everything that warns: lanes, lasers, blast circles, auras and links.
 * `ground` sits under the actors, `status` over them but under bullets, and `top` carries
 * only the thin aim lines that must never be covered.
 */
export class Telegraphs {
  readonly ground: Stamps;
  readonly status: Stamps;
  readonly top: Stamps;
  private marks: Mark[] = [];
  private readonly patterns = new Map<number, string>();

  constructor(tex: Atlas) {
    this.ground = new Stamps(tex);
    this.status = new Stamps(tex);
    this.top = new Stamps(tex);
  }

  clear(): void {
    this.marks = [];
    this.patterns.clear();
    for (const s of [this.ground, this.status, this.top]) { s.begin(); s.end(); }
  }

  event(ev: Extract<GameEvent, { t: 'telegraph' }>, w: World): void {
    if (ev.kind === 'volatile') {
      this.marks.push({ x: ev.x, y: ev.y, r: AI.volatile.radius, at: w.time, dur: AI.volatile.delay, kind: 'blast' });
    } else if (ev.kind === 'dealer:collect') {
      this.marks.push({ x: ev.x, y: ev.y, r: 90, at: w.time, dur: 0.6, kind: 'collect' });
    } else if (ev.kind.includes(':')) {
      let best: Enemy | null = null;
      let bestD = Infinity;
      for (const e of w.enemies) {
        const d = (e.x - ev.x) ** 2 + (e.y - ev.y) ** 2;
        if (e.boss && d < bestD) { best = e; bestD = d; }
      }
      if (best) this.patterns.set(best.id, ev.kind);
    }
  }

  private lane(x: number, y: number, angle: number, len: number, half: number, p: number): void {
    const g = this.ground;
    const nx = -Math.sin(angle), ny = Math.cos(angle);
    const cos = Math.cos(angle), sin = Math.sin(angle);
    g.line(x, y, angle, len, half * 2, C.red, 0.2);
    g.line(x, y, angle, len * p, half * 2, C.red, 0.34);
    for (const side of [-1, 1]) g.line(x + nx * half * side, y + ny * half * side, angle, len, 2.5, C.redLight, 0.95);
    for (let d = 34; d < len - 10; d += 38) {
      g.put('px.chevron', x + cos * d, y + sin * d, d / len < p ? C.white : C.redLight, d / len < p ? 0.85 : 0.5, angle, half / 26);
    }
    g.put('px.chevron', x + cos * len, y + sin * len, C.redLight, 1, angle, half / 13);
  }

  private blast(x: number, y: number, r: number, p: number): void {
    const g = this.ground;
    g.put('px.disc', x, y, C.red, 0.13, 0, r / 64);
    g.put('px.disc', x, y, C.red, 0.3, 0, (r * p) / 64);
    g.put('px.ringThin', x, y, C.redLight, 0.95, 0, r / 64);
    g.put('px.ringThin', x, y, C.white, 0.7 * p, 0, (r * p) / 64);
  }

  private ray(x: number, y: number, angle: number, from: number, len: number, p: number): void {
    const g = this.ground;
    const ax = x + Math.cos(angle) * from, ay = y + Math.sin(angle) * from;
    g.line(ax, ay, angle, len, 4 + p * 5, C.red, 0.3 + p * 0.3);
    g.line(ax, ay, angle, len * p, 2, C.redLight, 0.95);
  }

  private fan(e: Enemy, spread: number, n: number, len: number, p: number): void {
    for (let i = 0; i < n; i++) this.ray(e.x, e.y, e.angle + (i - (n - 1) / 2) * spread, e.r, len, p);
  }

  private spokes(e: Enemy, n: number, len: number, p: number): void {
    for (let i = 0; i < n; i++) this.ray(e.x, e.y, e.angle + (i / n) * Math.PI * 2, e.r, len, p);
  }

  /**
   * The Pilot's next wall: the edge it comes from, the doorway in it, and the way through to the far side.
   * Stays up between walls, so a stopped table always shows where to stand for the next one.
   */
  private current(e: Enemy, w: World, p: number): void {
    const g = this.ground;
    const right = e.data.side === 0 ? 0 : 1;
    const x = right ? w.arena.w - 14 : 14;
    const into = right ? Math.PI : 0;
    const gap = e.data.gap!;
    const door = 85;
    for (const [from, to] of [[0, gap - door], [gap + door, w.arena.h]] as const) {
      if (to - from < 20) continue;
      g.line(x, from, Math.PI / 2, to - from, 26, C.red, 0.3 + 0.35 * p);
      g.line(x + (right ? -13 : 13), from, Math.PI / 2, to - from, 3, C.redLight, 0.95);
      for (let y = from + 40; y < to - 20; y += 90) g.put('px.chevron', x + (right ? -38 : 38), y, C.redLight, 0.5 + 0.45 * p, into, 1.3);
    }
    for (const side of [-1, 1]) {
      const y = gap + side * door;
      g.line(x, y, into, 70, 5, C.bone, 0.9);
      for (let d = 110; d < w.arena.w - 60; d += 64) g.line(x + (right ? -d : d), y - side * 6, into, 26, 3, C.bone, 0.28);
    }
  }

  /** The Bookmaker's next heat: four lanes filled red, one left open and fenced in bone. */
  private heats(e: Enemy, w: World, p: number): void {
    const g = this.ground;
    const tall = w.arena.h / 5;
    const right = e.data.side === 1;
    const into = right ? Math.PI : 0;
    for (let lane = 0; lane < 5; lane++) {
      const y = (lane + 0.5) * tall;
      if (lane === e.data.lane) {
        for (const side of [-1, 1]) g.line(0, y + side * (tall / 2 - 8), 0, w.arena.w, 4, C.bone, 0.75);
        for (let x = 90; x < w.arena.w - 40; x += 190) g.put('px.chevron', x, y, C.bone, 0.55, into, 1.4);
        continue;
      }
      g.line(0, y, 0, w.arena.w, tall - 14, C.red, 0.15 + 0.11 * p);
      const x = right ? w.arena.w - 16 : 16;
      g.line(x, y - tall / 2 + 8, Math.PI / 2, tall - 16, 22, C.red, 0.6);
      for (let n = 0; n < 3; n++) g.put('px.chevron', x + (right ? -34 - n * 26 : 34 + n * 26), y, C.redLight, 0.95 - n * 0.25 * (1 - p), into, 1.6);
    }
  }

  private chain(x1: number, y1: number, x2: number, y2: number, tint: number, alpha: number, drift: number): void {
    const dx = x2 - x1, dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx);
    const n = Math.min(40, Math.floor(len / 14));
    for (let i = 0; i < n; i++) {
      const t = (i + drift) / n;
      this.ground.put('px.link', x1 + dx * t, y1 + dy * t, tint, alpha, angle);
    }
  }

  private windup(e: Enemy, w: World, p: number): void {
    const swift = e.affixes.includes('swift') ? AI.swift : 1;
    switch (e.kind) {
      case 'die':
        this.lane(e.x, e.y, e.angle, AI.die.dashSpeed * AI.die.dash * swift + e.r, e.r, p);
        break;
      case 'bouncer':
        this.lane(e.x, e.y, e.angle, AI.bouncer.chargeSpeed * AI.bouncer.charge * swift + e.r, e.r, p);
        break;
      case 'shark':
        this.lane(e.x, e.y, e.angle, AI.shark.lungeSpeed * AI.shark.lunge * swift + e.r, e.r, p);
        break;
      case 'croupier':
        this.fan(e, AI.croupier.spread, e.data.mark ? OBJECTIVES.hunt.cards : AI.croupier.cards + (e.elite ? 2 : 0), 150, p);
        break;
      case 'cherry':
        this.blast(e.x, e.y, AI.cherry.trigger + 15, p);
        break;
      case 'roulette':
        this.spokes(e, AI.roulette.arms + (e.elite ? 1 : 0), 150, p);
        break;
      case 'ante':
        this.spokes(e, AI.ante.ring, 70, p);
        break;
      default:
        if (e.boss) this.bossWindup(e, w, p);
    }
  }

  private bossWindup(e: Enemy, w: World, p: number): void {
    const name = this.patterns.get(e.id) ?? '';
    const g = this.ground;
    const ringR = e.r + 46;
    g.put('px.ringThin', e.x, e.y, C.redLight, 0.9, 0, (ringR * (1.6 - 0.6 * p)) / 64);
    g.put('px.disc', e.x, e.y, C.red, 0.12 + 0.18 * p, 0, (ringR * p) / 64);
    switch (name) {
      case 'snakeEyes:dash': case 'bookmaker:finish':
        this.lane(e.x, e.y, e.angle, 234 + e.r, e.r, p);
        break;
      case 'pilot:current': case 'bookmaker:heats':
        g.put('px.dashRing', e.x, e.y, C.white, p, w.time * 2, ringR / 64);
        break;
      case 'pilot:wheel':
        this.spokes(e, 4 + (e.data.phase ?? 0), 260, p);
        break;
      case 'pilot:horn':
        this.fan(e, 0.14, 5, 240, p);
        break;
      case 'bookmaker:odds':
        this.fan(e, 0.12, 5, 260, p);
        break;
      case 'dealer:fan': case 'house:shuffle': case 'snakeEyes:bite': case 'snakeEyes:trips':
        this.fan(e, 0.27, 7, 240, p);
        break;
      case 'dealer:riffle':
        for (const a of [-1.5, -0.45, 0.45, 1.5]) this.ray(e.x, e.y, e.angle + a, e.r, 260, p);
        break;
      case 'snakeEyes:cross':
        this.spokes(e, 4, 260, p);
        break;
      case 'snakeEyes:boxcars':
        this.spokes(e, 6, 240, p);
        break;
      case 'house:roulette':
        this.spokes(e, 5, 280, p);
        break;
      case 'dealer:dealt': {
        const a = Math.atan2(w.player.y - e.y, w.player.x - e.x);
        for (const d of [90, 160]) {
          g.line(e.x + Math.cos(a) * d + Math.sin(a) * 270, e.y + Math.sin(a) * d - Math.cos(a) * 270, a + Math.PI / 2, 540, 8, C.red, 0.2 + p * 0.4);
        }
        break;
      }
      case 'house:edict': case 'house:summon': case 'dealer:summon': case 'bookmaker:runners':
        g.put('px.rays', e.x, e.y, C.gold, 0.35 * p, w.time, (ringR * 1.4) / 110);
        break;
      default:
        g.put('px.dashRing', e.x, e.y, C.white, p, w.time * 2, ringR / 64);
    }
  }

  /** Whether a volleyed pattern still has one to throw. */
  private pending(e: Enemy, count: number): boolean {
    return e.state === 'windup' || (e.state === 'fire' && (e.data.step ?? 0) < count);
  }

  update(w: World): void {
    const g = this.ground;
    g.begin();
    this.status.begin();
    this.top.begin();
    const t = w.time;
    const p0 = w.player;
    for (const e of w.enemies) {
      if (e.dead) continue;
      if (e.spawnT > 0) {
        const k = 1 + Math.min(1, e.spawnT) * 1.6;
        g.put('px.disc', e.x, e.y, C.red, 0.14, 0, (e.r * 1.3) / 64);
        g.put('px.dashRing', e.x, e.y, C.redLight, 0.9, e.spawnT * 5, (e.r * 1.35 * k) / 64);
        continue;
      }
      if (e.kind === 'cooler') {
        const r = e.data.aura ?? AI.cooler.aura;
        const inside = Math.hypot(p0.x - e.x, p0.y - e.y) < r;
        g.put('px.disc', e.x, e.y, C.frost, inside ? 0.1 : 0.035, 0, r / 64);
        g.put('px.aura', e.x, e.y, C.frost, inside ? 0.65 : 0.33, t * 0.25, r / 128);
        for (let i = 0; i < 5; i++) {
          const a = i * 1.257 + t * 0.3;
          const d = r * (0.35 + 0.6 * ((i * 0.37 + t * 0.05) % 1));
          g.put('px.spark', e.x + Math.cos(a) * d, e.y + Math.sin(a) * d, C.frost, inside ? 0.5 : 0.3, a, 0.5);
        }
      }
      if (e.kind === 'shill') g.put('px.aura', e.x, e.y, C.gold, 0.22, -t * 0.3, (e.data.aura ?? AI.shill.aura) / 128);
      if (e.shielded) {
        g.put('px.disc', e.x, e.y, C.gold, 0.14, 0, (e.r + 11) / 64);
        this.status.put('px.dashRing', e.x, e.y, C.gold, 0.9, t * 1.4, (e.r + 11) / 64);
        for (const s of w.enemies) {
          if (s.id === e.data.shieldBy && !s.dead) { this.chain(s.x, s.y, e.x, e.y, C.gold, 0.75, (t * 1.5) % 1); break; }
        }
      }
      if (e.kind === 'snakeEyes' && e.data.partner !== undefined) {
        for (const o of w.enemies) {
          if (o.id === e.data.partner && !o.dead && o.id > e.id) this.chain(e.x, e.y, o.x, o.y, C.boneDim, 0.8, 0);
        }
      }
      if (e.data.drain) this.chain(e.x, e.y, p0.x, p0.y, C.redDark, 0.8, 1 - ((t * 2) % 1));
      if (e.burn > 0) {
        for (let i = 0; i < 3; i++) {
          const s = 0.55 + 0.25 * Math.sin(t * 13 + i * 2.1 + e.id);
          this.status.put('px.flame', e.x + (i - 1) * e.r * 0.62, e.y - e.r * (0.7 + (i === 1 ? 0.35 : 0)), 0x6fbf73, 0.95, 0, s);
        }
      }
      const prog = clamp01(1 - e.stateT / (e.stateLen || 1));
      const pattern = this.patterns.get(e.id);
      // Both are settled one volley ahead (see their prepare), and the last volley leaves nothing to mark.
      if (pattern === 'pilot:current' && this.pending(e, 2 + Math.min(e.data.phase ?? 0, 1))) this.current(e, w, prog);
      else if (pattern === 'bookmaker:heats' && this.pending(e, 3)) this.heats(e, w, prog);
      if (e.state === 'windup') this.windup(e, w, prog);
      else if (e.state === 'aim') {
        const locked = e.stateT <= AI.collector.lock;
        const len = 1100;
        this.top.line(e.x, e.y, e.angle, len, locked ? 9 : 2 + prog * 3, C.red, locked ? 0.75 : 0.35 + prog * 0.35);
        this.top.line(e.x, e.y, e.angle, len, locked ? 2.5 : 1, locked ? C.white : C.redLight, 0.95);
        this.top.put('px.spark', e.x + Math.cos(e.angle) * e.r * 2, e.y + Math.sin(e.angle) * e.r * 2, C.white, prog, t * 8, 0.7 + prog);
      }
    }

    let kept = 0;
    for (const m of this.marks) {
      const p = (w.time - m.at) / m.dur;
      if (p >= 1 || p < 0) continue;
      this.marks[kept++] = m;
      if (m.kind === 'blast') this.blast(m.x, m.y, m.r, p);
      else {
        g.put('px.ringThin', m.x, m.y, C.redLight, 0.9, 0, (m.r * (1 - p * 0.8)) / 64);
        g.put('px.spark', m.x, m.y, C.redLight, 0.9, p * 4, 2);
      }
    }
    this.marks.length = kept;
    g.end();
    this.status.end();
    this.top.end();
  }
}
