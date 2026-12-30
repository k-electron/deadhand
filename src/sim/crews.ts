// Crews: staff that make a problem together, placed on purpose instead of drawn at random. Data only; the director
// picks one and stands it round the player. To add one, add a row: tests/crews.test.ts checks every row.
import type { EnemyKind } from '../shared/types';

export interface CrewPost {
  kind: EnemyKind;
  /** How many stand here (1 if left out), `gap` px apart in a line across the player's view. */
  n?: number;
  gap?: number;
  /** Where: radians off the line from the player to the crew, and px from the player. Far is behind. */
  side: number;
  far: number;
  /** In an elite room, who is promoted: 1 leads the crew, 2 is the act 3 second. Only kinds that can be elite. */
  rank?: 1 | 2;
}

export interface Crew {
  id: string;
  /** First depth it may come. Every kind in it must be on the floor by then. */
  from: number;
  posts: readonly CrewPost[];
}

const SIDE = Math.PI / 2;

export const CREWS: readonly Crew[] = [
  // A doorman in front, snipers behind him, and a shill keeping them alive.
  {
    id: 'house-call', from: 10,
    posts: [
      { kind: 'bouncer', side: 0, far: 300, rank: 1 },
      { kind: 'die', n: 2, gap: 200, side: 0, far: 340 },
      { kind: 'shill', side: 0.2, far: 410 },
      { kind: 'collector', n: 2, gap: 150, side: -0.08, far: 450, rank: 2 },
    ],
  },
  // A wheel on either hand, and sharks working the floor between them.
  {
    id: 'two-tables', from: 10,
    posts: [
      { kind: 'roulette', side: -SIDE, far: 340, rank: 1 },
      { kind: 'roulette', side: SIDE, far: 340 },
      { kind: 'shark', n: 3, gap: 140, side: 0, far: 330, rank: 2 },
    ],
  },
  // The stacks in front soak up what is thrown at the dealers behind them.
  {
    id: 'ante-up', from: 10,
    posts: [
      { kind: 'ante', n: 2, gap: 150, side: 0, far: 290, rank: 1 },
      { kind: 'croupier', n: 4, gap: 130, side: 0, far: 430, rank: 2 },
    ],
  },
  // A line of cherries, with dice behind to drive them onto you.
  {
    id: 'cherry-drive', from: 10,
    posts: [
      { kind: 'cherry', n: 5, gap: 75, side: 0, far: 310 },
      { kind: 'die', n: 2, gap: 100, side: -0.28, far: 430, rank: 1 },
      { kind: 'die', n: 2, gap: 100, side: 0.28, far: 430, rank: 2 },
    ],
  },
  // Lasers from two sides: there is no one line to step off.
  {
    id: 'two-sights', from: 10,
    posts: [
      { kind: 'collector', side: -1.9, far: 420, rank: 1 },
      { kind: 'collector', side: 1.9, far: 420 },
      { kind: 'bouncer', side: 0, far: 340, rank: 2 },
      { kind: 'die', n: 4, gap: 90, side: 0, far: 290 },
    ],
  },
  // Dice that cannot be hurt until the shill behind them is.
  {
    id: 'loaded-table', from: 10,
    posts: [
      { kind: 'die', n: 4, gap: 75, side: 0, far: 330, rank: 1 },
      { kind: 'shill', side: 0, far: 420 },
      { kind: 'croupier', n: 3, gap: 190, side: 0, far: 460, rank: 2 },
    ],
  },
  // Two doormen abreast, with dealers and a wheel behind them.
  {
    id: 'doormen', from: 10,
    posts: [
      { kind: 'bouncer', n: 2, gap: 170, side: 0, far: 300, rank: 1 },
      { kind: 'croupier', n: 2, gap: 260, side: 0, far: 420 },
      { kind: 'roulette', side: 0, far: 460, rank: 2 },
    ],
  },
  // The chill walks in while the sharks come round both sides.
  {
    id: 'cold-deck', from: 11,
    posts: [
      { kind: 'cooler', side: 0, far: 290 },
      { kind: 'shark', side: -1.4, far: 330, rank: 1 },
      { kind: 'shark', side: 1.4, far: 330, rank: 2 },
      { kind: 'shark', side: 0, far: 440 },
      { kind: 'die', n: 2, gap: 200, side: 0, far: 340 },
    ],
  },
  // The usher's light keeps the clock running while the lasers behind it line you up.
  {
    id: 'curtain-up', from: 15,
    posts: [
      { kind: 'usher', side: 0, far: 290 },
      { kind: 'collector', side: -0.8, far: 430, rank: 1 },
      { kind: 'collector', side: 0.8, far: 430 },
      { kind: 'die', n: 4, gap: 120, side: 0, far: 380, rank: 2 },
    ],
  },
  // The pit boss behind his doormen: vary what you throw until you get past them to him.
  {
    id: 'the-pit', from: 16,
    posts: [
      { kind: 'bouncer', n: 2, gap: 170, side: 0, far: 300, rank: 1 },
      { kind: 'pitboss', side: 0, far: 440 },
      { kind: 'croupier', n: 3, gap: 200, side: 0, far: 430, rank: 2 },
    ],
  },
  // Both rules at once, with a shark to keep you moving. Late, and thin: the rules are the fight.
  {
    id: 'management', from: 17,
    posts: [
      { kind: 'usher', side: -0.5, far: 290 },
      { kind: 'pitboss', side: 0.4, far: 430 },
      { kind: 'shark', n: 2, gap: 200, side: 0, far: 350, rank: 1 },
      { kind: 'die', n: 3, gap: 120, side: 0, far: 400, rank: 2 },
    ],
  },
];
