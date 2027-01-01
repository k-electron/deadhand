// Two profiles on one device: Profile 1 is the save exactly as it was, and nothing of one reaches the other.
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { GameAudio, GameRenderer } from '../src/game/contracts';
import { createController } from '../src/game/controller';
import { shelf, type Bundle } from '../src/run/bundle';
import {
  baseOf, inUse, keepProfile, nameFor, openProfiles, profileOf, profileView, readProfile, resetProfile, seenAs, summarise,
  switchProfile, writeBoth, type ProfileId,
} from '../src/run/profiles';
import { cloudLink, cloudOn, resetProgress, SHARED } from '../src/run/reset';
import { newRun, reachable, enterNode } from '../src/run/run';
import { finishWrites, KEY, loadMeta, loadRun, saveMeta, saveRun, saveSession, writeTogether } from '../src/run/save';
import { upgradeStored } from '../src/run/upgrade';
import { memory } from './cloud-kit';

vi.stubGlobal('window', { matchMedia: () => ({ matches: false }), addEventListener: () => {} });
const locks: string[] = [];
vi.stubGlobal('navigator', {
  locks: {
    request: (name: string, hold: () => Promise<void>) => { locks.push(name); return hold().then(() => void locks.splice(locks.indexOf(name), 1)); },
    query: async () => ({ held: locks.map((name) => ({ name })), pending: [] }),
  },
});

const nothing = (): void => {};
const renderer: GameRenderer = {
  setWorld: nothing, frame: nothing, applySettings: nothing, resize: nothing,
  screenToWorld: (x, y) => ({ x, y }), worldToScreen: (x, y) => ({ x, y }),
};
const audio: GameAudio = { unlock: nothing, frame: nothing, ui: nothing, setScene: nothing, applySettings: nothing };
let tabs = 0;
const game = (storage: Storage) => createController({
  stage: { addEventListener: nothing } as unknown as HTMLElement, renderer, audio, storage,
  randomSeed: () => `TAB${++tabs}`, today: () => '2030-01-02',
});

const device = (base: Storage, tab: Storage | null = memory(), lasts = true) => ({ base, tab, lasts, loadable: () => true, reload: vi.fn() });

// ---------- Saves of every kind ----------

const fixture = (name: string): Bundle => {
  const raw = JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')) as Record<string, unknown>;
  return Object.fromEntries(Object.entries(raw).map(([k, v]) => {
    const key = k.startsWith('deadhand.') ? k : `deadhand.${k}`;
    return [key, typeof v === 'string' ? v : JSON.stringify(v)];
  }));
};

/** A career of today with a run one room in, and how the device is set up. */
function current(runs = 5): Bundle {
  const s = shelf({});
  const meta = loadMeta(s);
  Object.assign(meta, { markers: 40, runs, wins: 1, characters: ['gunslinger', 'counter'], codex: { met: [], read: [] } });
  meta.history = [{ character: 'counter', sidearm: 'peacemaker', stake: 0, won: true, daily: false, act: 3, rooms: 21, bestHit: 9, seed: 's', killer: null, at: 1000 }];
  saveMeta(s, meta);
  const run = newRun({ character: 'gunslinger', stake: 0, seed: 'p', daily: false, meta, id: 'the-run' });
  enterNode(run, reachable(run)[0]!);
  run.stats.roomsCleared = 1;
  saveRun(s, run);
  saveSession(s, run, { id: 'combat' }, null);
  s.setItem('deadhand.learned', '["x"]');
  s.setItem('deadhand.settings', '{"master":0.25}');
  s.setItem('deadhand.controls', '{}');
  s.setItem('deadhand.access', '{"text":2}');
  s.setItem('deadhand.hints', '{"on":false,"round":2,"from":-1}');
  return s.all();
}

const LINK = {
  v: 1, on: true, device: 'd', account: 'ann', name: 'Ann', career: 'c1', epoch: 2, seen: { d: 1 }, ids: { d: 'x' }, n: 1, mine: ['x'],
  bases: [], sent: null, moved: 'm', synced: 's', changed: { mark: 'k', at: 1 }, at: 1, wrote: 1, fails: 0, retry: 0, pending: '', halt: '', empty: 0, wiped: false, cut: 4,
};

