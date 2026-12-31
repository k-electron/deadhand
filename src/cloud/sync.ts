// One device's end of cloud saves: what it remembers, one round of syncing, and what it says while doing it.
// Play never waits for any of this. The device's save is the save; the cloud holds a copy. docs/CLOUD-SAVES.md.
import { signal, type Signal } from '@preact/signals';
import { ROOMS, type RoomId } from '../run/bar';
import { readBundle, type Bundle } from '../run/bundle';
import { PERKS } from '../run/perks';
import { KEY, newerStored, RUN_VERSION, saveRun, versionIn } from '../run/save';
import { STEPS, type UpgradeStep } from '../run/steps';
import { applyBundle, BEFORE, gather } from '../run/transfer';
import { upgrade, upgradeStored, type Note } from '../run/upgrade';
import { covers, decodeDoc, encodeDoc, FORMAT, hash, joinSeen, MAX_WRITE, type CloudDoc, type Decoded, type Vector } from './doc';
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

export type Choice = 'here' | 'cloud' | 'theirs' | 'bring' | 'replace' | 'upload' | 'stop';
/**
 * `first`: two careers, which stays. `runs`: two runs, which to finish. `account`: another account is signed in.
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
  /** For tests. */
  steps?: readonly UpgradeStep[];
}

/** A state this device and the cloud have both held. */
interface Base { seen: Vector; bundle: Bundle }

interface State {
  on: boolean;
  device: string;
  account: string;
  name: string;
  /** Empty until first linked. */
  career: string;
  epoch: number;
  /** Uploads made by this device. */
  n: number;
  /** The writes that what is here includes. */
  seen: Vector;
  bases: Base[];
  /** Uploaded and not yet known to have arrived. */
  sent: (Base & { n: number }) | null;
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
}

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
}

const differs = (a: Side, b: Side): boolean => keyOf(a) !== keyOf(b) || runKey(a) !== runKey(b);

const isState = (v: unknown): v is State =>
  typeof v === 'object' && v !== null && typeof (v as State).device === 'string' && Array.isArray((v as State).bases)
  && typeof (v as State).n === 'number' && typeof (v as State).seen === 'object';

export class CloudSync {
  readonly status: Signal<Status>;
  /** Who the last round was signed in as. A guest's cloud copy goes when the session does: say so. */
  readonly account = signal<Account | null>(null);
  private readonly d: Deps;
  private readonly steps: readonly UpgradeStep[];
  private readonly version: number;
  private readonly tab: string;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(deps: Deps) {
    this.d = deps;
    this.steps = deps.steps ?? STEPS;
    this.version = Math.max(3, ...this.steps.map((s) => s.to));
    this.tab = deps.random();
    const st = this.load();
    this.status = signal<Status>(!st?.on ? { state: 'off' }
      : st.halt && st.halt !== 'ask' && st.halt !== 'signed-out' ? { state: 'stopped', reason: st.halt }
        : st.at ? { state: 'saved', at: st.at } : { state: 'waiting', reason: 'later' });
  }

  get on(): boolean {
    return !!this.load()?.on;
  }

  // ---------- What the screens call ----------

  /** Turns cloud saves on, and syncs. */
  async start(): Promise<void> {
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
    if (this.load()?.pending) await this.sync('auto');
  }

  /** Stops syncing. Both copies stay, and turning it on again goes on from here. */
  stop(): void {
    const st = this.load();
    if (st) this.save({ ...st, on: false, pending: '' });
    this.status.value = { state: 'off' };
  }

