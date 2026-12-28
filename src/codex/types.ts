import type { MetaState, RunState } from '../shared/types';

/** What a sentence may read: the career, the run if there is one, and what has been met. */
export interface Ctx { meta: MetaState; run: RunState | null; met: ReadonlySet<string> }

export type Text = string | ((c: Ctx) => string);

/** Sections by what a player asks. The order here is the order a book should show them in. */
export const GROUPS = {
  start: 'The basics',
  cards: 'Your cards',
  damage: 'How hard you hit',
  hands: 'Poker hands',
  suits: 'Suits and foils',
  health: 'Health and money',
  vices: 'Vices and upgrades',
  map: 'Rooms and fights',
  enemies: 'Who you fight',
  people: 'Characters and guns',
  between: 'Between runs',
  upstairs: 'Past the last boss',
} as const;
export type Group = keyof typeof GROUPS;

export type Tone = 'chips' | 'mult' | 'blood' | 'gold';

export interface Entry {
  id: string;
  name: string;
  group: Group;
  /** Words that mean this and nothing else, so a description using one unmarked is a mistake. */
  words?: readonly string[];
  /** One plain sentence, at most 90 characters, with at most one mark. */
  short: Text;
  /** Codex only: the exact rule. */
  long?: Text;
  see?: readonly string[];
  /** `start` is readable by anybody; `met` only once it has been on screen. */
  known: 'start' | 'met';
  /** What an unmet entry's blank row says. Without it, an unmet entry is not there at all. */
  shroud?: string;
  /** The blank row waits until this act has been reached. */
  act?: 2 | 3;
  /** One blank row each, rather than one for all that share the same `shroud`. */
  each?: boolean;
  /** The term's own colour. Others take the plain one. */
  tone?: Tone;
}
