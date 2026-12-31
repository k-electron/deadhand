// Several devices, a bad network and a lot of chance: pages closed at any write, storage filling up, a browser profile
// copied half way. Once everyone is online and quiet, all must agree, and nothing may have been made, lost or paid
// twice. CLOUD_LONG=1 runs many more worlds.
import { describe, expect, it, vi } from 'vitest';
import type { UpgradeStep } from '../src/run/steps';

/** This build knows one step, which resets all it can. A device that has not had it yet is given no steps. */
const STEP = vi.hoisted((): UpgradeStep => ({
  to: 4, resets: ['run', 'stakes', 'daily', 'weekly'], refundPerks: { nest_egg: [6, 14, 28] }, markers: 5,
  message: 'Some things were reset.',
}));
vi.mock('../src/run/steps', () => ({ STEPS: [STEP] }));
// gzip in step, so that a seed always plays out the same way: the real streams finish when they please.
vi.mock('../src/run/transfer', async (original) => {
  const zlib = await import('node:zlib');
  return {
    ...(await original<typeof import('../src/run/transfer')>()),
    pipe: async (bytes: Uint8Array, through: unknown) =>
      new Uint8Array(through instanceof CompressionStream ? zlib.gzipSync(bytes, { level: 1 }) : zlib.gunzipSync(bytes)),
  };
});

import { keyOf, sideOf } from '../src/cloud/side';
import { PERKS } from '../src/run/perks';
import { resetBarred } from '../src/run/reset';
import { finishWrites } from '../src/run/save';
import { readNotes } from '../src/run/upgrade';
import { audit, CHARACTERS_HERE, cut, Device, memory, World } from './cloud-kit';

const LONG = !!process.env.CLOUD_LONG;

async function settleQuestions(d: Device, w: World, seen: Set<string>): Promise<void> {
  for (let i = 0; i < 4 && d.question; i++) {
    const q = d.question;
    seen.add(q.kind);
    await d.answer(w.dice.pick(q.choices.filter((c) => c !== 'stop')));
  }
}

async function act(w: World, devices: Device[], d: Device, seen: Set<string>): Promise<void> {
  const r = w.dice.next();
  if (r < 0.30) d.playRoom(w.dice.int(12));
  else if (r < 0.33) d.playRoom(3, false);
  else if (r < 0.37) d.startRun({ character: w.dice.pick(CHARACTERS_HERE), daily: w.dice.chance(0.3), seed: w.dice.chance(0.3) ? 'same' : undefined });
  else if (r < 0.39) d.abandon();
  else if (r < 0.46) d.buy(w.dice.pick(PERKS).id);
  else if (r < 0.49) d.restore(w.dice.pick(['bar', 'gunsmith'] as const));
  else if (r < 0.52) d.pin();
  else if (r < 0.54) d.change((m) => { m.drink = w.dice.pick(['rye', 'gin', 'usual']); m.heard = w.dice.chance(0.5) ? [] : [...m.heard, `mags${w.dice.int(5)}`]; });
  else if (r < 0.58) d.store.offline = !d.store.offline;
  else {
    const flaky = (x: Device): void => {
      x.store.stale = w.dice.chance(0.12) ? 1 + w.dice.int(4) : 0;
      x.store.loseReply = w.dice.chance(0.08);
      x.store.loseWrite = w.dice.chance(0.08);
      x.store.cut = w.dice.chance(0.02);
      x.store.allowance = w.dice.chance(0.02) ? w.dice.int(3) : Infinity;
      x.playing = w.dice.chance(0.1);
      x.fighting = w.dice.chance(0.05);
    };
    flaky(d);
    const why = w.dice.pick(['launch', 'auto', 'auto', 'button', 'button'] as const);
    if (w.dice.chance(0.15)) {
      // Two at once, taking their own time about it.
      const other = w.dice.pick(devices.filter((x) => x !== d));
      flaky(other);
      d.store.slow = w.dice.int(3);
      other.store.slow = w.dice.int(3);
      await Promise.all([d.go(why), other.go('button')]);
      d.store.slow = other.store.slow = 0;
      await settleQuestions(other, w, seen);
    } else if (w.dice.chance(0.25)) {
      // Closed, or out of room, at some change to storage in the middle of it.
      cut(d, w.dice.int(10), w.dice.pick(['closed', 'closed', 'full', 'stuck'] as const));
      await d.go(why);
      d.storage.trip = null;
      d.reload();
      // A next start does this before anything is read.
      finishWrites(d.storage);
    } else {
      await d.go(why);
    }
    if (d.question && w.dice.chance(0.6)) await settleQuestions(d, w, seen);
  }
  w.pass(w.dice.chance(0.05) ? 60 * 24 : w.dice.int(6));
}

const content = (d: Device): string => keyOf(sideOf(d.progress(), 0));

