import type { describeOffer } from '../run/run';
import type { Offer } from '../shared/types';
import { CardFace } from './card';
import { BRIEF } from './disclose';
import { Cut } from './glyphs';
import { useHintMode } from './hints/prefs';
import { Icon, ViceIcon } from './icons';

const KIND = { vice: 'Vice', trick: 'Trick', card: 'Card', gold: 'Gold', heal: 'Heal', maxHp: 'Health' } as const;

/** The body of a reward or shop ticket. */
export function OfferFace({ offer, info }: { offer: Offer; info: ReturnType<typeof describeOffer> }) {
  const teach = useHintMode() === 'teach';
  const note = !teach ? null : offer.kind === 'vice' ? BRIEF.vices : offer.kind === 'trick' ? BRIEF.trick : null;
  return (
    <>
      <span class="offer-kind">{info.rarity ? `${info.rarity} ` : ''}{KIND[offer.kind]}</span>
      <span class="offer-art">
        {offer.kind === 'card' ? <CardFace card={offer.card} />
          : offer.kind === 'vice' ? <ViceIcon icon={info.icon} rarity={info.rarity ?? 'common'} />
          : offer.kind === 'trick' ? <span class="level-up"><Cut text="+1" /><small>level</small></span>
          : <Icon name={info.icon} />}
      </span>
      <span class="offer-title"><Cut text={info.title} /></span>
      <span class="offer-text">{info.text}</span>
      {note && <span class="offer-note">{note}</span>}
    </>
  );
}
