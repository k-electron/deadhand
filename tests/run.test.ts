import { describe, expect, it } from 'vitest';
import {
  applyOffer, buy, buyPerk, buyRemoval, CHARACTERS, chooseEvent, completeNode, describeOffer, enterNode, newRun, PERKS,
  playerStats, reachable, rerollShop, resolvePick, rest, restOptions, rollEvent, rollRewards, rollShop, sellPrice,
  sellVice, settle, STAKES,
} from '../src/run/run';
import { EVENTS } from '../src/run/events';
import { lockedFor } from '../src/run/contracts';
import { generateMap } from '../src/run/map';
import { foilName } from '../src/run/rewards';
import { loadMeta } from '../src/run/save';
import { VICES, viceById } from '../src/run/vices';
import { int, type HasRng } from '../src/shared/rng';
import type { ActMap, CardPick, CharacterId, MetaState, RunState } from '../src/shared/types';

const noStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
const freshMeta = (): MetaState => loadMeta(noStorage);
const start = (seed: string, character: CharacterId = 'gunslinger', stake = 0, meta = freshMeta()): RunState =>
  newRun({ character, stake, seed, daily: false, meta });

function checkMap(map: ActMap): void {
  const byId = new Map(map.nodes.map((n) => [n.id, n]));
  expect(byId.size).toBe(map.nodes.length);
  expect(map.rows).toBe(7);
  const boss = map.nodes.filter((n) => n.kind === 'boss');
  expect(boss).toHaveLength(1);
  expect(boss[0]!.row).toBe(6);
  const rows = Array.from({ length: 6 }, (_, r) => map.nodes.filter((n) => n.row === r));
  const kids = (id: number) => byId.get(id)!.next.map((x) => byId.get(x)!);

  for (const [r, row] of rows.entries()) {
    expect(row.length).toBeGreaterThanOrEqual(3);
    expect(row.length).toBeLessThanOrEqual(4);
    expect(row.map((n) => n.col)).toEqual(row.map((_, i) => i));
    const edges: [number, number][] = [];
    for (const n of row) {
      expect(n.next.length).toBeGreaterThan(0);
      for (const k of kids(n.id)) {
        expect(k.row).toBe(r + 1);
        edges.push([n.col, k.col]);
      }
    }
    for (const [a, b] of edges) for (const [c, d] of edges) if (a < c) expect(b).toBeLessThanOrEqual(d);
  }
  const seen = new Set(rows[0]!.map((n) => n.id));
  for (const id of seen) for (const k of byId.get(id)!.next) seen.add(k);
  expect(seen.size).toBe(map.nodes.length);

  expect(rows[0]!.every((n) => n.kind === 'fight')).toBe(true);
  expect(map.nodes.filter((n) => n.kind === 'elite').every((n) => n.row >= 2)).toBe(true);
  expect(map.nodes.some((n) => n.kind === 'elite')).toBe(true);
  for (const n of rows[2]!) expect(kids(n.id).some((k) => k.kind === 'shop')).toBe(true);
  for (const n of rows[4]!) expect(kids(n.id).some((k) => k.kind === 'rest')).toBe(true);
}

