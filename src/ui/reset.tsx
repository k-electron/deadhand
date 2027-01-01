// "Reset progress": the row at the very end of Settings, the warning before anything is erased, and what is said after.
import './reset.css';
import { useSignalEffect } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import { entry } from '../codex/index';
import { token } from '../cloud/session';
import { baseOf, nameFor, profileOf, profileView, resetProfile, type ProfileId } from '../run/profiles';
import { cloudLink, resetBarred, resetId, type CloudLink } from '../run/reset';
import type { MetaState } from '../shared/types';
import type { CloudGame } from './cloud/gate';
import { useUi } from './context';
import { initHints } from './hints/prefs';
import { Button, Modal } from './widgets';

/** The press that opened the warning is over well before this. */
const ARM = 1000;
/** Set for the page that loads after a reset. */
const DONE = 'deadhand.reset-done';
const PLAYING = 'deadhand.playing.';

let store: Storage | null = null;
let lasting = false;
export function initReset(storage: Storage, lasts: boolean): void {
  store = storage;
  lasting = lasts;
}

const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** What would go, in the player's own numbers. */
export function losses(meta: MetaState, inRun: boolean): string[] {
  const bought = Object.values(meta.perks).reduce((a, b) => a + b, 0) + meta.rooms.length;
  const entries = (meta.codex?.met ?? []).filter((id) => entry(id)?.known === 'met').length;
  return [
    `${count(meta.runs, 'run')}, ${count(meta.wins, 'win')}`,
    count(meta.markers, 'marker'),
    count(meta.characters.length, 'character'),
    count(bought, 'Parlour purchase'),
    count(entries, 'Codex entry', 'Codex entries'),
    count(meta.contracts.length, 'contract') + ' done',
    'Records and past runs',
    ...(inRun ? ['The run in progress'] : []),
  ];
}

const who = (link: CloudLink): string => link.name || 'the same account';

/** What the reset does to the cloud copy, said before. */
export function cloudWarning(link: CloudLink): string {
  if (link.signedOut) {
    return `You are signed out of Puter. Your cloud copy is erased when you next sign in here as ${who(link)}. Anything played on your other devices before then goes too.`;
  }
  if (!link.on) {
    return `Cloud save is off. Your cloud copy is erased when you next turn it on here with ${who(link)}. Anything played on your other devices before then goes too.`;
  }
  return 'Cloud save is on. This also erases your cloud copy, and the progress on every other device signed in to it.';
}

/** And after, for as long as it has not happened. */
export function cloudAfter(link: CloudLink): string {
  if (!link.owed) return 'Your cloud copy has been erased too.';
  if (link.signedOut) return `Your cloud copy is not erased yet. Sign in as ${who(link)} to erase it.`;
  if (!link.on) return 'Your cloud copy is not erased yet. It will be if you turn cloud save on again.';
  return 'Your cloud copy is not erased yet. It will be as soon as the game can reach Puter.';
}

/** The account this save is linked to, as it stands now. A build without cloud save says nothing of any. */
export function linkNow(storage = store): CloudLink | null {
  if (!import.meta.env.VITE_PUTER_APP || !storage) return null;
  const link = cloudLink(storage, baseOf(storage));
  return link && { ...link, signedOut: link.signedOut || token() === null };
}

export function ResetRow() {
  const { game, open } = useUi();
  // Only from the title: no fight is there to write its save back.
  if (!store || game.screen.value.id !== 'title' || resetBarred(store)) return null;
  return (
    <div class="reset-row">
      <Button kind="quiet" onClick={() => open({ id: 'reset' })}>Reset progress</Button>
    </div>
  );
}

/** Another tab has a fight of this profile on screen, and would carry on writing to its save. */
async function playedElsewhere(id: ProfileId): Promise<boolean> {
  if (!navigator.locks) return false;
  const { held = [], pending = [] } = await navigator.locks.query();
  return [...held, ...pending].some((l) => l.name?.startsWith(nameFor(id, PLAYING)));
}

/**
 * Resets a profile, open or not. Throws an Error whose message is for the player, having changed nothing. If it was the
 * open one, the page is then to be loaded again, as `ResetModal` does.
 */
