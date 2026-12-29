// Who hit you: brackets round the culprit, a streak from it to the player and its name, all in bone on ink, which
// nothing else on the table wears. Drawn over the print pass in screen pixels, on real time.
import { CanvasSource, Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { Enemy, GameEvent, World } from '../shared/types';
import type { Atlas } from './art/atlas';
import { blameText, edgePoint, hudBoxes, inView, markAlpha, MARK_S, placeTag, type Box, type Point } from './blame-place';
import type { Camera } from './camera';
import { lettering, letterTexture } from './lettering';
import { C } from './palette';
import { still } from './enemies';
import { Stamps } from './views';

type Hit = Extract<GameEvent, { t: 'playerHit' }>;

const CAP = 15;
const TAG_H = CAP + 13;
/** The culprit's picture in its name tag, square: on top of the player it is hard to make out. */
const PIC = TAG_H - 2;
/** Seconds the brackets take to close on the culprit. */
const SNAP = 0.12;
/** The dimmed table at a death is painted this many times smaller than the screen. */
const COARSE = 4;

export class Blame {
  readonly root = new Container();
  /** The enemy the mark is on, for its own drawing to be picked out. 0 when there is none. */
  lit = 0;
  /** Where the culprit's mark and name are on the screen, for a stamp to keep off. */
  keep: { x: number; y: number; half: number; across: number } | undefined;
  private readonly marks: Stamps;
  private readonly tag = new Container();
  private readonly slab = new Graphics();
  private readonly pics = [new Sprite(), new Sprite()];
  private readonly name: Sprite = lettering(' ', CAP, C.bone, 1);
  private readonly dim = new Sprite();
  private canvas: HTMLCanvasElement | null = null;
  private dimmed = '';
  private hit: Hit | null = null;
  private dead = false;
  private age = 0;
  private side = -1;
  private tagW = 0;
  /** The culprit's radius on the table, remembered for after it has gone. */
  private r = 16;
  private hud: Box[] = [];
  private size = '';
  private readonly at: Point = { x: 0, y: 0 };
  private readonly spot: Point = { x: 0, y: 0 };
  private readonly me: Point = { x: 0, y: 0 };
  private readonly player: Box = { x: 0, y: 0, w: 0, h: 0 };

  constructor(private readonly tex: Atlas) {
    this.marks = new Stamps(tex);
    for (const s of this.pics) s.anchor.set(0.5);
    this.tag.addChild(this.slab, ...this.pics, this.name);
    this.dim.visible = false;
    this.root.addChild(this.dim, this.marks.root, this.tag);
    this.clear();
  }

  clear(): void {
    this.hit = null;
    this.tagW = 0;
    this.dead = false;
    this.lit = 0;
    this.keep = undefined;
    this.dim.visible = false;
    this.tag.visible = false;
    this.marks.begin();
    this.marks.end();
  }

  /** A newer hit takes the place of the last. */
  show(ev: Hit): void {
    if (this.dead) return;
    this.hit = ev;
    this.age = 0;
    this.side = -1;
    this.r = 16;
    this.tag.visible = false;
    if (!ev.by) return;
    const text = blameText(ev.how, ev.by.kind);
    this.name.texture = letterTexture(text, CAP, 1);
    const pic = still(ev.by.kind);
    const lead = pic.keys.length ? PIC : 0;
    this.pics.forEach((s, i) => {
      const key = pic.keys[i];
      s.visible = !!key;
      if (!key) return;
      s.texture = this.tex(key);
      s.scale.set((PIC * 0.46) / pic.half);
      s.position.set(1 + PIC / 2, TAG_H / 2);
    });
    this.tagW = Math.ceil(this.name.texture.width) + 14 + lead;
    this.slab.clear().rect(0, 0, this.tagW, TAG_H).fill(C.ink).stroke({ width: 2, color: C.bone })
      .rect(-2, -2, this.tagW + 4, TAG_H + 4).stroke({ width: 2, color: C.black });
    if (lead) this.slab.rect(1, 1, PIC, PIC).fill(C.bone);
    this.name.position.set((this.tagW + lead) / 2, TAG_H / 2);
  }

  /** The last mark stays for as long as the death is on screen, with the rest of the table turned down. */
  die(): void {
    this.dead = true;
    this.dimmed = '';
  }

  update(w: World, camera: Camera, world: Container, dt: number, width: number, height: number, motion: boolean): void {
    const hit = this.hit;
    if (!hit) return;
    this.age += dt;
    if (!this.dead && this.age >= MARK_S) {
      this.clear();
      return;
    }
    const size = `${width}x${height}`;
    if (size !== this.size) {
      this.size = size;
      this.hud = hudBoxes(width, height);
    }
    const alpha = this.dead ? 1 : markAlpha(this.age);
    const z = camera.zoom;
    const p = w.player;
    const me = camera.toScreen(p.x, p.y);
    this.me.x = me.x;
    this.me.y = me.y;

    const by = hit.by;
    let foe: Enemy | undefined;
    if (by) for (const e of w.enemies) if (e.id === by.id && !e.dead) { foe = e; break; }
    if (foe) this.r = foe.r;
    this.lit = foe?.id ?? 0;
    // The living are followed; the dead are marked faintly where they stood.
    const wx = foe?.x ?? by?.x ?? hit.fromX, wy = foe?.y ?? by?.y ?? hit.fromY;
    // Through the world, so the brackets shake with the body; the name below is held still to be read.
    this.spot.x = wx;
    this.spot.y = wy;
    world.toGlobal(this.spot, this.at);
    const sx = this.at.x, sy = this.at.y;
    const faint = by && !foe ? 0.55 : 1;
    const grow = motion && this.age < SNAP ? 1 + 0.7 * (1 - this.age / SNAP) : 1;
    const half = by ? Math.max(17, this.r * z * 1.4 + 5) : 11;
    const off = !inView(sx, sy, 6, width, height, this.hud);

    const m = this.marks;
    m.begin();
    let tx = sx, ty = sy, clear = half;
    if (off) {
      const edge = edgePoint(this.me, this.at, 22, width, height, this.hud, this.spot);
      tx = edge.x;
      ty = edge.y;
      clear = 20;
    }
    const bearing = Math.atan2(ty - this.me.y, tx - this.me.x);
    const pr = Math.max(17, 34 * z);
    // A streak thin at the player and broad at the culprit. A body on top of you needs none.
    const from = off ? 14 : half * 0.9;
    const to = Math.max(20, 34 * z);
    const long = Math.hypot(tx - this.me.x, ty - this.me.y) - from - to;
    if (by && hit.how !== 'touch' && long > 14) {
      const x = tx - Math.cos(bearing) * from, y = ty - Math.sin(bearing) * from;
      const back = bearing + Math.PI;
      m.put('px.wedge', x + Math.cos(bearing) * 3, y + Math.sin(bearing) * 3, C.black, alpha * faint * 0.85, back, (long + 9) / 64, 17 / 16, 0);
      m.put('px.wedge', x, y, C.white, alpha * faint, back, long / 64, 10 / 16, 0);
    }
    if (off) {
      m.put('px.chevron', tx, ty, C.black, alpha, bearing, 1.75, 1.75);
      m.put('px.chevron', tx, ty, C.white, alpha * faint, bearing, 1.2, 1.2);
    } else if (by || Math.hypot(sx - this.me.x, sy - this.me.y) > pr * 1.8) {
      this.brackets(sx, sy, half * grow, alpha * faint);
    } else {
      // Nobody to name and it landed on the player: brackets there would read as the player's. Point at the side.
      const x = this.me.x + Math.cos(bearing) * pr * 1.8, y = this.me.y + Math.sin(bearing) * pr * 1.8;
      m.put('px.chevron', x, y, C.black, alpha, bearing + Math.PI, 1.3, 1.3);
      m.put('px.chevron', x, y, C.white, alpha, bearing + Math.PI, 0.85, 0.85);
    }
    m.end();

    const box = this.player;
    // At a death the hat and the dealt cards want the room round the player too.
    const wide = this.dead ? Math.max(pr, 95 * z) : pr;
    box.x = this.me.x - wide;
    box.y = this.me.y - pr * 1.3;
    box.w = wide * 2;
    box.h = pr * 1.3 + (this.dead ? 75 * z : pr);

    this.tag.visible = !!by;
    if (by) {
      let cx = tx, cy = ty;
      if (!off) {
        const still = camera.toScreen(wx, wy);
        cx = still.x;
        cy = still.y;
      }
      this.side = placeTag(cx, cy, clear, this.tagW, TAG_H, box, width, height, this.hud, this.side, this.spot);
      this.tag.position.set(Math.round(this.spot.x), Math.round(this.spot.y));
      this.tag.alpha = alpha;
    }

    this.keep = undefined;
    if (by) {
      const left = Math.min(tx - clear, this.spot.x), right = Math.max(tx + clear, this.spot.x + this.tagW);
      const top = Math.min(ty - clear, this.spot.y), bottom = Math.max(ty + clear, this.spot.y + TAG_H);
      this.keep = { x: (left + right) / 2, y: (top + bottom) / 2, half: (bottom - top) / 2, across: (right - left) / 2 };
    }
    if (!this.dead) return;
    this.spotlight(width, height, tx, ty, Math.max(58, clear * 2.6), this.me.x, this.me.y + 10 * z, Math.max(84, 150 * z));
    this.dim.alpha = motion ? Math.min(1, this.age / 0.2) : 1;
  }

  /** Four corners of a square, ink under bone. */
  private brackets(x: number, y: number, half: number, alpha: number): void {
    const arm = Math.max(9, half * 0.6);
    const m = this.marks;
    for (const [tint, thick, over] of [[C.black, 8, 2.5], [C.white, 4, 0]] as const) {
      for (let i = 0; i < 4; i++) {
        const dx = i % 2 ? 1 : -1, dy = i < 2 ? -1 : 1;
        const cx = x + dx * half, cy = y + dy * half;
        m.line(cx + dx * (2 + over), cy, dx > 0 ? Math.PI : 0, arm + 2 + over * 2, thick, tint, alpha);
        m.line(cx, cy + dy * (2 + over), dy > 0 ? -Math.PI / 2 : Math.PI / 2, arm + 2 + over * 2, thick, tint, alpha);
      }
    }
  }

  /** The table turned down but for two soft pools of light: the killer's and the player's. */
  private spotlight(w: number, h: number, ax: number, ay: number, ar: number, bx: number, by: number, br: number): void {
    const cw = Math.ceil(w / COARSE), ch = Math.ceil(h / COARSE);
    if (!this.canvas || this.canvas.width !== cw || this.canvas.height !== ch) {
      if (this.canvas) this.dim.texture.destroy(true);
      this.canvas = document.createElement('canvas');
      this.canvas.width = cw;
      this.canvas.height = ch;
      this.dim.texture = new Texture({ source: new CanvasSource({ resource: this.canvas }) });
      this.dimmed = '';
    }
    this.dim.visible = true;
    this.dim.setSize(w, h);
    // Repainted only when a pool has moved, which is while the camera settles.
    const key = [ax, ay, ar, bx, by, br].map((v) => Math.round(v / COARSE)).join();
    if (key === this.dimmed) return;
    this.dimmed = key;
    const g = this.canvas.getContext('2d')!;
    g.globalCompositeOperation = 'source-over';
    g.clearRect(0, 0, cw, ch);
    g.fillStyle = 'rgba(8,4,5,0.74)';
    g.fillRect(0, 0, cw, ch);
    g.globalCompositeOperation = 'destination-out';
    for (const [x, y, r] of [[ax, ay, ar], [bx, by, br]] as const) {
      const pool = g.createRadialGradient(x / COARSE, y / COARSE, (r * 0.55) / COARSE, x / COARSE, y / COARSE, r / COARSE);
      pool.addColorStop(0, '#000');
      pool.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = pool;
      g.fillRect(0, 0, cw, ch);
    }
    this.dim.texture.source.update();
  }
}
