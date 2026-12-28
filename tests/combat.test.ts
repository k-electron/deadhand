import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, createWorld, finishRoom, step } from '../src/sim/combat';
import { BASE_STATS, TUNING } from '../src/sim/config';
import { director, objectiveFor, spotlit, type Objective } from '../src/sim/director';
import { OBJECTIVES } from '../src/sim/enemyConfig';
import { HAND_ORDER } from '../src/sim/hands';
import { int, random, type HasRng } from '../src/shared/rng';
import type { Card, Foil, FrameInput, HandType, MapNode, Rank, RunState, Suit, World } from '../src/shared/types';

const FOILS: (Foil | null)[] = [null, 'glass', 'ghost', null, 'wild', 'gilded'];
const deck = (): Card[] =>
  (['S', 'H', 'D', 'C'] as Suit[]).flatMap((suit, s) =>
    Array.from({ length: 13 }, (_, i) => ({ id: s * 13 + i + 1, rank: (i + 2) as Rank, suit, foil: FOILS[(s * 13 + i) % FOILS.length]! })));

const run = (): RunState => ({
  version: 3, door: null, aces: [], beyond: null, laws: [], weekly: null, sidearm: 'peacemaker', deckId: 'standard', sidegrade: false, drink: null, grip: null, locked: [], tally: {}, done: [],
  seed: 'combat', rng: 1, daily: false, character: 'gunslinger', stake: 0, act: 1,
  map: { act: 1, rows: 6, nodes: [] }, nodeId: null, visited: [], hp: 6, maxHp: 6, blood: 0, gold: 10,
  deck: deck(), nextCardId: 100, vices: [], viceSlots: 6,
  handLevels: Object.fromEntries(HAND_ORDER.map((h) => [h, 1])) as Record<HandType, number>,
  mods: {}, removalsBought: 0,
  stats: { kills: 0, handsPlayed: 0, bestHit: 0, goldEarned: 0, damageTaken: 0, roomsCleared: 0, worldTime: 0, realTime: 0, handCounts: {} },
});

const node: MapNode = { id: 1, row: 2, col: 0, kind: 'fight', next: [] };
const F = 1 / 60;

const idle: FrameInput = {
  moveX: 0, moveY: 0, aimX: 900, aimY: 400, dash: false, toggle: [], best: false, clear: false,
  play: false, discard: false, sort: null,
};

/** A room with nothing in it and nothing arriving. */
function emptyRoom(r = run()): World {
  vi.spyOn(director, 'start').mockImplementation(() => {});
  vi.spyOn(director, 'update').mockReturnValue(false);
  const w = createWorld(r, node);
  w.obstacles = [];
  w.enemies = [];
  return w;
}

function play(w: World, seconds: number, input: Partial<FrameInput> = {}): void {
  for (let i = 0; i < Math.round(seconds / F); i++) step(w, { ...idle, ...input }, F);
}

/** Circles the middle of the room, so walls never stop the player. */
function wander(w: World, seconds: number): void {
  for (let i = 0; i < Math.round(seconds / F); i++) step(w, { ...idle, moveX: Math.cos(i * F * 4), moveY: Math.sin(i * F * 4) }, F);
}

const cardIds = (w: World): number[] =>
  [...w.hand.cards, ...w.hand.draw, ...w.hand.discard, ...w.hand.returning.map((r) => r.card)].map((c) => c.id).sort((a, b) => a - b);

afterEach(() => vi.restoreAllMocks());

describe('time', () => {
  it('crawls while the player stands still', () => {
    const w = emptyRoom();
    play(w, 2);
    expect(w.time).toBeCloseTo(2 * w.player.stats.idleTime, 3);
  });

  it('runs at nearly full speed while moving', () => {
    const w = emptyRoom();
    wander(w, 2);
    expect(w.time).toBeGreaterThan(1.85);
    expect(w.time).toBeLessThanOrEqual(2);
  });

  it('jumps to full speed for a burst after a hand', () => {
    const w = emptyRoom();
    step(w, { ...idle, toggle: [0] }, F);
    step(w, { ...idle, play: true }, F);
    expect(w.timeScale).toBe(1);
    play(w, 1);
    expect(w.time).toBeGreaterThan(TUNING.burst);
    expect(w.time).toBeLessThan(TUNING.burst + 0.1);
  });

  it('draws by world time, not real time', () => {
    const w = emptyRoom();
    step(w, { ...idle, toggle: [0, 1, 2] }, F);
    step(w, { ...idle, discard: true }, F);
    const left = BASE_STATS.handSize - 3;
    expect(w.hand.cards).toHaveLength(left);
    play(w, 3);
    expect(w.hand.cards).toHaveLength(left);
    wander(w, 1.2);
    expect(w.hand.cards).toHaveLength(left + Math.floor(1.2 / BASE_STATS.drawInterval));
  });
});

