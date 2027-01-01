// Two profiles and one account, by the numbered journeys of docs/PROFILES.md's table: the game's own `connect` with both
// engines over one storage, and a cloud with both documents. Profile 1 is `one`, Profile 2 is `two`; every run played is
// marked by its seed, so that any of one save found in the wrong place shows.
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// gzip in step, so that a seed always plays out the same way.
vi.mock('../src/run/transfer', async (original) => {
  const zlib = await import('node:zlib');
  return {
    ...(await original<typeof import('../src/run/transfer')>()),
    pipe: async (bytes: Uint8Array, through: unknown) =>
      new Uint8Array(through instanceof CompressionStream ? zlib.gzipSync(bytes, { level: 1 }) : zlib.gunzipSync(bytes)),
  };
});

import { decodeDoc, encodeDoc, FORMAT } from '../src/cloud/doc';
import { keyOf, sideOf } from '../src/cloud/side';
import { STATE_KEY, type Choice } from '../src/cloud/sync';
import { shelf, type Bundle } from '../src/run/bundle';
import { PERKS } from '../src/run/perks';
import { openProfiles, summarise, type ProfileId } from '../src/run/profiles';
import { loadMeta } from '../src/run/save';
import { applyBundle, exportCode, readCode } from '../src/run/transfer';
import { readNotes } from '../src/run/upgrade';
import type { MetaState } from '../src/shared/types';
import { ANN, audit, BOB, CHARACTERS_HERE, cut, Device, FakeStore, locks, memory, Pair, World, type How } from './cloud-kit';

vi.stubGlobal('navigator', { locks: { query: async () => ({ held: [...locks].map((name) => ({ name })), pending: [] }) } });
beforeEach(() => locks.clear());

// ---------- What is where ----------

type Words = string[];
const words = (meta: MetaState): Words => [...new Set(meta.history.map((r) => r.seed))].sort();
const wordsOf = (bundle: Bundle): Words => words(loadMeta(shelf(bundle)));
/** Both profiles on a device. */
const here = (p: Pair): [Words, Words] => [words(p.one.meta), words(p.two.meta)];
async function inDoc(raw: string | null): Promise<Words | string | null> {
  if (raw === null) return null;
  const got = await decodeDoc(raw, 99);
  return got.state === 'ok' ? wordsOf(got.doc.bundle) : got.state;
}
/** Both documents of an account. */
const inAccount = async (w: World, id = 'ann') => [await inDoc(w.account(id).doc), await inDoc(w.account(id).two.doc)];
/** The documents themselves, to see that they are not written. */
const docs = (w: World, id = 'ann') => [w.account(id).doc, w.account(id).two.doc, w.account(id).before, w.account(id).two.before];
const own = (p: Pair, prefix: string) => Object.fromEntries(Object.entries(p.base.all()).filter(([k]) => k.startsWith(prefix)));
const notes = (d: Device) => readNotes(d.storage.getItem('deadhand.notes'));
const state = (d: Device) => JSON.parse(d.storage.getItem(STATE_KEY) ?? 'null') as Record<string, unknown> | null;

/** A whole run, marked. */
function play(d: Device, word: string): void {
  d.startRun({ seed: word });
  d.playRoom();
  d.playRoom();
  d.abandon();
}
/** A run left waiting, past its first door. */
function leave(d: Device, word: string): void {
  d.startRun({ seed: word });
  d.playRoom();
}
const saved = (...ds: Device[]): void => { for (const d of ds) expect(d.status.state, `${d.name}: ${JSON.stringify(d.status)}`).toBe('saved'); };
const asks = (d: Device, kind: string, choices: Choice[]): void => {
  expect(d.question && [d.question.kind, d.question.choices], `${d.name}: ${JSON.stringify(d.status)}`).toEqual([kind, choices]);
};
const Q1: Choice[] = ['both', 'here', 'cloud', 'stop'];
const Q2: Choice[] = ['here', 'cloud', 'stop'];
async function answer(p: Pair, d: Device, choice: Choice): Promise<void> {
  await d.answer(choice);
  await p.quiet();
}

type Count = 0 | 1 | 2;
function fill(p: Pair, n: Count, [one, two]: [string, string]): Pair {
  if (n) play(p.one, one);
  if (n === 2) play(p.two, two);
  return p;
}
/** Another device put this into the account. */
async function accountWith(w: World, n: Count, marks: [string, string], account = ANN): Promise<void> {
  if (n) await fill(w.pair(`x${marks[0]}`), n, marks).signIn(account);
}
/** Another device of Ann's takes what is there, does something with it and sends it. */
async function meanwhile(w: World, what: (p: Pair) => void): Promise<void> {
  const y = await w.pair('y').signIn(ANN);
  w.pass(1);
  what(y);
  await y.syncNow();
  w.pass(5);
}
/** A device of Ann's, signed in with this much. */
async function linkedWith(w: World, n: Count, name = 'h'): Promise<Pair> {
  const p = await fill(w.pair(name), n, [`${name}1`, `${name}2`]).signIn(ANN);
  w.pass(5);
  return p;
}

// ---------- 1 to 5: who meets what ----------

// The build that is live, for the journeys that put the two side by side.
const OLD = '4bfb35d';
const root = join(__dirname, '..');
const oldDir = join(root, `.old-build-${process.pid}`);
const hasOld = (() => {
  try { execFileSync('git', ['cat-file', '-e', `${OLD}^{commit}`], { cwd: root, stdio: 'ignore' }); return true; } catch { return false; }
})();
let old: { CloudSync: typeof import('../src/cloud/sync').CloudSync; resetProgress: typeof import('../src/run/reset').resetProgress };
beforeAll(async () => {
  if (!hasOld) return;
  mkdirSync(oldDir, { recursive: true });
  execFileSync('tar', ['-x', '-C', oldDir], { input: execFileSync('git', ['archive', OLD, 'src'], { cwd: root, maxBuffer: 1 << 28 }) });
  const from = (file: string) => import(/* @vite-ignore */ join(oldDir, file));
  old = { CloudSync: (await from('src/cloud/sync.ts')).CloudSync, resetProgress: (await from('src/run/reset.ts')).resetProgress };
});
afterAll(() => rmSync(oldDir, { recursive: true, force: true }));

/** A device on the live build: one engine on the storage itself, and a store that knows of two keys. */
function oldDevice(w: World, base: ReturnType<typeof memory>, name = 'old'): Device {
  const store = new FakeStore(w.clouds);
  store.remove = async () => { store.calls.push('remove'); w.account(store.account.id).put(null); w.account(store.account.id).before = null; };
  let n = 0;
  const d: Device = new Device(w, name, 0, base, store, () => {
    d.sync = new old.CloudSync({
      storage: base, store, now: () => w.time, random: () => `${name}-old-${++n}`, calm: () => true, idle: () => true, applied: () => {},
    });
  });
  d.reload();
  return d;
}

