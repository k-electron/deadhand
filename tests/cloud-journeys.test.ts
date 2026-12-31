// The journeys of the save audit (section 5) and the rows of the first-link table in docs/CLOUD-SAVES.md, one test each.
import { describe, expect, it } from 'vitest';
import { encodeDoc } from '../src/cloud/doc';
import { keyOf, sideOf } from '../src/cloud/side';
import { LEASE_KEY, STATE_KEY } from '../src/cloud/sync';
import { loadMeta, loadRun } from '../src/run/save';
import { applyBundle, BEFORE, exportCode, readCode, undoMove } from '../src/run/transfer';
import { readNotes } from '../src/run/upgrade';
import { audit, Device, shelf, World } from './cloud-kit';

/** A career with something to lose: finished runs, markers, a purchase if it can be afforded. */
function career(d: Device, runs = 2): Device {
  for (let i = 0; i < runs; i++) {
    d.startRun();
    d.playRoom();
    d.playRoom();
    d.abandon();
  }
  return d;
}
/** Two devices on one cloud copy. */
async function linked(w = new World()): Promise<{ w: World; a: Device; b: Device }> {
  const a = career(w.device('a'));
  await a.go();
  const b = w.device('b');
  await b.go();
  w.pass(5);
  return { w, a, b };
}
const cloudOf = (d: Device) => d.store.cloud;
const notes = (d: Device): string[] => readNotes(d.storage.getItem('deadhand.notes')).map((n) => n.id);
const saved = (d: Device): void => expect(d.status.state, JSON.stringify(d.status)).toBe('saved');
const asked = (d: Device, kind: string): void => {
  expect(d.status.state, JSON.stringify(d.status)).toBe('ask');
  expect(d.question!.kind).toBe(kind);
};
const writes = (d: Device): number => d.store.calls.filter((c) => c === 'write').length;
/** Takes turns until both have nothing left to say. */
async function both(w: World, a: Device, b: Device): Promise<void> {
  for (const d of [a, b, a]) {
    w.pass(3);
    await d.go();
    saved(d);
  }
  expect(keyOf(sideOf(b.progress(), 0))).toEqual(keyOf(sideOf(a.progress(), 0)));
}

describe('the first link, row by row', () => {
  it('progress here, nothing in the cloud: upload', async () => {
    const a = career(new World().device('a'));
    const mine = a.progress();
    await a.go();
    saved(a);
    expect(loadMeta(shelf((await a.doc())!.bundle)).runs).toBe(2);
    expect(a.progress()).toEqual(mine);
  });

  it('nothing here, progress in the cloud: take it', async () => {
    const w = new World();
    await career(w.device('a')).go();
    const b = w.device('b');
    await b.go();
    saved(b);
    expect(b.meta.runs).toBe(2);
    expect(writes(b)).toBe(0);
  });

  it('only the tutorial or less here: take the cloud, keeping what was explained and met', async () => {
    const w = new World();
    const a = career(w.device('a'));
    await a.go();
    const b = w.device('b');
    b.change((m) => { m.seenVices = ['greed' as never]; });
    b.storage.setItem('deadhand.learned', JSON.stringify(['dash']));
    await b.go();
    expect(b.question).toBeNull();
    saved(b);
    expect(b.meta.runs).toBe(2);
    expect(b.meta.markers).toBe(a.meta.markers);
    expect(b.meta.seenVices).toContain('greed');
    expect(b.storage.getItem('deadhand.learned')).toContain('dash');
  });

  it('progress on both: ask, and change nothing until answered', async () => {
    const w = new World();
    const a = career(w.device('a'), 3);
    await a.go();
    const b = career(w.device('b'), 1);
    const [mine, theirs] = [b.progress(), cloudOf(a).doc];
    await b.go();
    asked(b, 'first');
    expect(b.question!.here.runs).toBe(1);
    expect(b.question!.cloud!.runs).toBe(3);
    await b.go('launch');
    expect(b.progress()).toEqual(mine);
    expect(cloudOf(a).doc).toBe(theirs);
  });

  it('a damaged cloud copy: change nothing and say so', async () => {
    const w = new World();
    const a = career(w.device('a'));
    cloudOf(a).put('not a save');
    const mine = a.progress();
    await a.go();
    asked(a, 'damaged');
    expect(a.question!.choices).toEqual(['replace', 'stop']);
    expect(a.progress()).toEqual(mine);
    expect(cloudOf(a).doc).toBe('not a save');
  });

  it('a newer cloud copy: change nothing and say so', async () => {
    const w = new World();
    const a = career(w.device('a'));
    await a.go();
    const newer = await encodeDoc({ ...(await a.doc())!, schema: 99 });
    const b = career(w.device('b'));
    cloudOf(a).put(newer);
    const mine = b.progress();
    await b.go();
    expect(b.status).toEqual({ state: 'stopped', reason: 'newer' });
    expect(b.progress()).toEqual(mine);
    expect(cloudOf(a).doc).toBe(newer);
  });
});

