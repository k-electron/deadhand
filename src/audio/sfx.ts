import type { HandType } from '../shared/types';
import type { Graph } from './graph';
import { Voice, hiss, hz, tone } from './synth';

/** v: voice to build into. t: start time. r: pitch ratio. k: per-sound variant (combo, size). */
type Build = (v: Voice, t: number, r: number, k: number) => void;
interface Spec {
  /** Higher survives voice stealing. */
  pri: number;
  /** Minimum seconds between two of these. */
  gap: number;
  build: Build;
  /** Goes round the duck that other effects sit behind. */
  alert?: boolean;
}

const spec = (pri: number, gap: number, build: Build): Spec => ({ pri, gap, build });
const alert = (pri: number, gap: number, build: Build): Spec => ({ pri, gap, build, alert: true });

/** A card slapped down. */
function snap(v: Voice, t: number, r: number, peak: number): void {
  hiss(v, { t, f: 2600 * r, q: 0.9, peak, d: 0.05 });
  tone(v, { t, f: 240 * r, to: 110 * r, peak: peak * 0.45, d: 0.06, type: 'triangle' });
}
function flick(v: Voice, t: number, r: number, peak: number): void {
  hiss(v, { t, f: 1500 * r, to: 3800 * r, q: 1.3, peak, a: 0.006, d: 0.045 });
}
function boom(v: Voice, t: number, f: number, peak: number, d: number): void {
  tone(v, { t, f, to: f * 0.4, peak, d });
  hiss(v, { t, f: f * 7, to: f * 2, type: 'lowpass', q: 0.6, peak: peak * 0.6, d: d * 0.7 });
}
function bell(v: Voice, t: number, f: number, peak: number, d: number): void {
  tone(v, { t, f, peak, d });
  tone(v, { t, f: f * 2.76, peak: peak * 0.22, d: d * 0.45 });
}
function brass(v: Voice, t: number, midi: number, r: number, peak: number, d: number): void {
  const lp = v.filter('lowpass', 500, 1.4);
  lp.frequency.setValueAtTime(450, t);
  lp.frequency.exponentialRampToValueAtTime(2400, t + 0.07);
  lp.frequency.exponentialRampToValueAtTime(800, t + 0.07 + d);
  tone(v, { t, f: hz(midi) * r, type: v.g.hornWave, peak, a: 0.025, hold: d * 0.25, d, dest: lp });
}
function coin(v: Voice, t: number, f: number, peak: number): void {
  tone(v, { t, f, peak, d: 0.09 });
  tone(v, { t: t + 0.028, f: f * 1.34, peak: peak * 0.8, d: 0.16 });
}
const room = (v: Voice, amount: number): void => v.send(v.g.sfxReverb, amount);

