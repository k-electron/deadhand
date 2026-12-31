// The index of the Puter half of cloud saves, for screens to load when they need it:
//   const cloud = await import('../cloud/puterIndex');
// Loading it sends nothing. Do not load it at the tap that signs in: have it in hand first, then call `signIn` from the
// handler with nothing awaited before it.

export * from './store';
export { puterStore, type PuterOptions } from './puter';
export { signIn, cancelSignIn, signOut, signedIn, type SignInResult, type SignInOptions } from './signin';
export { launched, type Launch } from './launch';

import { APP_ID } from './session';

/** False in a build with no app id: show nothing of cloud saves. */
export const available: boolean = APP_ID !== '';
