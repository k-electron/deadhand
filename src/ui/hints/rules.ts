// When a newcomer is told something in a fight, and when it goes. Pure: facts and deeds in, at most one hint out.
import type { CharacterId, HandType } from '../../shared/types';

/** Where the hints already given are kept. */
export interface Memory { has(key: string): boolean; add(key: string): void }

/** A button or meter of the fight that a hint lights up. */
export type Part = 'play' | 'best' | 'discard' | 'dash' | 'pile' | 'blood' | 'pause' | 'preview';
export interface Marks {
  /** Positions in the hand, left to right. */
  cards?: readonly number[];
  parts?: readonly Part[];
  /** An enemy the words are pinned under. */
  foe?: number;
}

/** What is true of the fight this frame. */
export interface Facts {
  /** Real seconds since the last look; 0 while nothing runs. */
  dt: number;
  /** World seconds that passed while the player was walking. */
  stride: number;
  room: string;
  run: string;
  act: number;
  /** Rooms of this run already won. */
  cleared: number;
  character: CharacterId;
  moving: boolean;
  cards: number;
  full: boolean;
  /** The deal is waiting for the player to move, with room in the hand. */
  stalled: boolean;
  frozen: boolean;
  best: { type: HandType; at: readonly number[] };
  highest: number;
  /** Two cards of one rank, the highest such, whatever else the hand holds. */
  pair: readonly number[] | null;
  /** Positions of picked cards. */
  picked: readonly number[];
  pickedType: HandType | null;
  foils: readonly number[];
  discards: number;
  dashes: number;
  hp: number;
  maxHp: number;
  blood: number;
  /** Enemies close by. */
  crowd: number;
  /** A shot or a body is close enough to matter. */
  threat: boolean;
  /** So close that nothing new should be said unless it helps. */
  danger: boolean;
  shill: number | null;
  elite: number | null;
  cooler: number | null;
  boss: number | null;
  /** The first living enemy of each kind. */
  foes: Readonly<Record<string, number>>;
}

/** What has just happened. */
export interface Deeds {
  played: HandType[];
  discarded: boolean;
  dashed: boolean;
  bested: boolean;
  drew: number;
  /** What each hit taken came from: an enemy kind, 'boss', 'blast' or 'shot'. */
  hurt: string[];
  killed: string[];
  phased: boolean;
  healed: boolean;
}
export const noDeeds = (): Deeds => ({ played: [], discarded: false, dashed: false, bested: false, drew: 0, hurt: [], killed: [], phased: false, healed: false });

export interface Shown {
  /** Which words, and what is remembered about having said them. */
  key: string;
  marks: Marks;
}

type LeftBy = 'done' | 'read' | 'moment' | 'waved' | 'cut' | 'bumped';
interface LogEntry { key: string; room: string; at: number; seconds: number; read: number; left: LeftBy }

/** Real seconds it takes to read a line. */
export const readTime = (words: number): number => Math.min(5, Math.max(2.5, 1 + words * 0.28));

export const LIMITS = {
  /** Hints beyond the first lesson's three steps, per room. */
  perRoom: 3,
  /** Real seconds of quiet between two hints. */
  quiet: 7,
  basicQuiet: 0.6,
  urgentQuiet: 1.5,
  /** Real seconds a room is left alone when it opens. */
  settle: 2,
  /** Real seconds past its reading time before a hint gives up, and the most any hint is ever up. */
  linger: 6,
  most: 14,
  mostBasic: 20,
} as const;

interface Seen {
  /** Real seconds in this run with no step taken and nothing picked. */
  idle: number;
  walked: number;
  hands: number;
  singles: number;
  types: Set<HandType>;
  hits: Map<string, number>;
  hurt: number;
  /** Real seconds since a hand was last played. */
  unplayed: number;
  /** World seconds walked, and cards drawn, since the draw lesson was raised. */
  frozenFor: number;
  phase: 'phase' | 'phase-heal' | null;
}
const fresh = (): Seen => ({ idle: 0, walked: 0, hands: 0, singles: 0, types: new Set(), hits: new Map(), hurt: 0, unplayed: 0, frozenFor: 0, phase: null });