describe('damage', () => {
  it('cannot touch a dashing player', () => {
    const w = emptyRoom();
    step(w, { ...idle, dash: true, moveX: 1 }, F);
    const p = w.player;
    api.spawnBullet(w, { x: p.x, y: p.y, angle: 0, speed: 0 });
    step(w, idle, F);
    expect(api.hurtPlayer(w, 1, 0, 0)).toBe(false);
    expect(p.hp).toBe(6);
    expect(w.bullets).toHaveLength(1);
    play(w, 0.2);
    expect(p.dashT).toBe(0);
  });

  it('hurts once, then grants a grace period and hit-stop', () => {
    const w = emptyRoom();
    expect(api.hurtPlayer(w, 1, 0, 0)).toBe(true);
    expect(api.hurtPlayer(w, 1, 0, 0)).toBe(false);
    expect(w.player.hp).toBe(5);
    expect(w.hitstop).toBeCloseTo(TUNING.hitstop.playerHit);
    const before = w.time;
    step(w, idle, F);
    expect(w.time).toBe(before);
  });

  it('keeps a press made during hit-stop', () => {
    const w = emptyRoom();
    step(w, { ...idle, toggle: [0] }, F);
    w.hitstop = F * 1.5;
    step(w, { ...idle, play: true }, F);
    play(w, F * 2);
    expect(w.run.stats.handsPlayed).toBe(1);
  });

  it('kills each enemy once, even through chained blasts', () => {
    const w = emptyRoom();
    for (let i = 0; i < 20; i++) api.spawnEnemy(w, 'cherry', 300 + i * 5, 300, { spawnT: 0, affixes: ['volatile', 'splitting'] });
    w.events = [];
    api.explode(w, 350, 300, 300, 1e6);
    api.explode(w, 350, 300, 300, 1e6);
    expect(w.events.filter((e) => e.t === 'kill')).toHaveLength(20);
    expect(w.kills).toBe(20);
    expect(w.hand.discardsLeft).toBe(w.player.stats.discards + Math.floor(20 / TUNING.hand.killsPerDiscard));
  });

  it('refuses a hand the House has banned', () => {
    const w = emptyRoom();
    w.rule = { id: 'r', name: 'No singles', text: '', t: 9, bannedHand: 'high' };
    step(w, { ...idle, toggle: [0] }, F);
    step(w, { ...idle, play: true }, F);
    expect(w.events.some((e) => e.t === 'handDenied')).toBe(true);
    expect(w.hand.cards).toHaveLength(BASE_STATS.handSize);
  });
});

describe('room end', () => {
  it('writes back to the run exactly once', () => {
    const w = emptyRoom();
    api.addGold(w, 7);
    api.hurtPlayer(w, 2, 0, 0);
    w.pickups.push({ id: 999, kind: 'gold', value: 3, x: 0, y: 0, vx: 0, vy: 0, life: 9, dead: false });
    vi.spyOn(director, 'update').mockReturnValue(true);
    play(w, 0.2);
    expect(w.status).toBe('cleared');
    finishRoom(w);
    finishRoom(w);
    expect(w.run).toMatchObject({ hp: 4, gold: 20 });
    expect(w.run.stats.roomsCleared).toBe(1);
  });
});

/** Plays a real room with random inputs, keeping the player alive. */
function fight(seconds: number, check: (w: World) => void, kind: MapNode['kind'] = 'fight'): World {
  // A full-size room: the opening rows of act 1 are too short to turn the deck over.
  const r = { ...run(), act: 2 as const };
  const w = createWorld(r, { ...node, kind });
  const bot: HasRng = { rng: 7 };
  let moveX = 1;
  let moveY = 0;
  for (let i = 0; i < seconds / F && w.status === 'fighting'; i++) {
    if (i % 30 === 0) {
      const a = random(bot) * Math.PI * 2;
      moveX = Math.cos(a);
      moveY = Math.sin(a);
    }
    const target = api.nearestEnemy(w, w.player.x, w.player.y);
    w.player.hp = w.player.maxHp;
    step(w, {
      ...idle, moveX, moveY, aimX: target?.x ?? 900, aimY: target?.y ?? 400,
      dash: i % 97 === 0, best: i % 90 === 20, play: i % 90 === 40, discard: i % 310 === 45,
      toggle: i % 310 === 44 ? [int(bot, 0, 6)] : [], sort: i % 500 === 0 ? 'suit' : null,
    }, F);
    w.events = [];
    check(w);
  }
  return w;
}

describe('a long fight', () => {
  it('never loses or duplicates a card', () => {
    let shattered = 0;
    // Every glass card that scores breaks, so the check does not hang on the dice.
    const chance = TUNING.score.glassShatter;
    Object.assign(TUNING.score, { glassShatter: 1 });
    const w = fight(90, (w) => {
      const want = w.run.deck.map((c) => c.id).sort((a, b) => a - b);
      expect(cardIds(w)).toEqual(want);
      shattered = 52 - want.length;
    });
    Object.assign(TUNING.score, { glassShatter: chance });
    expect(w.run.stats.handsPlayed).toBeGreaterThan(20);
    expect(shattered).toBeGreaterThan(0);
    // The random player mostly throws single cards at act 2 hp, so it only has to have drawn blood.
    expect(w.kills).toBeGreaterThan(0);
  });

  it.each(['elite', 'boss'] as const)('keeps every position finite in a %s room', (kind) => {
    fight(60, (w) => {
      const lost = [w.player, ...w.enemies, ...w.bullets, ...w.shots, ...w.effects, ...w.pickups].filter((o) => !Number.isFinite(o.x + o.y));
      expect(lost).toEqual([]);
    }, kind);
  });
});

