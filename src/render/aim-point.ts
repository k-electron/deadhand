import type { Vec } from '../shared/types';

/**
 * Where a throw will land when something other than the mouse is aiming, so the reticle and the
 * preview can be drawn there. Written by the input layer each fight frame.
 */
export const aimed: { point: Vec | null } = { point: null };
