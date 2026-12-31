// "Reset progress" with cloud save: the clean save wins over every device, however late or far behind, and nothing from
// before it is ever seen again. What is played afterwards is kept.
import { describe, expect, it } from 'vitest';
import { encodeDoc, hash } from '../src/cloud/doc';
import { keyOf, sideOf } from '../src/cloud/side';
import { STATE_KEY } from '../src/cloud/sync';
import { resetBarred } from '../src/run/reset';
import { loadMeta } from '../src/run/save';
import { applyBundle, BEFORE, exportCode, readCode } from '../src/run/transfer';
import { readNotes } from '../src/run/upgrade';
import { Cloud, Device, memory, shelf, World } from './cloud-kit';

/** Left in everything played before the reset. */
const OLD = 'OLDPROGRESS';

/** Runs, markers and a word that can be looked for. */
function career(d: Device, word = OLD, runs = 2): Device {
  for (let i = 0; i < runs; i++) {
    d.startRun();
    d.playRoom();
    d.playRoom();
    d.abandon();
  }
  d.change((m) => { m.seenVices = [...m.seenVices, `${word}-${d.name}`]; });
  return d;
}
async function linked(): Promise<{ w: World; a: Device; b: Device }> {
  const w = new World();
  const a = career(w.device('a'));
  await a.go();
  const b = w.device('b');
  await b.go();
  w.pass(5);
  return { w, a, b };
}
const text = (d: Device): string => JSON.stringify(d.storage.all());
const docText = async (raw: string | null): Promise<string> => {
  if (raw === null) return '';
  const zlib = await import('node:zlib');
  return zlib.gunzipSync(Buffer.from(raw, 'base64')).toString();
};
const cloudText = async (c: Cloud): Promise<string> => (await docText(c.doc)) + (await docText(c.before));
/** Nothing from before is anywhere: on these devices, in the cloud or in its second copy. */
async function gone(devices: Device[], word = OLD): Promise<void> {
  for (const d of devices) {
    expect(text(d), d.name).not.toContain(word);
    expect(await cloudText(d.store.cloud), 'the cloud').not.toContain(word);
  }
}
const content = (d: Device): string => keyOf(sideOf(d.progress(), 0));
async function same(...devices: Device[]): Promise<void> {
  for (const d of devices) expect(content(d), d.name).toBe(content(devices[0]!));
  expect(keyOf(sideOf((await devices[0]!.doc())!.bundle, 0))).toBe(content(devices[0]!));
}
const told = (d: Device): string[] => readNotes(d.storage.getItem('deadhand.notes')).filter((n) => n.id.startsWith('wiped:')).map((n) => n.text);
const writes = (d: Device): number => d.store.calls.filter((c) => c === 'write').length;
const saved = (d: Device): void => expect(d.status.state, `${d.name} ${JSON.stringify(d.status)}`).toBe('saved');
/** A round or two each, until everyone has nothing left to say. */
async function quiet(w: World, ...devices: Device[]): Promise<void> {
  for (let pass = 0; pass < 3; pass++) {
    for (const d of devices) {
      Object.assign(d.store, { offline: false, stale: 0, slow: 0 });
      d.playing = false;
      w.pass(3);
      await d.go();
      saved(d);
    }
  }
}

