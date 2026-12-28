// What each hand does, and how player projectiles and area effects behave afterwards.
import { chance, range } from '../shared/rng';
import type { Effect, Enemy, HandScore, Shot, Suit, World } from '../shared/types';
import type { CombatApi } from './api';
import { clampToArena, obstacleAt, segmentDistSq, type Grid } from './collide';
import { TUNING } from './config';
import { biteDamage, SWEEPS } from './hands';

const TAU = Math.PI * 2;
const near: Enemy[] = [];

const targetable = (e: Enemy): boolean => !e.dead && e.spawnT <= 0;

interface Blow { damage: number; knockback: number; burn: boolean; suit: Suit | null; crit?: boolean; source?: 'hand' | 'vice' }

export function addHitstop(w: World, seconds: number): void {
  w.hitstop = Math.min(TUNING.hitstop.max, Math.max(w.hitstop, seconds));
}

/** Spends an effect's one beat of hit-stop. */
function connect(w: World, f: Effect): void {
  if (!f.data.stop) return;
  addHitstop(w, f.data.stop);
  f.data.stop = 0;
}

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

/** The enemy the player is evidently aiming at, if any: close to the aim line or under the cursor. */
function aimedEnemy(w: World, angle: number, aim: { x: number; y: number }): Enemy | null {
  const p = w.player;
  const cfg = TUNING.attack.assist;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  let best: Enemy | null = null;
  let bestScore = Infinity;
  for (const e of w.enemies) {
    if (!targetable(e)) continue;
    const dx = e.x - p.x;
    const dy = e.y - p.y;
    const along = dx * cos + dy * sin;
    const offLine = along > 0 ? Math.abs(dx * sin - dy * cos) : Infinity;
    const offCursor = Math.hypot(e.x - aim.x, e.y - aim.y);
    if (Math.min(offLine, offCursor) - e.r > Math.max(cfg.px, along * cfg.slope)) continue;
    const score = Math.min(offLine, offCursor) + offCursor * 0.25;
    if (score < bestScore) { bestScore = score; best = e; }
  }
  return best;
}

/** The angle from (x, y) that meets `e`, allowing for its movement over the flight. Speed 0 means instant. */
function leadAngle(e: Enemy, x: number, y: number, speed: number): number {
  const t = speed > 0 ? Math.hypot(e.x - x, e.y - y) / speed : 0;
  const move = Math.hypot(e.vx, e.vy) * t;
  const k = move > TUNING.attack.assist.lead ? (TUNING.attack.assist.lead / move) * t : t;
  return Math.atan2(e.y + e.vy * k - y, e.x + e.vx * k - x);
}

