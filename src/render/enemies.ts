import { Container, Sprite } from 'pixi.js';
import type { Affix, Enemy, World } from '../shared/types';
import type { Atlas } from './art/atlas';
import { C } from './palette';
import { Keyed, type View } from './views';
import { isBoss } from '../sim/bosses';

interface Spec {
  /** Hit radius the art was drawn for. */
  r: number;
  /** Extra visual scale. */
  s: number;
  body: string;
  /** Art units from centre to top, for bars and glyphs. */
  top: number;
}

const SPECS: Record<Enemy['kind'], Spec> = {
  chip: { r: 13, s: 1.06, body: 'e.chip', top: 20 },
  die: { r: 16, s: 1.08, body: 'e.die1', top: 22 },
  croupier: { r: 18, s: 1.08, body: 'e.croupier', top: 26 },
  cherry: { r: 16, s: 1.05, body: 'e.cherry', top: 27 },
  bouncer: { r: 28, s: 1.05, body: 'e.bouncer', top: 36 },
  cutpurse: { r: 14, s: 1, body: 'e.cutpurse', top: 25 },
  shark: { r: 17, s: 1.02, body: 'e.shark', top: 28 },
  roulette: { r: 24, s: 0.98, body: 'e.roulette', top: 42 },
  shill: { r: 17, s: 0.98, body: 'e.shill', top: 26 },
  collector: { r: 16, s: 1.02, body: 'e.collector', top: 38 },
  ante: { r: 23, s: 1.05, body: 'e.ante', top: 32 },
  cooler: { r: 20, s: 1.02, body: 'e.cooler', top: 34 },
  usher: { r: 17, s: 1.12, body: 'e.usher', top: 36 },
  pitboss: { r: 23, s: 1.04, body: 'e.pitboss', top: 42 },
  dealer: { r: 46, s: 1.06, body: 'b.dealer', top: 74 },
  pilot: { r: 46, s: 0.96, body: 'b.pilot.wheel', top: 76 },
  snakeEyes: { r: 40, s: 1.06, body: 'b.snake', top: 60 },
  bookmaker: { r: 44, s: 1, body: 'b.bookmaker.board', top: 92 },
  house: { r: 64, s: 1.06, body: 'b.house', top: 92 },
  founder: { r: 52, s: 1.04, body: 'b.founder', top: 84 },
};

/** One of the staff as a still picture, back to front, and half its height. Bosses are too big and too well known to need one. */
export const still = (kind: Enemy['kind']): { keys: string[]; half: number } =>
  ({ keys: isBoss(kind) ? [] : kind === 'chip' ? ['e.chip', 'e.chip.face'] : [SPECS[kind].body], half: SPECS[kind].top });

interface EnemyView extends View {
  root: Container;
  kind: Enemy['kind'];
  art: Container;
  shadow: Sprite;
  rim: Sprite;
  body: Sprite;
  /** Kind-specific parts: face, hub, long eye, card fans, pips, coil, cracks. */
  a: Sprite;
  b: Sprite;
  barBack: Sprite;
  bar: Sprite;
  glyphs: Sprite[];
}

const barred = (e: Enemy): boolean => !e.boss && e.hp < e.maxHp && (e.elite || e.r >= 20);

/** How far above an enemy's centre the figure and everything worn over it (health bar, affix marks) reaches. */
export function crown(e: Enemy): number {
  const spec = SPECS[e.kind];
  const top = spec.top * (e.r / spec.r) * spec.s;
  if (!e.boss && e.affixes.length) return top + (barred(e) ? 15 : 8) + 11;
  return top + (barred(e) ? 7 : 0);
}

export class Enemies {
  readonly root = new Container({ sortableChildren: true });
  private readonly views: Keyed<EnemyView>;
  /** The enemy that just hit the player: edged in bone and drawn in front of the crowd. */
  lit = 0;

  constructor(private readonly tex: Atlas, private readonly bossTex: Atlas) {
    this.views = new Keyed(this.root, () => this.make());
  }

  private make(): EnemyView {
    const root = new Container();
    const art = new Container();
    const s = (parent: Container): Sprite => {
      const sprite = new Sprite();
      sprite.anchor.set(0.5);
      parent.addChild(sprite);
      return sprite;
    };
    const shadow = s(root);
    root.addChild(art);
    const rim = s(art), body = s(art), a = s(art), b = s(art);
    const barBack = s(root), bar = s(root);
    bar.anchor.set(0, 0.5);
    return { root, id: 0, seen: 0, fresh: true, kind: 'chip', art, shadow, rim, body, a, b, barBack, bar, glyphs: [] };
  }

