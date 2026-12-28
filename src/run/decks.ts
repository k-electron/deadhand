// Starting decks and side-grades: what a character can bring besides their usual. Data only.
import type { Card, CharacterId, Foil, PlayerStats, Rank, Suit } from '../shared/types';
import { characterById } from './characters';

export interface Deck {
  id: string;
  name: string;
  desc: string;
  /** Change to starting health. */
  hp: number;
  mods: Partial<PlayerStats>;
  build(): Card[];
}

const SUITS: readonly Suit[] = ['S', 'H', 'D', 'C'];
const span = (from: Rank, to: Rank): Rank[] => Array.from({ length: to - from + 1 }, (_, i) => (from + i) as Rank);
const pack = (suits: readonly Suit[], ranks: readonly Rank[], foil?: (rank: Rank, suit: Suit) => Foil | null): Card[] =>
  suits.flatMap((suit) => ranks.map((rank) => ({ suit, rank }))).map((c, i) => ({ id: i + 1, ...c, foil: foil?.(c.rank, c.suit) ?? null }));

const d = (id: string, name: string, desc: string, build: () => Card[], hp = 0, mods: Partial<PlayerStats> = {}): Deck =>
  ({ id, name, desc, hp, mods, build });

/** Mastery decks first (levels 3 and 7), then any that come from a contract. */
export const EXTRA_DECKS: Record<CharacterId, readonly Deck[]> = {
  gunslinger: [
    d('court', 'Court Deck', '8s to Aces, court cards twice. Big [chips], slow to draw. 1 less health.',
      () => pack(SUITS, [...span(8, 14), 11, 12, 13]), -1, { drawInterval: 0.4 }),
    d('low', 'Low Deck', '2s to 9s, every 2 is [wild|Wild]. Straights come easy. Draws slower, 1 less health.',
      () => pack(SUITS, span(2, 9), (rank) => (rank === 2 ? 'wild' : null)), -1, { drawInterval: 0.12 }),
    d('pinochle', 'Pinochle Deck', '9s to Aces, two of each. Pairs all day. Slow to draw, 1 fewer [discard].',
      () => pack([...SUITS, ...SUITS], span(9, 14)), 0, { discards: -1, drawInterval: 0.4 }),
  ],
  counter: [
    d('evens', 'Even Money', 'Even ranks only, Aces included. No Straights, far more pairs.',
      () => pack(SUITS, [2, 4, 6, 8, 10, 12, 14])),
    d('payday', 'Payday Shoe', '6s to Aces with every Diamond [gilded|Gilded]. 1 fewer [discard].',
      () => pack(SUITS, span(6, 14), (_, suit) => (suit === 'D' ? 'gilded' : null)), 0, { discards: -1 }),
  ],
  widow: [
    d('mourning', 'Red Mourning', 'Two of every Heart and Diamond. Heals and pays. No Spades to [crit].',
      () => pack(['H', 'D', 'H', 'D'], span(2, 14))),
    d('thin', 'Thin Black', '26 cards: one of each Heart and Spade, Aces [loaded|Loaded]. They come round fast.',
      () => pack(['H', 'S'], span(2, 14), (rank) => (rank === 14 ? 'loaded' : null))),
  ],
  cheat: [
    d('loaded', 'Loaded Dice', 'No [wild|Wild] 7s. All 2s, 3s and 4s are [loaded|Loaded] instead.',
      () => pack(SUITS, span(2, 14), (rank) => (rank <= 4 ? 'loaded' : null))),
    d('marked', 'Marked Cards', '5s to Aces. The Ace of Spades comes back to your hand. Draws slower, 1 less health.',
      () => pack(SUITS, span(5, 14), (rank, suit) => (rank === 14 && suit === 'S' ? 'ghost' : null)), -1, { drawInterval: 0.08 }),
    d('shaved', 'Shaved Deck', '7s to Aces, 7s [wild|Wild]. Nothing small left. Draws slower, 1 less health.',
      () => pack(SUITS, span(7, 14), (rank) => (rank === 7 ? 'wild' : null)), -1, { drawInterval: 0.25 }),
  ],
  undertaker: [
    d('boneyard', 'Bone Yard', '2s to 8s, twice over. Small hands in great number. 1 more health.',
      () => pack([...SUITS, ...SUITS], span(2, 8)), 1),
    d('coffin', 'Coffin Nails', '8s to Aces. Every hand lands harder. 1 less health.',
      () => pack(SUITS, span(8, 14)), -1),
    d('potters', 'Potter’s Field', 'Spades and Clubs only, two of each. 1 fewer [discard].',
      () => pack(['S', 'C', 'S', 'C'], span(2, 14)), 0, { discards: -1 }),
  ],
  heiress: [
    d('heirloom', 'Heirlooms', '6s to Aces, every Diamond [gilded|Gilded]. Nothing small to inherit.',
      () => pack(SUITS, span(6, 14), (_, suit) => (suit === 'D' ? 'gilded' : null))),
    d('allowance', 'The Allowance', 'Two of every Diamond, all [gilded|Gilded], and no Clubs. 1 fewer [discard].',
      () => pack(['D', 'D', 'H', 'S'], span(2, 14), (_, suit) => (suit === 'D' ? 'gilded' : null)), 0, { discards: -1 }),
    d('dowry', 'The Dowry', 'Aces and face cards [gilded|Gilded], whatever the suit. Draws slower.',
      () => pack(SUITS, span(2, 14), (rank) => (rank >= 11 ? 'gilded' : null)), 0, { drawInterval: 0.1 }),
  ],
};

export function standardDeck(character: CharacterId): Deck {
  return d('standard', 'House Deck', 'The deck this character always had.', () => characterById(character).deck());
}

export const deckOf = (character: CharacterId, id: string): Deck =>
  EXTRA_DECKS[character].find((x) => x.id === id) ?? standardDeck(character);

export const SIDEGRADES: Record<CharacterId, { name: string; desc: string; hp: number; mods: Partial<PlayerStats> }> = {
  gunslinger: { name: 'Fast Hands', desc: 'Draws 20% faster. 1 fewer [discard].', hp: 0, mods: { drawInterval: -0.09, discards: -1 } },
  counter: { name: 'Read the Shoe', desc: 'Shows your next 3 cards. 1 fewer [discard].', hp: 0, mods: { discards: -1 } },
  widow: { name: 'Black Veil', desc: 'All damage up 15%. Standing still stops the clock (below [stake] 3). 1 less health.', hp: -1, mods: { idleTime: -0.04, damageMult: 0.15 } },
  cheat: { name: 'Extra Sleeve', desc: 'Holds 1 card more. 1 less health.', hp: -1, mods: { handSize: 1 } },
  undertaker: { name: 'Wide Grave', desc: 'Holds 2 cards more. 1 less health.', hp: -1, mods: { handSize: 2 } },
  heiress: { name: 'Cut Off', desc: 'Gold is worth a third more. 1 less health.', hp: -1, mods: { goldMult: 1 / 3 } },
};
