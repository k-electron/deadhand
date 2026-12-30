import { C } from '../palette';
import type { Cutter } from '../cutter';
import type { ArtDef } from './atlas';

const BOTH = ['flash', 'rim'] as const;

/** A pair of glaring eyes: the shared mark of the House staff. */
function eyes(c: Cutter, x: number, y: number, s: number, gap: number, brow = true): void {
  for (const side of [-1, 1]) {
    const ex = x + side * gap;
    c.poly([ex - s, y - s * 0.55 - side * s * 0.35, ex + s, y - s * 0.55 + side * s * 0.35, ex + s * 0.75, y + s * 0.6, ex - s * 0.75, y + s * 0.6],
      C.white, { line: 1.4, detail: true, jitter: 0.3 });
    c.circle(ex - side * s * 0.2, y + s * 0.1, s * 0.42, C.ink, { line: 0, detail: true, jitter: 0 });
    if (brow) c.stroke([ex - s * 1.15, y - s * (side < 0 ? 1.35 : 0.55), ex + s * 1.15, y - s * (side < 0 ? 0.55 : 1.35)], C.ink, Math.max(2, s * 0.55));
  }
}

const PIPS: readonly (readonly [number, number])[][] = [
  [[0, 0]],
  [[-1, -1], [1, 1]],
  [[-1, -1], [0, 0], [1, 1]],
  [[-1, -1], [1, -1], [-1, 1], [1, 1]],
  [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
  [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]],
];

export function pips(c: Cutter, face: number, x: number, y: number, step: number, r: number, color: number): void {
  for (const [px, py] of PIPS[face - 1]) c.circle(x + px * step, y + py * step, r, color, { line: r * 0.45, detail: true, jitter: 0.3 });
}

function die(face: number): ArtDef {
  return {
    key: `e.die${face}`, hw: 28, hh: 28, variants: BOTH,
    draw(c) {
      // depth: side and underside of the cube
      c.poly([-17, -14, -12, -20, 21, -19, 22, 13, 16, 19, -15, 19], C.redDeep);
      c.box(-1.5, 1, 32, 32, 0, C.red, {}, 5);
      c.stroke([-13, -11, -13, 9], C.redLight, 2);
      c.stroke([-9, -12, 8, -12], C.redLight, 2);
      c.gouge(13, 16, -10, -4, 3, 3.4, C.redDark);
      pips(c, face, -1.5, 1.5, 8.5, 3.6, C.bone);
    },
  };
}

const chipRim: ArtDef = {
  key: 'e.chip', hw: 24, hh: 24, variants: BOTH,
  draw(c) {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      c.box(Math.cos(a) * 15.5, Math.sin(a) * 15.5, 8, 9, a, C.bone, {}, 1.5);
    }
    c.circle(0, 0, 15.5, C.red);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      c.box(Math.cos(a) * 12.6, Math.sin(a) * 12.6, 5.5, 7.5, a, C.bone, { line: 0, detail: true });
    }
    c.circle(0, 0, 9.6, C.redDark, { line: 1.5, detail: true });
  },
};

const chipFace: ArtDef = {
  key: 'e.chip.face', hw: 14, hh: 14,
  draw(c) {
    eyes(c, 0, -1, 4.2, 4.8);
    c.stroke([-4.5, 7, -1.5, 5.4, 1.5, 7, 4.5, 5.4], C.ink, 1.6);
  },
};

