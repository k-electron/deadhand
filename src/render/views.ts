import { Container, Sprite } from 'pixi.js';
import type { Atlas } from './art/atlas';

/** Immediate-mode sprites from a pool: call put() each frame for everything that should show. */
export class Stamps {
  readonly root = new Container();
  private readonly list: Sprite[] = [];
  private n = 0;

  constructor(private readonly tex: Atlas) {}

  begin(): void {
    this.n = 0;
  }

  put(key: string, x: number, y: number, tint = 0xffffff, alpha = 1, rotation = 0, sx = 1, sy = sx, ax = 0.5): Sprite {
    let s = this.list[this.n];
    if (!s) {
      s = new Sprite();
      this.list.push(s);
      this.root.addChild(s);
    }
    this.n++;
    s.texture = this.tex(key);
    s.anchor.set(ax, 0.5);
    s.position.set(x, y);
    s.scale.set(sx, sy);
    s.rotation = rotation;
    s.tint = tint;
    s.alpha = alpha;
    s.visible = true;
    return s;
  }

  /** A stretched band from (x, y) along `angle`. */
  line(x: number, y: number, angle: number, len: number, width: number, tint: number, alpha = 1): void {
    this.put('px.white', x, y, tint, alpha, angle, len / 8, width / 8, 0);
  }

  end(): void {
    for (let i = this.n; i < this.list.length; i++) this.list[i].visible = false;
  }
}

export interface View { root: Container; id: number; seen: number; fresh: boolean }

/** Display objects keyed by entity id, recycled when their entity goes away. */
export class Keyed<V extends View> {
  readonly live = new Map<number, V>();
  private readonly free: V[] = [];
  private frame = 0;

  constructor(private readonly layer: Container, private readonly make: () => V) {}

  begin(): void {
    this.frame++;
  }

  get(id: number): V {
    let v = this.live.get(id);
    if (v) v.fresh = false;
    else {
      v = this.free.pop();
      if (!v) {
        v = this.make();
        this.layer.addChild(v.root);
      }
      v.id = id;
      v.fresh = true;
      v.root.visible = true;
      this.live.set(id, v);
    }
    v.seen = this.frame;
    return v;
  }

  end(onDrop?: (v: V) => void): void {
    for (const v of this.live.values()) {
      if (v.seen === this.frame) continue;
      onDrop?.(v);
      this.drop(v);
    }
  }

  drop(v: V): void {
    v.root.visible = false;
    this.live.delete(v.id);
    this.free.push(v);
  }

  clear(): void {
    for (const v of this.live.values()) this.drop(v);
  }
}
