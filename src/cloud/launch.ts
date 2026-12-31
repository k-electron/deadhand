// Puter opening the game, in a window of its desktop or a tab of its own. It says who the player is by handing the
// page a token, which is taken out of the address at once. This is in the first load, so it stays small and imports
// nothing of the game.
//
// From Puter's source (src/gui/src/helpers/launchApp.js, appLaunchUrl.js, appTabLaunch.js, UI/UIWindow.js):
//   In a desktop window: a frame of puter.com (or desktop.puter.com), with `?puter.app_instance_id=…&puter.app.id=…
//     &puter.auth.token=…` and some other `puter.` and `utm_` words. The frame may open windows and keeps its origin.
//   In a tab (the dashboard's "recently used"): no token in the address. The page asks its opener at puter.com with
//     { msg: 'puter.requestLaunch', env: 'app-tab', appInstanceID } and is answered once, with { msg: 'puter.launch' }.
//   In a frame the browser keeps this site's storage apart, so the save there is not the website's save.
// Seen only by the real thing: whether the live puter.com still does exactly this, and whether the frame's referrer
// reaches the page (puter.com sends `strict-origin-when-cross-origin`, which gives its origin).
//
// A token in a link proves nothing: anyone can send their own, and a game that synced into it would hand them the
// player's progress and take theirs. So one is used only in a frame whose parent is Puter, launched as this app, and
// whether the token is this app's is for the store to ask Puter (`who`). Anything else is thrown away and reported.

import { APP_ID, keepLaunch, restoreLaunch } from './session';

/** `elsewhere`: a token in a page Puter did not frame, such as a link someone sent. */
export type Launch = { state: 'none' } | { state: 'taken' } | { state: 'refused'; reason: 'elsewhere' | 'other-app' };

const GUI = ['https://puter.com', 'https://desktop.puter.com'];
/** What must not stay in the address. The rest does, `?debug=1` and Puter's own words included. */
const SECRET = ['puter.auth.token', 'auth_token', 'puter.auth.username', 'puter.app_instance_id'];
const ASK_MS = 5000;

let launch: Promise<Launch> | undefined;

/** How this page was opened. Waits only for a tab launch, and not for long. */
export function launched(): Promise<Launch> {
  return launch ?? Promise.resolve({ state: 'none' });
}

/** The address without them, the rest left as it was written. */
function clean(url: URL): string {
  const kept = url.search.slice(1).split('&').filter((part) => {
    const [name] = new URLSearchParams(part).keys();
    return name !== undefined && !SECRET.includes(name);
  });
  return url.pathname + (kept.length ? `?${kept.join('&')}` : '') + url.hash;
}

const originOf = (address: string): string => {
  try {
    return new URL(address).origin;
  } catch {
    return '';
  }
};

/** Where the parent can be read (not in every browser), it has to be Puter. */
const underPuter = (w: Window): boolean => {
  const parent = w.location.ancestorOrigins?.[0];
  return parent === undefined || GUI.includes(parent);
};

/**
 * Framed by Puter itself. The browser writes both of these. The referrer is asked even where the parent can be read,
 * because another Puter app could send its own frame here with a token: then the parent is Puter and the referrer not.
 */
const framedByPuter = (w: Window): boolean => w.parent !== w && underPuter(w) && GUI.includes(originOf(w.document.referrer));

function askOpener(w: Window, opener: Window, instance: string): Promise<Launch> {
  // Sent to one address: nobody else is told the instance id.
  const from = originOf(w.document.referrer);
  const to = GUI.includes(from) ? from : GUI[0]!;
  return new Promise((done) => {
    const end = (r: Launch): void => {
      clearTimeout(timer);
      w.removeEventListener('message', hear);
      // Nothing more is wanted of the Puter tab, and nothing here should be able to reach it.
      try { w.opener = null; } catch { /* it stays */ }
      done(r);
    };
    const hear = (e: MessageEvent): void => {
      const data = e.data as { msg?: unknown; appInstanceID?: unknown; token?: unknown } | null;
      if (e.source !== opener || e.origin !== to || data?.msg !== 'puter.launch' || data.appInstanceID !== instance) return;
      if (typeof data.token !== 'string' || !data.token) return end({ state: 'none' });
      keepLaunch(data.token);
      end({ state: 'taken' });
    };
    const timer = setTimeout(() => end({ state: 'none' }), ASK_MS);
    w.addEventListener('message', hear);
    try {
      opener.postMessage({ msg: 'puter.requestLaunch', env: 'app-tab', appInstanceID: instance }, to);
    } catch {
      end({ state: 'none' });
    }
  });
}

function read(app: string, w: Window): Launch | Promise<Launch> {
  const url = new URL(w.location.href);
  const q = url.searchParams;
  const token = q.get('puter.auth.token') || q.get('auth_token');
  const instance = q.get('puter.app_instance_id');
  const ours = q.get('puter.app.id') === app;
  // Before anything is judged, so that no way out leaves it there.
  if (SECRET.some((name) => q.has(name))) w.history.replaceState(w.history.state, '', clean(url));

  const framed = w.parent !== w;
  if (token) {
    if (!instance || !framedByPuter(w)) return { state: 'refused', reason: 'elsewhere' };
    if (!ours) return { state: 'refused', reason: 'other-app' };
    keepLaunch(token);
    return { state: 'taken' };
  }
  if (!ours) return { state: 'none' };
  if (instance && !framed && w.opener) return askOpener(w, w.opener as Window, instance);
  // Loaded again after the address was cleaned, as an update does: the token kept then, which only the checks above
  // could have put there. A frame that reloads itself names itself as the referrer.
  const again = !framed || framedByPuter(w) || (underPuter(w) && originOf(w.document.referrer) === url.origin);
  return again && restoreLaunch() ? { state: 'taken' } : { state: 'none' };
}

/**
 * Call once, first thing at boot, before anything can copy the address or load the page again. The address is clean when
 * this returns; what it returns waits only in a tab launch, for the Puter tab's answer. Without an app id it does
 * nothing at all.
 */
export function takeLaunch(app: string = APP_ID, w: Window = window): Promise<Launch> {
  if (app) launch = Promise.resolve(read(app, w));
  return launched();
}
