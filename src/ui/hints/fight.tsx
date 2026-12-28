// The hint of a fight: one short line, or words under an enemy, and a glow on the thing they are about.
// It takes no layout, no pointer and no focus: everything here sits on top and lets presses through.
import { useSignal, useSignalEffect } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import type { GameController } from '../../game/contracts';
import { controls, device, mouseSeen } from '../../game/input';
import { lens } from '../../render/aim-point';
import type { World } from '../../shared/types';
import { comfort } from '../comfort';
import { useUi } from '../context';
import { lessonText, type HintContext } from '../disclose';
import { drawState } from '../hud/hand';
import { useHudEffect } from '../hud/use-hud';
import { movePrompt, playPrompt, prompt } from '../prompts';
import { facts, gather } from './facts';
import { useMemory } from './prefs';
import { Coach, noDeeds, type Marks, type Part, type Shown } from './rules';
import { onTapOver } from './tap';
import './hints.css';

/** The key that waves a hint away, when the player has not given it something else to do. */
const WAVE_KEY = 'KeyH';
export const waveKeyFree = (): boolean => !Object.values(controls.peek().keys).some((codes) => codes.includes(WAVE_KEY));

const PARTS: Record<Part, string> = {
  play: '.act.play', best: '.act.best', discard: '.act.discard', dash: '.act.dash, .dashes',
  pile: '.draw-pile', blood: '.blood', pause: '.pause-button', preview: '.preview',
};

export function hintContext(game: GameController, held: number): HintContext {
  const pad = device.peek() === 'pad';
  return {
    character: game.run.peek()?.character ?? 'gunslinger',
    held,
    device: game.touch.peek() ? 'touch' : pad ? 'pad' : 'keys',
    drag: comfort.peek().thumb === 'both' ? 'on the left' : 'the table',
    move: movePrompt(), prev: prompt('cardPrev'), next: prompt('cardNext'), toggle: prompt('cardToggle'),
    best: prompt('best'), play: pad ? playPrompt() : prompt('play'), dash: prompt('dash'),
    mouse: mouseSeen.peek(),
  };
}

const words = (text: string): number => text.split(/\s+/).filter(Boolean).length;

/** One coach per game, so what it has counted lasts from room to room. */
const coaches = new WeakMap<GameController, Coach>();

interface Box { left: number; top: number; right: number; bottom: number }
const inside = (b: Box, x: number, y: number, r: number): boolean => x + r > b.left && x - r < b.right && y + r > b.top && y - r < b.bottom;

/** Whether the player, an enemy or a shot would be hidden by words drawn in `box`. */
function hides(w: World, box: Box, under: number | undefined): boolean {
  const to = lens.toScreen;
  if (!to) return false;
  const zoom = Math.abs(to(w.player.x + 100, w.player.y).x - to(w.player.x, w.player.y).x) / 100;
  const seen = (o: { x: number; y: number; r: number }): boolean => {
    const at = to(o.x, o.y);
    return inside(box, at.x, at.y, o.r * zoom);
  };
  return seen(w.player) || w.bullets.some((b) => !b.dead && seen(b)) || w.enemies.some((e) => !e.dead && e.id !== under && seen(e));
}

