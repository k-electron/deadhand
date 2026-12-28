import { useSignal, useSignalEffect, type Signal } from '@preact/signals';
import { useRef } from 'preact/hooks';
import { cardName } from '../../run/rewards';
import { viceById } from '../../run/vices';
import type { GameEvent } from '../../shared/types';
import { comfort } from '../comfort';
import { useUi } from '../context';
import { device, mouseSeen } from '../../game/input';
import { movePrompt, playPrompt, prompt } from '../prompts';
import { useHudEffect } from './use-hud';

interface Toast { id: number; text: string; tone: 'info' | 'bad' | 'good' }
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
  const dashShownAt = useRef<number | null>(null);
  const handSize = useSignal(7);
  const mark = (step: Step): void => { if (!done.peek()[step]) done.value = { ...done.peek(), [step]: true }; };

  useHudEffect((w) => {
    handSize.value = w.hand.cards.length;
    if (Math.hypot(w.player.vx, w.player.vy) > 60) {
      movedAt.current ??= w.time;
      if (w.time - movedAt.current > 0.6) mark('move');
    }
    if (w.hand.selected.length > 0) mark('pick');
    // The last hint is advice, not a task: it leaves on its own.
    if (done.peek().play) {
      dashShownAt.current ??= w.realTime;
      if (w.realTime - dashShownAt.current > 6) mark('dash');
    }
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
  const pad = device.value === 'pad';
  const text: Record<Step, string> = {
    move: touch
      ? `Time only moves when you do. Drag ${comfort.value.thumb === 'both' ? 'on the left' : 'the table'} to move, and moving deals you cards.`
      : `Time only moves when you do. Move with ${movePrompt()}, and moving deals you cards.`,
    pick: touch
      ? 'Stand still to think. Tap matching cards, or tap Best.'
      : pad
        ? `Stand still to think. Choose with ${prompt('cardPrev')} and ${prompt('cardNext')}, pick with ${prompt('cardToggle')}, or ${prompt('best')} for the best.`
        : `Stand still to think. Pick matching cards (1-${handSize.value}${mouseSeen.value ? ' or click' : ''}), or press ${prompt('best')} for the best.`,
    play: touch
      ? 'Now tap Play to throw the hand at the nearest enemy.'
      : pad
        ? `Now press ${playPrompt()} to throw it. The right stick aims.`
        : mouseSeen.value
          ? `Now aim with the mouse and click the table (or press ${prompt('play')}) to throw it.`
          : `Now press ${prompt('play')} to throw the hand at the nearest enemy.`,
    dash: touch ? 'Cornered? Dash goes straight through bullets.' : `Cornered? ${prompt('dash')} dashes straight through bullets.`,
  };
  return <p key={step} class="hint" role="status">{text[step]}</p>;
}
