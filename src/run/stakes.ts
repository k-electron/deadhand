// Ascension. Stake n applies every entry from 1 to n. All effects live in the run layer.
import type { PlayerStats, RunState } from '../shared/types';

export interface Stake {
  level: number;
  name: string;
  text: string;
  mods?: Partial<PlayerStats>;
}

export const STAKES: readonly Stake[] = [
  { level: 0, name: 'Friendly Game', text: 'No extra rules.' },
  { level: 1, name: 'Short Change', text: 'You earn 20% less gold. From here up, each stake also toughens enemies.', mods: { goldMult: -0.2 } },
  { level: 2, name: 'House Prices', text: 'Everything in the shop costs 25% more.' },
  { level: 3, name: 'Restless', text: 'The world moves at 8% speed, not 4%, while you stand still.', mods: { idleTime: 0.04 } },
  { level: 4, name: 'Thin Blood', text: 'You start with 1 less maximum health.' },
  { level: 5, name: 'Full Floor', text: 'Each act has more elite rooms.' },
  { level: 6, name: 'Tight Cuffs', text: 'Start each room with 1 fewer discard.', mods: { discards: -1 } },
  { level: 7, name: 'House Edge', text: 'Resting and the breather after a boss heal 1 less.' },
];

export const MAX_STAKE = STAKES.length - 1;

export const priceFactor = (run: RunState): number => (run.stake >= 2 ? 1.25 : 1);
export const healAfterStake = (run: RunState, amount: number): number => (run.stake >= 7 ? amount - 1 : amount);