  private texOf(kind: Enemy['kind'], key: string): ReturnType<Atlas> {
    return isBoss(kind) ? this.bossTex(key) : this.tex(key);
  }

  /** The view drawn last frame that best matches a kill, for cutting it apart. */
  nearest(kind: Enemy['kind'], x: number, y: number): EnemyView | null {
    let best: EnemyView | null = null;
    let bestD = 90 * 90;
    for (const v of this.views.live.values()) {
      if (v.kind !== kind) continue;
      const d = (v.root.x - x) ** 2 + (v.root.y - y) ** 2;
      if (d < bestD) { bestD = d; best = v; }
    }
    return best;
  }

  forget(v: EnemyView): void {
    this.views.drop(v);
  }

  clear(): void {
    this.views.clear();
  }

  update(w: World): void {
    this.views.begin();
    for (const e of w.enemies) {
      if (e.dead) continue;
      this.draw(this.views.get(e.id), e, w);
    }
    this.views.end();
  }

  private part(kind: Enemy['kind'], s: Sprite, key: string, x: number, y: number, rot = 0, sx = 1, sy = 1): void {
    s.visible = true;
    s.texture = this.texOf(kind, key);
    s.position.set(x, y);
    s.rotation = rot;
    s.scale.set(sx, sy);
    s.alpha = 1;
  }

  /** Coil back and squash while winding up, then stretch along the line of the release. */
  private anticipate(v: EnemyView, e: Enemy): void {
    const release = e.state === 'dash' || e.state === 'lunge';
    if (e.boss || (e.state !== 'windup' && !release)) return;
    const p = Math.max(0, Math.min(1, 1 - e.stateT / (e.stateLen || 1)));
    const coil = release ? 0 : p * p;
    const cos = Math.cos(e.angle), sin = Math.sin(e.angle);
    const along = release ? 1.28 : 1 - 0.2 * coil;
    const across = release ? 0.82 : 1 + 0.2 * coil;
    const flat = Math.abs(cos) >= Math.abs(sin);
    for (const s of [v.body, v.a]) {
      s.x -= cos * coil * 9;
      s.y -= sin * coil * 9;
    }
    v.body.scale.x *= flat ? along : across;
    v.body.scale.y *= flat ? across : along;
  }

