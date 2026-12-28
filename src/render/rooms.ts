import type { Container } from 'pixi.js';
import { Cutter } from './cutter';
import { lettering } from './lettering';
import { C } from './palette';
import { BEYOND } from '../sim/enemyConfig';

// Three rooms, one per act, and the office above them. Inside the arena everything is a flat decal with no ink outline and a value well
// under the actors, so nothing reads as an obstacle; solid props live on and beyond the rail.
type Act = 1 | 2 | 3;

function words(root: Container, text: string, x: number, y: number, size: number, color: number, rot = 0, alpha = 1): void {
  const t = lettering(text, size * 0.72, color, size * 0.22);
  t.position.set(x, y);
  t.rotation = rot;
  t.alpha = alpha;
  root.addChild(t);
}

let seed = 9;
const rand = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;

/** Back room: a worn poker table on a plank floor, glasses in the rail, cards and stains left lying. */
function backRoom(root: Container, c: Cutter, w: number, h: number): void {
  const g = c.g;
  g.rect(-900, -700, w + 1800, h + 1400).fill(0x1c100c);
  for (let y = -700; y < h + 700; y += 46) {
    g.rect(-900, y, w + 1800, 3).fill(0x0a0504);
    for (let x = -900 + ((y * 7) % 260); x < w + 900; x += 260 + rand() * 120) g.rect(x, y, 3, 46).fill(0x0a0504);
  }
  g.roundRect(-70, -64, w + 140, h + 140, 190).fill({ color: 0x000000, alpha: 0.55 });
  g.roundRect(-56, -56, w + 112, h + 112, 170).fill(0x4a241a).stroke({ width: 7, color: C.black });
  g.roundRect(-38, -38, w + 76, h + 76, 152).stroke({ width: 3, color: 0x7a4530 });
  for (let i = 0; i < 46; i++) c.circle(40 + (i % 23) * ((w - 80) / 22), i < 23 ? -26 : h + 26, 3.2, C.goldDark, { line: 1, detail: true });
  g.roundRect(-8, -8, w + 16, h + 16, 132).fill(C.black);
  g.roundRect(0, 0, w, h, 124).fill(0x34161a);
  // the betting line, worn through in places
  for (let i = 0; i < 150; i++) {
    if (i % 17 > 13) continue;
    const a = (i / 150) * Math.PI * 2;
    g.moveTo(w / 2 + Math.cos(a) * 520, h / 2 + Math.sin(a) * 290).lineTo(w / 2 + Math.cos(a + 0.03) * 520, h / 2 + Math.sin(a + 0.03) * 290).stroke({ width: 5, color: 0x6e3a36 });
  }
  // whisky rings and burns
  for (const [x, y, r] of [[210, 170, 34], [236, 196, 30], [1050, 610, 38], [990, 150, 26]]) g.circle(x, y, r).stroke({ width: 4, color: 0x1d0b0e, alpha: 0.7 });
  for (const [x, y] of [[330, 660], [880, 90], [1130, 330]]) g.ellipse(x, y, 13, 6).fill(0x140709);
  // dealt and forgotten cards, face down, flat
  for (const [x, y, a] of [[190, 400, -0.3], [222, 414, 0.15], [640, 100, 0.05], [682, 104, 0.3], [1085, 395, 1.3], [620, 700, -0.1], [662, 694, 0.2]]) {
    c.box(x, y, 40, 58, a, 0x6b5a4c, { line: 0 }, 5);
    c.box(x, y, 30, 48, a, 0x4c2224, { line: 0 }, 3);
    c.suit('S', x, y, 9, 0x6b5a4c);
  }
  // glasses and ashtrays on the rail
  for (const [x, y] of [[180, -28], [1100, -28], [300, h + 30], [-28, 250], [w + 28, 560]]) {
    c.circle(x + 4, y + 5, 22, C.black, { line: 0 });
    c.circle(x, y, 21, 0x8d7f6a);
    c.circle(x, y, 14, 0x9a5a1e, { line: 2 });
    c.stroke([x - 9, y - 4, x - 3, y - 10], C.bone, 3);
  }
  words(root, 'NO CREDIT  NO MARKERS  NO LEAVING', w / 2, h - 66, 19, 0x7a4038);
}