describe('1. an existing player, cloud on', () => {
  it.skipIf(!hasOld)('1. finds at launch what the live build would have left, and no second document', async () => {
    const w = new World();
    const seed = memory();
    const was = oldDevice(w, seed, 'h');
    play(was, 'mine');
    await was.go();
    w.pass(5);
    const [before, copies] = [seed.all(), docs(w)];

    const live = oldDevice(w, memory(before), 'h');
    await live.sync.sync('launch');
    const [left, sent] = [live.storage.all(), docs(w)];
    expect(sent).toEqual(copies);

    const p = await w.pair('h', memory(before)).launch();
    expect(p.calls).toEqual(['who', 'read', 'who.2', 'read.2']);
    expect(Object.fromEntries(Object.entries(p.base.all()).filter(([k]) => k.startsWith('deadhand.')))).toEqual(left);
    expect(docs(w)).toEqual(sent);
    expect(w.account().two.doc).toBeNull();
    expect(here(p)).toEqual([['mine'], []]);
    saved(p.one, p.two);
  });
});

/** Here and the account count the profiles in use; `then` is what each holds once everything that asks nothing is done. */
interface Row { here: Count; cloud: Count; then: [Words, Words]; account: [Words | null, Words | null]; one?: Choice[]; two?: Choice[] }

describe('2. never linked: a first sign-in', () => {
  const rows: Row[] = [
    { here: 0, cloud: 0, then: [[], []], account: [[], null] },
    { here: 0, cloud: 1, then: [['a1'], []], account: [['a1'], null] },
    { here: 0, cloud: 2, then: [['a1'], ['a2']], account: [['a1'], ['a2']] },
    { here: 1, cloud: 0, then: [['h1'], []], account: [['h1'], null] },
    { here: 1, cloud: 1, then: [['h1'], []], account: [['a1'], null], one: Q1 },
    { here: 1, cloud: 2, then: [['h1'], ['a2']], account: [['a1'], ['a2']], one: Q2 },
    { here: 2, cloud: 0, then: [['h1'], ['h2']], account: [['h1'], ['h2']] },
    { here: 2, cloud: 1, then: [['h1'], ['h2']], account: [['a1'], ['h2']], one: Q2 },
    { here: 2, cloud: 2, then: [['h1'], ['h2']], account: [['a1'], ['a2']], one: Q2, two: Q2 },
  ];
  for (const row of rows) {
    it(`2. here ${row.here}, account ${row.cloud}`, async () => {
      const w = new World();
      await accountWith(w, row.cloud, ['a1', 'a2']);
      const p = fill(w.pair('h'), row.here, ['h1', 'h2']);
      expect(here(p)).toEqual([row.here ? ['h1'] : [], row.here === 2 ? ['h2'] : []]);
      await p.signIn(ANN);
      expect(here(p)).toEqual(row.then);
      expect(await inAccount(w)).toEqual(row.account);
      if (row.one) asks(p.one, 'first', row.one);
      else saved(p.one);
      if (row.two) asks(p.two, 'first', row.two);
      else saved(p.two);
    });
  }

  it('2. here 1, account 1, answered "Keep both": the cloud\'s is Profile 1 and this device\'s is Profile 2, and goes up', async () => {
    const w = new World();
    await accountWith(w, 1, ['a1', 'a2']);
    const p = await fill(w.pair('h'), 1, ['h1', 'h2']).signIn(ANN);
    const one = w.account().doc;
    await answer(p, p.one, 'both');
    expect(here(p)).toEqual([['a1'], ['h1']]);
    expect(await inAccount(w)).toEqual([['a1'], ['h1']]);
    expect(w.account().doc).toBe(one);
    saved(p.one, p.two);
    expect(p.otherApplied).toBeGreaterThan(0);
  });

  it('2. here 2, account 2: Profile 2 is asked about in its own time', async () => {
    const w = new World();
    await accountWith(w, 2, ['a1', 'a2']);
    const p = await fill(w.pair('h'), 2, ['h1', 'h2']).signIn(ANN);
    await p.launch(2);
    asks(p.two, 'first', Q2);
    await answer(p, p.two, 'here');
    expect(await inAccount(w)).toEqual([['a1'], ['h2']]);
    await p.launch(1);
    asks(p.one, 'first', Q2);
  });
});

describe('3. linked to this account', () => {
  const launched = async (w: World, n: Count, what?: (p: Pair) => void): Promise<Pair> => {
    const p = await linkedWith(w, n);
    if (what) await meanwhile(w, what);
    p.calls.length = 0;
    return p;
  };
  /** A copy that is gone is looked at twice, a minute apart, before it is asked about. */
  const gone = async (w: World, p: Pair, ...missing: Device[]): Promise<void> => {
    await p.launch();
    for (const d of missing) expect(d.status, d.name).toEqual({ state: 'waiting', reason: 'checking' });
    w.pass(2);
    await p.tick();
    for (const d of missing) asks(d, 'gone', ['upload', 'stop']);
  };
  const remove = (w: World, which: 'one' | 'two' | 'both'): void => {
    if (which !== 'two') w.account().put(null);
    if (which !== 'one') w.account().two.put(null);
  };

  it('3. here 0, account 0: nothing to do', async () => {
    const w = new World();
    const p = await launched(w, 0);
    const [copies, stored] = [docs(w), own(p, 'deadhand.meta')];
    await p.launch();
    expect(p.calls).toEqual(['who', 'read', 'who.2', 'read.2']);
    expect([docs(w), own(p, 'deadhand.meta'), here(p)]).toEqual([copies, stored, [[], []]]);
    saved(p.one, p.two);
  });

  for (const [n, then] of [[1, [['a1'], []]], [2, [['a1'], ['a2']]]] as const) {
    it(`3. here 0, account ${n}: the same, no question`, async () => {
      const w = new World();
      const p = await launched(w, 0, (y) => { fill(y, n, ['a1', 'a2']); });
      await p.launch();
      expect(here(p)).toEqual(then);
      expect(await inAccount(w)).toEqual([then[0], n === 2 ? then[1] : null]);
      saved(p.one, p.two);
    });
  }

  it('3. here 1, account 0: asked, where it had been there', async () => {
    const w = new World();
    const p = await launched(w, 1);
    remove(w, 'one');
    await gone(w, p, p.one);
    expect([here(p), await inAccount(w)]).toEqual([[['h1'], []], [null, null]]);
    saved(p.two);
  });

  it('3. here 1, account 1: merged, as today', async () => {
    const w = new World();
    const p = await launched(w, 1, (y) => play(y.one, 'y1'));
    play(p.one, 'h1b');
    await p.launch();
    expect(here(p)).toEqual([['h1', 'h1b', 'y1'], []]);
    expect(await inAccount(w)).toEqual([['h1', 'h1b', 'y1'], null]);
    saved(p.one, p.two);
  });

  it('3. here 1, account 2: Profile 1 is merged and Profile 2 comes down', async () => {
    const w = new World();
    const p = await launched(w, 1, (y) => { play(y.one, 'y1'); play(y.two, 'y2'); });
    await p.launch();
    expect(here(p)).toEqual([['h1', 'y1'], ['y2']]);
    expect(await inAccount(w)).toEqual([['h1', 'y1'], ['y2']]);
    saved(p.one, p.two);
  });

  it('3. here 2, account 0: asked for each that had been there', async () => {
    const w = new World();
    const p = await launched(w, 2);
    remove(w, 'both');
    await gone(w, p, p.one, p.two);
    expect([here(p), await inAccount(w)]).toEqual([[['h1'], ['h2']], [null, null]]);
  });

  it('3. here 2, account 0: one that had not been there goes up', async () => {
    const w = new World();
    const p = await launched(w, 1);
    remove(w, 'one');
    play(p.two, 'h2');
    await gone(w, p, p.one);
    expect(await inAccount(w)).toEqual([null, ['h2']]);
    saved(p.two);
  });

  it('3. here 2, account 1: Profile 1 is merged, and Profile 2 is asked about where it had been there', async () => {
    const w = new World();
    const p = await launched(w, 2, (y) => play(y.one, 'y1'));
    remove(w, 'two');
    await gone(w, p, p.two);
    expect(here(p)).toEqual([['h1', 'y1'], ['h2']]);
    expect(await inAccount(w)).toEqual([['h1', 'y1'], null]);
    saved(p.one);
  });

  it('3. here 2, account 1: a Profile 2 that had not been there goes up', async () => {
    const w = new World();
    const p = await launched(w, 1, (y) => play(y.one, 'y1'));
    play(p.two, 'h2');
    await p.launch();
    expect([here(p), await inAccount(w)]).toEqual([[['h1', 'y1'], ['h2']], [['h1', 'y1'], ['h2']]]);
    saved(p.one, p.two);
  });

  it('3. here 2, account 2: each merged by itself', async () => {
    const w = new World();
    const p = await launched(w, 2, (y) => { play(y.one, 'y1'); play(y.two, 'y2'); });
    play(p.one, 'h1b');
    play(p.two, 'h2b');
    await p.launch();
    const then = [['h1', 'h1b', 'y1'], ['h2', 'h2b', 'y2']];
    expect([here(p), await inAccount(w)]).toEqual([then, then]);
    saved(p.one, p.two);
  });
});

