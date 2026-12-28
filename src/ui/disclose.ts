// What a player is told, and when. Pure, so the rules about it can be tested.
import { TUNING } from '../sim/config';
import type { CharacterId, MetaState } from '../shared/types';

/** Finished runs before the weekly table opens: a House law means nothing to someone who has not seen the House. */
export const WEEKLY_AFTER = 3;
export const weeklyOpen = (meta: MetaState): boolean => meta.runs >= WEEKLY_AFTER || Object.keys(meta.weekly).length > 0;

/** No run has ended yet: show only what can be used. */
export const newcomer = (meta: MetaState): boolean => meta.runs === 0;

/** A meter, rack or door is drawn once it holds something, or once there has been a run to meet it in. */
export const worthShowing = (meta: MetaState, learned: ReadonlySet<string>, id: string, holds: boolean): boolean =>
  holds || !newcomer(meta) || learned.has(id);

/** The words for each thing, said once, the first time it matters. */
export const INTRO = {
  blood: `Scoring Hearts fill it. At ${TUNING.blood.perHeal} it heals 1 health.`,
  vices: 'A vice is a power you keep. Slots are few, and shops buy them back.',
  trick: 'A hit comes from chips × mult. A Trick raises both for one kind of hand, all run.',
  markers: 'Markers buy lasting perks in the Parlour.',
  aces: 'A marked door (A) is a far harder fight that pays this act’s Ace. Hold all three when the House falls to go upstairs.',
  sidegrade: 'A side-grade is a twist you can switch on for one character.',
  contracts: 'Contracts are standing goals. Meeting one unlocks something.',
  stake: 'Stakes are extra rules for a harder run. You choose one here.',
} as const;
export type Concept = keyof typeof INTRO;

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
      if (device === 'touch') return 'Stand still to think. Tap matching cards, or tap Best.';
      if (device === 'pad') return `Stand still to think. Choose with ${c.prev} and ${c.next}, pick with ${c.toggle}, or ${c.best} for the best.`;
      return `Stand still to think. Pick matching cards (1-${c.held}${c.mouse ? ' or click' : ''}), or press ${c.best} for the best.`;
    case 'play':
      if (device === 'touch') return 'Now tap Play to throw the hand at the nearest enemy.';
      if (device === 'pad') return `Now press ${c.play} to throw it. The right stick aims.`;
      return c.mouse ? `Now aim with the mouse and click the table (or press ${c.play}) to throw it.`
        : `Now press ${c.play} to throw the hand at the nearest enemy.`;
    case 'deal':
      return kills ? 'Your deck barely deals. Kills draw your cards.' : 'Moving deals you new cards.';
    case 'dash':
      return device === 'touch' ? 'Cornered? Dash goes straight through bullets.' : `Cornered? ${c.dash} dashes straight through bullets.`;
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

/** The same things for someone being coached, cut to a length that gets read mid-run. */
export const BRIEF: Record<Concept, string> = {
  blood: `Hearts you score fill the Blood bar. ${TUNING.blood.perHeal} heals 1 health.`,
  vices: 'A vice is a power you keep all run.',
  trick: 'A Trick makes one kind of hand hit harder, all run.',
  markers: 'Markers buy lasting perks in the Parlour.',
  aces: 'A marked door (A) is a harder fight. Win it for an Ace.',
  sidegrade: 'A side-grade is an optional twist for one character.',
  contracts: 'Contracts are standing goals. Meeting one unlocks something.',
  stake: 'Stakes are extra rules for a harder run.',
};

