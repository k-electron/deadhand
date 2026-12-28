// The one notation for a term inside a sentence: `[mult]`, or `[clubs|Club]` where the words shown differ from the term.

export type Segment = string | { id: string; text: string };

const MARK = /\[([^[\]|]+)(?:\|([^[\]]+))?\]/g;

/** `Game time` and `game-time` are the same term. */
export const termId = (word: string): string => word.trim().toLowerCase().replace(/\s+/g, '-');

export function parse(text: string): Segment[] {
  const out: Segment[] = [];
  let from = 0;
  for (const m of text.matchAll(MARK)) {
    if (m.index > from) out.push(text.slice(from, m.index));
    out.push({ id: termId(m[1]!), text: m[2] ?? m[1]! });
    from = m.index + m[0].length;
  }
  if (from < text.length) out.push(text.slice(from));
  return out;
}

/** The sentence with no marks in it: for labels, aria and any screen that does not draw them yet. */
export const plain = (text: string): string => text.replace(MARK, (_, term: string, shown?: string) => shown ?? term);

/** The terms marked in these texts, each once, in the order they appear. */
export function marksIn(...texts: string[]): string[] {
  const ids = texts.flatMap((t) => parse(t).flatMap((s) => (typeof s === 'string' ? [] : [s.id])));
  return [...new Set(ids)];
}
