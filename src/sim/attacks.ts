// What each hand does, and how player projectiles and area effects behave afterwards.
import { chance, range } from '../shared/rng';
import type { Effect, Enemy, HandScore, Shot, Suit, World } from '../shared/types';
import type { CombatApi } from './api';
import { clampToArena, obstacleAt, segmentDistSq, type Grid } from './collide';
import { TUNING } from './config';
import { HAND_SPECS } from './hands';

const TAU = Math.PI * 2;
const near: Enemy[] = [];

const targetable = (e: Enemy): boolean => !e.dead && e.spawnT <= 0;

interface Blow { damage: number; knockback: number; burn: boolean; suit: Suit | null; crit?: boolean; source?: 'hand' | 'vice' }

/** Damages an enemy, pushing it away from (x, y). */
function strike(w: World, api: CombatApi, e: Enemy, x: number, y: number, b: Blow): void {
  const d = Math.hypot(e.x - x, e.y - y) || 1;
  api.damageEnemy(w, e, b.damage, {
    crit: b.crit, suit: b.suit, burn: b.burn, source: b.source ?? 'hand',
    kx: ((e.x - x) / d) * b.knockback, ky: ((e.y - y) / d) * b.knockback,
  });
}

/** A friendly blast: hits everything in radius now and leaves a short flash. */
export function detonate(w: World, api: CombatApi, x: number, y: number, r: number, blow: Blow): void {
  w.events.push({ t: 'explosion', x, y, r, hostile: false });
  api.spawnEffect(w, { kind: 'blast', x, y, r, dur: TUNING.attack.blastDur, suit: blow.suit });
  for (const e of api.enemiesInRadius(w, x, y, r)) strike(w, api, e, x, y, blow);
}

/** Launches the attack for a scored hand from the player toward where they aim. */
export function performHand(w: World, api: CombatApi, score: HandScore, aim: { x: number; y: number }): void {
  const p = w.player;
  const A = TUNING.attack;
  const crit = chance(w, score.critChance);
  const damage = score.damage * HAND_SPECS[score.type].scale * (crit ? p.stats.critMult : 1);
  const { area, burn } = score;
  const suit = (score.scoring.find((c) => c.foil !== 'wild') ?? score.scoring[0])?.suit ?? null;
  const angle = p.aim;
  const mx = p.x + Math.cos(angle) * A.muzzle;
  const my = p.y + Math.sin(angle) * A.muzzle;
  const target = { x: aim.x, y: aim.y };
  clampToArena(target, 0, w.arena);
  const common = { damage, crit, burn, suit };

  const shoot = (
    kind: Shot['kind'], off: number,
    o: { speed: number; radius: number; life: number; knockback: number; pierce?: number; bounces?: number },
  ): void => {
    api.spawnShot(w, {
      ...common, kind, x: mx, y: my, angle: angle + off, speed: o.speed, life: o.life, r: o.radius * area,
      knockback: o.knockback * score.knockback, pierce: o.pierce ?? 0, bounces: o.bounces ?? 0,
    });
  };
  const effect = (kind: Effect['kind'], x: number, y: number, dur: number, rest: Partial<Effect>): void => {
    api.spawnEffect(w, { ...common, kind, x, y, dur, ...rest });
  };

  switch (score.type) {
    case 'high':
      shoot('card', 0, A.high);
      break;
    case 'pair':
      for (const side of [-1, 1]) shoot('homing', side * A.pair.spread, A.pair);
      break;
    case 'twoPair':
      for (const k of [-1.5, -0.5, 0.5, 1.5]) shoot('ricochet', (k * A.twoPair.spread) / 1.5, A.twoPair);
      break;
    case 'three': {
      const s = A.three;
      for (let i = 0; i < s.pellets; i++) {
        const off = (i / (s.pellets - 1) - 0.5) * s.cone * area;
        shoot('pellet', off, { ...s, speed: s.speed * range(w, 0.85, 1.15) });
      }
      break;
    }
    case 'straight':
      effect('beam', p.x, p.y, A.straight.dur, {
        angle, len: Math.hypot(w.arena.w, w.arena.h), r: A.straight.halfWidth * area,
        knockback: A.straight.knockback * score.knockback,
      });
      break;
    case 'flush':
      effect('nova', p.x, p.y, A.flush.dur, {
        knockback: A.flush.knockback * score.knockback, data: { maxR: A.flush.radius * area, clears: 1 },
      });
      break;
    case 'fullHouse': {
      const s = A.fullHouse;
      const spot = { x: p.x + Math.cos(angle) * s.offset, y: p.y + Math.sin(angle) * s.offset };
      clampToArena(spot, p.r, w.arena);
      effect('turret', spot.x, spot.y, s.dur, {
        angle, r: p.r * area, knockback: s.knockback * score.knockback, data: { timer: 0, area },
      });
      break;
    }
    case 'four': {
      const s = A.four;
      for (let i = 0; i < s.count; i++) {
        // The first lands exactly on the aim point, the rest around it.
        const a = angle + (i * TAU) / (s.count - 1);
        const d = i === 0 ? 0 : s.scatter * area * range(w, 0.7, 1.2);
        effect('meteor', target.x + Math.cos(a) * d, target.y + Math.sin(a) * d, s.fall + i * s.stagger, {
          r: s.radius * area, knockback: s.knockback * score.knockback,
        });
      }
      break;
    }
    case 'straightFlush': {
      const s = A.straightFlush;
      // Start a little behind the aim so the first pass crosses it at once.
      effect('sweep', p.x, p.y, s.dur, {
        angle: angle - 0.5, len: Math.hypot(w.arena.w, w.arena.h), r: s.halfWidth * area,
        knockback: s.knockback * score.knockback,
      });
      break;
    }
    case 'royal': {
      const s = A.royal;
      for (const e of w.enemies.slice()) {
        if (targetable(e)) strike(w, api, e, p.x, p.y, { ...common, knockback: s.knockback * score.knockback });
      }
      api.clearBullets(w, p.x, p.y, Infinity);
      // Visual only: the damage has already landed.
      api.spawnEffect(w, { kind: 'nova', x: p.x, y: p.y, dur: s.dur, suit, data: { maxR: s.radius, royal: 1 } });
      break;
    }
    case 'five':
      effect('blackhole', target.x, target.y, A.five.dur, {
        r: A.five.radius * area, knockback: A.five.knockback * score.knockback, data: { tick: 0, area },
      });
      break;
  }
}