describe('4. linked to another account', () => {
  for (const n of [0, 1, 2] as const) {
    for (const cloud of [0, 1, 2] as const) {
      it(`4. here ${n}, account ${cloud}`, async () => {
        const w = new World();
        const p = await linkedWith(w, n);
        await accountWith(w, cloud, ['b1', 'b2'], BOB);
        const [anns, bobs, mine] = [docs(w), docs(w, 'bob'), here(p)];
        await p.signIn(BOB);
        // Profile 1 is asked about, as today.
        asks(p.one, 'account', cloud ? ['theirs', 'bring', 'stop'] : ['bring', 'stop']);
        expect(words(p.one.meta)).toEqual(mine[0]);
        if (n === 2) {
          asks(p.two, 'account', cloud === 2 ? ['theirs', 'bring', 'stop'] : ['bring', 'stop']);
          expect(words(p.two.meta)).toEqual(['h2']);
        } else {
          saved(p.two);
          expect(words(p.two.meta)).toEqual(cloud === 2 ? ['b2'] : []);
        }
        expect([docs(w), docs(w, 'bob')]).toEqual([anns, bobs]);
        // Answered, both ways round, nothing of Ann's is written while Bob is signed in.
        await answer(p, p.one, 'bring');
        if (p.two.question) {
          await p.launch(2);
          await answer(p, p.two, cloud === 2 ? 'theirs' : 'bring');
          expect(words(p.two.meta)).toEqual(cloud === 2 ? ['b2'] : ['h2']);
        }
        expect(docs(w)).toEqual(anns);
        expect((await inAccount(w, 'bob'))[0]).toEqual(mine[0]);
      });
    }
  }
});

describe('5. Profile 2 played signed out, and never sent', () => {
  for (const known of [true, false]) {
    it(`5. is asked about when another account signs in, and nothing of it goes there${known ? '' : ' (no state of its own yet)'}`, async () => {
      const w = new World();
      const p = await linkedWith(w, 1);
      p.set({ signedOut: true });
      p.clouds.signedOut();
      if (!known) p.two.storage.removeItem(STATE_KEY);
      play(p.two, 'h2');
      await p.launch();
      expect((await inAccount(w))[1]).toBeNull();
      await p.signIn(BOB);
      asks(p.one, 'account', ['bring', 'stop']);
      asks(p.two, 'account', ['bring', 'stop']);
      await answer(p, p.one, 'bring');
      await p.syncNow();
      await p.launch(2);
      asks(p.two, 'account', ['bring', 'stop']);
      expect(await inAccount(w, 'bob')).toEqual([['h1'], null]);
    });
  }

  it('5. one whose state was made before Profile 1 was linked counts as linked where Profile 1 is', async () => {
    const w = new World();
    const p = fill(w.pair('h'), 1, ['h1', '-']);
    p.set({ offline: true });
    await p.signIn(ANN);
    expect(state(p.two)!.account).toBe('');
    // Back for long enough for Profile 1 alone, then signed out, and Profile 2 is played.
    p.set({ offline: false });
    await p.clouds.first.sync('button');
    p.set({ signedOut: true });
    p.clouds.signedOut();
    play(p.two, 'h2');
    await p.signIn(BOB);
    asks(p.two, 'account', ['bring', 'stop']);
    expect((await inAccount(w, 'bob'))[1]).toBeNull();
  });
});

// ---------- 6 to 11: Keep both ----------

/** Ann's account with a run waiting, and this device with another, asked which to keep. */
async function asked(w = new World()): Promise<{ w: World; p: Pair }> {
  const x = w.pair('x');
  play(x.one, 'a1');
  leave(x.one, 'a-run');
  await x.signIn(ANN);
  w.pass(5);
  const p = fill(w.pair('h'), 1, ['h1', 'h2']);
  leave(p.one, 'h-run');
  await p.signIn(ANN);
  asks(p.one, 'first', Q1);
  return { w, p };
}
const sum = (...metas: MetaState[]) => ({
  runs: metas.reduce((n, m) => n + m.runs, 0), markers: metas.reduce((n, m) => n + m.markers, 0),
  receipts: metas.flatMap((m) => m.ended ?? []).map((e) => e.id).sort(),
});
const kept = (p: Pair, label = ''): void => {
  expect(here(p), label).toEqual([['a1'], ['h1']]);
  expect([p.one.run?.seed, p.two.run?.seed], label).toEqual(['a-run', 'h-run']);
};

