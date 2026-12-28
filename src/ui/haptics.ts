// A buzz for being hit, for the big hands and for dying, where the device can (iPhones cannot).
import type { GameController } from '../game/contracts';
import type { GameEvent, HandType } from '../shared/types';
import { comfort } from './comfort';

const BIG: ReadonlySet<HandType> = new Set(['four', 'straightFlush', 'royal', 'five']);

/** Milliseconds on, off, on... for the most serious thing that just happened, or nothing. */
export function pulseFor(events: readonly GameEvent[]): number[] | null {
  let out: number[] | null = null;
  for (const e of events) {
    if (e.t === 'playerDied') return [90, 60, 180];
    if (e.t === 'playerHit') out = [70];
    else if (e.t === 'handPlayed' && BIG.has(e.score.type)) out ??= [30, 40, 30];
  }
  return out;
}

export const canBuzz = (): boolean => typeof navigator.vibrate === 'function';

export function initHaptics(game: GameController): void {
  if (!canBuzz()) return;
  let seen = game.events.peek();
  game.events.subscribe((events) => {
    if (events === seen) return;
    seen = events;
    const pulse = pulseFor(events);
    if (pulse && game.touch.peek() && comfort.peek().buzz && !game.settings.peek().reducedMotion) navigator.vibrate(pulse);
  });
}
