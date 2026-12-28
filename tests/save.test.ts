import { describe, expect, it } from 'vitest';
import { applyOffer, enterNode, newRun, reachable } from '../src/run/run';
import { clearRun, loadMeta, loadRun, loadSettings, saveMeta, saveRun, saveSettings, type StorageLike } from '../src/run/save';

function memory(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}
const blocked: StorageLike = {
  getItem: () => { throw new Error('private mode'); },
  setItem: () => { throw new Error('quota'); },
  removeItem: () => { throw new Error('private mode'); },
};

function playedRun() {
  const run = newRun({ character: 'widow', stake: 3, seed: 'keep', daily: false, meta: loadMeta(memory()) });
  enterNode(run, reachable(run)[0]!);
  applyOffer(run, { kind: 'vice', viceId: 'body_count' });
  applyOffer(run, { kind: 'card', card: { id: 0, rank: 14, suit: 'H', foil: 'glass' } });
  run.stats.handCounts.pair = 4;
  run.vices[1]!.n = 9;
  return run;
}

describe('save', () => {
  it('round-trips a run, meta and settings', () => {
    const s = memory();
    const run = playedRun();
    saveRun(s, run);
    expect(loadRun(s)).toEqual(run);
    clearRun(s);
    expect(loadRun(s)).toBeNull();

    const meta = loadMeta(s);
    meta.markers = 40;
    meta.perks = { nest_egg: 2 };
    meta.characters.push('widow');
    meta.daily['2026-12-28'] = 9;
    saveMeta(s, meta);
    expect(loadMeta(s)).toEqual(meta);

    const settings = { ...loadSettings(s), shake: 0, bigSuits: true };
    saveSettings(s, settings);
    expect(loadSettings(s)).toEqual(settings);
  });

  it('shrugs off garbage and blocked storage', () => {
    for (const junk of ['', '{', 'null', '[]', '7', '"hi"', '{"version":1}', '{"version":1,"map":{"nodes":[null]}}']) {
      const s = memory();
      for (const k of ['deadhand.meta', 'deadhand.run', 'deadhand.settings']) s.data.set(k, junk);
      expect(loadRun(s)).toBeNull();
      expect(loadMeta(s).characters).toEqual(['gunslinger']);
      expect(loadSettings(s).damageNumbers).toBe(true);
    }
    expect(loadRun(blocked)).toBeNull();
    expect(loadMeta(blocked).markers).toBe(0);
    expect(() => {
      saveRun(blocked, playedRun());
      saveMeta(blocked, loadMeta(blocked));
      saveSettings(blocked, loadSettings(blocked));
      clearRun(blocked);
    }).not.toThrow();
  });

  it('takes the second copy when the first is scrambled, and never brings back a finished run', () => {
    const s = memory();
    const run = playedRun();
    const meta = loadMeta(s);
    meta.markers = 77;
    meta.characters.push('widow');
    saveMeta(s, meta);
    saveRun(s, run);
    s.data.set('deadhand.meta', '{"version":2,"mar');
    s.data.set('deadhand.run', '{"version":2,"se');
    expect(loadMeta(s)).toEqual(meta);
    expect(loadRun(s)).toEqual(run);
    // The old build knows nothing of the second copy and removes only the first.
    s.data.delete('deadhand.run');
    expect(loadRun(s)).toBeNull();
    saveRun(s, run);
    clearRun(s);
    expect([...s.data.keys()].filter((k) => k.startsWith('deadhand.run'))).toEqual([]);
  });

  it('rebuilds one damaged list from the others', () => {
    const s = memory();
    s.data.set('deadhand.meta', JSON.stringify({ version: 2, runs: 4, characters: 'oops', unlocked: null, contracts: ['widow', 'spent'] }));
    const meta = loadMeta(s);
    expect(meta.characters).toContain('widow');
    expect(meta.unlocked).toEqual(expect.arrayContaining(['character:widow', 'vice:sunk_cost']));
  });

  it('sanitises numbers and drops what it does not know', () => {
    const s = memory();
    s.data.set('deadhand.meta', JSON.stringify({ markers: -5, runs: 'many', perks: { nest_egg: 99, gone: 3 }, stakes: { widow: 40 } }));
    const meta = loadMeta(s);
    expect(meta).toMatchObject({ markers: 0, runs: 0, perks: { nest_egg: 3 }, stakes: { widow: 7 } });
    s.data.set('deadhand.settings', JSON.stringify({ master: 9, music: -1, sfx: 'loud' }));
    expect(loadSettings(s)).toMatchObject({ master: 1, music: 0, sfx: 0.8 });

    const run = playedRun();
    saveRun(s, run);
    const raw = JSON.parse(s.data.get('deadhand.run')!);
    raw.gold = -100;
    raw.hp = 999;
    raw.nextCardId = 1;
    raw.vices.push({ id: 'removed_vice', n: 2 });
    s.data.set('deadhand.run', JSON.stringify(raw));
    const loaded = loadRun(s)!;
    expect(loaded.gold).toBe(0);
    expect(loaded.hp).toBe(loaded.maxHp);
    expect(loaded.nextCardId).toBe(run.nextCardId);
    expect(loaded.vices).toEqual(run.vices);

    raw.deck[0].rank = 40;
    s.data.set('deadhand.run', JSON.stringify(raw));
    expect(loadRun(s)).toBeNull();
  });
});