describe('6. Keep both with a run in progress here', () => {
  it('6. moves the run to Profile 2, where it goes on, and loses and makes nothing', async () => {
    const { w, p } = await asked();
    const cloud = (await p.one.doc())!;
    const before = sum(p.one.meta, loadMeta(shelf(cloud.bundle)));
    p.base.setItem('deadhand.before-move', '{"an":"earlier copy"}');
    const [visited, one] = [p.one.run!.visited.length, w.account().doc];
    p.calls.length = 0;
    await answer(p, p.one, 'both');
    kept(p);
    expect(sum(p.one.meta, p.two.meta)).toEqual(before);
    expect(p.base.getItem('deadhand.before-move')).toBe('{"an":"earlier copy"}');
    expect(p.base.getItem('deadhand2.before-move')).toBeNull();
    expect([w.account().doc, p.calls.filter((c) => c === 'write' || c === 'writeBefore')]).toEqual([one, []]);
    expect(await inAccount(w)).toEqual([['a1'], ['h1']]);
    const told = () => [notes(p.one), notes(p.two)].map((ns) => ns.filter((n) => n.id.startsWith('both:')).length);
    expect(told()).toEqual([1, 0]);
    await p.launch();
    expect(told()).toEqual([1, 0]);
    saved(p.one, p.two);

    await p.launch(2);
    p.two.playRoom();
    expect([p.two.run!.seed, p.two.run!.visited.length > visited]).toEqual(['h-run', true]);
    expect([p.one.run!.seed, words(p.one.meta)]).toEqual(['a-run', ['a1']]);
  });
});

describe('7. Keep both, the page closed at every change to storage', () => {
  for (const how of ['closed', 'full', 'stuck'] as How[]) {
    it(`7. then a start finds the question or both saves (${how})`, async () => {
      const frozen = await (async () => {
        const { w, p } = await asked();
        return { time: w.time, storage: p.base.all(), doc: w.account().doc };
      })();
      const thaw = async (): Promise<{ w: World; p: Pair }> => {
        const w = new World();
        w.time = frozen.time;
        w.account().put(frozen.doc);
        const p = await w.pair('h', memory(frozen.storage)).launch();
        asks(p.one, 'first', Q1);
        return { w, p };
      };
      const count = await (async () => {
        const { p } = await thaw();
        const n = cut({ storage: p.base }, Infinity, 'closed');
        await answer(p, p.one, 'both');
        return n();
      })();
      expect(count).toBeGreaterThan(8);
      const outcomes = new Set<string>();
      for (let at = 0; at < count; at++) {
        const { w, p } = await thaw();
        cut({ storage: p.base }, at, how);
        await answer(p, p.one, 'both').catch(() => {});
        p.base.trip = null;
        // The next start: the first thing the game does with storage.
        openProfiles({ base: p.base, tab: null, lasts: true, loadable: () => true, reload: () => {} });
        const both = words(p.two.meta).length > 0;
        outcomes.add(both ? 'both' : 'asked');
        const label = `${how} at ${at} of ${count}`;
        if (both) kept(p, label);
        else expect(here(p), label).toEqual([['h1'], []]);
        // A page that closed in the middle of a round leaves its turn behind, for a minute.
        w.pass(2);
        await p.launch();
        if (p.one.question) {
          expect(both, label).toBe(false);
          asks(p.one, 'first', Q1);
          await answer(p, p.one, 'both');
        }
        kept(p, label);
        await p.syncNow();
        expect(await inAccount(w), label).toEqual([['a1'], ['h1']]);
        for (const raw of w.account().two.past) expect([null, ['h1']], label).toContainEqual(await inDoc(raw));
        for (const raw of w.account().past.slice(1)) expect(await inDoc(raw), label).toEqual(['a1']);
      }
      expect([...outcomes].sort()).toEqual(['asked', 'both']);
    }, 120_000);
  }
});

describe('8. Keep both with no room for it', () => {
  it('8. changes nothing, says so, and asks again once there is room', async () => {
    const { w, p } = await asked();
    const [stored, copies, doc] = [p.base.all(), docs(w), p.base.getItem(STATE_KEY)];
    const progress = (all: Record<string, string>) => Object.fromEntries(Object.entries(all).filter(([k]) => !k.includes('.sync')));
    let refused = 0;
    for (let room = 0; ; room += 499) {
      const q = p.one.question!;
      p.base.quota = p.base.used() + room;
      await q.answer('both');
      await p.quiet();
      p.base.quota = Infinity;
      if (words(p.two.meta).length) break;
      refused++;
      expect(p.one.status).toEqual({ state: 'stopped', reason: 'no-room' });
      expect([progress(p.base.all()), docs(w)]).toEqual([progress(stored), copies]);
      expect(JSON.parse(p.base.getItem(STATE_KEY)!).career).toBe(JSON.parse(doc!).career);
      await p.launch();
      asks(p.one, 'first', Q1);
    }
    expect(refused).toBeGreaterThan(3);
    kept(p);
  });
});

describe('9. Keep both, and things have moved since the question', () => {
  it('9a. another tab is playing Profile 1\'s run: it waits, and Profile 2 stays empty', async () => {
    const { p } = await asked();
    const stored = own(p, 'deadhand2.');
    p.elsewhere = true;
    await answer(p, p.one, 'both');
    expect(p.one.status).toEqual({ state: 'waiting', reason: 'play' });
    expect([here(p), own(p, 'deadhand2.')]).toEqual([[['h1'], []], stored]);
    p.elsewhere = false;
    await p.tick();
    asks(p.one, 'first', Q1);
    await answer(p, p.one, 'both');
    kept(p);
  });

  it('9a. another tab is in Profile 2\'s first fight: it waits for that one too', async () => {
    const { p } = await asked();
    p.two.startRun({ seed: 'first-door' });
    locks.add(`deadhand2.playing.${p.two.name}`);
    await answer(p, p.one, 'both');
    expect([p.one.status, p.two.run!.seed]).toEqual([{ state: 'waiting', reason: 'play' }, 'first-door']);
    locks.clear();
    await p.tick();
    await answer(p, p.one, 'both');
    kept(p);
  });

  it('9a. the run here being the very one in the account, it is still waited for', async () => {
    const w = new World();
    const x = w.pair('x');
    leave(x.one, 'same-run');
    await x.signIn(ANN);
    w.pass(5);
    // Carried over with a code, then played on as its own career.
    const p = w.pair('h');
    play(p.one, 'h1');
    applyBundle(p.one.storage, (await readCode(await exportCode(x.one.storage))).bundle);
    p.one.change((m) => { m.markers += 1; });
    await p.signIn(ANN);
    asks(p.one, 'first', Q1);
    p.elsewhere = true;
    await answer(p, p.one, 'both');
    expect([p.one.status, p.two.run]).toEqual([{ state: 'waiting', reason: 'play' }, null]);
  });

  it('9b. Profile 2 gained a run since: asked again without it', async () => {
    const { p } = await asked();
    play(p.two, 'h2');
    await answer(p, p.one, 'both');
    asks(p.one, 'first', Q2);
    expect(here(p)).toEqual([['h1'], ['h2']]);
  });

  it('9c. a second document appeared since: asked again without it', async () => {
    const { w, p } = await asked();
    const y = await w.pair('y').signIn(ANN);
    play(y.two, 'y2');
    await y.syncNow();
    await answer(p, p.one, 'both');
    asks(p.one, 'first', Q2);
    expect([here(p), (await inAccount(w))[1]]).toEqual([[['h1'], []], ['y2']]);
  });
});

