import type { BossKind, Enemy, EnemyKind, Vec, World } from '../shared/types';
import { chance, int, random, range } from '../shared/rng';
import type { CombatApi, EnemyModule } from './api';
import { AI, DOOR, ENEMY_STATS, OBJECTIVES, WAVES, attackSlots, hpScale, tempo, windupStretch, type AttackGroup } from './enemyConfig';
import {
  angleTo, bossDeath, clamp, dist, enter, fan, initBoss, isBoss, keepInside, lead, living, queueBlast, ring, shoot, spawnPoint, steer,
  sourceOf, stop, target, telegraph, updateBoss,
} from './bosses';
import { segmentDistSq } from './collide';

/** `hint` is what to do about it: the end screen says it to whoever it has just killed. */
export const ENEMY_INFO: Record<EnemyKind | BossKind, { name: string; hint: string }> = {
  chip: { name: 'Chip', hint: 'Thin them out early, and step aside when one winds up to lunge.' },
  die: { name: 'Die', hint: 'Step off its line, then stay clear: it throws four shots where it stops.' },
  croupier: { name: 'Croupier', hint: 'Its cards are slow. Slip between them, or dash through.' },
  cherry: { name: 'Cherry', hint: 'Shoot it from far off, then slip through its ring of shots.' },
  bouncer: { name: 'Bouncer', hint: 'Sidestep its charge into a wall to stun it, and keep clear of its shards.' },
  cutpurse: { name: 'Cutpurse', hint: 'Steals gold and runs. Kill it to get back double.' },
  shark: { name: 'Shark', hint: 'Step out of its lunge, then watch for the shards it throws sideways.' },
  roulette: { name: 'Roulette', hint: 'Never moves. Walk between the arms of its spiral.' },
  shill: { name: 'Shill', hint: 'Kill it first: it shields the staff around it. Dodge its three shots.' },
  collector: { name: 'Collector', hint: 'When its laser stops following you, step off the line.' },
  ante: { name: 'Ante', hint: 'Keep back and slip through its rings. Killing it lets out four Chips.' },
  cooler: { name: 'Cooler', hint: 'Stay out of its chill so you keep drawing, and dodge its three shots.' },
  usher: { name: 'Usher', hint: 'Its torch light keeps time running even if you stop. Step out, or kill it.' },
  pitboss: { name: 'Pit Boss', hint: 'Step out of its marked circle, and never play one kind of hand twice running.' },
  dealer: { name: 'The Dealer', hint: 'Slip between his cards. When the hanging ones fly, change direction.' },
  pilot: { name: 'The Pilot', hint: 'Find the gap in each wall of shots and ride it through.' },
  snakeEyes: { name: 'Snake Eyes', hint: 'Sidestep their charges, and walk through the gaps in their shots.' },
  bookmaker: { name: 'The Bookmaker', hint: 'Stand in the lane he leaves open, then sidestep his charge.' },
  house: { name: 'The House', hint: 'Find the doorway in every wall of shots.' },
  founder: { name: 'The Founder', hint: 'Leave his closing ring by the gap. His gold shot moves even if you stop.' },
};


/** Bearings, from its heading, of the shot a shark's lunge throws off. */
export const WAKE: readonly number[] = [-1.9, -1.2, 1.2, 1.9];
/** A support's occasional shot. */
export const POTSHOT = { cards: 3, step: 0.16 };

interface Ctx { w: World; api: CombatApi; e: Enemy; dt: number; speed: number; goal: Vec; d: number }

const pace = (e: Enemy): number => (e.affixes.includes('swift') ? AI.swift : 1);

/**
 * Cuts the player off, each with its own guess and offset (both fading out up close), so swarms
 * close in from several sides instead of trailing in a queue.
 */
function chase(c: Ctx, speed = c.speed): void {
  const k = clamp((c.d - 40) / 220, 0, 1);
  const to = lead(c.w, c.e, Math.max(speed, 60), 1);
  const cut = clamp(k * c.e.data.cut!, 0, 1);
  steer(c.w, c.e, c.goal.x + (to.x - c.goal.x) * cut + c.e.data.ox! * k, c.goal.y + (to.y - c.goal.y) * cut + c.e.data.oy! * k, speed);
}

