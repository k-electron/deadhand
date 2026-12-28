// Who sits down at the table. Add an entry here and setup, saves and unlocks pick it up.
import type { Card, CharacterId, Foil, PlayerStats, Rank, RunState, Suit } from '../shared/types';
import { BASE_STATS } from '../sim/config';

export interface Character {
  id: CharacterId;
  name: string;
  blurb: string;
  passive: string;
  /** How to unlock, shown while locked. */
  unlock: string;
  /** Checked when a run ends; true unlocks the character. */
  feat(run: RunState, won: boolean): boolean;
  hp: number;
  deck(): Card[];
  mods: Partial<PlayerStats>;
  vices: string[];
}

const ALL_SUITS: readonly Suit[] = ['S', 'H', 'D', 'C'];

function buildDeck(suits: readonly Suit[], lowest: Rank, foilFor?: (rank: Rank, suit: Suit) => Foil | null): Card[] {
  const cards: Card[] = [];
  for (const suit of suits) {
    for (let rank = lowest; rank <= 14; rank++) {
      const r = rank as Rank;
      cards.push({ id: cards.length + 1, rank: r, suit, foil: foilFor?.(r, suit) ?? null });
    }
  }
  return cards;
}

export const CHARACTERS: readonly Character[] = [
  {
    id: 'gunslinger', name: 'The Gunslinger',
    blurb: 'Lost a hand of stud and drew on the dealer. Too slow by one card.',
    passive: 'Standard 52-card deck. 6 health. Sidearm deals 40% more damage.',
    unlock: 'Available from the start.',
    feat: () => true,
    hp: 6,
    deck: () => buildDeck(ALL_SUITS, 2),
    mods: { gunDamage: BASE_STATS.gunDamage * 0.4 },
    vices: [],
  },
  {
    id: 'counter', name: 'The Card Counter',
    blurb: 'Banned from nine casinos. The tenth had a trapdoor.',
    passive: 'Short deck with no 2s to 5s. Holds 1 extra card. Only 5 health.',
    unlock: 'Reach act 2.',
    feat: (run) => run.act >= 2,
    hp: 5,
    deck: () => buildDeck(ALL_SUITS, 6),
    mods: { handSize: 1 },
    vices: [],
  },
  {
    id: 'widow', name: 'The Widow',
    blurb: 'Buried three husbands. All of them owed the House.',
    passive: 'Two copies each of every Heart and Spade, and no other suits. Starts with Transfusion.',
    unlock: 'Play 3 Flushes in a single run.',
    feat: (run) => {
      const h = run.stats.handCounts;
      return (h.flush ?? 0) + (h.straightFlush ?? 0) + (h.royal ?? 0) >= 3;
    },
    hp: 6,
    deck: () => buildDeck(['H', 'S', 'H', 'S'], 2),
    mods: {},
    vices: ['transfusion'],
  },
  {
    id: 'cheat', name: 'The Cheat',
    blurb: 'Five aces in one hand. Even the Devil noticed.',
    passive: 'All four 7s are Wild. 1 fewer discard per room.',
    unlock: 'Reach act 3.',
    feat: (run) => run.act >= 3,
    hp: 6,
    deck: () => buildDeck(ALL_SUITS, 2, (rank) => (rank === 7 ? 'wild' : null)),
    mods: { discards: -1 },
    vices: [],
  },
];

export const characterById = (id: CharacterId): Character => CHARACTERS.find((c) => c.id === id) ?? CHARACTERS[0]!;
