// The combat world: creation, the time model, and the verbs enemies and vices use.
import { chance, hashSeed, range } from '../shared/rng';
import type { Bullet, Effect, Enemy, FrameInput, MapNode, Pickup, RunState, Shot, World } from '../shared/types';
import { playerStats } from '../run/run';
import { viceById } from '../run/vices';
import type { CombatApi } from './api';
import { addHitstop, detonate, updateEffects, updateShots } from './attacks';
import { clampToArena, compact, Grid, obstacleAt, pushOut, segmentDistSq } from './collide';
import { TUNING } from './config';
import { director, layoutObstacles, overtime, spotlit } from './director';
import { enemies, slip } from './enemies';
import { AI, BEYOND, CHARACTER_RULES, DOOR, ENDLESS, hitPrice, LAWS_IN_FIGHT, OBJECTIVES, SCALE } from './enemyConfig';
import {
  applySelection, createHand, discardSelected, drawCards, eachVice, playSelected, refreshPreview, updateDraw,
} from './handState';
import { movePlayer, sidearmKill, updatePlayer } from './player';
import { isBoss, lawRule, sourceOf } from './bosses';


interface Private {
  /** Real seconds an unused dash press is still remembered. */
  dash: number;
  /** Actions pressed during hit-stop, kept for the first live frame. */
  play: boolean; discard: boolean;
  finished: boolean;
}
const privates = new WeakMap<World, Private>();
function privateOf(w: World): Private {
  let p = privates.get(w);
  if (!p) privates.set(w, (p = { dash: 0, play: false, discard: false, finished: false }));
  return p;
}

const grid = new Grid();
const near: Enemy[] = [];

function dropPickup(w: World, kind: Pickup['kind'], value: number, x: number, y: number): void {
  const a = range(w, 0, Math.PI * 2);
  const v = range(w, 0.3, 1) * TUNING.pickup.scatter;
  w.pickups.push({
    id: w.nextId++, kind, value, x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
    life: TUNING.pickup.life, dead: false,
  });
}

function kill(w: World, e: Enemy, source: string): void {
  // Marked dead before any hook runs, so chain reactions cannot reach it again.
  e.hp = 0;
  e.dead = true;
  w.kills++;
  w.run.stats.kills++;
  w.events.push({ t: 'kill', x: e.x, y: e.y, kind: e.kind, elite: e.elite, boss: e.boss });

  const h = w.hand;
  if (++h.discardKills >= TUNING.hand.killsPerDiscard) {
    h.discardKills -= TUNING.hand.killsPerDiscard;
    h.discardsLeft++;
  }
  if (e.boss) addHitstop(w, TUNING.hitstop.bossKill);
  else if (source === 'hand' && (e.elite || e.r >= TUNING.hitstop.bigRadius)) addHitstop(w, TUNING.hitstop.bigKill);

  const before = w.acting;
  w.acting = e;
  enemies.onDeath(w, api, e);
  if (!e.boss && w.run.character === 'undertaker') api.drawCards(w, CHARACTER_RULES.undertaker.kill);
  if (!e.boss && w.run.laws.includes('lastwords')) {
    const t = LAWS_IN_FIGHT.lastWords;
    for (let i = 0; i < 4; i++) api.spawnBullet(w, { x: e.x, y: e.y, angle: Math.PI / 4 + (i * Math.PI) / 2, speed: t.speed, life: t.life });
  }

  w.acting = before ?? null;

  if (e.gold > 0) {
    const coins = Math.min(e.gold, TUNING.pickup.maxCoins);
    for (let i = 0; i < coins; i++) {
      dropPickup(w, 'gold', Math.floor(e.gold / coins) + (i < e.gold % coins ? 1 : 0), e.x, e.y);
    }
  }
  // Bosses pay no heart: the breather between acts is their healing.
  if (!e.boss && e.elite && chance(w, TUNING.pickup.eliteHeart)) {
    dropPickup(w, 'heart', TUNING.pickup.heartHeal, e.x, e.y);
  }
  eachVice(w, (hooks, self) => hooks.kill?.(w, api, e, self));
  sidearmKill(w, api, e, source);
}

