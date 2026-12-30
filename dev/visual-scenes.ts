// Visual review harness: play-size worlds per ?scene=&act=. Frames advance on demand via window.vis. Not part of the game build.
import { createRenderer } from '../src/render';
import { newRun } from '../src/run/run';
import { loadMeta } from '../src/run/save';
import type { BossKind, Bullet, Card, Effect, Enemy, EnemyKind, GameEvent, HandType, Settings, SidearmId, Suit, World } from '../src/shared/types';
import { createWorld, step } from '../src/sim/combat';
import { objectiveFor } from '../src/sim/director';
import { BOSS, OBJECTIVES } from '../src/sim/enemyConfig';

const params = new URLSearchParams(location.search);
const scene = params.get('scene') ?? 'grid';

let nextId = 1;
let seed = 5;
const rand = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;

const RADII: Record<EnemyKind | BossKind, number> = {
  chip: 13, die: 16, croupier: 18, cherry: 16, bouncer: 28, cutpurse: 14, shark: 17, roulette: 24, ante: 23, shill: 17,
  collector: 16, cooler: 20, usher: 17, pitboss: 23, dealer: 46, pilot: 46, snakeEyes: 40, bookmaker: 44, house: 64, founder: 52,
};
const KINDS: EnemyKind[] = ['chip', 'die', 'croupier', 'cherry', 'bouncer', 'cutpurse', 'shark', 'roulette', 'shill', 'collector', 'ante', 'cooler', 'usher', 'pitboss'];

function enemy(kind: EnemyKind | BossKind, x: number, y: number, o: Partial<Enemy> = {}): Enemy {
  const boss = ['dealer', 'pilot', 'snakeEyes', 'bookmaker', 'house'].includes(kind);
  return {
    id: nextId++, kind, boss, affixes: [], elite: false, x, y, vx: 0, vy: 0, r: Math.round(RADII[kind] * (o.elite ? 1.3 : 1)),
    hp: 100, maxHp: 100, spawnT: 0, state: 'chase', stateT: 0, stateLen: 0, angle: 0, flash: 0, burn: 0, slow: 0,
    shielded: false, gold: 0, data: { face: 1 + (nextId % 6) }, dead: false, ...o,
  };
}
const bullet = (x: number, y: number, a: number, kind: Bullet['kind'] = 'pellet', speed = 170): Bullet => ({
  id: nextId++, x, y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, r: kind === 'card' || kind === 'slug' ? 9 : 7,
  kind, life: 5, angle: a, spin: 0, damage: 1, dead: false,
});
const effect = (kind: Effect['kind'], x: number, y: number, o: Partial<Effect> = {}): Effect => ({
  id: nextId++, kind, x, y, t: 0.2, dur: 1, r: 80, angle: 0, len: 0, damage: 1, crit: false, knockback: 0,
  burn: false, suit: null, hit: [], data: {}, dead: false, ...o,
});
const card = (rank: Card['rank'], suit: Suit): Card => ({ id: nextId++, rank, suit, foil: null });

function world(act: 1 | 2 | 3 = 1): World {
  return {
    run: { act, gold: 50 } as World['run'],
    status: 'fighting', time: 3.2, realTime: 3.2, timeScale: 1, burst: 0, hitstop: 0,
    arena: { w: 1280, h: 800 }, kind: 'fight', depth: 3, obstacles: [],
    player: {
      x: 640, y: 430, vx: 90, vy: 20, r: 13, aim: -0.3, hp: 5, maxHp: 6, invuln: 0, dashT: 0, dashX: 0, dashY: 0,
      dashCharges: 2, dashTimer: 0, gunTimer: 0, blood: 0,
      stats: {
        moveSpeed: 270, handSize: 7, drawInterval: 0.55, discards: 3, dashCharges: 2, dashRecharge: 2.4, gunDamage: 5,
        gunInterval: 0.34, idleTime: 0.04, pickupRadius: 80, damageMult: 1, goldMult: 1, critMult: 2, areaMult: 1,
      },
    },
    hand: { cards: [], order: null, dealt: [], selected: [], draw: [], discard: [], returning: [], drawTimer: 0, drawBlocked: false, discardsLeft: 3, discardKills: 0, preview: null },
    enemies: [], bullets: [], shots: [], effects: [], pickups: [], wave: 1, waves: 3, director: {}, rule: null, rng: 1,
    nextId: 1000, kills: 0, goldEarned: 0, events: [],
  };
}

