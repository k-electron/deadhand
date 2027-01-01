// Long random play on several devices, both profiles, both builds, against one account: pages closed at any write, full
// storage, no network, resets, rollbacks. Each run is marked with a word of its own, and the test keeps its own account
// of where each word may be and which have been given up. PROFILES_LONG=30 plays thirty worlds
// of each kind, about two and a half minutes, and PROFILES_FROM starts at another seed.
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// gzip in step, so that a seed always plays out the same way.
vi.mock('../src/run/transfer', async (original) => {
  const zlib = await import('node:zlib');
  return {
    ...(await original<typeof import('../src/run/transfer')>()),
    pipe: async (bytes: Uint8Array, through: unknown) =>
      new Uint8Array(through instanceof CompressionStream ? zlib.gzipSync(bytes, { level: 1 }) : zlib.gunzipSync(bytes)),
  };
});

import { decodeDoc } from '../src/cloud/doc';
import { little, sideOf } from '../src/cloud/side';
import { STATE_KEY, type Choice, type CloudSync } from '../src/cloud/sync';
import type { Bundle } from '../src/run/bundle';
import { profileView, resetProfile, type ProfileId } from '../src/run/profiles';
import { resetId } from '../src/run/reset';
import { finishWrites } from '../src/run/save';
import { BEFORE, gather } from '../src/run/transfer';
import { ANN, cut, Device, FakeStore, locks, memory, Pair, World } from './cloud-kit';

vi.stubGlobal('navigator', { locks: { query: async () => ({ held: [...locks].map((name) => ({ name })), pending: [] }) } });

const LONG = !!process.env.PROFILES_LONG;
const IDS = [1, 2] as const;

// The build that is live, which a device may be rolled back to.
const OLD = '4bfb35d';
const root = join(__dirname, '..');
const oldDir = join(root, `.old-chaos-${process.pid}`);
const hasOld = (() => {
  try { execFileSync('git', ['cat-file', '-e', `${OLD}^{commit}`], { cwd: root, stdio: 'ignore' }); return true; } catch { return false; }
})();
let old: { CloudSync: typeof CloudSync; resetProgress: typeof import('../src/run/reset').resetProgress };
beforeAll(async () => {
  if (!hasOld) return;
  mkdirSync(oldDir, { recursive: true });
  execFileSync('tar', ['-x', '-C', oldDir], { input: execFileSync('git', ['archive', OLD, 'src'], { cwd: root, maxBuffer: 1 << 28 }) });
  const from = (file: string) => import(/* @vite-ignore */ join(oldDir, file));
  old = { CloudSync: (await from('src/cloud/sync.ts')).CloudSync, resetProgress: (await from('src/run/reset.ts')).resetProgress };
});
afterAll(() => rmSync(oldDir, { recursive: true, force: true }));

// ---------- Words ----------

/** The words a save holds: every run booked, and one under way past its first door. */
function wordsIn(bundle: Bundle): string[] {
  const side = sideOf(bundle, 0);
  const all = side.meta.history.map((r) => r.seed);
  if (side.run && (side.run.visited.length + side.run.act > 1)) all.push(side.run.seed);
  return all.filter((w) => w.startsWith('w'));
}
/** A career counts each run once. */
function counted(bundle: Bundle, where: string): void {
  const { meta } = sideOf(bundle, 0);
  const seeds = meta.history.map((r) => r.seed);
  expect(new Set(seeds).size, `${where}: a run twice in ${seeds.join()}`).toBe(seeds.length);
  if (meta.runs < 30) expect(meta.runs, `${where}: runs against ${seeds.join()}`).toBe(seeds.length);
}
const decoded = async (raw: string | null): Promise<Bundle | null> => {
  const got = await decodeDoc(raw, 99);
  expect(got.state, 'what is in the account').toMatch(/empty|ok/);
  return got.state === 'ok' ? got.doc.bundle : null;
};
const beforeOf = (view: Storage): Bundle | null => {
  const raw = view.getItem(BEFORE);
  return raw === null ? null : JSON.parse(raw) as Bundle;
};
const linkedIn = (view: Storage): boolean =>
  !!(JSON.parse(view.getItem(STATE_KEY) ?? 'null') as { account?: string } | null)?.account;

