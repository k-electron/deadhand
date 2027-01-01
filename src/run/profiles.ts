// Two profiles on one device. Profile 1 is the save under the names it has always had, so nothing is converted and a
// build from before profiles goes on with it. Profile 2 is the same names under `deadhand2.`, which such a build neither
// reads nor erases. The game asks for `deadhand.meta` either way: a view of the storage does the rest. docs/PROFILES.md.
import type { GameController } from '../game/contracts';
import type { CharacterId } from '../shared/types';
import { readBundle, shelf } from './bundle';
import { newcomerHints, resetProgress, SHARED } from './reset';
import { finishWrites, KEY, loadMeta, loadRun, writeTogether, type Changes } from './save';
import { upgrade } from './upgrade';

export type ProfileId = 1 | 2;

const OWN = 'deadhand.';
const SECOND = 'deadhand2.';
/** The profile last switched to; in sessionStorage, the one this tab has. */
const ACTIVE = 'deadhand2.active';
/** The note of a change to both at once: see `writeBoth`. */
export const BOTH = 'deadhand2.both';

/** The name in storage under which a profile keeps `name`. */
export const nameFor = (id: ProfileId, name: string): string =>
  (id === 2 && name.startsWith(OWN) && !(name in SHARED) ? SECOND + name.slice(OWN.length) : name);

/** What a profile calls what is stored under `key`; null when that is not one of its keys. */
export function seenAs(id: ProfileId, key: string): string | null {
  if (key.startsWith(SECOND)) return id === 2 && key !== ACTIVE && key !== BOTH ? OWN + key.slice(SECOND.length) : null;
  return nameFor(id, key) === key ? key : null;
}

// ---------- A view of the storage ----------

export interface ProfileStorage extends Storage {
  readonly profile: ProfileId;
  readonly base: Storage;
}

export function profileView(base: Storage, profile: ProfileId): ProfileStorage {
  const names = (): string[] => {
    const out: string[] = [];
    for (let i = 0; i < base.length; i++) {
      const name = seenAs(profile, base.key(i)!);
      if (name !== null) out.push(name);
    }
    return out;
  };
  /** Null for a name of Profile 2's own, which no view takes. */
  const at = (name: string): string | null => (name.startsWith(SECOND) ? null : nameFor(profile, name));
  return {
    profile, base,
    get length() { return names().length; },
    key: (i) => names()[i] ?? null,
    getItem: (k) => { const n = at(k); return n === null ? null : base.getItem(n); },
    setItem: (k, v) => { const n = at(k); if (n !== null) base.setItem(n, v); },
    removeItem: (k) => { const n = at(k); if (n !== null) base.removeItem(n); },
    // What is shared, and what is not the game's, stays.
    clear: () => { for (const k of names()) if (k.startsWith(OWN) && !(k in SHARED)) base.removeItem(nameFor(profile, k)); },
  };
}

/** For a storage that is no view, Profile 1 and itself. */
export const profileOf = (storage: object): ProfileId => (storage as Partial<ProfileStorage>).profile ?? 1;
export const baseOf = (storage: Storage): Storage => (storage as Partial<ProfileStorage>).base ?? storage;

// ---------- Which one is open ----------

const quietly = <T>(f: () => T): T | null => {
  try { return f(); } catch { return null; }
};

/**
 * This tab's profile: its own note, so that a reload stays where it was, or else the last one switched to. Anything
 * missing or unreadable is Profile 1. The note is written, so that a switch in another tab does not move this one.
 */
export function readProfile(base: Storage, tab: Storage | null): ProfileId {
  const id: ProfileId = (quietly(() => tab!.getItem(ACTIVE)) ?? quietly(() => base.getItem(ACTIVE))) === '2' ? 2 : 1;
  quietly(() => tab!.setItem(ACTIVE, String(id)));
  return id;
}

/** Notes the profile for the next load. False, and nothing changed, when it cannot be stored. */
export function keepProfile(base: Storage, tab: Storage | null, id: ProfileId): boolean {
  let was: string | null;
  try {
    was = base.getItem(ACTIVE);
    base.setItem(ACTIVE, String(id));
  } catch {
    return false;
  }
  try {
    // A tab with no storage of its own goes by the shared note, which is written.
    tab?.setItem(ACTIVE, String(id));
    return true;
  } catch {
    quietly(() => (was === null ? base.removeItem(ACTIVE) : base.setItem(ACTIVE, was)));
    return false;
  }
}

// ---------- Either profile, open or not ----------

export interface ProfileSummary {
  /**
   * `empty`: nobody has played it. `newer`: saved by a newer version, and nothing else is told. `unreadable`: damaged,
   * and the numbers are only what opening it would find.
   */
  state: 'empty' | 'ok' | 'newer' | 'unreadable';
  runs: number;
  wins: number;
  markers: number;
  characters: number;
  /** The run waiting. */
  run: { character: CharacterId; act: number; rooms: number } | null;
  /** Epoch milliseconds; null when nothing stored says. */
  lastPlayed: number | null;
}

