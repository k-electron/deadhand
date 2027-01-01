// When cloud save is put to the player, and in what words. Pure, so that each rule can be tested by itself.
// Nothing here may say more than is true of everyone who reads it.
import { contractById } from '../../run/contracts';

/**
 * Whether an iPhone or iPad home-screen app is asked to sign in, as everyone else is. It is: signing in from the home
 * screen has been seen to work on a real iPhone. If false, such an app keeps the usual Play, no card shows, and the quiet
 * button leads to the sheet.
 */
export const ON_IOS_APP = true;

export interface Here {
  /** False when the browser keeps nothing. */
  lasts: boolean;
  /** The save here is from a newer version. */
  outdated: boolean;
  /** Opened inside Puter, where the player is signed in already. */
  inPuter: boolean;
  /** Cloud save is on. */
  on: boolean;
  signedIn: boolean;
  /** Puter has said the session is over. */
  signedOut: boolean;
  /** Anything of the player's own is stored here. */
  saved: boolean;
  /** Has chosen this device before, or turned cloud save off. */
  chose: boolean;
}

/** `new`: no answer yet. `local`: a save here and cloud save off. `signed-out`: on, but the session has ended. */
export type Standing = 'new' | 'local' | 'signed-out' | 'none';

export function standing(h: Here): Standing {
  if (!h.lasts || h.outdated || h.inPuter) return 'none';
  if (h.on) return h.signedIn && !h.signedOut ? 'none' : 'signed-out';
  return h.saved || h.chose || h.signedIn ? 'local' : 'new';
}

export interface Career {
  runs: number;
  wins: number;
  markers: number;
  rooms: readonly string[];
  perks: Record<string, number>;
  contracts: readonly string[];
}

/** A word met in the Codex, or the tutorial, is not a save worth a warning. */
export const anything = (meta: Career, savedRun: boolean): boolean =>
  savedRun || meta.runs > 0 || meta.markers > 0 || meta.rooms.length > 0 || meta.contracts.length > 0
  || Object.values(meta.perks).some((n) => n > 0);

/** What the title's first button is for someone with no answer yet. `fallback`: the usual Play, at once. */
export type Opening = 'wait' | 'ready' | 'signing' | 'fallback';

export function opening(o: { ready: boolean; broken: boolean; signing: boolean; tried: string | null }): Opening {
  if (o.signing) return 'signing';
  // A closed window is a change of mind: back to the same choice.
  if (o.broken || (o.tried !== null && o.tried !== 'closed')) return 'fallback';
  return o.ready ? 'ready' : 'wait';
}

/** What a run that has just ended gave for the first time, if anything. */
export type Moment = 'character' | 'win' | 'run';

export function goodMoment(o: { runs: number; wins: number; won: boolean; climb: boolean; done: readonly string[] }): Moment | null {
  if (o.done.some((id) => contractById(id)?.reward.startsWith('character:'))) return 'character';
  // The climb past the House is the same run: it is not a first anything.
  if (o.climb) return null;
  if (o.won && o.wins === 1) return 'win';
  return o.runs === 1 ? 'run' : null;
}

const count = (n: number, what: string): string => `${n} ${what}${n === 1 ? '' : 's'}`;
const joined = (parts: readonly string[]): string =>
  (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)!}`);

export interface Counts { runs: number; wins: number; markers: number; savedRun: boolean }

const career = (n: Counts): string[] =>
  [...(n.runs ? [count(n.runs, 'run')] : []), ...(n.wins ? [count(n.wins, 'win')] : []), ...(n.markers ? [count(n.markers, 'marker')] : [])];
const single = (parts: readonly string[]): boolean => parts.length === 1 && parts[0]!.startsWith('1 ');

export const COMPANY = 'Free and optional. It uses your account at Puter, a separate company.';
export const CLEARED = 'A browser can clear saved games, for example when you clear site data, or in Safari after a while without playing.';

/** For a home-screen app, whose save goes with it. */
export const CLEARED_APP = 'Removing this app from your home screen can take your saved game with it.';

export interface Card { lead: string; more: string; action: string }

/**
 * The title's card. `off`: there is a copy in the cloud from before, so "only here" is true of what is new alone.
 * `kept`: when the other profile is in use, `both`, or its number where the open one holds nothing.
 */
export function cardWords(kind: 'local' | 'off' | 'signed-out', n: Counts, cleared = CLEARED, kept?: 'both' | 1 | 2): Card {
  const parts = career(n);
  // Of both profiles, one's numbers would mislead.
  const has = parts.length && kept !== 'both' ? joined(parts) : '';
  if (kind === 'signed-out') {
    return {
      lead: 'Sign in again to keep saving to the cloud.',
      more: `${has ? `You have ${has}. ` : ''}Until you sign in, new progress is kept only on this device.`,
      action: 'Sign in again',
    };
  }
  if (kind === 'off') {
    return {
      lead: `Cloud save is off, so new progress${kept === 'both' ? ' in both profiles' : ''} is kept only on this device.`,
      more: has ? `You have ${has} here. ${cleared}` : cleared,
      action: 'Move to the cloud',
    };
  }
  const lead = kept ? `${kept === 'both' ? 'Both profiles are' : `Profile ${kept} is`} kept only on this device.`
    : has ? `${has} ${single(parts) ? 'is' : 'are'} kept only on this device.`
    : `Your ${n.savedRun ? 'run' : 'progress'} is kept only on this device.`;
  return { lead, more: cleared, action: 'Move to the cloud' };
}

/** The end screen's card, under the good news. */
export function endWords(n: { wins: number; markers: number; characters: number; off: boolean }): Card {
  const parts = [
    ...(n.wins ? [count(n.wins, 'win')] : []), ...(n.markers ? [count(n.markers, 'marker')] : []),
    ...(n.characters > 1 ? [count(n.characters, 'character')] : []),
  ];
  const they = single(parts) ? 'it lives' : 'they live';
  const has = parts.length ? `You have ${joined(parts)}. ` : 'Your first run is done. ';
  const where = n.off ? 'Cloud save is off, so anything new stays only on this device.'
    : parts.length ? `Right now ${they} only on this device.` : 'Right now your progress lives only on this device.';
  return { lead: has + where, more: COMPANY, action: 'Move to the cloud' };
}
