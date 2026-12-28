// What passing a step of practice has taught, so the Act 1 hints do not say it again. Pure.
import type { StepId } from '../../tutorial/lesson';

/** Keys as the hints remember them. What is not listed here is still theirs to say. */
export const TAUGHT: Record<StepId, readonly string[]> = {
  walk: ['move'],
  gun: [],
  pair: ['pick', 'play', 'match'],
  draw: ['draw'],
  flush: [],
  swap: ['discard', 'draw'],
  dash: ['dash'],
  vice: [],
  // The last card says how a run goes.
  end: ['death', 'intro:markers'],
};

/** Kept with the other explanations: the lesson has been seen to its end. */
export const FINISHED = 'tutorial:done';