const KINDS: Record<string, () => Bundle> = {
  'nothing at all': () => ({}),
  'version 1': () => fixture('v1-save.json'),
  'version 2': () => fixture('v2-save.json'),
  'a run in progress': () => current(),
  'cloud linked': () => ({ ...current(), 'deadhand.sync': JSON.stringify(LINK), 'deadhand.cloud': 'off' }),
  'a reset owed': () => {
    const s = memory(current());
    s.setItem('deadhand.sync', JSON.stringify(LINK));
    resetProgress(s, '1.a', true);
    return s.all();
  },
  'a career cut short': () => ({ ...current(), 'deadhand.meta': '{"version":3,"mar', 'deadhand.meta.bak': '{"ver' }),
  'a run cut short': () => ({ ...current(), 'deadhand.run': '{"version":3,', 'deadhand.run.bak': 'x' }),
  'from a newer version': () => ({ ...current(), 'deadhand.meta': '{"version":99,"later":1}' }),
  'a nonsense sync state and codex': () => ({ ...current(), 'deadhand.sync': '{{', 'deadhand.codex': '[1', 'deadhand.upgrading': 'junk' }),
};

describe('the first load', () => {
  for (const [name, make] of Object.entries(KINDS)) {
    it(`leaves storage byte for byte, ${name}`, () => {
      const before: Bundle = { ...make(), 'puter.deadhand.token': 't' };
      // A change cut off is finished by any build, so it is the one thing that goes.
      const expected = { ...before };
      delete expected['deadhand.upgrading'];
      const storage = memory(before);
      const tab = memory();
      const view = openProfiles(device(storage, tab));
      summarise(storage, 1);
      summarise(storage, 2);
      expect([view.profile, storage.all()]).toEqual([1, memory(expected).all()]);
      expect(tab.all()).toEqual({ 'deadhand2.active': '1' });
    });

    it(`starts the game on it as before profiles, ${name}`, () => {
      const plain = memory(make());
      const viewed = memory(make());
      const was = game(plain);
      const now = game(openProfiles(device(viewed)));
      expect(viewed.all()).toEqual(plain.all());
      expect(now.meta.value).toEqual(was.meta.value);
      expect([now.hasSavedRun.value, now.outdated.value, now.notice.value]).toEqual([was.hasSavedRun.value, was.outdated.value, was.notice.value]);
      // Nothing of the other profile is made by starting the first.
      expect(Object.keys(viewed.all()).filter((k) => k.startsWith('deadhand2.'))).toEqual([]);
    });
  }
});

