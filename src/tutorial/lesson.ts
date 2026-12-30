// The practice lesson: what each step puts on the table, what the player has to do to pass it, and what is
// worth saying meanwhile. Pure and deterministic; the words themselves are in ui/tutorial/words.ts.
import type { Bullet, GameEvent, HandType, Vec, World } from '../shared/types';
import { api } from '../sim/combat';
import { TUNING } from '../sim/config';
import { AI, windupStretch } from '../sim/enemyConfig';
import { createPractice, dismiss, inside, kings, nameOf, pin, place, queue, shot, standing, type CardName, type Target } from './table';

export const STEPS = ['walk', 'gun', 'pair', 'draw', 'vice', 'dash', 'swap', 'flush', 'end'] as const;
export type StepId = (typeof STEPS)[number];

export type Line =
  | 'walk' | 'walk-here'
  | 'charge' | 'gun' | 'gun-near'
  | 'pair' | 'pair-more' | 'pair-play' | 'pair-single' | 'pair-again' | 'pair-fly'
  | 'draw' | 'redraw'
  | 'vice' | 'vice-more' | 'vice-play' | 'vice-single' | 'vice-again' | 'vice-not'
  | 'dash'
  | 'swap' | 'swap-press' | 'swap-walk' | 'swap-threw'
  | 'flush' | 'flush-help' | 'flush-best' | 'flush-miss' | 'flush-again'
  | 'wrong' | 'extra'
  | 'hurt' | 'hurt-touch'
  /** What the step that has just been passed showed. */
  | `${Exclude<StepId, 'end'>}-done`;

export interface Marks {
  cards?: readonly number[];
  parts?: readonly ('play' | 'discard' | 'dash' | 'pile' | 'best')[];
  foe?: number;
}

/** The parts of the fight screen the lesson brings in one by one. Hearts are there from the start. */
export type HudPart = 'sidearm' | 'cards' | 'vices' | 'dash' | 'discard' | 'best';

export interface View {
  step: StepId;
  index: number;
  /** What to do now. */
  line: Line | null;
  /** What was just learned: alone for a beat, then the small row over the next instruction until it has been read. */
  result: Line | null;
  /** Something that happened to the player, said without taking the instruction away. */
  aside: Line | null;
  /** What has been introduced so far. The rest is hidden and cannot be pressed. */
  shown: readonly HudPart[];
  marks: Marks;
  /** A place on the floor to walk to, in table units. */
  spot: Vec | null;
  /** 0, then 1 when nothing has happened for a while, then 2. */
  nudge: 0 | 1 | 2;
}

/** A choice made with the table stopped, as rewards are in a run. */
export type Sheet = 'vice' | 'end';

/** The deck from the top: the opening hand, then what walking brings, so that each step's cards come by themselves. */
const DECK: readonly CardName[] = [
  '9S', 'KC', '7S', '4H', 'KD', '5S', '3D', '2C',
  'KH', 'KS',
  '8H', '6C',
  // None of these pairs with a spade that is kept, so the finale's choice is a clean one.
  'TD', 'AH', '4C', '2H', '6D', '3H',
];
const FLUSH: readonly CardName[] = ['QS', 'JS', '9S', '7S', '5S'];
export const PRACTICE_VICE = 'knuckles';

/** Real seconds of nothing happening before the words grow louder, and before they point at Skip. */
export const NUDGE = [15, 40] as const;
/** Real seconds what was just learned stands alone before the next step begins. */
export const BEAT: Partial<Record<StepId, number>> = { walk: 2.4, flush: 3.4 };
const SHORT_BEAT = 1.6;
/**
 * Real seconds a slow reader needs (one, and then 2.5 words a second) for the lines that no act of theirs answers.
 * The words are checked against these.
 */
export const HOLD = {
  gun: 5, 'gun-near': 4.2,
  'walk-done': 3.4, 'gun-done': 4.2, 'pair-done': 2.6, 'draw-done': 3, 'vice-done': 5, 'dash-done': 3.4,
  'swap-done': 3.4, 'flush-done': 3, 'pair-single': 4.6, 'pair-again': 4.2, 'vice-single': 5, 'vice-again': 4.6,
  'vice-not': 4.6, 'swap-threw': 4.6, 'flush-miss': 4.6, 'flush-again': 4.6, hurt: 5, 'hurt-touch': 5.4,
} as const satisfies Partial<Record<Line, number>>;
/** The lines that ask for walking: only under these does walking count as getting on with it. */
const WALKING: ReadonlySet<Line | null> = new Set<Line>(
  ['walk', 'charge', 'gun', 'gun-near', 'pair-fly', 'pair-single', 'vice-single', 'draw', 'redraw', 'swap-walk', 'swap-threw', 'flush-miss'],
);
/** Real seconds before a lost heart comes back. */
const MEND = 0.8;
/** Real seconds of standing still that count as having seen time stop. */
const PAUSE = 1.8;
/** Real seconds between cards as a hand is dealt in. */
const DEAL = 0.07;

/** The ring of shots: far less than a dash covers, so any dash from its middle is through it. */
const RING = 90;
const RING_SHOTS = 20;
/** Shots going round the gold ring, alternately either way: they are always about it, and only move when time does. */
const ORBITS = [{ r: 82, n: 5, speed: 40 }, { r: 150, n: 7, speed: -36 }, { r: 232, n: 9, speed: 34 }] as const;
/** One that hit the player comes back only this far from them, so none appears close by. */
const UNSEEN = 220;

