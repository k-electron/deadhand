// One device's end of cloud saves: what it remembers, one round of syncing, and what it says while doing it.
// Play never waits for any of this. The device's save is the save; the cloud holds a copy. docs/CLOUD-SAVES.md.
import { signal, type Signal } from '@preact/signals';
import { ROOMS, type RoomId } from '../run/bar';
import { readBundle, type Bundle } from '../run/bundle';
import { PERKS } from '../run/perks';
import { baseOf as realStorage, BOTH, writeBoth } from '../run/profiles';
import { cloudOn, erasedKeys, hasReset, MARKS_KEPT, markFor, marksOf, newcomerHints, newest, RESET_JUMP, resetId, SHARED } from '../run/reset';
import { finishWrites, KEY, newerStored, RUN_VERSION, saveRun, versionIn, writeTogether, type Changes } from '../run/save';
import { STEPS, type UpgradeStep } from '../run/steps';
import { BEFORE, changesFor, gather, MOVED } from '../run/transfer';
import { upgrade, upgradeStored, type Note } from '../run/upgrade';
import { covers, decodeDoc, encodeDoc, FORMAT, hash, joinSeen, MAX_WRITE, type CloudDoc, type Decoded, type Ids, type Writes } from './doc';
import { common, join, merge, type Undone } from './merge';
import { bundleOf, keyOf, little, runKey, sideOf, summary, type Side, type Summary } from './side';
import { StoreError, type Account, type Store, type StoreErrorKind } from './store';

export const STATE_KEY = 'deadhand.sync';
export const LEASE_KEY = 'deadhand.sync.lease';
/** At most one automatic write in this long. */
export const SPACING = 120_000;
/** How long after a failure the next automatic try waits: the first, the second, and every one after. */
export const BACKOFF = [1, 5, 30].map((m) => m * 60_000);
/** How long a tab that stops answering keeps the others waiting. */
export const LEASE = 60_000;
/** A second "there is nothing there" this long after the first is believed. */
const SURE = 60_000;
const BASES_KEPT = 3;
/** How a device is set up. It stays with the device whatever is taken from the cloud. */
const DEVICE_KEYS = ['deadhand.settings', 'deadhand.controls', 'deadhand.access', 'deadhand.hints'];

/** `launch` is also the page coming back into view; `auto` is progress or the page being hidden. */
export type Why = 'launch' | 'auto' | 'button';

export type Waiting =
  | StoreErrorKind
  /** A run is being played: what came from the cloud is taken at the title. */
  | 'play'
  /** Written too recently to write again, or not yet tried. */
  | 'later'
  /** Another tab of the game is syncing. */
  | 'tab'
  /** The cloud says there is nothing, where there was: asking again before believing it. */
  | 'checking';
export type Stopped =
  /** The cloud, or this device, holds progress from a newer version: update the game. */
  | 'newer'
  | 'wrong-app'
  | 'damaged-here'
  | 'no-room'
  | 'too-big'
  | 'unknown';

export type Choice = 'here' | 'cloud' | 'both' | 'theirs' | 'bring' | 'replace' | 'upload' | 'stop';
/**
 * `first`: two careers, which stays, or with `both` each in a profile of its own. `runs`: two runs, which to finish. `account`: another account is signed in.
 * `moved`: a save was moved or swapped back here. `gone`: the cloud copy is not there any more. `damaged`: it cannot
 * be read.
 */
export type Kind = 'first' | 'runs' | 'account' | 'moved' | 'gone' | 'damaged';

export interface Question {
  kind: Kind;
  here: Summary;
  /** Null when the cloud holds nothing that can be read. */
  cloud: Summary | null;
  choices: Choice[];
  /** For `account`: the name synced with before, and the one signed in now. */
  was?: string;
  now?: string;
  /** Nothing changes until this is called. If either side has moved on since, the question is asked again. */
  answer(choice: Choice): Promise<void>;
}

export type Status =
  | { state: 'off' }
  | { state: 'working' }
  | { state: 'saved'; at: number }
  | { state: 'waiting'; reason: Waiting }
  | { state: 'ask'; question: Question }
  | { state: 'stopped'; reason: Stopped };

export interface Deps {
  /** The device's own storage, not the guarded one. */
  storage: Storage;
  store: Store;
  now(): number;
  /** A fresh id on each call. */
  random(): string;
  /** No fight is under way: the network may be used. */
  calm(): boolean;
  /** No run is being played in this tab: progress may be replaced. */
  idle(): boolean;
  /** Progress was replaced: read it again. */
  applied(): void;
  /** Another tab is playing the stored run: it is not to be replaced. */
  elsewhere?(): Promise<boolean>;
  /** For Profile 2's engine: the real storage, whose `deadhand.sync` says for both whether cloud save is on. */
  first?: Storage;
  /** For Profile 1's engine: where "Keep both" puts this device's save. */
  second?: Second;
  /** For tests. */
  steps?: readonly UpgradeStep[];
}

export interface Second {
  /** Profile 2's view of the storage. */
  storage: Storage;
  /** Profile 2's document in the account. */
  read(): Promise<string | null>;
  /** Another tab is playing Profile 2's run. */
  elsewhere?(): Promise<boolean>;
  /** Profile 2 has just been given a save. */
  filled?(): void;
}

/** A state this device and the cloud have both held. */
interface Base extends Writes { bundle: Bundle }
/** How many of its own writes a device remembers, to know them again. */
const MINE_KEPT = 32;

/** The shape of what is kept on the device. A higher one is from a newer build and is left alone. */
const STATE_VERSION = 1;

interface State {
  v: number;
  on: boolean;
  device: string;
  account: string;
  name: string;
  /** Empty until first linked. */
  career: string;
  epoch: number;
  /** The writes that what is here includes. */
  seen: Writes['seen'];
  ids: Ids;
  /** How often this device has written, and the ids of the last times. */
  n: number;
  mine: string[];
  bases: Base[];
  /** Uploaded, under this id, and not yet known to have arrived. */
  sent: (Base & { by: string; id: string; n: number }) | null;
  /** The mark of the copy kept from before the last move. When it changes, someone moved a save here. */
  moved: string;
  /** The mark of what was last synced, and of the last change seen and when. */
  synced: string;
  changed: { mark: string; at: number };
  /** Last success, last write, failures in a row and no automatic try before. */
  at: number;
  wrote: number;
  fails: number;
  retry: number;
  /** Something is left to do: see `tick`. */
  pending: '' | 'play' | 'do';
  /** No automatic rounds until the game is next opened or the player asks. */
  halt: '' | 'signed-out' | 'ask' | Stopped;
  /** When the cloud first said it held nothing, having held something. */
  empty: number;
  /** Progress here was wiped on purpose. */
  wiped: boolean;
  /** Resets this device has had, as their marks, and those an account's cloud copy has yet to get. */
  resets: string[];
  owed: Owed[];
  /** Counts the times syncing was told to leave off, so that a round under way, in any tab, does. */
  cut: number;
}

