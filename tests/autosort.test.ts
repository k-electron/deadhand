// The hand kept in order: what it does to the hand, and what it must not do to anything else.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GameAudio, GameRenderer } from '../src/game/contracts';
import { createController } from '../src/game/controller';
import { cardCursor, cursorShown, InputManager } from '../src/game/input';
import { newRun } from '../src/run/run';
import { loadMeta, loadSettings } from '../src/run/save';
import type { Card, FrameInput, Rank, Suit, World } from '../src/shared/types';
import { api, createWorld, step } from '../src/sim/combat';
import { director } from '../src/sim/director';
import { drawCards, orderHand } from '../src/sim/handState';

const F = 1 / 60;
const idle: FrameInput = {
  moveX: 0, moveY: 0, aimX: 900, aimY: 400, dash: false, toggle: [], best: false, clear: false, play: false, discard: false, sort: null,
};
const RANKS: Record<string, Rank> = { T: 10, J: 11, Q: 12, K: 13, A: 14 };
let nextId = 60_000;
const cards = (spec: string): Card[] =>
  spec.split(' ').map((s) => ({ id: nextId++, rank: RANKS[s[0]!] ?? (Number(s[0]) as Rank), suit: s[1] as Suit, foil: null }));
const names = (list: readonly Card[]): string => list.map((c) => `${'23456789TJQKA'[c.rank - 2]}${c.suit}`).join(' ');

const nothing = (): void => {};
const meta = () => loadMeta({ getItem: () => null, setItem: nothing, removeItem: nothing });

/** An empty room with `hand` dealt and `next` on top of the deck, the first of it first. */
function room(hand: string, next = '', seed = 'sorted'): World {
  vi.spyOn(director, 'start').mockImplementation(() => {});
  vi.spyOn(director, 'update').mockImplementation(() => false);
  const run = newRun({ character: 'gunslinger', stake: 0, seed, daily: false, meta: meta() });
  const w = createWorld(run, { id: 1, row: 0, col: 0, kind: 'fight', next: [] });
  w.hand.cards = cards(hand);
  w.hand.dealt = w.hand.cards.map((c) => c.id);
  if (next) w.hand.draw = [...w.hand.draw, ...cards(next).reverse()];
  return w;
}

