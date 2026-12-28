// Arrow keys move focus to the nearest control in that direction.

export type Dir = 'up' | 'down' | 'left' | 'right';

const FOCUSABLE = 'button, input, [href], [tabindex]:not([tabindex="-1"])';

function focusables(root: ParentNode): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => !el.closest('[inert]') && !(el as HTMLButtonElement).disabled && el.tabIndex >= 0 && el.getClientRects().length > 0,
  );
}

export function focusFirst(root: ParentNode): void {
  const target = root.querySelector<HTMLElement>('[data-autofocus]') ?? focusables(root)[0];
  target?.focus({ preventScroll: true });
}

/** The topmost layer that can take input. */
export function topLayer(): HTMLElement | undefined {
  return [...document.querySelectorAll<HTMLElement>('.deadhand > .layer:not([inert])')].pop();
}

export function moveFocus(root: ParentNode, dir: Dir): void {
  const all = focusables(root);
  const from = document.activeElement as HTMLElement | null;
  if (!from || !all.includes(from)) { focusFirst(root); return; }
  const a = from.getBoundingClientRect();
  const horizontal = dir === 'left' || dir === 'right';
  const sign = dir === 'left' || dir === 'up' ? -1 : 1;
  let best: HTMLElement | null = null;
  let bestScore = Infinity;
  for (const el of all) {
    if (el === from) continue;
    const b = el.getBoundingClientRect();
    const dx = b.x + b.width / 2 - (a.x + a.width / 2);
    const dy = b.y + b.height / 2 - (a.y + a.height / 2);
    const along = (horizontal ? dx : dy) * sign;
    if (along <= 4) continue;
    // Edge gap across the axis, so wide neighbours are not penalised for their centres.
    const across = horizontal
      ? Math.max(0, b.top - a.bottom, a.top - b.bottom)
      : Math.max(0, b.left - a.right, a.left - b.right);
    // Left and right stay in the row if the row has anything left to offer.
    const offRow = horizontal && across > 0 ? 1000 : 0;
    const score = offRow + along + across * 3 + Math.abs(horizontal ? dy : dx) * 0.2;
    if (score < bestScore) { bestScore = score; best = el; }
  }
  // Nothing that way, as under a bar stuck to the foot of a long screen: up and down still go on in
  // reading order, so nothing is out of a pad's reach.
  if (!best && !horizontal) best = all[all.indexOf(from) + sign] ?? null;
  if (!best) return;
  best.focus();
  best.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
