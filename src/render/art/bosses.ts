import { C } from '../palette';
import type { ArtDef } from './atlas';
import { pips } from './enemies';

const BOTH = ['flash', 'rim'] as const;

const dealer: ArtDef = {
  key: 'b.dealer', hw: 68, hh: 80, variants: BOTH,
  draw(c) {
    // tailcoat
    c.poly([-30, -8, 30, -8, 47, 58, 30, 50, 22, 68, 8, 52, 0, 62, -8, 52, -22, 68, -30, 50, -47, 58], C.redDark);
    c.poly([-16, -8, 16, -8, 8, 40, -8, 40], C.bone, { line: 2.5 });
    c.poly([0, 1, -15, -5, -15, 9], C.ink, { line: 0, detail: true });
    c.poly([0, 1, 15, -5, 15, 9], C.ink, { line: 0, detail: true });
    c.circle(0, 2, 4, C.red, { line: 1.5 });
    for (const y of [16, 27]) c.circle(0, y, 2.6, C.ink, { line: 0, detail: true });
    c.poly([-30, -8, -13, -8, -8, 30, -22, 12], C.red);
    c.poly([30, -8, 13, -8, 8, 30, 22, 12], C.red);
    c.gouge(-40, 52, 14, -40, 5, 5.5, C.red, 3.4);
    c.gouge(40, 52, -14, -40, 5, 5.5, C.red, 3.4);
    // high collar
    c.poly([-27, -6, -30, -30, -9, -8], C.bone);
    c.poly([27, -6, 30, -30, 9, -8], C.bone);
    // head
    c.poly([-20, -40, 20, -40, 23, -24, 12, -6, 0, -2, -12, -6, -23, -24], C.flesh);
    c.gouge(19, -22, -9, 12, 3, 4, C.redDark);
    for (const s of [-1, 1]) {
      c.poly([s * 4, -26, s * 17, -30, s * 14, -21, s * 6, -21], C.white, { line: 2, detail: true });
      c.circle(s * 9.5, -24.5, 2.6, C.ink, { line: 0, detail: true });
      c.stroke([s * 2, -28, s * 19, -34], C.ink, 3.6);
    }
    c.poly([-15, -16, -5, -13, 5, -13, 15, -16, 9, -7, -9, -7], C.white, { line: 2.4, detail: true });
    for (const x of [-7, -1.5, 4]) c.stroke([x, -13, x + 1, -8], C.ink, 1.4);
    c.stroke([0, -23, -3, -18, 1, -17], C.ink, 2);
    // the visor
    c.poly([-25, -38, -21, -58, -9, -66, 9, -66, 21, -58, 25, -38], C.redDeep);
    c.poly([-48, -34, -38, -47, -20, -44, 20, -44, 38, -47, 48, -34, 24, -31, -24, -31], C.red);
    c.stroke([-38, -38, -20, -37, 20, -37, 38, -38], C.bone, 2.4);
    c.box(0, -46, 50, 8, 0, C.gold, { line: 2 });
    c.suit('D', 0, -46, 6, C.redDeep);
    c.suit('S', 0, -57, 6, C.bone);
  },
};

/** A hand of cards held up by a sleeve; mirrored for the other side. */
const dealerFan: ArtDef = {
  key: 'b.dealer.fan', hw: 54, hh: 54, variants: ['flash'],
  draw(c) {
    for (let i = 0; i < 5; i++) {
      const a = -1 + i * 0.5;
      const x = Math.sin(a) * 27, y = 12 - Math.cos(a) * 27;
      c.box(x, y, 21, 33, a, C.bone, { line: 2.5 }, 3);
      c.suit((['S', 'H', 'C', 'D', 'S'] as const)[i], x + Math.sin(a) * 4, y - Math.cos(a) * 4, 6.5, i % 2 ? C.red : C.ink);
    }
    c.circle(0, 16, 10, C.flesh);
    c.poly([-9, 22, 9, 22, 13, 38, -13, 38], C.bone);
    c.box(0, 42, 24, 9, 0, C.redDark, {}, 2);
    c.stroke([-6, 13, -3, 21], C.ink, 1.6);
    c.stroke([1, 12, 3, 20], C.ink, 1.6);
  },
};

