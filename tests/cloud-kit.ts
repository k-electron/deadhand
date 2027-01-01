// A cloud that misbehaves on request, and devices that play real careers against it.
import { signal } from '@preact/signals';
import { expect, vi } from 'vitest';
import { connect, type Clouds } from '../src/cloud';
import type { Screen } from '../src/game/contracts';
import { openProfiles, profileView, resetProfile, type ProfileId } from '../src/run/profiles';
import { CloudSync, type Choice, type Question, type Status, type Why } from '../src/cloud/sync';
import { StoreError, type Account, type Store } from '../src/cloud/store';
import { decodeDoc, type CloudDoc } from '../src/cloud/doc';
import { keyOf, sideOf } from '../src/cloud/side';
import { restoreRoom, ROOMS, type RoomId } from '../src/run/bar';
import { shelf, type Bundle } from '../src/run/bundle';
import { CONTRACTS, judge, togglePin } from '../src/run/contracts';
import { addMastery } from '../src/run/mastery';
import { buyPerk, PERKS } from '../src/run/perks';
import { resetId, resetProgress } from '../src/run/reset';
import { completeNode, enterNode, newRun, openStairs, climb, reachable, settle, type Settlement } from '../src/run/run';
import { claimRun, clearRun, loadMeta, loadRun, saveMeta, saveRun, saveSession } from '../src/run/save';
import type { UpgradeStep } from '../src/run/steps';
import { BEFORE, gather } from '../src/run/transfer';
import { readNotes, upgrade, upgradeStored } from '../src/run/upgrade';
import type { CharacterId, MetaState, RunState } from '../src/shared/types';

export function memory(init: Record<string, string> = {}): Storage & {
  all(): Record<string, string>; full: boolean; quota: number; used(): number;
  /** Asked before every change: throwing is the change not happening. */
  trip: ((op: 'set' | 'remove') => void) | null;
} {
  const data = new Map(Object.entries(init));
  return {
    full: false,
    quota: Infinity,
    trip: null,
    used: () => [...data].reduce((n, [k, v]) => n + k.length + v.length, 0),
    get length() { return data.size; },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem(k) {
      this.trip?.('remove');
      data.delete(k);
    },
    setItem(k, v) {
      this.trip?.('set');
      const grows = k.length + v.length - (data.has(k) ? k.length + data.get(k)!.length : 0);
      if (this.full || (grows > 0 && this.used() + grows > this.quota)) throw new Error('QuotaExceededError');
      data.set(k, v);
    },
    all: () => Object.fromEntries([...data].sort(([a], [b]) => (a < b ? -1 : 1))),
  };
}

/** A repeatable source of chance. */
export function dice(seed: number) {
  let s = seed >>> 0;
  const next = (): number => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (n: number): number => Math.floor(next() * n),
    chance: (p: number): boolean => next() < p,
    pick: <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)]!,
  };
}

/** What one account keeps. */
export class Cloud {
  doc: string | null = null;
  before: string | null = null;
  /** Every value the document has had, for reads that lag behind. */
  past: (string | null)[] = [null];
  private second: Cloud | undefined;
  /** What the same account keeps for Profile 2, under its own two keys. */
  get two(): Cloud { return (this.second ??= new Cloud()); }
  put(doc: string | null): void {
    this.doc = doc;
    this.past.push(doc);
  }
}

export class FakeStore implements Store {
  account: Account = { id: 'ann', name: 'Ann', guest: false };
  offline = false;
  signedOut = false;
  wrongApp = false;
  /** How many writes behind the next read is. */
  stale = 0;
  /** The write arrives and the reply does not. */
  loseReply = false;
  /** The write is said to have worked and did not. */
  loseWrite = false;
  /** The document is stored cut short. */
  cut = false;
  /** Calls left before the allowance is spent. */
  allowance = Infinity;
  /** Ticks each call takes. */
  slow = 0;
  /** A removal gets this far: that many of its four deletes happen, and the next fails. */
  failRemove = Infinity;
  calls: string[] = [];
  /** What the reads of this round returned. */
  reads: string[] = [];
  private readonly clouds: Map<string, Cloud>;
  private readonly profile: 1 | 2;
  constructor(clouds: Map<string, Cloud>, profile: 1 | 2 = 1) {
    this.clouds = clouds;
    this.profile = profile;
  }

