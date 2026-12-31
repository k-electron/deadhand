// Putting progress in place, cut off at every change to storage: the page closing, or storage filling up. What is there
// at the next start is the old save or the new one, whole; nothing is asked that the player did not cause; and no half
// of anything is ever uploaded.
import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/run/transfer', async (original) => {
  const zlib = await import('node:zlib');
  return {
    ...(await original<typeof import('../src/run/transfer')>()),
    pipe: async (bytes: Uint8Array, through: unknown) =>
      new Uint8Array(through instanceof CompressionStream ? zlib.gzipSync(bytes, { level: 1 }) : zlib.gunzipSync(bytes)),
  };
});

import type { Choice } from '../src/cloud/sync';
import { applyBundle, undoMove } from '../src/run/transfer';
import { upgradeStored } from '../src/run/upgrade';
import { cut, everywhere, freeze, held, thaw, type Act, Device, World } from './cloud-kit';

function career(d: Device, runs = 2): Device {
  for (let i = 0; i < runs; i++) {
    d.startRun();
    d.playRoom();
    d.playRoom();
    d.abandon();
  }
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

const launch: Act = (d) => d.go('launch');
const answering = (choice: Choice): { prepare: Act; act: Act } => ({
  prepare: (d) => d.go('launch'),
  act: (d) => d.answer(choice),
});

describe('cut off while progress is put in place', () => {
  it('taking a newer cloud copy', async () => {
    const { w, a, b } = await linked();
    career(a, 1);
    a.buy('nest_egg');
    await a.go();
    w.pass(3);
    await everywhere(freeze(w, b), launch);
  });

  it('merging two that both moved on', async () => {
    const { w, a, b } = await linked();
    career(a, 1);
    career(b, 1);
    await a.go();
    w.pass(3);
    await everywhere(freeze(w, b), launch);
  });

  for (const choice of ['here', 'cloud'] as const) {
    it(`a first link answered "${choice}"`, async () => {
      const w = new World();
      const a = career(w.device('a'), 3);
      await a.go();
      const b = career(w.device('b'), 1);
      b.sync.stop();
      await b.go();
      const { prepare, act } = answering(choice);
      await everywhere(freeze(w, b), act, { prepare });
    });

    it(`two runs answered "${choice}"`, async () => {
      const { w, a, b } = await linked();
      a.playRoom();
      a.playRoom();
      b.playRoom();
      await a.go();
      w.pass(3);
      const { prepare, act } = answering(choice);
      await everywhere(freeze(w, b), act, { prepare });
    });
  }

  it('taking another account\'s save', async () => {
    const w = new World();
    const a = career(w.device('a'), 3);
    await a.go();
    const c = w.device('c');
    c.store.account = { id: 'bob', name: 'Bob', guest: false };
    career(c, 1);
    await c.go();
    a.store.account = c.store.account;
    const { prepare, act } = answering('theirs');
    await everywhere({ ...freeze(w, c), storage: a.storage.all() }, act, { prepare });
  });

  it('taking a replacement made on another device', async () => {
    const { w, a, b } = await linked();
    applyBundle(a.storage, career(w.device('x'), 1).progress());
    await a.go();
    await a.answer('replace');
    w.pass(3);
    await everywhere(freeze(w, b), launch);
  });
});

describe('cut off while a save is moved by hand', () => {
  const moved = async (act: (d: Device, other: Record<string, string>) => void, first?: boolean): Promise<void> => {
    const w = new World();
    const other = career(w.device('x'), 1).progress();
    const d = career(w.device('a'), 3);
    d.playRoom();
    if (first) applyBundle(d.storage, other);
    const start = freeze(w, d);
    const whole = thaw(start);
    const old = held(whole);
    const count = cut(whole, Infinity, 'closed');
    act(whole, other);
    whole.storage.trip = null;
    const [changes, made] = [count(), held(whole)];
    expect(made).not.toBe(old);
    for (const how of ['closed', 'full', 'stuck'] as const) {
      for (let at = 0; at < changes; at++) {
        const e = thaw(start);
        cut(e, at, how);
        try { act(e, other); } catch { /* said to the player */ }
        e.storage.trip = null;
        if (how === 'full') expect([old, made], `${how} ${at}: at once`).toContain(held(e));
        upgradeStored(e.storage);
        expect([old, made], `${how} ${at} of ${changes}`).toContain(held(e));
      }
    }
    // And with storage short of room by any amount.
    for (let room = 0; room < 60_000; room += 997) {
      const e = thaw(start);
      e.storage.quota = e.storage.used() + room;
      try { act(e, other); } catch { /* said to the player */ }
      expect([old, made], `room for ${room}`).toContain(held(e));
    }
  };

  it('a code loaded', () => moved((d, other) => applyBundle(d.storage, other)));
  it('the last move undone', () => moved((d) => undoMove(d.storage), true));
});