const croupier: ArtDef = {
  key: 'e.croupier', hw: 34, hh: 30, variants: BOTH,
  draw(c) {
    // fanned cards held out to one side
    for (let i = 0; i < 4; i++) {
      const a = -0.5 + i * 0.5;
      const cx = 13 + Math.sin(a) * 13, cy = 9 - Math.cos(a) * 13;
      c.box(cx, cy, 11, 17, a, C.bone, {}, 2);
      c.suit(i % 2 ? 'D' : 'H', cx, cy - 2, 3.6, C.red);
    }
    c.poly([-12, -3, 8, -3, 14, 20, -18, 20], C.redDark);
    c.poly([-7, -3, 3, -3, -2, 13], C.bone, { line: 1.5, detail: true });
    c.poly([-6, -1, -2, 1, -6, 3], C.ink, { line: 0, detail: true });
    c.poly([2, -1, -2, 1, 2, 3], C.ink, { line: 0, detail: true });
    c.gouge(-15, 18, 6, -12, 3, 3, C.red);
    c.limb([5, 2, 12, 10], C.redDark, 5);
    c.circle(13, 10, 3.6, C.flesh, { line: 1.8 });
    c.circle(-2, -11, 10, C.flesh);
    // visor: a hard wide brim across the brow
    c.poly([-18, -12, -12, -21, -2, -23, 9, -21, 15, -12, 6, -14, -8, -14], C.red);
    c.stroke([-12, -17, -2, -19.5, 9, -17], C.bone, 1.8);
    c.stroke([-8, -9.5, -4, -8.5], C.ink, 2.2);
    c.stroke([1, -8.5, 5, -9.5], C.ink, 2.2);
    c.stroke([-4, -4, 2, -4.5], C.ink, 1.4);
  },
};

const cherry: ArtDef = {
  key: 'e.cherry', hw: 30, hh: 30, variants: BOTH,
  draw(c) {
    c.limb([-10, 2, -5, -10, 3, -15], C.boneDim, 2.5);
    c.limb([10, 4, 9, -8, 3, -15], C.boneDim, 2.5);
    c.limb([3, -15, 6, -22, 14, -23], C.bone, 2);
    c.poly([2, -16, -8, -24, -17, -18, -8, -14], C.boneDim, { line: 2 });
    for (const [x, y, r] of [[-10.5, 6, 12], [10.5, 9, 11]]) {
      c.circle(x, y, r, C.red);
      c.stroke([x - r * 0.62, y - r * 0.15, x - r * 0.42, y - r * 0.55, x - r * 0.05, y - r * 0.68], C.white, 2.2);
      c.gouge(x + r * 0.75, y + r * 0.15, -r * 0.55, r * 0.5, 3, 2.8, C.redDark);
      eyes(c, x, y + 1, 2.9, 3.6);
    }
  },
};

const bouncer: ArtDef = {
  key: 'e.bouncer', hw: 46, hh: 40, variants: BOTH,
  draw(c) {
    c.box(-13, 26, 15, 11, 0, C.ink, {}, 3).box(13, 26, 15, 11, 0, C.ink, {}, 3);
    c.poly([-38, -4, -27, -17, -12, -20, 12, -20, 27, -17, 38, -4, 33, 17, 23, 27, -23, 27, -33, 17], C.redDark);
    c.poly([-11, -20, 11, -20, 0, 6], C.bone, { line: 2, detail: true });
    c.poly([-3, -16, 3, -16, 4, -2, 0, 4, -4, -2], C.ink, { line: 0, detail: true });
    c.gouge(-30, 15, 10, -20, 4, 3.4, C.red, 2.6);
    c.gouge(30, 15, -10, -20, 4, 3.4, C.red, 2.6);
    // crossed forearms
    c.limb([-31, 0, -24, 12, 10, 10], C.red, 9);
    c.limb([31, 0, 24, 16, -10, 15], C.red, 9);
    c.circle(12, 10, 5, C.flesh, { line: 2 });
    c.circle(-12, 15, 5, C.flesh, { line: 2 });
    c.circle(0, -23, 10.5, C.flesh);
    c.poly([-9, -26, 9, -26, 8, -22, 2, -22, 0, -24, -2, -22, -8, -22], C.ink, { line: 1, detail: true });
    c.stroke([-4, -17.5, 4, -17.5], C.ink, 2);
    c.stroke([9.5, -23, 12.5, -16, 9, -12], C.bone, 1.4);
    c.poly([-9, -31, 0, -34, 9, -31, 7, -29, -7, -29], C.redDeep, { line: 2 });
  },
};

