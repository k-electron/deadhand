// Movement and dash (real time), then everything the player does on the world clock.
import type { Enemy, FrameInput, World } from '../shared/types';
import type { CombatApi } from './api';
import { clampToArena, pushOut } from './collide';
import { TUNING } from './config';
import { eachVice } from './handState';

/** Runs a push out of solid things and drops the speed that was aimed into them, so turning away is instant. */
function stopInto(p: World['player'], push: () => void): void {
  const { x, y } = p;
  push();
  const d = Math.hypot(p.x - x, p.y - y);
  if (d === 0) return;
  const nx = (p.x - x) / d;
  const ny = (p.y - y) / d;
  const into = Math.min(0, p.vx * nx + p.vy * ny);
  p.vx -= into * nx;
  p.vy -= into * ny;
}

/** Moves the player by `h` real seconds; returns how fast they really went, 0..1 of move speed. */
export function movePlayer(w: World, api: CombatApi, input: FrameInput, h: number, dash: boolean): number {
  const p = w.player;
  const speed = p.stats.moveSpeed;
  const cfg = TUNING.player;
  p.aim = Math.atan2(input.aimY - p.y, input.aimX - p.x);
  const len = Math.hypot(input.moveX, input.moveY);
  const mx = len > 1 ? input.moveX / len : input.moveX;
  const my = len > 1 ? input.moveY / len : input.moveY;

  if (dash && p.dashCharges > 0 && p.dashT <= 0) {
    let dx = mx;
    let dy = my;
    if (!dx && !dy) { dx = p.vx; dy = p.vy; }
    if (Math.hypot(dx, dy) < 1e-3) { dx = Math.cos(p.aim); dy = Math.sin(p.aim); }
    const d = Math.hypot(dx, dy);
    p.dashX = dx / d;
    p.dashY = dy / d;
    p.dashT = cfg.dashTime;
    p.dashCharges--;
    w.events.push({ t: 'dash', x: p.x, y: p.y, dx: p.dashX, dy: p.dashY });
    eachVice(w, (hooks, self) => hooks.dash?.(w, api, self));
  }

  const dashing = p.dashT > 0;
  let time = h;
  if (dashing) {
    time = Math.min(h, p.dashT);
    p.vx = p.dashX * cfg.dashSpeed;
    p.vy = p.dashY * cfg.dashSpeed;
    p.dashT -= h;
    if (p.dashT < 1e-9) p.dashT = 0;
  } else {
    const ax = mx * speed - p.vx;
    const ay = my * speed - p.vy;
    const gap = Math.hypot(ax, ay);
    const max = (speed / cfg.accelTime) * h;
    const k = gap > max ? max / gap : 1;
    p.vx += ax * k;
    p.vy += ay * k;
  }

  const x0 = p.x;
  const y0 = p.y;
  p.x += p.vx * time;
  p.y += p.vy * time;
  stopInto(p, () => pushOut(p, p.r, w.obstacles));
  stopInto(p, () => clampToArena(p, p.r, w.arena));
  const moved = Math.hypot(p.x - x0, p.y - y0);
  // Leaving a dash, carry on at walking pace.
  if (dashing && p.dashT === 0) { p.vx = p.dashX * speed; p.vy = p.dashY * speed; }
  return Math.min(1, moved / (h * speed));
}

function gunTarget(w: World, api: CombatApi): Enemy | null {
  const p = w.player;
  let best: Enemy | null = null;
  let bestD = TUNING.gun.range ** 2;
  for (const e of w.enemies) {
    if (e.dead || e.spawnT > 0) continue;
    const d = (e.x - p.x) ** 2 + (e.y - p.y) ** 2;
    if (d >= bestD || api.blocked(w, p.x, p.y, e.x, e.y)) continue;
    bestD = d;
    best = e;
  }
  return best;
}

/** Invulnerability, dash recharge, blood and the sidearm, `dt` in world seconds. */
export function updatePlayer(w: World, api: CombatApi, dt: number): void {
  const p = w.player;
  const stats = p.stats;
  p.invuln = Math.max(0, p.invuln - dt);

  if (p.dashCharges < stats.dashCharges) {
    p.dashTimer += dt;
    if (p.dashTimer >= stats.dashRecharge) {
      p.dashTimer -= stats.dashRecharge;
      p.dashCharges++;
    }
  } else p.dashTimer = 0;

  // A full bar waits for a wound instead of being wasted.
  const perHeal = TUNING.blood.perHeal;
  if (p.blood >= perHeal) {
    if (p.hp < p.maxHp) {
      p.blood -= perHeal;
      api.heal(w, 1);
    } else p.blood = perHeal;
  }

  p.gunTimer = Math.max(0, p.gunTimer - dt);
  if (p.gunTimer > 0) return;
  const target = gunTarget(w, api);
  if (!target) return;
  const gun = TUNING.gun;
  const angle = Math.atan2(target.y - p.y, target.x - p.x);
  api.spawnShot(w, {
    x: p.x, y: p.y, angle, speed: gun.speed, damage: stats.gunDamage * stats.damageMult,
    kind: 'gun', r: gun.radius, life: gun.range / gun.speed, knockback: gun.knockback,
  });
  p.gunTimer = stats.gunInterval;
  w.events.push({ t: 'shoot', x: p.x, y: p.y });
}