describe('the audit journeys', () => {
  it('journey 1: first link to an empty cloud does not treat it as a wipe', async () => {
    const a = career(new World().device('a'));
    const mine = a.progress();
    await a.go();
    expect(a.progress()).toEqual(mine);
    expect((await a.doc())!.epoch).toBe(1);
    expect((await a.doc())!.career).toBeTruthy();
    expect(cloudOf(a).before).toBeNull();
  });

  for (const choice of ['here', 'cloud'] as const) {
    it(`journey 2: first link with progress on both, keeping the one ${choice}`, async () => {
      const w = new World();
      const a = career(w.device('a'), 3);
      a.change((m) => { m.contracts = ['first-blood' as never]; });
      await a.go();
      const b = career(w.device('b'), 1);
      const kept = choice === 'here' ? b.meta : a.meta;
      const other = choice === 'here' ? a.meta : b.meta;
      await b.go();
      await b.answer(choice);
      saved(b);
      // Never the sum, never the larger of the two: the chosen career's markers and counts.
      expect([b.meta.markers, b.meta.runs]).toEqual([kept.markers, kept.runs]);
      expect(b.meta.contracts).toContain('first-blood');
      const put = loadMeta(shelf(JSON.parse(b.storage.getItem(BEFORE)!) as Record<string, string>));
      expect([put.markers, put.runs]).toEqual([other.markers, other.runs]);
      await a.go();
      expect([a.meta.markers, a.meta.runs]).toEqual([kept.markers, kept.runs]);
    });
  }

  it('journey 3: a new device takes the cloud and keeps its own settings', async () => {
    const w = new World();
    await career(w.device('a')).go();
    const b = w.device('b');
    b.storage.setItem('deadhand.settings', '{"volume":0.2}');
    await b.go();
    expect(b.question).toBeNull();
    expect(b.meta.runs).toBe(2);
    expect(b.storage.getItem('deadhand.settings')).toBe('{"volume":0.2}');
    expect((await b.doc())!.bundle['deadhand.settings']).toBeUndefined();
  });

  it('journey 4: a new device with a little tutorial is not asked, one with a first run in progress is', async () => {
    const w = new World();
    await career(w.device('a')).go();
    const little = w.device('b');
    little.change((m) => { m.drink = 'gin'; });
    await little.go();
    expect(little.question).toBeNull();
    expect(little.meta.runs).toBe(2);
    const started = w.device('c');
    started.playRoom();
    started.playRoom();
    await started.go();
    asked(started, 'first');
    expect(started.run).not.toBeNull();
  });

  it('journey 5: both offline, then online: each deed is counted once', async () => {
    const { w, a, b } = await linked();
    a.store.offline = b.store.offline = true;
    career(a, 3);
    career(b, 2);
    a.buy('nest_egg');
    b.buy('thick_hide');
    a.store.offline = b.store.offline = false;
    await both(w, a, b);
    expect(a.meta.runs).toBe(7);
    audit(w, a);
  });

  it('journey 6: the same run played on both keeps the one further on', async () => {
    const { w, a, b } = await linked();
    a.playRoom();
    await a.go();
    await b.go();
    expect(b.run!.id).toBe(a.run!.id);
    w.pass(3);
    a.playRoom();
    a.playRoom();
    b.playRoom();
    await both(w, a, b);
    expect(b.run!.visited.length).toBe(3);
    audit(w, b);
  });

  it('journey 7: different runs on each: asked, and the other is paid once', async () => {
    const { w, a, b } = await linked();
    a.playRoom();
    a.playRoom();
    b.playRoom();
    await a.go();
    const [mine, theirs] = [b.run!.id, a.run!.id];
    await b.go();
    asked(b, 'runs');
    expect(b.run!.id).toBe(mine);
    await b.answer('here');
    await both(w, b, a);
    expect(a.run!.id).toBe(mine);
    expect(a.meta.ended!.filter((e) => e.id === theirs)).toHaveLength(1);
    expect(notes(a)).toContain(`over:${theirs}`);
    audit(w, a);
  });

  it('journey 8: finished on one, still open on the other: it goes, and says why', async () => {
    const { w, a, b } = await linked();
    a.playRoom();
    await a.go();
    await b.go();
    const id = b.run!.id;
    w.pass(3);
    a.abandon();
    await a.go();
    await b.go();
    saved(b);
    expect(b.run).toBeNull();
    expect(notes(b)).toContain(`over:${id}`);
    b.abandon();
    await both(w, a, b);
    audit(w, b);
  });

  for (const choice of ['theirs', 'bring', 'stop'] as const) {
    it(`journey 9: another account is never merged by itself (${choice})`, async () => {
      const w = new World();
      const a = career(w.device('a'), 3);
      await a.go();
      const c = w.device('c');
      c.store.account = { id: 'bob', name: 'Bob', guest: false };
      career(c, 1);
      await c.go();
      const ann = cloudOf(a).doc;
      const bob = cloudOf(c).doc;
      a.store.account = c.store.account;
      const mine = a.progress();
      await a.go();
      asked(a, 'account');
      expect([a.question!.was, a.question!.now]).toEqual(['Ann', 'Bob']);
      expect(a.progress()).toEqual(mine);
      expect(cloudOf(c).doc).toBe(bob);
      await a.answer(choice);
      expect(w.clouds.get('ann')!.doc).toBe(ann);
      if (choice === 'theirs') {
        expect(a.meta.runs).toBe(1);
        expect(loadMeta(shelf(JSON.parse(a.storage.getItem(BEFORE)!) as Record<string, string>)).runs).toBe(3);
      } else {
        expect(a.progress()).toEqual(mine);
      }
      if (choice === 'bring') expect(loadMeta(shelf((await c.doc())!.bundle)).runs).toBe(3);
      else expect(cloudOf(c).doc).toBe(bob);
      expect(a.status.state).toBe(choice === 'stop' ? 'off' : 'saved');
    });
  }

  it('journey 10: signing out keeps the save, and the same account goes on from where it was', async () => {
    const { w, a, b } = await linked();
    const mine = a.progress();
    a.sync.signedOut();
    expect(a.status).toEqual({ state: 'waiting', reason: 'signed-out' });
    expect(a.progress()).toEqual(mine);
    career(a, 1);
    const calls = a.store.calls.length;
    await a.go('auto');
    await a.sync.tick();
    expect(a.store.calls).toHaveLength(calls);
    w.pass(3);
    await a.go('button');
    saved(a);
    await b.go();
    expect(b.meta.runs).toBe(3);
  });

  it('journey 11: there is no sign-out that removes the save here, and stopping leaves both copies', async () => {
    const { a } = await linked();
    const [mine, doc] = [a.progress(), cloudOf(a).doc];
    a.sync.signedOut();
    a.sync.stop();
    expect(a.progress()).toEqual(mine);
    expect(cloudOf(a).doc).toBe(doc);
  });

  it('journey 12: a cloud copy that has gone is asked about, not silently written again', async () => {
    const { w, a } = await linked();
    const mine = a.progress();
    cloudOf(a).put(null);
    career(a, 1);
    w.pass(3);
    await a.go('auto');
    expect(a.status).toEqual({ state: 'waiting', reason: 'checking' });
    w.pass(2);
    await a.go('auto');
    asked(a, 'gone');
    expect(cloudOf(a).doc).toBeNull();
    expect(a.meta.runs).toBe(3);
    expect(mine).not.toEqual(a.progress());
    await a.answer('upload');
    saved(a);
    expect(loadMeta(shelf((await a.doc())!.bundle)).runs).toBe(3);
  });

  it('journey 13: a cloud copy cut short is never read as blank; replacing it keeps the bad one', async () => {
    const { w, a, b } = await linked();
    const cut = cloudOf(a).doc!.slice(0, 80);
    cloudOf(a).put(cut);
    const mine = b.progress();
    await b.go('launch');
    asked(b, 'damaged');
    expect(b.progress()).toEqual(mine);
    expect(cloudOf(a).doc).toBe(cut);
    await b.answer('replace');
    saved(b);
    expect(cloudOf(a).before).toBe(cut);
    w.pass(3);
    await a.go();
    saved(a);
    expect(a.meta.runs).toBe(2);
  });

  it('journey 14: a cloud copy from a newer build stops the sync and is left alone', async () => {
    const { w, a } = await linked();
    const newer = await encodeDoc({ ...(await a.doc())!, schema: 99 });
    cloudOf(a).put(newer);
    a.playRoom();
    const mine = a.progress();
    await a.go();
    expect(a.status).toEqual({ state: 'stopped', reason: 'newer' });
    w.pass(60);
    await a.go('auto');
    await a.sync.tick();
    expect(cloudOf(a).doc).toBe(newer);
    expect(a.progress()).toEqual(mine);
  });

  // Journeys 15 and 16 need a build with an upgrade step: tests/cloud-upgrade.test.ts.

  it('journey 17: with storage full nothing moves on, and it says so; later nothing is counted twice', async () => {
    const { w, a, b } = await linked();
    career(a, 1);
    career(b, 1);
    await a.go();
    const mine = b.progress();
    b.storage.full = true;
    await b.go();
    expect(b.status).toEqual({ state: 'stopped', reason: 'no-room' });
    expect(b.progress()).toEqual(mine);
    b.storage.full = false;
    await both(w, b, a);
    expect(b.meta.runs).toBe(4);
    audit(w, b);
  });

  it('journey 17: room for small writes but not for the career: the same', async () => {
    const { w, a, b } = await linked();
    career(a, 1);
    career(b, 1);
    await a.go();
    const mine = b.progress();
    // Enough for the lease and the sync's notes, not for a second copy of the career.
    b.storage.quota = b.storage.used() + 200;
    await b.go();
    expect(b.status).toEqual({ state: 'stopped', reason: 'no-room' });
    expect(b.progress()).toEqual(mine);
    b.storage.quota = Infinity;
    await both(w, b, a);
    expect(b.meta.runs).toBe(4);
    audit(w, b);
  });

  it('journey 18: private windows take the cloud each visit and never make a second career', async () => {
    const w = new World();
    const a = career(w.device('a'));
    await a.go();
    const career1 = (await a.doc())!.career;
    for (const name of ['p1', 'p2', 'p3']) {
      const p = w.device(name);
      await p.go();
      expect(p.question).toBeNull();
      expect(p.meta.runs).toBe(2);
    }
    expect((await a.doc())!.career).toBe(career1);
    expect((await a.doc())!.epoch).toBe(1);
  });

  it('journey 19: two tabs: one syncs at a time, and a lease left behind runs out', async () => {
    const { w, a } = await linked();
    const other = w.tab(a, 'a2');
    career(a, 1);
    w.pass(3);
    a.store.slow = 3;
    const n = writes(other);
    await Promise.all([a.go(), other.go()]);
    saved(a);
    expect(other.status).toEqual({ state: 'waiting', reason: 'tab' });
    expect(writes(other)).toBe(n);
    expect(a.storage.getItem(LEASE_KEY)).toBeNull();
    // A tab closed in the middle of a round.
    a.storage.setItem(LEASE_KEY, JSON.stringify({ tab: 'gone', until: a.now() + 60_000 }));
    await other.go();
    expect(other.status).toEqual({ state: 'waiting', reason: 'tab' });
    w.pass(2);
    await other.go();
    saved(other);
  });

  it('journey 20: a save moved here by code while linked is asked about: replace the cloud', async () => {
    const { w, a, b } = await linked();
    const other = career(w.device('x'), 1);
    applyBundle(a.storage, other.progress());
    const [mine, doc] = [a.progress(), cloudOf(a).doc];
    await a.go('auto');
    asked(a, 'moved');
    expect(a.question!.choices).toEqual(['replace', 'cloud', 'stop']);
    expect([a.progress(), cloudOf(a).doc]).toEqual([mine, doc]);
    await a.answer('replace');
    saved(a);
    expect((await a.doc())!.epoch).toBe(2);
    expect(cloudOf(a).before).toBe(doc);
    w.pass(3);
    await b.go();
    expect(b.meta.runs).toBe(1);
    expect(notes(b)).toContain('epoch:2');
    expect(loadMeta(shelf(JSON.parse(b.storage.getItem(BEFORE)!) as Record<string, string>)).runs).toBe(2);
  });

  it('journey 20: ... keep the cloud, or stop', async () => {
    const { w, a } = await linked();
    const other = career(w.device('x'), 1);
    applyBundle(a.storage, other.progress());
    await a.go();
    await a.answer('cloud');
    saved(a);
    expect(a.meta.runs).toBe(2);
    applyBundle(a.storage, other.progress());
    const doc = cloudOf(a).doc;
    await a.go();
    await a.answer('stop');
    expect(a.status).toEqual({ state: 'off' });
    expect(cloudOf(a).doc).toBe(doc);
    expect(a.meta.runs).toBe(1);
    // Turned on again it is a first link, never a delta against the old base.
    await a.go();
    asked(a, 'first');
  });

  it('journey 21: undoing a move is a move too', async () => {
    const { w, a } = await linked();
    applyBundle(a.storage, career(w.device('x'), 1).progress());
    await a.go();
    await a.answer('replace');
    undoMove(a.storage);
    w.pass(3);
    await a.go('auto');
    asked(a, 'moved');
  });

  it('journey 22: a clock a year out, or put back, neither wins nor blocks', async () => {
    const { w, a, b } = await linked();
    b.skew = 400 * 24 * 3600_000;
    a.store.offline = b.store.offline = true;
    career(a, 1);
    career(b, 1);
    a.store.offline = b.store.offline = false;
    await both(w, a, b);
    expect(a.meta.runs).toBe(4);
    audit(w, a);
    // Put back ten days: the two-minute rule and the lease must not wait for the old time to come round.
    a.skew = -10 * 24 * 3600_000;
    career(a, 1);
    const n = writes(a);
    await a.go('auto');
    expect(writes(a)).toBe(n + 1);
    saved(a);
  });

  it('journey 23: an app installed again starts blank and takes the cloud', async () => {
    const { w } = await linked();
    const again = w.device('reinstalled');
    await again.go('launch');
    expect(again.question).toBeNull();
    expect(again.meta.runs).toBe(2);
  });

  it('journey 24: moving to another origin is by code, then an ordinary first link', async () => {
    const w = new World();
    const old = career(w.device('old-site'));
    const code = await exportCode(old.storage);
    const fresh = w.device('puter');
    applyBundle(fresh.storage, (await readCode(code)).bundle);
    await fresh.go();
    saved(fresh);
    expect(loadMeta(shelf((await fresh.doc())!.bundle)).runs).toBe(2);
    // The same code on a third device, with the cloud now full: the two are the same, so nothing to ask.
    const third = w.device('phone');
    applyBundle(third.storage, (await readCode(code)).bundle);
    await third.go();
    expect(third.question).toBeNull();
    expect(third.meta.runs).toBe(2);
  });

  it('journey 25: with the allowance spent play goes on, waits half an hour, and nothing is counted twice', async () => {
    const { w, a, b } = await linked();
    a.store.allowance = 0;
    career(a, 1);
    const mine = a.progress();
    w.pass(3);
    await a.go('auto');
    expect(a.status).toEqual({ state: 'waiting', reason: 'allowance-spent' });
    expect(a.progress()).toEqual(mine);
    a.store.allowance = Infinity;
    const calls = a.store.calls.length;
    w.pass(29);
    await a.go('auto');
    await a.sync.tick();
    expect(a.store.calls).toHaveLength(calls);
    w.pass(2);
    await a.sync.tick();
    saved(a);
    await b.go();
    expect(b.meta.runs).toBe(3);
    audit(w, b);
  });

  it('journey 26: the write arrives and the reply is lost: not added twice', async () => {
    const { w, a, b } = await linked();
    career(a, 1);
    a.store.loseReply = true;
    w.pass(3);
    await a.go();
    expect(a.status).toEqual({ state: 'waiting', reason: 'offline' });
    a.store.loseReply = false;
    career(a, 1);
    await both(w, a, b);
    expect(a.meta.runs).toBe(4);
    audit(w, a);
  });

  it('journey 27: weeks offline on both, sixty runs: every one counted once', async () => {
    const { w, a, b } = await linked();
    career(a, 30);
    career(b, 30);
    await both(w, a, b);
    expect(a.meta.runs).toBe(62);
    audit(w, a);
  });

  it('journey 28: site data cleared: the sync memory goes with the save, and the cloud fills both', async () => {
    const { a } = await linked();
    a.storage.clear();
    await a.go('launch');
    expect(a.storage.getItem(STATE_KEY)).not.toBeNull();
    expect(a.meta.runs).toBe(2);
    expect(a.question).toBeNull();
  });

  it('journey 29: a wipe while linked replaces the cloud copy and reaches the other device, with the old one kept', async () => {
    const { w, a, b } = await linked();
    const doc = cloudOf(a).doc;
    for (const k of Object.keys(a.progress())) a.storage.removeItem(k);
    a.storage.removeItem('deadhand.meta.bak');
    a.sync.wiped();
    w.pass(3);
    await a.go('auto');
    saved(a);
    expect(a.meta.runs).toBe(0);
    expect((await a.doc())!.epoch).toBe(2);
    expect(cloudOf(a).before).toBe(doc);
    await b.go();
    expect(b.meta.runs).toBe(0);
    expect(notes(b)).toContain('epoch:2');
    expect(loadMeta(shelf(JSON.parse(b.storage.getItem(BEFORE)!) as Record<string, string>)).runs).toBe(2);
  });
});

