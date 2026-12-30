// The one way anything here is described: a note beside the thing, placed from that thing's own box, pointing at it.
// It opens on hover, focus (keyboard and pad) and a tap, follows its target while the page moves, and goes when the
// target does. It takes no focus. A marked term (`<Say>`) is described the same way, and a press on one is never a
// press on whatever it lies in.
import { signal, type Signal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { context, entry, marksIn, parse, tell, type Told } from '../codex';
import { device } from '../game/input';
import { useUi } from './context';
import { claimed } from './hints/tap';
import { topLayer } from './nav';
import { place, type Box } from './place';
import './term.css';

/** `says` is given by whoever asked; `terms` are looked up as the note is drawn. */
interface Open { at: HTMLElement; says?: ComponentChildren; terms?: readonly string[]; how: 'hover' | 'tap' | 'focus' }

/** Under the pointer, or last tapped. It speaks over whatever has the focus. */
const pointed = signal<Open | null>(null);
const focused = signal<Open | null>(null);
/** Terms opened from inside the note, below what it already says. */
const deeper = signal<readonly string[]>([]);

/** The Codex screen registers here; until it does, no note offers a way in. */
export const codexOpener = signal<((id?: string) => void) | null>(null);

/** Long enough to cross from a word to its note. */
const GRACE_MS = 260;
let leaving = 0;
const stay = (): void => { clearTimeout(leaving); leaving = 0; };
const leave = (at: Element): void => {
  stay();
  leaving = window.setTimeout(() => { if (pointed.peek()?.at === at) pointed.value = null; }, GRACE_MS);
};
const point = (next: Open): void => {
  stay();
  const now = pointed.peek();
  if (now?.at === next.at && now.how === next.how) return;
  deeper.value = [];
  pointed.value = next;
};
/** Puts away any note, as when a press opens a sheet of its own instead. */
export const shut = (): void => {
  stay();
  pointed.value = null;
  focused.value = null;
  deeper.value = [];
};
/**
 * Where the mouse last moved. A screen drawn under a mouse left lying makes the browser say it is over whatever has
 * turned up there: that is not the player pointing at anything, so nothing opens until it has really moved.
 */
const mouse = { x: NaN, y: NaN };
const moved = (e: PointerEvent): boolean => e.clientX !== mouse.x || e.clientY !== mouse.y;
/** Heard after everything else has had its look, so a move is still a move to all of it. */
const noteMouse = (e: PointerEvent): void => {
  if (e.pointerType !== 'touch') { mouse.x = e.clientX; mouse.y = e.clientY; }
};

const forget = (at: Element): void => {
  for (const slot of [pointed, focused]) if (slot.peek()?.at === at) slot.value = null;
};

/** Spread onto the thing described. A click handler of its own is left to it. `terms` are added under what it says. */
export function describes(says: ComponentChildren, terms?: readonly string[]) {
  const open = (slot: Signal<Open | null>, at: EventTarget | null, how: Open['how']): void => {
    const next: Open = { at: at as HTMLElement, says, how, ...(terms ? { terms } : {}) };
    if (slot === pointed) point(next);
    else { deeper.value = []; slot.value = next; }
  };
  return {
    'data-describes': true,
    onPointerEnter: (e: PointerEvent) => { if (e.pointerType !== 'touch' && moved(e)) open(pointed, e.currentTarget, 'hover'); },
    onPointerMove: (e: PointerEvent) => { if (e.pointerType !== 'touch' && moved(e) && pointed.peek()?.at !== e.currentTarget) open(pointed, e.currentTarget, 'hover'); },
    onPointerLeave: (e: PointerEvent) => { if (e.pointerType !== 'touch' && pointed.peek()?.at === e.currentTarget) leave(e.currentTarget as Element); },
    // A finger lifted without scrolling: not every browser gives a tapped thing the focus.
    onPointerUp: (e: PointerEvent) => { if (e.pointerType === 'touch') open(pointed, e.currentTarget, 'tap'); },
    onFocus: (e: FocusEvent) => {
      const at = e.currentTarget as HTMLElement;
      // A pad or a keyboard moving here is asking. A click's focus is not: hover covers the mouse and would otherwise linger.
      if (device.peek() !== 'pad' && !at.matches(':focus-visible')) return;
      open(focused, at, 'focus');
    },
    onBlur: (e: FocusEvent) => { if (focused.peek()?.at === e.currentTarget) focused.value = null; },
  };
}

/**
 * A sentence with its `[marks]` drawn. It counts as showing the player those terms, unless `quiet`, which underlines
 * only what they have already met: the Codex and the notes themselves are quiet.
 */
export function Say({ text, quiet }: { text: string; quiet?: boolean }) {
  const { game } = useUi();
  useEffect(() => { if (!quiet) game.meet(marksIn(text)); }, [game, text, quiet]);
  const c = quiet ? context(game.meta.value, game.run.value) : null;
  return (
    <>
      {parse(text).map((s) => {
        if (typeof s === 'string') return s;
        const e = entry(s.id);
        if (!e || (c && !tell(s.id, c))) return s.text;
        return <span class={`term${e.tone ? ` t-${e.tone}` : ''}`} data-term={s.id}>{s.text}</span>;
      })}
    </>
  );
}

// ---------- Presses and hovers on terms, wherever they are ----------

/** A finger is wider than a word: how tall the place to put it is, and how much wider than the word. */
const REACH = 44;
const AROUND = 6;
/** A finger that moves further than this is scrolling or aiming. */
const SLOP = 10;
const HOLD_MS = 450;
/** Sweeping the mouse over the fight's own words to aim should open nothing. */
const DWELL_MS = 350;
const SWAP_MS = 160;
/** How much nearer the note the mouse must come to count as on its way there. */
const CLOSER = 1;
/** A click this soon after the finger or button lifts belongs to that press. */
const AFTER_MS = 700;
/** A finger landing this soon after a screen or a sheet comes up was on its way for what was there before. The
 * screen's own guard against presses (see app.tsx) covers the first 650 or so. */
const FRESH_MS = 1200;
/** What a tap or a long press is inside of: its terms answer for it, and no other's. */
const TICKET = 'button, [role="button"], .tip-body';
/** The parts of a ticket a press is surely meant for: a finger on one is never taken as meaning a word nearby. */
const SOLID = '.offer-title, .offer-art, .price, .choice > strong, .character .emblem, .character .who';

const termOf = (t: EventTarget | null): HTMLElement | null => (t instanceof Element ? t.closest<HTMLElement>('[data-term]') : null);
/** A soft term is a drawn thing, such as a card's band: a finger on it asks, and a mouse's click goes to what it lies on. */
const soft = (el: Element): boolean => el.hasAttribute('data-soft');
const idsIn = (el: Element): string[] =>
  [...new Set([...el.querySelectorAll<HTMLElement>('[data-term]')].map((t) => t.dataset.term!))];

/** The term nearest the point among `list`, if the point is on one, or for a finger within reach of one. */
function near(list: Iterable<HTMLElement>, x: number, y: number, finger: boolean): HTMLElement | null {
  let best: HTMLElement | null = null;
  let least = Infinity;
  for (const el of list) {
    // A word broken over two lines has a box for each.
    for (const r of el.getClientRects()) {
      const dx = Math.max(0, r.left - x, x - r.right);
      const dy = Math.max(0, r.top - y, y - r.bottom);
      // A soft term has no wide reach: the thing it lies on is what a near miss means.
      if (dx > (finger ? AROUND : 0) || dy > (finger ? (soft(el) ? AROUND : Math.max(0, REACH - r.height) / 2) : 0)) continue;
      const d = dx + dy;
      if (d < least) { least = d; best = el; }
    }
  }
  return best;
}

/** The term a press at this point means. A mouse means the word under it; a finger means one it is close to. */
function meant(e: PointerEvent): HTMLElement | null {
  const on = termOf(e.target);
  // Nothing drawn on a button of the fight may take its press.
  if (on?.closest('.hud button')) return null;
  if (on && soft(on) && e.pointerType !== 'touch') return null;
  if (on || e.pointerType !== 'touch' || !(e.target instanceof Element)) return on;
  // The price and the reason a ticket cannot be had are for taking it, however near a word they sit.
  if (e.target.closest('.price, .why')) return null;
  const scope = e.target.closest(TICKET) ?? e.target;
  return scope.closest('.hud') ? null : near(scope.querySelectorAll<HTMLElement>('[data-term]'), e.clientX, e.clientY, !e.target.closest(SOLID));
}

/** A term in the fight: it lies over the table and takes no pointer of its own, so it is found by where it is. */
const inFight = (x: number, y: number, finger: boolean): HTMLElement | null => {
  const found = near(document.querySelectorAll<HTMLElement>('.hud [data-term]:not([data-term] [data-term])'), x, y, finger);
  // What is not shown explains nothing: the practice table keeps the places of what it has not brought in yet.
  return found && getComputedStyle(found).visibility === 'hidden' ? null : found;
};

function useTerms(note: { current: HTMLDivElement | null }): void {
  useEffect(() => {
    /** The press under way: where it began, what it was on, and what a click from it must not reach. */
    let press: { id: number; x: number; y: number; term: HTMLElement | null; ticket: Element | null; moved: boolean; held: boolean; idle: HTMLElement | null } | null = null;
    /** What the next click from a press must not reach, and until when. */
    const eats = new Map<Element, number>();
    let hold = 0;
    let dwell = 0;
    let dwelling: HTMLElement | null = null;
    /** Waiting to move a hover note to another word: the way to the note runs over other words. */
    let swap = 0;
    let swapTo: HTMLElement | null = null;
    /** A word that turned up under a mouse that has not moved since. */
    let resting: HTMLElement | null = null;
    /** How far the mouse was from the note when last seen coming nearer. */
    let away = Infinity;
    /** Whether the last key was one that moves focus. Walking and playing keys are not. */
    let keys = false;
    /** When a screen or a sheet last came up. */
    let surfaced = -Infinity;
    const arrivals = new MutationObserver((changes) => {
      if (changes.some((c) => [...c.addedNodes].some((n) => n instanceof Element && n.matches('.layer, .screen, .modal')))) surfaced = performance.now();
    });
    arrivals.observe(document.body, { childList: true, subtree: true });

    const open = (term: HTMLElement, how: 'hover' | 'tap'): void => {
      const id = term.dataset.term!;
      // A word inside the note opens under what is there, so the first does not vanish from under the hand.
      if (note.current?.contains(term)) {
        if (!deeper.peek().includes(id)) deeper.value = [...deeper.peek(), id];
        return;
      }
      point({ at: term, terms: [id], how });
    };
    const cancelHold = (): void => { clearTimeout(hold); };
    /** The press is over: its own click, if it sends one, comes now or not at all. */
    const settleEat = (p: { ticket: Element | null; term: Element | null }): void => {
      const el = p.ticket ?? p.term;
      if (el && eats.has(el)) eats.set(el, performance.now() + AFTER_MS);
    };
    const unhover = (): void => { clearTimeout(dwell); dwelling = null; };

    const down = (e: PointerEvent): void => {
      keys = false;
      cancelHold();
      unhover();
      const inNote = note.current?.contains(e.target as Node) ?? false;
      const term = meant(e);
      // A finger put down anywhere else is done with a note; a phone does not always take the focus away by itself.
      if (e.pointerType === 'touch' && !inNote) {
        for (const slot of [pointed, focused]) {
          const at = slot.peek()?.at;
          if (at && term !== at && !(e.target instanceof Node && at.contains(e.target))) slot.value = null;
        }
      }
      const ticket = e.target instanceof Element ? e.target.closest(TICKET) : null;
      // Read before the button has its own say: a discard that goes through leaves it with nothing to do.
      const idle = e.target instanceof Element ? e.target.closest<HTMLElement>('.hud [data-idle]') : null;
      press = { id: e.pointerId, x: e.clientX, y: e.clientY, term, ticket, moved: false, held: false, idle };
      if (ticket) eats.delete(ticket);
      // A press on the note is the note's alone: it waves nothing away under it either.
      if (inNote && e.pointerType === 'touch') claimed.add(e);
      if (term) {
        claimed.add(e);
        // Not the button's press, and not a second finger's click on it either.
        e.stopPropagation();
        if (e.pointerType !== 'touch') e.preventDefault();
        eats.set(ticket ?? term, Infinity);
      }
      // A long press explains everything on the ticket, and takes nothing.
      if (e.pointerType === 'touch' && ticket && !ticket.closest('.hud, .tip') && ticket.querySelector('[data-term]')) {
        const began = performance.now();
        hold = window.setTimeout(() => {
          if (!press || press.moved || !ticket.isConnected) return;
          press.held = true;
          eats.set(ticket, Infinity);
          // Only a press that began on what is in front may ask: a thumb left over from walking opens and takes nothing.
          if (began - surfaced < FRESH_MS || surfaced > began) return;
          point({ at: ticket as HTMLElement, terms: idsIn(ticket), how: 'tap' });
        }, HOLD_MS);
      }
      // A card or a button of the fight does its work as the finger lands, as ever. Held there, it is explained too.
      if (e.pointerType === 'touch' && ticket?.matches('.hud .hand-card, .hud .act[data-term]')) {
        const own = (ticket as HTMLElement).dataset.term;
        const terms = own ? [own] : idsIn(ticket);
        const began = performance.now();
        if (terms.length) hold = window.setTimeout(() => {
          if (began - surfaced < FRESH_MS || surfaced > began) return;
          if (!press || press.moved || !ticket.isConnected) return;
          press.held = true;
          point({ at: ticket as HTMLElement, terms, how: 'tap' });
        }, HOLD_MS);
      }
    };
    const fromNote = (e: PointerEvent): number => {
      const r = note.current?.getBoundingClientRect();
      return r ? Math.hypot(Math.max(r.left - e.clientX, 0, e.clientX - r.right), Math.max(r.top - e.clientY, 0, e.clientY - r.bottom)) : Infinity;
    };
    const dropSwap = (): void => { clearTimeout(swap); swapTo = null; };
    /** Waits until the mouse has settled on `term`, or gone some other way than to the note. */
    const waitSwap = (term: HTMLElement): void => {
      dropSwap();
      swapTo = term;
      swap = window.setTimeout(() => { swapTo = null; if (term.isConnected) open(term, 'hover'); }, SWAP_MS);
    };
    /** A slow hand is still on its way: while it comes nearer, the note stays and nothing it crosses takes its place. */
    const approach = (e: PointerEvent): void => {
      const now = pointed.peek();
      if (!now || now.how !== 'hover' || !leaving) { away = Infinity; return; }
      const d = fromNote(e);
      if (d > away - CLOSER) return;
      away = d;
      leave(now.at);
      if (swapTo) waitSwap(swapTo);
    };
    const move = (e: PointerEvent): void => {
      if (press && e.pointerId === press.id && Math.hypot(e.clientX - press.x, e.clientY - press.y) > SLOP) {
        press.moved = true;
        cancelHold();
        // Dragged off a held Play to aim: its note gets out of the way.
        if (press.held && press.ticket?.matches('.act.play')) shut();
      }
      if (e.pointerType === 'touch') return;
      approach(e);
      // Moved at last over a word that was drawn under it.
      if (resting && moved(e)) {
        const term = termOf(e.target);
        const was = resting;
        resting = null;
        if (term === was) hoverOn(term);
      }
      // The mouse has taken over from the keys.
      keys = false;
      if (focused.peek()?.terms) focused.value = null;
      const term = inFight(e.clientX, e.clientY, false);
      if (term === dwelling) return;
      const was = pointed.peek();
      if (was && was.how === 'hover' && was.at === dwelling) leave(was.at);
      unhover();
      dwelling = term;
      if (term) dwell = window.setTimeout(() => { if (term.isConnected) open(term, 'hover'); }, DWELL_MS);
    };
    const up = (e: PointerEvent): void => {
      cancelHold();
      const p = press;
      if (!p || e.pointerId !== p.id) return;
      press = null;
      settleEat(p);
      if (p.moved || p.held) return;
      if (p.term?.isConnected) open(p.term, 'tap');
      // A button with nothing to do says what it is for.
      else if (e.pointerType === 'touch' && p.idle?.isConnected) open(p.idle, 'tap');
      // A finger on the note itself puts it away, and the click that follows lands on nothing under it.
      else if (e.pointerType === 'touch' && note.current?.contains(e.target as Node) && !(e.target as Element).closest('button')) {
        shut();
        eats.set(document.documentElement, performance.now() + AFTER_MS);
      }
      // In the fight a tap on a word does nothing else, and takes nothing from the stick or the cards.
      else if (e.pointerType === 'touch' && !(e.target as Element).closest?.('button')) {
        const term = inFight(e.clientX, e.clientY, true);
        if (term) open(term, 'tap');
      }
    };
    const cancel = (e: PointerEvent): void => {
      if (press?.id !== e.pointerId) return;
      cancelHold();
      // The browser took the press to scroll with. A long press it takes over has been answered already.
      if (press.held) settleEat(press);
      else eats.delete(press.ticket ?? press.term!);
      press = null;
    };
    const click = (e: MouseEvent): void => {
      const on = termOf(e.target);
      let eaten = !!on && !soft(on) && !on.closest('.hud button');
      for (const [el, until] of eats) {
        if (performance.now() >= until) eats.delete(el);
        else if (e.target instanceof Node && el.contains(e.target)) { eaten = true; eats.delete(el); }
      }
      if (!eaten) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    const menu = (e: Event): void => { if (press?.term || press?.held) e.preventDefault(); };

    const over = (e: PointerEvent): void => {
      if (e.pointerType === 'touch') return;
      dropSwap();
      if (note.current?.contains(e.target as Node)) stay();
      const term = termOf(e.target);
      resting = null;
      // The fight's own words wait for the mouse to rest on them (see `move`).
      if (!term || term.closest('.hud')) return;
      if (!moved(e)) resting = term;
      else hoverOn(term);
    };
    /** The mouse has come to a word: its note opens, or, where another is open, once the mouse has settled. */
    function hoverOn(term: HTMLElement): void {
      const now = pointed.peek();
      // Any note under the mouse waits: the way to it may cross another marked thing, such as the gold above the vices.
      if (now?.how !== 'hover' || now.at === term || note.current?.contains(term)) open(term, 'hover');
      else waitSwap(term);
    }
    const out = (e: PointerEvent): void => {
      if (e.pointerType === 'touch') return;
      dropSwap();
      const to = e.relatedTarget as Node | null;
      const now = pointed.peek();
      if (!now || (to && (now.at.contains(to) || note.current?.contains(to)))) return;
      if (now.at.contains(e.target as Node) || note.current?.contains(e.target as Node)) leave(now.at);
    };

    // A pad or the arrow keys resting on a ticket ask what is on it. A mouse or a finger asks by itself.
    // A key press is its own press: nothing a finger or a button did earlier may swallow it.
    const key = (e: KeyboardEvent): void => { keys = e.key === 'Tab' || e.key.startsWith('Arrow'); eats.clear(); };
    const enter = (e: FocusEvent): void => {
      const at = e.target;
      if (!(at instanceof HTMLButtonElement) || (!keys && device.peek() !== 'pad')) return;
      // The fight's buttons take no focus, and a thing with a note of its own has its say already.
      if (at.closest('.hud, .tip') || at.hasAttribute('data-describes')) return;
      // The words are drawn by now, or will be before the next frame.
      requestAnimationFrame(() => {
        const terms = idsIn(at);
        if (document.activeElement !== at || !terms.length) return;
        deeper.value = [];
        focused.value = { at, terms, how: 'focus' };
      });
    };
    const exit = (e: FocusEvent): void => { if (focused.peek()?.at === e.target) focused.value = null; };

    const on: [string, (e: never) => void][] = [
      ['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', cancel], ['click', click],
      ['contextmenu', menu], ['pointerover', over], ['pointerout', out], ['keydown', key], ['focusin', enter], ['focusout', exit],
    ];
    for (const [type, f] of on) window.addEventListener(type, f as EventListener, true);
    window.addEventListener('pointermove', noteMouse, { passive: true });
    return () => {
      window.removeEventListener('pointermove', noteMouse);
      arrivals.disconnect();
      for (const [type, f] of on) window.removeEventListener(type, f as EventListener, true);
      cancelHold();
      unhover();
      dropSwap();
      shut();
    };
  }, [note]);
}

// ---------- The note ----------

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

/** The sentence a word stands in, or null where there is none to keep readable. */
function sentenceOf(at: HTMLElement, bounds: DOMRect): Box | null {
  if (!at.matches('[data-term]')) return null;
  let el = at.parentElement;
  while (el?.parentElement && getComputedStyle(el).display.startsWith('inline')) el = el.parentElement;
  if (!el) return null;
  // Its lines, not its box: a ticket stretches a short sentence, and a note below would stand off from the word.
  const range = document.createRange();
  range.selectNodeContents(el);
  const r = range.getBoundingClientRect();
  // A box as big as half the window is a whole panel, not a sentence.
  return r.width && r.width * r.height < (bounds.width * bounds.height) / 4 ? r : null;
}

/** The name and picture of the ticket a word stands on: better left in sight. */
const faceOf = (at: HTMLElement): Box[] =>
  [...at.closest('.offer, .sheet')?.querySelectorAll('.offer-art, .offer-title, h2') ?? []].map((el) => el.getBoundingClientRect());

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

/** `full` adds the rest of the entry, where the short line leaves the thing's own rule unsaid. */
function Lines({ told, full }: { told: Told; full?: boolean }) {
  return (
    <div class="term-entry" data-entry={told.id}>
      <strong>{told.name}</strong>
      <p><Say text={told.short} quiet /></p>
      {full && told.long && <p><Say text={told.long} quiet /></p>}
    </div>
  );
}

export function Descriptions() {
  const { game } = useUi();
  const now = pointed.value ?? focused.value;
  const more = deeper.value;
  const area = useRef<HTMLDivElement>(null);
  const note = useRef<HTMLDivElement>(null);
  useTerms(note);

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
      // Under a mouse, a note takes the pointer only when there is something in it to open, and never in a live fight.
      // A sheet laid over the table, such as the lesson's reward, is not the live fight.
      const reading = game.screen.peek().id === 'combat' && !game.paused.peek() && !at.closest('.modal');
      // Where fingers are, it takes it always, fight or no fight: a tap on a note must never reach what it lies over.
      el.classList.toggle('live', now.how === 'tap' || game.touch.peek() || (!reading && !!el.querySelector('.tip-body [data-term], .term-more')));
      el.style.visibility = seen ? '' : 'hidden';
      const width = el.offsetWidth;
      const height = el.offsetHeight;
      const next = [around.x, around.y, around.width, around.height, bounds.width, bounds.height, width, height].map(Math.round).join();
      if (!seen || next === was) return;
      // While it is being read from, it must not jump as it grows.
      if (was && (el.matches(':hover') || deeper.peek().length)) {
        const own = el.getBoundingClientRect();
        // One standing above its thing grows away from it, not down over it, unless a word inside was opened:
        // that word must stay under the hand.
        const over = el.dataset.side === 'above' && !deeper.peek().length ? Math.max(0, own.bottom - (around.top - 10)) : 0;
        if (own.bottom - over <= bounds.bottom && own.top - over >= bounds.top) {
          if (over) el.style.translate = `${Math.round(own.left - bounds.left)}px ${Math.round(own.top - over - bounds.top)}px`;
          was = next;
          return;
        }
      }
      was = next;
      const sentence = sentenceOf(at, bounds);
      const spot = place(around, width, height, bounds, pressable(at), undefined, undefined, sentence ? { read: sentence, spare: faceOf(at) } : undefined);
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

  // Never in a live fight: there a note is only read, and there is nothing in it to press.
  const live = !!now && !(game.screen.value.id === 'combat' && !game.paused.value);
  const c = now?.terms || more.length ? context(game.meta.value, game.run.value) : null;
  const told = (ids: readonly string[]): Told[] => (c ? ids.flatMap((id) => tell(id, c) ?? []) : []);
  const list = [...told(now?.terms ?? []), ...told(more.filter((id) => !now?.terms?.includes(id)))];
  const last = list[list.length - 1];
  const opener = codexOpener.value;
  const empty = !now || (!now.says && !list.length);

  return (
    <div class="tip-area" ref={area}>
      {!empty && (
        <div class={`tip${list.length ? ' tip-terms' : ''}`} role="tooltip" ref={note}>
          <div class="tip-body">
            {now.says}
            {list.map((t, i) => <Lines key={t.id} told={t} full={i === 0 && now?.at.hasAttribute('data-full')} />)}
            {live && opener && last && (
              <button type="button" class="term-more" tabIndex={-1} onClick={() => { shut(); opener(last.id); }}>More in the Codex</button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