describe('two devices', () => {
  it('a reset replaces the cloud copy and its second copy, and the other device is told once and keeps nothing', async () => {
    const { w, a, b } = await linked();
    // A second copy and an Undo copy to be got rid of.
    a.store.cloud.before = a.store.cloud.doc;
    b.storage.setItem(BEFORE, JSON.stringify(b.progress()));
    a.reset();
    const before = writes(a);
    await a.go('launch');
    saved(a);
    expect(writes(a)).toBe(before + 1);
    expect((await a.doc())!.epoch).toBeGreaterThan(1000);
    expect([a.meta.runs, a.meta.markers]).toEqual([0, 0]);
    expect(told(a)).toEqual([]);
    w.pass(3);
    await b.go('launch');
    saved(b);
    expect([b.meta.runs, b.meta.wins, b.meta.markers, b.meta.ended]).toEqual([0, 0, 0, undefined]);
    expect(b.storage.getItem(BEFORE)).toBeNull();
    expect(told(b)).toEqual(['Your progress was reset on another device.']);
    await gone([a, b]);
    await same(a, b);
    await quiet(w, a, b);
    expect(told(b)).toHaveLength(1);
  });

  it('wins over a device that was offline with progress not yet sent', async () => {
    const { w, a, b } = await linked();
    b.store.offline = true;
    career(b, OLD, 3);
    b.playRoom();
    await b.go();
    a.reset();
    await a.go();
    await quiet(w, b, a);
    expect([b.meta.runs, b.run]).toEqual([0, null]);
    await gone([a, b]);
  });

  it('offline: wiped at once, remembered, and sent before anything is merged; what is played meanwhile goes up on top', async () => {
    const { w, a, b } = await linked();
    a.store.offline = true;
    a.reset();
    expect(a.meta.runs).toBe(0);
    await a.go('launch');
    expect(a.status).toEqual({ state: 'waiting', reason: 'offline' });
    // The other device carries on with the old save meanwhile.
    career(b, OLD, 1);
    await b.go();
    career(a, 'NEW', 1);
    // Closed and opened again, still to be sent.
    a.reload();
    a.store.offline = false;
    w.pass(60);
    await a.go('launch');
    saved(a);
    expect(a.meta.runs).toBe(1);
    await quiet(w, b, a);
    expect(b.meta.runs).toBe(1);
    expect(b.meta.seenVices).toContain('NEW-a');
    await gone([a, b]);
    await same(a, b);
  });

  for (const lost of ['loseReply', 'loseWrite'] as const) {
    it(`survives a ${lost === 'loseReply' ? 'reply' : 'write'} that is lost`, async () => {
      const { w, a, b } = await linked();
      a.reset();
      a.store[lost] = true;
      await a.go();
      a.store[lost] = false;
      w.pass(3);
      // The other device goes on with what it finds, and plays.
      await b.go();
      career(b, 'NEW', 1);
      w.pass(3);
      await b.go();
      a.reload();
      await quiet(w, a, b);
      await gone([a, b]);
      await same(a, b);
      // Played on the reset save, or before the reset had arrived: kept in the one case only.
      expect(a.meta.runs).toBe(lost === 'loseReply' ? 1 : 0);
    });
  }

  it('two resetting at once end with one clean save', async () => {
    const { w, a, b } = await linked();
    a.store.offline = b.store.offline = true;
    a.reset();
    b.reset();
    await a.go();
    await b.go();
    await quiet(w, a, b);
    expect(a.meta.runs + b.meta.runs).toBe(0);
    await gone([a, b]);
    await same(a, b);
  });

  it('two at once, both online', async () => {
    const { w, a, b } = await linked();
    a.reset();
    b.reset();
    a.store.slow = 2;
    await Promise.all([a.go(), b.go()]);
    await quiet(w, a, b);
    await gone([a, b]);
    await same(a, b);
  });

  it('racing an upload from a device that had not heard of it', async () => {
    for (const slow of [0, 1, 2, 3, 5, 8]) {
      const { w, a, b } = await linked();
      career(b, OLD, 1);
      a.reset();
      b.store.slow = slow;
      a.store.slow = 2;
      await Promise.all([b.go(), a.go()]);
      await quiet(w, b, a);
      expect([a.meta.runs, b.meta.runs], `slow ${slow}`).toEqual([0, 0]);
      await gone([a, b]);
      await same(a, b);
    }
  });

  it('a late write of the old save is replaced, not merged, and what was played since the reset stands', async () => {
    const { w, a, b } = await linked();
    const old = a.store.cloud.doc!;
    a.reset();
    await a.go();
    career(a, 'NEW', 1);
    w.pass(3);
    await a.go();
    a.store.cloud.put(old);
    w.pass(3);
    await a.go();
    saved(a);
    expect(a.meta.runs).toBe(1);
    await quiet(w, b, a);
    await gone([a, b]);
    await same(a, b);
  });

  it('waits for the title on a device in a run, then takes the run with it', async () => {
    const { w, a, b } = await linked();
    b.playRoom();
    b.playing = true;
    a.reset();
    await a.go();
    w.pass(3);
    await b.go('launch');
    expect(b.status).toEqual({ state: 'waiting', reason: 'play' });
    expect(b.meta.runs).toBe(2);
    b.playing = false;
    await b.sync.tick();
    saved(b);
    expect([b.meta.runs, b.run]).toEqual([0, null]);
    await gone([a, b]);
  });

  it('wins over a save moved to the other device before it heard', async () => {
    const { w, a, b } = await linked();
    const { bundle } = await readCode(await exportCode(a.storage));
    a.reset();
    await a.go();
    applyBundle(b.storage, bundle);
    w.pass(3);
    await b.go();
    saved(b);
    expect(b.question).toBeNull();
    expect(b.meta.runs).toBe(0);
    await gone([a, b]);
  });

  it('can be undone on purpose with a code made beforehand, and then reaches the others as any replacement does', async () => {
    const { w, a, b } = await linked();
    const { bundle } = await readCode(await exportCode(a.storage));
    a.reset();
    await a.go();
    await quiet(w, b, a);
    applyBundle(a.storage, bundle);
    a.reload();
    await a.go();
    expect(a.question?.kind).toBe('moved');
    await a.answer('replace');
    await quiet(w, b, a);
    expect(b.meta.runs).toBe(2);
    await same(a, b);
  });

  it('a third device that joins later gets the clean save, and the mark with it', async () => {
    const { w, a, b } = await linked();
    a.reset();
    await a.go();
    const c = w.device('c');
    await c.go();
    saved(c);
    expect(c.meta.runs).toBe(0);
    expect(told(c)).toEqual([]);
    career(c, 'NEW', 1);
    await quiet(w, c, b, a);
    await same(a, b, c);
    expect(b.meta.runs).toBe(1);
    await gone([a, b, c]);
  });

  it('erases the copies each upgrade kept, on the other device too', async () => {
    const { w, a, b } = await linked();
    for (const k of ['deadhand.before.v3', 'deadhand.meta.v1', 'deadhand.meta.v2']) b.storage.setItem(k, JSON.stringify(b.progress()));
    a.reset();
    await quiet(w, a, b);
    await gone([a, b]);
  });
});

