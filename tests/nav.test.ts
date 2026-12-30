import { describe, expect, it } from 'vitest';
import { nearest } from '../src/ui/nav';

const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

describe('arrows in the menus', () => {
  it('go down past the tickets beside the raised one to the button under them', () => {
    // The reward screen: the ticket with the ring is lifted 8 pixels, its neighbours are not.
    const from = box(515, 170, 250, 340);
    const beside = [box(235, 178, 250, 340), box(795, 178, 250, 340)];
    const skip = box(1035, 650, 165, 48);
    expect(nearest(from, [...beside, skip], 'down')).toBe(2);
    expect(nearest(from, [...beside, skip], 'left')).toBe(0);
    expect(nearest(from, beside, 'down')).toBe(-1);
  });
});
