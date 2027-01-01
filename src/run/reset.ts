// Reset progress: every copy of it on this device goes, all of it or none, and what the cloud engine needs to carry the
// reset on is noted in the same change. docs/CLOUD-SAVES.md, "Reset progress".
import { hash } from '../cloud/doc';
import { finishWrites, KEY, newerStored, writeTogether, type Changes, type StorageLike } from './save';

// ---------- The mark ----------

// A reset is marked in the list of explanations given, which travels with a career through the cloud, a code and a
// merge, in builds from before there was a reset too. It names the career, so that it says nothing about any other.
export const markFor = (career: string, id: string): string => `reset:${career}:${id}`;
export const marksOf = (learned: readonly string[], career: string): string[] =>
  learned.filter((x) => x.startsWith(markFor(career, '')));
export const hasReset = (learned: readonly string[], id: string): boolean =>
  learned.some((x) => x.startsWith('reset:') && x.endsWith(`:${id}`));
/** An id says when the button was pressed, by that device's clock, and then what no other press has. */
export const resetId = (at: number, random: string): string => `${Math.floor(at)}.${random}`;
/** When the newest of these was pressed; minus one for none. Only ever settles two resets that knew nothing of each other. */
export const newest = (marks: readonly string[]): number =>
  marks.reduce((t, x) => Math.max(t, Number.parseInt(x.slice(x.lastIndexOf(':') + 1), 10) || 0), -1);
/**
 * How far a reset raises the epoch: further than a replacement left waiting on a build from before the reset, which
 * would otherwise be taken for the same one and merged.
 */
export const RESET_JUMP = 1000;
/** Marks kept in the sync state. */
export const MARKS_KEPT = 32;

// ---------- Every key ----------

/** `erased`: it is progress, or a copy of it. `kept`: how the device is set up, or no progress. `renewed`: written again without the progress. */
type Fate = 'erased' | 'kept' | 'renewed';

/** What there is one of for both profiles, under the same name from either (profiles.ts), and what a reset does with it. */
export const SHARED: Record<string, Fate> = {
  'deadhand.settings': 'kept',
  'deadhand.controls': 'kept',
  'deadhand.access': 'kept',
  'deadhand.probe': 'kept',
  /** Cloud save turned off: an answer. Someone new has given none, so it goes unless the player is signed in. */
  'deadhand.cloud': 'renewed',
  // Not `deadhand.` keys, so never part of the save.
  /** The sign-in at Puter. */
  'puter.deadhand.token': 'kept',
  'puter.deadhand.launch': 'kept',
  /** "Play on this device only", which the invitation remembers: someone new is asked again. */
  'puter.deadhand.choice': 'erased',
};

/**
 * What a reset does with everything the game stores: what is shared, and what each profile has of its own. A key that is
 * not listed is a profile's own and is erased, and a test fails until someone has decided about it, by putting it here or
 * in `SHARED`. A name ending in a dot is a prefix.
 */
export const DECIDED: Record<string, Fate> = {
  ...SHARED,
  'deadhand.meta': 'erased',
  'deadhand.meta.bak': 'erased',
  'deadhand.meta.v1': 'erased',
  'deadhand.meta.v2': 'erased',
  'deadhand.career': 'erased',
  'deadhand.run': 'erased',
  'deadhand.run.bak': 'erased',
  'deadhand.screen': 'erased',
  'deadhand.codex': 'erased',
  'deadhand.ended': 'erased',
  'deadhand.played': 'erased',
  'deadhand.notes': 'erased',
  /** The copy Undo puts back. */
  'deadhand.before-move': 'erased',
  /** The copy each upgrade kept. */
  'deadhand.before.v': 'erased',
  /** Holds only the marks of resets afterwards. */
  'deadhand.learned': 'renewed',
  /** Whether hints are on stays; who is coached is decided again. */
  'deadhand.hints': 'renewed',
  /** Says nobody has the run, so that no other tab writes it back. */
  'deadhand.tab': 'renewed',
  /** The link to the account stays; every copy of progress in it goes. */
  'deadhand.sync': 'renewed',
  /** A count of moves, and nothing of what was moved. */
  'deadhand.moved': 'kept',
  'deadhand.sync.lease': 'kept',
  /** The note of the change under way, gone when it is done. */
  'deadhand.upgrading': 'kept',
  /** Not stored: the names of the Web Locks of tabs in a run. */
  'deadhand.playing.': 'kept',
  /** In sessionStorage: that this tab has just reset. */
  'deadhand.reset-done': 'kept',
};

const decided = (key: string): Fate =>
  DECIDED[key] ?? Object.entries(DECIDED).find(([name]) => name.endsWith('.') && key.startsWith(name))?.[1] ?? 'erased';

/** The keys of progress: every one that is stored here, and every one that could be. */
export function erasedKeys(storage: StorageLike): string[] {
  const keys = new Set(Object.keys(DECIDED).filter((k) => !k.endsWith('.')));
  for (let i = 0; i < (storage.length ?? 0); i++) keys.add(storage.key!(i)!);
  return [...keys].filter((k) => k.startsWith('deadhand.') && decided(k) === 'erased');
}

/** The hints for someone new. Whether they are on at all is a setting, and stays. */
export function newcomerHints(raw: string | null): string | null {
  if (raw === null) return null;
  let on = true;
  try { on = (JSON.parse(raw) as { on?: unknown }).on !== false; } catch { /* as if on */ }
  return JSON.stringify({ on, round: 0, from: null });
}

