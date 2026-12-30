import { signal } from '@preact/signals';
import type { FrameInput, Vec, World } from '../shared/types';
import { aimed } from '../render/aim-point';
import { hudInsets } from '../render/camera';
import { TUNING } from '../sim/config';
import {
  ACTIONS, defaultControls, loadControls, saveControls, STICK_ACTIONS, type Action, type Controls, type DeviceKind,
  type PadStyle,
} from './bindings';
import type { GameRenderer } from './contracts';
import { PadReader, type PadFrame, type PadLike } from './pad';
import { AIM_START, dragAim } from './touch-aim';

/** A finger dragged from Play: aiming, or back where letting go cancels. */
export const aimState = signal<'off' | 'aim' | 'cancel'>('off');
/** Hands thrown by dragging from Play, for whoever teaches the gesture. */
export const aimedThrows = signal(0);
/** What was used last, which decides the prompts shown. */
export const device = signal<'keys' | 'pad' | 'touch'>('keys');
/** A mouse has moved or clicked, so hints can talk about aiming with it. */
export const mouseSeen = signal(false);
/** Counts presses to play or pick that found no cards in hand, so the screen can say why nothing happened. */
export const emptyPress = signal(0);
export const padStyle = signal<PadStyle>('xbox');
export const controls = signal<Controls>(defaultControls());
/** The card a pad (or the cursor keys) would pick. */
export const cardCursor = signal(0);
export const cursorShown = signal(false);
/** Set while the rebinding screen waits for the next press; `done(null)` cancels. */
export const capture = signal<{ device: DeviceKind; done(input: string | number | null): void } | null>(null);

let store: Storage | null = null;
export function initInput(storage: Storage, coarsePointer: boolean): void {
  store = storage;
  controls.value = loadControls(storage);
  if (coarsePointer) device.value = 'touch';
}
export function setControls(next: Controls): void {
  controls.value = next;
  if (store) saveControls(store, next);
}

export type MenuCommand = 'up' | 'down' | 'left' | 'right' | 'confirm' | 'back' | 'start';
interface PadListener {
  command(c: MenuCommand): void;
  /** Stick scrolling, -1..1 per frame. */
  scroll(amount: number): void;
}
const listeners = new Set<PadListener>();
export function listenPad(l: PadListener): () => void {
  listeners.add(l);
  return () => { listeners.delete(l); };
}

/** The card cursor belongs to whoever called it up; it goes when the pad is put down. */
function leavePad(to: 'keys' | 'touch'): void {
  if (device.peek() === 'pad') cursorShown.value = false;
  device.value = to;
}

/** Buttons a left hand can reach, which may stand in for A and B in menus on the one-handed layout. */
const LEFT_SIDE = [4, 6, 8, 10];
const REPEAT_AFTER = 400;
const REPEAT_EVERY = 130;
/** World real seconds an aim is kept after the stick springs back. */
const AIM_HOLD = 0.35;

type Edge = 'dash' | 'best' | 'clear' | 'play' | 'discard';
/** `toggle` holds positions with no card there yet; `toggleIds` the cards that were there when pressed. */
const emptyQueue = () => ({
  dash: false, best: false, clear: false, play: false, discard: false, sort: null as FrameInput['sort'],
  toggle: [] as number[], toggleIds: [] as number[],
});

