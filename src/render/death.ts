import { Container, Sprite } from 'pixi.js';
import type { Atlas } from './art/atlas';
import { miniCard } from './punctuate';

/** Seconds the dust holds still on the blow. */
const FREEZE = 0.28;
/** Seconds before the hat falls: long enough to read who did it. */
export const HOLD = 1.2;
const FLIGHT = 0.75;

const out = (k: number): number => 1 - (1 - k) ** 3;
const clamp01 = (k: number): number => Math.max(0, Math.min(1, k));

/** The end of a run: a held beat, the hat coming down, and the dead man's hand dealt onto the felt. */
export class DeathScene {
  /** Cards, under the actors. */
  readonly ground = new Container();
  /** The hat, over them. */
  readonly air = new Container();
  private hat: Sprite | null = null;
  private cards: Container[] = [];
  private age = 0;
  private x = 0;
  private y = 0;
  private side = 1;
  private still = false;

  constructor(private readonly tex: Atlas) {}

  get frozen(): boolean {
    return !!this.hat && !this.still && this.age < FREEZE;
  }

  clear(): void {
    for (const layer of [this.ground, this.air]) for (const c of layer.removeChildren()) c.destroy({ children: true });
    this.hat = null;
    this.cards = [];
  }

  /** `side` is the way the hat goes, -1 or 1. With `motion` false everything starts where it lands. */
  start(x: number, y: number, side: number, motion: boolean): void {
    this.clear();
    Object.assign(this, { x, y, side, age: 0, still: !motion });
    this.hat = new Sprite(this.tex('p.hat'));
    // Pivot on the hat itself, which the art draws well above its centre.
    this.hat.anchor.set(0.5, 0.2);
    this.hat.scale.set(1.3);
    this.air.addChild(this.hat);
    // Aces and eights, and the fifth card nobody ever saw.
    const faces = [['S', 14], ['C', 14], null, ['S', 8], ['C', 8]] as const;
    this.cards = faces.map((f) => {
      if (f) return miniCard(this.tex, { suit: f[0], rank: f[1] });
      const back = new Sprite(this.tex('card.back'));
      back.anchor.set(0.5);
      back.setSize(34, 48);
      const c = new Container();
      c.addChild(back);
      return c;
    });
    for (const c of this.cards) this.ground.addChild(c);
    this.update(0);
  }

  update(dt: number): void {
    const hat = this.hat;
    if (!hat) return;
    this.age += dt;
    const t = this.still ? 10 : this.age - HOLD;

    const k = clamp01(t / FLIGHT);
    const bounce = Math.sin(clamp01((t - FLIGHT) / 0.22) * Math.PI) * 9;
    hat.position.set(
      this.x + this.side * (84 * out(k)),
      this.y - 27 + 30 * k - Math.sin(k * Math.PI) * 72 - bounce,
    );
    hat.rotation = this.side * (k * Math.PI * 2 + 0.35 * k);

    this.cards.forEach((c, i) => {
      const p = clamp01((t - 0.12 - i * 0.09) / 0.3);
      const n = i - 2;
      c.visible = p > 0;
      c.position.set(this.x + n * 33 * out(p), this.y + (38 + Math.abs(n) * 6) * out(p));
      c.rotation = n * 0.16 * out(p);
      c.scale.set(Math.abs(Math.cos((1 - p) * Math.PI)), 1);
    });
  }
}
