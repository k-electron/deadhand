import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ownsRun, type StorageLike } from '../src/run/save';
import { applyBundle, canUndo, exportCode, progressBefore, progressIn, readCode, undoMove } from '../src/run/transfer';

const shelf = (init: Record<string, string> = {}, room = Infinity): StorageLike & { all(): Record<string, string> } => {
  const m = new Map(Object.entries(init));
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => {
      let used = v.length;
      for (const [key, x] of m) if (key !== k) used += x.length;
      if (used > room) throw new Error('full');
      m.set(k, v);
    },
    removeItem: (k) => void m.delete(k),
    all: () => Object.fromEntries(m),
  };
};
const v2 = (): Record<string, string> => {
  const raw = JSON.parse(readFileSync(new URL('./fixtures/v2-save.json', import.meta.url), 'utf8')) as Record<string, unknown>;
  return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]));
};

describe('moving progress', () => {
  it('carries progress and the run to an empty device, and leaves the tab claim behind', async () => {
    const from = shelf({ ...v2(), 'deadhand.tab': '"x"' });
    const { bundle, progress } = await readCode(await exportCode(from));
    expect(progress).toEqual(progressIn(from));
    expect(progress.runs).toBeGreaterThan(0);
    const to = shelf({ 'deadhand.tab': '"y"' });
    applyBundle(to, bundle);
    expect(progressIn(to)).toEqual(progress);
    // Not the old tab's any more, and not free for it to take back.
    expect(ownsRun(to, 'y')).toBe(false);
  });

  it('survives being broken over lines, but not a lost or changed character', async () => {
    const code = await exportCode(shelf(v2()));
    await expect(readCode(` ${code.replace(/(.{60})/g, '$1\n')} `)).resolves.toBeTruthy();
    await expect(readCode(code.slice(0, -12))).rejects.toThrow(/damaged/);
    const at = Math.floor(code.length / 2);
    await expect(readCode(code.slice(0, at) + (code[at] === 'A' ? 'B' : 'A') + code.slice(at + 1))).rejects.toThrow(/damaged/);
    await expect(readCode('hello')).rejects.toThrow(/not a Deadhand code/);
  });

  it('refuses a newer version and a code with nothing in it', async () => {
    await expect(readCode(await exportCode(shelf({ 'deadhand.meta': '{"version":99}' })))).rejects.toThrow(/newer version/);
    await expect(readCode(await exportCode(shelf()))).rejects.toThrow(/no progress/);
  });

  it('can be undone', async () => {
    const here = shelf({ 'deadhand.meta': JSON.stringify({ version: 3, runs: 4, markers: 7 }) });
    const before = progressIn(here);
    applyBundle(here, (await readCode(await exportCode(shelf(v2())))).bundle);
    const moved = progressIn(here);
    expect(moved).not.toEqual(before);
    expect(canUndo(here)).toBe(true);
    expect(progressBefore(here)).toEqual(before);
    undoMove(here);
    expect(progressIn(here)).toEqual(before);
    // Undoing by mistake loses nothing either.
    undoMove(here);
    expect(progressIn(here)).toEqual(moved);
  });

  it('changes nothing when storage is full', async () => {
    const { bundle } = await readCode(await exportCode(shelf(v2())));
    const start = { 'deadhand.meta': JSON.stringify({ version: 3, runs: 4 }), 'deadhand.settings': '{"music":0.5}' };
    const here = shelf(start, 400);
    expect(() => applyBundle(here, bundle)).toThrow(/nothing was changed/);
    expect(here.all()).toEqual(start);
  });
});