const snake: ArtDef = {
  key: 'b.snake', hw: 60, hh: 62, variants: BOTH,
  draw(c) {
    c.poly([-38, -34, -28, -47, 46, -45, 48, 31, 36, 44, -36, 44], C.redDeep);
    c.box(-3, 3, 74, 74, 0, C.red, { line: 3.5 }, 11);
    c.stroke([-32, -24, -32, 26], C.redLight, 3.5);
    c.stroke([-24, -28, 18, -28], C.redLight, 3.5);
    c.gouge(31, 36, -22, -8, 4, 6, C.redDark, 4);
  },
};

/** Coils drawn over the die and its pips. */
const snakeCoil: ArtDef = {
  key: 'b.snake.coil', hw: 68, hh: 76, variants: BOTH,
  draw(c) {
    const body = [-52, 36, -40, 52, -12, 46, 12, 38, 34, 46, 50, 32, 47, 6, 42, -16, 50, -34, 38, -48];
    c.limb(body, C.bone, 11);
    for (let i = 0; i < body.length - 2; i += 2) {
      const x = (body[i] + body[i + 2]) / 2, y = (body[i + 1] + body[i + 3]) / 2;
      c.suit('D', x, y, 4.2, C.redDark);
    }
    c.poly([-52, 36, -61, 22, -55, 10, -50, 28], C.bone);
    // head rearing well clear of the die, jaws open
    c.poly([42, -44, 40, -58, 24, -68, 4, -66, -22, -57, -20, -52, 2, -52, -14, -40, -10, -36, 14, -40, 30, -38, 44, -36], C.bone, { line: 3 });
    c.poly([2, -52, -14, -40, 10, -46], C.redDeep, { line: 2, detail: true });
    c.poly([-14, -55, -11, -47, -7, -54], C.white, { line: 1.4, detail: true });
    c.poly([10, -61, 26, -65, 27, -55, 16, -52], C.gold, { line: 2.2, detail: true });
    c.circle(20, -58, 2.4, C.ink, { line: 0, detail: true });
    c.stroke([7, -67, 30, -58], C.ink, 4);
    c.stroke([0, -47, -18, -46, -29, -52], C.red, 3, { solid: true });
    c.stroke([-18, -46, -28, -41], C.red, 3, { solid: true });
  },
};

const bossPips: readonly ArtDef[] = [1, 2, 3, 4, 5, 6].map((face) => ({
  key: `b.pips${face}`, hw: 34, hh: 34,
  draw(c) {
    if (face > 1) {
      pips(c, face, 0, 0, 19, 7.5, C.bone);
      return;
    }
    // Snake eyes: one slit-pupil eye instead of a plain pip.
    c.poly([-24, 0, -12, -13, 0, -16, 12, -13, 24, 0, 12, 13, 0, 16, -12, 13], C.gold, { line: 4, detail: true });
    c.poly([0, -13, 5, 0, 0, 13, -5, 0], C.ink, { line: 0, detail: true, jitter: 0 });
    c.circle(-6, -5, 2.6, C.white, { line: 0, detail: true });
    c.stroke([-28, -16, 24, -24], C.ink, 5.5);
  },
}));

const house: ArtDef = {
  key: 'b.house', hw: 86, hh: 92, variants: BOTH,
  draw(c) {
    c.box(38, -54, 18, 36, 0, C.redDeep);
    c.box(38, -74, 24, 8, 0, C.bone);
    c.poly([-60, -20, 60, -20, 60, 68, -60, 68], C.redDark);
    for (let y = -10; y < 64; y += 13) {
      c.stroke([-58, y, -46, y], C.redDeep, 2.4);
      c.stroke([46, y + 6, 58, y + 6], C.redDeep, 2.4);
    }
    // columns
    for (const x of [-62, 62]) {
      c.box(x, 26, 16, 86, 0, C.bone, {}, 2);
      c.stroke([x - 2, -10, x - 2, 62], C.boneShade, 2.4);
      c.box(x, -17, 22, 9, 0, C.gold);
      c.box(x, 72, 24, 11, 0, C.boneDim);
    }
    // roof and pediment
    c.poly([-80, -18, 0, -82, 80, -18], C.red, { line: 3.5 });
    c.poly([-56, -25, 0, -69, 56, -25], C.redDeep, { line: 2, detail: true });
    c.suit('S', 0, -44, 15, C.bone);
    c.gouge(-70, -24, 34, -27, 4, 5, C.redDark, 3);
    c.gouge(70, -24, -34, -27, 4, 5, C.redDark, 3);
    c.circle(0, -83, 7, C.gold);
    // eyes: lit windows
    for (const s of [-1, 1]) {
      c.poly([s * 10, -8, s * 46, -16, s * 45, 16, s * 12, 16], C.ink, { line: 3 });
      c.poly([s * 15, -3, s * 41, -9, s * 40, 11, s * 16, 11], C.white, { line: 0, detail: true });
      c.circle(s * 26, 4, 6, C.red, { line: 2.4, detail: true });
      c.circle(s * 26, 4, 2.4, C.ink, { line: 0, detail: true });
      c.stroke([s * 7, -12, s * 50, -23], C.ink, 6);
    }
    // the door is a mouth full of card teeth
    c.poly([-38, 68, -38, 40, -24, 27, 0, 23, 24, 27, 38, 40, 38, 68], C.ink, { line: 4 });
    for (let i = 0; i < 6; i++) {
      const x = -30 + i * 12;
      const top = 30 + Math.abs(i - 2.5) * 3.4;
      c.poly([x - 5, top, x + 5, top, x + 4, top + 11, x, top + 16, x - 4, top + 11], C.bone, { line: 1.6, detail: true, jitter: 0.4 });
      c.poly([x - 5, 67, x + 5, 67, x + 3, 57, x, 53, x - 3, 57], C.bone, { line: 1.6, detail: true, jitter: 0.4 });
    }
    c.box(0, 74, 92, 10, 0, C.boneDim, {}, 2);
  },
};