const SHOOTERS: readonly Enemy['kind'][] = ['croupier', 'collector'];
const HEAVIES: readonly Enemy['kind'][] = ['bouncer', 'ante'];

/**
 * A shooter's firing position, as a bearing from the player so that it moves with them. Utility scoring over a ring of
 * spots: a clear shot, a different side from the other shooters (crossfire), a heavy in the way, and not too far to walk.
 */
function post(c: Ctx, radius: number): number {
  const { w, api, e, goal } = c;
  const t = AI.roles;
  if ((e.data.think = (e.data.think ?? 0) - c.dt) > 0 && e.data.bearing !== undefined) return e.data.bearing;
  e.data.think = t.think;
  const now = angleTo(goal, e);
  let best = now;
  let top = -Infinity;
  for (let i = 0; i < t.spots; i++) {
    const a = now + (i / t.spots) * Math.PI * 2;
    const x = goal.x + Math.cos(a) * radius;
    const y = goal.y + Math.sin(a) * radius;
    const m = e.r + 20;
    if (x < m || y < m || x > w.arena.w - m || y > w.arena.h - m) continue;
    let score = -Math.hypot(x - e.x, y - e.y) / t.travel;
    if (!api.blocked(w, x, y, goal.x, goal.y)) score += t.sight;
    let same = 0;
    let screened = false;
    for (const o of w.enemies) {
      if (o === e || o.dead) continue;
      // Where another shooter means to be, so two do not set off for the same side.
      if (SHOOTERS.includes(o.kind)) same = Math.max(same, Math.cos((o.data.bearing ?? angleTo(goal, o)) - a));
      else if (HEAVIES.includes(o.kind)) screened ||= segmentDistSq(o.x, o.y, x, y, goal.x, goal.y) < (o.r + 30) ** 2;
    }
    score += (screened ? t.cover : 0) - same * t.apart;
    if (score > top) {
      top = score;
      best = a;
    }
  }
  return (e.data.bearing = best);
}

/** Walks towards the point `radius` from the goal along `bearing`, the long way round rather than through the player. */
function hold(c: Ctx, bearing: number, radius: number, speed = c.speed): void {
  const now = angleTo(c.goal, c.e);
  const turn = Math.atan2(Math.sin(bearing - now), Math.cos(bearing - now));
  const a = now + clamp(turn, -0.7, 0.7);
  const m = c.e.r + 10;
  const x = clamp(c.goal.x + Math.cos(a) * radius, m, c.w.arena.w - m);
  const y = clamp(c.goal.y + Math.sin(a) * radius, m, c.w.arena.h - m);
  steer(c.w, c.e, x, y, Math.hypot(x - c.e.x, y - c.e.y) < 14 ? 0 : speed);
}

/** A heavy walks the line between you and the nearest of its shooters. False if it has nobody to stand in front of. */
function screen(c: Ctx): boolean {
  const { w, e, goal } = c;
  let friend: Enemy | null = null;
  for (const o of w.enemies) {
    if (!o.dead && o.spawnT <= 0 && SHOOTERS.includes(o.kind) && (!friend || dist(e, o) < dist(e, friend))) friend = o;
  }
  if (!friend) return false;
  const reach = Math.max(AI.roles.screenMin, dist(goal, friend) * AI.roles.screen);
  hold(c, angleTo(goal, friend), reach);
  return true;
}

/** The side of the player away from the swarm, or null when there is no swarm to work against. */
function farSide(c: Ctx): number | null {
  let x = 0;
  let y = 0;
  let n = 0;
  for (const o of c.w.enemies) {
    if (o.dead || o.kind !== 'chip') continue;
    x += o.x - c.goal.x;
    y += o.y - c.goal.y;
    n++;
  }
  // Only a swarm that is all on one side has a far side.
  return n > 1 && Math.hypot(x, y) > n * 120 ? Math.atan2(-y, -x) : null;
}

