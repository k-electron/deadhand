import { C } from '../palette';
import type { Cutter } from '../cutter';
import type { ArtDef } from './atlas';

function torso(c: Cutter): void {
  c.box(-6, 15, 7, 8, 0.1, C.boneDim, {}, 2).box(6, 15, 7, 8, -0.1, C.boneDim, {}, 2);
  c.poly([-9, -5, 9, -5, 13, 13, 4, 11, 0, 15, -4, 11, -13, 13], C.bone);
  c.poly([-4, -5, 4, -5, 2, 9, -2, 9], C.ink, { line: 0, detail: true });
  for (const y of [-1, 3, 7]) c.stroke([-4.5, y + 1, 0, y - 0.5, 4.5, y + 1], C.bone, 1.6);
  c.gouge(10, 11, -4, -11, 3, 2.2, C.boneShade);
}

function skull(c: Cutter): void {
  c.poly([-8.5, -15, 8.5, -15, 9.5, -7, 5, -4, 4, 0, -4, 0, -5, -4, -9.5, -7], C.white);
  c.ellipse(-3.8, -9, 2.8, 3, C.ink, { line: 0, detail: true });
  c.ellipse(3.8, -9, 2.8, 3, C.ink, { line: 0, detail: true });
  c.circle(-3.3, -9, 0.9, C.red, { line: 0, detail: true });
  c.circle(4.3, -9, 0.9, C.red, { line: 0, detail: true });
  c.poly([0, -6.5, 1.4, -4, -1.4, -4], C.ink, { line: 0, detail: true, jitter: 0 });
  c.stroke([-3, -2, 3, -2], C.ink, 1);
  for (const x of [-1.6, 0.2, 2]) c.stroke([x, -3, x, -0.8], C.ink, 0.8);
}

function hat(c: Cutter): void {
  // crown then brim: the brim is what reads in a crowd
  c.poly([-9, -16, -8, -28, -3, -30, 0, -27, 3, -30, 8, -28, 9, -16], C.bone);
  c.box(0, -18, 18, 4, 0, C.red, { line: 1.4, detail: true });
  c.poly([-22, -15, -17, -19.5, -8, -17.5, 8, -17.5, 17, -19.5, 22, -15, 13, -12.5, -13, -12.5], C.bone);
  c.stroke([-16, -15, -6, -14.4, 9, -14.6], C.boneShade, 1.2);
}

export const PLAYER_ART: readonly ArtDef[] = [
  {
    key: 'p.body', hw: 30, hh: 36, variants: ['rim'],
    draw(c) {
      torso(c);
      skull(c);
      hat(c);
    },
  },
  {
    // The two halves of the death scene: the body that gets cut, and the hat that outlives it.
    key: 'p.bare', hw: 30, hh: 36,
    draw(c) {
      torso(c);
      skull(c);
    },
  },
  {
    key: 'p.hat', hw: 26, hh: 36,
    draw: hat,
  },
  {
    // Pivot at the shoulders (sprite centre); hangs along +y.
    key: 'p.tail', hw: 24, hh: 34,
    draw(c) {
      c.poly([-8, -2, 8, -2, 13, 24, 6, 19, 1, 28, -4, 20, -13, 25], C.boneShade);
      c.gouge(-5, 21, 2, -18, 3, 3.6, C.ink, 2);
    },
  },
  {
    // The arm that throws: pivot at the centre, points along +x.
    key: 'p.arm', hw: 26, hh: 12,
    draw(c) {
      c.limb([3, 0, 13, 0], C.boneDim, 3.4);
      c.circle(15, 0, 3.4, C.white, { line: 1.8 });
      c.box(20, -1, 7, 10, 0.25, C.white, { line: 1.8 }, 1);
      c.suit('S', 20, -1, 2.6, C.red);
    },
  },
];