// ---------- A world ----------

interface Box { pair: Pair; was: Device | null }

class Story {
  readonly w: World;
  readonly boxes: Box[] = [];
  /** Which profiles a word may be found in. */
  readonly may = new Map<string, Set<ProfileId>>();
  /** The player threw these away: a reset, or a choice of the other save. */
  readonly gone = new Set<string>();
  /** Resets of a linked save, by profile: a word made where one has not arrived may go with it. */
  readonly resets: Record<ProfileId, string[]> = { 1: [], 2: [] };
  readonly log: string[] = [];
  /** Words the account has held. */
  private readonly sent = new Set<string>();
  /**
   * Not sent when the account's save was replaced by a choice: set aside for Undo on the device that has them. Still
   * to be found, but no longer owed a place in a profile.
   */
  readonly aside = new Set<string>();
  /** The account's copies as last seen. */
  private last: Partial<Record<ProfileId, { career: string; epoch: number; little: boolean }>> = {};
  private n = 0;
  private made: Record<ProfileId, number> = { 1: 0, 2: 0 };

  constructor(readonly seed: number) { this.w = new World(seed); }
  get dice() { return this.w.dice; }

  view(box: Box, id: ProfileId): Storage { return profileView(box.pair.base, id); }
  here(box: Box, id: ProfileId): string[] { return wordsIn(gather(this.view(box, id))); }

  /** Everything anywhere that belongs to a profile, by place. */
  async places(): Promise<{ id: ProfileId; where: string; words: string[]; now: boolean }[]> {
    const out: { id: ProfileId; where: string; words: string[]; now: boolean }[] = [];
    for (const box of this.boxes) {
      for (const id of IDS) {
        const view = this.view(box, id);
        const bundle = gather(view);
        counted(bundle, `${box.pair.one.name} P${id}`);
        out.push({ id, where: `${box.pair.one.name} P${id}`, words: wordsIn(bundle), now: true });
        const kept = beforeOf(view);
        if (kept) out.push({ id, where: `${box.pair.one.name} P${id} undo`, words: wordsIn(kept), now: false });
      }
    }
    const account = this.w.account();
    for (const [id, cloud] of [[1, account], [2, account.two]] as const) {
      const doc = await decoded(cloud.doc);
      if (doc) {
        counted(doc, `account ${id}`);
        out.push({ id, where: `account ${id}`, words: wordsIn(doc), now: true });
      }
      const spare = await decoded(cloud.before);
      if (spare) out.push({ id, where: `account ${id} before`, words: wordsIn(spare), now: false });
    }
    return out;
  }

  /** Notes what a replacement of an account's save leaves behind. */
  private async replaced(): Promise<void> {
    const account = this.w.account();
    for (const [id, cloud] of [[1, account], [2, account.two]] as const) {
      const got = await decodeDoc(cloud.doc, 99);
      if (got.state !== 'ok') continue;
      const now = { career: got.doc.career, epoch: got.doc.epoch, little: little(sideOf(got.doc.bundle, 0)) };
      const was = this.last[id];
      const kept = wordsIn(got.doc.bundle);
      for (const word of kept) this.sent.add(word);
      if (was && (now.career !== was.career || now.epoch > was.epoch)) {
        for (const [word, ids] of this.may) {
          if (ids.size !== 1 || !ids.has(id) || kept.includes(word)) continue;
          // A save with nothing to miss is replaced without asking, as the live build does it.
          if (was.little && now.epoch > was.epoch) this.gone.add(word);
          else if (!this.sent.has(word)) this.aside.add(word);
        }
      }
      this.last[id] = now;
    }
  }

