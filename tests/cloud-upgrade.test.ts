// An update that resets things, on one device and across the cloud, with a step that exists only here.
import { describe, expect, it, vi } from 'vitest';
import type { UpgradeStep } from '../src/run/steps';

const STEP = vi.hoisted((): UpgradeStep => ({
  to: 4, resets: ['run', 'stakes', 'daily', 'weekly'], refundPerks: { nest_egg: [6, 14, 28] }, markers: 5,
  message: 'Some things were reset.',
}));
vi.mock('../src/run/steps', () => ({ STEPS: [STEP] }));
vi.stubGlobal('window', { matchMedia: () => ({ matches: false }), addEventListener: () => {} });

import type { GameAudio, GameRenderer } from '../src/game/contracts';
import { createController } from '../src/game/controller';
import { loadMeta, loadRun } from '../src/run/save';
import { applyBundle, gather } from '../src/run/transfer';
import { copyKey, pendingNotes, upgradeStored } from '../src/run/upgrade';
import { audit, cut, Device, everywhere, freeze, memory, shelf, World } from './cloud-kit';

const nothing = (): void => {};
const renderer: GameRenderer = {
  setWorld: nothing, frame: nothing, applySettings: nothing, resize: nothing,
  screenToWorld: (x, y) => ({ x, y }), worldToScreen: (x, y) => ({ x, y }),
};
const audio: GameAudio = { unlock: nothing, frame: nothing, ui: nothing, setScene: nothing, applySettings: nothing };
const open = (storage: Storage) => createController({
  stage: { addEventListener: nothing } as unknown as HTMLElement, renderer, audio, storage,
  randomSeed: () => 'TAB', today: () => '2030-01-02',
});

/** A career from before the step, with all the step takes away and a run two rooms in. */
function old(d: Device): Device {
  d.startRun();
  d.playRoom();
  d.playRoom();
  d.abandon();
  d.change((m) => {
    m.stakes = { gunslinger: 3 };
    m.weekly = { '2030-W01': { won: true, rooms: 9, seconds: 4 } };
  });
  expect(d.buy('nest_egg')).toBe(true);
  d.startRun();
  d.playRoom();
  d.playRoom();
  return d;
}
const version = (s: Storage): number => (JSON.parse(s.getItem('deadhand.meta')!) as { version: number }).version;
const copyOf = (s: Storage): ReturnType<typeof memory> => memory(s === null ? {} : (s as ReturnType<typeof memory>).all());

/** Dies after so many changes, and stays dead: what closing the page does. */
function dying(inner: Storage, after: number): Storage {
  let left = after;
  const alive = (): void => { if (left-- <= 0) throw new Error('gone'); };
  return {
    get length() { return inner.length; },
    key: (i) => inner.key(i),
    getItem: (k) => inner.getItem(k),
    setItem: (k, v) => { alive(); inner.setItem(k, v); },
    removeItem: (k) => { alive(); inner.removeItem(k); },
    clear: () => { alive(); inner.clear(); },
  };
}

describe('a step that resets, at a real start of the game', () => {
  it('takes the run, the stakes, the board and the perk, pays for them, and says so until closed', () => {
    const d = old(new World().device('a'));
    const before = d.meta;
    const game = open(d.storage);
    expect(game.hasSavedRun.value).toBe(false);
    expect(d.storage.getItem('deadhand.run')).toBeNull();
    expect(version(d.storage)).toBe(4);
    expect(game.meta.value.perks).toEqual({});
    expect([game.meta.value.stakes, game.meta.value.weekly]).toEqual([{}, {}]);
    // The 6 for the perk, the 5 on top, and what the closed run had earned.
    expect(game.meta.value.markers).toBeGreaterThan(before.markers + 11);
    expect(game.meta.value.runs).toBe(before.runs + 1);
    expect(d.storage.getItem(copyKey(3))).toContain('deadhand.run');
    expect(game.message.value).toBe(STEP.message);
    expect(open(d.storage).message.value).toBe(STEP.message);
    game.closeMessage();
    expect(game.message.value).toBeNull();
    const again = open(d.storage);
    expect(again.message.value).toBeNull();
    expect(again.meta.value.markers).toBe(game.meta.value.markers);
  });
});