describe('a profile’s view of storage', () => {
  const both = () => memory({
    'deadhand.meta': 'one', 'deadhand.settings': 'shared', 'deadhand2.meta': 'two', 'deadhand2.active': '2', 'deadhand2.both': '{}', 'puter.deadhand.token': 't',
  });
  const listed = (s: Storage) => Array.from({ length: s.length }, (_, i) => s.key(i)).sort();

  it('names what is shared alike from both, and the rest apart', () => {
    expect(Object.keys(SHARED).filter((k) => k.startsWith('deadhand.')).sort())
      .toEqual(['deadhand.access', 'deadhand.cloud', 'deadhand.controls', 'deadhand.probe', 'deadhand.settings']);
    for (const name of Object.values(KEY).filter((k) => k !== 'deadhand.settings')) expect([nameFor(1, name), nameFor(2, name)]).toEqual([name, name.replace('deadhand.', 'deadhand2.')]);
    for (const name of ['deadhand.hints', 'deadhand.sync', 'deadhand.sync.lease', 'deadhand.tab', 'deadhand.upgrading', 'deadhand.before-move', 'deadhand.before.v3', 'deadhand.moved', 'deadhand.unheard-of']) {
      expect(nameFor(2, name)).toBe(name.replace('deadhand.', 'deadhand2.'));
    }
    for (const name of Object.keys(SHARED)) expect(nameFor(2, name)).toBe(name);
  });

  it('lists, reads and clears only its own', () => {
    const base = both();
    const [one, two] = [profileView(base, 1), profileView(base, 2)];
    expect(listed(one)).toEqual(['deadhand.meta', 'deadhand.settings', 'puter.deadhand.token']);
    expect(listed(two)).toEqual(['deadhand.meta', 'deadhand.settings', 'puter.deadhand.token']);
    expect([one.getItem('deadhand.meta'), two.getItem('deadhand.meta'), two.getItem('deadhand.settings')]).toEqual(['one', 'two', 'shared']);
    // Profile 2's own names are nobody's to use through either.
    for (const view of [one, two]) {
      expect(view.getItem('deadhand2.meta')).toBeNull();
      view.setItem('deadhand2.meta', 'x');
      view.removeItem('deadhand2.meta');
    }
    expect(base.all()).toEqual(both().all());
    two.clear();
    expect(base.getItem('deadhand2.meta')).toBeNull();
    expect([base.getItem('deadhand.meta'), base.getItem('deadhand.settings'), base.getItem('deadhand2.active')]).toEqual(['one', 'shared', '2']);
    two.setItem('deadhand.meta', 'two');
    one.clear();
    expect([base.getItem('deadhand.meta'), base.getItem('deadhand2.meta'), base.getItem('deadhand.settings'), base.getItem('puter.deadhand.token')])
      .toEqual([null, 'two', 'shared', 't']);
    expect([profileOf(one), profileOf(two), profileOf(base), baseOf(two), baseOf(base)]).toEqual([1, 2, 1, base, base]);
  });

  it('knows which news of a change in storage is its own', () => {
    expect(['deadhand.meta', 'deadhand.settings', 'deadhand2.meta', 'deadhand2.active', 'x'].map((k) => seenAs(1, k)))
      .toEqual(['deadhand.meta', 'deadhand.settings', null, null, 'x']);
    expect(['deadhand.meta', 'deadhand.settings', 'deadhand2.meta', 'deadhand2.active', 'x'].map((k) => seenAs(2, k)))
      .toEqual([null, 'deadhand.settings', 'deadhand.meta', null, 'x']);
  });
});

describe('which profile is open', () => {
  const blocked = (): Storage => ({ ...memory(), getItem: () => { throw new Error('SecurityError'); }, setItem: () => { throw new Error('SecurityError'); } });

  it('is the tab’s own, then the last switched to, and Profile 1 for anything else', () => {
    const open = (pointer: string | null, note: string | null): ProfileId => readProfile(
      memory(pointer === null ? {} : { 'deadhand2.active': pointer }), memory(note === null ? {} : { 'deadhand2.active': note }),
    );
    expect([open(null, null), open('2', null), open('2', '1'), open('1', '2'), open('3', null), open('2', 'junk'), open('', null)])
      .toEqual([1, 2, 1, 2, 1, 1, 1]);
    expect([readProfile(blocked(), null), readProfile(blocked(), blocked()), readProfile(memory({ 'deadhand2.active': '2' }), blocked())])
      .toEqual([1, 1, 2]);
  });

  it('stays through a reload when another tab switches, and a duplicated tab keeps it', () => {
    const base = memory();
    const tab = memory();
    expect(openProfiles(device(base, tab)).profile).toBe(1);
    expect(keepProfile(base, memory(), 2)).toBe(true);
    expect(readProfile(base, tab)).toBe(1);
    expect(readProfile(base, memory(tab.all()))).toBe(1);
    expect(readProfile(base, memory())).toBe(2);
  });

  it('is switched from the title only, and not at all when that cannot be stored', () => {
    const base = memory();
    const d = device(base);
    const g = game(openProfiles(d));
    expect(switchProfile(1, g)).toBeNull();
    expect(d.reload).not.toHaveBeenCalled();
    g.goto('setup');
    expect(switchProfile(2, g)).toBe('not-title');
    g.goto('title');
    base.full = true;
    expect(switchProfile(2, g)).toBe('not-saving');
    base.full = false;
    d.tab!.setItem = () => { throw new Error('no'); };
    expect(switchProfile(2, g)).toBe('not-saving');
    expect([base.getItem('deadhand2.active'), d.reload.mock.calls.length]).toEqual([null, 0]);
    openProfiles(device(base, memory(), false));
    expect(switchProfile(2, g)).toBe('not-saving');
    // Nor where the page could not be loaded again, and then nothing is noted.
    const away = { ...device(base), loadable: () => false };
    openProfiles(away);
    expect([switchProfile(2, g), base.getItem('deadhand2.active'), away.reload.mock.calls.length]).toEqual(['offline', null, 0]);
    const fine = device(base);
    openProfiles(fine);
    expect(switchProfile(2, g)).toBeNull();
    expect([base.getItem('deadhand2.active'), fine.tab!.getItem('deadhand2.active'), fine.reload.mock.calls.length]).toEqual(['2', '2', 1]);
  });

  it('is switched where the browser blocks sessionStorage alone, and is still that one after the load', () => {
    const base = memory();
    const d = device(base, null);
    const g = game(openProfiles(d));
    expect(switchProfile(2, g)).toBeNull();
    expect([d.reload.mock.calls.length, openProfiles(device(base, null)).profile]).toEqual([1, 2]);
  });

  it('gives a new Profile 2 the first one’s say about hints, once', () => {
    const base = memory(current());
    const tab = memory({ 'deadhand2.active': '2' });
    const view = openProfiles(device(base, tab));
    expect(JSON.parse(view.getItem('deadhand.hints')!)).toEqual({ on: false, round: 0, from: null });
    view.setItem('deadhand.hints', '{"on":true}');
    expect(openProfiles(device(base, tab)).getItem('deadhand.hints')).toBe('{"on":true}');
    expect(base.getItem('deadhand.hints')).toBe(current()['deadhand.hints']);
  });
});

