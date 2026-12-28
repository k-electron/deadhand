/** Damage figures never print over one another. The lettering is stubbed: there is no canvas here. */
import { Container, Rectangle, Texture } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { DamageNumbers } from '../src/render/numbers';

vi.mock('../src/render/lettering', () => ({
  // A glyph as wide as the baked one: a digit's width and its ink edge.
  letterTexture: () => new Texture({ source: Texture.WHITE.source, orig: new Rectangle(0, 0, 26, 34) }),
}));

const DT = 1 / 60;
interface Box { x: number; y: number; w: number; h: number }

/** What each figure covers, taken from the sprites: the pop as it lands is over in a moment and not counted. */
function boxes(n: DamageNumbers): Box[] {
  return (n.root.children as Container[]).filter((t) => t.visible).map((t) => {
    const glyphs = t.children.filter((c) => c.visible);
    const width = (glyphs.at(-1)!.x + 26 - 11.2) * t.scale.x;
    return { x: t.x, y: t.y, w: width, h: 24 * t.scale.y };
  });
}
function overlaps(all: Box[]): number {
  let count = 0;
  all.forEach((a, i) => {
    for (const b of all.slice(i + 1)) if (Math.abs(a.x - b.x) < (a.w + b.w) / 2 - 1 && Math.abs(a.y - b.y) < (a.h + b.h) / 2 - 1) count++;
  });
  return count;
}

/** Runs the figures out and returns the worst frame once the landing pop has passed. */
function worst(n: DamageNumbers, motion: boolean, at: Map<number, () => void> = new Map()): number {
  let most = 0;
  let since = 0;
  for (let f = 0; f < 60; f++) {
    at.get(f)?.();
    since = at.has(f) ? 0 : since + 1;
    n.update(DT, motion);
    if (since > 8) most = Math.max(most, overlaps(boxes(n)));
  }
  return most;
}

describe.each([['moving', true], ['reduced motion', false]])('damage numbers, %s', (_, motion) => {
  it('stand clear of each other with 27 enemies struck at one spot', () => {
    const n = new DamageNumbers();
    for (let i = 0; i < 27; i++) n.add(400 + (i % 5) * 4, 300 + (i % 3) * 3, 40 + i * 7, i % 9 === 0, i);
    n.update(DT, motion);
    const shown = boxes(n);
    expect(shown.length).toBeGreaterThanOrEqual(24);
    for (const b of shown) {
      expect(Math.abs(b.x - 404)).toBeLessThan(100);
      expect(300 - b.y).toBeLessThan(150);
    }
    expect(worst(n, motion)).toBe(0);
  });

  it('stand clear when blows on one enemy come apart in time', () => {
    const n = new DamageNumbers();
    const hits = new Map([0, 10, 20, 30].map((f, i) => [f, () => n.add(400, 300, [157, 11, 79, 6][i]!, i === 0, 1)]));
    expect(worst(n, motion, hits)).toBe(0);
  });

  it('rolls blows close together into one figure', () => {
    const n = new DamageNumbers();
    for (let i = 0; i < 27; i++) n.add(400, 300, 10, false, 1);
    n.update(DT, motion);
    expect(boxes(n)).toHaveLength(1);
  });
});

describe('reduced motion', () => {
  it('leaves a figure where it was put', () => {
    const n = new DamageNumbers();
    n.add(400, 300, 50, false, 1);
    n.update(DT, false);
    const from = boxes(n)[0]!;
    for (let f = 0; f < 30; f++) n.update(DT, false);
    expect(boxes(n)[0]).toEqual(from);
  });
});
