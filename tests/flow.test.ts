// The controller as the UI drives it: reloads, two tabs, every event choice, the ends of a run.
import { describe, expect, it, vi } from 'vitest';
import type { GameAudio, GameRenderer } from '../src/game/contracts';
import { createController } from '../src/game/controller';
import { EVENTS } from '../src/run/events';
import { reachable } from '../src/run/run';
import { MIN_DECK } from '../src/run/shop';
import type { EventChoice, MapNode, NodeKind, RunState } from '../src/shared/types';
import { api } from '../src/sim/combat';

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
  randomSeed: () => `TAB${++tabs}`,
  today: () => '2030-01-02',
});
type Game = ReturnType<typeof open>;

const state = (g: Game): RunState => g.run.value!;
const screenId = (g: Game): string => g.screen.value.id;

/** Puts a node of the wanted kind right in front of the player and walks into it. */
function enter(g: Game, kind: NodeKind): MapNode {
  const run = state(g);
  const id = reachable(run)[0]!;
  const node = run.map.nodes.find((n) => n.id === id)!;
  node.kind = kind;
  g.chooseNode(id);
  return node;
}

function frames(g: Game, n: number): void {
  for (let i = 0; i < n; i++) g.frame(0.05);
}

function winFight(g: Game): void {
  g.world!.status = 'cleared';
  frames(g, 60);
}

function start(storage = memory()): { g: Game; storage: Storage } {
  const g = open(storage);
  g.startRun({ character: 'gunslinger', stake: 0, seed: 'flow' });
  return { g, storage };
}

/** A second page load on the same storage, followed by Continue. */
function reload(storage: Storage): Game {
  const g = open(storage);
  g.continueRun();
  return g;
}

