// Two tabs, the copy Undo puts back, two devices that think they are one, and whatever else may be in storage or come
// from outside: nothing in any of it may cost a player progress, or stop the game.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { decodeDoc, encodeDoc, type CloudDoc } from '../src/cloud/doc';
import { common, merge } from '../src/cloud/merge';
import { keyOf, sideOf } from '../src/cloud/side';
import { connect } from '../src/cloud';
import { LEASE_KEY, STATE_KEY } from '../src/cloud/sync';
import type { GameAudio, GameRenderer } from '../src/game/contracts';
import { createController } from '../src/game/controller';
import { settle } from '../src/run/run';
import { ENDED_KEPT, loadMeta, loadRun } from '../src/run/save';
import { applyBundle, BEFORE, exportCode, readCode } from '../src/run/transfer';
import { audit, Device, memory, shelf, World } from './cloud-kit';

/** Web Locks, as far as the game uses them. */
const locks = new Set<string>();
vi.stubGlobal('navigator', {
  locks: {
    request: async (name: string, held: () => Promise<void>) => {
      locks.add(name);
      try { await held(); } finally { locks.delete(name); }
    },
    query: async () => ({ held: [...locks].map((name) => ({ name })), pending: [] }),
  },
});
vi.stubGlobal('window', { matchMedia: () => ({ matches: false }), addEventListener: () => {} });
vi.stubGlobal('document', { hidden: false, addEventListener: () => {} });
beforeEach(() => locks.clear());

const nothing = (): void => {};
const renderer: GameRenderer = {
  setWorld: nothing, frame: nothing, applySettings: nothing, resize: nothing,
  screenToWorld: (x, y) => ({ x, y }), worldToScreen: (x, y) => ({ x, y }),
};
const audio: GameAudio = { unlock: nothing, frame: nothing, ui: nothing, setScene: nothing, applySettings: nothing };
/** A tab: the real controller on the device's storage. */
const tab = (d: Device, name: string) => createController({
  stage: { addEventListener: nothing } as unknown as HTMLElement, renderer, audio, storage: d.storage,
  randomSeed: () => name, today: () => '2030-01-02',
});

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
const saved = (d: Device): void => expect(d.status.state, JSON.stringify(d.status)).toBe('saved');
const beforeOf = (d: Device) => loadMeta(shelf(JSON.parse(d.storage.getItem(BEFORE)!) as Record<string, string>));
const state = (d: Device): Record<string, unknown> => JSON.parse(d.storage.getItem(STATE_KEY)!) as Record<string, unknown>;
const progress = (d: Device): string => keyOf(sideOf(d.progress(), 0));

