import { createAudio } from './audio';
import { takeLaunch } from './cloud/launch';
import { createController, seedFromNumbers } from './game/controller';
import { device, initInput, pollPad } from './game/input';
import { initCloud } from './ui/cloud/gate';
import { initComfort } from './ui/comfort';
import { initPwa, initWakeLock, keepSave, rescue, updateAtLaunch } from './pwa';
import { createRenderer } from './render';
import { activeProfile, openProfiles, profileSummary, seenAs, switchProfile, type ProfileId } from './run/profiles';
import { loadSettings } from './run/save';
import { mountUi } from './ui';
import { initProfiles, otherId, refreshOther } from './ui/profiles';
import { eraseProfile, initReset } from './ui/reset';
import { initTransfer } from './ui/transfer';

/** Private mode can make localStorage throw on access; the game then just forgets. */
function safeStorage(): Storage {
  try {
    const s = window.localStorage;
    s.setItem('deadhand.probe', '1');
    s.removeItem('deadhand.probe');
    return s;
  } catch {
    const m = new Map<string, string>();
    // Full rather than blocked: it can still be read, so carry on from what is there.
    try {
      for (const k of Object.keys(window.localStorage)) if (/^deadhand2?\./.test(k)) m.set(k, window.localStorage.getItem(k)!);
    } catch { /* blocked outright */ }
    return {
      get length() { return m.size; },
      clear: () => m.clear(),
      getItem: (k) => m.get(k) ?? null,
      key: (i) => [...m.keys()][i] ?? null,
      removeItem: (k) => void m.delete(k),
      setItem: (k, v) => void m.set(k, v),
    };
  }
}

/** False when progress lives in memory only. */
function lasts(storage: Storage): boolean {
  try {
    return storage === window.localStorage;
  } catch {
    return false;
  }
}

function tabStorage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function fatal(message: string): void {
  const el = document.getElementById('fatal')!;
  el.textContent = message;
  el.style.display = 'grid';
}

async function boot(): Promise<void> {
  // First: a token is out of the address before anything can copy it. Only an update's reload waits for the rest, which
  // in a tab opened by Puter is an answer from that tab.
  let launch: Promise<unknown> | undefined;
  try {
    if (import.meta.env.VITE_PUTER_APP) launch = takeLaunch();
  } catch (err) {
    console.error(err);
  }
  if (await updateAtLaunch(launch)) return;
  initPwa();
  const stage = document.getElementById('stage')!;
  const base = safeStorage();
  const lasting = lasts(base);
  // The open profile's view of it: all that takes storage is handed this.
  const storage = openProfiles({
    base, tab: tabStorage(), lasts: lasting,
    loadable: () => navigator.onLine || !!navigator.serviceWorker?.controller, reload: () => location.reload(),
  });
  const settings = loadSettings(storage);
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) settings.reducedMotion = true;
  const renderer = await createRenderer(stage, settings);
  const audio = createAudio(settings, matchMedia('(pointer: coarse)').matches);
  initInput(storage, window.matchMedia('(pointer: coarse)').matches);
  initComfort(storage);
  initTransfer(storage, lasting);
  initReset(storage, lasting);
  initProfiles(lasting);
  const game = createController({
    stage, renderer, audio, storage,
    randomSeed: () => seedFromNumbers(Date.now(), Math.random()),
    today: () => new Date().toISOString().slice(0, 10),
  });
  if (settings.reducedMotion) game.setSettings({ reducedMotion: true });
  // Before the screens, which ask it what to show.
  if (import.meta.env.VITE_PUTER_APP) initCloud(game, storage, lasting);
  mountUi(document.getElementById('ui')!, game);
  // A finger going down is no gesture to a phone browser: sound may only start when it lifts.
  for (const type of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) {
    window.addEventListener(type, () => audio.unlock(), { capture: true, passive: true });
  }
  initWakeLock(() => (game.touch.value && game.screen.value.id === 'combat' ? (game.world?.time ?? 0) : null));
  const stopAsking = game.screen.subscribe((s) => {
    if (s.id !== 'map' || !game.touch.peek()) return;
    keepSave();
    queueMicrotask(() => stopAsking());
  });
  window.addEventListener('resize', () => renderer.resize());
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    game.leaving();
    game.setPaused(true);
  });
  window.addEventListener('pagehide', () => game.leaving());
  window.addEventListener('blur', () => game.setPaused(true));
  // Pixi rebuilds a lost context by itself; the fight must not run on behind a blank table meanwhile.
  stage.addEventListener('webglcontextlost', () => game.setPaused(true), true);
  // Some browsers count a pad press as the gesture that may start sound; others wait for a key or a click.
  device.subscribe((d) => { if (d === 'pad') audio.unlock(); });
  window.addEventListener('storage', (e) => {
    const key = e.key === null ? null : seenAs(activeProfile(), e.key);
    // Nothing of the other profile's is news to the game: only to what is said about it.
    if (e.key === null || key !== null) game.sync(key);
    if (e.key === null || (key === null && seenAs(otherId(), e.key) !== null)) refreshOther();
  });
  // iOS ignores the viewport's user-scalable=no.
  document.addEventListener('gesturestart', (e) => e.preventDefault());

  let last = performance.now();
  const loop = (now: number): void => {
    requestAnimationFrame(loop);
    const dt = (now - last) / 1000;
    last = now;
    pollPad(now);
    game.frame(dt);
  };
  requestAnimationFrame(loop);
  // Playtest scripts read state through this: always in dev, and in a build only when asked with ?debug.
  if (import.meta.env.DEV || new URLSearchParams(location.search).has('debug')) {
    const profiles = { open: activeProfile, summary: profileSummary, switchTo: (id: ProfileId) => switchProfile(id, game), erase: eraseProfile };
    Object.assign(window, { deadhand: game, deadhandProfiles: profiles });
  }
}

boot().catch((err: unknown) => {
  console.error(err);
  // If this copy is what is broken, a newer one may be ready to replace it.
  void rescue();
  fatal('Deadhand could not start. It needs WebGL: try updating your browser or turning on hardware acceleration.');
});
