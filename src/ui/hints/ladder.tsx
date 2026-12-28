// Which hands beat which, one press from any fight: it sits on the pause sheet while the player is new.
import { HAND_ORDER, HAND_SPECS } from '../../sim/hands';
import type { HandType } from '../../shared/types';
import { useHintMode } from './prefs';
import './hints.css';

const MADE_OF: Partial<Record<HandType, string>> = {
  high: 'nothing matching',
  pair: '2 of a number',
  twoPair: '2 pairs',
  three: '3 of a number',
  straight: '5 in a row',
  flush: '5 of one suit',
  fullHouse: '3 and 2',
  four: '4 of a number',
  straightFlush: '5 in a row, one suit',
  royal: '10 to Ace, one suit',
};

export function HandLadder() {
  if (useHintMode() !== 'teach') return null;
  return (
    <section class="ladder" aria-label="Which hands beat which, best first">
      <h3>Hands, best first</h3>
      <ol>
        {[...HAND_ORDER].reverse().filter((h) => MADE_OF[h]).map((h) => <li key={h}><b>{HAND_SPECS[h].name}</b> {MADE_OF[h]}</li>)}
      </ol>
    </section>
  );
}
