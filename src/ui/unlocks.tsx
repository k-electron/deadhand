import { useSignal, useSignalEffect } from '@preact/signals';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { plain } from '../codex';
import type { Unlock } from '../game/contracts';
import { contractById, rewardKind } from '../run/contracts';
import { useUi } from './context';
import { INTRO } from './disclose';
import { Icon } from './icons';
import { topLayer } from './nav';
import { clear, type Box } from './place';

const LIFE_MS = 4200;
const SHOWN = 3;

/** Completed contracts, called out where nothing is pressed or watched. Never takes a click. */
export function Unlocks() {
  const { game } = useUi();
  const list = useSignal<readonly (Unlock & { key: number })[]>([]);
  const waiting = useSignal<readonly (Unlock & { key: number })[]>([]);
  const next = useRef(0);
  /** The toast that also says what a contract is. */
  const first = useRef(0);
  const stale = useRef(game.unlocks.peek());
  const box = useRef<HTMLOListElement>(null);

  useSignalEffect(() => {
    const fresh = game.unlocks.value;
    if (fresh === stale.current) return;
    stale.current = fresh;
    waiting.value = [...waiting.peek(), ...fresh.map((u) => ({ ...u, key: ++next.current }))];
  });

  // Nothing is called out over a fight: they wait until the room is done, and only then start to fade.
  useSignalEffect(() => {
    const screen = game.screen.value.id;
    const due = waiting.value;
    if (!due.length || screen === 'combat') return;
    waiting.value = [];
    // The end screen lists them itself.
    if (screen === 'end') return;
    if (!game.learned.peek().has('contracts')) {
      // On the newest, which is the one left showing where there is only room for one.
      first.current = due[due.length - 1]!.key;
      game.learn('contracts');
    }
    list.value = [...list.peek(), ...due].slice(-SHOWN);
    for (const { key } of due) setTimeout(() => { list.value = list.peek().filter((x) => x.key !== key); }, LIFE_MS);
  });

  const screen = game.screen.value.id;
  const shown = screen === 'end' || screen === 'combat' ? [] : list.value;

  useLayoutEffect(() => {
    const el = box.current;
    const area = el?.parentElement?.querySelector('.tip-area');
    if (!el || !area || !shown.length) return;
    const taken = (): Box[] => [...topLayer()?.querySelectorAll('button, input, .node, .deck-grid li, [role="button"]') ?? []]
      .map((other) => other.getBoundingClientRect()).filter((r) => r.width && r.height);
    const move = (): void => {
      const bounds = area.getBoundingClientRect();
      const find = () => clear(el.offsetWidth, el.offsetHeight, bounds, taken());
      el.classList.remove('crowded');
      let spot = find();
      // No room for the stack anywhere: show the newest by itself.
      if (!spot.free) {
        el.classList.add('crowded');
        spot = find();
      }
      const root = el.offsetParent?.getBoundingClientRect();
      if (root) el.style.translate = `${Math.round(spot.left - root.left)}px ${Math.round(spot.top - root.top)}px`;
    };
    move();
    // A window can open, or the page scroll, under a call-out that is already up. It stays put unless it now lies on something.
    const watch = setInterval(() => {
      const at = el.getBoundingClientRect();
      if (taken().some((r) => r.left < at.right && r.right > at.left && r.top < at.bottom && r.bottom > at.top)) move();
    }, 200);
    return () => clearInterval(watch);
  }, [shown.length, list.value, screen]);

  if (screen === 'end' || screen === 'combat') return null;
  return (
    <ol class="unlocks" aria-live="polite" ref={box}>
      {shown.map((u) => {
        const x = contractById(u.id);
        return (
          <li key={u.key}>
            <Icon name="star" />
            <span>
              <b>Contract done: {u.name}</b>
              {x && `${x.goal} `}
              Unlocked {x ? `${plain(rewardKind(x))}: ` : ''}{u.prize}. +{u.markers} markers.
              {u.key === first.current && <em>{INTRO.contracts}</em>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