function preview(w: World, type: HandType): void {
  w.hand.preview = { type, scoring: [], chips: 10, mult: 2, damage: 20, hit: 14, critHit: 28, critChance: 0, area: 1, knockback: 1, burn: false, gold: 0, blood: 0, shattered: [] };
}

function obstacles(w: World): void {
  w.obstacles = [[300, 240, 36, 1], [980, 560, 44, 0.5], [960, 200, 30, 0.2]].map(([x, y, r, f]) => ({
    id: nextId++, x, y, r, hp: f * 30, maxHp: 30, dead: false,
  }));
}

function crowd(w: World, n: number, bullets: number): void {
  const p = w.player;
  for (let i = 0; i < n; i++) {
    const a = rand() * Math.PI * 2, d = 75 + Math.sqrt(rand()) * 520;
    const roll = rand();
    const kind = roll < 0.42 ? 'chip' : KINDS[1 + Math.floor(rand() * 11)];
    const x = Math.max(40, Math.min(1240, p.x + Math.cos(a) * d * 1.2));
    const y = Math.max(50, Math.min(750, p.y + Math.sin(a) * d * 0.7));
    w.enemies.push(enemy(kind, x, y, { vx: (p.x - x) * 0.2, vy: (p.y - y) * 0.2, angle: Math.atan2(p.y - y, p.x - x), hp: rand() < 0.3 ? 40 : 100 }));
  }
  for (let i = 0; i < bullets; i++) {
    const a = rand() * Math.PI * 2, d = 45 + Math.sqrt(rand()) * 480;
    const k = rand();
    w.bullets.push(bullet(p.x + Math.cos(a) * d * 1.25, p.y + Math.sin(a) * d * 0.75, a + Math.PI + (rand() - 0.5), k < 0.6 ? 'pellet' : k < 0.8 ? 'card' : k < 0.95 ? 'shard' : 'slug'));
  }
}


const act = (Number(params.get('act') ?? 1) || 1) as 1 | 2 | 3;

function calm(w: World): void {
  obstacles(w);
  const p = w.player;
  ([['chip', -260, -90], ['chip', -300, -40], ['die', 280, -120], ['croupier', 330, 130], ['bouncer', -180, 190]] as const).forEach(([k, dx, dy]) =>
    w.enemies.push(enemy(k, p.x + dx, p.y + dy, { vx: -dx * 0.2, vy: -dy * 0.2, angle: Math.atan2(-dy, -dx) })));
  w.bullets.push(bullet(p.x + 190, p.y + 70, Math.PI + 0.3, 'card'), bullet(p.x + 230, p.y - 85, Math.PI - 0.35, 'pellet'));
  preview(w, 'pair');
}

/** Forty enemies, sixty-four bullets: the readability stress case. */
function packed(w: World): void {
  obstacles(w);
  crowd(w, 40, 64);
  preview(w, 'three');
}

interface Built { w: World; fx?(w: World, frame: number): GameEvent[]; step?(w: World, dt: number): void; /** Run by the real sim, which moves everything itself. */ live?: boolean }

const move = (w: World, dt: number): void => {
  const s = w.timeScale;
  w.time += dt * s;
  for (const b of w.bullets) { b.x += b.vx * dt * s; b.y += b.vy * dt * s; }
  for (const e of w.effects) {
    e.t = Math.min(e.dur * 0.98, e.t + dt * s);
    if (e.kind === 'nova') { const k = Math.min(1, e.t / e.dur); e.r = (e.data.maxR ?? 250) * k * (2 - k); }
    if (e.kind === 'sweep') e.angle += dt * s * 5;
  }
};

const big = (type: HandType, suit: Suit, make: (w: World) => Effect[], angle: number): Built => {
  const w = world(act);
  w.player.aim = angle;
  crowd(w, 26, type === 'royal' ? 30 : 22);
  preview(w, type);
  return {
    w,
    fx: (wd, f) => {
      if (f !== 45) return [];
      wd.effects.push(...make(wd));
      if (type === 'royal') wd.bullets = [];
      return [...hits(wd, type === 'royal' ? 26 : 9, type === 'royal' ? 14000 : type === 'straightFlush' ? 2200 : 640), handPlayed(type, suit, wd, angle)];
    },
  };
};

/**
 * A real room run by the real sim: ?scene=sim&kind=boss|fight&act=&alt=1&gun=&still=N. The player circles, cannot be
 * hurt, and from frame N stands still so the table stops.
 */
