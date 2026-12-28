// Android's back gesture in the installed app: it pauses a fight or goes back one step, and only leaves from
// the title. One history entry stands guard while there is somewhere to go back to. Android only: elsewhere
// an entry would switch on a swipe that takes the player out of a fight, and a desktop is left alone.
import { effect } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import type { Screen } from '../game/contracts';
import type { Ui } from './context';

export type BackStep = 'leave' | 'step' | 'pause' | 'menu' | 'title';

/** What one press of back does from here. 'step' is whatever Escape does. */
export function backStep(screen: Screen['id'], layered: boolean): BackStep {
  if (layered) return 'step';
  switch (screen) {
    case 'title': return 'leave';
    case 'combat': return 'pause';
    case 'map': case 'reward': case 'shop': case 'rest': case 'event': return 'menu';
    case 'end': return 'title';
    default: return 'step';
  }
}

const installedOnAndroid = (): boolean =>
  /Android/i.test(navigator.userAgent) && window.matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches;

const GUARD = 'deadhand-back';

export function useSystemBack(ui: Ui, back: (ui: Ui) => void): void {
  useEffect(() => {
    if (!installedOnAndroid()) return;
    const { game } = ui;
    const layered = (): boolean => ui.overlays.value.length > 0 || game.pick.value !== null || game.paused.value;
    const deep = (): boolean => layered() || game.screen.value.id !== 'title';
    let guarded = (history.state as { at?: string } | null)?.at === GUARD;
    // Our own step back, on the way to the title, is not the player's.
    let ours = false;
    const sync = (want: boolean): void => {
      if (ours || want === guarded) return;
      guarded = want;
      if (want) history.pushState({ at: GUARD }, '');
      else { ours = true; history.back(); }
    };
    const onPop = (): void => {
      if (ours) { ours = false; sync(deep()); return; }
      guarded = false;
      const step = backStep(game.screen.peek().id, layered());
      if (step === 'pause') game.setPaused(true);
      else if (step === 'menu') ui.open({ id: 'menu' });
      else if (step === 'title') game.goto('title');
      else if (step === 'step') back(ui);
      sync(deep());
    };
    window.addEventListener('popstate', onPop);
    const stop = effect(() => sync(deep()));
    return () => {
      stop();
      window.removeEventListener('popstate', onPop);
    };
  }, [ui]);
}
