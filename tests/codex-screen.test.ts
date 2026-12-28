// The Codex's pages, worked out without a browser. What is drawn of them is walked by scripts/codex-check.cjs.
import { describe, expect, it, vi } from 'vitest';
import { context, ENTRIES, sections, tell, type Ctx } from '../src/codex';
import { loadMeta, type StorageLike } from '../src/run/save';
import { blanks, parts, sample, search } from '../src/ui/codex/model';

vi.stubGlobal('window', { matchMedia: () => ({ matches: false }), addEventListener: () => {} });

const memory = (data = new Map<string, string>()): StorageLike => ({ getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) });
const player = (met: string[] = [], bestAct = 0): Ctx => {
  const meta = loadMeta(memory());
  meta.codex = { met, read: [] };
  meta.bestAct = bestAct;
  return context(meta, null);
};
const saves: [string, Ctx][] = [
  ['new', player()],
  ['act 1', player(['foe:chip', 'vice:knuckles', 'elite'], 1)],
  ['act 2', player(['foe:shark', 'foe:dealer', 'loaded', 'reroll', 'armoured'], 2)],
  ['complete', player(ENTRIES.map((e) => e.id), 4)],
];
const rows = (c: Ctx) => sections(c).flatMap((s) => parts(s).flatMap((p) => p.rows));

describe('the pages', () => {
  it.each(saves)('hold what a %s player has met and nothing else', (_, c) => {
    const listed = rows(c).map((r) => r.id).sort();
    expect(listed).toEqual(ENTRIES.filter((e) => tell(e.id, c)).map((e) => e.id).sort());
  });

  it.each(saves)('give a %s player one blank row for each thing to wonder about, never one for each thing', (_, c) => {
    for (const s of sections(c)) {
      const lines = blanks(s);
      expect(new Set(lines).size, s.group).toBe(lines.length);
      // A line says what sort of thing is coming, not how many.
      for (const line of lines) expect(line).not.toMatch(/\d/);
    }
  });

  it.each(saves)('find for a %s player only what has been met', (_, c) => {
    const known = new Set(rows(c).map((r) => r.id));
    const asked = [...ENTRIES.map((e) => e.name), 'five', 'flush', 'boss', 'the'];
    for (const q of asked) for (const row of search(c, q, 99)) expect(known.has(row.id), `${q} found ${row.id}`).toBe(true);
    for (const s of sections(c)) expect(sample(s)).not.toMatch(/undefined/);
  });

  it('puts the entry of that name first, and finds it by another of its words', () => {
    const c = player();
    expect(search(c, 'mult')[0]?.id).toBe('mult');
    expect(search(c, 'Chips')[0]?.id).toBe('chips');
    expect(search(c, 'money').map((r) => r.id)).toContain('gold');
    expect(search(c, 'a')).toEqual([]);
  });
});