// ---------- The link to the cloud ----------

const SYNC = 'deadhand.sync';
type Obj = Record<string, unknown>;
const isObject = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const parse = (raw: string | null): unknown => {
  try { return JSON.parse(raw ?? 'null'); } catch { return null; }
};
const text = (v: unknown): string => (typeof v === 'string' ? v : '');
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

export interface CloudLink {
  /** Cloud save is on. */
  on: boolean;
  /** The name at Puter of the account this device is linked to. */
  name: string;
  /** Puter has said the session is over. */
  signedOut: boolean;
  /** A reset here has not reached that account yet. */
  owed: boolean;
}

/**
 * Whether cloud save is on, which Profile 1's sync state says for both. `base` is the real storage or Profile 1's view.
 */
export function cloudOn(base: StorageLike): boolean {
  const st = parse(base.getItem(SYNC));
  return isObject(st) && st.on === true;
}

/** Null when this save is linked to no account: then a reset is about this device alone. `base` is as for `cloudOn`. */
export function cloudLink(storage: StorageLike, base: StorageLike = storage): CloudLink | null {
  const st = parse(storage.getItem(SYNC));
  if (!isObject(st) || !text(st.account)) return null;
  return {
    on: cloudOn(base),
    name: text(st.name),
    signedOut: st.halt === 'signed-out',
    owed: st.wiped === true || list(st.owed).some((o) => isObject(o) && o.account === st.account),
  };
}

/** Something here, or the copy in the cloud, is from a newer version: then a reset is not offered. */
export function resetBarred(storage: StorageLike): boolean {
  const st = parse(storage.getItem(SYNC));
  return newerStored(storage) || (isObject(st) && (Number(st.v) > 1 || st.halt === 'newer'));
}

// ---------- The reset ----------

export const NOTHING_ERASED = 'The game could not save on this device, so nothing was erased.';

/**
 * The sync state without a copy of any progress, noting that the account's save is to be replaced. A player who is not
 * signed in is left as someone new is, with cloud save not yet on: signing in turns it on, and the reset goes up then.
 * Not so while `another` profile is in use: it is one switch for both, and stays as it was.
 */
function syncAfter(st: Obj, id: string, moved: string, signedIn: boolean, another: boolean): Obj {
  const account = text(st.account);
  const career = text(st.career);
  const owed = list(st.owed).filter((o) => isObject(o) && o.account !== account);
  return {
    ...st,
    bases: [], sent: null, synced: '', changed: { mark: '', at: 0 }, moved: hash(moved), empty: 0, fails: 0, retry: 0,
    // Rounds under way, in any tab, leave off.
    cut: (Number(st.cut) || 0) + 1,
    on: st.on === true && (signedIn || another),
    halt: !signedIn && (st.on === true || st.halt === 'signed-out') ? 'signed-out' : '',
    pending: account ? 'do' : '',
    // `wiped` is what a build from before the reset knows: replace the cloud copy with what is here.
    wiped: !!account,
    owed: account ? [...owed, { account, id }] : owed,
    // The epoch it goes up as if the cloud has not moved on, known here even where the cloud copy cannot be read.
    ...(account ? { epoch: (Number(st.epoch) || 0) + RESET_JUMP } : {}),
    resets: [...list(st.resets), ...(career ? [markFor(career, id)] : [])].slice(-MARKS_KEPT),
  };
}

/**
 * Erases all progress stored here. All of it or none: a page closed half way is finished at the next start. Throws an
 * Error whose message is for the player, having changed nothing. `id` is from `resetId`; `signedIn`, whether there is a
 * sign-in at Puter here that still works; `another`, whether the other profile is in use.
 */
export function resetProgress(storage: Storage, id: string, signedIn = false, another = false): void {
  if (resetBarred(storage)) throw new Error('Your save is from a newer version of the game. Update first.');
  try {
    // Something cut off earlier first: it may be about to write progress.
    if (!finishWrites(storage)) throw new Error('unfinished');
    const changes: Changes = {};
    for (const k of erasedKeys(storage)) changes[k] = null;
    const moved = storage.getItem('deadhand.moved') ?? '';
    const raw = storage.getItem(SYNC);
    const st = parse(raw);
    // One that cannot be read may still hold progress, so it goes.
    const next = isObject(st) && st.v === 1 ? syncAfter(st, id, moved, signedIn, another) : null;
    if (raw !== null) changes[SYNC] = next ? JSON.stringify(next) : null;
    const career = next ? text(next.career) : '';
    const learned = parse(storage.getItem(KEY.learned));
    const marks = career
      ? [...new Set([...marksOf(list(next!.resets).map(text), career), ...marksOf(list(learned).map(text), career)])] : [];
    changes[KEY.learned] = marks.length ? JSON.stringify(marks) : null;
    changes['deadhand.hints'] = newcomerHints(storage.getItem('deadhand.hints'));
    changes[KEY.owner] = '"reset"';
    if (!signedIn && !another) changes['deadhand.cloud'] = null;
    writeTogether(storage, changes);
  } catch {
    throw new Error(NOTHING_ERASED);
  }
  if (another) return;
  try { storage.removeItem('puter.deadhand.choice'); } catch { /* they are not asked again, which loses nothing */ }
}