describe('two tabs', () => {
  /** `b` has a run on the cloud; one tab of it sits on the title and another plays that run. */
  async function open() {
    const { w, a, b } = await linked();
    a.playRoom();
    await a.go();
    await b.go('launch');
    const title = tab(b, 'TITLE');
    const player = tab(b, 'PLAYER');
    let n = 0;
    const { open: sync } = connect(title, {
      base: b.storage, profile: 1, store: (id) => b.storeFor(id), random: () => `b-${++n}`, otherApplied: () => {},
    });
    player.continueRun();
    expect(player.screen.value.id).toBe('rest');
    // The round that joining starts, and what the first poke asks for, are over before the other device moves. One still
    // out would have read the cloud as it was, and would write over what that device sends meanwhile.
    await new Promise((r) => setTimeout(r, 0));
    await sync.sync('auto');
    return { w, a, b, title, player, sync };
  }

  it('one on the title leaves alone the run the other is playing, and brings it in once that one leaves', async () => {
    const { w, a, b, player, sync } = await open();
    const stored = b.storage.getItem('deadhand.run');
    w.pass(3);
    a.playRoom();
    await a.go();
    await sync.sync('launch');
    expect(sync.status.value).toEqual({ state: 'waiting', reason: 'play' });
    expect(b.storage.getItem('deadhand.run')).toBe(stored);
    player.sync('deadhand.meta');
    expect([player.screen.value.id, player.run.value?.id]).toEqual(['rest', a.run!.id]);
    // Waiting, it asks the network nothing.
    const calls = b.store.calls.length;
    for (let i = 0; i < 5; i++) { w.pass(1); await sync.tick(); }
    expect(b.store.calls).toHaveLength(calls);
    player.goto('title');
    await sync.tick();
    // Brought in; its own upload may be spaced after the last one.
    expect(sync.status.value).not.toEqual({ state: 'waiting', reason: 'play' });
    expect(b.run!.visited).toEqual(a.run!.visited);
  });

  it('what else moved on comes in meanwhile, the run stays the other\'s, and nothing is written over it', async () => {
    const { w, a, b, player, sync } = await open();
    w.pass(3);
    a.change((m) => { m.drink = 'gin'; m.seenVices = ['greed']; });
    await a.go();
    await sync.sync('launch');
    expect(sync.status.value).not.toEqual({ state: 'waiting', reason: 'play' });
    player.sync('deadhand.meta');
    expect(player.screen.value.id).toBe('rest');
    player.pinContract('cuts');
    player.abandonRun();
    expect(b.meta.drink).toBe('gin');
    expect(b.meta.seenVices).toContain('greed');
    expect(b.meta.runs).toBe(a.meta.runs + 1);
  });

  it('news that came while several keys were being changed is read when the change is done', async () => {
    const d = career(new World().device('a'), 1);
    const other = tab(d, 'OTHER');
    // Half way through another tab's change: there is nothing whole to read.
    d.storage.setItem('deadhand.upgrading', '{}');
    d.storage.setItem('deadhand.learned', '["aim"]');
    other.sync('deadhand.learned');
    expect([...other.learned.value]).not.toContain('aim');
    d.storage.removeItem('deadhand.upgrading');
    other.sync('deadhand.upgrading');
    expect([...other.learned.value]).toContain('aim');
  });
});

describe('the copy that Undo puts back', () => {
  it('is from before the last choice, whatever routine syncs have done since', async () => {
    const w = new World();
    const a = career(w.device('a'), 3);
    await a.go();
    const b = career(w.device('b'), 1);
    await b.go();
    await b.answer('here');
    const kept = b.storage.getItem(BEFORE);
    expect(beforeOf(b).runs).toBe(3);
    // A newer copy taken, then one merged.
    await a.go('launch');
    w.pass(3);
    career(a, 1);
    await a.go();
    await b.go('launch');
    career(a, 1);
    career(b, 1);
    w.pass(3);
    await a.go();
    await b.go('launch');
    saved(b);
    expect(b.meta.runs).toBe(4);
    expect(b.storage.getItem(BEFORE)).toBe(kept);
    // And undoing it is still noticed as the player's own move.
    applyBundle(b.storage, JSON.parse(kept!) as Record<string, string>);
    await b.go('launch');
    expect(b.question?.kind).toBe('moved');
  });

  it('a move is noticed even when the copy it keeps is the same as before', async () => {
    const { w, a } = await linked();
    const other = career(w.device('x'), 1).progress();
    // The save here loaded over itself, then another one: what is kept is what was kept all along.
    applyBundle(a.storage, a.progress());
    await a.go();
    if (a.question) await a.answer('replace');
    applyBundle(a.storage, other);
    await a.go();
    expect(a.question?.kind).toBe('moved');
  });
});

describe('two devices that think they are one', () => {
  /** A browser profile copied: the same save, and the same sync state with it. */
  const copied = (w: World, of: Device): Device => new Device(w, 'copy', 0, memory(of.storage.all()));

  it('one whose upload never arrived is not told by the other\'s that it did', async () => {
    const { w, a } = await linked();
    const twin = copied(w, a);
    career(a, 1);
    a.store.offline = false;
    a.store.loseWrite = true;
    w.pass(3);
    await a.go();
    a.store.loseWrite = false;
    career(twin, 2);
    w.pass(3);
    await twin.go();
    w.pass(3);
    await a.go('launch');
    saved(a);
    expect(a.meta.runs).toBe(2 + 1 + 2);
    audit(w, a);
    await twin.go('launch');
    expect(progress(twin)).toBe(progress(a));
  });

  it('writing at once, reading old copies: nothing of either is lost', async () => {
    const { w, a } = await linked();
    const twin = copied(w, a);
    for (let i = 0; i < 4; i++) {
      career(a, 1);
      career(twin, 1);
      w.pass(3);
      await a.go();
      twin.store.stale = 1;
      await twin.go();
      twin.store.stale = 0;
      w.pass(3);
      await a.go('launch');
      await twin.go('launch');
    }
    for (const d of [a, twin, a, twin]) { w.pass(3); await d.go(); }
    expect(progress(twin)).toBe(progress(a));
    audit(w, a);
  });

  it('a save code carries nothing of the sync', async () => {
    const { a } = await linked();
    const { bundle } = await readCode(await exportCode(a.storage));
    expect(Object.keys(bundle).filter((k) => k.startsWith('deadhand.sync') || k === 'deadhand.moved')).toEqual([]);
  });
});

