// The practice table: its steps, that the deal always holds what a step needs, and that it leaves nothing behind.
import { describe, expect, it, vi } from 'vitest';
import type { GameAudio, GameRenderer } from '../src/game/contracts';
import { createController } from '../src/game/controller';
import type { FrameInput, GameEvent } from '../src/shared/types';
import { step } from '../src/sim/combat';
import { BEAT, HOLD, Lesson, NUDGE, STEPS, type Line, type StepId } from '../src/tutorial/lesson';
import { nameOf } from '../src/tutorial/table';
import { TAUGHT } from '../src/ui/tutorial/teach';
import { lastCard, lessonWords } from '../src/ui/tutorial/words';
import type { HintContext } from '../src/ui/disclose';

vi.stubGlobal('window', { matchMedia: () => ({ matches: false }), addEventListener: () => {} });

const DT = 1 / 30;
type Playable = Exclude<StepId, 'end'>;
const PLAYABLE = STEPS.slice(0, -1) as Playable[];
const still = (): FrameInput => ({
  moveX: 0, moveY: 0, aimX: 0, aimY: 0, dash: false, toggle: [], best: false, clear: false, play: false, discard: false, sort: null,
});

/** One frame, as the controller runs it, and the deck is checked on every one: nothing arrives but by being drawn. */
function frame(lesson: Lesson, more: Partial<FrameInput> = {}): GameEvent[] {
  const w = lesson.world;
  const before = new Set(w.hand.cards.map((c) => c.id));
  const left = w.hand.draw.length;
  lesson.before();
  const aimed = w.enemies.find((e) => !e.dead);
  step(w, { ...still(), aimX: aimed?.x ?? w.player.x, aimY: aimed?.y ?? w.player.y - 100, ...more }, DT);
  const events = w.events;
  w.events = [];
  if (!lesson.sheet) lesson.after(events, DT);
  if (!lesson.sheet) expect(lesson.view.line ?? lesson.view.result, `silent on ${lesson.step}`).not.toBeNull();
  const drawn = events.flatMap((e) => (e.t === 'draw' ? [e.card.id] : []));
  for (const c of w.hand.cards) if (!before.has(c.id)) expect(drawn, `${nameOf(c)} appeared on ${lesson.step}`).toContain(c.id);
  // Only a deck mashed down to its last few has nothing to give in exchange for what it puts back.
  if (left > 5 && !events.some((e) => e.t === 'reshuffle')) expect(w.hand.draw.length, `left to draw on ${lesson.step}`).toBe(left - drawn.length);
  return events;
}

function run(lesson: Lesson, seconds: number, more: (i: number) => Partial<FrameInput> = () => ({})): GameEvent[] {
  const events: GameEvent[] = [];
  for (let i = 0; i < seconds / DT && !lesson.sheet; i++) events.push(...frame(lesson, more(i)));
  return events;
}

/** Plays on until `ready`, and it must come. */
function until(lesson: Lesson, ready: () => boolean, more: (i: number) => Partial<FrameInput> = () => ({}), seconds = 30): void {
  for (let i = 0; i < seconds / DT && !ready(); i++) frame(lesson, more(i));
  expect(ready(), `stuck on ${lesson.step}: ${lesson.view.line}`).toBe(true);
}

/** Plays on until the step in hand is behind. */
function past(lesson: Lesson, more: (i: number) => Partial<FrameInput> = () => ({}), seconds = 30): void {
  const from = lesson.step;
  until(lesson, () => lesson.step !== from, more, seconds);
}

/** Paces left and right, so that time moves and nobody gets far. */
const pace = (i: number): Partial<FrameInput> => ({ moveX: Math.floor(i / 12) % 2 ? -0.5 : 0.5 });

const names = (lesson: Lesson): string[] => lesson.world.hand.cards.map(nameOf);
const kingsIn = (lesson: Lesson): string[] => names(lesson).filter((n) => n.startsWith('K')).slice(0, 2);
const spadesIn = (lesson: Lesson): string[] => names(lesson).filter((n) => n.endsWith('S'));
const othersIn = (lesson: Lesson): string[] => names(lesson).filter((n) => !n.endsWith('S'));
const where = (lesson: Lesson, cards: string[]): number[] => cards.map((n) => names(lesson).indexOf(n)).filter((i) => i >= 0);
const marked = (lesson: Lesson): string[] => (lesson.view.marks.cards ?? []).map((i) => names(lesson)[i]!).sort();
const alive = (lesson: Lesson) => lesson.world.enemies.filter((e) => !e.dead);

/** Picks the named cards, one press each, in the order given. */
function pick(lesson: Lesson, cards: string[]): void {
  for (const n of cards) frame(lesson, { toggle: where(lesson, [n]) });
}

/** A lesson that has got to `to` by skipping, its hand dealt and its targets arrived. */
function at(to: StepId): Lesson {
  const lesson = new Lesson();
  while (lesson.step !== to) lesson.skip();
  if (!lesson.sheet) run(lesson, 1);
  return lesson;
}

/** The same, having played every step before it. */
function played(to: StepId): Lesson {
  const lesson = new Lesson();
  for (const id of PLAYABLE) {
    if (id === to) break;
    DO[id](lesson);
  }
  expect(lesson.step).toBe(to);
  return lesson;
}

function walkToRing(lesson: Lesson): void {
  const toward = (): Partial<FrameInput> => {
    const s = lesson.view.spot;
    const p = lesson.world.player;
    if (!s) return {};
    const d = Math.hypot(s.x - p.x, s.y - p.y) || 1;
    return { moveX: (s.x - p.x) / d, moveY: (s.y - p.y) / d };
  };
  until(lesson, () => lesson.view.line === 'walk-here', toward);
  past(lesson);
}

const DO: Record<Playable, (l: Lesson) => void> = {
  walk: walkToRing,
  // Off the die's line first, toward the open side, then walk about until the gun has broken it.
  gun: (l) => {
    until(l, () => l.view.line === 'gun' || alive(l)[0]?.state === 'windup');
    const a = alive(l)[0]!.angle + Math.PI / 2;
    const p = l.world.player;
    const side = Math.cos(a) * (640 - p.x) + Math.sin(a) * (400 - p.y) < 0 ? -1 : 1;
    past(l, (i) => (i < 30 ? { moveX: side * Math.cos(a), moveY: side * Math.sin(a) } : pace(i)));
  },
  pair: (l) => {
    until(l, () => kingsIn(l).length === 2 && l.world.hand.cards.length === 8, pace);
    pick(l, kingsIn(l));
    frame(l, { play: true });
    past(l, pace);
  },
  draw: (l) => past(l, pace),
  vice: (l) => {
    l.take();
    until(l, () => kingsIn(l).length === 2, pace);
    pick(l, kingsIn(l));
    frame(l, { play: true });
    past(l, pace);
  },
  dash: (l) => { run(l, 0.2); frame(l, { dash: true }); past(l); },
  swap: (l) => {
    until(l, () => l.step !== 'swap' || (l.view.line === 'swap' && l.world.hand.cards.length === 8), pace);
    if (l.step !== 'swap') return;
    pick(l, othersIn(l).slice(0, 5));
    frame(l, { discard: true });
    past(l, pace);
  },
  flush: (l) => {
    until(l, () => spadesIn(l).length >= 5 && l.view.line !== null, pace);
    pick(l, spadesIn(l).slice(0, 5));
    frame(l, { play: true });
    past(l);
  },
};