/** Launches the attack for a scored hand from the player toward where they aim. */
export function performHand(w: World, api: CombatApi, score: HandScore, aim: { x: number; y: number }): void {
  const p = w.player;
  const A = TUNING.attack;
  const crit = chance(w, score.critChance);
  const damage = crit ? score.critHit : score.hit;
  const { area, burn } = score;
  const suit = (score.scoring.find((c) => c.foil !== 'wild') ?? score.scoring[0])?.suit ?? null;
  const angle = p.aim;
  const mx = p.x + Math.cos(angle) * A.muzzle;
  const my = p.y + Math.sin(angle) * A.muzzle;
  const target = { x: aim.x, y: aim.y };
  clampToArena(target, 0, w.arena);
  const common = { damage, crit, burn, suit };
  const aimed = aimedEnemy(w, angle, target);
  const assisted = (speed: number): number => (aimed ? leadAngle(aimed, mx, my, speed) : angle);

  const shoot = (
    kind: Shot['kind'], at: number,
    o: { speed: number; radius: number; life: number; knockback: number; pierce?: number; bounces?: number },
  ): Shot => {
    const shot: Shot = api.spawnShot(w, {
      ...common, kind, x: mx, y: my, angle: at, speed: o.speed, life: o.life, r: o.radius * area,
      knockback: o.knockback * score.knockback, pierce: o.pierce ?? 0, bounces: o.bounces ?? 0,
    });
    return shot;
  };
  const effect = (kind: Effect['kind'], x: number, y: number, dur: number, rest: Partial<Effect>): void => {
    api.spawnEffect(w, { ...common, kind, x, y, dur, ...rest });
  };

  switch (score.type) {
    case 'high':
      shoot('card', assisted(A.high.speed), A.high);
      break;
    case 'pair':
      for (const side of [-1, 1]) shoot('homing', angle + side * A.pair.spread, A.pair).targetId = aimed?.id ?? null;
      break;
    case 'twoPair':
      for (const k of [-1.5, -0.5, 0.5, 1.5]) {
        const shot = shoot('ricochet', angle + (k * A.twoPair.spread) / 1.5, A.twoPair);
        // The inner two curve onto what was aimed at; the outer two keep the fan and hunt by bouncing.
        if (Math.abs(k) < 1) shot.targetId = aimed?.id ?? null;
      }
      break;
    case 'three': {
      const s = A.three;
      const centre = assisted(s.speed);
      for (let i = 0; i < s.pellets; i++) {
        const off = (i / (s.pellets - 1) - 0.5) * s.cone * area;
        shoot('pellet', centre + off, { ...s, speed: s.speed * range(w, 0.85, 1.15) });
      }
      break;
    }
    case 'straight': {
      const half = A.straight.halfWidth * area;
      const len = Math.hypot(w.arena.w, w.arena.h);
      // A line already threaded through someone is left alone; only a clean miss is corrected.
      const x2 = p.x + Math.cos(angle) * len;
      const y2 = p.y + Math.sin(angle) * len;
      const onTarget = w.enemies.some((e) => targetable(e) && segmentDistSq(e.x, e.y, p.x, p.y, x2, y2) <= (half + e.r) ** 2);
      effect('beam', p.x, p.y, A.straight.dur, {
        angle: onTarget || !aimed ? angle : leadAngle(aimed, p.x, p.y, 0), len, r: half,
        knockback: A.straight.knockback * score.knockback, data: { stop: TUNING.hitstop.hand.straight },
      });
      break;
    }
    case 'flush':
      effect('nova', p.x, p.y, A.flush.dur, {
        knockback: A.flush.knockback * score.knockback, data: { maxR: A.flush.radius * area, clears: 1, stop: TUNING.hitstop.hand.flush },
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
      // Marked on an enemy, the whole cluster drifts with it while the chips fall.
      const prey = aimed && Math.hypot(aimed.x - target.x, aimed.y - target.y) < s.radius * area ? aimed : null;
      for (let i = 0; i < s.count; i++) {
        // The first lands exactly on the aim point, the rest around it.
        const a = angle + (i * TAU) / (s.count - 1);
        const d = i === 0 ? 0 : s.scatter * area * range(w, 0.7, 1.2);
        const ox = Math.cos(a) * d;
        const oy = Math.sin(a) * d;
        const stop = TUNING.hitstop.hand.four;
        effect('meteor', target.x + ox, target.y + oy, s.fall + i * s.stagger, {
          r: s.radius * area, knockback: s.knockback * score.knockback,
          data: prey ? { stop, prey: prey.id, ox, oy } : { stop },
        });
      }
      break;
    }
    case 'straightFlush': {
      const s = A.straightFlush;
      // Start a little behind the aim so the first pass crosses it at once.
      effect('sweep', p.x, p.y, s.dur, {
        angle: angle - 0.5, len: Math.hypot(w.arena.w, w.arena.h), r: s.halfWidth * area,
        knockback: s.knockback * score.knockback, data: { stop: TUNING.hitstop.hand.straightFlush },
      });
      break;
    }
    case 'royal': {
      const s = A.royal;
      for (const e of w.enemies.slice()) {
        if (!targetable(e)) continue;
        strike(w, api, e, p.x, p.y, { ...common, knockback: s.knockback * score.knockback });
        addHitstop(w, TUNING.hitstop.hand.royal);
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

/** Turns a shot toward `target` by at most `max` radians, keeping its speed. */
function steer(s: Shot, target: Enemy, max: number): void {
  const speed = Math.hypot(s.vx, s.vy);
  const have = Math.atan2(s.vy, s.vx);
  let diff = Math.atan2(target.y - s.y, target.x - s.x) - have;
  diff = Math.atan2(Math.sin(diff), Math.cos(diff));
  const a = have + Math.max(-max, Math.min(max, diff));
  s.vx = Math.cos(a) * speed;
  s.vy = Math.sin(a) * speed;
}

function updateHoming(w: World, api: CombatApi, s: Shot, dt: number): void {
  let target = s.targetId === null ? undefined : w.enemies.find((e) => e.id === s.targetId);
  if (!target || !targetable(target) || s.hit.includes(target.id)) {
    target = api.nearestEnemy(w, s.x, s.y, Infinity, s.hit) ?? undefined;
    s.targetId = target?.id ?? null;
  }
  if (target) steer(s, target, TUNING.attack.pair.turn * dt);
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
    // A ricochet card curves onto what was aimed at until its first hit; after that it bounces.
    else if (s.kind === 'ricochet' && s.targetId !== null && s.hit.length === 0) {
      const target = w.enemies.find((e) => e.id === s.targetId);
      if (target && targetable(target)) steer(s, target, TUNING.attack.twoPair.turn * dt);
    }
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
    if (f.hit.includes(e.id)) continue;
    if (f.kind === 'sweep') {
      // No more passes than the preview promises, however wide the target stands.
      const passes = f.data[`n${e.id}`] ?? 0;
      if (passes >= SWEEPS) continue;
      f.data[`n${e.id}`] = passes + 1;
    }
    strike(w, api, e, f.x, f.y, f);
    connect(w, f);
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
    connect(w, f);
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
      case 'meteor': {
        const prey = f.data.prey === undefined ? undefined : w.enemies.find((e) => e.id === f.data.prey);
        if (prey && targetable(prey)) {
          const dx = prey.x + (f.data.ox ?? 0) - f.x;
          const dy = prey.y + (f.data.oy ?? 0) - f.y;
          const d = Math.hypot(dx, dy);
          const k = d > 0 ? Math.min(1, (A.four.track * dt) / d) : 0;
          f.x += dx * k;
          f.y += dy * k;
        }
        if (!done) break;
        if (api.enemiesInRadius(w, f.x, f.y, f.r).length) connect(w, f);
        detonate(w, api, f.x, f.y, f.r, f);
        break;
      }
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
          areaHits(w, api, f, f.r, false, biteDamage(f.damage), 0);
        }
        if (done) {
          const r = s.burstRadius * (f.data.area ?? 1);
          if (api.enemiesInRadius(w, f.x, f.y, r).length) addHitstop(w, TUNING.hitstop.hand.five);
          detonate(w, api, f.x, f.y, r, f);
        }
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
