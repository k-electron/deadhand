import { Container, Sprite } from 'pixi.js';
import type { Bullet, Shot, World } from '../shared/types';
import type { Atlas } from './art/atlas';
import { C, suitColor } from './palette';
import { Keyed, Stamps, type View } from './views';

interface Proj extends View { root: Sprite }

const pool = (layer: Container): Keyed<Proj> => new Keyed(layer, () => {
  const root = new Sprite();
  root.anchor.set(0.5);
  return { root, id: 0, seen: 0, fresh: true };
});

/** Enemy and player projectiles. Bullets live in their own layer so nothing decorative covers them. */
export class Projectiles {
  readonly bulletLayer = new Container();
  readonly shotLayer = new Container();
  /** Clean black knock-outs under bullets and their paths, so the stopped print never competes with them. */
  readonly halos: Stamps;
  /** Predicted paths, drawn under everything that flies. */
  readonly paths: Stamps;
  private readonly tails: Stamps;
  private readonly bullets: Keyed<Proj>;
  private readonly shots: Keyed<Proj>;

  constructor(private readonly tex: Atlas) {
    this.paths = new Stamps(tex);
    this.tails = new Stamps(tex);
    this.halos = new Stamps(tex);
    const shotSprites = new Container();
    this.shotLayer.addChild(this.tails.root, shotSprites);
    this.shots = pool(shotSprites);
    this.bullets = pool(this.bulletLayer);
  }

  clear(): void {
    this.bullets.clear();
    this.shots.clear();
    for (const s of [this.paths, this.tails, this.halos]) { s.begin(); s.end(); }
  }

  /** `slow` is how far time has stalled, `wave` how far the stopped print has spread, both 0..1. */
  update(w: World, slow: number, wave: number, motion: boolean): void {
    this.halos.begin();
    if (wave > 0) this.halos.put('px.disc', w.player.x, w.player.y + 2, C.black, wave * 0.9, 0, (30 * (w.player.r / 13)) / 64);
    this.paths.begin();
    this.bullets.begin();
    for (const b of w.bullets) if (!b.dead) this.bullet(b, w, slow, wave, motion);
    this.bullets.end();
    this.paths.end();
    this.halos.end();

    this.tails.begin();
    this.shots.begin();
    for (const s of w.shots) if (!s.dead) this.shot(s, w, motion);
    this.shots.end();
    this.tails.end();
  }

  private bullet(b: Bullet, w: World, slow: number, wave: number, motion: boolean): void {
    const v = this.bullets.get(b.id);
    const s = v.root;
    const speed = Math.hypot(b.vx, b.vy);
    const heading = speed > 1 ? Math.atan2(b.vy, b.vx) : b.angle;
    if (v.fresh) s.texture = this.tex(`bl.${b.kind}`);
    s.position.set(b.x, b.y);
    const k = (b.r / 8) * 1.08;
    s.scale.set(k);
    if (b.kind === 'card') s.rotation = heading + Math.sin(w.time * 9 + b.id) * 0.25;
    else if (b.kind === 'pellet') {
      s.rotation = heading;
      s.scale.set(k * (1 + Math.sin(w.time * 14 + b.id) * 0.05));
    } else s.rotation = heading + b.spin * 0;

    const len = motion && speed > 1 ? Math.min(96, speed * 0.34) : 0;
    if (slow > 0.02 && len > 0) {
      this.paths.put('px.path', b.x, b.y, C.bone, slow * (0.75 + wave * 0.25), heading, len / 76, Math.max(0.8, b.r / 7), 0);
    }
    if (wave > 0) {
      this.halos.put('px.disc', b.x, b.y, C.black, wave, 0, (b.r * 2.3) / 64);
      if (len > 0) this.halos.line(b.x, b.y, heading, len, b.r * 2.2, C.black, wave);
    }
  }

  private shot(shot: Shot, w: World, motion: boolean): void {
    const v = this.shots.get(shot.id);
    const s = v.root;
    const color = suitColor(shot.suit);
    let key = 'sh.gun';
    let scale = shot.r / 4;
    let rot = shot.angle;
    let tint = 0xffffff;
    let tail = 0;
    switch (shot.kind) {
      case 'gun':
        scale = shot.r / 4;
        tail = 30;
        break;
      case 'card':
        key = `sh.card${shot.suit ?? ''}`;
        scale = (shot.r / 9) * 1.25;
        rot = w.time * 16;
        tail = 70;
        break;
      case 'homing':
        key = `sh.card${shot.suit ?? ''}`;
        scale = shot.r / 8;
        rot = shot.angle + Math.PI / 2 + Math.sin(w.time * 12 + shot.id) * 0.2;
        tail = 90;
        break;
      case 'ricochet':
        key = `sh.card${shot.suit ?? ''}`;
        scale = shot.r / 8.5;
        rot = -w.time * 20 + shot.id;
        tail = 60;
        break;
      case 'pellet':
        key = 'sh.pellet';
        scale = shot.r / 6;
        tint = color;
        tail = 34;
        break;
      case 'turret':
        key = 'sh.turret';
        scale = shot.r / 5;
        tail = 28;
        break;
      case 'extra':
        key = 'sh.extra';
        scale = shot.r / 6;
        tint = color;
        rot = w.time * 10;
        tail = 30;
        break;
    }
    s.texture = this.tex(key);
    s.position.set(shot.x, shot.y);
    s.rotation = rot;
    s.scale.set(scale);
    s.tint = tint;
    if (motion && tail) {
      this.tails.put('sh.tail', shot.x - Math.cos(shot.angle) * tail * 0.5, shot.y - Math.sin(shot.angle) * tail * 0.5,
        color, shot.crit ? 0.9 : 0.6, shot.angle, tail / 60, shot.r / 6);
    }
    if (shot.crit) this.tails.put('px.spark', shot.x, shot.y, C.gold, 0.9, w.time * 6, shot.r / 5);
  }
}