interface Owed { account: string; id: string }

interface Decision { kind: Kind; choice: Choice; shown: string }

/** What a round has in hand once both sides are read. */
interface Round {
  st: State;
  why: Why;
  who: Account;
  raw: string | null;
  doc: (CloudDoc & { side: Side }) | null;
  here: Side;
  decision: Decision | undefined;
  /** Another tab is playing the run stored here. */
  busy: boolean;
  /** Profile 2 in the account holds nothing a player would miss, so "Keep both" can be offered if it is so here too. */
  room: boolean;
  /** Another tab is playing Profile 2's run, which "Keep both" would replace. */
  taken: boolean;
}

const differs = (a: Side, b: Side): boolean => keyOf(a) !== keyOf(b) || runKey(a) !== runKey(b);

// ---------- The state, as read ----------

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown): string => (typeof v === 'string' ? v : '');
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const count = (v: unknown): number => (Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : 0);
const entries = <T>(v: unknown, ok: (x: unknown) => x is T): Record<string, T> =>
  Object.fromEntries(Object.entries(isObject(v) ? v : {}).filter((e): e is [string, T] => ok(e[1])));
const writes = (v: unknown): Writes => ({
  seen: entries(isObject(v) ? v.seen : null, (x): x is number => count(x) === x),
  ids: entries(isObject(v) ? v.ids : null, (x): x is string => typeof x === 'string'),
});
const baseOf = (v: unknown): Base | null =>
  (isObject(v) && isObject(v.bundle) && Object.values(v.bundle).every((x) => typeof x === 'string')
    ? { ...writes(v), bundle: v.bundle as Bundle } : null);
/** A base is only any use whole: one that cannot be read would count everything twice. */
const sound = (b: Base): boolean => readBundle(b.bundle).state === 'ok';
const HALTS: readonly State['halt'][] = ['', 'signed-out', 'ask', 'newer', 'wrong-app', 'damaged-here', 'no-room', 'too-big', 'unknown'];

const parse = (raw: string | null): unknown => {
  try {
    return JSON.parse(raw ?? 'null');
  } catch {
    return null;
  }
};
/** What is stored, with the spare copies that stand in for one that cannot be read. */
function everything(storage: Storage): Bundle {
  const bundle: Bundle = gather(storage);
  for (const k of [KEY.metaSpare, KEY.runSpare]) {
    const v = storage.getItem(k);
    if (v !== null) bundle[k] = v;
  }
  return bundle;
}

/** Anything at all may be under the key. Null when it is not a state of this shape; a bad field is left out. */
function stateOf(v: unknown): State | null {
  if (!isObject(v) || v.v !== STATE_VERSION || typeof v.device !== 'string' || !v.device) return null;
  const sent = isObject(v.sent) && typeof v.sent.id === 'string' && typeof v.sent.by === 'string' ? baseOf(v.sent) : null;
  const gave = v.sent as { id: string; by: string; n: unknown };
  const changed = isObject(v.changed) ? v.changed : {};
  return {
    v: STATE_VERSION, on: v.on === true, device: v.device, account: text(v.account), name: text(v.name), career: text(v.career),
    epoch: count(v.epoch), ...writes(v), n: count(v.n),
    mine: (Array.isArray(v.mine) ? v.mine : []).filter((x): x is string => typeof x === 'string').slice(-MINE_KEPT),
    bases: (Array.isArray(v.bases) ? v.bases : []).flatMap((b) => baseOf(b) ?? []).slice(-BASES_KEPT),
    sent: sent && { ...sent, by: gave.by, id: gave.id, n: count(gave.n) },
    moved: text(v.moved), synced: text(v.synced), changed: { mark: text(changed.mark), at: num(changed.at) },
    at: num(v.at), wrote: num(v.wrote), fails: count(v.fails), retry: num(v.retry),
    pending: v.pending === 'play' || v.pending === 'do' ? v.pending : '',
    halt: HALTS.includes(v.halt as State['halt']) ? (v.halt as State['halt']) : '',
    empty: num(v.empty), wiped: v.wiped === true, cut: count(v.cut),
    resets: (Array.isArray(v.resets) ? v.resets : []).filter((x): x is string => typeof x === 'string').slice(-MARKS_KEPT),
    owed: (Array.isArray(v.owed) ? v.owed : [])
      .flatMap((o) => (isObject(o) && typeof o.account === 'string' && typeof o.id === 'string' ? [{ account: o.account, id: o.id }] : [])).slice(-8),
  };
}

export class CloudSync {
  readonly status: Signal<Status>;
  /** Who the last round was signed in as. A guest's cloud copy goes when the session does: say so. */
  readonly account = signal<Account | null>(null);
  private readonly d: Deps;
  private readonly steps: readonly UpgradeStep[];
  private readonly version: number;
  /** This engine's name in the lease that lets one tab sync at a time. */
  readonly tab: string;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(deps: Deps) {
    this.d = deps;
    this.steps = deps.steps ?? STEPS;
    this.version = Math.max(3, ...this.steps.map((s) => s.to));
    this.tab = deps.random();
    const st = this.load();
    this.status = signal<Status>(!this.on ? { state: 'off' }
      : st?.halt && st.halt !== 'ask' && st.halt !== 'signed-out' ? { state: 'stopped', reason: st.halt }
        : st?.at ? { state: 'saved', at: st.at } : { state: 'waiting', reason: 'later' });
  }

  /** For Profile 2, as Profile 1's state says: it is one switch for both. */
  get on(): boolean {
    const { first } = this.d;
    if (!first) return !!this.load()?.on;
    try {
      return cloudOn(first);
    } catch {
      return false;
    }
  }

  // ---------- What the screens call ----------

  /** Turns cloud saves on, and syncs. */
  async start(): Promise<void> {
    if (this.ahead()) { this.status.value = { state: 'stopped', reason: 'newer' }; return; }
    const st = this.load() ?? this.fresh();
    st.on = true;
    st.halt = '';
    if (!this.save(st)) { this.status.value = { state: 'stopped', reason: 'no-room' }; return; }
    await this.sync('button');
  }

  /** One round. Never rejects: what went wrong is in `status`. */
  sync(why: Why): Promise<void> {
    return this.enqueue(() => this.round(why));
  }

  /** Call now and then: does whatever was put off, once it may. */
  async tick(): Promise<void> {
    // The tab in the way may have done all there was, and left nothing put off.
    if (this.load()?.pending || this.waitingForTab()) await this.sync('auto');
  }

  private waitingForTab(): boolean {
    const now = this.status.value;
    return now.state === 'waiting' && now.reason === 'tab';
  }