describe('a reset while not syncing', () => {
  for (const how of ['signed out', 'turned off'] as const) {
    it(`${how}: the cloud copy waits, and goes when this account is back, whatever was added to it`, async () => {
      const { w, a, b } = await linked();
      if (how === 'signed out') { a.sync.signedOut(); a.store.signedOut = true; }
      else a.sync.stop();
      a.reset();
      const doc = a.store.cloud.doc;
      w.pass(3);
      await a.sync.sync('launch');
      await a.sync.tick();
      // Turned off, nothing is sent. A session that has really ended is asked for again before anything is.
      if (how === 'turned off') expect(a.store.cloud.doc).toBe(doc);
      career(b, OLD, 1);
      await b.go();
      w.pass(60 * 24 * 30);
      expect(await docText(a.store.cloud.doc)).toContain(OLD);
      a.store.signedOut = false;
      await a.sync.start();
      saved(a);
      expect(a.question).toBeNull();
      expect(a.meta.runs).toBe(0);
      await quiet(w, b, a);
      expect(b.meta.runs).toBe(0);
      await gone([a, b]);
    });
  }

  it('a different account is never wiped by it, and the first is erased when it comes back', async () => {
    const { w, a, b } = await linked();
    // Bob has a career of his own.
    const c = w.device('c');
    c.store.account = { id: 'bob', name: 'Bob', guest: false };
    career(c, 'BOB', 3);
    await c.go();
    const bob = c.store.cloud.doc;
    a.sync.signedOut();
    a.reset();
    a.store.account = c.store.account;
    await a.sync.start();
    expect(a.question?.kind).toBe('account');
    expect(c.store.cloud.doc).toBe(bob);
    await a.answer('theirs');
    saved(a);
    expect(a.meta.runs).toBe(3);
    expect(c.store.cloud.doc).toBe(bob);
    // Ann's copy still stands, and is erased before anything is asked about it.
    expect(await docText(b.store.cloud.doc)).toContain(OLD);
    a.store.account = b.store.account;
    w.pass(3);
    await a.go('button');
    expect(await cloudText(b.store.cloud)).not.toContain(OLD);
    expect(a.question?.kind).toBe('account');
    await a.answer('theirs');
    saved(a);
    expect(a.meta.runs).toBe(0);
    await quiet(w, b);
    expect(b.meta.runs).toBe(0);
    await gone([a, b]);
    expect(c.store.cloud.doc).toBe(bob);
  });

  it('with a question still open: the answer no longer matters, and the account is erased', async () => {
    const w = new World();
    await career(w.device('a')).go();
    const b = career(w.device('b'), OLD, 1);
    await b.go();
    expect(b.question?.kind).toBe('first');
    b.reset();
    await b.go('launch');
    saved(b);
    expect(b.meta.runs).toBe(0);
    await gone([b]);
  });
});