  async check(at: string): Promise<void> {
    await this.replaced();
    const places = await this.places();
    const found = new Set<string>();
    for (const p of places) {
      for (const word of p.words) {
        const of = [...this.may.get(word) ?? []];
        expect(of.includes(p.id), `${at}: ${word} of Profile ${of} is in ${p.where}\n${this.story()}`).toBe(true);
        found.add(word);
      }
    }
    // A change cut off and not yet finished holds what it has not written.
    for (const box of this.boxes) {
      const notes = ['deadhand.upgrading', 'deadhand2.upgrading', 'deadhand2.both'].map((k) => box.pair.base.getItem(k) ?? '').join();
      for (const word of this.may.keys()) if (notes.includes(`\\"${word}\\"`)) found.add(word);
    }
    for (const word of this.may.keys()) {
      if (!this.gone.has(word)) expect(found.has(word), `${at}: ${word} is nowhere\n${this.story()}`).toBe(true);
    }
  }

  story(): string { return this.log.slice(-Number(process.env.PROFILES_LOG ?? 40)).join('\n'); }

  // ---------- Playing ----------

  /** The device that plays profile `id` of a box: its view, or on the old build the storage itself. */
  private hand(box: Box, id: ProfileId): Device { return box.was ?? box.pair.of(id); }

  play(box: Box, id: ProfileId, finish: boolean): void {
    const d = this.hand(box, id);
    const run = d.run;
    // Goes on with the run that is waiting, whose word it already has.
    if (run && run.visited.length + run.act > 1 && this.dice.chance(0.5)) {
      d.playRoom();
      if (finish) d.abandon();
      return;
    }
    // History keeps thirty: fewer, so that every word stays to be looked for.
    if (this.made[id] >= 24) return;
    this.made[id]++;
    const word = `w${id}.${++this.n}`;
    this.may.set(word, new Set([id]));
    const learned = this.view(box, id).getItem('deadhand.learned') ?? '';
    if (this.resets[id].some((r) => !learned.includes(r))) this.gone.add(word);
    // Nor where the account's save has since been replaced and this device has not heard: it will be set aside there.
    const st = JSON.parse(this.view(box, id).getItem(STATE_KEY) ?? 'null') as { career?: string; epoch?: number } | null;
    const doc = this.last[id];
    if (st?.career && doc?.career === st.career && doc.epoch > st.epoch!) this.gone.add(word);
    this.log.push(`  ${word}`);
    d.startRun({ seed: word });
    d.playRoom();
    if (finish) { d.playRoom(); d.abandon(); }
  }

  /** Answers what is asked, and says what the answer throws away. */
  async answer(box: Box, id: ProfileId, d: Device): Promise<void> {
    const q = d.question;
    if (!q) return;
    const choice: Choice = q.choices.includes('both') && this.dice.chance(0.6) ? 'both'
      : this.dice.pick(q.choices.filter((c) => c !== 'stop'));
    const account = this.w.account();
    const cloud = await decoded((id === 2 ? account.two : account).doc);
    const mine = this.here(box, id);
    const theirs = cloud ? wordsIn(cloud) : [];
    const trivial = !cloud || little(sideOf(gather(this.view(box, id)), 0));
    this.log.push(`${box.pair.one.name} answers ${q.kind} of P${id} with ${choice}: mine [${mine}] theirs [${theirs}]`);
    if (choice === 'both') for (const word of mine) this.may.get(word)!.add(2);
    const chosen = choice === 'here' || choice === 'replace' || choice === 'bring' || choice === 'upload' ? mine : theirs;
    // An answer cut off half way is finished at the next start, so what it gives up counts as given up.
    if (box.pair.base.trip && q.kind !== 'runs' && choice !== 'both') {
      for (const word of [...mine, ...theirs]) if (!chosen.includes(word)) this.gone.add(word);
    }
    await d.answer(choice);
    await box.pair.quiet();
    // Out of date, or waiting: asked again, and nothing is to have been given up.
    if (d.question || !['saved', 'waiting'].includes(d.status.state)) return;
    const after = this.here(box, id);
    if (choice === 'both') {
      // Nothing of either may be missing or mixed, whichever way the round went.
      const got = [this.here(box, 1).sort(), this.here(box, 2).sort()];
      if (got[1]!.join() === mine.sort().join()) expect(got[0], `keep both\n${this.story()}`).toEqual(theirs.sort());
      return;
    }
    if (q.kind === 'runs') return;
    const kept = chosen;
    if (kept.some((word) => !after.includes(word))) return;
    if (q.kind === 'first' && !trivial) await this.check(`set aside after "${choice}"`);
    // A choice replaces the save everywhere: what another device had not sent is set aside there.
    for (const [word, ids] of this.may) if (ids.size === 1 && ids.has(id) && !kept.includes(word)) this.gone.add(word);
    for (const word of [...mine, ...theirs]) if (!kept.includes(word)) this.gone.add(word);
  }

