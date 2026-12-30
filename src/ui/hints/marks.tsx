// What words point at: outlines on the cards and buttons, and a ring round an enemy. Used by the fight's hints and by
// the practice lesson. Steady, never blinking: an outline fades in, breathes by opacity alone and fades out.
import { useMemo, useRef } from 'preact/hooks';
import { lens } from '../../render/aim-point';
import type { World } from '../../shared/types';
import type { Marks, Part } from './rules';
import './hints.css';

// Dash lights its button where there is one. With a key to press there is nothing to point at, and the meter in the
// far corner would be a second thing to look for, a screen away from the words.
const PARTS: Record<Part, string> = {
  play: '.act.play', best: '.act.best', discard: '.act.discard', dash: '.act.dash',
  pile: '.draw-pile', preview: '.preview',
};

/** One breath of the glow, in milliseconds, as hints.css has it. */
const BREATH_MS = 1600;
/** As long as the fading out in hints.css. */
const FADE_MS = 150;

/**
 * Outlines `el`, or lets its outline go. Every one takes its place in the breath from the same clock, so that those
 * made at different times still breathe together.
 */
export function outline(el: Element, on: boolean): void {
  if (on) {
    if (el.getAttribute('data-hint') === '') return;
    // One still fading is breathing already, in its place.
    if (!el.hasAttribute('data-hint')) (el as HTMLElement).style.setProperty('--hint-phase', `${-Math.round(performance.now() % BREATH_MS)}ms`);
    el.setAttribute('data-hint', '');
  } else if (el.getAttribute('data-hint') === '') {
    el.setAttribute('data-hint', 'out');
    setTimeout(() => { if (el.getAttribute('data-hint') === 'out') el.removeAttribute('data-hint'); }, FADE_MS);
  }
}

export interface Pointer {
  /** What is outlined at the moment. */
  readonly lit: readonly Element[];
  /** Outlines what `marks` names in this HUD, and nothing else. */
  light(hud: Element | null, w: World | null, marks: Marks | null): void;
  /** Keeps the ring round the enemy `id`, or lets it go. */
  circle(w: World, hud: Element | null, id: number | undefined): void;
  clear(): void;
  /** The ring itself: put it in the HUD. */
  setRing(el: HTMLElement | null): void;
}

function pointer(): Pointer {
  let lit: Element[] = [];
  let ring: HTMLElement | null = null;
  /** What was asked for last time, and whether all of it was found: then there is nothing to look for again. */
  let asked = '';
  let found = false;
  let drawn = '';

  const light: Pointer['light'] = (hud, w, marks) => {
    const ids = w && marks ? (marks.cards ?? []).flatMap((i) => w.hand.cards[i]?.id ?? []) : [];
    const parts = marks?.parts ?? [];
    const want = hud && (ids.length || parts.length) ? `${ids.join()}|${parts.join()}` : '';
    if (want === asked && found && lit.every((el) => el.isConnected)) return;
    const next: Element[] = [];
    let missing = false;
    if (hud && want) {
      // By the card itself: the hand on the page may be a frame behind the hand on the table.
      for (const id of ids) {
        const el = hud.querySelector(`.hand .hand-card[data-card="${id}"]`);
        if (el) next.push(el);
        else missing = true;
      }
      for (const part of parts) {
        const all = hud.querySelectorAll(PARTS[part]);
        if (!all.length) missing = true;
        next.push(...all);
      }
    }
    for (const el of lit) if (!next.includes(el)) outline(el, false);
    for (const el of next) outline(el, true);
    lit = next;
    asked = want;
    found = !missing;
  };

  const circle: Pointer['circle'] = (w, hud, id) => {
    const el = ring;
    if (!el) return;
    const foe = id === undefined ? undefined : w.enemies.find((e) => e.id === id && !e.dead);
    const to = lens.toScreen;
    if (!foe || !hud || !to) { outline(el, false); return; }
    const at = to(foe.x, foe.y);
    // Well clear of the body, so it reads as drawn round it and not as part of it.
    const r = Math.round(Math.abs(to(foe.x + foe.r, foe.y).x - at.x) + 15);
    const frame = hud.getBoundingClientRect();
    const next = `${r}|${Math.round(at.x - frame.left - r)}px ${Math.round(at.y - frame.top - r)}px`;
    if (next !== drawn) {
      drawn = next;
      el.style.width = el.style.height = `${r * 2}px`;
      el.style.translate = next.slice(next.indexOf('|') + 1);
    }
    outline(el, true);
  };

  return {
    get lit() { return lit; },
    light,
    circle,
    clear() {
      light(null, null, null);
      if (ring) outline(ring, false);
    },
    setRing(el) { ring = el; },
  };
}

export function useMarks(): Pointer {
  return useMemo(pointer, []);
}

/** The ring round an enemy. Out of sight until `circle` finds its enemy. */
export function EnemyRing({ marks }: { marks: Pointer }) {
  const set = useRef((el: HTMLElement | null) => marks.setRing(el)).current;
  return <i class="coach-ring" ref={set} aria-hidden="true" />;
}
