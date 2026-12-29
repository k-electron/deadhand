import { Container, Graphics, Sprite } from 'pixi.js';
import type { Card, HandType } from '../shared/types';
import { HAND_SPECS } from '../sim/hands';
import type { Atlas } from './art/atlas';
import { hudCorners } from './camera';
import { lettering } from './lettering';
import { C } from './palette';

/** Only these, boss kills and the player's death get the negative cut and a stamp. */
const BIG: ReadonlySet<HandType> = new Set(['four', 'straightFlush', 'royal', 'five']);
/** Real seconds between cuts: rare enough to stay special, and far under any flashing limit. */
const CUT_GAP = 5;
const EASE_IN = 0.06;
const HOLD = 0.12;
const EASE_OUT = 0.24;
const STAMP_LIFE = 1.15;
const RANK: Partial<Record<Card['rank'], string>> = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };

const smooth = (k: number): number => k * k * (3 - 2 * k);

/** Something a stamp stays off: its middle on the screen and half its size, `across` where that differs. */
export interface Keep { x: number; y: number; half: number; across?: number }

/**
 * The height for a stamp `tall` either side of `y` that misses `keep`, staying below `roof` (what hangs from the top of
 * the screen) and above the hand.
 */
export function clearY(y: number, height: number, tall: number, x: number, wide: number, roof: number, keep?: Keep): number {
  if (!keep || Math.abs(keep.x - x) > wide + (keep.across ?? keep.half) || Math.abs(keep.y - y) > tall + keep.half) return y;
  const below = keep.y + keep.half + tall + 6, above = keep.y - keep.half - tall - 6;
  const fits = [below, above].filter((at) => at - tall >= roof && at < height * 0.68);
  return fits.sort((a, b) => Math.abs(a - y) - Math.abs(b - y))[0] ?? y;
}

/** A small printed playing card with its rank and suit, 34 by 48. */
export function miniCard(tex: Atlas, card: Pick<Card, 'rank' | 'suit'>): Container {
  const face = new Graphics().roundRect(-17, -24, 34, 48, 4).fill(C.white).stroke({ width: 3, color: C.ink });
  const rank = lettering(RANK[card.rank] ?? String(card.rank), 13, C.ink);
  rank.y = -11;
  const suit = new Sprite(tex(`suit.${card.suit}`));
  suit.anchor.set(0.5);
  suit.scale.set(0.8);
  suit.tint = card.suit === 'H' || card.suit === 'D' ? C.red : C.ink;
  suit.y = 10;
  const root = new Container();
  root.addChild(face, rank, suit);
  return root;
}

/** The punctuation on big moments: a brief negative of the whole table and a printed name stamp. */
export class Punctuation {
  readonly root = new Container();
  private stamp: Container | null = null;
  private y: number | null = null;
  private age = 0;
  private cutAge = Infinity;
  private cutAt = -Infinity;

  constructor(private readonly tex: Atlas) {}

  clear(): void {
    this.stamp?.destroy({ children: true });
    this.stamp = null;
    this.cutAge = Infinity;
  }

  hand(type: HandType, cards: readonly Card[], motion: boolean): void {
    if (BIG.has(type)) this.hit(HAND_SPECS[type].name, cards, motion);
  }

  /** `motion` false (reduced motion) keeps the stamp and drops the inversion. The stamp comes `wait` seconds after. */
  hit(title: string, cards: readonly Card[], motion: boolean, wait = 0): void {
    const now = performance.now() / 1000;
    if (motion && now - this.cutAt >= CUT_GAP) {
      this.cutAt = now;
      this.cutAge = 0;
    }
    this.stamp?.destroy({ children: true });
    this.stamp = this.print(title, cards);
    this.y = null;
    this.stamp.visible = !wait;
    this.root.addChild(this.stamp);
    this.age = -wait;
  }

  /**
   * Lays the stamp out and returns how far the negative is in, 0..1. `keep` is where a boss or a killer's name is on
   * the screen: the stamp is not printed over it.
   */
  update(dt: number, width: number, height: number, motion: boolean, keep?: Keep): number {
    const s = this.stamp;
    if (s) this.age += dt;
    if (s && this.age >= 0) {
      s.visible = true;
      // Phones: smaller and lower, clear of the meters and hints along the top.
      const low = height < 500;
      const fit = Math.min(low ? 0.72 : 1, (width - 16) / s.width * s.scale.x);
      const pop = motion ? 1 + 0.28 * Math.max(0, 1 - this.age / 0.1) ** 2 : 1;
      s.scale.set(fit * pop);
      const y = height * (height > width ? 0.37 : low ? 0.4 : 0.3);
      // Settled when the stamp appears, so it does not chase a boss about.
      this.y ??= clearY(y, height, 46 * fit, width / 2, s.width / s.scale.x * fit / 2, hudCorners(width, height).bar, keep);
      s.position.set(width / 2, this.y);
      s.alpha = Math.min(1, this.age / 0.05, (STAMP_LIFE - this.age) / 0.28);
      if (this.age >= STAMP_LIFE) this.clear();
    }
    this.cutAge += dt;
    const t = this.cutAge;
    if (t < EASE_IN) return smooth(t / EASE_IN);
    if (t < EASE_IN + HOLD) return 1;
    return smooth(Math.max(0, 1 - (t - EASE_IN - HOLD) / EASE_OUT));
  }

  private print(title: string, cards: readonly Card[]): Container {
    const root = new Container();
    const name = lettering(title, 30, C.ink, 5);
    const w = name.width + 56;
    const slab = new Graphics();
    slab.rect(-w / 2 + 7, -30 + 7, w, 60).fill(C.red);
    slab.rect(-w / 2, -30, w, 60).fill(C.bone).stroke({ width: 4, color: C.ink });
    slab.rect(-w / 2 + 8, -22, w - 16, 44).stroke({ width: 1.5, color: C.ink });
    root.addChild(slab, name);
    cards.slice(0, 5).forEach((card, i, list) => {
      const x = (i - (list.length - 1) / 2) * 40;
      const mini = miniCard(this.tex, card);
      mini.position.set(x, -58);
      mini.rotation = (i - (list.length - 1) / 2) * 0.07;
      root.addChild(mini);
    });
    root.rotation = -0.05;
    return root;
  }
}
