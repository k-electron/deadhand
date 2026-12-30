// Renderer harness: hand-made worlds, one per ?scene=. Not part of the game build.
import { createRenderer } from '../src/render';
import type { Affix, BossKind, Bullet, Card, Effect, Enemy, EnemyKind, GameEvent, HandType, Settings, Shot, Suit, World } from '../src/shared/types';

const params = new URLSearchParams(location.search);
const scene = params.get('scene') ?? 'grid';
const live = params.has('live');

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
const shot = (kind: Shot['kind'], x: number, y: number, a: number, suit: Suit | null, r = 8): Shot => ({
  id: nextId++, x, y, vx: Math.cos(a) * 500, vy: Math.sin(a) * 500, r, kind, suit, damage: 10, crit: false,
  pierce: 0, bounces: 0, knockback: 0, burn: false, life: 1, angle: a, hit: [], targetId: null, dead: false,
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

interface Scene { w: World | null; events?(frame: number): GameEvent[]; frames?: number; step?(w: World, frame: number): void }

const scenes: Record<string, () => Scene> = {
  grid() {
    const w = world();
    w.player.x = 640; w.player.y = 520; w.player.vx = 0; w.player.vy = 0;
    KINDS.forEach((k, i) => w.enemies.push(enemy(k, 340 + (i % 4) * 200, 140 + Math.floor(i / 4) * 130, { angle: 0.3 })));
    return { w };
  },
  elites() {
    const w = world(2);
    const all: Affix[] = ['swift', 'armoured', 'splitting', 'vampiric', 'volatile'];
    KINDS.forEach((k, i) => w.enemies.push(enemy(k, 340 + (i % 4) * 200, 170 + Math.floor(i / 4) * 180, {
      elite: true, affixes: [all[i % 5], all[(i + 2) % 5]], hp: 60, angle: 2.8, flash: i === 5 ? 1 : 0, burn: i === 6 ? 2 : 0, slow: i === 9 ? 1 : 0,
    })));
    obstacles(w);
    w.pickups = (['gold', 'heart', 'card'] as const).map((kind, i) => ({ id: nextId++, kind, x: 560 + i * 80, y: 690, vx: 0, vy: 0, value: 1, life: 20, dead: false }));
    return { w };
  },
  crowd() {
    const w = world();
    obstacles(w);
    crowd(w, 60, 110);
    preview(w, 'three');
    for (let i = 0; i < 6; i++) w.shots.push(shot('gun', 690 + i * 50, 414 - i * 15, -0.3, null, 4));
    return { w };
  },
  slow() {
    const s = scenes.crowd();
    s.w!.timeScale = 0.04;
    s.w!.player.vx = 0; s.w!.player.vy = 0;
    return s;
  },
  telegraphs() {
    const w = world();
    const p = w.player;
    const at = (kind: EnemyKind, x: number, y: number, state: string, done: number, o: Partial<Enemy> = {}): Enemy => {
      const e = enemy(kind, x, y, { state, stateLen: 1, stateT: 1 - done, angle: Math.atan2(p.y - y, p.x - x), ...o });
      w.enemies.push(e);
      return e;
    };
    at('die', 220, 180, 'windup', 0.6);
    at('bouncer', 1080, 600, 'windup', 0.4);
    at('shark', 300, 620, 'windup', 0.75);
    at('collector', 1100, 140, 'aim', 0.5);
    at('collector', 640, 90, 'aim', 0.9);
    at('cherry', 790, 510, 'windup', 0.7);
    at('croupier', 860, 270, 'windup', 0.5);
    at('roulette', 190, 420, 'windup', 0.6, { angle: 0.4 });
    at('ante', 620, 660, 'windup', 0.6);
    at('cooler', 380, 300, 'idle', 0, { data: { aura: 190 } });
    const shill = at('shill', 990, 400, 'shield', 0, { data: { aura: 170 } });
    at('chip', 1070, 340, 'chase', 0, { shielded: true, data: { shieldBy: shill.id } });
    at('die', 930, 470, 'chase', 0, { shielded: true, data: { shieldBy: shill.id, face: 5 } });
    at('chip', 500, 530, 'spawn', 0, { spawnT: 0.4 });
    preview(w, 'four');
    w.hand.drawBlocked = true;
    return { w, events: (f) => (f === 40 ? [{ t: 'telegraph', x: 760, y: 190, kind: 'volatile' }] : []), frames: 41, step: (wd) => { wd.time += 0.3; } };
  },
  dealer() {
    const w = world(1);
    w.player.y = 560;
    const boss = enemy('dealer', 640, 250, { state: 'windup', stateLen: 1, stateT: 0.4, angle: Math.PI / 2, hp: 70 });
    w.enemies.push(boss);
    for (let i = 0; i < 26; i++) w.bullets.push(bullet(640 + Math.cos(i * 0.242) * 190, 250 + Math.sin(i * 0.242) * 190, i * 0.242, 'card', 140));
    preview(w, 'straight');
    w.player.aim = -1.57;
    return { w, events: (f) => (f === 1 ? [{ t: 'telegraph', x: 640, y: 250, kind: 'dealer:fan' }] : []) };
  },
  snake() {
    const w = world(2);
    const a = enemy('snakeEyes', 430, 300, { state: 'windup', stateLen: 1, stateT: 0.45, angle: 0.5, data: { face: 1, partner: 0 } });
    const b = enemy('snakeEyes', 850, 300, { state: 'fire', angle: 2.4, data: { face: 5, partner: a.id } });
    a.data.partner = b.id;
    w.enemies.push(a, b);
    for (let i = 0; i < 44; i++) w.bullets.push(bullet(850 + Math.cos(i * 0.6) * (60 + i * 6), 300 + Math.sin(i * 0.6) * (60 + i * 6), i * 0.6, i % 2 ? 'shard' : 'pellet'));
    w.player.aim = -1.9;
    return { w, events: (f) => (f === 1 ? [{ t: 'telegraph', x: 430, y: 300, kind: 'snakeEyes:dash' }] : []) };
  },
  house() {
    const w = world(3);
    w.player.y = 640;
    w.player.aim = -1.4;
    w.enemies.push(enemy('house', 640, 260, { state: 'fire', hp: 25, angle: 1.57 }));
    for (let i = 0; i < 4; i++) w.enemies.push(enemy('chip', 380 + i * 170, 520 + (i % 2) * 40));
    for (let i = 0; i < 68; i++) {
      const arm = i % 4, k = Math.floor(i / 4);
      const a = (arm / 4) * Math.PI * 2 + k * 0.17;
      w.bullets.push(bullet(640 + Math.cos(a) * (100 + k * 24), 260 + Math.sin(a) * (100 + k * 24), a));
    }
    for (let y = 20; y < 800; y += 34) if (Math.abs(y - 610) > 85) w.bullets.push(bullet(60, y, 0, 'shard'));
    return { w };
  },
  shots() {
    const w = world(2);
    w.player.x = 250; w.player.y = 400; w.player.aim = 0;
    const suits: Suit[] = ['S', 'H', 'D', 'C'];
    const kinds: Shot['kind'][] = ['gun', 'card', 'homing', 'ricochet', 'pellet', 'turret', 'extra'];
    kinds.forEach((k, i) => suits.forEach((s, j) => w.shots.push(shot(k, 380 + j * 110, 120 + i * 70, 0, s, k === 'gun' ? 4 : k === 'pellet' ? 6 : 9))));
    w.effects.push(
      effect('turret', 900, 160, { angle: 2.6, t: 2, dur: 8 }),
      effect('meteor', 1060, 320, { r: 82, t: 0.45, dur: 0.55 }),
      effect('meteor', 920, 390, { r: 82, t: 0.1, dur: 0.7, suit: 'D' }),
      effect('burnZone', 900, 620, { r: 80, dur: 4 }),
      effect('decoy', 1110, 560, { dur: 6 }),
    );
    bulletRow(w);
    return { w };
  },
  beam() {
    const w = world();
    w.player.x = 200; w.player.y = 620; w.player.aim = -0.42;
    crowd(w, 24, 30);
    w.effects.push(effect('beam', 200, 620, { angle: -0.42, len: 1500, r: 22, t: 0.08, dur: 0.28, suit: 'S' }));
    preview(w, 'straight');
    return { w, events: (f) => (f === 52 ? [...hits(w, 8), handPlayed('straight', 'S', w, -0.42)] : []), frames: 60 };
  },
  nova() {
    const w = world();
    crowd(w, 34, 40);
    w.effects.push(effect('nova', 640, 430, { r: 215, t: 0.25, dur: 0.45, suit: 'H', data: { maxR: 250 } }));
    return { w, events: (f) => (f === 48 ? [...hits(w, 14), handPlayed('flush', 'H', w, -0.3)] : []), frames: 58 };
  },
  blackhole() {
    const w = world(3);
    crowd(w, 30, 30);
    w.effects.push(effect('blackhole', 850, 350, { r: 300, t: 1, dur: 2.2, suit: 'S' }));
    w.effects.push(effect('sweep', 640, 430, { angle: 2.5, len: 1500, r: 20, t: 0.6, dur: 2.5, suit: 'C' }));
    return { w };
  },
  royal() {
    const w = world();
    crowd(w, 30, 0);
    w.effects.push(effect('nova', 640, 430, { r: 420, t: 0.14, dur: 0.6, suit: 'S', data: { maxR: 1600, royal: 1 } }));
    return { w, events: (f) => (f === 40 ? [...hits(w, 30, 14000), handPlayed('royal', 'S', w, -0.3)] : []), frames: 50 };
  },
  kills() {
    const w = world();
    obstacles(w);
    KINDS.forEach((k, i) => w.enemies.push(enemy(k, 400 + (i % 4) * 160, 260 + Math.floor(i / 4) * 160, { elite: i === 4 })));
    return {
      w,
      events: (f) => {
        if (f !== 40) return [];
        const out: GameEvent[] = [];
        for (const e of w.enemies) {
          out.push({ t: 'hit', x: e.x, y: e.y, damage: e.id % 3 === 0 ? 1_240_000 : e.id % 2 ? 12400 : 38, crit: e.id % 4 === 0, enemyId: e.id, suit: 'H' });
          out.push({ t: 'kill', x: e.x, y: e.y, kind: e.kind, elite: e.elite, boss: false });
        }
        w.enemies = [];
        return out;
      },
      frames: 55,
    };
  },
  dash() {
    const w = world();
    w.player.dashT = 0.1; w.player.vx = 900; w.player.vy = -200;
    preview(w, 'flush');
    crowd(w, 12, 20);
    return { w, frames: 30, step: (wd) => { wd.player.x += 9; wd.player.y -= 2; } };
  },
  idle: () => ({ w: null }),
  perf() {
    const w = world();
    obstacles(w);
    crowd(w, 90, 400);
    w.effects.push(effect('nova', 640, 430, { r: 180, data: { maxR: 250 } }));
    return {
      w,
      events: (f) => (f % 6 === 0 ? [...hits(w, 6), { t: 'explosion', x: 200 + rand() * 900, y: 150 + rand() * 500, r: 90, hostile: false } as const] : []),
      step: (wd, f) => {
        wd.time += 1 / 60;
        wd.timeScale = (f % 240) < 120 ? 1 : 0.04;
        for (const b of wd.bullets) { b.x = (b.x + b.vx / 60 + 1280) % 1280; b.y = (b.y + b.vy / 60 + 800) % 800; }
        for (const e of wd.enemies) { e.x += Math.sin(f / 30 + e.id) * 0.8; e.y += Math.cos(f / 25 + e.id) * 0.6; }
      },
    };
  },
};

function bulletRow(w: World): void {
  (['pellet', 'card', 'shard', 'slug'] as const).forEach((k, i) => w.bullets.push(bullet(420 + i * 100, 650, 0, k)));
}

function hits(w: World, n: number, damage = 240): GameEvent[] {
  return w.enemies.slice(0, n).map((e, i) => ({ t: 'hit', x: e.x, y: e.y, damage: damage * (1 + i), crit: i % 4 === 0, enemyId: e.id, suit: 'S' }));
}

function handPlayed(type: HandType, suit: Suit, w: World, angle: number): GameEvent {
  const scoring = [card(10, suit), card(11, suit), card(12, suit), card(13, suit), card(14, suit)];
  return { t: 'handPlayed', x: w.player.x, y: w.player.y, angle, score: { type, scoring, chips: 100, mult: 8, damage: 800, hit: 560, critHit: 1120, critChance: 0, area: 1, knockback: 1, burn: false, gold: 0, blood: 0, shattered: [] } };
}

const settings: Settings = {
  master: 1, music: 1, sfx: 1, shake: 1, reducedMotion: params.has('calm'), bigSuits: false, damageNumbers: true, autoSort: 'rank',
};

async function main(): Promise<void> {
  const host = document.getElementById('stage')!;
  const renderer = await createRenderer(host, settings);
  const s = (scenes[scene] ?? scenes.grid)();
  renderer.setWorld(s.w);
  let f = 0;
  const times: number[] = [];
  const one = (): void => {
    f++;
    if (s.w) {
      s.step?.(s.w, f);
      s.w.realTime += 1 / 60;
    }
    const start = performance.now();
    renderer.frame(s.w, s.events?.(f) ?? [], 1 / 60);
    times.push(performance.now() - start);
  };
  Object.assign(window, { harness: { times, renderer } });
  if (live || scene === 'perf') {
    const loop = (): void => { one(); requestAnimationFrame(loop); };
    loop();
  } else {
    // One frame per animation frame, so a software GPU never builds up a backlog.
    const frames = s.frames ?? 60;
    const settle = (): void => {
      one();
      if (f < frames) requestAnimationFrame(settle);
      else Object.assign(window, { ready: true });
    };
    requestAnimationFrame(settle);
  }
}

void main();
