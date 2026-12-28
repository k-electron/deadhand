import { describe, expect, it } from 'vitest';
import { DRINKS, GRIPS, restoreRoom, ROOMS, served } from '../src/run/bar';
import { enterNode, newRun, playerStats, reachable, settle } from '../src/run/run';
import { loadMeta, saveMeta, type StorageLike } from '../src/run/save';
import { hear, LINES, nextLine, type Speaker } from '../src/run/story';
import type { MetaState } from '../src/shared/types';

function memory(): StorageLike {
  const data = new Map<string, string>();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
}
const fresh = (): MetaState => loadMeta(memory());
const texts = (m: MetaState, who: Speaker): string[] => LINES.filter((l) => l.who === who && (l.when?.(m) ?? true)).map((l) => l.id);

describe('the talk', () => {
  it('has at least sixty different lines', () => {
    expect(LINES.length).toBeGreaterThanOrEqual(60);
    expect(new Set(LINES.map((l) => l.text)).size).toBe(LINES.length);
    expect(new Set(LINES.map((l) => l.id)).size).toBe(LINES.length);
  });

  it('never repeats until there is nothing left unsaid, then starts over', () => {
    const meta = fresh();
    for (const who of ['clerk', 'mags', 'ott'] as const) {
      const all = texts(meta, who);
      const said: string[] = [];
      for (let i = 0; i < all.length; i++) {
        const line = nextLine(meta, who);
        said.push(line.id);
        hear(meta, line.id);
      }
      expect(new Set(said).size).toBe(all.length);
      const again = nextLine(meta, who);
      expect(all).toContain(again.id);
      hear(meta, again.id);
      expect(meta.heard.filter((h) => all.includes(h))).toEqual([again.id]);
    }
  });

  it('answers what happened before making small talk', () => {
    const meta = fresh();
    meta.runs = 3;
    meta.totals = { losses: 3, played: 3 };
    meta.history = Array.from({ length: 3 }, () => ({
      character: 'gunslinger', sidearm: 'peacemaker', stake: 0, won: false, daily: false, act: 1, rooms: 7,
      bestHit: 100, seed: 'x', killer: 'dealer',
    }));
    const news = LINES.filter((l) => l.who === 'clerk' && l.when?.(meta)).map((l) => l.text);
    expect(news.join(' ')).toContain('three times');
    expect(news).toContain(nextLine(meta, 'clerk').text);
  });
});

describe('the rooms', () => {
  it('must be restored before they serve anything', () => {
    const meta = fresh();
    meta.drink = 'rye';
    meta.grip = 'heavy';
    expect(served(meta)).toEqual({ drink: null, grip: null });
    expect(restoreRoom(meta, 'bar')).toBe(false);
    meta.markers = ROOMS.bar.cost + ROOMS.gunsmith.cost;
    expect(restoreRoom(meta, 'bar')).toBe(true);
    expect(restoreRoom(meta, 'gunsmith')).toBe(true);
    expect(restoreRoom(meta, 'bar')).toBe(false);
    expect(meta.markers).toBe(0);
    const s = memory();
    saveMeta(s, meta);
    expect(loadMeta(s).rooms).toEqual(['bar', 'gunsmith']);
  });

  it('pours a drink and fits a grip for the run, but not for a daily', () => {
    const meta = fresh();
    const plain = newRun({ character: 'gunslinger', stake: 0, seed: 'd', daily: false, meta });
    meta.rooms = ['bar', 'gunsmith'];
    meta.drink = 'rye';
    meta.grip = 'heavy';
    const run = newRun({ character: 'gunslinger', stake: 0, seed: 'd', daily: false, meta });
    expect(run).toMatchObject({ drink: 'rye', grip: 'heavy', maxHp: plain.maxHp + 2 });
    expect(playerStats(run).drawInterval).toBeGreaterThan(playerStats(plain).drawInterval);
    expect(playerStats(run).gunDamage).toBeGreaterThan(playerStats(plain).gunDamage);
    expect(newRun({ character: 'gunslinger', stake: 0, seed: 'd', daily: true, meta })).toMatchObject({ drink: null, grip: null });
    meta.drink = 'absinthe';
    expect(served(meta).drink).toBeNull();
  });

  it('gives every pour an upside and a price', () => {
    for (const p of [...DRINKS, ...GRIPS]) {
      expect(p.up, p.id).toBeTruthy();
      expect(p.down, p.id).toBeTruthy();
    }
  });
});

describe('the records', () => {
  it('keeps who killed you, newest first, thirty at most', () => {
    const meta = fresh();
    for (let i = 0; i < 33; i++) {
      const run = newRun({ character: 'gunslinger', stake: 0, seed: `h${i}`, daily: false, meta });
      enterNode(run, reachable(run)[0]!);
      run.hp = 0;
      run.killedBy = { how: 'touch', by: 'dealer' };
      settle(run, meta, false);
    }
    expect(meta.history).toHaveLength(30);
    expect(meta.history[0]).toMatchObject({ seed: 'h32', killer: 'dealer', won: false });
    const s = memory();
    saveMeta(s, meta);
    expect(loadMeta(s).history).toEqual(meta.history);
  });
});