  /** The account's copies were deleted: what this profile remembers of `account`'s goes. */
  forget(account: string): void {
    const st = this.load();
    if (st && (st.account === account || !st.account)) {
      try { this.d.storage.removeItem(STATE_KEY); } catch { /* nothing to do */ }
    }
    this.status.value = { state: 'off' };
  }

  /** Runs `job` while no round of this engine is under way. False, with nothing run, if another tab has one. */
  alone(job: () => Promise<boolean>): Promise<boolean> {
    return this.enqueue(async () => {
      if (this.lease()) return false;
      try {
        return await job();
      } finally {
        this.release();
      }
    });
  }

  /** Gives up this tab's turn: the page is on its way out. */
  letGo(): void {
    this.release();
  }

  /** Stops syncing. Both copies stay, and turning it on again goes on from here. */
  stop(): void {
    const st = this.load();
    if (st) this.save({ ...st, on: false, pending: '', cut: st.cut + 1 });
    this.status.value = { state: 'off' };
  }

  /**
   * Removes the cloud copy and forgets this device's link to it. False if it could not; then nothing has changed.
   * The copy removed is the linked one: signed in as someone else, that is asked about instead.
   */
  remove(): Promise<boolean> {
    return this.enqueue(async () => {
      // Not while another tab is in the middle of a round: it would write the copy back.
      if (this.lease()) return false;
      let other = false;
      try {
        const st = this.load();
        if (st?.account && (await this.d.store.who()).id !== st.account) other = true;
        else await this.d.store.remove();
      } catch (err) {
        this.fail(err);
        return false;
      } finally {
        this.release();
      }
      if (other) {
        await this.round('button');
        return false;
      }
      try { this.d.storage.removeItem(STATE_KEY); } catch { /* nothing to do */ }
      this.status.value = { state: 'off' };
      return true;
    });
  }

  /** The player signed out. What is here stays, and the same account later goes on from where it was. */
  signedOut(): void {
    const st = this.load();
    if (!st?.on) return;
    this.save({ ...st, halt: 'signed-out', pending: '', cut: st.cut + 1 });
    this.account.value = null;
    this.status.value = { state: 'waiting', reason: 'signed-out' };
  }

  // ---------- The state on the device ----------

  private fresh(): State {
    return {
      // Profile 2 counts as linked where Profile 1 is, so that it is not sent to another account without being asked about.
      v: STATE_VERSION, on: false, device: this.d.random(), ...this.linkedFirst(), career: '', epoch: 0, seen: {}, ids: {},
      n: 0, mine: [], bases: [], sent: null, moved: this.kept(), synced: '', changed: { mark: '', at: 0 }, at: 0, wrote: 0, fails: 0, retry: 0,
      pending: '', halt: '', empty: 0, wiped: false, cut: 0, resets: [], owed: [],
    };
  }

  private stored(): unknown {
    try {
      return JSON.parse(this.d.storage.getItem(STATE_KEY) ?? 'null');
    } catch {
      return null;
    }
  }

  private load(): State | null {
    const st = stateOf(this.stored());
    if (!st || !this.d.first) return st;
    // What Profile 2's own state says of on and off is of no account. One that has met no account yet is Profile 1's.
    return { ...st, on: this.on, ...(st.account ? {} : this.linkedFirst()) };
  }

  /** The account Profile 1 is linked to. */
  private linkedFirst(): { account: string; name: string } {
    const one = this.d.first ? stateOf(parse(this.d.first.getItem(STATE_KEY))) : null;
    return { account: one?.account ?? '', name: one?.name ?? '' };
  }

  /** Finishes a change that was cut off, one across both profiles included. False when that cannot be done yet. */
  private finish(): boolean {
    const { storage, first, second } = this.d;
    return finishWrites(storage) && (!(first || second) || finishWrites(realStorage(storage), BOTH));
  }

  /** A newer build keeps something here that this one does not know. */
  private ahead(): boolean {
    const v = this.stored();
    return isObject(v) && num(v.v) > STATE_VERSION;
  }

  /** One write, read back: a state half saved would count a change twice. */
  private save(st: State): boolean {
    try {
      // A change cut off earlier holds a state too: finished first, or this write would make it look overtaken.
      if (!this.finish()) return false;
      const text = JSON.stringify(st);
      this.d.storage.setItem(STATE_KEY, text);
      return this.d.storage.getItem(STATE_KEY) === text;
    } catch {
      return false;
    }
  }

  private kept(before?: string | null): string {
    try {
      return hash((before ?? this.d.storage.getItem(BEFORE) ?? '') + (this.d.storage.getItem(MOVED) ?? ''));
    } catch {
      return '';
    }
  }

  // ---------- One tab at a time ----------

  /** Takes or renews the lease. Otherwise why not: another tab has it, or nothing can be written here at all. */
  private lease(): 'tab' | 'no-room' | null {
    try {
      const now = this.d.now();
      let held = null as { tab?: string; until?: number } | null;
      // One that cannot be read is nobody's.
      try { held = JSON.parse(this.d.storage.getItem(LEASE_KEY) ?? 'null') as typeof held; } catch { /* taken over */ }
      // One dated further ahead than any lease lasts comes from a clock since put back.
      if (held && held.tab !== this.tab && Number(held.until) > now && Number(held.until) <= now + LEASE) return 'tab';
      const mine = JSON.stringify({ tab: this.tab, until: now + LEASE });
      this.d.storage.setItem(LEASE_KEY, mine);
      return this.d.storage.getItem(LEASE_KEY) === mine ? null : 'tab';
    } catch {
      return 'no-room';
    }
  }

  private blocked(st: State, why: 'tab' | 'no-room'): void {
    if (why === 'tab') this.wait(st, why);
    else this.halt(st, why);
  }

  private release(): void {
    try {
      const held = JSON.parse(this.d.storage.getItem(LEASE_KEY) ?? 'null') as { tab?: string } | null;
      if (held?.tab === this.tab) this.d.storage.removeItem(LEASE_KEY);
    } catch { /* it runs out by itself */ }
  }

  // ---------- A round ----------

  private enqueue<T>(job: () => Promise<T>): Promise<T> {
    const next = this.queue.then(job);
    this.queue = next.catch(() => {});
    return next;
  }

  /** This device's progress, or null if it cannot be read. */
  private local(st: State): Side | null {
    const { storage } = this.d;
    const bundle = everything(storage);
    const reading = readBundle(bundle);
    if (reading.state === 'damaged' || reading.state === 'newer') return null;
    const side = sideOf(bundle, st.changed.at);
    // A code from before a reset, loaded since, does not undo the reset.
    this.mark(side, marksOf(st.resets, st.career));
    this.forgetCopy(st, side);
    // A run saved without an id is given one here, so that it is the same run from now on.
    if (reading.state === 'ok' && reading.run && !reading.run.id) saveRun(storage, side.run!);
    const mark = hash(keyOf(side));
    if (mark !== st.synced && mark !== st.changed.mark) st.changed = { mark, at: this.d.now() };
    side.at = st.changed.at;
    return side;
  }