const houseCracks: ArtDef = {
  key: 'b.house.cracks', hw: 70, hh: 80,
  draw(c) {
    c.stroke([-40, -40, -28, -22, -38, -6, -30, 12, -44, 34], C.ink, 3.4);
    c.stroke([-28, -22, -14, -14], C.ink, 2.6);
    c.stroke([48, -30, 36, -16, 52, 2, 42, 24, 50, 48, 40, 64], C.ink, 3.4);
    c.stroke([52, 2, 60, 10], C.ink, 2.4);
    c.stroke([8, -66, 2, -54, 12, -46, 6, -30, 14, -18], C.gold, 3);
  },
};

/** The Pilot's wheel, turned behind him: a round, spoked outline no other boss has. */
const pilotWheel: ArtDef = {
  key: 'b.pilot.wheel', hw: 80, hh: 80, variants: BOTH,
  draw(c) {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const x = Math.cos(a), y = Math.sin(a);
      c.limb([x * 12, y * 12, x * 62, y * 62], C.boneDim, 5.5);
      // turned handles
      c.limb([x * 62, y * 62, x * 72, y * 72], C.bone, 6);
      c.circle(x * 73, y * 73, 5.5, C.bone, { line: 2.5 });
    }
    const rim: number[] = [];
    for (let i = 0; i <= 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      rim.push(Math.cos(a) * 57, Math.sin(a) * 57);
    }
    c.limb(rim, C.red, 10);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      c.circle(Math.cos(a) * 57, Math.sin(a) * 57, 2.6, C.bone, { line: 0, detail: true });
    }
  },
};

const pilot: ArtDef = {
  key: 'b.pilot', hw: 60, hh: 80, variants: BOTH,
  draw(c) {
    // greatcoat, square at the shoulder and straight to the deck
    c.poly([-30, -12, 30, -12, 38, 66, 14, 72, 0, 62, -14, 72, -38, 66], C.redDeep, { line: 3.5 });
    c.poly([-30, -12, -10, -12, 0, 24, -18, 14], C.red);
    c.poly([30, -12, 10, -12, 0, 24, 18, 14], C.red);
    for (const y of [28, 41, 54]) for (const x of [-10, 10]) c.circle(x, y, 3.2, C.gold, { line: 1.5, detail: true });
    // epaulettes
    for (const s of [-1, 1]) {
      c.box(s * 33, -8, 18, 9, s * 0.2, C.gold, { line: 2.5 }, 3);
      for (const d of [-5, 0, 5]) c.stroke([s * 33 + d, -3, s * 34 + d, 4], C.gold, 2);
      // hands on the wheel
      c.limb([s * 24, 2, s * 44, 16, s * 40, 30], C.redDark, 10);
      c.circle(s * 40, 31, 7.5, C.flesh);
    }
    c.poly([-17, -38, 17, -38, 18, -22, 0, -8, -18, -22], C.flesh);
    // white beard under a black look
    c.poly([-19, -26, -8, -20, 0, -23, 8, -20, 19, -26, 16, -6, 8, 6, 0, -1, -8, 6, -16, -6], C.bone, { line: 2.8 });
    for (const x of [-9, 0, 9]) c.stroke([x, -15, x * 1.2, -3], C.boneShade, 1.8);
    for (const s of [-1, 1]) {
      c.poly([s * 3, -31, s * 14, -33, s * 11, -27, s * 5, -27], C.white, { line: 1.8, detail: true });
      c.circle(s * 8, -30, 2.2, C.ink, { line: 0, detail: true });
      c.stroke([s * 2, -33, s * 16, -38], C.ink, 3.4);
    }
    // peaked cap, wider than the head
    c.poly([-30, -46, -24, -62, 0, -68, 24, -62, 30, -46], C.bone, { line: 3 });
    c.box(0, -45, 44, 9, 0, C.redDark, { line: 2.5 });
    c.poly([-25, -40, 25, -40, 17, -33, -17, -33], C.ink, { line: 1.5 });
    c.circle(0, -52, 6, C.gold, { line: 2 });
    c.stroke([0, -57, 0, -47], C.ink, 1.8);
    c.stroke([-4, -50, 0, -47, 4, -50], C.ink, 1.8);
  },
};

