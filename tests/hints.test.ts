// The newcomer's hints: said when they help, gone by themselves, and never to someone who already does the thing.
import { READABLE, ReadClock, shownShare, type Rect } from '../src/ui/hints/seen';
import { describe, expect, it } from 'vitest';
import { BRIEF, HAND_DOES, hintMode, lessonText, suitsOf, TEACH_RUNS, type HintContext } from '../src/ui/disclose';
import { PAD_WAVE } from '../src/ui/hints/tap';
import { preset } from '../src/game/bindings';
import { HAND_ORDER } from '../src/sim/hands';
import { Coach, LESSONS, LIMITS, noDeeds, readTime, type Deeds, type Facts, type Memory, type Shown } from '../src/ui/hints/rules';
import { screenKeys, type ScreenFacts } from '../src/ui/hints/screen-rules';
import { pairOf } from '../src/ui/hints/facts';

const memory = (seed: string[] = []): Memory & { keys: Set<string> } => {
  const keys = new Set(seed);
  return { keys, has: (k) => keys.has(k), add: (k) => void keys.add(k) };
};
const facts = (patch: Partial<Facts> = {}): Facts => ({
  dt: 0.1, stride: 0, room: 'r1', run: 'seed', act: 1, cleared: 0, character: 'gunslinger', moving: false,
  cards: 8, full: true, stalled: false, frozen: false, best: { type: 'pair', at: [1, 4] }, highest: 2, pair: [1, 4],
  picked: [], pickedType: null, foils: [], discards: 4, dashes: 2, hp: 6, maxHp: 6,
  crowd: 0, threat: false, danger: false, shill: null, elite: null, cooler: null, boss: null, foes: {}, ...patch,
});
const deeds = (patch: Partial<Deeds> = {}): Deeds => ({ ...noDeeds(), ...patch });

/** Ticks `seconds` of the same moment; returns what is up at the end. */
function wait(coach: Coach, seconds: number, patch: Partial<Facts> = {}, covered = false): Shown | null {
  let shown: Shown | null = null;
  for (let i = 0; i < Math.round(seconds / 0.1); i++) shown = coach.tick(facts(patch), noDeeds(), covered);
  return shown;
}
const act = (coach: Coach, d: Partial<Deeds>, patch: Partial<Facts> = {}): Shown | null => coach.tick(facts(patch), deeds(d));
const make = (seed: string[] = []): { coach: Coach; mem: ReturnType<typeof memory> } => {
  const mem = memory(seed);
  return { coach: new Coach(mem, () => 10), mem };
};
const BASICS = ['x:move', 'x:pick', 'x:play'];

describe('the first steps', () => {
  it('asks for a step only of someone who has not taken one, then a pair, then the throw', () => {
    const { coach, mem } = make();
    expect(wait(coach, 1)).toBeNull();
    expect(wait(coach, 1)?.key).toBe('move');
    act(coach, {}, { moving: true, stride: 0.7 });
    expect(mem.has('x:move')).toBe(true);
    const pick = wait(coach, 5);
    expect(pick?.key).toBe('pick');
    expect(pick?.marks.cards).toEqual([1, 4]);
    expect(wait(coach, 5, { picked: [1, 4], pickedType: 'pair' })?.key).toBe('play');
    act(coach, { played: ['pair'] });
    expect(mem.has('x:play')).toBe(true);
    expect(wait(coach, 1)).toBeNull();
  });

  it('says nothing to someone who does each thing straight away', () => {
    const { coach } = make();
    wait(coach, 0.4);
    act(coach, {}, { moving: true, stride: 0.8 });
    wait(coach, 1.5);
    wait(coach, 1, { picked: [1, 4], pickedType: 'pair' });
    act(coach, { played: ['pair'] });
    wait(coach, 30, { moving: true });
    expect(coach.log).toEqual([]);
  });

  it('gives up on a line nobody acts on', () => {
    const { coach, mem } = make();
    expect(wait(coach, LIMITS.mostBasic + 3)).not.toMatchObject({ key: 'move' });
    expect(mem.has('x:move')).toBe(true);
    expect(coach.log[0]).toMatchObject({ key: 'move', left: 'read' });
  });
});