  private newerHere(): boolean {
    const { storage } = this.d;
    return newerStored(storage) && (versionIn(storage.getItem(KEY.meta)) > this.version || versionIn(storage.getItem(KEY.run)) > RUN_VERSION);
  }

  private async round(why: Why, decision?: Decision): Promise<void> {
    try {
      await this.attempt(why, decision);
    } catch {
      // Storage that will not be read. Nothing is remembered about it: the next round may find it well.
      this.status.value = { state: 'stopped', reason: 'unknown' };
    }
  }

  private async attempt(why: Why, decision?: Decision): Promise<void> {
    // Profile 2 has nothing remembered until its first round.
    if (this.d.first && this.on && !this.load() && !this.ahead() && !this.save(this.fresh())) {
      this.status.value = { state: 'stopped', reason: 'no-room' };
      return;
    }
    let st = this.load();
    if (!st?.on) { this.status.value = this.ahead() ? { state: 'stopped', reason: 'newer' } : { state: 'off' }; return; }
    // Something cut off while being written is finished before anything is read.
    if (!this.finish()) { this.status.value = { state: 'stopped', reason: 'no-room' }; return; }
    // Asked before the state is read, so that nothing waits between reading it and writing it.
    const busy = why === 'auto' && await this.busy();
    st = this.load();
    if (!st?.on) return;
    const now = this.d.now();
    if (why === 'auto') {
      if (st.halt) return;
      if (now < st.retry && st.retry - now <= BACKOFF.at(-1)!) return;
      if (st.pending === 'play' && (!this.d.idle() || busy)) return;
      if (!st.pending) {
        const here = this.local(st);
        if (here && hash(keyOf(here)) === st.synced) {
          if (this.waitingForTab()) this.status.value = { state: 'saved', at: st.at };
          return;
        }
        if (now >= st.wrote && now - st.wrote < SPACING) { this.wait(st, 'later'); return; }
      } else if (st.pending === 'do' && now >= st.wrote && now - st.wrote < SPACING && st.career && !st.empty && !st.wiped) return;
    }
    if (!this.d.calm()) { this.save({ ...st, pending: st.pending || 'do' }); return; }
    if (this.newerHere()) { this.halt(st, 'newer'); return; }
    const blocked = this.lease();
    if (blocked) { this.blocked(st, blocked); return; }
    try {
      await this.exchange(why, st.cut, decision);
    } catch (err) {
      this.fail(err, st.cut);
    } finally {
      this.release();
    }
  }

  private async busy(): Promise<boolean> {
    try {
      return !!await this.d.elsewhere?.();
    } catch {
      return false;
    }
  }

  /** The state as it is now, or null if the round that began at `cut` is to leave off. */
  private live(cut: number): State | null {
    const st = this.load();
    if (!st?.on) { this.status.value = { state: 'off' }; return null; }
    if (st.cut === cut) return st;
    this.status.value = { state: 'waiting', reason: st.halt === 'signed-out' ? 'signed-out' : 'later' };
    return null;
  }

  private async exchange(why: Why, cut: number, decision?: Decision): Promise<void> {
    const { d } = this;
    this.status.value = { state: 'working' };
    const who = await d.store.who();
    if (!this.live(cut)) return;
    this.account.value = who;
    const raw = await d.store.read();
    const dec: Decoded = await decodeDoc(raw, this.version);
    const room = await this.room(dec, who);
    const taken = room && !!await this.d.second!.elsewhere?.().catch(() => false);
    const busy = await this.busy();
    // Read again: turning sync off while the reply was on its way counts. From here to the upload nothing waits.
    const st = this.live(cut);
    if (!st) return;
    const blocked = this.lease();
    if (blocked) { this.blocked(st, blocked); return; }
    st.halt = '';
    if (dec.state === 'newer') { this.halt(st, 'newer'); return; }
    if (!upgradeStored(d.storage, this.steps)) { this.halt(st, 'no-room'); return; }
    const here = this.local(st);
    if (!here) { this.halt(st, this.newerHere() ? 'newer' : 'damaged-here'); return; }
    let doc: Round['doc'] = null;
    if (dec.state === 'ok') {
      const bundle = upgrade(dec.doc.bundle, this.steps);
      doc = { ...dec.doc, bundle, side: sideOf(bundle, dec.doc.at) };
    }
    const round: Round = { st, why, who, raw, doc, here, decision, busy, room, taken };
    await this.decide(round, dec.state === 'damaged');
  }

