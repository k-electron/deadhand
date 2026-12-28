// The practice table: its steps, that the deal always holds what a step needs, and that it leaves nothing behind.
import { describe, expect, it, vi } from 'vitest';
import type { GameAudio, GameRenderer } from '../src/game/contracts';
import { createController } from '../src/game/controller';
import type { FrameInput } from '../src/shared/types';
import { step } from '../src/sim/combat';
import { Lesson, STEPS, type StepId } from '../src/tutorial/lesson';
import { nameOf } from '../src/tutorial/table';
import { TAUGHT } from '../src/ui/tutorial/teach';
import { lessonWords } from '../src/ui/tutorial/words';
import type { HintContext } from '../src/ui/disclose';

vi.stubGlobal('window', { matchMedia: () => ({ matches: false }), addEventListener: () => {} });

const DT = 1 / 30;
const still = (): FrameInput => ({
  moveX: 0, moveY: 0, aimX: 0, aimY: 0, dash: false, toggle: [], best: false, clear: false, play: false, discard: false, sort: null,
});

/** One frame, as the controller runs it, and the deck is checked on every one: nothing arrives but by being drawn. */
function frame(lesson: Lesson, more: Partial<FrameInput> = {}): void {
  const w = lesson.world;
  const before = new Set(w.hand.cards.map((c) => c.id));
  const left = w.hand.draw.length;
  lesson.before();
  step(w, { ...still(), aimX: w.player.x, aimY: w.player.y - 100, ...more }, DT);
  const events = w.events;
  w.events = [];
  if (!lesson.sheet) lesson.after(events, DT);
  if (!lesson.sheet) expect(lesson.view.line, `silent on ${lesson.step}`).not.toBeNull();
  const drawn = events.flatMap((e) => (e.t === 'draw' ? [e.card.id] : []));
  for (const c of w.hand.cards) if (!before.has(c.id)) expect(drawn, `${nameOf(c)} appeared on ${lesson.step}`).toContain(c.id);
  // Only a deck mashed down to its last few has nothing to give in exchange for what it puts back.
  if (left > 5 && !events.some((e) => e.t === 'reshuffle')) expect(w.hand.draw.length, `left to draw on ${lesson.step}`).toBe(left - drawn.length);
}

function run(lesson: Lesson, seconds: number, more: (i: number) => Partial<FrameInput> = () => ({})): void {
  for (let i = 0; i < seconds / DT && !lesson.sheet; i++) frame(lesson, more(i));
}

const until = (lesson: Lesson, to: StepId, more: (i: number) => Partial<FrameInput> = () => ({}), seconds = 30): void => {
  for (let i = 0; i < seconds / DT && lesson.step !== to; i++) frame(lesson, more(i));
  expect(lesson.step).toBe(to);
};

/** Plays on until the step in hand is behind, whichever comes next. */
function past(lesson: Lesson, more: (i: number) => Partial<FrameInput> = () => ({}), seconds = 30): void {
  const from = lesson.step;
  for (let i = 0; i < seconds / DT && lesson.step === from; i++) frame(lesson, more(i));
  expect(lesson.step, `stuck on ${from}`).not.toBe(from);
}

/** Paces left and right, so that time moves and nobody gets far. */
const pace = (i: number): Partial<FrameInput> => ({ moveX: Math.floor(i / 12) % 2 ? -0.5 : 0.5 });

const kingsIn = (lesson: Lesson): string[] => lesson.world.hand.cards.filter((c) => c.rank === 13).map(nameOf).slice(0, 2);
const holds = (lesson: Lesson, names: string[]): boolean => names.every((n) => lesson.world.hand.cards.some((c) => nameOf(c) === n));

/** Walks until the cards are there, as the words ask. */
function gather(lesson: Lesson, ready: () => boolean): void {
  for (let i = 0; i < 15 / DT && !ready(); i++) frame(lesson, pace(i));
  expect(ready(), `cards for ${lesson.step}`).toBe(true);
}

