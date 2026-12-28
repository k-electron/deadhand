import { render } from 'preact';
import type { GameController } from '../game/contracts';
import { App } from './app';
import { createUi, UiContext } from './context';
import './theme.css';
import './screens.css';
import './hud.css';

export function mountUi(el: HTMLElement, game: GameController): void {
  render(
    <UiContext.Provider value={createUi(game)}>
      <App />
    </UiContext.Provider>,
    el,
  );
}
