// What the practice table says: one short sentence at a time, true of the device in hand. Pure.
import type { Line } from '../../tutorial/lesson';
import type { HintContext } from '../disclose';

const sentence = (s: string): string => s[0]!.toUpperCase() + s.slice(1);

export function lessonWords(line: Line, c: HintContext): string {
  const touch = c.device === 'touch';
  const pad = c.device === 'pad';
  const mouse = !touch && !pad && c.mouse;
  const press = touch ? 'tap' : mouse ? 'click' : 'press';
  const pick = touch ? 'tap' : mouse ? 'click' : 'pick';
  /** How a button on screen is worked, and how a picked hand is thrown where it needs no aim. */
  const button = (name: string, key: string): string => (touch || mouse ? `${press} ${name}` : `press ${key}`);
  const loose = button('Play', c.play);
  /** And how it is thrown at an enemy, where it can be aimed. */
  const thrown = mouse ? 'click an enemy' : loose;
  switch (line) {
    case 'walk':
      return `${touch ? `Drag ${c.drag}` : `Use ${c.move}`} to reach the gold ring. Watch the red shots.`;
    case 'walk-here': return 'Now stand still. Watch the shots.';
    case 'walk-done': return 'Time moves only when you move.';
    case 'charge': return 'That red line means a charge. Step off it.';
    case 'gun': return 'Your gun fires by itself while you move. Keep walking.';
    case 'gun-near': return 'Keep your distance: touching enemies costs a heart.';
    case 'gun-done': return 'Your gun works by itself. Just keep moving.';
    case 'pair':
      return pad ? `Your big hits. Move with ${c.prev} ${c.next}, pick two kings with ${c.toggle}.`
        : `Cards are your big hits. ${sentence(pick)} two kings.`;
    case 'pair-more':
    case 'vice-more': return 'And another king.';
    case 'pair-play': return `A pair! ${sentence(thrown)} to throw it.`;
    case 'pair-single': return 'That was one card. A pair throws two. Walk.';
    case 'pair-again': return 'That was one card. A pair throws two.';
    case 'pair-fly': return 'Walk: cards only fly while time moves.';
    case 'pair-done': return 'Better hands hit harder.';
    case 'draw': return 'Walk, and new cards come to your hand.';
    case 'redraw': return 'Walk: new cards are on the way.';
    case 'draw-done': return 'Moving also brings new cards.';
    case 'vice': return `Brass Knuckles makes pairs hit harder. ${sentence(pick)} two kings.`;
    case 'vice-play': return `Same pair, far more damage. ${sentence(thrown)}.`;
    case 'vice-single': return 'That was one card. Your vice needs a pair. Walk.';
    case 'vice-again': return 'That was one card. Your vice needs a pair.';
    case 'vice-not': return 'That was not a pair. Your vice needs one.';
    case 'vice-done': return 'That reward was a vice. You collect more each run.';
    case 'dash': return touch ? 'Trapped! Tap Dash to slip through the shots.' : `Trapped! Press ${c.dash} to dash through the shots.`;
    case 'dash-done': return 'A dash goes straight through shots.';
    case 'swap': return `Want better cards? ${sentence(pick)} everything that is not a spade.`;
    case 'swap-press': return `Now ${touch || mouse ? press : 'press'} Discard to swap them.`;
    case 'swap-walk': return 'Walk to draw the new ones.';
    case 'swap-threw': return 'Those were thrown, not swapped. Walk for more.';
    case 'swap-done': return 'Five spades. That is a flush!';
    case 'flush': return 'Surrounded! Throw your flush.';
    case 'flush-help': return `${sentence(pick)} your five spades, then ${loose}.`;
    case 'flush-best':
      return touch || mouse ? `Or ${press} Pick best to choose them, then ${loose}.`
        : `Or press ${c.best} to pick them, then ${loose}.`;
    case 'flush-miss': return 'That was not a flush. Walk for new cards.';
    case 'flush-again': return `That was not a flush. ${sentence(pick)} your five spades.`;
    case 'flush-done': return 'One hand, whole crowd gone.';
    case 'wrong': return `Not that one. ${sentence(pick)} it again to put it back.`;
    case 'extra': return `One king too many. ${sentence(pick)} it again to put it back.`;
    case 'hurt': return 'A shot took a heart. Here, you get it back.';
    case 'hurt-touch': return 'It touched you and took a heart. You get it back.';
  }
}

/** The last card: praise for what was just done, and what is waiting. */
export function lastCard(cleared: boolean): { warm: string; lines: readonly string[] } {
  return {
    // Not said of a finale that was skipped.
    warm: cleared ? 'You cleared the whole table with one hand.' : 'You know enough to sit down and play.',
    lines: [
      '3 acts, each with a boss. Pick your path, spend your gold.',
      'Dying ends the run. Your markers are kept.',
      'Now win your soul back from the House.',
    ],
  };
}