  /** Removes the cloud copy and forgets this device's link to it. False if it could not; then nothing has changed. */
  remove(): Promise<boolean> {
    return this.enqueue(async () => {
      try {
        await this.d.store.remove();
      } catch (err) {
        this.fail(err);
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
    this.save({ ...st, halt: 'signed-out', pending: '' });
    this.account.value = null;
    this.status.value = { state: 'waiting', reason: 'signed-out' };
  }

  /** Progress here was wiped on purpose: the wipe is to replace the cloud copy, not be filled back from it. */
  wiped(): void {
    const st = this.load();
    if (st?.career) this.save({ ...st, wiped: true, pending: 'do' });
  }

  // ---------- The state on the device ----------

  private fresh(): State {
    return {
      on: false, device: this.d.random(), account: '', name: '', career: '', epoch: 0, n: 0, seen: {}, bases: [], sent: null,
      moved: this.kept(), synced: '', changed: { mark: '', at: 0 }, at: 0, wrote: 0, fails: 0, retry: 0, pending: '', halt: '',
      empty: 0, wiped: false,
    };
  }

  private load(): State | null {
    try {
      const v: unknown = JSON.parse(this.d.storage.getItem(STATE_KEY) ?? 'null');
      return isState(v) ? v : null;
    } catch {
      return null;
    }
  }

  /** One write, read back: a state half saved would count a change twice. */
  private save(st: State): boolean {
    try {
      const text = JSON.stringify(st);
      this.d.storage.setItem(STATE_KEY, text);
      return this.d.storage.getItem(STATE_KEY) === text;
    } catch {
      return false;
    }
  }

  private kept(): string {
    try { return hash(this.d.storage.getItem(BEFORE) ?? ''); } catch { return ''; }
  }

  // ---------- One tab at a time ----------

  /** Takes or renews the lease. Otherwise why not: another tab has it, or nothing can be written here at all. */
  private lease(): 'tab' | 'no-room' | null {
    try {
      const now = this.d.now();
      const held = JSON.parse(this.d.storage.getItem(LEASE_KEY) ?? 'null') as { tab?: string; until?: number } | null;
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
    const bundle: Bundle = gather(storage);
    for (const k of [KEY.metaSpare, KEY.runSpare]) {
      const v = storage.getItem(k);
      if (v !== null) bundle[k] = v;
    }
    const reading = readBundle(bundle);
    if (reading.state === 'damaged' || reading.state === 'newer') return null;
    const side = sideOf(bundle, st.changed.at);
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
    const st = this.load();
    if (!st?.on) { this.status.value = { state: 'off' }; return; }
    const now = this.d.now();
    if (why === 'auto') {
      if (st.halt) return;
      if (now < st.retry && st.retry - now <= BACKOFF.at(-1)!) return;
      if (st.pending === 'play' && !this.d.idle()) return;
      if (!st.pending) {
        const here = this.local(st);
        if (here && hash(keyOf(here)) === st.synced) return;
        if (now >= st.wrote && now - st.wrote < SPACING) { this.wait(st, 'later'); return; }
      } else if (st.pending === 'do' && now >= st.wrote && now - st.wrote < SPACING && st.career && !st.empty) return;
    }
    if (!this.d.calm()) { this.save({ ...st, pending: st.pending || 'do' }); return; }
    if (this.newerHere()) { this.halt(st, 'newer'); return; }
    const blocked = this.lease();
    if (blocked) { this.blocked(st, blocked); return; }
    try {
      await this.exchange(why, decision);
    } catch (err) {
      this.fail(err);
    } finally {
      this.release();
    }
  }

  private async exchange(why: Why, decision?: Decision): Promise<void> {
    const { d } = this;
    this.status.value = { state: 'working' };
    const who = await d.store.who();
    if (!this.load()?.on) { this.status.value = { state: 'off' }; return; }
    this.account.value = who;
    const raw = await d.store.read();
    const dec: Decoded = await decodeDoc(raw, this.version);
    // Read again: turning sync off while the reply was on its way counts. From here to the upload nothing waits.
    const st = this.load();
    if (!st?.on) { this.status.value = { state: 'off' }; return; }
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
    const round: Round = { st, why, who, raw, doc, here, decision };
    await this.decide(round, dec.state === 'damaged');
  }

  private async decide(r: Round, damaged: boolean): Promise<void> {
    const { st, doc, here, who } = r;
    if (st.account && st.account !== who.id) {
      const choice = this.ask(r, 'account', doc ? ['theirs', 'bring', 'stop'] : ['bring', 'stop'], { was: st.name, now: who.name });
      if (!choice) return;
      // Nothing remembered about the other account's cloud applies to this one.
      Object.assign(st, { account: who.id, name: who.name, career: '', epoch: 0, seen: {}, bases: [], sent: null, empty: 0 });
      if (choice === 'theirs') return this.take(r, doc!.side);
      return this.upload(r, here, { career: this.d.random(), epoch: (doc?.epoch ?? 0) + 1, replaces: true });
    }
    st.account = who.id;
    st.name = who.name;

    if (damaged) {
      if (!this.ask(r, 'damaged', ['replace', 'stop'])) return;
      return this.upload(r, here, { career: st.career || this.d.random(), epoch: st.epoch || 1, replaces: true });
    }

    // The last upload arrived, or something built on it did.
    if (st.sent && doc && doc.career === st.career && doc.epoch === st.epoch && (doc.seen[st.device] ?? 0) >= st.sent.n) {
      this.held(st, st.sent);
      st.sent = null;
    }

    if (st.career) {
      const over = { career: st.career, epoch: Math.max(st.epoch, doc?.epoch ?? 0) + 1, replaces: true };
      if (st.moved !== this.kept()) {
        const choice = this.ask(r, 'moved', doc ? ['replace', 'cloud', 'stop'] : ['replace', 'stop']);
        if (!choice) return;
        return choice === 'cloud' ? this.take(r, doc!.side) : this.upload(r, here, over);
      }
      if (st.wiped) {
        st.wiped = false;
        return this.upload(r, here, over);
      }
    }

    if (!doc) {
      // Never said to have arrived, and never read back: writing it again cannot undo anyone's deletion.
      if (!st.career || (!st.bases.length && !st.wrote)) return this.upload(r, here, { career: st.career || this.d.random(), epoch: st.epoch || 1 });
      const now = this.d.now();
      if (r.why !== 'button' && (!st.empty || now - st.empty < SURE)) {
        st.empty ||= now;
        st.pending = 'do';
        this.wait(st, 'checking');
        return;
      }
      if (!this.ask(r, 'gone', ['upload', 'stop'])) return;
      return this.upload(r, here, { career: st.career, epoch: st.epoch });
    }
    st.empty = 0;

    // Nothing at all here, though there was: take the cloud's rather than upload the hole.
    if (st.career && readBundle(gather(this.d.storage)).state === 'empty') return this.take(r, doc.side);
    if (!st.career || doc.career !== st.career) return this.link(r);
    if (doc.epoch > st.epoch) return this.take(r, doc.side, { replaced: true });
    // Our replacement never arrived, or an old copy was read.
    if (doc.epoch < st.epoch) return this.upload(r, here, { career: st.career, epoch: st.epoch, replaces: true });
    return this.reconcile(r);
  }

  /** No shared past: the first round, or the cloud holds another career. */
  private async link(r: Round): Promise<void> {
    const { here } = r;
    const doc = r.doc!;
    const same = { career: doc.career, epoch: doc.epoch };
    const over = { career: doc.career, epoch: doc.epoch + 1, replaces: true };
    if (keyOf(here) === keyOf(doc.side)) return this.take(r, doc.side);
    // Little here: the cloud's, with what was explained and met here.
    if (little(here)) return this.take(r, join(doc.side, here), same);
    if (little(doc.side)) {
      const both = join(here, doc.side);
      if (keyOf(both) !== keyOf(here) && !this.apply(r, both)) return;
      return this.upload(r, both, over);
    }
    const choice = this.ask(r, 'first', ['here', 'cloud', 'stop']);
    if (!choice) return;
    if (choice === 'cloud') return this.take(r, join(doc.side, here), same);
    const both = join(here, doc.side);
    // The cloud's is the one kept to be put back.
    if (!this.apply(r, both, doc.side)) return;
    return this.upload(r, both, over);
  }

  /** The same career and epoch on both sides. */
  private async reconcile(r: Round): Promise<void> {
    const { st, here } = r;
    const doc = r.doc!;
    const stale = doc.schema < this.version;
    const [mine, theirs] = [keyOf(here), keyOf(doc.side)];
    const about = { career: doc.career, epoch: doc.epoch, replaces: stale };
    if (mine === theirs) {
      this.held(st, doc);
      st.seen = joinSeen(st.seen, doc.seen);
      return stale ? this.upload(r, here, about) : this.done(st, mine);
    }
    const found = this.baseFor(st, doc.seen);
    const base = found ? sideOf(upgrade(found.bundle, this.steps), 0) : common(here, doc.side);
    const was = keyOf(base);
    if (theirs === was) return this.upload(r, here, about);
    if (mine === was) return this.take(r, doc.side);

    let merged = merge(base, here, doc.side);
    if ('ask' in merged) {
      const choice = this.ask(r, 'runs', ['here', 'cloud', 'stop']);
      if (!choice) return;
      merged = merge(base, here, doc.side, choice === 'here' ? 'a' : 'b');
    }
    if ('ask' in merged) return;
    const side = merged.side;
    if (merged.undone.length) side.notes = [...side.notes, this.undoneNote(st, merged.undone)];
    // Nothing new for this device: it may be uploaded from the middle of a run.
    if (differs(side, here) && !this.apply(r, side)) return;
    this.held(st, doc);
    st.seen = joinSeen(st.seen, doc.seen);
    // Saved before the upload, which may be put off or fail: this device now holds what the cloud held.
    this.save(st);
    return this.upload(r, side, about);
  }

  /** Makes the cloud's side this device's. */
  private async take(r: Round, side: Side, o: { replaced?: boolean; career?: string; epoch?: number } = {}): Promise<void> {
    const { st, here } = r;
    const doc = r.doc!;
    if (o.replaced || doc.career !== st.career || doc.epoch !== st.epoch) Object.assign(st, { bases: [], sent: null, seen: {} });
    st.career = doc.career;
    st.epoch = doc.epoch;
    const result = { ...side, notes: [...side.notes, ...here.notes.filter((n) => n.local && !side.notes.some((m) => m.id === n.id))] };
    if (differs(result, here)) {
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
      if (!this.apply(r, result)) return;
    } else {
      st.moved = this.kept();
    }
    this.held(st, doc);
    st.seen = joinSeen(st.seen, doc.seen);
    const mark = keyOf(result);
    if (mark !== keyOf(doc.side) || doc.schema < this.version) {
      this.save(st);
      return this.upload(r, result, { career: st.career, epoch: st.epoch, replaces: doc.schema < this.version });
    }
    this.done(st, mark);
  }

  /**
   * Replaces what is stored here, keeping a copy that can be put back: of what was here, or `keep` in its place. False
   * when it has to wait, or could not be done.
   */
  private apply(r: Round, side: Side, keep?: Side): boolean {
    const { st } = r;
    const { storage } = this.d;
    if (!this.d.idle()) {
      // Nothing this round had decided is remembered: it is all decided again at the title.
      this.wait({ ...(this.load() ?? st), pending: 'play', halt: '' }, 'play');
      return false;
    }
    const now = gather(storage);
    const device: Bundle = {};
    for (const k of DEVICE_KEYS) if (now[k] !== undefined) device[k] = now[k]!;
    const bundle = { ...device, ...bundleOf(side, this.version) };
    const unmoved = runKey(r.here) === runKey(side);
    const owner = storage.getItem(KEY.owner);
    try {
      applyBundle(storage, bundle);
      if (keep) storage.setItem(BEFORE, JSON.stringify({ ...device, ...bundleOf(keep, this.version) }));
      // Another tab playing this very run goes on playing it.
      if (unmoved) {
        if (owner === null) storage.removeItem(KEY.owner);
        else storage.setItem(KEY.owner, owner);
      }
    } catch {
      this.halt(this.load() ?? st, 'no-room');
      return false;
    }
    st.moved = this.kept();
    this.d.applied();
    return true;
  }

  private async upload(r: Round, side: Side, o: { career: string; epoch: number; replaces?: boolean }): Promise<void> {
    const { st, doc, why, raw, decision } = r;
    const { store } = this.d;
    const now = this.d.now();
    if (st.career !== o.career || st.epoch !== o.epoch) Object.assign(st, { bases: [], sent: null });
    st.career = o.career;
    st.epoch = o.epoch;
    st.moved = this.kept();
    if (why !== 'button' && !decision && now >= st.wrote && now - st.wrote < SPACING) {
      st.pending = 'do';
      this.wait(st, 'later');
      return;
    }
    const n = st.n + 1;
    const seen = joinSeen(doc?.seen, st.seen, { [st.device]: n });
    const bundle = bundleOf(side, this.version, true);
    st.n = n;
    st.sent = { n, seen, bundle };
    st.pending = 'do';
    // Remembered before it is sent: the reply may never come.
    if (!this.save(st)) { this.halt(st, 'no-room'); return; }
    const out = await encodeDoc({
      format: FORMAT, schema: this.version, career: o.career, epoch: o.epoch, seen, by: st.device, at: side.at || now, bundle,
    });
    if (out.length > MAX_WRITE) { this.halt(this.load() ?? st, 'too-big'); return; }
    if (o.replaces && raw !== null) await store.writeBefore(raw);
    if (!this.load()?.on) { this.status.value = { state: 'off' }; return; }
    const blocked = this.lease();
    if (blocked) { this.blocked(this.load() ?? st, blocked); return; }
    await store.write(out);
    const after = this.load();
    if (!after?.on) return;
    after.wrote = this.d.now();
    this.done(after, keyOf(side));
  }

  private done(st: State, key: string): void {
    const at = this.d.now();
    Object.assign(st, { synced: hash(key), pending: '', halt: '', fails: 0, retry: 0, at, empty: 0 });
    if (!this.save(st)) { this.status.value = { state: 'stopped', reason: 'no-room' }; return; }
    this.status.value = { state: 'saved', at };
  }

  private held(st: State, base: Base): void {
    const text = JSON.stringify(base.bundle);
    const rest = st.bases.filter((b) => JSON.stringify(b.bundle) !== text);
    st.bases = [...rest, { seen: base.seen, bundle: base.bundle }].slice(-BASES_KEPT);
  }

  /** The newest shared state that the document has everything of. */
  private baseFor(st: State, seen: Vector): Base | null {
    const size = (b: Base): number => Object.values(b.seen).reduce((a, n) => a + n, 0);
    let best: Base | null = null;
    for (const b of st.bases) if (covers(seen, b.seen) && (!best || size(b) >= size(best))) best = b;
    return best;
  }

  private undoneNote(st: State, undone: readonly Undone[]): Note {
    const names = undone.map((u) => (u.kind === 'room' ? ROOMS[u.id as RoomId]?.name : PERKS.find((p) => p.id === u.id)?.name) ?? u.id);
    return {
      id: `undo:${st.device}:${st.n}`,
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
    if (st && kind === 'moved') this.save({ ...st, career: '', epoch: 0, bases: [], sent: null, seen: {} });
    this.stop();
  }

  private wait(st: State, reason: Waiting): void {
    if (reason === 'later' && !st.pending) st.pending = 'do';
    this.save(st);
    this.status.value = { state: 'waiting', reason };
  }

  private halt(st: State, reason: Stopped): void {
    this.save({ ...st, halt: reason, pending: '' });
    this.status.value = { state: 'stopped', reason };
  }

  private fail(err: unknown): void {
    const st = this.load();
    if (!st) { this.status.value = { state: 'off' }; return; }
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