  /** The account's copies, whichever profile's. */
  private get all(): Cloud {
    let c = this.clouds.get(this.account.id);
    if (!c) this.clouds.set(this.account.id, (c = new Cloud()));
    return c;
  }

  /** This profile's. */
  get cloud(): Cloud {
    return this.profile === 2 ? this.all.two : this.all;
  }

  private async call(name: string): Promise<void> {
    this.calls.push(this.profile === 2 ? `${name}.2` : name);
    for (let i = 0; i < this.slow; i++) await new Promise((r) => setTimeout(r, 0));
    if (this.wrongApp) throw new StoreError('wrong-app');
    if (this.signedOut) throw new StoreError('signed-out');
    if (this.offline) throw new StoreError('offline');
    if (this.allowance-- <= 0) throw new StoreError('allowance-spent');
  }

  async who(): Promise<Account> {
    await this.call('who');
    return { ...this.account };
  }

  async read(): Promise<string | null> {
    await this.call('read');
    const { past, doc } = this.cloud;
    const got = this.stale ? past[Math.max(0, past.length - 1 - this.stale)]! : doc;
    if (got) this.reads.push(got);
    return got;
  }

  async write(doc: string): Promise<void> {
    await this.call('write');
    if (this.loseWrite) return;
    this.cloud.put(this.cut ? doc.slice(0, Math.floor(doc.length / 2)) : doc);
    if (this.loseReply) throw new StoreError('offline');
  }

  async writeBefore(doc: string): Promise<void> {
    await this.call('writeBefore');
    this.cloud.before = doc;
  }

  async remove(): Promise<void> {
    await this.call('remove');
    // The four keys, in the order the Puter store takes them.
    const { all } = this;
    const steps = [() => { all.before = null; }, () => { all.two.before = null; }, () => all.two.put(null), () => all.put(null)];
    for (const [i, step] of steps.entries()) {
      if (this.failRemove === i) throw new StoreError('offline');
      step();
    }
  }
}

/** What one booking of a run was worth, as the game reported it. */
export interface Payment { key: string; character: CharacterId; markers: number; xp: number; runs: number; wins: number; kills: number }

/** The test's own book of what was paid, kept apart from the code under test. */
export class Ledger {
  readonly paid = new Map<string, Payment[]>();
  /** Runs seen in progress past their first door. */
  readonly begun = new Set<string>();
  /** The most levels of each perk and every room anyone bought. */
  readonly perks = new Map<string, number>();
  readonly rooms = new Set<string>();
  readonly contracts = new Set<string>();

  book(run: RunState, got: Settlement, won: boolean): void {
    const beyond = !!run.beyond;
    const key = `${run.id}${beyond ? '+' : ''}`;
    const rooms = beyond ? run.stats.roomsCleared - run.beyond!.counted.rooms : (run.act - 1) * run.map.rows + run.visited.length;
    // A climb that got nowhere is closed and counts for nothing.
    const nothing = beyond && rooms <= 0 && run.visited.length === 0;
    const p: Payment = {
      key, character: run.character, markers: got.markers, xp: got.mastery?.gained ?? 0, runs: beyond ? 0 : 1,
      wins: !beyond && won ? 1 : 0, kills: nothing ? 0 : run.stats.kills - (beyond ? run.beyond!.counted.kills : 0),
    };
    this.paid.set(key, [...(this.paid.get(key) ?? []), p]);
  }

  /** What each run is worth: the larger of each figure over its bookings. */
  best(): Payment[] {
    return [...this.paid.values()].map((all) => all.reduce((a, b) => ({
      ...a, markers: Math.max(a.markers, b.markers), xp: Math.max(a.xp, b.xp), runs: Math.max(a.runs, b.runs),
      wins: Math.max(a.wins, b.wins), kills: Math.max(a.kills, b.kills),
    })));
  }
}

