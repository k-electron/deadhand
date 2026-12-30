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

type Box = Pick<DOMRect, 'x' | 'y' | 'width' | 'height'>;

/** Which of `others` an arrow leads to from `a`, or -1 where there is nothing that way. */
export function nearest(a: Box, others: readonly Box[], dir: Dir): number {
  const horizontal = dir === 'left' || dir === 'right';
  const sign = dir === 'left' || dir === 'up' ? -1 : 1;
  let best = -1;
  let bestScore = Infinity;
  others.forEach((b, i) => {
    const dx = b.x + b.width / 2 - (a.x + a.width / 2);
    const dy = b.y + b.height / 2 - (a.y + a.height / 2);
    const along = (horizontal ? dx : dy) * sign;
    if (along <= 4) return;
    // Beside it, not above or below, though the one with the ring stands a few pixels higher than its neighbours.
    if (!horizontal && Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > Math.min(a.height, b.height) / 2) return;
    // Edge gap across the axis, so wide neighbours are not penalised for their centres.
    const across = horizontal
      ? Math.max(0, b.y - (a.y + a.height), a.y - (b.y + b.height))
      : Math.max(0, b.x - (a.x + a.width), a.x - (b.x + b.width));
    // Left and right stay in the row if the row has anything left to offer.
    const offRow = horizontal && across > 0 ? 1000 : 0;
    const score = offRow + along + across * 3 + Math.abs(horizontal ? dy : dx) * 0.2;
    if (score < bestScore) { bestScore = score; best = i; }
  });
  return best;
}

export function moveFocus(root: ParentNode, dir: Dir): void {
  const all = focusables(root);
  const from = document.activeElement as HTMLElement | null;
  if (!from || !all.includes(from)) { focusFirst(root); return; }
  const others = all.filter((el) => el !== from);
  const horizontal = dir === 'left' || dir === 'right';
  let best: HTMLElement | null = others[nearest(from.getBoundingClientRect(), others.map((el) => el.getBoundingClientRect()), dir)] ?? null;
  // Nothing that way, as under a bar stuck to the foot of a long screen: up and down still go on in
  // reading order, so nothing is out of a pad's reach.
  if (!best && !horizontal) best = all[all.indexOf(from) + (dir === 'up' ? -1 : 1)] ?? null;
  if (!best) return;
  best.focus();
  best.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
