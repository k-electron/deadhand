import type { GameAudio } from '../game/contracts';
import type { Graph } from './graph';
import { Voice, hiss, hz, tone } from './synth';

export type Scene = Parameters<GameAudio['setScene']>[0];

/** Swung 4/4: three steps to the beat. */
const STEPS = 12;

interface Chord { root: number; tones: number[] }
const chord = (root: number, ...tones: number[]): Chord => ({ root, tones });
const Dm = chord(38, 0, 3, 7, 14);
const Dm6 = chord(38, 0, 3, 7, 9);
const Gm = chord(43, 0, 3, 7, 10);
const A7 = chord(45, 0, 4, 10, 13);
const Bb = chord(46, 0, 4, 7, 11);
const Bb7 = chord(46, 0, 4, 7, 10);
const C7 = chord(36, 0, 4, 7, 10);
const Em7b5 = chord(40, 0, 3, 6, 10);
const Eb7 = chord(39, 0, 4, 7, 10);
const F = chord(41, 0, 4, 7, 11);

/** Four-bar phrases, all in D minor. */
const P = {
  turn: [Dm, Gm, A7, Dm],
  andalusian: [Dm, C7, Bb7, A7],
  minorTwoFive: [Gm, Em7b5, A7, Dm6],
  noir: [Dm6, Dm6, Bb7, A7],
  lift: [Gm, C7, F, Bb],
  dread: [Dm, Eb7, Dm, A7],
  still: [Dm, Dm6, Gm, Dm],
};

interface Style {
  bpm: number;
  phrases: Chord[][];
  bass: 'long' | 'two' | 'walk' | 'ostinato';
  drums: 'brushes' | 'swing' | 'drive' | 'heavy' | 'none';
  comp: 'pad' | 'vibes' | 'stabs';
  /** Chance that an eight-bar section carries the lead motif. */
  lead: number;
  horn: boolean;
  /** Intensity added to whatever the fight reports. */
  push: number;
}

const STYLES: Record<Scene, Style> = {
  menu: { bpm: 72, phrases: [P.noir, P.still, P.turn], bass: 'long', drums: 'brushes', comp: 'pad', lead: 0.6, horn: true, push: 0 },
  map: { bpm: 88, phrases: [P.turn, P.still, P.lift], bass: 'two', drums: 'brushes', comp: 'vibes', lead: 0.45, horn: false, push: 0 },
  fight: { bpm: 126, phrases: [P.turn, P.andalusian, P.minorTwoFive, P.noir], bass: 'walk', drums: 'swing', comp: 'stabs', lead: 0.5, horn: true, push: 0 },
  elite: { bpm: 134, phrases: [P.andalusian, P.dread, P.noir], bass: 'walk', drums: 'drive', comp: 'stabs', lead: 0.55, horn: true, push: 1 },
  boss: { bpm: 116, phrases: [P.dread, P.andalusian, P.noir], bass: 'ostinato', drums: 'heavy', comp: 'stabs', lead: 0.7, horn: true, push: 1 },
  shop: { bpm: 96, phrases: [P.lift, P.turn, P.minorTwoFive], bass: 'walk', drums: 'brushes', comp: 'vibes', lead: 0.45, horn: false, push: 0 },
  end: { bpm: 66, phrases: [P.still, P.noir], bass: 'long', drums: 'none', comp: 'pad', lead: 0.6, horn: true, push: 0 },
};

const COMP_RHYTHMS = [[0, 5], [5], [2, 9], [3, 8], [0], [11], [6, 11], []];
const LEAD_RHYTHMS = [
  [0, 2, 3, 6], [2, 5, 6, 9], [3, 5, 6], [0, 3, 5, 8, 9], [5, 6, 11], [0, 8], [2, 3, 5, 12, 15], [6, 9, 11, 12],
  [0, 3, 6, 9, 12], [8, 9, 11, 12, 18], [3, 12, 14, 15],
];
/** D natural minor over two octaves, from D4. */
const SCALE = [62, 64, 65, 67, 69, 70, 72, 74, 76, 77, 79, 81];

/** Each act sits in its own key and at its own pace: home, a third down and dragging, a tone up and hurried. */
const ACTS = [{ shift: 0, pace: 1 }, { shift: -3, pace: 0.94 }, { shift: 2, pace: 1.08 }] as const;

const pick = <T>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)]!;
const fold = (midi: number, lo: number): number => lo + ((((midi - lo) % 12) + 12) % 12);

