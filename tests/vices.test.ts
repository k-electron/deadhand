import { describe, expect, it, vi } from 'vitest';
import { applyOffer, newRun, playerStats } from '../src/run/run';
import { loadMeta } from '../src/run/save';
import { VICES, viceById } from '../src/run/vices';
import type { CombatApi } from '../src/sim/api';
import { evaluate, HAND_ORDER, mergedRules, scoreHand } from '../src/sim/hands';
import type { Bullet, Card, Enemy, Rank, RunState, Suit, World } from '../src/shared/types';

const card = (rank: Rank, suit: Suit = 'S', foil: Card['foil'] = null): Card => ({ id: rank * 10 + suit.charCodeAt(0), rank, suit, foil });

function makeRun(...viceIds: string[]): RunState {
  const meta = loadMeta({ getItem: () => null, setItem: () => {}, removeItem: () => {} });
  const run = newRun({ character: 'gunslinger', stake: 0, seed: 'vices', daily: false, meta });
  for (const viceId of viceIds) expect(applyOffer(run, { kind: 'vice', viceId }).ok).toBe(true);
  return run;
}

const enemy = (x: number, y: number): Enemy => ({
  id: 1, kind: 'chip', boss: false, affixes: [], elite: false, x, y, vx: 0, vy: 0, r: 14, hp: 50, maxHp: 50,
  spawnT: 0, state: 'chase', stateT: 0, stateLen: 0, angle: 0, flash: 0, burn: 0, slow: 0, shielded: false,
  gold: 0, data: {}, dead: false,
});
const bullet = (x: number, y: number): Bullet => ({
  id: 2, x, y, vx: 0, vy: 0, r: 7, kind: 'pellet', life: 5, angle: 0, spin: 0, damage: 1, dead: false,
});

function makeWorld(run: RunState): World {
  const stats = playerStats(run);
  return {
    run, status: 'fighting', time: 10, realTime: 10, timeScale: 1, burst: 0, hitstop: 0,
    arena: { w: 1280, h: 800 }, kind: 'fight', depth: 1, obstacles: [],
    player: {
      x: 640, y: 400, vx: 0, vy: 0, r: 13, aim: 0, hp: run.hp, maxHp: run.maxHp, invuln: 0, dashT: 0, dashX: 1,
      dashY: 0, dashCharges: 2, dashTimer: 0, gunTimer: 0, blood: 4, stats,
    },
    hand: {
      cards: [], order: null, dealt: [], selected: [], draw: [], discard: [], returning: [], drawTimer: 0, drawBlocked: false,
      discardsLeft: 3, discardKills: 0, preview: null,
    },
    enemies: [], bullets: [], shots: [], effects: [], pickups: [], wave: 1, waves: 1, director: {}, rule: null,
    rng: 1, nextId: 100, kills: 0, goldEarned: 0, events: [],
  };
}

function fakeApi() {
  return {
    damageEnemy: vi.fn(), hurtPlayer: vi.fn(() => true), heal: vi.fn(), addGold: vi.fn(), drawCards: vi.fn(),
    spawnShot: vi.fn(), spawnEffect: vi.fn(), spawnBullet: vi.fn(), spawnEnemy: vi.fn(), explode: vi.fn(),
    hostileBlast: vi.fn(), clearBullets: vi.fn(() => 0), nearestEnemy: vi.fn(() => null), enemiesInRadius: vi.fn(() => []),
    blocked: vi.fn(() => false),
  } satisfies CombatApi;
}

const PAIR = [card(9, 'S'), card(9, 'H')];
const score = (run: RunState, world: World | null, played = PAIR, held: Card[] = []) =>
  scoreHand(played, held, run, world, false);

describe('the catalogue', () => {
  it('is big, unique and priced by rarity', () => {
    expect(VICES.length).toBeGreaterThanOrEqual(36);
    expect(new Set(VICES.map((v) => v.id)).size).toBe(VICES.length);
    expect(new Set(VICES.map((v) => v.name)).size).toBe(VICES.length);
    expect(VICES.filter((v) => v.rarity === 'common').length).toBeGreaterThanOrEqual(12);
    expect(VICES.filter((v) => v.rarity === 'rare').length).toBeGreaterThanOrEqual(10);
    for (const v of VICES) {
      expect(v.price).toBe({ common: 40, uncommon: 65, rare: 95 }[v.rarity]);
      expect(v.desc.split('{n}').length).toBeLessThanOrEqual(2);
      expect(v.icon.length).toBeGreaterThan(0);
    }
  });

  it('runs every hook, and previews change nothing', () => {
    const hands = [PAIR, [card(14), card(8), card(14, 'H'), card(8, 'C'), card(2, 'D')], [card(13, 'H', 'wild')]];
    for (const v of VICES) {
      const run = makeRun(v.id);
      const world = makeWorld(run);
      world.enemies.push(enemy(700, 400));
      world.bullets.push(bullet(690, 400));
      world.hand.selected = [1, 2, 3, 4, 5];
      const api = fakeApi();
      const self = run.vices[0]!;
      const h = v.hooks;
      expect(() => {
        h.stats?.(playerStats(run), self, run);
        h.roomStart?.(world, api, self);
        h.dash?.(world, api, self);
        world.player.dashT = 0.1;
        h.tick?.(world, api, 0.5, self);
        h.hurt?.(world, api, 1, self);
        h.discard?.(world, api, PAIR, self);
        h.handPlayed?.(world, api, score(run, world), self);
        h.kill?.(world, api, enemy(650, 400), self);
      }, v.id).not.toThrow();

      const before = JSON.stringify([run, world]);
      for (const played of hands) {
        score(run, world, played, [card(10, 'D', 'loaded')]);
        score(run, null, played);
      }
      expect(JSON.stringify([run, world]), v.id).toBe(before);
      h.roomEnd?.(world, self);
      expect(Number.isFinite(self.n), v.id).toBe(true);
    }
  });
});