/** Moves to the point `radius` from the goal, a little further round it. */
function circle(c: Ctx, radius: number, lead: number, speed = c.speed): void {
  const a = angleTo(c.goal, c.e) + lead * (c.e.data.dir ?? 1);
  const m = c.e.r + 10;
  steer(c.w, c.e, clamp(c.goal.x + Math.cos(a) * radius, m, c.w.arena.w - m), clamp(c.goal.y + Math.sin(a) * radius, m, c.w.arena.h - m), speed);
}

/** Counts the state down; true once it has run out. */
const elapsed = (c: Ctx): boolean => (c.e.stateT -= c.dt) <= 0;

/** A straight rush along e.angle. True if a wall or chip stack ends it. */
function rush(c: Ctx, speed: number): boolean {
  const { w, e, dt } = c;
  const v = speed * pace(e) * tempo(w.depth);
  e.vx = Math.cos(e.angle) * v;
  e.vy = Math.sin(e.angle) * v;
  const next = { x: e.x + e.vx * dt, y: e.y + e.vy * dt };
  const stack = w.obstacles.some((o) => !o.dead && dist(next, o) < o.r + e.r && dist(next, o) < dist(e, o));
  return keepInside(w, e, dt) || stack;
}

/** Faces the target, or where it is heading when the attack travels at `speed`. */
function aim(c: Ctx, speed?: number): void {
  c.e.angle = angleTo(c.e, speed ? lead(c.w, c.e, speed, 0.9) : c.goal);
}

/** The states in which a kind holds one of the room's attack slots. */
const HOLDS: Partial<Record<Enemy['kind'], { group: AttackGroup; states: readonly string[] }>> = {
  chip: { group: 'melee', states: ['windup', 'lunge'] },
  die: { group: 'melee', states: ['windup', 'dash'] },
  shark: { group: 'melee', states: ['windup', 'lunge'] },
  bouncer: { group: 'melee', states: ['windup', 'dash'] },
  croupier: { group: 'ranged', states: ['windup'] },
  collector: { group: 'ranged', states: ['aim'] },
  ante: { group: 'ranged', states: ['windup'] },
  shill: { group: 'ranged', states: ['windup'] },
  cooler: { group: 'ranged', states: ['windup'] },
  usher: { group: 'ranged', states: ['windup'] },
  pitboss: { group: 'ranged', states: ['windup'] },
};

/**
 * Turn-taking: only so many of the staff may be winding up or rushing at once, and their warnings start a beat apart,
 * so pressure arrives as a sequence the player can read rather than a blob. Elites do not queue.
 */
function mayAttack(c: Ctx): boolean {
  const { w, e } = c;
  const hold = HOLDS[e.kind];
  // The Hunt's mark is elite to look at, and takes its turn like anyone.
  if (!hold || (e.elite && !e.data.mark)) return true;
  const beat = hold.group === 'melee' ? 'meleeAt' : 'rangedAt';
  if (w.time >= (w.director[beat] ?? 0)) {
    let busy = 0;
    for (const o of w.enemies) {
      const h = HOLDS[o.kind];
      if (!o.dead && h?.group === hold.group && h.states.includes(o.state)) busy++;
    }
    if (busy < attackSlots(hold.group, w.depth, w.run.stake)) {
      w.director[beat] = w.time + AI.slots.beat;
      return true;
    }
  }
  // Come back shortly, not all on the same step.
  e.data.cd = range(w, ...AI.slots.retry);
  return false;
}

function windUp(c: Ctx, len: number, state = 'windup', speed?: number): void {
  aim(c, speed);
  enter(c.e, state, len * windupStretch(c.w.depth));
  telegraph(c.w, c.e, c.e.kind);
}

/** Tracks the target through the first part of a windup, then commits. */
function track(c: Ctx, commit: number, speed?: number): void {
  stop(c.e);
  if (c.e.stateT > commit) aim(c, speed);
}

const cooled = (c: Ctx): boolean => (c.e.data.cd! -= c.dt) <= 0;

