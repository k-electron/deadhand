import { C, SUIT_COLOR } from '../palette';
import type { Cutter } from '../cutter';
import type { ArtDef } from './atlas';

const SUITS = ['S', 'H', 'D', 'C'] as const;

function ringPoints(c: Cutter, r: number, n: number, wobble: number): number[] {
  const pts: number[] = [];
  for (let i = 0; i <= n; i++) {
    const a = ((i % n) / n) * Math.PI * 2;
    const k = r + (i % n === 0 ? 0 : (c.rand() - 0.5) * wobble);
    pts.push(Math.cos(a) * k, Math.sin(a) * k);
  }
  return pts;
}

function star(c: Cutter, n: number, outer: number, inner: number, color: number, line = 0): void {
  const pts: number[] = [];
  for (let i = 0; i < n * 2; i++) {
    const a = (i / (n * 2)) * Math.PI * 2;
    const r = (i % 2 ? inner : outer) * (i % 2 ? 1 : 0.8 + c.rand() * 0.2);
    pts.push(Math.cos(a) * r, Math.sin(a) * r);
  }
  c.poly(pts, color, { line, jitter: 0 });
}

/** Enemy projectiles: authored at a hit radius of 8. */
const bullets: readonly ArtDef[] = [
  {
    key: 'bl.pellet', hw: 14, hh: 14,
    draw(c) {
      c.circle(0, 0, 10.5, C.red, { line: 3, lineColor: C.black, jitter: 0.4 });
      c.circle(0, 0, 5.4, C.white, { line: 0, jitter: 0.3 });
    },
  },
  {
    key: 'bl.card', hw: 16, hh: 14,
    draw(c) {
      c.box(0, 0, 25, 18, 0, C.red, { line: 3, lineColor: C.black }, 3);
      c.box(0, 0, 17, 10, 0, C.white, { line: 0 }, 2);
      c.suit('D', 0, 0, 4.4, C.red);
    },
  },
  {
    key: 'bl.shard', hw: 18, hh: 14,
    draw(c) {
      c.poly([15, 0, -8, -10, -3, 0, -8, 10], C.red, { line: 3, lineColor: C.black, jitter: 0.3 });
      c.poly([9, 0, -2, -4, 0, 0, -2, 4], C.white, { line: 0, jitter: 0 });
    },
  },
  {
    key: 'bl.slug', hw: 22, hh: 13,
    draw(c) {
      c.poly([18, 0, 10, -8.5, -12, -8.5, -18, 0, -12, 8.5, 10, 8.5], C.red, { line: 3, lineColor: C.black, jitter: 0.3 });
      c.poly([13, 0, 7, -3.6, -9, -2.4, -9, 2.4, 7, 3.6], C.white, { line: 0, jitter: 0 });
    },
  },
];

function cardFace(key: string, suit: 'S' | 'H' | 'D' | 'C' | null): ArtDef {
  const color = suit ? SUIT_COLOR[suit] : C.red;
  return {
    key, hw: 14, hh: 18,
    draw(c) {
      c.box(0, 0, 19, 27, 0, C.bone, { line: 2.4 }, 3);
      c.box(0, 0, 15, 23, 0, color, { line: 0, detail: true }, 2);
      c.box(0, 0, 10, 18, 0, C.bone, { line: 0, detail: true }, 2);
      c.suit(suit ?? 'S', 0, 0, 5.4, suit ? color : C.red, { line: 0.8 });
    },
  };
}