describe('reloading', () => {
  it('replays a room that was entered and not decided, without offering another path', () => {
    const { g, storage } = start();
    const node = enter(g, 'fight');
    g.world!.player.hp = 1;
    const again = reload(storage);
    expect(screenId(again)).toBe('combat');
    expect(again.paused.value).toBe(true);
    expect(state(again).nodeId).toBe(node.id);
    expect(again.world!.player.hp).toBe(state(again).maxHp);
  });

  it('keeps a reward, pays its gold once and lets it be taken once', () => {
    const { g, storage } = start();
    enter(g, 'fight');
    winFight(g);
    expect(screenId(g)).toBe('reward');
    const { gold, deck } = state(g);
    const again = reload(storage);
    expect(again.screen.value).toMatchObject({ id: 'reward', taken: false });
    expect(state(again).gold).toBe(gold);
    again.takeReward(0);
    again.takeReward(1);
    expect(screenId(again)).toBe('map');
    expect(state(again).deck.length).toBeLessThanOrEqual(deck.length + 1);
    expect(screenId(reload(storage))).toBe('map');
  });

  it('books a win while the room is still on screen', () => {
    const { g, storage } = start();
    enter(g, 'fight');
    g.world!.status = 'cleared';
    frames(g, 2);
    expect(screenId(g)).toBe('combat');
    expect(screenId(reload(storage))).toBe('reward');
  });

  /** An Ace room won with a coin still in the air at the far end of the table. */
  function wonWithCoinFlying() {
    const { g, storage } = start();
    enter(g, 'fight');
    g.world!.marked = true;
    g.world!.status = 'cleared';
    const { x, y } = g.world!.player;
    g.world!.pickups.push({ id: 9999, kind: 'gold', value: 7, x: x + 5000, y, vx: 0, vy: 0, life: 30, dead: false });
    frames(g, 1);
    return { g, storage };
  }
  const paid = (g: Game) => {
    const s = g.screen.value;
    const r = state(g);
    return {
      reward: s.id === 'reward' && { gold: s.gold, choices: s.choices }, gold: r.gold, aces: r.aces, tally: r.tally,
      cleared: r.stats.roomsCleared, earned: r.stats.goldEarned, contracts: g.meta.value.contracts, markers: g.meta.value.markers,
    };
  };

  it('books a won room when the page is left before the coins land, once, and as a wait would', () => {
    const patient = wonWithCoinFlying().g;
    frames(patient, 60);
    const waited = paid(patient);
    expect(waited.aces).toEqual([1]);

    const gone = wonWithCoinFlying();
    gone.g.leaving();
    expect(paid(reload(gone.storage))).toEqual(waited);

    const back = wonWithCoinFlying();
    back.g.leaving();
    back.g.setPaused(true);
    back.g.leaving();
    frames(back.g, 60);
    back.g.leaving();
    expect(paid(back.g)).toEqual(waited);
    expect(paid(reload(back.storage))).toEqual(waited);
  });

  it('books nothing when a fight is left, and nothing twice for a death', () => {
    const { g, storage } = start();
    enter(g, 'fight');
    g.leaving();
    expect(screenId(reload(storage))).toBe('combat');
    const dead = start();
    enter(dead.g, 'fight');
    dead.g.world!.player.hp = 0;
    dead.g.world!.status = 'dead';
    dead.g.leaving();
    frames(dead.g, 1);
    const meta = JSON.stringify(dead.g.meta.value);
    dead.g.leaving();
    frames(dead.g, 90);
    expect(screenId(dead.g)).toBe('end');
    expect(JSON.stringify(dead.g.meta.value)).toBe(meta);
    expect(dead.g.meta.value.runs).toBe(1);
    expect(reload(dead.storage).hasSavedRun.value).toBe(false);
  });

  it('keeps a shop with what was sold, and takes nothing for a removal left unconfirmed', () => {
    const { g, storage } = start();
    state(g).gold = 500;
    enter(g, 'shop');
    g.buy(3);
    const gold = state(g).gold;
    const size = state(g).deck.length;
    g.buyRemoval();
    const again = reload(storage);
    const s = again.screen.value;
    expect(s.id === 'shop' && s.shop.items[3]!.sold && !s.shop.removalUsed).toBe(true);
    expect(again.pick.value).toBeNull();
    expect(state(again).gold).toBe(gold);
    expect(state(again).deck.length).toBe(size);
    again.leave();
    expect(screenId(again)).toBe('map');
  });

  it('offers a rest again after a reload with the pick unconfirmed, and keeps it once confirmed', () => {
    const { g, storage } = start();
    enter(g, 'rest');
    const size = state(g).deck.length;
    g.restChoice(1);
    const again = reload(storage);
    expect(again.screen.value).toEqual({ id: 'rest' });
    expect(again.pick.value).toBeNull();
    expect(state(again).deck.length).toBe(size);
    again.restChoice(1);
    again.pickCard(state(again).deck[0]!.id);
    expect(state(again).deck.length).toBe(size - 1);
    const settled = reload(storage);
    expect(settled.screen.value).toMatchObject({ id: 'rest', outcome: { text: expect.any(String) } });
    settled.restChoice(1);
    expect(settled.pick.value).toBeNull();
    expect(state(settled).deck.length).toBe(size - 1);
    settled.leave();
    expect(screenId(reload(storage))).toBe('map');
  });

  it('survives any junk in storage', () => {
    const junk = [
      'not json', 'null', '{}', '[]', '{"screen":{"id":"reward"}}', '{"screen":{"id":"shop","shop":{"items":[null]}}}',
      '{"screen":{"id":"event","event":{"id":1}}}', '{"screen":{"id":"reward","choices":[{"kind":"vice","viceId":"gone"}]}}',
    ];
    for (const value of junk) {
      const { g, storage } = start();
      enter(g, 'shop');
      storage.setItem('deadhand.screen', value);
      const again = reload(storage);
      expect(screenId(again), value).toBe('map');
      expect(reachable(state(again)).length, value).toBeGreaterThan(0);
    }
    for (const value of junk) {
      const storage = memory();
      for (const key of ['deadhand.run', 'deadhand.meta', 'deadhand.settings', 'deadhand.tab']) storage.setItem(key, value);
      expect(() => reload(storage), value).not.toThrow();
    }
  });

  it('never softlocks on a finished boss room whose reward was lost', () => {
    const { g, storage } = start();
    enter(g, 'boss');
    winFight(g);
    storage.removeItem('deadhand.screen');
    const again = reload(storage);
    expect(screenId(again) === 'combat' || reachable(state(again)).length > 0).toBe(true);
  });
});