  private draw(v: EnemyView, e: Enemy, w: World): void {
    const spec = SPECS[e.kind];
    const k = (e.r / spec.r) * spec.s;
    const { art, body, a, b, rim, shadow } = v;
    const t = w.time;
    const phase = e.id * 1.7;
    const moving = Math.abs(e.vx) + Math.abs(e.vy) > 5;
    v.kind = e.kind;
    v.root.position.set(e.x, e.y);
    v.root.zIndex = e.id === this.lit ? e.y + 1e5 : e.y;
    v.root.alpha = e.spawnT > 0 ? 0.4 : 1;

    shadow.texture = this.tex('px.disc');
    shadow.position.set(3, e.r * 0.85);
    shadow.scale.set((e.r * 1.35) / 64, (e.r * 0.6) / 64);
    shadow.tint = C.black;
    shadow.alpha = 0.5;

    art.scale.set(k);
    body.position.set(0, moving ? Math.sin(t * 11 + phase) * 1.6 : 0);
    body.rotation = 0;
    body.scale.set(1);
    a.visible = b.visible = false;
    let key = spec.body;

    switch (e.kind) {
      case 'chip':
        body.rotation = (moving ? t * 5 : 0) * (e.id % 2 ? 1 : -1) + phase;
        this.part(e.kind, a, 'e.chip.face', 0, body.y);
        break;
      case 'die': {
        key = `e.die${Math.max(1, Math.min(6, Math.round(e.data.face ?? 1 + (e.id % 6))))}`;
        if (e.state === 'dash') body.rotation = t * 17;
        else if (e.state === 'windup') body.x = Math.sin(t * 70) * 1.8;
        else body.rotation = Math.sin(t * 6 + phase) * 0.13;
        break;
      }
      case 'croupier':
        body.rotation = Math.sin(t * 4 + phase) * 0.07;
        body.scale.x = Math.cos(e.angle) < -0.2 ? -1 : 1;
        break;
      case 'cherry': {
        const fuse = e.state === 'windup' ? 1 - e.stateT / (e.stateLen || 1) : 0;
        if (fuse > 0) body.scale.set(1 + fuse * 0.22 + Math.sin(t * 40) * 0.05 * fuse);
        this.part(e.kind, a, 'px.spark', 14.5 * body.scale.x, -23 * body.scale.y + body.y, t * 9, 0.85 + Math.sin(t * 23 + phase) * 0.25 + fuse);
        a.scale.y = a.scale.x;
        a.tint = C.white;
        break;
      }
      case 'bouncer':
        if (e.state === 'windup') body.rotation = -0.14 * Math.sign(Math.cos(e.angle) || 1);
        else if (e.state === 'dash') body.rotation = 0.2 * Math.sign(Math.cos(e.angle) || 1);
        break;
      case 'cutpurse':
        body.scale.x = e.vx < -5 ? -1 : 1;
        break;
      case 'shark':
        body.scale.x = (e.state === 'orbit' ? e.vx : Math.cos(e.angle)) < 0 ? 1 : -1;
        body.rotation = e.state === 'lunge' ? -0.3 * body.scale.x : Math.sin(t * 5 + phase) * 0.06;
        break;
      case 'roulette':
        body.position.y = 0;
        body.rotation = e.angle + (e.state === 'idle' ? t * 0.5 : 0);
        this.part(e.kind, a, 'e.roulette.hub', 0, 0);
        break;
      case 'shill':
        body.scale.x = Math.cos(w.player.x > e.x ? 0 : Math.PI) < 0 ? -1 : 1;
        break;
      case 'collector': {
        const ang = e.angle;
        this.part(e.kind, a, 'e.collector.eye', 0, body.y - 11, ang, 1, Math.cos(ang) < 0 ? -1 : 1);
        break;
      }
      case 'ante':
        body.rotation = moving ? Math.sin(t * 7 + phase) * 0.09 : 0;
        if (e.state === 'windup') body.scale.set(1 + (1 - e.stateT / (e.stateLen || 1)) * 0.15);
        break;
      case 'cooler':
        body.scale.set(1 + Math.sin(t * 3 + phase) * 0.04);
        break;
      case 'usher': {
        const ang = e.angle;
        body.rotation = Math.sin(t * 3 + phase) * 0.05;
        this.part(e.kind, a, 'e.usher.torch', 0, body.y + 4, ang, 1.15, Math.cos(ang) < 0 ? -1.15 : 1.15);
        break;
      }
      case 'pitboss': {
        // The arm hangs until there is something to point at, then points at it.
        const pointing = e.state === 'windup' || e.state === 'recover';
        const side = Math.cos(e.angle) < 0 ? -1 : 1;
        const ang = pointing ? e.angle : Math.PI / 2 - side * 0.5;
        this.part(e.kind, a, 'e.pitboss.arm', side * 17, body.y - 8, ang, 1, side);
        break;
      }
      case 'dealer': {
        const wind = e.state === 'windup' ? 1 - e.stateT / (e.stateLen || 1) : 0;
        const bob = Math.sin(t * 3 + phase) * 3;
        this.part(e.kind, a, 'b.dealer.fan', -52 - wind * 6, 6 + bob - wind * 14, -0.35 - wind * 0.4);
        this.part(e.kind, b, 'b.dealer.fan', 52 + wind * 6, 6 - bob - wind * 14, 0.35 + wind * 0.4, -1, 1);
        break;
      }
      case 'pilot': {
        // The wheel is the big part, so it is the body and the man stands in front of it.
        const spin = e.state === 'windup' ? (1 - e.stateT / (e.stateLen || 1)) ** 2 * 5 : e.state === 'fire' ? (e.stateLen - e.stateT) * 3.2 + 5 : 0;
        body.position.y = 0;
        body.rotation = spin + Math.sin(t * 1.4 + phase) * 0.12;
        this.part(e.kind, a, 'b.pilot', 0, Math.sin(t * 2 + phase) * 2);
        break;
      }
      case 'bookmaker': {
        const wind = e.state === 'windup' ? 1 - e.stateT / (e.stateLen || 1) : 0;
        body.position.y = -wind * 12 + Math.sin(t * 2.2 + phase) * 2;
        body.rotation = Math.sin(t * 1.7 + phase) * 0.05 + Math.sin(t * 40) * 0.09 * wind;
        this.part(e.kind, a, 'b.bookmaker', 0, Math.abs(e.vx) + Math.abs(e.vy) > 5 ? Math.sin(t * 11) * 2 : 0);
        break;
      }
      case 'snakeEyes': {
        if (e.state === 'dash') body.rotation = t * 12;
        else body.rotation = Math.sin(t * 2.5 + phase) * 0.07 + (e.state === 'windup' ? Math.sin(t * 55) * 0.03 : 0);
        const face = Math.max(1, Math.min(6, Math.round(e.data.face ?? 1)));
        this.part(e.kind, a, `b.pips${face}`, -3, 3 + body.y, body.rotation);
        this.part(e.kind, b, 'b.snake.coil', Math.sin(t * 2 + phase) * 1.5, body.y);
        break;
      }
      case 'founder': {
        const wind = e.state === 'windup' ? 1 - e.stateT / (e.stateLen || 1) : 0;
        body.position.y = Math.sin(t * 1.6 + phase) * 2 - wind * 6;
        // The watch swings on its chain, and its hand runs faster while he is about to use it.
        const swing = Math.sin(t * 2.4 + phase) * (0.18 + wind * 0.3);
        this.part(e.kind, a, 'b.founder.watch', 46 + Math.sin(swing) * 26, 6 + body.position.y + Math.cos(swing) * 8, swing * 0.5);
        this.part(e.kind, b, 'b.founder.hand', a.x, a.y, t * (1 + wind * 9));
        break;
      }
      case 'house': {
        body.position.y = 0;
        const hurt = 1 - e.hp / e.maxHp;
        if (hurt > 0.33) {
          this.part(e.kind, a, 'b.house.cracks', 0, 0);
          a.alpha = hurt > 0.66 ? 1 : 0.6;
        }
        body.scale.set(1, 1 + Math.sin(t * 2) * 0.012);
        break;
      }
    }

    this.anticipate(v, e);

    const flash = e.flash > 0;
    body.texture = this.texOf(e.kind, flash ? `${key}:flash` : key);
    body.tint = e.slow > 0.05 ? 0xbcd8ff : 0xffffff;
    if (flash && e.kind === 'dealer') {
      a.texture = b.texture = this.bossTex('b.dealer.fan:flash');
    } else if (flash && e.kind === 'snakeEyes') {
      b.texture = this.bossTex('b.snake.coil:flash');
    } else if (flash && (e.kind === 'pilot' || e.kind === 'bookmaker')) {
      a.texture = this.bossTex(`b.${e.kind}:flash`);
    } else if (flash && e.kind === 'pitboss') {
      a.texture = this.tex('e.pitboss.arm:flash');
    } else if (flash && e.kind === 'founder') {
      a.texture = this.bossTex('b.founder.watch:flash');
    }

    const lit = e.id === this.lit;
    rim.visible = (e.elite || lit) && !e.boss;
    if (rim.visible) {
      rim.texture = this.tex(`${key}:rim`);
      rim.position.copyFrom(body.position);
      rim.rotation = body.rotation;
      rim.scale.copyFrom(body.scale);
      rim.tint = lit ? C.white : C.gold;
    }

    this.drawStatus(v, e, spec.top * k);
  }

