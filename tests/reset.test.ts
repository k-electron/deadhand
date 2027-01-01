// "Reset progress" on one device: every key decided about, everything erased or nothing, whatever cuts it off.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cloudLink, DECIDED, erasedKeys, NOTHING_ERASED, resetBarred, resetProgress } from '../src/run/reset';
import { finishWrites, KEY, loadMeta, loadRun, loadSettings, saveMeta, saveRun } from '../src/run/save';
import { canUndo } from '../src/run/transfer';
import { copyKey } from '../src/run/upgrade';
import { newRun } from '../src/run/run';
import { memory } from './cloud-kit';

const src = join(__dirname, '..', 'src');
const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((f) =>
  (f.isDirectory() ? sources(join(dir, f.name)) : /\.tsx?$/.test(f.name) ? [join(dir, f.name)] : []));

/** A word that marks what was progress, so that none of it can be overlooked. */
const OLD = 'OLDPROGRESS';

/** A device with something under every key there is. */
function full(sync: Record<string, unknown> | null = null): ReturnType<typeof memory> {
  const storage = memory();
  const meta = loadMeta(storage);
  Object.assign(meta, { runs: 57, wins: 9, markers: 4321, seenVices: [OLD], tutorialDone: true, codex: { met: [OLD], read: [] } });
  meta.ended = [{ id: OLD, n: 1, character: 'gunslinger', paid: { markers: 3, runs: 1 } }];
  saveMeta(storage, meta);
  const run = newRun({ character: 'gunslinger', stake: 0, seed: OLD, daily: false, meta, id: OLD });
  saveRun(storage, run);
  storage.setItem(KEY.screen, JSON.stringify({ at: OLD }));
  storage.setItem(KEY.learned, JSON.stringify([OLD]));
  storage.setItem(KEY.notes, JSON.stringify([{ id: 'n', text: OLD }]));
  for (const k of [KEY.backup, KEY.backup2, 'deadhand.before-move', copyKey(2), copyKey(3), 'deadhand.something-new']) storage.setItem(k, `{"a":"${OLD}"}`);
  storage.setItem('deadhand.settings', JSON.stringify({ master: 0.25, reducedMotion: true }));
  storage.setItem('deadhand.controls', '{"mine":1}');
  storage.setItem('deadhand.access', '{"text":2}');
  storage.setItem('deadhand.hints', JSON.stringify({ on: false, round: 3, from: -1 }));
  storage.setItem('deadhand.cloud', 'off');
  storage.setItem('deadhand.moved', '2');
  storage.setItem('deadhand.tab', '"a-tab"');
  storage.setItem('puter.deadhand.token', 'token');
  storage.setItem('puter.deadhand.choice', 'device');
  if (sync) storage.setItem('deadhand.sync', JSON.stringify(sync));
  return storage;
}
const SYNC = {
  v: 1, on: true, device: 'd', account: 'ann', name: 'Ann', career: 'c1', epoch: 2, seen: { d: 1 }, ids: { d: 'x' }, n: 1, mine: ['x'],
  bases: [{ seen: {}, ids: {}, bundle: { [KEY.meta]: OLD } }], sent: { by: 'd', id: 'y', n: 2, seen: {}, ids: {}, bundle: { [KEY.meta]: OLD } },
  moved: 'm', synced: 's', changed: { mark: 'k', at: 1 }, at: 1, wrote: 1, fails: 0, retry: 0, pending: '', halt: '', empty: 0, wiped: false, cut: 4,
};
const everything = (s: Storage): string => Array.from({ length: s.length }, (_, i) => `${s.key(i)}=${s.getItem(s.key(i)!)}`).join('\n');

