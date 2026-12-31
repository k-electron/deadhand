// The engine joined to this game, and what the player can ask of it from the screens.
import { signal } from '@preact/signals';
import { connect, LEASE_KEY, type CloudSync } from '../../cloud';
import type { Launch } from '../../cloud/launch';
import { watched, type Watched } from '../../cloud/peek';
import { cancelSignIn, puterStore, signedIn, signIn, signOut, type SignInResult } from '../../cloud/puterIndex';
import { device } from '../../game/input';
import type { CloudGame } from './gate';

/** Set when the player turned cloud saves off, so that opening from Puter does not turn them on again. */
const CHOSEN = 'deadhand.cloud';

export interface Live { game: CloudGame; storage: Storage; lasts: boolean; sync: CloudSync; store: Watched }

export let live: Live | null = null;
export const refused = signal<'elsewhere' | 'other-app' | null>(null);
/** Puter's window is open. */
export const signing = signal(false);
/** How the last sign-in ended, unless it worked. `pad`: the browser would not open a window for a controller. */
export const tried = signal<Exclude<SignInResult, 'signed-in'> | 'pad' | null>(null);
/** The player just pressed sign in or sync: a question that comes of it may be put up at once. */
export const wanted = signal(false);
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
export const removal = signal<'' | 'busy' | 'done' | 'failed'>('');
/** For what signals do not otherwise see, such as whether there is a token. */
export const changed = signal(0);
const bump = (): void => { changed.value++; };

let launchSeen = false;

export function begin(held: { game: CloudGame; storage: Storage; lasts: boolean; launch: Launch }): void {
  const { game, storage, lasts, launch } = held;
  if (!live) {
    const store = watched(puterStore());
    let tab = '';
    // The engine's first fresh id is its name for this tab, in the lease that lets one tab sync at a time.
    const random = (): string => {
      const id = crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
      tab ||= id;
      return id;
    };
    // A browser that keeps nothing has no save to copy: the engine is made and left off.
    const sync = connect(game, { storage, store, random });
    // A page closed or reloaded in the middle of a round (hiding it starts one) would leave its lease behind, and the
    // next page would be "another tab" for a minute. A page that only went out of sight takes it again as it goes on.
    // Added after `connect`, so that these run once that round has taken it.
    const letGo = (): void => {
      try {
        if ((JSON.parse(storage.getItem(LEASE_KEY) ?? 'null') as { tab?: string } | null)?.tab === tab) storage.removeItem(LEASE_KEY);
      } catch { /* it runs out by itself */ }
    };
    window.addEventListener('pagehide', letGo);
    document.addEventListener('visibilitychange', () => { if (document.hidden) queueMicrotask(letGo); });
    live = { game, storage, lasts, sync, store };
  }
  if (launch.state === 'refused') refused.value = launch.reason;
  // Inside Puter the player is signed in already, so it is on unless they have turned it off.
  if (launch.state === 'taken' && !launchSeen && live.lasts) {
    launchSeen = true;
    if (!live.sync.on && chosen() !== 'off') void live.sync.start();
  }
  bump();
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

/** What the engine keeps about the link, as far as the screens need it. */
export function stored(): { on: boolean; linked: boolean; name: string } {
  try {
    const v = JSON.parse(live!.storage.getItem('deadhand.sync') ?? 'null') as { on?: unknown; career?: unknown; name?: unknown } | null;
    return { on: !!v?.on, linked: !!v?.career, name: typeof v?.name === 'string' ? v.name : '' };
  } catch {
    return { on: false, linked: false, name: '' };
  }
}

export { cancelSignIn, signedIn };

export async function turnOn(): Promise<void> {
  if (!live) return;
  choose(false);
  removal.value = '';
  tried.value = null;
  await asked(() => live!.sync.start());
}

/** Call straight from the tap: the window is opened before anything is waited for. */
export function pressSignIn(): void {
  const answer = signIn();
  // A second press only brings the window forward.
  if (signing.peek()) return;
  const pad = device.peek() === 'pad';
  signing.value = true;
  tried.value = null;
  removal.value = '';
  void answer.then(async (r) => {
    signing.value = false;
    if (r === 'signed-in') await turnOn();
    else tried.value = r === 'blocked' && pad ? 'pad' : r;
  });
}

export const syncNow = (): Promise<void> => asked(async () => live?.sync.sync('button'));

export function turnOff(): void {
  choose(true);
  tried.value = null;
  live?.sync.stop();
  bump();
}

export function leave(): void {
  tried.value = null;
  signOut();
  live?.sync.signedOut();
  bump();
}

export async function deleteCopy(): Promise<void> {
  if (!live || removal.peek() === 'busy') return;
  removal.value = 'busy';
  const gone = await live.sync.remove();
  if (gone) choose(true);
  removal.value = gone ? 'done' : 'failed';
  bump();
}

/** An answer of "turn it off" to a question counts like the button. */
export function declined(): void {
  choose(true);
  bump();
}
