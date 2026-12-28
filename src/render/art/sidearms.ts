// The six sidearms: what is held, what leaves the barrel and what it looks like leaving. Each pair of shot and
// weapon has its own outline, so a stopped table still says which gun is on it.
import type { SidearmId, Suit } from '../../shared/types';
import { C, SUIT_COLOR } from '../palette';
import type { Cutter } from '../cutter';
import type { ArtDef } from './atlas';

/** A wooden grip, hanging back and down from the breech at (x, 0). */
function grip(c: Cutter, x: number): void {
  c.poly([x, -3, x + 6, -3, x + 3, 9, x - 5, 8], C.redDark, { line: 2.2 });
}

/** Drawn pointing along +x, hand at the centre. */
const WEAPONS: Record<SidearmId, (c: Cutter) => void> = {
  peacemaker(c) {
    grip(c, -7);
    c.box(8, -2, 24, 5.5, 0, C.bone, { line: 2.2 });
    c.circle(-1, 0, 6, C.boneDim, { line: 2.2 });
    c.circle(-1, 0, 2, C.ink, { line: 0, detail: true });
  },
  sawedoff(c) {
    grip(c, -9);
    c.box(6, -4.5, 24, 7, 0, C.boneDim, { line: 2.4 });
    c.box(6, 3.5, 24, 7, 0, C.bone, { line: 2.4 });
    c.box(19, -0.5, 4, 17, 0, C.ink, { line: 0, detail: true });
    c.box(0, -0.5, 7, 17, 0, C.red, { line: 2 }, 2);
  },
  derringer(c) {
    grip(c, -4);
    c.poly([-6, -5, 8, -7, 12, -8, 12, 8, 8, 6, -6, 3], C.gold, { line: 2.6 });
    c.circle(12, 0, 5, C.ink, { line: 0, detail: true });
    c.circle(-2, -1, 2.4, C.bone, { line: 1.4, detail: true });
  },
  rifle(c) {
    c.poly([-24, -3, -12, -4, -8, 1, -12, 4, -26, 9], C.redDark, { line: 2.4 });
    c.box(-2, -1, 20, 7, 0, C.boneShade, { line: 2.2 }, 2);
    c.box(22, -2, 30, 3.6, 0, C.bone, { line: 2 });
    c.box(4, -8, 18, 4.4, 0, C.gold, { line: 1.8 }, 2);
    c.box(36, -5, 3, 6, 0, C.bone, { line: 1.6, detail: true });
  },
  twins(c) {
    grip(c, -4);
    c.box(5, -2, 14, 7, 0, C.frost, { line: 2.4 }, 2);
    c.circle(-1, 0, 4.6, C.frost, { line: 2 });
    c.box(12, -6, 3, 3, 0, C.bone, { line: 1.4, detail: true });
  },
  letter(c) {
    c.box(5, 0, 18, 13, -0.14, C.white, { line: 2.2 }, 1.5);
    c.stroke([-4, -5, 5, 1, 13, -7], C.ink, 1.6);
    c.circle(5, 1, 3.6, C.red, { line: 1.2, detail: true });
    c.circle(-4, 4, 3.4, C.bone, { line: 1.8 });
  },
};

/** What flies. All point along +x. */
const SHOTS: Record<Exclude<SidearmId, 'letter'>, ArtDef> = {
  peacemaker: {
    key: 'sg.peacemaker', hw: 16, hh: 9,
    draw(c) {
      c.poly([10, 0, 6, -5, -10, -3.5, -12, 0, -10, 3.5, 6, 5], C.bone, { line: 2.2, jitter: 0 });
      c.box(-6, 0, 3, 8, 0, C.gold, { line: 0, detail: true });
    },
  },
  sawedoff: {
    key: 'sg.sawedoff', hw: 13, hh: 13,
    draw(c) {
      c.poly([8, -2, 3, -9, -6, -7, -9, 1, -3, 8, 6, 7], C.boneDim, { line: 2.6, jitter: 0.6 });
      c.circle(0, -2, 2.4, C.white, { line: 0, detail: true });
    },
  },
  derringer: {
    key: 'sg.derringer', hw: 17, hh: 17,
    draw(c) {
      c.circle(0, 0, 11, C.gold, { line: 3 });
      c.circle(0, 0, 6, C.ink, { line: 0, detail: true });
      c.circle(0, 0, 3.6, C.white, { line: 0, detail: true });
      c.circle(-4, -5, 2.2, C.white, { line: 0, detail: true });
    },
  },
  rifle: {
    key: 'sg.rifle', hw: 34, hh: 8,
    draw(c) {
      c.poly([32, 0, 18, -4.5, 12, -2, -30, -1, -30, 1, 12, 2, 18, 4.5], C.white, { line: 1.8, jitter: 0 });
      c.poly([-14, -6, -6, -1.5, -14, -1.5], C.bone, { line: 1.4, jitter: 0 });
      c.poly([-14, 6, -6, 1.5, -14, 1.5], C.bone, { line: 1.4, jitter: 0 });
    },
  },
  twins: {
    key: 'sg.twins', hw: 10, hh: 9,
    draw(c) {
      c.poly([8, 0, -6, -6.5, -2, 0, -6, 6.5], C.frost, { line: 2.2, jitter: 0 });
    },
  },
};