/** Every word that is in a profile, set aside for Undo, or in a document of the account. */
async function anywhere(w: World, ...pairs: Pair[]): Promise<Words> {
  const out = new Set<string>();
  for (const p of pairs) {
    for (const list of here(p)) for (const x of list) out.add(x);
    for (const key of ['deadhand.before-move', 'deadhand2.before-move']) {
      const raw = p.base.getItem(key);
      if (raw) for (const x of wordsOf(JSON.parse(raw) as Bundle)) out.add(x);
    }
  }
  for (const list of await inAccount(w)) if (Array.isArray(list)) for (const x of list) out.add(x);
  return [...out].sort();
}

describe('10. Keep both on two devices', () => {
  const two = async (): Promise<{ w: World; a: Pair; b: Pair }> => {
    const w = new World();
    await accountWith(w, 1, ['a1', 'a2']);
    w.pass(5);
    return { w, a: fill(w.pair('ha'), 1, ['ha', '-']), b: fill(w.pair('hb'), 1, ['hb', '-']) };
  };

  for (const choice of ['here', 'cloud'] as const) {
    it(`10. one after the other: the second is asked with two answers ("${choice}")`, async () => {
      const { w, a, b } = await two();
      await a.signIn(ANN);
      await answer(a, a.one, 'both');
      w.pass(5);
      await b.signIn(ANN);
      asks(b.one, 'first', Q2);
      expect(words(b.two.meta)).toEqual(['ha']);
      await answer(b, b.one, choice);
      expect(await anywhere(w, a, b)).toEqual(['a1', 'ha', 'hb']);
      w.pass(5);
      await a.syncNow();
      expect(await anywhere(w, a, b)).toEqual(['a1', 'ha', 'hb']);
      expect(words(a.two.meta)).toEqual(['ha']);
    });
  }

  it('10. crossed: the later one\'s Profile 2 gets the question itself', async () => {
    const { w, a, b } = await two();
    await a.signIn(ANN);
    await b.signIn(ANN);
    asks(b.one, 'first', Q1);
    // A's second document has not arrived when B answers.
    a.two.store.allowance = 0;
    await answer(a, a.one, 'both');
    await answer(b, b.one, 'both');
    expect([here(a), here(b), await inAccount(w)]).toEqual([[['a1'], ['ha']], [['a1'], ['hb']], [['a1'], ['hb']]]);
    a.two.store.allowance = Infinity;
    w.pass(40);
    await a.launch(2);
    asks(a.two, 'first', Q2);
    expect([here(a)[1], (await inAccount(w))[1]]).toEqual([['ha'], ['hb']]);
    expect(await anywhere(w, a, b)).toEqual(['a1', 'ha', 'hb']);
  });
});

describe('11. the second document cannot be read while linking', () => {
  it('11. the round waits as offline, and the question comes with three answers later', async () => {
    const w = new World();
    await accountWith(w, 1, ['a1', 'a2']);
    const p = fill(w.pair('h'), 1, ['h1', 'h2']);
    p.two.store.offline = true;
    await p.signIn(ANN);
    expect(p.one.status).toEqual({ state: 'waiting', reason: 'offline' });
    expect([here(p), await inAccount(w)]).toEqual([[['h1'], []], [['a1'], null]]);
    p.two.store.offline = false;
    await p.syncNow();
    asks(p.one, 'first', Q1);
  });
});

// ---------- 12: a bad network for Profile 2 ----------

describe('12. stale reads and lost writes and replies for Profile 2 alone', () => {
  async function world(seed: number): Promise<number> {
    const w = new World(seed);
    const pairs = [w.pair('d0'), w.pair('d1')];
    play(pairs[0]!.one, 'start1');
    play(pairs[0]!.two, 'start2');
    for (const p of pairs) await p.signIn(ANN);
    const settle = async (p: Pair): Promise<void> => {
      for (let i = 0; i < 4; i++) {
        const d = [p.one, p.two].find((x) => x.sync === p.clouds.open && x.question);
        if (!d) return;
        await answer(p, d, w.dice.pick(d.question!.choices.filter((c) => c !== 'stop')));
      }
    };
    for (let i = 0; i < 60; i++) {
      const p = w.dice.pick(pairs);
      const d = p.of(w.dice.pick([1, 2] as const));
      const r = w.dice.next();
      if (r < 0.30) d.playRoom(w.dice.int(12));
      else if (r < 0.33) d.playRoom(3, false);
      else if (r < 0.37) d.startRun({ character: w.dice.pick(CHARACTERS_HERE) });
      else if (r < 0.39) d.abandon();
      else if (r < 0.46) d.buy(w.dice.pick(PERKS).id);
      else if (r < 0.50) d.restore(w.dice.pick(['bar', 'gunsmith'] as const));
      else if (r < 0.53) d.pin();
      else {
        Object.assign(p.two.store, {
          stale: w.dice.chance(0.2) ? 1 + w.dice.int(4) : 0, loseReply: w.dice.chance(0.1), loseWrite: w.dice.chance(0.1),
          cut: w.dice.chance(0.03), offline: w.dice.chance(0.1),
        });
        const what = w.dice.next();
        if (what < 0.3) await p.launch(w.dice.pick([1, 2] as const));
        else if (what < 0.55) await p.tick();
        else if (what < 0.75) await p.back();
        else if (what < 0.9) await p.syncNow();
        else {
          // Closed, or out of room, somewhere in the middle of a launch.
          cut({ storage: p.base }, w.dice.int(10), w.dice.pick(['closed', 'closed', 'full', 'stuck'] as const));
          await p.launch(w.dice.pick([1, 2] as const));
          p.base.trip = null;
          await p.launch();
        }
        await settle(p);
      }
      w.pass(w.dice.chance(0.05) ? 60 * 24 : w.dice.int(6));
    }
    for (const p of pairs) Object.assign(p.two.store, { stale: 0, loseReply: false, loseWrite: false, cut: false, offline: false });
    const content = (p: Pair): string => [p.one, p.two].map((d) => keyOf(sideOf(d.progress(), 0))).join('\n');
    for (let pass = 0; ; pass++) {
      expect(pass, `seed ${seed}: devices still differ`).toBeLessThan(8);
      for (const p of pairs) {
        for (const open of [1, 2] as const) {
          w.pass(40);
          await p.launch(open);
          await p.syncNow();
          await settle(p);
        }
      }
      const doc = await Promise.all([pairs[0]!.one.doc(), pairs[0]!.two.doc()]);
      const cloud = doc.map((x) => (x ? keyOf(sideOf(x.bundle, 0)) : '')).join('\n');
      if (new Set([...pairs.map(content), cloud]).size === 1) break;
    }
    audit(w, pairs[0]!.one, 0, [], `seed ${seed}, Profile 1`);
    audit(w, pairs[0]!.two, 0, [], `seed ${seed}, Profile 2`);
    // Nothing of one profile is in the other.
    const [one, two] = here(pairs[0]!);
    expect(one.filter((x) => two.includes(x) && x.startsWith('start'))).toEqual([]);
    return pairs[0]!.one.meta.runs + pairs[0]!.two.meta.runs;
  }

  it('12. each profile ends the same everywhere, with its own account of what was paid', async () => {
    let runs = 0;
    for (let seed = 1; seed <= (process.env.CLOUD_LONG ? 200 : 10); seed++) runs += await world(seed);
    expect(runs).toBeGreaterThan(40);
  }, 600_000);
});