/** The words as each kind of device would be told them. */
const context = (device: HintContext['device'], mouse: boolean, drag = 'on the left'): HintContext => ({
  character: 'gunslinger', held: 8, device, mouse, drag,
  move: device === 'pad' ? 'the right stick' : 'WASD', prev: 'LB', next: 'RB', toggle: 'A', best: device === 'pad' ? 'X' : 'F',
  play: device === 'pad' ? 'RT' : mouse ? 'Click / Enter' : 'Enter', dash: 'Space',
});

/** Every order of a few things. */
const orders = <T,>(list: T[]): T[][] =>
  (list.length < 2 ? [list] : list.flatMap((x, i) => orders([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [x, ...rest])));

let seed = 7;
const rand = (n: number): number => (seed = (seed * 48271) % 2147483647) % n;

function allCardsOnce(lesson: Lesson): void {
  const h = lesson.world.hand;
  const ids = [...h.cards, ...h.draw, ...h.discard, ...h.returning.map((r) => r.card)].map((c) => c.id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids.length).toBe(52);
}

describe('the lesson', () => {
  it('is passed by doing each thing, in order, without a scratch', () => {
    const lesson = new Lesson();
    for (const id of PLAYABLE) {
      expect(lesson.step).toBe(id);
      DO[id](lesson);
      expect(lesson.world.player.hp, id).toBeGreaterThanOrEqual(lesson.world.player.maxHp - 1);
    }
    expect(lesson.sheet).toBe('end');
    expect([...lesson.taught]).toEqual(PLAYABLE);
  });

  it('waits for a player who does nothing, speaks up at 15 and 40 seconds, and never hurts them', () => {
    expect(NUDGE).toEqual([15, 40]);
    const lesson = new Lesson();
    run(lesson, 14.5);
    expect(lesson.view.nudge).toBe(0);
    run(lesson, 1);
    expect(lesson.view.nudge).toBe(1);
    run(lesson, 45);
    expect(lesson.step).toBe('walk');
    expect(lesson.view.nudge).toBe(2);
    expect(lesson.world.player.hp).toBe(lesson.world.player.maxHp);
  });

  it('counts walking as getting on with it only where walking is asked', () => {
    const lesson = at('pair');
    run(lesson, 20, pace);
    expect(lesson.view.line).toBe('pair');
    expect(lesson.view.nudge).toBe(1);
  });

  it('brings the screen in part by part, and what is not yet in it does nothing', () => {
    const lesson = new Lesson();
    const parts: Partial<Record<StepId, string[]>> = {
      walk: [], gun: ['sidearm'], pair: ['sidearm', 'cards'], draw: ['sidearm', 'cards'], vice: ['sidearm', 'cards', 'vices'],
      dash: ['sidearm', 'cards', 'vices', 'dash'], swap: ['sidearm', 'cards', 'vices', 'dash', 'discard'],
      flush: ['sidearm', 'cards', 'vices', 'dash', 'discard'], end: ['sidearm', 'cards', 'vices', 'dash', 'discard', 'best'],
    };
    for (const id of STEPS) {
      expect(lesson.step).toBe(id);
      expect(lesson.view.shown, id).toEqual(parts[id]);
      // Every key at once, again and again, moves nothing on that has not been brought in.
      const events = run(lesson, 2, (i) => ({ dash: i % 9 === 0, discard: i % 7 === 0, best: i % 11 === 0 }));
      if (STEPS.indexOf(id) < STEPS.indexOf('dash')) expect(events.filter((e) => e.t === 'dash'), id).toEqual([]);
      if (STEPS.indexOf(id) < STEPS.indexOf('swap')) expect(events.filter((e) => e.t === 'discard'), id).toEqual([]);
      if (id !== 'dash' && id !== 'swap') expect(lesson.step, id).toBe(id);
      // The draw passes by itself after a skip.
      const to = STEPS[STEPS.indexOf(id) + 1];
      if (lesson.step === id) lesson.skip();
      if (to === 'draw') { expect(lesson.step).toBe('vice'); break; }
    }
  });

  it('is not robbed of the dash step by a dash pressed before it', () => {
    const lesson = new Lesson();
    for (const id of ['walk', 'gun', 'pair', 'draw', 'vice'] as const) {
      run(lesson, 1, (i) => ({ dash: i % 4 === 0, moveX: 1 }));
      DO[id](lesson);
    }
    expect(lesson.step).toBe('dash');
    expect(lesson.view.line).toBe('dash');
    expect(lesson.world.player.dashCharges).toBeGreaterThan(0);
  });

  it('holds no card until the pair, then deals the opening hand as the game deals', () => {
    const lesson = new Lesson();
    for (const id of ['walk', 'gun'] as const) {
      expect(lesson.world.hand.cards).toEqual([]);
      run(lesson, 3, pace);
      frame(lesson, { best: true });
      frame(lesson, { play: true });
      expect(lesson.world.hand.cards, id).toEqual([]);
      DO[id](lesson);
    }
    const events = run(lesson, 0.2);
    expect(lesson.world.hand.cards.length).toBeGreaterThan(0);
    expect(lesson.world.hand.cards.length).toBeLessThan(8);
    expect(lesson.view.marks).toEqual({});
    events.push(...run(lesson, 0.6, pace));
    expect(events.filter((e) => e.t === 'draw')).toHaveLength(8);
    expect(names(lesson)).toEqual(['9S', 'KC', '7S', '4H', 'KD', '5S', '3D', '2C']);
    expect(lesson.world.hand.draw.length).toBe(44);
    expect(marked(lesson)).toEqual(['KC', 'KD']);
  });

  it('keeps shots about the ring, moving only as the player does, and lets none appear close by', () => {
    const lesson = new Lesson();
    const spot = lesson.view.spot!;
    const p = lesson.world.player;
    const near = () => lesson.world.bullets.filter((b) => !b.dead && Math.hypot(b.x - spot.x, b.y - spot.y) < 270).length;
    const snap = () => lesson.world.bullets.map((b) => `${Math.round(b.x)},${Math.round(b.y)}`).join();
    expect(lesson.world.bullets.filter((b) => Math.hypot(b.x - p.x, b.y - p.y) < 100).length).toBeGreaterThanOrEqual(2);
    // Standing, they hang.
    run(lesson, 0.5);
    const hung = snap();
    run(lesson, 2);
    const drift = lesson.world.bullets.map((b) => `${Math.round(b.x)},${Math.round(b.y)}`).join();
    expect(drift.split(',').length).toBe(hung.split(',').length);
    const first = lesson.world.bullets[0]!;
    const before = { x: first.x, y: first.y };
    run(lesson, 1, (i) => ({ moveX: Math.floor(i / 12) % 2 ? -1 : 1 }));
    expect(Math.hypot(first.x - before.x, first.y - before.y)).toBeGreaterThan(20);
    // A long wander, well away and about the ring, with hits along the way.
    const known = new Set(lesson.world.bullets.map((b) => b.id));
    let heading = { moveX: 0, moveY: 0 };
    for (let i = 0; i < 1800 && lesson.step === 'walk'; i++) {
      if (i % 40 === 0) heading = { moveX: rand(3) - 1, moveY: rand(3) - 1 };
      frame(lesson, heading);
      for (const b of lesson.world.bullets) {
        if (known.has(b.id)) continue;
        known.add(b.id);
        expect(Math.hypot(b.x - p.x, b.y - p.y), 'appeared close by').toBeGreaterThan(190);
      }
      expect(near()).toBeGreaterThanOrEqual(8);
    }
  });

  it('lets a straight walk to the ring through untouched, then asks for stillness and says that time stopped', () => {
    const lesson = new Lesson();
    const p = lesson.world.player;
    const spot = lesson.view.spot!;
    until(lesson, () => lesson.view.line === 'walk-here', () => {
      const d = Math.hypot(spot.x - p.x, spot.y - p.y) || 1;
      return { moveX: (spot.x - p.x) / d, moveY: (spot.y - p.y) / d };
    });
    expect(p.hp).toBe(p.maxHp);
    let stood = 0;
    while (lesson.view.result !== 'walk-done') { frame(lesson); stood += DT; }
    expect(stood).toBeGreaterThan(1.5);
    expect(stood).toBeLessThan(2.3);
    expect(lesson.view.line).toBeNull();
  });

  it('holds the die\'s line where it was shown, so that walking off it works', () => {
    const lesson = new Lesson();
    lesson.skip();
    until(lesson, () => alive(lesson)[0]?.state === 'windup');
    const die = alive(lesson)[0]!;
    expect(lesson.view.line).toBe('charge');
    const line = die.angle;
    for (let i = 0; i < 30 && die.state === 'windup'; i++) {
      frame(lesson, { moveY: -1 });
      expect(die.angle).toBe(line);
    }
    past(lesson, pace);
    expect(lesson.world.player.hp).toBe(lesson.world.player.maxHp);
  });

  it('moves on from the warning as soon as the player is off the line, though the die is still coming', () => {
    const lesson = new Lesson();
    lesson.skip();
    until(lesson, () => alive(lesson)[0]?.state === 'windup');
    until(lesson, () => lesson.view.line === 'gun', () => ({ moveY: -1 }), 1);
    expect(alive(lesson)[0]!.state).not.toBe('idle');
    expect(alive(lesson)[0]!.maxHp).toBe(999);
    run(lesson, 3);
    expect(lesson.view.line).toBe('gun');
  });

  it('breaks the die only after a few seconds of the gun at work', () => {
    const lesson = new Lesson();
    lesson.skip();
    until(lesson, () => alive(lesson)[0]?.state === 'windup');
    until(lesson, () => alive(lesson)[0]!.maxHp < 999, (i) => (i < 30 ? { moveY: -1 } : pace(i)));
    let seconds = 0;
    let shots = 0;
    while (alive(lesson).length) {
      // Keys give all of the walk or none of it: to and fro at full pace.
      shots += frame(lesson, { moveX: Math.floor(seconds * 2) % 2 ? -1 : 1 }).filter((e) => e.t === 'shoot').length;
      seconds += DT;
    }
    expect(shots).toBeGreaterThanOrEqual(8);
    expect(seconds).toBeGreaterThan(5);
    expect(seconds).toBeLessThan(7.5);
  });

  it('says it was a body or a shot that hit without taking the instruction away, and shows the charge once more', () => {
    const shot = new Lesson();
    const p = shot.world.player;
    until(shot, () => shot.view.aside === 'hurt', () => {
      const b = shot.world.bullets.find((x) => !x.dead)!;
      const d = Math.hypot(b.x - p.x, b.y - p.y) || 1;
      return { moveX: (b.x - p.x) / d, moveY: (b.y - p.y) / d };
    });
    expect(shot.view.line).toBe('walk');

    const rammed = new Lesson();
    rammed.skip();
    let hits = 0;
    let was = rammed.world.player.hp;
    let said = false;
    // Standing in the lane, each time: a step aside now and then, so that time passes.
    for (let i = 0; i < 6000 && rammed.step === 'gun'; i++) {
      frame(rammed, { moveX: Math.floor(i / 2) % 2 ? -0.4 : 0.4 });
      if (rammed.world.player.hp < was) hits++;
      was = rammed.world.player.hp;
      said ||= rammed.view.aside === 'hurt-touch' && rammed.view.line !== null;
    }
    expect(said).toBe(true);
    expect(hits).toBeGreaterThanOrEqual(1);
    expect(rammed.world.status).toBe('fighting');
    expect(rammed.taught.has('gun')).toBe(true);
  });

  it('keeps the die where it can be seen once it has charged, and in reach of the gun', () => {
    // Walking on and on in wide circles either way round, without once turning back or standing.
    for (const [from, turn] of [[0, 1], [0, -1], [2, 1], [4, -1], [5, 1]] as const) {
      const lesson = new Lesson();
      lesson.skip();
      until(lesson, () => alive(lesson)[0]?.state === 'windup');
      // Off the line, then about until it has charged.
      until(lesson, () => alive(lesson)[0]!.maxHp < 999, (i) => (i < 30 ? { moveY: -1 } : pace(i)));
      for (let i = 0; i < 240 && lesson.step === 'gun' && lesson.view.line !== null; i++) {
        const a = from + (turn * i) / 18;
        frame(lesson, { moveX: Math.cos(a), moveY: Math.sin(a) });
        const die = alive(lesson)[0];
        const p = lesson.world.player;
        if (die && i > 45) expect(Math.hypot(die.x - p.x, die.y - p.y), `circle ${from},${turn}`).toBeLessThan(260);
      }
      expect(lesson.taught.has('gun'), `circle ${from},${turn}`).toBe(true);
    }
  });

  it('lands both kings on the tough one, with the vice to thank, and it breaks', () => {
    const lesson = played('vice');
    lesson.take();
    run(lesson, 1);
    const tough = alive(lesson)[0]!;
    pick(lesson, kingsIn(lesson));
    expect(lesson.world.hand.preview!.mult).toBe(10);
    frame(lesson, { play: true });
    const events: GameEvent[] = [];
    until(lesson, () => { events.push(...lesson.world.events); return lesson.view.result === 'vice-done'; }, pace);
    expect(tough.dead).toBe(true);
  });

  it('brings sixteen to the finale as any wave arrives, never on the player or past a wall, even in a corner', () => {
    for (const corner of [null, [13, 13], [1267, 13], [13, 787], [1267, 787], [640, 13], [13, 400]] as const) {
      const lesson = at('swap');
      if (corner) Object.assign(lesson.world.player, { x: corner[0], y: corner[1] });
      run(lesson, 0.1);
      lesson.skip();
      const p = lesson.world.player;
      const foes = alive(lesson);
      expect(foes, `${corner}`).toHaveLength(16);
      for (const e of foes) {
        expect(e.spawnT, 'arrives').toBeGreaterThan(0.5);
        expect(Math.hypot(e.x - p.x, e.y - p.y), `${corner}`).toBeGreaterThan(100);
        expect(e.x >= e.r && e.y >= e.r && e.x <= 1280 - e.r && e.y <= 800 - e.r, `${corner}`).toBe(true);
      }
      // Standing still, they are solid in a moment all the same, and nobody is swamped.
      run(lesson, 20);
      for (const e of alive(lesson)) expect(e.spawnT).toBe(0);
      expect(lesson.world.player.hp).toBe(lesson.world.player.maxHp);
      // Walking about, they come after and are never walked into.
      run(lesson, 8, (i) => ({ moveX: Math.cos(i / 20), moveY: Math.sin(i / 20) }));
      run(lesson, 2, () => ({ moveX: corner && corner[0] > 640 ? -1 : 1 }));
      run(lesson, 2);
      for (const e of alive(lesson)) expect(Math.hypot(e.x - p.x, e.y - p.y), `${corner}`).toBeLessThan(303);
    }
  });

  it('clears the whole crowd with the flush, thrown standing still, and says so while it is enjoyed', () => {
    const lesson = played('flush');
    run(lesson, 0.45);
    expect(alive(lesson)).toHaveLength(16);
    expect(lesson.world.hand.cards).toHaveLength(8);
    pick(lesson, spadesIn(lesson).slice(0, 5));
    // Thrown at once, while they are still arriving, without a step taken.
    expect(alive(lesson)[0]!.spawnT).toBeGreaterThan(0);
    const discards = lesson.world.hand.discardsLeft;
    frame(lesson, { play: true });
    expect(lesson.view.result).toBe('flush-done');
    run(lesson, 1);
    expect(lesson.world.hand.discardsLeft).toBe(discards);
    expect(alive(lesson).length).toBeLessThanOrEqual(3);
    run(lesson, 1);
    expect(alive(lesson)).toHaveLength(0);
    expect(lesson.sheet).toBeNull();
    let held = 2;
    while (!lesson.sheet) { frame(lesson); held += DT; }
    expect(held).toBeGreaterThanOrEqual(HOLD['flush-done']);
    expect(lesson.sheet).toBe('end');
  });

  it('leaves the finale to the player, and helps only one who hesitates', () => {
    const lesson = played('flush');
    run(lesson, 1);
    expect(lesson.view.line).toBe('flush');
    expect(lesson.view.marks).toEqual({});
    pick(lesson, ['8H'].filter((n) => names(lesson).includes(n)));
    expect(lesson.view.marks).toEqual({});
    frame(lesson, { clear: true });
    run(lesson, NUDGE[0] + 1);
    expect(lesson.view.line).toBe('flush-help');
    expect(marked(lesson)).toEqual(spadesIn(lesson).sort());
    expect(lesson.view.shown).toContain('best');
    // Help once given stays, though they have acted.
    pick(lesson, spadesIn(lesson).slice(0, 2));
    expect(lesson.view.line).toBe('flush-help');
    expect(marked(lesson)).toHaveLength(3);
    pick(lesson, [othersIn(lesson)[0]!]);
    expect(lesson.view.line).toBe('wrong');
    expect(marked(lesson)).toEqual([othersIn(lesson)[0]]);
    pick(lesson, [othersIn(lesson)[0]!]);
    run(lesson, NUDGE[1] + 1);
    expect(lesson.view.line).toBe('flush-best');
    expect(lesson.view.marks.parts).toEqual(['best']);
    frame(lesson, { clear: true });
    frame(lesson, { best: true });
    expect(lesson.view.line).toBe('flush-help');
    expect(lesson.view.marks.parts).toEqual(['play']);
    frame(lesson, { play: true });
    past(lesson);
    expect(lesson.taught.has('flush')).toBe(true);
  });

  it('keeps each thing learned up until it has been read and the next begun', () => {
    // A reader who starts on nothing: each result stays.
    const slow = new Lesson();
    walkToRing(slow);
    run(slow, 30);
    expect(slow.view.result).toBe('walk-done');
    expect(slow.view.line).toBe('charge');
    // One who starts at once still has it for its reading time.
    const quick = new Lesson();
    walkToRing(quick);
    let up = BEAT.walk!;
    while (quick.view.result === 'walk-done') { frame(quick, pace(Math.round(up / DT))); up += DT; }
    expect(up).toBeGreaterThanOrEqual(HOLD['walk-done'] - DT);
    expect(up).toBeLessThan(HOLD['walk-done'] + 1);
  });

  it('can be skipped from end to end, each step setting itself up', () => {
    const lesson = new Lesson();
    const seen: StepId[] = [];
    while (lesson.step !== 'end') {
      seen.push(lesson.step);
      run(lesson, 2, pace);
      expect(lesson.step).toBe(seen.at(-1));
      lesson.skip();
      expect(lesson.view.result).toBeNull();
    }
    // With the pair skipped its hand is whole, and there is nothing to draw.
    expect(seen).toEqual(['walk', 'gun', 'pair', 'vice', 'dash', 'swap', 'flush']);
    expect(lesson.sheet).toBe('end');
    lesson.skip();
    expect(lesson.step).toBe('end');
    expect(lesson.taught.size).toBe(0);
  });

  it('brings what each step needs after any step before it is skipped', () => {
    for (const skipped of PLAYABLE) {
      const lesson = new Lesson();
      for (const id of PLAYABLE) {
        if (lesson.step !== id) continue;
        if (id === skipped) { run(lesson, 0.5, pace); lesson.skip(); } else DO[id](lesson);
      }
      expect(lesson.sheet, `skipping ${skipped}`).toBe('end');
      allCardsOnce(lesson);
    }
  });

  it('can be done after wandering into any corner', () => {
    for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      const lesson = new Lesson();
      for (const id of PLAYABLE) {
        if (!lesson.sheet) run(lesson, 5.5, () => ({ moveX: x, moveY: y }));
        // Walking alone may have passed it, and then the beat is on.
        if (lesson.step === id && (lesson.view.line !== null || lesson.sheet)) DO[id](lesson);
        if (lesson.step === id && !lesson.sheet) past(lesson, pace);
      }
      expect(lesson.sheet, `${x},${y}`).toBe('end');
    }
  });

  it('takes the picks in any order, and names a wrong one', () => {
    for (const [step, wanted] of [['pair', kingsIn], ['vice', kingsIn], ['swap', othersIn]] as const) {
      const lesson = played(step);
      if (step === 'vice') lesson.take();
      until(lesson, () => lesson.view.line === step && lesson.world.hand.cards.length === 8, pace);
      const cards = wanted(lesson);
      expect(marked(lesson), step).toEqual([...cards].sort());
      for (const order of orders(cards)) {
        const left = [...cards];
        for (const [i, n] of order.entries()) {
          pick(lesson, [n]);
          left.splice(left.indexOf(n), 1);
          if (left.length) expect(marked(lesson), `${step} ${order}`).toEqual([...left].sort());
          if (left.length) expect(lesson.view.line).toBe(step === 'swap' ? 'swap' : `${step}-more`);
          // Two swapped are enough for the two spades, so Discard is pointed at from there.
          if (step === 'swap') expect(!!lesson.view.marks.parts?.includes('discard')).toBe(i >= 1);
        }
        expect(lesson.view.line, `${step} ${order}`).toBe(step === 'swap' ? 'swap-press' : `${step}-play`);
        frame(lesson, { clear: true });
      }
      for (const n of names(lesson).filter((c) => !cards.includes(c))) {
        pick(lesson, [n]);
        expect(lesson.view.line, `${step} ${n}`).toBe('wrong');
        expect(marked(lesson)).toEqual([n]);
        pick(lesson, [n]);
        expect(lesson.view.line).toBe(step);
      }
    }
  });

  it('answers a wrong hand kindly, keeps the words up to be read, and deals what was lost back', () => {
    for (const [step, miss] of [['pair', 'pair-single'], ['vice', 'vice-single'], ['swap', 'swap-threw'], ['flush', 'flush-again']] as const) {
      for (const size of [1, 2, 3]) {
        const lesson = played(step);
        if (step === 'vice') lesson.take();
        run(lesson, 1.5, step === 'flush' ? undefined : pace);
        // No two alike among them, so it is one card that flies.
        // At the finale no spade, so that all five are still there to pick.
        const junk = step === 'pair' || step === 'vice' ? [kingsIn(lesson)[0]!, '9S', '4H'].slice(0, size)
          : step === 'flush' ? othersIn(lesson) : ['4H', '8H', '6C', '3D', '9D'];
        const thrown = junk.filter((n) => names(lesson).includes(n)).slice(0, size);
        const lost = thrown.length ? thrown : [names(lesson)[0]!];
        pick(lesson, lost);
        frame(lesson, { play: true });
        expect(lesson.view.line, `${step} ${lost}`).toBe(miss);
        let up = 0;
        while (lesson.view.line === miss) { frame(lesson, pace(Math.round(up / DT))); up += DT; }
        // Unless walking has already done what the step asked.
        if (lesson.view.result !== `${step}-done`) expect(up, `${step} read`).toBeGreaterThanOrEqual(HOLD[miss] - 2 * DT);
        if (lesson.step === step && !lesson.view.result) DO[step](lesson);
        else past(lesson, pace);
        // Swapping is learned by discarding, not by a flush that walked in.
        if (step !== 'swap') expect(lesson.taught.has(step), step).toBe(true);
      }
    }
  });

  it('makes the flush whatever is swapped, one card or five at a time, and brings back spades thrown away', () => {
    for (const size of [1, 2, 3, 4, 5]) {
      const lesson = played('swap');
      for (let i = 0; i < 20 && lesson.step === 'swap'; i++) {
        until(lesson, () => lesson.step !== 'swap' || lesson.view.line === 'swap', pace);
        if (lesson.step !== 'swap' || lesson.view.result === 'swap-done') break;
        pick(lesson, othersIn(lesson).slice(0, size));
        frame(lesson, { discard: true });
        run(lesson, 1, pace);
      }
      if (lesson.step === 'swap') past(lesson, pace);
      expect(spadesIn(lesson).length, `${size} at a time`).toBeGreaterThanOrEqual(5);
    }
    for (const thrown of [['9S'], ['9S', '7S', '5S'], ['7S', '4H', '3D', '2C', '5S']]) {
      const lesson = played('swap');
      until(lesson, () => lesson.world.hand.cards.length === 8, pace);
      pick(lesson, thrown);
      expect(lesson.view.line).toBe('wrong');
      frame(lesson, { discard: true });
      until(lesson, () => thrown.filter((n) => n.endsWith('S')).every((n) => names(lesson).includes(n)), pace);
      DO.swap(lesson);
      expect(lesson.taught.has('swap'), `${thrown}`).toBe(true);
    }
  });

  it('gives the finale its cards at once when they were thrown away early', () => {
    const lesson = played('swap');
    until(lesson, () => lesson.world.hand.cards.length === 8, pace);
    pick(lesson, othersIn(lesson));
    frame(lesson, { discard: true });
    until(lesson, () => lesson.view.result === 'swap-done', pace);
    pick(lesson, spadesIn(lesson).slice(0, 5));
    frame(lesson, { play: true });
    past(lesson);
    run(lesson, 0.8);
    expect(lesson.step).toBe('flush');
    expect(spadesIn(lesson).length).toBeGreaterThanOrEqual(5);
    expect(lesson.view.line).toBe('flush');
  });

  it('always has what the step needs in hand or next to be drawn, whatever is mashed', () => {
    /** What is wanted and not held, and whether walking would bring it. */
    const coming = (lesson: Lesson): boolean => {
      const h = lesson.world.hand;
      const spades = lesson.step === 'swap' || lesson.step === 'flush'
        ? ['QS', 'JS', '9S', '7S', '5S'].filter((n) => !names(lesson).includes(n)) : [];
      if (spadesIn(lesson).length >= 5) return true;
      const kings = lesson.step === 'pair' || lesson.step === 'vice' ? Math.max(0, 2 - kingsIn(lesson).length) : 0;
      const top = h.draw.slice(-(spades.length + kings + 2));
      return spades.every((n) => top.some((c) => nameOf(c) === n)) && top.filter((c) => c.rank === 13).length >= kings;
    };
    for (const from of ['pair', 'draw', 'vice', 'dash', 'swap', 'flush'] as const) {
      const lesson = played(from);
      if (from === 'vice') lesson.take();
      run(lesson, 1);
      let move = { moveX: 0, moveY: 0 };
      for (let i = 0; i < 2400 && lesson.step === from; i++) {
        if (i % 20 === 0) move = { moveX: rand(3) - 1, moveY: rand(3) - 1 };
        frame(lesson, {
          ...move,
          toggle: rand(6) === 0 ? [rand(8)] : [],
          // The wanted hand is left alone, so that the step stays on the table.
          play: rand(25) === 0 && from !== 'flush', discard: rand(25) === 0 && from !== 'swap', dash: rand(40) === 0, best: false,
        });
        if (lesson.step !== from) break;
        const asking = lesson.view.line !== null && lesson.view.line !== 'pair-fly' && lesson.world.hand.cards.length < 8;
        if (asking && !lesson.taught.has(lesson.step)) expect(coming(lesson), `${from} at frame ${i}`).toBe(true);
        expect(lesson.world.status).toBe('fighting');
        allCardsOnce(lesson);
      }
    }
  });

  it('can still be finished after a long spell of mashing', () => {
    for (const from of STEPS.slice(0, -1) as Playable[]) {
      const lesson = played(from);
      if (from === 'vice') lesson.take();
      for (let i = 0; i < 1500 && !lesson.sheet; i++) {
        frame(lesson, {
          moveX: rand(3) - 1, moveY: rand(3) - 1, toggle: [rand(8)], play: rand(10) === 0, discard: rand(12) === 0,
          dash: rand(20) === 0, best: rand(30) === 0,
        });
      }
      expect(lesson.world.status).toBe('fighting');
      for (let guard = 0; lesson.step !== 'end' && guard < STEPS.length * 2; guard++) {
        if (lesson.step === 'vice' && !lesson.sheet) {
          // Already taken.
          until(lesson, () => lesson.step !== 'vice' || kingsIn(lesson).length === 2, pace);
          if (lesson.step === 'vice' && !lesson.view.result) { frame(lesson, { clear: true }); pick(lesson, kingsIn(lesson)); frame(lesson, { play: true }); }
          past(lesson, pace);
          continue;
        }
        frame(lesson, { clear: true });
        DO[lesson.step as Playable](lesson);
      }
      expect(lesson.step, `from ${from}`).toBe('end');
    }
  });

  it('carries the dash through the ring, from anywhere, standing or walking', () => {
    const places: ([number, number] | null)[] = [null, [16, 16], [640, 16], [1264, 400], [1264, 784], [16, 400]];
    const ways = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, -0.7]] as const;
    for (const spot of places) {
      for (const [moveX, moveY] of ways) {
        for (const walked of [0, 1.5]) {
          const lesson = new Lesson();
          while (lesson.step !== 'dash') lesson.skip();
          run(lesson, 0.1);
          if (spot) Object.assign(lesson.world.player, { x: spot[0], y: spot[1] });
          run(lesson, walked, () => ({ moveX, moveY }));
          const what = `at ${spot ?? 'the middle'} going ${moveX},${moveY} after ${walked}s`;
          const ring = lesson.world.bullets.filter((b) => !b.dead);
          expect(ring.length, what).toBeGreaterThan(4);
          // The thumb lifted, or not: one press.
          frame(lesson, { dash: true, moveX, moveY });
          const c = ring.map((b) => ({ x: b.x, y: b.y }));
          run(lesson, 0.4);
          expect(lesson.view.result, what).toBe('dash-done');
          expect(lesson.world.player.hp, what).toBe(lesson.world.player.maxHp);
          // Full ring or what of it is on the table: the player ends up beyond the nearest of its shots.
          const p = lesson.world.player;
          if (!spot) {
            const mid = { x: c.reduce((a, b) => a + b.x, 0) / c.length, y: c.reduce((a, b) => a + b.y, 0) / c.length };
            expect(Math.hypot(p.x - mid.x, p.y - mid.y), what).toBeGreaterThan(90);
          }
        }
      }
    }
  });

  it('plays the same way twice', () => {
    const play = (): string => {
      const lesson = new Lesson();
      for (const id of PLAYABLE) DO[id](lesson);
      const w = lesson.world;
      return JSON.stringify([w.player.x, w.player.y, w.hand.cards, w.realTime]);
    };
    expect(play()).toBe(play());
  });
});

