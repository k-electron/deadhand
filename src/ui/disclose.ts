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
