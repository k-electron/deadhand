// The one token this page may use at Puter, and nothing about how to use it. Kept apart from the rest so that the
// first load, which only has to take a token out of the address, carries no more than this.

/** The app's uid at Puter (public). Empty: the build has no cloud saves and nothing here is ever asked. */
export const APP_ID = String(import.meta.env.VITE_PUTER_APP ?? '').trim();

// Not `deadhand.` keys: those are the save, which is copied, guarded and carried to other devices.
/** localStorage: what signing in gave, until signing out. */
const KEPT = 'puter.deadhand.token';
/** sessionStorage: what Puter opened this window with, so that a reload of it still has it. */
const LAUNCH = 'puter.deadhand.launch';

let launch: string | null = null;
/** For a browser that will not store anything. */
let memory: string | null = null;

/** Storage that is blocked or full is as good as empty. */
function quietly<T>(what: () => T): T | null {
  try {
    return what();
  } catch {
    return null;
  }
}

/** Puter's own launch comes first: it names whoever is signed in there now. */
export function token(): string | null {
  return launch ?? memory ?? quietly(() => localStorage.getItem(KEPT));
}

export function keepLaunch(t: string): void {
  launch = t;
  quietly(() => sessionStorage.setItem(LAUNCH, t));
}

/** The token of the launch this window was reloaded from, if it had one. */
export function restoreLaunch(): boolean {
  launch = quietly(() => sessionStorage.getItem(LAUNCH));
  return launch !== null;
}

function dropLaunch(): void {
  launch = null;
  quietly(() => sessionStorage.removeItem(LAUNCH));
}

/** Signing in is the newer word on who the player is. */
export function keepSignIn(t: string): void {
  dropLaunch();
  memory = null;
  if (quietly(() => (localStorage.setItem(KEPT, t), true)) === null) memory = t;
}

/** Puter says this one is no longer good. One that has arrived since is left alone. */
export function forgetToken(t: string): void {
  if (launch === t) dropLaunch();
  if (memory === t) memory = null;
  if (quietly(() => localStorage.getItem(KEPT)) === t) quietly(() => localStorage.removeItem(KEPT));
}

export function forgetAll(): void {
  dropLaunch();
  memory = null;
  quietly(() => localStorage.removeItem(KEPT));
}
