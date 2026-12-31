// The one way stored progress moves to a newer version, and the gate that keeps an older build off what is newer.
// Older shapes are still read by loadMeta and loadRun; the steps in steps.ts are for what a reader cannot do.
import { shelf, type Bundle } from './bundle';
import { PERKS, refundFor } from './perks';
import { settle } from './run';
import { KEY, loadMeta, loadRun, newerStored, saveMeta, type StorageLike } from './save';
import { STEPS, type UpgradeStep } from './steps';
import type { MetaState } from '../shared/types';

/** Everything an upgrade may read or change. How the device is set up is not progress. */
const PROGRESS = [
  KEY.meta, KEY.metaSpare, KEY.career, KEY.codex, KEY.ended, KEY.run, KEY.runSpare, KEY.screen, KEY.learned, KEY.notes,
];
/** The bundle as it stood before an upgrade from this version, to be got back by hand. */
export const copyKey = (version: number): string => `deadhand.before.v${version}`;

type Obj = Record<string, unknown>;
const parse = (raw: string | undefined): unknown => {
  try { return JSON.parse(raw ?? 'null'); } catch { return null; }
};
const obj = (v: unknown): Obj => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Obj) : {});

/** The stored career as written, from its spare if need be. Empty for a blank or unreadable one. */
const rawMeta = (bundle: Bundle): Obj => {
  const first = obj(parse(bundle[KEY.meta]));
  return Object.keys(first).length || bundle[KEY.meta] === undefined ? first : obj(parse(bundle[KEY.metaSpare]));
};
/** The version the bundle's career is at. A blank one has none: it starts at the newest. */
const versionOf = (bundle: Bundle): number => {
  const m = rawMeta(bundle);
  return Object.keys(m).length ? Number(m.version) || 1 : 0;
};
const due = (from: number, steps: readonly UpgradeStep[]): readonly UpgradeStep[] =>
  (from ? steps.filter((s) => s.to > from) : []);

/** Closes the run in progress: paid as walking away pays, without the loss. */
function closeRun(bundle: Bundle, meta: MetaState): void {
  const run = loadRun(shelf(bundle));
  // As for New Run: one that never got past its first door is not booked.
  if (run && run.visited.length + run.act > 1) settle(run, meta, false, { closed: true });
  for (const key of [KEY.run, KEY.runSpare, KEY.screen]) delete bundle[key];
}

/** Something the player is told and has to close. */
export interface Note {
  id: string;
  text: string;
  /** About this device alone: it is not carried to the cloud. */
  local?: true;
}

export function readNotes(raw: string | null | undefined): Note[] {
  return [parse(raw ?? undefined)].flat().flatMap((n) => {
    const { id, text, local } = obj(n);
    return typeof id === 'string' && typeof text === 'string' ? [{ id, text, ...(local === true ? { local: true as const } : {}) }] : [];
  });
}
export const readLearned = (raw: string | null | undefined): string[] =>
  [parse(raw ?? undefined)].flat().filter((x): x is string => typeof x === 'string');
/** The id under which a closed note is remembered, with the explanations already given. */
export const toldId = (note: string): string => `note:${note}`;

/**
 * Brings a bundle up to date: each step it is below, in order. Pure: the same bundle always gives the same result, and
 * the bundle handed in is returned as it is when there is nothing to do. Boot, a pasted code, and whatever else brings
 * progress in from elsewhere all come through here, before the progress is read, written or compared.
 */
export function upgrade(bundle: Bundle, steps: readonly UpgradeStep[] = STEPS): Bundle {
  const todo = due(versionOf(bundle), steps);
  if (!todo.length) return bundle;
  const out: Bundle = { ...bundle };
  const meta = loadMeta(shelf(bundle));
  // What was bought, as written: loadMeta has forgotten perks that are no longer sold.
  const bought = { ...obj(rawMeta(bundle).perks) };
  const notes = readNotes(bundle[KEY.notes]);
  const told = readLearned(bundle[KEY.learned]);
  for (const step of todo) {
    // First, so that what the run adds to a board or a stake that is being reset goes with it.
    if (step.resets?.includes('run')) closeRun(out, meta);
    for (const [id, prices] of Object.entries(step.refundPerks ?? {})) {
      const level = Math.max(0, Math.min(prices.length, Math.floor(Number(bought[id]) || 0)));
      // A perk already withdrawn was paid back by loadMeta.
      const paid = !PERKS.some((p) => p.id === id) && refundFor({ [id]: 1 }) > 0;
      if (!paid) for (const price of prices.slice(0, level)) meta.markers += price;
      delete meta.perks[id];
      delete bought[id];
    }
    for (const part of step.resets ?? []) if (part !== 'run') meta[part] = {};
    meta.markers += step.markers ?? 0;
    const id = `v${step.to}`;
    if (step.message && !told.includes(toldId(id))) notes.push({ id, text: step.message });
  }
  const to = todo.at(-1)!.to;
  const written = shelf({});
  saveMeta(written, meta);
  for (const [key, value] of Object.entries(written.all())) {
    // Stamped with the version of the last step, which is what stops an older build and a second run of this.
    out[key] = key === KEY.meta || key === KEY.metaSpare ? JSON.stringify({ ...meta, ended: undefined, version: to }) : value;
  }
  if (notes.length) out[KEY.notes] = JSON.stringify(notes);
  return out;
}