const cutpurse: ArtDef = {
  key: 'e.cutpurse', hw: 34, hh: 30, variants: BOTH,
  draw(c) {
    // coin sack slung behind
    c.circle(-14, 7, 13, 0xd9bd80);
    c.poly([-21, -6, -16, -4, -10, -8, -11, -2, -18, -1], 0xd9bd80);
    c.stroke([-20, -3, -10, -4], C.ink, 2.6);
    c.suit('D', -15, 8, 6, C.redDark);
    c.gouge(-4, 12, -7, 7, 3, 2.8, C.goldDark);
    // cloak and pointed hood with its tip flopped over
    c.poly([-4, -2, 12, -4, 20, 19, 10, 15, 4, 20, -2, 15, -8, 19], C.redDark);
    c.poly([-8, -2, -5, -16, 3, -21, 14, -27, 24, -20, 13, -18, 16, -9, 15, 1, 5, 4], C.red);
    c.ellipse(4, -6.5, 8, 7, C.ink, { line: 0, detail: true });
    c.poly([-1, -9, 3, -7, 0, -5], C.bone, { line: 0, detail: true, jitter: 0 });
    c.poly([9, -9, 5, -7, 8, -5], C.bone, { line: 0, detail: true, jitter: 0 });
    c.limb([9, 5, 17, 9], C.red, 3.5);
    c.poly([17, 6, 28, 8, 18, 12], C.bone, { line: 1.8 });
  },
};

const shark: ArtDef = {
  key: 'e.shark', hw: 36, hh: 30, variants: BOTH,
  draw(c) {
    // wake
    c.poly([-30, 14, -16, 8, 20, 8, 30, 13, 20, 18, 6, 15, -4, 20, -14, 15], C.redDeep);
    c.stroke([-28, 19, -20, 23, -10, 21], C.boneDim, 2);
    c.stroke([6, 22, 16, 23, 26, 19], C.boneDim, 2);
    c.poly([-19, 13, -13, -4, -2, -17, 12, -25, 24, -26, 16, -16, 13, -3, 19, 13], C.red);
    c.gouge(-13, 10, 9, -22, 4, 3.6, C.redDark, 2.6);
    c.stroke([-8, -9, 2, -18, 12, -22.5], C.bone, 2);
    c.poly([1, -5, 12, -9, 11, -2, 4, -1], C.white, { line: 1.6, detail: true });
    c.circle(8, -4.5, 2, C.ink, { line: 0, detail: true });
    c.stroke([0, -9.5, 13, -10.5], C.ink, 2.4);
    c.poly([-12, 4, 15, 3, 13, 9, 9, 5, 6, 10, 2, 6, -1, 11, -5, 6, -8, 10], C.bone, { line: 1.4, detail: true, jitter: 0.3 });
  },
};

const rouletteWheel: ArtDef = {
  key: 'e.roulette', hw: 44, hh: 44, variants: BOTH,
  draw(c) {
    // four turret spindles make the silhouette unlike any chip
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const cos = Math.cos(a), sin = Math.sin(a);
      c.box(cos * 29, sin * 29, 13, 7, a, C.boneDim, {}, 1);
      c.circle(cos * 36, sin * 36, 5.5, C.bone);
    }
    c.circle(0, 0, 27, C.redDeep);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2, b = ((i + 1) / 12) * Math.PI * 2;
      c.poly([Math.cos(a) * 9, Math.sin(a) * 9, Math.cos(a) * 23, Math.sin(a) * 23, Math.cos((a + b) / 2) * 24, Math.sin((a + b) / 2) * 24, Math.cos(b) * 23, Math.sin(b) * 23, Math.cos(b) * 9, Math.sin(b) * 9],
        i % 2 ? C.red : C.ink, { line: 1, detail: true, jitter: 0.4 });
    }
    for (let i = 0; i < 12; i++) {
      const a = ((i + 0.5) / 12) * Math.PI * 2;
      c.circle(Math.cos(a) * 19, Math.sin(a) * 19, 1.6, C.bone, { line: 0, detail: true });
    }
  },
};

