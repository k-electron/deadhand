// Every field of a stored career and run, damaged one at a time: the game must load, show and play on.
import { describe, expect, it } from 'vitest';
import { served } from '../src/run/bar';
import { pinned, posted } from '../src/run/contracts';
import { characterById } from '../src/run/characters';
import { newRun, reachable, enterNode, rollRewards, rollShop, settle } from '../src/run/run';
import { loadMeta, loadRun, saveMeta, saveRun, type StorageLike } from '../src/run/save';
import { nextLine } from '../src/run/story';
import { viceById } from '../src/run/vices';
import { sidearmById } from '../src/run/sidearms';
import { createWorld, finishRoom } from '../src/sim/combat';
import { ENEMY_INFO } from '../src/sim/enemies';
import type { MetaState, RunState } from '../src/shared/types';

function memory(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
}

const JUNK: unknown[] = [null, -1, 1e99, 'x', '', true, [], [null], ['x'], {}, { x: 'y' }, { x: null }];

function career(): MetaState {
  const meta = loadMeta(memory());
  Object.assign(meta, {
    markers: 90, runs: 3, wins: 1, contracts: ['widow', 'spent'], rooms: ['bar', 'gunsmith'], drink: 'rye', grip: 'hair',
    pinned: ['cheat'], heard: ['clerk0'], mastery: { gunslinger: 500 }, totals: { played: 3, kills: 40 },
    history: [{ character: 'gunslinger', sidearm: 'twins', stake: 0, won: false, daily: false, act: 1, rooms: 3, bestHit: 90, seed: 'a', killer: 'dealer' }],
  });
  meta.characters.push('widow');
  return meta;
}

/** What the menus and the next run read from a career. */
function use(meta: MetaState): void {
  posted(meta);
  pinned(meta);
  served(meta);
  for (const who of ['clerk', 'mags', 'ott'] as const) nextLine(meta, who).text.length;
  for (const r of meta.history) {
    characterById(r.character).name.length;
    sidearmById(r.sidearm).name.length;
    if (r.killer) (ENEMY_INFO[r.killer]?.name ?? '').length;
  }
  const run = newRun({ ...meta.last, stake: 0, seed: 'f', daily: false, meta });
  run.visited = [];
  enterNode(run, reachable(run)[0]!);
  settle(run, meta, false);
}

describe('damaged saves', () => {
  it('loads and plays on with any one field of the career scrambled', () => {
    const whole = career();
    for (const key of Object.keys(whole)) {
      for (const junk of JUNK) {
        const s = memory();
        s.data.set('deadhand.meta', JSON.stringify({ ...whole, [key]: junk }));
        const at = `${key}=${JSON.stringify(junk)}`;
        expect(() => use(loadMeta(s)), at).not.toThrow();
        const meta = loadMeta(s);
        // Damage to one field costs that field, never the others.
        if (key !== 'markers' && key !== 'version') expect(meta.markers, at).toBeGreaterThanOrEqual(90);
        if (key !== 'characters' && key !== 'version') expect(meta.characters, at).toContain('widow');
      }
    }
  });

  it('loads a run that still plays, or refuses it, with any one field scrambled', () => {
    const s = memory();
    const whole = newRun({ character: 'widow', stake: 2, seed: 'f', daily: false, meta: career() });
    enterNode(whole, reachable(whole)[0]!);
    for (const key of Object.keys(whole)) {
      for (const junk of JUNK) {
        s.data.clear();
        saveRun(s, whole);
        s.data.set('deadhand.run', JSON.stringify({ ...whole, [key]: junk }));
        const at = `${key}=${JSON.stringify(junk)}`;
        expect(() => {
          const run: RunState | null = loadRun(s);
          if (!run) return;
          for (const v of run.vices) viceById(v.id)!.name.length;
          sidearmById(run.sidearm).name.length;
          const node = run.map.nodes.find((n) => n.id === run.nodeId) ?? run.map.nodes[0]!;
          finishRoom(createWorld(run, node));
          rollRewards(run, node);
          rollShop(run);
          settle(run, career(), false);
        }, at).not.toThrow();
      }
    }
  });

  it('keeps the career when the stored one is cut off mid-write', () => {
    const s = memory();
    const meta = career();
    saveMeta(s, meta);
    for (const cut of [1, 10, 200]) {
      s.data.set('deadhand.meta', s.data.get('deadhand.meta.bak')!.slice(0, cut));
      expect(loadMeta(s).markers).toBe(90);
    }
  });
});
