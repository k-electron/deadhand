// Putting cloud save to the player: the first button for someone new, the card for someone whose save is only here,
// and the card under a run's good news. All of it is drawn from the first load, so that nothing moves when the rest
// arrives; the rest is fetched before any button that signs in is enabled, and fetching it sends nothing to Puter.
import { signal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { token } from '../../cloud/session';
import type { Screen as ScreenState } from '../../game/contracts';
import { isIos } from '../../pwa';
import { inUse, profileView } from '../../run/profiles';
import { cloudOn } from '../../run/reset';
import { useUi, type Ui } from '../context';
import { Cut } from '../glyphs';
import { focusFirst, topLayer } from '../nav';
import { copied, onlyTheOther, other, otherId, showProfiles } from '../profiles';
import { Button, Modal } from '../widgets';
import { chunk, failed, held, launch, load } from './gate';
import styles from './invite.css?inline';
import { anything, cardWords, CLEARED, CLEARED_APP, endWords, goodMoment, ON_IOS_APP, opening, standing, type Opening, type Standing } from './rules';
import { arriving, asked, choseDevice, chooseDevice, notNow, offered, putAway, slow } from './visit';

/** How long the title waits for the rest before it offers the usual Play instead, and then keeps to it. */
const SLOW_MS = 2000;
/** A save that takes longer than this to be looked for does not move a player who is already looking at the title. */
const ARRIVE_MS = 8000;

export const homeScreenApple = (): boolean =>
  isIos() && ((navigator as { standalone?: boolean }).standalone === true || window.matchMedia('(display-mode: standalone)').matches);

/** An iPhone home-screen app, should it ever not be asked to sign in (see `ON_IOS_APP`). */
const unasked = (): boolean => !ON_IOS_APP && homeScreenApple();
/** Counted up when the connection comes or goes, so that whatever asked about it is drawn again. */
const network = signal(0);
const offline = (): boolean => {
  void network.value;
  return navigator.onLine === false;
};

/** A finger or a key is down: nothing is swapped under it. */
let pressing = false;
if (import.meta.env.VITE_PUTER_APP) {
  const down = (): void => { pressing = true; };
  const up = (): void => { pressing = false; };
  const key = (set: () => void) => (e: KeyboardEvent): void => { if (e.key === 'Enter' || e.key === ' ') set(); };
  window.addEventListener('pointerdown', down, true);
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', up, true);
  window.addEventListener('keydown', key(down), true);
  window.addEventListener('keyup', key(up), true);
  const changed = (): void => { network.value = network.peek() + 1; };
  window.addEventListener('online', changed);
  window.addEventListener('offline', changed);
}

/** On or off is one thing for both profiles; there is a copy in the account if either has been there. */
function link(base: Storage): { on: boolean; linked: boolean } {
  const linked = ([1, 2] as const).some((id) => {
    try {
      return !!(JSON.parse(profileView(base, id).getItem('deadhand.sync') ?? 'null') as { career?: unknown } | null)?.career;
    } catch {
      return false;
    }
  });
  return { on: cloudOn(base), linked };
}

function turnedOff(storage: Storage): boolean {
  try { return storage.getItem('deadhand.cloud') === 'off'; } catch { return false; }
}

interface Now { standing: Standing; lasts: boolean; linked: boolean }

/** Where this player stands with cloud save, or null until it is known how the page was opened. */
function useStanding(): Now | null {
  const { game } = useUi();
  const c = chunk.value;
  void c?.changed.value;
  const status = c?.live?.sync.status.value;
  const how = launch.value;
  const meta = game.meta.value;
  const savedRun = game.hasSavedRun.value;
  const outdated = game.outdated.value;
  if (!held || !how) return null;
  const { storage, base, lasts } = held;
  const { on, linked } = link(base);
  return {
    lasts,
    linked,
    standing: standing({
      lasts,
      outdated,
      inPuter: how.state === 'taken' || (how.state === 'refused' && how.reason === 'other-app'),
      on,
      signedIn: token() !== null,
      signedOut: status?.state === 'waiting' && status.reason === 'signed-out',
      // With the other profile in use, nobody here is someone new.
      saved: anything(meta, savedRun) || inUse(other.value),
      chose: choseDevice(storage) || turnedOff(storage),
    }),
  };
}

/** Signs in, or only turns cloud save on for someone already signed in. A question that comes of it is put up. */
function signInThen(ui: Ui, after: { signed?(): void; settled?(): void } = {}): void {
  const c = chunk.peek();
  if (!c) return;
  const settled = (): void => {
    after.settled?.();
    if (c.live?.sync.status.peek().state === 'ask' && !ui.overlays.peek().length) ui.open({ id: 'choice' });
  };
  if (token() === null || c.live?.sync.on) c.pressSignIn({ signed: after.signed, settled });
  else {
    after.signed?.();
    void c.turnOn().then(settled);
  }
}

// ---------- Someone new ----------

/** Signs in from the first button, then goes on to what was wanted, unless a save came down to be looked at. */
function signInAndPlay(ui: Ui, then: () => void, signed?: () => void): void {
  const { game } = ui;
  let since = 0;
  signInThen(ui, {
    signed: () => { since = Date.now(); arriving.value = true; signed?.(); },
    settled: () => {
      arriving.value = false;
      if (!copied(chunk.peek()?.live?.sync.status.peek()) || pressing || Date.now() - since > ARRIVE_MS) return;
      if (game.screen.peek().id !== 'title' || ui.overlays.peek().length || anything(game.meta.peek(), game.hasSavedRun.peek())) return;
      // Nothing came down for the open profile and something for the other: that is to be seen, not a run.
      if (onlyTheOther(game)) showProfiles(ui);
      else then();
    },
  });
}

/** What the first button is for someone with no answer yet. */
function useOpening(): { state: Opening; why: string; retry: boolean } {
  const c = chunk.value;
  const tried = c?.tried.value ?? null;
  const state = opening({ ready: !!c, broken: offline() || slow.value || failed.value, signing: !!c?.signing.value, tried });
  const why = offline() ? 'You are offline, so this plays on this device. You can sign in once you are online.'
    : tried === 'blocked' ? 'Your browser stopped the Puter window from opening, so this plays on this device.'
    : tried === 'pad' ? 'A controller cannot open the Puter window: click, tap or press a key for that. Play works now.'
    : tried === 'timed-out' ? 'Sign-in took too long and was stopped. Play works now, on this device.'
    : tried === 'unavailable' ? 'Sign-in cannot start in this browser, so this plays on this device.'
    : failed.value ? 'Cloud save could not be loaded, so this plays on this device.'
    : 'Cloud save is slow to load, so you can play on this device now.';
  return { state, why, retry: !!c && !offline() && (tried === 'blocked' || tried === 'pad' || tried === 'timed-out') };
}

/** Waits for the rest, and gives up on it after a moment, but never while a button is being pressed. */
function useSlowness(waiting: boolean): void {
  useEffect(() => {
    if (!waiting) return;
    let timer = 0;
    const late = (): void => {
      if (pressing) timer = window.setTimeout(late, 200);
      else if (!chunk.peek()) slow.value = true;
    };
    timer = window.setTimeout(late, SLOW_MS);
    return () => clearTimeout(timer);
  }, [waiting]);
}

const PITCH = 'Free, with an account at Puter, a separate company. Pick up your progress on any device.';

/** The title's first buttons. `usual` is what stands there for everyone who is not new. */
export function FirstButtons({ usual }: { usual: preact.ComponentChildren }) {
  const ui = useUi();
  const { game } = ui;
  const now = useStanding();
  const { state, why, retry } = useOpening();
  const fresh = now?.standing === 'new' && !unasked();
  const here = fresh || arriving.value;
  useSlowness(fresh && !chunk.value);
  useEffect(() => {
    if (!here) return;
    offered.value = true;
    void load();
  }, [here]);
  if (!here) {
    if (!now || now.lasts) return <>{usual}</>;
    return (
      <>
        {usual}
        <p class="invite-line">This browser is not saving anything right now, so cloud save is not available.</p>
      </>
    );
  }

  const play = (): void => game.goto('setup');
  const fallback = state === 'fallback' || arriving.value;
  const press = (): void => {
    if (fallback) play();
    else if (state === 'signing') chunk.peek()?.pressSignIn();
    else signInAndPlay(ui, play);
  };
  const line = arriving.value ? 'Signed in. Looking for your save…'
    : state === 'fallback' ? why
    : state === 'signing' ? 'Finish signing in in the Puter window.'
    : chunk.value?.tried.value === 'closed' ? `The window closed before sign-in finished. Nothing has changed. ${PITCH}`
    : PITCH;
  const label = fallback ? 'Play' : state === 'signing' ? 'Show the window' : 'Sign in and play';
  // The space stays when a button leaves it, so that nothing below moves under a finger.
  const hidden = arriving.value || (state === 'fallback' && !retry && slow.value);
  return (
    <div class="invite-new">
      {/* One button through all of this, so that the ring stays on it. */}
      <Button kind="primary" class="big invite-main" autofocus off={state === 'wait' && !arriving.value} onClick={press}>
        <Cut text={label} />
      </Button>
      <p class="invite-line" role="status">{line}</p>
      {state === 'fallback' && retry ? (
        <Button kind="quiet" class="invite-device" onClick={() => signInAndPlay(ui, play)}>Try signing in again</Button>
      ) : (state !== 'fallback' || hidden) && (
        <Button
          kind="quiet"
          class={hidden ? 'invite-device device-only gone' : 'invite-device device-only'}
          onClick={() => {
            chunk.peek()?.cancelSignIn();
            chooseDevice(held!.storage);
            play();
          }}
        >
          Play on this device only
        </Button>
      )}
    </div>
  );
}

/** For a button that starts a run: someone with no answer yet is asked first, once. */
export function useAskFirst(): (then: () => void) => void {
  const { open } = useUi();
  const now = useStanding();
  return (then) => {
    const due = now?.standing === 'new' && !unasked() && !asked.peek() && !offline() && !slow.peek() && !failed.peek();
    if (!due) return then();
    asked.value = true;
    void load();
    open({ id: 'cloud-ask', then });
  };
}

export function AskModal({ then }: { then(): void }) {
  const ui = useUi();
  const { close } = ui;
  const { state, why, retry } = useOpening();
  useSlowness(!chunk.value);
  const fallback = state === 'fallback';
  // Backing out of the question backs out of the window with it, so that no run starts later by itself.
  const back = (): void => {
    chunk.peek()?.cancelSignIn();
    close();
  };
  const device = (): void => {
    back();
    chooseDevice(held!.storage);
    then();
  };
  return (
    <Modal title="Before you play" onClose={back} class="list invite-ask">
      <p>Sign in and pick up your progress on any device. It is free, with an account at Puter, a separate company.</p>
      {fallback && <p class="invite-warn" role="alert">{why}</p>}
      {state === 'signing' && <p role="status">Finish signing in in the Puter window.</p>}
      {chunk.value?.tried.value === 'closed' && <p class="invite-warn" role="status">The window closed before sign-in finished. Nothing has changed.</p>}
      {(!fallback || retry) && (
        <Button
          kind="primary" autofocus off={state === 'wait'}
          onClick={() => {
            if (state === 'signing') chunk.peek()?.pressSignIn();
            // Signed in, the question has its answer: it goes, and the title's own wait takes over.
            else signInAndPlay(ui, then, close);
          }}
        >
          {state === 'signing' ? 'Show the window' : retry ? 'Try signing in again' : 'Sign in and play'}
        </Button>
      )}
      <Button class="device-only" autofocus={fallback} onClick={device}>Play on this device only</Button>
    </Modal>
  );
}

// ---------- Someone whose save is only here ----------

/** Why the card's button cannot do its work just now, or how the last try ended. */
function useTrouble(): string {
  const c = chunk.value;
  if (c?.signing.value) return 'Finish signing in in the Puter window.';
  if (offline()) return 'You are offline. Signing in needs a connection.';
  if (failed.value) return 'Cloud save could not be loaded. Check your connection, then reload the game.';
  const tried = c?.tried.value;
  return tried ? c!.TRIED[tried] : '';
}

/** A sign-in from the title's card ends at the picker where only the other profile holds anything. */
function arrived(ui: Ui): void {
  if (!copied(chunk.peek()?.live?.sync.status.peek()) || ui.game.screen.peek().id !== 'title' || ui.overlays.peek().length) return;
  if (onlyTheOther(ui.game)) showProfiles(ui);
}

function CardButtons({ action }: { action: string }) {
  const ui = useUi();
  const c = chunk.value;
  const signing = !!c?.signing.value;
  return (
    <div class="invite-buttons">
      <Button
        kind="primary" class="invite-go" off={!c || offline()}
        onClick={() => { if (signing) c?.pressSignIn(); else signInThen(ui, { settled: () => arrived(ui) }); }}
      >
        {signing ? 'Show the window' : action}
      </Button>
      <Button
        kind="quiet" class="invite-later"
        onClick={() => {
          c?.cancelSignIn();
          notNow.value = true;
          putAway.value = true;
        }}
      >
        Not now
      </Button>
    </div>
  );
}

/** In the column with the name, where the cloud's sign goes: the card, then the quiet button that stays. */
export function TitleCloud() {
  const { game, open } = useUi();
  const now = useStanding();
  const trouble = useTrouble();
  const c = chunk.value;
  const kind = now?.standing;
  const ios = unasked();
  const card = (kind === 'local' || kind === 'signed-out') && !ios && !putAway.value;
  const quiet = !card && !c?.signing.value && (kind === 'local' || (kind === 'new' && ios));
  const wants = !!kind && kind !== 'none';
  useEffect(() => {
    if (card || quiet) offered.value = true;
    if (wants) void load();
  }, [card, quiet, wants]);
  // The card is for the first sight of the title after loading, not for every return to it.
  useEffect(() => () => { putAway.value = true; }, []);
  // What held the ring may have gone with the card.
  useEffect(() => {
    if (game.touch.peek() || (document.activeElement && document.activeElement !== document.body)) return;
    const top = topLayer();
    if (top) focusFirst(top);
  }, [kind, card]);

  const meta = game.meta.value;
  const kept = inUse(other.value) ? (anything(meta, game.hasSavedRun.value) ? 'both' : otherId()) : undefined;
  const words = card ? cardWords(kind === 'signed-out' ? 'signed-out' : now!.linked ? 'off' : 'local',
    { runs: meta.runs, wins: meta.wins, markers: meta.markers, savedRun: game.hasSavedRun.value },
    homeScreenApple() ? CLEARED_APP : CLEARED, kept) : null;
  return (
    <>
      {words && (
        <section class="sheet invite-card title-card" aria-label="Cloud save">
          <p class="invite-lead">{words.lead}</p>
          <p class="invite-more">{words.more}</p>
          <p class="invite-small">{kind === 'signed-out' ? 'Signing in uses Puter, a separate company.' : 'Free and optional. It uses your account at Puter, a separate company.'}</p>
          {trouble && <p class="invite-warn" role="status">{trouble}</p>}
          <CardButtons action={words.action} />
        </section>
      )}
      {(!card || c?.refused.value) && c && <c.TitleSign />}
      {quiet && <Button kind="quiet" class="invite-sign" onClick={() => open({ id: 'cloud' })}>Keep your progress safe</Button>}
    </>
  );
}

// ---------- The end of a run ----------

export function EndCard({ screen, at }: { screen: Extract<ScreenState, { id: 'end' }>; at: 'foot' | 'news' }) {
  const { game } = useUi();
  const now = useStanding();
  const trouble = useTrouble();
  const pressed = useRef(false);
  const meta = game.meta.value;
  const run = game.run.value;
  const moment = goodMoment({ runs: meta.runs, wins: meta.wins, won: screen.won, climb: !!run?.beyond && !screen.stairs, done: screen.done });
  const c = chunk.value;
  if (c?.signing.value) pressed.current = true;
  const due = !!moment && !notNow.value && !unasked() && (now?.standing === 'local' || now?.standing === 'new');
  useEffect(() => {
    if (!due) return;
    offered.value = true;
    void load();
  }, [due]);

  if (!due) {
    // Signed in from here, and not yet copied: say what it is waiting for. Once copied, the moment says so.
    const status = c?.live?.sync.status.value;
    if (!moment || !pressed.current || !status || status.state === 'saved' || status.state === 'off') return null;
    return <section class={`sheet invite-card end-card at-${at}`} role="status"><p>Signed in. {c!.wordsFor(status, '').long}</p></section>;
  }
  const words = endWords({ wins: meta.wins, markers: meta.markers, characters: meta.characters.length, off: !!now?.linked });
  return (
    <section class={`sheet invite-card end-card at-${at}`} aria-label="Cloud save">
      <div class="invite-text">
        <p class="invite-lead">{words.lead}</p>
        <p class="invite-small">{words.more}</p>
        {trouble && <p class="invite-warn" role="status">{trouble}</p>}
      </div>
      <CardButtons action={words.action} />
    </section>
  );
}

// ---------- Elsewhere ----------

/** One line under Move progress and Add to home screen, for someone who has not got cloud save on. */
export function CloudPointer({ children }: { children: string }) {
  const { open, close } = useUi();
  const now = useStanding();
  if (unasked() || (now?.standing !== 'local' && now?.standing !== 'new')) return null;
  return (
    <p class="invite-pointer">
      {children}{' '}
      <button type="button" class="invite-link" onClick={() => { close(); open({ id: 'cloud' }); }}>Cloud save</button>
    </p>
  );
}

/** Whether something of cloud save is on offer now, or has been this visit: then "Add to home screen" waits. */
export function useOffering(): boolean {
  const now = useStanding();
  return offered.value || (!!now && now.standing !== 'none');
}

/** The good moment, once a sign-in has ended in a copy. It takes no press and no focus, and goes by itself. */
export function CloudMoment() {
  const { game } = useUi();
  const c = chunk.value;
  const text = c?.moment.value;
  const screen = game.screen.value.id;
  const fighting = screen === 'combat';
  useEffect(() => {
    if (!text || fighting) return;
    const timer = setTimeout(() => { c!.moment.value = null; }, 7000);
    return () => clearTimeout(timer);
  }, [text, fighting]);
  return (
    <>
      {/* The styles travel with this, so that a build without cloud save carries none of them. */}
      <style>{styles}</style>
      {/* In a corner with nothing in it: above the name on the title, beside the heading elsewhere. */}
      <div class={screen === 'title' ? 'invite-moment on-title' : 'invite-moment'} role="status">
        {text && !fighting && (
          <div class="sheet">
            <span class="stamp">{text.includes('guest') ? 'Guest visit' : 'Saved'}</span>
            <p>{text}</p>
          </div>
        )}
      </div>
    </>
  );
}