async function quiet(w: World, devices: Device[], seen: Set<string>): Promise<void> {
  for (const d of devices) {
    Object.assign(d.store, { offline: false, stale: 0, loseReply: false, loseWrite: false, cut: false, allowance: Infinity });
    d.playing = d.fighting = false;
  }
  for (let pass = 0; pass < 8; pass++) {
    for (const d of devices) {
      w.pass(10);
      await d.go('button');
      await settleQuestions(d, w, seen);
    }
    const doc = await devices[0]!.doc();
    const all = [...devices.map(content), doc ? keyOf(sideOf(doc.bundle, 0)) : ''];
    if (new Set(all).size === 1) return;
  }
  expect(new Set(devices.map(content)).size, 'devices still differ').toBe(1);
}

interface Plan { seed: number; devices: number; rounds: number; upgrade: boolean; copied?: boolean }

async function world({ seed, devices: count, rounds, upgrade, copied }: Plan): Promise<{ asked: Set<string>; undone: number; runs: number }> {
  const w = new World(seed);
  const devices = Array.from({ length: count }, (_, i) => w.device(`d${i}`, [0, -36 * 3600_000, 400 * 24 * 3600_000][i]!));
  devices[0]!.playRoom();
  devices[0]!.playRoom(5);
  for (const d of devices) await d.go();
  const asked = new Set<string>();
  for (let i = 0; i < rounds; i++) {
    // One device gets the update early, another in the middle, and the last only at the very end.
    if (upgrade && i === Math.floor(rounds * 0.4)) devices[0]!.upgrade([STEP]);
    if (upgrade && count > 2 && i === Math.floor(rounds * 0.7)) devices[1]!.upgrade([STEP]);
    // A browser profile copied: two devices that think they are one.
    if (copied && i === Math.floor(rounds * 0.5)) {
      const twin = new Device(w, 'copy', devices[0]!.skew, memory(devices[0]!.storage.all()));
      twin.steps = devices[0]!.steps;
      twin.reload();
      devices.push(twin);
    }
    const d = w.dice.pick(devices);
    await act(w, devices, d, asked);
    // `no-room` and `unknown` are how a round that was cut off ends.
    if (d.status.state === 'stopped') expect(['newer', 'no-room', 'unknown'], `seed ${seed} step ${i}`).toContain(d.status.reason);
  }
  if (upgrade) for (const d of devices) if (!d.steps.length) d.upgrade([STEP]);
  await quiet(w, devices, asked);
  const label = `seed ${seed}`;
  audit(w, devices[0]!, upgrade ? STEP.markers! : 0, upgrade ? ['nest_egg'] : [], label);
  const told = readNotes(devices[0]!.storage.getItem('deadhand.notes'));
  if (upgrade) {
    expect(told.filter((n) => n.id === 'v4'), label).toHaveLength(1);
    expect(devices[0]!.meta.version).toBe(4);
  }
  return { asked, undone: told.filter((n) => n.id.startsWith('undo:')).length, runs: devices[0]!.meta.runs };
}

async function many(plan: Omit<Plan, 'seed'>, seeds: number, from: number): Promise<void> {
  const asked = new Set<string>();
  let undone = 0;
  let runs = 0;
  for (let seed = from; seed < from + seeds; seed++) {
    const got = await world({ ...plan, seed });
    for (const k of got.asked) asked.add(k);
    undone += got.undone;
    runs += got.runs;
  }
  // Only the questions that a shared career can raise.
  for (const k of asked) expect(['runs', 'damaged', 'gone']).toContain(k);
  if (LONG) console.log(`${seeds} worlds of ${plan.devices}, ${plan.rounds} rounds each, upgrade ${plan.upgrade}: ${runs} runs, ${undone} overspends undone, asked ${[...asked].join(' ')}`);
}

describe('devices that sync through a bad network', () => {
  const [seeds, rounds] = LONG ? [150, 200] : [6, 80];
  it('two agree in the end, with nothing made or lost', () => many({ devices: 2, rounds, upgrade: false }, seeds, 1), 600_000);
  it('three agree in the end, with nothing made or lost', () => many({ devices: 3, rounds, upgrade: false, copied: true }, seeds, 1001), 600_000);
  it('a reset arriving at one first ends the same everywhere', () => many({ devices: 2, rounds, upgrade: true, copied: true }, seeds, 2001), 600_000);
  it('so does it with three, one of them late', () => many({ devices: 3, rounds, upgrade: true }, seeds, 3001), 600_000);
});

// ---------- With "Reset progress" ----------

/** What a device has in its career and nowhere else: one word each time anything is played on it. */
const word = (n: number): string => `word${n}~`;

/** Everything stored anywhere that could hold progress. */
async function anywhere(w: World, devices: Device[]): Promise<string> {
  const zlib = await import('node:zlib');
  const unpack = (raw: string | null): string => {
    try { return raw === null ? '' : zlib.gunzipSync(Buffer.from(raw, 'base64')).toString(); } catch { return ''; }
  };
  return [
    ...devices.map((d) => JSON.stringify(d.storage.all())),
    ...[...w.clouds.values()].flatMap((c) => [unpack(c.doc), unpack(c.before)]),
  ].join('\n');
}