/** About six seconds of walking once it has charged: none of the gun's shots at it misses. */
const DIE_HEALTH = 115;
/** Once it has charged, a die left this far behind comes back to stand near the player, this fast. */
const FAR = 210;
/** Nearer than this the player is about to walk into it, and it moves over. */
const CLOSE = 70;
const NEAR = 130;
const NEAR_SPEED = 600;
/** The words are over the player. What stands higher than them by more than this is brought down from under them. */
const ABOVE = 40;
const OVERHEAD = 120;
/** The finale's crowd is all about the player, and reaches no higher than this where there is room lower down. */
const CROWD_ABOVE = 90;
/** How fast a target that has been moved gets to its new mark. */
const GLIDE = 420;

/** Both thrown kings must land to break it, so the vice is seen to have done it. */
const TOUGH_HEALTH = 400;

const CROWD = 16;
const CROWD_HEALTH = 40;
/** The crowd creeps in as the player walks, to this distance; follows one who leaves; and never lets itself be touched. */
const CREEP_TO = 115;
const CREEP = 18;
const FOLLOW = 215;
const FOLLOW_SPEED = 170;
const ELBOW = 75;
/** World seconds the finale's blast is given to play out, though the player stands to watch it. */
const BLAST = 0.8;
/** Real seconds after the blast when anyone it missed goes too. */
const SWEEP = 1.3;

/** Straight to one side: one key reaches it, and above the player would be under the words on a short screen. */
const SPOT_AT = { x: 210, y: 0 };
const SPOT_REACH = 40;
/** World seconds the die shows its line before it goes: as long as in the first rooms of a run. */
const WIND = AI.die.windup * windupStretch(1);
const flushed = (t: HandType): boolean => t === 'flush' || t === 'straightFlush' || t === 'royal';
const paired = (t: HandType): boolean => t === 'pair' || t === 'twoPair';
const dist = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);
const at = (step: StepId): number => STEPS.indexOf(step);

export class Lesson {
  readonly world: World = createPractice(DECK);
  step: StepId = 'walk';
  sheet: Sheet | null = null;
  view: View;
  /** Steps passed by doing what they teach. A skipped step is not one. */
  readonly taught = new Set<StepId>();

  private targets: Target[] = [];
  /** Real seconds since the player did anything asked of them, and since the step was passed. */
  private idle = 0;
  private done: number | null = null;
  private still = 0;
  private lost = 0;
  private result: { line: keyof typeof HOLD; age: number } | null = null;
  private aside: { line: keyof typeof HOLD; left: number } | null = null;
  /** A line that stays its time although what it was about has passed. */
  private held: { line: keyof typeof HOLD; left: number } | null = null;
  /** The player has started on this step, and how far they have walked in it. */
  private begun = false;
  private strode = 0;
  /** How much the finale has had to help. */
  private help = 0;
  /** Cards still to be dealt, when the next is due, and whether the opening hand has been. */
  private dealing = 0;
  private dealAt = 0;
  private opened = false;
  /** World time last frame, for what moves only as the world does. */
  private clock = 0;
  /** Where the die's line points while it charges, whether this charge caught the player, and how many have. */
  private aim: number | null = null;
  private struck = false;
  private caught = 0;
  private charged = false;
  /** Clear of the lane: they have done what the line asked, whether or not the die has finished. */
  private stepped = false;
  private returning = false;
  /** Real seconds each of the gun's two lines has been up, and whether the second is due. */
  private heard = 0;
  private warned = 0;
  private due = false;
  private spot: Vec | null = null;
  private walked = 0;
  private arrived = false;
  private centre: Vec = { x: 0, y: 0 };
  /** The hand that does what the step asks, once thrown. */
  private thrown: HandType | null = null;
  private threw = false;
  private discarded = 0;
  private drawn = 0;
  private dashing = false;
  private dashed = false;
  /** The shots that stay round the player until they dash, and the ones that go round the gold ring. */
  private round: Bullet[] = [];
  private orbit: { r: number; a: number; speed: number; b: Bullet | null }[] = [];
  private lastAt: Vec;

  constructor() {
    this.lastAt = { x: this.world.player.x, y: this.world.player.y };
    this.view = { step: 'walk', index: 0, line: 'walk', result: null, aside: null, shown: [], marks: {}, spot: null, nudge: 0 };
    this.enter('walk');
    this.look();
  }

  get index(): number { return at(this.step); }

  // ---------- Moving between steps ----------

  /** Nothing from the last step may carry on into this one, and it leaves as things leave in a fight. */
  private clean(): void {
    const w = this.world;
    dismiss(w, this.targets);
    this.targets = [];
    api.clearBullets(w, w.player.x, w.player.y, Infinity);
    for (const s of w.shots) if (s.kind === 'gun') s.dead = true;
    this.spot = null;
    this.round = [];
    this.orbit = [];
  }

  private next(): void {
    const to = STEPS[this.index + 1];
    if (to) this.enter(to);
  }

