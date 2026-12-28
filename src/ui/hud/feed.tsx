import { useSignal, useSignalEffect, type Signal } from '@preact/signals';
import { useRef } from 'preact/hooks';
import { cardName } from '../../run/rewards';
import { viceById } from '../../run/vices';
import type { GameEvent } from '../../shared/types';
import { useUi } from '../context';
import { useHudEffect } from './use-hud';

export interface Toast { id: number; text: string; tone: 'info' | 'bad' | 'good' }
const LIFE_MS = 1900;
const SHOWN = 3;

function describe(e: GameEvent): Omit<Toast, 'id'> | null {
  switch (e.t) {
    case 'viceTriggered': return { text: [viceById(e.viceId)?.name ?? e.viceId, e.text].filter(Boolean).join(': '), tone: 'good' };
    case 'reshuffle': return { text: 'Discards reshuffled', tone: 'info' };
    case 'handDenied': return { text: e.reason, tone: 'bad' };
    case 'wave': return e.waves > 1 ? { text: e.wave === e.waves ? 'Last wave' : `Wave ${e.wave}`, tone: 'info' } : null;
    case 'shatter': return { text: `${cardName(e.card)} shattered`, tone: 'bad' };
    case 'goldStolen': return { text: `${e.amount} gold stolen. Catch the thief.`, tone: 'bad' };
    case 'heal': return { text: `Healed ${e.amount}`, tone: 'good' };
    case 'cleared': return { text: 'Room cleared', tone: 'good' };
    case 'playerDied': return { text: 'Dead. Again.', tone: 'bad' };
    default: return null;
  }
}

/** Short messages from combat events. `push` lets the HUD add its own. */
export function useToasts(): { list: Signal<readonly Toast[]>; push(t: Omit<Toast, 'id'>): void } {
  const { game } = useUi();
  const list = useSignal<readonly Toast[]>([]);
  const nextId = useRef(0);
  // Whatever is in the signal at mount belongs to the previous fight.
  const stale = useRef(game.events.peek());

  const push = (t: Omit<Toast, 'id'>): void => {
    const id = ++nextId.current;
    list.value = [...list.peek().filter((x) => x.text !== t.text), { ...t, id }].slice(-SHOWN);
    setTimeout(() => { list.value = list.peek().filter((x) => x.id !== id); }, LIFE_MS);
  };

  useSignalEffect(() => {
    const events = game.events.value;
    if (events === stale.current) return;
    for (const e of events) {
      const t = describe(e);
      if (t) push(t);
    }
  });

  return { list, push };
}

export function Toasts({ list }: { list: Signal<readonly Toast[]> }) {
  return (
    <ol class="toasts" aria-live="polite">
      {list.value.map((t) => <li key={t.id} class={t.tone}>{t.text}</li>)}
    </ol>
  );
}

type Step = 'move' | 'pick' | 'play' | 'dash';

/** One hint at a time on the very first fight; each goes away once the player does it. */
export function Tutorial() {
  const { game } = useUi();
  const done = useSignal<Record<Step, boolean>>({ move: false, pick: false, play: false, dash: false });
  const movedAt = useRef<number | null>(null);
  const handSize = useSignal(7);
  const mark = (step: Step): void => { if (!done.peek()[step]) done.value = { ...done.peek(), [step]: true }; };

  useHudEffect((w) => {
    handSize.value = w.hand.cards.length;
    if (Math.hypot(w.player.vx, w.player.vy) > 60) {
      movedAt.current ??= w.time;
      if (w.time - movedAt.current > 0.6) mark('move');
    }
    if (w.hand.selected.length > 0) mark('pick');
  });
  useSignalEffect(() => {
    for (const e of game.events.value) {
      if (e.t === 'handPlayed') mark('play');
      else if (e.t === 'dash') mark('dash');
    }
  });

  if (game.meta.value.tutorialDone) return null;
  const d = done.value;
  const step: Step | null = !d.move ? 'move' : !d.play ? (d.pick ? 'play' : 'pick') : !d.dash ? 'dash' : null;
  if (!step) return null;
  const touch = game.touch.value;
  const text: Record<Step, string> = {
    move: touch ? 'Drag on the left to move. Time moves with you.' : 'Move with WASD to make time flow',
    pick: touch ? 'Tap cards to pick them' : `Pick cards with 1-${handSize.value} or click`,
    play: touch ? 'Tap Play to throw the hand' : 'Click the table to play the hand',
    dash: touch ? 'Tap Dash to slip through' : 'Space to dash',
  };
  return <p key={step} class="hint" role="status">{text[step]}</p>;
}