describe('every key the game stores', () => {
  it('has been decided about: add a new one to DECIDED (a profile\'s own) or SHARED in src/run/reset.ts', () => {
    const found = new Set<string>(Object.values(KEY));
    for (const file of sources(src)) {
      for (const [, name] of readFileSync(file, 'utf8').matchAll(/['"`]((?:puter\.)?deadhand\.[\w.-]*)/g)) found.add(name!);
    }
    // The bare prefix is not a key.
    found.delete('deadhand.');
    found.delete('puter.deadhand.');
    expect(found.size).toBeGreaterThan(25);
    expect([...found].filter((name) => !(name in DECIDED)).sort()).toEqual([]);
  });

  it('erases an unknown one, which is the safe way to be wrong', () => {
    expect(erasedKeys(full())).toContain('deadhand.something-new');
    expect(erasedKeys(full())).toContain(copyKey(3));
    expect(erasedKeys(full())).not.toContain('deadhand.settings');
  });
});

describe('reset on this device', () => {
  for (const [name, sync] of [['with no account', null], ['linked to an account', SYNC]] as const) {
    it(`leaves no copy of the progress, ${name}`, () => {
      const storage = full(sync);
      const stay = ['deadhand.settings', 'deadhand.controls', 'deadhand.access', 'deadhand.moved', 'puter.deadhand.token'];
      const kept = stay.map((k) => storage.getItem(k));
      resetProgress(storage, 'new-id', true);
      expect(everything(storage)).not.toContain(OLD);
      expect(stay.map((k) => storage.getItem(k))).toEqual(kept);
      // Signed in, turning cloud save off stays turned off.
      expect(storage.getItem('deadhand.cloud')).toBe('off');
      const meta = loadMeta(storage);
      expect([meta.runs, meta.wins, meta.markers, meta.perks, meta.rooms, meta.history, meta.ended, meta.codex, meta.characters])
        .toEqual([0, 0, 0, {}, [], [], undefined, undefined, ['gunslinger']]);
      expect(meta.tutorialDone).toBe(false);
      expect(loadRun(storage)).toBeNull();
      expect(canUndo(storage)).toBe(false);
      expect(loadSettings(storage).master).toBe(0.25);
      expect(JSON.parse(storage.getItem('deadhand.hints')!)).toEqual({ on: false, round: 0, from: null });
      expect(storage.getItem('deadhand.tab')).toBe('"reset"');
      expect(storage.getItem('puter.deadhand.choice')).toBeNull();
      expect(storage.getItem(KEY.upgrading)).toBeNull();
    });
  }

  it('notes for the cloud what it has yet to get, and only when an account is linked', () => {
    const storage = full(SYNC);
    resetProgress(storage, 'new-id', true);
    const st = JSON.parse(storage.getItem('deadhand.sync')!);
    expect(st).toMatchObject({ on: true, account: 'ann', career: 'c1', wiped: true, pending: 'do', epoch: 1002, bases: [], sent: null, cut: 5 });
    expect(st.owed).toEqual([{ account: 'ann', id: 'new-id' }]);
    expect(JSON.parse(storage.getItem(KEY.learned)!)).toEqual(['reset:c1:new-id']);
    expect(cloudLink(storage)).toEqual({ on: true, name: 'Ann', signedOut: false, owed: true });
    // A second reset keeps the first one's mark, for a device that missed both.
    resetProgress(storage, 'second', true);
    expect(JSON.parse(storage.getItem(KEY.learned)!)).toEqual(['reset:c1:new-id', 'reset:c1:second']);
    expect(JSON.parse(storage.getItem('deadhand.sync')!).owed).toEqual([{ account: 'ann', id: 'second' }]);

    const alone = full();
    resetProgress(alone, 'id');
    expect(alone.getItem('deadhand.sync')).toBeNull();
    expect(alone.getItem(KEY.learned)).toBeNull();
    expect(cloudLink(alone)).toBeNull();
  });

  it('leaves someone not signed in as someone new is, to be asked again, and still owing the account', () => {
    for (const sync of [null, SYNC, { ...SYNC, halt: 'signed-out' }, { ...SYNC, on: false }]) {
      const storage = full(sync);
      resetProgress(storage, 'id');
      expect(storage.getItem('deadhand.cloud')).toBeNull();
      expect(storage.getItem('puter.deadhand.choice')).toBeNull();
      if (!sync) continue;
      expect(JSON.parse(storage.getItem('deadhand.sync')!)).toMatchObject({ on: false, wiped: true, owed: [{ account: 'ann', id: 'id' }] });
      expect(cloudLink(storage)!.signedOut).toBe(sync.on || sync.halt === 'signed-out');
    }
    const signedIn = full(SYNC);
    resetProgress(signedIn, 'id', true);
    expect(JSON.parse(signedIn.getItem('deadhand.sync')!)).toMatchObject({ on: true, halt: '' });
  });

  it('drops a sync state that cannot be read, since it may hold progress', () => {
    const storage = full();
    storage.setItem('deadhand.sync', `{"${OLD}`);
    resetProgress(storage, 'id');
    expect(storage.getItem('deadhand.sync')).toBeNull();
  });

  it('is not offered over anything from a newer version, and changes nothing', () => {
    for (const make of [
      () => { const s = full(); s.setItem(KEY.meta, '{"version":99}'); return s; },
      () => full({ ...SYNC, v: 2 }),
      () => full({ ...SYNC, halt: 'newer' }),
    ]) {
      const storage = make();
      const was = storage.all();
      expect(resetBarred(storage)).toBe(true);
      expect(() => resetProgress(storage, 'id')).toThrow(/newer/);
      expect(storage.all()).toEqual(was);
    }
  });

  it('says so and changes nothing when the browser will not write', () => {
    const storage = full(SYNC);
    const was = storage.all();
    storage.full = true;
    expect(() => resetProgress(storage, 'id')).toThrow(NOTHING_ERASED);
    expect(storage.all()).toEqual(was);
  });

  for (const how of ['closed', 'full', 'stuck'] as const) {
    it(`is whole or not at all when the page is ${how} at any change`, () => {
      const whole = full(SYNC);
      let changes = 0;
      whole.trip = () => { changes++; };
      resetProgress(whole, 'id');
      const was = { ...full(SYNC).all(), 'puter.deadhand.choice': undefined };
      const made = { ...whole.all(), 'puter.deadhand.choice': undefined };
      expect(changes).toBeGreaterThan(10);
      const seen = new Set<string>();
      for (let at = 0; at < changes; at++) {
        const storage = full(SYNC);
        let n = 0;
        storage.trip = (op) => {
          const i = n++;
          if (how === 'closed' ? i >= at : op === 'set' && (how === 'full' ? i === at : i >= at)) throw new Error('QuotaExceededError');
        };
        try { resetProgress(storage, 'id'); } catch { /* a closed page says nothing */ }
        storage.trip = null;
        finishWrites(storage);
        const now = { ...storage.all(), 'puter.deadhand.choice': undefined };
        const which = JSON.stringify(now) === JSON.stringify(made) ? 'made' : 'was';
        seen.add(which);
        expect(now, `${how} at change ${at}`).toEqual(which === 'made' ? made : was);
      }
      expect(seen.size).toBeGreaterThan(how === 'closed' ? 1 : 0);
    });
  }
});
