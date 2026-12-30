// Rest stops, and the card picks that rests, shops and events hand to the UI.
import { hashSeed, pick } from '../shared/rng';
import type { CardPick, EventChoice, EventOutcome, Foil, RunState } from '../shared/types';
import { foilName, foilsFor, foilText } from './rewards';
import { MIN_DECK } from './shop';
import { healAfterStake } from './stakes';

export const REST_HEAL = 2;
/** From this act a candle room will also copy a card. */
export const COPY_FROM_ACT = 2;

/** Fixed per room, so the offer can be named before it is chosen without spending randomness. */
const restFoil = (run: RunState): Foil => pick({ rng: hashSeed(`${run.seed}:${run.act}:${run.nodeId}:rest`) }, foilsFor(run));

export function restOptions(run: RunState): EventChoice[] {
  const heal = healAfterStake(run, REST_HEAL);
  const foil = restFoil(run);
  const options: EventChoice[] = [
    { label: 'Sleep it off', detail: `Heal ${heal} [health].` },
    { label: 'Burn a card', detail: 'Remove one card from your deck for good.' },
    { label: 'Touch up a card', detail: `Give one card a [${foil}|${foilName(foil)} foil]: ${foilText(foil)}.` },
  ];
  if (run.act >= COPY_FROM_ACT) options.push({ label: 'Copy a card', detail: 'Add a second copy of one card to your deck, foil and all.' });
  if (run.hp >= run.maxHp) options[0]!.disabled = 'Already at full health.';
  if (run.deck.length <= MIN_DECK) options[1]!.disabled = 'Your deck is too thin to cut.';
  return options;
}

export function rest(run: RunState, i: number): EventOutcome {
  const choice = restOptions(run)[i];
  if (!choice) return { text: 'The candle gutters. Nothing happens.' };
  if (choice.disabled) return { text: choice.disabled };
  if (i === 0) {
    run.hp = Math.min(run.maxHp, run.hp + healAfterStake(run, REST_HEAL));
    return { text: 'You sleep with one eye open. It helps anyway.' };
  }
  if (i === 1) return { text: 'Pick a card to feed the stove.', pick: { action: 'remove', count: 1 } };
  if (i === 3) return { text: 'Pick a card to copy.', pick: { action: 'duplicate', count: 1 } };
  return { text: 'Pick a card to improve.', pick: { action: 'foil', foil: restFoil(run), count: 1 } };
}

/** Applies one card of a pick; the UI calls it once per card until the count is spent. */
export function resolvePick(run: RunState, cardPick: CardPick, cardId: number): void {
  const i = run.deck.findIndex((c) => c.id === cardId);
  const card = run.deck[i];
  if (!card) return;
  switch (cardPick.action) {
    case 'remove':
      if (run.deck.length > MIN_DECK) {
        run.deck.splice(i, 1);
        run.tally.removed = (run.tally.removed ?? 0) + 1;
      }
      break;
    case 'duplicate':
      run.deck.push({ ...card, id: run.nextCardId++ });
      break;
    case 'foil':
      card.foil = cardPick.foil ?? pick(run, foilsFor(run));
      break;
  }
}