describe('around the edges', () => {
  it('a second tab of this device: a round of its own under way leaves off', async () => {
    for (const slow of [1, 2, 3, 6]) {
      const { w, a } = await linked();
      const tab = w.tab(a, 'a2');
      career(a, OLD, 1);
      w.pass(3);
      tab.store.slow = slow;
      const going = tab.go();
      await new Promise((r) => setTimeout(r, 0));
      a.reset();
      await going;
      tab.store.slow = 0;
      await quiet(w, a, tab);
      expect(a.meta.runs, `slow ${slow}`).toBe(0);
      await gone([a, tab]);
    }
  });

  it('a copy of the browser made before the reset went up keeps what it played since', async () => {
    const { w, a, b } = await linked();
    a.store.offline = true;
    a.reset();
    const twin = new Device(w, 'twin', 0, memory(a.storage.all()));
    twin.reload();
    career(twin, 'TWIN', 1);
    a.store.offline = false;
    w.pass(3);
    await a.go();
    await quiet(w, twin, a, b);
    expect(b.meta.seenVices).toContain('TWIN-twin');
    await gone([a, b, twin]);
  });

  for (const how of ['cut short', 'gone'] as const) {
    it(`over a cloud copy that is ${how}, it goes up so that those which have it merge with it`, async () => {
      const { w, a, b } = await linked();
      a.reset();
      // It arrives, and this device is not told so.
      a.store.loseReply = true;
      await a.go();
      a.store.loseReply = false;
      w.pass(3);
      await b.go();
      expect(b.meta.runs).toBe(0);
      career(b, 'THEIRS', 1);
      await b.go('button');
      career(a, 'MINE', 1);
      // Nothing can be read there when this one next gets through.
      a.store.cloud.put(how === 'gone' ? null : a.store.cloud.doc!.slice(0, 40));
      w.pass(3);
      await a.go('button');
      career(b, 'THEIRS', 1);
      w.pass(3);
      await quiet(w, b, a);
      await gone([a, b]);
      await same(a, b);
      expect(a.meta.seenVices).toEqual(expect.arrayContaining(['MINE-a', 'THEIRS-b']));
    });
  }

  it('an older build in another tab, saving the state without what it does not know, still sends the reset', async () => {
    const { w, a, b } = await linked();
    a.store.offline = true;
    a.reset();
    const st = JSON.parse(a.storage.getItem(STATE_KEY)!) as Record<string, unknown>;
    delete st.owed;
    delete st.resets;
    a.storage.setItem(STATE_KEY, JSON.stringify(st));
    a.store.offline = false;
    w.pass(3);
    await a.go('launch');
    await quiet(w, a, b);
    expect(b.meta.runs).toBe(0);
    await gone([a, b]);
  });

  it('drops the Undo copy that an older build kept of the old save, once this build sees it', async () => {
    const { w, a, b } = await linked();
    const old = b.progress();
    a.reset();
    await a.go();
    w.pass(3);
    await b.go();
    // As that build leaves it: the old save kept, and its own word about the replacement.
    b.storage.setItem(BEFORE, JSON.stringify(old));
    b.storage.setItem('deadhand.notes', JSON.stringify([{ id: `epoch:${(await a.doc())!.epoch}`, local: true, text: 'Replaced.' }]));
    const st = JSON.parse(b.storage.getItem(STATE_KEY)!) as Record<string, unknown>;
    b.storage.setItem(STATE_KEY, JSON.stringify({ ...st, moved: hash(JSON.stringify(old)) }));
    w.pass(3);
    await b.go('launch');
    saved(b);
    expect(b.question).toBeNull();
    expect(b.storage.getItem(BEFORE)).toBeNull();
    expect(readNotes(b.storage.getItem('deadhand.notes'))[0]!.text).toBe('Your progress was reset on another device.');
    await gone([b]);
  });

  it('is not offered over a cloud copy from a newer version', async () => {
    const { w, a } = await linked();
    a.store.cloud.put(await encodeDoc({ ...(await a.doc())!, schema: 99 }));
    w.pass(3);
    await a.go('launch');
    expect(a.status).toEqual({ state: 'stopped', reason: 'newer' });
    expect(resetBarred(a.storage)).toBe(true);
  });

  it('nothing of it is in a save that was never linked', () => {
    const a = career(new World().device('a'));
    a.reset();
    expect(loadMeta(a.storage).runs).toBe(0);
    expect(a.storage.getItem(STATE_KEY)).toBeNull();
    expect(a.store.calls).toEqual([]);
    expect(loadMeta(shelf(a.progress())).markers).toBe(0);
  });
});