/** Dice pit: a craps layout walled in snake-scale padding, numbers boxes and painted odds. */
function dicePit(root: Container, c: Cutter, w: number, h: number): void {
  const g = c.g;
  g.rect(-900, -700, w + 1800, h + 1400).fill(0x07100c);
  g.rect(-84, -84, w + 168, h + 168).fill(C.black);
  g.rect(-72, -72, w + 144, h + 144).fill(0x241811);
  // pyramid wall
  for (let x = -72; x < w + 72; x += 30) for (const y of [-44, h + 44]) {
    c.poly([x, y, x + 15, y - 24, x + 30, y], 0x33604a, { line: 0 });
    c.poly([x, y, x + 15, y + 24, x + 30, y], 0x142a20, { line: 0 });
  }
  for (let y = -16; y < h + 16; y += 30) for (const x of [-44, w + 44]) {
    c.poly([x, y, x - 24, y + 15, x, y + 30], 0x33604a, { line: 0 });
    c.poly([x, y, x + 24, y + 15, x, y + 30], 0x142a20, { line: 0 });
  }
  g.rect(-10, -10, w + 20, h + 20).fill(0xb58c36);
  g.rect(0, 0, w, h).fill(0x10271d);
  const line = 0x2f5540;
  g.roundRect(44, 44, w - 88, h - 88, 150).stroke({ width: 5, color: line });
  g.roundRect(108, 108, w - 216, h - 216, 92).stroke({ width: 5, color: line });
  words(root, 'PASS LINE', w / 2, h - 76, 34, line);
  words(root, 'PASS LINE', 77, h / 2, 34, line, Math.PI / 2);
  words(root, "DON'T COME BACK", w / 2, 76, 30, line);
  const nums = ['4', '5', 'SIX', '8', 'NINE', '10'];
  nums.forEach((n, i) => {
    const x = 190 + i * 150;
    g.rect(x, 150, 150, 105).stroke({ width: 4, color: line });
    words(root, n, x + 75, 204, 40, 0x6a6045);
  });
  g.rect(190, 540, 900, 120).stroke({ width: 4, color: line });
  words(root, 'F I E L D', w / 2, 578, 40, 0x6a6045);
  words(root, '2 · 3 · 4 · 9 · 10 · 11 · 12', w / 2, 630, 24, line);
  for (const s of [-1, 1]) {
    const x = w / 2 + s * 330;
    c.box(x, 400, 190, 130, 0, 0x2c1719, { line: 4, lineColor: line });
    for (const dx of [-34, 34]) { c.box(x + dx, 388, 46, 46, dx * 0.006, 0x4a2723, { line: 0 }, 7); c.circle(x + dx, 388, 6, 0x6a6045, { line: 0 }); }
    words(root, 'SNAKE EYES 30:1', x, 444, 14, 0x6a6045);
  }
  words(root, 'COME', w / 2, 400, 64, 0x4a2a27);
}

/** The House: a marble hall seen from above, its seal in the floor, columns throwing long shadows. */
function theHouse(root: Container, c: Cutter, w: number, h: number): void {
  const g = c.g;
  g.rect(-900, -700, w + 1800, h + 1400).fill(0x050505);
  g.rect(-6, -6, w + 12, h + 12).fill(C.bone);
  g.rect(0, 0, w, h).fill(0x0e0c0c);
  const t = 100;
  for (let j = 0; j < h / t; j++) for (let i = 0; i < w / t + 1; i++) {
    if ((i + j) % 2) continue;
    g.rect(i * t - 10, j * t, Math.min(t, w - i * t + 10), t).fill(0x1d1a18);
    g.moveTo(i * t + 8, j * t + 20).lineTo(i * t + 38 + rand() * 30, j * t + 48).lineTo(i * t + 60, j * t + 90).stroke({ width: 1.5, color: 0x332e2a });
  }
  // the runner
  g.rect(w / 2 - 80, 0, 160, h).fill(0x3a1113);
  for (const s of [-1, 1]) g.rect(w / 2 + s * 66 - 3, 0, 6, h).fill(0x7a5c26);
  const cx = w / 2, cy = h / 2;
  g.circle(cx, cy, 236).fill(0x100e0d).stroke({ width: 8, color: 0x322e28 });
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    g.moveTo(cx + Math.cos(a) * 180, cy + Math.sin(a) * 180).lineTo(cx + Math.cos(a) * (i % 2 ? 210 : 224), cy + Math.sin(a) * (i % 2 ? 210 : 224)).stroke({ width: 5, color: 0x2a2521 });
  }
  c.poly([cx - 120, cy - 30, cx, cy - 140, cx + 120, cy - 30], 0x2a2521, { line: 0 });
  for (const x of [-84, -30, 30, 84]) c.box(cx + x, cy + 40, 24, 120, 0, 0x2a2521, { line: 0 });
  c.box(cx, cy + 112, 240, 20, 0, 0x2a2521, { line: 0 });
  c.ellipse(cx, cy - 66, 34, 18, 0x100e0d, { line: 0 });
  c.circle(cx, cy - 66, 11, 0x4a201d, { line: 0 });
  // columns along both sides, shadows cast down and right onto the floor
  for (let y = 70; y < h; y += 220) for (const x of [-52, w + 52]) {
    g.poly([x - 30, y + 20, x + 30, y - 20, x + 190, y + 90, x + 130, y + 140]).fill({ color: 0x000000, alpha: 0.4 });
    c.circle(x, y, 42, 0x5d5548);
    c.circle(x, y, 30, 0x776d5c, { line: 2 });
    for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; c.stroke([x + Math.cos(a) * 12, y + Math.sin(a) * 12, x + Math.cos(a) * 27, y + Math.sin(a) * 27], 0x4d463b, 3); }
  }
  words(root, 'THE HOUSE', cx, 70, 40, 0x5c5549);
  words(root, 'ALWAYS WINS', cx, h - 70, 40, 0x5c5549);
}