afterEach(() => {
  cursorShown.value = false;
  cardCursor.value = 0;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('a hand kept in order', () => {
  it('sorts what is held, and puts what is drawn or returned where it belongs', () => {
    const w = room('5H KS 2C 9D', 'QH 3S');
    orderHand(w.hand, 'rank');
    expect(names(w.hand.cards)).toBe('KS 9D 5H 2C');
    drawCards(w, 2);
    expect(names(w.hand.cards)).toBe('KS QH 9D 5H 3S 2C');
    w.hand.returning.push({ card: cards('AD')[0]!, t: 0.001 });
    w.burst = 1;
    step(w, idle, F);
    expect(names(w.hand.cards)).toBe('AD KS QH 9D 5H 3S 2C');
    orderHand(w.hand, 'suit');
    expect(names(w.hand.cards)).toBe('KS 3S QH 5H 2C AD 9D');
    drawCards(w, 1);
    expect(w.hand.cards).toHaveLength(8);
    const sorted = [...w.hand.cards];
    orderHand(w.hand, 'suit');
    expect(w.hand.cards).toEqual(sorted);
  });

  it('left unordered, adds on the right as before', () => {
    const w = room('5H KS 2C', 'QH');
    drawCards(w, 1);
    expect(names(w.hand.cards)).toBe('5H KS 2C QH');
    orderHand(w.hand, null);
    expect(names(w.hand.cards)).toBe('5H KS 2C QH');
  });

  it('changes order when a sort is pressed, and sorts only once without one', () => {
    const w = room('5H KS 2C', 'AH 3S');
    orderHand(w.hand, 'rank');
    step(w, { ...idle, sort: 'suit' }, F);
    expect(w.hand.order).toBe('suit');
    drawCards(w, 1);
    expect(names(w.hand.cards)).toBe('KS AH 5H 2C');
    orderHand(w.hand, null);
    step(w, { ...idle, sort: 'rank' }, F);
    expect(w.hand.order).toBeNull();
    drawCards(w, 1);
    expect(names(w.hand.cards)).toBe('AH KS 5H 2C 3S');
  });

  it('draws, discards and breaks glass exactly as an unsorted one does', () => {
    const play = (order: 'rank' | 'suit' | null, seed: string) => {
      nextId = 60_000;
      const w = room('KH 2C KS 9D 3H QD 7S 4C', '', seed);
      for (const c of w.hand.cards) if (c.rank === 13) c.foil = 'glass';
      orderHand(w.hand, order);
      const ids = (list: string): number[] => list.split(' ').map((n) => w.hand.cards.find((c) => names([c]) === n)!.id);
      // Played, then discarded from a short deck, so that what went to the discard pile is shuffled and dealt again.
      step(w, { ...idle, toggleIds: ids('KH KS 2C 9D'), play: true }, F);
      w.hand.draw = w.hand.draw.slice(-2);
      step(w, { ...idle, toggleIds: ids('3H QD 7S'), discard: true }, F);
      drawCards(w, 9);
      return { dealt: w.hand.dealt, draw: w.hand.draw, discard: w.hand.discard, rng: w.rng, time: w.time };
    };
    const rolls = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const plain = play(null, `glass${i}`);
      expect(play('rank', `glass${i}`)).toEqual(plain);
      expect(play('suit', `glass${i}`)).toEqual(plain);
      rolls.add(String([...plain.draw, ...plain.discard].length + plain.dealt.length));
    }
    // Some of those rolls broke a card, or nothing was tested about which.
    expect(rolls.size).toBeGreaterThan(1);
  });
});

/** The input side alone: a manager that hears keys, in front of a real room. */
function manager() {
  const listeners: Record<string, (e: unknown) => void> = {};
  const target = { addEventListener: (type: string, fn: (e: unknown) => void) => { listeners[type] = fn; } };
  vi.stubGlobal('window', target);
  vi.stubGlobal('HTMLInputElement', class {});
  const input = new InputManager(target as unknown as HTMLElement, { active: () => true, onPause: nothing, onTouch: nothing });
  const renderer = { screenToWorld: () => ({ x: 0, y: 0 }) } as unknown as GameRenderer;
  return {
    input,
    frame: (w: World) => input.frame(w, renderer, false),
    key: (code: string): void => { listeners.keydown!({ code, preventDefault: nothing }); listeners.keyup!({ code }); },
  };
}

const picked = (w: World): string => names(w.hand.cards.filter((c) => w.hand.selected.includes(c.id)));

describe('a press and a card dealt in beside it', () => {
  it('picks the card that was pressed, by pointer or by number', () => {
    for (const press of ['pointer', 'digit'] as const) {
      const w = room('KS 9D 5H', 'AH');
      orderHand(w.hand, 'rank');
      const m = manager();
      m.frame(w);
      if (press === 'digit') m.key('Digit2');
      else m.input.queueToggle(w.hand.cards[1]!.id);
      // The draw lands before the press is acted on, and moves every card along.
      drawCards(w, 1);
      step(w, m.frame(w), F);
      expect(picked(w)).toBe('9D');
    }
  });

  it('picks the card pressed when a sort lands in the same frame', () => {
    const w = room('5H KS 2C');
    const m = manager();
    m.frame(w);
    m.key('KeyR');
    m.key('Digit1');
    step(w, m.frame(w), F);
    expect(picked(w)).toBe('5H');
  });

  it('does not give a number past the end to the card that shifts into it', () => {
    const w = room('KS 9D 5H', 'AH');
    orderHand(w.hand, 'rank');
    const m = manager();
    m.frame(w);
    m.key('Digit4');
    drawCards(w, 1);
    step(w, m.frame(w), F);
    expect(picked(w)).toBe('');
  });

  it('keeps the card cursor on its card, and the selection on its cards', () => {
    const w = room('KS 9D 5H', 'AH');
    orderHand(w.hand, 'rank');
    const m = manager();
    m.frame(w);
    m.key('KeyX');
    m.key('KeyX');
    m.key('KeyV');
    step(w, m.frame(w), F);
    expect([cardCursor.value, picked(w)]).toEqual([1, '9D']);
    drawCards(w, 1);
    m.input.follow(w);
    expect(cardCursor.value).toBe(2);
    orderHand(w.hand, 'suit');
    m.input.follow(w);
    expect(names([w.hand.cards[cardCursor.value]!])).toBe('9D');
    expect(picked(w)).toBe('9D');
    // Its card gone, the cursor stays where it was and takes the next one.
    step(w, { ...idle, discard: true }, F);
    m.input.follow(w);
    expect(cardCursor.value).toBeLessThan(w.hand.cards.length);
  });
});

// ---------- The setting ----------

function memory(): Storage {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  } as Storage;
}
const renderer: GameRenderer = {
  setWorld: nothing, frame: nothing, applySettings: nothing, resize: nothing,
  screenToWorld: (x, y) => ({ x, y }), worldToScreen: (x, y) => ({ x, y }),
};
const audio: GameAudio = { unlock: nothing, frame: nothing, ui: nothing, setScene: nothing, applySettings: nothing };

