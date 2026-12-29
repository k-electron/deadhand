import { Application, Container, Rectangle, RendererType, Sprite, Texture } from 'pixi.js';
import type { GameRenderer } from '../game/contracts';
import type { GameEvent, HandType, Settings, SidearmId, Vec, World } from '../shared/types';
import { ENEMY_INFO } from '../sim/enemies';
import { Aim } from './aim';
import { Blame } from './blame';
import { Threats } from './threats';
import { aimed, lens } from './aim-point';
import { bakeAtlas, type Atlas } from './art/atlas';
import { BOSS_ART } from './art/bosses';
import { ENEMY_ART } from './art/enemies';
import { MISC_ART } from './art/misc';
import { PLAYER_ART } from './art/player';
import { SIDEARM_ART } from './art/sidearms';
import { Camera } from './camera';
import { Effects } from './effects';
import { Enemies } from './enemies';
import { DamageNumbers } from './numbers';
import { C, SUIT_COLOR, suitColor } from './palette';
import { Particles } from './particles';
import { PlayerView } from './player';
import { Projectiles } from './projectiles';
import { Quality } from './quality';
import { Table } from './table';
import { ObjectiveMarks } from './objective';
import { Telegraphs } from './telegraphs';
import { DeathScene, HOLD } from './death';
import { createPrintFilter } from './print';
import { Punctuation } from './punctuate';
import { Stall } from './stall';
import { Keyed, Stamps, type View } from './views';

/** Shake, then zoom punch, per hand. */
const HAND_WEIGHT: Record<HandType, readonly [number, number]> = {
  high: [0.08, 0], pair: [0.12, 0], twoPair: [0.18, 0.005], three: [0.3, 0.012], straight: [0.42, 0.025],
  flush: [0.45, 0.028], fullHouse: [0.4, 0.025], four: [0.5, 0.035], straightFlush: [0.65, 0.05],
  royal: [0.9, 0.08], five: [0.75, 0.07],
};

/** How far each sidearm jumps in the hand, in art units. */
const GUN_KICK: Record<SidearmId, number> = { peacemaker: 3, sawedoff: 8, derringer: 10, rifle: 7, twins: 2, letter: 4 };

const IDLE_W = 1280;
const IDLE_H = 800;
const IDLE_STEP = 1 / 20;
/** The colour of the lamp over each act's table. */
const LAMP: Record<1 | 2 | 3, readonly [number, number, number]> = { 1: [1, 0.72, 0.42], 2: [0.75, 0.95, 0.62], 3: [0.93, 0.9, 0.82] };

interface ObstacleView extends View { root: Sprite; hp: number }

async function createApp(host: HTMLElement): Promise<Application> {
  const options = {
    background: C.black,
    antialias: true,
    autoDensity: true,
    autoStart: false,
    resolution: Math.min(window.devicePixelRatio || 1, 2),
    width: host.clientWidth || window.innerWidth,
    height: host.clientHeight || window.innerHeight,
  };
  const app = new Application();
  try {
    await app.init({ ...options, preference: 'webgl' });
    return app;
  } catch (err) {
    console.warn('WebGL unavailable, trying any backend', err);
    const fallback = new Application();
    await fallback.init(options);
    return fallback;
  }
}

function vignetteTexture(): Texture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  const grad = g.createRadialGradient(size / 2, size / 2, size * 0.24, size / 2, size / 2, size * 0.7);
  grad.addColorStop(0, 'rgba(10,4,5,0)');
  grad.addColorStop(0.6, 'rgba(10,4,5,0.45)');
  grad.addColorStop(1, 'rgba(10,4,5,1)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return Texture.from(canvas);
}