function updateHoming(w: World, api: CombatApi, s: Shot, dt: number): void {
  let target = s.targetId === null ? undefined : w.enemies.find((e) => e.id === s.targetId);
  if (!target || !targetable(target) || s.hit.includes(target.id)) {
    target = api.nearestEnemy(w, s.x, s.y, Infinity, s.hit) ?? undefined;
    s.targetId = target?.id ?? null;
  }
  if (!target) return;
  const speed = Math.hypot(s.vx, s.vy);
  const have = Math.atan2(s.vy, s.vx);
  let diff = Math.atan2(target.y - s.y, target.x - s.x) - have;
  diff = Math.atan2(Math.sin(diff), Math.cos(diff));
  const max = TUNING.attack.pair.turn * dt;
  const a = have + Math.max(-max, Math.min(max, diff));
  s.vx = Math.cos(a) * speed;
  s.vy = Math.sin(a) * speed;
}

/** Sends a ricochet card toward the next enemy; it is spent if there is none. */
function bounce(w: World, api: CombatApi, s: Shot): void {
  const next = api.nearestEnemy(w, s.x, s.y, TUNING.attack.twoPair.seek, s.hit);
  if (!next) { s.dead = true; return; }
  const speed = Math.hypot(s.vx, s.vy);
  const a = Math.atan2(next.y - s.y, next.x - s.x);
  s.vx = Math.cos(a) * speed;
  s.vy = Math.sin(a) * speed;
  s.angle = a;
  s.bounces--;
}

export function updateShots(w: World, api: CombatApi, dt: number, grid: Grid): void {
  const count = w.shots.length;
  for (let i = 0; i < count; i++) {
    const s = w.shots[i]!;
    if (s.dead) continue;
    s.life -= dt;
    if (s.life <= 0) { s.dead = true; continue; }
    if (s.kind === 'homing') updateHoming(w, api, s, dt);
    s.x += s.vx * dt;
    s.y += s.vy * dt;

    const outX = s.x < 0 || s.x > w.arena.w;
    const outY = s.y < 0 || s.y > w.arena.h;
    if (outX || outY) {
      if (s.kind !== 'ricochet' || s.bounces <= 0) { s.dead = true; continue; }
      if (outX) s.vx = -s.vx;
      if (outY) s.vy = -s.vy;
      clampToArena(s, 0, w.arena);
      s.bounces--;
    }
    s.angle = Math.atan2(s.vy, s.vx);

    if (s.kind === 'gun') {
      const block = obstacleAt(w.obstacles, s.x, s.y, s.r);
      if (block) {
        block.hp -= TUNING.obstacle.gunDamage;
        if (block.hp <= 0) block.dead = true;
        s.dead = true;
        continue;
      }
    }

    for (const e of grid.query(s.x, s.y, s.r, near)) {
      if (!targetable(e) || (s.x - e.x) ** 2 + (s.y - e.y) ** 2 >= (s.r + e.r) ** 2 || s.hit.includes(e.id)) continue;
      s.hit.push(e.id);
      const speed = Math.hypot(s.vx, s.vy) || 1;
      api.damageEnemy(w, e, s.damage, {
        crit: s.crit, suit: s.suit, burn: s.burn,
        source: s.kind === 'gun' ? 'gun' : s.kind === 'extra' ? 'vice' : 'hand',
        kx: (s.vx / speed) * s.knockback, ky: (s.vy / speed) * s.knockback,
      });
      if (s.pierce > 0) { s.pierce--; continue; }
      if (s.kind === 'ricochet' && s.bounces > 0) bounce(w, api, s);
      else s.dead = true;
      break;
    }
  }
}