const held = (lesson: Lesson, names: string[]): number[] =>
  lesson.world.hand.cards.map((c, i) => (names.includes(nameOf(c)) && !lesson.world.hand.selected.includes(c.id) ? i : -1)).filter((i) => i >= 0);

/** Picks the named cards and throws or discards them. */
function use(lesson: Lesson, names: string[], how: 'play' | 'discard'): void {
  run(lesson, 1.5, pace);
  frame(lesson, { toggle: held(lesson, names) });
  frame(lesson, { [how]: true });
}

function walkToRing(lesson: Lesson): void {
  const toward = (): Partial<FrameInput> => {
    const s = lesson.view.spot;
    const p = lesson.world.player;
    if (!s) return {};
    const d = Math.hypot(s.x - p.x, s.y - p.y) || 1;
    return { moveX: (s.x - p.x) / d, moveY: (s.y - p.y) / d };
  };
  for (let i = 0; i < 20 / DT && lesson.view.line !== 'walk-here' && lesson.step === 'walk'; i++) frame(lesson, toward());
  until(lesson, 'gun');
}

const DO: Record<Exclude<StepId, 'end'>, (l: Lesson) => void> = {
  walk: walkToRing,
  // Off the die's line first, then pace until the gun has broken it.
  gun: (l) => past(l, (i) => (i < 30 ? { moveY: -1 } : pace(i))),
  pair: (l) => { gather(l, () => kingsIn(l).length === 2); use(l, kingsIn(l), 'play'); past(l, pace); },
  draw: (l) => past(l, pace),
  flush: (l) => {
    const flush = ['QS', 'JS', '9S', '7S', '5S'];
    gather(l, () => holds(l, flush));
    use(l, flush, 'play');
    past(l, pace);
  },
  swap: (l) => {
    gather(l, () => holds(l, ['4H', '3D', '2C']) && kingsIn(l).length === 2);
    use(l, ['4H', '3D', '2C'], 'discard');
    past(l, pace);
  },
  dash: (l) => { frame(l, { dash: true }); past(l, undefined, 6); },
  vice: (l) => { l.take(); gather(l, () => kingsIn(l).length === 2); use(l, kingsIn(l), 'play'); past(l, pace); },
};

