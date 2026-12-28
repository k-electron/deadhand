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
      return touch ? `Drag ${c.drag === 'on the left' ? 'on the left side' : c.drag} to walk. Go to the gold ring.`
        : `Walk with ${c.move}. Go to the gold ring.`;
    case 'walk-stop': return 'Red dots are enemy shots. Walk round them.';
    case 'walk-here': return 'Now stop, and watch the shots.';
    case 'walk-done': return 'You stand still: time nearly stops, and shots wait.';
    case 'charge': return 'Red line: it will charge. Walk off the line.';
    case 'gun': return 'Your gun fires by itself. Walk until the die breaks.';
    case 'gun-dodged': return 'It missed! Walk: your gun shoots the die by itself.';
    case 'gun-done': return 'The die broke.';
    case 'pair-done': return 'A pair throws two cards at once.';
    case 'draw-done': return 'Your new cards are here.';
    case 'flush-done': return 'The flush hit all around you.';
    case 'swap-done': return 'Old cards out, new cards in.';
    case 'dash-done': return 'You went through the shots unhurt. Dash goes where you walk.';
    case 'vice-done': return 'Your vice made that pair much stronger.';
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
      return `Shots all around. ${touch ? 'Tap Dash' : `Press ${c.dash}`} to slip through them.`;
    case 'vice': return `Your new vice boosts pairs: ${tap.toLowerCase()} both kings.`;
    case 'vice-more': return `${tap} the other king too.`;
    case 'vice-play': return `Mult rose from 2 to 10: ${thrown}.`;
    case 'vice-single': return 'Your vice only helps pairs. Walk to draw kings.';
    case 'hurt': return 'A shot took a heart. Here, you get it back.';
    case 'hurt-touch': return 'It touched you and took a heart. You get it back.';
  }
}
