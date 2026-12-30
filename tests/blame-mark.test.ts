import { describe, expect, it } from 'vitest';
import { blameText, edgePoint, hudBoxes, inView, markAlpha, MARK_S, placeTag, type Box, type Point } from '../src/render/blame-place';
import { clearY } from '../src/render/punctuate';

const W = 956, H = 440;
const hud = hudBoxes(W, H);
const player: Box = { x: 460, y: 180, w: 36, h: 46 };
const TW = 130, TH = 28;

const meet = (a: Box, b: Box): boolean => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

function tag(cx: number, cy: number, r = 18): Box {
  const out: Point = { x: 0, y: 0 };
  placeTag(cx, cy, r, TW, TH, player, W, H, hud, -1, out);
  return { x: out.x, y: out.y, w: TW, h: TH };
}

describe('what the mark says', () => {
  it('names a body plainly, and says when it was a shot or a blast', () => {
    expect(blameText('touch', 'chip')).toBe('Chip');
    expect(blameText('pellet', 'croupier')).toBe('Croupier, shot');
    expect(blameText('slug', 'snakeEyes')).toBe('Snake Eyes, shot');
    expect(blameText('blast', 'die')).toBe('Die, blast');
    expect(blameText('blast', 'pitboss')).toBe('Pit Boss, chip');
  });

  it('holds, then fades out', () => {
    expect(markAlpha(0)).toBe(1);
    expect(markAlpha(MARK_S - 0.15)).toBeCloseTo(0.5);
    expect(markAlpha(MARK_S + 1)).toBe(0);
  });
});

describe('where the mark goes on a phone held sideways', () => {
  it('keeps the name off the HUD and off the player, wherever the culprit is', () => {
    for (let x = 30; x < W; x += 37) {
      for (let y = 30; y < H; y += 23) {
        if (!inView(x, y, 6, W, H, hud)) continue;
        const t = tag(x, y);
        expect(t.x >= 0 && t.y >= 0 && t.x + TW <= W && t.y + TH <= H, `on screen at ${x},${y}`).toBe(true);
        for (const box of hud) expect(meet(t, box), `HUD at ${x},${y}`).toBe(false);
        expect(meet(t, player), `player at ${x},${y}`).toBe(false);
      }
    }
  });

  it('puts the name on the far side of a culprit touching the player', () => {
    expect(tag(445, 200).x + TW).toBeLessThan(player.x);
    expect(tag(515, 200).x).toBeGreaterThan(player.x + player.w);
  });

  it('puts an arrow at the edge of the clear table, on the way to a culprit out of sight', () => {
    const from = { x: 478, y: 200 };
    for (const to of [{ x: -300, y: 200 }, { x: 1500, y: -200 }, { x: 478, y: 900 }, { x: 40, y: 320 }]) {
      const at = edgePoint(from, to, 22, W, H, hud, { x: 0, y: 0 });
      expect(inView(at.x, at.y, 22, W, H, hud)).toBe(true);
      // Still in line with it.
      expect(Math.atan2(at.y - from.y, at.x - from.x)).toBeCloseTo(Math.atan2(to.y - from.y, to.x - from.x));
    }
  });

  it('moves a stamp off a killer and their name', () => {
    const keep = { x: 478, y: 176, half: 30, across: 90 };
    const y = clearY(176, H, 33, 478, 100, 54, keep);
    expect(Math.abs(y - keep.y)).toBeGreaterThanOrEqual(keep.half + 33);
  });
});
