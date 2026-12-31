import { useEffect, useRef } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { useUi } from '../context';
import { focusFirst } from '../nav';

export function CloudMark({ tone }: { tone: 'good' | 'busy' | 'bad' }) {
  return (
    <svg class="cloud-mark" viewBox="0 0 32 24" aria-hidden="true">
      <path d="M8 21a6.5 6.5 0 0 1-.8-12.95A9 9 0 0 1 24.4 9.6 5.8 5.8 0 0 1 24 21Z" />
      <path class="in" d={tone === 'good' ? 'M11 13.5l3.5 3.5 7-7' : tone === 'busy' ? 'M11 14h.1M16 14h.1M21 14h.1' : 'M16 8.5v6M16 18h.1'} />
    </svg>
  );
}

/**
 * The contents of a sheet that changes while it is open. When the button that held the focus goes, the ring moves to
 * the sheet's new first choice, so that a keyboard or a pad is never left nowhere.
 */
export function Steady({ view, children }: { view: string; children: ComponentChildren }) {
  const ref = useRef<HTMLDivElement>(null);
  const { game } = useUi();
  useEffect(() => {
    const veil = ref.current?.closest<HTMLElement>('.veil');
    if (!veil || game.touch.peek() || veil.closest('[inert]') || veil.contains(document.activeElement)) return;
    focusFirst(veil);
  }, [view]);
  return <div class="cloud-body" ref={ref}>{children}</div>;
}