interface Note { step: number; midi: number; len: number }
interface Deck {
  scene: Scene;
  style: Style;
  input: GainNode;
  /** Comping instruments: a slow tremolo sits on this bus. */
  organ: GainNode;
  /** Sends to the room as well as the dry bus. */
  air: GainNode;
  nodes: AudioNode[];
  lfo: OscillatorNode;
}

export class Music {
  private deck: Deck | null = null;
  private wanted: Scene = 'menu';
  private step = 0;
  private bar = 0;
  private next = 0.05;
  private phrase: Chord[] = P.still;
  private nextPhrase: Chord[] = P.still;
  private comp: number[] = [];
  private motif: Note[] = [];
  private leadOn = false;
  private walk: number[] = [38, 41, 45, 44];
  private intensity = 0;
  private level = 0;
  private lowHp = false;
  private act: (typeof ACTS)[number] = ACTS[0];
  private nextAct: (typeof ACTS)[number] = ACTS[0];
  /** Playback speed, 1 = the written tempo. */
  rate = 1;

  constructor(private readonly g: Graph) {}

  setScene(scene: Scene): void {
    this.wanted = scene;
  }

  /** Layers change on the next bar line. */
  setIntensity(intensity: number, lowHp: boolean): void {
    this.intensity = intensity;
    this.lowHp = lowHp;
  }

  /** Takes hold on the next bar line. */
  setAct(act: number): void {
    this.nextAct = ACTS[act - 1] ?? ACTS[0];
  }

  /** Queues every step that starts before `until`. */
  schedule(until: number): void {
    const now = this.g.ctx.currentTime;
    if (this.next < now) this.next = now + 0.03;
    while (this.next < until) {
      if (this.step === 0) this.startBar(this.next);
      this.playStep(this.next);
      this.next += this.stepDur();
      this.step = (this.step + 1) % STEPS;
    }
  }

  private stepDur(): number {
    return 60 / (this.deck?.style.bpm ?? 90) / 3 / this.rate / this.act.pace;
  }

  private makeDeck(scene: Scene, t: number, fade: number): Deck {
    const ctx = this.g.ctx;
    const input = ctx.createGain();
    input.gain.value = 0;
    input.gain.setValueAtTime(fade > 0 ? 0.001 : 1, t);
    if (fade > 0) input.gain.linearRampToValueAtTime(1, t + fade);
    input.connect(this.g.musicIn);
    const organ = ctx.createGain();
    organ.gain.value = 0.85;
    organ.connect(input);
    const depth = ctx.createGain();
    depth.gain.value = 0.15;
    depth.connect(organ.gain);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 4.6;
    lfo.connect(depth);
    lfo.start(t);
    const air = ctx.createGain();
    air.connect(input);
    const wet = ctx.createGain();
    wet.gain.value = 0.3;
    air.connect(wet);
    wet.connect(this.g.musicReverb);
    organ.connect(wet);
    return { scene, style: STYLES[scene], input, organ, air, nodes: [input, organ, depth, air, wet, lfo], lfo };
  }

  private retire(d: Deck, t: number): void {
    d.input.gain.cancelScheduledValues(t);
    d.input.gain.setTargetAtTime(0, t, 0.45);
    // Long enough for every note already queued on it to finish.
    d.lfo.onended = () => { for (const n of d.nodes) n.disconnect(); };
    d.lfo.stop(t + 6);
  }

  private startBar(t: number): void {
    this.act = this.nextAct;
    let deck = this.deck;
    if (!deck || deck.scene !== this.wanted) {
      if (deck) this.retire(deck, t);
      deck = this.deck = this.makeDeck(this.wanted, t, deck ? 1.2 : 0);
      this.bar = 0;
      this.nextPhrase = deck.style.phrases[0]!;
    }
    const style = deck.style;
    if (this.bar % 4 === 0) {
      this.phrase = this.nextPhrase;
      const others = style.phrases.filter((p) => p !== this.phrase);
      this.nextPhrase = pick(others.length > 0 ? others : style.phrases);
    }
    if (this.bar % 8 === 0) {
      this.leadOn = Math.random() < style.lead;
      this.motif = this.makeMotif();
    }
    // Rise at once, fall one layer at a time so a single kill does not strip the band.
    const target = Math.min(3, this.intensity + style.push);
    this.level = target >= this.level ? target : this.level - 1;
    this.comp = pick(COMP_RHYTHMS);
    this.walk = this.walkBar();
    this.bar++;
  }

