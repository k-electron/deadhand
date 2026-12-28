// Movement and dash (real time), then everything the player does on the world clock.
import { int, chance } from '../shared/rng';
import { sidearmById, type Sidearm } from '../run/sidearms';
import type { Card, Enemy, FrameInput, Shot, World } from '../shared/types';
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
    sidearmDashed(w);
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

// ---------- The sidearm ----------

interface GunState { shots: number; rounds: number; /** Length of the wait in progress, for the HUD. */ wait: number }
const guns = new WeakMap<World, GunState>();
/** Where a distance-scaled shot left from and what it was worth there. */
const flights = new WeakMap<Shot, { x: number; y: number; damage: number }>();

function gunOf(w: World, gun: Sidearm): GunState {
  let g = guns.get(w);
  if (!g) guns.set(w, (g = { shots: 0, rounds: gun.mag ?? 0, wait: 0 }));
  return g;
}

/** Reload progress 0..1 and, for a magazine, the volleys left. For the HUD. */
export function gunStatus(w: World): { ready: number; rounds: number; mag: number } {
  const gun = sidearmById(w.run.sidearm);
  const g = gunOf(w, gun);
  return {
    ready: g.wait > 0 ? 1 - Math.min(1, w.player.gunTimer / g.wait) : 1,
    rounds: g.rounds, mag: gun.mag ?? 0,
  };
}

function reload(w: World): void {
  const gun = sidearmById(w.run.sidearm);
  w.player.gunTimer = 0;
  gunOf(w, gun).rounds = gun.mag ?? 0;
}

function sidearmDashed(w: World): void {
  if (w.run.sidearm === 'twins') reload(w);
}

export function sidearmHandPlayed(w: World): void {
  if (w.run.sidearm === 'derringer') reload(w);
}

/** `source` is what dealt the killing blow, as damageEnemy names it. */
export function sidearmKill(w: World, api: CombatApi, e: Enemy, source: string): void {
  const gun = sidearmById(w.run.sidearm);
  const p = w.player;
  // Counted here because only now is it known what landed the blow: a High Card's shot is still in flight.
  if (source === 'gun') w.run.tally.gunKills = (w.run.tally.gunKills ?? 0) + 1;
  if (e.boss && source === 'hand' && w.shots.some((s) => s.kind === 'card' && s.hit.includes(e.id))) w.run.tally.bossHigh = 1;
  if (gun.drawWithin && Math.hypot(e.x - p.x, e.y - p.y) - e.r <= gun.drawWithin) api.drawCards(w, 1);
  if (!gun.cards || source !== 'gun') return;
  // The blow's own event, pushed just before the kill, says which suit landed it.
  for (let i = w.events.length - 1; i >= 0; i--) {
    const ev = w.events[i]!;
    if (ev.t !== 'hit' || ev.enemyId !== e.id) continue;
    if (ev.suit === 'H') p.blood += gun.cards.heartBlood;
    else if (ev.suit === 'D') api.addGold(w, gun.cards.diamondGold, e.x, e.y);
    return;
  }
}

/** The nearest `n` enemies the sidearm can see. */
function gunTargets(w: World, api: CombatApi, range: number, n: number): Enemy[] {
  const p = w.player;
  const seen: { e: Enemy; d: number }[] = [];
  for (const e of w.enemies) {
    if (e.dead || e.spawnT > 0) continue;
    const d = (e.x - p.x) ** 2 + (e.y - p.y) ** 2;
    if (d >= (range + e.r) ** 2 || api.blocked(w, p.x, p.y, e.x, e.y)) continue;
    seen.push({ e, d });
  }
  return seen.sort((a, b) => a.d - b.d).slice(0, n).map((s) => s.e);
}

/** What a thrown discard is worth next to a plain shot: a 2 is 0.8, an Ace 1.7. */
const cardWeight = (c: Card): number => 0.6 + (c.rank === 14 ? 11 : Math.min(c.rank, 10)) / 10;

function scaleFlights(w: World, gun: Sidearm): void {
  for (const s of w.shots) {
    const from = flights.get(s);
    if (!from) continue;
    const k = Math.min(1, Math.hypot(s.x - from.x, s.y - from.y) / gun.farAt!);
    s.damage = from.damage * (1 + (gun.farDamage! / gun.damage - 1) * k);
  }
}

function updateSidearm(w: World, api: CombatApi, dt: number): void {
  const p = w.player;
  const stats = p.stats;
  const gun = sidearmById(w.run.sidearm);
  const g = gunOf(w, gun);
  if (gun.farAt) scaleFlights(w, gun);
  p.gunTimer = Math.max(0, p.gunTimer - dt);
  if (p.gunTimer > 0) return;
  if (gun.mag && g.rounds <= 0) g.rounds = gun.mag;
  const targets = gunTargets(w, api, gun.range, gun.targets ?? 1);
  if (!targets.length) return;

  g.shots++;
  const crit = !!gun.critEvery && g.shots % gun.critEvery === 0;
  for (const target of targets) {
    const aim = Math.atan2(target.y - p.y, target.x - p.x);
    const card = gun.cards && w.hand.discard.length ? w.hand.discard[int(w, 0, w.hand.discard.length - 1)]! : null;
    const suit = card?.suit ?? null;
    const lucky = crit || (suit === 'S' && chance(w, gun.cards!.spadeCrit));
    let damage = stats.gunDamage * stats.damageMult * gun.damage * (lucky ? stats.critMult : 1);
    // With nothing discarded yet, the Dead Letter throws blanks.
    if (gun.cards) damage *= card ? cardWeight(card) : 0.6;
    const n = gun.pellets ?? 1;
    for (let i = 0; i < n; i++) {
      const angle = aim + (n > 1 ? (i / (n - 1) - 0.5) * gun.cone! : 0);
      const shot = api.spawnShot(w, {
        x: p.x, y: p.y, angle, speed: gun.speed, damage, crit: lucky, suit, burn: suit === 'C',
        kind: 'gun', r: gun.radius, life: gun.range / gun.speed, knockback: gun.knockback, pierce: gun.pierce,
      });
      if (gun.farAt) flights.set(shot, { x: p.x, y: p.y, damage });
    }
  }
  p.gunTimer = stats.gunInterval * gun.interval;
  if (gun.mag && --g.rounds <= 0) p.gunTimer = stats.gunInterval * gun.interval * gun.reload!;
  g.wait = p.gunTimer;
  w.events.push({ t: 'shoot', x: p.x, y: p.y });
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

  updateSidearm(w, api, dt);
}
