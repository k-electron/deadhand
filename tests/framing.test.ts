/** Where the camera puts the player and the boss among the furniture along the top of the screen. */
import type { Container } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { Camera, hudCorners, hudInsets } from '../src/render/camera';
import { clearY } from '../src/render/punctuate';
import { crown } from '../src/render/enemies';
import type { Enemy } from '../src/shared/types';
import type { World } from '../src/shared/types';

const view = { scale: { set() {} }, pivot: { set() {} }, position: { set() {} }, rotation: 0 } as unknown as Container;
const sizes = [[1280, 720], [1920, 1080], [390, 844], [844, 390]] as const;

function framed(width: number, height: number, player: { x: number; y: number }, boss?: { x: number; y: number }): Camera {
  const w = {
    player: { ...player, aim: -Math.PI / 2, r: 14 },
    enemies: boss ? [{ ...boss, r: 40, boss: true, dead: false }] : [],
    arena: { w: 1280, h: 800 },
  } as unknown as World;
  const camera = new Camera();
  camera.resize(width, height);
  camera.follow(view, w, 1 / 60, 1, true);
  return camera;
}

describe.each(sizes)('framing at %ix%i', (width, height) => {
  const { meters, bar } = hudCorners(width, height);
  const hud = hudInsets(width, height);

  it('keeps the player out from under the meters in the top-left corner', () => {
    for (const [x, y] of [[14, 14], [60, 40], [150, 14], [14, 120]] as const) {
      const c = framed(width, height, { x, y });
      const s = c.toScreen(x, y);
      // Half the figure as drawn, hat and all.
      const half = 30 * c.zoom;
      expect(s.x - half >= meters.w || s.y - half >= meters.h).toBe(true);
    }
  });

  it('keeps a boss out from under its bar while the player is within reach of it', () => {
    const boss = { x: 640, y: 60 };
    const c = framed(width, height, { x: 640, y: 300 }, boss);
    expect(c.toScreen(boss.x, boss.y - 40 * 1.25).y).toBeGreaterThanOrEqual(bar);
    expect(c.toScreen(640, 300).y).toBeLessThan(height - hud.bottom);
  });

  it('never gives the player up to show a boss that is too far off', () => {
    const c = framed(width, height, { x: 640, y: 780 }, { x: 640, y: 40 });
    const s = c.toScreen(640, 780);
    expect(s.y).toBeLessThan(height - hud.bottom);
    expect(s.y).toBeGreaterThan(hud.top);
  });
});

describe('the stamp that names a boss', () => {
  const boss = { x: 640, y: 180, half: 56 };
  it('is not printed over him', () => {
    const y = clearY(216, 720, 46, 640, 140, 72, boss);
    expect(Math.abs(y - boss.y)).toBeGreaterThanOrEqual(46 + boss.half);
    expect(y - 46).toBeGreaterThanOrEqual(72);
    expect(y).toBeLessThan(490);
  });
  it('stays where it was when he is elsewhere', () => {
    expect(clearY(216, 720, 46, 640, 140, 72, { ...boss, x: 1100 })).toBe(216);
    expect(clearY(216, 720, 46, 640, 140, 72)).toBe(216);
  });
  it('does not go up behind the boss bar of a tall screen', () => {
    const y = clearY(312, 844, 36, 195, 90, 200, { x: 195, y: 290, half: 45 });
    expect(y - 36).toBeGreaterThanOrEqual(200);
  });
});

describe('the mark on a hunted enemy', () => {
  it('sits above the health bar and affix marks, not on them', () => {
    for (const affixes of [[], ['swift'], ['swift', 'volatile']]) {
      const e = { kind: 'croupier', r: 18, boss: false, elite: true, hp: 10, maxHp: 30, affixes } as unknown as Enemy;
      // Health bar at 31 above the centre, affix marks at 43 with 9 either way.
      expect(crown(e)).toBeGreaterThanOrEqual(affixes.length ? 52 : 34);
    }
  });
});
