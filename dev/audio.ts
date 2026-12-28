import { createAudio, createEngine } from '../src/audio';
import type { Scene } from '../src/audio/music';
import { SFX_NAMES, type SfxName } from '../src/audio/sfx';
import type { GameAudio } from '../src/game/contracts';
import type { GameEvent, HandScore, Settings, World } from '../src/shared/types';

const SCENES: Scene[] = ['menu', 'map', 'fight', 'elite', 'boss', 'shop', 'end'];
const UI: Parameters<GameAudio['ui']>[0][] = ['hover', 'click', 'deny', 'buy', 'reward', 'card', 'victory', 'defeat'];
const RATE = 44100;
/** Worst case for clipping: every slider at the top. */
const FULL: Settings = { master: 1, music: 1, sfx: 1, shake: 1, reducedMotion: false, bigSuits: false, damageNumbers: true };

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

const renderScene = (scene: Scene, opts: { intensity?: number; lowHp?: boolean; timeScale?: number; seconds?: number } = {}): Promise<Levels> => {
  const seconds = opts.seconds ?? 20;
  return offline(seconds, (e) => {
    if (opts.timeScale !== undefined) e.setTime(opts.timeScale, 0);
    e.music.setScene(scene);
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

// ---------- Live bench, driven through the real GameAudio interface ----------

const settings: Settings = { ...FULL, master: 0.8, music: 0.7, sfx: 0.8 };
const audio = createAudio(settings);
const el = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const score = (type: HandScore['type']): HandScore => ({
  type, scoring: [], chips: 10, mult: 2, damage: 20, critChance: 0, area: 1, knockback: 1, burn: false, gold: 0, blood: 0, shattered: [],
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
  { t: 'playerHit', ...at, damage: 1 },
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

const bench = { SFX_NAMES, SCENES, UI, EVENTS, FULL, renderSfx, renderScene, renderStress, renderTransitions, audio, createAudio, fakeWorld };
Object.assign(window, { audioBench: bench });