  private chordAt(barInPhrase: number): Chord {
    return this.phrase[barInPhrase % 4]!;
  }

  private walkBar(): number[] {
    const i = this.bar % 4;
    const c = this.chordAt(i);
    const root = fold(c.root, 36);
    const following = i === 3 ? this.nextPhrase[0]! : this.phrase[i + 1]!;
    const target = fold(following.root, 36);
    const third = root + c.tones[1]!;
    const fifth = root + c.tones[2]!;
    const [second, thirdBeat] = pick([[third, fifth], [root + 2, third], [fifth, third], [root + 12, fifth], [third, root + 5]]);
    return [root, second!, thirdBeat!, target + pick([-1, 1, -1, 2])];
  }

  /** Two bars of melody as a short random walk that lands on chord tones. */
  private makeMotif(): Note[] {
    const rhythm = pick(LEAD_RHYTHMS);
    let at = pick([2, 4, 4, 7]);
    return rhythm.map((step, i) => {
      at = Math.min(SCALE.length - 1, Math.max(0, at + pick([-2, -1, -1, 1, 1, 2, 3])));
      const gap = (rhythm[i + 1] ?? step + 8) - step;
      return { step, midi: SCALE[at]!, len: Math.min(gap, 9) };
    });
  }

  private voice(dest: AudioNode, taped = true, pan = 0): Voice {
    return new Voice(this.g, dest, taped, pan);
  }

  private playStep(t: number): void {
    const d = this.deck!;
    const s = this.step;
    const beat = s % 3 === 0 ? s / 3 : -1;
    const barInPhrase = (this.bar - 1) % 4;
    const c = this.chordAt(barInPhrase);
    const sd = this.stepDur();
    this.playBass(d, t, s, beat, sd);
    this.playDrums(d, t, s, beat, sd);
    this.playComp(d, t, s, c, sd);
    this.playLead(d, t, s, c, sd);
    if (this.lowHp) this.playDanger(d, t, s, sd);
  }

  private playBass(d: Deck, t: number, s: number, beat: number, sd: number): void {
    const [root, second, third, approach] = this.walk as [number, number, number, number];
    switch (d.style.bass) {
      case 'long':
        if (s === 0) this.bass(d, t, root, sd * 9, 0.55);
        if (s === 9 && Math.random() < 0.3) this.bass(d, t, approach, sd * 2.5, 0.4);
        break;
      case 'two':
        if (s === 0) this.bass(d, t, root, sd * 5, 0.55);
        if (s === 6) this.bass(d, t, third, sd * 5, 0.45);
        if (s === 11 && Math.random() < 0.35) this.bass(d, t, approach, sd, 0.3);
        break;
      case 'walk':
        if (beat >= 0) this.bass(d, t, [root, second, third, approach][beat]!, sd * 2.8, beat === 0 ? 0.62 : 0.52);
        else if (s === 11 && this.level >= 2 && Math.random() < 0.3) this.bass(d, t, approach, sd * 0.8, 0.3);
        break;
      case 'ostinato': {
        const riff: Record<number, number> = { 0: root, 2: root, 3: root + 12, 6: root, 8: root + 1, 9: approach };
        const m = riff[s];
        if (m !== undefined) this.bass(d, t, m, sd * (s === 3 || s === 9 ? 2.6 : 1.4), s === 0 ? 0.65 : 0.5);
        break;
      }
    }
  }

  private playDrums(d: Deck, t: number, s: number, beat: number, sd: number): void {
    const kind = d.style.drums;
    const lv = this.level;
    if (kind === 'none') return;
    if (kind === 'brushes') {
      // Circular sweep, leaning on two and four.
      if (beat >= 0) this.sweep(d, t, sd * 3, beat % 2 === 1 ? 0.085 : 0.045);
      if (s === 3 || s === 9) this.tap(d, t, 0.06);
      if (s === 11 && Math.random() < 0.3) this.tap(d, t, 0.04);
      return;
    }
    // Ride: "ding, ding-a, ding, ding-a".
    if (s === 0 || s === 3 || s === 5 || s === 6 || s === 9 || s === 11) {
      this.ride(d, t, (s === 3 || s === 9 ? 0.075 : s % 3 === 0 ? 0.055 : 0.035) * (lv >= 2 ? 1.15 : 1));
    }
    const driven = kind === 'drive' || kind === 'heavy';
    if (lv >= 1 || driven) {
      if (s === 3 || s === 9) this.snare(d, t, 0.14 + lv * 0.02);
      if (s === 0 || (s === 6 && (lv >= 2 || kind === 'heavy'))) this.kick(d, t, kind === 'heavy' ? 0.5 : 0.32);
      if (beat >= 0) this.sweep(d, t, sd * 3, 0.035);
    }
    if (kind === 'drive' && (s === 2 || s === 8)) this.rim(d, t, s === 2 ? 0.09 : 0.06);
    if (kind === 'heavy' && (s === 8 || s === 11 || (this.bar % 2 === 0 && s === 10))) this.tom(d, t, s === 11 ? 41 : 45, 0.24);
    if (lv >= 2 && s === 8 && this.bar % 4 === 0) this.snare(d, t, 0.09);
    if (lv >= 3) {
      if (s % 3 === 2) this.tap(d, t, 0.045);
      if (this.bar % 4 === 0 && s >= 9) this.tom(d, t, 50 - (s - 9) * 4, 0.2);
    }
  }

