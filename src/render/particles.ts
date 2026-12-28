import { Container, MeshSimple, Sprite, Texture } from 'pixi.js';
import type { Atlas } from './art/atlas';

const CAP = 600;
const STAINS = 48;
const CUTS = 24;
const CUT_LIFE = 0.7;

interface Burst {
  key: string;
  x: number; y: number;
  n: number;
  tints: readonly number[];
  speed: number;
  life: number;
  size?: number;
  /** Direction and cone width; all round by default. */
  angle?: number; spread?: number;
  gravity?: number;
  drag?: number;
  spin?: number;
  jitter?: number;
  /** Shrink to nothing instead of only fading. */
  shrink?: boolean;
}

interface Bit {
  s: Sprite;
  vx: number; vy: number; drag: number; gravity: number; spin: number;
  age: number; life: number; size: number; alpha: number; shrink: boolean; live: boolean;
}

interface Half { mesh: MeshSimple; vx: number; vy: number; spin: number }
interface Cut { halves: [Half, Half]; slash: Sprite; age: number }

/** Pooled confetti, ink, corpse halves and floor stains. */
export class Particles {
  readonly stainLayer = new Container();
  readonly cutLayer = new Container();
  readonly root = new Container();
  private readonly bits: Bit[] = [];
  private next = 0;
  private readonly stains: { s: Sprite; age: number }[] = [];
  private nextStain = 0;
  private readonly cuts: Cut[] = [];
  private nextCut = 0;
  private calm = false;

  constructor(private readonly tex: Atlas) {}

  setCalm(calm: boolean): void {
    this.calm = calm;
  }

  clear(): void {
    for (const b of this.bits) { b.live = false; b.s.visible = false; }
    for (const s of this.stains) s.s.visible = false;
    for (const c of this.cuts) this.hideCut(c);
  }

  private bit(): Bit {
    let b = this.bits[this.next];
    if (!b) {
      const s = new Sprite();
      s.anchor.set(0.5);
      this.root.addChild(s);
      b = { s, vx: 0, vy: 0, drag: 0, gravity: 0, spin: 0, age: 0, life: 1, size: 1, alpha: 1, shrink: false, live: false };
      this.bits.push(b);
    }
    this.next = (this.next + 1) % CAP;
    return b;
  }

  burst(o: Burst): void {
    const n = this.calm ? Math.ceil(o.n * 0.4) : o.n;
    const spread = o.spread ?? Math.PI * 2;
    const texture = this.tex(o.key);
    for (let i = 0; i < n; i++) {
      const b = this.bit();
      const a = (o.angle ?? 0) + (Math.random() - 0.5) * spread;
      const v = o.speed * (0.35 + Math.random() * 0.65) * (this.calm ? 0.55 : 1);
      const j = o.jitter ?? 0;
      b.s.texture = texture;
      b.s.position.set(o.x + (Math.random() - 0.5) * j, o.y + (Math.random() - 0.5) * j);
      b.s.rotation = Math.random() * Math.PI * 2;
      b.s.tint = o.tints[(Math.random() * o.tints.length) | 0];
      b.vx = Math.cos(a) * v;
      b.vy = Math.sin(a) * v;
      b.drag = o.drag ?? 4;
      b.gravity = o.gravity ?? 0;
      b.spin = (Math.random() - 0.5) * (o.spin ?? 14);
      b.age = 0;
      b.life = o.life * (0.6 + Math.random() * 0.6);
      b.size = (o.size ?? 1) * (0.65 + Math.random() * 0.7);
      b.alpha = 1;
      b.shrink = o.shrink ?? false;
      b.live = true;
      b.s.scale.set(b.size);
      b.s.alpha = 1;
      b.s.visible = true;
    }
  }

  /** A single still image that fades: dash afterimages and muzzle flashes. */
  ghost(texture: Texture, x: number, y: number, tint: number, alpha: number, life: number, sx: number, sy = sx, rotation = 0): void {
    const b = this.bit();
    b.s.texture = texture;
    b.s.position.set(x, y);
    b.s.rotation = rotation;
    b.s.tint = tint;
    b.s.scale.set(sx, sy);
    b.s.alpha = alpha;
    b.s.visible = true;
    b.vx = b.vy = b.drag = b.gravity = b.spin = 0;
    b.age = 0;
    b.life = life;
    b.size = 0;
    b.alpha = alpha;
    b.shrink = false;
    b.live = true;
  }

  /** Ink left on the felt. */
  stain(x: number, y: number, size: number, tint: number): void {
    let s = this.stains[this.nextStain];
    if (!s) {
      const sprite = new Sprite(this.tex('px.splat'));
      sprite.anchor.set(0.5);
      this.stainLayer.addChild(sprite);
      s = { s: sprite, age: 0 };
      this.stains.push(s);
    }
    this.nextStain = (this.nextStain + 1) % STAINS;
    s.age = 0;
    s.s.position.set(x, y);
    s.s.rotation = Math.random() * Math.PI * 2;
    s.s.scale.set(size, size * 0.8);
    s.s.tint = tint;
    s.s.visible = true;
  }

