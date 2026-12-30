// What a player is told, and when. Pure, so the rules about it can be tested.
import { WEEKLY_AFTER } from '../run/weekly';
import { define, HAND_DOES } from '../codex';
import type { CharacterId, MetaState, RunState, Suit } from '../shared/types';

export { WEEKLY_AFTER };
export const weeklyOpen = (meta: MetaState): boolean => meta.runs >= WEEKLY_AFTER || Object.keys(meta.weekly).length > 0;

/** No run has ended yet: show only what can be used. */
export const newcomer = (meta: MetaState): boolean => meta.runs === 0;

/** A meter, rack or door is drawn once it holds something, or once there has been a run to meet it in. */
export const worthShowing = (meta: MetaState, learned: ReadonlySet<string>, id: string, holds: boolean): boolean =>
  holds || !newcomer(meta) || learned.has(id);

/** A marked door has been one step away on this walk: once a first run has been shown the doors, they stay. */
export const doorSighted = (run: Pick<RunState, 'map' | 'visited'>, doors: readonly number[]): boolean =>
  run.visited.some((id) => !!run.map.nodes.find((n) => n.id === id)?.next.some((x) => doors.includes(x)));

/** The things a first run is told once. Each is a Codex entry, and the words are that entry's. */
export type Concept = 'blood' | 'vices' | 'trick' | 'markers' | 'aces' | 'sidegrade' | 'contracts' | 'stake';
const TERM: Record<Concept, string> = {
  blood: 'blood', vices: 'vice', trick: 'trick', markers: 'markers', aces: 'marked-door', sidegrade: 'side-grade',
  contracts: 'contracts', stake: 'stake',
};
export const INTRO = Object.fromEntries(Object.entries(TERM).map(([k, id]) => [k, define(id)])) as Record<Concept, string>;

export type Step = 'move' | 'pick' | 'play' | 'deal' | 'dash';

export interface HintContext {
  character: CharacterId;
  /** Cards held. */
  held: number;
  device: 'touch' | 'pad' | 'keys';
  /** Where a finger drags to move. */
  drag: string;
  /** Names of the controls for whatever is in the player's hands. */
  move: string; prev: string; next: string; toggle: string; best: string; play: string; dash: string;
  /** A mouse has been seen. */
  mouse: boolean;
}

/** One of the first fight's hints, true for the character being played. */
export function stepHint(step: Step, c: HintContext): string {
  const { device } = c;
  const kills = c.character === 'undertaker';
  switch (step) {
    // A hand starts full, so this one says nothing about drawing.
    case 'move':
      return device === 'touch' ? `Time only moves when you do. Drag ${c.drag} to move.` : `Time only moves when you do. Move with ${c.move}.`;
    case 'pick':
      if (c.held === 0) return kills ? 'No cards. Kills draw them; your gun fires by itself.' : 'No cards. Move to draw more.';
      if (device === 'touch') return 'Stand still to think. Tap matching cards, or tap Pick best.';
      if (device === 'pad') return `Stand still to think. Choose with ${c.prev} and ${c.next}, pick with ${c.toggle}, or ${c.best} for the best.`;
      return `Stand still to think. Pick matching cards (1-${c.held}${c.mouse ? ' or click' : ''}), or press ${c.best} for the best.`;
    case 'play':
      if (device === 'touch') return 'Now tap Play to attack the nearest enemy, or drag from Play to aim.';
      if (device === 'pad') return `Now press ${c.play} to throw it. The right stick aims.`;
      return c.mouse ? `Now aim with the mouse and click the table (or press ${c.play}) to throw it.`
        : `Now press ${c.play} to throw the hand at the nearest enemy.`;
    case 'deal':
      return kills ? 'Your deck barely deals. Kills draw your cards.' : 'Moving deals you new cards.';
    case 'dash':
      return device === 'touch' ? 'Surrounded? Dash goes straight through bullets.' : `Surrounded? ${c.dash} dashes straight through bullets.`;
  }
}

/** The two who play by other rules are told theirs when their first fight starts. `price` is what a hit costs now. */
export function characterHint(character: CharacterId, price: number): string | null {
  if (character === 'undertaker') return 'Your deck barely deals. Every kill draws you a card.';
  if (character === 'heiress') return `A hit costs ${price} gold instead of health, while you can pay.`;
  return null;
}

/** What to say when a card is asked for and there is none. */
export function emptyHandText(character: CharacterId, state: 'frozen' | 'empty' | 'other'): string {
  if (state === 'frozen') return 'No cards. The draw is frozen';
  if (state === 'empty') return 'No cards left';
  return character === 'undertaker' ? 'No cards yet. Kills draw them' : 'No cards yet. Move to draw';
}

// ---------- The newcomer's hints: the words. When each is said is in ./hints/rules.ts. ----------
// The player is taken to know Texas Hold'em: no line explains a card, a hand or which beats which.

/** Who is being taught: `veteran` gets the game as it was before the coaching; `off` gets no words at all. */
export type HintMode = 'teach' | 'veteran' | 'off';
/** Finished runs a newcomer is coached for. */
export const TEACH_RUNS = 3;

/**
 * `from` is the number of finished runs when this browser was first taken on as a newcomer, -1 for one that
 * arrived with runs already behind it, null when it has not been looked at yet.
 */
export function hintMode(on: boolean, from: number | null, runs: number): HintMode {
  if (!on) return 'off';
  return from !== null && from >= 0 && runs < from + TEACH_RUNS ? 'teach' : 'veteran';
}

