import { createAudio, createEngine } from '../src/audio';
import type { Scene } from '../src/audio/music';
import { SFX_NAMES, type SfxName } from '../src/audio/sfx';
import type { GameAudio } from '../src/game/contracts';
import type { GameEvent, HandScore, Settings, World } from '../src/shared/types';

const SCENES: Scene[] = ['menu', 'map', 'fight', 'elite', 'boss', 'shop', 'end'];
const UI: Parameters<GameAudio['ui']>[0][] = ['hover', 'click', 'deny', 'buy', 'reward', 'card', 'victory', 'defeat'];
const RATE = 44100;
/** Worst case for clipping: every slider at the top. */
const FULL: Settings = { master: 1, music: 1, sfx: 1, shake: 1, reducedMotion: false, bigSuits: false, damageNumbers: true, autoSort: 'rank' };

interface Levels {
  peak: number;
  /** RMS from the first to the last audible sample. */
  rms: number;
  /** Loudest 50ms window: the closest thing here to how loud a sound feels. */
  loud: number;
  seconds: number;
  nans: number;
  /** Share of signal energy above roughly 4kHz. */
  bright: number;
}

function measure(buf: AudioBuffer): Levels {
  const chans = [buf.getChannelData(0), buf.getChannelData(1)];
  const win = Math.floor(buf.sampleRate * 0.05);
  const a = Math.exp((-2 * Math.PI * 4000) / buf.sampleRate);
  let peak = 0;
  let nans = 0;
  let first = -1;
  let last = -1;
  let loud = 0;
  let acc = 0;
  let total = 0;
  let high = 0;
  const low = [0, 0];
  for (let i = 0; i < buf.length; i++) {
    for (let c = 0; c < 2; c++) {
      const x = chans[c]![i]!;
      if (!Number.isFinite(x)) { nans++; continue; }
      const m = Math.abs(x);
      if (m > peak) peak = m;
      if (m > 0.001) { if (first < 0) first = i; last = i; }
      acc += x * x;
      total += x * x;
      low[c] = (1 - a) * x + a * low[c]!;
      high += (x - low[c]!) ** 2;
    }
    if ((i + 1) % win === 0) {
      loud = Math.max(loud, Math.sqrt(acc / (2 * win)));
      acc = 0;
    }
  }
  let sum = 0;
  for (let i = Math.max(0, first); i <= last; i++) sum += chans[0]![i]! ** 2 + chans[1]![i]! ** 2;
  const n = first < 0 ? 0 : last - first + 1;
  return {
    peak, nans, loud,
    rms: n > 0 ? Math.sqrt(sum / (2 * n)) : 0,
    seconds: n / buf.sampleRate,
    bright: total > 0 ? high / total : 0,
  };
}

async function offline(seconds: number, setup: (engine: ReturnType<typeof createEngine>) => void): Promise<Levels> {
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * RATE), RATE);
  setup(createEngine(ctx, FULL));
  return measure(await ctx.startRendering());
}

const renderSfx = (name: SfxName): Promise<Levels> => offline(4.5, (e) => e.play(name, 0.02, { k: name === 'explosion' ? 1 : 3 }));

const renderScene = (scene: Scene, opts: { intensity?: number; lowHp?: boolean; timeScale?: number; seconds?: number; act?: number } = {}): Promise<Levels> => {
  const seconds = opts.seconds ?? 20;
  return offline(seconds, (e) => {
    if (opts.timeScale !== undefined) e.setTime(opts.timeScale, 0);
    e.music.setScene(scene);
    e.music.setAct(opts.act ?? 1);
    e.music.setIntensity(opts.intensity ?? 0, opts.lowHp ?? false);
    e.music.schedule(seconds);
  });
};

/** A crowded boss room: full band plus a pile of effects, fifty kills in one frame among them. */
const renderStress = (): Promise<Levels & { kills: number }> => {
  let kills = 0;
  return offline(10, (e) => {
    e.music.setScene('boss');
    e.music.setIntensity(3, true);
    e.music.schedule(10);
    for (let i = 0; i < 50; i++) if (e.sfx.play('killSmall', 0.5)) kills++;
    for (let i = 0; i < 400; i++) e.play(SFX_NAMES[i % SFX_NAMES.length]!, 1 + i * 0.02);
    for (const n of ['royal', 'five', 'killBoss', 'playerHit', 'bossIntro', 'four'] as const) e.play(n, 9.2);
  }).then((l) => ({ ...l, kills }));
};

