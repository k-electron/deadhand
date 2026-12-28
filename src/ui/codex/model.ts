// What the Codex's pages hold, worked out apart from how they are drawn. Pure: no DOM.
// Everything here starts from `sections(c)`, so a page can only ever hold what this player may be told.
import { entry, plain, sections, type Ctx, type Group, type Row, type Section } from '../../codex';

export type CodexView =
  | { k: 'home' }
  | { k: 'section'; group: Group }
  | { k: 'entry'; id: string }
  | { k: 'runs' };

export type Known = Extract<Row, { state: 'known' }>;

/** A heading inside a section, for the ones long enough to need it. Null for no heading. */
function headingFor(group: Group, id: string): string | null {
  switch (group) {
    case 'suits': return ['spades', 'hearts', 'diamonds', 'clubs'].includes(id) ? 'The four suits' : 'Bands printed on cards';
    case 'vices': return id.startsWith('vice:') ? 'Vices you have seen' : 'How it works';
    case 'enemies': {
      if (id.startsWith('foe:')) return ['dealer', 'pilot', 'snakeEyes', 'bookmaker', 'house'].includes(id.slice(4)) ? 'Bosses' : 'Enemies you have met';
      return id === 'staff' ? null : 'Special powers';
    }
    case 'people': return id.startsWith('gun:') ? 'Guns' : 'Characters';
    case 'floor': return ['hold', 'hunt', 'debt-room'].includes(id) ? 'Rooms with a different goal' : 'Things you see';
    default: return null;
  }
}

/** A section's known entries under their headings, headings in the order they first come up. */
export function parts(section: Section): { heading: string | null; rows: Known[] }[] {
  const out: { heading: string | null; rows: Known[] }[] = [];
  for (const row of section.rows) {
    if (row.state !== 'known') continue;
    const heading = headingFor(section.group, row.id);
    let part = out.find((p) => p.heading === heading);
    if (!part) out.push(part = { heading, rows: [] });
    part.rows.push(row);
  }
  return out;
}

/** The blank rows' lines. They go last, so their place in a list says nothing. */
export const blanks = (section: Section): string[] => section.rows.flatMap((r) => (r.state === 'shrouded' ? [r.line] : []));

/** A topic's taste of what is in it. */
export const sample = (section: Section): string => {
  const names = section.rows.flatMap((r) => (r.state === 'known' ? [r.name.replace(/ \(.*/, '')] : []));
  if (!names.length) return 'Nothing met yet';
  return `${names.slice(0, 3).join(', ')}${names.length > 3 ? '…' : ''}`;
};

const fold = (s: string): string => s.toLowerCase().replace(/[’']/g, '').trim();

/** Known entries with the word in their name, their other names or their text, nearest first. */
export function search(c: Ctx, query: string, most = 12): Known[] {
  const q = fold(query);
  if (q.length < 2) return [];
  const found: [number, number, Known][] = [];
  let at = 0;
  for (const s of sections(c)) {
    for (const row of s.rows) {
      at++;
      if (row.state !== 'known') continue;
      const names = [row.name, ...(entry(row.id)?.words ?? [])].map(fold);
      const rank = names.some((n) => n === q) ? 0
        : names.some((n) => n.startsWith(q)) ? 1
          : names.some((n) => n.includes(q)) ? 2
            : fold(plain(row.short)).includes(q) ? 3
              : row.long && fold(plain(row.long)).includes(q) ? 4 : -1;
      if (rank >= 0) found.push([rank, at, row]);
    }
  }
  return found.sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, most).map((f) => f[2]);
}