function live(): Built {
  if (params.has('alt')) {
    (BOSS as { alternates: boolean }).alternates = true;
    (BOSS.alternate as { chance: number }).chance = 1;
  }
  const meta = loadMeta({ getItem: () => null, setItem: () => {}, removeItem: () => {} });
  const run = newRun({ character: 'gunslinger', stake: 0, seed: params.get('seed') ?? 'view', daily: false, meta });
  run.sidearm = (params.get('gun') ?? 'peacemaker') as SidearmId;
  run.act = act;
  const obj = params.get('obj');
  const node = run.map.nodes.find((n) => n.kind === (params.get('kind') ?? 'fight') && (!obj || n.row >= OBJECTIVES.fromRow))!;
  for (let i = 0; obj && objectiveFor(run, node) !== obj; i++) run.seed = `view~${i}`;
  run.nodeId = node.id;
  const w = createWorld(run, node);
  const still = Number(params.get('still') ?? Infinity);
  return {
    w,
    live: true,
    fx: (wd, f) => {
      const moving = f < still && !(window as { halt?: boolean }).halt;
      const foe = wd.enemies.find((e) => e.boss && !e.dead) ?? wd.enemies.find((e) => !e.dead);
      wd.player.invuln = Math.max(wd.player.invuln, 0.01);
      step(wd, {
        moveX: moving ? Math.cos(f / 50) : 0, moveY: moving ? Math.sin(f / 50) * 0.7 : 0,
        aimX: foe?.x ?? 640, aimY: foe?.y ?? 0, dash: false, toggle: [], best: false, clear: false, play: false, discard: false, sort: null,
      }, 1 / 60);
      wd.player.hp = wd.player.maxHp;
      const events = wd.events.splice(0);
      for (const e of events) if (e.t === 'telegraph' && e.kind.includes(':')) Object.assign(window, { pattern: e.kind });
      return events;
    },
  };
}

const build: Record<string, () => Built> = {
  sim: live,
  calm() { const w = world(act); calm(w); return { w }; },
  calmstop() { const w = world(act); calm(w); w.timeScale = 0.04; w.player.vx = 0; w.player.vy = 0; return { w }; },
  crowd() { const w = world(act); packed(w); return { w }; },
  stop() { const w = world(act); packed(w); w.timeScale = 0.04; w.player.vx = 0; w.player.vy = 0; return { w }; },
  // Wind-ups and the release that follows, starting at frame 45 (about 0.6 s of wind-up).
  windup() {
    const w = world(act); const p = w.player;
    const list = (['die', 'bouncer', 'shark', 'croupier'] as const).map((k, i) => {
      const x = p.x + (i % 2 ? 220 : -220), y = p.y + (i < 2 ? -130 : 130);
      return enemy(k, x, y, { state: 'windup', stateLen: 0.6, stateT: 0.6, angle: Math.atan2(p.y - y, p.x - x) });
    });
    w.enemies.push(...list);
    return {
      w,
      fx: (_w, f) => {
        for (const e of list) {
          if (f <= 45) continue;
          e.stateT = Math.max(0, e.stateT - 1 / 60);
          if (e.stateT > 0) continue;
          e.state = e.kind === 'shark' ? 'lunge' : e.kind === 'croupier' ? 'fire' : 'dash';
          e.x += Math.cos(e.angle) * 5; e.y += Math.sin(e.angle) * 5;
        }
        return [];
      },
    };
  },
  death() {
    const w = world(act); calm(w);
    return {
      w,
      fx: (wd, f) => {
        if (f !== 45) return [];
        wd.status = 'dead';
        return [{ t: 'playerDied' } as GameEvent];
      },
    };
  },
  straight: () => big('straight', 'S', (w) => [effect('beam', w.player.x, w.player.y, { angle: -0.42, len: 1500, r: 22, t: 0, dur: 0.28, suit: 'S' })], -0.42),
  flush: () => big('flush', 'H', (w) => [effect('nova', w.player.x, w.player.y, { r: 1, t: 0, dur: 0.45, suit: 'H', data: { maxR: 290 } })], -0.3),
  four: () => big('four', 'D', (w) => [0, 1, 2, 3].map((i) => effect('meteor', w.player.x + 240 + (i ? Math.cos(i * 2.1) * 80 : 0), w.player.y - 60 + (i ? Math.sin(i * 2.1) * 80 : 0), { r: 82, t: 0, dur: 0.55 + i * 0.16, suit: 'D' })), -0.3),
  sflush: () => big('straightFlush', 'C', (w) => [effect('sweep', w.player.x, w.player.y, { angle: -0.8, len: 1500, r: 20, t: 0, dur: 2.5, suit: 'C' })], -0.3),
  royal: () => big('royal', 'S', (w) => [effect('nova', w.player.x, w.player.y, { r: 1, t: 0, dur: 0.6, suit: 'S', data: { maxR: 1600, royal: 1 } })], -0.3),
  dealer() {
    const w = world(1); w.player.y = 560; w.player.aim = -1.57; obstacles(w);
    w.enemies.push(enemy('dealer', 640, 250, { state: 'windup', stateLen: 1, stateT: 0.4, angle: Math.PI / 2, hp: 70 }));
    for (let i = 0; i < 26; i++) w.bullets.push(bullet(640 + Math.cos(i * 0.242) * 190, 250 + Math.sin(i * 0.242) * 190, i * 0.242, 'card', 140));
    preview(w, 'straight');
    return { w, fx: (_w, f) => (f === 2 ? [{ t: 'telegraph', x: 640, y: 250, kind: 'dealer:fan' }] : []) };
  },
  snake() {
    const w = world(2); obstacles(w);
    const a = enemy('snakeEyes', 430, 300, { state: 'windup', stateLen: 1, stateT: 0.45, angle: 0.5, data: { face: 1, partner: 0 } });
    const b = enemy('snakeEyes', 850, 300, { state: 'fire', angle: 2.4, data: { face: 5, partner: a.id } });
    a.data.partner = b.id;
    w.enemies.push(a, b);
    for (let i = 0; i < 44; i++) w.bullets.push(bullet(850 + Math.cos(i * 0.6) * (60 + i * 6), 300 + Math.sin(i * 0.6) * (60 + i * 6), i * 0.6, i % 2 ? 'shard' : 'pellet'));
    w.player.aim = -1.9;
    return { w };
  },
  house() {
    const w = world(3); w.player.y = 640; w.player.aim = -1.4;
    w.enemies.push(enemy('house', 640, 260, { state: 'fire', hp: 25, angle: 1.57 }));
    for (let i = 0; i < 4; i++) w.enemies.push(enemy('chip', 380 + i * 170, 520 + (i % 2) * 40));
    for (let i = 0; i < 68; i++) { const arm = i % 4, k = Math.floor(i / 4); const an = (arm / 4) * Math.PI * 2 + k * 0.17; w.bullets.push(bullet(640 + Math.cos(an) * (100 + k * 24), 260 + Math.sin(an) * (100 + k * 24), an)); }
    return { w };
  },
};

