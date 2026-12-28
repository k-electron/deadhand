import { afterEach, describe, expect, it, vi } from 'vitest';
import { InputManager } from '../src/game/input';
import { Camera, hudInsets } from '../src/render/camera';
import type { Container } from 'pixi.js';
import type { GameRenderer } from '../src/game/contracts';
import { newRun } from '../src/run/run';
import { api, createWorld, step } from '../src/sim/combat';
import { director } from '../src/sim/director';
import type { FrameInput, MetaState, Rank, World } from '../src/shared/types';

const F = 1 / 60;
const idle: FrameInput = {
  moveX: 0, moveY: 0, aimX: 900, aimY: 400, dash: false, toggle: [], best: false, clear: false,
  play: false, discard: false, sort: null,
};

/** A room with nothing in it and nothing arriving. */
function emptyRoom(): World {
  vi.spyOn(director, 'start').mockImplementation(() => {});
  vi.spyOn(director, 'update').mockReturnValue(false);
  const meta = { perks: {} } as unknown as MetaState;
  const run = newRun({ character: 'gunslinger', stake: 0, seed: 'feel', daily: false, meta });
  const w = createWorld(run, { id: 1, row: 0, col: 0, kind: 'fight', next: [] });
  w.obstacles = [];
  return w;
}

const frames = (w: World, n: number, input: Partial<FrameInput> = {}): void => {
  for (let i = 0; i < n; i++) step(w, { ...idle, ...input }, F);
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('input buffering', () => {
  it('fires a second dash pressed just before the first ends', () => {
    const w = emptyRoom();
    frames(w, 1, { dash: true, moveX: 1 });
    frames(w, 5, { moveX: 1 });
    frames(w, 1, { dash: true, moveX: 1 });
    expect(w.player.dashCharges).toBe(1);
    frames(w, 6, { moveX: 1 });
    expect(w.player.dashCharges).toBe(0);
  });

  it('forgets a dash pressed far too early', () => {
    const w = emptyRoom();
    w.player.dashCharges = 0;
    frames(w, 1, { dash: true });
    frames(w, 10);
    w.player.dashCharges = 1;
    frames(w, 2);
    expect(w.player.dashCharges).toBe(1);
  });

  it('does not let hit-stop use up a dash press', () => {
    const w = emptyRoom();
    w.hitstop = 0.25;
    frames(w, 1, { dash: true });
    frames(w, 16);
    expect(w.player.dashCharges).toBe(1);
  });
});

describe('keys and clicks', () => {
  function manager() {
    const listeners: Record<string, (e: unknown) => void> = {};
    vi.stubGlobal('window', { addEventListener: (t: string, f: (e: unknown) => void) => { listeners[t] = f; } });
    vi.stubGlobal('HTMLInputElement', class {});
    const stage = { addEventListener: () => {} } as unknown as HTMLElement;
    const input = new InputManager(stage, { active: () => true, onPause: () => {}, onTouch: () => {} });
    const key = (type: 'keydown' | 'keyup', code: string): void => listeners[type]!({ code, preventDefault() {} });
    const renderer = { screenToWorld: () => ({ x: 0, y: 0 }) } as unknown as GameRenderer;
    return { input, key, frame: (w: World) => input.frame(w, renderer, false) };
  }

  it('steps once for a tap shorter than a frame', () => {
    const w = emptyRoom();
    const m = manager();
    m.key('keydown', 'KeyD');
    m.key('keyup', 'KeyD');
    expect(m.frame(w).moveX).toBe(1);
    expect(m.frame(w).moveX).toBe(0);
  });

  it('holds a play pressed just before the card arrives', () => {
    const w = emptyRoom();
    const m = manager();
    const cards = w.hand.cards.splice(0);
    m.input.queue('play');
    expect(m.frame(w)).toMatchObject({ play: false, best: false });
    w.realTime += 0.05;
    w.hand.cards.push(...cards);
    expect(m.frame(w).best).toBe(true);
    expect(m.frame(w).best).toBe(false);
  });

  it('plays when best hand and play land in the same frame', () => {
    const w = emptyRoom();
    const m = manager();
    m.input.queue('best');
    m.input.queue('play');
    step(w, m.frame(w), F);
    expect(w.run.stats.handsPlayed).toBe(1);
  });
});

describe('walls', () => {
  it('lets the player step off a wall on the first frame', () => {
    const w = emptyRoom();
    w.player.x = w.arena.w - w.player.r;
    frames(w, 20, { moveX: 1 });
    const x = w.player.x;
    frames(w, 1, { moveX: -1 });
    expect(w.player.x).toBeLessThan(x);
  });
});

describe('aim assist', () => {
  const dummy = (w: World, x: number, y: number) => {
    const e = api.spawnEnemy(w, 'chip', x, y, { spawnT: 0 });
    e.hp = e.maxHp = 1e6;
    return e;
  };
  /** Plays the given ranks of spades and hearts, aimed `off` px beside the enemy, and returns damage done. */
  function hit(ranks: number[], dist: number, off: number): number {
    const w = emptyRoom();
    w.player.stats.gunDamage = 0;
    const e = dummy(w, w.player.x + dist, w.player.y);
    w.hand.cards = ranks.map((rank, i) => ({ id: 900 + i, rank: rank as Rank, suit: i % 2 ? 'H' : 'S', foil: null }));
    w.hand.selected = w.hand.cards.map((c) => c.id);
    const aim = { aimX: e.x, aimY: e.y + off };
    frames(w, 1, { ...aim, play: true });
    w.burst = 9;
    for (let i = 0; i < 90; i++) {
      e.x = w.player.x + dist;
      e.y = w.player.y;
      frames(w, 1, aim);
    }
    return 1e6 - e.hp;
  }

  it('lands High Card aimed just beside a distant enemy', () => {
    expect(hit([14], 450, 35)).toBeGreaterThan(0);
  });

  it('lands Two Pair on a lone enemy dead ahead', () => {
    expect(hit([9, 9, 5, 5], 300, 0)).toBeGreaterThan(0);
  });

  it('does not bend a shot aimed well away', () => {
    expect(hit([14], 300, 200)).toBe(0);
  });
});

describe('weight', () => {
  it('stops for a beat once when a big hand connects', () => {
    const w = emptyRoom();
    const e = api.spawnEnemy(w, 'chip', w.player.x + 200, w.player.y, { spawnT: 0 });
    e.hp = e.maxHp = 1e6;
    w.hand.cards = [5, 6, 7, 8, 9].map((rank, i) => ({ id: 900 + i, rank: rank as Rank, suit: i % 2 ? 'H' : 'S', foil: null }));
    w.hand.selected = w.hand.cards.map((c) => c.id);
    frames(w, 1, { play: true, aimX: e.x, aimY: e.y });
    expect(w.hitstop).toBeGreaterThan(0);
    frames(w, 6);
    expect(w.hitstop).toBe(0);
  });
});

describe('getting hit', () => {
  it('shoves the crowd back, takes one pip and marks the direction', () => {
    const w = emptyRoom();
    const p = w.player;
    const hp = p.hp;
    const crowd = [-1, 0, 1].map((i) => api.spawnEnemy(w, 'chip', p.x + 18, p.y + i * 6, { spawnT: 0 }));
    frames(w, 1);
    expect(p.hp).toBe(hp - 1);
    expect(w.effects.some((f) => f.data.hurt && f.x > p.x)).toBe(true);
    for (const e of crowd) expect(e.data.kbx).toBeGreaterThan(0);
  });
});

describe('camera', () => {
  const sizes = [[1280, 720], [960, 540], [390, 844], [844, 390]] as const;
  it.each(sizes)('keeps the player clear of the HUD at %ix%i, even at the walls', (width, height) => {
    const w = emptyRoom();
    const camera = new Camera();
    camera.resize(width, height);
    const view = { scale: { set() {} }, pivot: { set() {} }, position: { set() {} }, rotation: 0 } as unknown as Container;
    const hud = hudInsets(width, height);
    for (const [x, y] of [[13, 13], [640, 400], [1267, 787]] as const) {
      Object.assign(w.player, { x, y });
      camera.reset();
      camera.follow(view, w, F, 1, true);
      const s = camera.toScreen(x, y);
      expect(s.y).toBeGreaterThan(hud.top);
      expect(s.y).toBeLessThan(height - hud.bottom);
      expect(s.x).toBeGreaterThanOrEqual(hud.side);
      expect(s.x).toBeLessThanOrEqual(width - hud.side);
    }
  });
});

describe('motion settings', () => {
  function jolt(strength: number, motion: boolean): { moved: number; turned: number; zoom: number } {
    const w = emptyRoom();
    const camera = new Camera();
    camera.resize(1280, 720);
    let x = 0, y = 0;
    const view = { scale: { set() {} }, pivot: { set() {} }, position: { set: (a: number, b: number) => { x = a; y = b; } }, rotation: 0 };
    camera.shake(1);
    camera.punch(0.05);
    camera.follow(view as unknown as Container, w, F, strength, motion);
    return { moved: Math.hypot(x - 640, y - 360), turned: Math.abs(view.rotation), zoom: camera.zoom };
  }

  it('shakes and punches at full strength', () => {
    const j = jolt(1, true);
    expect(j.moved).toBeGreaterThan(1);
    expect(j.zoom).toBeGreaterThan(1);
  });

  it.each([[0, true], [1, false]] as const)('holds still at strength %f with motion %s', (strength, motion) => {
    expect(jolt(strength, motion)).toEqual({ moved: 0, turned: 0, zoom: 1 });
  });
});