  private enter(step: StepId): void {
    const w = this.world;
    const h = w.hand;
    this.clean();
    this.step = step;
    this.idle = this.lost = this.strode = this.help = 0;
    this.done = null;
    this.held = null;
    this.thrown = null;
    this.threw = this.begun = this.dashed = false;
    this.discarded = this.drawn = 0;
    this.sheet = null;
    h.selected = [];
    this.view = { ...this.view, step, index: this.index, line: null, marks: {}, spot: null, nudge: 0 };
    if (this.index >= at('pair') && !this.opened) {
      this.opened = true;
      this.deal(w.player.stats.handSize);
    }
    // Nothing to show: the hand is full as it is, or the flush is already held.
    if ((step === 'draw' && (this.dealing > 0 || (h.cards.length >= w.player.stats.handSize && this.hasKings())))
      || (step === 'swap' && this.spades() >= 5)) {
      this.next();
      return;
    }
    switch (step) {
      case 'walk':
        this.spot = { x: w.player.x + SPOT_AT.x, y: w.player.y + SPOT_AT.y };
        this.hang();
        break;
      case 'gun':
        this.bait();
        break;
      case 'pair':
        this.pairUp();
        break;
      case 'vice':
        this.sheet = 'vice';
        break;
      case 'dash':
        // Full as they are brought in, not a frame after.
        w.player.dashCharges = w.player.stats.dashCharges;
        this.ring();
        break;
      case 'swap':
        h.discardsLeft = w.player.stats.discards;
        this.topUp();
        break;
      case 'flush':
        this.surround();
        // The hand is filled as a new room's is, so that the flush has to be picked out of it. One thrown away
        // early, or lost to a skipped step, is dealt back in with it, not walked for.
        if (this.spades() < 5) queue(w, FLUSH, FLUSH, true);
        this.deal(w.player.stats.handSize - h.cards.length);
        break;
      case 'end':
        this.result = this.aside = null;
        this.sheet = 'end';
        break;
    }
    // In line before the step's first draw, not after it.
    this.bring();
  }

  /** Passes the step without its counting as learned. */
  skip(): void {
    if (this.step === 'end') return;
    this.result = this.aside = null;
    // The vice is theirs all the same; the one to try it on is not sent for.
    if (this.sheet === 'vice') this.grant();
    this.next();
    this.look();
  }

  /** The reward is taken: the vice is real, on the practice run. */
  take(): void {
    if (this.sheet !== 'vice') return;
    this.grant();
    this.toughOne();
    this.look();
  }

  private grant(): void {
    this.world.run.vices.push({ id: PRACTICE_VICE, n: 0 });
    this.sheet = null;
  }

  // ---------- The cards ----------

  private deal(n: number): void {
    this.dealing = Math.max(0, n);
    this.dealAt = this.world.realTime;
  }

  private spades(): number { return this.world.hand.cards.filter((c) => c.suit === 'S').length; }

  private hasKings(): boolean { return this.world.hand.cards.filter((c) => c.rank === 13).length >= 2; }

  /** Before the swap the hand is filled to eight, with three spades and nothing that would give the flush away. */
  private topUp(): void {
    const w = this.world;
    const h = w.hand;
    const short = w.player.stats.handSize - h.cards.length;
    if (this.dealing || short <= 0) return;
    const trio = FLUSH.slice(2).filter((n) => !h.cards.some((c) => nameOf(c) === n)).slice(0, short);
    const others = [...h.draw].reverse().filter((c) => c.suit !== 'S').slice(0, short - trio.length).map(nameOf);
    queue(w, [...trio, ...others], [], false);
    this.deal(short);
  }

  /** The cards the step cannot be done without, for as long as it is not done. */
  private need(): readonly CardName[] {
    switch (this.step) {
      case 'pair':
      case 'vice': return this.thrown ? [] : kings(this.world);
      case 'draw': return kings(this.world);
      case 'swap': {
        // A spade thrown away comes back first: it is the one they will look for.
        const gone = (n: CardName): number => Number(this.world.hand.discard.some((c) => nameOf(c) === n));
        return this.spades() >= 5 ? [] : [...FLUSH].sort((a, b) => gone(b) - gone(a));
      }
      case 'flush': return this.thrown || this.spades() >= 5 ? [] : FLUSH;
      default: return [];
    }
  }

  private short(): boolean {
    return this.need().some((n) => !this.world.hand.cards.some((c) => nameOf(c) === n));
  }

  /** What the step needs and the hand lacks is put next in line to be drawn. */
  private bring(): void {
    if (this.dealing) return;
    const want = this.need();
    // At the swap no card is put aside for them: discarding is the player's to do.
    queue(this.world, want, [...want, ...FLUSH], this.step !== 'swap');
  }

  // ---------- What is put on the table ----------

  /** Rings of slow shots about the gold ring, with the straight way to it left open. */
  private hang(): void {
    const s = this.spot!;
    const from = Math.atan2(this.lastAt.y - s.y, this.lastAt.x - s.x);
    this.orbit = ORBITS.flatMap((o) => Array.from({ length: o.n }, (_, i) =>
      ({ r: o.r, speed: o.speed, a: from + ((i + 0.5) / o.n) * Math.PI * 2, b: null })));
    this.sway(0, true);
  }