  private hideCut(c: Cut): void {
    c.age = CUT_LIFE;
    c.slash.visible = false;
    for (const h of c.halves) h.mesh.visible = false;
  }

  private makeCut(texture: Texture): Cut {
    const half = (): Half => {
      const mesh = new MeshSimple({ texture, vertices: new Float32Array(8), uvs: new Float32Array(8), indices: new Uint32Array([0, 1, 2, 0, 2, 3]) });
      mesh.autoUpdate = false;
      this.cutLayer.addChild(mesh);
      return { mesh, vx: 0, vy: 0, spin: 0 };
    };
    const slash = new Sprite(this.tex('px.white'));
    slash.anchor.set(0.5);
    this.cutLayer.addChild(slash);
    return { halves: [half(), half()], slash, age: CUT_LIFE };
  }

  /** Slices a silhouette in two along a slanted line and lets the pieces fall apart. */
  cut(texture: Texture, x: number, y: number, sx: number, sy: number, rotation: number): void {
    let c = this.cuts[this.nextCut];
    if (!c) {
      c = this.makeCut(texture);
      this.cuts.push(c);
    }
    this.nextCut = (this.nextCut + 1) % CUTS;
    const w = texture.frame.width, h = texture.frame.height;
    const slope = (Math.random() < 0.5 ? -1 : 1) * (0.14 + Math.random() * 0.14);
    const left = 0.5 - slope, right = 0.5 + slope;
    const angle = Math.atan2((right - left) * h, w);
    c.halves.forEach((part, i) => {
      const quad = i === 0 ? [0, 0, 1, 0, 1, right, 0, left] : [0, left, 1, right, 1, 1, 0, 1];
      const { mesh } = part;
      mesh.texture = texture;
      const verts = mesh.vertices as Float32Array;
      const uvs = mesh.geometry.getBuffer('aUV');
      const data = uvs.data as Float32Array;
      for (let k = 0; k < 4; k++) {
        verts[k * 2] = (quad[k * 2] - 0.5) * w;
        verts[k * 2 + 1] = (quad[k * 2 + 1] - 0.5) * h;
        data[k * 2] = quad[k * 2];
        data[k * 2 + 1] = quad[k * 2 + 1];
      }
      mesh.geometry.getBuffer('aPosition').update();
      uvs.update();
      mesh.position.set(x, y);
      mesh.scale.set(sx, sy);
      mesh.rotation = rotation;
      mesh.alpha = 1;
      mesh.visible = true;
      const dir = (i === 0 ? -1 : 1) * (this.calm ? 24 : 85);
      part.vx = -Math.sin(angle) * dir + (i === 0 ? -8 : 8);
      part.vy = Math.cos(angle) * dir;
      part.spin = (i === 0 ? -1 : 1) * (this.calm ? 0.2 : 0.9);
    });
    c.slash.visible = true;
    c.slash.position.set(x, y);
    c.slash.rotation = angle + rotation;
    c.slash.scale.set((w * Math.abs(sx) * 1.25) / 8, 4 / 8);
    c.age = 0;
  }

  /** `dt` is slowed along with the world; `realDt` is not. */
  update(dt: number, realDt: number): void {
    for (const b of this.bits) {
      if (!b.live) continue;
      b.age += dt;
      if (b.age >= b.life) { b.live = false; b.s.visible = false; continue; }
      const damp = Math.exp(-b.drag * dt);
      b.vx *= damp;
      b.vy = b.vy * damp + b.gravity * dt;
      b.s.x += b.vx * dt;
      b.s.y += b.vy * dt;
      b.s.rotation += b.spin * dt;
      const left = 1 - b.age / b.life;
      b.s.alpha = b.alpha * Math.min(1, left * 2.4);
      if (b.shrink) b.s.scale.set(b.size * left);
    }
    for (const s of this.stains) {
      if (!s.s.visible) continue;
      s.age += realDt;
      s.s.alpha = 0.55 * Math.min(1, (14 - s.age) / 6);
      if (s.age > 14) s.s.visible = false;
    }
    for (const c of this.cuts) {
      if (c.age >= CUT_LIFE) continue;
      c.age += dt;
      if (c.age >= CUT_LIFE) { this.hideCut(c); continue; }
      const k = c.age / CUT_LIFE;
      for (const h of c.halves) {
        h.mesh.x += h.vx * dt;
        h.mesh.y += h.vy * dt;
        h.vy += 60 * dt;
        h.mesh.rotation += h.spin * dt;
        h.mesh.alpha = Math.min(1, (1 - k) * 1.7);
      }
      c.slash.alpha = Math.max(0, 1 - k * 4);
      c.slash.visible = c.slash.alpha > 0;
    }
  }
}
