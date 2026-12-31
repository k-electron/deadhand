// Every way the store can fail leaves the save on the device as it was.
import { describe, expect, it, vi } from 'vitest';
import { StoreError, type StoreErrorKind } from '../src/cloud/store';
import { loadMeta } from '../src/run/save';
import { applyBundle } from '../src/run/transfer';
import { audit, Device, shelf, World } from './cloud-kit';

function career(d: Device, runs = 1): void {
  for (let i = 0; i < runs; i++) { d.startRun(); d.playRoom(); d.playRoom(); d.abandon(); }
}
/** Two devices on one copy, which then holds a run the second has not seen. */
async function behind(): Promise<{ w: World; a: Device; b: Device }> {
  const w = new World();
  const a = w.device('a');
  career(a);
  await a.go();
  const b = w.device('b');
  await b.go();
  w.pass(3);
  career(a);
  await a.go();
  w.pass(3);
  return { w, a, b };
}

const KINDS: StoreErrorKind[] = ['offline', 'signed-out', 'allowance-spent', 'refused', 'damaged', 'wrong-app'];
type Call = 'who' | 'read' | 'writeBefore' | 'write';
const fails = (d: Device, call: Call, err: unknown) => vi.spyOn(d.store, call).mockRejectedValue(err);

describe('a store that fails', () => {
  for (const kind of KINDS) {
    for (const call of ['who', 'read'] as const) {
      it(`${kind} at ${call}, with progress on both sides`, async () => {
        const { a, b } = await behind();
        career(b);
        const [mine, doc] = [b.progress(), a.store.cloud.doc];
        fails(b, call, new StoreError(kind));
        await b.go();
        expect(b.progress()).toEqual(mine);
        expect(a.store.cloud.doc).toBe(doc);
        expect(['waiting', 'stopped']).toContain(b.status.state);
        expect((b.status as { reason: string }).reason).toBe(kind);
      });
    }

    it(`${kind} at write, with only this device's progress to send`, async () => {
      const { w, a, b } = await behind();
      await b.go();
      w.pass(3);
      career(b);
      const [mine, doc] = [b.progress(), a.store.cloud.doc];
      const spy = fails(b, 'write', new StoreError(kind));
      await b.go();
      expect(spy).toHaveBeenCalled();
      expect(b.progress()).toEqual(mine);
      expect(a.store.cloud.doc).toBe(doc);
      expect((b.status as { reason: string }).reason).toBe(kind);
    });

    it(`${kind} at write after a merge: the merge stays here, and is sent once later`, async () => {
      const { w, a, b } = await behind();
      career(b);
      const spy = fails(b, 'write', new StoreError(kind));
      await b.go();
      expect(b.meta.runs).toBe(3);
      spy.mockRestore();
      w.pass(60);
      b.reload();
      await b.go('launch');
      await b.go('button');
      await a.go();
      expect([a.meta.runs, b.meta.runs]).toEqual([3, 3]);
      audit(w, a);
    });
  }

  it('failing to keep the old copy stops the replacement', async () => {
    const { w, a, b } = await behind();
    await b.go();
    const other = w.device('x');
    career(other);
    applyBundle(b.storage, other.progress());
    const [mine, doc] = [b.progress(), a.store.cloud.doc];
    await b.go();
    fails(b, 'writeBefore', new StoreError('refused'));
    await b.answer('replace');
    expect(a.store.cloud.doc).toBe(doc);
    expect(b.progress()).toEqual(mine);
    expect(b.status).toEqual({ state: 'waiting', reason: 'refused' });
  });

  it('something else thrown stops the sync rather than the game', async () => {
    const { b } = await behind();
    const mine = b.progress();
    fails(b, 'read', new TypeError('boom'));
    await b.go();
    expect(b.status).toEqual({ state: 'stopped', reason: 'unknown' });
    expect(b.progress()).toEqual(mine);
  });

  const conditions: [string, (d: Device) => void][] = [
    ['offline', (d) => { d.store.offline = true; }],
    ['signed out', (d) => { d.store.signedOut = true; }],
    ['another app', (d) => { d.store.wrongApp = true; }],
    ['allowance spent', (d) => { d.store.allowance = 0; }],
    ['allowance spent after the sign-in check', (d) => { d.store.allowance = 1; }],
    ['a read far behind', (d) => { d.store.stale = 99; }],
    ['a read one write behind', (d) => { d.store.stale = 1; }],
  ];
  for (const [name, break_] of conditions) {
    it(`${name}: the save here is untouched`, async () => {
      const { b } = await behind();
      const mine = b.progress();
      break_(b);
      await b.go();
      expect(b.progress()).toEqual(mine);
    });
  }

  for (const [name, break_] of [
    ['a write that is lost', (d: Device) => { d.store.loseWrite = true; }],
    ['a write cut short', (d: Device) => { d.store.cut = true; }],
    ['a reply that is lost', (d: Device) => { d.store.loseReply = true; }],
  ] as const) {
    it(`${name}: the save here is untouched and the cloud is put right`, async () => {
      const { w, a, b } = await behind();
      await b.go();
      w.pass(3);
      career(b);
      const mine = b.progress();
      break_(b);
      await b.go();
      expect(b.progress()).toEqual(mine);
      Object.assign(b.store, { loseWrite: false, cut: false, loseReply: false });
      w.pass(3);
      b.reload();
      await b.go('launch');
      await b.go('button');
      if (b.question) await b.answer('replace');
      await a.go();
      expect(loadMeta(shelf((await a.doc())!.bundle)).runs).toBe(3);
      expect(a.meta.runs).toBe(3);
      audit(w, a);
    });
  }
});
