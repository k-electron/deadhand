// What the practice table says: one short sentence at a time, true of the device in hand. Pure.
import type { Line } from '../../tutorial/lesson';
import type { HintContext } from '../disclose';

const sentence = (s: string): string => s[0]!.toUpperCase() + s.slice(1);

export function lessonWords(line: Line, c: HintContext): string {
  const touch = c.device === 'touch';
  const pad = c.device === 'pad';
  const tap = touch ? 'Tap' : pad ? 'Pick' : c.mouse ? 'Click' : 'Pick';
  /** How a picked hand is thrown, at an enemy where it can be aimed, and where it needs no aim. */
  const loose = touch ? 'tap Play' : pad ? `press ${c.play}` : c.mouse ? 'click Play' : `press ${c.play}`;
  const thrown = c.mouse && !touch && !pad ? 'click an enemy' : loose;
  switch (line) {
    case 'walk':
      return touch ? `Drag ${c.drag} to the gold ring. Red dots are enemy shots.`
        : `Walk to the ring with ${c.move}. Red dots are shots.`;
    case 'walk-stop': return 'Now stop, and watch the shots.';
    case 'walk-stopped': return 'You stopped, and the shots almost stopped too.';
    case 'walk-go': return 'Now walk round the shots to the ring.';
    case 'walk-here': return 'Stand still here, and watch the shots.';
    case 'charge': return 'Red line: it will charge. Walk off the line.';
    case 'gun': return 'Your gun fires by itself: walk until it breaks.';
    case 'gun-still': return 'Walk: your gun only fires while time moves.';
    case 'pair':
      return pad ? `Pick both kings: move with ${c.prev} ${c.next}, pick with ${c.toggle}.`
        : `Cards attack too: ${tap.toLowerCase()} both outlined kings.`;
    case 'pair-more': return `${tap} the other king: two alike make a pair.`;
    case 'pair-play': return `Kings add chips: more chips, more damage. ${sentence(thrown)}.`;
    case 'pair-single': return 'A pair hits harder. Walk to draw kings again.';
    case 'pair-fly': return 'Walk: your cards only fly while time moves.';
    case 'draw': return 'Walk: new cards only arrive while you move.';
    case 'redraw': return 'Walk: new cards are on the way.';
    case 'flush': return `A better hand hits harder: ${tap.toLowerCase()} all five spades.`;
    case 'flush-more': return 'Five spades make a flush: pick them all.';
    case 'flush-play': return `Now ${loose}: a flush hits all around you.`;
    case 'swap': return 'Keep your kings: pick the three outlined low cards.';
    case 'swap-more': return 'Discard swaps picked cards. Pick the rest too.';
    case 'swap-press': return `${touch ? 'Tap' : 'Press'} Discard. Its number is how many are left.`;
    case 'swap-walk': return 'Walk for new cards. Each room starts with full discards.';
    case 'dash':
      return touch ? 'Walk, then tap Dash: it slips through shots.' : `Walk, then press ${c.dash}: a dash slips through shots.`;
    case 'dash-again': return `Walk toward the shots, then ${touch ? 'tap Dash' : `press ${c.dash}`}.`;
    case 'vice': return `Your new vice boosts pairs: ${tap.toLowerCase()} both kings.`;
    case 'vice-more': return `${tap} the other king too.`;
    case 'vice-play': return `Mult rose from 2 to 10: ${thrown}.`;
    case 'vice-single': return 'Your vice only helps pairs. Walk to draw kings.';
    case 'hurt': return 'A shot took a heart. Here, it comes back.';
    case 'hurt-touch': return 'It touched you and took a heart. It comes back.';
  }
}
