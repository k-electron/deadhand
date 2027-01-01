// The engine joined to this game, and what the player can ask of it from the screens.
import { signal } from '@preact/signals';
import { connect, LEASE_KEY, STATE_KEY, type Clouds, type CloudSync } from '../../cloud';
import type { Launch } from '../../cloud/launch';
import { watched, type Watched } from '../../cloud/peek';
import { cancelSignIn, puterStore, signedIn, signIn, signOut, type SignInResult } from '../../cloud/puterIndex';
import { device } from '../../game/input';
import { profileOf, profileView, type ProfileId } from '../../run/profiles';
import { cloudOn } from '../../run/reset';
import { otherChanged, type CloudGame } from './gate';
import { putAway } from './visit';
import { GUEST_MOMENT, SAVED_MOMENT } from './words';

/** Set when the player turned cloud saves off, so that opening from Puter does not turn them on again. */
const CHOSEN = 'deadhand.cloud';

export interface Live {
  game: CloudGame;
  /** The open profile's view of `base`. */
  storage: Storage;
  base: Storage;
  lasts: boolean;
  /** The open profile's engine and store, and the engine of the other. */
  sync: CloudSync;
  store: Watched;
  other: CloudSync;
  clouds: Clouds;
}

export let live: Live | null = null;
export const refused = signal<'elsewhere' | 'other-app' | null>(null);
/** Puter's window is open. */
export const signing = signal(false);
/** How the last sign-in ended, unless it worked. `pad`: the browser would not open a window for a controller. */
export const tried = signal<Exclude<SignInResult, 'signed-in'> | 'pad' | null>(null);
/** The player just pressed sign in or sync: a question that comes of it may be put up at once. */
export const wanted = signal(false);
/** What to say now that a sign-in has ended in a copy; null the rest of the time. */
export const moment = signal<string | null>(null);
/** A sign-in the player asked for that has not yet ended in a copy. */
let awaiting = false;

/** The player has turned away from cloud save, so the title does not put it to them again this visit. */
function turnedAway(): void {
  awaiting = false;
  moment.value = null;
  putAway.value = true;
}
/** Counts the sheet being put away, so that a question is not sprung on someone who has gone on to something else. */
let left = 0;
export function leftSheet(): void {
  left++;
  wanted.value = false;
  removal.value = '';
  tried.value = null;
}

/** Runs what the player asked for, and then says they are still waiting to see how it came out. */
async function asked(what: () => Promise<void>): Promise<void> {
  const at = left;
  wanted.value = false;
  await what();
  if (left === at) wanted.value = true;
  bump();
}
/** `tab` and `account`: why nothing was deleted, where that can be told. */
export const removal = signal<'' | 'busy' | 'done' | 'tab' | 'account' | 'failed'>('');
/** For what signals do not otherwise see, such as whether there is a token. */
export const changed = signal(0);
const bump = (): void => { changed.value++; };

let launchSeen = false;

/** Who holds the lease that lets one tab sync at a time. */
function lease(storage: Storage): { tab?: string; until?: number } | null {
  try {
    return JSON.parse(storage.getItem(LEASE_KEY) ?? 'null') as { tab?: string; until?: number } | null;
  } catch {
    return null;
  }
}

export function begin(held: { game: CloudGame; storage: Storage; base: Storage; lasts: boolean; launch: Launch }): void {
  const { game, storage, base, lasts, launch } = held;
  if (!live) {
    const profile = profileOf(storage);
    const stores: Partial<Record<ProfileId, Watched>> = {};
    // The first made for a profile is its engine's.
    const make = (id: ProfileId): Watched => {
      const store = watched(puterStore({ profile: id }));
      stores[id] ??= store;
      return store;
    };
    const random = (): string => crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    // A browser that keeps nothing has no save to copy: the engines are made and left off.
    const clouds = connect(game, { base, profile, store: make, random, otherApplied: () => { otherChanged.value++; bump(); } });
    const { open: sync, other } = clouds;
    // A page closed or reloaded in the middle of a round (leaving starts one) would leave its lease behind, and the
    // next page would be "another tab" for a minute. Only a page on its way out lets go: one merely out of sight
    // goes on with its round. Added after `connect`, so that these run once that round has taken the lease.
    let leaving = false;
    const letGo = (): void => { sync.letGo(); other.letGo(); };
    window.addEventListener('pagehide', () => { leaving = true; letGo(); });
    window.addEventListener('pageshow', () => { leaving = false; });
    document.addEventListener('visibilitychange', () => { if (document.hidden && leaving) queueMicrotask(letGo); });
    live = { game, storage, base, lasts, sync, other, clouds, store: stores[profile]! };
    sync.status.subscribe((status) => {
      if (!awaiting || status.state !== 'saved') return;
      awaiting = false;
      moment.value = sync.account.peek()?.guest ? GUEST_MOMENT : SAVED_MOMENT;
    });
  }
  if (launch.state === 'refused') refused.value = launch.reason;
  // Inside Puter the player is signed in already, so it is on unless they have turned it off.
  if (launch.state === 'taken' && !launchSeen && live.lasts) {
    launchSeen = true;
    if (!cloudOn(live.base) && chosen() !== 'off') void start(live.clouds);
  }
  bump();
}