describe('two tabs', () => {
  it('lets the newest one carry on and sends the other to the title without writing', () => {
    const { g: a, storage } = start();
    const b = reload(storage);
    enter(b, 'rest');
    const saved = storage.getItem('deadhand.run');
    a.chooseNode(reachable(state(a))[0]!);
    expect(screenId(a)).toBe('title');
    expect(a.notice.value).toMatch(/another tab/);
    expect(storage.getItem('deadhand.run')).toBe(saved);
    expect(screenId(b)).toBe('rest');
  });

  it('hears of it from the storage event', () => {
    const { g: a, storage } = start();
    reload(storage);
    a.sync('deadhand.tab');
    expect(screenId(a)).toBe('title');
    expect(a.hasSavedRun.value).toBe(true);
  });

  it('does not let one tab overwrite what the other earned', () => {
    const storage = memory();
    const a = open(storage);
    const b = open(storage);
    a.startRun({ character: 'gunslinger', stake: 0, seed: 'a' });
    enter(a, 'fight');
    winFight(a);
    a.takeReward(0);
    a.abandonRun();
    const markers = a.meta.value.markers;
    expect(markers).toBeGreaterThan(0);
    b.buyPerk('nope');
    b.setSettings({ music: 0 });
    b.startRun({ character: 'gunslinger', stake: 0, seed: 'b' });
    expect(open(storage).meta.value.markers).toBe(markers);
  });
});

describe('events at the controller', () => {
  const restored = (
    id: string, prepare: (run: RunState) => void, stored?: (choices: EventChoice[]) => void,
  ): { g: Game; storage: Storage } => {
    const { g, storage } = start();
    enter(g, 'event');
    const run = state(g);
    prepare(run);
    storage.setItem('deadhand.run', JSON.stringify(run));
    const def = EVENTS.find((e) => e.id === id)!;
    const choices = def.choices(run).map(({ label, detail, disabled }) => ({ label, detail, disabled }));
    stored?.(choices as EventChoice[]);
    const saved = JSON.parse(storage.getItem('deadhand.screen')!);
    saved.screen.event = { id, title: def.title, text: def.text, choices };
    storage.setItem('deadhand.screen', JSON.stringify(saved));
    return { g: reload(storage), storage };
  };
  const setups: ((run: RunState) => void)[] = [
    (r) => { r.gold = 999; r.hp = r.maxHp - 1; r.vices = [{ id: 'knuckles', n: 0 }]; },
    (r) => { r.gold = 0; r.hp = 1; r.maxHp = 2; },
    (r) => {
      r.gold = 999;
      r.vices = ['knuckles', 'rotgut', 'razor', 'skim', 'full_tilt', 'short_stack'].map((v) => ({ id: v, n: 0 }));
      r.deck.splice(MIN_DECK);
    },
  ];

  const inKind = (g: Game): EventChoice => {
    const s = g.screen.value;
    if (s.id !== 'event') throw new Error(s.id);
    return s.event.choices[1]!;
  };

  it('tells a view stored by an older build again from the run', () => {
    const { g, storage } = restored('tattooist', (r) => { r.locked = ['foil:glass']; }, (choices) => {
      choices[1] = { label: 'Pay in kind', detail: 'Lose 1 health. Give two cards a [glass|Glass foil].', disabled: 'Glass cards are not unlocked yet.' };
    });
    expect(inKind(g)).toEqual({ label: 'Pay in kind', detail: 'Lose 1 health. Give two cards a [loaded|Loaded foil].' });
    expect(storage.getItem('deadhand.screen')).not.toContain('not unlocked');
    g.eventChoice(1);
    expect(g.pick.value).toMatchObject({ foil: 'loaded', count: 2 });
  });

  it('keeps an open event true to its offer when a contract unlocks the foil', () => {
    const { g, storage } = restored('tattooist', (r) => { r.locked = ['foil:glass']; r.vices = [{ id: 'knuckles', n: 0 }]; });
    const meta = JSON.parse(storage.getItem('deadhand.meta')!);
    meta.totals = { ...meta.totals, played: 100 };
    storage.setItem('deadhand.meta', JSON.stringify(meta));
    g.sync('deadhand.meta');
    state(g).stats.bestHit = 600;
    g.sellVice(0);
    expect(state(g).locked).not.toContain('foil:glass');
    expect(inKind(g).detail).toBe('Lose 1 health. Give two cards a [glass|Glass foil].');
    g.eventChoice(1);
    expect(g.pick.value).toMatchObject({ foil: 'glass', count: 2 });
  });

  it('resolves every choice of every event once, then returns to the map', () => {
    for (const def of EVENTS) {
      for (const [s, setup] of setups.entries()) {
        for (let i = 0; i < def.choices(state(start().g)).length; i++) {
          const where = `${def.id} choice ${i} setup ${s}`;
          const { g, storage } = restored(def.id, setup);
          const view = g.screen.value;
          if (view.id !== 'event') throw new Error(where);
          const disabled = !!view.event.choices[i]!.disabled;
          const before = JSON.stringify(state(g));
          g.eventChoice(i);
          if (disabled) expect(JSON.stringify(state(g)), where).toBe(before);
          // A card that already wears the foil cannot be picked for it again. Bounded, so a refused pick fails rather than hangs.
          for (let n = 0; g.pick.value && n < 8; n++) {
            const { foil } = g.pick.value;
            g.pickCard((g.draft.value ?? state(g)).deck.find((c) => !foil || c.foil !== foil)!.id);
          }
          expect(g.pick.value, `${where}: the pick is settled`).toBeNull();
          const run = state(g);
          expect(run.hp, where).toBeGreaterThanOrEqual(1);
          expect(run.hp, where).toBeLessThanOrEqual(run.maxHp);
          expect(run.gold, where).toBeGreaterThanOrEqual(0);
          expect(run.deck.length, where).toBeGreaterThanOrEqual(MIN_DECK);
          expect(run.vices.length, where).toBeLessThanOrEqual(run.viceSlots);
          const after = JSON.stringify(run);
          const again = reload(storage);
          again.eventChoice(i);
          expect(JSON.stringify(state(again)), `${where}: replayed after reload`).toBe(after);
          again.leave();
          expect(screenId(again), where).toBe('map');
        }
      }
    }
  });
});

