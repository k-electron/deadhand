// The hint of a fight: one short line, or words under an enemy, and a glow on the thing they are about.
// It takes no layout, no pointer and no focus: everything here sits on top and lets presses through.
import { useSignal, useSignalEffect } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import type { GameController } from '../../game/contracts';
import { padName } from '../../game/bindings';
import { controls, device, mouseSeen, padStyle } from '../../game/input';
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
import { onPadWave, onTapOver, PAD_WAVE } from './tap';
import './hints.css';

/** The key that waves a hint away, when the player has not given it something else to do. */
const WAVE_KEY = 'KeyH';
export const waveKeyFree = (): boolean => !Object.values(controls.peek().keys).some((codes) => codes.includes(WAVE_KEY));
export const waveButtonFree = (): boolean => !Object.values(controls.peek().pad).some((buttons) => buttons.includes(PAD_WAVE));
/** What to press to wave words away on whatever is in the player's hands; null on touch, where they are tapped. */
export function waveLabel(touch: boolean): string | null {
  if (touch) return null;
  if (device.value === 'pad') return waveButtonFree() ? padName(PAD_WAVE, padStyle.value) : null;
  return waveKeyFree() ? 'H' : null;
}

// Dash lights its button where there is one. With a key to press there is nothing to point at, and the meter in the
// far corner would be a second thing to look for, a screen away from the words.
const PARTS: Record<Part, string> = {
  play: '.act.play', best: '.act.best', discard: '.act.discard', dash: '.act.dash',
  pile: '.draw-pile', preview: '.preview',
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

/** The room a picked hand's preview takes before it has been measured, in pixels. */
const PREVIEW_HEIGHT = 80;
// A passing shot must not make the words blink: it takes a moment in the way to remove them, and a longer clear spell
// to bring them back.
const COVERED_AFTER = 0.2;
const BACK_AFTER = 0.5;
/** Seconds covered before they try another place that is just as near their thing. */
const MOVE_AFTER = 0.4;

/** Somewhere the words may stand, in the HUD's own pixels, with the point that reaches their enemy from there. */
interface Place { left: number; top: number; pin?: { x: number; down: boolean } }

/** Buttons a column of which sits at the side of a wide screen. */
const BUTTONS: readonly Part[] = ['play', 'best', 'discard'];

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

/** Words decided elsewhere, shown the same way. They are instructions, so they are not waved away. */
export type Script = (w: World) => { shown: Shown | null; said: string };

export function FightHints({ script }: { script?: Script }) {
  const { game } = useUi();
  const memory = useMemory()();
  const coach = coaches.get(game) ?? new Coach(memory, (key) => words(lessonText(key, hintContext(game, 8))));
  coaches.set(game, coach);
  coach.setMemory(memory);
  const text = useSignal('');
  const line = useRef<HTMLParagraphElement>(null);
  const ring = useRef<HTMLElement>(null);
  const deeds = useRef(noDeeds());
  const stale = useRef(game.events.peek());
  const clock = useRef<{ world: World; time: number } | null>(null);
  const lit = useRef<Element[]>([]);
  const spot = useRef({ at: -1, busy: 0, calm: 0, covered: false, shown: null as Shown | null });
  const previewHeight = useRef(PREVIEW_HEIGHT);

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

  /** A ring round the enemy the words are about, wherever the words themselves have to go. */
  const circle = (w: World, hud: Element | null, id: number | undefined): void => {
    const el = ring.current;
    if (!el) return;
    const foe = id === undefined ? undefined : w.enemies.find((e) => e.id === id && !e.dead);
    const to = lens.toScreen;
    if (!foe || !hud || !to) { el.hidden = true; return; }
    const at = to(foe.x, foe.y);
    // Well clear of the body, so it reads as drawn round it and not as part of it.
    const r = Math.abs(to(foe.x + foe.r, foe.y).x - at.x) + 15;
    const frame = hud.getBoundingClientRect();
    el.hidden = false;
    el.style.width = el.style.height = `${Math.round(r * 2)}px`;
    el.style.translate = `${Math.round(at.x - frame.left - r)}px ${Math.round(at.y - frame.top - r)}px`;
  };

  /**
   * Beside the thing it is about: by the enemy it names, over the buttons it names, else above the hand in line with
   * what is lit. Where something is in the way it takes another place as near, and where there is none it is not drawn.
   */
  const place = (w: World, hud: Element, shown: Shown, dt: number): void => {
    const el = line.current;
    if (!el) return;
    // The new words are drawn a moment after they are chosen: until then there is nothing to measure.
    const drawn = el.firstElementChild?.textContent === text.peek();
    el.style.visibility = drawn ? '' : 'hidden';
    if (!drawn) return;
    // Where the buttons are a column at the side, words about them are made narrow enough to stand over it.
    const column = !game.touch.peek() && !!shown.marks.parts?.some((p) => BUTTONS.includes(p))
      ? hud.querySelector('.actions')?.getBoundingClientRect() : undefined;
    el.classList.toggle('narrow', !!column);
    const width = el.offsetWidth;
    const height = el.offsetHeight;
    const frame = hud.getBoundingClientRect();
    const slot = hud.querySelector('.preview-slot');
    const slotBox = slot?.getBoundingClientRect();
    const preview = slot?.querySelector('.preview')?.getBoundingClientRect();
    if (preview?.height) previewHeight.current = preview.height;
    // A preview is drawn a few frames after the card is picked: its room is left for it from the first.
    const previewTop = w.hand.selected.length && slotBox ? Math.min(preview?.top ?? Infinity, slotBox.bottom - previewHeight.current) : preview?.top;
    // Clear of the cards, which the preview's place overlaps by a little.
    const hand = hud.querySelector('.hand')?.getBoundingClientRect();
    const floor = Math.min(previewTop ?? Infinity, hand?.height ? hand.top : Infinity, slotBox?.bottom ?? frame.bottom - 160) - 8 - frame.top;
    const above = hud.querySelector('.hud-centre')?.getBoundingClientRect();
    const roof = (above?.bottom ?? frame.top + 60) - frame.top + 6;
    // Under a finger the words keep the margin the cards and buttons have, which also keeps them off a notch's side.
    const row = game.touch.peek() ? hud.querySelector('.table-row')?.getBoundingClientRect() : undefined;
    const lo = row ? row.left - frame.left : 6;
    const hi = row ? row.right - frame.left : frame.width - 6;
    const across = (x: number): number => Math.max(lo, Math.min(hi - width, x));
    const foe = shown.marks.foe === undefined ? undefined : w.enemies.find((e) => e.id === shown.marks.foe && !e.dead);
    const lights = lit.current.map((x) => x.getBoundingClientRect()).filter((b) => b.width > 0);
    const aim = lights.length ? {
      x: (Math.min(...lights.map((b) => b.left)) + Math.max(...lights.map((b) => b.right))) / 2 - frame.left,
      top: Math.min(...lights.map((b) => b.top)) - frame.top,
    } : null;

    const places: Place[] = [];
    // Words can stand beside an enemy only if it is on the screen.
    const there = !!foe && !!lens.toScreen && (({ x, y }) => x >= frame.left && x <= frame.right && y >= frame.top && y <= frame.bottom)(lens.toScreen(foe.x, foe.y));
    if (foe && there && lens.toScreen) {
      const at = lens.toScreen(foe.x, foe.y);
      const r = Math.abs(lens.toScreen(foe.x + foe.r, foe.y).x - at.x) + 15;
      const x = at.x - frame.left;
      const y = at.y - frame.top;
      const left = across(x - width / 2);
      const point = (down: boolean): Place['pin'] => (x - left > 10 && x - left < width - 10 ? { x: x - left, down } : undefined);
      // Under it, over it, then to either side.
      const under = y + r + 8;
      if (under >= roof && under + height <= floor) places.push({ left, top: under, pin: point(false) });
      const over = y - r - 8 - height;
      if (over >= roof && over + height <= floor) places.push({ left, top: over, pin: point(true) });
      const level = Math.max(roof, Math.min(floor - height, y - height / 2));
      if (x + r + 8 + width <= hi) places.push({ left: x + r + 8, top: level });
      if (x - r - 8 - width >= lo) places.push({ left: x - r - 8 - width, top: level });
    } else if (column) {
      places.push({ left: across(column.left + column.width / 2 - frame.left - width / 2), top: Math.max(roof, column.top - frame.top - height - 8) });
    } else if (aim) {
      const left = across(aim.x - width / 2);
      const top = Math.max(roof, Math.min(floor - height, aim.top - height - 8));
      // Right over the cards it means, a point picks one out. Over a button, with cards between, it would pick a card.
      const tips = !shown.marks.parts && aim.top - top - height < 60
        ? lights.map((b) => (b.left + b.right) / 2 - frame.left).sort((p, q) => Math.abs(p - aim.x) - Math.abs(q - aim.x)) : [];
      const x = tips[0] === undefined ? undefined : tips[0] - left;
      places.push({ left, top, pin: x !== undefined && x > 10 && x < width - 10 ? { x, down: true } : undefined });
    }
    // "The circled one" with no circle beside it says nothing: it waits until there is one.
    if (!places.length && !script && shown.marks.foe !== undefined && !shown.key.startsWith('hit:')) {
      spot.current.covered = true;
      el.classList.add('faint');
      return;
    }
    // Words about nothing in particular may go up by the wave count.
    if (!places.length) places.push({ left: across((frame.width - width) / 2), top: floor - height }, { left: across((frame.width - width) / 2), top: roof });

    // The words never lie over the buttons, wherever this screen puts them.
    for (const p of places) {
      for (const selector of ['.actions', '.draw-pile']) {
        const b = hud.querySelector(selector)?.getBoundingClientRect();
        const x = p.left + frame.left;
        const y = p.top + frame.top;
        if (!b || x >= b.right || x + width <= b.left || y >= b.bottom || y + height <= b.top) continue;
        p.left = across(b.left + b.width / 2 > frame.left + frame.width / 2 ? b.left - frame.left - width - 6 : b.right - frame.left + 6);
        p.pin = undefined;
      }
    }
    const taken = (p: Place): boolean => hides(w, { left: p.left + frame.left, top: p.top + frame.top, right: p.left + frame.left + width, bottom: p.top + frame.top + height }, foe?.id);
    const s = spot.current;
    const fresh = s.at < 0;
    if (fresh || s.at >= places.length) s.at = Math.max(0, places.findIndex((p) => !taken(p)));
    let busy = taken(places[s.at]!);
    s.busy = busy ? s.busy + dt : 0;
    // Words that hop about are worse than words that wait: move only after it has stayed in the way.
    if (busy && s.busy > MOVE_AFTER) {
      const free = places.findIndex((p) => !taken(p));
      if (free >= 0) { s.at = free; s.busy = 0; busy = false; }
    }
    s.calm = busy ? 0 : s.calm + dt;
    // Covered words are not drawn at all: half there, over a boss and its shots, they could not be read anyway.
    // A script's words are what to do next, so they stay.
    s.covered = !script && (fresh ? busy : s.covered ? s.calm < BACK_AFTER : s.busy >= COVERED_AFTER);
    const to = places[s.at]!;
    el.classList.toggle('faint', s.covered);
    el.classList.toggle('pinned', !!to.pin);
    el.classList.toggle('down', !!to.pin?.down);
    if (to.pin) el.style.setProperty('--pin', `${Math.round(to.pin.x)}px`);
    el.style.translate = `${Math.round(to.left)}px ${Math.round(to.top)}px`;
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
    let said = '';
    if (script) ({ shown, said } = script(w));
    else {
      if (w.status === 'fighting') {
        shown = coach.tick(facts(w, dt, drawState(w) === 'stalled'), deeds.current, spot.current.covered);
        deeds.current = noDeeds();
      } else coach.leave();
      said = shown ? lessonText(shown.key, hintContext(game, w.hand.cards.length)) : '';
    }
    const hud = line.current?.closest('.hud') ?? null;
    if (said !== text.peek()) { text.value = said; Object.assign(spot.current, { at: -1, busy: 0, calm: 0, covered: false }); }
    spot.current.shown = shown;
    light(hud, shown?.marks ?? null);
    circle(w, hud, shown?.marks.foe);
    if (shown && hud) place(w, hud, shown, dt);
    else spot.current.covered = false;
  });

  useEffect(() => {
    const wave = (): void => {
      coach.dismiss();
      text.value = '';
      light(null, null);
      if (ring.current) ring.current.hidden = true;
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.code === WAVE_KEY && !e.repeat && !script && spot.current.shown && waveKeyFree() && !game.paused.peek()) wave();
    };
    const untap = onTapOver(() => line.current, () => { if (!script && spot.current.shown && !game.paused.peek()) wave(); });
    window.addEventListener('keydown', onKey, { passive: true });
    const unpad = onPadWave(() => { if (!script && spot.current.shown && waveButtonFree() && !game.paused.peek()) wave(); });
    // The preview is drawn before the next look at the HUD: without this the words lie over it for a frame or two.
    const slot = line.current?.closest('.hud')?.querySelector('.preview-slot');
    const drawn = slot && new MutationObserver(() => {
      const w = clock.current?.world;
      const hud = slot.closest('.hud');
      if (w && hud && spot.current.shown) place(w, hud, spot.current.shown, 0);
    });
    if (slot) drawn?.observe(slot, { childList: true });
    if (new URLSearchParams(location.search).has('debug')) Object.assign(window, { deadhandHints: coach.log });
    return () => {
      window.removeEventListener('keydown', onKey);
      untap();
      unpad();
      drawn?.disconnect();
      light(null, null);
      coach.leave();
    };
  }, []);

  const touch = game.touch.value;
  const said = text.value;
  const key = waveLabel(touch);
  return (
    <>
      <i class="coach-ring" ref={ring} aria-hidden="true" hidden />
      <p class="coach" ref={line} aria-hidden="true" hidden={!said}>
        <span>{said}</span>
        {!script && (touch ? <i>×</i> : key && <><kbd>{key}</kbd><i>close</i></>)}
      </p>
      <p class="coach-live" role="status">{said}</p>
    </>
  );
}