class Renderer implements GameRenderer {
  private readonly camera = new Camera();
  private readonly tex: Atlas;
  private readonly bossTex: Atlas;
  /** Everything the print pass covers. */
  private readonly scene = new Container();
  private readonly world = new Container();
  private readonly idle = new Container();
  private readonly table: Table;
  private readonly idleTable: Table;
  private readonly idleCards: ReturnType<Table['cards']>;
  private readonly vignette = new Sprite(vignetteTexture());
  private readonly print: ReturnType<typeof createPrintFilter> | null;
  private readonly stall = new Stall();
  private readonly quality = new Quality();
  private low = false;
  private lastFrame = 0;
  /** Real time since the last draw of the table behind the menus. */
  private idleWait = Infinity;
  private readonly punctuation: Punctuation;
  private readonly death: DeathScene;
  private readonly enemies: Enemies;
  private readonly player: PlayerView;
  private readonly projectiles: Projectiles;
  private readonly telegraphs: Telegraphs;
  private readonly objective: ObjectiveMarks;
  private readonly effects: Effects;
  private readonly particles: Particles;
  private readonly numbers = new DamageNumbers();
  private readonly aim: Aim;
  private readonly threats: Threats;
  private readonly blame: Blame;
  private readonly pickups: Stamps;
  private readonly obstacleLayer = new Container();
  private readonly obstacles: Keyed<ObstacleView>;
  private current: World | null = null;
  private clock = 0;
  private ghostTimer = 0;
  private alive = true;
  private rect = { left: 0, top: 0 };
  private pointer: Vec | null = null;