/** Steps are waiting: writing the progress as it stands would mark it as upgraded when it is not. */
const pending = (storage: StorageLike, steps: readonly UpgradeStep[]): boolean => {
  if (!steps.length) return false;
  try {
    const bundle: Bundle = {};
    for (const k of [KEY.meta, KEY.metaSpare]) {
      const v = storage.getItem(k);
      if (v !== null) bundle[k] = v;
    }
    return due(versionOf(bundle), steps).length > 0;
  } catch {
    return false;
  }
};

/** The keys an upgrade changes, as they were and as they are to be. Null is a key that is not there. */
interface Journal { was: Record<string, string | null>; set: Record<string, string | null> }

/** Removals first, so that a run being closed is gone before the career says that the step is done. */
function write(storage: StorageLike, to: Journal['set']): void {
  for (const [k, v] of Object.entries(to)) if (v === null) storage.removeItem(k);
  for (const [k, v] of Object.entries(to)) if (v !== null) storage.setItem(k, v);
}

/**
 * Finishes an upgrade that was cut off. False when it still cannot be. One that something else has written over since
 * is forgotten, and the steps run again from what is there.
 */
function finishUpgrade(storage: StorageLike): boolean {
  try {
    const raw = storage.getItem(KEY.upgrading);
    if (raw === null) return true;
    const { was, set } = obj(parse(raw)) as Partial<Journal>;
    if (was && set && Object.keys(set).every((k) => [was[k], set[k]].includes(storage.getItem(k)))) write(storage, set);
    storage.removeItem(KEY.upgrading);
    return true;
  } catch {
    return false;
  }
}

/**
 * Upgrades what is stored, keeping a copy of how it was. All of it or none: what is to be written is noted first, so
 * that a start cut off half way is finished at the next one. False when it could not be done, for lack of room: then
 * the progress is left as it was, and `guard` lets nothing write over it.
 */
export function upgradeStored(storage: StorageLike, steps: readonly UpgradeStep[] = STEPS): boolean {
  if (!finishUpgrade(storage)) return false;
  if (!steps.length || newerStored(storage)) return true;
  try {
    const before: Bundle = {};
    for (const k of PROGRESS) {
      const v = storage.getItem(k);
      if (v !== null) before[k] = v;
    }
    const after = upgrade(before, steps);
    if (after === before) return true;
    // The copy first, and never over an earlier one.
    const copy = copyKey(versionOf(before));
    if (storage.getItem(copy) === null) storage.setItem(copy, JSON.stringify(before));
    const journal: Journal = { was: {}, set: {} };
    for (const k of PROGRESS) {
      if (after[k] === before[k]) continue;
      journal.was[k] = before[k] ?? null;
      journal.set[k] = after[k] ?? null;
    }
    storage.setItem(KEY.upgrading, JSON.stringify(journal));
    try {
      write(storage, journal.set);
    } catch (err) {
      // Put back as it was. If even that fails, the note stays and the next start finishes the job.
      write(storage, journal.was);
      storage.removeItem(KEY.upgrading);
      throw err;
    }
    storage.removeItem(KEY.upgrading);
    return true;
  } catch {
    return false;
  }
}

/** What there is to tell the player that they have not closed yet. */
export function pendingNotes(storage: StorageLike): Note[] {
  try {
    const told = readLearned(storage.getItem(KEY.learned));
    return readNotes(storage.getItem(KEY.notes)).filter((n) => !told.includes(toldId(n.id)));
  } catch {
    return [];
  }
}
/** The player has read these and closed them: once for the career, since what was closed travels with it. */
export function closeNotes(storage: StorageLike, ids: readonly string[]): void {
  try {
    const told = readLearned(storage.getItem(KEY.learned));
    storage.setItem(KEY.learned, JSON.stringify([...new Set([...told, ...ids.map(toldId)])]));
    const left = readNotes(storage.getItem(KEY.notes)).filter((n) => !ids.includes(n.id));
    if (left.length) storage.setItem(KEY.notes, JSON.stringify(left));
    else storage.removeItem(KEY.notes);
  } catch { /* shown again next time */ }
}

/** How a device is set up, which any version may write. Every other `deadhand.` key is progress. */
const DEVICE: readonly string[] = ['deadhand.settings', 'deadhand.controls', 'deadhand.access', 'deadhand.hints', 'deadhand.probe'];

/**
 * The same storage, taking no change to progress that a newer version wrote. Asked at every write, since another tab
 * can upgrade the save in the middle of this one's run.
 */
export function guard(storage: Storage, steps: readonly UpgradeStep[] = STEPS): Storage {
  const shut = (): boolean => newerStored(storage) || storage.getItem(KEY.upgrading) !== null || pending(storage, steps);
  const may = (key: string): boolean => !key.startsWith('deadhand.') || DEVICE.includes(key) || !shut();
  return {
    get length() { return storage.length; },
    key: (i) => storage.key(i),
    getItem: (k) => storage.getItem(k),
    setItem: (k, v) => { if (may(k)) storage.setItem(k, v); },
    removeItem: (k) => { if (may(k)) storage.removeItem(k); },
    clear: () => { if (!shut()) storage.clear(); },
  };
}
