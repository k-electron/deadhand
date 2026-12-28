// What Texas Hold'em does not tell you, one press from any fight: it sits on the pause sheet while the player is new.
import { HAND_ORDER, HAND_SPECS } from '../../sim/hands';
import { context, HAND_DOES, plain, SUIT_WORDS, tell } from '../../codex';
import { device } from '../../game/input';
import { useUi } from '../context';
import { SuitIcon } from '../icons';
import { waveLabel } from './fight';
import { useHintMode } from './prefs';
import './hints.css';

/** The words a first fight uses, in the Codex's own definitions. One not yet met is left out, as there. */
const WORDS = ['damage', 'blood', 'crit', 'discard', 'sidearm', 'health', 'wave', 'elite', 'vice', 'trick', 'foil', 'scoring', 'markers'];

export function HandLadder() {
  const { game } = useUi();
  if (useHintMode() !== 'teach') return null;
  const key = waveLabel(game.touch.value);
  const c = context(game.meta.value, game.run.value);
  return (
    <section class="ladder" aria-label="How this differs from Hold’em">
      <h3>Not quite Hold’em</h3>
      <p>No shared cards, no betting, no hand to beat. Throw 1 to 5 cards at any moment; even a single pair is worth throwing. New cards arrive only while you move.</p>
      <h3>What each hand does</h3>
      <ul>
        {[...HAND_ORDER].reverse().map((h) => <li key={h}><b>{HAND_SPECS[h].name}</b>{HAND_DOES[h]}</li>)}
      </ul>
      <h3>Suits</h3>
      <p class="suit-key">
        {(['S', 'H', 'D', 'C'] as const).map((s) => <span key={s}><SuitIcon suit={s} />{SUIT_WORDS[s]}</span>)}
      </p>
      <h3>Words</h3>
      <dl>
        {WORDS.flatMap((id) => tell(id, c) ?? []).map((t) => <div key={t.id}><dt>{t.name}</dt><dd>{plain(t.short)}</dd></div>)}
        <div><dt>Aim</dt><dd>{game.touch.value ? 'cards go at the nearest enemy by themselves' : device.value === 'pad' ? 'cards go at the nearest enemy, or where the right stick points' : 'cards go toward your mouse'}</dd></div>
        {game.touch.value && <div><dt>Move</dt><dd>drag on the left half of the screen</dd></div>}
        <div><dt>Tips</dt><dd>{game.touch.value ? 'tap one to close it' : key ? `press ${key} to close one` : 'they close by themselves'}</dd></div>
      </dl>
    </section>
  );
}