export function FightHints() {
  const { game } = useUi();
  const memory = useMemory()();
  const coach = coaches.get(game) ?? new Coach(memory, (key) => words(lessonText(key, hintContext(game, 8))));
  coaches.set(game, coach);
  coach.setMemory(memory);
  const text = useSignal('');
  const line = useRef<HTMLParagraphElement>(null);
  const deeds = useRef(noDeeds());
  const stale = useRef(game.events.peek());
  const clock = useRef<{ world: World; time: number } | null>(null);
  const lit = useRef<Element[]>([]);
  const spot = useRef({ high: false, loose: false, busy: 0, covered: false, shown: null as Shown | null });

  const light = (hud: Element | null, marks: Marks | null): void => {
    const next: Element[] = [];
    if (hud && marks) {
      const cards = hud.querySelectorAll('.hand .hand-card');
      for (const i of marks.cards ?? []) { const c = cards[i]; if (c) next.push(c); }
      for (const part of marks.parts ?? []) next.push(...hud.querySelectorAll(PARTS[part]));
    }
    for (const el of lit.current) if (!next.includes(el)) el.removeAttribute('data-hint');
    for (const el of next) if (!el.hasAttribute('data-hint')) el.setAttribute('data-hint', '');
    lit.current = next;
  };

  /** Above the hand, or under the enemy it names; up by the wave count if something is there; faint if both are busy. */
  const place = (w: World, hud: Element, shown: Shown, dt: number): void => {
    const el = line.current;
    if (!el) return;
    // The new words are drawn a moment after they are chosen: until then there is nothing to measure.
    el.style.visibility = el.firstElementChild?.textContent === text.peek() ? '' : 'hidden';
    const width = el.offsetWidth;
    const height = el.offsetHeight;
    const frame = hud.getBoundingClientRect();
    const slot = hud.querySelector('.preview-slot');
    const slotBox = slot?.getBoundingClientRect();
    const preview = slot?.querySelector('.preview')?.getBoundingClientRect();
    // Clear of the cards, which the preview's place overlaps by a little.
    const hand = hud.querySelector('.hand')?.getBoundingClientRect();
    const floor = Math.min(preview?.top ?? Infinity, hand?.height ? hand.top : Infinity, slotBox?.bottom ?? frame.bottom - 160) - 8 - frame.top;
    const above = hud.querySelector('.hud-centre')?.getBoundingClientRect();
    const roof = (above?.bottom ?? frame.top + 60) - frame.top + 6;
    const foe = shown.marks.foe === undefined || spot.current.loose ? undefined : w.enemies.find((e) => e.id === shown.marks.foe && !e.dead);
    let left = (frame.width - width) / 2;
    let top = spot.current.high ? roof : floor - height;
    if (foe && lens.toScreen) {
      const at = lens.toScreen(foe.x, foe.y + foe.r);
      left = Math.max(6, Math.min(frame.width - width - 6, at.x - frame.left - width / 2));
      top = Math.max(roof, Math.min(floor - height, at.y - frame.top + 8));
    }
    // The words never lie over the buttons, wherever this screen puts them.
    for (const selector of ['.actions', '.draw-pile']) {
      const b = hud.querySelector(selector)?.getBoundingClientRect();
      const x = left + frame.left;
      const y = top + frame.top;
      if (!b || x >= b.right || x + width <= b.left || y >= b.bottom || y + height <= b.top) continue;
      left = b.left + b.width / 2 > frame.left + frame.width / 2 ? b.left - frame.left - width - 6 : b.right - frame.left + 6;
      left = Math.max(6, Math.min(frame.width - width - 6, left));
    }
    const boxAt = (y: number): Box => ({ left: left + frame.left, top: y + frame.top, right: left + frame.left + width, bottom: y + frame.top + height });
    const busy = hides(w, boxAt(top), foe?.id);
    spot.current.busy = busy ? spot.current.busy + dt : 0;
    // Words that hop about are worse than words that wait: move only after it has stayed in the way.
    // Under a foe in a crowd it can be read by nobody: it lets go of the foe and takes its usual place.
    if (foe && spot.current.busy > 0.4) {
      spot.current.loose = true;
      spot.current.busy = 0;
    } else if (!foe && spot.current.busy > 0.4 && !hides(w, boxAt(spot.current.high ? floor - height : roof), undefined)) {
      spot.current.high = !spot.current.high;
      spot.current.busy = 0;
      top = spot.current.high ? roof : floor - height;
    }
    spot.current.covered = busy;
    el.classList.toggle('faint', busy);
    el.classList.toggle('pinned', !!foe);
    el.style.translate = `${Math.round(left)}px ${Math.round(top)}px`;
  };

  useSignalEffect(() => {
    const events = game.events.value;
    const w = game.hud.peek()?.world;
    if (w && events !== stale.current) gather(deeds.current, w, events);
  });

  useHudEffect((w) => {
    const dt = clock.current?.world === w ? w.realTime - clock.current.time : 0;
    clock.current = { world: w, time: w.realTime };
    let shown: Shown | null = null;
    if (w.status === 'fighting') {
      shown = coach.tick(facts(w, dt, drawState(w) === 'stalled'), deeds.current, spot.current.covered);
      deeds.current = noDeeds();
    } else coach.leave();
    const hud = line.current?.closest('.hud') ?? null;
    const said = shown ? lessonText(shown.key, hintContext(game, w.hand.cards.length)) : '';
    if (said !== text.peek()) { text.value = said; spot.current.high = false; spot.current.loose = false; spot.current.covered = false; }
    spot.current.shown = shown;
    light(hud, shown?.marks ?? null);
    if (shown && hud) place(w, hud, shown, dt);
    else spot.current.covered = false;
  });

  useEffect(() => {
    const wave = (): void => {
      coach.dismiss();
      text.value = '';
      light(null, null);
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.code === WAVE_KEY && !e.repeat && spot.current.shown && waveKeyFree() && !game.paused.peek()) wave();
    };
    const untap = onTapOver(() => line.current, () => { if (spot.current.shown && !game.paused.peek()) wave(); });
    window.addEventListener('keydown', onKey, { passive: true });
    if (new URLSearchParams(location.search).has('debug')) Object.assign(window, { deadhandHints: coach.log });
    return () => {
      window.removeEventListener('keydown', onKey);
      untap();
      light(null, null);
      coach.leave();
    };
  }, []);

  const touch = game.touch.value;
  const said = text.value;
  return (
    <>
      <p class="coach" ref={line} aria-hidden="true" hidden={!said}>
        <span>{said}</span>
        {touch ? <i>×</i> : device.value === 'keys' && waveKeyFree() && <kbd>H</kbd>}
      </p>
      <p class="coach-live" role="status">{said}</p>
    </>
  );
}
