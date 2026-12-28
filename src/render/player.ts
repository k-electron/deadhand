import { Container, Sprite } from 'pixi.js';
import type { World } from '../shared/types';
import type { Atlas } from './art/atlas';
import { C } from './palette';

const SCALE = 1.22;

export class PlayerView {
  readonly root = new Container();
  /** Shadow and ring. Kept below bullets so they never hide one about to hit. */
  readonly ground = new Container();
  private readonly shadow: Sprite;
  private readonly ring: Sprite;
  private readonly art = new Container();
  /** A dark knock-out and bright rim that fade in when enemies crowd the player. */
  private readonly knockout: Sprite;
  private readonly halo: Sprite;
  private crowd = 0;
  private readonly bodyRim: Sprite;
  private readonly tail: Sprite;
  private readonly body: Sprite;
  private readonly arm: Sprite;
  private tailAngle = 0;

  constructor(tex: Atlas) {
    const s = (key: string, parent: Container = this.art): Sprite => {
      const sprite = new Sprite(tex(key));
      sprite.anchor.set(0.5);
      parent.addChild(sprite);
      return sprite;
    };
    this.knockout = s('px.disc', this.ground);
    this.halo = s('px.ringThin', this.ground);
    this.shadow = s('px.disc', this.ground);
    this.ring = s('px.dashRing', this.ground);
    this.root.addChild(this.art);
    this.bodyRim = s('p.body:rim');
    this.tail = s('p.tail');
    this.body = s('p.body');
    this.arm = s('p.arm');
    this.knockout.tint = C.black;
    this.halo.tint = C.white;
    this.shadow.tint = C.black;
    this.shadow.alpha = 0.62;
    this.ring.tint = C.bone;
  }

  update(w: World, dt: number, alive: boolean): void {
    const p = w.player;
    this.root.visible = this.ground.visible = alive;
    this.root.position.set(p.x, p.y);
    this.ground.position.set(p.x, p.y);
    const k = (p.r / 13) * SCALE;
    const speed = Math.hypot(p.vx, p.vy);
    const moving = Math.min(1, speed / 200);
    const bob = Math.sin(w.realTime * 15) * 1.6 * moving;
    const left = Math.cos(p.aim) < 0 ? -1 : 1;

    let near = 0;
    for (const e of w.enemies) if (!e.dead && (e.x - p.x) ** 2 + (e.y - p.y) ** 2 < 110 ** 2) near++;
    this.crowd += (Math.min(1, Math.max(0, near - 1) / 3) - this.crowd) * (1 - Math.exp(-dt * 10));
    this.knockout.alpha = this.crowd * 0.75;
    this.knockout.scale.set((34 * k) / 64);
    this.halo.alpha = this.crowd;
    this.halo.scale.set((34 * k) / 64);

    this.shadow.position.set(1, 7);
    this.shadow.scale.set((27 * k) / 64, (19 * k) / 64);
    this.ring.position.set(0, 9);
    this.ring.scale.set((23 * k) / 64, (13 * k) / 64);
    this.ring.alpha = p.invuln > 0 ? 1 : 0.65;
    this.ring.tint = p.invuln > 0 ? C.gold : C.bone;

    this.art.scale.set(k);
    // The coat streams out behind the direction of travel and hangs straight when still.
    const want = speed > 20 ? Math.atan2(-p.vy, -p.vx) - Math.PI / 2 : -left * 0.12;
    const turn = Math.atan2(Math.sin(want - this.tailAngle), Math.cos(want - this.tailAngle));
    this.tailAngle += turn * (1 - Math.exp(-dt * 14));
    const flutter = Math.sin(w.realTime * 19) * 0.12 * moving;
    this.tail.position.set(0, -1 + bob);
    this.tail.rotation = this.tailAngle + flutter;
    this.tail.scale.set(1 - moving * 0.15, 0.75 + moving * 0.4);
    const dashing = p.dashT > 0;
    for (const b of [this.body, this.bodyRim]) {
      b.position.set(0, bob);
      b.scale.set(left * (dashing ? 1.14 : 1), dashing ? 0.86 : 1);
      b.rotation = (p.vx / 270) * 0.1;
    }
    this.arm.position.set(left * 4, 4 + bob);
    this.arm.rotation = p.aim;
    this.arm.scale.y = left;
    this.art.alpha = p.invuln > 0 && !dashing ? 0.82 + 0.18 * Math.cos(w.realTime * 26) : 1;
  }
}
