/** Frame intervals (ms) that count as struggling, and as comfortable again. The gap is the hysteresis. */
const SLOW = 24;
const FAST = 18.5;
/** Seconds the average has to stay there before anything changes. */
const DROP_AFTER = 2;
const RAISE_AFTER = 8;
/** A longer gap is a hidden tab or a one-off stall, not the frame rate. */
const IGNORE = 250;

/**
 * Picks the print pass quality from real frame intervals. Small phones start and stay low. A device that
 * has had to drop twice stays low, so the look never keeps switching.
 */
export class Quality {
  low = false;
  private avg = 16.7;
  private held = 0;
  private drops = 0;

  /** `interval` is the real time since the last frame in ms; `small` means a phone-sized screen. */
  update(interval: number, small: boolean): boolean {
    if (interval <= 0 || interval > IGNORE) return small || this.low;
    const dt = interval / 1000;
    this.avg += (interval - this.avg) * (1 - Math.exp(-dt / 0.5));
    const wants = this.low ? this.avg < FAST && this.drops < 2 : this.avg > SLOW;
    this.held = wants ? this.held + dt : 0;
    if (this.held > (this.low ? RAISE_AFTER : DROP_AFTER)) {
      this.low = !this.low;
      if (this.low) this.drops++;
      this.held = 0;
    }
    return small || this.low;
  }
}
