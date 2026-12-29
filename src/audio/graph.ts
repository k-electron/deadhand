import type { Settings } from '../shared/types';

/** The fixed part of the mixer. Works on any BaseAudioContext so it can be rendered offline. */
export interface Graph {
  ctx: BaseAudioContext;
  sfxIn: GainNode;
  /** Danger warnings and the player's own injuries: louder than nothing, and never ducked. */
  alertIn: GainNode;
  /** Everything else that is not music, turned down while a warning speaks. */
  bedDuck: GainNode;
  sfxReverb: GainNode;
  musicIn: GainNode;
  musicReverb: GainNode;
  /** Held-record effect: muffles the whole music bus. */
  musicFilter: BiquadFilterNode;
  /** Cents added to the pitch of every music oscillator. */
  tape: ConstantSourceNode;
  duck: GainNode;
  musicVol: GainNode;
  sfxVol: GainNode;
  masterVol: GainNode;
  noise: AudioBuffer;
  organWave: PeriodicWave;
  hornWave: PeriodicWave;
}

export const FILTER_OPEN = 14000;
/** Where the music filter closes to while time stands still. A phone speaker plays almost nothing under 500 Hz. */
export const FILTER_SHUT = { room: 430, phone: 1300 };
/** Lift into the limiter for a phone speaker, and the bass it cannot play that would only eat the headroom. */
const PHONE = { drive: 4, cut: 140, music: 1.6 };
const CEILING = 0.95;

function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}

/** A small dark room: decaying, low-passed noise. */
function roomImpulse(ctx: BaseAudioContext): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * 1.3);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let low = 0;
    for (let i = 0; i < len; i++) {
      low += 0.35 * (Math.random() * 2 - 1 - low);
      data[i] = low * (1 - i / len) ** 3;
    }
  }
  return buf;
}

function wave(ctx: BaseAudioContext, harmonics: number[]): PeriodicWave {
  const real = new Float32Array(harmonics.length + 1);
  const imag = new Float32Array(harmonics.length + 1);
  harmonics.forEach((h, i) => { imag[i + 1] = h; });
  return ctx.createPeriodicWave(real, imag);
}

/** Linear up to the knee, then bends into the ceiling: a last guard behind the compressor. */
function clipCurve(): Float32Array<ArrayBuffer> {
  const knee = 0.7;
  const curve = new Float32Array(2049);
  for (let i = 0; i < curve.length; i++) {
    const x = (i / 1024) - 1;
    const a = Math.abs(x);
    const y = a <= knee ? a : knee + (CEILING - knee) * Math.tanh((a - knee) / (CEILING - knee));
    curve[i] = Math.sign(x) * y;
  }
  return curve;
}

export function createGraph(ctx: BaseAudioContext, phone = false): Graph {
  const gain = (to: AudioNode, value = 1): GainNode => {
    const g = ctx.createGain();
    g.gain.value = value;
    g.connect(to);
    return g;
  };
  const masterVol = gain(ctx.destination);
  const shaper = ctx.createWaveShaper();
  shaper.curve = clipCurve();
  shaper.connect(masterVol);
  // The compressor adds its own make-up gain; the trim takes it back out.
  const trim = gain(shaper, 0.65);
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -12;
  comp.knee.value = 8;
  comp.ratio.value = 12;
  comp.attack.value = 0.003;
  comp.release.value = 0.22;
  comp.connect(trim);

  let mix: AudioNode = comp;
  if (phone) {
    const cut = ctx.createBiquadFilter();
    cut.type = 'highpass';
    cut.frequency.value = PHONE.cut;
    cut.connect(gain(comp, PHONE.drive));
    mix = cut;
  }
  const sfxVol = gain(mix);
  const musicVol = gain(phone ? gain(mix, PHONE.music) : mix);
  const duck = gain(musicVol);
  const musicFilter = ctx.createBiquadFilter();
  musicFilter.type = 'lowpass';
  musicFilter.frequency.value = FILTER_OPEN;
  musicFilter.Q.value = 0.5;
  musicFilter.connect(duck);

  const impulse = roomImpulse(ctx);
  const room = (to: AudioNode): GainNode => {
    const conv = ctx.createConvolver();
    conv.buffer = impulse;
    conv.connect(to);
    return gain(conv);
  };

  const bedDuck = gain(sfxVol);
  const tape = ctx.createConstantSource();
  tape.offset.value = 0;
  tape.start();

  return {
    ctx, masterVol, sfxVol, musicVol, duck, musicFilter, tape,
    // Fixed balance between the buses, so equal sliders give effects the lead over the band.
    bedDuck,
    sfxIn: gain(bedDuck, 1.5),
    alertIn: gain(sfxVol, 1.5),
    sfxReverb: room(sfxVol),
    musicIn: gain(musicFilter, 0.45),
    musicReverb: room(musicFilter),
    noise: noiseBuffer(ctx),
    organWave: wave(ctx, [1, 0.5, 0.28, 0.12, 0, 0.08, 0, 0.05]),
    hornWave: wave(ctx, [1, 0.75, 0.6, 0.45, 0.32, 0.22, 0.14, 0.09, 0.05, 0.03]),
  };
}

/** Squared so the slider's travel is audible all the way down, with true silence at 0. */
const perceptual = (v: number): number => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) ** 2 : 0);

export function applyVolumes(g: Graph, s: Settings): void {
  g.masterVol.gain.value = perceptual(s.master);
  g.musicVol.gain.value = perceptual(s.music);
  g.sfxVol.gain.value = perceptual(s.sfx);
}