const of = (base: Storage & { all(): Bundle }, id: ProfileId): Bundle =>
  Object.fromEntries(Object.entries(base.all()).filter(([k]) => k.startsWith(id === 1 ? 'deadhand.' : 'deadhand2.') && !(k in SHARED)));

/** Profile 1 as `current`, Profile 2 with a career of its own. */
function two(): ReturnType<typeof memory> {
  const base = memory(current(5));
  for (const [k, v] of Object.entries(current(9))) profileView(base, 2).setItem(k, v);
  return base;
}

describe('two games', () => {
  it('are played apart, with one set of settings', () => {
    const base = memory(current());
    const first = of(base, 1);
    const b = game(profileView(base, 2));
    expect([b.meta.value.runs, b.hasSavedRun.value, b.settings.value.master]).toEqual([0, false, 0.25]);
    b.startRun({ character: 'gunslinger', stake: 0, seed: 'second' });
    b.chooseNode(reachable(b.run.value!)[0]!);
    b.setSettings({ master: 0.5 });
    expect(of(base, 1)).toEqual(first);
    const a = game(profileView(base, 1));
    expect([a.meta.value.runs, a.hasSavedRun.value, a.settings.value.master]).toEqual([5, true, 0.5]);
    const second = of(base, 2);
    a.startRun({ character: 'gunslinger', stake: 0, seed: 'first' });
    expect(of(base, 2)).toEqual(second);
    expect(summarise(base, 2).run).toEqual({ character: 'gunslinger', act: 1, rooms: 0 });
    expect(summarise(base, 2).lastPlayed).toBeGreaterThan(1000);
  });

  it('name the profile in the lock of a run, as an older build names the first', async () => {
    // Those the tests above left in a run.
    locks.length = 0;
    const base = memory();
    const a = game(profileView(base, 1));
    a.startRun({ character: 'gunslinger', stake: 0 });
    const b = game(profileView(base, 2));
    b.startRun({ character: 'gunslinger', stake: 0 });
    expect(locks).toEqual([expect.stringMatching(/^deadhand\.playing\.TAB/), expect.stringMatching(/^deadhand2\.playing\.TAB/)]);
    // Each sees the other tab of its own profile, and no tab of the other's.
    for (const id of [1, 2] as const) expect(await game(profileView(base, id)).playingElsewhere()).toBe(true);
    a.goto('title');
    await new Promise((r) => setTimeout(r));
    expect(await game(profileView(base, 1)).playingElsewhere()).toBe(false);
    expect(await game(profileView(base, 2)).playingElsewhere()).toBe(true);
    b.goto('title');
    await new Promise((r) => setTimeout(r));
    expect(locks).toEqual([]);
  });

  it('are locked by a newer version and upgraded each by itself', () => {
    const base = two();
    base.setItem('deadhand2.meta', '{"version":99}');
    expect(game(profileView(base, 1)).outdated.value).toBe(false);
    expect(game(profileView(base, 2)).outdated.value).toBe(true);
    const newer = of(base, 2);
    const first = of(base, 1);
    expect(upgradeStored(profileView(base, 1), [{ to: 4, markers: 1 }])).toBe(true);
    expect(base.getItem('deadhand.before.v3')).not.toBeNull();
    expect(of(base, 2)).toEqual(newer);
    base.setItem('deadhand2.meta', current(9)['deadhand.meta']!);
    const upgraded = of(base, 1);
    expect(upgraded).not.toEqual(first);
    expect(upgradeStored(profileView(base, 2), [{ to: 4, markers: 1 }])).toBe(true);
    expect([base.getItem('deadhand2.before.v3') !== null, loadMeta(profileView(base, 2)).markers]).toEqual([true, 41]);
    expect(of(base, 1)).toEqual(upgraded);
  });
});

