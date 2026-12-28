import type { Graph } from './graph';

export const hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

/** One sound and every node it owns. Disconnects itself when its last source ends. */
export class Voice {
  readonly out: GainNode;
  /** Context time at which the last source stops. */
  end = 0;
  private pending = 0;
  private readonly nodes: AudioNode[] = [];
  private readonly sources: AudioScheduledSourceNode[] = [];

  constructor(readonly g: Graph, dest: AudioNode, private readonly taped = false, pan = 0) {
    this.out = g.ctx.createGain();
    this.nodes.push(this.out);
    if (pan !== 0 && typeof g.ctx.createStereoPanner === 'function') {
      const p = g.ctx.createStereoPanner();
      p.pan.value = pan;
      this.out.connect(p);
      p.connect(dest);
      this.nodes.push(p);
    } else {
      this.out.connect(dest);
    }
  }

  gain(value: number, dest: AudioNode | AudioParam = this.out): GainNode {
    const n = this.g.ctx.createGain();
    n.gain.value = value;
    if (dest instanceof AudioNode) n.connect(dest);
    else n.connect(dest);
    this.nodes.push(n);
    return n;
  }

  filter(type: BiquadFilterType, freq: number, q: number, dest: AudioNode = this.out): BiquadFilterNode {
    const f = this.g.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    f.connect(dest);
    this.nodes.push(f);
    return f;
  }

  send(bus: AudioNode, amount: number): void {
    this.out.connect(this.gain(amount, bus));
  }

  osc(type: OscillatorType | PeriodicWave, freq: number, t0: number, t1: number, dest: AudioNode | AudioParam): OscillatorNode {
    const o = this.g.ctx.createOscillator();
    if (typeof type === 'object') o.setPeriodicWave(type);
    else o.type = type;
    o.frequency.value = freq;
    if (dest instanceof AudioNode) o.connect(dest);
    else o.connect(dest);
    if (this.taped) this.g.tape.connect(o.detune);
    this.run(o, t1, this.taped ? o.detune : null);
    o.start(t0);
    o.stop(t1);
    return o;
  }

  noise(t0: number, t1: number, dest: AudioNode, rate = 1): void {
    const s = this.g.ctx.createBufferSource();
    s.buffer = this.g.noise;
    s.loop = true;
    s.playbackRate.value = rate;
    s.connect(dest);
    this.run(s, t1, null);
    s.start(t0, Math.random() * 1.5);
    s.stop(t1);
  }

  /** Fast fade, for voice stealing. */
  kill(t: number): void {
    this.out.gain.setTargetAtTime(0, t, 0.006);
    for (const s of this.sources) s.stop(t + 0.04);
    this.end = t;
  }

  private run(src: AudioScheduledSourceNode, t1: number, taped: AudioParam | null): void {
    this.pending++;
    this.sources.push(src);
    this.end = Math.max(this.end, t1);
    src.onended = () => {
      src.disconnect();
      if (taped) this.g.tape.disconnect(taped);
      if (--this.pending === 0) for (const n of this.nodes) n.disconnect();
    };
  }
}

/** Attack, optional hold, then an exponential fall to silence. Returns the end time. */
function envelope(p: AudioParam, t: number, peak: number, a: number, hold: number, d: number): number {
  const end = t + a + hold + d;
  p.value = 0;
  p.setValueAtTime(0, t);
  p.linearRampToValueAtTime(peak, t + a);
  if (hold > 0) p.setValueAtTime(peak, t + a + hold);
  p.exponentialRampToValueAtTime(Math.max(1e-5, peak * 0.001), end);
  return end;
}

interface Shape {
  t: number;
  /** Frequency in Hz: pitch for a tone, filter frequency for noise. */
  f: number;
  /** Glide target, reached after `glide` seconds (default: the whole sound). */
  to?: number;
  glide?: number;
  peak: number;
  a?: number;
  hold?: number;
  d: number;
  dest?: AudioNode;
}

const sweep = (p: AudioParam, s: Shape, end: number): void => {
  p.setValueAtTime(s.f, s.t);
  if (s.to !== undefined) p.exponentialRampToValueAtTime(s.to, s.glide === undefined ? end : s.t + s.glide);
};

export function tone(v: Voice, s: Shape & { type?: OscillatorType | PeriodicWave }): OscillatorNode {
  const g = v.gain(0, s.dest ?? v.out);
  const end = envelope(g.gain, s.t, s.peak, s.a ?? 0.003, s.hold ?? 0, s.d);
  const o = v.osc(s.type ?? 'sine', s.f, s.t, end + 0.01, g);
  sweep(o.frequency, s, end);
  return o;
}

export function hiss(v: Voice, s: Shape & { q?: number; type?: BiquadFilterType }): void {
  const g = v.gain(0, s.dest ?? v.out);
  const end = envelope(g.gain, s.t, s.peak, s.a ?? 0.002, s.hold ?? 0, s.d);
  const f = v.filter(s.type ?? 'bandpass', s.f, s.q ?? 1, g);
  sweep(f.frequency, s, end);
  v.noise(s.t, end + 0.01, f);
}