/** A support's occasional led shot; true while it is winding up and should hold still. */
function potshot(c: Ctx, t: { cooldown: number; windup: number; speed: number }, moving: string): boolean {
  const { w, api, e } = c;
  if (e.state === 'windup') {
    track(c, 0.15, t.speed);
    if (!elapsed(c)) return true;
    fan(w, api, e, e.angle, POTSHOT.cards, POTSHOT.step, t.speed, 'pellet', 7);
    rest(c, moving, t.cooldown);
  } else if (cooled(c) && c.d < 520 && mayAttack(c)) {
    windUp(c, t.windup, 'windup', t.speed);
    return true;
  }
  return false;
}

function rest(c: Ctx, state: string, cooldown: number): void {
  const haste = Math.max(AI.haste.floor, AI.haste.start - AI.haste.perDepth * c.w.depth);
  c.e.data.cd = cooldown * haste * range(c.w, 0.8, 1.25);
  enter(c.e, state, 0);
}

const BRAINS: Record<EnemyKind, { first: string; act(c: Ctx): void }> = {
  chip: {
    first: 'chase',
    act(c) {
      const { e } = c;
      const t = AI.chip;
      if (e.state === 'windup') {
        track(c, t.windup * 0.4, t.lungeSpeed);
        if (elapsed(c)) enter(e, 'lunge', t.lunge / tempo(c.w.depth));
      } else if (e.state === 'lunge') {
        if (rush(c, t.lungeSpeed) || elapsed(c)) rest(c, 'chase', t.cooldown);
      } else {
        chase(c, c.speed * (0.9 + (e.id % 5) * 0.07));
        if (cooled(c) && c.d < t.pounce && mayAttack(c)) windUp(c, t.windup, 'windup', t.lungeSpeed);
      }
    },
  },

  die: {
    first: 'chase',
    act(c) {
      const { e } = c;
      const t = AI.die;
      if (e.state === 'chase') {
        // Waiting its turn, a die hangs off to the side instead of walking into you.
        const side = c.d > t.trigger * AI.roles.flankReach ? farSide(c) : null;
        if (e.data.wait! > 0 && c.d < t.trigger) circle(c, t.trigger * 0.65, 0.45);
        else if (side !== null && Math.abs(Math.atan2(Math.sin(side - angleTo(c.goal, e)), Math.cos(side - angleTo(c.goal, e)))) > AI.roles.flankFrom) {
          hold(c, side, t.trigger * AI.roles.flankReach);
        } else chase(c);
        e.data.wait = Math.max(0, (e.data.wait ?? 0) - c.dt);
        if (cooled(c) && c.d < t.trigger) {
          if (!mayAttack(c)) {
            e.data.wait = e.data.cd!;
            return;
          }
          e.data.again = c.w.depth >= t.doubleFrom ? 1 : 0;
          windUp(c, t.windup, 'windup', t.dashSpeed);
        }
      } else if (e.state === 'windup') {
        track(c, t.windup * 0.35, t.dashSpeed);
        if (elapsed(c)) enter(e, 'dash', t.dash / tempo(c.w.depth));
      } else if (e.state === 'dash') {
        if (!rush(c, t.dashSpeed) && !elapsed(c)) return;
        // It throws its pips on landing.
        ring(c.w, c.api, e, t.pips, t.pipSpeed, e.angle + Math.PI / t.pips);
        if (e.data.again) {
          e.data.again = 0;
          windUp(c, t.windup, 'windup', t.dashSpeed);
        } else enter(e, 'recover', t.recover);
      } else {
        stop(e);
        if (elapsed(c)) rest(c, 'chase', 0.9);
      }
    },
  },

  croupier: {
    first: 'chase',
    act(c) {
      const { w, api, e } = c;
      const t = AI.croupier;
      if (e.state === 'windup') {
        // Every other deal is thrown where you are heading.
        track(c, 0.15, e.data.odd ? t.speed : undefined);
        if (!elapsed(c)) return;
        e.data.odd = e.data.odd ? 0 : 1;
        fan(w, api, e, e.angle, e.data.mark ? OBJECTIVES.hunt.cards : t.cards + (e.elite ? 2 : 0), t.spread, t.speed, 'card', t.r);
        enter(e, 'recover', t.recover);
      } else if (e.state === 'recover') {
        stop(e);
        if (elapsed(c)) rest(c, 'chase', t.cooldown * (e.data.mark ? OBJECTIVES.hunt.cooldown : 1));
      } else {
        // A hunted croupier keeps further off.
        const keep = e.data.mark ? OBJECTIVES.hunt.keep : 1;
        const spot = ((t.near + t.far) / 2) * keep;
        if (c.d < t.near * keep) {
          e.state = 'flee';
          circle(c, t.far * keep, 0.35);
        } else {
          const out = c.d > t.far * keep;
          e.state = out ? 'chase' : 'orbit';
          hold(c, post(c, spot), spot, out ? c.speed : c.speed * 0.7);
        }
        if (cooled(c) && c.d < 620 && mayAttack(c)) windUp(c, t.windup);
      }
    },
  },

  cherry: {
    first: 'chase',
    act(c) {
      const { w, api, e } = c;
      if (e.state === 'windup') {
        chase(c, c.speed * 0.25);
        if (!elapsed(c)) return;
        enemies.onDeath(w, api, e);
        e.dead = true;
      } else {
        chase(c);
        if (c.d < AI.cherry.trigger) windUp(c, AI.cherry.fuse);
      }
    },
  },

  bouncer: {
    first: 'chase',
    act(c) {
      const { e } = c;
      const t = AI.bouncer;
      if (e.state === 'chase') {
        if (!screen(c)) chase(c);
        if (cooled(c) && c.d < t.trigger && mayAttack(c)) windUp(c, t.windup, 'windup', t.chargeSpeed);
      } else if (e.state === 'windup') {
        track(c, 0.25, t.chargeSpeed);
        if (elapsed(c)) enter(e, 'dash', t.charge / tempo(c.w.depth));
      } else if (e.state === 'dash') {
        const crashed = rush(c, t.chargeSpeed);
        if (!crashed && !elapsed(c)) return;
        ring(c.w, c.api, e, t.slam, t.slamSpeed, e.angle, 'shard');
        enter(e, 'recover', crashed ? t.wallStun : t.recover);
      } else {
        stop(e);
        if (elapsed(c)) rest(c, 'chase', 1.8);
      }
    },
  },

  cutpurse: {
    first: 'chase',
    act(c) {
      const { w, api, e } = c;
      const t = AI.cutpurse;
      const p = w.player;
      if (e.state === 'chase') {
        chase(c);
        if (p.dashT > 0 || dist(e, p) > e.r + p.r + 4) return;
        // Gold earned this room is not on the run yet, but it is just as stealable.
        const amount = Math.min(Math.max(0, w.run.gold + w.goldEarned), t.steal + t.stealPerAct * (w.run.act - 1));
        if (amount > 0) {
          api.addGold(w, -amount, e.x, e.y);
          e.gold += amount;
          e.data.stolen = (e.data.stolen ?? 0) + amount;
        }
        enter(e, 'flee', t.fleeFor);
        return;
      }
      const speed = t.fleeSpeed * pace(e);
      e.stateT = Math.max(0, e.stateT - c.dt);
      if (e.stateT > 0) {
        // Away from the player, curling along the walls instead of pinning itself in a corner.
        let a = angleTo(p, e);
        const m = 70;
        for (let turn = 0; turn < 6; turn++) {
          const x = e.x + Math.cos(a) * 110;
          const y = e.y + Math.sin(a) * 110;
          if (x > m && y > m && x < w.arena.w - m && y < w.arena.h - m) break;
          a += 0.55 * (e.data.dir ?? 1);
        }
        steer(w, e, e.x + Math.cos(a) * 200, e.y + Math.sin(a) * 200, speed);
        return;
      }
      const sides = [
        { gap: e.x, x: 0, y: e.y },
        { gap: w.arena.w - e.x, x: w.arena.w, y: e.y },
        { gap: e.y, x: e.x, y: 0 },
        { gap: w.arena.h - e.y, x: e.x, y: w.arena.h },
      ];
      const exit = sides.reduce((a, b) => (b.gap < a.gap ? b : a));
      if (exit.gap <= e.r + AI.wallMargin + 4) e.dead = true;
      else steer(w, e, exit.x, exit.y, speed);
    },
  },

  shark: {
    first: 'orbit',
    act(c) {
      const { e } = c;
      const t = AI.shark;
      if (e.state === 'orbit') {
        circle(c, t.orbit, 0.55);
        if (cooled(c) && c.d < t.orbit + 140 && mayAttack(c)) windUp(c, t.windup, 'windup', t.lungeSpeed);
      } else if (e.state === 'windup') {
        track(c, 0.2, t.lungeSpeed);
        if (elapsed(c)) enter(e, 'lunge', t.lunge / tempo(c.w.depth));
      } else if (e.state === 'lunge') {
        if (!rush(c, t.lungeSpeed) && !elapsed(c)) return;
        // Its wake peels off to both sides.
        for (const side of WAKE) shoot(c.w, c.api, e.x, e.y, e.angle + side, t.wake, 'shard');
        enter(e, 'recover', t.recover);
      } else {
        stop(e);
        if (!elapsed(c)) return;
        e.data.dir = -e.data.dir!;
        rest(c, 'orbit', t.orbitFor);
      }
    },
  },

  roulette: {
    first: 'idle',
    act(c) {
      const { w, api, e } = c;
      const t = AI.roulette;
      stop(e);
      if (e.state === 'idle') {
        if (cooled(c)) windUp(c, t.windup);
      } else if (e.state === 'windup') {
        if (!elapsed(c)) return;
        e.data.acc = 0;
        enter(e, 'fire', t.fire);
      } else if (e.state === 'fire') {
        e.data.acc! -= c.dt;
        e.angle += t.turn * c.dt * e.data.dir!;
        if (e.data.acc! <= 0) {
          e.data.acc! += t.interval;
          const arms = t.arms + (e.elite ? 1 : 0);
          for (let i = 0; i < arms; i++) shoot(w, api, e.x, e.y, e.angle + (i / arms) * Math.PI * 2, t.speed);
        }
        if (elapsed(c)) enter(e, 'recover', t.recover);
      } else if (elapsed(c)) {
        e.data.dir = -e.data.dir!;
        rest(c, 'idle', t.idle);
      }
    },
  },

  shill: {
    first: 'shield',
    act(c) {
      const { w, e } = c;
      const t = AI.shill;
      e.data.aura = t.aura;
      if (potshot(c, t, 'shield')) return;
      let friend: Enemy | null = null;
      for (const o of w.enemies) {
        if (o === e || o.dead || o.boss || o.kind === 'shill' || o.spawnT > 0) continue;
        if (dist(e, o) <= t.aura) {
          o.shielded = true;
          o.data.shieldBy = e.id;
        }
        if (!friend || dist(e, o) < dist(e, friend)) friend = o;
      }
      if (c.d < t.keep || !friend) circle(c, t.keep + 60, 0.3);
      else {
        const a = angleTo(c.goal, friend);
        steer(w, e, friend.x + Math.cos(a) * 80, friend.y + Math.sin(a) * 80, c.speed);
      }
    },
  },

  collector: {
    first: 'chase',
    act(c) {
      const { w, api, e } = c;
      const t = AI.collector;
      if (e.state === 'aim') {
        track(c, t.lock, e.data.odd ? undefined : t.speed);
        if (!elapsed(c)) return;
        e.data.odd = e.data.odd ? 0 : 1;
        shoot(w, api, e.x, e.y, e.angle, t.speed, 'slug', t.r);
        enter(e, 'recover', t.recover);
      } else if (e.state === 'recover') {
        stop(e);
        if (elapsed(c)) rest(c, 'chase', t.cooldown);
      } else {
        const seen = !api.blocked(w, e.x, e.y, c.goal.x, c.goal.y);
        if (c.d < t.keep - 80) {
          e.state = 'flee';
          circle(c, t.keep, 0.5);
        } else if (c.d > t.keep + 80 || !seen) {
          e.state = 'chase';
          hold(c, post(c, t.keep), t.keep);
        } else {
          e.state = 'idle';
          stop(e);
        }
        e.angle = angleTo(e, c.goal);
        if (cooled(c) && seen && mayAttack(c)) windUp(c, t.aim, 'aim', e.data.odd ? undefined : t.speed);
      }
    },
  },

  ante: {
    first: 'chase',
    act(c) {
      const { w, api, e } = c;
      const t = AI.ante;
      if (e.state === 'chase') {
        if (!screen(c)) chase(c);
        if (cooled(c) && c.d < 420 && mayAttack(c)) windUp(c, t.windup);
      } else if (e.state === 'windup') {
        stop(e);
        if (!elapsed(c)) return;
        ring(w, api, e, t.ring, t.ringSpeed, random(w) * Math.PI);
        enter(e, 'recover', t.recover);
      } else {
        stop(e);
        if (elapsed(c)) rest(c, 'chase', t.cooldown);
      }
    },
  },

  cooler: {
    first: 'chase',
    act(c) {
      const { w, e } = c;
      const t = AI.cooler;
      e.data.aura = t.aura;
      if (dist(e, w.player) < t.aura) w.hand.drawBlocked = true;
      if (potshot(c, t, 'chase')) return;
      if (c.d > t.keep) {
        e.state = 'chase';
        chase(c);
      } else {
        e.state = 'idle';
        circle(c, t.keep, 0.3, c.speed * 0.6);
      }
    },
  },

  usher: {
    first: 'chase',
    act(c) {
      const { e } = c;
      const t = AI.usher;
      if (potshot(c, t, 'chase')) return;
      // The torch stays on you, and it walks until you are well inside the light.
      e.angle = angleTo(e, c.goal);
      if (c.d > t.keep) {
        e.state = 'chase';
        chase(c);
      } else {
        e.state = 'idle';
        circle(c, t.keep, 0.3, c.speed * 0.6);
      }
    },
  },

  pitboss: {
    first: 'chase',
    act(c) {
      const { w, api, e } = c;
      const t = AI.pitboss;
      if (e.state === 'windup') {
        stop(e);
        if (!elapsed(c)) return;
        // The chip falls where it pointed, not where you have got to.
        api.hostileBlast(w, e.data.tx!, e.data.ty!, t.radius, 1, sourceOf(e));
        enter(e, 'recover', t.recover);
      } else if (e.state === 'recover') {
        stop(e);
        if (elapsed(c)) rest(c, 'chase', t.cooldown);
      } else {
        if (c.d > t.keep + 80) chase(c);
        else circle(c, t.keep, 0.3, c.d < t.keep - 80 ? c.speed : c.speed * 0.6);
        e.angle = angleTo(e, c.goal);
        if (cooled(c) && c.d < t.range && mayAttack(c)) {
          e.data.tx = c.goal.x;
          e.data.ty = c.goal.y;
          windUp(c, t.windup);
        }
      }
    },
  },
};

