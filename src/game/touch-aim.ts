// Dragging from Play: where the finger has gone, turned into where the hand is thrown. No DOM.
import type { Vec } from '../shared/types';

/** Screen pixels a finger travels before a press on Play is aiming; back inside this, letting go cancels. */
export const AIM_START = 32;
/** World units out that the shortest aim lands, and how many more each further pixel of drag is worth. */
const NEAR = 80;
const GAIN = 4.5;

export interface Box { left: number; top: number; right: number; bottom: number }

/**
 * The target as a world offset from the player. `from` is the player on screen and `box` the part of the screen
 * clear of the HUD: the landing point is kept inside it, along the same bearing, so it is always seen.
 */
export function dragAim(drag: Vec, from: Vec, box: Box, zoom: number): Vec {
  const len = Math.hypot(drag.x, drag.y) || 1;
  const x = drag.x / len;
  const y = drag.y / len;
  const room = Math.min(
    x > 0 ? (box.right - from.x) / x : x < 0 ? (box.left - from.x) / x : Infinity,
    y > 0 ? (box.bottom - from.y) / y : y < 0 ? (box.top - from.y) / y : Infinity,
  ) / zoom;
  const reach = Math.min(NEAR + Math.max(0, len - AIM_START) * GAIN, Math.max(NEAR, room));
  return { x: x * reach, y: y * reach };
}
