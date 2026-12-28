// Display lettering cut as straight-edged paths, so headings look the same on every
// system without a webfont. Cap height is 20 units; CSS font-size sets the cap height.

const BOWL = 'M3.6 3.6H7.4V16.4H3.6Z';
const O = 'M3 0H8L11 3V17L8 20H3L0 17V3Z' + BOWL;

const GLYPHS: Record<string, readonly [number, string]> = {
  A: [11, 'M0 20V4L3 0H8L11 4V20H7.4V13.4H3.6V20ZM3.6 4V9.8H7.4V4Z'],
  B: [11, 'M0 0H8L11 3V8L9.5 10L11 12V17L8 20H0ZM3.6 3.6V8.2H7.4V3.6ZM3.6 11.6V16.4H7.4V11.6Z'],
  C: [11, 'M3 0H8L11 3V7H7.4V3.6H3.6V16.4H7.4V13H11V17L8 20H3L0 17V3Z'],
  D: [11, 'M0 0H7L11 4V16L7 20H0ZM3.6 3.6V16.4H6L7.4 15V5L6 3.6Z'],
  E: [10, 'M0 0H10V3.6H3.6V8.2H9V11.8H3.6V16.4H10V20H0Z'],
  F: [10, 'M0 0H10V3.6H3.6V8.4H9V12H3.6V20H0Z'],
  G: [11, 'M3 0H8L11 3V7H7.4V3.6H3.6V16.4H7.4V12.8H5.4V9.6H11V17L8 20H3L0 17V3Z'],
  H: [11, 'M0 0H3.6V8.2H7.4V0H11V20H7.4V11.8H3.6V20H0Z'],
  I: [3.8, 'M0 0H3.8V20H0Z'],
  J: [10, 'M6.2 0H10V17L7 20H3L0 17V12.5H3.6V16.4H6.2Z'],
  K: [11, 'M0 0H3.6V8L7.2 0H11.2L7 9.6L11.2 20H7.2L3.6 11.4V20H0Z'],
  L: [9.5, 'M0 0H3.6V16.4H9.5V20H0Z'],
  M: [13.4, 'M0 20V0H4.2L6.7 7L9.2 0H13.4V20H10V7.4L7.8 13H5.6L3.4 7.4V20Z'],
  N: [11, 'M0 20V0H3.8L7.4 10V0H11V20H7.2L3.6 10V20Z'],
  O: [11, O],
  P: [11, 'M0 0H8L11 3V10L8 13H3.6V20H0ZM3.6 3.6V9.4H7.4V3.6Z'],
  Q: [12, 'M3 0H8L11 3V16.5L10.4 17.2L12.4 20.6H8.6L8 20H3L0 17V3Z' + BOWL],
  R: [11, 'M0 0H8L11 3V9L9 11L11.2 20H7.4L5.6 12.6H3.6V20H0ZM3.6 3.6V9H7.4V3.6Z'],
  S: [11, 'M3 0H8L11 3V6.6H7.4V3.6H3.6V8.2H8L11 11.2V17L8 20H3L0 17V13.4H3.6V16.4H7.4V11.8H3L0 8.8V3Z'],
  T: [11, 'M0 0H11V3.6H7.3V20H3.7V3.6H0Z'],
  U: [11, 'M0 0H3.6V16.4H7.4V0H11V17L8 20H3L0 17Z'],
  V: [11.4, 'M0 0H3.6L5.7 13.6L7.8 0H11.4L7.8 20H3.6Z'],
  W: [15, 'M0 0H3.5L4.9 13L6.2 0H8.8L10.1 13L11.5 0H15L12.6 20H8.8L7.5 9.6L6.2 20H2.4Z'],
  X: [11, 'M0 0H3.8L5.5 6L7.2 0H11L7.5 10L11 20H7.2L5.5 14L3.8 20H0L3.5 10Z'],
  Y: [11, 'M0 0H3.8L5.5 7L7.2 0H11L7.3 12.4V20H3.7V12.4Z'],
  Z: [11, 'M0 0H11V4L4.6 16.4H11V20H0V16L6.4 3.6H0Z'],
  '0': [11, O],
  '1': [7.6, 'M0 4L4 0H7.6V20H4V6.4L0 8Z'],
  '2': [11, 'M0 3L3 0H8L11 3V8.4L5 16.4H11V20H0V15.6L7.4 7V3.6H3.6V6.8H0Z'],
  '3': [11, 'M0 0H8L11 3V8L9.5 10L11 12V17L8 20H0V16.4H7.4V11.8H3V8.2H7.4V3.6H0Z'],
  '4': [11.6, 'M6 0H10V12H11.6V15.6H10V20H6.4V15.6H0V12ZM6.4 6L3.6 12H6.4Z'],
  '5': [11, 'M0 0H10.6V3.6H3.6V8.2H8L11 11.2V17L8 20H0V16.4H7.4V11.8H0Z'],
  '6': [11, 'M3 0H10V3.6H3.6V8.2H8L11 11.2V17L8 20H3L0 17V3ZM3.6 11.8V16.4H7.4V11.8Z'],
  '7': [11, 'M0 0H11V4L6 20H2.2L7.2 3.6H0Z'],
  '8': [11, 'M3 0H8L11 3V8L9.5 10L11 12V17L8 20H3L0 17V12L1.5 10L0 8V3ZM3.6 3.6V8.2H7.4V3.6ZM3.6 11.8V16.4H7.4V11.8Z'],
  '9': [11, 'M3 0H8L11 3V17L8 20H1V16.4H7.4V11.8H3L0 8.8V3ZM3.6 3.6V8.2H7.4V3.6Z'],
  '-': [6, 'M0 8.4H6V11.8H0Z'],
  '+': [9, 'M2.9 4.5H6.1V8.4H9V11.6H6.1V15.5H2.9V11.6H0V8.4H2.9Z'],
  '×': [10, 'M0 6.3L2.3 4L5 6.7L7.7 4L10 6.3L7.3 9L10 11.7L7.7 14L5 11.3L2.3 14L0 11.7L2.7 9Z'],
  '=': [9, 'M0 5.6H9V9H0ZM0 12H9V15.4H0Z'],
  '.': [3.8, 'M0 16.2H3.8V20H0Z'],
  ',': [3.8, 'M0 16.2H3.8V20.5L1.4 23H0L1.3 20H0Z'],
  ':': [3.8, 'M0 4.6H3.8V8.4H0ZM0 14H3.8V17.8H0Z'],
  "'": [3.6, 'M0 0H3.6V3.8L1.4 6.4H0L1.2 3.8H0Z'],
  '!': [3.8, 'M0 0H3.8L3.2 13.4H.6ZM0 16.2H3.8V20H0Z'],
  '?': [11, 'M0 3L3 0H8L11 3V8.6L7.4 12V14H3.8V10.6L7.4 7.2V3.6H3.6V6.8H0ZM3.7 16.2H7.5V20H3.7Z'],
  '/': [9, 'M6 0H9.4L3.4 20H0Z'],
  '%': [13, 'M9.6 0H13L3.4 20H0ZM0 0H5V6H0ZM8 14H13V20H8Z'],
};

const GAP = 1.9;

function glyphRun(word: string): { width: number; parts: { x: number; d: string }[] } {
  let x = 0;
  const parts: { x: number; d: string }[] = [];
  for (const ch of word.toUpperCase().replaceAll('’', "'")) {
    const g = GLYPHS[ch];
    if (!g) continue;
    parts.push({ x, d: g[1] });
    x += g[0] + GAP;
  }
  return { width: Math.max(0, x - GAP), parts };
}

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