const HANDS: Record<HandType, Spec> = {
  high: spec(6, 0.06, (v, t, r) => {
    flick(v, t, r, 0.5);
    snap(v, t + 0.04, r, 0.28);
  }),
  pair: spec(6, 0.06, (v, t, r) => {
    snap(v, t, r, 0.5);
    snap(v, t + 0.09, r * 1.26, 0.55);
    bell(v, t + 0.09, 740 * r, 0.07, 0.2);
  }),
  twoPair: spec(6, 0.06, (v, t, r) => {
    for (let i = 0; i < 4; i++) snap(v, t + i * 0.065, r * [1, 1.26, 1.12, 1.5][i]!, 0.5);
    bell(v, t + 0.2, 880 * r, 0.1, 0.3);
  }),
  three: spec(7, 0.06, (v, t, r) => {
    room(v, 0.2);
    for (let i = 0; i < 3; i++) snap(v, t + i * 0.022, r * (1 - i * 0.12), 0.5);
    boom(v, t, 130 * r, 0.55, 0.28);
    hiss(v, { t, f: 1800, to: 500, q: 0.7, peak: 0.4, d: 0.22 });
  }),
  straight: spec(7, 0.06, (v, t, r) => {
    room(v, 0.3);
    [62, 65, 69, 72, 74].forEach((m, i) => {
      snap(v, t + i * 0.045, r, 0.24);
      tone(v, { t: t + i * 0.045, f: hz(m) * r, type: 'triangle', peak: 0.22, d: 0.14 });
    });
    const lp = v.filter('lowpass', 2600, 2);
    tone(v, { t: t + 0.23, f: 620 * r, to: 150 * r, type: 'sawtooth', peak: 0.22, hold: 0.1, d: 0.3, dest: lp });
    boom(v, t + 0.23, 100 * r, 0.5, 0.3);
  }),
  flush: spec(7, 0.06, (v, t, r) => {
    room(v, 0.4);
    hiss(v, { t, f: 300 * r, to: 3200 * r, glide: 0.25, q: 1.1, peak: 0.55, a: 0.18, d: 0.45 });
    boom(v, t + 0.16, 110 * r, 0.6, 0.45);
    for (const m of [50, 57, 62, 65, 69]) tone(v, { t: t + 0.16, f: hz(m) * r, type: v.g.organWave, peak: 0.1, a: 0.02, d: 0.7 });
  }),
  fullHouse: spec(8, 0.06, (v, t, r) => {
    room(v, 0.3);
    boom(v, t, 85 * r, 0.75, 0.35);
    hiss(v, { t, f: 700, type: 'lowpass', peak: 0.5, d: 0.2 });
    for (const m of [50, 57, 65]) brass(v, t + 0.14, m, r, 0.17, 0.18);
    for (const m of [53, 62, 69]) brass(v, t + 0.34, m, r, 0.19, 0.42);
    boom(v, t + 0.34, 95 * r, 0.5, 0.3);
  }),
  four: spec(8, 0.06, (v, t, r) => {
    room(v, 0.35);
    for (let i = 0; i < 4; i++) {
      const at = t + i * 0.13;
      hiss(v, { t: at, f: 2400, to: 500, q: 1.5, peak: 0.22, d: 0.1 });
      boom(v, at + 0.07, (120 - i * 14) * r, 0.75, i === 3 ? 0.7 : 0.22);
    }
    for (const m of [38, 45, 53]) brass(v, t + 0.46, m, r, 0.18, 0.55);
  }),
  straightFlush: spec(9, 0.06, (v, t, r) => {
    room(v, 0.4);
    const lp = v.filter('lowpass', 500, 4);
    lp.frequency.setValueAtTime(400, t);
    lp.frequency.exponentialRampToValueAtTime(3200, t + 1.1);
    lp.frequency.exponentialRampToValueAtTime(500, t + 2.4);
    for (const d of [-1, 1]) {
      tone(v, { t, f: hz(38 + d * 0.08) * r, type: 'sawtooth', peak: 0.2, a: 0.05, hold: 1.8, d: 0.5, dest: lp });
    }
    [62, 65, 69, 74, 77, 81].forEach((m, i) => bell(v, t + i * 0.08, hz(m) * r, 0.12, 0.6));
    boom(v, t, 90 * r, 0.8, 0.6);
    hiss(v, { t, f: 900, to: 2600, q: 2, peak: 0.16, a: 0.3, hold: 1.4, d: 0.6 });
  }),
  royal: spec(10, 0.06, (v, t, r) => {
    room(v, 0.55);
    hiss(v, { t, f: 400, to: 3000, q: 1, peak: 0.45, a: 0.22, d: 0.08 });
    const hit = t + 0.24;
    boom(v, hit, 75 * r, 1, 1.2);
    boom(v, hit, 150 * r, 0.5, 0.4);
    hiss(v, { t: hit, f: 4200, type: 'highpass', q: 0.5, peak: 0.24, d: 1.5 });
    for (const m of [38, 50, 57, 62, 66, 69]) brass(v, hit, m, r, 0.16, 1.3);
    [74, 78, 81, 86, 81, 86, 90].forEach((m, i) => bell(v, hit + 0.1 + i * 0.09, hz(m) * r, 0.11, 0.8));
    boom(v, hit + 0.55, 90 * r, 0.7, 0.8);
  }),
  five: spec(10, 0.06, (v, t, r) => {
    room(v, 0.5);
    const lp = v.filter('lowpass', 1500, 5);
    lp.frequency.setValueAtTime(2600, t);
    lp.frequency.exponentialRampToValueAtTime(180, t + 1);
    for (const m of [50, 50.2, 56]) {
      tone(v, { t, f: hz(m) * r, to: hz(m - 17) * r, glide: 1, type: 'sawtooth', peak: 0.17, a: 0.3, hold: 0.55, d: 0.25, dest: lp });
    }
    hiss(v, { t, f: 3000, to: 200, q: 2, peak: 0.35, a: 0.7, d: 0.3 });
    boom(v, t + 1.05, 70 * r, 1, 1.1);
    hiss(v, { t: t + 1.05, f: 1600, to: 200, type: 'lowpass', peak: 0.6, d: 0.6 });
  }),
};