describe('what is stored about the sync, damaged', () => {
  const HARM: [string, (st: Record<string, unknown>) => unknown][] = [
    ['not JSON', () => '{'],
    ['a list', () => []],
    ['no change noted', (st) => ({ ...st, changed: null })],
    ['numbers as words', (st) => ({ ...st, epoch: 'x', wrote: 'y', retry: {}, seen: null, empty: 'z' })],
    ['bases that are rubbish', (st) => ({ ...st, bases: [null, { seen: null, bundle: 5 }, { seen: {}, bundle: { 'deadhand.meta': '{' } }], sent: { id: 7 } })],
    ['prototype keys', (st) => JSON.stringify({ ...st, seen: 'S' }).replace('"S"', '{"__proto__":5,"constructor":1}')],
    ['an unknown stop', (st) => ({ ...st, halt: 'toString', pending: 'toString' })],
  ];
  for (const [name, harm] of HARM) {
    it(`${name}: no crash, and nothing counted twice`, async () => {
      const { w, a, b } = await linked();
      career(b, 1);
      w.pass(3);
      await b.go();
      career(a, 1);
      const bad = harm(state(a));
      a.storage.setItem(STATE_KEY, typeof bad === 'string' ? bad : JSON.stringify(bad));
      a.reload();
      for (const why of ['auto', 'launch', 'button'] as const) await expect(a.sync.sync(why)).resolves.toBeUndefined();
      await a.sync.tick();
      // Off, if it could not be read at all: turned on again, it goes on or asks.
      if (!a.sync.on) await a.go();
      if (a.question) await a.answer('here');
      w.pass(3);
      await a.go();
      saved(a);
      expect([3, 4]).toContain(a.meta.runs);
    });
  }

  it('from a newer build: left exactly as it is', async () => {
    const { a } = await linked();
    const text = JSON.stringify({ ...state(a), v: 99, shape: 'unknown' });
    a.storage.setItem(STATE_KEY, text);
    a.reload();
    await a.sync.start();
    await a.sync.sync('button');
    a.sync.stop();
    a.sync.signedOut();
    expect(a.status).not.toMatchObject({ state: 'saved' });
    expect(a.storage.getItem(STATE_KEY)).toBe(text);
  });

  it('a damaged lease is nobody\'s', async () => {
    const { a } = await linked();
    a.storage.setItem(LEASE_KEY, '{');
    await a.go();
    saved(a);
  });

  it('storage that throws on reading stops nothing but the sync', async () => {
    const { a } = await linked();
    const read = a.storage.getItem.bind(a.storage);
    a.storage.getItem = (k: string) => { if (k !== STATE_KEY) throw new Error('SecurityError'); return read(k); };
    for (const why of ['auto', 'launch', 'button'] as const) await expect(a.sync.sync(why)).resolves.toBeUndefined();
    expect(a.status.state).toBe('stopped');
    a.storage.getItem = read;
    await a.go('launch');
    saved(a);
  });

  it('a clock put back years while waiting to be sure the cloud is empty: asked in a minute, not in years', async () => {
    const { w, a } = await linked();
    a.store.cloud.put(null);
    a.skew = 10 * 365 * 24 * 3600_000;
    await a.go('launch');
    expect(a.status).toEqual({ state: 'waiting', reason: 'checking' });
    a.skew = -10 * 365 * 24 * 3600_000;
    for (let i = 0; i < 6; i++) { w.pass(0.5); await a.sync.tick(); }
    expect(a.question?.kind).toBe('gone');
    const calls = a.store.calls.length;
    for (let i = 0; i < 20; i++) { w.pass(0.5); await a.sync.tick(); }
    expect(a.store.calls).toHaveLength(calls);
  });
});