describe('the summary of a profile', () => {
  it('says what the picker shows, and changes nothing', () => {
    const base = two();
    base.setItem('deadhand2.played', '5000');
    const all = base.all();
    expect(summarise(base, 1)).toEqual({
      state: 'ok', runs: 5, wins: 1, markers: 40, characters: 2, run: { character: 'gunslinger', act: 1, rooms: 1 }, lastPlayed: 1000,
    });
    expect(summarise(base, 2)).toMatchObject({ state: 'ok', runs: 9, lastPlayed: 5000 });
    expect(base.all()).toEqual(all);
  });

  it('tells empty, newer and unreadable apart', () => {
    const state = (b: Bundle) => summarise(memory(b), 1).state;
    expect([state({}), state({ 'deadhand.learned': '[]', 'deadhand.tab': '"reset"', 'deadhand.hints': '{}' })]).toEqual(['empty', 'empty']);
    expect([state(KINDS['from a newer version']!()), state(KINDS['a career cut short']!())]).toEqual(['newer', 'unreadable']);
    expect(summarise(memory(KINDS['a run cut short']!()), 1)).toMatchObject({ state: 'ok', runs: 5, run: null });
    for (const name of ['version 1', 'version 2']) expect(state(KINDS[name]!())).toBe('ok');
  });

  it('reads a change cut off as it will be finished, without finishing it', () => {
    const base = two();
    const note = { was: { 'deadhand.meta': base.getItem('deadhand2.meta') }, set: { 'deadhand.meta': current(30)['deadhand.meta'] } };
    base.setItem('deadhand2.upgrading', JSON.stringify(note));
    const all = base.all();
    expect([summarise(base, 2).runs, summarise(base, 1).runs]).toEqual([30, 5]);
    expect(base.all()).toEqual(all);
    // And the next start finishes it, though the other profile is the one opened.
    openProfiles(device(base));
    expect([base.getItem('deadhand2.upgrading'), loadMeta(profileView(base, 2)).runs]).toEqual([null, 30]);
  });
});