/** Plays a whole run with random choices and no combat, checking the run stays legal. */
function randomRun(seed: string, chooser: HasRng): { run: RunState; log: string[] } {
  const character = CHARACTERS[int(chooser, 0, CHARACTERS.length - 1)]!.id;
  const run = start(seed, character, int(chooser, 0, 7));
  const log: string[] = [];
  const settlePick = (p: CardPick | undefined): void => {
    for (let i = 0; p && i < p.count; i++) resolvePick(run, p, run.deck[int(chooser, 0, run.deck.length - 1)]!.id);
  };
  const legal = (): void => {
    expect(run.hp).toBeGreaterThanOrEqual(1);
    expect(run.hp).toBeLessThanOrEqual(run.maxHp);
    expect(run.gold).toBeGreaterThanOrEqual(0);
    expect(Number.isInteger(run.gold)).toBe(true);
    expect(run.deck.length).toBeGreaterThanOrEqual(10);
    expect(new Set(run.deck.map((c) => c.id)).size).toBe(run.deck.length);
    expect(run.vices.length).toBeLessThanOrEqual(run.viceSlots);
    expect(new Set(run.vices.map((v) => v.id)).size).toBe(run.vices.length);
  };
  const reward = (node: ReturnType<typeof enterNode>): void => {
    const { gold, choices } = rollRewards(run, node);
    expect(gold).toBeGreaterThan(0);
    expect(choices).toHaveLength(3);
    expect(new Set(choices.map((c) => JSON.stringify(c))).size).toBe(3);
    for (const c of choices) {
      if (c.kind === 'vice') expect(run.vices.some((v) => v.id === c.viceId)).toBe(false);
      expect(describeOffer(run, c).title.length).toBeGreaterThan(0);
    }
    run.gold += gold;
    log.push(JSON.stringify([gold, choices]));
    applyOffer(run, choices[int(chooser, 0, 2)]!);
  };

  for (let steps = 0; steps < 60; steps++) {
    const ids = reachable(run);
    const node = enterNode(run, ids[int(chooser, 0, ids.length - 1)]!);
    switch (node.kind) {
      case 'shop': {
        const shop = rollShop(run);
        log.push(JSON.stringify(shop));
        if (int(chooser, 0, 1)) rerollShop(run, shop);
        for (let i = 0; i < shop.items.length; i++) if (int(chooser, 0, 1)) buy(run, shop, i);
        if (buyRemoval(run, shop).ok) settlePick({ action: 'remove', count: 1 });
        break;
      }
      case 'rest': settlePick(rest(run, int(chooser, 0, restOptions(run).length - 1)).pick); break;
      case 'event': {
        const ev = rollEvent(run);
        log.push(ev.id);
        settlePick(chooseEvent(run, ev, int(chooser, 0, ev.choices.length - 1)).pick);
        break;
      }
      default: reward(node);
    }
    if (run.vices.length && int(chooser, 0, 9) === 0) sellVice(run, int(chooser, 0, run.vices.length - 1));
    legal();
    const result = completeNode(run);
    if (result === 'victory') return { run, log };
    if (result === 'nextAct') {
      expect(run.nodeId).toBeNull();
      expect(run.visited).toEqual([]);
      expect(run.map.act).toBe(run.act);
    }
  }
  throw new Error('run never ended');
}

describe('map', () => {
  it('holds its invariants on 300 seeds in every act', () => {
    for (let i = 0; i < 300; i++) {
      for (const act of [1, 2, 3] as const) checkMap(generateMap({ rng: i * 7919 + act }, act, i % 8));
    }
  });
});

describe('determinism', () => {
  it('replays map, rewards, shops and events from a seed', () => {
    for (const seed of ['alpha', 'bravo', 'daily-2026-12-28']) {
      const a = randomRun(seed, { rng: 5 });
      const b = randomRun(seed, { rng: 5 });
      expect(a.log).toEqual(b.log);
      expect(a.run).toEqual(b.run);
    }
    expect(start('alpha').map).not.toEqual(start('bravo').map);
  });
});

describe('a whole run', () => {
  it('reaches victory on 50 seeds with random choices', () => {
    for (let i = 0; i < 50; i++) {
      const { run } = randomRun(`seed-${i}`, { rng: i });
      expect(run.act).toBe(3);
    }
  });
});