/** The Hunt's mark turns up again well away from both you and where you had it. */
export function slip(w: World, e: Enemy): void {
  const clear = (at: Vec): number => Math.min(dist(at, w.player), dist(at, e));
  let best = spawnPoint(w, e.r);
  for (let i = 0; i < 11; i++) {
    const at = spawnPoint(w, e.r);
    if (clear(at) > clear(best)) best = at;
  }
  w.events.push({ t: 'spawn', x: e.x, y: e.y, kind: e.kind });
  e.x = best.x;
  e.y = best.y;
  e.burn = 0;
  e.vx = e.vy = 0;
  e.data.kbx = e.data.kby = e.data.think = 0;
  e.data.cd = 1;
  enter(e, 'chase', 0);
  w.events.push({ t: 'spawn', x: e.x, y: e.y, kind: e.kind });
}

export const enemies: EnemyModule = {
  init(w, e) {
    if (isBoss(e.kind)) return initBoss(w, e);
    const s = ENEMY_STATS[e.kind];
    e.elite ||= e.affixes.length > 0;
    e.r = Math.round(s.r * (e.elite ? AI.elite.r : 1));
    const depth = w.marked ? w.depth - DOOR.shift[w.run.act - 1]! + DOOR.hpShift : w.depth;
    e.maxHp = e.hp = Math.round(s.hp * hpScale(depth, w.run.stake) * (e.elite ? AI.elite.hp[w.run.act - 1]! : 1));
    const a = random(w) * Math.PI * 2;
    e.data.ox = Math.cos(a) * AI.chaseOffset;
    e.data.oy = Math.sin(a) * AI.chaseOffset;
    e.data.dir = random(w) < 0.5 ? -1 : 1;
    e.data.cd = range(w, 0.3, 1.4);
    e.data.cut = range(w, 0, AI.chaseLead);
    e.angle = angleTo(e, w.player);
    // Trash coins come out of the room's purse, so summons and splits cannot be farmed.
    if (e.elite) e.gold = int(w, ...AI.gold.elite);
    else if ((w.director.purse ?? 0) > 0 && chance(w, AI.gold.chance)) {
      e.gold = 1;
      w.director.purse!--;
    }
    enter(e, 'spawn', AI.spawnT);
  },

  update(w, api, e, dt) {
    if (e.dead) return;
    if (e.spawnT > 0) return stop(e);
    if (isBoss(e.kind)) {
      updateBoss(w, api, e, dt);
      keepInside(w, e, dt);
      return;
    }
    const brain = BRAINS[e.kind];
    if (e.state === 'spawn') enter(e, brain.first, 0);

    if (e.shielded) {
      const by = w.enemies.find((o) => o.id === e.data.shieldBy);
      if (!by || by.dead || dist(by, e) > AI.shill.aura) e.shielded = false;
    }
    if (e.affixes.includes('vampiric')) {
      e.data.drain = dist(e, w.player) < AI.vampiric.range ? 1 : 0;
      if (e.data.drain) e.hp = Math.min(e.maxHp, e.hp + e.maxHp * AI.vampiric.healPerSecond * dt);
    }

    const goal = target(w);
    brain.act({ w, api, e, dt, goal, d: dist(e, goal), speed: ENEMY_STATS[e.kind].speed * pace(e) * tempo(w.depth) });
    keepInside(w, e, dt);
  },

  onDeath(w, api, e) {
    if (e.data.gone) return;
    e.data.gone = 1;
    if (isBoss(e.kind)) return bossDeath(w, api, e);

    if (e.kind === 'cherry') {
      ring(w, api, e, AI.cherry.ring + (e.elite ? 4 : 0), AI.cherry.ringSpeed, random(w) * Math.PI);
      w.events.push({ t: 'explosion', x: e.x, y: e.y, r: 40, hostile: true });
    }
    if (e.kind === 'shill') {
      for (const o of w.enemies) if (o.data.shieldBy === e.id) o.shielded = false;
    }
    // The core scatters e.gold as coins after this hook, so doubling it here pays the loot back twice over.
    if (e.kind === 'cutpurse') e.gold += e.data.stolen ?? 0;
    const chips = (e.kind === 'ante' ? AI.ante.chips : 0) + (e.affixes.includes('splitting') ? AI.splitChips : 0);
    for (let i = 0; i < chips; i++) {
      // The corpse itself may sit close to the player: the fade-in keeps fresh chips harmless.
      if (living(w) >= WAVES.maxAlive) break;
      const a = (i / chips) * Math.PI * 2;
      const r = ENEMY_STATS.chip.r;
      api.spawnEnemy(w, 'chip', clamp(e.x + Math.cos(a) * 26, r, w.arena.w - r), clamp(e.y + Math.sin(a) * 26, r, w.arena.h - r), { spawnT: AI.spawnT });
    }
    if (e.affixes.includes('volatile')) queueBlast(w, e);
  },

  contactDamage(e) {
    // Cutpurses rob on touch instead; see their brain.
    return e.dead || e.spawnT > 0 || e.kind === 'cutpurse' ? 0 : AI.contact;
  },
};