/** Pushes nearby enemies off the player after a hit. Bosses hold their ground. */
function shove(w: World): void {
  const p = w.player;
  const { r, speed } = TUNING.damage.hurtShove;
  for (const e of w.enemies) {
    const d = Math.hypot(e.x - p.x, e.y - p.y);
    if (e.dead || e.boss || d > r + e.r) continue;
    const k = (speed * Math.min(1, TUNING.damage.knockbackRadius / e.r + 0.4)) / (d || 1);
    e.data.kbx = (e.data.kbx ?? 0) + (e.x - p.x) * k;
    e.data.kby = (e.data.kby ?? 0) + (e.y - p.y) * k;
  }
}

export const api: CombatApi = {
  damageEnemy(w, e, amount, opts = {}) {
    if (e.dead || e.spawnT > 0 || !(amount > 0)) return;
    const d = TUNING.damage;
    const source = opts.source ?? 'hand';
    let dealt = amount;
    if (e.affixes.includes('armoured')) dealt *= source === 'gun' ? d.armourGun : d.armourOther;
    if (e.shielded) dealt *= d.shielded;
    // Burns are a share of a hit that already had it.
    if (source === 'hand' || source === 'vice') dealt *= overtime(w);
    if (e.data.slips) {
      // No blow carries past the end of a leg: the Hunt's mark gets away instead.
      const floor = (e.maxHp * e.data.slips) / OBJECTIVES.hunt.legs;
      if (e.hp - dealt <= floor) {
        dealt = e.hp - floor;
        e.data.slips--;
        e.spawnT = OBJECTIVES.hunt.vanish;
        slip(w, e);
      }
    }
    e.hp -= dealt;
    e.flash = d.flash;
    const stats = w.run.stats;
    stats.bestHit = Math.max(stats.bestHit, Math.round(dealt));
    w.events.push({
      t: 'hit', x: e.x, y: e.y, damage: Math.max(1, Math.round(dealt)),
      crit: opts.crit ?? false, enemyId: e.id, suit: opts.suit ?? null,
    });
    if (opts.burn && source !== 'burn') {
      e.burn = d.burnTime;
      e.data.burnDps = Math.max(e.data.burnDps ?? 0, (dealt * d.burnFraction) / d.burnTime);
    }
    if (!e.boss && (opts.kx || opts.ky)) {
      const k = d.knockbackRadius / Math.max(d.knockbackRadius, e.r);
      e.data.kbx = (e.data.kbx ?? 0) + (opts.kx ?? 0) * k;
      e.data.kby = (e.data.kby ?? 0) + (opts.ky ?? 0) * k;
    }
    if ((e.boss || e.elite) && w.run.character === 'undertaker') {
      // Without this a lone hard enemy could starve him: no kills, so no cards to kill it with.
      // The two dice are one boss between them.
      const share = e.boss ? CHARACTER_RULES.undertaker.bossShare * (e.kind === 'snakeEyes' ? 2 : 1) : CHARACTER_RULES.undertaker.eliteShare;
      const slice = e.maxHp * share;
      w.director.toll = (w.director.toll ?? 0) + dealt / slice;
      while (w.director.toll >= 1) { w.director.toll -= 1; api.drawCards(w, 1); }
    }
    if (e.hp <= 0) kill(w, e, source);
  },

  hurtPlayer(w, amount, x, y, how = 'touch', by = null) {
    const p = w.player;
    if (w.status !== 'fighting' || !(amount > 0) || p.invuln > 0 || p.dashT > 0) return false;
    // What turns a hit away is asked first: vices that answer to being hit must not hear of one that never landed.
    const shieldFirst = [...w.run.vices].sort((a, b) => Number(b.id === 'rabbit_foot') - Number(a.id === 'rabbit_foot'));
    const prevented = shieldFirst.some((v) => viceById(v.id)?.hooks.hurt?.(w, api, amount, v) === false);
    // A prevented hit still grants the grace period, or the same attack would land next frame.
    p.invuln = TUNING.player.invuln;
    if (prevented) return false;
    if (w.run.laws.includes('double')) amount *= 2;
    const price = hitPrice(w.run) * amount;
    if (price > 0 && w.run.gold + w.goldEarned >= price) {
      w.goldEarned -= price;
      w.events.push({ t: 'playerHit', x: p.x, y: p.y, damage: 0, how, by, fromX: x, fromY: y });
      // The vice line is the one place the HUD will print any words it is handed.
      w.events.push({ t: 'viceTriggered', viceId: 'Paid in gold', text: `${price}` });
      addHitstop(w, TUNING.hitstop.playerHit);
      shove(w);
      return true;
    }
    p.hp = Math.max(0, p.hp - amount);
    const { stats } = w.run;
    stats.damageTaken += amount;
    w.events.push({ t: 'playerHit', x: p.x, y: p.y, damage: amount, how, by, fromX: x, fromY: y });
    if (by) stats.hurtBy = { ...stats.hurtBy, [by.kind]: (stats.hurtBy?.[by.kind] ?? 0) + amount };
    addHitstop(w, TUNING.hitstop.playerHit);
    // Harmless: only shows the direction the hit came from.
    api.spawnEffect(w, { kind: 'blast', x, y, dur: TUNING.damage.hurtMark, data: { hurt: 1 } });
    shove(w);
    if (p.hp <= 0) {
      w.status = 'dead';
      w.run.killedBy = { how, by: by?.kind ?? w.enemies.find((e) => e.boss && !e.dead)?.kind ?? null };
      w.events.push({ t: 'playerDied' });
    }
    return true;
  },

  heal(w, amount) {
    const p = w.player;
    const gained = Math.min(amount, p.maxHp - p.hp);
    if (w.status === 'dead' || !(gained > 0)) return;
    p.hp += gained;
    w.events.push({ t: 'heal', amount: gained });
  },

  addGold(w, amount, x = w.player.x, y = w.player.y) {
    if (amount > 0) {
      const scaled = amount * w.player.stats.goldMult;
      const rest = scaled - Math.floor(scaled);
      const gained = Math.floor(scaled) + (rest > 1e-9 && chance(w, rest) ? 1 : 0);
      if (gained <= 0) return;
      w.goldEarned += gained;
      w.run.stats.goldEarned += gained;
      w.events.push({ t: 'gold', amount: gained, x, y });
    } else if (amount < 0) {
      const taken = Math.min(-amount, Math.max(0, w.run.gold + w.goldEarned));
      if (taken <= 0) return;
      w.goldEarned -= taken;
      w.events.push({ t: 'goldStolen', amount: taken });
    }
  },

  drawCards,

  spawnShot(w, s) {
    const { speed, ...rest } = s;
    const shot: Shot = {
      id: w.nextId++, vx: Math.cos(s.angle) * speed, vy: Math.sin(s.angle) * speed, r: 5,
      kind: 'extra', suit: null, crit: false, pierce: 0, bounces: 0, knockback: 0, burn: false,
      life: TUNING.attack.extra.life, hit: [], targetId: null, dead: false, ...rest,
    };
    w.shots.push(shot);
    return shot;
  },

  spawnEffect(w, e) {
    const effect: Effect = {
      id: w.nextId++, t: 0, r: 0, angle: 0, len: 0, damage: 0, crit: false, knockback: 0,
      burn: false, suit: null, hit: [], data: {}, dead: false, ...e,
    };
    w.effects.push(effect);
    return effect;
  },

  spawnBullet(w, b) {
    const { speed, ...rest } = b;
    const bullet: Bullet = {
      id: w.nextId++, vx: Math.cos(b.angle) * speed, vy: Math.sin(b.angle) * speed, r: TUNING.bullet.radius,
      kind: 'pellet', life: TUNING.bullet.life, spin: 0, damage: 1, dead: false, by: w.acting ? sourceOf(w.acting) : null, ...rest,
    };
    w.bullets.push(bullet);
    // One sound per volley, however many bullets it holds.
    const last = w.events[w.events.length - 1];
    if (!(last?.t === 'enemyShoot' && last.x === b.x && last.y === b.y)) {
      w.events.push({ t: 'enemyShoot', x: b.x, y: b.y });
    }
    return bullet;
  },

  spawnEnemy(w, kind, x, y, opts = {}) {
    const affixes = opts.affixes ?? [];
    const e: Enemy = {
      id: w.nextId++, kind, boss: isBoss(kind), affixes: [...affixes],
      elite: opts.elite ?? affixes.length > 0,
      x, y, vx: 0, vy: 0, r: 14, hp: 1, maxHp: 1, spawnT: opts.spawnT ?? AI.spawnT,
      state: 'idle', stateT: 0, stateLen: 0, angle: 0, flash: 0, burn: 0, slow: 0,
      shielded: false, gold: 0, data: {}, dead: false,
    };
    enemies.init(w, e);
    if (opts.spawnT !== undefined) e.spawnT = opts.spawnT;
    if (opts.hpScale !== undefined) e.hp = e.maxHp = Math.max(1, Math.round(e.maxHp * opts.hpScale));
    w.enemies.push(e);
    w.events.push({ t: 'spawn', x, y, kind });
    return e;
  },

  explode(w, x, y, r, damage, opts = {}) {
    detonate(w, api, x, y, r, {
      damage, knockback: opts.knockback ?? 0, burn: opts.burn ?? false, suit: opts.suit ?? null, source: 'vice',
    });
  },

  hostileBlast(w, x, y, r, damage, by) {
    w.events.push({ t: 'explosion', x, y, r, hostile: true });
    api.spawnEffect(w, { kind: 'blast', x, y, r, dur: TUNING.attack.blastDur, data: { hostile: 1 } });
    const p = w.player;
    if ((p.x - x) ** 2 + (p.y - y) ** 2 < (r + p.r) ** 2) api.hurtPlayer(w, damage, x, y, 'blast', by);
  },

  clearBullets(w, x, y, r) {
    let n = 0;
    for (const b of w.bullets) {
      if (b.dead || (b.x - x) ** 2 + (b.y - y) ** 2 > (r + b.r) ** 2) continue;
      b.dead = true;
      n++;
      w.events.push({ t: 'bulletCleared', x: b.x, y: b.y });
    }
    return n;
  },

  nearestEnemy(w, x, y, maxDist = Infinity, except) {
    let best: Enemy | null = null;
    let bestD = maxDist * maxDist;
    for (const e of w.enemies) {
      if (e.dead || e.spawnT > 0) continue;
      const d = (e.x - x) ** 2 + (e.y - y) ** 2;
      if (d > bestD || except?.includes(e.id)) continue;
      bestD = d;
      best = e;
    }
    return best;
  },

  enemiesInRadius(w, x, y, r) {
    return w.enemies.filter((e) => !e.dead && e.spawnT <= 0 && (e.x - x) ** 2 + (e.y - y) ** 2 <= (r + e.r) ** 2);
  },

  blocked(w, x1, y1, x2, y2) {
    return w.obstacles.some((o) => !o.dead && segmentDistSq(o.x, o.y, x1, y1, x2, y2) < o.r * o.r);
  },
};