/** The Dead Letter: a sealed envelope, sealed in the suit of the card inside. */
const letters: readonly ArtDef[] = ([null, 'S', 'H', 'D', 'C'] as const).map((suit: Suit | null) => ({
  key: `sg.letter${suit ?? ''}`, hw: 17, hh: 13,
  draw(c) {
    c.box(0, 0, 27, 19, 0, C.white, { line: 2.6 }, 2);
    c.stroke([-12, -8, 0, 2, 12, -8], C.ink, 1.8);
    c.circle(0, 2.5, 6.5, suit ? SUIT_COLOR[suit] : C.boneShade, { line: 1.8, detail: true });
    if (suit) c.suit(suit, 0, 2.5, 4.4, C.ink);
  },
}));

/** A jagged burst of `points`, long and short by turns. */
function burst(c: Cutter, x: number, y: number, points: number, long: number, short: number, fill: number): void {
  const pts: number[] = [];
  for (let i = 0; i < points * 2; i++) {
    const a = (i / (points * 2)) * Math.PI * 2;
    const r = i % 2 ? short : long;
    pts.push(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  c.poly(pts, fill, { line: 0, jitter: 0 });
}

/** Muzzle flashes, from the muzzle at (0, 0) along +x. */
const FLASHES: Record<SidearmId, ArtDef> = {
  peacemaker: {
    key: 'mz.peacemaker', hw: 22, hh: 22,
    draw(c) {
      burst(c, 4, 0, 4, 16, 4.5, C.white);
    },
  },
  sawedoff: {
    key: 'mz.sawedoff', hw: 46, hh: 34,
    draw(c) {
      c.poly([0, -4, 30, -30, 26, -13, 44, -12, 30, -2, 46, 6, 28, 9, 34, 26, 14, 14, 0, 4], C.bone, { line: 0, jitter: 0 });
      c.poly([0, -3, 20, -9, 16, 0, 24, 8, 0, 3], C.gold, { line: 0, jitter: 0 });
    },
  },
  derringer: {
    key: 'mz.derringer', hw: 34, hh: 34,
    draw(c) {
      burst(c, 8, 0, 9, 25, 14, C.gold);
      c.circle(8, 0, 11, C.white, { line: 0 });
    },
  },
  rifle: {
    key: 'mz.rifle', hw: 66, hh: 20,
    draw(c) {
      c.poly([0, -3, 12, -6, 62, 0, 12, 6, 0, 3], C.white, { line: 0, jitter: 0 });
      c.poly([6, 0, 10, -18, 15, 0, 10, 18], C.bone, { line: 0, jitter: 0 });
    },
  },
  twins: {
    key: 'mz.twins', hw: 16, hh: 16,
    draw(c) {
      burst(c, 2, 0, 3, 13, 3, C.frost);
    },
  },
  letter: {
    key: 'mz.letter', hw: 24, hh: 22,
    draw(c) {
      for (const [x, y, a] of [[8, -11, -0.7], [15, 0, 0], [8, 11, 0.7]] as const) c.box(x, y, 10, 3.4, a, C.white, { line: 0 });
    },
  },
};

const held: readonly ArtDef[] = (Object.keys(WEAPONS) as SidearmId[]).map((id) => ({ key: `gun.${id}`, hw: 40, hh: 16, draw: WEAPONS[id] }));

export const SIDEARM_ART: readonly ArtDef[] = [...held, ...Object.values(SHOTS), ...letters, ...Object.values(FLASHES)];