/** Strikes each enemy crossed by a beam that it has not already hit. */
function beamHits(w: World, api: CombatApi, f: Effect): void {
  const x2 = f.x + Math.cos(f.angle) * f.len;
  const y2 = f.y + Math.sin(f.angle) * f.len;
  const inside: number[] = [];
  for (const e of w.enemies.slice()) {
    if (!targetable(e) || segmentDistSq(e.x, e.y, f.x, f.y, x2, y2) > (f.r + e.r) ** 2) continue;
    inside.push(e.id);
    if (!f.hit.includes(e.id)) strike(w, api, e, f.x, f.y, f);
  }
  // A sweep forgets what it has left behind, so the next pass hits again; a rail shot never does.
  f.hit = f.kind === 'sweep' ? inside : [...new Set([...f.hit, ...inside])];
}

function areaHits(w: World, api: CombatApi, f: Effect, r: number, once: boolean, damage: number, knockback: number): void {
  for (const e of api.enemiesInRadius(w, f.x, f.y, r)) {
    if (once) {
      if (f.hit.includes(e.id)) continue;
      f.hit.push(e.id);
    }
    strike(w, api, e, f.x, f.y, { damage, knockback, burn: f.burn, suit: f.suit, crit: f.crit });
  }
}

export function updateEffects(w: World, api: CombatApi, dt: number): void {
  const A = TUNING.attack;
  const count = w.effects.length;
  for (let i = 0; i < count; i++) {
    const f = w.effects[i]!;
    if (f.dead) continue;
    f.t += dt;
    const done = f.t >= f.dur;
    switch (f.kind) {
      case 'beam':
        if (f.damage > 0) beamHits(w, api, f);
        break;
      case 'sweep': {
        const p = w.player;
        f.x = p.x;
        f.y = p.y;
        f.angle = (f.angle + A.straightFlush.turnsPerSecond * TAU * dt) % TAU;
        if (f.damage > 0) beamHits(w, api, f);
        break;
      }
      case 'nova': {
        const k = Math.min(1, f.t / f.dur);
        f.r = (f.data.maxR ?? f.r) * k * (2 - k);
        if (f.data.clears) api.clearBullets(w, f.x, f.y, f.r);
        if (f.damage > 0) areaHits(w, api, f, f.r, true, f.damage, f.knockback);
        break;
      }
      case 'turret': {
        const s = A.fullHouse;
        f.data.timer = (f.data.timer ?? 0) - dt;
        if (f.data.timer > 0) break;
        const e = api.nearestEnemy(w, f.x, f.y, s.range);
        if (!e) { f.data.timer = 0; break; }
        f.angle = Math.atan2(e.y - f.y, e.x - f.x);
        api.spawnShot(w, {
          x: f.x, y: f.y, angle: f.angle, speed: s.speed, damage: f.damage, kind: 'turret',
          r: s.radius * (f.data.area ?? 1), life: s.range / s.speed + 0.2,
          crit: f.crit, burn: f.burn, suit: f.suit, knockback: f.knockback,
        });
        f.data.timer += s.interval;
        break;
      }
      case 'meteor':
        if (done) detonate(w, api, f.x, f.y, f.r, f);
        break;
      case 'blackhole': {
        const s = A.five;
        for (const e of api.enemiesInRadius(w, f.x, f.y, f.r)) {
          if (e.boss) continue;
          const d = Math.hypot(f.x - e.x, f.y - e.y);
          const step = Math.min(Math.max(0, d - s.core * 0.5), s.pull * dt * Math.min(1, 16 / e.r));
          if (step <= 0) continue;
          e.x += ((f.x - e.x) / d) * step;
          e.y += ((f.y - e.y) / d) * step;
        }
        api.clearBullets(w, f.x, f.y, s.core * 2);
        f.data.tick = (f.data.tick ?? 0) + dt;
        if (f.data.tick >= s.tick) {
          f.data.tick -= s.tick;
          areaHits(w, api, f, f.r, false, f.damage * s.tickScale, 0);
        }
        if (done) detonate(w, api, f.x, f.y, s.burstRadius * (f.data.area ?? 1), f);
        break;
      }
      case 'burnZone':
        f.data.tick = (f.data.tick ?? 0) - dt;
        if (f.data.tick <= 0) {
          f.data.tick += TUNING.damage.burnTick;
          areaHits(w, api, f, f.r, false, f.damage, 0);
        }
        break;
      case 'blast':
      case 'decoy':
        break;
    }
    if (done) f.dead = true;
  }
}
