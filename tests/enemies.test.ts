import { describe, expect, it } from 'vitest';
import type { Affix, Bullet, BossKind, Enemy, EnemyKind, GameEvent, NodeKind, World } from '../src/shared/types';
import type { CombatApi } from '../src/sim/api';
import { ENEMY_INFO, enemies } from '../src/sim/enemies';
import { director, layoutObstacles } from '../src/sim/director';
import { AFFIXES, AI, ENEMY_STATS, WAVES } from '../src/sim/enemyConfig';

const DT = 1 / 60;
const KINDS = Object.keys(ENEMY_STATS) as EnemyKind[];

function makeWorld(o: { kind?: NodeKind; act?: 1 | 2 | 3; depth?: number; seed?: number } = {}): World {
  const act = o.act ?? 1;
  return {
    run: {
      version: 1, seed: 't', rng: 1, daily: false, character: 'gunslinger', stake: 0, act,
      map: { act, rows: 6, nodes: [] }, nodeId: null, visited: [], hp: 6, maxHp: 6, blood: 0, gold: 100, deck: [], nextCardId: 1,
      vices: [], viceSlots: 6, mods: {}, removalsBought: 0,
      handLevels: { high: 1, pair: 1, twoPair: 1, three: 1, straight: 1, flush: 1, fullHouse: 1, four: 1, straightFlush: 1, royal: 1, five: 1 },
      stats: { kills: 0, handsPlayed: 0, bestHit: 0, goldEarned: 0, damageTaken: 0, roomsCleared: 0, worldTime: 0, realTime: 0, handCounts: {} },
    },
    status: 'fighting', time: 0, realTime: 0, timeScale: 1, burst: 0, hitstop: 0,
    arena: { w: 1280, h: 800 }, kind: o.kind ?? 'fight', depth: o.depth ?? (act - 1) * 7 + 3, obstacles: [],
    player: {
      x: 640, y: 400, vx: 0, vy: 0, r: 13, aim: 0, hp: 6, maxHp: 6, invuln: 0, dashT: 0, dashX: 0, dashY: 0, dashCharges: 2,
      dashTimer: 0, gunTimer: 0, blood: 0,
      stats: {
        moveSpeed: 270, handSize: 7, drawInterval: 0.55, discards: 3, dashCharges: 2, dashRecharge: 2.4, gunDamage: 5,
        gunInterval: 0.34, idleTime: 0.04, pickupRadius: 80, damageMult: 1, goldMult: 1, critMult: 2, areaMult: 1,
      },
    },
    hand: {
      cards: [], selected: [], draw: [], discard: [], returning: [], drawTimer: 0, drawBlocked: false, discardsLeft: 3,
      discardKills: 0, preview: null,
    },
    enemies: [], bullets: [], shots: [], effects: [], pickups: [], wave: 0, waves: 0, director: {}, rule: null,
    rng: o.seed ?? 7, nextId: 1, kills: 0, goldEarned: 0, events: [],
  };
}