  private sway(worldDt: number, all = false): void {
    const w = this.world;
    const s = this.spot;
    if (!s) return;
    for (const o of this.orbit) {
      o.a += (o.speed / o.r) * worldDt;
      const to = { x: s.x + Math.cos(o.a) * o.r, y: s.y + Math.sin(o.a) * o.r };
      const heading = o.a + (Math.sign(o.speed) * Math.PI) / 2;
      if (!o.b || o.b.dead) {
        if (!all && dist(to, w.player) < UNSEEN) continue;
        o.b = shot(w, to, heading, Math.abs(o.speed));
      }
      o.b.x = to.x;
      o.b.y = to.y;
      o.b.angle = heading;
      o.b.vx = Math.cos(heading) * Math.abs(o.speed);
      o.b.vy = Math.sin(heading) * Math.abs(o.speed);
      o.b.life = 600;
      if (this.done !== null) o.b.damage = 0;
    }
  }

  /** A die to one side of the player, which will charge once it is let free. */
  private bait(): void {
    const w = this.world;
    const p = w.player;
    const to = { x: p.x + (p.x > w.arena.w / 2 ? -230 : 230), y: p.y };
    const die = this.targets[0];
    const e = die && standing(w, die);
    if (e) {
      // The one already there goes back to where it starts from.
      die.at = { x: e.x, y: e.y };
      die.to = inside(w, to);
      die.free = false;
    } else this.targets = [place(w, 'die', to, 999)];
    this.aim = null;
    this.struck = this.stepped = this.returning = false;
  }

  /** The die's one charge. Its line is aimed once and held, so stepping off it always works. */
  private charge(): void {
    const w = this.world;
    const die = this.targets[0];
    const e = die && standing(w, die);
    if (!e || this.charged || die.to || (e.spawnT > 0 && this.aim === null)) return;
    if (this.aim === null) {
      die.free = true;
      e.state = 'windup';
      e.stateT = e.stateLen = WIND;
      this.aim = Math.atan2(w.player.y - e.y, w.player.x - e.x);
      w.events.push({ t: 'telegraph', x: e.x, y: e.y, kind: e.kind });
    }
    if (e.state === 'windup' || e.state === 'dash') {
      e.angle = this.aim;
      const p = w.player;
      const aside = Math.abs((p.x - e.x) * Math.sin(this.aim) - (p.y - e.y) * Math.cos(this.aim));
      this.stepped ||= aside > e.r + p.r + 8;
      return;
    }
    // It has landed. Caught once, the player is shown it again.
    if (this.struck && this.caught++ < 1) {
      this.bait();
      return;
    }
    this.charged = true;
    die.free = false;
    die.at = { x: e.x, y: e.y };
    die.state = e.state;
    e.hp = e.maxHp = DIE_HEALTH;
  }

  /** Where to stand something `drop` below the player; where the table ends first, level with them instead. */
  private under(drop: number): boolean {
    return this.world.player.y + drop <= this.world.arena.h - 40;
  }

  /** The side of the player with the more table. */
  private open(): 1 | -1 {
    return this.world.player.x > this.world.arena.w / 2 ? -1 : 1;
  }

  private pairSpots(): Vec[] {
    const w = this.world;
    const p = w.player;
    this.centre = { x: p.x, y: p.y };
    const low = this.under(120);
    // Level with them, one to each side, or both on the open side of a wall.
    const level = p.x > 210 && p.x < w.arena.w - 210 ? [-170, 170] : [110 * this.open(), 200 * this.open()];
    return (low ? [-95, 95] : level).map((x) => inside(w, { x: p.x + x, y: p.y + (low ? 120 : 0) }));
  }

  private pairUp(): void {
    dismiss(this.world, this.targets);
    this.targets = this.pairSpots().map((to) => place(this.world, 'chip', to, 30));
  }

  private toughSpot(): Vec {
    const p = this.world.player;
    this.centre = { x: p.x, y: p.y };
    return inside(this.world, this.under(140) ? { x: p.x, y: p.y + 140 } : { x: p.x + this.open() * 165, y: p.y });
  }

  private toughOne(): void {
    dismiss(this.world, this.targets);
    this.targets = [place(this.world, 'bouncer', this.toughSpot(), TOUGH_HEALTH)];
  }

  /** Where the crowd stands: two rings of eight, and by a wall the rest of the places there are. */
  private crowdSpots(taken: readonly Vec[]): Vec[] {
    const w = this.world;
    const p = w.player;
    const round = (r: number, n: number, turn: number): Vec[] => Array.from({ length: n }, (_, i) => {
      const a = ((i + turn) / n) * Math.PI * 2;
      return { x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r };
    });
    const tries = [...round(130, 8, 0.5), ...round(190, 8, 0), ...[130, 160, 190, 220, 250].flatMap((r) => round(r, 36, 0))];
    const spots: Vec[] = [];
    // Under the words only once there is nowhere else.
    for (const to of [...tries.filter((t) => t.y >= p.y - CROWD_ABOVE), ...tries]) {
      if (spots.length + taken.length >= CROWD) break;
      if (dist(to, inside(w, to, 30)) > 0 || [...taken, ...spots].some((o) => dist(o, to) < 38)) continue;
      spots.push(to);
    }
    return spots;
  }

