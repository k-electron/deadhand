// What a browser leaves undone for a player with two thumbs on the glass.

/** A press that moves further than this was a scroll or a change of mind. */
const SLOP = 12;
/** Long enough for a browser that does send its own click to have sent it. */
const WAIT_MS = 60;

/**
 * Browsers send `click` only for the first finger down, so with one thumb resting anywhere every ordinary button is
 * dead to the other. This clicks for it. The fight's own buttons act on the press and are left alone.
 */
export function secondFingerClicks(root: HTMLElement): void {
  const down = new Map<number, { button: HTMLElement; x: number; y: number }>();
  const BUTTON = 'button:not(.hud button), label';
  root.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch' || e.isPrimary) return;
    const button = (e.target as Element).closest<HTMLElement>(BUTTON);
    if (button) down.set(e.pointerId, { button, x: e.clientX, y: e.clientY });
  });
  root.addEventListener('pointercancel', (e) => { down.delete(e.pointerId); });
  root.addEventListener('pointerup', (e) => {
    const d = down.get(e.pointerId);
    down.delete(e.pointerId);
    if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > SLOP) return;
    const at = document.elementFromPoint(e.clientX, e.clientY);
    if (!at || !d.button.contains(at)) return;
    let clicked = false;
    const saw = (): void => { clicked = true; };
    d.button.addEventListener('click', saw, { once: true, capture: true });
    setTimeout(() => {
      d.button.removeEventListener('click', saw, { capture: true });
      if (!clicked && d.button.isConnected) d.button.click();
    }, WAIT_MS);
  });
}