/** Just enough of the combat core for the AI to run against. */
function makeApi() {
  const log = { blasts: 0, spawnDistances: [] as number[], dying: false };
  const unused = (): never => {
    throw new Error('not used by enemy AI');
  };
  const api: CombatApi = {
    spawnEnemy(w, kind, x, y, opts) {
      const e: Enemy = {
        id: w.nextId++, kind, x, y, boss: false, affixes: opts?.affixes ?? [], elite: opts?.elite ?? false, vx: 0, vy: 0, r: 10,
        hp: 1, maxHp: 1, spawnT: opts?.spawnT ?? AI.spawnT, state: 'idle', stateT: 0, stateLen: 0, angle: 0, flash: 0, burn: 0,
        slow: 0, shielded: false, gold: 0, data: {}, dead: false,
      };
      enemies.init(w, e);
      w.enemies.push(e);
      if (!log.dying) log.spawnDistances.push(Math.hypot(x - w.player.x, y - w.player.y));
      return e;
    },
    spawnBullet(w, b) {
      const bullet: Bullet = {
        id: w.nextId++, x: b.x, y: b.y, vx: Math.cos(b.angle) * b.speed, vy: Math.sin(b.angle) * b.speed, r: b.r ?? 7,
        kind: b.kind ?? 'pellet', life: b.life ?? 8, angle: b.angle, spin: 0, damage: b.damage ?? 1, dead: false,
      };
      w.bullets.push(bullet);
      return bullet;
    },
    damageEnemy(w, e, amount) {
      if (e.dead) return;
      e.hp -= amount;
      if (e.hp > 0) return;
      log.dying = true;
      enemies.onDeath(w, api, e);
      log.dying = false;
      e.dead = true;
    },
    // As in the core: gains and thefts are booked on the room, and written to the run at the end.
    addGold(w, amount) {
      w.goldEarned += amount;
    },
    hostileBlast() {
      log.blasts++;
    },
    clearBullets(w) {
      const n = w.bullets.length;
      w.bullets = [];
      return n;
    },
    blocked: () => false,
    hurtPlayer: () => false,
    heal: () => {}, drawCards: unused, spawnShot: unused, spawnEffect: unused, explode: unused, nearestEnemy: unused, enemiesInRadius: unused,
  };
  return { api, log };
}

function step(w: World, api: CombatApi): void {
  w.time += DT;
  w.hand.drawBlocked = false;
  // The player runs a slow loop so that chasers and aimers have something to follow.
  w.player.x = w.arena.w / 2 + Math.cos(w.time * 0.7) * 320;
  w.player.y = w.arena.h / 2 + Math.sin(w.time * 0.9) * 220;
  for (const e of w.enemies) {
    if (e.dead) continue;
    e.spawnT = Math.max(0, e.spawnT - DT);
    enemies.update(w, api, e, DT);
    e.x += e.vx * DT;
    e.y += e.vy * DT;
  }
  w.enemies = w.enemies.filter((e) => !e.dead);
  for (const b of w.bullets) {
    b.x += b.vx * DT;
    b.y += b.vy * DT;
    b.life -= DT;
  }
  w.bullets = w.bullets.filter((b) => b.life > 0 && b.x > -20 && b.y > -20 && b.x < w.arena.w + 20 && b.y < w.arena.h + 20);
}

function expectSane(w: World): void {
  for (const e of w.enemies) {
    const ok = [e.x, e.y, e.vx, e.vy, e.hp, e.angle, e.stateT].every(Number.isFinite)
      && e.x >= e.r - 0.01 && e.x <= w.arena.w - e.r + 0.01 && e.y >= e.r - 0.01 && e.y <= w.arena.h - e.r + 0.01;
    if (!ok) throw new Error(`${e.kind} broke at t=${w.time.toFixed(2)}: ${JSON.stringify(e)}`);
  }
  for (const b of w.bullets) if (![b.x, b.y, b.vx, b.vy].every(Number.isFinite)) throw new Error('bad bullet');
}

const drain = (w: World): GameEvent[] => w.events.splice(0);