/** The Bookmaker's board, held over his head: a tall flat rectangle in a room of round things. */
const bookmakerBoard: ArtDef = {
  key: 'b.bookmaker.board', hw: 60, hh: 92, variants: BOTH,
  draw(c) {
    c.limb([0, -30, 0, 40], C.boneDim, 7);
    c.box(0, -57, 104, 58, 0, C.bone, { line: 4 }, 4);
    c.box(0, -57, 90, 44, 0, C.redDeep, { line: 2 });
    // chalked runners and their odds
    for (const [row, suit] of (['S', 'H', 'C'] as const).entries()) {
      const y = -71 + row * 14;
      c.suit(suit, -34, y, 5.5, C.bone);
      for (let i = 0; i < 4 - row; i++) c.stroke([-18 + i * 7, y - 5, -20 + i * 7, y + 5], C.bone, 2.6);
      c.stroke([14, y, 36, y], row === 1 ? C.gold : C.bone, 2.6);
    }
    c.poly([-12, -86, 0, -92, 12, -86], C.gold, { line: 2.5 });
  },
};

const bookmaker: ArtDef = {
  key: 'b.bookmaker', hw: 74, hh: 70, variants: BOTH,
  draw(c) {
    // a wide check coat, broader than it is tall
    c.poly([-30, -6, 30, -6, 58, 26, 52, 58, 20, 52, 0, 62, -20, 52, -52, 58, -58, 26], C.red, { line: 3.5 });
    for (const x of [-42, -24, 24, 42]) c.stroke([x, 8, x * 1.06, 52], C.redDeep, 3.5);
    for (const y of [20, 34, 46]) {
      c.stroke([-50, y, -16, y], C.redDeep, 3.5);
      c.stroke([16, y, 50, y], C.redDeep, 3.5);
    }
    c.poly([-14, -6, 14, -6, 9, 40, -9, 40], C.bone, { line: 2.5 });
    c.poly([0, -3, -5, 6, 0, 30, 5, 6], C.ink, { line: 0, detail: true });
    // satchel of other people's money
    c.box(30, 38, 30, 24, 0.12, C.boneDim, {}, 5);
    c.box(30, 29, 32, 8, 0.12, C.boneShade, {}, 3);
    c.circle(30, 41, 6.5, C.gold, { line: 2 });
    c.stroke([-22, 0, 24, 30], C.ink, 3.6);
    // one hand up to the pole, one full of slips
    c.limb([-28, 6, -12, 24, -2, 22], C.redDark, 10);
    c.circle(0, 22, 8, C.flesh);
    c.limb([28, 6, 52, 14, 56, 2], C.redDark, 10);
    for (const [x, a] of [[50, -0.4], [58, 0.05], [66, 0.5]] as const) c.box(x, -10, 10, 18, a, C.bone, { line: 2 }, 1);
    c.circle(56, 2, 7.5, C.flesh);
    // jowls, cigar, bowler
    c.poly([-21, -30, 21, -30, 25, -14, 14, 0, -14, 0, -25, -14], C.flesh);
    for (const s of [-1, 1]) {
      c.poly([s * 4, -23, s * 15, -24, s * 13, -19, s * 6, -18], C.white, { line: 1.8, detail: true });
      c.circle(s * 9, -21, 2, C.ink, { line: 0, detail: true });
      c.stroke([s * 3, -27, s * 17, -26], C.ink, 3.2);
    }
    c.poly([-10, -10, 10, -10, 6, -5, -6, -5], C.white, { line: 2, detail: true });
    c.limb([7, -8, 22, -4], C.boneShade, 5);
    c.circle(24, -3, 3, C.gold, { line: 1.5, detail: true });
    c.poly([-19, -32, -17, -46, -6, -52, 8, -52, 18, -46, 20, -32], C.ink, { line: 2.5, lineColor: C.boneDim });
    c.box(0, -31, 56, 7, 0, C.ink, { line: 2, lineColor: C.boneDim }, 3);
    c.box(0, -36, 36, 5, 0, C.red, { line: 0, detail: true });
  },
};