let runs = 0;
let ids = 0;
export const CHARACTERS_HERE: CharacterId[] = ['gunslinger', 'counter'];

export class Device {
  readonly storage: ReturnType<typeof memory>;
  readonly store: FakeStore;
  readonly name: string;
  private readonly world: World;
  /** Its clock is off by this much. */
  skew: number;
  playing = false;
  fighting = false;
  steps: readonly UpgradeStep[] = [];
  applied = 0;
  sync!: CloudSync;
  /** What was paid on it, as the test saw it. Each profile of a device has its own. */
  ledger: Ledger;
  private second: FakeStore | undefined;
  /** For a device whose engines are made elsewhere (a `Pair`): what opening the game afresh does. */
  private readonly reopen: (() => void) | undefined;

  constructor(world: World, name: string, skew = 0, storage = memory(), store = new FakeStore(world.clouds), reopen?: () => void) {
    this.world = world;
    this.ledger = world.ledger;
    this.storage = storage;
    this.name = name;
    this.skew = skew;
    this.store = store;
    this.reopen = reopen;
    if (!reopen) this.reload();
  }

  /** For `connect`, which asks for a store for each profile. */
  storeFor(id: 1 | 2): FakeStore {
    return id === 1 ? this.store : (this.second ??= new FakeStore(this.world.clouds, 2));
  }

  get version(): number { return Math.max(3, ...this.steps.map((s) => s.to)); }
  now = (): number => this.world.time + this.skew;

  /** The game is opened afresh. */
  reload(): void {
    if (this.reopen) return this.reopen();
    this.sync = new CloudSync({
      storage: this.storage, store: this.store, now: this.now,
      random: () => `${this.name}-${++ids}`,
      calm: () => !this.fighting,
      idle: () => !this.playing,
      applied: () => { this.applied++; },
      steps: this.steps,
    });
  }

  // ---------- Playing, as the controller does it ----------

  get meta(): MetaState { return loadMeta(this.storage); }
  get run(): RunState | null { return loadRun(this.storage); }
  get status(): Status { return this.sync.status.value; }
  get question(): Question | null { return this.status.state === 'ask' ? this.status.question : null; }

  private saveMeta(meta: MetaState): void {
    saveMeta(this.storage, meta);
    this.stamp();
  }
  /** An older build writes its own version number, whatever the loader in this test says. */
  private stamp(): void {
    for (const k of ['deadhand.meta', 'deadhand.meta.bak']) {
      const raw = this.storage.getItem(k);
      if (raw) this.storage.setItem(k, JSON.stringify({ ...JSON.parse(raw), version: this.version }));
    }
  }
  private note(meta: MetaState): void {
    for (const c of meta.contracts) this.ledger.contracts.add(c);
  }

  change(f: (meta: MetaState) => void): void {
    const meta = this.meta;
    f(meta);
    this.note(meta);
    this.saveMeta(meta);
  }

  private finish(run: RunState, won: boolean): void {
    this.change((m) => this.ledger.book(run, settle(run, m, won, { at: this.now() }), won));
    clearRun(this.storage);
    this.storage.removeItem('deadhand.screen');
  }

  startRun(o: { character?: CharacterId; seed?: string; daily?: boolean } = {}): RunState {
    const old = this.run;
    if (old && old.visited.length + old.act > 1) this.finish(old, false);
    const run = newRun({
      character: o.character ?? 'gunslinger', stake: 0, seed: o.seed ?? `s${++runs}`, daily: !!o.daily, meta: this.meta,
      id: `run${++runs}`,
    });
    claimRun(this.storage, this.name);
    this.change((m) => { m.last = { character: run.character, sidearm: 'peacemaker', deckId: 'standard', sidegrade: false }; });
    saveRun(this.storage, run);
    return run;
  }

