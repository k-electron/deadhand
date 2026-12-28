import { BitmapFont, BitmapText, Container } from 'pixi.js';
import { C } from './palette';

const FONT = 'deadhand-numbers';
const CAP = 64;
const LIFE = 0.75;

function abbreviate(n: number): string {
  const units = ['', 'k', 'M', 'B', 'T'];
  let v = Math.max(1, Math.round(n));
  let u = 0;
  while (v >= 999.95 && u < units.length - 1) { v /= 1000; u++; }
  if (u === 0) return String(Math.round(v));
  if (v >= 1000) return n.toExponential(1).replace('+', '');
  // One decimal below a hundred, none above: 12.4k, 406k, 1.2M.
  return `${v >= 99.95 ? Math.round(v) : v.toFixed(1).replace(/\.0$/, '')}${units[u]}`;
}

interface Num { t: BitmapText; enemy: number; value: number; crit: boolean; age: number; since: number; vx: number; size: number }

/** Floating damage, with rapid hits on one enemy rolled into one figure. */
export class DamageNumbers {
  readonly root = new Container();
  private readonly pool: Num[] = [];
  private next = 0;

  constructor() {
    BitmapFont.install({
      name: FONT,
      style: {
        fontFamily: ['Georgia', 'DejaVu Serif', 'serif'], fontWeight: 'bold', fontSize: 44,
        fill: 0xffffff, stroke: { color: C.ink, width: 9, join: 'round' },
      },
      chars: [['0', '9'], '.kMBTe!'],
      resolution: 2,
      padding: 8,
    });
  }

  clear(): void {
    for (const n of this.pool) n.t.visible = false;
  }

  add(x: number, y: number, damage: number, crit: boolean, enemy: number): void {
    let n = this.pool.find((p) => p.t.visible && p.enemy === enemy && p.since < 0.14 && p.age < 0.4);
    if (n) {
      n.value += damage;
      n.crit ||= crit;
      n.age = 0.02;
    } else {
      n = this.pool[this.next];
      if (!n) {
        const t = new BitmapText({ text: '', style: { fontFamily: FONT, fontSize: 24 } });
        t.anchor.set(0.5);
        this.root.addChild(t);
        n = { t, enemy, value: 0, crit: false, age: 0, since: 0, vx: 0, size: 1 };
        this.pool.push(n);
      }
      this.next = (this.next + 1) % CAP;
      n.enemy = enemy;
      n.value = damage;
      n.crit = crit;
      n.age = 0;
      n.vx = (Math.random() - 0.5) * 36;
      n.t.position.set(x + (Math.random() - 0.5) * 14, y);
      n.t.visible = true;
    }
    n.since = 0;
    n.t.text = n.crit ? `${abbreviate(n.value)}!` : abbreviate(n.value);
    // Bigger figures print bigger, so a great hand reads at a glance.
    n.size = Math.min(1.7, 0.62 + Math.log10(1 + n.value) * 0.17) * (n.crit ? 1.35 : 1);
    n.t.tint = n.crit ? C.gold : C.bone;
  }

  update(dt: number): void {
    for (const n of this.pool) {
      if (!n.t.visible) continue;
      n.age += dt;
      n.since += dt;
      if (n.age >= LIFE) { n.t.visible = false; continue; }
      const pop = 1 + Math.max(0, 1 - n.age / 0.13) * 0.55;
      n.t.scale.set(((n.size * 22) / 24) * pop);
      n.t.y -= 46 * dt * (1 - n.age / LIFE);
      n.t.x += n.vx * dt;
      n.t.alpha = Math.min(1, (LIFE - n.age) / 0.22);
    }
  }
}
