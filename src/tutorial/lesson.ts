// The practice lesson: what each step puts on the table, what the player has to do to pass it, and what is
// worth saying meanwhile. Pure and deterministic; the words themselves are in ui/tutorial/words.ts.
import type { Bullet, GameEvent, HandType, Vec, World } from '../shared/types';
import { api } from '../sim/combat';
import { TUNING } from '../sim/config';
import { AI, windupStretch } from '../sim/enemyConfig';
import { createPractice, dismiss, kings, nameOf, pin, place, queue, shot, standing, type CardName, type Target } from './table';

export const STEPS = ['walk', 'gun', 'pair', 'draw', 'flush', 'swap', 'dash', 'vice', 'end'] as const;
export type StepId = (typeof STEPS)[number];

export type Line =
  | 'walk' | 'walk-stop' | 'walk-here'
  | 'charge' | 'gun' | 'gun-dodged'
  | 'pair' | 'pair-more' | 'pair-play' | 'pair-single' | 'pair-fly'
  | 'draw' | 'redraw'
  | 'flush' | 'flush-more' | 'flush-play'
  | 'swap' | 'swap-more' | 'swap-press' | 'swap-walk'
  | 'dash'
  | 'vice' | 'vice-more' | 'vice-play' | 'vice-single'
  | 'hurt' | 'hurt-touch'
  /** What the step that has just been passed showed. */
  | `${Exclude<StepId, 'end'>}-done`;

export interface Marks {
  cards?: readonly number[];
  parts?: readonly ('play' | 'discard' | 'dash' | 'pile')[];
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

const OPENING: readonly CardName[] = ['9S', 'KC', '7S', '4H', 'KD', '5S', '3D', '2C'];
/**
 * The deck from the top, so that walking brings what each step needs: two spades for a flush, then another pair of
 * kings to keep, then the rest.
 */
const NEXT: readonly CardName[] = ['QS', 'JS', 'KS', 'KH', '8H', '6C', '9D', 'TD', '7H', 'AH'];
const FLUSH: readonly CardName[] = ['QS', 'JS', '9S', '7S', '5S'];
const JUNK: readonly CardName[] = ['4H', '3D', '2C'];
export const PRACTICE_VICE = 'knuckles';

/** Real seconds of nothing happening before the words grow louder, and before they point at Skip. */
export const NUDGE = [8, 18] as const;
/** Real seconds a finished step stays, with a line saying what was done. */
const BEAT = 1.8;
/** The rule of time, and getting through the shots, are what the words after them are for. */
const LONG_BEAT: Partial<Record<StepId, number>> = { walk: 4, dash: 3.5 };
/** Real seconds before a lost heart comes back. */
const MEND = 0.8;
/** Real seconds of standing still that count as having seen time stop. */
const PAUSE = 1;
/** The ring of shots: far less than a dash covers, so any dash from its middle is through it. */
const RING = 90;
const RING_SHOTS = 20;
/** Once it has charged, a die left this far behind comes back to stand near the player, this fast. */
const FAR = 210;
/** Nearer than this the player is about to walk into it, and it moves over. */
const CLOSE = 70;
const NEAR = 130;
const NEAR_SPEED = 600;

const SPOT_AT = { x: 120, y: -165 };
const SPOT_REACH = 40;
/** World seconds the die shows its line before it goes: as long as in the first rooms of a run. */
const WIND = AI.die.windup * windupStretch(1);
const matched = (t: HandType): boolean => t !== 'high';
const flushed = (t: HandType): boolean => t === 'flush' || t === 'straightFlush' || t === 'royal';
const paired = (t: HandType): boolean => t === 'pair' || t === 'twoPair';
const dist = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);