/** Moves between scenes inside one render, to exercise the bar-line crossfade. */
const renderTransitions = (): Promise<Levels> => offline(24, (e) => {
  SCENES.forEach((s, i) => {
    e.music.setScene(s);
    e.music.schedule((i + 1) * 3.4);
  });
});

// ---------- Can a warning be picked out of a busy mix? ----------

/** Repeatable noise and melody, so the three stems below line up and a run can be compared with the last. */
function seeded(): void {
  let x = 0x2545f491;
  Math.random = () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 4294967296;
  };
}

/** A crowded room, second by second: guns, hits, deaths, coins, a played hand and a blast. */
const BUSY: [SfxName, number, number][] = [
  ['shoot', 0.11, 0.15], ['hit', 0.16, 0.1], ['killSmall', 0.3, 0.3], ['killMid', 0.55, 0.9], ['enemyShoot', 0.2, 0.19],
  ['gold', 0.42, 0.5], ['draw', 0.37, 0.4], ['dash', 0.9, 1.7], ['flush', 1.2, 2.9], ['explosion', 2.2, 2.3], ['straight', 2.6, 3.1],
];

interface Masking { median: number; worst: number; clear: number }

const SIZE = 4096;
/** Power per third-octave band, 100 Hz to 8 kHz, of one Hann-windowed slice. */
function bands(samples: Float32Array, from: number): number[] {
  const re = new Float64Array(SIZE);
  const im = new Float64Array(SIZE);
  for (let i = 0; i < SIZE; i++) re[i] = (samples[from + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE));
  for (let i = 1, j = 0; i < SIZE; i++) {
    let bit = SIZE >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) [re[i], re[j]] = [re[j]!, re[i]!];
  }
  for (let len = 2; len <= SIZE; len <<= 1) {
    const step = (-2 * Math.PI) / len;
    for (let i = 0; i < SIZE; i += len) {
      for (let k = 0; k < len / 2; k++) {
        const c = Math.cos(step * k), s = Math.sin(step * k);
        const a = i + k, b = a + len / 2;
        const tr = re[b]! * c - im[b]! * s;
        const ti = re[b]! * s + im[b]! * c;
        re[b] = re[a]! - tr;
        im[b] = im[a]! - ti;
        re[a] = re[a]! + tr;
        im[a] = im[a]! + ti;
      }
    }
  }
  return Array.from({ length: 20 }, (_, n) => {
    const mid = 100 * 2 ** (n / 3);
    let sum = 0;
    for (let k = Math.ceil((mid * 2 ** (-1 / 6) * SIZE) / RATE); k <= (mid * 2 ** (1 / 6) * SIZE) / RATE; k++) sum += re[k]! ** 2 + im[k]! ** 2;
    return sum;
  });
}

/**
 * Renders the music, the other effects and the warning separately, ahead of the compressor (which turns
 * all three down alike), then asks for the best band of each warning how far it stands above the rest.
 */