const shots: readonly ArtDef[] = [
  cardFace('sh.card', null),
  ...SUITS.map((s) => cardFace(`sh.card${s}`, s)),
  {
    key: 'sh.gun', hw: 16, hh: 8,
    draw(c) {
      c.poly([10, 0, 4, -4, -12, -1.5, -12, 1.5, 4, 4], C.bone, { line: 2, jitter: 0 });
      c.circle(4, 0, 2, C.white, { line: 0 });
    },
  },
  {
    key: 'sh.pellet', hw: 13, hh: 11,
    draw(c) {
      c.poly([10, 0, 0, -7.5, -9, 0, 0, 7.5], 0xffffff, { line: 2.4, jitter: 0.4 });
      c.poly([5, 0, 0, -3, -4, 0, 0, 3], C.boneDim, { line: 0, jitter: 0 });
    },
  },
  {
    key: 'sh.turret', hw: 16, hh: 8,
    draw(c) {
      c.poly([11, 0, 3, -5, -9, -3, -6, 0, -9, 3, 3, 5], C.gold, { line: 2, jitter: 0 });
    },
  },
  {
    key: 'sh.extra', hw: 13, hh: 13,
    draw(c) {
      star(c, 4, 11, 3.6, 0xffffff, 2);
    },
  },
  {
    key: 'sh.tail', hw: 32, hh: 8,
    draw(c) {
      c.poly([30, -5, -30, -0.6, -30, 0.6, 30, 5], 0xffffff, { line: 0, jitter: 0 });
    },
  },
];

const glyphs: readonly ArtDef[] = [
  ...SUITS.map((s) => ({
    key: `suit.${s}`, hw: 12, hh: 12,
    draw(c: Cutter) {
      c.suit(s, 0, -0.5, 9, 0xffffff, { detail: false });
    },
  })),
  {
    key: 'affix.swift', hw: 10, hh: 10,
    draw(c) {
      c.circle(0, 0, 8.5, C.ink, { line: 1.6, lineColor: C.gold });
      c.stroke([-5, -4, -1, 0, -5, 4], C.gold, 2.2);
      c.stroke([0, -4, 4, 0, 0, 4], C.gold, 2.2);
    },
  },
  {
    key: 'affix.armoured', hw: 10, hh: 10,
    draw(c) {
      c.circle(0, 0, 8.5, C.ink, { line: 1.6, lineColor: C.gold });
      c.poly([-4.5, -4.5, 4.5, -4.5, 4.5, 0.5, 0, 5.5, -4.5, 0.5], C.gold, { line: 0 });
    },
  },
  {
    key: 'affix.splitting', hw: 10, hh: 10,
    draw(c) {
      c.circle(0, 0, 8.5, C.ink, { line: 1.6, lineColor: C.gold });
      c.circle(-3, 0, 3, C.gold, { line: 0 }).circle(3.6, 0, 3, C.gold, { line: 0 });
      c.stroke([0.3, -6, 0.3, 6], C.ink, 1.6);
    },
  },
  {
    key: 'affix.vampiric', hw: 10, hh: 10,
    draw(c) {
      c.circle(0, 0, 8.5, C.ink, { line: 1.6, lineColor: C.gold });
      c.poly([-5.5, -4, 5.5, -4, 3.5, 5, 1.5, -1, -1.5, -1, -3.5, 5], C.gold, { line: 0, jitter: 0 });
    },
  },
  {
    key: 'affix.volatile', hw: 10, hh: 10,
    draw(c) {
      c.circle(0, 0, 8.5, C.ink, { line: 1.6, lineColor: C.gold });
      star(c, 6, 7, 2.6, C.gold);
    },
  },
];