  private playComp(d: Deck, t: number, s: number, c: Chord, sd: number): void {
    const voicing = (): number[] => c.tones.slice(1).map((i) => fold(c.root + i, 55));
    if (d.style.comp === 'pad') {
      if (s === 0) for (const m of voicing()) this.organ(d, t, m, sd * 11, 0.045, 0.35);
    } else if (d.style.comp === 'vibes') {
      if (this.comp.includes(s)) voicing().forEach((m, i) => this.vibes(d, t + i * 0.018, m + 12, 0.05));
      else if (s === 0 && this.comp.length < 2) for (const m of voicing()) this.organ(d, t, m, sd * 10, 0.025, 0.4);
    } else {
      const sparse = this.level < 2;
      if (this.comp.includes(s) && (!sparse || this.bar % 2 === 1)) {
        for (const m of voicing()) this.organ(d, t, m, sd * (s === 0 ? 2.5 : 1.3), sparse ? 0.042 : 0.052, 0.015);
      }
      // A low menacing swell under elites, bosses and crowded tables.
      if (s === 0 && this.level >= 2 && this.bar % 2 === 1) {
        this.organ(d, t, fold(c.root, 38), sd * 11, 0.05, 0.6);
        if (d.scene === 'boss') this.horn(d, t + sd * 6, fold(c.root + 6, 45), sd * 5, 0.07);
      }
    }
  }

  private playLead(d: Deck, t: number, s: number, c: Chord, sd: number): void {
    const half = (this.bar - 1) % 8;
    // Call in bars 3-4, answer in bars 7-8; fights also need the crowd for it.
    if (!this.leadOn || (half !== 2 && half !== 3 && half !== 6 && half !== 7)) return;
    if (d.style.comp === 'stabs' && this.level < 1) return;
    const at = (half % 2) * STEPS + s;
    const note = this.motif.find((n) => n.step === at);
    if (!note) return;
    let midi = note.midi;
    if (half >= 6 && note === this.motif[this.motif.length - 1]) midi = fold(c.root + c.tones[0]!, 62);
    else if (s % 6 === 0 || note.len >= 5) {
      // Long and strong notes move to the nearest chord tone.
      let best = midi;
      let dist = 99;
      for (const iv of c.tones) {
        const cand = fold(c.root + iv, midi - 5);
        if (Math.abs(cand - midi) < dist) { dist = Math.abs(cand - midi); best = cand; }
      }
      midi = best;
    }
    if (d.style.horn) this.horn(d, t, midi - (d.scene === 'boss' ? 12 : 0), sd * note.len * 0.9, 0.11);
    else this.vibes(d, t, midi + 12, 0.07);
  }

  private playDanger(d: Deck, t: number, s: number, sd: number): void {
    if (s === 0 || s === 2) this.kick(d, t, s === 0 ? 0.55 : 0.35);
    if (s === 0 && this.bar % 2 === 1) {
      this.organ(d, t, 62, sd * 22, 0.03, 0.8);
      this.organ(d, t, 63, sd * 22, 0.022, 1);
    }
  }

  private bass(d: Deck, t: number, midi: number, dur: number, vel: number): void {
    const v = this.voice(d.input);
    const f = hz(midi + this.act.shift);
    const lp = v.filter('lowpass', 900, 0.8);
    lp.frequency.setValueAtTime(1100, t);
    lp.frequency.exponentialRampToValueAtTime(280, t + 0.2);
    const body = tone(v, { t, f, type: 'triangle', peak: vel * 0.55, a: 0.012, d: dur, dest: lp });
    // The finger slides into the note.
    body.frequency.setValueAtTime(f * 0.965, t);
    body.frequency.exponentialRampToValueAtTime(f, t + 0.05);
    tone(v, { t, f, peak: vel * 0.42, a: 0.015, d: dur * 0.9 });
    hiss(v, { t, f: 700, q: 1, peak: vel * 0.06, d: 0.02 });
  }

