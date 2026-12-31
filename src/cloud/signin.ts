// Signing in by Puter's own window, without Puter's library. For a page like ours the library does no more than this
// (puter-js/src/modules/Auth.js `#signInWithPopup`), and the rest of it is a socket, its own requests, its own
// dialogs and some 200 KB.
//
// The exchange, from Puter's source (src/gui/src/initgui.js and util/popupAuth.js):
//   we open   https://puter.com/action/sign-in?embedded_in_popup=true&msg_id=ID
//   it asks   { msg: 'requestOrigin' }, only when it got no referrer; we answer { msg: 'originResponse' }
//   it sends  { msg: 'puter.token', msg_id: ID, success, token } to this window, its opener, and closes
// A visitor with no account there is shown the sign-up form. A temporary account is made only for a page that asks
// with `attempt_temp_user_creation`, which this one never does.
//
// `signIn` opens the window before it waits for anything, so it must be called straight from the tap's handler: with an
// `await` first, Safari and iOS take the window for one nobody asked for. Nothing has to be loaded at the tap, so a
// screen only has to have this module in hand before it shows the button as ready.
//
// Not settled by the source, only by real devices:
//   An iPhone home-screen app. The answer needs the sign-in window to have this page as its `opener`, and iOS is known
//   to open other sites apart from a home-screen app. If it does, nothing comes back: the player sees the window close
//   (`closed`) or nothing at all (`timed-out`), and the screen should offer the code from "Move your save".
//   Google sign-in leaves puter.com and returns. Puter's source carries the opener's address through that trip; whether
//   every browser keeps the opener itself is for a real sign-in to show.

import { APP_ID, forgetAll, keepSignIn, token } from './session';

export type SignInResult = 'signed-in' | 'closed' | 'blocked' | 'timed-out' | 'unavailable';

const GUI = 'https://puter.com';
/** Long enough to make an account and confirm an email. */
export const SIGN_IN_MS = 5 * 60_000;
const POLL_MS = 200;
/** A window that sends its answer and closes at once can be seen closed before the answer is read. */
const GRACE_MS = 1000;

export interface SignInOptions {
  app?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

let pending: { result: Promise<SignInResult>; popup: Window; end(r: SignInResult): void } | null = null;

/** Only where a window could come back with an answer. */
function possible(app: string): boolean {
  return !!app && navigator.onLine !== false
    // A page opened from a file, or sandboxed without an origin, has no address to answer.
    && /^https?:$/.test(location.protocol) && location.origin !== 'null'
    && typeof crypto.randomUUID === 'function';
}

/** Call it from a tap. Always settles, and never rejects. */
export function signIn(o: SignInOptions = {}): Promise<SignInResult> {
  // A second tap goes back to the window already open.
  if (pending) {
    pending.popup.focus();
    return pending.result;
  }
  if (!possible(o.app ?? APP_ID)) return Promise.resolve('unavailable');
  if (o.signal?.aborted) return Promise.resolve('closed');
  const id = crypto.randomUUID();
  let popup: Window | null = null;
  try {
    // `request_auth`: let the player choose the account, even one this site was signed in to before.
    popup = window.open(
      `${GUI}/action/sign-in?embedded_in_popup=true&msg_id=${id}&request_auth=true`,
      `deadhand-sign-in-${id}`,
      'width=600,height=700',
    );
  } catch { /* refused outright */ }
  if (!popup) return Promise.resolve('blocked');
  const opened = popup;

  let done!: (r: SignInResult) => void;
  const result = new Promise<SignInResult>((resolve) => { done = resolve; });
  let shut = 0;
  const end = (r: SignInResult): void => {
    if (pending?.result !== result) return;
    pending = null;
    clearTimeout(timer);
    clearInterval(watch);
    window.removeEventListener('message', hear);
    o.signal?.removeEventListener('abort', cancel);
    try { opened.close(); } catch { /* gone already */ }
    done(r);
  };
  const hear = (e: MessageEvent): void => {
    // Puter's address and our own window, both: neither alone says who is speaking.
    if (e.origin !== GUI || e.source !== opened) return;
    const data = e.data as { msg?: unknown; msg_id?: unknown; success?: unknown; token?: unknown } | null;
    if (data?.msg === 'requestOrigin') opened.postMessage({ msg: 'originResponse' }, GUI);
    if (data?.msg !== 'puter.token' || data.msg_id !== id) return;
    if (data.success && typeof data.token === 'string' && data.token) {
      keepSignIn(data.token);
      end('signed-in');
    } else {
      end('closed');
    }
  };
  const cancel = (): void => end('closed');
  const timer = setTimeout(() => end('timed-out'), o.timeoutMs ?? SIGN_IN_MS);
  const watch = setInterval(() => {
    if (!opened.closed) shut = 0;
    else if (!shut) shut = Date.now();
    else if (Date.now() - shut >= GRACE_MS) end('closed');
  }, POLL_MS);
  window.addEventListener('message', hear);
  o.signal?.addEventListener('abort', cancel);
  pending = { result, popup: opened, end };
  return result;
}

/** Ends a sign-in under way, as `closed`. */
export function cancelSignIn(): void {
  pending?.end('closed');
}

/** Forgets the token on this device. Nothing is sent, and the player stays signed in at Puter itself. */
export function signOut(): void {
  cancelSignIn();
  forgetAll();
}

/** Whether there is a token. Whether it is still good, only Puter can say. */
export function signedIn(): boolean {
  return token() !== null;
}
