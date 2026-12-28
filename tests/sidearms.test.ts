import { afterEach, describe, expect, it, vi } from 'vitest';
import { newRun } from '../src/run/run';
import { loadMeta } from '../src/run/save';
import { SIDEARMS } from '../src/run/sidearms';
import { api, createWorld, step } from '../src/sim/combat';
import { director } from '../src/sim/director';
import type { FrameInput, MetaState, SidearmId, World } from '../src/shared/types';

const F = 1 / 60;
const idle: FrameInput = {
  moveX: 0, moveY: 0, aimX: 900, aimY: 400, dash: false, toggle: [], best: false, clear: false,
  play: false, discard: false, sort: null,
};

const owner = (): MetaState => ({
  ...loadMeta({ getItem: () => null, setItem: () => {}, removeItem: () => {} }),
  unlocked: SIDEARMS.map((g) => `sidearm:${g.id}`),
});

function room(sidearm: SidearmId): World {
  vi.spyOn(director, 'start').mockImplementation(() => {});
  vi.spyOn(director, 'update').mockReturnValue(false);
  const run = newRun({ character: 'gunslinger', stake: 0, seed: 'gun', daily: false, meta: owner(), sidearm });
  const w = createWorld(run, { id: 1, row: 0, col: 0, kind: 'fight', next: [] });
  w.obstacles = [];
  return w;
}

/** A target that never moves or dies unless asked. */
function dummy(w: World, dx: number, dy = 0, hp = 1e9) {
  const e = api.spawnEnemy(w, 'chip', w.player.x + dx, w.player.y + dy, { spawnT: 0 });
  e.hp = e.maxHp = hp;
  return e;
}

/** Runs `seconds` of world time at full speed with every enemy pinned in place. */
function fire(w: World, seconds: number, input: Partial<FrameInput> = {}): void {
  const spots = new Map(w.enemies.map((e) => [e, { x: e.x, y: e.y }]));
  for (let i = 0; i < Math.round(seconds / F); i++) {
    w.burst = 1;
    w.player.invuln = 1;
    for (const [e, s] of spots) { e.x = s.x; e.y = s.y; e.data.kbx = e.data.kby = 0; }
    step(w, { ...idle, ...input }, F);
  }
}

const dealt = (w: World): number => w.enemies.reduce((s, e) => s + (e.maxHp - e.hp), 0);
const rate = (sidearm: SidearmId, distance: number, others = 0): number => {
  const w = room(sidearm);
  dummy(w, distance);
  for (let i = 0; i < others; i++) dummy(w, -distance, i * 40);
  fire(w, 20);
  return dealt(w) / 20;
};

afterEach(() => vi.restoreAllMocks());

describe('sidearms', () => {
  it('only lends the ones the player owns', () => {
    const fresh = loadMeta({ getItem: () => null, setItem: () => {}, removeItem: () => {} });
    const pick = (sidearm: SidearmId) => newRun({ character: 'gunslinger', stake: 0, seed: 'g', daily: false, meta: fresh, sidearm }).sidearm;
    expect(pick('sawedoff')).toBe('sawedoff');
    expect(pick('rifle')).toBe('peacemaker');
    expect(SIDEARMS).toHaveLength(6);
  });

  it('crits on every 6th Peacemaker shot', () => {
    const w = room('peacemaker');
    dummy(w, 120);
    const crits: boolean[] = [];
    for (let i = 0; i < 260 && crits.length < 12; i++) {
      fire(w, F);
      for (const e of w.events) if (e.t === 'hit') crits.push(e.crit);
      w.events = [];
    }
    expect(crits.map((c, i) => (c ? i + 1 : 0)).filter(Boolean)).toEqual([6, 12]);
  });

  it('draws a card for a Sawed-off kill up close, not far off', () => {
    for (const [distance, drawn] of [[90, 1], [200, 0]] as const) {
      const w = room('sawedoff');
      w.hand.cards.splice(4);
      w.hand.drawBlocked = true;
      const e = dummy(w, distance, 0, 1);
      const before = w.hand.cards.length;
      api.damageEnemy(w, e, 5, { source: 'hand' });
      expect(w.hand.cards.length - before).toBe(drawn);
    }
  });

  it('reloads the Derringer at once when a hand is played', () => {
    const w = room('derringer');
    dummy(w, 200);
    fire(w, 0.1);
    expect(w.player.gunTimer).toBeGreaterThan(1);
    fire(w, F, { best: true });
    w.events = [];
    fire(w, F, { play: true });
    expect(w.events.some((e) => e.t === 'shoot')).toBe(true);
  });

  it('pays the Long Rifle for distance and pierces a line', () => {
    expect(rate('rifle', 480)).toBeGreaterThan(rate('rifle', 60) * 2);
    const w = room('rifle');
    for (const x of [100, 160, 220, 280]) dummy(w, x);
    fire(w, 1);
    expect(w.enemies.filter((e) => e.hp < e.maxHp)).toHaveLength(4);
  });

  it('shoots two at once with Twin Snubs, and a dash reloads them', () => {
    const w = room('twins');
    const a = dummy(w, 150);
    const b = dummy(w, -150);
    fire(w, 0.4);
    expect(a.hp).toBeLessThan(a.maxHp);
    expect(b.hp).toBeLessThan(b.maxHp);
    fire(w, 1.2);
    expect(w.player.gunTimer).toBeGreaterThan(0.3);
    fire(w, F, { dash: true, moveY: 1 });
    expect(w.player.gunTimer).toBeLessThan(0.3);
  });

  it('throws discards with their suit for the Dead Letter', () => {
    const w = room('letter');
    w.hand.discard = [{ id: 900, rank: 14, suit: 'C', foil: null }];
    const e = dummy(w, 120);
    fire(w, 0.5);
    expect(e.burn).toBeGreaterThan(0);
    w.hand.discard = [{ id: 901, rank: 2, suit: 'H', foil: null }];
    const prey = dummy(w, -60, 0, 1);
    const blood = w.player.blood;
    fire(w, 1);
    expect(prey.dead).toBe(true);
    expect(w.player.blood).toBe(blood + 1);
  });

  // The guns are meant to differ in how they are played, not in raw strength.
  it('keeps every sidearm within reason of the Peacemaker where it likes to fight', () => {
    const base = rate('peacemaker', 200);
    const table = {
      peacemaker: rate('peacemaker', 200), sawedoff: rate('sawedoff', 70), derringer: rate('derringer', 200),
      rifle: rate('rifle', 480), twins: rate('twins', 200, 1), letter: rate('letter', 200),
    };
    console.log('damage per world second', Object.fromEntries(Object.entries(table).map(([k, v]) => [k, +v.toFixed(1)])),
      'sawed-off at 180px', +rate('sawedoff', 180).toFixed(1), 'twins on one', +rate('twins', 200).toFixed(1));
    for (const value of Object.values(table)) {
      expect(value).toBeGreaterThan(base * 0.5);
      expect(value).toBeLessThan(base * 1.8);
    }
  });
});