/** A frame of any length, as a slow or a quick machine draws it. */
function tick(lesson: Lesson, dt: number, more: Partial<FrameInput> = {}): GameEvent[] {
  const w = lesson.world;
  lesson.before();
  step(w, { ...still(), aimX: w.player.x, aimY: w.player.y - 100, ...more }, dt);
  const events = w.events;
  w.events = [];
  lesson.after(events, dt);
  return events;
}

/** Puts the named cards in hand, in exchange for cards that are no king and no spade, keeping the deck whole. */
function deal(lesson: Lesson, cards: string[]): void {
  const h = lesson.world.hand;
  for (const n of cards) {
    const at = h.draw.findIndex((c) => nameOf(c) === n);
    if (at < 0) continue;
    const out = h.cards.findIndex((c) => c.rank !== 13 && c.suit !== 'S');
    [h.cards[out], h.draw[at]] = [h.draw[at]!, h.cards[out]!];
  }
}

describe('what a first playtest found', () => {
  it('lets no dash at the ring end in it, however long the frames, from every wall and corner', () => {
    const at = [13, 50, 90, 130, 160];
    const places: [number, number, number, number][] = [];
    for (const d of at) {
      places.push([d, 400, -1, 0], [1280 - d, 400, 1, 0], [640, d, 0, -1], [640, 800 - d, 0, 1]);
      places.push([d, d, -1, -1], [1280 - d, d, 1, -1], [d, 800 - d, -1, 1], [1280 - d, 800 - d, 1, 1], [d, 400, -1, 1], [640, d, 1, -1]);
    }
    for (const fps of [20, 30, 60, 120]) {
      for (const [x, y, moveX, moveY] of places) {
        const lesson = new Lesson();
        while (lesson.step !== 'dash') lesson.skip();
        const p = lesson.world.player;
        Object.assign(p, { x, y, vx: 0, vy: 0 });
        tick(lesson, 1 / fps);
        const from = { x: p.x, y: p.y };
        const ring = lesson.world.bullets.filter((b) => !b.dead);
        const what = `${fps} a second, from ${x},${y} going ${moveX},${moveY}`;
        tick(lesson, 1 / fps, { dash: true, moveX, moveY });
        expect(ring.every((b) => b.damage === 0), `${what}: harmless as the dash begins`).toBe(true);
        for (let i = 0; i < fps / 2; i++) tick(lesson, 1 / fps);
        // Past the ring by more than a shot and the player together.
        expect(Math.hypot(p.x - from.x, p.y - from.y), what).toBeGreaterThan(90 + 7 + 13);
        expect(p.hp, what).toBe(p.maxHp);
      }
    }
  });

  it('asks for walking after a missed flush only when spades are missing', () => {
    const held = played('flush');
    run(held, 1);
    pick(held, [othersIn(held)[0]!]);
    frame(held, { play: true });
    expect(spadesIn(held)).toHaveLength(5);
    expect(held.view.line).toBe('flush-again');

    const lost = played('flush');
    run(lost, 1);
    pick(lost, [spadesIn(lost)[0]!]);
    frame(lost, { play: true });
    expect(lost.view.line).toBe('flush-miss');
    until(lost, () => spadesIn(lost).length === 5, pace);
    frame(lost);
    expect(lost.view.line).toBe('flush');
    for (const c of [context('touch', false), context('keys', true), context('pad', false)]) {
      expect(lessonWords('flush-again', c)).toMatch(/not a flush.*five spades/);
      expect(lessonWords('flush-again', c)).not.toMatch(/walk/i);
    }
  });

  it('takes any two kings of three or four, and calls a third only one too many', () => {
    for (const step of ['pair', 'vice'] as const) {
      for (const two of orders(['KC', 'KD', 'KH', 'KS']).map((o) => o.slice(0, 2))) {
        const lesson = at(step);
        if (step === 'vice') { lesson.take(); run(lesson, 1); }
        deal(lesson, ['KC', 'KD', 'KH', 'KS']);
        frame(lesson);
        expect(kingsIn(lesson)).toHaveLength(2);
        expect(marked(lesson)).toHaveLength(2);
        pick(lesson, [two[0]!]);
        expect(lesson.view.line, `${step} ${two}`).toBe(`${step}-more`);
        expect(marked(lesson)).toHaveLength(1);
        expect(marked(lesson)).not.toContain(two[0]);
        pick(lesson, [two[1]!]);
        expect(lesson.view.line, `${step} ${two}`).toBe(`${step}-play`);
      }
      const lesson = at(step);
      if (step === 'vice') { lesson.take(); run(lesson, 1); }
      deal(lesson, ['KC', 'KD', 'KH']);
      frame(lesson);
      pick(lesson, ['KH', 'KC', 'KD']);
      expect(lesson.view.line).toBe('extra');
      expect(marked(lesson)).toEqual(['KD']);
      pick(lesson, ['KD']);
      expect(lesson.view.line).toBe(`${step}-play`);
    }
    for (const c of [context('touch', false), context('keys', true), context('pad', false)]) {
      for (const line of ['pair', 'vice'] as const) expect(lessonWords(line, c)).toMatch(/two kings/);
      expect(lessonWords('pair-more', c)).toBe('And another king.');
    }
  });

  it('never calls three of a kind one card', () => {
    const lesson = at('vice');
    lesson.take();
    run(lesson, 1);
    deal(lesson, ['KC', 'KD', 'KH']);
    frame(lesson);
    pick(lesson, ['KH', 'KC', 'KD']);
    frame(lesson, { play: true });
    expect(lesson.view.line).toBe('vice-not');
  });

  it('says, half way through the gun\'s work, that touching costs a heart, and leaves both lines up to be read', () => {
    const ways: ((t: number) => Partial<FrameInput>)[] = [
      (t) => ({ moveX: Math.floor(t * 2) % 2 ? -1 : 1 }),
      (t) => ({ moveX: Math.floor(t / 1.5) % 2 ? -1 : 1 }),
      ...[1, 2, 3].flatMap((round) => [1, -1].map((turn) => (t: number) => {
        const a = (turn * t * 2 * Math.PI) / round;
        return { moveX: Math.cos(a), moveY: Math.sin(a) };
      })),
    ];
    for (const [x, y] of [[640, 400], [13, 13], [1267, 787], [640, 13], [13, 400]] as const) {
      for (const [n, way] of ways.entries()) {
        const what = `from ${x},${y}, way ${n}`;
        const lesson = new Lesson();
        Object.assign(lesson.world.player, { x, y });
        lesson.skip();
        until(lesson, () => alive(lesson)[0]?.state === 'windup');
        const heard: Partial<Record<Line, number>> = {};
        const listen = (): void => { if (lesson.view.line) heard[lesson.view.line] = (heard[lesson.view.line] ?? 0) + DT; };
        for (let i = 0; alive(lesson)[0]!.maxHp >= 999; i++) { frame(lesson, i < 20 ? { moveY: y < 400 ? 1 : -1 } : pace(i)); listen(); }
        let walked = 0;
        let shots = 0;
        let hits = 0;
        let half = 0;
        while (alive(lesson).length && walked < 20) {
          const events = frame(lesson, way(walked));
          listen();
          shots += events.filter((e) => e.t === 'shoot').length;
          hits += events.filter((e) => e.t === 'hit').length;
          walked += DT;
          if (!half && lesson.view.line === 'gun-near') half = walked;
        }
        expect(walked, what).toBeGreaterThan(5);
        expect(walked, what).toBeLessThan(7.5);
        // The last may still be in the air.
        expect(hits, what).toBeGreaterThanOrEqual(shots - 1);
        expect(half, what).toBeGreaterThan(1.5);
        expect(half, what).toBeLessThan(walked);
        // Nothing is left in the air to hang there once time stops.
        expect(lesson.world.shots.filter((b) => !b.dead), what).toHaveLength(0);
        for (let i = 0; lesson.view.line === 'gun-near' && i < 300; i++) { listen(); frame(lesson, pace(i)); }
        expect(heard.gun, what).toBeGreaterThanOrEqual(HOLD.gun - 2 * DT);
        expect(heard['gun-near'], what).toBeGreaterThanOrEqual(HOLD['gun-near'] - 2 * DT);
        expect(lesson.view.result, what).toBe('gun-done');
      }
    }
    expect(lessonWords('gun-near', context('keys', true))).toMatch(/touching.*heart/i);
  });

  it('puts what stands on the table level with the player or below, wherever there is room', () => {
    // Where the panel stands is above; room below ends at the table's edge.
    for (const [x, y] of [[640, 400], [13, 400], [1267, 400], [640, 13], [13, 13], [640, 500], [640, 787], [1267, 787]] as const) {
      for (const to of ['gun', 'pair', 'vice', 'flush'] as const) {
        const fresh = new Lesson();
        Object.assign(fresh.world.player, { x, y });
        while (fresh.step !== to) fresh.skip();
        if (to === 'vice') fresh.take();
        if (to === 'gun') {
          until(fresh, () => alive(fresh)[0]?.state === 'windup');
          until(fresh, () => alive(fresh)[0]!.maxHp < 999, (i) => (i < 12 ? { moveY: y < 400 ? 1 : -1 } : pace(i)));
        }
        run(fresh, 1.2, to === 'gun' ? pace : undefined);
        const q = fresh.world.player;
        // By the bottom wall the crowd has nowhere lower to go, and the player is low on the screen: far from the words.
        if (to === 'flush' && y > 600) continue;
        for (const e of alive(fresh)) {
          // The crowd is all about them, but not under the words.
          const above = to === 'flush' ? 100 : 30;
          expect(q.y - e.y, `${to} from ${x},${y}: ${e.kind} at ${Math.round(e.x)},${Math.round(e.y)}`).toBeLessThanOrEqual(above);
          expect(Math.hypot(e.x - q.x, e.y - q.y), `${to} from ${x},${y}`).toBeGreaterThan(60);
        }
      }
    }
  });

  it('promises no more damage at this table than lands: no lucky crits', () => {
    const lesson = played('flush');
    run(lesson, 1);
    pick(lesson, spadesIn(lesson).slice(0, 5));
    const preview = lesson.world.hand.preview!;
    expect(preview.critChance).toBe(0);
    const events = frame(lesson, { play: true });
    for (let i = 0; i < 30; i++) events.push(...frame(lesson));
    // The gun is silent here: every blow is the hand's.
    const hits = events.flatMap((e) => (e.t === 'hit' ? [e] : []));
    expect(hits.length).toBeGreaterThan(0);
    for (const hit of hits) expect([hit.crit, hit.damage <= preview.hit]).toEqual([false, true]);
  });

  it('praises what was just done on the last card, and leads into the real thing', () => {
    const done = lastCard(true);
    expect(done.warm).toBe('You cleared the whole table with one hand.');
    expect(done.lines).toHaveLength(3);
    expect(done.lines[2]).toMatch(/your soul back from the House/);
    // Nothing untrue is said to someone who skipped that.
    expect(lastCard(false).warm).not.toMatch(/cleared/);
    for (const line of [done.warm, lastCard(false).warm, ...done.lines]) {
      expect(line.split(' ').length, line).toBeLessThanOrEqual(13);
      expect(line).not.toMatch(/[\u2013\u2014]/);
    }
  });
});

