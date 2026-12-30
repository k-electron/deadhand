// Who sits down at the table. Add an entry here and setup, saves and unlocks pick it up.
import type { Card, CharacterId, Foil, PlayerStats, Rank, Suit } from '../shared/types';
import { BASE_STATS } from '../sim/config';

export interface Character {
  id: CharacterId;
  name: string;
  blurb: string;
  passive: string;
  hp: number;
  deck(): Card[];
  mods: Partial<PlayerStats>;
  vices: string[];
  /** Gold in pocket at the start. */
  gold?: number;
}

const ALL_SUITS: readonly Suit[] = ['S', 'H', 'D', 'C'];

export function buildDeck(suits: readonly Suit[], lowest: Rank, foilFor?: (rank: Rank, suit: Suit) => Foil | null): Card[] {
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
    passive: 'Standard 52-card deck. 6 health. [sidearm|Sidearm] deals 40% more damage.',
    hp: 6,
    deck: () => buildDeck(ALL_SUITS, 2),
    mods: { gunDamage: BASE_STATS.gunDamage * 0.4 },
    vices: [],
  },
  {
    id: 'counter', name: 'The Card Counter',
    blurb: 'Banned from nine casinos. The tenth had a trapdoor.',
    passive: 'Short deck with no 2s to 5s. Holds 1 extra card. Only 5 health.',
    hp: 5,
    deck: () => buildDeck(ALL_SUITS, 6),
    mods: { handSize: 1 },
    vices: [],
  },
  {
    id: 'widow', name: 'The Widow',
    blurb: 'Buried three husbands. All of them owed the House.',
    passive: 'Two copies each of every Heart and Spade, and no other suits. Starts with [vice:transfusion|Transfusion].',
    hp: 6,
    deck: () => buildDeck(['H', 'S', 'H', 'S'], 2),
    mods: {},
    vices: ['transfusion'],
  },
  {
    id: 'cheat', name: 'The Cheat',
    blurb: 'Five aces in one hand. Even the Devil noticed.',
    passive: 'All four 7s are [wild|Wild]. Start each room with 1 fewer [discard].',
    hp: 6,
    deck: () => buildDeck(ALL_SUITS, 2, (rank) => (rank === 7 ? 'wild' : null)),
    mods: { discards: -1 },
    vices: [],
  },
  {
    id: 'undertaker', name: 'The Undertaker',
    blurb: 'Dug his own on credit. The House holds the note on the plot.',
    passive: 'The deck barely deals: every kill draws a card, and [elite|elites] and bosses pay as you carve them up. [discard|Discards] are replaced at once. [sidearm|Sidearm] deals 60% more.',
    hp: 6,
    deck: () => buildDeck(ALL_SUITS, 2),
    mods: { drawInterval: 1.05, gunDamage: BASE_STATS.gunDamage * 0.6 },
    vices: [],
  },
  {
    id: 'heiress', name: 'The Dealer’s Daughter',
    blurb: 'Her father runs the first table. He did not wave her through.',
    passive: '[gold|Gold] is skin: a hit costs gold instead of health while she can pay. Only 3 health. Starts with 90 gold, every Diamond [gilded|Gilded].',
    hp: 3,
    deck: () => buildDeck(ALL_SUITS, 2, (_, suit) => (suit === 'D' ? 'gilded' : null)),
    mods: {},
    vices: [],
    gold: 90,
  },
];

export const characterById = (id: CharacterId): Character => CHARACTERS.find((c) => c.id === id) ?? CHARACTERS[0]!;
