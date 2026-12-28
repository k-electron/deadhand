import { useComputed, useSignalEffect, type ReadonlySignal } from '@preact/signals';
import type { World } from '../../shared/types';
import { useUi } from '../context';

/** A value picked from the world. Components reading it re-render only when it changes. */
export function useHud<T extends string | number | boolean>(select: (w: World) => T, idle: T): ReadonlySignal<T> {
  const { game } = useUi();
  return useComputed(() => {
    const frame = game.hud.value;
    return frame ? select(frame.world) : idle;
  });
}

/** For bars that move every frame: write the DOM directly, and only when the value differs. */
export function useHudEffect(write: (w: World) => void): void {
  const { game } = useUi();
  useSignalEffect(() => {
    const frame = game.hud.value;
    if (frame) write(frame.world);
  });
}

/** Buttons that act on press. Taking focus would let Space or Enter click them again mid-fight. */
export function press(action: () => void) {
  return {
    onPointerDown: (e: PointerEvent) => {
      e.preventDefault();
      if (e.button === 0) action();
    },
    // Keyboard and assistive tech send a click with no pointer behind it.
    onClick: (e: MouseEvent) => { if (e.detail === 0) action(); },
  };
}
