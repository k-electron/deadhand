import { plain } from '../codex';
import { foilName, foilText, cardName } from '../run/rewards';
import type { Card, Rank } from '../shared/types';
import { Cut } from './glyphs';
import { Icon, SuitIcon } from './icons';

const RANKS: Partial<Record<Rank, string>> = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
const FOIL_TAG = { gilded: 'Gild', loaded: 'Load', lead: 'Lead', wild: 'Wild', glass: 'Glass', ghost: 'Ghost' } as const;

export function cardLabel(card: Card): string {
  return card.foil ? `${cardName(card)}, ${foilName(card.foil)}: ${plain(foilText(card.foil))}` : cardName(card);
}

/** The printed face only; wrap it in a button where it can be picked. */
export function CardFace({ card }: { card: Card }) {
  const rank = RANKS[card.rank] ?? String(card.rank);
  const court = card.rank > 10 && card.rank < 14;
  return (
    <span class={`face s-${card.suit}${card.foil ? ` foil f-${card.foil}` : ''}${card.rank === 14 ? ' ace' : ''}`}>
      <span class="corner">
        <Cut text={rank} />
        <SuitIcon suit={card.suit} />
      </span>
      <span class="art">
        {court ? <Icon name={card.rank === 13 ? 'king' : card.rank === 12 ? 'queen' : 'jack'} /> : <SuitIcon suit={card.suit} />}
      </span>
      {/* Soft: a finger on the band asks what it does; a mouse's click still takes the card. */}
      {card.foil && <span class="foil-tag" data-term={card.foil} data-soft>{FOIL_TAG[card.foil]}</span>}
    </span>
  );
}

export function CardBack() {
  return (
    <span class="face back-face" aria-hidden="true">
      <Icon name="skull" />
    </span>
  );
}