describe('the words', () => {
  const lines = Object.keys({
    walk: 0, 'walk-here': 0, 'walk-done': 0, charge: 0, gun: 0, 'gun-done': 0, pair: 0, 'pair-more': 0, 'pair-play': 0,
    'pair-single': 0, 'pair-again': 0, 'pair-fly': 0, 'gun-near': 0, 'vice-again': 0, 'vice-not': 0, 'flush-again': 0, extra: 0, 'pair-done': 0, draw: 0, 'draw-done': 0, redraw: 0, vice: 0, 'vice-more': 0, 'vice-play': 0,
    'vice-single': 0, 'vice-done': 0, dash: 0, 'dash-done': 0, swap: 0, 'swap-press': 0, 'swap-walk': 0, 'swap-threw': 0,
    'swap-done': 0, flush: 0, 'flush-help': 0, 'flush-best': 0, 'flush-miss': 0, 'flush-done': 0, wrong: 0, hurt: 0, 'hurt-touch': 0,
  } satisfies Record<Line, 0>) as Line[];
  const all = [context('touch', false), context('touch', false, 'the table'), context('keys', true), context('keys', false),
    context('pad', false), context('pad', true)];
  const count = (line: Line, c: HintContext): number => lessonWords(line, c).split(/\s+/).length;

  it('are short, and hold no long dash, on every device', () => {
    for (const c of all) {
      for (const line of lines) {
        const said = lessonWords(line, c);
        expect(count(line, c), `${c.device} ${line}: ${said}`).toBeLessThanOrEqual(13);
        expect(said).not.toMatch(/[\u2013\u2014]|undefined/);
      }
    }
  });

  it('are given a slow reader\'s time where no act of theirs answers them', () => {
    for (const [line, held] of Object.entries(HOLD) as [Line, number][]) {
      const needs = 1 + Math.max(...all.map((c) => count(line, c))) / 2.5;
      expect(held, line).toBeGreaterThanOrEqual(needs - 1e-9);
      expect(held, `${line} drags`).toBeLessThanOrEqual(needs + 0.5);
    }
    for (const id of PLAYABLE) expect(Object.keys(HOLD)).toContain(`${id}-done`);
    // The last thing learned has nowhere to stay on: its beat is all it gets.
    expect(BEAT.flush!).toBeGreaterThanOrEqual(HOLD['flush-done']);
  });

  it('leave the hints what practice did not cover', () => {
    const all = Object.values(TAUGHT).flat();
    for (const key of ['boss', 'elite', 'foil', 'cooler', 'shield', 'best', 'phase']) expect(all).not.toContain(key);
  });
});

