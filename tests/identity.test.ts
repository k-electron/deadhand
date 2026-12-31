// Every run has an id of its own, a finished one is paid once, and a set of stored strings can be judged as a whole.
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { GameAudio, GameRenderer } from '../src/game/contracts';
import { createController } from '../src/game/controller';
import { readBundle, shelf, type Bundle } from '../src/run/bundle';
import { climb, DAYS_KEPT, enterNode, newRun, openStairs, reachable, settle } from '../src/run/run';
import { loadMeta, loadRun, loadSession, saveMeta, saveRun, saveSession } from '../src/run/save';
import { exportCode, readCode } from '../src/run/transfer';

vi.stubGlobal('window', { matchMedia: () => ({ matches: false }), addEventListener: () => {} });

const nothing = (): void => {};
const renderer: GameRenderer = {
  setWorld: nothing, frame: nothing, applySettings: nothing, resize: nothing,
  screenToWorld: (x, y) => ({ x, y }), worldToScreen: (x, y) => ({ x, y }),
};
const audio: GameAudio = { unlock: nothing, frame: nothing, ui: nothing, setScene: nothing, applySettings: nothing };
function memory(): Storage {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, v),
  };
}
const open = (storage: Storage) => createController({
  stage: { addEventListener: nothing } as unknown as HTMLElement,
  renderer, audio, storage, randomSeed: () => 'SAME', today: () => '2030-01-02',
});

const career = () => loadMeta(shelf({}));
const attempt = (id?: string) => {
  const run = newRun({ character: 'gunslinger', stake: 0, seed: 'twice', daily: false, meta: career(), id });
  enterNode(run, reachable(run)[0]!);
  enterNode(run, reachable(run)[0]!);
  run.stats.roomsCleared = 1;
  return run;
};

describe('a run\'s id', () => {
  it('is given at the start, differs between attempts at one seed, and changes nothing in play', () => {
    const storage = memory();
    const g = open(storage);
    g.startRun({ character: 'gunslinger', stake: 0, seed: 'twice' });
    const first = g.run.value!;
    g.startRun({ character: 'gunslinger', stake: 0, seed: 'twice' });
    const second = g.run.value!;
    expect(first.id).toBeTruthy();
    expect(second.id).not.toBe(first.id);
    expect(loadRun(storage)!.id).toBe(second.id);
    const { id: _a, ...a } = first;
    const { id: _b, ...b } = second;
    expect(a).toEqual(b);
    expect(a).toEqual(newRun({ character: 'gunslinger', stake: 0, seed: 'twice', daily: false, meta: career() }));
  });

  it('is given to a run saved without one, and its saved screen stays with it', () => {
    const storage = memory();
    const run = attempt();
    saveMeta(storage, career());
    saveRun(storage, run);
    saveSession(storage, run, { id: 'combat' }, null);
    const g = open(storage);
    g.continueRun();
    expect(g.screen.value.id).toBe('combat');
    const id = loadRun(storage)!.id;
    expect(id).toBeTruthy();
    expect(JSON.parse(storage.getItem('deadhand.screen')!).id).toBe(id);
    const again = open(storage);
    again.continueRun();
    expect(again.screen.value.id).toBe('combat');
    expect(again.run.value!.id).toBe(id);
  });

  it('keeps one attempt\'s screen from another at the same seed', () => {
    const s = shelf({});
    const [mine, theirs] = [attempt('mine'), attempt('theirs')];
    saveSession(s, theirs, { id: 'rest' }, null);
    expect(loadSession(s, mine)).toBeNull();
    expect(loadSession(s, theirs)).not.toBeNull();
    // Either without one, as before.
    expect(loadSession(s, attempt())).not.toBeNull();
  });
});