  constructor(private readonly app: Application, private readonly host: HTMLElement, private settings: Settings) {
    this.tex = bakeAtlas(app.renderer, [...ENEMY_ART, ...PLAYER_ART, ...SIDEARM_ART, ...MISC_ART]);
    this.bossTex = bakeAtlas(app.renderer, BOSS_ART);
    this.table = new Table(this.tex);
    this.idleTable = new Table(this.tex);
    this.enemies = new Enemies(this.tex, this.bossTex);
    this.player = new PlayerView(this.tex);
    this.projectiles = new Projectiles(this.tex);
    this.telegraphs = new Telegraphs(this.tex);
    this.objective = new ObjectiveMarks(this.tex);
    this.effects = new Effects(this.tex);
    this.particles = new Particles(this.tex);
    this.aim = new Aim(this.tex);
    this.threats = new Threats(this.tex);
    this.blame = new Blame(this.tex);
    this.punctuation = new Punctuation(this.tex);
    this.death = new DeathScene(this.tex);
    this.pickups = new Stamps(this.tex);
    this.obstacles = new Keyed(this.obstacleLayer, () => {
      const root = new Sprite();
      root.anchor.set(0.5);
      return { root, id: 0, seen: 0, fresh: true, hp: 0 };
    });

    this.idleTable.build(IDLE_W, IDLE_H, 1);
    this.idleCards = this.idleTable.cards(IDLE_W, IDLE_H);
    this.idle.addChild(this.idleTable.root, this.idleCards.root);

    // Back to front. Bullets sit above all decoration; only warnings, the player and the reticle cover them.
    this.world.addChild(
      this.table.root,
      this.particles.stainLayer,
      this.effects.ground.root,
      this.aim.preview.root,
      this.objective.ground.root,
      this.projectiles.halos.root,
      this.telegraphs.ground.root,
      this.obstacleLayer,
      this.pickups.root,
      this.particles.cutLayer,
      this.death.ground,
      this.enemies.root,
      this.telegraphs.status.root,
      this.objective.over.root,
      this.effects.air.root,
      this.particles.root,
      this.death.air,
      this.projectiles.shotLayer,
      this.numbers.root,
      this.player.ground,
      this.projectiles.paths.root,
      this.projectiles.bulletLayer,
      this.telegraphs.top.root,
      this.player.root,
      this.aim.reticle.root,
      this.threats.marks.root,
    );
    this.scene.addChild(this.world, this.idle);
    this.vignette.alpha = 0;
    app.stage.addChild(this.scene, this.vignette, this.blame.root, this.punctuation.root);

    this.print = app.renderer.type === RendererType.WEBGL ? createPrintFilter() : null;
    if (this.print) this.scene.filters = [this.print.filter];

    window.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'touch') this.pointer = { x: e.clientX, y: e.clientY };
    });
    new ResizeObserver(() => this.resize()).observe(host);
    this.applySettings(settings);
    this.resize();
    this.setWorld(null);
    lens.toScreen = (x, y) => this.worldToScreen(x, y);
  }

  applySettings(s: Settings): void {
    this.settings = s;
    this.particles.setCalm(s.reducedMotion);
    if (!s.damageNumbers) this.numbers.clear();
  }

  resize(): void {
    const w = this.host.clientWidth || window.innerWidth;
    const h = this.host.clientHeight || window.innerHeight;
    this.app.renderer.resize(w, h, Math.min(window.devicePixelRatio || 1, 2));
    this.camera.resize(w, h);
    this.vignette.setSize(w, h);
    this.scene.filterArea = new Rectangle(0, 0, w, h);
    // Resizing wipes the canvas, so the menu table has to be drawn again.
    this.idleWait = Infinity;
    const r = this.app.canvas.getBoundingClientRect();
    this.rect = { left: r.left, top: r.top };
  }

  screenToWorld(x: number, y: number): Vec {
    return this.camera.toWorld(x - this.rect.left, y - this.rect.top);
  }

  worldToScreen(x: number, y: number): Vec {
    const p = this.camera.toScreen(x, y);
    return { x: p.x + this.rect.left, y: p.y + this.rect.top };
  }

  setWorld(w: World | null): void {
    this.current = w;
    this.camera.reset();
    this.enemies.clear();
    this.obstacles.clear();
    this.projectiles.clear();
    this.particles.clear();
    this.numbers.clear();
    this.telegraphs.clear();
    this.objective.clear();
    this.effects.clear();
    this.aim.clear();
    this.threats.clear();
    this.blame.clear();
    lens.blame = null;
    this.stall.reset();
    this.punctuation.clear();
    this.death.clear();
    this.alive = true;
    this.idleWait = Infinity;
    this.world.visible = !!w;
    this.idle.visible = !w;
    if (w) this.table.build(w.arena.w, w.arena.h, w.run.act);
  }

  frame(w: World | null, events: readonly GameEvent[], realDt: number): void {
    if (w !== this.current) this.setWorld(w);
    this.clock += realDt;
    // realDt is clamped for the simulation, so the frame rate is measured here.
    const now = performance.now();
    this.low = this.quality.update(now - this.lastFrame, Math.min(this.app.screen.width, this.app.screen.height) <= 400);
    this.lastFrame = now;
    if (w) this.drawWorld(w, events, realDt);
    else {
      // Menus dim the table almost out, so its slow drift needs only a slow redraw.
      this.idleWait += realDt;
      if (this.idleWait < IDLE_STEP) return;
      this.idleWait = 0;
      this.camera.cover(this.idle, IDLE_W, IDLE_H);
      this.idleCards.update(this.settings.reducedMotion ? 40 : 40 + this.clock);
      if (this.print) this.print.filter.enabled = false;
      this.vignette.alpha = 0.55;
    }
    this.app.renderer.render(this.app.stage);
  }

  private drawWorld(w: World, events: readonly GameEvent[], dt: number): void {
    const motion = !this.settings.reducedMotion;
    const idle = w.player.stats.idleTime;
    const stalled = w.status === 'fighting' ? Math.max(0, Math.min(1, (1 - w.timeScale) / (1 - Math.min(0.9, idle)))) : 0;
    this.stall.update(stalled, dt);
    const fxDt = this.death.frozen ? 0 : dt * Math.max(0.25, w.timeScale);

    // Events first: kills need the views that are about to disappear.
    for (const ev of events) this.event(ev, w, motion);

    this.drawObstacles(w);
    this.drawPickups(w);
    this.enemies.lit = this.blame.lit;
    this.enemies.update(w);
    this.telegraphs.update(w);
    this.objective.update(w, motion);
    this.effects.update(w);
    this.projectiles.update(w, this.stall.slow, this.stall.wave, motion);
    this.player.update(w, dt, this.alive && w.status !== 'dead');
    if (w.status === 'dead') this.aim.clear();
    else this.aim.update(w, aimed.point ?? (this.pointer && this.screenToWorld(this.pointer.x, this.pointer.y)));
    this.afterimages(w, dt, motion);
    this.particles.update(fxDt, dt);
    this.numbers.update(dt, motion);
    this.death.update(dt);
    this.camera.follow(this.world, w, dt, this.settings.shake, motion);
    this.threats.update(w, this.camera, this.app.screen.width, this.app.screen.height);
    const sw = this.app.screen.width, sh = this.app.screen.height;
    this.blame.update(w, this.camera, this.world, dt, sw, sh, motion);
    lens.blame = this.blame.keep ?? null;
    const boss = w.enemies.find((e) => e.boss && !e.dead);
    const keep = this.blame.keep ?? (boss && { ...this.camera.toScreen(boss.x, boss.y), half: boss.r * 1.4 * this.camera.zoom });
    this.grade(w, motion, this.punctuation.update(dt, sw, sh, motion, keep));
  }

  /** Feeds the print pass. Runs after the camera so dots and the wave sit where the table is drawn. */
  private grade(w: World, motion: boolean, cut: number): void {
    const print = this.print;
    if (!print) {
      this.vignette.alpha = 0.22 + this.stall.wave * 0.4;
      return;
    }
    // The cheap path has no full-screen pass at all while time runs.
    const idle = this.low && cut <= 0 && this.stall.wave <= 0 && this.stall.slow < 0.02;
    print.filter.enabled = !idle;
    this.vignette.alpha = idle ? 0.22 : 0;
    if (idle) return;
    const sw = this.app.screen.width, sh = this.app.screen.height;
    const p = this.camera.toScreen(w.player.x, w.player.y);
    const u = print.uniforms;
    u.uTime.set([this.stall.slow, this.stall.wave, this.low ? 0 : 1, w.time]);
    u.uFocus.set([p.x, p.y, Math.hypot(Math.max(p.x, sw - p.x), Math.max(p.y, sh - p.y)) + 8, this.camera.zoom]);
    u.uView.set([this.world.x, this.world.y, this.world.pivot.x, this.world.pivot.y]);
    u.uLamp.set([(sw * 0.5 + p.x) / 2, (sh * 0.46 + p.y) / 2, Math.max(sw, sh) * 0.46, Math.max(sh, sw * 0.62) * 0.52]);
    u.uTint.set([...LAMP[w.run.act], motion ? 1 : 0]);
    u.uCut.set([cut, Math.max(7, 6 / this.camera.zoom), 0, 0]);
  }

  private afterimages(w: World, dt: number, motion: boolean): void {
    const p = w.player;
    this.ghostTimer -= dt;
    if (!motion || p.dashT <= 0 || this.ghostTimer > 0) return;
    this.ghostTimer = 0.028;
    const left = Math.cos(p.aim) < 0 ? -1.22 : 1.22;
    this.particles.ghost(this.tex('p.body:rim'), p.x, p.y, C.bone, 0.5, 0.22, left, 1.22);
  }

  private drawObstacles(w: World): void {
    this.obstacles.begin();
    for (const o of w.obstacles) {
      if (o.dead) continue;
      const v = this.obstacles.get(o.id);
      if (!v.fresh && o.hp < v.hp) this.chips(o.x, o.y, 4);
      v.hp = o.hp;
      const f = o.hp / o.maxHp;
      v.root.texture = this.tex(`obs.${f > 0.66 ? 3 : f > 0.33 ? 2 : 1}`);
      v.root.position.set(o.x, o.y - 4);
      v.root.scale.set(o.r / 41);
    }
    this.obstacles.end((v) => this.chips(v.root.x, v.root.y, 16));
  }

  private chips(x: number, y: number, n: number): void {
    this.particles.burst({ key: 'px.dot', x, y, n, tints: [C.boneDim, 0x6b6152, 0x7a6438], speed: 190, life: 0.55, size: 0.8, gravity: 320, jitter: 24 });
  }

  private drawPickups(w: World): void {
    const s = this.pickups;
    s.begin();
    for (const k of w.pickups) {
      if (k.dead) continue;
      const bob = Math.sin(w.realTime * 5 + k.id) * 2;
      const fade = k.life < 4 ? 0.4 + 0.6 * Math.abs(Math.sin(k.life * 4)) : 1;
      s.put('px.disc', k.x, k.y + 9, C.black, 0.4 * fade, 0, 9 / 64, 4 / 64);
      const flip = k.kind === 'gold' ? Math.max(0.18, Math.abs(Math.cos(w.realTime * 4 + k.id))) : 1;
      s.put(`pk.${k.kind}`, k.x, k.y + bob, 0xffffff, fade, 0, flip, 1);
      const glint = (w.realTime * 0.8 + k.id * 0.37) % 1;
      if (glint < 0.3) s.put('px.spark', k.x + 7, k.y - 8 + bob, C.white, fade * Math.sin((glint / 0.3) * Math.PI), glint * 5, 0.7);
    }
    s.end();
  }

  private sparkle(x: number, y: number, n: number, tint: number = C.gold): void {
    this.particles.burst({ key: 'px.spark', x, y, n, tints: [tint, C.white], speed: 110, life: 0.6, size: 0.9, drag: 3, gravity: -30, shrink: true, jitter: 14 });
  }

  private splash(x: number, y: number, n: number, tints: readonly number[], speed: number, size = 1): void {
    this.particles.burst({ key: 'px.scrap', x, y, n, tints, speed, life: 0.6, size, drag: 5, gravity: 90 });
  }

  private ringOut(x: number, y: number, r: number, tint: number, key = 'px.ringThin'): void {
    this.particles.ghost(this.tex(key), x, y, tint, 0.85, 0.2, r / 64);
  }

  private kill(ev: Extract<GameEvent, { t: 'kill' }>, motion: boolean): void {
    const view = this.enemies.nearest(ev.kind, ev.x, ev.y);
    const big = ev.boss ? 3.2 : ev.elite ? 1.8 : 1;
    if (view) {
      const k = view.art.scale.x;
      const piece = (s: Sprite): void => {
        if (!s.visible) return;
        this.particles.cut(s.texture, view.root.x + s.x * k, view.root.y + s.y * k, s.scale.x * k, s.scale.y * k, s.rotation);
      };
      piece(view.body);
      if (ev.kind === 'chip' || ev.kind === 'roulette' || ev.kind === 'snakeEyes' || ev.kind === 'pilot' || ev.kind === 'bookmaker') { piece(view.a); piece(view.b); }
      this.enemies.forget(view);
    }
    this.particles.stain(ev.x, ev.y + 4, 0.85 * big, C.redDeep);
    this.splash(ev.x, ev.y, 7 * big, [C.red, C.redDark, C.bone, C.ink], 250 * Math.sqrt(big), Math.sqrt(big));
    this.particles.burst({ key: 'px.splat', x: ev.x, y: ev.y, n: 2 * big, tints: [C.red, C.redDark], speed: 90 * big, life: 0.22, size: 0.24 * Math.sqrt(big), shrink: true, spin: 3 });
    if (ev.kind === 'chip' || ev.kind === 'ante' || ev.kind === 'roulette') {
      this.particles.burst({ key: 'px.shard', x: ev.x, y: ev.y, n: 7, tints: [C.red, C.bone], speed: 260, life: 0.6, gravity: 240 });
    }
    if (ev.elite || ev.boss) this.sparkle(ev.x, ev.y, 12 * big);
    if (ev.boss) {
      this.punctuation.hit('Paid in full', [], motion);
      this.ringOut(ev.x, ev.y, 240, C.bone, 'px.ring');
      this.particles.burst({ key: 'suit.S', x: ev.x, y: ev.y, n: 20, tints: [C.bone, C.gold, C.red], speed: 460, life: 1.4, size: 1.3, drag: 2.4, jitter: 40 });
    }
    if (motion) this.camera.shake(ev.boss ? 1 : ev.elite ? 0.35 : 0.05);
  }

  /** The sidearm speaks: its gun swings to the line of fire and flashes there. */
  private muzzle(w: World, motion: boolean): void {
    const p = w.player;
    const gun = w.run.sidearm;
    // The shots just leaving say where they went; a volley of two guns has two bearings.
    const angles: number[] = [];
    for (const s of w.shots) {
      if (s.kind !== 'gun' || s.dead || s.hit.length || (s.x - p.x) ** 2 + (s.y - p.y) ** 2 > 45 ** 2) continue;
      if (angles.every((a) => Math.abs(Math.atan2(Math.sin(s.angle - a), Math.cos(s.angle - a))) > (gun === 'sawedoff' ? 1 : 0.02))) angles.push(s.angle);
    }
    // A spread is one blast: its middle pellet is the gun's line.
    if (gun === 'sawedoff') {
      const pellets = w.shots.filter((s) => s.kind === 'gun' && !s.dead && (s.x - p.x) ** 2 + (s.y - p.y) ** 2 < 45 ** 2);
      if (pellets.length) angles.splice(0, angles.length, pellets[pellets.length >> 1]!.angle);
    }
    if (!angles.length) return;
    this.player.fired(angles, motion ? GUN_KICK[gun] : 0);
    if (motion && GUN_KICK[gun] > 4) this.player.kick(GUN_KICK[gun] * 0.6);
    const [life, size] = gun === 'sawedoff' || gun === 'derringer' || gun === 'rifle' ? [0.13, 1] : [0.08, 0.9];
    for (const hand of gun === 'twins' ? ([0, 1] as const) : ([0] as const)) {
      const at = this.player.muzzle(w, hand);
      const angle = angles[hand] ?? angles[0]!;
      this.particles.ghost(this.tex(`mz.${gun}`), at.x, at.y, 0xffffff, 0.95, life, size, size, angle);
    }
    if (gun === 'derringer') this.ringOut(p.x + Math.cos(angles[0]!) * 40, p.y + Math.sin(angles[0]!) * 40, 30, C.gold);
  }

  private event(ev: GameEvent, w: World, motion: boolean): void {
    const p = w.player;
    const fx = this.particles;
    switch (ev.t) {
      case 'shoot':
        this.muzzle(w, motion);
        break;
      case 'enemyShoot':
        fx.ghost(this.tex('px.burst'), ev.x, ev.y, C.redLight, 0.6, 0.08, 0.22);
        break;
      case 'handPlayed': {
        const [shake, punch] = HAND_WEIGHT[ev.score.type];
        this.camera.shake(shake);
        this.camera.punch(punch);
        if (motion) this.player.kick(5 + shake * 8);
        this.punctuation.hand(ev.score.type, ev.score.scoring, motion);
        const suit = ev.score.scoring[0]?.suit ?? null;
        const color = suitColor(suit);
        for (const card of ev.score.scoring) {
          fx.burst({ key: `sh.card${card.suit}`, x: ev.x, y: ev.y, n: 1, tints: [0xffffff], speed: 240, life: 0.45, size: 0.9, angle: ev.angle + Math.PI, spread: 2.2 });
        }
        fx.burst({ key: `suit.${suit ?? 'S'}`, x: ev.x, y: ev.y, n: 4 + shake * 16, tints: [color, C.bone], speed: 160 + shake * 260, life: 0.5, size: 0.7, angle: ev.angle, spread: 1.5 });
        if (shake >= 0.4) {
          this.ringOut(ev.x, ev.y, 60 + shake * 90, color, 'px.ring');
        }
        break;
      }
      case 'hit': {
        const color = ev.suit ? SUIT_COLOR[ev.suit] : C.bone;
        this.splash(ev.x, ev.y, ev.crit ? 6 : 2, [color, C.bone, C.red], ev.crit ? 230 : 150, 0.8);
        if (ev.crit) fx.ghost(this.tex('px.burst'), ev.x, ev.y, C.gold, 0.8, 0.1, 0.42);
        if (this.settings.damageNumbers) {
          const e = w.enemies.find((o) => o.id === ev.enemyId);
          this.numbers.add(ev.x, ev.y - (e?.r ?? 14) - 10, ev.damage, ev.crit, ev.enemyId);
        }
        break;
      }
      case 'kill':
        this.kill(ev, motion);
        break;
      case 'spawn':
        this.ringOut(ev.x, ev.y, 40, C.red);
        break;
      case 'telegraph':
        this.telegraphs.event(ev, w);
        break;
      case 'explosion':
        this.ringOut(ev.x, ev.y, ev.r * 1.2, ev.hostile ? C.redLight : C.bone);
        this.splash(ev.x, ev.y, 8 + ev.r / 12, ev.hostile ? [C.red, C.redDark, C.ink] : [C.bone, C.gold, C.ink], 120 + ev.r * 2.2, 1.1);
        fx.stain(ev.x, ev.y, Math.min(2.4, ev.r / 55), C.black);
        this.camera.shake(Math.min(0.4, ev.r / 320));
        break;
      case 'playerHit':
        this.camera.shake(0.65);
        this.camera.punch(0.04);
        this.splash(p.x, p.y, 12, [C.bone, C.red, C.white], 260, 1);
        this.blame.show(ev);
        break;
      case 'playerDied':
        this.alive = false;
        // Who did it is read first; the stamp comes down with the hat.
        this.punctuation.hit('Dead hand', [], motion, HOLD);
        this.blame.die();
        fx.cut(this.tex('p.bare'), p.x, p.y, 1.3, 1.3, 0);
        this.death.start(p.x, p.y, Math.cos(p.aim) < 0 ? 1 : -1, motion);
        fx.stain(p.x, p.y + 6, 1.8, C.redDark);
        this.splash(p.x, p.y, 40, [C.bone, C.boneDim, C.red], 340, 1.4);
        this.camera.shake(1);
        break;
      case 'dash':
        fx.burst({ key: 'px.dot', x: ev.x, y: ev.y + 10, n: 7, tints: [C.boneDim], speed: 120, life: 0.35, size: 0.7, angle: Math.atan2(-ev.dy, -ev.dx), spread: 1.4, shrink: true });
        break;
      case 'heal':
        fx.burst({ key: 'suit.H', x: p.x, y: p.y - 12, n: 4 + ev.amount * 3, tints: [SUIT_COLOR.H, C.bone], speed: 90, life: 0.8, size: 0.8, gravity: -80, jitter: 20 });
        break;
      case 'gold':
        if (ev.amount > 0) this.sparkle(ev.x, ev.y, 3 + Math.min(10, ev.amount));
        break;
      case 'goldStolen':
        fx.burst({ key: 'px.dot', x: p.x, y: p.y, n: Math.min(14, ev.amount), tints: [C.gold, C.goldDark], speed: 200, life: 0.6, gravity: 300 });
        break;
      case 'bulletCleared':
        fx.ghost(this.tex('px.spark'), ev.x, ev.y, C.bone, 0.8, 0.16, 1.1);
        break;
      case 'shatter':
        fx.burst({ key: 'px.shard', x: p.x, y: p.y - 10, n: 16, tints: [C.white, C.frost], speed: 280, life: 0.7, gravity: 260 });
        this.camera.shake(0.2);
        break;
      case 'discard':
        fx.burst({ key: 'sh.card', x: p.x, y: p.y, n: ev.count, tints: [0xffffff], speed: 170, life: 0.45, size: 0.7, gravity: 160 });
        break;
      case 'viceTriggered':
        this.sparkle(p.x, p.y - 26, 4);
        break;
      case 'bossIntro':
        this.camera.shake(0.5);
        this.punctuation.hit(ENEMY_INFO[ev.kind].name, [], motion);
        break;
      case 'bossPhase':
        this.camera.shake(0.7);
        this.camera.punch(0.05);
        for (const e of w.enemies) if (e.boss) { this.ringOut(e.x, e.y, 320, C.bone, 'px.ring'); this.splash(e.x, e.y, 26, [C.red, C.gold, C.bone], 420, 1.5); }
        break;
      case 'cleared':
        fx.burst({ key: 'px.scrap', x: p.x, y: p.y - 40, n: 60, tints: [C.bone, C.gold, C.red, SUIT_COLOR.S, SUIT_COLOR.C], speed: 420, life: 1.4, size: 1.2, drag: 2.5, gravity: 200 });
        break;
    }
  }
}

export async function createRenderer(host: HTMLElement, settings: Settings): Promise<GameRenderer> {
  const app = await createApp(host);
  app.canvas.style.display = 'block';
  app.canvas.style.touchAction = 'none';
  host.appendChild(app.canvas);
  return new Renderer(app, host, settings);
}