describe('the end of a run', () => {
  it('books a death at once and only once', () => {
    const { g, storage } = start();
    enter(g, 'fight');
    api.hurtPlayer(g.world!, 99, 0, 0);
    frames(g, 1);
    expect(storage.getItem('deadhand.run')).toBeNull();
    const { markers, runs } = JSON.parse(storage.getItem('deadhand.meta')!);
    g.setPaused(true);
    expect(g.paused.value).toBe(false);
    g.abandonRun();
    frames(g, 60);
    expect(screenId(g)).toBe('end');
    expect(JSON.parse(storage.getItem('deadhand.meta')!)).toMatchObject({ markers, runs: 1 });
    expect(runs).toBe(1);
    expect(open(storage).hasSavedRun.value).toBe(false);
  });

  it('records what struck the killing blow', () => {
    const { g } = start();
    enter(g, 'fight');
    const w = g.world!;
    w.player.hp = 1;
    w.hitstop = 0;
    w.bullets.push({ id: 999, x: w.player.x, y: w.player.y, vx: 0, vy: 0, r: 6, kind: 'card', life: 5, angle: 0, spin: 0, damage: 1, dead: false });
    w.enemies = [];
    frames(g, 1);
    expect(state(g).killedBy).toEqual({ how: 'card', by: null });
  });

  it('crosses both act transitions to a win', () => {
    const { g, storage } = start();
    for (const act of [1, 2, 3]) {
      expect(state(g).act).toBe(act);
      const boss = state(g).map.nodes.find((n) => n.kind === 'boss')!;
      state(g).nodeId = state(g).map.nodes.find((n) => n.next.includes(boss.id))!.id;
      g.chooseNode(boss.id);
      winFight(g);
      if (act < 3) g.leave();
    }
    expect(g.screen.value).toMatchObject({ id: 'end', won: true, stairs: true });
    expect(g.meta.value).toMatchObject({ wins: 1, runs: 1 });
    // The win is booked; the run is kept only so that it can go on.
    expect(JSON.parse(storage.getItem('deadhand.run')!)).toMatchObject({ beyond: { mode: 'stairs' }, nodeId: null });
    const markers = g.meta.value.markers;
    g.continueRun();
    expect(g.screen.value).toMatchObject({ id: 'map' });
    g.abandonRun();
    expect(g.screen.value).toMatchObject({ id: 'title' });
    expect(storage.getItem('deadhand.run')).toBeNull();
    expect(g.meta.value).toMatchObject({ wins: 1, runs: 1, markers });
  });
});