  /** Walks through one door and wins what is behind it. */
  playRoom(kills = 7, won = true): void {
    const run = this.run ?? this.startRun();
    if (run.beyond?.mode === 'stairs') { climb(run, 'endless'); run.beyond.choosing = false; }
    const doors = reachable(run);
    if (!doors.length) return;
    const node = enterNode(run, doors[0]!);
    this.ledger.begun.add(run.id!);
    if (!won) {
      run.hp = 0;
      this.finish(run, false);
      return;
    }
    run.stats.roomsCleared++;
    run.stats.kills += kills;
    run.stats.realTime += 30;
    run.stats.handCounts.flush = (run.stats.handCounts.flush ?? 0) + 1;
    this.change((m) => {
      judge({ meta: m, run, end: null, room: {
        kind: node.kind, act: run.act, hands: ['pair', 'flush'], discards: 0, bigDiscard: 0, discardsLeft: 1, hits: 2, dashes: 2,
        bestMulti: 2, multi: 0, handAt: 0, seconds: 40, hp: run.hp, gold: run.gold, cleared: true,
      } });
    });
    if (node.kind === 'boss' && run.act === 3 && run.beyond?.mode !== 'endless') {
      completeNode(run);
      if (run.beyond) { this.finish(run, true); return; }
      this.change((m) => this.ledger.book(run, settle(run, m, true, { at: this.now() }), true));
      openStairs(run);
    } else {
      completeNode(run);
    }
    saveRun(this.storage, run);
    saveSession(this.storage, run, { id: 'rest' }, null);
    this.stamp();
  }

  /** "Reset progress": the game is opened afresh straight after. */
  reset(): void {
    resetProgress(this.storage, resetId(this.now(), `${this.name}-${++ids}`), !this.store.signedOut);
    this.reload();
  }

  abandon(): void {
    const run = this.run;
    if (run) this.finish(run, false);
  }

  buy(perk: string): boolean {
    let ok = false;
    this.change((m) => {
      ok = buyPerk(m, perk);
      if (ok) this.ledger.perks.set(perk, Math.max(this.ledger.perks.get(perk) ?? 0, m.perks[perk]!));
    });
    return ok;
  }

  restore(room: RoomId): boolean {
    let ok = false;
    this.change((m) => { ok = restoreRoom(m, room); if (ok) this.ledger.rooms.add(room); });
    return ok;
  }

  pin(): void { this.change((m) => togglePin(m, this.world.dice.pick(CONTRACTS).id)); }

  /** The app is updated: the next start runs the steps. */
  upgrade(steps: readonly UpgradeStep[]): void {
    const run = this.run;
    if (run && run.visited.length + run.act > 1 && steps.some((s) => s.resets?.includes('run'))) {
      this.ledger.book(run, settle(structuredClone(run), this.meta, false, { closed: true }), false);
    }
    this.steps = steps;
    upgradeStored(this.storage, steps);
    this.reload();
  }

  // ---------- Syncing ----------

  async go(why: Why = 'button'): Promise<Status> {
    this.store.reads = [];
    if (!this.sync.on) await this.sync.start();
    else await this.sync.sync(why);
    await this.arrivals();
    return this.status;
  }

  private receipt(run: RunState, pays: number): boolean {
    const key = `${run.id}${run.beyond ? '+' : ''}`;
    return !!this.meta.ended?.some((e) => e.id === key && (e.paid.markers ?? 0) >= pays);
  }

  /** A run that this build's update closes on its way in from the cloud was paid for as it arrived. */
  private async arrivals(): Promise<void> {
    if (!this.steps.some((s) => s.resets?.includes('run'))) return;
    for (const raw of this.store.reads) {
      const read = await decodeDoc(raw, 99);
      if (read.state !== 'ok') continue;
      const bundle = read.doc.bundle;
      const run = loadRun(shelf(bundle));
      if (!run || run.visited.length + run.act <= 1 || JSON.parse(bundle['deadhand.meta']!).version >= this.version) continue;
      const got = settle(structuredClone(run), loadMeta(shelf(bundle)), false, { closed: true });
      if (this.receipt(run, got.markers)) this.ledger.book(run, got, false);
    }
  }