describe('read or not read', () => {
  it('lets a line cut short come back once, and no more', () => {
    const { coach, mem } = make();
    wait(coach, 2);
    coach.dismiss();
    expect(mem.has('1:move')).toBe(true);
    expect(mem.has('x:move')).toBe(false);
    expect(wait(coach, 3, { room: 'r2' })?.key).toBe('move');
    coach.dismiss();
    expect(mem.has('x:move')).toBe(true);
    expect(wait(coach, 3, { room: 'r3' })?.key).not.toBe('move');
  });

  it('retires a line that was up long enough to read', () => {
    const { coach, mem } = make();
    wait(coach, 1.6 + readTime(10));
    coach.leave();
    expect(mem.has('x:move')).toBe(true);
  });

  it('does not count time spent hidden behind a bullet', () => {
    const { coach, mem } = make();
    wait(coach, 2);
    wait(coach, 6, {}, true);
    coach.leave();
    expect(mem.has('x:move')).toBe(false);
  });

  it('stands still while the game does', () => {
    const { coach } = make();
    wait(coach, 2);
    wait(coach, 60, { dt: 0 });
    coach.leave();
    expect(coach.log[0]!.seconds).toBeLessThan(1);
  });
});

describe('gentle limits', () => {
  it('leaves a quiet stretch between two hints and gives a room only a few', () => {
    const { coach } = make(BASICS);
    const busy = { elite: 1, boss: 2, hp: 2, shill: 3, foils: [0], cleared: 3 };
    const starts: number[] = [];
    let was: string | null = null;
    for (let t = 0; t < 1200; t++) {
      const key = coach.tick(facts(busy), noDeeds())?.key ?? null;
      if (key && key !== was) starts.push(t / 10);
      was = key;
    }
    expect(starts.length).toBe(LIMITS.perRoom);
    const gaps = coach.log.slice(1).map((e, i) => e.at - (coach.log[i]!.at + coach.log[i]!.seconds));
    for (const gap of gaps) expect(gap).toBeGreaterThanOrEqual(LIMITS.quiet - 0.2);
  });

  it('starts nothing new in the worst seconds, except what would save the player', () => {
    const { coach } = make(BASICS);
    act(coach, { hurt: ['die'] });
    expect(wait(coach, 5, { elite: 1, danger: true })).toBeNull();
    expect(wait(coach, 1, { threat: true, danger: true })?.key).toBe('dash');
  });

  it('speaks only in the first act, but for what is first met later', () => {
    const { coach } = make(BASICS);
    expect(wait(coach, 10, { act: 2, elite: 1, boss: 1 })).toBeNull();
    expect(wait(coach, 5, { act: 2, shill: 7 })?.key).toBe('shield');
  });
});