  private surround(): void {
    const w = this.world;
    this.targets = this.targets.filter((t) => standing(w, t));
    const spots = this.crowdSpots(this.targets.map((t) => t.at));
    this.targets.push(...spots.map((to) => place(w, 'chip', to, CROWD_HEALTH)));
  }

  /** A closed ring of shots about the player. They are there before any dash is asked for. */
  private ring(): void {
    const w = this.world;
    for (let i = 0; i < RING_SHOTS; i++) {
      const a = (i / RING_SHOTS) * Math.PI * 2;
      this.round.push(shot(w, w.player, a + Math.PI, 34));
    }
    this.follow();
  }

  /** Until the dash the ring stays about the player, so that walking can neither leave it nor run into it. */
  private follow(): void {
    const w = this.world;
    const p = w.player;
    this.round.forEach((b, i) => {
      const a = (i / RING_SHOTS) * Math.PI * 2;
      b.x = p.x + Math.cos(a) * RING;
      b.y = p.y + Math.sin(a) * RING;
      b.life = 600;
      // One past the edge of the table is put back.
      b.dead = false;
      if (!w.bullets.includes(b)) w.bullets.push(b);
    });
  }

  /**
   * From the moment the dash begins the ring can hurt no one. And a dash into a wall would go nowhere: at this table it
   * comes off the wall, and is run whole from where it began, however much of it a long frame has already played.
   */
  private rebound(from: Vec): void {
    const w = this.world;
    const p = w.player;
    for (const b of this.round) b.damage = 0;
    const reach = TUNING.player.dashSpeed * TUNING.player.dashTime;
    const x = from.x + p.dashX * reach;
    const y = from.y + p.dashY * reach;
    const offX = x < p.r || x > w.arena.w - p.r;
    const offY = y < p.r || y > w.arena.h - p.r;
    if (!offX && !offY) return;
    if (offX) p.dashX = -p.dashX;
    if (offY) p.dashY = -p.dashY;
    p.x = from.x;
    p.y = from.y;
    p.dashT = TUNING.player.dashTime;
  }

  // ---------- Who is standing where ----------

  /**
   * The die keeps to where it can be seen: below the player, or beside them by the bottom wall, never up under the
   * words. It stands still once there.
   */
  private approach(dt: number): void {
    const w = this.world;
    const p = w.player;
    const die = this.targets[0];
    if (!die || !this.charged) return;
    const away = dist(die.at, p);
    this.returning ||= away > FAR || away < CLOSE || die.at.y < p.y - ABOVE;
    if (!this.returning) return;
    const to = this.under(NEAR) ? { x: p.x, y: p.y + NEAR } : { x: p.x + this.open() * NEAR, y: p.y };
    const d = dist(die.at, to);
    const k = d > 0 ? Math.min(1, (NEAR_SPEED * dt) / d) : 0;
    this.returning = k < 1;
    die.at = { x: die.at.x + (to.x - die.at.x) * k, y: die.at.y + (to.y - die.at.y) * k };
    // It goes round the player, not through them.
    const gap = dist(die.at, p);
    if (gap > 0 && gap < CLOSE) die.at = { x: p.x + ((die.at.x - p.x) / gap) * CLOSE, y: p.y + ((die.at.y - p.y) / gap) * CLOSE };
  }

  /**
   * At this table the gun cannot miss the die, wherever the player circles: its shots bend to it. What is still in the
   * air once it has gone goes with it, and is not left hanging there while the player stands.
   */
  private guide(): void {
    const w = this.world;
    const die = this.targets[0];
    const e = die && standing(w, die);
    for (const s of w.shots) {
      if (s.kind !== 'gun') continue;
      if (!e) { s.dead = true; continue; }
      const speed = Math.hypot(s.vx, s.vy);
      s.angle = Math.atan2(e.y - s.y, e.x - s.x);
      s.vx = Math.cos(s.angle) * speed;
      s.vy = Math.sin(s.angle) * speed;
    }
  }

  private glide(dt: number): void {
    for (const t of this.targets) {
      if (!t.to) continue;
      const d = dist(t.at, t.to);
      const k = d > 0 ? Math.min(1, (GLIDE * dt) / d) : 1;
      t.at = { x: t.at.x + (t.to.x - t.at.x) * k, y: t.at.y + (t.to.y - t.at.y) * k };
      if (k >= 1) delete t.to;
    }
  }

  /** The finale's crowd keeps in reach of the blast. Returns who is creeping in, and how, for them to be seen to. */
  private crowd(dt: number, worldDt: number): [Target, Vec][] {
    const w = this.world;
    const p = w.player;
    const creeping: [Target, Vec][] = [];
    for (const t of this.targets) {
      const d = dist(t.at, p) || 1;
      const ux = (p.x - t.at.x) / d;
      const uy = (p.y - t.at.y) / d;
      let step = 0;
      if (d > FOLLOW) step = Math.min(FOLLOW_SPEED * dt, d - FOLLOW);
      else if (d > CREEP_TO) step = CREEP * worldDt;
      else if (d < ELBOW) step = d - ELBOW;
      let x = t.at.x + ux * step;
      let y = t.at.y + uy * step;
      // Elbows out, so that they stay sixteen to look at.
      for (const other of this.targets) {
        const gap = Math.hypot(x - other.at.x, y - other.at.y);
        if (other === t || gap >= 30 || gap === 0) continue;
        x += ((x - other.at.x) / gap) * (30 - gap) * 0.5;
        y += ((y - other.at.y) / gap) * (30 - gap) * 0.5;
      }
      t.at = inside(w, { x, y }, 20);
      if (d > CREEP_TO) creeping.push([t, { x: ux * CREEP, y: uy * CREEP }]);
    }
    return creeping;
  }