  /** Answers the question on screen, noting what that pays. */
  async answer(choice: Choice): Promise<Status> {
    const q = this.question;
    if (!q) throw new Error(`${this.name}: no question, ${JSON.stringify(this.status)}`);
    this.store.reads = [];
    const mine = this.progress();
    const had = new Set(this.meta.ended?.map((e) => e.id));
    await q.answer(choice);
    if (q.kind === 'runs' && choice !== 'stop') {
      // Whichever run the round walked away from: what it read may be older than what is there now.
      const read = await decodeDoc(this.store.reads.at(-1) ?? null, 99);
      const side = choice === 'here' && read.state === 'ok' ? upgrade(read.doc.bundle, this.steps) : mine;
      const loser = loadRun(shelf(side));
      // Booked only if the answer was acted on: it may have been out of date, or have to wait.
      const key = loser ? `${loser.id}${loser.beyond ? '+' : ''}` : '';
      // Not when what was read had it finished already: then the question was out of date, and nothing was walked from.
      const over = read.state === 'ok' && loadMeta(shelf(read.doc.bundle)).ended?.some((e) => e.id === key);
      if (loser && !over && !had.has(key) && this.meta.ended?.some((e) => e.id === key)) {
        // Walked away from in the career that holds it, since what that career has done decides what it pays.
        this.ledger.book(loser, settle(structuredClone(loser), loadMeta(shelf(side)), false, { at: this.now() }), false);
      }
    }
    await this.arrivals();
    return this.status;
  }

  async doc(): Promise<CloudDoc | null> {
    const d = await decodeDoc(this.store.cloud.doc, 99);
    return d.state === 'ok' ? d.doc : null;
  }

  /** The progress stored here, as strings. */
  progress(): Bundle {
    const out = gather(this.storage);
    for (const k of ['deadhand.settings', 'deadhand.controls', 'deadhand.access', 'deadhand.hints']) delete out[k];
    return out;
  }
}

export class World {
  readonly clouds = new Map<string, Cloud>();
  readonly ledger = new Ledger();
  /** What was paid in Profile 2, on any device of a `Pair`. */
  readonly secondLedger = new Ledger();
  time = 1_900_000_000_000;
  readonly dice: ReturnType<typeof dice>;
  constructor(seed = 1) { this.dice = dice(seed); }
  device(name: string, skew = 0): Device { return new Device(this, name, skew); }
  /** A second tab of the game on the same device. */
  tab(of: Device, name: string): Device { return new Device(this, name, of.skew, of.storage); }
  pass(minutes: number): void { this.time += minutes * 60_000; }
  /** One account's copies; Profile 2's are under `.two`. */
  account(id = 'ann'): Cloud {
    let c = this.clouds.get(id);
    if (!c) this.clouds.set(id, (c = new Cloud()));
    return c;
  }
  pair(name: string, base = memory()): Pair { return new Pair(this, name, base); }
}

export const ANN: Account = { id: 'ann', name: 'Ann', guest: false };
export const BOB: Account = { id: 'bob', name: 'Bob', guest: false };

/** The locks of tabs in a run, across every `Pair`: a test file stubs `navigator.locks` with them. */
export const locks = new Set<string>();

/**
 * One device with both profiles, their engines made and joined by the game's own `connect`. `one` and `two` play and
 * answer as any `Device` does, each over its view of the one storage. The test file stubs `document`, `setInterval`
 * and `navigator`.
 */
export class Pair {
  readonly base: ReturnType<typeof memory>;
  readonly one: Device;
  readonly two: Device;
  /** Every request of this device, in order; those for Profile 2's document say so with `.2`. */
  readonly calls: string[] = [];
  /** Which profile is on screen. */
  open: ProfileId = 1;
  clouds!: Clouds;
  /** What `setInterval` and `visibilitychange` were given, by the last time the game was opened. */
  ticks: (() => void)[] = [];
  shown: (() => void)[] = [];
  /** Times cloud save replaced the profile not on screen, and the one on screen. */
  otherApplied = 0;
  adopted = 0;
  /** Another tab is playing the run of the open profile. */
  elsewhere = false;
  readonly screen = signal<Screen>({ id: 'title' });
  private fighting = false;
  private readonly world: World;