// ---------- Nothing is left behind ----------

const nothing = (): void => {};
const renderer: GameRenderer = {
  setWorld: nothing, frame: nothing, applySettings: nothing, resize: nothing,
  screenToWorld: (x, y) => ({ x, y }), worldToScreen: (x, y) => ({ x, y }),
};
const audio: GameAudio = { unlock: nothing, frame: nothing, ui: nothing, setScene: nothing, applySettings: nothing };

function memory(): Storage {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, v),
  };
}
const dump = (s: Storage): string => JSON.stringify(Array.from({ length: s.length }, (_, i) => [s.key(i), s.getItem(s.key(i)!)]).sort());
const open = (storage: Storage) => createController({
  stage: { addEventListener: nothing } as unknown as HTMLElement,
  renderer, audio, storage, randomSeed: () => 'SEED', today: () => '2030-01-02',
});
type Game = ReturnType<typeof open>;

function withSavedRun(): { storage: Storage; g: Game } {
  const storage = memory();
  const first = open(storage);
  first.startRun({ character: 'gunslinger', stake: 0, seed: 'kept' });
  first.chooseNode(first.run.value!.map.nodes.find((n) => n.row === 0)!.id);
  for (let i = 0; i < 5; i++) first.frame(0.05);
  return { storage, g: open(storage) };
}