const particles: readonly ArtDef[] = [
  {
    key: 'px.white', hw: 4, hh: 4,
    draw(c) {
      c.g.rect(-4, -4, 8, 8).fill(0xffffff);
    },
  },
  {
    key: 'px.scrap', hw: 6, hh: 5,
    draw(c) {
      c.poly([-5, -3, 3, -4, 5, 2, -3, 4], 0xffffff, { line: 0, jitter: 0 });
    },
  },
  {
    key: 'px.shard', hw: 9, hh: 9,
    draw(c) {
      c.poly([-6, -5, 8, -1, -2, 7], 0xffffff, { line: 2, jitter: 0 });
    },
  },
  {
    key: 'px.dot', hw: 8, hh: 8,
    draw(c) {
      c.circle(0, 0, 6, 0xffffff, { line: 0 });
    },
  },
  {
    key: 'px.spark', hw: 10, hh: 10,
    draw(c) {
      star(c, 4, 9.5, 2, 0xffffff);
    },
  },
  {
    key: 'px.splat', hw: 34, hh: 34,
    draw(c) {
      const pts: number[] = [];
      for (let i = 0; i < 28; i++) {
        const a = (i / 28) * Math.PI * 2;
        const r = i % 4 === 1 ? 20 + c.rand() * 11 : 11 + c.rand() * 7;
        pts.push(Math.cos(a) * r, Math.sin(a) * r);
      }
      c.poly(pts, 0xffffff, { line: 0, jitter: 2 });
      for (let i = 0; i < 7; i++) {
        const a = c.rand() * Math.PI * 2, r = 24 + c.rand() * 7;
        c.circle(Math.cos(a) * r, Math.sin(a) * r, 1.4 + c.rand() * 2.2, 0xffffff, { line: 0 });
      }
    },
  },
  {
    key: 'px.ring', hw: 68, hh: 68,
    draw(c) {
      c.stroke(ringPoints(c, 62, 46, 3.4), 0xffffff, 7, { solid: true });
    },
  },
  {
    key: 'px.ringThin', hw: 68, hh: 68,
    draw(c) {
      c.stroke(ringPoints(c, 64, 60, 1.2), 0xffffff, 3, { solid: true });
    },
  },
  {
    key: 'px.dashRing', hw: 68, hh: 68,
    draw(c) {
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        c.stroke([Math.cos(a) * 64, Math.sin(a) * 64, Math.cos(a + 0.14) * 64, Math.sin(a + 0.14) * 64], 0xffffff, 3.6, { solid: true });
      }
    },
  },
  {
    // Large standing auras: fine dashes, so a room full of them stays quiet.
    key: 'px.aura', hw: 132, hh: 132,
    draw(c) {
      for (let i = 0; i < 48; i++) {
        const a = (i / 48) * Math.PI * 2;
        c.stroke([Math.cos(a) * 128, Math.sin(a) * 128, Math.cos(a + 0.06) * 128, Math.sin(a + 0.06) * 128], 0xffffff, 2, { solid: true });
      }
    },
  },
  {
    key: 'px.disc', hw: 68, hh: 68,
    draw(c) {
      c.g.circle(0, 0, 64).fill(0xffffff);
    },
  },
  {
    key: 'px.burst', hw: 68, hh: 68,
    draw(c) {
      star(c, 13, 66, 30, 0xffffff);
    },
  },
  {
    key: 'px.rays', hw: 120, hh: 120,
    draw(c) {
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * Math.PI * 2;
        const len = 92 + c.rand() * 26;
        c.g.poly([Math.cos(a - 0.015) * 34, Math.sin(a - 0.015) * 34, Math.cos(a - 0.075) * len, Math.sin(a - 0.075) * len,
          Math.cos(a + 0.075) * len, Math.sin(a + 0.075) * len, Math.cos(a + 0.015) * 34, Math.sin(a + 0.015) * 34]).fill(0xffffff);
      }
    },
  },
  {
    key: 'px.spiral', hw: 68, hh: 68,
    draw(c) {
      for (let arm = 0; arm < 4; arm++) {
        const outer: number[] = [];
        const inner: number[] = [];
        for (let i = 0; i <= 16; i++) {
          const t = i / 16;
          const a = (arm / 4) * Math.PI * 2 + t * 3.1;
          const r = 6 + t * 58;
          outer.push(Math.cos(a) * r, Math.sin(a) * r);
          const w = Math.sin(t * Math.PI) * 0.55;
          inner.unshift(Math.cos(a + w) * r, Math.sin(a + w) * r);
        }
        c.g.poly([...outer, ...inner]).fill(0xffffff);
      }
    },
  },
  {
    key: 'px.flame', hw: 14, hh: 18,
    draw(c) {
      c.poly([0, -16, 5, -6, 10, -9, 11, 4, 6, 13, -6, 13, -11, 4, -7, -3, -5, 1], 0xffffff, { line: 2, jitter: 0.8 });
    },
  },
  {
    // Predicted path: dashes that thin out toward +x. Pivot is the sprite's left edge.
    key: 'px.path', hw: 40, hh: 5,
    draw(c) {
      const dashes: readonly [number, number, number][] = [[-38, 16, 4.6], [-17, 13, 3.8], [1, 11, 3], [17, 9, 2.3], [31, 7, 1.6]];
      for (const [x, len, w] of dashes) c.g.poly([x, -w / 2, x + len, -w * 0.3, x + len, w * 0.3, x, w / 2]).fill(0xffffff);
    },
  },
  {
    // A brush-struck band, stretched along beams.
    key: 'px.band', hw: 64, hh: 16,
    draw(c) {
      const pts: number[] = [];
      for (let x = -64; x <= 64; x += 8) pts.push(x, -11 - c.rand() * 4);
      for (let x = 64; x >= -64; x -= 8) pts.push(x, 11 + c.rand() * 4);
      c.g.poly(pts).fill(0xffffff);
    },
  },
  {
    key: 'px.chevron', hw: 13, hh: 16,
    draw(c) {
      c.g.poly([-10, -14, 1, -14, 11, 0, 1, 14, -10, 14, 0, 0]).fill(0xffffff);
    },
  },
  {
    key: 'px.link', hw: 10, hh: 6,
    draw(c) {
      c.g.ellipse(0, 0, 8, 4).stroke({ width: 2.6, color: 0xffffff });
    },
  },
];