const NOTHING: ProfileSummary = { state: 'empty', runs: 0, wins: 0, markers: 0, characters: 0, run: null, lastPlayed: null };

/** There is something here a player would miss, or that cannot be told. A blank save, as the lesson leaves one, is not. */
export const inUse = (s: ProfileSummary): boolean =>
  s.state === 'newer' || s.state === 'unreadable' || s.runs > 0 || s.wins > 0 || s.markers > 0 || s.run !== null;

/** Changes nothing stored: a change cut off, and an upgrade that is due, are made in a copy held in memory. */
export function summarise(base: Storage, id: ProfileId): ProfileSummary {
  try {
    const view = profileView(base, id);
    const copy = shelf({});
    for (let i = 0; i < view.length; i++) {
      const k = view.key(i)!;
      if (k.startsWith(OWN)) copy.setItem(k, view.getItem(k)!);
    }
    finishWrites(copy);
    const bundle = copy.all();
    const reading = readBundle(bundle);
    if (reading.state === 'empty') return NOTHING;
    if (reading.state === 'newer') return { ...NOTHING, state: 'newer' };
    const upgraded = shelf(upgrade(bundle));
    const meta = loadMeta(upgraded);
    const run = loadRun(upgraded);
    const at = Math.max(Number(bundle[KEY.played]) || 0, ...meta.history.map((r) => r.at ?? 0));
    return {
      state: reading.state === 'damaged' && reading.part === 'career' ? 'unreadable' : 'ok',
      runs: meta.runs, wins: meta.wins, markers: meta.markers, characters: meta.characters.length,
      run: run && { character: run.character, act: run.act, rooms: run.stats.roomsCleared },
      lastPlayed: at || null,
    };
  } catch {
    return { ...NOTHING, state: 'unreadable' };
  }
}

/**
 * `resetProgress` for one profile, open or not: the other is not written. What was said about cloud save on this device
 * stays while the other is in use, since then the player is not someone new.
 */
export function resetProfile(base: Storage, profile: ProfileId, id: string, signedIn = false): void {
  const another = inUse(summarise(base, profile === 1 ? 2 : 1));
  resetProgress(profileView(base, profile), id, signedIn, another);
}

/** Finishes whatever was cut off, in either profile or across both. */
const finishAll = (base: Storage): boolean =>
  [finishWrites(base), finishWrites(profileView(base, 2)), finishWrites(base, BOTH)].every(Boolean);

/**
 * Finishes whatever was cut off that a write through this view could spoil: its own change, and one to both. Without
 * the second, a write over half of a "Keep both" has the next start take the rest back.
 */
export function finishCut(storage: Storage): void {
  finishWrites(storage);
  finishWrites(baseOf(storage), BOTH);
}

/**
 * Changes both profiles, all of it or none, each said in the profile's own `deadhand.` names. Throws when it could not be
 * done, and then nothing is changed. A build from before profiles leaves the note of it alone.
 */
export function writeBoth(base: Storage, first: Changes, second: Changes): void {
  if (!finishAll(base)) throw new Error('an earlier change could not be finished');
  const all: Changes = { ...first };
  for (const [k, v] of Object.entries(second)) all[nameFor(2, k)] = v;
  writeTogether(base, all, BOTH);
}

// ---------- This page ----------

export interface Device {
  /** localStorage, or what stands in for it. */
  base: Storage;
  /** sessionStorage, if there is one. */
  tab: Storage | null;
  /** False when nothing stored outlives the page. */
  lasts: boolean;
  /** False when a load would end on the browser's error page: offline, with no offline copy. */
  loadable(): boolean;
  reload(): void;
}

let device: Device | null = null;
let open: ProfileId = 1;

/** Once, before anything reads progress. Returns the storage the game is to use. */
export function openProfiles(d: Device): ProfileStorage {
  device = d;
  open = readProfile(d.base, d.tab);
  finishAll(d.base);
  const view = profileView(d.base, open);
  // A new Profile 2 takes over whether hints are on.
  if (open === 2) {
    quietly(() => {
      const hints = view.getItem('deadhand.hints') === null ? newcomerHints(d.base.getItem('deadhand.hints')) : null;
      if (hints !== null) view.setItem('deadhand.hints', hints);
    });
  }
  return view;
}

export const activeProfile = (): ProfileId => open;
/** To read what is stored for either. */
export const profileStorage = (id: ProfileId): ProfileStorage => profileView(device!.base, id);
export const profileSummary = (id: ProfileId): ProfileSummary => summarise(device!.base, id);

export type SwitchRefusal = 'not-title' | 'not-saving' | 'offline';

/** Notes the choice and loads the page again, so that nothing of one profile is in memory when the other opens. */
export function switchProfile(id: ProfileId, game: Pick<GameController, 'screen' | 'practice'>): SwitchRefusal | null {
  if (game.screen.peek().id !== 'title' || game.practice.peek()) return 'not-title';
  if (id === open) return null;
  if (!device!.loadable()) return 'offline';
  if (!device!.lasts || !keepProfile(device!.base, device!.tab, id)) return 'not-saving';
  device!.reload();
  return null;
}