describe('the lesson', () => {
  it('is passed by doing each thing, in order, without a scratch', () => {
    const lesson = new Lesson();
    for (const id of STEPS.slice(0, -1) as Exclude<StepId, 'end'>[]) {
      expect(lesson.step).toBe(id);
      DO[id](lesson);
      expect(lesson.world.player.hp, id).toBeGreaterThanOrEqual(lesson.world.player.maxHp - 1);
    }
    expect(lesson.sheet).toBe('end');
    expect([...lesson.taught]).toEqual(STEPS.slice(0, -1));
  });

  it('waits for a player who does nothing, speaks up, and never hurts them for good', () => {
    const lesson = new Lesson();
    for (let i = 0; i < 1800; i++) frame(lesson);
    expect(lesson.step).toBe('walk');
    expect(lesson.view.nudge).toBe(2);
    expect(lesson.world.player.hp).toBe(lesson.world.player.maxHp);
  });

  it('holds the die\'s line where it was shown, so that walking off it works', () => {
    const lesson = new Lesson();
    lesson.skip();
    frame(lesson);
    const die = lesson.world.enemies.find((e) => e.kind === 'die' && !e.dead)!;
    expect(lesson.view.line).toBe('charge');
    const line = die.angle;
    for (let i = 0; i < 30 && die.state === 'windup'; i++) {
      frame(lesson, { moveY: -1 });
      expect(die.angle).toBe(line);
    }
    past(lesson, pace);
    expect(lesson.world.player.hp).toBe(lesson.world.player.maxHp);
  });

  it('says it was a body or a shot that hit, and shows the charge once more to whoever it hit', () => {
    const shot = new Lesson();
    for (let i = 0; i < 600 && shot.view.line !== 'hurt'; i++) frame(shot, { moveX: 0.8, moveY: -1 });
    expect(shot.view.line).toBe('hurt');

    const rammed = new Lesson();
    rammed.skip();
    let hits = 0;
    let was = rammed.world.player.hp;
    let said = false;
    // Standing in the lane, each time.
    for (let i = 0; i < 6000 && rammed.step === 'gun'; i++) {
      frame(rammed);
      if (rammed.world.player.hp < was) hits++;
      was = rammed.world.player.hp;
      said ||= rammed.view.line === 'hurt-touch';
    }
    expect(said).toBe(true);
    expect(hits).toBeGreaterThanOrEqual(1);
    expect(rammed.world.status).toBe('fighting');
    expect(rammed.taught.has('gun')).toBe(true);
  });

  it('never stands an enemy on the player, even in a corner', () => {
    const lesson = new Lesson();
    while (lesson.step !== 'draw') lesson.skip();
    Object.assign(lesson.world.player, { x: 20, y: 20 });
    lesson.skip();
    const p = lesson.world.player;
    const foes = lesson.world.enemies.filter((e) => !e.dead);
    expect(foes.length).toBeGreaterThan(2);
    for (const e of foes) expect(Math.hypot(e.x - p.x, e.y - p.y)).toBeGreaterThan(100);
  });

  it('carries the first dash through the ring, from anywhere, standing or walking', () => {
    const places: ([number, number] | null)[] = [null, [16, 16], [640, 16], [1264, 400], [1264, 784], [16, 400]];
    const ways = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, -0.7]] as const;
    for (const at of places) {
      for (const [moveX, moveY] of ways) {
        for (const walked of [0, 1.5]) {
          const lesson = new Lesson();
          while (lesson.step !== 'dash') lesson.skip();
          if (at) Object.assign(lesson.world.player, { x: at[0], y: at[1] });
          run(lesson, walked, () => ({ moveX, moveY }));
          const where = `at ${at ?? 'the middle'} going ${moveX},${moveY} after ${walked}s`;
          const ring = lesson.world.bullets.filter((b) => !b.dead);
          expect(ring.length, where).toBeGreaterThan(4);
          // The thumb lifted, or not: one press.
          frame(lesson, { dash: true, moveX, moveY });
          const c = ring.map((b) => ({ x: b.x, y: b.y }));
          run(lesson, 0.4);
          expect(lesson.view.line, where).toBe('dash-done');
          expect(lesson.world.player.hp, where).toBe(lesson.world.player.maxHp);
          // Full ring or what of it is on the table: the player ends up beyond the nearest of its shots.
          const p = lesson.world.player;
          if (!at) {
            const mid = { x: c.reduce((a, b) => a + b.x, 0) / c.length, y: c.reduce((a, b) => a + b.y, 0) / c.length };
            expect(Math.hypot(p.x - mid.x, p.y - mid.y), where).toBeGreaterThan(90);
          }
        }
      }
    }
  });

  it('cannot be left without standing still at the ring, and then says that time stopped', () => {
    const lesson = new Lesson();
    const spot = lesson.view.spot!;
    const p = lesson.world.player;
    // To and fro across the ring, never stopping.
    for (let i = 0; i < 600; i++) {
      const to = Math.floor(i / 30) % 2 ? { x: spot.x - 60, y: spot.y + 60 } : spot;
      const d = Math.hypot(to.x - p.x, to.y - p.y) || 1;
      frame(lesson, { moveX: (to.x - p.x) / d, moveY: (to.y - p.y) / d });
    }
    expect(lesson.step).toBe('walk');
    expect(['walk-here', 'hurt']).toContain(lesson.view.line);
    let said = 0;
    // Stands, reads, and walks on: the line stays.
    for (let i = 0; i < 40; i++) frame(lesson);
    for (let i = 0; i < 60 && lesson.step === 'walk'; i++) frame(lesson, pace(i));
    while (lesson.step === 'walk') { frame(lesson); said++; }
    expect(said * DT).toBeGreaterThan(0.5);
    expect(lesson.taught.has('walk')).toBe(true);
  });

  it('keeps the die where it can be seen once it has charged, and in reach of the gun', () => {
    const FAR = 260;
    // Walking on and on in wide circles either way round, without once turning back or standing.
    for (const [from, turn] of [[0, 1], [0, -1], [2, 1], [4, -1], [5, 1]] as const) {
      const lesson = new Lesson();
      lesson.skip();
      frame(lesson);
      // Off the line, then about until it has charged.
      for (let i = 0; i < 600 && lesson.view.line === 'charge'; i++) frame(lesson, i < 30 ? { moveY: -1 } : pace(i));
      expect(lesson.view.line).toBe('gun-dodged');
      for (let i = 0; i < 90 && lesson.step === 'gun' && lesson.view.line !== 'gun-done'; i++) {
        const a = from + (turn * i) / 18;
        frame(lesson, { moveX: Math.cos(a), moveY: Math.sin(a) });
        const die = lesson.world.enemies.find((e) => e.kind === 'die' && !e.dead);
        const p = lesson.world.player;
        if (die && i > 45) expect(Math.hypot(die.x - p.x, die.y - p.y), `circle ${from},${turn}`).toBeLessThan(FAR);
      }
      expect(lesson.taught.has('gun'), `circle ${from},${turn}`).toBe(true);
    }
  });

  it('can be skipped from end to end, each step setting itself up', () => {
    const lesson = new Lesson();
    for (let i = 0; i < STEPS.length - 1; i++) {
      run(lesson, 2, pace);
      expect(lesson.step).toBe(STEPS[i]);
      lesson.skip();
    }
    expect(lesson.step).toBe('end');
    expect(lesson.sheet).toBe('end');
    lesson.skip();
    expect(lesson.step).toBe('end');
    expect(lesson.taught.size).toBe(0);
  });

  it('counts a step done early and passes it by itself', () => {
    const lesson = new Lesson();
    until(lesson, 'walk');
    lesson.skip();
    lesson.skip();
    expect(lesson.step).toBe('pair');
    // A flush is possible only once the draws have come: throw it from a later step, then return.
    lesson.skip();
    until(lesson, 'flush', pace);
    DO.flush(lesson);
    expect(lesson.taught.has('flush')).toBe(true);

    const early = new Lesson();
    early.skip();
    early.skip();
    // Swapping before being asked to.
    use(early, ['4H', '3D', '2C'], 'discard');
    run(early, 3, pace);
    DO.pair(early);
    if (early.step === 'draw') DO.draw(early);
    DO.flush(early);
    expect(early.step).toBe('dash');
    expect(early.taught.has('swap')).toBe(true);
  });

  it('always has what the step needs in hand or next to be drawn, whatever is mashed', () => {
    const needs: Partial<Record<StepId, string[]>> = {
      flush: ['QS', 'JS', '9S', '7S', '5S'], swap: ['4H', '3D', '2C'],
    };
    /** What is wanted and not held, and whether walking would bring it. */
    const coming = (lesson: Lesson): boolean => {
      const h = lesson.world.hand;
      const short = (needs[lesson.step] ?? []).filter((n) => !h.cards.some((c) => nameOf(c) === n));
      const kings = lesson.step === 'pair' || lesson.step === 'vice' ? Math.max(0, 2 - kingsIn(lesson).length) : 0;
      const top = h.draw.slice(-(short.length + kings + 2));
      return short.every((n) => top.some((c) => nameOf(c) === n)) && top.filter((c) => c.rank === 13).length >= kings;
    };
    let seed = 7;
    const rand = (n: number): number => (seed = (seed * 48271) % 2147483647) % n;
    for (const from of ['pair', 'draw', 'flush', 'swap', 'dash', 'vice'] as const) {
      const lesson = new Lesson();
      while (lesson.step !== from) lesson.skip();
      if (from === 'vice') lesson.take();
      let move = { moveX: 0, moveY: 0 };
      for (let i = 0; i < 2400 && lesson.step === from; i++) {
        if (i % 20 === 0) move = { moveX: rand(3) - 1, moveY: rand(3) - 1 };
        frame(lesson, {
          ...move,
          toggle: rand(6) === 0 ? [rand(8)] : [],
          // The wanted hand is left alone, so that the step stays on the table.
          play: rand(25) === 0 && from !== 'flush', discard: rand(25) === 0 && from !== 'swap', dash: rand(40) === 0, best: false,
        });
        // Once the step is passed, or the hand it asked for is in the air, nothing more is owed to it.
        const asking = lesson.view.line !== null && lesson.view.line !== 'pair-fly';
        if (asking && !lesson.taught.has(lesson.step)) expect(coming(lesson), `${from} at frame ${i}`).toBe(true);
        expect(lesson.world.status).toBe('fighting');
        const ids = [...lesson.world.hand.cards, ...lesson.world.hand.draw, ...lesson.world.hand.discard,
          ...lesson.world.hand.returning.map((r) => r.card)].map((c) => c.id);
        expect(new Set(ids).size).toBe(ids.length);
      }
    }
  });

  it('can still be finished after a long spell of mashing', () => {
    let seed = 11;
    const rand = (n: number): number => (seed = (seed * 48271) % 2147483647) % n;
    const lesson = new Lesson();
    for (let i = 0; i < 6000 && !lesson.sheet; i++) {
      frame(lesson, {
        moveX: rand(3) - 1, moveY: rand(3) - 1, toggle: [rand(8)], play: rand(10) === 0, discard: rand(12) === 0, dash: rand(20) === 0,
      });
    }
    expect(lesson.world.status).toBe('fighting');
    for (let guard = 0; lesson.step !== 'end' && guard < STEPS.length; guard++) DO[lesson.step as Exclude<StepId, 'end'>](lesson);
    expect(lesson.step).toBe('end');
  });

  it('plays the same way twice', () => {
    const play = (): string => {
      const lesson = new Lesson();
      walkToRing(lesson);
      DO.gun(lesson);
      DO.pair(lesson);
      const w = lesson.world;
      return JSON.stringify([w.player.x, w.player.y, w.hand.cards, w.realTime]);
    };
    expect(play()).toBe(play());
  });
});