type Rank = 'basic' | 'tip' | 'urgent';
interface Lesson {
  id: string;
  order: number;
  rank: Rank;
  /** Real seconds the moment has to last first: someone who already does it has done it by then. */
  after: number;
  /** Only worth saying early on. */
  acts: number;
  when(f: Facts, s: Seen): Shown | null;
}

const lesson = (id: string, order: number, rank: Rank, after: number, when: Lesson['when'], acts = 1): Lesson => ({ id, order, rank, after, acts, when });
const show = (key: string, marks: Marks = {}): Shown => ({ key, marks });
const matched = (t: HandType | null): boolean => t !== null && t !== 'high';

/** Highest order speaks first. */
export const LESSONS: readonly Lesson[] = [
  lesson('move', 100, 'basic', 1.5, (f) => (f.cleared === 0 ? show('move') : null)),
  lesson('who', 95, 'basic', 0.8, (f) => (f.character === 'undertaker' || f.character === 'heiress' ? show(`who-${f.character}`) : null)),
  lesson('pick', 90, 'basic', 4, (f, s) => {
    if (s.hands > 0 || !f.cards || f.picked.length > 1) return null;
    return f.pair ? show('pick', { cards: f.pair }) : show('pick-high', { cards: [f.highest] });
  }),
  lesson('play', 85, 'basic', 3, (f, s) => (s.hands === 0 && f.picked.length > 0 ? show('play', { parts: ['play'] }) : null)),
  lesson('dash', 80, 'urgent', 0, (f, s) => (s.hurt > 0 && f.dashes > 0 && f.threat ? show('dash', { parts: ['dash'] }) : null)),
  lesson('throw', 76, 'urgent', 3, (f, s) => (f.crowd >= 4 && f.cards >= 5 && s.unplayed >= 7 ? show('throw', { parts: [f.picked.length ? 'play' : 'best'] }) : null)),
  lesson('hit', 78, 'tip', 1.2, (f, s) => {
    for (const [cause, n] of s.hits) {
      if (n < 2) continue;
      const foe = f.foes[cause] ?? (cause === 'boss' ? f.boss : null);
      return show(`hit:${cause}`, foe == null ? {} : { foe });
    }
    return null;
  }),
  lesson('cooler', 74, 'tip', 1.5, (f) => (f.frozen && f.cooler !== null ? show('cooler', { foe: f.cooler, parts: ['pile'] }) : null), 2),
  lesson('shield', 72, 'tip', 2.5, (f) => (f.shill !== null ? show('shield', { foe: f.shill }) : null), 2),
  lesson('match', 70, 'tip', 3, (f, s) => (s.singles >= 2 && f.pair && !matched(f.pickedType) ? show('match', { cards: f.pair }) : null)),
  lesson('draw', 66, 'tip', 2.5, (f, s) => (s.hands > 0 && f.stalled && f.cards <= 3 && f.character !== 'undertaker' ? show('draw', { parts: ['pile'] }) : null)),
  lesson('draw-kills', 66, 'tip', 2.5, (f, s) => (s.hands > 0 && f.cards <= 2 && f.character === 'undertaker' ? show('draw-kills', { parts: ['pile'] }) : null)),
  // A full hand with no pair at all is rare, so after the first room a lone pair is reason enough.
  lesson('discard', 65, 'tip', 2, (f) => {
    const dead = f.best.type === 'high' || (f.best.type === 'pair' && f.cleared >= 1);
    if (!f.full || !dead || f.discards <= 0) return null;
    return f.picked.length ? show('discard-picked', { parts: ['discard'] }) : show('discard', { parts: ['discard'] });
  }),
  lesson('flush', 60, 'tip', 5, (f, s) => (s.hands > 0 && (f.best.type === 'flush' || f.best.type === 'straightFlush') ? show('flush', { cards: f.best.at }) : null)),
  lesson('straight', 59, 'tip', 5, (f, s) => (s.hands > 0 && f.best.type === 'straight' ? show('straight', { cards: f.best.at }) : null)),
  lesson('phase', 57, 'tip', 0.5, (f, s) => (s.phase && f.boss !== null ? show(s.phase) : null)),
  lesson('boss', 55, 'tip', 0.5, (f) => (f.boss !== null ? show('boss', { foe: f.boss }) : null)),
  lesson('elite', 50, 'tip', 2, (f) => (f.elite !== null ? show('elite', { foe: f.elite }) : null)),
  lesson('best', 40, 'tip', 0, (f, s) => {
    const beyondPairs = [...s.types].some((t) => t !== 'high' && t !== 'pair');
    return s.hands > 0 && s.idle >= 8 && !f.moving && !f.picked.length && f.cards >= 5 && !beyondPairs ? show('best', { parts: ['best'] }) : null;
  }),
  lesson('blood', 30, 'tip', 1, (f) => (f.blood >= 1 && f.hp < f.maxHp ? show('blood', { parts: ['blood'] }) : null)),
  lesson('ladder', 25, 'tip', 4, (f, s) => (s.hands >= 3 && f.cleared >= 1 && !f.moving && !f.picked.length ? show('ladder', { parts: ['pause'] }) : null)),
  lesson('foil', 22, 'tip', 2, (f) => (f.foils.length ? show('foil', { cards: f.foils }) : null)),
  lesson('sum', 20, 'tip', 3, (f, s) => (s.hands >= 2 && f.cleared >= 1 && matched(f.pickedType) ? show('sum', { parts: ['preview'] }) : null)),
  lesson('suits', 18, 'tip', 3, (f) => (f.cleared >= 2 && f.picked.length >= 2 ? show('suits', { parts: ['preview'] }) : null)),
].sort((a, b) => b.order - a.order);