describe('told to leave off in the middle of a round', () => {
  for (const [name, leave, status] of [
    ['signing out', (d: Device) => d.sync.signedOut(), { state: 'waiting', reason: 'signed-out' }],
    ['stopping', (d: Device) => d.sync.stop(), { state: 'off' }],
  ] as const) {
    it(`${name}: nothing is taken and nothing is written`, async () => {
      const { w, a, b } = await linked();
      career(a, 1);
      w.pass(3);
      await a.go();
      career(b, 1);
      const [mine, doc] = [progress(b), b.store.cloud.doc];
      b.store.slow = 5;
      const round = b.sync.sync('launch');
      await new Promise((r) => setTimeout(r, 2));
      leave(b);
      await round;
      expect(b.status).toEqual(status);
      expect(progress(b)).toBe(mine);
      expect(b.store.cloud.doc).toBe(doc);
    });
  }

  it('deleting the cloud copy, signed in as someone else, asks and deletes nothing', async () => {
    const w = new World();
    const a = career(w.device('a'));
    await a.go();
    a.store.account = { id: 'bob', name: 'Bob', guest: false };
    a.store.cloud.put('bob\'s own');
    expect(await a.sync.remove()).toBe(false);
    expect(a.store.cloud.doc).toBe('bob\'s own');
    expect(w.clouds.get('ann')!.doc).not.toBeNull();
    expect(a.question?.kind).toBe('account');
  });
});

async function docWith(change: (doc: CloudDoc) => void): Promise<{ b: Device; raw: string }> {
  const { a, b } = await linked();
  const got = await decodeDoc(a.store.cloud.doc, 3);
  if (got.state !== 'ok') throw new Error(got.state);
  change(got.doc);
  const raw = await encodeDoc(got.doc);
  a.store.cloud.put(raw);
  return { b, raw };
}
const metaOf = (doc: CloudDoc): Record<string, unknown> => JSON.parse(doc.bundle['deadhand.meta']!) as Record<string, unknown>;

describe('a document from outside', () => {
  it('that unpacks to far more than any career is damaged, and is not unpacked whole', async () => {
    const { b, raw } = await docWith((doc) => { doc.bundle['deadhand.notes'] = ' '.repeat(30_000_000); });
    expect(raw.length).toBeLessThan(100_000);
    expect((await decodeDoc(raw, 3)).state).toBe('damaged');
    await b.go('launch');
    expect(b.question?.kind).toBe('damaged');
    const code = `DEADHAND1.${raw.replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')}`;
    await expect(readCode(code)).rejects.toThrow(/damaged/);
  });

  it('nested past all reason is damaged, not a crash', async () => {
    const { b } = await docWith((doc) => {
      doc.bundle['deadhand.screen'] = `{"a":${'['.repeat(100_000)}${']'.repeat(100_000)}}`;
    });
    await b.go('launch');
    expect(b.question?.kind).toBe('damaged');
  });

  it('with a date that is no date is damaged', async () => {
    const { b } = await docWith((doc) => { doc.at = 1e999; });
    await b.go('launch');
    // JSON writes infinity as null.
    expect(b.question?.kind).toBe('damaged');
  });

  it('with lists of tens of thousands is merged in no time', async () => {
    const { b, raw } = await docWith((doc) => {
      doc.bundle['deadhand.meta'] = JSON.stringify({ ...metaOf(doc), heard: Array.from({ length: 80_000 }, (_, i) => `x${i}`) });
    });
    // Small enough to be read.
    expect((await decodeDoc(raw, 3)).state).toBe('ok');
    career(b, 1);
    const from = performance.now();
    await b.go('launch');
    expect(performance.now() - from).toBeLessThan(1500);
    expect(b.meta.heard).toHaveLength(2000);
  }, 60_000);

  it('with wrong types, prototype keys and huge numbers everywhere changes nothing it should not', async () => {
    const { b } = await docWith((doc) => {
      const meta = JSON.stringify({
        ...metaOf(doc), markers: -50, runs: 1e308, wins: 'many', totals: { kills: 1e308, constructor: 4 },
        progress: { toString: 2 }, mastery: { gunslinger: -1 }, perks: { constructor: 3, nest_egg: 'x' }, drink: { a: 1 },
        history: [{ character: 'gunslinger', killer: '__proto__', id: 'bad' }], version: 3,
      }).replace('"totals":{', '"totals":{"__proto__":9,');
      doc.bundle['deadhand.meta'] = meta;
      doc.bundle['deadhand.notes'] = JSON.stringify([{ id: 'n', text: '<img src=x onerror=alert(1)>'.repeat(10_000) }, 5, null]);
    });
    await b.go('launch');
    saved(b);
    const meta = b.meta;
    expect(meta.markers).toBeGreaterThanOrEqual(0);
    expect([meta.runs, ...Object.values(meta.totals)].filter((n) => !Number.isSafeInteger(n))).toEqual([]);
    expect(meta.history.find((r) => r.id === 'bad')!.killer).toBeNull();
    expect(b.storage.getItem('deadhand.notes')!.length).toBeLessThan(5000);
    expect(({} as Record<string, unknown>).x).toBeUndefined();
  });
});