/** One short plain line for `key`, true for the character and whatever is in the player's hands. */
export function lessonText(key: string, c: HintContext): string {
  const touch = c.device === 'touch';
  const pad = c.device === 'pad';
  const tap = touch ? 'Tap' : pad ? 'Pick' : c.mouse ? 'Click' : 'Pick';
  const on = (name: string): string => (pad ? ` with ${name}` : '');
  switch (key) {
    case 'move': return stepHint('move', c);
    case 'pick': return `Matching cards make a pair. ${tap} the outlined two${on(c.toggle)}.`;
    case 'pick-high': return `No pair yet. ${tap} your highest card${on(c.toggle)} to begin.`;
    case 'play':
      // The first time a throw is offered is the time to say that the gun needs no help.
      if (touch) return 'Your gun fires itself. Tap Play to throw your cards.';
      if (pad) return `Your gun fires itself. ${c.play} throws your cards.`;
      return c.mouse ? 'Your gun fires itself. Click the table to throw your cards.' : `Your gun fires itself. Press ${c.play} to throw your cards.`;
    case 'match': return 'The two outlined cards match: together they hit far harder.';
    case 'flush': return 'Five of one suit is a flush: a blast around you.';
    case 'straight': return 'Five in a row is a straight: a beam through everyone.';
    case 'best':
      return touch ? 'Unsure? Best picks your strongest cards for you.' : `Unsure? ${c.best} picks your strongest cards for you.`;
    case 'discard': return `Weak cards? ${tap} the worst ones, then Discard them.`;
    case 'discard-picked': return 'Discard swaps the picked cards for fresh ones.';
    case 'draw': return 'New cards only arrive while you move. Keep walking.';
    case 'draw-kills': return 'Your cards come from kills. Your gun keeps shooting.';
    case 'dash': return touch ? 'Dash slips straight through bullets. Tap it in a pinch.' : `Press ${c.dash} to dash straight through bullets.`;
    case 'throw': return 'Crowded? Play a hand: cards hit far harder than guns.';
    case 'shield': return 'This Shill shields its friends. Take it out first.';
    case 'cooler': return 'The Cooler stops your draw. Step out of its chill.';
    case 'elite': return 'A gold outline means elite: tougher, with a nasty extra.';
    case 'boss': return 'A boss. Watch each attack wind up, then step clear.';
    case 'phase': return 'The boss changed its game. Expect new attacks now.';
    case 'phase-heal': return 'New boss attacks now, and you got some health back.';
    case 'blood': return `Hearts you score fill this. At ${TUNING.blood.perHeal}, you heal 1.`;
    case 'sum': return 'Gold times red, then the share: that is your damage.';
    case 'suits': return 'Spades crit, Hearts heal, Diamonds pay gold, Clubs burn.';
    case 'ladder': return 'Rarer hands hit harder. Pause to see which wins.';
    case 'foil': return 'A printed band marks a foil: a card with a bonus.';
    case 'who-undertaker': return 'Your deck barely deals. Every kill draws you a card.';
    case 'who-heiress': return 'A hit costs gold instead of health, while you can.';
    case 'hit:chip': return 'Chips bite on touch. Thin them before they surround you.';
    case 'hit:die': return 'A die stops, aims, then charges. Step off its line.';
    case 'hit:croupier': return 'Croupiers deal slow cards. Walk between them, not away.';
    case 'hit:cherry': return 'Cherries burst into shot. Kill them at a distance.';
    case 'hit:bouncer': return 'Sidestep the charge. A wall will stun the Bouncer.';
    case 'hit:shark': return 'A shark circles, then lunges. Move when it stops.';
    case 'hit:roulette': return 'Walk along inside the gap of the spinning shot.';
    case 'hit:cutpurse': return 'The cutpurse grabs gold. Kill it to win back double.';
    case 'hit:shill': return 'The Shill shoots too. Kill it to drop the shields.';
    case 'hit:collector': return 'A thin line means a fast shot. Step off it.';
    case 'hit:ante': return 'Antes throw rings and split up. Keep your distance.';
    case 'hit:cooler': return 'Stay clear of the Cooler, and shoot it from afar.';
    case 'hit:boss': return 'Watch the boss wind up, then move into open space.';
    case 'hit:blast': return 'A ring on the floor means a blast. Get out.';
    case 'hit:shot': return 'Red shots hurt. Slip between them, or dash through.';
    // Screens between fights.
    case 'map-elite': return 'The horned skull is an elite: harder, pays a vice.';
    case 'map-hurt': return 'Low on health? A candle room lets you heal.';
    case 'reward': return 'Pick one to keep all run, or skip it freely.';
    case 'shop': return 'Gold is for this run only, so spend it here.';
    case 'cut': return 'Removing weak cards brings your good hands up sooner.';
    case 'rest': return 'Full health? Improve a card instead: it lasts all run.';
    case 'rest-hurt': return 'You get one thing. Healing keeps you alive longer.';
    case 'event': return 'Each choice states its price first. Read, then pick.';
    case 'death': return 'Dying is part of it. Spend markers in the Parlour.';
    default: return '';
  }
}
