// Grids that fit what is in them: as many columns as there is room for, and nothing left on a row of its own.
import { useLayoutEffect, useRef } from 'preact/hooks';
import { columns } from './place';

/** For a grid whose style sheet names the narrowest an item of it may be, as `--least`. `count` is for rows of rows. */
export function useColumns<T extends HTMLElement>(count?: number) {
  const ref = useRef<T>(null);
  // After every draw: the things in it come and go.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const lay = (): void => {
      const style = getComputedStyle(el);
      const least = parseFloat(style.getPropertyValue('--least'));
      const gap = parseFloat(style.columnGap) || 0;
      const width = el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      if (!least || width <= 0) return;
      const all = count ?? el.childElementCount;
      const cols = columns(all, Math.floor((width + gap) / (least + gap)));
      el.style.setProperty('--cols', String(cols));
      // How wide one column is, for a last one that has to be centred by itself.
      if (count === undefined) el.style.setProperty('--one', `${(width - (cols - 1) * gap) / cols}px`);
      // Rows of rows (a deck by suit) are marked row by row.
      for (const row of count === undefined ? [el] : el.querySelectorAll('ul')) row.toggleAttribute('data-lone', cols > 1 && row.childElementCount % cols === 1);
    };
    lay();
    const seen = new ResizeObserver(lay);
    seen.observe(el);
    return () => seen.disconnect();
  });
  return ref;
}