  private async decide(r: Round, damaged: boolean): Promise<void> {
    const { st, here, who } = r;
    let owed = this.owedTo(st, who.id, here);
    // It has arrived, by this device or by another's hand.
    if (owed && r.doc && hasReset(r.doc.side.learned, owed.id)) {
      this.settle(st, who.id);
      owed = undefined;
    }
    // A Profile 2 with nothing in it follows to another account without a question. What the other one is owed stays.
    if (this.d.first && st.account && st.account !== who.id && little(here)) {
      Object.assign(st, { account: who.id, name: who.name, career: '', epoch: 0, seen: {}, ids: {}, bases: [], sent: null, empty: 0, wiped: false });
    }
    if (st.account && st.account !== who.id) {
      // Due from before this device went over to another account: that cloud is erased, then asked about as ever.
      // Not if it has been reset again since.
      if (owed && !(await this.erase(r, owed))) return;
      const { doc } = r;
      const choice = this.ask(r, 'account', doc ? ['theirs', 'bring', 'stop'] : ['bring', 'stop'], { was: st.name, now: who.name });
      if (!choice) return;
      // Nothing remembered about the other account's cloud applies to this one.
      Object.assign(st, { account: who.id, name: who.name, career: '', epoch: 0, seen: {}, ids: {}, bases: [], sent: null, empty: 0, wiped: false });
      if (choice === 'theirs') return this.take(r, doc!.side, { keep: here });
      return this.upload(r, here, { career: this.d.random(), epoch: (doc?.epoch ?? 0) + 1, replaces: true });
    }
    st.account = who.id;
    st.name = who.name;
    const { doc } = r;

    // Settled before anything can be merged: whose reset the other side has not had.
    const career = doc?.career ?? (st.career || this.d.random());
    if (owed || (doc && st.career === doc.career)) {
      const theirs = marksOf(doc?.side.learned ?? [], career);
      const mine = [...marksOf(st.resets, career), ...marksOf(here.learned, career), ...(owed ? [markFor(career, owed.id)] : [])];
      const [behind, ahead] = [newest(theirs.filter((m) => !mine.includes(m))), newest(mine.filter((m) => !theirs.includes(m)))];
      // Reset since this device last looked: nothing here from before it counts, a reset of its own included.
      if (behind >= 0 && behind >= ahead) {
        this.settle(st, who.id);
        return this.take(r, doc!.side, { reset: true });
      }
      // The cloud's copy is from before a reset made here, or written since by one that had not heard: not merged.
      if (owed || ahead >= 0) {
        // One empty answer is not believed, as ever: there may be a reset save there already, with play on it.
        if (!doc && st.wrote && this.unsure(r)) return;
        this.recognise(st, doc);
        return this.upload(r, this.marked(r, career, owed?.id), { career, epoch: this.above(st, doc), reset: true });
      }
    }

    if (damaged) {
      if (!this.ask(r, 'damaged', ['replace', 'stop'])) return;
      return this.upload(r, here, { career: st.career || this.d.random(), epoch: st.epoch || 1, replaces: true });
    }

    // Nothing in Profile 2 here and nothing in the account: nothing is sent, made or asked, whatever was there once.
    if (this.d.first && !doc && little(here)) return this.done(st, keyOf(here));

    this.recognise(st, doc);

    if (st.career) {
      const over = { career: st.career, epoch: Math.max(st.epoch, doc?.epoch ?? 0) + 1, replaces: true };
      if (st.moved !== this.kept()) {
        const choice = this.ask(r, 'moved', doc ? ['replace', 'cloud', 'stop'] : ['replace', 'stop']);
        if (!choice) return;
        return choice === 'cloud' ? this.take(r, doc!.side, { keep: here }) : this.upload(r, here, over);
      }
    }

    if (!doc) {
      // Never said to have arrived, and never read back: writing it again cannot undo anyone's deletion.
      if (!st.career || (!st.bases.length && !st.wrote)) return this.upload(r, here, { career: st.career || this.d.random(), epoch: st.epoch || 1 });
      if (this.unsure(r)) return;
      if (!this.ask(r, 'gone', ['upload', 'stop'])) return;
      return this.upload(r, here, { career: st.career, epoch: st.epoch });
    }
    st.empty = 0;

    // Nothing at all here, though there was: take the cloud's rather than upload the hole.
    if (st.career && readBundle(gather(this.d.storage)).state === 'empty') return this.take(r, doc.side);
    if (!st.career || doc.career !== st.career) return this.link(r);
    if (doc.epoch > st.epoch) return this.take(r, doc.side, { replaced: true, keep: here });
    // Our replacement never arrived, or an old copy was read.
    if (doc.epoch < st.epoch) return this.upload(r, here, { career: st.career, epoch: st.epoch, replaces: true });
    return this.reconcile(r);
  }

  /**
   * Looks for this device in what the cloud holds: whether its last upload arrived, or something built on it did, and
   * whether another is writing under its name, as a copy of this browser would. Then it takes a new name.
   */
  private recognise(st: State, doc: Round['doc']): void {
    if (!doc) return;
    const by = (d: string): string | undefined => (Object.hasOwn(doc.ids, d) ? doc.ids[d] : undefined);
    const last = (d: string): number => (Object.hasOwn(doc.seen, d) ? doc.seen[d]! : 0);
    const own = (id: string | undefined): boolean => id !== undefined && st.mine.includes(id);
    const { sent } = st;
    if (sent && doc.career === st.career && doc.epoch === st.epoch
      && (by(sent.by) === sent.id || (last(sent.by) > sent.n && own(by(sent.by))))) {
      this.held(st, sent, sent.bundle);
      st.sent = null;
    }
    const me = st.device;
    if (!last(me) || own(by(me))) return;
    // Only a shared state that the other has not written past under this name is still sure to be shared.
    st.bases = st.bases.filter((b) => !b.seen[me] || (b.seen[me] === last(me) && b.ids[me] === by(me)));
    st.sent = null;
    delete st.seen[me];
    delete st.ids[me];
    Object.assign(st, { device: this.d.random(), n: 0, mine: [] });
  }

  /** A first "there is nothing there": the round leaves off, to ask again later. */
  private unsure({ st, why }: Round): boolean {
    const now = this.d.now();
    // Dated ahead of now: the clock has been put back since.
    if (st.empty > now) st.empty = now;
    if (why === 'button' || (st.empty && now - st.empty >= SURE)) return false;
    st.empty ||= now;
    st.pending = 'do';
    this.wait(st, 'checking');
    return true;
  }

  // ---------- Reset progress ----------

  /** The reset that this account's cloud copy has yet to get. `wiped` is all that an older build leaves of the note. */
  private owedTo(st: State, account: string, here: Side): Owed | undefined {
    const noted = st.owed.find((o) => o.account === account);
    if (noted || !st.wiped || st.account !== account) return noted;
    const last = [...marksOf(here.learned, st.career), ...marksOf(st.resets, st.career)].at(-1);
    return { account, id: last?.split(':').at(-1) ?? resetId(this.d.now(), this.d.random()) };
  }

  private settle(st: State, account: string): void {
    st.owed = st.owed.filter((o) => o.account !== account);
    if (st.account === account) st.wiped = false;
  }

  /** Above the cloud's, and the same again on a second try, so that a device that already has the reset merges it. */
  private above(st: State, doc: Round['doc']): number {
    if (!doc) return st.epoch || RESET_JUMP;
    return st.epoch > doc.epoch ? st.epoch : doc.epoch + RESET_JUMP;
  }

  /** Adds marks to a side and to what is stored here. */
  private mark(side: Side, marks: readonly string[]): void {
    const missing = marks.filter((m) => !side.learned.includes(m));
    if (!missing.length) return;
    side.learned = [...side.learned, ...missing];
    try { this.d.storage.setItem(KEY.learned, JSON.stringify(side.learned)); } catch { /* added again next round */ }
  }

  /** Profile 2's engine names it: "your progress" there would sound like all of it. */
  private wasReset(): string {
    return `${this.d.first ? 'Profile 2' : 'Your progress'} was reset on another device.`;
  }

  /**
   * A build from before the reset takes the clean save as any replacement, and keeps the old one for Undo. That goes,
   * once this build sees it. Such a build notes the epoch, which only a reset raises this far.
   */
  private forgetCopy(st: State, side: Side): void {
    const far = (id: string): boolean => Number(/^(?:note:)?epoch:(\d+)$/.exec(id)?.[1]) >= RESET_JUMP;
    const marks = marksOf(side.learned, st.career);
    if (!marks.length || ![...side.learned, ...side.notes.map((n) => n.id)].some(far)) return;
    const { storage } = this.d;
    const before = storage.getItem(BEFORE);
    // A copy that holds the mark is from since the reset. With a move not yet asked about, it is not the old one.
    if (before === null || marks.some((m) => before.includes(m)) || st.moved !== this.kept()) return;
    side.notes = side.notes.map((n) => (far(n.id) ? { ...n, text: this.wasReset() } : n));
    try {
      storage.removeItem(BEFORE);
      if (side.notes.length) storage.setItem(KEY.notes, JSON.stringify(side.notes));
    } catch { return; }
    st.moved = this.kept('');
    this.save(st);
  }

