import type { FrameInput, Vec, World } from '../shared/types';
import { TUNING } from '../sim/config';
import type { GameRenderer } from './contracts';

/** Turns keyboard, mouse and touch into one FrameInput per frame. */
export class InputManager {
  readonly keys = new Set<string>();
  /** Null until a mouse has been seen, so keyboard-only play aims at the nearest enemy. */
  private mouse: Vec | null = null;
  private stick: Vec = { x: 0, y: 0 };
  /** Keys pressed since the last frame, so a tap shorter than a frame still steps. */
  private readonly tapped = new Set<string>();
  /** World real time a card press started waiting for its card, or null. */
  private waitingSince: number | null = null;
  private queued = { dash: false, best: false, clear: false, play: false, discard: false, sort: null as FrameInput['sort'], toggle: [] as number[] };
  private lastAim = 0;

  constructor(
    stage: HTMLElement,
    private hooks: { active(): boolean; onPause(): void; onTouch(isTouch: boolean): void },
  ) {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.reset());
    window.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'touch') this.mouse = { x: e.clientX, y: e.clientY };
    });
    window.addEventListener('pointerdown', (e) => {
      hooks.onTouch(e.pointerType === 'touch');
      // A click can arrive without any movement before it.
      if (e.pointerType !== 'touch') this.mouse = { x: e.clientX, y: e.clientY };
    }, true);
    stage.addEventListener('pointerdown', (e) => {
      if (!hooks.active() || e.pointerType === 'touch') return;
      if (e.button === 0) this.queued.play = true;
      if (e.button === 2) this.queued.discard = true;
    });
    window.addEventListener('contextmenu', (e) => { if (hooks.active()) e.preventDefault(); });
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLInputElement || !this.hooks.active()) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (/^(Space|Tab|Arrow)/.test(e.code)) e.preventDefault();
    if (e.repeat) return;
    this.keys.add(e.code);
    this.tapped.add(e.code);
    const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
    if (digit) this.queued.toggle.push(Number(digit[1]) - 1);
    else if (e.code === 'Space' || e.code === 'ShiftLeft') this.queued.dash = true;
    else if (e.code === 'KeyE') this.queued.best = true;
    else if (e.code === 'KeyQ') this.queued.discard = true;
    else if (e.code === 'KeyF' || e.code === 'Enter') this.queued.play = true;
    else if (e.code === 'KeyC') this.queued.clear = true;
    else if (e.code === 'KeyR') this.queued.sort = 'rank';
    else if (e.code === 'KeyT') this.queued.sort = 'suit';
    else if (e.code === 'Escape' || e.code === 'KeyP') this.hooks.onPause();
  };

  queue(a: 'dash' | 'best' | 'clear' | 'play' | 'discard'): void { this.queued[a] = true; }
  queueToggle(i: number): void { this.queued.toggle.push(i); }
  queueSort(by: 'rank' | 'suit'): void { this.queued.sort = by; }
  setStick(x: number, y: number): void { this.stick.x = x; this.stick.y = y; }
  reset(): void {
    this.keys.clear();
    this.tapped.clear();
    this.waitingSince = null;
    this.setStick(0, 0);
    this.queued = { dash: false, best: false, clear: false, play: false, discard: false, sort: null, toggle: [] };
  }

  frame(w: World, renderer: GameRenderer, touch: boolean): FrameInput {
    const down = (...codes: string[]): number => (codes.some((c) => this.keys.has(c) || this.tapped.has(c)) ? 1 : 0);
    let mx = down('KeyD', 'ArrowRight') - down('KeyA', 'ArrowLeft') + this.stick.x;
    let my = down('KeyS', 'ArrowDown') - down('KeyW', 'ArrowUp') + this.stick.y;
    const len = Math.hypot(mx, my);
    if (len > 1) { mx /= len; my /= len; }

    const aim = touch || !this.mouse ? this.autoAim(w, mx, my) : renderer.screenToWorld(this.mouse.x, this.mouse.y);
    this.tapped.clear();
    const q = this.queued;
    const waiting = this.cardNotYetDealt(w);
    // Playing with nothing selected picks the best hand first, so one button is enough to play.
    const needsPick = q.play && !q.best && w.hand.selected.length === 0 && q.toggle.length === 0;
    const input: FrameInput = {
      moveX: mx, moveY: my, aimX: aim.x, aimY: aim.y,
      dash: q.dash, toggle: waiting ? [] : q.toggle, best: !waiting && (q.best || needsPick), clear: q.clear,
      play: !waiting && q.play && !needsPick, discard: !waiting && q.discard, sort: q.sort,
    };
    this.queued = waiting
      ? { ...q, dash: false, clear: false, sort: null }
      : { dash: false, best: false, clear: false, play: false, discard: false, sort: null, toggle: [] };
    return input;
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
