// A tap on the words waves them away. Only looks: every event goes on to whatever is under it.

/** Longer or further than this and it is a thumb walking or a scroll, not a tap. */
const TAP_MS = 300;
const TAP_PX = 12;

/** Presses the explainer has taken as asking about a word: they wave nothing away. */
export const claimed = new WeakSet<Event>();

/** Calls `wave` for a short, still press that starts and ends inside `target`. Returns the way to stop listening. */
export function onTapOver(target: () => Element | null, wave: () => void): () => void {
  const downs = new Map<number, { x: number; y: number; at: number }>();
  const over = (e: PointerEvent): boolean => {
    const b = target()?.getBoundingClientRect();
    return !!b && b.width > 0 && e.clientX >= b.left && e.clientX <= b.right && e.clientY >= b.top && e.clientY <= b.bottom;
  };
  const down = (e: PointerEvent): void => {
    if (over(e) && !claimed.has(e)) downs.set(e.pointerId, { x: e.clientX, y: e.clientY, at: e.timeStamp });
  };
  const up = (e: PointerEvent): void => {
    const d = downs.get(e.pointerId);
    downs.delete(e.pointerId);
    if (d && e.type === 'pointerup' && e.timeStamp - d.at < TAP_MS && Math.hypot(e.clientX - d.x, e.clientY - d.y) < TAP_PX && over(e)) wave();
  };
  const opts = { capture: true, passive: true } as const;
  window.addEventListener('pointerdown', down, opts);
  window.addEventListener('pointerup', up, opts);
  window.addEventListener('pointercancel', up, opts);
  return () => {
    window.removeEventListener('pointerdown', down, opts);
    window.removeEventListener('pointerup', up, opts);
    window.removeEventListener('pointercancel', up, opts);
  };
}

/** A pad has no H: a click of the left stick waves words away, where the player has bound nothing else to it. */
export const PAD_WAVE = 10;

/** Calls `wave` when the left stick is newly clicked. A click already held does not count. */
export function onPadWave(wave: () => void): () => void {
  let was = true;
  const poll = (): void => {
    frame = requestAnimationFrame(poll);
    const down = [...(navigator.getGamepads?.() ?? [])].some((pad) => !!pad?.buttons[PAD_WAVE]?.pressed);
    if (down && !was) wave();
    was = down;
  };
  let frame = requestAnimationFrame(poll);
  return () => cancelAnimationFrame(frame);
}
