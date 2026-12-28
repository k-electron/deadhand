import { Container, Sprite } from 'pixi.js';
import { letterTexture } from './lettering';
import { C } from './palette';

/** Baked cap height and ink edge of a figure, then the cap height a plain hit is shown at. */
const FACE = 24;
const EDGE = 3.6;
const SHOWN = 15.5;
const CAP = 64;
const LIFE = 0.75;
/** Furthest a figure is pushed up to make room before it is let go. */
const HIGHEST = 120;
/** Furthest a new figure is put to one side of its mark. */
const ASIDE = 90;

function abbreviate(n: number): string {
  const units = ['', 'k', 'M', 'B', 'T'];
  let v = Math.max(1, Math.round(n));
  let u = 0;
  while (v >= 999.95 && u < units.length - 1) { v /= 1000; u++; }
  if (u === 0) return String(Math.round(v));
  if (v >= 1000) return n.toExponential(1).replace('+', '');
  // One decimal below a hundred, none above: 12.4k, 406k, 1.2M.
  return `${v >= 99.95 ? Math.round(v) : v.toFixed(1).replace(/\.0$/, '')}${units[u]}`;
}

interface Num {
  t: Container; text: string; enemy: number; value: number; crit: boolean; age: number; since: number; size: number;
  /** Where it was struck, how far it has been pushed up since, and its extent on the table. */
  x: number; y: number; lift: number; w: number; h: number;
}

type Box = Pick<Num, 'x' | 'y' | 'lift' | 'w' | 'h'>;

/** How far `box` must be pushed up to stand clear of all of `others`. */
function clearOf(box: Box, others: readonly Box[], rise: (b: Box) => number): number {
  let y = box.y - box.lift - rise(box);
  for (let moved = true; moved;) {
    moved = false;
    for (const o of others) {
      const oy = o.y - o.lift - rise(o);
      if (Math.abs(box.x - o.x) < (box.w + o.w) / 2 && Math.abs(y - oy) < (box.h + o.h) / 2 - 0.01) {
        y = oy - (box.h + o.h) / 2;
        moved = true;
      }
    }
  }
  return box.y - rise(box) - y;
}

/** Floating damage, with rapid hits on one enemy rolled into one figure. */
export class DamageNumbers {
  readonly root = new Container();
  private readonly pool: Num[] = [];
  private next = 0;
  private motion = true;

  /** Sets one figure in the cut lettering, centred on its container. */
  private set(n: Num, text: string): void {
    if (n.text === text) return;
    n.text = text;
    let x = 0;
    for (let i = 0; i < Math.max(text.length, n.t.children.length); i++) {
      let s = n.t.children[i] as Sprite | undefined;
      if (!s) {
        s = new Sprite();
        s.anchor.set(0, 0.5);
        n.t.addChild(s);
      }
      s.visible = i < text.length;
      if (!s.visible) continue;
      s.texture = letterTexture(text[i], FACE, 0, EDGE);
      s.x = x;
      x += s.texture.width - (EDGE + 2) * 2 + 2.5;
    }
    n.t.pivot.x = x / 2 + EDGE;
    n.w = x;
  }

  /** How far a figure has floated: nowhere with motion reduced. */
  private readonly rise = (n: Box & { age?: number }): number => (this.motion ? 46 * (n.age! - (n.age! * n.age!) / (2 * LIFE)) : 0);

  clear(): void {
    for (const n of this.pool) n.t.visible = false;
  }

  add(x: number, y: number, damage: number, crit: boolean, enemy: number): void {
    let n = this.pool.find((p) => p.t.visible && p.enemy === enemy && p.since < 0.14 && p.age < 0.4);
    const fresh = !n;
    if (n) {
      n.value += damage;
      n.crit ||= crit;
      n.age = 0.02;
    } else {
      n = this.pool[this.next];
      if (!n) {
        const t = new Container();
        this.root.addChild(t);
        n = { t, text: '', enemy, value: 0, crit: false, age: 0, since: 0, size: 1, x, y, lift: 0, w: 0, h: 0 };
        this.pool.push(n);
      }
      this.next = (this.next + 1) % CAP;
      Object.assign(n, { enemy, value: damage, crit, age: 0, x, y, lift: 0 });
      n.t.visible = false;
    }
    n.since = 0;
    this.set(n, n.crit ? `${abbreviate(n.value)}!` : abbreviate(n.value));
    // Bigger figures print bigger, so a great hand reads at a glance.
    n.size = Math.min(1.7, 0.62 + Math.log10(1 + n.value) * 0.17) * (n.crit ? 1.35 : 1);
    n.t.tint = n.crit ? C.gold : C.bone;
    const k = (n.size * SHOWN) / FACE;
    // Room to either side as well as above: two figures shoulder to shoulder read as one longer figure.
    n.w = (n.t.pivot.x - EDGE) * 2 * k + 9;
    n.h = n.size * SHOWN + 3;
    if (fresh) this.seat(n);
  }

  /** Puts a new figure where it has least far to go to stand clear: above its mark, or close beside a neighbour. */
  private seat(n: Num): void {
    const others = this.pool.filter((o) => o !== n && o.t.visible);
    const at = n.x;
    let best = Infinity;
    let column = at;
    for (const x of [at, ...others.flatMap((o) => [o.x - (o.w + n.w) / 2, o.x + (o.w + n.w) / 2])]) {
      if (Math.abs(x - at) > ASIDE) continue;
      n.x = x;
      const cost = clearOf(n, others, this.rise) + Math.abs(x - at) * 1.1;
      if (cost < best) [best, column] = [cost, x];
    }
    n.x = column;
    n.lift = clearOf(n, others, this.rise);
    n.t.position.set(n.x, n.y - n.lift);
    n.t.visible = true;
  }

  /** `motion` false (reduced motion) leaves every figure where it was put, at one size. */
  update(dt: number, motion = true): void {
    this.motion = motion;
    const live: Num[] = [];
    for (const n of this.pool) {
      if (!n.t.visible) continue;
      n.age += dt;
      n.since += dt;
      if (n.age >= LIFE) n.t.visible = false;
      else live.push(n);
    }
    // The newest keeps its mark; anything older that it would print over moves up out of its way.
    live.sort((a, b) => a.age - b.age);
    const placed: Num[] = [];
    for (const n of live) {
      n.lift = clearOf(n, placed, this.rise);
      if (n.lift > HIGHEST) {
        n.t.visible = false;
        continue;
      }
      placed.push(n);
      const pop = motion ? 1 + Math.max(0, 1 - n.age / 0.13) * 0.3 : 1;
      n.t.scale.set(((n.size * SHOWN) / FACE) * pop);
      n.t.position.set(n.x, n.y - n.lift - this.rise(n));
      n.t.alpha = Math.min(1, (LIFE - n.age) / 0.22);
    }
  }
}