const pickups: readonly ArtDef[] = [
  {
    key: 'pk.gold', hw: 13, hh: 13,
    draw(c) {
      c.circle(0, 0, 9.5, C.gold);
      c.circle(0, 0, 5.8, C.goldDark, { line: 0, detail: true });
      c.suit('D', 0, 0, 4.8, C.white);
    },
  },
  {
    key: 'pk.heart', hw: 15, hh: 15,
    draw(c) {
      c.circle(0, 0, 13, C.bone);
      c.suit('H', 0, 0, 9, C.red, { line: 1.4, detail: false });
    },
  },
  {
    key: 'pk.card', hw: 14, hh: 18,
    draw(c) {
      c.box(0, 0, 19, 27, 0.12, C.bone, { line: 2.4 }, 3);
      c.box(0, 0, 13, 21, 0.12, C.gold, { line: 1.4, detail: true }, 2);
      c.suit('S', 0, 0, 5, C.ink);
    },
  },
];

/** Stacks of house chips. Drawn in neutrals so cover never reads as an enemy. */
function stack(level: 1 | 2 | 3): ArtDef {
  return {
    key: `obs.${level}`, hw: 56, hh: 60,
    draw(c) {
      const chip = (x: number, y: number, r: number, base: number, stripe: number, top: boolean): void => {
        c.ellipse(x, y + 6, r, r * 0.62, base);
        c.box(x, y + 2.5, r * 2, 7, 0, base, { line: 0 });
        c.stroke([x - r, y, x - r, y + 6], C.ink, 2.4);
        c.stroke([x + r, y, x + r, y + 6], C.ink, 2.4);
        for (const k of [-0.6, 0, 0.6]) c.box(x + r * k, y + r * 0.62 * Math.sqrt(1 - k * k) + 2.4, 5, 6, 0, stripe, { line: 0, detail: true });
        // A mid-value lid keeps each pile a solid shape in the stopped print without out-shouting enemies.
        c.ellipse(x, y, r, r * 0.62, base, top ? { line: 2.6, lineColor: 0x8a7d68 } : {});
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          c.box(x + Math.cos(a) * r * 0.8, y + Math.sin(a) * r * 0.5, 6, 4.5, a, stripe, { line: 0, detail: true });
        }
        c.ellipse(x, y, r * 0.52, r * 0.3, 0x50473d, { line: 1.4, detail: true });
      };
      // Kept well under the enemies in value: cover should never be the brightest thing in the room.
      const cols: readonly [number, number][] = [[0x342a29, 0x8a7d68], [0x4a4338, C.ink], [0x242e28, 0x8a7d68], [0x55462a, C.ink]];
      const piles: readonly [number, number, number, number][] = [[-19, -6, 6, 0], [18, -3, 5, 2], [0, 15, 4, 1]];
      piles.forEach(([x, y, n, col], p) => {
        const count = level === 3 ? n : level === 2 ? Math.ceil(n * 0.55) : p === 2 ? 2 : 1;
        for (let i = 0; i < count; i++) {
          const [base, stripe] = cols[(col + (i % 3 === 2 ? 3 : 0)) % cols.length];
          chip(x + (c.rand() - 0.5) * 3.5, y + 14 - i * 7, 20, base, stripe, i === count - 1);
        }
      });
      if (level < 3) for (const [x, y] of [[-36, 34], [34, 32], [6, 40]]) c.ellipse(x, y, 8, 4.5, 0x443d33);
    },
  };
}