/** The same words for someone being coached: they are already short enough to be read mid-run. */
export const BRIEF = INTRO;

/** One short plain line for `key`, true for the character and whatever is in the player's hands. */
export function lessonText(key: string, c: HintContext): string {
  const touch = c.device === 'touch';
  const pad = c.device === 'pad';
  const tap = touch ? 'Tap' : pad ? 'Pick' : c.mouse ? 'Click' : 'Pick';
  const on = (name: string): string => (pad ? ` with ${name}` : '');
  switch (key) {
    case 'move': return stepHint('move', c);
    case 'pick': return `${tap} the outlined pair${on(c.toggle)}, then Play. 1 to 5 cards, anytime.`;
    case 'pick-high': return `${tap} the outlined card${on(c.toggle)}, then Play. 1 to 5 cards, anytime.`;
    case 'play':
      // The first time a throw is offered is the time to say that the gun needs no help.
      if (touch) return 'Your gun fires itself. Tap Play to attack, or drag from it to aim.';
      if (pad) return `Your gun fires itself. ${c.play} attacks with your cards.`;
      return c.mouse ? 'Your gun fires itself. Click the table to attack with your cards.' : `Your gun fires itself. Press ${c.play} to attack with your cards.`;
    case 'match': return 'Do not wait for a big hand: throw the outlined pair.';
    case 'best':
      return touch ? 'Unsure? Pick best chooses your strongest cards for you.' : `Unsure? ${c.best} picks your strongest cards for you.`;
    case 'discard': return `${tap} cards you can spare, then Discard for new ones.`;
    case 'discard-picked': return 'Discard swaps the picked cards for fresh ones.';
    case 'draw': return 'New cards only arrive while you move. Keep walking.';
    case 'draw-kills': return 'Your cards come from kills. Your gun keeps shooting.';
    case 'dash': return touch ? 'Dash goes straight through enemy shots. Tap it when shots are close.' : `Press ${c.dash} to dash straight through enemy shots.`;
    case 'throw': return 'Too many enemies? Play a hand: cards hit far harder than your gun.';
    // The enemy these three speak of is ringed, so "circled" has something to point at.
    case 'shield': return 'The circled Shill shields its friends. Kill it first.';
    case 'cooler': return 'The circled Cooler stops your draw. Step out of its chill.';
    case 'elite': return 'The circled enemy is an elite: tougher, with a special power.';
    case 'boss': return 'A boss. Watch each attack wind up, then step clear.';
    case 'phase': return 'The boss has new attacks now. Watch for them.';
    case 'phase-heal': return 'The boss changed its attacks. You got some health back.';
    case 'sum': return 'Chips × mult, then the percentage, gives the damage of each hit.';
    case 'foil': return 'A printed band marks a foil: a card with a bonus.';
    case 'who-undertaker': return 'Your deck barely deals. Every kill draws you a card.';
    case 'who-heiress': return 'A hit costs gold instead of health, while you can.';
    case 'hit:chip': return 'Chips hurt if they touch you. Kill some before they surround you.';
    case 'hit:die': return 'A die stops, aims, then charges. Step off its line.';
    case 'hit:croupier': return 'Croupiers throw slow cards. Walk between the cards, not away.';
    case 'hit:cherry': return 'Cherries burst into shots when they die. Kill them from far away.';
    case 'hit:bouncer': return 'Sidestep the charge. A wall will stun the Bouncer.';
    case 'hit:shark': return 'A shark circles, stops, then lunges. Sidestep it.';
    case 'hit:roulette': return 'Walk along inside the gap of the spinning shot.';
    case 'hit:cutpurse': return 'The cutpurse grabs gold. Kill it to win back double.';
    case 'hit:shill': return 'The Shill shoots too. Kill it to drop the shields.';
    case 'hit:collector': return 'A thin line means a fast shot. Step off it.';
    case 'hit:ante': return 'Antes throw rings and split up. Keep your distance.';
    case 'hit:cooler': return 'Stay clear of the Cooler, and shoot it from afar.';
    case 'hit:usher': return 'Time runs in the Usher’s light. Step out before you stop.';
    case 'hit:pitboss': return 'A marked circle means a heavy chip is coming. Step out.';
    case 'hit:boss': return 'Watch the boss wind up, then move into open space.';
    case 'hit:blast': return 'A ring on the floor means a blast. Get out.';
    case 'hit:shot': return 'Red shots hurt. Slip between them, or dash through.';
    // Screens between fights.
    case 'map-elite': return 'The horned skull is an elite: a tougher fight, better prize.';
    case 'map-hurt': return 'Low on health? A candle room lets you heal.';
    case 'shop': return 'Gold is lost when you die, so spend it here.';
    case 'cut': return 'Removing weak cards brings your good hands up sooner.';
    case 'rest': return 'Full health? Improve a card instead: it stays improved.';
    case 'rest-hurt': return 'You get one thing. Healing keeps you alive longer.';
    case 'event': return 'Some choices cost health or gold. Read them first.';
    case 'death': return 'Death starts you over. Markers buy lasting upgrades in the Parlour.';
    default: return '';
  }
}

/** The suits among these cards, each once, in the order the game lists them. */
export const suitsOf = (cards: readonly { suit: Suit }[]): Suit[] => (['S', 'H', 'D', 'C'] as const).filter((s) => cards.some((c) => c.suit === s));

export { HAND_DOES };