export function createWorld(run: RunState, node: MapNode): World {
  const stats = playerStats(run);
  const { w: width, h: height } = run.beyond ? BEYOND.arena : TUNING.arena;
  const seed = { rng: hashSeed(`${run.seed}:${run.act}:${node.id}`) };
  const hand = createHand(run, stats, seed);
  const marked = run.door === node.id && node.kind === 'fight';
  const world: World = {
    run, status: 'fighting', time: 0, realTime: 0, timeScale: stats.idleTime, burst: 0, hitstop: 0,
    arena: { w: width, h: height }, kind: node.kind, marked,
    depth: (run.beyond ? BEYOND.depth + (run.beyond.mode === 'endless' ? run.beyond.floor * ENDLESS.depthPerFloor : 0) : (run.act - 1) * SCALE.rowsPerAct) + node.row + 1 + (marked ? DOOR.shift[run.act - 1]! : 0),
    obstacles: [],
    player: {
      x: width / 2, y: height / 2, vx: 0, vy: 0, r: TUNING.player.radius, aim: -Math.PI / 2,
      hp: run.hp, maxHp: run.maxHp, invuln: 0, dashT: 0, dashX: 0, dashY: 0,
      dashCharges: stats.dashCharges, dashTimer: 0, gunTimer: 0, blood: run.blood, stats,
    },
    hand, enemies: [], bullets: [], shots: [], effects: [], pickups: [],
    wave: 0, waves: 0, director: {}, rule: null, rng: seed.rng, nextId: 1, kills: 0, goldEarned: 0, events: [],
  };
  layoutObstacles(world);
  director.start(world, api);
  eachVice(world, (hooks, self) => hooks.roomStart?.(world, api, self));
  world.rule = lawRule(run);
  return world;
}