/** The key under which a lesson is remembered: the two pick wordings are one lesson, each enemy's hit its own. */
const lessonKey = (id: string, key: string): string => (id === 'hit' ? key : id);

interface Up {
  lesson: Lesson;
  key: string;
  shown: Shown;
  seconds: number;
  age: number;
  read: number;
  room: string;
}

export class Coach {
  private up: Up | null = null;
  private seen = fresh();
  private run = '';
  private room = '';
  private used = 0;
  private quiet: number = LIMITS.quiet;
  private inRoom = 0;
  private clock = 0;
  private readonly held = new Map<string, number>();
  private readonly said = new Set<string>();
  readonly log: LogEntry[] = [];

  /** `words` counts the words of a key's line, so each is given time to be read. */
  constructor(private memory: Memory, private readonly words: (key: string) => number) {}

  /** What was learned is kept by the game; a new game object or a reset brings a new memory. */
  setMemory(memory: Memory): void { this.memory = memory; }

  private retired(key: string): boolean { return this.memory.has(`x:${key}`); }
  /** They do it already, or have now: it is never said, and if it is up it goes. */
  private know(key: string): void {
    if (!this.retired(key)) this.memory.add(`x:${key}`);
    if (this.up?.key === key) this.end('done');
  }

  private end(left: LeftBy): void {
    const up = this.up;
    if (!up) return;
    this.up = null;
    this.quiet = 0;
    this.log.push({ key: up.shown.key, room: up.room, at: Math.round((this.clock - up.age) * 10) / 10, seconds: Math.round(up.seconds * 10) / 10, read: Math.round(up.read * 10) / 10, left });
    if (left === 'done') return;
    // Up too briefly to have been read, it may come back the once. Read, or shown twice, it is over.
    if (up.seconds >= up.read || this.memory.has(`1:${up.key}`)) this.memory.add(`x:${up.key}`);
    else this.memory.add(`1:${up.key}`);
  }

  /** The player waves it away, or the fight is leaving the screen. */
  dismiss(): void { this.end('waved'); }
  leave(): void { this.end('cut'); }