describe('enemies', () => {
  it.each(KINDS)('%s stays finite and inside the arena for 60s, plain and affixed', (kind) => {
    for (const affixes of [[], [...AFFIXES]] as Affix[][]) {
      const w = makeWorld({ depth: 12 });
      const { api } = makeApi();
      layoutObstacles(w);
      for (const [x, y] of [[60, 60], [1220, 740], [640, 60]] as const) api.spawnEnemy(w, kind, x, y, { affixes, elite: affixes.length > 0 });
      for (let i = 0; i < 60 / DT; i++) {
        step(w, api);
        expectSane(w);
      }
    }
  });

  it('every kind has codex text', () => {
    for (const info of Object.values(ENEMY_INFO)) expect(info.hint.length).toBeGreaterThan(10);
  });

  it('warns before every ranged attack', () => {
    for (const kind of ['croupier', 'roulette', 'collector', 'ante'] as const) {
      const w = makeWorld();
      const { api } = makeApi();
      api.spawnEnemy(w, kind, 100, 100);
      let warnedAt = -1;
      let firedAt = -1;
      for (let i = 0; i < 30 / DT && firedAt < 0; i++) {
        step(w, api);
        if (warnedAt < 0 && drain(w).some((e) => e.t === 'telegraph')) warnedAt = w.time;
        if (w.bullets.length > 0) firedAt = w.time;
      }
      expect(warnedAt, kind).toBeGreaterThan(0);
      expect(firedAt - warnedAt, kind).toBeGreaterThanOrEqual(0.55);
    }
  });

  it('cutpurse steals instead of hurting, pays back double, and can escape', () => {
    const w = makeWorld();
    const { api } = makeApi();
    const rob = (): Enemy => {
      const e = api.spawnEnemy(w, 'cutpurse', w.player.x, w.player.y, { spawnT: 0 });
      enemies.update(w, api, e, DT);
      return e;
    };
    const thief = rob();
    expect(enemies.contactDamage(thief)).toBe(0);
    expect(thief.state).toBe('flee');
    expect(w.goldEarned).toBe(-10);
    expect(thief.gold).toBe(10);
    api.damageEnemy(w, thief, 1e9);
    expect(thief.gold, 'the core drops this as coins').toBe(20);

    w.enemies = [];
    const runner = rob();
    for (let i = 0; i < 20 / DT && !runner.dead; i++) step(w, api);
    expect(runner.dead).toBe(true);
    expect(w.goldEarned).toBe(-20);
  });

  it('cooler blocks the draw only nearby, and shills never leave stale shields', () => {
    const w = makeWorld();
    const { api } = makeApi();
    const cooler = api.spawnEnemy(w, 'cooler', 600, 400, { spawnT: 0 });
    enemies.update(w, api, cooler, DT);
    expect(w.hand.drawBlocked).toBe(true);
    w.hand.drawBlocked = false;
    cooler.x = 40;
    enemies.update(w, api, cooler, DT);
    expect(w.hand.drawBlocked).toBe(false);

    const shill = api.spawnEnemy(w, 'shill', 200, 200, { spawnT: 0 });
    const chip = api.spawnEnemy(w, 'chip', 220, 200, { spawnT: 0 });
    enemies.update(w, api, shill, DT);
    expect(chip.shielded).toBe(true);
    api.damageEnemy(w, shill, 1e9);
    expect(chip.shielded).toBe(false);
  });

  it('splitting, ante and volatile act on death', () => {
    const w = makeWorld();
    const { api, log } = makeApi();
    director.start(w, api);
    const stack = api.spawnEnemy(w, 'ante', 200, 200, { affixes: ['splitting', 'volatile'], elite: true, spawnT: 0 });
    api.damageEnemy(w, stack, 1e9);
    expect(w.enemies.filter((e) => e.kind === 'chip' && !e.dead)).toHaveLength(7);
    expect(log.blasts).toBe(0);
    for (let i = 0; i < 1 / DT; i++) director.update(w, api, DT);
    expect(log.blasts).toBe(1);
  });
});