  async reset(box: Box, id: ProfileId): Promise<void> {
    const view = this.view(box, id);
    const linked = linkedIn(view);
    const mark = resetId(this.w.time, `r${++this.n}`);
    const local = [...this.here(box, id), ...wordsIn(beforeOf(view) ?? {})];
    const everywhere = linked ? [...this.may].filter(([, ids]) => ids.has(id)).map(([word]) => word) : [];
    const signedIn = !(box.was ?? box.pair.of(id)).store.signedOut;
    this.log.push(`${box.pair.one.name} resets P${id}${linked ? ' (linked)' : ''}`);
    const done = (): void => {
      for (const word of [...everywhere, ...local]) this.gone.add(word);
      if (linked) this.resets[id].push(mark);
    };
    // One cut off half way is finished at the next start: the player asked for it, so it counts as asked.
    done();
    if (box.was) {
      old.resetProgress(box.pair.base, mark, signedIn);
      box.was.reload();
      return;
    }
    resetProfile(box.pair.base, id, mark, signedIn);
    if (id === box.pair.open) await box.pair.launch();
    else await box.pair.clouds.other.sync('launch');
    await box.pair.quiet();
  }

  // ---------- The two builds ----------

  private builds = 0;

  rollBack(box: Box): void {
    const { base } = box.pair;
    const store = new FakeStore(this.w.clouds);
    // The old build knows of two keys.
    store.remove = async () => { this.w.account().put(null); this.w.account().before = null; };
    let n = 0;
    const of = `${box.pair.one.name}-old${++this.builds}`;
    const d: Device = new Device(this.w, of, 0, base, store, () => {
      d.sync = new old.CloudSync({
        storage: base, store, now: () => this.w.time, random: () => `${of}-${++n}`, calm: () => true, idle: () => true, applied: () => {},
      });
    });
    d.reload();
    box.was = d;
    this.log.push(`${box.pair.one.name} rolled back`);
  }

  async forward(box: Box): Promise<void> {
    box.was = null;
    this.log.push(`${box.pair.one.name} forward`);
    await box.pair.launch();
  }
}

// ---------- One step ----------

interface Kind {
  devices: number; steps: number; rollback: boolean; cuts: boolean; resets: boolean; full: boolean;
  /** Nobody plays Profile 2 before signing in, so that "Keep both" is on offer. */
  single?: boolean;
}