describe('offers and shop', () => {
  it('refuses a seventh vice and a duplicate', () => {
    const run = start('slots');
    for (const v of VICES.slice(0, 6)) expect(applyOffer(run, { kind: 'vice', viceId: v.id }).ok).toBe(true);
    expect(applyOffer(run, { kind: 'vice', viceId: VICES[6]!.id }).reason).toMatch(/slot/);
    expect(applyOffer(run, { kind: 'vice', viceId: VICES[0]!.id }).ok).toBe(false);
    expect(run.vices).toHaveLength(6);
  });

  it('charges only for what is delivered', () => {
    const run = start('broke');
    const shop = rollShop(run);
    expect(buy(run, shop, 0)).toMatchObject({ ok: false, reason: 'Not enough gold.' });
    expect(rerollShop(run, shop).ok).toBe(false);
    expect(buyRemoval(run, shop).ok).toBe(false);

    run.gold = 1000;
    const price = shop.items[0]!.price;
    expect(buy(run, shop, 0).ok).toBe(true);
    expect(run.gold).toBe(1000 - price);
    expect(buy(run, shop, 0).ok).toBe(false);

    const heal = shop.items.findIndex((i) => i.offer.kind === 'heal');
    expect(buy(run, shop, heal).ok).toBe(false);
    expect(run.gold).toBe(1000 - price);

    const gold = run.gold;
    expect(buyRemoval(run, shop).ok).toBe(true);
    expect(run.gold).toBe(gold - shop.removalPrice);
    expect(shop.removalUsed).toBe(true);
    expect(buyRemoval(run, shop).ok).toBe(false);
    expect(rollShop(run).removalPrice).toBe(shop.removalPrice + 15);

    expect(rerollShop(run, shop).ok).toBe(true);
    expect(shop.rerollPrice).toBe(15);
  });

  it('pays half price for a sold vice', () => {
    const run = start('sell');
    applyOffer(run, { kind: 'vice', viceId: 'stopped_watch' });
    expect(sellPrice(run, 0)).toBe(47);
    sellVice(run, 0);
    expect(run.gold).toBe(47);
    expect(run.vices).toEqual([]);
  });

  it('does not add reward gold on its own', () => {
    const run = start('gold');
    rollRewards(run, enterNode(run, reachable(run)[0]!));
    expect(run.gold).toBe(0);
  });
});