const SFX = {
  ...HANDS,
  shoot: spec(1, 0.07, (v, t, r) => {
    hiss(v, { t, f: 1900 * r, q: 1.6, peak: 0.16, d: 0.022 });
    tone(v, { t, f: 190 * r, to: 90 * r, peak: 0.09, d: 0.035 });
  }),
  /** Sawed-off: two barrels, low and wide. */
  shootSawed: spec(2, 0.1, (v, t, r) => {
    boom(v, t, 105 * r, 0.34, 0.14);
    hiss(v, { t, f: 900 * r, to: 320 * r, type: 'lowpass', q: 0.7, peak: 0.34, d: 0.13 });
    hiss(v, { t: t + 0.012, f: 2600 * r, q: 0.8, peak: 0.12, d: 0.04 });
  }),
  /** Derringer: one dry crack with a ring after it. */
  shootDerringer: spec(3, 0.2, (v, t, r) => {
    room(v, 0.2);
    hiss(v, { t, f: 3400 * r, type: 'highpass', q: 0.6, peak: 0.34, d: 0.035 });
    boom(v, t, 190 * r, 0.3, 0.11);
    bell(v, t + 0.01, 620 * r, 0.06, 0.22);
  }),
  /** Long Rifle: a crack that travels. */
  shootRifle: spec(3, 0.2, (v, t, r) => {
    room(v, 0.45);
    hiss(v, { t, f: 5200 * r, to: 700 * r, q: 0.9, peak: 0.36, d: 0.2 });
    tone(v, { t, f: 320 * r, to: 60 * r, type: 'sawtooth', peak: 0.13, d: 0.09 });
  }),
  /** Twin Snubs: two light ticks, one from each hand. */
  shootTwins: spec(1, 0.07, (v, t, r) => {
    for (const [at, pitch] of [[0, 1.25], [0.032, 1.5]] as const) {
      hiss(v, { t: t + at, f: 2700 * r * pitch, q: 2.2, peak: 0.12, d: 0.016 });
      tone(v, { t: t + at, f: 340 * r * pitch, to: 180 * r, type: 'square', peak: 0.035, d: 0.022 });
    }
  }),
  /** Dead Letter: a card skimming off the thumb. */
  shootLetter: spec(2, 0.09, (v, t, r) => {
    hiss(v, { t, f: 900 * r, to: 4400 * r, q: 2.4, peak: 0.26, a: 0.02, d: 0.09 });
    tone(v, { t: t + 0.05, f: 760 * r, to: 1140 * r, type: 'triangle', peak: 0.06, d: 0.07 });
  }),
  draw: spec(2, 0.05, (v, t, r) => flick(v, t, r * (0.95 + Math.random() * 0.1), 0.2)),
  select: spec(5, 0.03, (v, t, r) => {
    flick(v, t, r, 0.3);
    tone(v, { t: t + 0.01, f: 520 * r, type: 'triangle', peak: 0.1, d: 0.06 });
  }),
  discard: spec(4, 0.08, (v, t, r, k) => {
    for (let i = 0; i < Math.min(5, Math.max(1, k)); i++) {
      hiss(v, { t: t + i * 0.045, f: 2800 * r, to: 900 * r, q: 1, peak: 0.3, a: 0.01, d: 0.07 });
    }
  }),
  reshuffle: spec(4, 0.3, (v, t, r) => {
    for (let i = 0; i < 18; i++) flick(v, t + i * 0.022 + Math.random() * 0.006, r * (0.8 + i * 0.022), 0.22);
    snap(v, t + 0.43, r, 0.3);
  }),
  denied: spec(6, 0.15, (v, t) => {
    for (let i = 0; i < 2; i++) {
      tone(v, { t: t + i * 0.09, f: 130, to: 96, type: 'triangle', peak: 0.3, d: 0.07 });
      hiss(v, { t: t + i * 0.09, f: 500, q: 2, peak: 0.15, d: 0.04 });
    }
  }),
  hit: spec(2, 0.035, (v, t, r) => {
    tone(v, { t, f: 230 * r, to: 130 * r, type: 'triangle', peak: 0.2, d: 0.055 });
    hiss(v, { t, f: 1300 * r, q: 1.4, peak: 0.17, d: 0.03 });
  }),
  crit: spec(4, 0.08, (v, t, r) => {
    bell(v, t, 1180 * r, 0.15, 0.17);
    hiss(v, { t, f: 3200 * r, q: 2, peak: 0.14, d: 0.035 });
  }),
  killSmall: spec(3, 0.04, (v, t, r) => {
    tone(v, { t, f: 320 * r, to: 75 * r, type: 'triangle', peak: 0.28, d: 0.1 });
    hiss(v, { t, f: 2000 * r, to: 500 * r, q: 0.8, peak: 0.28, d: 0.1 });
  }),
  killMid: spec(4, 0.05, (v, t, r) => {
    boom(v, t, 170 * r, 0.42, 0.18);
    hiss(v, { t, f: 2400 * r, to: 600 * r, q: 0.8, peak: 0.28, d: 0.14 });
  }),
  killBig: spec(6, 0.1, (v, t, r) => {
    room(v, 0.25);
    boom(v, t, 120 * r, 0.65, 0.42);
    hiss(v, { t: t + 0.04, f: 1400, to: 300, type: 'lowpass', peak: 0.3, d: 0.3 });
    brass(v, t + 0.02, 45, r, 0.14, 0.2);
  }),
  killBoss: spec(10, 0.3, (v, t, r) => {
    room(v, 0.55);
    for (let i = 0; i < 4; i++) boom(v, t + i * 0.19, (130 - i * 22) * r, 0.75, i === 3 ? 1.3 : 0.3);
    for (const m of [38, 45, 50, 56]) brass(v, t + 0.57, m, r, 0.16, 1.2);
    hiss(v, { t: t + 0.57, f: 3500, type: 'highpass', q: 0.5, peak: 0.18, d: 1.2 });
  }),
  spawn: spec(1, 0.22, (v, t, r) => hiss(v, { t, f: 250 * r, to: 900 * r, q: 2.5, peak: 0.12, a: 0.09, d: 0.09 })),
  telegraph: alert(9, 0.14, (v, t, r) => {
    tone(v, { t, f: 587 * r, type: 'triangle', peak: 0.17, d: 0.07 });
    tone(v, { t: t + 0.085, f: 831 * r, type: 'triangle', peak: 0.19, d: 0.12 });
  }),
  enemyShoot: spec(0, 0.09, (v, t, r) => {
    tone(v, { t, f: 430 * r, to: 240 * r, peak: 0.07, d: 0.06 });
    hiss(v, { t, f: 1000 * r, q: 2, peak: 0.05, d: 0.04 });
  }),
  explosion: spec(5, 0.06, (v, t, r, k) => {
    room(v, 0.2);
    boom(v, t, (135 - k * 55) * r, 0.3 + k * 0.35, 0.2 + k * 0.45);
    hiss(v, { t, f: 2200 * r, to: 250, type: 'lowpass', q: 0.5, peak: 0.22 + k * 0.2, d: 0.2 + k * 0.3 });
  }),
  bulletCleared: spec(1, 0.05, (v, t, r) => hiss(v, { t, f: 3000 * r, to: 4600 * r, q: 3, peak: 0.1, d: 0.06 })),
  playerHit: alert(11, 0.2, (v, t) => {
    boom(v, t, 150, 0.85, 0.35);
    hiss(v, { t, f: 1700, to: 400, q: 0.7, peak: 0.5, d: 0.16 });
    const lp = v.filter('lowpass', 2400, 1);
    for (const f of [311, 440, 466]) tone(v, { t, f, to: f * 0.89, type: 'sawtooth', peak: 0.13, hold: 0.09, d: 0.22, dest: lp });
  }),
  playerDied: spec(12, 1, (v, t) => {
    room(v, 0.6);
    boom(v, t, 110, 0.9, 1.1);
    [62, 61, 58, 50].forEach((m, i) => brass(v, t + 0.12 + i * 0.34, m, 1, 0.22, i === 3 ? 1.6 : 0.3));
    tone(v, { t: t + 1.14, f: hz(26), peak: 0.4, a: 0.1, d: 1.8 });
  }),
  dash: spec(5, 0.08, (v, t, r) => {
    hiss(v, { t, f: 450 * r, to: 2600 * r, glide: 0.09, q: 1.2, peak: 0.38, a: 0.04, d: 0.13 });
    tone(v, { t, f: 150 * r, to: 260 * r, peak: 0.08, a: 0.03, d: 0.1 });
  }),
  heal: spec(6, 0.15, (v, t) => {
    room(v, 0.3);
    [62, 66, 69, 74].forEach((m, i) => tone(v, { t: t + i * 0.07, f: hz(m), peak: 0.13, a: 0.02, d: 0.4 }));
  }),
  gold: spec(3, 0.045, (v, t, r) => coin(v, t, 1250 * r, 0.14)),
  goldStolen: alert(6, 0.3, (v, t) => {
    for (let i = 0; i < 4; i++) coin(v, t + i * 0.075, 1500 * 0.84 ** i, 0.14);
    tone(v, { t: t + 0.3, f: 180, to: 110, type: 'triangle', peak: 0.2, d: 0.2 });
  }),
  shatter: spec(6, 0.12, (v, t, r) => {
    room(v, 0.25);
    hiss(v, { t, f: 3600 * r, q: 0.8, peak: 0.35, d: 0.12 });
    for (let i = 0; i < 8; i++) {
      tone(v, { t: t + Math.random() * 0.14, f: (1700 + Math.random() * 2600) * r, peak: 0.08, d: 0.08 + Math.random() * 0.15 });
    }
  }),
  vice: spec(3, 0.25, (v, t) => {
    room(v, 0.3);
    bell(v, t, hz(81), 0.09, 0.25);
    bell(v, t + 0.06, hz(84), 0.09, 0.3);
  }),
  wave: spec(7, 0.5, (v, t) => {
    room(v, 0.35);
    for (const m of [50, 56]) brass(v, t, m, 1, 0.15, 0.14);
    for (const m of [49, 55]) brass(v, t + 0.22, m, 1, 0.17, 0.45);
    boom(v, t + 0.22, 90, 0.4, 0.35);
  }),
  bossIntro: spec(11, 1, (v, t) => {
    room(v, 0.55);
    for (let i = 0; i < 8; i++) boom(v, t + i * 0.09, 72, 0.14 + i * 0.05, 0.16);
    const hit = t + 0.76;
    boom(v, hit, 70, 0.85, 1.4);
    for (const m of [38, 44, 50, 53]) brass(v, hit, m, 1, 0.19, 1.5);
    hiss(v, { t: hit, f: 3000, type: 'highpass', q: 0.5, peak: 0.16, d: 1.3 });
  }),
  /** The Pilot comes in on two blasts of a steam horn over the wash. */
  pilotIntro: spec(11, 1, (v, t) => {
    room(v, 0.6);
    hiss(v, { t, f: 500, to: 1400, q: 0.6, peak: 0.16, a: 0.5, hold: 0.6, d: 0.7 });
    for (const [at, d] of [[0.1, 0.3], [0.6, 1.3]] as const) {
      for (const m of [43, 50, 55]) brass(v, t + at, m, 1, 0.2, d);
      tone(v, { t: t + at, f: hz(31), type: 'sawtooth', peak: 0.18, a: 0.04, hold: d * 0.4, d });
    }
    boom(v, t + 0.6, 62, 0.8, 1.3);
  }),
  /** The Bookmaker: the post horn, then the bell for the off. */
  bookmakerIntro: spec(11, 1, (v, t) => {
    room(v, 0.45);
    [67, 72, 76, 79].forEach((m, i) => brass(v, t + i * 0.13, m, 1, 0.2, i === 3 ? 0.5 : 0.1));
    for (let i = 0; i < 9; i++) bell(v, t + 0.78 + i * 0.075, hz(84), 0.13, 0.16);
    boom(v, t + 0.78, 80, 0.7, 0.9);
  }),
  /** A wall of current on its way. */
  foghorn: alert(10, 0.4, (v, t, r) => {
    for (const m of [43, 49]) brass(v, t, m, r, 0.19, 0.5);
    hiss(v, { t, f: 400, to: 1800, q: 0.8, peak: 0.16, a: 0.3, d: 0.4 });
  }),
  /** The bell before a heat. */
  offBell: alert(10, 0.4, (v, t, r) => {
    for (let i = 0; i < 5; i++) bell(v, t + i * 0.085, 1320 * r, 0.14, 0.18);
  }),
  phase: alert(10, 0.6, (v, t) => {
    room(v, 0.45);
    hiss(v, { t, f: 250, to: 3000, q: 1.5, peak: 0.3, a: 0.5, d: 0.08 });
    boom(v, t + 0.55, 80, 0.8, 0.8);
    for (const m of [39, 45, 51]) brass(v, t + 0.55, m, 1, 0.19, 0.7);
  }),
  stamp: alert(8, 0.3, (v, t) => {
    room(v, 0.2);
    boom(v, t, 140, 0.75, 0.16);
    hiss(v, { t, f: 900, type: 'lowpass', peak: 0.55, d: 0.08 });
    hiss(v, { t: t + 0.11, f: 2400, to: 1400, q: 0.8, peak: 0.2, a: 0.03, d: 0.16 });
  }),
  cleared: spec(9, 0.8, (v, t) => {
    room(v, 0.45);
    for (const m of [55, 58, 62]) brass(v, t, m, 1, 0.12, 0.2);
    for (const m of [50, 57, 62, 66]) brass(v, t + 0.28, m, 1, 0.13, 0.8);
    bell(v, t + 0.3, hz(78), 0.1, 0.9);
    boom(v, t + 0.28, 90, 0.35, 0.3);
  }),
  hover: spec(2, 0.04, (v, t) => hiss(v, { t, f: 2400, q: 2, peak: 0.09, d: 0.018 })),
  click: spec(5, 0.03, (v, t) => {
    hiss(v, { t, f: 1800, q: 1.5, peak: 0.25, d: 0.025 });
    tone(v, { t, f: 330, to: 220, type: 'triangle', peak: 0.16, d: 0.05 });
  }),
  buy: spec(6, 0.08, (v, t) => {
    coin(v, t, 1100, 0.17);
    coin(v, t + 0.09, 1480, 0.17);
    boom(v, t, 170, 0.2, 0.08);
  }),
  reward: spec(7, 0.2, (v, t) => {
    room(v, 0.4);
    [62, 65, 69, 76].forEach((m, i) => bell(v, t + i * 0.085, hz(m), 0.16, 0.55));
  }),
  victory: spec(12, 1, (v, t) => {
    room(v, 0.45);
    const line: [number, number, number][] = [[62, 0, 0.14], [65, 0.18, 0.14], [69, 0.36, 0.14], [74, 0.56, 1.3]];
    for (const [m, at, d] of line) brass(v, t + at, m, 1, 0.2, d);
    for (const m of [50, 57, 66]) brass(v, t + 0.56, m, 1, 0.13, 1.4);
    boom(v, t + 0.56, 90, 0.55, 0.9);
    [78, 81, 86].forEach((m, i) => bell(v, t + 0.7 + i * 0.12, hz(m), 0.09, 0.9));
  }),
  defeat: spec(12, 1, (v, t) => {
    room(v, 0.55);
    for (const [i, m] of [57, 53, 49].entries()) brass(v, t + i * 0.42, m, 1, 0.19, i === 2 ? 1.5 : 0.35);
    for (const m of [38, 45]) tone(v, { t: t + 0.84, f: hz(m), type: v.g.organWave, peak: 0.2, a: 0.08, d: 1.8 });
  }),
} satisfies Record<string, Spec>;