/** The Founder's office: bare boards, one rug, and every clock he ever stopped. */
function office(root: Container, c: Cutter, w: number, h: number): void {
  const g = c.g;
  g.rect(-900, -700, w + 1800, h + 1400).fill(0x030303);
  g.rect(-16, -16, w + 32, h + 32).fill(C.goldDark);
  g.rect(-8, -8, w + 16, h + 16).fill(C.black);
  g.rect(0, 0, w, h).fill(0x1b1110);
  for (let x = 0; x < w; x += 74) {
    g.rect(x, 0, 2, h).fill(0x0c0706);
    for (let y = ((x * 5) % 190) + 40; y < h; y += 190) g.rect(x, y, Math.min(74, w - x), 2).fill(0x0c0706);
  }
  const cx = w / 2, cy = h / 2;
  g.roundRect(cx - 330, cy - 220, 660, 440, 16).fill(0x2a0d10).stroke({ width: 8, color: 0x4a3818 });
  g.roundRect(cx - 298, cy - 188, 596, 376, 10).stroke({ width: 3, color: 0x4a3818 });
  // the dial woven into the rug
  g.circle(cx, cy, 170).stroke({ width: 6, color: 0x5a4420 });
  g.circle(cx, cy, 154).stroke({ width: 2, color: 0x4a3818 });
  ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'].forEach((n, i) => {
    const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
    words(root, n, cx + Math.cos(a) * 128, cy + Math.sin(a) * 128, 24, 0x6e5a2e);
  });
  g.moveTo(cx, cy).lineTo(cx, cy - 96).stroke({ width: 7, color: 0x5a4420 });
  g.moveTo(cx, cy).lineTo(cx + 62, cy + 6).stroke({ width: 9, color: 0x5a4420 });
  // stopped clocks on the walls
  for (let i = 0; i < 12; i++) {
    const x = 70 + i * ((w - 140) / 11);
    for (const y of [-40, h + 40]) {
      c.circle(x, y, 24, 0x4a3818);
      c.circle(x, y, 17, 0x8d7f6a, { line: 1.5 });
      const a = rand() * Math.PI * 2;
      c.stroke([x, y, x + Math.cos(a) * 12, y + Math.sin(a) * 12], C.black, 2.4);
    }
  }
  words(root, 'WOUND DAILY BY THE MANAGEMENT', cx, h - 56, 18, 0x6e5a2e);
}

/** Draws the room for an act into an empty container. */
export function paintRoom(root: Container, w: number, h: number, act: Act): void {
  seed = 9 + act;
  const c = new Cutter('art', 97 + act);
  root.addChild(c.g);
  const upstairs = w === BEYOND.arena.w && h === BEYOND.arena.h;
  (upstairs ? office : [backRoom, dicePit, theHouse][act - 1]!)(root, c, w, h);
}