  // ---------- Each frame ----------

  /** Before the world steps: what must be true while it does. */
  before(): void {
    const w = this.world;
    const p = w.player;
    const h = w.hand;
    if (this.dealing > 0 && w.realTime >= this.dealAt) {
      if (h.cards.length < p.stats.handSize) api.drawCards(w, 1);
      this.dealing = Math.min(this.dealing - 1, p.stats.handSize - h.cards.length);
      this.dealAt = w.realTime + DEAL;
      this.bring();
    }
    pin(w, this.targets);
    if (this.step === 'gun') this.charge();
    // No card comes before the deal, nor in the middle of it; once the pair is thrown, the draw waits for its step.
    if (!this.opened || this.dealing) h.drawTimer = -1;
    else if (this.step === 'pair' && this.thrown) h.drawTimer = Math.min(h.drawTimer, 0);
    // What has not been brought in yet does nothing, whatever key is pressed.
    if (this.index < at('swap')) h.discardsLeft = 0;
    else if (h.discardsLeft < 1) h.discardsLeft = p.stats.discards;
    if (this.index < at('dash')) p.dashCharges = 0;
    else if (this.step === 'dash' && p.dashCharges < 1) p.dashCharges = p.stats.dashCharges;
    // Kills give discards back in a run. Here the number only changes by the player's own discards, and no blast
    // that takes the whole crowd may stop to say otherwise.
    h.discardKills = -CROWD;
    // Only the walk and the gun's own step let the gun speak: elsewhere it would shoot the targets away.
    if (this.step !== 'gun') p.gunTimer = 1;
    // Nobody hurries a learner: last orders are never called.
    if (w.time > 120) { w.time = 60; this.clock = 60; }
  }

  /** After the world steps: what was done, what is owed, and what to say. `dt` is real seconds. */
  after(events: readonly GameEvent[], dt: number): View {
    const w = this.world;
    const p = w.player;
    const worldDt = Math.max(0, w.time - this.clock);
    this.clock = w.time;
    this.idle += dt;
    if (this.view.line === 'gun') this.heard += dt;
    else if (this.view.line === 'gun-near') this.warned += dt;
    if (this.result) this.result.age += dt;
    if (this.aside && (this.aside.left -= dt) <= 0) this.aside = null;
    if (this.held && (this.held.left -= dt) <= 0) this.held = null;
    this.note(events);

    this.still = Math.hypot(p.vx, p.vy) > 30 ? 0 : this.still + dt;

    // Nobody dies at this table: the heart comes back, and is seen to.
    if (p.hp < p.maxHp) {
      this.lost += dt;
      if (this.lost >= MEND || p.hp <= 2) {
        api.heal(w, p.maxHp - p.hp);
        this.lost = 0;
      }
    } else this.lost = 0;

    // Arrivals are on the real clock: a player standing to think is not left looking at ghosts that cannot be hit.
    for (const t of this.targets) {
      const e = standing(w, t);
      if (e) e.spawnT = Math.max(0, e.spawnT - dt);
    }
    if (this.step === 'gun') this.approach(dt);
    this.glide(dt);
    const creeping = this.step === 'flush' && !this.thrown ? this.crowd(dt, worldDt) : [];
    pin(w, this.targets);
    // Their pace, so that they are seen to come on.
    for (const [t, v] of creeping) {
      const e = standing(w, t);
      if (e) { e.vx = v.x; e.vy = v.y; }
    }
    // The die brain re-aims as it winds up: the line that is drawn stays the one that was shown.
    const die = this.step === 'gun' && !this.charged && this.targets[0] && standing(w, this.targets[0]);
    if (die && this.aim !== null) die.angle = this.aim;
    if (this.step === 'gun') this.guide();

    if (this.done !== null) {
      this.done += dt;
      if (this.step === 'flush' && this.done >= SWEEP) dismiss(w, this.targets);
      if (this.done >= (BEAT[this.step] ?? SHORT_BEAT)) this.next();
    } else if (!this.sheet) {
      this.supply();
      if (this.passed()) {
        // A flush that came by drawing alone has taught nothing about discarding.
        if (this.step !== 'swap' || this.discarded) this.taught.add(this.step);
        this.done = 0;
        this.held = null;
        this.result = { line: `${this.step}-done` as keyof typeof HOLD, age: 0 };
      }
    }
    this.sway(worldDt);
    // Once the dash begins the ring holds its ground, to be gone through.
    if (this.done === null && !this.dashing && !this.dashed) this.follow();
    this.look();
    this.lastAt = { x: p.x, y: p.y };
    return this.view;
  }