function hits(w: World, n: number, damage = 240): GameEvent[] {
  return w.enemies.slice(0, n).map((e, i) => ({ t: 'hit', x: e.x, y: e.y, damage: damage * (1 + i), crit: i % 4 === 0, enemyId: e.id, suit: 'S' }));
}
function handPlayed(type: HandType, suit: Suit, w: World, angle: number): GameEvent {
  const scoring = [card(10, suit), card(11, suit), card(12, suit), card(13, suit), card(14, suit)];
  return { t: 'handPlayed', x: w.player.x, y: w.player.y, angle, score: { type, scoring, chips: 100, mult: 8, damage: 800, hit: 560, critHit: 1120, critChance: 0, area: 1, knockback: 1, burn: false, gold: 0, blood: 0, shattered: [] } };
}

const settings: Settings = { master: 1, music: 1, sfx: 1, shake: 0, reducedMotion: false, bigSuits: false, damageNumbers: true, autoSort: 'rank' };

async function main(): Promise<void> {
  const host = document.getElementById('stage')!;
  const renderer = await createRenderer(host, settings);
  const s = (build[scene] ?? build.calm)();
  renderer.setWorld(s.w);
  let f = 0;
  const missed: GameEvent[] = [];
  const one = (): void => {
    f++;
    s.w.realTime += 1 / 60;
    if (!s.live) move(s.w, f < 30 ? 0 : 1 / 60);
    // Wind-ups begun while skipping are still announced, so the renderer knows what each one is.
    const ev = [...missed.splice(0), ...(s.fx?.(s.w, f) ?? [])];
    renderer.frame(s.w, ev, 1 / 60);
  };
  // Frames advance only when the capture script asks, so each shot lands on a known phase.
  const run = (n: number): Promise<void> => new Promise((done) => {
    let left = n;
    const tick = (): void => { one(); if (--left > 0) requestAnimationFrame(tick); else done(); };
    requestAnimationFrame(tick);
  });
  await run(44);
  // Plays on without drawing, to get to a later moment of a live room quickly.
  const skip = (): void => { f++; s.w.realTime += 1 / 60; missed.push(...(s.fx?.(s.w, f) ?? []).filter((e) => e.t === 'telegraph')); };
  Object.assign(window, { vis: { run, skip, renderer, world: s.w }, ready: true });
}

void main();
