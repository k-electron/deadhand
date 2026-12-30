// House laws: changes to the rules, each with something given back. Endless play stacks them one a floor, and the
// weekly table is dealt one. What a law does in the fight itself is in the sim, which asks by id.
import { hashSeed, shuffle } from '../shared/rng';
import type { LawId, PlayerStats, RunState } from '../shared/types';

export interface Law { id: LawId; name: string; cost: string; gift: string; stats?(s: PlayerStats): void }

export const LAWS: readonly Law[] = [
  {
    id: 'restless', name: 'No standing', cost: 'Time never slows below a third.', gift: 'You draw a quarter faster.',
    stats: (s) => { s.idleTime = Math.max(s.idleTime, 1 / 3); s.drawInterval *= 0.75; },
  },
  {
    id: 'short', name: 'Short deal', cost: 'Your hand holds one card fewer.', gift: 'Hands hit 30% harder.',
    stats: (s) => { s.handSize -= 1; s.damageMult *= 1.3; },
  },
  {
    id: 'onecut', name: 'One cut', cost: 'You start each room with one discard.', gift: 'One more dash.',
    stats: (s) => { s.discards = Math.min(s.discards, 1); s.dashCharges += 1; },
  },
  { id: 'company', name: 'Full staff', cost: 'A marked elite leads every wave.', gift: 'Gold is worth half as much again.', stats: (s) => { s.goldMult *= 1.5; } },
  { id: 'lastwords', name: 'Last words', cost: 'Staff fire four shots as they fall.', gift: 'Every cleared room heals 1.' },
  { id: 'colours', name: 'House colours', cost: 'One suit does not score, drawn for each room.', gift: 'Hands hit 25% harder.', stats: (s) => { s.damageMult *= 1.25; } },
  { id: 'double', name: 'Double stakes', cost: 'Every hit costs two.', gift: 'Hands hit 60% harder.', stats: (s) => { s.damageMult *= 1.6; } },
];

export const lawById = (id: string): Law | undefined => LAWS.find((l) => l.id === id);

/** The two laws on offer before a floor, fixed by the seed, the floor and what is already in force. */
export function lawChoices(run: Pick<RunState, 'seed' | 'laws' | 'beyond'>): Law[] {
  const open = LAWS.filter((l) => !run.laws.includes(l.id));
  return shuffle({ rng: hashSeed(`${run.seed}:${run.beyond?.floor ?? 0}:laws`) }, [...open]).slice(0, 2);
}
