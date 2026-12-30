// What Texas Hold'em does not tell you, on the pause sheet while the player is new. A hand not met yet is told
// no further than the Codex would tell it: its words are the Codex's own.
import { context, HAND_DOES, SUIT_WORDS, tell } from '../../codex';
import { device } from '../../game/input';
import { HAND_ORDER, HAND_SPECS } from '../../sim/hands';
import type { HandType } from '../../shared/types';
import { comfort } from '../comfort';
import { useUi } from '../context';
import { useHintMode } from '../hints/prefs';
import { waveLabel } from '../hints/fight';
import { SuitIcon } from '../icons';
import '../hints/hints.css';

/** Hands whose attack is a surprise until one has been thrown. */
const KEPT: Partial<Record<HandType, string>> = { straightFlush: 'straight-flush', royal: 'royal-flush', five: 'five-of-a-kind' };

export function PauseHands() {
  const { game } = useUi();
  if (useHintMode() !== 'teach') return null;
  const key = waveLabel(game.touch.value);
  const c = context(game.meta.value, game.run.value);
  const does = (h: HandType): string | null => {
    const id = KEPT[h];
    if (!id) return HAND_DOES[h];
    // Five of a Kind is not there at all until met; the other two are Hold’em's own, with the attack kept.
    if (!tell(id, c)) return null;
    return c.met.has(id) ? HAND_DOES[h] : 'play it to find out';
  };
  return (
    <section class="ladder" aria-label="How a fight plays">
      <h3>Your cards are your weapon</h3>
      <p>Throw 1 to 5 cards at any moment; even a single pair is worth throwing. Better hands hit harder. New cards arrive while you move.</p>
      <h3>What each hand does</h3>
      <ul>
        {[...HAND_ORDER].reverse().map((h) => {
          const words = does(h);
          return words === null ? null : <li key={h}><b>{HAND_SPECS[h].name}</b>{words}</li>;
        })}
      </ul>
      <h3>Suits</h3>
      <p class="suit-key">
        {(['S', 'H', 'D', 'C'] as const).map((s) => <span key={s}><SuitIcon suit={s} />{SUIT_WORDS[s]}</span>)}
      </p>
      <dl>
        <div><dt>Aim</dt><dd>{game.touch.value ? 'cards go at the nearest enemy by themselves' : device.value === 'pad' ? 'cards go at the nearest enemy, or where the right stick points' : 'cards go toward your mouse'}</dd></div>
        {game.touch.value && <div><dt>Move</dt><dd>{comfort.value.thumb === 'both' ? 'drag on the left half of the screen' : 'drag anywhere on the table'}</dd></div>}
        <div><dt>Tips</dt><dd>{game.touch.value ? 'tap one to close it' : key ? `press ${key} to close one` : 'they close by themselves'}</dd></div>
      </dl>
    </section>
  );
}