  private note(events: readonly GameEvent[]): void {
    const w = this.world;
    const p = w.player;
    const moved = dist(p, this.lastAt);
    if (moved > 0.5) {
      if (this.step === 'walk') this.walked += moved;
      if (WALKING.has(this.view.line)) {
        this.idle = 0;
        this.strode += moved;
        this.begun ||= this.strode >= 40;
      }
    }
    for (const e of events) {
      if (e.t === 'handPlayed') {
        this.idle = 0;
        this.begun = true;
        this.played(e.score.type);
      } else if (e.t === 'discard') {
        this.idle = 0;
        this.begun = true;
        this.held = null;
        this.discarded += e.count;
      } else if (e.t === 'draw') this.drawn++;
      else if (e.t === 'select') {
        this.idle = 0;
        this.begun = true;
        // They are on to the next try: what was said about the last is done with.
        this.held = null;
      } else if (e.t === 'dash') {
        this.idle = 0;
        this.begun = this.dashing = true;
        if (this.step === 'dash') this.rebound(e);
      } else if (e.t === 'playerHit') {
        // The mark a hit leaves is where it came from: a body, or a shot.
        const from = w.effects.filter((f) => !f.dead && f.data.hurt).pop();
        const touched = !!from && this.targets.some((t) => {
          const foe = standing(w, t);
          return !!foe && dist(foe, from) <= foe.r;
        });
        const line = touched ? 'hurt-touch' : 'hurt';
        this.aside = { line, left: HOLD[line] };
        if (touched && this.aim !== null) this.struck = true;
      }
    }
    if (this.dashing && p.dashT <= 0) {
      this.dashing = false;
      // At its own step any dash is through the ring.
      if (this.step === 'dash') this.dashed = true;
    }
  }

  private played(type: HandType): void {
    const w = this.world;
    // Whoever was still arriving is solid now: a hand is never thrown through them.
    for (const t of this.targets) {
      const e = standing(w, t);
      if (e) e.spawnT = 0;
    }
    // With the right hand already in the air, nothing else thrown is a mistake.
    if (this.done !== null || this.thrown) return;
    const good = this.step === 'pair' ? type !== 'high' : this.step === 'vice' ? paired(type)
      : this.step === 'flush' && flushed(type);
    if (good) {
      this.thrown = type;
      this.held = null;
      if (this.step === 'flush') w.burst = Math.max(w.burst, BLAST);
      return;
    }
    const line = this.miss(type);
    if (!line) return;
    this.threw = true;
    this.held = { line, left: HOLD[line] };
  }

  /** What is said when the wrong hand is thrown. Walking is asked for only if what was wanted has gone with it. */
  private miss(type: HandType): keyof typeof HOLD | null {
    switch (this.step) {
      case 'pair': return this.hasKings() ? 'pair-again' : 'pair-single';
      case 'vice': return type !== 'high' ? 'vice-not' : this.hasKings() ? 'vice-again' : 'vice-single';
      case 'swap': return 'swap-threw';
      case 'flush': return this.spades() >= 5 ? 'flush-again' : 'flush-miss';
      default: return null;
    }
  }

  /** Keeps what the step needs on the table, or on its way there. */
  private supply(): void {
    const w = this.world;
    const p = w.player;
    const alive = this.targets.filter((t) => standing(w, t)).length;
    // Walked well away from them, or down past them so that they are up under the words: they come after the player.
    const strayed = alive > 0 && (dist(p, this.centre) > 280 || this.targets.some((t) => !t.to && p.y - t.at.y > OVERHEAD));
    // All gone without the hand that was asked for: others take their places.
    const spent = this.targets.length > 0 && alive === 0 && !this.thrown && !w.shots.length;
    this.bring();
    switch (this.step) {
      case 'gun':
        if (!this.charged && alive === 0) this.bait();
        // Half way through the gun's work, once the first line has had its time.
        {
          const die = this.targets[0] && standing(w, this.targets[0]);
          if (this.charged && this.heard >= HOLD.gun && (!die || die.hp <= die.maxHp / 2)) this.due = true;
        }
        break;
      case 'pair':
        if (spent) this.pairUp();
        else if (strayed) {
          const to = this.pairSpots();
          this.targets.forEach((t, i) => { t.to = to[i]!; });
        }
        break;
      case 'vice':
        if (spent) this.toughOne();
        else if (strayed) this.targets[0]!.to = this.toughSpot();
        break;
      case 'flush':
        if (!this.thrown && alive < CROWD && !w.shots.length) this.surround();
        break;
    }
  }

  private passed(): boolean {
    const w = this.world;
    const p = w.player;
    const alive = this.targets.filter((t) => standing(w, t)).length;
    const landed = !!this.thrown && (alive === 0 || !w.shots.length);
    switch (this.step) {
      case 'walk':
        // There, and then standing: nobody leaves without having seen the room stop.
        this.arrived ||= this.walked >= 40 && dist(p, this.spot!) < SPOT_REACH;
        return this.arrived && this.still >= PAUSE;
      case 'gun': return this.charged && alive === 0 && this.warned >= HOLD['gun-near'];
      case 'pair':
      case 'vice': return landed;
      case 'draw': return !this.dealing && this.hasKings() && (this.drawn > 0 || w.hand.cards.length >= p.stats.handSize);
      case 'dash': return this.dashed;
      case 'swap': return !this.dealing && this.spades() >= 5;
      case 'flush': return !!this.thrown;
      case 'end': return false;
    }
  }

  // ---------- What to say ----------