/** On for both, Profile 1 first. */
async function start({ first, second }: Clouds): Promise<void> {
  await first.start();
  await second.start();
}

function chosen(): string | null {
  try { return live!.storage.getItem(CHOSEN); } catch { return null; }
}

function choose(off: boolean): void {
  try {
    if (off) live!.storage.setItem(CHOSEN, 'off');
    else live!.storage.removeItem(CHOSEN);
  } catch { /* it only matters inside Puter */ }
}

/** What an engine keeps about the link, of the profile's own. */
function kept(storage: Storage): { career: string; account: string; name: string } {
  try {
    const v = JSON.parse(storage.getItem(STATE_KEY) ?? 'null') as { career?: unknown; account?: unknown; name?: unknown } | null;
    const text = (x: unknown): string => (typeof x === 'string' ? x : '');
    return { career: text(v?.career), account: text(v?.account), name: text(v?.name) };
  } catch {
    return { career: '', account: '', name: '' };
  }
}

/** What the engines keep about the link, as far as the screens need it. */
export function stored(): { on: boolean; linked: boolean; account: string; name: string } {
  const one = kept(profileView(live!.base, 1));
  const two = kept(profileView(live!.base, 2));
  const mine = live!.sync === live!.clouds.first ? one : two;
  return {
    on: cloudOn(live!.base), linked: !!(one.career || two.career), account: mine.account || one.account, name: mine.name || one.name,
  };
}

export { cancelSignIn, signedIn };

export async function turnOn(): Promise<void> {
  if (!live) return;
  choose(false);
  removal.value = '';
  tried.value = null;
  awaiting = true;
  await asked(() => start(live!.clouds));
}

/**
 * Call straight from the tap: the window is opened before anything is waited for. `signed` runs once the player is
 * signed in, `settled` once the first round that follows is over.
 */
export function pressSignIn(after: { signed?(): void; settled?(): void } = {}): void {
  const answer = signIn();
  // A second press only brings the window forward.
  if (signing.peek()) return;
  const pad = device.peek() === 'pad';
  signing.value = true;
  tried.value = null;
  removal.value = '';
  void answer.then(async (r) => {
    signing.value = false;
    if (r === 'signed-in') {
      after.signed?.();
      await turnOn();
      after.settled?.();
    } else {
      tried.value = r === 'blocked' && pad ? 'pad' : r;
    }
  });
}

/** The other profile has a round: it was reset, or given a save. */
export function syncOther(): void {
  void live?.other.sync('launch');
}

export const syncNow = (): Promise<void> => asked(async () => {
  await live?.sync.sync('button');
  syncOther();
});

export function turnOff(): void {
  turnedAway();
  choose(true);
  tried.value = null;
  live?.clouds.first.stop();
  live?.clouds.second.stop();
  bump();
}

export function leave(): void {
  turnedAway();
  tried.value = null;
  signOut();
  live?.clouds.first.signedOut();
  live?.clouds.second.signedOut();
  bump();
}

export async function deleteCopy(): Promise<void> {
  if (!live || removal.peek() === 'busy') return;
  removal.value = 'busy';
  const { first, second } = live.clouds;
  const { account } = kept(profileView(live.base, 1));
  const gone = await first.remove();
  if (gone) { second.forget(account); turnedAway(); choose(true); }
  removal.value = gone ? 'done' : await whyKept();
  bump();
}

/** The engine only says that it did not delete. */
async function whyKept(): Promise<'tab' | 'account' | 'failed'> {
  const view = profileView(live!.base, 1);
  const held = lease(view);
  if (held && held.tab !== live!.clouds.first.tab && Number(held.until) > Date.now()) return 'tab';
  try {
    const { account } = kept(view);
    if (account && (await live!.store.who()).id !== account) return 'account';
  } catch { /* cannot be told */ }
  return 'failed';
}

/** An answer of "turn it off" to a question counts like the button. */
export function declined(): void {
  turnedAway();
  choose(true);
  bump();
}
