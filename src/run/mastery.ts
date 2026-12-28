// Mastery: each character levels from 1 to 10 on what you do with them. It opens choices, not power.
import type { CharacterId, MetaState, RunState } from '../shared/types';
import { EXTRA_DECKS, SIDEGRADES, type Deck } from './decks';

/** Total XP needed for levels 1 to 10. */
export const LEVEL_XP: readonly number[] = [0, 60, 150, 260, 400, 570, 770, 1000, 1270, 1600];
export const MAX_LEVEL = LEVEL_XP.length;
export const SIDEGRADE_LEVEL = 5;
const DECK_LEVELS = [3, 7];
const MARKERS: Record<number, number> = { 2: 10, 4: 15, 6: 20, 8: 25, 9: 30, 10: 60 };

export const levelFor = (xp: number): number => LEVEL_XP.filter((need) => xp >= need).length;
export const levelOf = (meta: MetaState, id: CharacterId): number => levelFor(meta.mastery[id] ?? 0);

/** Depth, contracts and winning. A run you sat through always pays something, lost or not. */
export function xpFor(run: RunState, won: boolean): number {
  const rooms = (run.act - 1) * run.map.rows + run.visited.length;
  return Math.max(20, rooms * 10 + (run.act - 1) * 50 + (won ? 150 : 0) + run.done.length * 25);
}

export function levelPrize(id: CharacterId, level: number): string {
  if (level === SIDEGRADE_LEVEL) return `Side-grade: ${SIDEGRADES[id].name}`;
  const deck = DECK_LEVELS.indexOf(level);
  if (deck >= 0) return EXTRA_DECKS[id][deck]!.name;
  const markers = `${MARKERS[level]} markers`;
  return level === MAX_LEVEL ? `Mastered, and ${markers}` : markers;
}

/** The mastery level a deck needs, or 0 when it comes from a contract instead. */
export function deckLevel(id: CharacterId, deck: Deck): number {
  return DECK_LEVELS[EXTRA_DECKS[id].indexOf(deck)] ?? 0;
}

export function ownsDeck(meta: MetaState, id: CharacterId, deckId: string): boolean {
  if (deckId === 'standard') return true;
  const deck = EXTRA_DECKS[id].find((x) => x.id === deckId);
  if (!deck) return false;
  const level = deckLevel(id, deck);
  return level ? levelOf(meta, id) >= level : !!meta.unlocked?.includes(`deck:${deck.id}`);
}

export const ownsSidegrade = (meta: MetaState, id: CharacterId): boolean => !!meta.mastery && levelOf(meta, id) >= SIDEGRADE_LEVEL;

export interface MasteryGain {
  character: CharacterId;
  gained: number;
  from: number;
  to: number;
  xp: number;
  prizes: string[];
}

/** Adds a run's XP, paying out each level passed. */
export function addMastery(meta: MetaState, run: RunState, won: boolean): MasteryGain {
  const id = run.character;
  const gained = xpFor(run, won);
  const before = meta.mastery[id] ?? 0;
  const xp = before + gained;
  meta.mastery[id] = xp;
  const from = levelFor(before);
  const to = levelFor(xp);
  const prizes: string[] = [];
  for (let level = from + 1; level <= to; level++) {
    prizes.push(levelPrize(id, level));
    meta.markers += MARKERS[level] ?? 0;
  }
  return { character: id, gained, from, to, xp, prizes };
}
