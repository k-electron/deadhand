import { describe, expect, it } from 'vitest';
import { AIM_START, dragAim } from '../src/game/touch-aim';
import { REACH, StickTracker } from '../src/ui/hud/stick-track';
import { backStep } from '../src/ui/system-back';
import { pulseFor } from '../src/ui/haptics';
import type { GameEvent } from '../src/shared/types';

const phone = { w: 393, h: 852 };
const drive = (t: StickTracker) => t.driver?.stick ?? { x: 0, y: 0 };

describe('touch stick', () => {
  it('is centred where the thumb lands and pushes fully at its reach', () => {
    const t = new StickTracker();
    t.down(1, 100, 500, phone);
    expect(drive(t)).toEqual({ x: 0, y: 0 });
    t.move(1, 100 + REACH, 500, phone);
    expect(drive(t)).toEqual({ x: 1, y: 0 });
  });

  it('follows a long drag, so turning back does not mean unwinding it', () => {
    const t = new StickTracker();
    t.down(1, 100, 500, phone);
    t.move(1, 250, 500, phone);
    t.move(1, 160, 500, phone);
    expect(drive(t).x).toBeLessThan(-0.5);
  });

  it('can push toward an edge it began beside', () => {
    const t = new StickTracker();
    t.down(1, 18, 500, phone);
    t.move(1, 2, 500, phone);
    expect(drive(t).x).toBeLessThan(-0.6);
  });

  it('lets a thumb overtake a palm that arrived first and does not move', () => {
    const t = new StickTracker();
    t.down(9, 10, 700, phone);
    t.down(1, 100, 500, phone);
    t.move(1, 100 + REACH, 500, phone);
    expect(drive(t).x).toBe(1);
  });

  it('keeps the thumb that is driving, whatever else lands', () => {
    const t = new StickTracker();
    t.down(1, 100, 500, phone);
    t.move(1, 100 + REACH, 500, phone);
    t.down(2, 120, 400, phone);
    expect(t.move(2, 20, 400, phone)).toBe(false);
    expect(t.up(2)).toBe(false);
    expect(drive(t).x).toBe(1);
  });

  it('stops when its finger leaves, and does not hand over to a resting one', () => {
    const t = new StickTracker();
    t.down(1, 100, 500, phone);
    t.move(1, 100 + REACH, 500, phone);
    t.down(2, 30, 600, phone);
    expect(t.up(1)).toBe(true);
    expect(t.driver).toBeNull();
  });

  it('takes a new centre after the screen turns', () => {
    const t = new StickTracker();
    t.down(1, 100, 500, phone);
    t.move(1, 100 + REACH, 500, phone);
    t.lose();
    expect(drive(t)).toEqual({ x: 0, y: 0 });
    t.move(1, 300, 200, { w: 852, h: 393 });
    expect(drive(t)).toEqual({ x: 0, y: 0 });
    t.move(1, 300 + REACH, 200, { w: 852, h: 393 });
    expect(drive(t).x).toBe(1);
  });
});

describe('dragging from Play', () => {
  const box = { left: 16, top: 120, right: 377, bottom: 640 };
  const from = { x: 196, y: 400 };

  it('throws further the further the finger goes, along its bearing', () => {
    const near = dragAim({ x: 0, y: -(AIM_START + 1) }, from, box, 0.74);
    const far = dragAim({ x: 0, y: -(AIM_START + 40) }, from, box, 0.74);
    expect(near.x).toBeCloseTo(0);
    expect(far.y).toBeLessThan(near.y);
  });

  it('keeps the landing point on the part of the screen clear of the HUD', () => {
    for (const drag of [{ x: -300, y: 0 }, { x: 300, y: 0 }, { x: 0, y: -400 }, { x: 200, y: 90 }]) {
      const to = dragAim(drag, from, box, 0.74);
      const x = from.x + to.x * 0.74;
      const y = from.y + to.y * 0.74;
      expect(x).toBeGreaterThanOrEqual(box.left - 0.01);
      expect(x).toBeLessThanOrEqual(box.right + 0.01);
      expect(y).toBeGreaterThanOrEqual(box.top - 0.01);
      expect(y).toBeLessThanOrEqual(box.bottom + 0.01);
      expect(Math.atan2(to.y, to.x)).toBeCloseTo(Math.atan2(drag.y, drag.x));
    }
  });
});

describe('Android back', () => {
  it('pauses a fight, steps back from anything laid over, and only leaves from a bare title', () => {
    expect(backStep('combat', false)).toBe('pause');
    expect(backStep('combat', true)).toBe('step');
    expect(backStep('title', true)).toBe('step');
    expect(backStep('title', false)).toBe('leave');
    expect(backStep('setup', false)).toBe('step');
    expect(backStep('shop', false)).toBe('menu');
    expect(backStep('end', false)).toBe('title');
  });
});

describe('vibration', () => {
  const played = (type: string) => ({ t: 'handPlayed', score: { type }, x: 0, y: 0, angle: 0 }) as unknown as GameEvent;
  it('answers hits, big hands and death, the worst first', () => {
    expect(pulseFor([played('pair')])).toBeNull();
    expect(pulseFor([played('four')])).toEqual([30, 40, 30]);
    expect(pulseFor([played('royal'), { t: 'playerHit', x: 0, y: 0, damage: 1, how: 'touch', by: null, fromX: 0, fromY: 0 }])).toEqual([70]);
    expect(pulseFor([{ t: 'playerHit', x: 0, y: 0, damage: 1, how: 'touch', by: null, fromX: 0, fromY: 0 }, { t: 'playerDied' }])).toEqual([90, 60, 180]);
  });
});