describe('events', () => {
  it('has at least ten, each with a free way out, none able to kill or overdraw', () => {
    expect(EVENTS.length).toBeGreaterThanOrEqual(10);
    expect(new Set(EVENTS.map((e) => e.id)).size).toBe(EVENTS.length);
    for (const def of EVENTS) {
      for (const [hp, gold] of [[1, 0], [6, 500], [2, 30]] as const) {
        const count = def.choices(start(def.id)).length;
        expect(def.choices(start(def.id)).some((c) => !c.disabled && c.detail === 'Nothing happens.')).toBe(true);
        for (let i = 0; i < count; i++) {
          for (let roll = 0; roll < 8; roll++) {
            const run = start(`${def.id}-${roll}`);
            run.hp = hp;
            run.gold = gold;
            const view = { id: def.id, title: def.title, text: def.text, choices: [] };
            const out = chooseEvent(run, view, i);
            expect(out.text.length).toBeGreaterThan(0);
            expect(run.hp).toBeGreaterThanOrEqual(1);
            expect(run.gold).toBeGreaterThanOrEqual(0);
            expect(run.vices.length).toBeLessThanOrEqual(run.viceSlots);
          }
        }
      }
    }
  });

  it('never offers or names what is still locked, and does what each choice says', () => {
    const everything = lockedFor(freshMeta());
    expect(everything).toEqual(expect.arrayContaining(['foil:glass', 'foil:ghost']));
    for (const locked of [everything, []]) {
      const names = locked.map((key) => {
        const [kind, id] = key.split(':') as [string, string];
        if (kind === 'vice') return viceById(id)!.name;
        return kind === 'foil' ? foilName(id as never) : EVENTS.find((e) => e.id === id)!.title;
      });
      // A card's name may be written small; anyone else's is a title ("The needle waits" is only a needle).
      const never = [/unlock/i, ...names.map((name) => new RegExp(`\\b${name}\\b`, /^(Glass|Ghost)$/.test(name) ? 'i' : ''))];
      const said = new Set<string>();
      const clean = (text: string, where: string): void => {
        if (said.has(text)) return;
        said.add(text);
        expect(never.filter((x) => x.test(text)), `${where}: ${text}`).toEqual([]);
      };
      for (const def of EVENTS) {
        const fresh = (seed: string): RunState => {
          const run = Object.assign(start(seed), { locked: [...locked], gold: 500 });
          run.vices = [{ id: 'knuckles', n: 0 }];
          return run;
        };
        const choices = def.choices(fresh(def.id));
        expect(choices).toHaveLength(def.choices(Object.assign(start(def.id), { locked: [] })).length);
        for (const [i, choice] of choices.entries()) {
          const where = `${def.id} choice ${i}, ${locked.length} locked`;
          clean(`${choice.label} ${choice.detail} ${choice.disabled ?? ''}`, where);
          const foil = /Give (one card|two cards) a \[(\w+)\|/.exec(choice.detail);
          for (let roll = 0; roll < 40; roll++) {
            const run = fresh(`${def.id}-${roll}`);
            const out = chooseEvent(run, { id: def.id, title: def.title, text: def.text, choices: [] }, i);
            clean(out.text, where);
            if (foil) expect(out.pick, where).toEqual({ action: 'foil', foil: foil[2], count: foil[1] === 'one card' ? 1 : 2 });
            else expect(out.pick?.foil, where).toBeUndefined();
            expect(run.deck.filter((c) => locked.includes(`foil:${c.foil}`)), where).toEqual([]);
            for (const v of run.vices) expect(locked, where).not.toContain(`vice:${v.id}`);
          }
        }
      }
    }
  });

  it('offers another foil in the same place until one is unlocked', () => {
    const offers = (locked: string[]) => ['tattooist', 'marked_deck'].map((id) =>
      EVENTS.find((e) => e.id === id)!.choices(Object.assign(start(id), { locked }))[1]!.detail);
    expect(offers(['foil:glass', 'foil:ghost'])).toEqual([
      'Lose 1 health. Give two cards a [loaded|Loaded foil].', 'Pay 25 gold. Give one card a [wild|Wild foil].',
    ]);
    expect(offers([])).toEqual([
      'Lose 1 health. Give two cards a [glass|Glass foil].', 'Pay 25 gold. Give one card a [ghost|Ghost foil].',
    ]);
  });
});

describe('characters, stakes, perks and settling', () => {
  it('builds each character and applies stakes cumulatively', () => {
    expect(start('c', 'counter').deck.every((c) => c.rank >= 6)).toBe(true);
    expect(start('w', 'widow').deck.every((c) => c.suit === 'H' || c.suit === 'S')).toBe(true);
    expect(start('x', 'cheat').deck.filter((c) => c.foil === 'wild')).toHaveLength(4);
    expect(STAKES).toHaveLength(8);
    const easy = start('s');
    const hard = start('s', 'gunslinger', 7);
    expect(hard.maxHp).toBe(easy.maxHp - 1);
    expect(playerStats(hard).discards).toBe(playerStats(easy).discards - 1);
    expect(playerStats(hard).idleTime).toBeGreaterThan(playerStats(easy).idleTime);
    expect(playerStats(hard).goldMult).toBeLessThan(1);
  });

  it('pays an early death enough for a first perk, which then applies', () => {
    const meta = freshMeta();
    const run = start('die', 'gunslinger', 0, meta);
    expect(settle(run, meta, false).markers).toBe(0);
    enterNode(run, reachable(run)[0]!);
    run.hp = 0;
    expect(settle(run, meta, false).markers).toBeGreaterThanOrEqual(Math.min(...PERKS.map((p) => p.costs[0]!)));
    expect(buyPerk(meta, 'nest_egg')).toBe(true);
    expect(buyPerk(meta, 'thick_hide')).toBe(false);
    expect(start('after', 'gunslinger', 0, meta).gold).toBe(25);
  });

  it('keeps the daily map the same whatever perks are owned', () => {
    const meta = freshMeta();
    meta.perks = { old_flame: 1 };
    expect(start('daily-2026-12-28', 'gunslinger', 0, meta).map).toEqual(start('daily-2026-12-28').map);
  });

  it('unlocks by feats and raises the stake on a win', () => {
    const meta = freshMeta();
    const run = newRun({ character: 'gunslinger', stake: 0, seed: 'daily-2026-12-28', daily: true, meta });
    enterNode(run, reachable(run)[0]!);
    run.act = 3;
    run.stats.handCounts.flush = 3;
    const result = settle(run, meta, true);
    expect(meta.characters).toEqual(['gunslinger', 'counter', 'widow', 'cheat']);
    expect(meta.stakes.gunslinger).toBe(1);
    expect(meta.daily['2026-12-28']).toBeGreaterThan(0);
    expect(meta.wins).toBe(1);
    expect(result.unlocked).toEqual(['Stake 1: Short Change']);
    // Walk Out is posted from the first run, so the winning run itself pays it.
    expect(result.done).toEqual(['counter', 'widow', 'cheat', 'walkout']);
  });
});
