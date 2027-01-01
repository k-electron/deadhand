import { signal, type Signal } from '@preact/signals';
import { createContext } from 'preact';
import { useContext } from 'preact/hooks';
import type { GameController } from '../game/contracts';
import type { ProfileId } from '../run/profiles';
import type { CodexView } from './codex/model';

/** Overlays the UI owns itself. Pause and card picks come from the controller. */
export type Overlay =
  | { id: 'settings' }
  | { id: 'controls' }
  | { id: 'deck' }
  | { id: 'menu' }
  | { id: 'install' }
  | { id: 'transfer' }
  /** The two profiles, and what can be done with each. */
  | { id: 'profiles' }
  /** `profile`: the open one when not given. */
  | { id: 'reset'; profile?: ProfileId }
  /** `profile`: the one that was reset, where the words name it. */
  | { id: 'reset-done'; profile?: ProfileId }
  /** Cloud save: its sheet, the question it may ask, and the check before deleting. Only in a build that has it. */
  | { id: 'cloud' }
  | { id: 'choice' }
  | { id: 'cloud-delete' }
  /** Put once before a run to someone who has not said whether to sign in; `then` is what they were about to do. */
  | { id: 'cloud-ask'; then(): void }
  | { id: 'codex'; view: CodexView }
  | { id: 'door'; node: number }
  | { id: 'vice'; vice: string }
  | { id: 'confirm'; title: string; text: string; yes: string; onYes(): void };

export interface Ui {
  game: GameController;
  overlays: Signal<readonly Overlay[]>;
  open(o: Overlay): void;
  close(): void;
  closeAll(): void;
}

export function createUi(game: GameController): Ui {
  const overlays = signal<readonly Overlay[]>([]);
  return {
    game,
    overlays,
    open(o) { game.uiSound('click'); overlays.value = [...overlays.value, o]; },
    close() { game.uiSound('click'); overlays.value = overlays.value.slice(0, -1); },
    closeAll() { if (overlays.peek().length) overlays.value = []; },
  };
}

export const UiContext = createContext<Ui | null>(null);

export function useUi(): Ui {
  const ui = useContext(UiContext);
  if (!ui) throw new Error('UI context missing');
  return ui;
}