  constructor(world: World, name: string, base = memory()) {
    this.world = world;
    this.base = base;
    const device = (id: ProfileId, of: string): Device => {
      const view = profileView(base, id) as unknown as ReturnType<typeof memory>;
      view.all = () => Object.fromEntries(Array.from({ length: view.length }, (_, i) => view.key(i)!).sort().map((k) => [k, view.getItem(k)!]));
      const store = new FakeStore(world.clouds, id);
      store.calls = this.calls;
      return new Device(world, of, 0, view, store, () => this.start());
    };
    this.one = device(1, name);
    this.two = device(2, `${name}2`);
    this.two.ledger = world.secondLedger;
  }

  of(id: ProfileId): Device { return id === 1 ? this.one : this.two; }

  /** Puter's words for this device: who is signed in, and how well the network is. */
  set(o: Partial<Pick<FakeStore, 'account' | 'offline' | 'signedOut'>>): void {
    Object.assign(this.one.store, o);
    Object.assign(this.two.store, o);
  }

  /** The game is opened, or loaded again, on the open profile. */
  start(open: ProfileId = this.open): void {
    this.open = open;
    this.ticks = [];
    this.shown = [];
    vi.stubGlobal('setInterval', (f: () => void) => this.ticks.push(f));
    vi.stubGlobal('document', { hidden: false, addEventListener: (_: string, f: () => void) => this.shown.push(f) });
    vi.spyOn(Date, 'now').mockImplementation(() => this.world.time);
    openProfiles({ base: this.base, tab: null, lasts: true, loadable: () => true, reload: () => {} });
    const engines = new Set<ProfileId>();
    const game = {
      screen: this.screen, meta: signal(null), rev: signal(0), practice: signal(false),
      get world() { return null; },
      adopt: () => { this.adopted++; },
      playingElsewhere: async () => this.elsewhere,
    };
    Object.defineProperty(game, 'world', { get: () => (this.fighting ? { status: 'fighting' } : null) });
    this.clouds = connect(game as unknown as Parameters<typeof connect>[0], {
      base: this.base, profile: open, random: () => `${this.one.name}-${++ids}`,
      otherApplied: () => { this.otherApplied++; },
      store: (id) => {
        if (!engines.has(id)) {
          engines.add(id);
          return this.of(id).store;
        }
        // The one that only reads Profile 2's document for "Keep both": as the network is for Profile 2.
        const { account, offline, signedOut } = this.two.store;
        const extra = new FakeStore(this.world.clouds, id);
        return Object.assign(extra, { account, offline, signedOut, calls: this.calls });
      },
    });
    this.one.sync = this.clouds.first;
    this.two.sync = this.clouds.second;
  }

  /** Until neither engine has a round under way or waiting its turn. */
  async quiet(): Promise<void> {
    const queue = (s: CloudSync): Promise<unknown> => (s as unknown as { queue: Promise<unknown> }).queue;
    for (let i = 0; i < 4; i++) {
      await new Promise((r) => setTimeout(r, 0));
      await queue(this.clouds.first);
      await queue(this.clouds.second);
    }
  }

  /** Opens the game and lets its launch run its course. */
  async launch(open: ProfileId = this.open): Promise<this> {
    this.start(open);
    await this.quiet();
    return this;
  }
  /** Signs in: cloud save goes on for both. */
  async signIn(account: Account = ANN): Promise<this> {
    this.set({ account, signedOut: false });
    if (!this.clouds) await this.launch();
    await this.clouds.start();
    await this.quiet();
    return this;
  }
  /** "Sync now", as the screens do it. */
  async syncNow(): Promise<void> {
    await this.clouds.open.sync('button');
    await this.clouds.other.sync('launch');
    await this.quiet();
  }
  /** The 30-second look. */
  async tick(): Promise<void> {
    for (const f of this.ticks) f();
    await this.quiet();
  }
  /** The page comes back into view. */
  async back(): Promise<void> {
    for (const f of this.shown) f();
    await this.quiet();
  }
  async at(screen: Screen['id'], fighting = false): Promise<void> {
    this.fighting = fighting;
    this.screen.value = { id: screen } as Screen;
    await this.quiet();
  }