describe('because of what is happening', () => {
  it('names what has hurt twice, under the one that did it', () => {
    const { coach } = make([...BASICS, 'x:dash']);
    act(coach, { hurt: ['die'] });
    expect(wait(coach, 4)).toBeNull();
    act(coach, { hurt: ['die'] });
    expect(wait(coach, 4, { foes: { die: 9 } })).toEqual({ key: 'hit:die', marks: { foe: 9 } });
  });

  it('speaks of dash only to someone hurt who has not used it', () => {
    const never = make(BASICS);
    expect(wait(never.coach, 3, { threat: true })).toBeNull();
    const does = make(BASICS);
    act(does.coach, { dashed: true, hurt: ['die'] });
    expect(wait(does.coach, 5, { threat: true })).toBeNull();
  });

  it('points at the pair of someone who only throws single cards', () => {
    const { coach } = make(BASICS);
    act(coach, { played: ['high'] });
    act(coach, { played: ['high'] });
    expect(wait(coach, 4)?.key).toBe('match');
    act(coach, { played: ['pair'] });
    expect(wait(coach, 1)).toBeNull();
  });

  it('shows discard for a full hand with nothing in it, and not to someone who has discarded', () => {
    const dead = { best: { type: 'high' as const, at: [2] } };
    const never = make(BASICS);
    expect(wait(never.coach, 6, dead)).toMatchObject({ key: 'discard', marks: { parts: ['discard'] } });
    const does = make(BASICS);
    act(does.coach, { discarded: true });
    expect(wait(does.coach, 20, dead)).toBeNull();
  });

  it('shows discard for a full hand with only a pair once the first room is won', () => {
    expect(wait(make([...BASICS, 'x:match']).coach, 5, { cleared: 1 })?.key).toBe('discard');
    expect(wait(make([...BASICS, 'x:match']).coach, 5, { cleared: 0 })?.key).not.toBe('discard');
  });

  it('does not tell someone holding a picked pair to discard it', () => {
    const at = { best: { type: 'high' as const, at: [2] } };
    const { coach } = make(BASICS);
    expect(wait(coach, 6, at)?.key).toBe('discard');
    expect(wait(coach, 1, { ...at, picked: [2], pickedType: 'high' })?.key).toBe('discard-picked');
    expect(wait(coach, 6, { ...at, picked: [1, 4], pickedType: 'pair' })?.key).not.toBe('discard-picked');
  });

  it('tells someone hoarding cards in a crowd to throw them', () => {
    const { coach } = make(BASICS);
    expect(wait(coach, 12, { crowd: 6, danger: true })?.key).toBe('throw');
    act(coach, { played: ['pair'] }, { crowd: 6 });
    expect(wait(coach, 30, { crowd: 6 })).toBeNull();
  });

  it('outlines a pair when it speaks of one, though a straight is the better hand', () => {
    const cards = [5, 4, 7, 6, 9, 5, 8].map((rank) => ({ rank: rank as 5 }));
    expect(pairOf(cards)).toEqual([0, 5]);
    expect(pairOf(cards.slice(1, 5))).toBeNull();
    const { coach } = make(['x:move']);
    expect(wait(coach, 6, { best: { type: 'straight', at: [1, 0, 3, 2, 6] }, pair: [0, 5] })?.marks.cards).toEqual([0, 5]);
  });
});

describe('a line between fights', () => {
  const window390: Rect = { left: 0, top: 0, right: 390, bottom: 844 };
  const at = (top: number): Rect => ({ left: 20, top, right: 370, bottom: top + 40 });

  it('is not on screen below the fold, half cut by a scrolling box, or with no size', () => {
    expect(shownShare(at(100), [window390])).toBe(1);
    expect(shownShare(at(1311), [window390])).toBe(0);
    expect(shownShare(at(824), [window390])).toBe(0.5);
    expect(shownShare(at(100), [window390, { left: 0, top: 0, right: 390, bottom: 120 }])).toBeLessThan(READABLE);
    expect(shownShare({ left: 0, top: 0, right: 0, bottom: 0 }, [window390])).toBe(0);
  });

  it('counts only the seconds it could be read', () => {
    const clock = new ReadClock();
    for (let now = 0; now <= 5000; now += 200) clock.tick(now, false);
    expect(clock.seconds).toBe(0);
    clock.tick(6000, true);
    clock.tick(8000, true);
    expect(clock.seconds).toBeCloseTo(2);
    clock.tick(9000, false);
    clock.tick(20000, true);
    clock.tick(21000, true);
    expect(clock.seconds).toBeCloseTo(3);
  });
});