describe('rule vices', () => {
  const gapped = [card(3), card(5, 'H'), card(6, 'D'), card(8, 'C'), card(9)];
  const four = [card(2), card(5), card(9), card(13)];

  it('loosen hand detection only while owned', () => {
    expect(evaluate(gapped, mergedRules(makeRun())).type).toBe('high');
    expect(evaluate(gapped, mergedRules(makeRun('skeleton_key'))).type).toBe('straight');
    expect(evaluate(four, mergedRules(makeRun('nine_fingers'))).type).toBe('flush');
    const mixed = [card(2, 'H'), card(5, 'D'), card(9, 'H'), card(11, 'D'), card(13, 'H')];
    expect(evaluate(mixed, mergedRules(makeRun('two_faced'))).type).toBe('flush');
    expect(HAND_ORDER).toContain('flush');
  });
});

describe('what vices promise', () => {
  it('Quick Draw crits only just after a dash', () => {
    const run = makeRun('quick_draw');
    const world = makeWorld(run);
    expect(score(run, world).critChance).toBeLessThan(1);
    viceById('quick_draw')!.hooks.dash!(world, fakeApi(), run.vices[0]!);
    world.time += 0.5;
    expect(score(run, world).critChance).toBe(1);
    world.time += 0.2;
    expect(score(run, world).critChance).toBeLessThan(1);
  });

  it('The Stopped Watch freezes on five cards and lets go after', () => {
    const run = makeRun('stopped_watch');
    const world = makeWorld(run);
    const idle = world.player.stats.idleTime;
    const { hooks } = viceById('stopped_watch')!;
    hooks.roomStart!(world, fakeApi(), run.vices[0]!);
    world.hand.selected = [1, 2, 3, 4, 5];
    hooks.tick!(world, fakeApi(), 0, run.vices[0]!);
    expect(world.player.stats.idleTime).toBe(0);
    world.hand.selected = [1];
    hooks.tick!(world, fakeApi(), 0, run.vices[0]!);
    expect(world.player.stats.idleTime).toBe(idle);
  });

  it("Rabbit's Foot stops exactly one hit a room", () => {
    const run = makeRun('rabbit_foot');
    const world = makeWorld(run);
    const { hooks } = viceById('rabbit_foot')!;
    hooks.roomStart!(world, fakeApi(), run.vices[0]!);
    expect(hooks.hurt!(world, fakeApi(), 1, run.vices[0]!)).toBe(false);
    expect(hooks.hurt!(world, fakeApi(), 1, run.vices[0]!)).not.toBe(false);
  });

  it('Silk Glove draws once for a near miss and not for a distant bullet', () => {
    const run = makeRun('silk_glove');
    const world = makeWorld(run);
    const api = fakeApi();
    const b = bullet(640 + 30, 400);
    world.bullets.push(b, bullet(900, 400));
    const tick = () => viceById('silk_glove')!.hooks.tick!(world, api, 0.1, run.vices[0]!);
    tick();
    b.x += 100;
    tick();
    tick();
    expect(api.drawCards).toHaveBeenCalledTimes(1);
  });

  it('counts for position, empty slots and the card held back', () => {
    const plain = score(makeRun(), makeWorld(makeRun()));
    const talker = makeRun('close_talker');
    const crowded = makeWorld(talker);
    crowded.enemies.push(enemy(700, 400));
    expect(score(talker, crowded).mult).toBeCloseTo(plain.mult * 1.75);
    const chair = makeRun('empty_chair');
    expect(score(chair, makeWorld(chair)).mult).toBeCloseTo(plain.mult * 3);
    const last = makeRun('last_call');
    const got = score(last, makeWorld(last), PAIR, [card(2), card(10, 'D')]);
    expect(got.chips).toBe(plain.chips + 20);
    expect(got.mult).toBe(plain.mult + 4);
  });

  it('gives Last Call the highest card kept, wherever it lies, a paying foil first', () => {
    const last = makeRun('last_call');
    const kept = [card(10, 'D'), card(12, 'S'), card(12, 'H', 'gilded'), card(12, 'C', 'loaded'), card(3)];
    const got = score(last, makeWorld(last), PAIR, kept);
    expect(score(last, makeWorld(last), PAIR, [...kept].reverse())).toEqual(got);
    // The Loaded Queen: twice 10 chips, +4 and the foil's mult.
    expect(got).toEqual(score(last, makeWorld(last), PAIR, [card(12, 'C', 'loaded')]));
    const lead = score(last, makeWorld(last), PAIR, [card(12, 'S'), card(12, 'D', 'lead')]);
    expect(lead).toEqual(score(last, makeWorld(last), PAIR, [card(12, 'D', 'lead')]));
  });
});