  /** What is here with every mark of a reset on this career, which is what goes up after one. */
  private marked(r: Round, career: string, id?: string): Side {
    const marks = [...new Set([
      ...marksOf(r.doc?.side.learned ?? [], career), ...marksOf(r.st.resets, career), ...(id ? [markFor(career, id)] : []),
    ])];
    r.st.resets = [...new Set([...r.st.resets, ...marks])].slice(-MARKS_KEPT);
    this.mark(r.here, marks);
    return r.here;
  }

  /** Writes a clean save over the cloud of an account that was reset from here. False when the round is to leave off. */
  private async erase(r: Round, owed: Owed): Promise<boolean> {
    const { st, doc, raw, who } = r;
    const { store } = this.d;
    const later = newest(marksOf(doc?.side.learned ?? [], doc?.career ?? '')) > newest([markFor('', owed.id)]);
    if (raw !== null && !later) {
      const now = this.d.now();
      const career = doc?.career ?? this.d.random();
      const learned = [...marksOf(doc?.side.learned ?? [], career), markFor(career, owed.id)];
      const bundle = bundleOf(sideOf({ [KEY.learned]: JSON.stringify(learned) }, now), this.version, true);
      const next: CloudDoc = {
        format: FORMAT, schema: this.version, career, epoch: (doc?.epoch ?? 0) + RESET_JUMP,
        ...joinSeen(doc ?? undefined), by: st.device, at: now, bundle,
      };
      const out = await encodeDoc(next);
      if (!this.live(st.cut)) return false;
      await store.writeBefore(out);
      if (!this.live(st.cut)) return false;
      const blocked = this.lease();
      if (blocked) { this.blocked(this.load() ?? st, blocked); return false; }
      await store.write(out);
      if (!this.live(st.cut)) return false;
      r.raw = out;
      r.doc = { ...next, side: sideOf(bundle, now) };
    }
    const after = this.live(st.cut);
    if (!after) return false;
    this.settle(after, who.id);
    this.settle(st, who.id);
    return this.save(after);
  }

  /** No shared past: the first round, or the cloud holds another career. */
  private async link(r: Round): Promise<void> {
    const { here, st } = r;
    const doc = r.doc!;
    const same = { career: doc.career, epoch: doc.epoch };
    const over = { career: doc.career, epoch: doc.epoch + 1, replaces: true };
    // What is here is to replace the cloud's. Noted with the change itself, so that a page closed before the upload
    // sends it at the next start and asks nothing again.
    const replacing = (side: Side, keep?: Side): boolean => {
      Object.assign(st, { career: over.career, epoch: over.epoch, seen: {}, ids: {}, bases: [], sent: null });
      return this.apply(r, side, keep);
    };
    if (keyOf(here) === keyOf(doc.side)) return this.take(r, doc.side);
    // Little here: the cloud's, with what was explained and met here.
    if (little(here)) return this.take(r, join(doc.side, here), same);
    if (little(doc.side)) {
      const both = join(here, doc.side);
      if (keyOf(both) !== keyOf(here) && !replacing(both)) return;
      return this.upload(r, both, over);
    }
    const choice = this.ask(r, 'first', r.room && this.spare() ? ['both', 'here', 'cloud', 'stop'] : ['here', 'cloud', 'stop']);
    if (!choice) return;
    if (choice === 'both') return this.take(r, doc.side, { ...same, second: this.handed(r) });
    if (choice === 'cloud') return this.take(r, join(doc.side, here), { ...same, keep: here });
    const both = join(here, doc.side);
    // The cloud's is the one kept to be put back.
    if (!replacing(both, doc.side)) return;
    return this.upload(r, both, over);
  }

  // ---------- Keep both ----------

  /** Whether Profile 2 is free here and in the account. Read only where two saves could meet; a failed read throws. */
  private async room(dec: Decoded, who: Account): Promise<boolean> {
    const { second } = this.d;
    if (!second || dec.state !== 'ok') return false;
    const st = this.load();
    if (st?.career === dec.doc.career || (st?.account && st.account !== who.id) || !this.spare()) return false;
    const got = await decodeDoc(await second.read(), this.version);
    if (got.state === 'empty') return true;
    return got.state === 'ok' && little(sideOf(upgrade(got.doc.bundle, this.steps), 0));
  }

  /** Nothing in Profile 2 on this device that a player would miss, and nothing that cannot be told. */
  private spare(): boolean {
    const { storage } = this.d.second!;
    if (!finishWrites(storage) || num((parse(storage.getItem(STATE_KEY)) as State | null)?.v) > STATE_VERSION) return false;
    const bundle = everything(storage);
    const reading = readBundle(bundle);
    return reading.state === 'empty' || (reading.state === 'ok' && little(sideOf(upgrade(bundle, this.steps), 0)));
  }

  /** What Profile 2 is to hold once both are kept: this device's save, in its own names. */
  private handed(r: Round): Changes {
    const { storage, second } = this.d;
    const changes: Changes = changesFor(gather(storage));
    // A save that only its spare copy can still read goes with it.
    for (const k of [KEY.metaSpare, KEY.runSpare]) changes[k] = storage.getItem(k);
    for (const k of Object.keys(changes)) if (k in SHARED) delete changes[k];
    changes[KEY.owner] = '"moved"';
    changes[KEY.played] = storage.getItem(KEY.played);
    changes[STATE_KEY] = this.unlinked(r.who, second!.storage.getItem(STATE_KEY));
    return changes;
  }

  /** A sync state that has yet to meet anything in the account, so that what it is given simply goes up. */
  private unlinked(who: Account, raw: string | null): string | null {
    const st = stateOf(parse(raw));
    if (!st) return null;
    return JSON.stringify({
      ...st, account: who.id, name: who.name, career: '', epoch: 0, seen: {}, ids: {}, bases: [], sent: null, synced: '',
      changed: { mark: '', at: 0 }, at: 0, wrote: 0, empty: 0, wiped: false, halt: '', fails: 0, retry: 0, pending: 'do',
      cut: st.cut + 1, owed: st.owed.filter((o) => o.account !== who.id),
    } satisfies State);
  }

