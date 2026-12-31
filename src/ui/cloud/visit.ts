// What has been said about cloud save since the game was loaded, and the one answer remembered on the device. In the
// first load of a build with an app id, since the title has to know before anything else is fetched.
import { signal } from '@preact/signals';

/** "Not now": no card again until the game is loaded again. */
export const notNow = /*#__PURE__*/ signal(false);
/** The title's card is finished with for this visit: put away, or the title has been left once. */
export const putAway = /*#__PURE__*/ signal(false);
/** Something of cloud save has been offered, so "Add to home screen" is not also put forward. */
export const offered = /*#__PURE__*/ signal(false);
/** The question has been put before a run once, which is enough. */
export const asked = /*#__PURE__*/ signal(false);
/** The rest of cloud save did not arrive in time, and the usual Play took its place. It stays. */
export const slow = /*#__PURE__*/ signal(false);
/** Just signed in from the first button, and waiting to see whether a save comes down. */
export const arriving = /*#__PURE__*/ signal(false);

// Not a `deadhand.` key: it is not progress, is not copied to the cloud and does not travel with a code.
const CHOICE = 'puter.deadhand.choice';
/** Moves when the answer is written, for whoever is drawn from it. */
export const chosen = /*#__PURE__*/ signal(0);

export function choseDevice(storage: Storage): boolean {
  void chosen.value;
  try { return storage.getItem(CHOICE) === 'device'; } catch { return false; }
}

export function chooseDevice(storage: Storage): void {
  try { storage.setItem(CHOICE, 'device'); } catch { /* asked again next time */ }
  putAway.value = true;
  chosen.value++;
}