  /** "Reset progress" of either: the open one loads the page again, the other has its round. */
  async reset(id: ProfileId): Promise<void> {
    const of = this.of(id);
    resetProfile(this.base, id, resetId(this.world.time, `${of.name}-${++ids}`), !of.store.signedOut);
    if (id === this.open) this.start();
    else await this.clouds.other.sync('launch');
    await this.quiet();
  }
}

export const masteryPay = (xp: number): number => {
  const m = { ...loadMeta(shelf({})), mastery: {} };
  addMastery(m, 'gunslinger', xp);
  return m.markers;
};
const costOf = (m: MetaState): number =>
  PERKS.reduce((n, p) => n + p.costs.slice(0, m.perks[p.id] ?? 0).reduce((a, b) => a + b, 0), 0)
  + m.rooms.reduce((n, r) => n + ROOMS[r as RoomId].cost, 0);

/** The test's own account of the career against what the devices ended with. */
export function audit(w: World, d: Device, bonus = 0, reset: readonly string[] = [], label = d.name): void {
  const meta = d.meta;
  const ledger = d.ledger;
  const best = ledger.best();
  const sum = (f: (p: (typeof best)[number]) => number, over = best): number => over.reduce((n, p) => n + f(p), 0);
  const xp = (id: CharacterId): number => sum((p) => p.xp, best.filter((p) => p.character === id));

  const contractPay = meta.contracts.reduce((n, id) => n + CONTRACTS.find((c) => c.id === id)!.markers, 0);
  const levels = CHARACTERS_HERE.reduce((n, id) => n + masteryPay(xp(id)), 0);
  expect(meta.markers, `${label}: markers`).toBe(sum((p) => p.markers) + contractPay + levels + bonus - costOf(meta));
  expect(meta.markers, label).toBeGreaterThanOrEqual(0);
  expect(meta.runs, `${label}: runs`).toBe(sum((p) => p.runs));
  expect(meta.wins, `${label}: wins`).toBe(sum((p) => p.wins));
  for (const id of CHARACTERS_HERE) expect(meta.mastery[id] ?? 0, `${label}: xp of ${id}`).toBe(xp(id));
  expect(meta.totals.kills ?? 0, `${label}: kills`).toBe(sum((p) => p.kills));

  for (const c of ledger.contracts) expect(meta.contracts, `${label}: contract`).toContain(c);
  const told = readNotes(d.storage.getItem('deadhand.notes')).filter((n) => n.id.startsWith('undo:')).map((n) => n.text).join(' ');
  for (const [perk, level] of ledger.perks) {
    if (reset.includes(perk) || (meta.perks[perk] ?? 0) >= level) continue;
    expect(told, `${label}: ${perk} gone without a word`).toContain(PERKS.find((p) => p.id === perk)!.name);
  }
  for (const room of ledger.rooms) if (!meta.rooms.includes(room)) expect(told, `${label}: ${room}`).toContain(ROOMS[room as RoomId].name);
  // No run that got past its first door just vanished.
  const now = d.run?.id;
  for (const id of ledger.begun) if (id !== now) expect(ledger.paid.has(id), `${label}: run ${id} lost`).toBe(true);
}

// ---------- Cut off at every change to storage ----------

/** A device and its cloud at one moment, to be had again for each place to cut. */
export interface Frozen { time: number; storage: Record<string, string>; doc: string | null; before: string | null; account: Device['store']['account']; steps: readonly UpgradeStep[] }
export const freeze = (w: World, d: Device): Frozen => ({
  time: w.time, storage: d.storage.all(), doc: d.store.cloud.doc, before: d.store.cloud.before, account: d.store.account, steps: d.steps,
});
export function thaw(f: Frozen): Device {
  const w = new World();
  w.time = f.time;
  const cloud = new Cloud();
  cloud.put(f.doc);
  cloud.before = f.before;
  w.clouds.set(f.account.id, cloud);
  const d = new Device(w, 'x', 0, memory(f.storage));
  d.store.account = f.account;
  d.steps = f.steps;
  d.reload();
  return d;
}