const rouletteHub: ArtDef = {
  key: 'e.roulette.hub', hw: 16, hh: 16,
  draw(c) {
    c.circle(0, 0, 11.5, C.bone);
    c.circle(0, 0, 8.5, C.red, { line: 1.5 });
    eyes(c, 0, 0.5, 3, 3.6);
  },
};

const shill: ArtDef = {
  key: 'e.shill', hw: 42, hh: 30, variants: BOTH,
  draw(c) {
    c.poly([-11, -2, 8, -2, 13, 21, -16, 21], C.redDark);
    c.poly([-6, -2, 2, -2, -2, 9], C.bone, { line: 1.5, detail: true });
    c.circle(-2, -11, 10, C.flesh);
    c.poly([-13, -13, -11, -21, -2, -24, 8, -21, 10, -15, 2, -18, -6, -15], C.redDeep, { line: 2 });
    eyes(c, -3, -12, 2.4, 3.4, false);
    c.poly([-6, -7, 6, -7.5, 3, -3, -3, -3], C.white, { line: 1.6, detail: true });
    // megaphone, the loudest part of the silhouette
    c.poly([5, -9, 33, -23, 36, 7, 5, -1], C.bone);
    c.poly([18, -15.6, 24, -18.6, 26, 3.7, 19, 1.7], C.red, { line: 0, detail: true });
    c.ellipse(34.5, -8, 4.5, 15, C.redDeep, { line: 2.2 });
    c.circle(9, 2, 3.8, C.flesh, { line: 1.8 });
    // shield
    c.poly([-30, -5, -12, -5, -12, 8, -21, 19, -30, 8], C.bone);
    c.suit('S', -21, 4, 5.5, C.red);
  },
};

const collector: ArtDef = {
  key: 'e.collector', hw: 26, hh: 40, variants: BOTH,
  draw(c) {
    c.poly([-8, -5, 8, -5, 14, 26, 6, 23, 0, 28, -6, 23, -14, 26], C.redDark);
    c.stroke([0, -2, 0, 20], C.ink, 1.6);
    c.circle(0, 2, 1.6, C.bone, { line: 0, detail: true }).circle(0, 9, 1.6, C.bone, { line: 0, detail: true });
    c.gouge(-10, 22, 4, -17, 3, 2.6, C.red);
    c.circle(0, -11, 8.5, C.flesh);
    c.box(0, -27, 15, 20, 0, C.redDeep, {}, 1);
    c.box(0, -21, 15, 4.5, 0, C.bone, { line: 1.2, detail: true });
    c.poly([-15, -18.5, 15, -18.5, 13, -13.5, -13, -13.5], C.redDeep);
    c.stroke([-4, -5.5, 4, -5.5], C.ink, 1.8);
  },
};

/** The collector's long eye. Its pivot is the sprite centre; the tube runs along +x. */
const barrel: ArtDef = {
  key: 'e.collector.eye', hw: 36, hh: 11,
  draw(c) {
    c.box(8, 0, 16, 8, 0, C.boneDim, { line: 2 });
    c.box(19, 0, 10, 10.5, 0, C.bone, { line: 2 });
    c.circle(28, 0, 7, C.bone, { line: 2.2 });
    c.circle(28.5, 0, 3.8, C.red, { line: 1.2 });
    c.circle(29.5, -1, 1.4, C.white, { line: 0 });
    c.circle(0, 0, 4.5, C.redDeep, { line: 2 });
  },
};