function updateEnemies(w: World, dt: number): void {
  const d = TUNING.damage;
  const p = w.player;
  const decay = Math.exp(-d.knockbackDecay * dt);
  // Enemies born this step wait for the next one.
  const count = w.enemies.length;
  for (let i = 0; i < count; i++) {
    const e = w.enemies[i]!;
    if (e.dead) continue;
    e.flash = Math.max(0, e.flash - dt);
    if (e.spawnT > 0) { e.spawnT = Math.max(0, e.spawnT - dt); continue; }
    if (e.burn > 0) {
      const t = Math.min(dt, e.burn);
      e.burn -= t;
      e.data.burnAcc = (e.data.burnAcc ?? 0) + t;
      if (e.data.burnAcc >= d.burnTick - 1e-9 || e.burn <= 0) {
        api.damageEnemy(w, e, (e.data.burnDps ?? d.burnDps) * e.data.burnAcc, { source: 'burn' });
        e.data.burnAcc = 0;
        if (e.burn <= 0) e.data.burnDps = 0;
        if (e.dead) continue;
      }
    }
    w.acting = e;
    enemies.update(w, api, e, dt);
    w.acting = null;
    if (e.dead) continue;
    const pace = 1 - Math.min(1, e.slow) * d.slowStrength;
    e.slow = Math.max(0, e.slow - d.slowDecay * dt);
    const kbx = e.data.kbx ?? 0;
    const kby = e.data.kby ?? 0;
    e.x += (e.vx * pace + kbx) * dt;
    e.y += (e.vy * pace + kby) * dt;
    if (kbx || kby) {
      e.data.kbx = Math.abs(kbx) < 1 ? 0 : kbx * decay;
      e.data.kby = Math.abs(kby) < 1 ? 0 : kby * decay;
    }
    pushOut(e, e.r, w.obstacles);
    clampToArena(e, e.r, w.arena);
  }

  separate(w);

  for (const e of grid.query(p.x, p.y, p.r, near)) {
    if (e.dead || e.spawnT > 0) continue;
    const reach = e.r + p.r * TUNING.player.hurtScale;
    if ((e.x - p.x) ** 2 + (e.y - p.y) ** 2 >= reach * reach) continue;
    const damage = enemies.contactDamage(e);
    if (damage > 0) api.hurtPlayer(w, damage, e.x, e.y, 'touch', sourceOf(e));
  }
}