async function renderMasking(warning: SfxName, scene: Scene): Promise<Masking> {
  const seconds = 10;
  const times = Array.from({ length: 8 }, (_, i) => 0.7 + i * 1.13);
  const events: [number, SfxName][] = times.map((t) => [t, warning]);
  for (const [name, at, every] of BUSY) for (let t = at; t < seconds - 0.3; t += every) events.push([t, name]);
  events.sort((a, b) => a[0] - b[0]);
  // All three stems hear the same events, so ducking and the voice limit act as they would in the game.
  const stem = async (part: 'music' | 'bed' | 'cue'): Promise<Float32Array> => {
    seeded();
    const ctx = new OfflineAudioContext(2, seconds * RATE, RATE);
    const engine = createEngine(ctx, FULL);
    const { sfxVol, musicVol } = engine.graph;
    sfxVol.disconnect();
    musicVol.disconnect();
    (part === 'music' ? musicVol : sfxVol).connect(ctx.destination);
    if (part === 'music') {
      engine.music.setScene(scene);
      engine.music.setIntensity(3, true);
      engine.music.schedule(seconds);
    }
    const { voices } = engine.sfx as unknown as { voices: { v: { out: GainNode } }[] };
    for (const [t, name] of events) {
      const before = voices[voices.length - 1];
      engine.play(name, t);
      const made = voices[voices.length - 1];
      if (made && made !== before && part !== 'music' && (name === warning) !== (part === 'cue')) made.v.out.gain.value = 0;
    }
    const out = await ctx.startRendering();
    const l = out.getChannelData(0), r = out.getChannelData(1);
    return l.map((x, i) => (x + r[i]!) / 2);
  };
  const music = await stem('music');
  const rest = await stem('bed');
  const mask = music.map((x, i) => x + rest[i]!);
  const signal = await stem('cue');
  const best = times.map((t) => {
    // The window in which the warning itself is strongest, not the luckiest gap in the mix.
    let loud = 0;
    let at = 0;
    let s: number[] = [];
    for (let off = 0; off <= 0.3; off += 0.02) {
      const from = Math.floor((t + off) * RATE);
      const here = bands(signal, from);
      const sum = here.reduce((n, v) => n + v, 0);
      if (sum > loud) { loud = sum; at = from; s = here; }
    }
    const m = bands(mask, at);
    const loudest = Math.max(...s);
    // Bands carrying little of the warning cannot be what the ear picks it out by.
    return Math.max(...s.map((v, i) => (v > loudest / 10 ? 10 * Math.log10(v / (m[i]! + 1e-12)) : -99)));
  }).sort((a, b) => a - b);
  return { median: (best[3]! + best[4]!) / 2, worst: best[0]!, clear: best.filter((v) => v >= 10).length / best.length };
}

/** What a phone's speaker would play, above 300 Hz at the default sliders: dB, and how much of it is pushed into the limiter's curve. */
async function renderPhone(what: Scene | SfxName, phone = true, timeScale = 1): Promise<{ db: number; peak: number; bent: number }> {
  seeded();
  const scene = (SCENES as readonly string[]).includes(what);
  const ctx = new OfflineAudioContext(2, (scene ? 12 : 1.5) * RATE, RATE);
  const engine = createEngine(ctx, { ...FULL, master: 0.8, music: 0.6, sfx: 0.8 }, phone);
  engine.setTime(timeScale, 0);
  if (scene) {
    engine.music.setScene(what as Scene);
    engine.music.schedule(12);
  } else engine.play(what as SfxName, 0.02, { k: 3 });
  const level = 0.8 ** 2;
  const d = (await ctx.startRendering()).getChannelData(0);
  let peak = 0, bent = 0;
  for (const v of d) { peak = Math.max(peak, Math.abs(v)); if (Math.abs(v) > 0.8 * level) bent++; }
  const out = new OfflineAudioContext(1, d.length, RATE);
  const src = out.createBufferSource();
  src.buffer = new AudioBuffer({ length: d.length, sampleRate: RATE });
  src.buffer.copyToChannel(d, 0);
  const cut = out.createBiquadFilter();
  cut.type = 'highpass';
  cut.frequency.value = 300;
  src.connect(cut).connect(out.destination);
  src.start();
  const h = (await out.startRendering()).getChannelData(0);
  // The loudest tenth of a second for an effect, the whole of it for music.
  const size = scene ? h.length : RATE / 10;
  let best = 0;
  for (let at = 0; at + size <= h.length; at += size) { let e = 0; for (let k = at; k < at + size; k++) e += h[k]! ** 2; best = Math.max(best, e / size); }
  return { db: 10 * Math.log10(best + 1e-12), peak, bent: bent / d.length };
}

// ---------- Live bench, driven through the real GameAudio interface ----------

const settings: Settings = { ...FULL, master: 0.8, music: 0.7, sfx: 0.8 };
const audio = createAudio(settings);
const el = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const score = (type: HandScore['type']): HandScore => ({
  type, scoring: [], chips: 10, mult: 2, damage: 20, hit: 14, critHit: 28, critChance: 0, area: 1, knockback: 1, burn: false, gold: 0, blood: 0, shattered: [],
});
const card = { id: 1, rank: 14 as const, suit: 'S' as const, foil: null };
const at = { x: 0, y: 0 };