/** Turns keyboard, mouse, pad and touch into one FrameInput per frame. */
export class InputManager {
  /** Keys held down, kept through a pause. Forgotten whenever a keyup could have gone missing. */
  readonly keys = new Set<string>();
  /** Null until a mouse has been seen, so keyboard-only play aims at the nearest enemy. */
  private mouse: Vec | null = null;
  private stick: Vec = { x: 0, y: 0 };
  private padMove: Vec = { x: 0, y: 0 };
  private padAim: Vec = { x: 0, y: 0 };
  private heldAim: { x: number; y: number; at: number } | null = null;
  private readonly pad = new PadReader();
  private padIndex: number | null = null;
  private navHeld: MenuCommand | null = null;
  private navAt = 0;
  /** The room whose hand is on screen, read as it is at the moment of a press. */
  private world: World | null = null;
  /** The card under the cursor, while the cursor shows. */
  private cursorId: number | null = null;
  /** Keys pressed since the last frame, so a tap shorter than a frame still steps. */
  private readonly tapped = new Set<string>();
  /** World real time a card press started waiting for its card, or null. */
  private waitingSince: number | null = null;
  private queued = emptyQueue();
  private lastAim = 0;
  /** The finger's travel from where it pressed Play, in screen pixels, once it has gone far enough to aim. */
  private drag: Vec | null = null;
  private dragPicked = false;
  /** A drag let go of, kept until the hand has left: hit-stop can hold a throw for a few frames. */
  /** Whether the mouse rests on one of the fight's buttons. */
  private onButton = false;
  private thrown: { drag: Vec; played: number | null; at: number } | null = null;