describe('booking a run', () => {
  it('records its id and when, and pays it once', () => {
    const meta = career();
    const run = attempt('once');
    expect(settle(run, meta, false, { at: 1_800_000_000_000 }).markers).toBeGreaterThan(0);
    const s = shelf({});
    saveMeta(s, meta);
    const stored = loadMeta(s);
    expect(stored.history[0]).toMatchObject({ id: 'once', at: 1_800_000_000_000 });
    const paid = structuredClone(stored);
    expect(settle(run, stored, false, { at: 2 })).toEqual({ markers: 0, unlocked: [], done: [], mastery: null });
    expect(stored).toEqual(paid);
  });

  it('pays once for a run brought back after it ended', () => {
    const storage = memory();
    const g = open(storage);
    g.startRun({ character: 'gunslinger', stake: 0, seed: 'back' });
    const run = g.run.value!;
    enterNode(run, reachable(run)[0]!);
    enterNode(run, reachable(run)[0]!);
    saveRun(storage, run);
    const copy = storage.getItem('deadhand.run')!;
    g.abandonRun();
    const after = storage.getItem('deadhand.meta')!;
    expect(JSON.parse(after).history[0]).toMatchObject({ id: run.id, at: expect.any(Number) });
    storage.setItem('deadhand.run', copy);
    const again = open(storage);
    again.continueRun();
    again.abandonRun();
    expect(JSON.parse(storage.getItem('deadhand.meta')!)).toEqual(JSON.parse(after));
  });

  it('adds the climb past the House to the same record, once', () => {
    const meta = career();
    const run = attempt('climber');
    run.act = 3;
    settle(run, meta, true, { at: 5 });
    openStairs(run);
    climb(run, 'endless');
    enterNode(run, reachable(run)[0]!);
    const stale = structuredClone(run);
    // Lost in the first room up there: no floor, no room, and still booked.
    settle(run, meta, false);
    expect(meta.history).toHaveLength(1);
    expect(meta.history[0]).toMatchObject({ id: 'climber', at: 5, won: true, beyond: 0 });
    const s = shelf({});
    saveMeta(s, meta);
    const stored = loadMeta(s);
    expect(stored.history[0]!.beyond).toBe(0);
    stale.stats.roomsCleared += 3;
    expect(settle(stale, stored, false).markers).toBe(0);
    expect(stored).toEqual(loadMeta(s));
  });

  it('keeps the newest 400 days of the daily board', () => {
    const meta = career();
    for (let i = 0; i < DAYS_KEPT; i++) meta.daily[new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10)] = 3;
    const run = newRun({ character: 'gunslinger', stake: 0, seed: 'daily-2030-01-02', daily: true, meta, id: 'd' });
    enterNode(run, reachable(run)[0]!);
    enterNode(run, reachable(run)[0]!);
    settle(run, meta, false);
    expect(Object.keys(meta.daily)).toHaveLength(DAYS_KEPT);
    expect(meta.daily['2030-01-02']).toBe(1);
    expect(meta.daily['2027-01-01']).toBeUndefined();
    expect(meta.daily['2027-01-02']).toBe(3);
  });
});

describe('reading a whole bundle', () => {
  const sound = (): Bundle => {
    const s = shelf({});
    const meta = career();
    meta.markers = 300;
    saveMeta(s, meta);
    saveRun(s, attempt('r'));
    return s.all();
  };
  const without = (b: Bundle, ...keys: string[]): Bundle => Object.fromEntries(Object.entries(b).filter(([k]) => !keys.includes(k)));

  it('tells empty, sound, newer and damaged apart', () => {
    expect(readBundle({})).toEqual({ state: 'empty' });
    expect(readBundle({ 'deadhand.settings': '{}' })).toEqual({ state: 'empty' });
    expect(readBundle(sound())).toMatchObject({ state: 'ok', meta: { markers: 300 }, run: { id: 'r' } });
    for (const [key, value] of [['deadhand.meta', '{"version":99}'], ['deadhand.meta', '{"version":"99"}'], ['deadhand.run', '{"version":4,"new":1}']] as const) {
      expect(readBundle({ ...sound(), [key]: value }), value).toEqual({ state: 'newer' });
    }
    for (const junk of [null, 7, 'x', [], { 'deadhand.meta': 5 }, { 'deadhand.meta': '' }, { 'deadhand.meta': 'null' }, { 'deadhand.meta': '{}' }]) {
      expect(readBundle(junk), JSON.stringify(junk)).toEqual({ state: 'damaged', part: 'career' });
    }
    // Parts of a career without the career itself are not a blank one.
    expect(readBundle(without(sound(), 'deadhand.meta', 'deadhand.meta.bak'))).toEqual({ state: 'damaged', part: 'career' });
  });

  it('never calls a career cut short anywhere empty or sound', () => {
    const full = without(sound(), 'deadhand.meta.bak', 'deadhand.run.bak');
    for (const key of ['deadhand.meta', 'deadhand.career', 'deadhand.run'] as const) {
      for (let n = 0; n < full[key]!.length; n += 7) {
        const reading = readBundle({ ...full, [key]: full[key]!.slice(0, n) });
        expect(reading, `${key} cut at ${n}`).toEqual({ state: 'damaged', part: key === 'deadhand.run' ? 'run' : 'career' });
      }
    }
  });

  it('takes the spare where this device would', () => {
    const b = sound();
    expect(readBundle({ ...b, 'deadhand.meta': '{"ver' })).toMatchObject({ state: 'ok', meta: { markers: 300 } });
    expect(readBundle({ ...b, 'deadhand.run': '{"ver' })).toMatchObject({ state: 'ok', run: { id: 'r' } });
  });

  it('reads every old save as sound', () => {
    for (const name of ['v1-save.json', 'v2-save.json']) {
      const raw = JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')) as Record<string, unknown>;
      const b = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k.startsWith('deadhand.') ? k : `deadhand.${k}`, typeof v === 'string' ? v : JSON.stringify(v)]));
      expect(readBundle(b).state, name).toBe('ok');
    }
  });

  it('refuses a code whose career was cut short', async () => {
    const code = await exportCode(shelf({ ...sound(), 'deadhand.meta': '{"version":3,"markers":300,"ru' }));
    await expect(readCode(code)).rejects.toThrow(/damaged/);
  });
});
