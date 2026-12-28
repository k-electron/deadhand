import { render } from 'preact';
import type { GameController } from '../game/contracts';
import { App } from './app';
import { createUi, UiContext } from './context';
import { initHaptics } from './haptics';
import { secondFingerClicks } from './touch';
import './theme.css';
import './screens.css';
import './hud.css';
import './app.css';

export function mountUi(el: HTMLElement, game: GameController): void {
  secondFingerClicks(el);
  initHaptics(game);
  render(
    <UiContext.Provider value={createUi(game)}>
      <App />
    </UiContext.Provider>,
    el,
  );
}
