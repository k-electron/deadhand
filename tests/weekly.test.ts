import { describe, expect, it } from 'vitest';
import { canGoUpstairs, newRun, settle } from '../src/run/run';
import { loadMeta, loadRun, saveMeta, saveRun, type StorageLike } from '../src/run/save';
import { beats, weekOf, weeklyTable } from '../src/run/weekly';
import type { MetaState, RunState } from '../src/shared/types';

function memory(): StorageLike {
  const data = new Map<string, string>();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
}
const fresh = (): MetaState => loadMeta(memory());
const weekly = (meta: MetaState): RunState => newRun({ character: 'gunslinger', stake: 5, seed: 'ignored', daily: false, week: '2026-W53', meta, sidearm: 'rifle' });

describe('the week', () => {
  it('runs Monday to Sunday and takes its year from the Thursday', () => {
    expect(weekOf(2026, 12, 28)).toBe('2026-W53');
    expect(weekOf(2027, 1, 3)).toBe('2026-W53');
    expect(weekOf(2027, 1, 4)).toBe('2027-W01');
    expect(weekOf(2024, 12, 30)).toBe('2025-W01');
    expect(weekOf(2026, 1, 1)).toBe('2026-W01');
    expect(weekOf(2026, 3, 8)).toBe('2026-W10');
  });

  it('matches the calendar for every day over several years', () => {
    for (let t = Date.UTC(2024, 0, 1); t < Date.UTC(2031, 0, 1); t += 86_400_000) {
      const d = new Date(t);
      const thursday = new Date(t + (3 - ((d.getUTCDay() + 6) % 7)) * 86_400_000);
      const n = Math.floor((thursday.getTime() - Date.UTC(thursday.getUTCFullYear(), 0, 1)) / (7 * 86_400_000)) + 1;
      expect(weekOf(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())).toBe(`${thursday.getUTCFullYear()}-W${String(n).padStart(2, '0')}`);
    }
  });
});

describe('the weekly table', () => {
  it('is the same run for a veteran and a newcomer', () => {
    const veteran = fresh();
    veteran.perks = { purse: 3, vigor: 2 };
    veteran.unlocked = ['sidearm:rifle'];
    veteran.drink = 'rye';
    veteran.rooms = ['bar', 'gunsmith'];
    const [a, b] = [weekly(fresh()), weekly(veteran)];
    expect(a).toEqual(b);
    expect(a).toMatchObject({ weekly: '2026-W53', stake: 0, sidearm: 'peacemaker', seed: 'weekly-2026-W53' });
    expect(a.laws).toEqual([weeklyTable('2026-W53').law.id]);
    expect(a.character).toBe(weeklyTable('2026-W53').character);
  });

  it('changes from week to week', () => {
    const tables = Array.from({ length: 30 }, (_, i) => weeklyTable(`2027-W${String(i + 1).padStart(2, '0')}`));
    expect(new Set(tables.map((t) => t.law.id)).size).toBeGreaterThan(4);
    expect(new Set(tables.map((t) => t.character)).size).toBeGreaterThan(3);
  });

  it('keeps the best showing, and stays in the House', () => {
    const meta = fresh();
    const play = (rooms: number, won: boolean, seconds: number): void => {
      const run = weekly(meta);
      run.visited = [0];
      run.stats.roomsCleared = rooms;
      run.stats.worldTime = seconds;
      settle(run, meta, won);
    };
    play(9, false, 400);
    play(4, false, 100);
    expect(meta.weekly['2026-W53']).toEqual({ won: false, rooms: 9, seconds: 400 });
    play(21, true, 900);
    play(21, true, 950);
    expect(meta.weekly['2026-W53']).toEqual({ won: true, rooms: 21, seconds: 900 });
    expect(meta.history[0]!.weekly).toBe(true);
    const s = memory();
    saveMeta(s, meta);
    expect(loadMeta(s).weekly).toEqual(meta.weekly);

    const run = weekly(meta);
    run.act = 3;
    run.aces = [1, 2, 3];
    expect(canGoUpstairs(run)).toBe(false);
  });

  it('resumes after a reload', () => {
    const run = weekly(fresh());
    const s = memory();
    saveRun(s, run);
    expect(loadRun(s)).toEqual(run);
  });

  it('ranks a win over any loss', () => {
    expect(beats({ won: true, rooms: 1, seconds: 999 }, { won: false, rooms: 20, seconds: 1 })).toBe(true);
  });
});
