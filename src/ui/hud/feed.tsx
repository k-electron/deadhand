import { useSignal, useSignalEffect, type Signal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { cardName } from '../../run/rewards';
import { viceById } from '../../run/vices';
import { TUNING } from '../../sim/config';
import { hitPrice } from '../../sim/enemyConfig';
import type { CharacterId, GameEvent, World } from '../../shared/types';
import { comfort } from '../comfort';
import { useUi } from '../context';
import { characterHint, INTRO, stepHint, type Step } from '../disclose';
import { FightHints } from '../hints/fight';
import { useHintMode } from '../hints/prefs';
import { device, mouseSeen } from '../../game/input';
import { movePrompt, playPrompt, prompt } from '../prompts';
import { drawState } from './hand';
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

  // A discard that comes back is said as it comes, or its rule is never learned. At the practice table the lesson's
  // panel is the one thing that speaks, and discards are handed out there, not earned.
  const held = useRef({ world: null as World | null, left: 0 });
  useHudEffect((w) => {
    const h = held.current;
    if (!game.practice.peek() && h.world === w && w.hand.discardsLeft > h.left) push({ text: `+1 discard: one for every ${TUNING.hand.killsPerDiscard} kills`, tone: 'good' });
    h.world = w;
    h.left = w.hand.discardsLeft;
  });

  useSignalEffect(() => {
    const events = game.events.value;
    if (events === stale.current || game.practice.peek()) return;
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

/** Real seconds a hint that asks nothing of the player stays up. */
const READ = { deal: 5, dash: 6, who: 9, blood: 7 };
type Note = 'who' | 'blood';

/** A newcomer is coached; anyone else keeps the few notes they always had; with hints off there is nothing. */
export function Tutorial() {
  const mode = useHintMode();
  if (mode === 'off') return null;
  return mode === 'teach' ? <FightHints /> : <Basics />;
}

/**
 * One hint at a time. The first fight walks through moving, picking and playing, each going away once done.
 * Apart from that, a character with other rules, and the first drop of blood, are explained when they turn up.
 */
function Basics() {
  const { game } = useUi();
  const done = useSignal<Record<Step, boolean>>({ move: false, pick: false, play: false, deal: false, dash: false });
  const movedAt = useRef<number | null>(null);
  const shownAt = useRef<Partial<Record<keyof typeof READ, number>>>({});
  const held = useSignal(game.hud.peek()?.world.hand.cards.length ?? 0);
  const full = useSignal(true);
  const character = useSignal<CharacterId>(game.run.peek()?.character ?? 'gunslinger');
  const price = useSignal(0);
  const note = useSignal<Note | null>(null);
  const mark = (step: Step): void => { if (!done.peek()[step]) done.value = { ...done.peek(), [step]: true }; };
  /** True once `id` has been up for its time. */
  const read = (id: keyof typeof READ, now: number): boolean => now - (shownAt.current[id] ??= now) > READ[id];
  // A note cut short by the end of the fight has still been seen.
  useEffect(() => () => {
    if (note.peek() === 'who') game.learn(`who:${character.peek()}`);
    if (note.peek() === 'blood') game.learn('blood');
  }, []);

  useHudEffect((w) => {
    held.value = w.hand.cards.length;
    full.value = drawState(w) === 'full';
    character.value = w.run.character;
    price.value = hitPrice(w.run) * (w.run.laws.includes('double') ? 2 : 1);
    if (Math.hypot(w.player.vx, w.player.vy) > 60) {
      movedAt.current ??= w.time;
      if (w.time - movedAt.current > 0.6) mark('move');
    }
    if (w.hand.selected.length > 0) mark('pick');

    const learned = game.learned.peek();
    if (note.peek() === null) {
      if (price.value > 0 || w.run.character === 'undertaker') { if (!learned.has(`who:${w.run.character}`)) note.value = 'who'; }
      if (note.peek() === null && w.player.blood >= 1 && !learned.has('blood')) note.value = 'blood';
    }
    const up = note.peek();
    if (up && read(up, w.realTime)) {
      note.value = null;
      game.learn(up === 'who' ? `who:${w.run.character}` : 'blood');
    }
    // The last two hints are advice, not tasks: they leave on their own.
    if (up || !done.peek().play) return;
    if (!done.peek().deal && !full.value) { if (read('deal', w.realTime)) mark('deal'); }
    else if (!done.peek().dash && read('dash', w.realTime)) mark('dash');
  });
  useSignalEffect(() => {
    for (const e of game.events.value) {
      if (e.t === 'handPlayed') mark('play');
      else if (e.t === 'dash') mark('dash');
    }
  });

  const say = (key: string, text: string) => <p key={key} class="hint" role="status">{text}</p>;
  if (note.value === 'who') return say('who', characterHint(character.value, price.value) ?? '');
  if (note.value === 'blood') return say('blood', `Blood: ${INTRO.blood}`);
  if (game.meta.value.tutorialDone) return null;
  const d = done.value;
  const step: Step | null = !d.move ? 'move' : !d.play ? (d.pick ? 'play' : 'pick') : !d.deal && !full.value ? 'deal' : !d.dash ? 'dash' : null;
  if (!step) return null;
  const pad = device.value === 'pad';
  return say(step, stepHint(step, {
    character: character.value,
    held: held.value,
    device: game.touch.value ? 'touch' : pad ? 'pad' : 'keys',
    drag: comfort.value.thumb === 'both' ? 'on the left' : 'the table',
    move: movePrompt(), prev: prompt('cardPrev'), next: prompt('cardNext'), toggle: prompt('cardToggle'),
    best: prompt('best'), play: pad ? playPrompt() : prompt('play'), dash: prompt('dash'),
    mouse: mouseSeen.value,
  }));
}