/** Whether going from `a` to `b` came within `r` of `o`. */
function passed(a: Vec, b: Vec, o: Vec, r: number): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const k = Math.max(0, Math.min(1, ((o.x - a.x) * dx + (o.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(a.x + dx * k - o.x, a.y + dy * k - o.y) < r;
}

export class Lesson {
  readonly world: World = createPractice(OPENING, NEXT);
  step: StepId = 'walk';
  sheet: Sheet | null = null;
  view: View;
  /** Steps passed by doing what they teach. A skipped step is not one. */
  readonly taught = new Set<StepId>();

  private targets: Target[] = [];
  /** Real seconds since anything happened, and since the step was passed. */
  private idle = 0;
  private done: number | null = null;
  private still = 0;
  private hurtFor = 0;
  private lost = 0;
  /** The last hit came from a body, not a shot. */
  private touched = false;
  /** Where the die's line points while it charges, whether this charge caught the player, and how many have. */
  private aim: number | null = null;
  private struck = false;
  private caught = 0;
  private charged = false;
  private dodged = false;
  private returning = false;
  private spot: Vec | null = null;
  private centre: Vec = { x: 0, y: 0 };
  private walked = 0;
  private arrived = false;
  private thrown: HandType | null = null;
  private discarded = 0;
  private drawn = 0;
  /** The dash at its own step is over: the player is through the shots. */
  private dashed = false;
  /** The shots that stay round the player until they dash. */
  private round: Bullet[] = [];
  private lastAt: Vec;
  private didPair = false;
  private didFlush = false;
  private didSwap = false;
  private didDash = false;
  private dashing = false;
  private through = false;

  constructor() {
    this.lastAt = { x: this.world.player.x, y: this.world.player.y };
    this.view = { step: 'walk', index: 0, line: 'walk', result: null, aside: null, shown: [], marks: {}, spot: null, nudge: 0 };
    this.enter('walk');
    this.look();
  }

  get index(): number { return STEPS.indexOf(this.step); }

  // ---------- Moving between steps ----------

  /** Nothing from the last step may carry on into this one. */
  private clean(): void {
    const w = this.world;
    dismiss(w, this.targets);
    this.targets = [];
    for (const list of [w.bullets, w.shots, w.effects]) for (const x of list) x.dead = true;
    this.spot = null;
    this.round = [];
  }

  private next(): void {
    const to = STEPS[this.index + 1];
    if (to) this.enter(to);
  }

  private enter(step: StepId): void {
    const w = this.world;
    const p = w.player;
    this.clean();
    this.step = step;
    this.idle = this.lost = this.hurtFor = 0;
    this.done = null;
    this.thrown = null;
    this.discarded = this.drawn = 0;
    this.dashed = false;
    this.sheet = null;
    w.hand.selected = [];
    this.view = { step, index: this.index, line: null, result: null, aside: null, shown: [], marks: {}, spot: null, nudge: 0 };
    // What was already done on the way here passes by itself.
    const already = (step === 'pair' && this.didPair) || (step === 'flush' && this.didFlush)
      || (step === 'swap' && this.didSwap) || (step === 'dash' && this.didDash)
      || (step === 'draw' && (this.didFlush || FLUSH.every((n) => w.hand.cards.some((c) => nameOf(c) === n))));
    if (already) {
      this.taught.add(step);
      this.next();
      return;
    }
    switch (step) {
      case 'walk': {
        this.spot = { x: p.x + SPOT_AT.x, y: p.y + SPOT_AT.y };
        this.hang();
        break;
      }
      case 'gun':
        this.bait();
        break;
      case 'pair':
        this.pairUp();
        break;
      case 'flush':
        this.surround();
        break;
      case 'dash':
        this.ring();
        break;
      case 'vice':
        this.sheet = 'vice';
        break;
      case 'end':
        this.sheet = 'end';
        break;
    }
    // In line before the step's first draw, not after it.
    this.bring();
  }

  /** Passes the step without its counting as learned. */
  skip(): void {
    if (this.step === 'end') return;
    if (this.step === 'vice' && this.sheet === 'vice') this.take();
    this.next();
  }

  /** The reward is taken: the vice is real, on the practice run. */
  take(): void {
    if (this.step !== 'vice' || this.sheet !== 'vice') return;
    const w = this.world;
    w.run.vices.push({ id: PRACTICE_VICE, n: 0 });
    this.sheet = null;
    this.toughOne();
    this.look();
  }

  // ---------- What is put on the table ----------

  /** A loose curtain of slow shots between the player and the ring. */
  private hang(): void {
    const w = this.world;
    const s = this.spot!;
    const from = { x: this.lastAt.x, y: this.lastAt.y };
    const angle = Math.atan2(from.y - s.y, from.x - s.x);
    const side = angle + Math.PI / 2;
    for (let i = -3; i <= 3; i++) {
      const back = (i % 2) * 14;
      shot(w, {
        x: s.x + Math.cos(angle) * (60 - back) + Math.cos(side) * i * 56,
        y: s.y + Math.sin(angle) * (60 - back) + Math.sin(side) * i * 56,
      }, angle, 45);
    }
  }

  /** A die to one side of the player, which will charge once it is let free. */
  private bait(): void {
    const w = this.world;
    const p = w.player;
    dismiss(w, this.targets);
    const at = { x: p.x + (p.x > w.arena.w / 2 ? -230 : 230), y: p.y - 20 };
    this.targets = [place(w, 'die', at, this.charged ? 12 : 999)];
    this.centre = { x: p.x, y: p.y };
    this.aim = null;
    this.struck = this.returning = false;
  }

  /** The die's one charge. Its line is aimed once and held, so stepping off it always works. */
  private charge(): void {
    const w = this.world;
    const die = this.targets[0];
    const e = die && standing(w, die);
    if (!e || this.charged) return;
    if (this.aim === null) {
      die.free = true;
      e.state = 'windup';
      e.stateT = e.stateLen = WIND;
      this.aim = Math.atan2(w.player.y - e.y, w.player.x - e.x);
      w.events.push({ t: 'telegraph', x: e.x, y: e.y, kind: e.kind });
    }
    if (e.state === 'windup' || e.state === 'dash') {
      e.angle = this.aim;
      return;
    }
    // It has landed. Caught once, the player is shown it again.
    if (this.struck && this.caught++ < 1) {
      this.bait();
      return;
    }
    this.charged = true;
    this.dodged = !this.struck;
    die.free = false;
    die.at = { x: e.x, y: e.y };
    die.state = e.state;
    e.hp = e.maxHp = 12;
  }

  private pairUp(): void {
    const w = this.world;
    const p = w.player;
    dismiss(w, this.targets);
    const up = p.y > 260 ? -1 : 1;
    this.targets = [-85, 85].map((x) => place(w, 'chip', { x: p.x + x, y: p.y + up * 95 }, 30));
    this.centre = { x: p.x, y: p.y };
  }

  private surround(): void {
    const w = this.world;
    const p = w.player;
    dismiss(w, this.targets);
    this.centre = { x: p.x, y: p.y };
    // By a wall the ring's far side is filled twice over: pushed in from outside, they would be on top of the player.
    const spots = [120, 175].flatMap((r) => Array.from({ length: 8 }, (_, i) => {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      return { x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r };
    })).filter((at) => at.x >= 40 && at.y >= 40 && at.x <= w.arena.w - 40 && at.y <= w.arena.h - 40);
    this.targets = spots.slice(0, 8).map((at) => place(w, 'chip', at, 40));
  }

  /** A closed ring of shots about the player. They are there before any dash is asked for. */
  private ring(): void {
    const w = this.world;
    for (let i = 0; i < RING_SHOTS; i++) {
      const a = (i / RING_SHOTS) * Math.PI * 2;
      shot(w, w.player, a + Math.PI, 34);
      this.round.push(w.bullets[w.bullets.length - 1]!);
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

  /** A dash into a wall would go nowhere: at this table it comes off the wall. */
  private rebound(): void {
    const w = this.world;
    const p = w.player;
    const reach = TUNING.player.dashSpeed * TUNING.player.dashTime;
    const x = p.x + p.dashX * reach;
    const y = p.y + p.dashY * reach;
    const offX = x < p.r || x > w.arena.w - p.r;
    const offY = y < p.r || y > w.arena.h - p.r;
    if (offX) p.dashX = -p.dashX;
    if (offY) p.dashY = -p.dashY;
    if (offX || offY) p.dashT = TUNING.player.dashTime;
  }

  /**
   * The die keeps to where it can be seen: above the player, or beside them by the top wall. It stands still once
   * there, because the gun cannot hit one that walks as the player does.
   */
  private approach(dt: number): void {
    const w = this.world;
    const p = w.player;
    const die = this.targets[0];
    if (!die || !this.charged) return;
    const away = dist(die.at, p);
    this.returning ||= away > FAR || away < CLOSE;
    if (!this.returning) return;
    const high = p.y - NEAR < 40;
    const to = high ? { x: p.x + (p.x > w.arena.w / 2 ? -NEAR : NEAR), y: p.y } : { x: p.x, y: p.y - NEAR };
    const d = dist(die.at, to);
    const k = d > 0 ? Math.min(1, (NEAR_SPEED * dt) / d) : 0;
    this.returning = k < 1;
    die.at = { x: die.at.x + (to.x - die.at.x) * k, y: die.at.y + (to.y - die.at.y) * k };
    // It goes round the player, not through them.
    const gap = dist(die.at, p);
    if (gap > 0 && gap < CLOSE) die.at = { x: p.x + ((die.at.x - p.x) / gap) * CLOSE, y: p.y + ((die.at.y - p.y) / gap) * CLOSE };
  }

  private toughOne(): void {
    const w = this.world;
    const p = w.player;
    dismiss(w, this.targets);
    const up = p.y > 300 ? -1 : 1;
    this.targets = [place(w, 'bouncer', { x: p.x, y: p.y + up * 135 }, 200)];
    this.centre = { x: p.x, y: p.y };
  }

  // ---------- Each frame ----------

  /** Before the world steps: what must be true while it does. */
  before(): void {
    const w = this.world;
    pin(w, this.targets);
    if (this.step === 'gun') this.charge();
    // Once the pair is thrown, the draw waits for its own step.
    if (this.step === 'pair' && this.thrown && matched(this.thrown)) w.hand.drawTimer = Math.min(w.hand.drawTimer, 0);
    // Kills give discards back in a run; here the number only changes by the player's own discards.
    w.hand.discardKills = 0;
    if (this.step === 'dash' && w.player.dashCharges < 1) w.player.dashCharges = w.player.stats.dashCharges;
    // Only the walk and the gun's own step let the gun speak: elsewhere it would shoot the targets away.
    if (this.step !== 'gun') w.player.gunTimer = 1;
    if (w.hand.discardsLeft < 1) w.hand.discardsLeft = w.player.stats.discards;
    // Nobody hurries a learner: last orders are never called.
    if (w.time > 120) w.time = 60;
  }

  /** After the world steps: what was done, what is owed, and what to say. `dt` is real seconds. */
  after(events: readonly GameEvent[], dt: number): View {
    const w = this.world;
    const p = w.player;
    pin(w, this.targets);
    // The die brain re-aims as it winds up: the line that is drawn stays the one that was shown.
    const die = this.step === 'gun' && !this.charged && this.targets[0] && standing(w, this.targets[0]);
    if (die && this.aim !== null) die.angle = this.aim;
    this.idle += dt;
    this.hurtFor = Math.max(0, this.hurtFor - dt);
    this.note(events);

    const speed = Math.hypot(p.vx, p.vy);
    this.still = speed > 30 ? 0 : this.still + dt;

    // Nobody dies at this table: the heart comes back, and is seen to.
    if (p.hp < p.maxHp) {
      this.lost += dt;
      if (this.lost >= MEND || p.hp <= 2) {
        api.heal(w, p.maxHp - p.hp);
        this.lost = 0;
      }
    } else this.lost = 0;

    if (this.step === 'gun') this.approach(dt);
    if (this.done !== null) {
      this.done += dt;
      if (this.done >= (LONG_BEAT[this.step] ?? BEAT)) this.next();
    } else if (!this.sheet) {
      this.supply();
      if (this.passed()) {
        this.taught.add(this.step);
        this.done = 0;
        // What is left of the ring has done its work: it can hurt no one who turns back into it.
        for (const b of this.round) b.damage = 0;
      }
    }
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
    if (moved > 0.5 && this.step === 'walk') {
      this.walked += moved;
      this.idle = 0;
    }
    for (const e of events) {
      if (e.t === 'handPlayed') {
        this.thrown = e.score.type;
        if (matched(e.score.type)) this.didPair = true;
        if (flushed(e.score.type) && this.step !== 'flush') this.didFlush = true;
        this.idle = 0;
      } else if (e.t === 'discard') {
        this.discarded += e.count;
        this.idle = 0;
      } else if (e.t === 'draw') {
        // Only what comes after a discard replaces it.
        if (this.discarded) this.drawn++;
        this.idle = 0;
      } else if (e.t === 'select' || e.t === 'kill') this.idle = 0;
      else if (e.t === 'dash') {
        this.idle = 0;
        this.dashing = true;
        this.through = false;
        if (this.step === 'dash') this.rebound();
      } else if (e.t === 'playerHit') {
        this.hurtFor = 2.5;
        // The mark a hit leaves is where it came from: a body, or a shot.
        const from = w.effects.filter((f) => !f.dead && f.data.hurt).pop();
        this.touched = !!from && this.targets.some((t) => {
          const foe = standing(w, t);
          return !!foe && dist(foe, from) <= foe.r;
        });
        if (this.touched && this.aim !== null) this.struck = true;
      }
    }
    if (this.discarded && this.drawn) this.didSwap = true;
    if (!this.dashing) return;
    // Only a dash that goes through a shot shows what a dash is for.
    this.through ||= w.bullets.some((b) => !b.dead && passed(this.lastAt, p, b, p.r + b.r + 4));
    if (p.dashT > 0) return;
    this.dashing = false;
    // At its own step any dash is through the ring. Before it, only one that went through a shot.
    if (this.step === 'dash') this.dashed = true;
    else this.didDash ||= this.through;
  }

  /** The cards the step cannot be done without, for as long as it is not done. */
  private need(): readonly CardName[] {
    const t = this.thrown;
    switch (this.step) {
      case 'pair': return t && matched(t) ? [] : kings(this.world);
      case 'draw':
      case 'flush': return t && flushed(t) ? [] : FLUSH;
      // The low cards too, until a discard: thrown away by mistake, they would leave nothing to swap.
      case 'swap': return this.discarded ? [] : [...kings(this.world), ...JUNK];
      case 'vice': return t && paired(t) ? [] : kings(this.world);
      default: return [];
    }
  }

  private short(): boolean {
    return this.need().some((n) => !this.world.hand.cards.some((c) => nameOf(c) === n));
  }

  /** What the step needs and the hand lacks is put next in line to be drawn. */
  private bring(): void {
    const want = this.need();
    queue(this.world, want, [...want, ...JUNK]);
  }

  /** Keeps what the step needs on the table, or on its way there. */
  private supply(): void {
    const w = this.world;
    const p = w.player;
    const alive = this.targets.filter((t) => standing(w, t)).length;
    // Walked well away from them: they are brought back into view.
    const strayed = this.targets.length > 0 && dist(p, this.centre) > 260;
    this.bring();
    // A target missed or walked away from is put back.
    const spent = this.targets.length > 0 && alive === 0;
    switch (this.step) {
      case 'walk':
        if (!w.bullets.length) this.hang();
        break;
      case 'gun':
        if (!this.charged && alive === 0) this.bait();
        break;
      case 'pair':
        if (strayed || (spent && !(this.thrown && matched(this.thrown)))) this.pairUp();
        break;
      case 'flush':
        if ((strayed && !w.effects.length) || (spent && !(this.thrown && flushed(this.thrown)))) this.surround();
        break;
      case 'vice':
        if (strayed || (spent && !(this.thrown && paired(this.thrown)))) this.toughOne();
        break;
    }
  }

  private passed(): boolean {
    const w = this.world;
    const p = w.player;
    const alive = this.targets.filter((t) => standing(w, t)).length;
    const settled = !w.shots.length;
    switch (this.step) {
      case 'walk':
        // There, and then standing: nobody leaves without having seen the room stop.
        this.arrived ||= this.walked >= 40 && dist(p, this.spot!) < SPOT_REACH;
        return this.arrived && this.still >= PAUSE;
      case 'gun': return this.charged && alive === 0;
      case 'pair': return !!this.thrown && matched(this.thrown) && (alive === 0 || settled);
      case 'draw': return FLUSH.every((n) => w.hand.cards.some((c) => nameOf(c) === n));
      case 'flush': return !!this.thrown && flushed(this.thrown);
      case 'swap': return this.discarded > 0 && this.drawn >= Math.min(this.discarded, 3);
      case 'dash': return this.dashed;
      case 'vice': return !!this.thrown && paired(this.thrown) && (alive === 0 || settled);
      case 'end': return false;
    }
  }

  // ---------- What to say ----------

  private picked(want: readonly CardName[]): { left: number[]; some: boolean } {
    const h = this.world.hand;
    const left: number[] = [];
    let some = false;
    h.cards.forEach((c, i) => {
      if (!want.includes(nameOf(c))) return;
      if (h.selected.includes(c.id)) some = true;
      else left.push(i);
    });
    return { left, some };
  }

  private choose(): { line: Line | null; marks: Marks } {
    const w = this.world;
    const h = w.hand;
    const say = (line: Line | null, marks: Marks = {}) => ({ line, marks });
    const alive = this.targets.filter((t) => standing(w, t)).length;
    const short = this.short();
    const redraw = (line: Line = 'redraw') => say(line, { parts: ['pile'] });
    switch (this.step) {
      case 'walk': return say(this.arrived ? 'walk-here' : this.walked < 40 ? 'walk' : 'walk-stop');
      case 'gun': {
        const marks = alive ? { foe: this.targets[0]!.id } : {};
        if (!this.charged) return say('charge', marks);
        return say(this.dodged ? 'gun-dodged' : 'gun', marks);
      }
      case 'pair': {
        if (this.thrown && matched(this.thrown)) return say('pair-fly');
        if (short) return redraw(this.thrown ? 'pair-single' : 'redraw');
        const { left, some } = this.picked(kings(w));
        if (some && !left.length) return say('pair-play', { parts: ['play'] });
        if (some) return say('pair-more', { cards: left });
        return say('pair', { cards: left });
      }
      case 'draw': return say('draw', { parts: ['pile'] });
      case 'flush': {
        if (this.thrown && flushed(this.thrown)) return say(null);
        if (short) return redraw();
        const { left, some } = this.picked(FLUSH);
        if (some && !left.length) return say('flush-play', { parts: ['play'] });
        return say(some ? 'flush-more' : 'flush', { cards: left });
      }
      case 'swap': {
        if (this.discarded) return say('swap-walk', { parts: ['pile'] });
        if (short) return redraw();
        const { left, some } = this.picked(JUNK);
        if (some && !left.length) return say('swap-press', { parts: ['discard'] });
        if (h.selected.length) return say('swap-more', { cards: left, parts: ['discard'] });
        return say('swap', { cards: left });
      }
      case 'dash': return say('dash', { parts: ['dash'] });
      case 'vice': {
        if (this.sheet) return say(null);
        if (this.thrown && paired(this.thrown)) return say('pair-fly');
        if (short) return redraw(this.thrown ? 'vice-single' : 'redraw');
        const { left, some } = this.picked(kings(w));
        if (some && !left.length) return say('vice-play', { parts: ['play'] });
        if (some) return say('vice-more', { cards: left });
        return say('vice', { cards: left });
      }
      case 'end': return say(null);
    }
  }

  private look(): void {
    let { line, marks } = this.choose();
    if (this.hurtFor > 0 && !this.sheet) line = this.touched ? 'hurt-touch' : 'hurt';
    // Once it is done, the asking stops and what was done is said: there is never a stretch with no words.
    if (this.done !== null && this.step !== 'end') line = `${this.step}-done`;
    this.view = {
      step: this.step,
      index: this.index,
      line,
      result: null,
      aside: null,
      shown: [],
      marks: this.done === null ? marks : {},
      spot: this.done === null ? this.spot : null,
      nudge: this.done !== null || this.sheet ? 0 : this.idle > NUDGE[1] ? 2 : this.idle > NUDGE[0] ? 1 : 0,
    };
  }
}
