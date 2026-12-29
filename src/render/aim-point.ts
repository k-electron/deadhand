import type { Vec } from '../shared/types';

/**
 * Where a throw will land when something other than the mouse is aiming, so the reticle and the
 * preview can be drawn there. Written by the input layer each fight frame.
 */
export const aimed: { point: Vec | null; /** A finger is dragging the aim, so draw the line to it. */ drag: boolean } = { point: null, drag: false };

/**
 * A point of the table on the screen, for words pinned under an enemy, and where the mark of who just hit the player is,
 * for words to keep off. Set by the renderer; only ever read.
 */
export const lens: {
  toScreen: ((x: number, y: number) => Vec) | null;
  blame: { x: number; y: number; half: number; across: number } | null;
} = { toScreen: null, blame: null };