const DEVICE_ONLY = ['deadhand.settings', 'deadhand.controls', 'deadhand.access', 'deadhand.hints'];
const keyIn = (bundle: Record<string, string>): string => {
  const b = { ...bundle };
  for (const k of DEVICE_ONLY) delete b[k];
  return keyOf(sideOf(b, 0));
};
/** The progress here, and the copy that Undo would put back. */
export const held = (d: Device): string => {
  const before = d.storage.getItem(BEFORE);
  return `${keyIn(gather(d.storage))}\n${before === null ? '' : keyIn(JSON.parse(before) as Record<string, string>)}`;
};
const uploaded = async (raw: string | null): Promise<string> => {
  const got = await decodeDoc(raw, 99);
  return got.state === 'ok' ? keyIn(got.doc.bundle) : got.state;
};

export type Act = (d: Device) => Promise<unknown>;
/** `closed`: the page is gone from that change on. `full`: that one write fails. `stuck`: that one and all after. */
export type How = 'closed' | 'full' | 'stuck';

export function cut(d: { storage: ReturnType<typeof memory> }, at: number, how: How): () => number {
  let n = 0;
  d.storage.trip = (op) => {
    const i = n++;
    if (how === 'closed' ? i >= at : op === 'set' && (how === 'full' ? i === at : i >= at)) throw new Error('QuotaExceededError');
  };
  return () => n;
}

/** Runs `act` whole, then cut at each change it makes, in each way; and checks what the next start finds. */
export async function everywhere(start: Frozen, act: Act, o: { prepare?: Act; least?: number } = {}): Promise<void> {
  const fresh = async (): Promise<Device> => {
    const d = thaw(start);
    await o.prepare?.(d);
    return d;
  };
  const whole = await fresh();
  const old = held(whole);
  // With an update waiting, the next start applies it to the old save before anything else: that is still the old one.
  const booted = await fresh();
  upgradeStored(booted.storage, booted.steps);
  const olds = [old, held(booted)];
  const oldCloud = await uploaded(whole.store.cloud.doc);
  const count = cut(whole, Infinity, 'closed');
  await act(whole);
  whole.storage.trip = null;
  const changes = count();
  const made = held(whole);
  const newCloud = await uploaded(whole.store.cloud.doc);
  expect(made, 'the act changes nothing, so there is nothing to test').not.toBe(old);
  expect(changes).toBeGreaterThanOrEqual(o.least ?? 3);

  for (const how of ['closed', 'full', 'stuck'] as const) {
    for (let at = 0; at < changes; at++) {
      const d = await fresh();
      const label = `${how} at change ${at} of ${changes}`;
      cut(d, at, how);
      // A closed page runs nothing more; whatever this throws or says is not seen.
      await act(d).catch(() => {});
      d.storage.trip = null;
      // With the tab still there and room again for what takes room back, it is whole at once.
      if (how === 'full') expect([...olds, made], `${label}: at once`).toContain(held(d));
      // The next start: the first thing the game does with storage.
      upgradeStored(d.storage, d.steps);
      expect([...olds, made], `${label}: next start`).toContain(held(d));
      const untouched = olds.includes(held(d));
      d.reload();
      await d.go('launch');
      // Nothing is asked, unless what the player was answering was never acted on: then that, again.
      if (d.question) expect(untouched && !!o.prepare && d.question.kind, `${label}: asked ${d.question.kind}`).toBeTruthy();
      expect([...olds, made], `${label}: after a round`).toContain(held(d));
      // Every write since, not only the last.
      for (const raw of d.store.cloud.past.slice(2)) expect([oldCloud, newCloud], `${label}: what was uploaded`).toContain(await uploaded(raw));
    }
  }
}

export { shelf };