describe('an upgrade cut off part way', () => {
  it('is finished at the next start, wherever it stopped, and never leaves the old run beside the new career', () => {
    const start = old(new World().device('a'));
    const clean = copyOf(start.storage);
    open(clean);
    expect(version(clean)).toBe(4);
    let cuts = 0;
    for (let after = 0; after < 40; after++) {
      const disk = copyOf(start.storage);
      const whole = upgradeStored(dying(disk, after));
      if (whole) break;
      cuts++;
      const half = version(disk) === 4 && disk.getItem('deadhand.run') !== null;
      expect(half && disk.getItem('deadhand.upgrading') === null, `cut after ${after}`).toBe(false);
      open(disk);
      expect(disk.all(), `cut after ${after}`).toEqual(clean.all());
    }
    expect(cuts).toBeGreaterThan(5);
  });

  it('leaves the progress whole, old or new, with storage filling at any write', () => {
    const start = old(new World().device('a'));
    const clean = copyOf(start.storage);
    upgradeStored(clean);
    for (const how of ['full', 'stuck'] as const) {
      for (let at = 0; at < 30; at++) {
        const disk = copyOf(start.storage);
        const d = new Device(new World(), 'x', 0, disk);
        cut(d, at, how);
        upgradeStored(disk);
        disk.trip = null;
        upgradeStored(disk);
        expect(disk.all(), `${how} at ${at}`).toEqual(clean.all());
      }
    }
  });

  it('is undone at once when there is no room, and nothing writes over what is left', () => {
    const start = old(new World().device('a'));
    const disk = copyOf(start.storage);
    disk.quota = disk.used() + 100;
    const all = disk.all();
    const game = open(disk);
    expect(disk.all()).toEqual(all);
    expect(game.notice.value).not.toBeNull();
    disk.quota = Infinity;
    open(disk);
    expect(version(disk)).toBe(4);
  });

  it('starts again from what is there if something else wrote meanwhile', () => {
    const start = old(new World().device('a'));
    for (let after = 1; after < 40; after++) {
      const disk = copyOf(start.storage);
      if (upgradeStored(dying(disk, after))) break;
      if (disk.getItem('deadhand.upgrading') === null) continue;
      // A tab of the old build, which knows nothing of the note, saves over the career.
      const meta = { ...JSON.parse(start.storage.getItem('deadhand.meta')!), markers: 77 };
      disk.setItem('deadhand.meta', JSON.stringify(meta));
      expect(upgradeStored(disk)).toBe(true);
      expect(disk.getItem('deadhand.upgrading')).toBeNull();
      expect(version(disk)).toBe(4);
      expect(disk.getItem('deadhand.run')).toBeNull();
    }
  });
});