async function step(s: Story, k: Kind): Promise<void> {
  const { dice, w } = s;
  const box = dice.pick(s.boxes);
  const p = box.pair;
  const name = p.one.name;
  const id: ProfileId = box.was ? 1 : p.open;
  const r = dice.next();
  locks.clear();
  /** Perhaps closed, or out of room, at some write in the middle of it; then the game is opened again. */
  const closing = async (what: () => Promise<unknown>): Promise<void> => {
    if (!k.cuts || !dice.chance(0.2)) {
      // A full storage refuses what it refuses, and play goes on unsaved.
      try { await what(); } catch (err) { if (p.base.quota === Infinity) throw err; s.log.push(`  (${(err as Error).message})`); }
      return;
    }
    const how = dice.pick(['closed', 'closed', 'full', 'stuck'] as const);
    const at = dice.int(14);
    s.log.push(`  (${how} at write ${at})`);
    cut({ storage: p.base }, at, how);
    await what().catch(() => {});
    if (!box.was) await p.quiet();
    p.base.trip = null;
    if (box.was) { box.was.reload(); finishWrites(p.base); } else await p.launch();
  };

  if (r < 0.28) {
    const finish = dice.chance(0.65);
    s.log.push(`${name} plays P${id} ${finish ? 'and finishes' : 'and leaves it'}`);
    if (p.base.quota === Infinity) s.play(box, id, finish);
  } else if (r < 0.38) {
    if (box.was) return;
    s.log.push(`${name} switches to P${3 - id}`);
    await closing(() => p.launch((3 - id) as ProfileId));
  } else if (r < 0.62) {
    const why = dice.pick(['launch', 'auto', 'button'] as const);
    s.log.push(`${name} syncs (${why})`);
    await closing(async () => {
      if (box.was) await box.was.go(why);
      else if (why === 'launch') await p.launch();
      else if (why === 'button') await p.syncNow();
      else { await p.tick(); await p.clouds.open.sync('auto'); await p.quiet(); }
    });
  } else if (r < 0.74) {
    const d = box.was ?? p.of(id);
    if (d.question) await closing(() => s.answer(box, id, d));
  } else if (r < 0.80) {
    const offline = !(box.was ?? p.one).store.offline;
    s.log.push(`${name} ${offline ? 'goes offline' : 'comes online'}`);
    if (box.was) box.was.store.offline = offline;
    else p.set({ offline });
  } else if (r < 0.82) {
    if (!k.resets) return;
    const which: ProfileId = box.was ? 1 : dice.pick(IDS);
    await closing(() => s.reset(box, which));
  } else if (r < 0.88) {
    if (r < 0.84 || !k.rollback || !hasOld) return;
    if (box.was) await s.forward(box);
    else s.rollBack(box);
  } else if (r < 0.92) {
    if (box.was || !p.clouds.open.on) return;
    // Another tab in a run of one of them.
    const which = dice.pick(IDS);
    const owner = JSON.parse(s.view(box, which).getItem('deadhand.tab') ?? 'null') as string | null;
    if (owner) locks.add(`${which === 2 ? 'deadhand2' : 'deadhand'}.playing.${owner}`);
    if (which === p.open) p.elsewhere = true;
    s.log.push(`${name} syncs with a run of P${which} in another tab`);
    await p.syncNow();
    p.elsewhere = false;
    locks.clear();
  } else if (r < 0.95) {
    if (!k.full) return;
    p.base.quota = p.base.quota === Infinity ? p.base.used() + dice.int(600) : Infinity;
    s.log.push(`${name} storage ${p.base.quota === Infinity ? 'has room' : 'is full'}`);
  } else if (r < 0.97) {
    if (box.was || p.base.quota !== Infinity || !p.clouds.open.on) return;
    s.log.push(`${name} signs out and in`);
    p.set({ signedOut: true });
    p.clouds.signedOut();
    if (dice.chance(0.5)) s.play(box, id, true);
    await p.signIn(ANN);
  }
  w.pass(dice.chance(0.04) ? 60 * 24 : dice.int(5));
}

/** Everyone on this build, online, with room, answering what is asked, until nothing moves. */
async function settle(s: Story): Promise<void> {
  for (const box of s.boxes) {
    box.pair.base.quota = Infinity;
    if (box.was) await s.forward(box);
    box.pair.set({ offline: false, signedOut: false });
  }
  for (let round = 0; round < 5; round++) {
    for (const box of s.boxes) {
      for (const id of IDS) {
        s.w.pass(3);
        s.log.push(`settle ${box.pair.one.name} P${id}`);
        await box.pair.launch(id);
        if (!box.pair.clouds.open.on) await box.pair.signIn(ANN);
        await box.pair.syncNow();
        for (let i = 0; i < 4 && box.pair.of(id).question; i++) await s.answer(box, id, box.pair.of(id));
        s.w.pass(3);
        await box.pair.syncNow();
        s.log.push(`  -> ${JSON.stringify(box.pair.of(id).status).slice(0, 60)} [${s.here(box, id)}]`);
        await s.check('settling');
      }
    }
  }
}