describe('when it runs', () => {
  it('does nothing at all until turned on', async () => {
    const a = career(new World().device('a'));
    const all = a.storage.all();
    for (const why of ['launch', 'auto', 'button'] as const) await a.sync.sync(why);
    await a.sync.tick();
    a.sync.wiped();
    a.sync.signedOut();
    expect(a.status).toEqual({ state: 'off' });
    expect(a.store.calls).toEqual([]);
    expect(a.storage.all()).toEqual(all);
  });

  it('writes at most once in two minutes by itself, and at once when asked', async () => {
    const { w, a } = await linked();
    const n = writes(a);
    career(a, 1);
    await a.go('auto');
    expect(writes(a)).toBe(n + 1);
    career(a, 1);
    for (const why of ['auto', 'launch'] as const) await a.go(why);
    expect(writes(a)).toBe(n + 1);
    expect(a.status).toEqual({ state: 'waiting', reason: 'later' });
    w.pass(2);
    await a.sync.tick();
    expect(writes(a)).toBe(n + 2);
    career(a, 1);
    await a.go('button');
    expect(writes(a)).toBe(n + 3);
  });

  it('waits longer after each failure: one minute, five, then half an hour', async () => {
    const { w, a } = await linked();
    a.store.offline = true;
    career(a, 1);
    w.pass(3);
    await a.go('auto');
    for (const minutes of [1, 5, 30, 30]) {
      const calls = a.store.calls.length;
      w.pass(minutes - 0.5);
      await a.sync.tick();
      expect(a.store.calls, `before ${minutes}`).toHaveLength(calls);
      w.pass(1);
      await a.sync.tick();
      expect(a.store.calls.length, `after ${minutes}`).toBeGreaterThan(calls);
    }
    // Coming back into view tries at once, and so does the button.
    a.store.offline = false;
    await a.go('button');
    saved(a);
  });

  it('keeps off the network in a fight, and off the save during a run', async () => {
    const { w, a, b } = await linked();
    b.fighting = true;
    const calls = b.store.calls.length;
    await b.go('launch');
    expect(b.store.calls).toHaveLength(calls);
    b.fighting = false;
    career(a, 1);
    w.pass(3);
    await a.go();
    b.playing = true;
    const mine = b.progress();
    await b.sync.tick();
    expect(b.status).toEqual({ state: 'waiting', reason: 'play' });
    expect(b.progress()).toEqual(mine);
    expect(b.applied).toBe(1);
    b.playing = false;
    await b.sync.tick();
    saved(b);
    expect(b.applied).toBe(2);
    expect(b.meta.runs).toBe(3);
  });

  it('uploads this device\'s own progress from the middle of a run', async () => {
    const { w, a } = await linked();
    a.playing = true;
    a.playRoom();
    w.pass(3);
    await a.go('auto');
    saved(a);
    expect(loadRun(shelf((await a.doc())!.bundle))!.id).toBe(a.run!.id);
  });

  it('can be stopped, and the cloud copy deleted; another device is told rather than writing it back', async () => {
    const { w, a, b } = await linked();
    a.sync.stop();
    expect(a.status).toEqual({ state: 'off' });
    const calls = a.store.calls.length;
    await a.go('button');
    saved(a);
    expect(a.store.calls.length).toBeGreaterThan(calls);
    const mine = a.progress();
    a.store.offline = true;
    expect(await a.sync.remove()).toBe(false);
    expect(a.sync.on).toBe(true);
    expect(cloudOf(a).doc).not.toBeNull();
    a.store.offline = false;
    expect(await a.sync.remove()).toBe(true);
    expect([a.status.state, cloudOf(a).doc, cloudOf(a).before, a.storage.getItem(STATE_KEY)]).toEqual(['off', null, null, null]);
    expect(a.progress()).toEqual(mine);
    w.pass(3);
    await b.go('launch');
    expect(b.status).toEqual({ state: 'waiting', reason: 'checking' });
    w.pass(2);
    await b.go('launch');
    asked(b, 'gone');
    await b.answer('stop');
    expect(cloudOf(a).doc).toBeNull();
  });

  it('merges a read older than everything remembered, rather than calling it a first link', async () => {
    const { w, a, b } = await linked();
    for (let i = 0; i < 4; i++) {
      career(b, 1);
      w.pass(3);
      await b.go();
      await a.go('launch');
    }
    // The very first copy comes back, while this device has something new of its own.
    a.store.stale = cloudOf(a).past.length - 2;
    career(a, 1);
    w.pass(3);
    await a.go();
    expect(a.question).toBeNull();
    saved(a);
    a.store.stale = 0;
    expect(a.meta.runs).toBe(7);
    await both(w, a, b);
    audit(w, a);
  });

  it('asks again if either side has moved since the question was put', async () => {
    const { w, a, b } = await linked();
    a.playRoom();
    b.playRoom();
    await a.go();
    await b.go();
    const stale = b.question!;
    w.pass(3);
    a.playRoom();
    await a.go();
    const mine = b.progress();
    await stale.answer('here');
    asked(b, 'runs');
    expect(b.progress()).toEqual(mine);
  });
});