  constructor(
    stage: HTMLElement,
    private hooks: { active(): boolean; onPause(): void; onTouch(isTouch: boolean): void },
  ) {
    current = this;
    window.addEventListener('keydown', this.onKeyDown);
    // Ahead of anything that swallows a key on its way up. A Mac sends no keyup for a key let go while Command is held.
    window.addEventListener('keyup', (e) => { if (e.key === 'Meta') this.keys.clear(); else this.keys.delete(e.code); }, true);
    window.addEventListener('blur', () => { this.keys.clear(); this.reset(); });
    window.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'touch') this.sawMouse(e);
    });
    window.addEventListener('pointerdown', (e) => {
      hooks.onTouch(e.pointerType === 'touch');
      // A click can arrive without any movement before it.
      if (e.pointerType !== 'touch') {
        this.sawMouse(e);
        // A mouse takes over from a finger's aim.
        this.aimCancel();
        this.thrown = null;
      }
      leavePad(e.pointerType === 'touch' ? 'touch' : 'keys');
    }, true);
    stage.addEventListener('pointerdown', (e) => {
      if (!hooks.active() || e.pointerType === 'touch') return;
      if (e.button === 0) this.queued.play = true;
      if (e.button === 2) this.queued.discard = true;
    });
    // A menu of the browser's own takes the keyup with it.
    window.addEventListener('contextmenu', (e) => { if (hooks.active()) e.preventDefault(); else this.keys.clear(); });
  }

  private sawMouse(e: PointerEvent): void {
    this.onButton = e.target instanceof Element && !!e.target.closest('.hud .actions, .hud .sort');
    this.mouse = { x: e.clientX, y: e.clientY };
    mouseSeen.value = true;
    // A pad player bumping the desk should not lose their prompts; moving it on purpose should.
    if (device.peek() === 'pad' && Math.abs(e.movementX) + Math.abs(e.movementY) > 2) leavePad('keys');
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (!capture.peek()) leavePad('keys');
    if (e.target instanceof HTMLInputElement) return;
    // Noted even with the fight stopped: what is still down when it goes on is still a walk.
    this.keys.add(e.code);
    if (!this.hooks.active()) return;
    const bound = controls.peek().keys;
    const action = ACTIONS.find((a) => bound[a].includes(e.code));
    if (action || /^(Space|Tab|Arrow|Slash|Quote|Backspace)/.test(e.code)) e.preventDefault();
    if (e.repeat) return;
    this.tapped.add(e.code);
    const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
    if (digit) this.pressAt(Number(digit[1]) - 1);
    else if (e.code === 'Escape') this.hooks.onPause();
    else if (action) this.apply(action);
  };

  /** The press edge of an action, from a key or a button. Movement is read while held instead. */
  private apply(action: Action): void {
    if (STICK_ACTIONS.includes(action)) return;
    switch (action) {
      case 'sortRank': this.queued.sort = 'rank'; break;
      case 'sortSuit': this.queued.sort = 'suit'; break;
      case 'pause': this.hooks.onPause(); break;
      case 'cardPrev': this.moveCursor(-1); break;
      case 'cardNext': this.moveCursor(1); break;
      case 'cardToggle':
        cursorShown.value = true;
        if (this.world) this.follow(this.world);
        this.pressAt(cardCursor.peek());
        break;
      default: this.queued[action as Edge] = true;
    }
  }

  private moveCursor(by: number): void {
    if (this.world) this.follow(this.world);
    const n = Math.max(1, this.world?.hand.cards.length ?? 0);
    // The first press only shows where the cursor is.
    cardCursor.value = cursorShown.peek() ? (cardCursor.peek() + by + n) % n : Math.min(cardCursor.peek(), n - 1);
    cursorShown.value = true;
    this.cursorId = this.world?.hand.cards[cardCursor.peek()]?.id ?? null;
  }

  /** The card cursor stays on its card while others are dealt in around it, or the hand is sorted. */
  follow(w: World): void {
    if (w !== this.world) this.cursorId = null;
    this.world = w;
    const cards = w.hand.cards;
    if (!cards.length) return;
    let at = cursorShown.peek() ? cards.findIndex((c) => c.id === this.cursorId) : -1;
    if (at < 0) at = Math.min(cardCursor.peek(), cards.length - 1);
    cardCursor.value = at;
    this.cursorId = cursorShown.peek() ? cards[at]!.id : null;
  }

  /** A key or button for position `i` means the card shown there now. */
  private pressAt(i: number): void {
    const hand = this.world?.hand;
    const card = hand?.cards[i];
    if (card) this.queued.toggleIds.push(card.id);
    // A press ahead of the deal waits for its card. A sorted hand takes new cards in the middle, so there a position
    // past the end names none: only an empty hand has a first card to wait for.
    else if (!hand?.order || !hand.cards.length) this.queued.toggle.push(i);
  }

  queue(a: Edge): void { this.queued[a] = true; }
  queueToggle(id: number): void { this.queued.toggleIds.push(id); }
  queueSort(by: 'rank' | 'suit'): void { this.queued.sort = by; }
  setStick(x: number, y: number): void { this.stick.x = x; this.stick.y = y; }
  /** A finger on Play has moved to (x, y) from where it came down. */
  aimDrag(x: number, y: number): void {
    const far = Math.hypot(x, y) > AIM_START;
    if (!this.drag && !far) return;
    this.drag = { x, y };
    aimState.value = far ? 'aim' : 'cancel';
  }
  /** Let go: a plain tap plays as ever, a drag throws where it points, and one dragged back does nothing. */
  aimRelease(): void {
    const drag = this.drag;
    this.aimCancel();
    this.thrown = null;
    if (drag) {
      if (Math.hypot(drag.x, drag.y) <= AIM_START) return;
      this.thrown = { drag, played: null, at: 0 };
      aimedThrows.value++;
    }
    this.queued.play = true;
  }
  aimCancel(): void {
    this.drag = null;
    this.dragPicked = false;
    aimState.value = 'off';
  }
  reset(): void {
    this.aimCancel();
    this.thrown = null;
    this.tapped.clear();
    this.waitingSince = null;
    this.heldAim = null;
    this.setStick(0, 0);
    this.queued = emptyQueue();
  }

  /** Read the pads once per frame, in menus as well as in a fight. */
  poll(pads: readonly (PadLike | null)[], now: number): void {
    const c = controls.peek();
    const s = this.pad.read(pads, c.deadzone);
    if (!s) {
      if (this.padIndex !== null) this.unplugged();
      return;
    }
    if (this.padIndex !== null && s.index !== this.padIndex && !pads.some((p) => p?.index === this.padIndex && p.connected)) this.unplugged();
    const move = c.swapSticks ? s.right : s.left;
    this.padMove = move;
    this.padAim = c.swapSticks ? { x: 0, y: 0 } : s.right;
    if (s.active) this.takeOver(s);
    const wait = capture.peek();
    if (wait) {
      const button = s.pressed[0];
      if (button !== undefined && wait.device === 'pad') wait.done(button);
      else if (button !== undefined) wait.done(null);
      this.navHeld = null;
      return;
    }
    if (this.hooks.active()) {
      for (const button of s.pressed) {
        const action = ACTIONS.find((a) => c.pad[a].includes(button));
        if (action) this.apply(action);
      }
      // Whatever is held as a fight ends must not scroll the next screen at once.
      this.navHeld = this.direction(s, move);
      this.navAt = now + REPEAT_AFTER;
      return;
    }
    this.navigate(s, move, now);
  }

  private takeOver(s: PadFrame): void {
    this.padIndex = s.index;
    if (device.peek() !== 'pad') {
      device.value = 'pad';
      this.hooks.onTouch(false);
      this.mouse = null;
    }
    padStyle.value = /054c|dualsense|dualshock|playstation/i.test(s.id) ? 'ps' : 'xbox';
    if (s.pressed.length) cursorShown.value = true;
  }

  private unplugged(): void {
    // A pad plugged back in must not count what it is holding as fresh presses.
    if (this.padIndex !== null) this.pad.forget(this.padIndex);
    this.padIndex = null;
    this.padMove = { x: 0, y: 0 };
    this.padAim = { x: 0, y: 0 };
    if (device.peek() !== 'pad') return;
    device.value = 'keys';
    if (this.hooks.active()) this.hooks.onPause();
  }

  private direction(s: PadFrame, stick: Vec): MenuCommand | null {
    if (s.held[12] || stick.y < -0.6) return 'up';
    if (s.held[13] || stick.y > 0.6) return 'down';
    if (s.held[14] || stick.x < -0.6) return 'left';
    if (s.held[15] || stick.x > 0.6) return 'right';
    return null;
  }

  private navigate(s: PadFrame, stick: Vec, now: number): void {
    const c = controls.peek();
    const send = (command: MenuCommand): void => { for (const l of listeners) l.command(command); };
    const dir = this.direction(s, stick);
    if (dir && (dir !== this.navHeld || now >= this.navAt)) {
      this.navAt = now + (dir !== this.navHeld ? REPEAT_AFTER : REPEAT_EVERY);
      send(dir);
    }
    this.navHeld = dir;
    const other = c.swapSticks ? s.left : s.right;
    if (other.y) for (const l of listeners) l.scroll(other.y);
    for (const button of s.pressed) {
      const left = LEFT_SIDE.includes(button);
      if (button === 0 || (left && c.pad.play.includes(button))) send('confirm');
      else if (button === 1 || (left && c.pad.pause.includes(button))) send('back');
      else if (button === 9) send('start');
    }
  }

  frame(w: World, renderer: GameRenderer, touch: boolean): FrameInput {
    const bound = controls.peek().keys;
    const down = (a: Action): number => (bound[a].some((c) => this.keys.has(c) || this.tapped.has(c)) ? 1 : 0);
    let mx = down('right') - down('left') + this.stick.x + this.padMove.x;
    let my = down('down') - down('up') + this.stick.y + this.padMove.y;
    const len = Math.hypot(mx, my);
    if (len > 1) { mx /= len; my /= len; }

    const aim = this.aimPoint(w, renderer, touch, mx, my);
    this.tapped.clear();
    this.follow(w);
    const held = w.hand.cards.length;
    const q = this.queued;
    const waiting = this.cardNotYetDealt(w);
    // Aiming with nothing picked chooses the best hand first, so there is something to see the shape of.
    if (this.drag && !this.dragPicked && held && !w.hand.selected.length) {
      this.queued.best = true;
      this.dragPicked = true;
    }
    // Playing with nothing selected picks the best hand first, so one button is enough to play.
    if (!waiting && !held && (q.play || q.best) && w.status === 'fighting') emptyPress.value++;
    const needsPick = q.play && !q.best && w.hand.selected.length === 0 && q.toggle.length + q.toggleIds.length === 0;
    const input: FrameInput = {
      moveX: mx, moveY: my, aimX: aim.x, aimY: aim.y,
      dash: q.dash, toggle: waiting ? [] : q.toggle, toggleIds: waiting ? [] : q.toggleIds, best: !waiting && (q.best || needsPick), clear: q.clear,
      play: !waiting && q.play && !needsPick, discard: !waiting && q.discard, sort: q.sort,
    };
    this.queued = waiting ? { ...q, dash: false, clear: false, sort: null } : emptyQueue();
    return input;
  }

  private aimPoint(w: World, renderer: GameRenderer, touch: boolean, mx: number, my: number): Vec {
    const drag = this.drag ?? this.stillThrowing(w);
    aimed.drag = !!drag && Math.hypot(drag.x, drag.y) > AIM_START;
    if (drag && aimed.drag) {
      const p = w.player;
      const from = renderer.worldToScreen(p.x, p.y);
      const zoom = (renderer.worldToScreen(p.x + 100, p.y).x - from.x) / 100;
      const hud = hudInsets(window.innerWidth, window.innerHeight);
      const box = { left: 16, top: hud.top * 0.6, right: window.innerWidth - 16, bottom: window.innerHeight - hud.bottom };
      const to = dragAim(drag, from, box, zoom || 1);
      this.lastAim = Math.atan2(to.y, to.x);
      // The throw is kept inside the walls, so the preview must be too.
      const inside = (v: number, hi: number): number => Math.max(0, Math.min(hi, v));
      return (aimed.point = { x: inside(p.x + to.x, w.arena.w), y: inside(p.y + to.y, w.arena.h) });
    }
    const pad = device.peek() === 'pad';
    if (pad) {
      const push = Math.hypot(this.padAim.x, this.padAim.y);
      if (push > 0) {
        // How far the stick is pushed is how far out an area hand lands.
        const reach = (90 + 330 * push) / push;
        this.heldAim = { x: this.padAim.x * reach, y: this.padAim.y * reach, at: w.realTime };
      }
      if (this.heldAim && w.realTime - this.heldAim.at <= AIM_HOLD) {
        this.lastAim = Math.atan2(this.heldAim.y, this.heldAim.x);
        return (aimed.point = { x: w.player.x + this.heldAim.x, y: w.player.y + this.heldAim.y });
      }
    }
    // A mouse on the fight's buttons points at a button, not at anybody.
    if (pad || touch || !this.mouse || this.onButton) return (aimed.point = this.autoAim(w, mx, my));
    aimed.point = null;
    return renderer.screenToWorld(this.mouse.x, this.mouse.y);
  }

  private stillThrowing(w: World): Vec | null {
    const t = this.thrown;
    if (!t) return null;
    if (t.played === null) { t.played = w.run.stats.handsPlayed; t.at = w.realTime; }
    if (w.run.stats.handsPlayed === t.played && w.realTime - t.at <= AIM_HOLD) return t.drag;
    this.thrown = null;
    return null;
  }

  /** True while a card press is ahead of the deal and recent enough to hold for it. */
  private cardNotYetDealt(w: World): boolean {
    const q = this.queued;
    const n = w.hand.cards.length;
    const early = n === 0 ? q.play || q.best || q.discard || q.toggle.length > 0 : q.toggle.some((i) => i >= n);
    if (!early) { this.waitingSince = null; return false; }
    this.waitingSince ??= w.realTime;
    if (w.realTime - this.waitingSince <= TUNING.player.inputBuffer) return true;
    this.waitingSince = null;
    return false;
  }

  private autoAim(w: World, mx: number, my: number): Vec {
    const p = w.player;
    let best: Vec | null = null;
    let bestD = 700 * 700;
    for (const e of w.enemies) {
      if (e.dead || e.spawnT > 0) continue;
      const d = (e.x - p.x) ** 2 + (e.y - p.y) ** 2;
      if (d < bestD) { bestD = d; best = e; }
    }
    if (best) this.lastAim = Math.atan2(best.y - p.y, best.x - p.x);
    else if (mx || my) this.lastAim = Math.atan2(my, mx);
    return best ?? { x: p.x + Math.cos(this.lastAim) * 260, y: p.y + Math.sin(this.lastAim) * 260 };
  }
}

let current: InputManager | null = null;

export function pollPad(now: number): void {
  let pads: readonly (PadLike | null)[];
  try {
    pads = navigator.getGamepads?.() ?? [];
  } catch {
    // Blocked by a permissions policy, as in some embeds.
    return;
  }
  current?.poll(pads, now);
}
