// The one knowledge base: what every term means, and whether this player may be told yet. Pure: no DOM.
import type { MetaState, RunState } from '../shared/types';
import { plain } from './mark';
import { PLAY } from './play';
import { GROUPS, type Ctx, type Entry, type Group, type Text, type Tone } from './types';
import { WORLD } from './world';

export { marksIn, parse, plain, termId, type Segment } from './mark';
export { HAND_DOES, SUIT_GIVES, SUIT_WORDS } from './play';
export { GROUPS, type Ctx, type Entry, type Group, type Text, type Tone } from './types';

export const ENTRIES: readonly Entry[] = [...PLAY, ...WORLD];
const BY_ID = new Map(ENTRIES.map((e) => [e.id, e]));
export const entry = (id: string): Entry | undefined => BY_ID.get(id);

export type State = 'known' | 'shrouded' | 'absent';

export function context(meta: MetaState, run: RunState | null): Ctx {
  return { meta, run, met: new Set(meta.codex?.met) };
}

export function stateOf(e: Entry, c: Ctx): State {
  if (e.known === 'start' || c.met.has(e.id)) return 'known';
  const reached = Math.max(c.meta.bestAct, c.run?.act ?? 1);
  return e.shroud && (!e.act || reached >= e.act) ? 'shrouded' : 'absent';
}

export const say = (t: Text, c: Ctx): string => (typeof t === 'function' ? t(c) : t);

/** A known entry, ready to print. The texts keep their marks. */
export interface Told { id: string; name: string; group: Group; tone?: Tone; short: string; long?: string; see: { id: string; name: string }[] }

/** Null unless the player may be told: a shrouded or absent term is never explained anywhere. */
export function tell(id: string, c: Ctx): Told | null {
  const e = BY_ID.get(id);
  if (!e || stateOf(e, c) !== 'known') return null;
  const known = (other: string): boolean => stateOf(BY_ID.get(other)!, c) === 'known';
  const long = e.long === undefined ? '' : say(e.long, c);
  return {
    id, name: e.name, group: e.group, ...(e.tone ? { tone: e.tone } : {}),
    short: say(e.short, c), ...(long ? { long } : {}),
    see: (e.see ?? []).filter((other) => BY_ID.has(other) && known(other)).map((other) => ({ id: other, name: BY_ID.get(other)!.name })),
  };
}

export type Row =
  | ({ state: 'known'; unread: boolean } & Told)
  /** A blank: no name and no count, only roughly how such things are met. */
  | { state: 'shrouded'; key: string; line: string };
export interface Section { group: Group; title: string; rows: Row[] }

/** The whole book as this player may see it, in reading order. */
export function sections(c: Ctx): Section[] {
  const fresh = new Set(unread(c.meta));
  return (Object.keys(GROUPS) as Group[]).map((group) => {
    const rows: Row[] = [];
    const blanks = new Set<string>();
    for (const e of ENTRIES) {
      if (e.group !== group) continue;
      const state = stateOf(e, c);
      if (state === 'known') rows.push({ state, unread: fresh.has(e.id), ...tell(e.id, c)! });
      else if (state === 'shrouded') {
        // One row for all that share a line: a row for each would give their number away.
        if (!blanks.has(e.shroud!)) rows.push({ state, key: `blank-${blanks.size}`, line: e.shroud! });
        blanks.add(e.shroud!);
      }
    }
    return { group, title: GROUPS[group], rows };
  }).filter((s) => s.rows.length);
}

/** Entries that were not there at the start and have not been opened since they arrived. */
export function unread(meta: MetaState): string[] {
  const read = new Set(meta.codex?.read);
  return (meta.codex?.met ?? []).filter((id) => BY_ID.get(id)?.known === 'met' && !read.has(id));
}

/** A short line with no run and no career behind it, for a note that prints words with nothing to hover. */
export function define(id: string): string {
  const nobody = { meta: { stakes: {}, characters: [] } as unknown as MetaState, run: null, met: new Set<string>() };
  return plain(say(BY_ID.get(id)!.short, nobody));
}