/** Soft push so a swarm never stacks into one point. Leaves `grid` current. */
function separate(w: World): void {
  grid.rebuild(w.enemies, w.arena);
  for (const a of w.enemies) {
    if (a.dead) continue;
    for (const b of grid.query(a.x, a.y, a.r, near)) {
      if (b.id <= a.id || b.dead) continue;
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      const min = a.r + b.r;
      const d2 = dx * dx + dy * dy;
      if (d2 >= min * min) continue;
      let dist = Math.sqrt(d2);
      if (dist === 0) { dx = 1; dy = 0; dist = 1; }
      const push = ((min - dist) * TUNING.separation.strength) / dist;
      // Bosses hold their ground; otherwise the lighter of the two gives way more.
      const wa = a.boss ? 0 : b.boss ? 1 : (b.r * b.r) / (a.r * a.r + b.r * b.r);
      const wb = b.boss ? 0 : 1 - wa;
      a.x -= dx * push * wa;
      a.y -= dy * push * wa;
      b.x += dx * push * wb;
      b.y += dy * push * wb;
    }
    clampToArena(a, a.r, w.arena);
  }
}

function updateBullets(w: World, worldDt: number, realDt: number): void {
  const p = w.player;
  const margin = TUNING.bullet.margin;
  for (const b of w.bullets) {
    if (b.dead) continue;
    const dt = b.own ? realDt : worldDt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.angle += b.spin * dt;
    b.life -= dt;
    if (b.life <= 0 || b.x < -margin || b.y < -margin || b.x > w.arena.w + margin || b.y > w.arena.h + margin) {
      b.dead = true;
      continue;
    }
    const block = obstacleAt(w.obstacles, b.x, b.y, b.r);
    if (block) {
      block.hp -= TUNING.obstacle.bulletDamage;
      if (block.hp <= 0) block.dead = true;
      b.dead = true;
      continue;
    }
    // Dashing or freshly hurt, bullets pass straight through.
    if (p.dashT > 0 || p.invuln > 0) continue;
    const reach = b.r + p.r * TUNING.player.hurtScale;
    if ((b.x - p.x) ** 2 + (b.y - p.y) ** 2 >= reach * reach) continue;
    b.dead = true;
    api.hurtPlayer(w, b.damage, b.x, b.y, b.kind, b.by ?? null);
  }
}

