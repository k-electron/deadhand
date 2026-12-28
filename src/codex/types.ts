import type { MetaState, RunState } from '../shared/types';

/** What a sentence may read: the career, the run if there is one, and what has been met. */
export interface Ctx { meta: MetaState; run: RunState | null; met: ReadonlySet<string> }

export type Text = string | ((c: Ctx) => string);

/** Sections by what a player asks. The order here is the order a book should show them in. */
export const GROUPS = {
  start: 'How do I play?',
  cards: 'How do my cards work?',
  damage: 'How hard do I hit?',
  hands: 'What does each poker hand do?',
  suits: 'What do suits and card bands do?',
  health: 'Health and money',
  vices: 'What can I win or buy?',
  map: 'What are the rooms on the map?',
  floor: 'What is that in the fight?',
  enemies: 'Who is attacking me?',
  people: 'Who can I play, with which gun?',
  between: 'What stays after a run?',
  upstairs: 'What is past the last boss?',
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
  /** The term's own colour. Others take the plain one. */
  tone?: Tone;
}