// ---------- 13 to 17: each profile in its own time ----------

describe('13. an empty Profile 2', () => {
  it('13. is never uploaded, until its first room is cleared past the first door', async () => {
    const w = new World();
    const p = await linkedWith(w, 1);
    await p.launch(2);
    p.two.change((m) => { m.tutorialDone = true; m.codex = { met: ['pair'], read: ['pair'] }; });
    p.two.storage.setItem('deadhand.learned', '["aim"]');
    p.two.startRun({ seed: 'not-yet' });
    await p.back();
    await p.syncNow();
    w.pass(5);
    await p.tick();
    await p.launch();
    expect(p.calls.filter((c) => c === 'write.2')).toEqual([]);
    expect((await inAccount(w))[1]).toBeNull();
    saved(p.two);
    p.two.playRoom();
    await p.syncNow();
    expect((await p.two.doc())!.bundle['deadhand.run']).toContain('not-yet');
  });
});

describe('14. Profile 2 made on one device', () => {
  it('14. is on the other at its next launch, and what both do offline is merged by itself', async () => {
    const w = new World();
    const a = await linkedWith(w, 1, 'a');
    const b = await w.pair('b').signIn(ANN);
    w.pass(5);
    play(a.two, 'made');
    await a.syncNow();
    w.pass(5);
    await b.launch();
    expect(words(b.two.meta)).toEqual(['made']);
    const ones = [own(a, 'deadhand.meta'), own(b, 'deadhand.meta'), w.account().doc];
    a.set({ offline: true });
    b.set({ offline: true });
    play(a.two, 'on-a');
    play(b.two, 'on-b');
    await a.syncNow();
    await b.syncNow();
    w.pass(40);
    a.set({ offline: false });
    b.set({ offline: false });
    await a.launch();
    await b.launch();
    w.pass(5);
    await a.launch();
    const all = ['made', 'on-a', 'on-b'];
    expect([words(a.two.meta), words(b.two.meta), (await inAccount(w))[1]]).toEqual([all, all, all]);
    expect([own(a, 'deadhand.meta'), own(b, 'deadhand.meta'), w.account().doc]).toEqual(ones);
    saved(a.two, b.two);
  });
});

describe('15. changes not yet sent, then a switch', () => {
  it('15. the other engine sends them when the spacing allows, with no other launch', async () => {
    const w = new World();
    const p = await linkedWith(w, 2);
    play(p.one, 'sent');
    await p.back();
    play(p.one, 'waiting');
    await p.back();
    expect(p.one.status).toEqual({ state: 'waiting', reason: 'later' });
    await p.launch(2);
    expect((await inAccount(w))[0]).toEqual(['h1', 'sent']);
    await p.tick();
    expect((await inAccount(w))[0]).toEqual(['h1', 'sent']);
    w.pass(2);
    await p.tick();
    expect((await inAccount(w))[0]).toEqual(['h1', 'sent', 'waiting']);
    saved(p.one, p.two);
  });
});

describe('16. the other profile\'s run is being played in another tab', () => {
  it('16. what came for it waits, and is taken by the tick once that tab is at the title', async () => {
    const w = new World();
    const p = await linkedWith(w, 2);
    leave(p.two, 'shared');
    await p.syncNow();
    w.pass(5);
    await meanwhile(w, (y) => { y.two.playRoom(); y.two.playRoom(); });
    locks.add(`deadhand2.playing.${p.two.name}`);
    const run = p.base.getItem('deadhand2.run');
    await p.launch();
    expect(p.two.status).toEqual({ state: 'waiting', reason: 'play' });
    expect([p.base.getItem('deadhand2.run'), p.adopted]).toEqual([run, 0]);
    p.calls.length = 0;
    await p.tick();
    await p.tick();
    expect(p.calls).toEqual([]);
    locks.clear();
    await p.tick();
    expect(p.base.getItem('deadhand2.run')).not.toBe(run);
    expect([p.adopted, p.otherApplied > 0]).toEqual([0, true]);
    saved(p.two);
  });
});

describe('17. off, signed out and on again, from either profile', () => {
  for (const open of [1, 2] as const) {
    it(`17. both follow (Profile ${open} open)`, async () => {
      const w = new World();
      const p = await linkedWith(w, 2);
      await p.launch(open);
      const quiet = async (on: boolean): Promise<void> => {
        p.calls.length = 0;
        await p.launch();
        await p.tick();
        expect([p.calls, p.clouds.first.on, p.clouds.second.on]).toEqual([[], on, on]);
      };
      p.clouds.stop();
      expect([p.one.status.state, p.two.status.state]).toEqual(['off', 'off']);
      play(p.two, 'off2');
      await quiet(false);
      await p.signIn(ANN);
      saved(p.one, p.two);
      expect(await inAccount(w)).toEqual([['h1'], ['h2', 'off2']]);

      p.set({ signedOut: true });
      p.clouds.signedOut();
      for (const d of [p.one, p.two]) expect(d.status).toEqual({ state: 'waiting', reason: 'signed-out' });
      play(p.one, 'out1');
      await p.back();
      await p.tick();
      await p.signIn(ANN);
      saved(p.one, p.two);
      expect((await inAccount(w))[0]).toEqual(['h1', 'out1']);
    });

    it(`17. "Turn cloud save off" as the answer to a question turns both off (Profile ${open} open)`, async () => {
      const w = new World();
      await accountWith(w, 2, ['a1', 'a2']);
      const p = await fill(w.pair('h'), 2, ['h1', 'h2']).signIn(ANN);
      await p.launch(open);
      // As the screens do it: `declined`, then the answer.
      const q = p.of(open).question!;
      p.clouds.stop();
      await q.answer('stop');
      await p.quiet();
      expect([p.clouds.first.on, p.clouds.second.on, p.one.status.state, p.two.status.state]).toEqual([false, false, 'off', 'off']);
    });
  }

  it('17. turned off by an older build, which knows only Profile 1\'s state, Profile 2 stops too', async () => {
    const w = new World();
    const p = await linkedWith(w, 2);
    p.base.setItem(STATE_KEY, JSON.stringify({ ...state(p.one), on: false }));
    p.calls.length = 0;
    play(p.two, 'after');
    await p.clouds.second.sync('launch');
    await p.tick();
    expect([p.two.status.state, p.calls, (await inAccount(w))[1]]).toEqual(['off', [], ['h2']]);
  });
});

// ---------- 18 to 21: reset ----------

const wipedDoc = async (raw: string | null): Promise<void> => {
  expect(await inDoc(raw)).toEqual([]);
  const got = await decodeDoc(raw, 99);
  expect(got.state === 'ok' && got.doc.bundle['deadhand.learned']).toContain('reset:');
};