describe('the step and the cloud', () => {
  /** Two devices on one copy, neither yet updated. */
  async function linked(): Promise<{ w: World; a: Device; b: Device }> {
    const w = new World();
    const a = old(w.device('a'));
    await a.go();
    const b = w.device('b');
    await b.go();
    w.pass(3);
    return { w, a, b };
  }

  it('a run played further here, abandoned from an older copy there, then closed by the update: paid the larger, once', async () => {
    const w = new World();
    const a = w.device('a');
    a.startRun();
    a.playRoom();
    a.playRoom();
    await a.go();
    const b = w.device('b');
    await b.go();
    a.playRoom();
    a.playRoom();
    w.pass(3);
    await a.go();
    // Without looking first.
    b.abandon();
    w.pass(3);
    await b.go();
    a.upgrade([STEP]);
    w.pass(3);
    await a.go('launch');
    b.upgrade([STEP]);
    await b.go('launch');
    audit(w, a, STEP.markers!, ['nest_egg']);
  });

  it('journey 15: a newer build meets an older cloud copy: upgraded before it is compared, refunded once', async () => {
    const { w, a, b } = await linked();
    // b goes on playing on the old build and sends it.
    b.playRoom();
    await b.go();
    w.pass(3);
    a.upgrade([STEP]);
    await a.go('launch');
    expect(a.status.state).toBe('saved');
    expect((await a.doc())!.schema).toBe(4);
    expect(a.meta.perks).toEqual({});
    expect(a.run).toBeNull();
    audit(w, a, STEP.markers, ['nest_egg']);
  });

  it('journey 16: an older build left open cannot read or write the upgraded copy', async () => {
    const { w, a, b } = await linked();
    a.upgrade([STEP]);
    await a.go();
    const doc = a.store.cloud.doc;
    w.pass(3);
    b.playRoom();
    const mine = b.progress();
    await b.go();
    expect(b.status).toEqual({ state: 'stopped', reason: 'newer' });
    expect(a.store.cloud.doc).toBe(doc);
    expect(b.progress()).toEqual(mine);
    // Updated in its turn, what it did on the old build is kept and nothing is refunded twice.
    b.upgrade([STEP]);
    w.pass(3);
    await b.go('launch');
    await b.go('button');
    await a.go();
    expect(a.meta.markers).toBe(b.meta.markers);
    audit(w, a, STEP.markers, ['nest_egg']);
  });

  it('puts the upgraded copy back after an older build, reading a stale one, has written over it', async () => {
    const { w, a, b } = await linked();
    a.upgrade([STEP]);
    await a.go();
    w.pass(3);
    b.playRoom();
    b.store.stale = 1;
    await b.go();
    expect((await a.doc())!.schema).toBe(3);
    b.store.stale = 0;
    w.pass(3);
    await a.go('launch');
    expect((await a.doc())!.schema).toBe(4);
    b.upgrade([STEP]);
    w.pass(3);
    await b.go('launch');
    await b.go('button');
    await a.go();
    audit(w, a, STEP.markers, ['nest_egg']);
  });

  it('taking a copy that the update resets on the way in, cut off at every write', async () => {
    const { w, a, b } = await linked();
    a.playRoom();
    a.playRoom();
    await a.go();
    w.pass(3);
    b.steps = [STEP];
    await everywhere(freeze(w, b), (d) => d.go('launch'), { least: 6 });
  });

  it('says its piece once per career: closed on one device, never shown on another', async () => {
    const w = new World();
    const a = old(w.device('a'));
    a.upgrade([STEP]);
    const game = open(a.storage);
    expect(game.message.value).toBe(STEP.message);
    game.closeMessage();
    await a.go();
    const b = w.device('b');
    b.steps = [STEP];
    b.reload();
    await b.go();
    expect(b.meta.runs).toBe(a.meta.runs);
    expect(open(b.storage).message.value).toBeNull();
  });

  it('reaches a device through the cloud, and goes from both once closed on either', async () => {
    const w = new World();
    const a = old(w.device('a'));
    a.upgrade([STEP]);
    await a.go();
    const b = w.device('b');
    b.steps = [STEP];
    b.reload();
    await b.go();
    const game = open(b.storage);
    expect(game.message.value).toBe(STEP.message);
    game.closeMessage();
    w.pass(3);
    await b.go('button');
    await a.go('launch');
    expect(pendingNotes(a.storage)).toEqual([]);
    expect(open(a.storage).message.value).toBeNull();
  });

  it('upgrades progress from before the step, however it got here, before comparing it', async () => {
    const { w, a } = await linked();
    a.upgrade([STEP]);
    await a.go();
    const elsewhere = old(w.device('x'));
    applyBundle(a.storage, gather(elsewhere.storage));
    await a.go();
    expect(version(a.storage)).toBe(4);
    expect(loadRun(a.storage)).toBeNull();
    expect(a.question?.kind).toBe('moved');
    expect(loadMeta(shelf((await a.doc())!.bundle)).version).toBe(4);
  });
});
