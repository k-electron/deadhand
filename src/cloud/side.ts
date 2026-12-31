// One copy of the progress, as the loaders read it: what the device holds, what the cloud holds, or what both once held.
import { shelf, type Bundle } from '../run/bundle';
import { KEY, loadMeta, loadRun, saveMeta, saveRun } from '../run/save';
import { readLearned, readNotes, type Note } from '../run/upgrade';
import type { MetaState, RunState } from '../shared/types';
import { hash } from './doc';

export interface Side {
  meta: MetaState;
  run: RunState | null;
  /** The saved screen of that run, as stored. */
  screen: string | null;
  learned: string[];
  notes: Note[];
  /** When it last changed, by the clock of the device that changed it. Only ever settles which of two choices is later. */
  at: number;
}

/** JSON with every object's keys in order, so that equal things read the same. */
export function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (typeof v !== 'object' || v === null) return JSON.stringify(v) ?? 'null';
  const keys = Object.keys(v).filter((k) => (v as Record<string, unknown>)[k] !== undefined).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(',')}}`;
}

export function sideOf(bundle: Bundle, at: number): Side {
  const storage = shelf(bundle);
  const run = loadRun(storage);
  // Saved before runs had ids: one is made from what never changes about it, so that two copies of it get the same.
  if (run && !run.id) run.id = `old${hash(stable([run.seed, run.character, run.deckId, run.stake, run.daily, run.weekly]))}`;
  return {
    meta: loadMeta(storage),
    run,
    screen: run ? bundle[KEY.screen] ?? null : null,
    learned: readLearned(bundle[KEY.learned]),
    notes: readNotes(bundle[KEY.notes]),
    at,
  };
}

/** The strings to store for this side. `cloud` leaves out what is about one device alone. */
export function bundleOf(side: Side, version: number, cloud = false): Bundle {
  const out = shelf({});
  saveMeta(out, side.meta);
  const written = out.all();
  delete written[KEY.metaSpare];
  // The reader takes the fields from `meta`, so the second copy is weight the cloud need not carry.
  if (cloud) delete written[KEY.career];
  const { codex: _, ended: __, ...meta } = side.meta;
  written[KEY.meta] = JSON.stringify({ ...meta, version });
  if (side.run) {
    const run = shelf({});
    saveRun(run, side.run);
    written[KEY.run] = run.getItem(KEY.run)!;
    if (side.screen !== null) written[KEY.screen] = side.screen;
  }
  if (side.learned.length) written[KEY.learned] = JSON.stringify(side.learned);
  const notes = side.notes.filter((n) => !(cloud && n.local) && !side.learned.includes(`note:${n.id}`));
  if (notes.length) written[KEY.notes] = JSON.stringify(notes);
  return written;
}

const sorted = <T>(xs: readonly T[] | undefined): T[] => [...(xs ?? [])].sort();
const parsed = (raw: string | null): unknown => {
  try { return JSON.parse(raw ?? 'null'); } catch { return raw; }
};

/** The run and its screen, as one thing to compare. */
export const runKey = (side: Pick<Side, 'run' | 'screen'>): string => stable(side.run ? [side.run, parsed(side.screen)] : null);

/** What the progress amounts to. Equal for two sides that differ only in the order of a list that is a set. */
export function keyOf(side: Side): string {
  const { version: _, codex, ended, ...m } = side.meta;
  return stable({
    meta: {
      ...m,
      unlocked: sorted(m.unlocked), contracts: sorted(m.contracts), characters: sorted(m.characters), rooms: sorted(m.rooms),
      heard: sorted(m.heard), seenVices: sorted(m.seenVices),
      met: sorted(codex?.met), read: sorted(codex?.read),
      ended: [...(ended ?? [])].sort((a, b) => (a.id < b.id ? -1 : 1)),
    },
    run: runKey(side),
    learned: sorted(side.learned),
    notes: side.notes.filter((n) => !n.local && !side.learned.includes(`note:${n.id}`)).map((n) => n.id).sort(),
  });
}

/** A run that never got past its first door: replacing it loses nothing, and New Run does not book it. */
export const trivial = (run: RunState): boolean => !run.beyond && run.visited.length + run.act <= 1;

/** Nothing here that a player would miss if the cloud's took its place, once what was explained and met is joined. */
export const little = (side: Side): boolean =>
  side.meta.runs === 0 && side.meta.wins === 0 && !Object.keys(side.meta.perks).length && !side.meta.rooms.length
  && (!side.run || trivial(side.run));

/** What a screen shows of one side when asking which to keep. */
export interface Summary {
  runs: number;
  wins: number;
  markers: number;
  run: { character: string; act: number; rooms: number } | null;
  /** When last played, in epoch milliseconds; 0 when nothing says. */
  at: number;
}

export const summary = (side: Side): Summary => ({
  runs: side.meta.runs,
  wins: side.meta.wins,
  markers: side.meta.markers,
  run: side.run ? { character: side.run.character, act: side.run.act, rooms: side.run.stats.roomsCleared } : null,
  at: side.at || side.meta.history[0]?.at || 0,
});
