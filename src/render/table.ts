import { Container, Graphics, Sprite, Texture, TilingSprite } from 'pixi.js';
import type { Atlas } from './art/atlas';
import { paintRoom } from './rooms';

/** Speckle, fibre and ink-starved patches, like a cheap letterpress run. */
function grainTexture(): Texture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  let s = 4211;
  const rand = (): number => (s = (s * 48271) % 2147483647) / 2147483647;
  const mark = (x: number, y: number, draw: (x: number, y: number) => void): void => {
    // Repeated across the seams so the tile wraps.
    for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) draw(x + dx, y + dy);
  };
  for (let i = 0; i < 2600; i++) {
    const light = rand() < 0.45;
    const r = 0.5 + rand() * 1.3;
    g.fillStyle = light ? `rgba(239,230,210,${0.04 + rand() * 0.09})` : `rgba(0,0,0,${0.15 + rand() * 0.3})`;
    mark(rand() * size, rand() * size, (x, y) => g.fillRect(x, y, r, r));
  }
  for (let i = 0; i < 260; i++) {
    const a = -0.6 + rand() * 0.25;
    const len = 8 + rand() * 26;
    const w = 0.8 + rand() * 1.6;
    g.strokeStyle = rand() < 0.4 ? 'rgba(239,230,210,0.05)' : 'rgba(0,0,0,0.26)';
    g.lineWidth = w;
    mark(rand() * size, rand() * size, (x, y) => {
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
      g.stroke();
    });
  }
  return Texture.from(canvas);
}

/** The painted room under a fight. */
export class Table {
  readonly root = new Container();
  private readonly grain = grainTexture();
  private built = '';

  constructor(private readonly tex: Atlas) {}

  build(w: number, h: number, act: 1 | 2 | 3): void {
    const key = `${w}x${h}:${act}`;
    if (key === this.built) return;
    this.built = key;
    for (const child of this.root.removeChildren()) child.destroy({ children: true, context: child instanceof Graphics });
    paintRoom(this.root, w, h, act);
    const grain = new TilingSprite({ texture: this.grain, width: w + 104, height: h + 104 });
    grain.position.set(-52, -52);
    grain.alpha = 0.8;
    this.root.addChild(grain);
  }

  /** Drifting cards for the table behind the menus. */
  cards(w: number, h: number): { root: Container; update(t: number): void } {
    const root = new Container();
    const list = Array.from({ length: 28 }, (_, i) => {
      const s = new Sprite(this.tex(i % 3 === 0 ? 'card.back' : `card.${(['S', 'H', 'D', 'C'] as const)[(i * 3 + (i >> 2)) % 4]}`));
      s.anchor.set(0.5);
      root.addChild(s);
      // A loose 7x4 spread, shuffled within each cell, all drifting together so it never clumps.
      const x = ((i % 7) + 0.5 + Math.sin(i * 12.9) * 0.34) * (w / 7);
      const y = (Math.floor(i / 7) + 0.5 + Math.sin(i * 7.3) * 0.34) * (h / 4);
      return { s, x, y, vx: 9 + Math.sin(i * 3.1) * 1.5, vy: 5 + Math.sin(i * 5.7), rot: i * 2.3, spin: ((i % 5) - 2) * 0.05, size: 0.8 + ((i * 3) % 5) * 0.13 };
    });
    list.sort((a, b) => a.size - b.size).forEach((c) => root.addChild(c.s));
    return {
      root,
      update(t) {
        for (const c of list) {
          c.s.position.set(((c.x + c.vx * t) % (w + 200)) - 100, ((c.y + c.vy * t) % (h + 200)) - 100);
          c.s.rotation = c.rot + c.spin * t;
          c.s.scale.set(c.size * 0.82 * (0.75 + 0.25 * Math.abs(Math.cos(t * 0.3 + c.rot))), c.size * 0.82);
        }
      },
    };
  }
}
