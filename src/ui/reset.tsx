// "Reset progress": the row at the very end of Settings, the warning before anything is erased, and what is said after.
import './reset.css';
import { useSignalEffect } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import { entry } from '../codex/index';
import { token } from '../cloud/session';
import { activeProfile, baseOf, nameFor, profileView, resetProfile, type ProfileId } from '../run/profiles';
import { cloudLink, resetBarred, resetId, type CloudLink } from '../run/reset';
import { loadMeta, loadRun } from '../run/save';
import type { MetaState } from '../shared/types';
import { chunk, type CloudGame } from './cloud/gate';
import { anything } from './cloud/rules';
import { useUi } from './context';
import { initHints } from './hints/prefs';
import { named, refreshOther } from './profiles';
import { Button, Modal } from './widgets';

/** The press that opened the warning is over well before this. */
const ARM = 1000;
/** Set for the page that loads after a reset: the profile the words are to name, or 0. */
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

/** What the reset does to the cloud copy, said before. `n`: the profile, where the words name it. */
export function cloudWarning(link: CloudLink, n?: ProfileId): string {
  const copy = n ? `The cloud copy of Profile ${n}` : 'Your cloud copy';
  const lost = `Anything played ${n ? `in Profile ${n} ` : ''}on your other devices before then goes too.`;
  if (link.signedOut) return `You are signed out of Puter. ${copy} is erased when you next sign in here as ${who(link)}. ${lost}`;
  if (!link.on) return `Cloud save is off. ${copy} is erased when you next turn it on here with ${who(link)}. ${lost}`;
  return n ? `Cloud save is on. This also erases the cloud copy of Profile ${n}, and Profile ${n} on every other device signed in to it.`
    : 'Cloud save is on. This also erases your cloud copy, and the progress on every other device signed in to it.';
}