describe('a long time apart', () => {
  it('a stand-in for a forgotten shared copy never takes a run off the device that played few', async () => {
    const { w, a, b } = await linked();
    const shared = a.meta.runs;
    // Past the end of the list of receipts on one side; one run on the other.
    for (let i = 0; i < ENDED_KEPT + 5; i++) {
      const run = b.startRun();
      b.playRoom();
      b.change((m) => w.ledger.book(run, settle(run, m, false, { at: b.now() }), false));
      b.storage.removeItem('deadhand.run');
      b.storage.removeItem('deadhand.run.bak');
    }
    career(a, 1);
    const [x, y] = [sideOf(a.progress(), 1), sideOf(b.progress(), 2)];
    const got = merge(common(x, y), x, y);
    if ('ask' in got) throw new Error('asked');
    expect(got.side.meta.runs).toBeGreaterThanOrEqual(y.meta.runs + (x.meta.runs - shared));
    expect(got.side.meta.markers).toBeGreaterThanOrEqual(y.meta.markers);
  });

  it('a career from the first version and a new one: asked, and either choice keeps what it chose', async () => {
    for (const choice of ['here', 'cloud'] as const) {
      const w = new World();
      const a = career(w.device('a'), 5);
      await a.go();
      const old = w.device('old');
      const v1 = (await import('./fixtures/v1-save.json')).default as Record<string, unknown>;
      for (const [k, v] of Object.entries(v1)) old.storage.setItem(`deadhand.${k}`, v as string);
      const was = loadMeta(old.storage);
      const run = loadRun(old.storage);
      await old.go();
      await old.answer(choice);
      saved(old);
      const [kept, other] = choice === 'here' ? [was, a.meta] : [a.meta, was];
      expect(old.meta.runs).toBe(kept.runs);
      expect(old.meta.markers).toBe(kept.markers);
      expect(beforeOf(old).runs).toBe(other.runs);
      for (const c of was.contracts) expect(old.meta.contracts).toContain(c);
      if (choice === 'here' && run) expect(old.run!.seed).toBe(run.seed);
    }
  });
});

describe('away for a long time', () => {
  it('hundreds of writes by another device later, what was shared is still known: nothing is guessed at', async () => {
    const { w, a, b } = await linked();
    // Spent on one side and earned on the other: only the true shared copy gets both right.
    a.change((m) => { m.drink = 'gin'; });
    w.pass(3);
    await a.go();
    await b.go('launch');
    for (let i = 0; i < 70; i++) {
      w.pass(3);
      b.change((m) => { m.drink = i % 2 ? 'none' : 'gin'; });
      await b.go();
    }
    career(a, 1);
    w.pass(3);
    await a.go('launch');
    saved(a);
    const base = (JSON.parse(a.storage.getItem(STATE_KEY)!) as { bases: { seen: Record<string, number> }[] }).bases;
    expect(base.length).toBeGreaterThan(0);
    // The drink last changed on the other device stays: without the shared copy it could not be told.
    expect(a.meta.drink).toBe('none');
    audit(w, a);
  });
});