function game(storage = memory()) {
  const listeners: Record<string, (e: unknown) => void> = {};
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false }), addEventListener: (type: string, fn: (e: unknown) => void) => { listeners[type] = fn; } });
  vi.stubGlobal('HTMLInputElement', class {});
  const g = createController({
    stage: { addEventListener: nothing } as unknown as HTMLElement,
    renderer, audio, storage, randomSeed: () => 'SEED', today: () => '2030-01-02',
  });
  g.startRun({ character: 'gunslinger', stake: 0, seed: 'sorted' });
  g.chooseNode(g.run.value!.map.nodes.find((n) => n.row === 0)!.id);
  const key = (code: string): void => { listeners.keydown!({ code, preventDefault: nothing }); g.frame(F); };
  return { g, storage, key };
}
const inOrder = (w: World, by: 'rank' | 'suit'): boolean => {
  const was = names(w.hand.cards);
  const copy = { ...w.hand, cards: [...w.hand.cards] };
  orderHand(copy, by);
  return names(copy.cards) === was;
};

describe('the setting', () => {
  it('is on by rank for a new or older save, and junk falls back to it', () => {
    const storage = memory();
    expect(loadSettings(storage).autoSort).toBe('rank');
    storage.setItem('deadhand.settings', '{"shake":0.25,"bigSuits":true}');
    expect(loadSettings(storage)).toMatchObject({ autoSort: 'rank', shake: 0.25, bigSuits: true });
    for (const junk of ['"size"', '1', 'null', '{}']) {
      storage.setItem('deadhand.settings', `{"autoSort":${junk}}`);
      expect(loadSettings(storage).autoSort).toBe('rank');
    }
    for (const by of ['rank', 'suit', 'off']) {
      storage.setItem('deadhand.settings', `{"autoSort":"${by}"}`);
      expect(loadSettings(storage).autoSort).toBe(by);
    }
  });

  it('sorts the opening deal, and takes a change at once from the pause menu', () => {
    const { g } = game();
    expect(inOrder(g.world!, 'rank')).toBe(true);
    g.setPaused(true);
    g.setSettings({ autoSort: 'suit' });
    expect(inOrder(g.world!, 'suit')).toBe(true);
    const shown = names(g.world!.hand.cards);
    g.setSettings({ autoSort: 'off' });
    expect([g.world!.hand.order, names(g.world!.hand.cards)]).toEqual([null, shown]);
  });

  it('follows a sort key and is kept, unless it is off', () => {
    const { g, storage, key } = game();
    key('KeyT');
    expect(g.settings.value.autoSort).toBe('suit');
    expect(loadSettings(storage).autoSort).toBe('suit');
    api.drawCards(g.world!, 2);
    expect(inOrder(g.world!, 'suit')).toBe(true);
    g.setSettings({ autoSort: 'off' });
    key('KeyR');
    expect(inOrder(g.world!, 'rank')).toBe(true);
    expect(loadSettings(storage).autoSort).toBe('off');
  });
});