function collect(w: World, k: Pickup): void {
  k.dead = true;
  if (k.kind === 'gold') api.addGold(w, k.value, k.x, k.y);
  else if (k.kind === 'heart') api.heal(w, k.value);
  else api.drawCards(w, k.value);
}

/** Pickups move in real time so they never hang in the air while the world is stalled. */
function updatePickups(w: World, h: number, dt: number): void {
  const p = w.player;
  const cfg = TUNING.pickup;
  const vacuum = w.status === 'cleared';
  const drag = Math.exp(-cfg.drag * h);
  for (const k of w.pickups) {
    if (k.dead) continue;
    const dx = p.x - k.x;
    const dy = p.y - k.y;
    const d = Math.hypot(dx, dy);
    if (d < p.r + cfg.collect) { collect(w, k); continue; }
    if (vacuum || d < p.stats.pickupRadius) {
      const move = Math.min(d, (vacuum ? cfg.vacuumSpeed : cfg.speed) * h);
      k.x += (dx / d) * move;
      k.y += (dy / d) * move;
    } else {
      k.x += k.vx * h;
      k.y += k.vy * h;
      k.vx *= drag;
      k.vy *= drag;
      clampToArena(k, cfg.collect, w.arena);
      k.life -= dt;
      if (k.life <= 0) k.dead = true;
    }
  }
}

