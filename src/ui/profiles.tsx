// Two profiles on screen: the button on the title, the picker behind it, and when the words have to name one.
// docs/PROFILES.md, "On screen".
import './profiles.css';
import { signal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useMemo, useRef, useState } from 'preact/hooks';
import type { GameController } from '../game/contracts';
import { characterById } from '../run/characters';
import {
  activeProfile, inUse, profileStorage, profileSummary, switchProfile, type ProfileId, type ProfileSummary, type SwitchRefusal,
} from '../run/profiles';
import { resetBarred } from '../run/reset';
import { anything } from './cloud/rules';
import { putAway } from './cloud/visit';
import { useUi, type Ui } from './context';
import { when } from './when';
import { Button, Modal } from './widgets';

/** In sessionStorage, across the load a switch makes: the title's cloud card had already been put away. */
const SWITCHED = 'deadhand-switched';

export const otherId = (): ProfileId => (activeProfile() === 1 ? 2 : 1);

/** The profile that is not open. Read once, and again by `refreshOther`: a summary parses a whole save. */
export const other = signal<ProfileSummary>({ state: 'empty', runs: 0, wins: 0, markers: 0, characters: 0, run: null, lastPlayed: null });
export function refreshOther(): void {
  other.value = profileSummary(otherId());
}

/** `mine`: the open one is in use. */
export const both = (mine: boolean): boolean => mine && inUse(other.value);
/** Names are used when both are in use, or this is Profile 2. */
export const named = (id: ProfileId, mine: boolean): boolean => id === 2 || both(mine);
/** `both`, for a screen: by the title's own facts about the open one. */
export function useBoth(): boolean {
  const { game } = useUi();
  return both(anything(game.meta.value, game.hasSavedRun.value));
}

let lasting = false;
/** Once, after the profiles are open. `lasts` is false when the browser keeps nothing: then there is one profile. */
export function initProfiles(lasts: boolean): void {
  lasting = lasts;
  refreshOther();
  if (!import.meta.env.VITE_PUTER_APP) return;
  try {
    if (sessionStorage.getItem(SWITCHED) === null) return;
    sessionStorage.removeItem(SWITCHED);
    putAway.value = true;
  } catch { /* the card shows once more */ }
}

/** Whether the title has the button: never for someone who has not finished a run in either. */
export const profiled = (runs: number): boolean => lasting && (runs > 0 || inUse(other.value));

export function showProfiles(ui: Ui): void {
  refreshOther();
  ui.open({ id: 'profiles' });
}

export function ProfileButton() {
  const ui = useUi();
  const id = activeProfile();
  return (
    <Button class="profile" label={`Profile ${id}. Choose a profile.`} onClick={() => showProfiles(ui)}>
      Profile {id}
    </Button>
  );
}

const count = (n: number, what: string): string => `${n} ${what}${n === 1 ? '' : 's'}`;

function Facts({ p, mine }: { p: ProfileSummary; mine: boolean }) {
  if (p.state === 'newer') return <p>Saved by a newer version of the game. Update to play it.</p>;
  if (p.state === 'unreadable') return <p>This save cannot be read.</p>;
  if (!inUse(p)) {
    return (
      <>
        <p>Nothing here yet.</p>
        {!mine && <p>Starting it leaves Profile {activeProfile()} as it is.</p>}
      </>
    );
  }
  const { run } = p;
  return (
    <>
      <p><b>{count(p.runs, 'run')}, {count(p.wins, 'win')}, {count(p.markers, 'marker')}</b></p>
      <p>{count(p.characters, 'character')}</p>
      <p>
        {run ? `Run waiting: ${characterById(run.character).name.replace(/^The /, '')}, act ${run.act}, ${count(run.rooms, 'room')} cleared` : 'No run waiting'}
      </p>
      {p.lastPlayed && <p>Last played {when(p.lastPlayed)}</p>}
    </>
  );
}

function Card({ id, p, mine, children }: { id: ProfileId; p: ProfileSummary; mine: boolean; children: ComponentChildren }) {
  return (
    <section class="profile-card" aria-label={`Profile ${id}`}>
      <header>
        <h3>Profile {id}</h3>
        {mine && <span class="now">Playing now</span>}
      </header>
      <div class="facts"><Facts p={p} mine={mine} /></div>
      <div class="acts">{children}</div>
    </section>
  );
}

const REFUSED: Record<SwitchRefusal, string> = {
  'not-title': 'Go back to the title screen first.',
  'not-saving': 'This device is not saving anything right now, so the profile cannot be changed.',
  offline: 'You are offline, and this browser has no copy of the game to open again. Connect, then try again.',
};

/** Loads the page again as the other profile, or says why not. */
function changeTo(id: ProfileId, game: GameController): SwitchRefusal | null {
  // A card already put away is not shown again by the load this makes.
  if (import.meta.env.VITE_PUTER_APP && putAway.peek()) {
    try { sessionStorage.setItem(SWITCHED, '1'); } catch { /* it shows once more */ }
  }
  const refused = switchProfile(id, game);
  if (refused) {
    try { sessionStorage.removeItem(SWITCHED); } catch { /* nothing was stored */ }
  }
  return refused;
}

export function ProfilesModal() {
  const { game, open, close } = useUi();
  const [opening, setOpening] = useState(false);
  const [wrong, setWrong] = useState('');
  const pressed = useRef(false);
  const active = activeProfile();
  // The open one too may change under this, as when a cloud save comes down.
  const mine = useMemo(() => profileSummary(active), [game.meta.value, game.hasSavedRun.value]);

  const play = (id: ProfileId): void => {
    if (pressed.current) return;
    pressed.current = true;
    setOpening(true);
    setWrong('');
    const refused = changeTo(id, game);
    if (!refused) return;
    pressed.current = false;
    setOpening(false);
    setWrong(REFUSED[refused]);
  };

  return (
    <Modal title="Profiles" onClose={close} class="profiles">
      {/* A key held down since the title presses nothing here. */}
      <div class="profiles-body" onKeyDownCapture={(e) => { if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault(); }}>
        <p>Two separate sets of progress. Sound, controls and comfort settings are the same in both.</p>
        <div class="profile-cards">
          {([1, 2] as const).map((id) => {
            const here = id === active;
            const p = here ? mine : other.value;
            const used = inUse(p);
            return (
              <Card key={id} id={id} p={p} mine={here}>
                {!here && p.state !== 'newer' && (
                  <Button kind="primary" class="play" autofocus off={opening} onClick={() => play(id)}>
                    {opening ? 'Opening' : used ? 'Play' : 'Start'} Profile {id}
                  </Button>
                )}
                {used && p.state !== 'newer' && !resetBarred(profileStorage(id)) && (
                  <Button label={`Reset Profile ${id}`} off={opening} onClick={() => open({ id: 'reset', profile: id })}>Reset</Button>
                )}
              </Card>
            );
          })}
        </div>
        {wrong && <p class="wrong" role="alert">{wrong}</p>}
      </div>
    </Modal>
  );
}