describe('the words', () => {
  const lines = ['walk', 'walk-stop', 'walk-here', 'walk-done', 'charge', 'gun', 'gun-dodged', 'gun-done', 'pair', 'pair-more',
    'pair-play', 'pair-single', 'pair-fly', 'pair-done', 'draw', 'draw-done', 'redraw', 'flush', 'flush-more', 'flush-play',
    'flush-done', 'swap', 'swap-more', 'swap-press', 'swap-walk', 'swap-done', 'dash', 'dash-done', 'vice', 'vice-more', 'vice-play',
    'vice-single', 'vice-done', 'hurt', 'hurt-touch'] as const;
  const hands: [HintContext['device'], boolean][] = [['touch', false], ['keys', true], ['keys', false], ['pad', false]];

  it('are short, and hold no long dash, on every device', () => {
    for (const [device, mouse] of hands) {
      const context: HintContext = {
        character: 'gunslinger', held: 8, device, mouse, drag: 'on the left',
        move: device === 'pad' ? 'the left stick' : 'WASD', prev: 'LB', next: 'RB', toggle: 'A', best: 'X', play: 'RT', dash: 'Space',
      };
      for (const line of lines) {
        const said = lessonWords(line, context);
        expect(said.split(/\s+/).length, `${device} ${line}: ${said}`).toBeLessThanOrEqual(13);
        expect(said).not.toMatch(/[\u2013\u2014]|undefined/);
      }
    }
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

  it('goes on to the run that was waiting, or to the choice of a new one', () => {
    const { g } = withSavedRun();
    g.startPractice();
    g.endPractice(true);
    expect(g.screen.value.id).toBe('combat');
    expect(g.run.value!.seed).toBe('kept');
    const fresh = open(memory());
    fresh.startPractice();
    fresh.endPractice(true);
    expect(fresh.screen.value.id).toBe('setup');
    expect(fresh.run.value).toBeNull();
  });
});