  /** The same career and epoch on both sides. */
  private async reconcile(r: Round): Promise<void> {
    const { st, here } = r;
    const doc = r.doc!;
    const stale = doc.schema < this.version;
    const [mine, theirs] = [keyOf(here), keyOf(doc.side)];
    const about = { career: doc.career, epoch: doc.epoch, replaces: stale };
    if (mine === theirs) {
      this.read(st, doc);
      return stale ? this.upload(r, here, about) : this.done(st, mine);
    }
    const found = this.baseFor(st, doc);
    const base = found ? sideOf(this.lift(found.bundle), 0) : common(here, doc.side);
    const was = keyOf(base);
    if (theirs === was) return this.upload(r, here, about);
    if (mine === was) return this.take(r, doc.side);

    let merged = merge(base, here, doc.side);
    /** Once the player has chosen between two runs: the side not chosen, to be put back. */
    let keep: Side | undefined;
    if ('ask' in merged) {
      const choice = this.ask(r, 'runs', ['here', 'cloud', 'stop']);
      if (!choice) return;
      merged = merge(base, here, doc.side, choice === 'here' ? 'a' : 'b');
      keep = choice === 'here' ? doc.side : here;
    }
    if ('ask' in merged) return;
    const side = merged.side;
    if (merged.undone.length) side.notes = [...side.notes, this.undoneNote(merged.undone)];
    this.read(st, doc);
    // Nothing new for this device: it may be uploaded from the middle of a run.
    if (differs(side, here) || keep) {
      if (!this.apply(r, side, keep)) return;
    } else {
      // Saved before the upload, which may be put off or fail: this device now holds what the cloud held.
      this.save(st);
    }
    return this.upload(r, side, about);
  }

  /**
   * A shared copy brought up to date. A run the update would close is left out first: what closing it pays was never
   * shared, since each side closed it from wherever it had got to, and its receipts say which paid more.
   */
  private lift(bundle: Bundle): Bundle {
    const up = upgrade(bundle, this.steps);
    if (bundle[KEY.run] === undefined || up[KEY.run] !== undefined) return up;
    const rest = { ...bundle };
    delete rest[KEY.run];
    delete rest[KEY.screen];
    return upgrade(rest, this.steps);
  }

  /** Makes the cloud's side this device's. `keep`: what is here is being replaced for good, and can be put back. */
  private async take(
    r: Round, side: Side,
    o: { replaced?: boolean; reset?: boolean; career?: string; epoch?: number; keep?: Side; second?: Changes } = {},
  ): Promise<void> {
    const { st, here } = r;
    const doc = r.doc!;
    if (o.reset || o.replaced || doc.career !== st.career || doc.epoch !== st.epoch) Object.assign(st, { bases: [], sent: null, seen: {}, ids: {} });
    st.career = doc.career;
    st.epoch = doc.epoch;
    this.read(st, doc);
    // After a reset nothing of what was here goes along, its notes included.
    const result: Side = o.reset
      ? {
        ...side,
        learned: [...new Set([...side.learned, ...marksOf(st.resets, doc.career)])],
        notes: [...side.notes, { id: `wiped:${this.d.random()}`, local: true, text: this.wasReset() }],
      }
      // Keeping both, what this device had to say goes with its save.
      : o.second ? {
        ...side,
        notes: [...side.notes, {
          id: `both:${this.d.random()}`, local: true,
          text: 'Both saves are kept. Profile 1 is the one from the cloud. Profile 2 is the one that was on this device. Switch between them in Settings.',
        }],
      }
        : { ...side, notes: [...side.notes, ...here.notes.filter((n) => n.local && !side.notes.some((m) => m.id === n.id))] };
    if (o.reset) {
      if (!this.apply(r, result, undefined, true)) return;
    } else if (o.second) {
      if (!this.apply(r, result, undefined, false, o.second)) return;
    } else if (differs(result, here)) {
      const run = here.run;
      if (run && result.run?.id !== run.id && (result.meta.ended ?? []).some((e) => e.id === (run.beyond ? `${run.id}+` : run.id))) {
        result.notes = [...result.notes, { id: `over:${run.id}`, local: true, text: 'Your run was finished on another device, so it is not waiting here any more.' }];
      }
      if (o.replaced) {
        result.notes = [...result.notes, {
          id: `epoch:${doc.epoch}`, local: true,
          text: 'Progress here was replaced by a save chosen on another device. Move progress can put the old one back.',
        }];
      }
      if (!this.apply(r, result, o.keep)) return;
    } else {
      st.moved = this.kept();
    }
    const mark = keyOf(result);
    if (mark !== keyOf(doc.side) || doc.schema < this.version) {
      this.save(st);
      return this.upload(r, result, { career: st.career, epoch: st.epoch, replaces: doc.schema < this.version });
    }
    this.done(st, mark);
  }

  /**
   * Replaces what is stored here and, with it, what is remembered about the sync: all of it or none. `keep` is what
   * Undo is to put back; without it that copy is left as it was, so that it goes back to before the player last chose.
   * False when it has to wait, or could not be done. `wipe`: after a reset, no copy of what was here is left at all.
   * `second`: what Profile 2 is given in the same change, so that nothing goes there until this can be replaced too.
   */
  private apply(r: Round, side: Side, keep?: Side, wipe = false, second?: Changes): boolean {
    const { st } = r;
    const { storage } = this.d;
    // Keeping both, the run here goes to Profile 2 even if the cloud has the very same one.
    const moves = !!second || runKey(r.here) !== runKey(side);
    // Only at the title, and never the run another tab is playing.
    if (!this.d.idle() || (moves && r.busy) || (second && r.taken)) {
      // Nothing this round had decided is remembered: it is all decided again later.
      this.wait({ ...(this.load() ?? st), pending: 'play', halt: '' }, 'play');
      return false;
    }
    if (this.newerHere()) { this.halt(this.load() ?? st, 'newer'); return false; }
    const now = gather(storage);
    const device: Bundle = {};
    for (const k of DEVICE_KEYS) if (now[k] !== undefined) device[k] = now[k]!;
    const changes = changesFor({ ...device, ...bundleOf(side, this.version) });
    // Another tab that has the old run stops writing it. A run that stays as it is stays as stored, and goes on.
    if (moves) changes[KEY.owner] = '"moved"';
    else for (const k of [KEY.run, KEY.runSpare, KEY.screen]) delete changes[k];
    // Nothing worth having is not to take the place of an earlier copy.
    if (keep && (!little(keep) || storage.getItem(BEFORE) === null)) {
      changes[BEFORE] = JSON.stringify({ ...device, ...bundleOf(keep, this.version) });
    }
    if (wipe) {
      for (const k of erasedKeys(storage)) if (changes[k] === undefined) changes[k] = null;
      const hints = newcomerHints(now['deadhand.hints'] ?? null);
      if (hints !== null) changes['deadhand.hints'] = hints;
    }
    if (second) changes[KEY.played] = null;
    st.moved = this.kept(wipe ? '' : changes[BEFORE]);
    changes[STATE_KEY] = JSON.stringify(st);
    try {
      if (second) writeBoth(realStorage(storage), changes, second);
      else writeTogether(storage, changes);
    } catch {
      this.halt(this.load() ?? st, 'no-room');
      return false;
    }
    this.d.applied();
    if (second) this.d.second!.filled?.();
    return true;
  }

