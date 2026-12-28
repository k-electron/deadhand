import { glyphRun } from '../shared/glyphs';

/** A line of cut lettering. Wraps between words; reads to assistive tech as `text`. */
export function Cut({ text, class: cls }: { text: string | number; class?: string }) {
  const s = String(text);
  return (
    <span class={cls ? `cut ${cls}` : 'cut'} role="img" aria-label={s}>
      {s.split(' ').filter(Boolean).map((word, i) => {
        const { width, parts } = glyphRun(word);
        return (
          <svg key={i} viewBox={`0 0 ${width} 20`} style={{ width: `${width / 20}em` }} aria-hidden="true">
            {parts.map((p, j) => <path key={j} d={p.d} transform={`translate(${p.x} 0)`} />)}
          </svg>
        );
      })}
    </span>
  );
}