  private learn(f: Facts, d: Deeds): void {
    const s = this.seen;
    s.walked += f.stride;
    if (s.walked >= 0.6) this.know('move');
    s.idle = f.moving || f.picked.length || d.played.length ? 0 : s.idle + f.dt;
    s.unplayed = d.played.length ? 0 : s.unplayed + f.dt;
    for (const type of d.played) {
      s.hands++;
      s.types.add(type);
      s.singles = type === 'high' ? s.singles + 1 : 0;
      this.know('play');
      this.know('pick');
      if (type !== 'high') this.know('match');
      if (type === 'flush' || type === 'straightFlush' || type === 'royal') this.know('flush');
      if (type === 'straight') this.know('straight');
      // Three kinds of hand that match something: they know the ladder and how it pays.
      if ([...s.types].filter((t) => t !== 'high').length >= 3) { this.know('ladder'); this.know('sum'); this.know('best'); }
      if (f.crowd >= 3 && f.cards >= 3) this.know('throw');
    }
    if (f.picked.length > 1) this.know('pick');
    if (d.discarded) this.know('discard');
    if (d.dashed) this.know('dash');
    if (d.bested) this.know('best');
    if (d.drew > 0 && f.moving) {
      s.frozenFor += d.drew;
      if (s.frozenFor >= 6) this.know('draw');
    }
    for (const cause of d.hurt) {
      s.hurt++;
      s.hits.set(cause, (s.hits.get(cause) ?? 0) + 1);
    }
    if (d.killed.includes('shill')) this.know('shield');
    if (d.killed.includes('cooler')) this.know('cooler');
    if (d.phased) s.phase = d.healed ? 'phase-heal' : 'phase';
  }

  /** One frame of a fight. `covered` is true while the words are hidden behind something that matters more. */
  tick(f: Facts, d: Deeds, covered = false): Shown | null {
    if (f.run !== this.run) { this.leave(); this.run = f.run; this.seen = fresh(); }
    if (f.room !== this.room) {
      this.leave();
      this.room = f.room;
      this.used = 0;
      this.inRoom = 0;
      this.quiet = LIMITS.quiet;
      this.held.clear();
      this.said.clear();
      this.seen.phase = null;
    }
    this.clock += f.dt;
    this.inRoom += f.dt;
    this.quiet += f.dt;
    this.learn(f, d);

    let up = this.up;
    if (up) {
      up.age += f.dt;
      if (!covered) up.seconds += f.dt;
      const now = up.lesson.when(f, this.seen);
      const same = now && lessonKey(up.lesson.id, now.key) === up.key;
      if (same) up.shown = now;
      // Cards shift under a stale mark; the words may stay, the marks may not.
      else up.shown = { key: up.shown.key, marks: up.shown.marks.cards ? { ...up.shown.marks, cards: [] } : up.shown.marks };
      const most = up.lesson.rank === 'basic' ? LIMITS.mostBasic : Math.min(LIMITS.most, up.read + LIMITS.linger);
      if (up.age >= most) this.end('read');
      else if (!same && (up.seconds >= up.read || up.age >= up.read + 2)) this.end('moment');
      up = this.up;
    }

    for (const l of LESSONS) {
      const found = f.act <= l.acts ? l.when(f, this.seen) : null;
      if (!found) { this.held.delete(l.id); continue; }
      const time = (this.held.get(l.id) ?? 0) + f.dt;
      this.held.set(l.id, time);
      const key = lessonKey(l.id, found.key);
      if (up?.key === key || this.retired(key) || this.said.has(key) || time < l.after) continue;
      if (up) {
        // Only something that could save the player takes the place of a line, and only of a read one.
        if (l.rank !== 'urgent' || up.lesson.rank === 'urgent' || up.seconds < up.read) continue;
      } else if (this.quiet < (l.rank === 'basic' ? LIMITS.basicQuiet : l.rank === 'urgent' ? LIMITS.urgentQuiet : LIMITS.quiet)) continue;
      if (l.rank !== 'urgent' && f.danger) continue;
      if (l.rank === 'tip' && (this.inRoom < LIMITS.settle || this.used >= LIMITS.perRoom)) continue;
      if (up) this.end('bumped');
      if (l.rank !== 'basic') this.used++;
      this.said.add(key);
      this.up = { lesson: l, key, shown: found, seconds: 0, age: 0, read: readTime(this.words(found.key)), room: f.room };
      break;
    }
    return this.up?.shown ?? null;
  }
}