const ante: ArtDef = {
  key: 'e.ante', hw: 38, hh: 40, variants: BOTH,
  draw(c) {
    const layers: readonly [number, number, number][] = [[1, 17, C.redDark], [-4, 6, C.red], [4, -5, C.redDark], [-2, -16, C.red]];
    for (const [x, y, color] of layers) {
      c.box(x, y, 46, 12, (x / 300), color, {}, 5);
      for (const k of [-15, 0, 15]) c.box(x + k, y + 1, 5.5, 9, x / 300, C.bone, { line: 0, detail: true });
    }
    c.ellipse(-2, -22, 23, 8, C.red);
    c.ellipse(-2, -22, 14, 4.5, C.redDeep, { line: 1.5, detail: true });
    c.box(-1, 1, 30, 13, 0, C.redDeep, { line: 2, detail: true }, 5);
    eyes(c, -1, 2, 5, 7);
  },
};

const cooler: ArtDef = {
  key: 'e.cooler', hw: 40, hh: 40, variants: BOTH,
  draw(c) {
    const star: number[] = [];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 - Math.PI / 2;
      const r = i % 2 ? 19 : i % 4 === 0 ? 33 : 27;
      star.push(Math.cos(a) * r, Math.sin(a) * r);
    }
    c.poly(star, C.frost);
    c.poly([0, -20, 17, -10, 17, 11, 0, 21, -17, 11, -17, -10], C.redDark);
    c.poly([0, -20, 17, -10, 0, -2, -17, -10], C.red, { line: 1.5, detail: true });
    c.stroke([0, -2, 0, 20], C.redDeep, 1.6);
    eyes(c, 0, 1, 4.6, 7);
    c.poly([-9, 10, -5, 10, -7, 16], C.frost, { line: 1, detail: true });
    c.poly([-2, 10, 2, 10, 0, 18], C.frost, { line: 1, detail: true });
    c.poly([5, 10, 9, 10, 7, 16], C.frost, { line: 1, detail: true });
  },
};

const usher: ArtDef = {
  key: 'e.usher', hw: 30, hh: 36, variants: BOTH,
  draw(c) {
    c.box(-6, 24, 9, 10, 0, C.ink, {}, 2).box(7, 24, 9, 10, 0, C.ink, {}, 2);
    // a theatre jacket: cut short, with a standing collar and two rows of buttons
    c.poly([-15, -3, -8, -8, 8, -8, 15, -3, 13, 22, -13, 22], C.red);
    c.poly([-6, -8, 6, -8, 0, 0], C.bone, { line: 1.6, detail: true });
    for (const y of [2, 9, 16]) {
      c.circle(-5.5, y, 2, C.bone, { line: 1, detail: true });
      c.circle(5.5, y, 2, C.bone, { line: 1, detail: true });
      c.stroke([-4, y, 4, y], C.redDeep, 1.6);
    }
    c.gouge(-12, 20, 3, -18, 3, 2.6, C.redDark);
    c.circle(0, -15, 10, C.flesh);
    // pillbox cap, worn square, with its chin strap
    c.poly([-10, -20, -9, -33, 9, -33, 10, -20], C.redDark);
    c.box(0, -22, 20, 4.5, 0, C.bone, { line: 1.4, detail: true }, 1);
    c.circle(0, -29, 2.4, C.bone, { line: 1, detail: true });
    c.stroke([-9.5, -19, -6, -9.5, 6, -9.5, 9.5, -19], C.ink, 1.4);
    eyes(c, 0, -15, 2.6, 3.8);
  },
};

/** The usher's arm and torch. Its pivot is the sprite centre; the torch runs along +x. */
const torch: ArtDef = {
  key: 'e.usher.torch', hw: 36, hh: 14,
  draw(c) {
    c.limb([0, 0, 11, 2], C.redDark, 6);
    c.box(18, 1, 15, 7, 0, C.boneDim, { line: 2 }, 2);
    c.poly([24, -4, 32, -9, 32, 11, 24, 6], C.bone, { line: 2.2 });
    c.ellipse(32, 1, 3.4, 9.5, C.white, { line: 1.8 });
    c.circle(11, 2.5, 4, C.flesh, { line: 1.8 });
  },
};