export type SfxName = keyof typeof SFX;
export const SFX_NAMES = Object.keys(SFX) as SfxName[];

/** Per-sound trim, tuned against scripts/audio-check.cjs. Unlisted sounds play as written. */
const LEVEL: Partial<Record<SfxName, number>> = {
  high: 2.2, pair: 1.2, twoPair: 1.1, straight: 0.8, flush: 0.85, fullHouse: 0.8, four: 0.7, straightFlush: 0.85,
  royal: 1.25, five: 0.8,
  shoot: 2.3, shootSawed: 1.4, shootDerringer: 1.5, shootRifle: 1.3, shootTwins: 2.6, shootLetter: 2.2,
  pilotIntro: 0.7, bookmakerIntro: 0.75, foghorn: 0.8, offBell: 1.1, draw: 3, select: 1.8, hit: 1.9, crit: 1.4, killSmall: 1.6, killMid: 1.1, killBig: 0.9, killBoss: 0.85,
  spawn: 2.8, enemyShoot: 2.1, bulletCleared: 5, hover: 5, click: 1.6,
  playerHit: 1.4, playerDied: 0.85, dash: 1.2, vice: 1.3, wave: 0.7, bossIntro: 0.8, phase: 0.8, cleared: 0.8,
  explosion: 0.8, reward: 0.8, victory: 0.8, defeat: 0.8,
};

