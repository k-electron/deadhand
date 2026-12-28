// The weekly table: one seed, one character and one House law for everyone, for a calendar week. No server: the week
// comes from the player's own calendar, and the rest follows from its name.
import { hashSeed, int } from '../shared/rng';
import type { CharacterId } from '../shared/types';
import { CHARACTERS } from './characters';
import { LAWS, type Law } from './laws';

/** Finished runs before the weekly table opens: a House law means nothing to someone who has not seen the House. */
export const WEEKLY_AFTER = 3;

/** Days since 1 January 1970 of a calendar date (month from 1), by arithmetic alone. */
function dayNumber(year: number, month: number, day: number): number {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  return era * 146097 + yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy - 719468;
}

/** The ISO week of a date, as YYYY-Www: weeks start on Monday and belong to the year of their Thursday. */
export function weekOf(year: number, month: number, day: number): string {
  const n = dayNumber(year, month, day);
  const thursday = n - ((((n + 3) % 7) + 7) % 7) + 3;
  let y = year + 1;
  while (dayNumber(y, 1, 1) > thursday) y--;
  return `${y}-W${String(Math.floor((thursday - dayNumber(y, 1, 1)) / 7) + 1).padStart(2, '0')}`;
}

export const WEEK = /^\d{4}-W\d{2}$/;

export function weeklyTable(week: string): { seed: string; character: CharacterId; law: Law } {
  const rng = { rng: hashSeed(`weekly-${week}:table`) };
  return {
    seed: `weekly-${week}`,
    character: CHARACTERS[int(rng, 0, CHARACTERS.length - 1)]!.id,
    law: LAWS[int(rng, 0, LAWS.length - 1)]!,
  };
}

export interface WeekBest { won: boolean; rooms: number; /** Seconds in fights. */ seconds: number }

/** A win beats any loss, then more rooms, then less time. */
export const beats = (a: WeekBest, b: WeekBest | undefined): boolean =>
  !b || (a.won !== b.won ? a.won : a.rooms !== b.rooms ? a.rooms > b.rooms : a.seconds < b.seconds);