interface Resets { seed: number; devices: number; rounds: number; resets: number; upgrade?: boolean; copied?: boolean }

async function resetWorld({ seed, devices: count, rounds, resets, upgrade, copied }: Resets): Promise<{ kept: number; erased: number }> {
  const w = new World(seed);
  // Two resets that knew nothing of each other are settled by the clocks that pressed them, so with more than one the
  // clocks here are right. With one reset they may be as wrong as anywhere.
  const skew = (i: number): number => (resets === 1 ? [0, -36 * 3600_000, 400 * 24 * 3600_000][i]! : 0);
  const devices = Array.from({ length: count }, (_, i) => w.device(`d${i}`, skew(i)));
  devices[0]!.playRoom();
  devices[0]!.playRoom(5);
  for (const d of devices) await d.go();
  const asked = new Set<string>();
  /** Words and runs that were anywhere when a reset was made. */
  const erased = new Set<string>();
  const words = new Set<string>();
  /** Words written since the one reset, by a device that had it. */
  const since = new Set<string>();
  const due = new Set(Array.from({ length: resets }, () => Math.floor(rounds * (0.15 + w.dice.next() * 0.7))));
  let done = 0;
  for (let i = 0; i < rounds; i++) {
    if (upgrade && i === Math.floor(rounds * 0.4)) devices[0]!.upgrade([STEP]);
    if (upgrade && count > 2 && i === Math.floor(rounds * 0.7)) devices[1]!.upgrade([STEP]);
    if (copied && i === Math.floor(rounds * 0.5)) {
      const twin = new Device(w, 'copy', devices[0]!.skew, memory(devices[0]!.storage.all()));
      twin.steps = devices[0]!.steps;
      twin.reload();
      devices.push(twin);
    }
    const d = w.dice.pick(devices);
    // Not offered over a save from a newer version, as on a device still to be updated.
    if (due.has(i) && resetBarred(d.storage)) due.add(i + 1);
    else if (due.has(i)) {
      for (const x of words) erased.add(x);
      for (const id of w.ledger.begun) erased.add(`"${id}"`);
      // Now and then the page is closed, or out of room, in the middle of it.
      if (w.dice.chance(0.3)) {
        const was = d.storage.getItem('deadhand.sync');
        cut(d, w.dice.int(12), w.dice.pick(['closed', 'full', 'stuck'] as const));
        try { d.reset(); } catch { /* says so, or is gone */ }
        d.storage.trip = null;
        finishWrites(d.storage);
        d.reload();
        // Whole or not at all: if not at all, it is pressed again.
        if (d.storage.getItem('deadhand.sync') === was) d.reset();
      } else {
        d.reset();
      }
      done++;
    }
    const x = word(i);
    d.change((m) => { m.seenVices = [...m.seenVices, x]; });
    words.add(x);
    if (done && resets === 1 && (d.storage.getItem('deadhand.learned') ?? '').includes('reset:')) since.add(x);
    await act(w, devices, d, asked);
  }
  if (upgrade) for (const d of devices) if (!d.steps.length) d.upgrade([STEP]);
  await quiet(w, devices, asked);
  const label = `seed ${seed}`;
  expect(done, label).toBeGreaterThan(0);
  const all = await anywhere(w, devices);
  for (const x of erased) expect(all.includes(x), `${label}: ${x} is back`).toBe(false);
  for (const x of since) expect(devices[0]!.meta.seenVices, `${label}: lost, played after the reset`).toContain(x);
  return { kept: since.size, erased: erased.size };
}

async function resetWorlds(plan: Omit<Resets, 'seed'>, seeds: number, from: number): Promise<void> {
  let kept = 0;
  let erased = 0;
  for (let seed = from; seed < from + seeds; seed++) {
    const got = await resetWorld({ ...plan, seed });
    kept += got.kept;
    erased += got.erased;
  }
  expect(erased).toBeGreaterThan(seeds * 3);
  if (plan.resets === 1) expect(kept).toBeGreaterThan(seeds * 3);
  if (LONG) console.log(`${seeds} worlds with ${plan.resets} resets: ${erased} things erased, ${kept} kept from after`);
}

describe('resets among devices that sync through a bad network', () => {
  const [seeds, rounds] = LONG ? [200, 150] : [12, 70];
  it('after one reset nothing from before it is seen again, and everything since is kept', () => resetWorlds({ devices: 2, rounds, resets: 1 }, seeds, 4001), 600_000);
  it('with three devices and a copied profile', () => resetWorlds({ devices: 3, rounds, resets: 1, copied: true }, seeds, 5001), 600_000);
  it('with several resets crossing', () => resetWorlds({ devices: 3, rounds, resets: 4, copied: true }, seeds, 6001), 600_000);
  it('with an upgrade on the way', () => resetWorlds({ devices: 3, rounds, resets: 2, upgrade: true }, seeds, 7001), 600_000);
});
