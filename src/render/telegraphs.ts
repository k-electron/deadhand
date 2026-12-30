import { Graphics } from 'pixi.js';
import type { GameEvent, Enemy, World } from '../shared/types';
import { SHOTS, angleTo, lead, patternName, target, wallSide, type Side } from '../sim/bosses';
import { obstacleAt } from '../sim/collide';
import { POTSHOT, WAKE } from '../sim/enemies';
import { AI, BEYOND, BOSS, OBJECTIVES } from '../sim/enemyConfig';
import type { Atlas } from './art/atlas';
import { C } from './palette';
import { Stamps } from './views';

const TAU = Math.PI * 2;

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
  /** Washes between the edges of a warning too full to draw shot by shot. */
  private readonly wash = new Graphics();
  private marks: Mark[] = [];
  private readonly patterns = new Map<number, string>();

  constructor(tex: Atlas) {
    this.ground = new Stamps(tex);
    this.status = new Stamps(tex);
    this.top = new Stamps(tex);
    this.ground.root.addChild(this.wash);
  }

  clear(): void {
    this.marks = [];
    this.patterns.clear();
    this.wash.clear();
    for (const s of [this.ground, this.status, this.top]) { s.begin(); s.end(); }
  }

  event(ev: Extract<GameEvent, { t: 'telegraph' }>, w: World): void {
    if (ev.kind === 'volatile') {
      this.marks.push({ x: ev.x, y: ev.y, r: AI.volatile.radius, at: w.time, dur: AI.volatile.delay, kind: 'blast' });
    } else if (ev.kind === 'collect') {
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

  /** Read off the boss itself: two dice can stand on one spot, where an event cannot say whose it was. */
  private nameOf(e: Enemy): string {
    return patternName(e) ?? this.patterns.get(e.id) ?? '';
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

  private ray(x: number, y: number, angle: number, from: number, len: number, p: number, tint: number = C.red): void {
    const g = this.ground;
    const ax = x + Math.cos(angle) * from, ay = y + Math.sin(angle) * from;
    g.line(ax, ay, angle, len, 4 + p * 5, tint, 0.3 + p * 0.3);
    g.line(ax, ay, angle, len * p, 2, tint === C.red ? C.redLight : tint, 0.95);
  }

  private fan(e: Enemy, angle: number, n: number, spread: number, len: number, p: number): void {
    for (let i = 0; i < n; i++) this.ray(e.x, e.y, angle + (i - (n - 1) / 2) * spread, e.r, len, p);
  }

  private spokes(e: Enemy, angle: number, n: number, len: number, p: number): void {
    for (let i = 0; i < n; i++) this.ray(e.x, e.y, angle + (i / n) * TAU, e.r, len, p);
  }

  /**
   * An Usher's torch light, where time runs for a player standing still. A hard-edged white-hot circle inside a red
   * one, with a beam from the torch: nothing like the Cooler's soft frost, or the gold of a Hold room.
   */
  private torchLight(e: Enemy, w: World): void {
    const g = this.ground;
    const r = AI.usher.light;
    const t = w.time;
    const inside = Math.hypot(w.player.x - e.x, w.player.y - e.y) < r;
    g.put('px.disc', e.x, e.y, C.white, inside ? 0.2 : 0.12, 0, r / 64);
    const cos = Math.cos(e.angle), sin = Math.sin(e.angle);
    g.put('px.wedge', e.x + (cos * r) / 2, e.y + (sin * r) / 2, C.white, inside ? 0.3 : 0.24, e.angle + Math.PI, r / 64, 5);
    g.put('px.ringThin', e.x, e.y, C.white, 1, 0, r / 64);
    g.put('px.ringThin', e.x, e.y, C.red, 0.95, 0, (r + 6) / 64);
    // Glare round the rim, pointing in.
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU + t * 0.2;
      g.put('px.wedge', e.x + Math.cos(a) * (r - 13), e.y + Math.sin(a) * (r - 13), C.white, inside ? 0.95 : 0.75, a + Math.PI, 13 / 64, 9 / 16);
    }
  }

  /** The chip a Pit Boss has called down: where it will land, who called it, and the chip on its way. */
  private drop(e: Enemy, p: number): void {
    const g = this.ground;
    const { tx, ty } = e.data as { tx: number; ty: number };
    const r = AI.pitboss.radius;
    this.blast(tx, ty, r, p);
    // The mark is the shadow of a giant chip: eight edge spots round the rim tell it from any other blast.
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      g.line(tx + Math.cos(a) * (r - 18), ty + Math.sin(a) * (r - 18), a, 18, 16, C.bone, 0.55 + 0.4 * p);
    }
    // His pointing finger, carried to the mark.
    const angle = Math.atan2(ty - e.y, tx - e.x);
    const len = Math.hypot(tx - e.x, ty - e.y) - r;
    for (let d = e.r + 26; d < len - 6; d += 26) g.line(e.x + Math.cos(angle) * d, e.y + Math.sin(angle) * d, angle, 14, 4, C.redLight, 0.85);
    g.put('px.dashRing', tx, ty, C.white, 0.95, p * 2, 36 / 64);
    g.put('px.disc', tx, ty, C.black, 0.25 + 0.35 * p, 0, (34 * (0.4 + 0.6 * p)) / 64);
    // It drops faster as it comes, and is see-through until it is nearly down, so it hides nobody for long.
    const high = (1 - p * p) * 230;
    this.status.put('e.pitboss.chip', tx, ty - high, 0xffffff, 0.45 + 0.5 * p * p, (1 - p) * 2.4, 1.2 - 0.2 * p);
  }

  /** The ground between two bearings that shot will sweep. */
  private sector(x: number, y: number, a0: number, a1: number, r: number, p: number): void {
    for (const [reach, alpha] of [[r, 0.11], [r * p, 0.1]]) {
      if (reach! > 1) this.wash.moveTo(x, y).arc(x, y, reach!, Math.min(a0, a1), Math.max(a0, a1)).closePath().fill({ color: C.red, alpha: alpha! });
    }
  }

  /** A curved arrow: the shot, or the way through it, moves round from `from` by `by` as the attack goes on. */
  private turns(x: number, y: number, r: number, from: number, by: number, tint: number = C.redLight): void {
    const end = from + by;
    this.wash.moveTo(x + Math.cos(from) * r, y + Math.sin(from) * r)
      .arc(x, y, r, from, end, by < 0).stroke({ width: 3, color: tint, alpha: 0.9 });
    this.ground.put('px.chevron', x + Math.cos(end) * r, y + Math.sin(end) * r, tint, 0.95, end + Math.sign(by) * Math.PI / 2, 0.6);
  }

  /**
   * Chevrons marching out along a warning: this volley is the first of several. They stay close by the boss, where the
   * player is not standing on them.
   */
  private more(x: number, y: number, angle: number, from: number, time: number): void {
    for (let i = 0; i < 3; i++) {
      const k = (i + time * 1.6) % 3;
      const d = from + k * 22;
      const at = [x + Math.cos(angle) * d, y + Math.sin(angle) * d] as const;
      this.ground.put('px.chevron', ...at, C.black, 0.9, angle, 1.5);
      this.ground.put('px.chevron', ...at, C.redLight, 1 - k * 0.15, angle, 1);
    }
  }

  private moreRings(e: Enemy, time: number): void {
    const k = (time * 0.9) % 1;
    this.ground.put('px.dashRing', e.x, e.y, C.redLight, 0.8 * (1 - k), 0, (e.r + 70 + k * 90) / 64);
  }

  /** Shot going out all round on bearings not yet settled: the count is told, the places are not. */
  private burst(x: number, y: number, n: number, r: number, p: number, time: number): void {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + time * 2.4;
      this.ground.put('px.chevron', x + Math.cos(a) * r * (0.75 + 0.25 * p), y + Math.sin(a) * r * (0.75 + 0.25 * p), C.redLight, 0.65 + 0.35 * p, a, 0.8);
    }
    this.ground.put('px.ringThin', x, y, C.redLight, 0.35, 0, (r * (0.75 + 0.25 * p) - 9) / 64);
  }

  /** A ring of shot with doorways: a tick for every bullet, and bone posts either side of each way through. */
  private doorRing(e: Enemy, n: number, offset: number, gaps: readonly number[], width: number, p: number): void {
    // Clear of the boss's own ring, or the ticks cannot be told from it.
    const from = e.r + 58;
    for (let i = 0; i < n; i++) {
      const a = offset + (i / n) * TAU;
      if (gaps.some((g) => Math.abs(Math.atan2(Math.sin(a - g), Math.cos(a - g))) < width / 2)) continue;
      this.ray(e.x, e.y, a, from, 40, p);
    }
    for (const gap of gaps) {
      for (const side of [-1, 1]) {
        const a = gap + (side * width) / 2;
        this.ground.line(e.x + Math.cos(a) * e.r, e.y + Math.sin(a) * e.r, a, 122, 4, C.bone, 0.9);
      }
    }
  }

  /** How far a straight rush gets before a wall or a chip stack ends it, the way the sim tests for them. */
  private reach(e: Enemy, w: World, max: number): number {
    const m = e.r + AI.wallMargin;
    const cos = Math.cos(e.angle), sin = Math.sin(e.angle);
    let t = Math.min(
      max,
      cos > 0 ? (w.arena.w - m - e.x) / cos : cos < 0 ? (m - e.x) / cos : max,
      sin > 0 ? (w.arena.h - m - e.y) / sin : sin < 0 ? (m - e.y) / sin : max,
    );
    for (const o of w.obstacles) {
      if (o.dead) continue;
      const along = (e.x - o.x) * cos + (e.y - o.y) * sin;
      const inside = (e.x - o.x) ** 2 + (e.y - o.y) ** 2 - (o.r + e.r) ** 2;
      const hit = along * along - inside;
      if (along < 0 && hit > 0) t = Math.min(t, -along - Math.sqrt(hit));
    }
    return Math.max(0, t);
  }

  /** The shot thrown where a rush ends. */
  private landing(x: number, y: number, bearings: readonly number[], r: number, p: number): void {
    for (const a of bearings) this.ray(x, y, a, r + 6, 26, p);
  }

  private rush(e: Enemy, w: World, max: number, bearings: readonly number[], p: number): void {
    const t = this.reach(e, w, max);
    this.lane(e.x, e.y, e.angle, t + e.r, e.r, p);
    this.landing(e.x + Math.cos(e.angle) * t, e.y + Math.sin(e.angle) * t, bearings, e.r, p);
  }

  /** A boss's charge is not stopped by a wall: it slides along it for what is left. */
  private charge(e: Enemy, w: World, p: number): void {
    const d = SHOTS.dash;
    const m = e.r + AI.wallMargin;
    const full = d.speed * d.time;
    const cos = Math.cos(e.angle), sin = Math.sin(e.angle);
    const x = Math.max(m, Math.min(w.arena.w - m, e.x + cos * full));
    const y = Math.max(m, Math.min(w.arena.h - m, e.y + sin * full));
    const t = Math.min(
      full,
      cos > 0 ? Math.max(0, w.arena.w - m - e.x) / cos : cos < 0 ? Math.min(0, m - e.x) / cos : full,
      sin > 0 ? Math.max(0, w.arena.h - m - e.y) / sin : sin < 0 ? Math.min(0, m - e.y) / sin : full,
    );
    const hx = e.x + cos * t, hy = e.y + sin * t;
    this.lane(e.x, e.y, e.angle, t + e.r, e.r, p);
    const slide = Math.hypot(x - hx, y - hy);
    if (slide > 0.5) this.lane(hx, hy, Math.atan2(y - hy, x - hx), slide + e.r, e.r, p);
    const n = d.ring + (e.data.phase ?? 0) * d.perPhase;
    this.landing(x, y, Array.from({ length: n }, (_, i) => e.angle + (i / n) * TAU), e.r, p);
  }

  /** The edge a wall of shot will come from. */
  private edge(side: Side, w: World, p: number): void {
    const g = this.ground;
    const upright = side < 2;
    const len = upright ? w.arena.h : w.arena.w;
    const at = side === 0 || side === 2 ? 14 : (upright ? w.arena.w : w.arena.h) - 14;
    const into = [0, Math.PI, Math.PI / 2, -Math.PI / 2][side]!;
    const step = side === 0 || side === 2 ? 24 : -24;
    g.line(upright ? at : 0, upright ? 0 : at, upright ? Math.PI / 2 : 0, len, 26, C.red, 0.3 + 0.35 * p);
    for (let d = 50; d < len - 20; d += 90) {
      g.put('px.chevron', upright ? at + step : d, upright ? d : at + step, C.redLight, 0.5 + 0.45 * p, into, 1.3);
    }
  }

  /** Where each card of the Dealer's dealt lines will hang. */
  private dealt(e: Enemy, w: World, p: number): void {
    const t = SHOTS.dealt;
    const g = this.ground;
    const dir = angleTo(e, w.player);
    const sin = Math.sin(dir), cos = Math.cos(dir);
    for (let k = 0; k < t.rows + Math.min(e.data.phase ?? 0, t.extra); k++) {
      const d = t.near + k * t.apart;
      let last: { x: number; y: number } | null = null;
      for (let i = 0; i < t.cards; i++) {
        const off = (i - (t.cards - 1) / 2) * t.spacing;
        const x = e.x + cos * d - sin * off;
        const y = e.y + sin * d + cos * off;
        if (x < t.margin || y < t.margin || x > w.arena.w - t.margin || y > w.arena.h - t.margin || Math.hypot(x - w.player.x, y - w.player.y) < t.clear) {
          last = null;
          continue;
        }
        if (last) g.line(last.x, last.y, dir + Math.PI / 2, t.spacing, 6, C.red, 0.2 + p * 0.35);
        g.put('px.disc', x, y, C.red, 0.3 + p * 0.3, 0, 9 / 64);
        g.put('px.ringThin', x, y, C.redLight, 0.95, 0, 9 / 64);
        last = { x, y };
      }
    }
  }

  /** The way the cards already hanging in the air are about to fly. */
  private hung(e: Enemy, w: World, name: string): void {
    const ids = new Set<number>();
    for (let i = 0; i < (e.data.hung ?? 0); i++) ids.add(e.data[`h${i}`]!);
    for (const b of w.bullets) {
      if (b.dead || !ids.has(b.id)) continue;
      const a = name === 'house:grid'
        ? ((e.data.launched ?? 0) === 0 ? 0 : Math.PI / 2) + (e.data.turn! > 0 ? 0 : Math.PI)
        : Math.atan2(e.data.ty! - b.y, e.data.tx! - b.x);
      this.ground.put('px.chevron', b.x + Math.cos(a) * 19, b.y + Math.sin(a) * 19, C.redLight, 0.8, a, 0.55);
    }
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
    const elite = e.elite ? 1 : 0;
    const round = (n: number, offset: number): number[] => Array.from({ length: n }, (_, i) => offset + (i / n) * TAU);
    switch (e.kind) {
      case 'die':
        this.rush(e, w, AI.die.dashSpeed * AI.die.dash * swift, round(AI.die.pips, e.angle + Math.PI / AI.die.pips), p);
        break;
      case 'bouncer':
        this.rush(e, w, AI.bouncer.chargeSpeed * AI.bouncer.charge * swift, round(AI.bouncer.slam, e.angle), p);
        break;
      case 'shark':
        this.rush(e, w, AI.shark.lungeSpeed * AI.shark.lunge * swift, WAKE.map((a) => e.angle + a), p);
        break;
      case 'croupier':
        this.fan(e, e.angle, e.data.mark ? OBJECTIVES.hunt.cards : AI.croupier.cards + elite * 2, AI.croupier.spread, 150, p);
        break;
      case 'shill': case 'cooler':
        this.fan(e, e.angle, POTSHOT.cards, POTSHOT.step, 150, p);
        break;
      case 'cherry':
        this.blast(e.x, e.y, 40, p);
        this.burst(e.x, e.y, AI.cherry.ring + elite * 4, 104, p, w.time);
        break;
      case 'roulette': {
        const n = AI.roulette.arms + elite;
        this.spokes(e, e.angle, n, 150, p);
        for (let i = 0; i < n; i++) this.turns(e.x, e.y, e.r + 150, e.angle + (i / n) * TAU, 0.3 * e.data.dir!);
        break;
      }
      case 'ante':
        this.burst(e.x, e.y, AI.ante.ring, e.r + 66, p, w.time);
        break;
      case 'usher':
        this.fan(e, e.angle, POTSHOT.cards, POTSHOT.step, 150, p);
        break;
      case 'pitboss':
        this.drop(e, p);
        break;
      default:
        if (e.boss) this.bossWindup(e, w, p);
    }
  }

  /**
   * What the boss's next shot will do, pattern by pattern. Most aimed patterns take their aim again as the first volley
   * leaves (see `aimed` in the sim), so their warnings follow the target to the end rather than hold still with the boss.
   */
  private bossWindup(e: Enemy, w: World, p: number): void {
    const name = this.nameOf(e);
    const g = this.ground;
    const t = w.time;
    const { x, y } = e;
    const phase = e.data.phase ?? 0;
    const aim = angleTo(e, target(w));
    const ringR = e.r + 46;
    g.put('px.ringThin', x, y, C.redLight, 0.9, 0, (ringR * (1.6 - 0.6 * p)) / 64);
    g.put('px.disc', x, y, C.red, 0.12 + 0.18 * p, 0, (ringR * p) / 64);
    /** An aimed volley with more to come. */
    const volley = (angle: number, n: number, step: number, len: number): void => {
      this.fan(e, angle, n, step, len, p);
      this.more(x, y, angle, e.r + 58, t);
    };
    const arms = (n: number, len: number, turn: number): void => {
      this.spokes(e, e.angle, n, len, p);
      for (let i = 0; i < n; i++) this.turns(x, y, e.r + len, e.angle + (i / n) * TAU, turn);
    };
    switch (name) {
      case 'snakeEyes:dash': case 'bookmaker:finish':
        this.charge(e, w, p);
        break;
      case 'pilot:current': case 'bookmaker:heats':
        g.put('px.dashRing', x, y, C.white, p, t * 2, ringR / 64);
        break;
      case 'pilot:wheel':
        arms(SHOTS.wheel.arms + phase, 260, SHOTS.wheel.turn * 2.5);
        break;
      case 'pilot:horn':
        volley(aim, SHOTS.horn.cards, SHOTS.horn.step, 240);
        break;
      case 'bookmaker:odds':
        volley(aim, SHOTS.odds.cards, SHOTS.odds.step, 260);
        break;
      case 'founder:collect':
        volley(aim, SHOTS.collect.cards, SHOTS.collect.step, 260);
        break;
      case 'dealer:fan':
        volley(aim + SHOTS.fan.offset, SHOTS.fan.cards, SHOTS.fan.step, 240);
        break;
      case 'house:shuffle': {
        const s = SHOTS.shuffle;
        const mid = aim + s.offset;
        const half = ((s.cards - 1) / 2) * s.step;
        this.sector(x, y, mid - half, mid + half, e.r + 260, p);
        volley(mid, s.cards, s.step, 260);
        for (const side of [-1, 1]) {
          const a = mid + side * half;
          g.line(x + Math.cos(a) * e.r, y + Math.sin(a) * e.r, a, 280, 4, C.redLight, 0.95);
        }
        break;
      }
      case 'snakeEyes:trips':
        for (const side of SHOTS.trips.sides) volley(aim + side, SHOTS.trips.cards, SHOTS.trips.step, 240);
        break;
      case 'snakeEyes:bite': {
        const half = SHOTS.bite.wobble;
        this.sector(x, y, aim - half, aim + half, e.r + 260, p);
        volley(aim, 3, half, 260);
        break;
      }
      case 'dealer:riffle': {
        const s = SHOTS.riffle;
        const inner = s.wide - ((s.volleys - 1) / s.volleys) * s.close;
        for (const side of [-1, 1]) {
          this.sector(x, y, aim + side * inner, aim + side * s.wide, e.r + 260, p);
          this.ray(x, y, aim + side * s.wide, e.r, 260, p);
          this.ray(x, y, aim + side * inner, e.r, 260, p);
          this.turns(x, y, e.r + 190, aim + side * (s.wide - 0.08), -side * (s.wide - inner - 0.16));
        }
        // The odd card straight up the middle.
        this.ray(x, y, aim, e.r, 120, p);
        break;
      }
      case 'dealer:rings': {
        const n = SHOTS.rings.cards + phase * SHOTS.rings.perPhase;
        this.spokes(e, e.angle, n, 130, p);
        this.moreRings(e, t);
        break;
      }
      case 'dealer:dealt':
        this.dealt(e, w, p);
        break;
      case 'snakeEyes:cross': case 'snakeEyes:boxcars': {
        const s = name === 'snakeEyes:cross' ? SHOTS.cross : SHOTS.boxcars;
        arms(s.arms, 250, (e.id % 2 ? s.turn : -s.turn) * 2);
        break;
      }
      case 'snakeEyes:five': {
        const s = SHOTS.five;
        this.doorRing(e, s.cards, 0, [e.angle, e.angle + Math.PI], s.width, p);
        for (const door of [e.angle, e.angle + Math.PI]) this.turns(x, y, e.r + 136, door, 0.5, C.bone);
        this.moreRings(e, t);
        break;
      }
      case 'snakeEyes:snake': {
        const s = SHOTS.snake;
        this.doorRing(e, s.cards, 0, [aim], s.width, p);
        this.turns(x, y, e.r + 136, aim, e.id % 2 ? s.drift : -s.drift, C.bone);
        this.moreRings(e, t);
        break;
      }
      case 'house:roulette': {
        // Which way it spins is drawn as it opens fire, so both are marked.
        const n = SHOTS.roulette.arms + phase;
        this.spokes(e, e.angle, n, 250, p);
        for (let i = 0; i < n; i++) {
          for (const side of [-1, 1]) this.turns(x, y, e.r + 250, e.angle + (i / n) * TAU, side * 0.22);
        }
        break;
      }
      case 'house:jackpot': {
        const s = SHOTS.jackpot;
        const g0 = angleTo(e, w.player) - s.doors;
        this.doorRing(e, s.cards, 0, [g0, g0 + Math.PI], s.width, p);
        arms(s.arms, 250, s.turn);
        this.moreRings(e, t);
        break;
      }
      case 'house:wall': {
        this.edge(wallSide(w), w, p);
        const s = SHOTS.volley;
        if (phase > 0) volley(angleTo(e, lead(w, e, s.speed)), s.cards, s.step, 240);
        break;
      }
      case 'founder:hands': {
        const s = SHOTS.hands;
        const turn = e.data.turn!;
        /** `first` is the volley this hand joins on. */
        const hand = (start: number, rate: number, first = 0): void => {
          const from = start + first * rate * turn;
          const by = (s.volleys - 1 - first) * rate * turn;
          this.sector(x, y, from, from + by, e.r + 230, p);
          this.ray(x, y, from, e.r, 250, p);
          g.line(x + Math.cos(from + by) * e.r, y + Math.sin(from + by) * e.r, from + by, 230, 3, C.redLight, 0.6);
          this.turns(x, y, e.r + 180, from + 0.12 * Math.sign(by), by - 0.24 * Math.sign(by));
        };
        hand(e.angle, s.sweep);
        hand(e.angle + Math.PI, -s.back);
        if (phase > 1) hand(e.angle + Math.PI / 2, s.sweep, 1);
        break;
      }
      case 'founder:interest': {
        const s = SHOTS.interest;
        const pl = w.player;
        g.put('px.ringThin', pl.x, pl.y, C.redLight, 0.2 + 0.35 * p, 0, s.radius / 64);
        for (let i = 0; i < s.cards; i++) {
          const a = (i / s.cards) * TAU;
          const d = s.radius - 12 - 30 * p;
          g.put('px.chevron', pl.x + Math.cos(a) * d, pl.y + Math.sin(a) * d, C.redLight, 0.4 + 0.45 * p, a + Math.PI, 0.7);
        }
        break;
      }
      case 'founder:watch': {
        const n = BEYOND.watch.count + phase - 1;
        for (let i = 0; i < n; i++) this.ray(x, y, angleTo(e, w.player) + (i - (n - 1) / 2) * SHOTS.watch.step, e.r, 300, p, C.gold);
        break;
      }
      case 'house:edict': case 'house:summon': case 'dealer:summon': case 'bookmaker:runners':
      case 'founder:edict': case 'founder:summon':
        g.put('px.rays', x, y, C.gold, 0.35 * p, t, (ringR * 1.4) / 110);
        break;
      default:
        g.put('px.dashRing', x, y, C.white, p, t * 2, ringR / 64);
    }
  }

  /** A boss's second hand: thin aim lines over whatever else it is doing, turning white as they stop following. */
  private flick(e: Enemy): void {
    const t = BOSS.second;
    const p = clamp01(1 - e.data.flick! / t.warn);
    const locked = e.data.flick! <= t.lock;
    for (let i = 0; i < t.cards; i++) {
      this.ray(e.x, e.y, e.data.aim! + (i - (t.cards - 1) / 2) * t.step, e.r, 320, p, locked ? C.bone : C.red);
    }
  }

  /** Whether a volleyed pattern still has one to throw. */
  private pending(e: Enemy, count: number): boolean {
    return e.state === 'windup' || (e.state === 'fire' && (e.data.step ?? 0) < count);
  }

  update(w: World): void {
    const g = this.ground;
    g.begin();
    this.wash.clear();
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
      if (e.kind === 'usher') this.torchLight(e, w);
      // The chip that has just landed lies there while he straightens up.
      if (e.kind === 'pitboss' && e.state === 'recover') {
        g.put('e.pitboss.chip', e.data.tx!, e.data.ty!, 0xffffff, clamp01(e.stateT / (e.stateLen || 1)), 0.5);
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
      const pattern = e.boss ? this.nameOf(e) : '';
      // Both are settled one volley ahead (see their prepare), and the last volley leaves nothing to mark.
      if (pattern === 'pilot:current' && this.pending(e, 2 + Math.min(e.data.phase ?? 0, 1))) this.current(e, w, prog);
      else if (pattern === 'bookmaker:heats' && this.pending(e, 3)) this.heats(e, w, prog);
      if (pattern === 'house:wall' && e.state === 'fire' && (e.data.step ?? 0) < 3) this.edge(e.data.side as Side, w, 1);
      if (e.state === 'fire' && (pattern === 'house:grid' || pattern === 'founder:interest')) this.hung(e, w, pattern);
      if (e.boss && e.data.flick! > 0) this.flick(e);
      if (e.state === 'windup') this.windup(e, w, prog);
      // The step between the warning and the first volley.
      else if (e.boss && e.state === 'fire' && e.data.clock === 0) this.bossWindup(e, w, 1);
      else if (e.state === 'aim') {
        const locked = e.stateT <= AI.collector.lock;
        let len = 0;
        while (len < 1600) {
          const bx = e.x + Math.cos(e.angle) * len, by = e.y + Math.sin(e.angle) * len;
          if (bx < 0 || by < 0 || bx > w.arena.w || by > w.arena.h || obstacleAt(w.obstacles, bx, by, AI.collector.r)) break;
          len += 8;
        }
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
