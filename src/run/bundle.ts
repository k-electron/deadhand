// The stored strings of one career taken together, wherever they came from, and what they amount to.
import type { MetaState, RunState } from '../shared/types';
import { KEY, loadMeta, loadRun, META_VERSION, RUN_VERSION, versionIn, type StorageLike } from './save';

/** Stored strings by their key. */
export type Bundle = Record<string, string>;

/** A storage held in memory, so that a bundle can be read with the same functions as the real one. */
export function shelf(bundle: Bundle): StorageLike & { all(): Bundle } {
  const m = new Map(Object.entries(bundle));
  return {
    getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k),
    all: () => Object.fromEntries(m),
  };
}

export type Reading =
  /** Nobody has played: no career and no run. */
  | { state: 'empty' }
  | { state: 'ok'; meta: MetaState; run: RunState | null }
  /** Written by a newer build. Nothing in it may be read as this build's, or replaced. */
  | { state: 'newer' }
  /** Something is there and cannot be read. `run` leaves the career sound; `career` does not. */
  | { state: 'damaged'; part: 'career' | 'run' };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const parsed = (raw: string): Record<string, unknown> | null => {
  try {
    const v: unknown = JSON.parse(raw);
    return isObject(v) ? v : null;
  } catch {
    return null;
  }
};
const listed = (raw: string): boolean => {
  try { return Array.isArray(JSON.parse(raw)); } catch { return false; }
};
/** A career that was written whole. */
const soundMeta = (raw: string | undefined): boolean => {
  const version = raw === undefined ? undefined : parsed(raw)?.version;
  return typeof version === 'number' && version >= 1;
};

/**
 * Reads a bundle without guessing: a copy cut short is `damaged`, never a blank career. Takes anything, such as what a
 * download parsed to, and never throws. loadMeta and loadRun, which make do with what they find, are for this device.
 */
export function readBundle(bundle: unknown): Reading {
  if (!isObject(bundle)) return { state: 'damaged', part: 'career' };
  const entries = Object.values(KEY).flatMap((k) => (bundle[k] === undefined ? [] : [[k, bundle[k]] as const]));
  const strings = Object.fromEntries(entries.filter((e): e is readonly [typeof e[0], string] => typeof e[1] === 'string'));
  // Asked first: a newer shape must not be called damaged.
  if (versionIn(strings[KEY.meta]) > META_VERSION || versionIn(strings[KEY.metaSpare]) > META_VERSION
    || versionIn(strings[KEY.run]) > RUN_VERSION || versionIn(strings[KEY.runSpare]) > RUN_VERSION) return { state: 'newer' };
  if (entries.some((e) => typeof e[1] !== 'string')) return { state: 'damaged', part: 'career' };

  const meta = strings[KEY.meta];
  const written = [KEY.metaSpare, KEY.career, KEY.codex].some((k) => strings[k] !== undefined);
  // The spare stands in for a career that is there and cannot be read, as it does in loadMeta, and only then.
  if (meta === undefined ? written : !soundMeta(meta) && !soundMeta(strings[KEY.metaSpare])) return { state: 'damaged', part: 'career' };
  if ([KEY.career, KEY.codex].some((k) => strings[k] !== undefined && !parsed(strings[k]!))) return { state: 'damaged', part: 'career' };
  if (strings[KEY.ended] !== undefined && !listed(strings[KEY.ended]!)) return { state: 'damaged', part: 'career' };
  const hasRun = strings[KEY.run] !== undefined;
  if (meta === undefined && !hasRun) return { state: 'empty' };

  const storage = shelf(strings);
  const run = hasRun ? loadRun(storage) : null;
  if (hasRun && !run) return { state: 'damaged', part: 'run' };
  if (strings[KEY.screen] !== undefined && !parsed(strings[KEY.screen]!)) return { state: 'damaged', part: 'run' };
  return { state: 'ok', meta: loadMeta(storage), run };
}
