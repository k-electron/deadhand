// What the practice table says: one short sentence at a time, true of the device in hand. Pure.
import type { Line } from '../../tutorial/lesson';
import type { HintContext } from '../disclose';

export function lessonWords(line: Line, c: HintContext): string {
  const touch = c.device === 'touch';
  const pad = c.device === 'pad';
  const tap = touch ? 'Tap' : pad ? 'Pick' : c.mouse ? 'Click' : 'Pick';
  /** How a picked hand is thrown, at an enemy where it can be aimed, and where it needs no aim. */
  const loose = touch ? 'tap Play' : pad ? `press ${c.play}` : c.mouse ? 'click Play' : `press ${c.play}`;
  const thrown = c.mouse && !touch && !pad ? 'click an enemy' : loose;
  switch (line) {
    case 'walk':
      return touch ? `Drag ${c.drag} to walk to the gold ring.` : `Walk to the gold ring with ${c.move}.`;
    case 'walk-stop': return 'Now stop, and watch the red shots.';
    case 'walk-stopped': return 'You stopped, and the shots almost stopped too.';
    case 'walk-go': return 'Time only moves while you do: reach the ring.';
    case 'walk-here': return 'Stand still here, and watch the shots.';
    case 'gun': return 'Your gun shoots the enemy by itself: keep walking.';
    case 'gun-still': return 'Walk: your gun only fires while time moves.';
    case 'pair':
      return pad ? `Pick both kings: move with ${c.prev} ${c.next}, pick with ${c.toggle}.`
        : `Cards attack too: ${tap.toLowerCase()} both outlined kings.`;
    case 'pair-more': return `${tap} the other king: two alike make a pair.`;
    case 'pair-play': return `No board, no betting: ${thrown} to throw them.`;
    case 'pair-single': return 'One card works, but a pair hits harder.';
    case 'pair-fly': return 'Walk: your cards only fly while time moves.';
    case 'draw': return 'Walk: new cards only arrive while you move.';
    case 'flush': return `A better hand hits harder: ${tap.toLowerCase()} all five spades.`;
    case 'flush-more': return 'Five spades make a flush: pick them all.';
    case 'flush-play': return `Now ${loose}: a flush hits all around you.`;
    case 'flush-near': return 'Walk back among them, then throw the flush.';
    case 'swap': return 'Keep your kings: pick the three outlined low cards.';
    case 'swap-more': return 'Discard swaps picked cards. Pick the rest too.';
    case 'swap-press': return `Now ${touch ? 'tap' : 'press'} Discard to swap them for new cards.`;
    case 'swap-walk': return 'Walk: your new cards arrive while you move.';
    case 'dash':
      return touch ? 'Dash slips through shots. Tap Dash now.' : `Dash slips through shots: press ${c.dash} now.`;
    case 'dash-again': return `Walk toward the shots, then ${touch ? 'tap Dash' : `press ${c.dash}`}.`;
    case 'vice': return `Your new vice boosts pairs: ${tap.toLowerCase()} both kings.`;
    case 'vice-more': return `${tap} the other king too.`;
    case 'vice-play': return `Mult rose from 2 to 10: ${thrown}.`;
    case 'vice-single': return 'Your vice only helps pairs: throw both kings.';
    case 'hurt': return 'A shot took a heart. Here, it comes back.';
  }
}