describe('director', () => {
  const rooms = [1, 2, 3].flatMap((act) => (['fight', 'elite', 'boss'] as const).map((kind) => ({ kind, act: act as 1 | 2 | 3 })));

  it.each(rooms)('act $act $kind room is won once everything dies, with fair spawns', ({ kind, act }) => {
    const w = makeWorld({ kind, act, depth: (act - 1) * 7 + (kind === 'boss' ? 7 : 4) });
    const { api, log } = makeApi();
    layoutObstacles(w);
    director.start(w, api);
    let won = false;
    let most = 0;
    for (let i = 0; i < 200 / DT && !won; i++) {
      step(w, api);
      if (i % 90 === 0) for (const e of [...w.enemies]) if (e.spawnT <= 0) api.damageEnemy(w, e, e.boss ? e.maxHp / 8 : 1e9);
      most = Math.max(most, w.enemies.length);
      won = director.update(w, api, DT);
    }
    expect(won).toBe(true);
    expect(w.enemies.filter((e) => !e.dead)).toHaveLength(0);
    expect(w.wave).toBe(w.waves);
    expect(w.rule).toBeNull();
    expect(most).toBeLessThanOrEqual(WAVES.maxAlive);
    expect(Math.min(...log.spawnDistances)).toBeGreaterThanOrEqual(AI.spawnClear);
  });

  it('the first room holds only chips and dice', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 20; seed++) {
      const w = makeWorld({ depth: 1, seed });
      const { api } = makeApi();
      director.start(w, api);
      for (let i = 0; i < 90 / DT; i++) {
        director.update(w, api, DT);
        for (const e of w.enemies) seen.add(e.kind);
      }
    }
    expect([...seen].sort()).toEqual(['chip', 'die']);
  });
});

describe('bosses', () => {
  const bosses: { kind: BossKind; act: 1 | 2 | 3; phases: number[]; patterns: number }[] = [
    { kind: 'dealer', act: 1, phases: [2, 3], patterns: 5 },
    { kind: 'snakeEyes', act: 2, phases: [2, 3], patterns: 7 },
    { kind: 'house', act: 3, phases: [2, 3], patterns: 7 },
  ];

  it.each(bosses)('$kind passes through every phase and pattern', ({ kind, act, phases, patterns }) => {
    const seenPhases = new Set<number>();
    const seenPatterns = new Set<string>();
    for (let seed = 1; seed <= 3; seed++) {
      const w = makeWorld({ kind: 'boss', act, seed });
      const { api } = makeApi();
      director.start(w, api);
      expect(drain(w).some((e) => e.t === 'bossIntro')).toBe(true);
      const perSecond = w.enemies[0]!.maxHp / 45;
      for (let i = 0; i < 200 / DT; i++) {
        step(w, api);
        // Focus one die first so that the survivor's enrage is exercised too.
        const boss = w.enemies.find((e) => e.boss);
        if (boss && boss.spawnT <= 0) api.damageEnemy(w, boss, perSecond * DT * (i % 2 ? 1 : 0.9));
        for (const ev of drain(w)) {
          if (ev.t === 'bossPhase') seenPhases.add(ev.phase);
          if (ev.t === 'telegraph' && ev.kind.startsWith(`${kind}:`)) seenPatterns.add(ev.kind);
        }
        for (const e of w.enemies) if (e.boss && e.state === 'windup' && e.stateLen < 0.6) throw new Error(`short telegraph ${e.stateLen}`);
        expectSane(w);
        if (director.update(w, api, DT)) break;
      }
      expect(w.enemies.filter((e) => e.boss && !e.dead)).toHaveLength(0);
    }
    expect([...seenPhases].sort()).toEqual(phases);
    expect(seenPatterns.size).toBeGreaterThanOrEqual(patterns);
  });

  it('house rules are announced and always lapse', () => {
    const w = makeWorld({ kind: 'boss', act: 3 });
    const { api } = makeApi();
    director.start(w, api);
    let since = -1;
    let set = 0;
    let lapsed = 0;
    for (let i = 0; i < 120 / DT; i++) {
      step(w, api);
      director.update(w, api, DT);
      for (const ev of drain(w)) {
        if (ev.t !== 'rule') continue;
        if (ev.rule) {
          set++;
          since = w.time;
        } else {
          lapsed++;
          since = -1;
        }
      }
      if (since >= 0) expect(w.time - since).toBeLessThan(10.1);
    }
    expect(set).toBeGreaterThan(2);
    expect(set - lapsed).toBeLessThanOrEqual(1);
    api.damageEnemy(w, w.enemies.find((e) => e.boss)!, 1e9);
    expect(w.rule).toBeNull();
  });
});