const EVENTS: GameEvent[] = [
  { t: 'shoot', ...at },
  ...(['high', 'pair', 'twoPair', 'three', 'straight', 'flush', 'fullHouse', 'four', 'straightFlush', 'royal', 'five'] as const)
    .map((type): GameEvent => ({ t: 'handPlayed', score: score(type), ...at, angle: 0 })),
  { t: 'handDenied', reason: 'bench' },
  { t: 'draw', card },
  { t: 'reshuffle' },
  { t: 'discard', count: 3 },
  { t: 'select', index: 0, on: true },
  { t: 'hit', ...at, damage: 4, crit: false, enemyId: 1, suit: null },
  { t: 'hit', ...at, damage: 9, crit: true, enemyId: 1, suit: 'S' },
  { t: 'kill', ...at, kind: 'chip', elite: false, boss: false },
  { t: 'kill', ...at, kind: 'shark', elite: false, boss: false },
  { t: 'kill', ...at, kind: 'bouncer', elite: true, boss: false },
  { t: 'kill', ...at, kind: 'dealer', elite: false, boss: true },
  { t: 'spawn', ...at, kind: 'chip' },
  { t: 'telegraph', ...at, kind: 'dash' },
  { t: 'enemyShoot', ...at },
  { t: 'explosion', ...at, r: 120, hostile: true },
  { t: 'playerHit', ...at, damage: 1, how: 'pellet', by: null, fromX: 0, fromY: 0 },
  { t: 'playerDied' },
  { t: 'dash', ...at, dx: 1, dy: 0 },
  { t: 'heal', amount: 1 },
  { t: 'gold', amount: 1, ...at },
  { t: 'goldStolen', amount: 3 },
  { t: 'bulletCleared', ...at },
  { t: 'shatter', card },
  { t: 'viceTriggered', viceId: 'bench' },
  { t: 'wave', wave: 2, waves: 3 },
  { t: 'bossIntro', kind: 'dealer' },
  { t: 'bossPhase', phase: 2 },
  { t: 'rule', rule: { id: 'bench', name: 'Bench', text: '', t: 5 } },
  { t: 'rule', rule: null },
  { t: 'cleared' },
];

/** Only the fields the audio reads. */
function fakeWorld(): World {
  const n = Number(el<HTMLInputElement>('enemies').value);
  const partial = {
    status: 'fighting',
    timeScale: Number(el<HTMLInputElement>('ts').value),
    player: { x: 0, y: 0, hp: el<HTMLInputElement>('lowhp').checked ? 1 : 6 },
    enemies: Array.from({ length: n }, () => ({ dead: false })),
  };
  return partial as unknown as World;
}

let queued: GameEvent[] = [];
let prev = performance.now();
let inFight = false;
function loop(now: number): void {
  audio.frame(inFight ? fakeWorld() : null, queued, (now - prev) / 1000);
  queued = [];
  prev = now;
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

function button(parent: string, label: string, onClick: () => void): void {
  const b = document.createElement('button');
  b.textContent = label;
  b.addEventListener('click', onClick);
  el(parent).append(b);
}

el('unlock').addEventListener('click', () => {
  audio.unlock();
  el('state').textContent = 'unlocked';
});
for (const s of SCENES) {
  button('scenes', s, () => {
    inFight = s === 'fight' || s === 'elite' || s === 'boss';
    audio.setScene(s);
  });
}
for (const e of EVENTS) {
  const detail = e.t === 'handPlayed' ? ` ${e.score.type}` : e.t === 'kill' ? ` ${e.kind}` : '';
  button('sfx', e.t + detail, () => { queued.push(e); });
}
for (const u of UI) button('ui', u, () => audio.ui(u));

const bench = { renderPhone, SFX_NAMES, SCENES, UI, EVENTS, FULL, renderSfx, renderScene, renderMasking, renderStress, renderTransitions, audio, createAudio, fakeWorld };
Object.assign(window, { audioBench: bench });