describe('room objectives', () => {
  const fourth: MapNode = { id: 0, row: 3, col: 0, kind: 'fight', next: [] };
  /** A fourth-row room whose seed and node ask for `kind`. */
  function room(kind: Objective): World {
    const r = run();
    for (let id = 1; id < 200; id++) {
      if (objectiveFor(r, { ...fourth, id }) !== kind) continue;
      r.nodeId = id;
      const w = createWorld(r, { ...fourth, id });
      play(w, 0.5, { moveX: 1 });
      return w;
    }
    throw new Error(`no ${kind} room`);
  }
  /** Keeps the player alive while a test is about something else. */
  function wait(w: World, seconds: number, input: Partial<FrameInput> = {}): void {
    for (let i = 0; i < seconds / F && w.status === 'fighting'; i++) {
      w.player.invuln = 1;
      step(w, { ...idle, ...input }, F);
    }
  }

  it('are chosen by seed, on plain fights from the fourth row of the first act on', () => {
    const r = run();
    const at = (row: number, kind: MapNode['kind'], act: 1 | 2 = 1) =>
      Array.from({ length: 60 }, (_, id) => objectiveFor({ seed: r.seed, act }, { id, row, kind }));
    expect(at(2, 'fight').every((o) => o === null)).toBe(true);
    expect(at(4, 'elite').every((o) => o === null)).toBe(true);
    expect(new Set(at(3, 'fight'))).toEqual(new Set([null, 'hold', 'hunt', 'debt']));
    expect(new Set(at(0, 'fight', 2)).size).toBe(4);
    expect(at(3, 'fight')).toEqual(at(3, 'fight'));
  });

  it('hold: time runs in the light even standing still, and only there counts', () => {
    const w = room('hold');
    wait(w, 1);
    expect(spotlit(w)).toBe(false);
    expect(w.timeScale).toBeLessThan(0.1);
    expect(w.director.held).toBe(0);
    for (let i = 0; i < 40 / F && w.status === 'fighting'; i++) {
      Object.assign(w.player, { x: w.director.sx, y: w.director.sy, invuln: 1 });
      step(w, idle, F);
      if (i > 30 && w.status === 'fighting') expect(w.timeScale).toBeGreaterThan(0.9);
    }
    expect(w.status).toBe('cleared');
    expect(w.rule).toBeNull();
    expect(w.enemies).toHaveLength(0);
  });

  it('debt: standing still barely pays it, moving does', () => {
    const w = room('debt');
    const owed = w.director.goal!;
    wait(w, 3);
    expect(w.director.held).toBeLessThan(1.5);
    for (let i = 0; i < (owed + 5) / F && w.status === 'fighting'; i++) {
      w.player.invuln = 1;
      step(w, { ...idle, moveX: Math.cos(i * F * 4), moveY: Math.sin(i * F * 4) }, F);
    }
    expect(w.status).toBe('cleared');
  });

  it('hunt: the mark slips away twice, then the room ends when it dies, whoever is left', () => {
    const w = room('hunt');
    for (let i = 0; i < 2 / F; i++) step(w, { ...idle, moveX: Math.cos(i * F * 4), moveY: Math.sin(i * F * 4) }, F);
    const mark = w.enemies.find((e) => e.data.mark)!;
    expect(w.status).toBe('fighting');
    // It cannot be burst: each leg of its health ends with it turning up somewhere else, out of reach for a moment.
    for (let leg = 1; leg < OBJECTIVES.hunt.legs; leg++) {
      const from = { x: mark.x, y: mark.y };
      api.damageEnemy(w, mark, 1e9);
      expect(mark.hp).toBeCloseTo((mark.maxHp * (OBJECTIVES.hunt.legs - leg)) / OBJECTIVES.hunt.legs);
      api.damageEnemy(w, mark, 1e9);
      expect(mark.dead).toBe(false);
      // Time only runs while the player does, so run in a circle until it is solid again.
      for (let i = 0; i < 3 / F && mark.spawnT > 0; i++) {
        w.player.invuln = 1;
        step(w, { ...idle, moveX: Math.cos(i * F * 4), moveY: Math.sin(i * F * 4) }, F);
      }
      expect(mark.spawnT).toBe(0);
      expect(Math.hypot(mark.x - from.x, mark.y - from.y)).toBeGreaterThan(100);
      expect(w.status).toBe('fighting');
    }
    api.damageEnemy(w, mark, 1e9);
    // Past the hit-stop of the kill.
    play(w, 0.2);
    expect(w.status).toBe('cleared');
  });
});
