// Where a description is put, and how many columns a set of things is laid in.
import { describe, expect, it } from 'vitest';
import { clear, columns, place, type Box } from '../src/ui/place';

const screen: Box = { left: 0, top: 0, right: 400, bottom: 300 };
const box = (left: number, top: number, width: number, height: number): Box => ({ left, top, right: left + width, bottom: top + height });
const overlaps = (a: Box, b: Box): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

describe('place', () => {
  it('goes above, pointing at the middle of the target', () => {
    const spot = place(box(180, 200, 40, 40), 100, 60, screen);
    expect(spot).toEqual({ side: 'above', left: 150, top: 130, arrow: 50 });
  });

  it('goes below when there is no room above', () => {
    expect(place(box(180, 10, 40, 40), 100, 60, screen).side).toBe('below');
  });

  it('stays on screen at an edge, and keeps pointing', () => {
    const target = box(2, 200, 40, 40);
    const spot = place(target, 160, 60, screen);
    expect(spot.left).toBe(0);
    expect(spot.arrow).toBe(22);
  });

  it('will not lie on the button next to its target while another side is free', () => {
    const above = box(160, 150, 80, 40);
    const spot = place(box(180, 200, 40, 40), 100, 60, screen, [above]);
    expect(spot.side).not.toBe('above');
    expect(overlaps(box(spot.left, spot.top, 100, 60), above)).toBe(false);
  });

  it('is still readable when it fits on no side', () => {
    const spot = place(box(180, 130, 40, 40), 390, 280, screen);
    expect(spot.left).toBeGreaterThanOrEqual(0);
    expect(spot.left + 390).toBeLessThanOrEqual(400);
    expect(spot.top).toBeGreaterThanOrEqual(0);
    expect(spot.top + 280).toBeLessThanOrEqual(300);
  });
});

describe('clear', () => {
  it('finds a spot that lies on nothing, and says when there is none', () => {
    const button = box(200, 40, 200, 100);
    const spot = clear(120, 60, screen, [button]);
    expect(spot.free).toBe(true);
    expect(overlaps(box(spot.left, spot.top, 120, 60), button)).toBe(false);
    expect(clear(120, 60, screen, [screen]).free).toBe(false);
  });
});

describe('columns', () => {
  it('leaves one thing on a row of its own only when no narrower layout would save it', () => {
    for (let count = 2; count <= 60; count++) {
      for (let fit = 2; fit <= 14; fit++) {
        const cols = columns(count, fit);
        expect(cols, `${count} in ${fit}`).toBeLessThanOrEqual(fit);
        if (count % cols !== 1) continue;
        for (let fewer = 2; fewer < cols; fewer++) expect(count % fewer, `${count} in ${fit}`).toBe(1);
      }
    }
  });

  it('fills as few rows as will hold them, evenly', () => {
    expect(columns(6, 4)).toBe(3);
    expect(columns(7, 6)).toBe(4);
    expect(columns(8, 9)).toBe(8);
    expect(columns(13, 7)).toBe(7);
    expect(columns(1, 5)).toBe(1);
  });
});