  private drawStatus(v: EnemyView, e: Enemy, top: number): void {
    const show = barred(e);
    v.bar.visible = v.barBack.visible = show;
    if (show) {
      const width = Math.max(28, e.r * 1.9);
      v.barBack.texture = v.bar.texture = this.tex('px.white');
      v.barBack.position.set(0, -top - 3);
      v.barBack.scale.set((width + 4) / 8, 8 / 8);
      v.barBack.tint = C.black;
      v.bar.position.set(-width / 2, -top - 3);
      v.bar.scale.set((width * Math.max(0, e.hp / e.maxHp)) / 8, 4 / 8);
      v.bar.tint = e.elite ? C.gold : C.bone;
    }
    const affixes: readonly Affix[] = e.boss ? [] : e.affixes;
    for (let i = 0; i < Math.max(affixes.length, v.glyphs.length); i++) {
      let g = v.glyphs[i];
      if (i >= affixes.length) { g.visible = false; continue; }
      if (!g) {
        g = new Sprite();
        g.anchor.set(0.5);
        v.glyphs.push(g);
        v.root.addChild(g);
      }
      g.visible = true;
      g.texture = this.tex(`affix.${affixes[i]}`);
      g.position.set((i - (affixes.length - 1) / 2) * 18, -top - (show ? 15 : 8));
    }
  }
}