/** And after, for as long as it has not happened. */
export function cloudAfter(link: CloudLink, n?: ProfileId): string {
  const copy = `${n ? 'Its' : 'Your'} cloud copy`;
  if (!link.owed) return `${copy} has been erased too.`;
  if (link.signedOut) return `${copy} is not erased yet. Sign in as ${who(link)} to erase it.`;
  if (!link.on) return `${copy} is not erased yet. It will be if you turn cloud save on again.`;
  return `${copy} is not erased yet. It will be as soon as the game can reach Puter.`;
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
  const n = activeProfile();
  return (
    <div class="reset-row">
      <Button kind="quiet" onClick={() => open({ id: 'reset' })}>
        {named(n, anything(game.meta.value, game.hasSavedRun.value)) ? `Reset Profile ${n}` : 'Reset progress'}
      </Button>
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
 * open one, the page is then to be loaded again, as `ResetModal` does. `name`: whether the message names the profile.
 */
export async function eraseProfile(id: ProfileId, name = id === 2): Promise<void> {
  if (!store || !lasting) throw new Error('Nothing is being saved on this device right now, so nothing was erased.');
  if (await playedElsewhere(id)) {
    throw new Error(`${name ? `Profile ${id}` : 'Deadhand'} is in a run in another tab. Close that tab, then try again. Nothing was erased.`);
  }
  const base = baseOf(store);
  // Said again here: the sign-in may have ended since the warning was drawn.
  const signedIn = !!import.meta.env.VITE_PUTER_APP && token() !== null && !cloudLink(profileView(base, id))?.signedOut;
  resetProfile(base, id, resetId(Date.now(), Math.random().toString(36).slice(2, 10)), signedIn);
}

export function ResetModal({ profile }: { profile?: ProfileId | undefined }) {
  const { game, open, close, closeAll } = useUi();
  const [armed, setArmed] = useState(false);
  const [wrong, setWrong] = useState('');
  const early = useRef(false);
  const busy = useRef(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setArmed(true), ARM);
    return () => clearTimeout(timer);
  }, []);
  // Settled as the sheet opens: the erasing changes what is in use.
  const [on] = useState(() => {
    const id = profile ?? activeProfile();
    const mine = id === activeProfile();
    const storage = !store || mine ? store : profileView(baseOf(store), id);
    return {
      id, mine, storage,
      // The one not open is always named: "your progress" would mean what is on the screen.
      name: !mine || named(id, anything(game.meta.peek(), game.hasSavedRun.peek())),
      save: mine || !storage ? null : { meta: loadMeta(storage), run: loadRun(storage) !== null },
    };
  });
  const { id, mine, storage, name } = on;
  if (!storage) return null;
  const link = linkNow(storage);

  const erase = async (): Promise<void> => {
    // A press that began before the button was ready is not a choice made about it.
    if (!armed || early.current || busy.current) { early.current = false; return; }
    busy.current = true;
    setWrong('');
    try {
      await eraseProfile(id, name);
    } catch (err) {
      busy.current = false;
      setWrong((err as Error).message);
      return;
    }
    const said = name ? { profile: id } : {};
    // The one that is not open: nothing of it is in memory, so the page stays.
    if (!mine) {
      refreshOther();
      // Its clean save goes up without waiting for the next launch.
      if (import.meta.env.VITE_PUTER_APP) chunk.peek()?.syncOther();
      close();
      open({ id: 'reset-done', ...said });
      return;
    }
    // A fresh start of the whole game, unless there is no way to load it again.
    if (navigator.onLine || navigator.serviceWorker?.controller) {
      try { sessionStorage.setItem(DONE, String(name ? id : 0)); } catch { /* no word after the reload */ }
      location.reload();
    } else {
      closeAll();
      initHints(storage);
      (game as CloudGame).adopt();
      open({ id: 'reset-done', ...said });
    }
  };
  const press = (): void => { early.current = !armed; };

  return (
    <Modal title={name ? `Reset Profile ${id}?` : 'Reset progress?'} class="reset">
      {/* A key held down presses nothing here, however long it is held. */}
      <div class="reset-body" onKeyDownCapture={(e) => { if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault(); }}>
        <p>
          {name ? `This erases everything in Profile ${id}. It starts again from nothing. Profile ${3 - id} is not touched.`
            : 'This erases your progress and starts you again as a new player.'}
        </p>
        <ul>{losses(on.save?.meta ?? game.meta.value, on.save?.run ?? game.hasSavedRun.value).map((line) => <li key={line}>{line}</li>)}</ul>
        <p>Sound, controls and comfort settings stay.{import.meta.env.VITE_PUTER_APP && link ? (link.signedOut ? ' So does your Puter account.' : ' So do your Puter sign-in and account.') : ''}</p>
        {import.meta.env.VITE_PUTER_APP && link ? <p class="reset-cloud">{cloudWarning(link, name ? id : undefined)}</p> : null}
        <p class="reset-copy">
          {mine ? 'To keep a copy, first copy your code in Move progress.' : `To keep a copy, play Profile ${id} first and copy its code in Move progress.`}
        </p>
        <div class="reset-acts">
          {/* With the answers, so that it is in sight whenever they are. */}
          <p class="reset-final">This cannot be undone.</p>
          {wrong && <p class="wrong" role="alert">{wrong}</p>}
          <Button autofocus onClick={close}>{name ? `Keep Profile ${id}` : 'Keep my progress'}</Button>
          <span onKeyDownCapture={(e) => { if (!e.repeat) press(); }} onPointerDownCapture={press}>
            <Button kind="primary" off={!armed} onClick={() => void erase()}>{name ? `Erase Profile ${id}` : 'Erase my progress'}</Button>
          </span>
        </div>
      </div>
    </Modal>
  );
}

export function ResetDone({ profile }: { profile?: ProfileId | undefined }) {
  const { close } = useUi();
  const read = (): CloudLink | null => linkNow(profile && profile !== activeProfile() && store ? profileView(baseOf(store), profile) : store);
  const [link, setLink] = useState(read);
  // The upload may finish while this is up.
  useEffect(() => {
    const timer = window.setInterval(() => setLink(read()), 500);
    return () => clearInterval(timer);
  }, []);
  return (
    <Modal title={profile ? `Profile ${profile} is reset` : 'Progress reset'} class="list confirm reset-done">
      <p role="status">
        {profile ? `Profile ${profile} is empty again. Profile ${3 - profile} has not changed.` : 'You are starting again as a new player.'}
        {import.meta.env.VITE_PUTER_APP && link ? ` ${cloudAfter(link, profile)}` : ''}
      </p>
      <Button autofocus onClick={close}>OK</Button>
    </Modal>
  );
}

/** Says that it happened, once the game has loaded again, and keeps what is held in memory in step with a reset. */
export function ResetMoment() {
  const { game, open } = useUi();
  useEffect(() => {
    let was: string | null;
    try {
      was = sessionStorage.getItem(DONE);
      if (was === null) return;
      sessionStorage.removeItem(DONE);
    } catch { return; }
    const said = was === '1' || was === '2' ? { profile: was === '1' ? 1 : 2 } as const : {};
    // After the screen has settled: arriving on it puts away whatever was open.
    window.setTimeout(() => open({ id: 'reset-done', ...said }));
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