describe('18. one profile reset offline, then online with the other open', () => {
  for (const [gone, other] of [[2, 1], [1, 2]] as const) {
    it(`18. Profile ${gone}'s copy is clean and marked, Profile ${other}'s untouched`, async () => {
      const w = new World();
      const p = await linkedWith(w, 2);
      await p.launch(gone);
      const kept = [w.account().doc, w.account().two.doc][other - 1];
      p.set({ offline: true });
      await p.reset(gone);
      await p.launch(other);
      p.set({ offline: false });
      w.pass(40);
      await p.tick();
      const now = [w.account(), w.account().two];
      await wipedDoc(now[gone - 1]!.doc);
      expect(now[other - 1]!.doc).toBe(kept);
      expect(words(p.of(other).meta)).toEqual([`h${other}`]);
      expect(words(p.of(gone).meta)).toEqual([]);
    });
  }
});

describe('19. Profile 1 reset while signed out, Profile 2 in use', () => {
  it('19. cloud save stays on; signing in sends the reset, and Profile 2 syncs', async () => {
    const w = new World();
    const p = await linkedWith(w, 2);
    p.set({ signedOut: true });
    p.clouds.signedOut();
    await p.reset(1);
    expect([p.clouds.first.on, p.clouds.second.on]).toEqual([true, true]);
    play(p.two, 'meanwhile');
    w.pass(5);
    await p.signIn(ANN);
    await wipedDoc(w.account().doc);
    expect((await inAccount(w))[1]).toEqual(['h2', 'meanwhile']);
    saved(p.one, p.two);
  });
});

describe('20. a reset of Profile 2 owed to Ann while Bob is signed in', () => {
  it('20. erases Ann\'s once she is back, and never touches Bob\'s', async () => {
    const w = new World();
    const p = await linkedWith(w, 2);
    const ones = w.account().two.doc;
    p.set({ signedOut: true });
    p.clouds.signedOut();
    await p.reset(2);
    await accountWith(w, 1, ['b1', 'b2'], BOB);
    const bobs = docs(w, 'bob');
    await p.signIn(BOB);
    asks(p.one, 'account', ['theirs', 'bring', 'stop']);
    saved(p.two);
    expect([docs(w, 'bob'), w.account().two.doc]).toEqual([bobs, ones]);
    w.pass(5);
    await p.signIn(ANN);
    await wipedDoc(w.account().two.doc);
    expect(w.account().two.before).toBe(w.account().two.doc);
    expect(docs(w, 'bob')).toEqual(bobs);
    expect(words(p.two.meta)).toEqual([]);
    saved(p.one, p.two);
  });
});

describe('21. another device takes a reset of Profile 2 in the middle of a fight', () => {
  it('21. nothing until the fight is over, then the note is in Profile 2', async () => {
    const w = new World();
    const a = await linkedWith(w, 2, 'a');
    const b = await w.pair('b').signIn(ANN);
    w.pass(5);
    await a.reset(2);
    w.pass(5);
    await b.at('combat', true);
    b.adopted = 0;
    b.calls.length = 0;
    const stored = own(b, 'deadhand2.meta');
    await b.clouds.other.sync('launch');
    await b.tick();
    expect([b.calls, own(b, 'deadhand2.meta')]).toEqual([[], stored]);
    await b.at('title');
    await b.tick();
    expect(words(b.two.meta)).toEqual([]);
    expect(notes(b.two).map((n) => n.text)).toContain('Your progress was reset on another device.');
    expect(notes(b.one).filter((n) => n.id.startsWith('wiped:'))).toEqual([]);
    expect([words(b.one.meta), b.adopted]).toEqual([['a1'], 0]);
  });
});

// ---------- 22 and 23: delete the cloud copy ----------

const links = (p: Pair) => [state(p.one)?.career ?? '', state(p.two)?.career ?? ''];

describe('22. delete the cloud copy', () => {
  for (const open of [1, 2] as const) {
    it(`22. takes all four keys and both links, and leaves both saves here (Profile ${open} open)`, async () => {
      const w = new World();
      const p = await linkedWith(w, 2);
      await p.launch(open);
      w.account().before = w.account().two.before = w.account().doc;
      const stored = [own(p, 'deadhand.meta'), own(p, 'deadhand2.meta')];
      expect(await p.clouds.remove()).toBe(true);
      await p.quiet();
      expect(docs(w)).toEqual([null, null, null, null]);
      expect([state(p.one), state(p.two), p.clouds.first.on, p.clouds.second.on]).toEqual([null, null, false, false]);
      expect([p.one.status.state, p.two.status.state]).toEqual(['off', 'off']);
      expect([own(p, 'deadhand.meta'), own(p, 'deadhand2.meta')]).toEqual(stored);
      p.calls.length = 0;
      await p.launch();
      await p.tick();
      expect(p.calls).toEqual([]);
    });

    for (const at of [0, 1, 2, 3]) {
      it(`22. failing at delete ${at + 1} of 4 says so and changes nothing here (Profile ${open} open)`, async () => {
        const w = new World();
        const p = await linkedWith(w, 2);
        await p.launch(open);
        const [stored, linked, first] = [[own(p, 'deadhand.meta'), own(p, 'deadhand2.meta')], links(p), w.account().doc];
        p.one.store.failRemove = at;
        expect(await p.clouds.remove()).toBe(false);
        await p.quiet();
        expect([[own(p, 'deadhand.meta'), own(p, 'deadhand2.meta')], links(p), p.clouds.first.on]).toEqual([stored, linked, true]);
        // Stopped half way, the first save is still there.
        expect(w.account().doc).toBe(first);
      });
    }
  }

  it('22. deletes nothing while another tab is sending Profile 2', async () => {
    const w = new World();
    const p = await linkedWith(w, 2);
    const copies = docs(w);
    p.two.storage.setItem('deadhand.sync.lease', JSON.stringify({ tab: 'another', until: w.time + 30_000 }));
    expect(await p.clouds.remove()).toBe(false);
    expect([docs(w), p.clouds.first.on]).toEqual([copies, true]);
  });
});

describe('23. delete, signed in to another account', () => {
  it('23. deletes nothing', async () => {
    const w = new World();
    const p = await linkedWith(w, 2);
    await accountWith(w, 2, ['b1', 'b2'], BOB);
    const [anns, bobs, linked] = [docs(w), docs(w, 'bob'), links(p)];
    p.set({ account: BOB });
    expect(await p.clouds.remove()).toBe(false);
    await p.quiet();
    expect([docs(w), docs(w, 'bob'), links(p)]).toEqual([anns, bobs, linked]);
  });
});

// ---------- 24 and 25 ----------

describe('24. a document from a newer version', () => {
  const newer = async (raw: string): Promise<string> => {
    const got = await decodeDoc(raw, 99);
    if (got.state !== 'ok') throw new Error(got.state);
    return encodeDoc({ ...got.doc, format: FORMAT + 1 });
  };
  for (const [bad, fine] of [[2, 1], [1, 2]] as const) {
    it(`24. stops Profile ${bad} alone`, async () => {
      const w = new World();
      const p = await linkedWith(w, 2);
      const cloud = (id: ProfileId) => (id === 2 ? w.account().two : w.account());
      const doc = await newer(cloud(bad).doc!);
      cloud(bad).put(doc);
      play(p.of(fine), 'on');
      play(p.of(bad), 'kept');
      await p.syncNow();
      expect(p.of(bad).status).toEqual({ state: 'stopped', reason: 'newer' });
      saved(p.of(fine));
      expect(cloud(bad).doc).toBe(doc);
      expect(await inDoc(cloud(fine).doc)).toEqual([`h${fine}`, 'on']);
    });
  }
});