  private ride(d: Deck, t: number, vel: number): void {
    const v = this.voice(d.air, false, 0.25);
    hiss(v, { t, f: 5200, q: 1.4, peak: vel, d: 0.11 });
  }

  private tap(d: Deck, t: number, vel: number): void {
    const v = this.voice(d.air, false, -0.2);
    hiss(v, { t, f: 3400, q: 0.9, peak: vel * 1.6, d: 0.05 });
  }

  private sweep(d: Deck, t: number, dur: number, vel: number): void {
    const v = this.voice(d.input, false, -0.15);
    hiss(v, { t, f: 1500, to: 3200, q: 0.7, peak: vel, a: dur * 0.55, d: dur * 0.5 });
  }

  private snare(d: Deck, t: number, vel: number): void {
    const v = this.voice(d.air, false, -0.1);
    hiss(v, { t, f: 2100, q: 0.6, peak: vel, a: 0.006, d: 0.13 });
    tone(v, { t, f: 190, to: 150, peak: vel * 0.5, d: 0.07 });
  }

  private kick(d: Deck, t: number, vel: number): void {
    const v = this.voice(d.input, false);
    tone(v, { t, f: 105, to: 46, glide: 0.09, peak: vel, a: 0.004, d: 0.2 });
  }

  private rim(d: Deck, t: number, vel: number): void {
    const v = this.voice(d.air, false, 0.3);
    tone(v, { t, f: 820, type: 'triangle', peak: vel, d: 0.035 });
  }

  private tom(d: Deck, t: number, midi: number, vel: number): void {
    const v = this.voice(d.air);
    tone(v, { t, f: hz(midi) * 1.4, to: hz(midi), glide: 0.08, peak: vel, d: 0.3 });
    hiss(v, { t, f: 600, type: 'lowpass', peak: vel * 0.4, d: 0.07 });
  }

  private organ(d: Deck, t: number, midi: number, dur: number, vel: number, attack: number): void {
    const v = this.voice(d.organ);
    const release = Math.min(0.5, dur * 0.4);
    tone(v, { t, f: hz(midi + this.act.shift), type: this.g.organWave, peak: vel, a: Math.min(attack, dur * 0.5), hold: Math.max(0, dur - attack - release), d: release });
  }

  private vibes(d: Deck, t: number, midi: number, vel: number): void {
    const v = this.voice(d.organ);
    v.send(this.g.musicReverb, 0.3);
    const f = hz(midi + this.act.shift);
    tone(v, { t, f, peak: vel, a: 0.006, d: 0.9 });
    tone(v, { t, f: f * 4, peak: vel * 0.1, d: 0.16 });
  }

  /** Muted trumpet: a bright wave through a nasal band that opens like a "wah". */
  private horn(d: Deck, t: number, midi: number, dur: number, vel: number): void {
    const v = this.voice(d.air, true, 0.1);
    const lp = v.filter('lowpass', 3000, 0.7);
    const nasal = v.filter('peaking', 1300, 1.2, lp);
    nasal.gain.value = 9;
    const hp = v.filter('highpass', 320, 0.7, nasal);
    const wah = v.filter('lowpass', 700, 2.2, hp);
    wah.frequency.setValueAtTime(600, t);
    wah.frequency.exponentialRampToValueAtTime(2300, t + 0.09);
    wah.frequency.exponentialRampToValueAtTime(1200, t + Math.max(0.2, dur));
    const f = hz(midi + this.act.shift);
    const o = tone(v, { t, f, type: this.g.hornWave, peak: vel, a: 0.035, hold: Math.max(0.03, dur - 0.15), d: 0.18, dest: wah });
    o.frequency.setValueAtTime(f * 0.97, t);
    o.frequency.exponentialRampToValueAtTime(f, t + 0.07);
    if (dur > 0.3) {
      const depth = v.gain(0, o.frequency);
      depth.gain.setValueAtTime(0, t + 0.18);
      depth.gain.linearRampToValueAtTime(f * 0.007, t + 0.45);
      v.osc('sine', 5.3, t, t + dur + 0.1, depth);
    }
  }
}
