/** A stop shorter than this (real seconds) never starts the print wave. */
const HOLD = 0.2;
const SPREAD = 0.35;
const RETREAT = 0.3;

/**
 * Turns the world's time scale into the look of a stop. Players stop and start every second or two, so
 * nothing here may snap: colour drains a little at once, and the print only spreads while a stop is held.
 */
export class Stall {
  /** 0..1, follows the stop closely. */
  slow = 0;
  /** 0..1, how far the print has spread. */
  wave = 0;
  private held = 0;

  reset(): void {
    this.slow = this.wave = this.held = 0;
  }

  /** `stalled` is 0 at full speed, 1 at a full stop. `dt` is real time. */
  update(stalled: number, dt: number): void {
    this.slow += (stalled - this.slow) * (1 - Math.exp(-dt / 0.05));
    this.held = stalled > 0.6 ? this.held + dt : 0;
    this.wave = this.held > HOLD ? Math.min(1, this.wave + dt / SPREAD) : Math.max(0, this.wave - dt / RETREAT);
  }
}
