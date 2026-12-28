// Turns raw Gamepad snapshots into presses and sticks. No DOM, so it can be fed made-up pads.

import type { Vec } from '../shared/types';

/** The parts of a `Gamepad` that are read. */
export interface PadLike {
  index: number;
  id: string;
  connected: boolean;
  mapping: string;
  buttons: readonly { pressed: boolean; value: number }[];
  axes: readonly number[];
}

export interface PadFrame {
  index: number;
  id: string;
  /** Buttons that went down since the last read. */
  pressed: number[];
  held: boolean[];
  left: Vec;
  right: Vec;
  /** Something was pushed, so the player is using this pad. */
  active: boolean;
}

/** Triggers report a travel, so they press further in than they let go: a resting finger cannot chatter. */
const PRESS = 0.55;
const RELEASE = 0.35;

/** Radial, and rescaled so motion starts from nothing at the edge of the dead zone. */
export function radialDeadzone(x: number, y: number, dead: number): Vec {
  const len = Math.hypot(x, y);
  if (!(len > dead)) return { x: 0, y: 0 };
  const k = Math.min(1, (len - dead) / (1 - dead)) / len;
  return { x: x * k, y: y * k };
}

export class PadReader {
  private readonly held = new Map<number, boolean[]>();
  private last: number | null = null;

  /** The pad in use: the one being pushed, else the one pushed last. */
  read(pads: readonly (PadLike | null)[], deadzone: number): PadFrame | null {
    let chosen: PadFrame | null = null;
    for (const pad of pads) {
      if (!pad?.connected) continue;
      const before = this.held.get(pad.index);
      const held = pad.buttons.map((b, i) => (b.value > 0 ? b.value : b.pressed ? 1 : 0) > (before?.[i] ? RELEASE : PRESS));
      this.held.set(pad.index, held);
      // What is already down when a pad first shows up is not a press: that is the press that woke it.
      const pressed = before ? held.flatMap((down, i) => (down && !before[i] ? [i] : [])) : [];
      const left = radialDeadzone(pad.axes[0] ?? 0, pad.axes[1] ?? 0, deadzone);
      // Right sticks drift more, and a drift here would steal the aim.
      const right = radialDeadzone(pad.axes[2] ?? 0, pad.axes[3] ?? 0, Math.max(deadzone, 0.25));
      const active = !before || pressed.length > 0 || Math.hypot(left.x, left.y) > 0.15 || Math.hypot(right.x, right.y) > 0.15;
      const frame: PadFrame = { index: pad.index, id: pad.id, pressed, held, left, right, active };
      if (!chosen || (active && !chosen.active) || (!chosen.active && pad.index === this.last)) chosen = frame;
    }
    if (chosen?.active) this.last = chosen.index;
    return chosen;
  }

  forget(index: number): void {
    this.held.delete(index);
  }
}
