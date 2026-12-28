import { useSignal, useSignalEffect } from '@preact/signals';
import { useRef } from 'preact/hooks';
import type { Unlock } from '../game/contracts';
import { useUi } from './context';
import { Icon } from './icons';

const LIFE_MS = 4200;
const SHOWN = 3;

/** Completed contracts, called out over whatever is on screen. Never takes a click. */
export function Unlocks() {
  const { game } = useUi();
  const list = useSignal<readonly (Unlock & { key: number })[]>([]);
  const next = useRef(0);
  const stale = useRef(game.unlocks.peek());

  useSignalEffect(() => {
    const fresh = game.unlocks.value;
    if (fresh === stale.current) return;
    stale.current = fresh;
    for (const u of fresh) {
      const key = ++next.current;
      list.value = [...list.peek(), { ...u, key }].slice(-SHOWN);
      setTimeout(() => { list.value = list.peek().filter((x) => x.key !== key); }, LIFE_MS);
    }
  });

  // The end screen lists them itself.
  if (game.screen.value.id === 'end') return null;
  return (
    <ol class="unlocks" aria-live="polite">
      {list.value.map((u) => (
        <li key={u.key}>
          <Icon name="star" />
          <span><b>{u.name}</b>Unlocked {u.prize}. +{u.markers} markers.</span>
        </li>
      ))}
    </ol>
  );
}
