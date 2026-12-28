import { Container, Sprite } from 'pixi.js';
import type { SidearmId, World } from '../shared/types';
import type { Atlas } from './art/atlas';
import { C } from './palette';

const SCALE = 1.22;
/** From the hand to the end of the barrel, in art units. */
const MUZZLE: Record<SidearmId, number> = { peacemaker: 20, sawedoff: 22, derringer: 15, rifle: 38, twins: 14, letter: 14 };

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
  /** The sidearm, in the other hand. It points where it last fired, which is not where the cards are aimed. */
  private readonly guns: [Sprite, Sprite];
  private readonly gunAngles: [number, number] = [0, 0];
  private gunKick = 0;
  private sinceShot = Infinity;
  private tailAngle = 0;
  private tailSwing = 0;
  private recoil = 0;

  constructor(private readonly tex: Atlas) {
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
    this.guns = [s('gun.peacemaker'), s('gun.peacemaker')];
    this.knockout.tint = C.black;
    this.halo.tint = C.white;
    this.shadow.tint = C.black;
    this.shadow.alpha = 0.62;
    this.ring.tint = C.bone;
  }

  /** Throwing kicks the arm and shoulders back. `amount` is in art pixels. */
  kick(amount: number): void {
    this.recoil = Math.min(9, Math.max(this.recoil, amount));
  }

  /** The sidearm fired along these angles (two for a pair of guns). */
  fired(angles: readonly number[], kick: number): void {
    this.gunAngles[0] = angles[0] ?? this.gunAngles[0];
    this.gunAngles[1] = angles[1] ?? this.gunAngles[0];
    this.gunKick = kick;
    this.sinceShot = 0;
  }

  /** Where the muzzle of one of the guns is, in the world. */
  muzzle(w: World, hand: 0 | 1): { x: number; y: number } {
    const [x, y] = this.hold(w, hand);
    const reach = MUZZLE[w.run.sidearm];
    const a = this.gunAngles[hand];
    const k = (w.player.r / 13) * SCALE;
    return { x: w.player.x + (x + Math.cos(a) * reach) * k, y: w.player.y + (y + Math.sin(a) * reach) * k };
  }

  /** The hand's place on the body, in art units: out along the line of fire, the pair to either side of it. */
  private hold(w: World, hand: 0 | 1): [number, number] {
    const a = this.gunAngles[hand];
    const side = w.run.sidearm === 'twins' ? (hand ? 6 : -6) : 0;
    const out = 14 - this.gunKick;
    return [Math.cos(a) * out - Math.sin(a) * side, 5 + Math.sin(a) * out + Math.cos(a) * side];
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
    // A loose spring, so the coat swings past and settles when the player turns or stops.
    const step = Math.min(dt, 1 / 30);
    this.tailSwing += (turn * 190 - this.tailSwing * 15) * step;
    this.tailAngle += this.tailSwing * step;
    this.recoil *= Math.exp(-dt * 16);
    const backX = -Math.cos(p.aim) * this.recoil, backY = -Math.sin(p.aim) * this.recoil;
    const flutter = Math.sin(w.realTime * 19) * 0.12 * moving;
    this.tail.position.set(0, -1 + bob);
    this.tail.rotation = this.tailAngle + flutter;
    this.tail.scale.set(1 - moving * 0.15, 0.75 + moving * 0.4);
    const dashing = p.dashT > 0;
    for (const b of [this.body, this.bodyRim]) {
      b.position.set(backX * 0.4, bob + backY * 0.4);
      b.scale.set(left * (dashing ? 1.14 : 1), dashing ? 0.86 : 1);
      b.rotation = (p.vx / 270) * 0.1 - left * this.recoil * 0.018;
    }
    this.arm.position.set(left * 4 + backX, 4 + bob + backY);
    this.arm.rotation = p.aim;
    this.arm.scale.y = left;
    this.sinceShot += dt * w.timeScale;
    this.gunKick *= Math.exp(-dt * 18);
    // With nothing to shoot at for a while, the gun comes back round to where you are looking.
    if (this.sinceShot > 0.8) this.gunAngles[0] = this.gunAngles[1] = p.aim;
    for (const hand of [0, 1] as const) {
      const gun = this.guns[hand];
      gun.visible = hand === 0 || w.run.sidearm === 'twins';
      if (!gun.visible) continue;
      if (gun.texture !== this.tex(`gun.${w.run.sidearm}`)) gun.texture = this.tex(`gun.${w.run.sidearm}`);
      const [x, y] = this.hold(w, hand);
      gun.position.set(x, y + bob);
      gun.rotation = this.gunAngles[hand];
      gun.scale.y = Math.cos(this.gunAngles[hand]) < 0 ? -1 : 1;
    }
    this.art.alpha = p.invuln > 0 && !dashing ? 0.82 + 0.18 * Math.cos(w.realTime * 26) : 1;
  }
}