describe('25. Profile 1\'s code loaded into Profile 2', () => {
  it('25. asks for Profile 2 alone, and markers of each then follow only its own', async () => {
    const w = new World();
    const p = await linkedWith(w, 2);
    await p.launch(2);
    const code = await exportCode(p.one.storage);
    const first = [w.account().doc, own(p, 'deadhand.meta')];
    applyBundle(p.two.storage, (await readCode(code)).bundle);
    await p.launch();
    asks(p.two, 'moved', ['replace', 'cloud', 'stop']);
    saved(p.one);
    await answer(p, p.two, 'replace');
    expect([w.account().doc, own(p, 'deadhand.meta')]).toEqual(first);
    expect(await inAccount(w)).toEqual([['h1'], ['h1']]);

    const had = p.one.meta.markers;
    expect(p.two.meta.markers).toBe(had);
    play(p.two, 'only2');
    const two = p.two.meta.markers;
    await p.syncNow();
    expect([p.one.meta.markers, words(p.one.meta)]).toEqual([had, ['h1']]);
    w.pass(5);
    play(p.one, 'only1');
    await p.syncNow();
    w.pass(5);
    await p.launch();
    expect([p.two.meta.markers, words(p.two.meta)]).toEqual([two, ['h1', 'only2']]);
    expect(await inAccount(w)).toEqual([['h1', 'only1'], ['h1', 'only2']]);
  });
});

// ---------- 26: the build that is live, on the same account ----------

describe.skipIf(!hasOld)('26. the old build and the new one, turn by turn', () => {
  const second = (w: World, p: Pair) => [own(p, 'deadhand2.'), w.account().two.doc, w.account().two.before];

  it('26. on the same device, as after a rollback: Profile 2 is the same byte for byte after every turn of the old one', async () => {
    const w = new World();
    const p = await linkedWith(w, 2);
    const was = oldDevice(w, p.base);
    const turn = async (what: (d: Device) => Promise<unknown>): Promise<void> => {
      const kept = second(w, p);
      await what(was);
      expect(second(w, p)).toEqual(kept);
      w.pass(5);
    };
    const back = async (): Promise<void> => {
      await p.launch();
      await p.syncNow();
      w.pass(5);
    };
    for (let i = 0; i < 4; i++) {
      await turn(async (d) => { play(d, `old${i}`); await d.go(); });
      await back();
      play(p.one, `new${i}`);
      play(p.two, `two${i}`);
      await back();
      saved(p.one, p.two);
    }
    // Reset on the old build: Profile 1 alone.
    await turn(async (d) => { old.resetProgress(p.base, '1.old', true); d.reload(); await d.go(); });
    await back();
    expect(here(p)).toEqual([[], ['h2', 'two0', 'two1', 'two2', 'two3']]);
    await wipedDoc(w.account().doc);
    // And its "Delete the cloud copy", which knows of two keys.
    await turn(async (d) => { expect(await d.sync.remove()).toBe(true); });
    expect(w.account().doc).toBeNull();
    await back();
    expect(p.clouds.second.on).toBe(false);
    await p.signIn(ANN);
    saved(p.one, p.two);
    expect(await inAccount(w)).toEqual([[], ['h2', 'two0', 'two1', 'two2', 'two3']]);
  });

  it('26. on another device: twenty turns, a run each, and the old one never touches the second document', async () => {
    const w = new World();
    const p = await linkedWith(w, 2);
    const was = oldDevice(w, memory());
    await was.go();
    for (let i = 0; i < 20; i++) {
      w.pass(3);
      const kept = [w.account().two.doc, w.account().two.before];
      play(was, `old${i}`);
      await was.go();
      expect([w.account().two.doc, w.account().two.before]).toEqual(kept);
      w.pass(3);
      await p.launch();
      play(p.one, `new${i}`);
      if (i % 3 === 0) play(p.two, `two${i}`);
      await p.syncNow();
      saved(p.one, p.two);
    }
    await was.go();
    expect(words(was.meta)).toEqual(words(p.one.meta));
    expect(words(was.meta).some((x) => x.startsWith('two') || x === 'h2')).toBe(false);
    expect((await inAccount(w))[1]).toEqual(words(p.two.meta));
  });

  it('26. a reset of Profile 1 on the new build reaches the old one, and leaves Profile 2', async () => {
    const w = new World();
    const p = await linkedWith(w, 2);
    const was = oldDevice(w, memory());
    await was.go();
    w.pass(3);
    const kept = w.account().two.doc;
    await p.reset(1);
    w.pass(3);
    await was.go();
    expect([words(was.meta), words(p.two.meta), w.account().two.doc]).toEqual([[], ['h2'], kept]);
  });
});

// ---------- 27 and 28 ----------

describe('27. two tabs on one device, one on each profile', () => {
  it('27. no document goes up under the wrong key, and neither is left waiting', async () => {
    const w = new World();
    const a = await linkedWith(w, 2);
    const b = new Pair(w, 'tab', a.base);
    await b.launch(2);
    await a.launch(1);
    for (let i = 0; i < 6; i++) {
      w.pass(3);
      play(a.one, `one${i}`);
      play(b.two, `two${i}`);
      a.two.store.slow = b.two.store.slow = i % 3;
      await Promise.all([a.syncNow(), b.syncNow()]);
      await a.tick();
      await b.tick();
    }
    w.pass(5);
    await a.syncNow();
    await b.syncNow();
    const of = (x: string) => x.startsWith('one') || x === 'h1';
    for (const raw of w.account().past.slice(1)) expect((await inDoc(raw) as Words).every(of)).toBe(true);
    for (const raw of w.account().two.past.slice(1)) expect((await inDoc(raw) as Words).some(of)).toBe(false);
    expect((await inAccount(w)).map((x) => x!.length)).toEqual([7, 7]);
    saved(a.one, a.two, b.one, b.two);
    expect([a.base.getItem('deadhand.sync.lease'), a.base.getItem('deadhand2.sync.lease')]).toEqual([null, null]);
  });
});

describe('28. what it costs', () => {
  it('28. coming back costs the open profile\'s two requests, a minute idle and the picker cost none', async () => {
    const w = new World();
    const p = await linkedWith(w, 2);
    for (const [open, mark] of [[1, ''], [2, '.2']] as const) {
      p.calls.length = 0;
      await p.launch(open);
      expect([...p.calls].sort()).toEqual(['read', 'read.2', 'who', 'who.2']);
      expect(p.calls.slice(0, 2)).toEqual([`who${mark}`, `read${mark}`]);
      p.calls.length = 0;
      await p.back();
      expect(p.calls).toEqual([`who${mark}`, `read${mark}`]);
      p.calls.length = 0;
      await p.tick();
      await p.tick();
      expect([summarise(p.base, 1).runs, summarise(p.base, 2).runs, p.calls]).toEqual([1, 1, []]);
    }
  });
});
