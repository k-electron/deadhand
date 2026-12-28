import { Container, Graphics, Sprite, Text, Texture, TilingSprite } from 'pixi.js';
import type { Atlas } from './art/atlas';
import { Cutter } from './cutter';
import { C } from './palette';

interface Felt { out: number; felt: number; inner: number; motif: number; line: number; lineAlpha: number; rail: number; trim: number }

const FELTS: Record<1 | 2 | 3, Felt> = {
  1: { out: 0x0b0607, felt: 0x2a1317, inner: 0x2f161a, motif: 0x40191f, line: 0x6e3236, lineAlpha: 0.9, rail: 0x3a2119, trim: C.gold },
  2: { out: 0x060a08, felt: 0x10231b, inner: 0x132920, motif: 0x1b3a2b, line: 0x35634b, lineAlpha: 0.9, rail: 0x2b1c14, trim: 0xc99b3c },
  3: { out: 0x050505, felt: 0x121010, inner: 0x161312, motif: 0x2a2623, line: C.boneShade, lineAlpha: 0.55, rail: 0x221d1a, trim: C.bone },
};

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

/** The felt, rail and printed motifs under a room. */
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
    const f = FELTS[act];
    const cut = new Cutter('art', 97 + act);
    const g = cut.g;

    g.rect(-1400, -1000, w + 2800, h + 2000).fill(f.out);
    // Rail
    g.roundRect(-58, -52, w + 116, h + 122, 58).fill(C.black);
    g.roundRect(-52, -52, w + 104, h + 104, 52).fill(f.rail).stroke({ width: 5, color: C.black });
    g.roundRect(-40, -40, w + 80, h + 80, 42).stroke({ width: 2, color: f.trim, alpha: 0.55 });
    g.roundRect(-12, -12, w + 24, h + 24, 16).fill(C.black);
    g.roundRect(-5, -5, w + 10, h + 10, 10).fill(f.trim);
    g.rect(0, 0, w, h).fill(f.felt);
    const studs = (len: number, at: (d: number) => [number, number]): void => {
      const n = Math.round(len / 130);
      for (let i = 0; i <= n; i++) {
        const [x, y] = at(20 + (i / n) * (len - 40));
        cut.suit((['S', 'H', 'D', 'C'] as const)[i % 4], x, y, 8, f.trim, { alpha: 0.55 });
      }
    };
    studs(w, (d) => [d, -27]);
    studs(w, (d) => [d, h + 27]);
    studs(h, (d) => [-27, d]);
    studs(h, (d) => [w + 27, d]);

    // Printed border
    g.rect(24, 24, w - 48, h - 48).stroke({ width: 6, color: f.line, alpha: f.lineAlpha });
    g.rect(38, 38, w - 76, h - 76).stroke({ width: 2, color: f.line, alpha: f.lineAlpha });
    for (const [x, y, sx, sy, suit] of [[24, 24, 1, 1, 'S'], [w - 24, 24, -1, 1, 'H'], [24, h - 24, 1, -1, 'C'], [w - 24, h - 24, -1, -1, 'D']] as const) {
      for (let i = 0; i < 7; i++) {
        const a = (i / 6) * (Math.PI / 2);
        const near = 96, far = 132 + (i % 2) * 34;
        g.poly([
          x + Math.cos(a) * near * sx, y + Math.sin(a) * near * sy,
          x + Math.cos(a - 0.06) * far * sx, y + Math.sin(a - 0.06) * far * sy,
          x + Math.cos(a + 0.06) * far * sx, y + Math.sin(a + 0.06) * far * sy,
        ]).fill(f.motif);
      }
      // A quarter disc, so nothing printed spills onto the rail.
      const from = Math.atan2(sy, sx) - Math.PI / 4;
      g.moveTo(x, y).arc(x, y, 86, from, from + Math.PI / 2).closePath().fill(f.felt).stroke({ width: 4, color: f.line, alpha: f.lineAlpha });
      cut.suit(suit, x + 34 * sx, y + 34 * sy, 20, f.line, { alpha: f.lineAlpha });
    }

    // Central roundel
    const cx = w / 2, cy = h / 2;
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * Math.PI * 2;
      g.poly([cx + Math.cos(a) * 196, cy + Math.sin(a) * 196, cx + Math.cos(a - 0.045) * 292, cy + Math.sin(a - 0.045) * 292, cx + Math.cos(a + 0.045) * 292, cy + Math.sin(a + 0.045) * 292]).fill(f.inner);
    }
    g.circle(cx, cy, 188).fill(f.inner).stroke({ width: 7, color: f.motif });
    g.circle(cx, cy, 168).stroke({ width: 2, color: f.motif });
    cut.suit('S', cx, cy - 8, 104, f.motif);
    // a skull struck out of the spade
    cut.ellipse(cx, cy - 16, 44, 40, f.inner, { line: 0 });
    cut.box(cx, cy + 24, 44, 30, 0, f.inner, { line: 0 }, 8);
    for (const s of [-1, 1]) cut.ellipse(cx + s * 17, cy - 14, 12, 14, f.motif, { line: 0 });
    cut.poly([cx, cy + 4, cx + 7, cy + 16, cx - 7, cy + 16], f.motif, { line: 0 });
    for (const x of [-12, 0, 12]) cut.box(cx + x, cy + 31, 3.4, 16, 0, f.motif, { line: 0 });
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i / 4) * Math.PI * 2;
      cut.suit((['H', 'D', 'C', 'H'] as const)[i], cx + Math.cos(a) * 140, cy + Math.sin(a) * 140, 14, f.motif);
    }
    for (const side of [-1, 1]) {
      g.moveTo(cx + side * 310, cy).lineTo(cx + side * (w / 2 - 80), cy).stroke({ width: 3, color: f.motif });
      cut.suit('D', cx + side * 326, cy, 12, f.motif);
    }
    this.root.addChild(g);

    const grain = new TilingSprite({ texture: this.grain, width: w + 104, height: h + 104 });
    grain.position.set(-52, -52);
    this.root.addChild(grain);

    const words = (text: string, x: number, y: number, size: number): void => {
      const t = new Text({
        text,
        style: { fontFamily: ['Georgia', 'DejaVu Serif', 'serif'], fontWeight: 'bold', fontSize: size, letterSpacing: size * 0.45, fill: f.line },
        resolution: 2,
      });
      t.anchor.set(0.5);
      t.position.set(x, y);
      t.alpha = f.lineAlpha * 0.9;
      this.root.addChild(t);
    };
    words('THE HOUSE ALWAYS WINS', cx, 74, 24);
    words(act === 1 ? 'DEADHAND · THE FIRST SITTING' : act === 2 ? 'DEADHAND · THE SECOND SITTING' : 'DEADHAND · THE LAST SITTING', cx, h - 72, 18);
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