export async function eraseProfile(id: ProfileId): Promise<void> {
  if (!store || !lasting) throw new Error('Nothing is being saved on this device right now, so nothing was erased.');
  if (await playedElsewhere(id)) throw new Error('Deadhand is in a run in another tab. Close that tab, then try again. Nothing was erased.');
  const base = baseOf(store);
  // Said again here: the sign-in may have ended since the warning was drawn.
  const signedIn = !!import.meta.env.VITE_PUTER_APP && token() !== null && !cloudLink(profileView(base, id))?.signedOut;
  resetProfile(base, id, resetId(Date.now(), Math.random().toString(36).slice(2, 10)), signedIn);
}

export function ResetModal() {
  const { game, open, close, closeAll } = useUi();
  const [armed, setArmed] = useState(false);
  const [wrong, setWrong] = useState('');
  const early = useRef(false);
  const busy = useRef(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setArmed(true), ARM);
    return () => clearTimeout(timer);
  }, []);
  if (!store) return null;
  const storage = store;
  const link = linkNow();

  const erase = async (): Promise<void> => {
    // A press that began before the button was ready is not a choice made about it.
    if (!armed || early.current || busy.current) { early.current = false; return; }
    busy.current = true;
    setWrong('');
    try {
      await eraseProfile(profileOf(storage));
    } catch (err) {
      busy.current = false;
      setWrong((err as Error).message);
      return;
    }
    // A fresh start of the whole game, unless there is no way to load it again.
    if (navigator.onLine || navigator.serviceWorker?.controller) {
      try { sessionStorage.setItem(DONE, '1'); } catch { /* no word after the reload */ }
      location.reload();
    } else {
      closeAll();
      initHints(storage);
      (game as CloudGame).adopt();
      open({ id: 'reset-done' });
    }
  };
  const press = (): void => { early.current = !armed; };

  return (
    <Modal title="Reset progress?" class="reset">
      {/* A key held down presses nothing here, however long it is held. */}
      <div class="reset-body" onKeyDownCapture={(e) => { if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault(); }}>
        <p>This erases your progress and starts you again as a new player.</p>
        <ul>{losses(game.meta.value, game.hasSavedRun.value).map((line) => <li key={line}>{line}</li>)}</ul>
        <p>Sound, controls and comfort settings stay.{import.meta.env.VITE_PUTER_APP && link ? (link.signedOut ? ' So does your Puter account.' : ' So do your Puter sign-in and account.') : ''}</p>
        {import.meta.env.VITE_PUTER_APP && link ? <p class="reset-cloud">{cloudWarning(link)}</p> : null}
        <p class="reset-copy">To keep a copy, first copy your code in Move progress.</p>
        <div class="reset-acts">
          {/* With the answers, so that it is in sight whenever they are. */}
          <p class="reset-final">This cannot be undone.</p>
          {wrong && <p class="wrong" role="alert">{wrong}</p>}
          <Button autofocus onClick={close}>Keep my progress</Button>
          <span onKeyDownCapture={(e) => { if (!e.repeat) press(); }} onPointerDownCapture={press}>
            <Button kind="primary" off={!armed} onClick={() => void erase()}>Erase my progress</Button>
          </span>
        </div>
      </div>
    </Modal>
  );
}

export function ResetDone() {
  const { close } = useUi();
  const [link, setLink] = useState(linkNow);
  // The upload may finish while this is up.
  useEffect(() => {
    const timer = window.setInterval(() => setLink(linkNow()), 500);
    return () => clearInterval(timer);
  }, []);
  return (
    <Modal title="Progress reset" class="list confirm reset-done">
      <p role="status">You are starting again as a new player.{import.meta.env.VITE_PUTER_APP && link ? ` ${cloudAfter(link)}` : ''}</p>
      <Button autofocus onClick={close}>OK</Button>
    </Modal>
  );
}

/** Says that it happened, once the game has loaded again, and keeps what is held in memory in step with a reset. */
export function ResetMoment() {
  const { game, open } = useUi();
  useEffect(() => {
    try {
      if (sessionStorage.getItem(DONE) === null) return;
      sessionStorage.removeItem(DONE);
    } catch { return; }
    // After the screen has settled: arriving on it puts away whatever was open.
    window.setTimeout(() => open({ id: 'reset-done' }));
  }, []);
  // A reset made elsewhere changes who is coached, under a game that is already running.
  const had = useRef(game.meta.peek().runs);
  useSignalEffect(() => {
    const { runs } = game.meta.value;
    if (!runs && had.current && store) initHints(store);
    had.current = runs;
  });
  return null;
}