async function world(seed: number, k: Kind): Promise<void> {
  const s = new Story(seed);
  for (let i = 0; i < k.devices; i++) {
    const pair = s.w.pair(`d${i}`, memory());
    s.boxes.push({ pair, was: null });
    await pair.launch();
  }
  // Some have played before signing in, and some sign in at once.
  for (const box of s.boxes) {
    for (const id of k.single ? IDS.slice(0, 1) : IDS) {
      await box.pair.launch(id);
      for (let i = s.dice.int(id === 1 ? 3 : 2); i > 0; i--) s.play(box, id, s.dice.chance(0.7));
    }
    if (s.dice.chance(k.single && s.boxes[0] === box ? 1 : k.single ? 0.2 : 0.6)) {
      s.log.push(`${box.pair.one.name} signs in`);
      await box.pair.signIn(ANN);
    }
    s.w.pass(3);
  }
  await s.check('before');
  for (let i = 0; i < k.steps; i++) {
    // A device not yet signed in does so sooner or later.
    const late = s.boxes.find((b) => !b.was && !b.pair.clouds.open.on && b.pair.base.quota === Infinity);
    if (late && s.dice.chance(0.08)) {
      s.log.push(`${late.pair.one.name} signs in`);
      await late.pair.signIn(ANN);
    }
    await step(s, k);
    await s.check(`step ${i}`);
  }
  await settle(s);

  const now = (await s.places()).filter((p) => p.now);
  for (const id of IDS) {
    const all = now.filter((p) => p.id === id);
    const account = all.find((p) => p.where === `account ${id}`)?.words.slice().sort() ?? [];
    for (const p of all) expect(p.words.slice().sort(), `${p.where} against account ${id}\n${s.story()}`).toEqual(account);
  }
  const ended = new Set(now.flatMap((p) => p.words));
  for (const word of s.may.keys()) {
    if (!s.gone.has(word) && !s.aside.has(word)) expect(ended.has(word), `${word} is not in either profile at the end\n${s.story()}`).toBe(true);
  }
}

async function many(k: Kind, from: number, count: number): Promise<void> {
  const failed: string[] = [];
  for (let seed = from; seed < from + count; seed++) {
    try {
      await world(seed, k);
    } catch (err) {
      failed.push(`seed ${seed}: ${(err as Error).message}`);
      if (failed.length >= Number(process.env.PROFILES_FAILS ?? 3)) break;
    }
  }
  expect(failed.join('\n\n')).toBe('');
}

const N = LONG ? Number(process.env.PROFILES_LONG) > 1 ? Number(process.env.PROFILES_LONG) : 30 : 2;
const STEPS_EACH = LONG ? 90 : 50;
const FROM = Number(process.env.PROFILES_FROM ?? 0);

describe('two profiles, several devices and a lot of chance', () => {
  it('plays and syncs', () => many({ devices: 2, steps: STEPS_EACH, rollback: false, cuts: false, resets: false, full: false }, FROM + 1, N), 600_000);
  it('with pages closed and storage full', () => many({ devices: 3, steps: STEPS_EACH, rollback: false, cuts: true, resets: false, full: true }, FROM + 5001, N), 600_000);
  it('with two saves meeting and an empty second profile', () => many({ devices: 3, steps: 14, rollback: false, cuts: true, resets: false, full: true, single: true }, FROM + 17001, N), 600_000);
  it('with resets', () => many({ devices: 2, steps: STEPS_EACH, rollback: false, cuts: true, resets: true, full: false }, FROM + 9001, N), 600_000);
  it.skipIf(!hasOld)('with the release taken back and put forward', () => many({ devices: 2, steps: STEPS_EACH, rollback: true, cuts: true, resets: true, full: true }, FROM + 13001, N), 600_000);
});