describe('the words', () => {
  const context = (device: HintContext['device']): HintContext => ({
    character: 'gunslinger', held: 8, device, drag: 'on the left', move: 'WASD', prev: 'LB', next: 'RB', toggle: 'A', best: 'E', play: 'F', dash: 'Space', mouse: true,
  });
  const keys = [
    ...LESSONS.map((l) => l.id).filter((id) => !['who', 'hit', 'phase'].includes(id)),
    'pick-high', 'discard-picked', 'phase', 'phase-heal', 'who-undertaker', 'who-heiress',
    ...['chip', 'die', 'croupier', 'cherry', 'bouncer', 'shark', 'roulette', 'cutpurse', 'shill', 'collector', 'ante', 'cooler', 'usher', 'pitboss', 'boss', 'blast', 'shot'].map((k) => `hit:${k}`),
    'map-elite', 'map-hurt', 'shop', 'cut', 'rest', 'rest-hurt', 'event', 'death',
  ];

  it('is one short line for every hint on every device', () => {
    for (const device of ['touch', 'keys', 'pad'] as const) for (const key of keys) {
      const n = lessonText(key, context(device)).split(/\s+/).filter(Boolean).length;
      expect(n, `${key} on ${device}: ${lessonText(key, context(device))}`).toBeGreaterThanOrEqual(6);
      expect(n, `${key} on ${device}`).toBeLessThanOrEqual(14);
    }
  });

  it('keeps the screen explanations as short', () => {
    for (const [id, line] of Object.entries(BRIEF)) {
      expect(line.split(/\s+/).length, id).toBeGreaterThanOrEqual(6);
      expect(line.split(/\s+/).length, id).toBeLessThanOrEqual(14);
    }
  });

  it('names no key or click to a finger', () => {
    for (const key of keys) expect(lessonText(key, context('touch')), key).not.toMatch(/\b([Cc]lick|[Pp]ress|WASD|Space)\b/);
  });
});

describe('who is coached', () => {
  it('coaches a newcomer for their first few runs and nobody who arrived with runs behind them', () => {
    expect(hintMode(true, 0, 0)).toBe('teach');
    expect(hintMode(true, 0, TEACH_RUNS - 1)).toBe('teach');
    expect(hintMode(true, 0, TEACH_RUNS)).toBe('veteran');
    expect(hintMode(true, -1, 1)).toBe('veteran');
    expect(hintMode(true, 57, 57)).toBe('teach');
    expect(hintMode(false, 0, 0)).toBe('off');
    expect(hintMode(false, -1, 9)).toBe('off');
  });

  it('offers a screen only the line that fits it', () => {
    const at: ScreenFacts = { act: 1, cleared: 1, hp: 6, maxHp: 6, eliteNext: false, restNext: false, foilOffered: false, canBuy: false, lost: false };
    expect(screenKeys('map', at)).toEqual([]);
    expect(screenKeys('map', { ...at, eliteNext: true })).toEqual(['map-elite']);
    expect(screenKeys('map', { ...at, hp: 2, restNext: true })).toEqual(['map-hurt']);
    expect(screenKeys('shop', at)).toEqual([]);
    expect(screenKeys('shop', { ...at, canBuy: true })[0]).toBe('shop');
    expect(screenKeys('end', at)).toEqual([]);
    expect(screenKeys('end', { ...at, lost: true })).toEqual(['death']);
    expect(screenKeys('shop', { ...at, canBuy: true, act: 2 })).toEqual([]);
  });
});

describe('the reference and the labels', () => {
  it('says what every hand does, and names each suit once', () => {
    for (const type of HAND_ORDER) expect(HAND_DOES[type], type).toMatch(/\w/);
    expect(suitsOf([{ suit: 'C' }, { suit: 'H' }, { suit: 'C' }])).toEqual(['H', 'C']);
  });

  it('teaches no poker: no line says what a card or a hand is, or which beats which', () => {
    const c: HintContext = { character: 'gunslinger', held: 8, device: 'touch', drag: 'on the left', move: 'WASD', prev: 'LB', next: 'RB', toggle: 'A', best: 'E', play: 'F', dash: 'Space', mouse: true };
    const lines = [...LESSONS.map((l) => lessonText(l.id, c)), lessonText('pick-high', c), ...Object.values(BRIEF)];
    for (const line of lines) expect(line).not.toMatch(/make a pair|is a (pair|flush|straight)|rarer|highest card|in a row|of one suit|which wins/i);
  });

  it('gives a ring to draw whenever the words say one is circled', () => {
    for (const [patch, key] of [[{ elite: 4 }, 'elite'], [{ shill: 5 }, 'shield'], [{ cooler: 6, frozen: true }, 'cooler']] as const) {
      const { coach } = make(BASICS);
      const shown = wait(coach, 4, patch);
      expect(shown?.key).toBe(key);
      expect(shown?.marks.foe).toBeTypeOf('number');
    }
  });

  it('leaves the button a pad waves with free under the usual bindings', () => {
    expect(Object.values(preset('both').pad).some((b) => b.includes(PAD_WAVE))).toBe(false);
  });
});
