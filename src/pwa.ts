// The installed app: offline copy, updates, the install prompt, and keeping the screen lit.
import { signal } from '@preact/signals';

/** How this device can put the game on its home screen, if it is not there already. */
export type Install = 'installed' | 'prompt' | 'ios' | 'menu' | 'none';
interface InstallPrompt extends Event { prompt(): Promise<unknown>; readonly userChoice: Promise<{ outcome: string }> }

export const install = signal<Install>('none');
/** A newer version is downloaded and waiting. */
export const updateReady = signal(false);
export const offlineReady = signal(false);

let deferred: InstallPrompt | null = null;
let waiting: ServiceWorker | null = null;
const RECHECK_MS = 10 * 60_000;
const supported = (): boolean => import.meta.env.PROD && 'serviceWorker' in navigator;

const standalone = (): boolean =>
  (navigator as { standalone?: boolean }).standalone === true ||
  window.matchMedia('(display-mode: standalone)').matches;

/** Another site shows the game inside its own page, as puter.com does: there is no home screen to add that to. */
const framed = (): boolean => window.self !== window.top;

/** iPads call themselves Macs, but no Mac has a touch screen. */
export const isIos = (): boolean =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

/** Hands over to the waiting version and reloads. False if it did not take over in time. */
function takeOver(sw: ServiceWorker): Promise<boolean> {
  return new Promise((done) => {
    const late = setTimeout(() => { navigator.serviceWorker.removeEventListener('controllerchange', changed); done(false); }, 3000);
    const changed = (): void => { clearTimeout(late); location.reload(); done(true); };
    navigator.serviceWorker.addEventListener('controllerchange', changed, { once: true });
    sw.postMessage('take-over');
  });
}

/**
 * Call before the game starts: nothing is under way yet, so a waiting version can simply replace this one. `first` is
 * waited for only when there is one, so that the reload does not lose it.
 */
export async function updateAtLaunch(first?: Promise<unknown>): Promise<boolean> {
  if (!supported()) return false;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg?.waiting || !navigator.serviceWorker.controller) return false;
    await first;
    return await takeOver(reg.waiting);
  } catch {
    return false;
  }
}

/** The game failed to start. Looks for a newer version and takes it, which reloads the page; otherwise does nothing. */
export async function rescue(): Promise<void> {
  if (!supported()) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    await reg?.update();
    for (let i = 0; i < 20 && reg?.installing; i++) await new Promise((r) => setTimeout(r, 500));
    if (reg?.waiting) await takeOver(reg.waiting);
  } catch { /* offline: nothing newer to be had */ }
}

/** The player asked for it, from the title screen. */
export function updateNow(): void {
  if (waiting) void takeOver(waiting);
}

/** For a copy too old for what is stored: takes a newer version if one can be had, and reloads either way. */
export async function catchUp(): Promise<void> {
  await rescue();
  location.reload();
}

export async function promptInstall(): Promise<void> {
  const p = deferred;
  if (!p) return;
  // A prompt works once; the browser sends another if the player says no and it is still allowed.
  deferred = null;
  await p.prompt();
  const { outcome } = await p.userChoice;
  install.value = outcome === 'accepted' ? 'installed' : 'menu';
}

function watch(reg: ServiceWorkerRegistration): void {
  const settle = (): void => {
    offlineReady.value = reg.active !== null;
    waiting = navigator.serviceWorker.controller ? reg.waiting : null;
    updateReady.value = waiting !== null;
  };
  const follow = (): void => reg.installing?.addEventListener('statechange', settle);
  reg.addEventListener('updatefound', follow);
  follow();
  settle();
  // Left alone, a browser may not look for a new version until long after the visit is over.
  void reg.update().catch(() => {});
  // An installed app is resumed far more often than it is loaded.
  let checked = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || Date.now() - checked < RECHECK_MS) return;
    checked = Date.now();
    void reg.update().catch(() => {});
  });
}

/** Which way to the home screen to offer, and the browser's own word on it. */
function offerInstall(): void {
  if (framed()) return;
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  install.value = standalone() ? 'installed' : isIos() ? 'ios' : coarse ? 'menu' : 'none';
  window.addEventListener('beforeinstallprompt', (e) => {
    // A desktop browser keeps its own install button; the game says nothing about it.
    if (!coarse) return;
    e.preventDefault();
    deferred = e as InstallPrompt;
    install.value = 'prompt';
  });
  window.addEventListener('appinstalled', () => { install.value = 'installed'; });
}

export function initPwa(): void {
  offerInstall();
  if (supported()) {
    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then(watch).catch((err: unknown) => {
      console.warn('No offline copy:', err);
    });
  }
}

/** Asks the browser not to clear the save when space runs low. Browsers decide by themselves and rarely ask. */
export function keepSave(): void {
  void navigator.storage?.persist?.().catch(() => {});
}

const AWAKE_MS = 5 * 60_000;
/**
 * Time stands still while the player thinks, so a phone would dim mid-fight. `fight` gives the fight's clock, or null
 * when there is none to keep lit. Lit until five minutes pass with no touch and no time moving.
 */
export function initWakeLock(fight: () => number | null): void {
  if (!('wakeLock' in navigator)) return;
  let lock: WakeLockSentinel | null = null;
  let asking = false;
  let active = Date.now();
  let clock: number | null = null;
  const check = async (): Promise<void> => {
    const now = fight();
    // A pad, or a thumb that never lifts, moves the clock without a new press.
    if (now !== clock) active = Date.now();
    clock = now;
    if (now === null || document.hidden || Date.now() - active >= AWAKE_MS) {
      const old = lock;
      lock = null;
      await old?.release().catch(() => {});
      return;
    }
    if (lock || asking) return;
    asking = true;
    try {
      const got = await navigator.wakeLock.request('screen');
      got.addEventListener('release', () => { if (lock === got) lock = null; });
      lock = got;
    } catch {
      // Low battery mode refuses. The screen just dims as usual.
    }
    asking = false;
  };
  window.addEventListener('pointerdown', () => { active = Date.now(); }, { passive: true });
  document.addEventListener('visibilitychange', () => void check());
  setInterval(() => void check(), 5000);
}
