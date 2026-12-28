// What Texas Hold'em does not tell you, one press from any fight: it sits on the pause sheet while the player is new.
import { HAND_ORDER, HAND_SPECS } from '../../sim/hands';
import { HAND_DOES, SUIT_WORDS } from '../disclose';
import { device } from '../../game/input';
import { useUi } from '../context';
import { SuitIcon } from '../icons';
import { waveLabel } from './fight';
import { useHintMode } from './prefs';
import './hints.css';

const WORDS: readonly [string, string][] = [
  ['Damage', 'the yellow number × the red one, then each hit’s percentage'],
  ['Blood', 'Hearts you play fill it; a full bar heals 1 health'],
  ['Crit', 'a lucky hit for double damage or more'],
  ['Discard', 'swap bad cards; only a few times a fight'],
  ['Auto gun', 'fires by itself; your hands are the big hits'],
  ['Hurt', 'enemies and their shots hurt you if they touch you'],
  ['Wave', 'one group of enemies'],
  ['Elite', 'a tougher enemy with a gold rim'],
  ['Vice', 'a bonus that works all run, unless you sell it'],
  ['Trick', 'makes one kind of hand stronger'],
  ['Foil', 'a card with a printed band (Lead, Gild…) and a bonus'],
  ['Scoring', 'the cards that make up your hand'],
  ['Markers', 'kept after death, spent in the Parlour'],
];

export function HandLadder() {
  const { game } = useUi();
  if (useHintMode() !== 'teach') return null;
  const key = waveLabel(game.touch.value);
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
        {WORDS.map(([word, means]) => <div key={word}><dt>{word}</dt><dd>{means}</dd></div>)}
        <div><dt>Aim</dt><dd>{game.touch.value ? 'cards go at the nearest enemy by themselves' : device.value === 'pad' ? 'cards go at the nearest enemy, or where the right stick points' : 'cards go toward your mouse'}</dd></div>
        {game.touch.value && <div><dt>Move</dt><dd>drag on the left half of the screen</dd></div>}
        <div><dt>Tips</dt><dd>{game.touch.value ? 'tap one to close it' : key ? `press ${key} to close one` : 'they close by themselves'}</dd></div>
      </dl>
    </section>
  );
}