const fixtures: readonly ArtDef[] = [
  stack(1), stack(2), stack(3),
  {
    key: 'fx.turret', hw: 30, hh: 30,
    draw(c) {
      for (let i = 0; i < 3; i++) {
        const a = -Math.PI / 2 + (i / 3) * Math.PI * 2;
        c.limb([0, 0, Math.cos(a) * 22, Math.sin(a) * 22], C.boneDim, 4);
      }
      c.poly([-16, 2, 0, -18, 16, 2, 13, 2, 13, 16, -13, 16, -13, 2], C.bone);
      c.poly([-16, 2, 0, -18, 16, 2], C.gold, { line: 2.4 });
      c.circle(0, 7, 6, C.ink, { line: 0, detail: true });
    },
  },
  {
    key: 'fx.barrel', hw: 30, hh: 9,
    draw(c) {
      c.box(14, 0, 26, 8, 0, C.bone, { line: 2.2 }, 2);
      c.box(27, 0, 6, 11, 0, C.gold, { line: 2.2 });
    },
  },
  {
    key: 'fx.meteor', hw: 34, hh: 34,
    draw(c) {
      c.circle(0, 0, 26, C.bone, { line: 4 });
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        c.box(Math.cos(a) * 21, Math.sin(a) * 21, 10, 11, a, C.gold, { line: 0, detail: true });
      }
      c.circle(0, 0, 14, C.ink, { line: 0, detail: true });
      c.suit('S', 0, 0, 9, C.bone);
    },
  },
  {
    key: 'fx.decoy', hw: 24, hh: 34,
    draw(c) {
      c.poly([-10, -4, 10, -4, 15, 26, -15, 26], C.boneShade);
      c.circle(0, -12, 9, C.boneShade);
      c.box(0, -19, 40, 6, 0, C.boneShade, {}, 3);
      c.stroke([-8, 4, 8, 16], C.ink, 2.4);
      c.stroke([8, 4, -8, 16], C.ink, 2.4);
    },
  },
  {
    key: 'ui.reticle', hw: 24, hh: 24,
    draw(c) {
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        const cos = Math.cos(a), sin = Math.sin(a);
        c.stroke([cos * 9, sin * 9, cos * 19, sin * 19], C.ink, 6, { solid: true });
        c.stroke([cos * 10, sin * 10, cos * 18, sin * 18], C.bone, 2.6);
      }
      c.circle(0, 0, 2.6, C.bone, { line: 1.6 });
    },
  },
  {
    key: 'card.back', hw: 38, hh: 52,
    draw(c) {
      c.box(0, 0, 70, 98, 0, C.bone, { line: 3 }, 8);
      c.box(0, 0, 60, 88, 0, C.redDark, { line: 0 }, 5);
      for (let y = -36; y <= 36; y += 12) {
        for (let x = -24; x <= 24; x += 12) c.suit('D', x, y, 3, C.redDeep);
      }
      c.circle(0, 0, 17, C.bone, { line: 2 });
      c.suit('S', 0, -1, 11, C.ink);
    },
  },
  ...SUITS.map((s, i): ArtDef => ({
    key: `card.${s}`, hw: 38, hh: 52,
    draw(c) {
      const color = s === 'H' || s === 'D' ? C.redDark : C.ink;
      c.box(0, 0, 70, 98, 0, C.bone, { line: 3 }, 8);
      c.box(0, 0, 56, 84, 0, C.boneDim, { line: 0 }, 4);
      c.box(0, 0, 52, 80, 0, C.bone, { line: 0 }, 3);
      c.suit(s, 0, 0, i === 0 ? 20 : 17, color);
      c.suit(s, -20, -32, 6, color);
      c.suit(s, 20, 32, 6, color);
    },
  })),
];

export const MISC_ART: readonly ArtDef[] = [...bullets, ...shots, ...glyphs, ...particles, ...pickups, ...fixtures];