function substep(w: World, input: FrameInput, h: number, dash: boolean): void {
  const moving = movePlayer(w, api, input, h, dash);
  const p = w.player;
  if (p.dashT > 0 || w.burst > 0 || w.status === 'cleared') w.timeScale = 1;
  else {
    const idle = p.stats.idleTime;
    // In a Hold room's spotlight time runs whether the player does or not.
    const target = spotlit(w) ? 1 : idle + (1 - idle) * moving;
    const rate = target > w.timeScale ? TUNING.timeEaseRate.start : TUNING.timeEaseRate.stop;
    w.timeScale += (target - w.timeScale) * (1 - Math.exp(-rate * h));
  }
  const dt = h * w.timeScale;
  w.burst = Math.max(0, w.burst - dt);
  w.time += dt;

  const fighting = w.status === 'fighting';
  if (fighting) {
    eachVice(w, (hooks, self) => hooks.tick?.(w, api, dt, self));
    // Whatever blocks the draw has to say so again every step.
    w.hand.drawBlocked = false;
    updateEnemies(w, dt);
    // A killing blow must not be followed by a blood heal.
    if (alive(w)) updatePlayer(w, api, dt);
  } else grid.rebuild(w.enemies, w.arena);
  updateShots(w, api, dt, grid);
  updateEffects(w, api, dt);
  updateBullets(w, dt, h);
  updatePickups(w, h, dt);

  if (w.status === 'fighting') {
    updateDraw(w, dt);
    // The director sets off the blasts still pending, and the last one can kill the player just as it finds the
    // room empty: the death stands.
    if (director.update(w, api, dt) && alive(w)) {
      w.status = 'cleared';
      api.clearBullets(w, p.x, p.y, Infinity);
      w.events.push({ t: 'cleared' });
    }
  }

  compact(w.enemies);
  compact(w.bullets);
  compact(w.shots);
  compact(w.effects);
  compact(w.pickups);
  compact(w.obstacles);
}

// A function, so the check is not narrowed away: playing a hand can end the room.
const alive = (w: World): boolean => w.status !== 'dead';

/** Advances the room by one frame of `realDt` real seconds. */
export function step(w: World, input: FrameInput, realDt: number): void {
  if (w.status === 'dead' || !(realDt > 0)) return;
  w.realTime += realDt;
  const pending = privateOf(w);
  applySelection(w, input);
  if (input.dash) pending.dash = TUNING.player.inputBuffer;
  pending.play ||= input.play;
  pending.discard ||= input.discard;

  if (w.hitstop > 0) {
    w.hitstop = Math.max(0, w.hitstop - realDt);
    refreshPreview(w);
    return;
  }
  const { play, discard } = pending;
  pending.play = pending.discard = false;
  // A dash pressed mid-dash or a moment before a charge returns fires as soon as it can.
  const dash = pending.dash > 0 && w.player.dashT <= 0 && w.player.dashCharges > 0;
  pending.dash = dash ? 0 : Math.max(0, pending.dash - realDt);

  if (w.status === 'fighting') {
    // Aim from this frame's input, not the last step's.
    w.player.aim = Math.atan2(input.aimY - w.player.y, input.aimX - w.player.x);
    if (play) playSelected(w, api, { x: input.aimX, y: input.aimY });
    if (discard) discardSelected(w, api);
  }

  const n = Math.max(1, Math.ceil(realDt / TUNING.maxStep - 1e-6));
  for (let i = 0; i < n && alive(w); i++) substep(w, input, realDt / n, dash && i === 0);
  refreshPreview(w);
}

/** Writes the room's results back to the run. Safe to call more than once. */
export function finishRoom(w: World): void {
  const state = privateOf(w);
  if (state.finished) return;
  state.finished = true;
  const run = w.run;
  const p = w.player;
  if (w.status !== 'dead') {
    for (const k of w.pickups) if (!k.dead) collect(w, k);
    compact(w.pickups);
  }
  const hp = p.hp;
  const gold = w.goldEarned;
  run.hp = w.status === 'dead' ? 0 : Math.min(run.maxHp, hp);
  run.blood = p.blood;
  run.gold = Math.max(0, run.gold + gold);
  run.stats.worldTime += w.time;
  run.stats.realTime += w.realTime;
  if (w.status !== 'cleared') return;
  run.stats.roomsCleared++;
  if (w.marked && !run.aces.includes(run.act)) run.aces.push(run.act);
  if (run.laws.includes('lastwords')) p.hp = Math.min(p.maxHp, p.hp + 1);
  eachVice(w, (hooks, self) => hooks.roomEnd?.(w, self));
  // Hooks may have changed the world's copy rather than the run's.
  run.hp = Math.max(0, Math.min(run.maxHp, run.hp + p.hp - hp));
  run.blood += p.blood - run.blood;
  run.gold = Math.max(0, run.gold + w.goldEarned - gold);
}