const pitboss: ArtDef = {
  key: 'e.pitboss', hw: 36, hh: 42, variants: BOTH,
  draw(c) {
    c.box(-10, 30, 13, 10, 0, C.ink, {}, 3).box(10, 30, 13, 10, 0, C.ink, {}, 3);
    // a square suit, straight-sided: taller than he is wide, unlike the bouncer
    c.poly([-27, -10, -16, -17, 16, -17, 27, -10, 23, 30, -23, 30], C.redDeep);
    c.poly([-12, -17, 12, -17, 0, 14], C.bone, { line: 2, detail: true });
    c.poly([-12, -17, -3, 6, -17, -4], C.redDark, { line: 1.6, detail: true });
    c.poly([12, -17, 3, 6, 17, -4], C.redDark, { line: 1.6, detail: true });
    c.poly([-3, -15, 3, -15, 4.5, 5, 0, 11, -4.5, 5], C.ink, { line: 0, detail: true });
    // name badge and pocket
    c.box(14, 8, 9, 6, 0, C.bone, { line: 1.4, detail: true }, 1);
    c.stroke([11, 8, 17, 8], C.red, 1.6);
    c.gouge(-20, 26, 4, -20, 3, 2.8, C.red);
    // bald head, side hair, and the spectacles that miss nothing
    c.ellipse(0, -27, 13, 13.5, C.flesh);
    c.poly([-14, -30, -11, -35, -9, -28, -11, -19, -14, -22], C.ink, { line: 0, detail: true });
    c.poly([14, -30, 11, -35, 9, -28, 11, -19, 14, -22], C.ink, { line: 0, detail: true });
    c.stroke([-6, -38, 0, -39, 5, -37.5], C.bone, 1.4);
    c.stroke([-12, -33.5, -2, -30], C.ink, 3).stroke([12, -33.5, 2, -30], C.ink, 3);
    c.circle(-5.8, -26.5, 5, C.white, { line: 2 });
    c.circle(5.8, -26.5, 5, C.white, { line: 2 });
    c.circle(-5, -26, 1.8, C.red, { line: 0, detail: true, jitter: 0 });
    c.circle(5, -26, 1.8, C.red, { line: 0, detail: true, jitter: 0 });
    c.stroke([-1.5, -27, 1.5, -27], C.ink, 1.6);
    c.stroke([-5, -18, 0, -19.5, 5, -18], C.ink, 2);
  },
};

/** The pit boss's pointing arm, from the shoulder at the sprite centre along +x. */
const pointing: ArtDef = {
  key: 'e.pitboss.arm', hw: 44, hh: 14, variants: ['flash'],
  draw(c) {
    c.limb([0, 0, 21, 0], C.redDeep, 10);
    c.box(23, 0, 5, 11, 0, C.bone, { line: 1.8 }, 1);
    c.circle(30, 1, 5.5, C.flesh, { line: 2 });
    c.limb([31, -2, 41, -2], C.flesh, 4);
  },
};

/** What he drops: a plain heavy chip, faceless so it is never taken for one of the walking ones. */
const weight: ArtDef = {
  key: 'e.pitboss.chip', hw: 38, hh: 38,
  draw(c) {
    c.circle(0, 0, 33, C.redDark);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      c.box(Math.cos(a) * 27.5, Math.sin(a) * 27.5, 9, 10, a, C.bone, { line: 0, detail: true });
    }
    c.circle(0, 0, 20, C.red, { line: 2.2 });
    c.circle(0, 0, 13, C.bone, { line: 1.8, detail: true });
    c.suit('S', 0, -0.5, 9, C.redDeep);
    c.gouge(-12, 14, -8, -10, 3, 3, C.redDeep);
  },
};

export const ENEMY_ART: readonly ArtDef[] = [
  chipRim, chipFace, ...[1, 2, 3, 4, 5, 6].map(die), croupier, cherry, bouncer, cutpurse, shark,
  rouletteWheel, rouletteHub, shill, collector, barrel, ante, cooler, usher, torch, pitboss, pointing, weight,
];
