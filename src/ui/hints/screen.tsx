// Explanations on the screens between fights: one line at most on a screen, in the flow, taking no press.
import { useEffect, useRef, useState } from 'preact/hooks';
import { device } from '../../game/input';
import { reachable } from '../../run/run';
import { useUi, type Ui } from '../context';
import { BRIEF, lessonText, type Concept } from '../disclose';
import { hintContext, waveButtonFree, waveKeyFree, waveLabel } from './fight';
import { outline } from './marks';
import { useHintMode, useMemory } from './prefs';
import { readTime, type Memory } from './rules';
import { AFTER, screenKeys, type ScreenAt, type ScreenFacts } from './screen-rules';
import { onScreen, ReadClock } from './seen';
import { onPadWave, onTapOver } from './tap';

/** The screen that has its line already. Two explanations at once are read as neither. */
const taken = new Map<string, symbol>();

function useSlot(screen: string, wants: boolean): boolean {
  const [me] = useState(() => Symbol());
  const [mine] = useState(() => {
    if (!wants || taken.has(screen)) return false;
    taken.set(screen, me);
    return true;
  });
  useEffect(() => () => { if (taken.get(screen) === me) taken.delete(screen); }, []);
  return mine;
}

/** Longest a line stays past its reading time, in seconds, before it steps back. */
const LINGER = 9;

/** How often a line looks to see whether it can be read, in milliseconds. */
const LOOK = 200;

/**
 * Draws `text` after a beat, keeps its whole place throughout (nothing may move under a finger), lets it go once read and then some, or when tapped or waved away,
 * and remembers how it went: cut short, it may come back the once. Only the time it was on screen counts.
 */
function Line({ id, text, after, memory, done = false, onGone }: { id: string; text: string; after: number; memory: Memory; done?: boolean; onGone?(): void }) {
  const { game } = useUi();
  const [state, setState] = useState<'waiting' | 'up' | 'gone'>(after > 0 ? 'waiting' : 'up');
  const clock = useRef(new ReadClock());
  const read = readTime(text.split(/\s+/).length);
  const ref = useRef<HTMLParagraphElement>(null);

  const record = (): void => {
    const { seconds } = clock.current;
    clock.current = new ReadClock();
    // Never where it could be seen: nothing to remember.
    if (seconds <= 0) return;
    memory.add(seconds >= read || memory.has(`1:${id}`) ? `x:${id}` : `1:${id}`);
  };

  useEffect(() => {
    if (state === 'up') {
      const look = (): void => {
        const seen = !!ref.current && onScreen(ref.current);
        if (clock.current.tick(performance.now(), seen) >= read + LINGER) setState('gone');
      };
      look();
      const timer = setInterval(look, LOOK);
      return () => clearInterval(timer);
    }
    if (state === 'waiting') {
      const timer = setTimeout(() => setState('up'), after * 1000);
      return () => clearTimeout(timer);
    }
    record();
    onGone?.();
    return undefined;
  }, [state]);

  useEffect(() => { if (done) setState('gone'); }, [done]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => { if (e.code === 'KeyH' && !e.repeat && waveKeyFree()) setState((s) => (s === 'up' ? 'gone' : s)); };
    const untap = onTapOver(() => ref.current, () => setState((s) => (s === 'up' ? 'gone' : s)));
    const unpad = onPadWave(() => { if (waveButtonFree()) setState((s) => (s === 'up' ? 'gone' : s)); });
    window.addEventListener('keydown', onKey, { passive: true });
    return () => {
      window.removeEventListener('keydown', onKey);
      untap();
      unpad();
      record();
    };
  }, []);

  const key = waveLabel(game.touch.value);
  return (
    <p ref={ref} class={`intro coach-screen${state === 'up' ? '' : ' away'}`} data-hint-key={id} role="status">
      {text}{game.touch.value ? <i aria-hidden="true"> ×</i> : device.value === 'pad' && key && <kbd aria-hidden="true">{key}</kbd>}
    </p>
  );
}

function factsFor(ui: Ui): ScreenFacts | null {
  const { game } = ui;
  const run = game.run.peek();
  if (!run) return null;
  const s = game.screen.peek();
  const next = s.id === 'map' ? reachable(run).map((id) => run.map.nodes.find((n) => n.id === id)!.kind) : [];
  const offers = s.id === 'shop' ? s.shop.items.map((i) => i.offer) : [];
  return {
    act: run.act,
    cleared: run.stats.roomsCleared,
    hp: run.hp,
    maxHp: run.maxHp,
    eliteNext: next.includes('elite'),
    restNext: next.includes('rest'),
    foilOffered: offers.some((o) => o.kind === 'card' && !!o.card.foil),
    canBuy: s.id === 'shop' && s.shop.items.some((i) => !i.sold && i.price <= run.gold),
    lost: s.id === 'end' && !s.won,
  };
}

/** Lights the thing on the screen the words are about. */
const SPOTS: Partial<Record<string, string>> = { 'map-elite': '.node.k-elite.open', 'map-hurt': '.node.k-rest.open' };

function ScreenTip({ at }: { at: ScreenAt }) {
  const ui = useUi();
  const { game } = ui;
  const memory = useMemory()();
  const [key] = useState(() => {
    const f = factsFor(ui);
    return (f && screenKeys(at, f).find((k) => !memory.has(`x:${k}`))) ?? '';
  });
  const mine = useSlot(game.screen.peek().id, !!key);
  const [gone, setGone] = useState(false);

  // Buying is proof enough that the shop is understood.
  void game.rev.value;
  const s = game.screen.value;
  const bought = s.id === 'shop' && (s.shop.items.some((i) => i.sold) || s.shop.removalUsed);
  useEffect(() => {
    if (!bought) return;
    memory.add('x:shop');
    if (s.id === 'shop' && s.shop.removalUsed) memory.add('x:cut');
  }, [bought]);

  useEffect(() => {
    const spot = mine && !gone && SPOTS[key] ? document.querySelectorAll(SPOTS[key]!) : [];
    spot.forEach((el) => outline(el, true));
    return () => spot.forEach((el) => outline(el, false));
  }, [gone]);

  const done = bought && (key === 'shop' || key === 'cut');
  const [late] = useState(done);
  if (!mine || late) return null;
  // A choice already made leaves nothing to advise.
  if ((s.id === 'rest' || s.id === 'event') && s.outcome) return null;
  return <Line id={key} text={lessonText(key, hintContext(game, 0))} after={AFTER[at]} memory={memory} done={done} onGone={() => setGone(true)} />;
}

/** The newcomer's line for a screen; nothing at all for anyone else. */
export function Tip({ at }: { at: ScreenAt }) {
  return useHintMode() === 'teach' ? <ScreenTip at={at} /> : null;
}

/** A concept explained once, as `Intro` does, but one to a screen and not counted told until it could be read. */
export function TaughtIntro({ id }: { id: Concept }) {
  const { game } = useUi();
  const memory = useMemory()();
  // Blood is explained in a fight too, by the same words near enough: once between them.
  const key = id === 'blood' ? 'blood' : `intro:${id}`;
  const [fresh] = useState(() => !memory.has(`x:${key}`));
  const mine = useSlot(game.screen.peek().id, fresh);
  // Meters and racks are drawn once their thing has been met.
  useEffect(() => { if (mine) game.learn(id); }, []);
  return mine ? <Line id={key} text={BRIEF[id]} after={0} memory={memory} /> : null;
}
