import { describe, expect, it } from 'vitest';
import { loadMeta, loadRun, loadSession, loadSettings, needsUpgrade, saveMeta, saveRun, type StorageLike } from '../src/run/save';
import { markedDoors } from '../src/run/run';
// Written by the version 2 build itself (twelve runs, one won, and a run mid-act on its reward screen).
import v2 from './fixtures/v2-save.json';

function memory(data: Record<string, string>): StorageLike & { data: Map<string, string> } {
  const map = new Map(Object.entries(data));
  return { data: map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
}
const stored = () => memory(v2 as Record<string, string>);
const old = (key: keyof typeof v2) => JSON.parse(v2[key]) as Record<string, unknown>;

describe('upgrading a version 2 save', () => {
  it('keeps every field of the career', () => {
    const s = stored();
    expect(needsUpgrade(s)).toBe(false);
    const meta = loadMeta(s);
    for (const [key, value] of Object.entries(old('deadhand.meta'))) {
      if (key !== 'version') expect(meta[key as keyof typeof meta], key).toEqual(value);
    }
    expect(meta.version).toBe(3);
  });

  it('resumes the run where it was, with no door open and no aces', () => {
    const s = stored();
    const run = loadRun(s)!;
    for (const [key, value] of Object.entries(old('deadhand.run'))) {
      if (key !== 'version') expect(run[key as keyof typeof run], key).toEqual(value);
    }
    expect(run).toMatchObject({ version: 3, door: null, aces: [] });
    // The doors are read off the map it already had.
    expect(markedDoors(run).length).toBe(2);
    const session = loadSession(s, run)!;
    expect(session.screen).toEqual(JSON.parse(v2['deadhand.screen']).screen);
    expect(loadSettings(s)).toMatchObject({ shake: 0.25, bigSuits: true });
  });

  it('keeps a copy of the version 2 career and is stable once written', () => {
    const s = stored();
    const meta = loadMeta(s);
    saveMeta(s, meta);
    expect(JSON.parse(s.data.get('deadhand.meta.v2')!)).toEqual(old('deadhand.meta'));
    expect(loadMeta(s)).toEqual(meta);
    const run = loadRun(s)!;
    saveRun(s, run);
    expect(loadRun(s)).toEqual(run);
    // A second save must not replace the copy with the new shape.
    saveMeta(s, { ...meta, markers: meta.markers + 1 });
    expect(JSON.parse(s.data.get('deadhand.meta.v2')!)).toEqual(old('deadhand.meta'));
  });
});