describe('resetting one profile', () => {
  for (const id of [1, 2] as const) {
    it(`leaves the other and the device's answers as they are (Profile ${id})`, () => {
      const base = two();
      base.setItem('deadhand.cloud', 'off');
      base.setItem('puter.deadhand.choice', 'device');
      const other = of(base, id === 1 ? 2 : 1);
      const shared = Object.keys(SHARED).map((k) => base.getItem(k));
      resetProfile(base, id, '1.a');
      expect(of(base, id === 1 ? 2 : 1)).toEqual(other);
      expect(Object.keys(SHARED).map((k) => base.getItem(k))).toEqual(shared);
      expect(summarise(base, id).state).toBe('empty');
      expect(loadRun(profileView(base, id))).toBeNull();
    });
  }

  it('is a reset as it always was while the other is empty', () => {
    const plain = memory({ ...current(), 'deadhand.cloud': 'off', 'puter.deadhand.choice': 'device' });
    const viewed = memory(plain.all());
    resetProgress(plain, '1.a');
    resetProfile(viewed, 1, '1.a');
    expect(viewed.all()).toEqual(plain.all());
  });

  it('counts a blank save as nobody’s', () => {
    const base = memory({ ...current(), 'deadhand.cloud': 'off', 'puter.deadhand.choice': 'device' });
    const blank = shelf({});
    saveMeta(blank, Object.assign(loadMeta(blank), { tutorialDone: true }));
    for (const [k, v] of Object.entries(blank.all())) profileView(base, 2).setItem(k, v);
    expect([summarise(base, 2).state, inUse(summarise(base, 2)), inUse(summarise(base, 1))]).toEqual(['ok', false, true]);
    expect(['a career cut short', 'from a newer version'].map((n) => inUse(summarise(memory(KINDS[n]!()), 1)))).toEqual([true, true]);
    resetProfile(base, 1, '1.a');
    expect([base.getItem('deadhand.cloud'), base.getItem('puter.deadhand.choice')]).toEqual([null, null]);
  });

  for (const [name, other, stays] of [['in use', true, true], ['empty', false, false]] as const) {
    it(`leaves cloud save as it was only while the other is in use: signed out, the other ${name}`, () => {
      const base = other ? two() : memory(current());
      base.setItem('deadhand.sync', JSON.stringify(LINK));
      resetProfile(base, 1, '1.a');
      expect([cloudOn(base), cloudLink(base)]).toEqual([stays, { on: stays, name: 'Ann', signedOut: true, owed: true }]);
    });
  }

  it('says on or off of the second as the first has it', () => {
    const base = two();
    base.setItem('deadhand2.sync', JSON.stringify({ ...LINK, on: false }));
    expect(cloudLink(profileView(base, 2), base)).toMatchObject({ on: false, name: 'Ann' });
    base.setItem('deadhand.sync', JSON.stringify(LINK));
    expect(cloudLink(profileView(base, 2), base)).toMatchObject({ on: true });
    // A reset of the second changes nothing of the switch.
    resetProfile(base, 2, '1.a');
    expect([cloudOn(base), base.getItem('deadhand.sync')]).toEqual([true, JSON.stringify(LINK)]);
  });

  it('by a build from before profiles is of Profile 1 alone', () => {
    const base = two();
    const second = of(base, 2);
    // Such a build works on the storage itself.
    resetProgress(base, '1.a');
    expect(of(base, 2)).toEqual(second);
    expect(summarise(base, 1).state).toBe('empty');
  });
});

describe('a change to both profiles at once', () => {
  const meta = (n: number) => current(n)['deadhand.meta']!;
  const change = (base: Storage) => writeBoth(base, { 'deadhand.meta': meta(11), 'deadhand.run': null }, { 'deadhand.meta': meta(12) });
  const runs = (base: Storage) => [summarise(base, 1).runs, summarise(base, 2).runs];

  it('is all of it or none, wherever the page closes', () => {
    for (let stop = 0; ; stop++) {
      const base = two();
      let left = stop;
      base.trip = () => { if (left-- <= 0) throw new Error('closed'); };
      let done = true;
      try { change(base); } catch { done = false; }
      base.trip = null;
      openProfiles(device(base));
      expect([[5, 9], [11, 12]]).toContainEqual(runs(base));
      expect(base.getItem('deadhand2.both')).toBeNull();
      if (done && left >= 0) { expect(runs(base)).toEqual([11, 12]); break; }
    }
  });

  it('is not half finished by a build from before profiles', () => {
    const base = two();
    const set = base.setItem.bind(base);
    base.setItem = (k, v) => { if (k === 'deadhand2.meta') base.trip = () => { throw new Error('closed'); }; set(k, v); };
    expect(() => change(base)).toThrow();
    base.setItem = set;
    base.trip = null;
    const note = base.getItem('deadhand2.both');
    expect(note).not.toBeNull();
    // Its finishWrites, which takes `deadhand.` notes only, and its reset.
    expect(finishWrites(base)).toBe(true);
    writeTogether(base, { 'deadhand.meta': meta(40) });
    expect(base.getItem('deadhand2.both')).toBe(note);
    openProfiles(device(base));
    expect([runs(base)[0], base.getItem('deadhand2.both')]).toEqual([40, null]);
  });
});
