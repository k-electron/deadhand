import { describe, expect, it } from 'vitest';
import { CHARACTERS } from '../src/run/characters';
import { deckOf, EXTRA_DECKS } from '../src/run/decks';
import { LEVEL_XP, levelFor, levelPrize, MAX_LEVEL, ownsDeck, xpFor } from '../src/run/mastery';
import { rollCard } from '../src/run/rewards';
import { enterNode, newRun, playerStats, reachable, settle } from '../src/run/run';
import { loadMeta, loadRun, saveRun, type StorageLike } from '../src/run/save';
import type { MetaState, RunState } from '../src/shared/types';

function memory(): StorageLike {
  const data = new Map<string, string>();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
}
const fresh = (): MetaState => loadMeta(memory());
const walk = (meta: MetaState, died: boolean, seed = 'm'): RunState => {
  const run = newRun({ character: 'gunslinger', stake: 0, seed, daily: false, meta });
  enterNode(run, reachable(run)[0]!);
  if (died) run.hp = 0;
  return run;
};

describe('mastery', () => {
  it('runs from 1 to 10 and always pays something for a run sat through', () => {
    expect(MAX_LEVEL).toBe(10);
    expect(levelFor(0)).toBe(1);
    expect(levelFor(LEVEL_XP.at(-1)!)).toBe(10);
    const meta = fresh();
    const gain = settle(walk(meta, true), meta, false).mastery!;
    expect(gain.gained).toBeGreaterThanOrEqual(20);
    expect(meta.mastery.gunslinger).toBe(gain.xp);
    expect(settle(walk(meta, false), meta, false).mastery).toBeNull();
    for (const c of CHARACTERS) for (let level = 2; level <= 10; level++) expect(levelPrize(c.id, level)).toBeTruthy();
  });

  it('pays more for going further and for winning', () => {
    const meta = fresh();
    const shallow = walk(meta, true);
    const deep = walk(meta, true);
    deep.act = 3;
    expect(xpFor(deep, false)).toBeGreaterThan(xpFor(shallow, false));
    expect(xpFor(deep, true)).toBeGreaterThan(xpFor(deep, false));
  });

  it('opens two decks per character and a side-grade by level', () => {
    const meta = fresh();
    for (const c of CHARACTERS) {
      const [first, second] = EXTRA_DECKS[c.id];
      expect(ownsDeck(meta, c.id, first!.id)).toBe(false);
      meta.mastery[c.id] = LEVEL_XP[2]!;
      expect(ownsDeck(meta, c.id, first!.id)).toBe(true);
      expect(ownsDeck(meta, c.id, second!.id)).toBe(false);
      meta.mastery[c.id] = LEVEL_XP[6]!;
      expect(ownsDeck(meta, c.id, second!.id)).toBe(true);
    }
  });

  it('keeps house decks card for card, and ignores a choice not yet earned or made for a daily', () => {
    const meta = fresh();
    for (const c of CHARACTERS) expect(deckOf(c.id, 'standard').build()).toEqual(c.deck());
    const run = newRun({ character: 'gunslinger', stake: 0, seed: 'x', daily: false, meta, deckId: 'court', sidegrade: true });
    expect(run).toMatchObject({ deckId: 'standard', sidegrade: false, maxHp: 6 });
    meta.mastery.gunslinger = 5000;
    const own = newRun({ character: 'gunslinger', stake: 0, seed: 'x', daily: false, meta, deckId: 'court', sidegrade: true });
    expect(own).toMatchObject({ deckId: 'court', sidegrade: true, maxHp: 5 });
    expect(playerStats(own).handSize).toBe(playerStats(run).handSize - 1);
    const daily = newRun({ character: 'gunslinger', stake: 0, seed: 'daily-x', daily: true, meta, deckId: 'court', sidegrade: true });
    expect(daily).toMatchObject({ deckId: 'standard', sidegrade: false });
  });

  it('keeps reward cards inside the deck, and the choice survives a save', () => {
    const meta = fresh();
    meta.mastery.gunslinger = 5000;
    const run = newRun({ character: 'gunslinger', stake: 0, seed: 'low', daily: false, meta, deckId: 'low' });
    for (let i = 0; i < 200; i++) expect(rollCard(run).rank).toBeLessThanOrEqual(9);
    const s = memory();
    saveRun(s, run);
    expect(loadRun(s)).toMatchObject({ deckId: 'low', deck: run.deck });
  });
});