  private async upload(r: Round, side: Side, o: { career: string; epoch: number; replaces?: boolean; reset?: boolean }): Promise<void> {
    const { st, doc, why, raw, decision } = r;
    const { store } = this.d;
    const now = this.d.now();
    if (st.career !== o.career || st.epoch !== o.epoch) Object.assign(st, { bases: [], sent: null });
    st.career = o.career;
    st.epoch = o.epoch;
    st.moved = this.kept();
    if (why !== 'button' && !decision && !o.reset && now >= st.wrote && now - st.wrote < SPACING) {
      st.pending = 'do';
      this.wait(st, 'later');
      return;
    }
    // Each write has an id of its own, so that two copies of one device can never be taken for each other.
    const id = this.d.random();
    const known = joinSeen(doc ?? undefined, st);
    const n = 1 + Math.max(st.n, Object.hasOwn(known.seen, st.device) ? known.seen[st.device]! : 0);
    const { seen, ids } = joinSeen(known, { seen: { [st.device]: n }, ids: { [st.device]: id } });
    const bundle = bundleOf(side, this.version, true);
    st.n = n;
    st.mine = [...st.mine, id].slice(-MINE_KEPT);
    st.sent = { by: st.device, id, n, seen, ids, bundle };
    st.pending = 'do';
    // Remembered before it is sent: the reply may never come.
    if (!this.save(st)) { this.halt(st, 'no-room'); return; }
    const out = await encodeDoc({
      format: FORMAT, schema: this.version, career: o.career, epoch: o.epoch, seen, ids, by: st.device, at: side.at || now, bundle,
    });
    if (!this.live(st.cut)) return;
    if (out.length > MAX_WRITE) { this.halt(this.load() ?? st, 'too-big'); return; }
    // The second copy is of what is replaced, except after a reset: then nothing from before is kept there either.
    if (o.reset) await store.writeBefore(out);
    else if (o.replaces && raw !== null) await store.writeBefore(raw);
    if (!this.live(st.cut)) return;
    const blocked = this.lease();
    if (blocked) { this.blocked(this.load() ?? st, blocked); return; }
    await store.write(out);
    const after = this.live(st.cut);
    if (!after) return;
    after.wrote = this.d.now();
    if (o.reset) this.settle(after, after.account);
    this.done(after, keyOf(side));
  }

  private done(st: State, key: string): void {
    const at = this.d.now();
    Object.assign(st, { synced: hash(key), pending: '', halt: '', fails: 0, retry: 0, at, empty: 0 });
    if (!this.save(st)) { this.status.value = { state: 'stopped', reason: 'no-room' }; return; }
    this.status.value = { state: 'saved', at };
  }

  /** What was read from the cloud is now part of what is here. */
  private read(st: State, doc: NonNullable<Round['doc']>): void {
    this.held(st, doc, bundleOf(doc.side, this.version, true));
    st.resets = [...new Set([...st.resets, ...marksOf(doc.side.learned, doc.career)])].slice(-MARKS_KEPT);
    Object.assign(st, joinSeen(st, doc));
  }

  private held(st: State, { seen, ids }: Writes, bundle: Bundle): void {
    const text = JSON.stringify(bundle);
    const rest = st.bases.filter((b) => JSON.stringify(b.bundle) !== text);
    st.bases = [...rest, { seen, ids, bundle }].slice(-BASES_KEPT);
  }

  /** The newest shared state that the document has everything of. */
  private baseFor(st: State, doc: Writes): Base | null {
    let best: Base | null = null;
    const size = (w: Writes): number => Object.values(w.seen).reduce((t, n) => t + n, 0);
    for (const b of st.bases) if (covers(doc, b) && sound(b) && (!best || size(b) >= size(best))) best = b;
    return best;
  }

  private undoneNote(undone: readonly Undone[]): Note {
    const names = undone.map((u) => (u.kind === 'room' ? ROOMS[u.id as RoomId]?.name : PERKS.find((p) => p.id === u.id)?.name) ?? u.id);
    return {
      id: `undo:${this.d.random()}`,
      text: `Two devices spent the same markers, so ${names.join(' and ')} ${names.length > 1 ? 'were' : 'was'} sold back.`,
    };
  }
  /** The player's answer if it is for this very question, else null with the question put up. */
  private ask(r: Round, kind: Kind, choices: Choice[], extra: { was?: string; now?: string } = {}): Choice | null {
    const shown = hash(`${keyOf(r.here)}|${r.doc ? keyOf(r.doc.side) : r.raw ?? ''}`);
    const d = r.decision;
    if (d && d.kind === kind && d.shown === shown && choices.includes(d.choice)) return d.choice;
    Object.assign(r.st, { halt: 'ask', pending: '' });
    this.save(r.st);
    this.status.value = {
      state: 'ask',
      question: {
        kind, choices, ...extra,
        here: summary(r.here),
        cloud: r.doc ? summary(r.doc.side) : null,
        answer: (choice) => {
          if (choice === 'stop') { this.refuse(kind); return Promise.resolve(); }
          return this.enqueue(() => this.round('button', { kind, choice, shown }));
        },
      },
    };
    return null;
  }

  private refuse(kind: Kind): void {
    const st = this.load();
    // Told to leave the cloud as it is: turned on again, this is a first link.
    if (st && kind === 'moved') this.save({ ...st, career: '', epoch: 0, bases: [], sent: null, seen: {}, ids: {} });
    this.stop();
  }

  private wait(st: State, reason: Waiting): void {
    // Kept in mind, so that `tick` comes back to it: the tab in the way may be closed in the middle of its round.
    if ((reason === 'later' || reason === 'tab') && !st.pending) st.pending = 'do';
    this.save(st);
    this.status.value = { state: 'waiting', reason };
  }

  private halt(st: State, reason: Stopped): void {
    this.save({ ...st, halt: reason, pending: '' });
    this.status.value = { state: 'stopped', reason };
  }

  private fail(err: unknown, cut?: number): void {
    const st = cut === undefined ? this.load() : this.live(cut);
    if (!st?.on) { this.status.value = { state: 'off' }; return; }
    const kind = err instanceof StoreError ? err.kind : null;
    if (kind === null) { this.halt(st, 'unknown'); return; }
    if (kind === 'wrong-app') { this.halt(st, 'wrong-app'); return; }
    if (kind === 'signed-out') {
      st.halt = 'signed-out';
      st.pending = '';
    } else {
      st.fails++;
      st.retry = this.d.now() + BACKOFF[kind === 'allowance-spent' ? BACKOFF.length - 1 : Math.min(st.fails, BACKOFF.length) - 1]!;
      st.pending = 'do';
    }
    this.wait(st, kind);
  }
}
