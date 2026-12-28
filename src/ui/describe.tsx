// The one way anything here is described: a note beside the thing, placed from that thing's own box, pointing at it.
// It opens on hover, focus (keyboard and pad) and a tap, follows its target while the page moves, and goes when the
// target does. It takes no press and no focus: it is only ever read.
import { signal, type Signal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { device } from '../game/input';
import { topLayer } from './nav';
import { place, type Box } from './place';

interface Open { at: HTMLElement; says: ComponentChildren }

/** Under the pointer, or last tapped. It speaks over whatever has the focus. */
const pointed = signal<Open | null>(null);
const focused = signal<Open | null>(null);

const forget = (at: Element): void => {
  for (const slot of [pointed, focused]) if (slot.peek()?.at === at) slot.value = null;
};

/** Spread onto the thing described. A click handler of its own is left to it. */
export function describes(says: ComponentChildren) {
  const open = (slot: Signal<Open | null>, at: EventTarget | null): void => { slot.value = { at: at as HTMLElement, says }; };
  return {
    'data-describes': true,
    onPointerEnter: (e: PointerEvent) => { if (e.pointerType !== 'touch') open(pointed, e.currentTarget); },
    onPointerLeave: (e: PointerEvent) => { if (e.pointerType !== 'touch' && pointed.peek()?.at === e.currentTarget) pointed.value = null; },
    // A finger lifted without scrolling: not every browser gives a tapped thing the focus.
    onPointerUp: (e: PointerEvent) => { if (e.pointerType === 'touch') open(pointed, e.currentTarget); },
    onFocus: (e: FocusEvent) => {
      const at = e.currentTarget as HTMLElement;
      // A pad or a keyboard moving here is asking. A click's focus is not: hover covers the mouse and would otherwise linger.
      if (device.peek() !== 'pad' && !at.matches(':focus-visible')) return;
      open(focused, at);
    },
    onBlur: (e: FocusEvent) => { if (focused.peek()?.at === e.currentTarget) focused.value = null; },
  };
}

/** Whether most of `at` can be seen: nothing hides it, and no scrolled box has carried it off. */
function inView(at: HTMLElement, box: DOMRect): boolean {
  // checkVisibility is newer than some phones still in use.
  if (at.checkVisibility?.({ visibilityProperty: true }) === false || at.closest('[inert]')) return false;
  let { left, top, right, bottom } = box;
  for (let a = at.parentElement; a && a !== document.body; a = a.parentElement) {
    const s = getComputedStyle(a);
    if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
    const r = a.getBoundingClientRect();
    left = Math.max(left, r.left);
    right = Math.min(right, r.right);
    top = Math.max(top, r.top);
    bottom = Math.min(bottom, r.bottom);
  }
  return (right - left) * (bottom - top) >= (box.width * box.height) / 2;
}

/** Everything that can be pressed around `at`, which the note should not lie on. */
function pressable(at: HTMLElement): Box[] {
  const out: Box[] = [];
  for (const el of topLayer()?.querySelectorAll('button, input, select, [role="button"]') ?? []) {
    if (el === at || at.contains(el) || el.contains(at)) continue;
    const r = el.getBoundingClientRect();
    if (r.width && r.height) out.push(r);
  }
  return out;
}

export function Descriptions() {
  const now = pointed.value ?? focused.value;
  const area = useRef<HTMLDivElement>(null);
  const note = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!now) return;
    const { at } = now;
    let frame = 0;
    let was = '';
    const settle = (): void => {
      const el = note.current;
      if (!el || !area.current) return;
      if (!at.isConnected) { forget(at); return; }
      const target = at.getBoundingClientRect();
      // What the note has to keep clear of: the thing, or the thing and what belongs to it.
      const around = at.closest('[data-tip-box]')?.getBoundingClientRect() ?? target;
      const bounds = area.current.getBoundingClientRect();
      const seen = inView(at, target);
      el.style.visibility = seen ? '' : 'hidden';
      const width = el.offsetWidth;
      const height = el.offsetHeight;
      const next = [around.x, around.y, around.width, around.height, bounds.width, bounds.height, width, height].map(Math.round).join();
      if (!seen || next === was) return;
      was = next;
      const spot = place(around, width, height, bounds, pressable(at));
      el.dataset.side = spot.side;
      el.style.setProperty('--arrow', `${Math.round(spot.arrow)}px`);
      el.style.translate = `${Math.round(spot.left - bounds.left)}px ${Math.round(spot.top - bounds.top)}px`;
    };
    const follow = (): void => {
      settle();
      frame = requestAnimationFrame(follow);
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, [now]);

  useEffect(() => {
    // A finger put down anywhere else is done with it; a phone does not always take the focus away by itself.
    const elsewhere = (e: PointerEvent): void => {
      if (e.pointerType !== 'touch') return;
      for (const slot of [pointed, focused]) {
        const at = slot.peek()?.at;
        if (at && !at.contains(e.target as Node)) slot.value = null;
      }
    };
    window.addEventListener('pointerdown', elsewhere, true);
    return () => window.removeEventListener('pointerdown', elsewhere, true);
  }, []);

  return (
    <div class="tip-area" ref={area}>
      {now && <div class="tip" role="tooltip" ref={note}><div class="tip-body">{now.says}</div></div>}
    </div>
  );
}
