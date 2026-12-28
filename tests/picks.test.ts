// A paid card pick costs nothing until the card is confirmed, can be backed out of, and survives a reload
// without losing gold or giving the service away.
import { describe, expect, it, vi } from 'vitest';
import type { GameAudio, GameRenderer } from '../src/game/contracts';
import { createController } from '../src/game/controller';
import { reachable } from '../src/run/run';
import { loadRun, saveSession } from '../src/run/save';
import type { NodeKind } from '../src/shared/types';

vi.stubGlobal('window', { matchMedia: () => ({ matches: false }), addEventListener: () => {} });

const nothing = (): void => {};
const renderer: GameRenderer = {
  setWorld: nothing, frame: nothing, applySettings: nothing, resize: nothing,
  screenToWorld: (x, y) => ({ x, y }), worldToScreen: (x, y) => ({ x, y }),
};
const audio: GameAudio = { unlock: nothing, frame: nothing, ui: nothing, setScene: nothing, applySettings: nothing };

function memory(): Storage {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, v),
  };
}

let tabs = 0;
const open = (storage: Storage) => createController({
  stage: { addEventListener: nothing } as unknown as HTMLElement,
  renderer, audio, storage,
  randomSeed: () => `T${++tabs}`,
  today: () => '2030-01-02',
});
type Game = ReturnType<typeof open>;

/** A new run stood in a room of `kind`, with money and health to spend. */
function visit(g: Game, kind: NodeKind, seed: string): void {
  g.startRun({ character: 'gunslinger', stake: 0, seed });
  const r = g.run.value!;
  r.gold = 100;
  const id = reachable(r)[0]!;
  r.map.nodes.find((n) => n.id === id)!.kind = kind;
  g.chooseNode(id);
}

/** Walks into event rooms until the named one turns up. */
function event(g: Game, name: string): void {
  for (let seed = 0; seed < 400; seed++) {
    visit(g, 'event', `event${seed}`);
    const s = g.screen.value;
    if (s.id === 'event' && s.event.id === name) return;
  }
  throw new Error(`no ${name} event`);
}

const purse = (g: Game) => { const { gold, hp, maxHp, removalsBought } = g.run.value!; return { gold, hp, maxHp, removalsBought, deck: g.run.value!.deck.length }; };
const shop = (g: Game) => { const s = g.screen.value; if (s.id !== 'shop') throw new Error(`on ${s.id}`); return s.shop; };

/** Quit without a word and come back: what a reload does. */
function reload(storage: Storage): Game {
  const g = open(storage);
  g.continueRun();
  return g;
}

describe('card removal at the shop', () => {
  it('takes no gold until the card is confirmed', () => {
    const storage = memory();
    const g = open(storage);
    visit(g, 'shop', 'shop');
    const before = purse(g);
    const price = shop(g).removalPrice;

    g.buyRemoval();
    expect(g.pick.value).toEqual({ action: 'remove', count: 1 });
    expect(purse(g)).toEqual(before);
    expect(shop(g).removalUsed).toBe(false);

    g.pickCard(g.run.value!.deck[0]!.id);
    expect(purse(g)).toEqual({ ...before, gold: before.gold - price, removalsBought: 1, deck: before.deck - 1 });
    expect(shop(g).removalUsed).toBe(true);
    expect(g.pick.value).toBeNull();
    expect(loadRun(storage)!.deck.length).toBe(before.deck - 1);
  });

  it('can be cancelled, and offered again', () => {
    const g = open(memory());
    visit(g, 'shop', 'shop');
    const before = purse(g);
    g.buyRemoval();
    g.cancelPick();
    expect(g.pick.value).toBeNull();
    expect(purse(g)).toEqual(before);
    expect(shop(g).removalUsed).toBe(false);
    g.buyRemoval();
    expect(g.pick.value).not.toBeNull();
  });

  it('loses and gives nothing across a reload in the middle', () => {
    const storage = memory();
    const g = open(storage);
    visit(g, 'shop', 'shop');
    const before = purse(g);
    g.buyRemoval();
    const back = reload(storage);
    expect(back.pick.value).toBeNull();
    expect(purse(back)).toEqual(before);
    expect(shop(back).removalUsed).toBe(false);
  });

  it('keeps a bought removal across a reload', () => {
    const storage = memory();
    const g = open(storage);
    visit(g, 'shop', 'shop');
    g.buyRemoval();
    g.pickCard(g.run.value!.deck[0]!.id);
    const after = purse(g);
    const back = reload(storage);
    expect(purse(back)).toEqual(after);
    expect(shop(back).removalUsed).toBe(true);
  });

  it('still hands over a pick that an older build stored already paid for, with no way to lose it', () => {
    const storage = memory();
    const g = open(storage);
    visit(g, 'shop', 'shop');
    const s = g.screen.value;
    if (s.id !== 'shop') throw new Error('not in the shop');
    saveSession(storage, g.run.value!, s, { action: 'remove', count: 1 });
    const back = reload(storage);
    expect(back.pick.value).toEqual({ action: 'remove', count: 1 });
    expect(back.draft.value).toBeNull();
    back.cancelPick();
    expect(back.pick.value).not.toBeNull();
  });
});

describe('picks that cost something elsewhere', () => {
  it('charges an event only at the last card, and undoes the earlier ones on cancel', () => {
    const storage = memory();
    const g = open(storage);
    event(g, 'furnace');
    const before = purse(g);
    g.eventChoice(0);
    expect(g.pick.value?.count).toBe(2);
    g.pickCard(g.run.value!.deck[0]!.id);
    expect(purse(g)).toEqual(before);
    expect(loadRun(storage)!.deck.length).toBe(before.deck);
    g.cancelPick();
    expect(purse(g)).toEqual(before);
    expect(g.screen.value).toMatchObject({ id: 'event' });
    expect((g.screen.value as { outcome?: unknown }).outcome).toBeUndefined();

    g.eventChoice(0);
    g.pickCard(g.run.value!.deck[0]!.id);
    g.pickCard(g.draft.value!.deck[0]!.id);
    expect(purse(g)).toEqual({ ...before, hp: before.hp - 1, deck: before.deck - 2 });
    expect((g.screen.value as { outcome?: { text: string } }).outcome!.text).toMatch(/^Removed .+\. Removed .+\.$/);
  });

  it('lets a rest be chosen again after backing out of a card', () => {
    const g = open(memory());
    visit(g, 'rest', 'rest');
    const before = purse(g);
    g.restChoice(1);
    g.cancelPick();
    expect(purse(g)).toEqual(before);
    g.restChoice(1);
    expect(g.pick.value?.action).toBe('remove');
  });

  it('will not spend a foil on a card that already wears it', () => {
    const g = open(memory());
    visit(g, 'rest', 'foil');
    g.restChoice(2);
    const foil = g.pick.value!.foil!;
    const card = g.draft.value!.deck[0]!;
    card.foil = foil;
    g.pickCard(card.id);
    expect(g.pick.value).not.toBeNull();
    expect((g.screen.value as { outcome?: unknown }).outcome).toBeUndefined();
  });
});