  /** Of the cards `wanted`: those not yet picked, how many are, and the picks that do not belong. */
  private picks(wanted: (name: CardName) => boolean): { left: number[]; some: number; wrong: number[] } {
    const h = this.world.hand;
    const left: number[] = [];
    const wrong: number[] = [];
    let some = 0;
    h.cards.forEach((c, i) => {
      const on = h.selected.includes(c.id);
      if (!wanted(nameOf(c))) { if (on) wrong.push(i); }
      else if (on) some++;
      else left.push(i);
    });
    return { left, some, wrong };
  }

  private choose(): { line: Line | null; marks: Marks } {
    const w = this.world;
    const h = w.hand;
    const say = (line: Line | null, marks: Marks = {}) => ({ line, marks });
    const foe = this.targets.find((t) => standing(w, t))?.id;
    const redraw = () => say('redraw', { parts: ['pile'] });
    switch (this.step) {
      case 'walk': return say(this.arrived ? 'walk-here' : 'walk');
      case 'gun': return say(this.due ? 'gun-near' : this.charged || this.stepped ? 'gun' : 'charge', foe === undefined ? {} : { foe });
      case 'pair':
      case 'vice': {
        const vice = this.step === 'vice';
        if (this.sheet) return say(null);
        if (this.thrown) return say('pair-fly');
        // Outlines wait for the hand to be whole, so that none jumps as it arrives.
        if (this.dealing) return say(this.step);
        if (this.short()) return redraw();
        // Any two kings of those held.
        const { left, some, wrong } = this.picks((n) => n.startsWith('K'));
        // Some other pair is as good.
        const made = h.preview && (vice ? paired(h.preview.type) : h.preview.type !== 'high') && h.selected.length === 2;
        if (made) return say(vice ? 'vice-play' : 'pair-play', { parts: ['play'], ...(foe === undefined ? {} : { foe }) });
        if (wrong.length) return say('wrong', { cards: wrong });
        // A third is no mistake of the same kind: the last one picked is simply one too many.
        if (some > 2) return say('extra', { cards: [h.cards.findIndex((c) => c.id === h.selected.at(-1))] });
        if (some) return say(vice ? 'vice-more' : 'pair-more', { cards: left.slice(0, 1) });
        return say(this.step, { cards: left.slice(0, 2) });
      }
      case 'draw': return say('draw', { parts: ['pile'] });
      case 'dash': return say('dash', { parts: ['dash'] });
      case 'swap': {
        if (this.dealing) return say('swap');
        if (h.cards.length < w.player.stats.handSize && (this.discarded || this.threw)) {
          return this.discarded ? say('swap-walk', { parts: ['pile'] }) : redraw();
        }
        const spade = (i: number): boolean => h.cards[i]!.suit === 'S';
        const picked = h.cards.map((c, i) => (h.selected.includes(c.id) ? i : -1)).filter((i) => i >= 0);
        const wrong = picked.filter(spade);
        if (wrong.length) return say('wrong', { cards: wrong });
        const left = h.cards.map((_, i) => i).filter((i) => !spade(i) && !picked.includes(i));
        if (picked.length && (!left.length || picked.length >= TUNING.hand.selectMax)) return say('swap-press', { parts: ['discard'] });
        // Two gone is enough to bring the two spades that are wanted.
        return say('swap', { cards: left, ...(picked.length >= 2 ? { parts: ['discard' as const] } : {}) });
      }
      case 'flush': {
        if (this.thrown) return say(null);
        if (this.dealing) return say('flush');
        if (this.short()) return redraw();
        if (!this.help) return say('flush');
        const { left, some, wrong } = this.picks((n) => n.endsWith('S'));
        if (wrong.length) return say('wrong', { cards: wrong });
        if (some >= 5) return say('flush-help', { parts: ['play'] });
        if (this.help > 1) return say('flush-best', { cards: left, parts: ['best'] });
        return say('flush-help', { cards: left });
      }
      case 'end': return say(null);
    }
  }

  private shown(): HudPart[] {
    const i = this.index;
    const from = (step: StepId, part: HudPart): HudPart[] => (i >= at(step) ? [part] : []);
    return [
      ...from('gun', 'sidearm'), ...from('pair', 'cards'), ...from('vice', 'vices'), ...from('dash', 'dash'),
      ...from('swap', 'discard'), ...(i > at('flush') || this.help ? ['best' as const] : []),
    ];
  }

  private look(): void {
    const asking = this.done === null && !this.sheet;
    const nudge = !asking ? 0 : this.idle > NUDGE[1] ? 2 : this.idle > NUDGE[0] ? 1 : 0;
    if (this.step === 'flush') this.help = Math.max(this.help, nudge);
    // The spades that were being walked for are back: there is nothing left to walk for.
    if (this.held?.line === 'flush-miss' && !this.short()) this.held = null;
    let { line, marks } = this.choose();
    if (this.held) line = this.held.line;
    // It goes once it has had its time and they are on with the next thing.
    const r = this.result;
    if (r && asking && this.begun && r.age >= HOLD[r.line]) this.result = null;
    this.view = {
      step: this.step,
      index: this.index,
      line: asking ? line : null,
      result: this.result?.line ?? null,
      aside: this.sheet ? null : this.aside?.line ?? null,
      shown: this.shown(),
      marks: asking ? marks : {},
      spot: asking ? this.spot : null,
      nudge,
    };
  }
}