/** The man who built the place: very old, very tall in the hat, and still in the good suit. */
const founder: ArtDef = {
  key: 'b.founder', hw: 66, hh: 92, variants: BOTH,
  draw(c) {
    // a long coat that pools on the floor
    c.poly([-24, -14, 24, -14, 40, 62, 52, 76, 18, 72, 0, 80, -18, 72, -52, 76, -40, 62], C.ink, { line: 3, lineColor: C.boneDim });
    c.poly([-13, -14, 13, -14, 8, 46, -8, 46], C.bone, { line: 2.5 });
    c.poly([-24, -14, -10, -14, -5, 34, -20, 16], C.redDeep);
    c.poly([24, -14, 10, -14, 5, 34, 20, 16], C.redDeep);
    for (const y of [6, 18, 30]) c.circle(0, y, 2.8, C.gold, { line: 1.5, detail: true });
    // watch chain across the waistcoat, out to the hand that holds it
    c.stroke([-8, 30, 8, 38, 26, 26, 40, 8], C.gold, 3);
    c.limb([-22, -4, -38, 20, -30, 40], C.ink, 10);
    c.circle(-30, 42, 7, C.flesh);
    c.limb([-30, 42, -34, 78], C.boneShade, 5);
    c.circle(-30, 40, 5, C.gold, { line: 2 });
    c.limb([22, -4, 40, 4, 44, -2], C.ink, 10);
    c.circle(44, -2, 7, C.flesh);
    // gaunt face, white side whiskers, one gold eye
    c.poly([-14, -44, 14, -44, 15, -26, 7, -12, 0, -9, -7, -12, -15, -26], C.flesh);
    for (const s of [-1, 1]) {
      c.poly([s * 13, -38, s * 26, -26, s * 20, -14, s * 11, -20], C.bone, { line: 2.4 });
      c.stroke([s * 2, -36, s * 13, -40], C.ink, 3);
    }
    c.circle(-6.5, -31, 3, C.ink, { line: 0, detail: true });
    c.circle(7, -31, 6, C.gold, { line: 2, detail: true });
    c.circle(7, -31, 2, C.ink, { line: 0, detail: true });
    c.stroke([12, -28, 20, -2], C.gold, 1.6);
    c.stroke([-7, -18, 0, -20, 7, -18], C.ink, 2.2);
    // stovepipe hat
    c.box(0, -66, 32, 40, 0, C.ink, { line: 2.5, lineColor: C.boneDim }, 3);
    c.box(0, -48, 34, 8, 0, C.red, { line: 0 });
    c.box(0, -44, 54, 7, 0, C.ink, { line: 2.5, lineColor: C.boneDim }, 3);
    c.suit('S', 0, -66, 8, C.gold);
  },
};

const founderWatch: ArtDef = {
  key: 'b.founder.watch', hw: 28, hh: 30, variants: ['flash'],
  draw(c) {
    c.circle(0, -23, 4, C.gold, { line: 2 });
    c.circle(0, 0, 21, C.gold, { line: 3 });
    c.circle(0, 0, 16, C.bone, { line: 1.5 });
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      c.circle(Math.cos(a) * 12.5, Math.sin(a) * 12.5, i % 3 ? 0.9 : 1.8, C.ink, { line: 0, detail: true, jitter: 0 });
    }
    c.stroke([0, 0, 0, -7], C.ink, 2.6);
  },
};

const founderHand: ArtDef = {
  key: 'b.founder.hand', hw: 16, hh: 16,
  draw(c) {
    c.stroke([0, 0, 13, 0], C.redDeep, 2);
    c.circle(0, 0, 2.2, C.ink, { line: 0, jitter: 0 });
  },
};

export const BOSS_ART: readonly ArtDef[] = [founder, founderWatch, founderHand, dealer, dealerFan, pilotWheel, pilot, bookmakerBoard, bookmaker, snake, snakeCoil, ...bossPips, house, houseCracks];
