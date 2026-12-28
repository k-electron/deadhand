import { describe, expect, it } from 'vitest';
import { enterNode, newRun, reachable } from '../src/run/run';
import { loadMeta, loadRun, saveRun, type StorageLike } from '../src/run/save';
import { api, createWorld } from '../src/sim/combat';
import { CHARACTER_RULES } from '../src/sim/enemyConfig';
import { discardSelected } from '../src/sim/handState';
import type { CharacterId, World } from '../src/shared/types';

function memory(): StorageLike {
  const data = new Map<string, string>();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
}

function room(character: CharacterId): World {
  const run = newRun({ character, stake: 0, seed: 'rules', daily: false, meta: loadMeta(memory()) });
  const w = createWorld(run, enterNode(run, reachable(run)[0]!));
  w.player.invuln = 0;
  return w;
}

const foe = (w: World, hp: number) => {
  const e = api.spawnEnemy(w, 'chip', w.player.x + 300, w.player.y, { spawnT: 0 });
  e.hp = e.maxHp = hp;
  return e;
};

describe('the Undertaker', () => {
  it('draws a card for a kill, and gets one back for every one thrown away', () => {
    const w = room('undertaker');
    const held = w.hand.cards.length;
    api.damageEnemy(w, foe(w, 1), 10);
    expect(w.hand.cards).toHaveLength(held + 1);
    w.hand.selected = w.hand.cards.slice(0, 3).map((c) => c.id);
    discardSelected(w, api);
    expect(w.hand.cards).toHaveLength(held + 1);
  });

  it('is paid by a hard enemy for each share taken off it, so a lone one cannot starve him', () => {
    const w = room('undertaker');
    const held = w.hand.cards.length;
    const elite = foe(w, 1000);
    elite.elite = true;
    api.damageEnemy(w, elite, 1000 * CHARACTER_RULES.undertaker.eliteShare * 1.5, { source: 'gun' });
    expect(w.hand.cards).toHaveLength(held + 1);
  });

  it('gets nothing of the sort from anyone else', () => {
    const w = room('gunslinger');
    const held = w.hand.cards.length;
    api.damageEnemy(w, foe(w, 1), 10);
    expect(w.hand.cards).toHaveLength(held);
  });
});

describe('the Dealer’s Daughter', () => {
  const price = CHARACTER_RULES.heiress.price;

  it('pays a hit in gold while she can, and in health once she cannot', () => {
    const w = room('heiress');
    w.run.gold = price + 1;
    const hp = w.player.hp;
    expect(api.hurtPlayer(w, 1, 0, 0)).toBe(true);
    expect(w.player.hp).toBe(hp);
    expect(w.run.gold + w.goldEarned).toBe(1);
    w.player.invuln = 0;
    api.hurtPlayer(w, 1, 0, 0);
    expect(w.player.hp).toBe(hp - 1);
  });

  it('starts with gold, and both survive a save', () => {
    const storage = memory();
    for (const character of ['undertaker', 'heiress'] as const) {
      const run = newRun({ character, stake: 0, seed: 'keep', daily: false, meta: loadMeta(storage) });
      saveRun(storage, run);
      expect(loadRun(storage)?.character).toBe(character);
    }
    expect(loadRun(storage)?.gold).toBe(90);
  });
});