/** Plays the lesson through the controller: every step skipped or left to run, with time passing. */
function through(g: Game, between: () => void = nothing): void {
  g.startPractice();
  for (let i = 0; i < STEPS.length; i++) {
    for (let f = 0; f < 40; f++) g.frame(0.05);
    between();
    if (g.sheet.value === 'vice') {
      g.takePracticeReward();
      for (let f = 0; f < 40; f++) g.frame(0.05);
      between();
    }
    g.skipStep();
  }
}

describe('nothing saved changes', () => {
  it('leaves storage byte for byte as it was, whichever way it is left', () => {
    const { storage, g } = withSavedRun();
    const before = dump(storage);
    through(g, () => expect(dump(storage)).toBe(before));
    g.sync('deadhand.run');
    g.setPaused(true);
    g.endPractice();
    expect(g.screen.value.id).toBe('title');
    expect(g.run.value).toBeNull();
    expect(g.practice.value).toBeNull();
    expect(g.hasSavedRun.value).toBe(true);
    expect(dump(storage)).toBe(before);

    // Closed half way: the next visit finds what was there.
    g.startPractice();
    for (let f = 0; f < 60; f++) g.frame(0.05);
    expect(dump(storage)).toBe(before);
    const again = open(storage);
    expect(again.hasSavedRun.value).toBe(true);
    expect(dump(storage)).toBe(before);
    again.continueRun();
    expect(again.screen.value.id).toBe('combat');
    expect(again.run.value!.seed).toBe('kept');
  });

  it('leaves an empty browser empty', () => {
    const storage = memory();
    const g = open(storage);
    const before = dump(storage);
    through(g);
    g.endPractice();
    expect(dump(storage)).toBe(before);
  });

  it('goes on to the run that was waiting, or starts a newcomer on their first one', () => {
    const { g } = withSavedRun();
    g.startPractice();
    g.endPractice(true);
    expect(g.screen.value.id).toBe('combat');
    expect(g.run.value!.seed).toBe('kept');
    const fresh = open(memory());
    fresh.startPractice();
    fresh.endPractice(true);
    expect(fresh.screen.value.id).toBe('map');
    expect(fresh.run.value).toMatchObject({ character: 'gunslinger', stake: 0, sidearm: 'peacemaker' });
    // Someone who has finished a run knows the words of the screen that chooses one.
    const storage = memory();
    storage.setItem('deadhand.meta', JSON.stringify({ version: 3, runs: 1, tutorialDone: true }));
    const veteran = open(storage);
    veteran.startPractice();
    veteran.endPractice(true);
    expect(veteran.screen.value.id).toBe('setup');
    expect(veteran.run.value).toBeNull();
  });

  it('takes no press for a part that has not been brought in', () => {
    const g = open(memory());
    g.startPractice();
    g.skipStep();
    g.skipStep();
    for (let f = 0; f < 60; f++) g.frame(0.05);
    const w = g.world!;
    const dealt = w.hand.cards.map(nameOf);
    expect([g.practice.value!.step, dealt.length]).toEqual(['pair', 8]);
    // Cards are in, "best" and sorting are not.
    g.bestHand();
    g.sortHand('suit');
    for (let f = 0; f < 4; f++) g.frame(0.05);
    expect(w.hand.selected).toEqual([]);
    expect(w.hand.cards.map(nameOf)).toEqual(dealt);
    g.toggleCard(w.hand.cards[0]!.id);
    for (let f = 0; f < 4; f++) g.frame(0.05);
    expect(w.hand.selected).toHaveLength(1);
  });
});