const MAX_VOICES = 28;

export interface PlayOptions { rate?: number; pan?: number; k?: number }

export class SfxPlayer {
  private readonly voices: { v: Voice; pri: number }[] = [];
  private readonly last = new Map<SfxName, number>();

  constructor(private readonly g: Graph) {}

  /** Returns false if throttled or out-prioritised. */
  play(name: SfxName, t: number, o?: PlayOptions): boolean {
    const s: Spec = SFX[name];
    const prev = this.last.get(name);
    if (prev !== undefined && t - prev < s.gap) return false;
    if (!this.makeRoom(t, s.pri)) return false;
    this.last.set(name, t);
    const v = new Voice(this.g, s.alert ? this.g.alertIn : this.g.sfxIn, false, o?.pan ?? 0);
    v.out.gain.value = LEVEL[name] ?? 1;
    s.build(v, t, o?.rate ?? 1, o?.k ?? 0);
    this.voices.push({ v, pri: s.pri });
    return true;
  }

  private makeRoom(t: number, pri: number): boolean {
    let n = 0;
    for (const x of this.voices) if (x.v.end > t) this.voices[n++] = x;
    this.voices.length = n;
    if (n < MAX_VOICES) return true;
    let worst = 0;
    for (let i = 1; i < n; i++) if (this.voices[i]!.pri < this.voices[worst]!.pri) worst = i;
    const victim = this.voices[worst]!;
    if (victim.pri > pri) return false;
    victim.v.kill(t);
    this.voices.splice(worst, 1);
    return true;
  }
}
