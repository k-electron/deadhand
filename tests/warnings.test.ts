/**
 * Every warning against what the sim then does. The attack runs in the real combat world; the warning is read back off
 * the sprites the renderer would draw, so neither side is restated here and a change to either one alone fails.
 */
import { Sprite, Texture } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Telegraphs } from '../src/render/telegraphs';
import { C } from '../src/render/palette';
import { loadMeta } from '../src/run/save';
import { newRun } from '../src/run/run';
import { bossFor } from '../src/sim/bosses';
import { api, createWorld, step } from '../src/sim/combat';
import { BOSS } from '../src/sim/enemyConfig';
import type { BossKind, Bullet, Enemy, EnemyKind, FrameInput, RunState, Vec, World } from '../src/shared/types';

const DT = 1 / 60;
const TAU = Math.PI * 2;

// ---------- Reading the warning ----------

const textures = new Map<string, Texture>();
const atlas = (key: string): Texture => {
  let t = textures.get(key);
  if (!t) textures.set(key, (t = new Texture({ source: Texture.WHITE.source, label: key })));
  return t;
};

interface Stamp { key: string; x: number; y: number; angle: number; len: number; width: number; r: number; tint: number }

function read(t: Telegraphs): Stamp[] {
  return [t.ground, t.status, t.top].flatMap((layer) =>
    layer.root.children.filter((s): s is Sprite => s instanceof Sprite && s.visible).map((s) => ({
      key: s.texture.label!, x: s.x, y: s.y, angle: s.rotation, len: s.scale.x * 8, width: s.scale.y * 8, r: s.scale.x * 64, tint: s.tint,
    })));
}

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const near = (a: number, b: number, tol = 0.02): boolean => Math.abs(wrap(a - b)) < tol;
const SHOT_TINTS: readonly number[] = [C.red, C.redLight, C.gold];

/** Bearings marked out from a point: strokes that lie along the line from it. */
function marked(warning: readonly Stamp[], from: Vec, tints: readonly number[] = SHOT_TINTS): number[] {
  const out: number[] = [];
  for (const s of warning) {
    if (s.key !== 'px.white' || !tints.includes(s.tint)) continue;
    const dx = s.x - from.x, dy = s.y - from.y;
    const along = dx * Math.cos(s.angle) + dy * Math.sin(s.angle);
    const off = Math.abs(dx * Math.sin(s.angle) - dy * Math.cos(s.angle));
    if (along >= 0 && along < 140 && off < 1.5 && !out.some((a) => near(a, s.angle, 0.004))) out.push(s.angle);
  }
  return out;
}

/** The two lists of bearings that do not match each other. Empty lists mean the warning was true. */
function compare(warned: readonly number[], fired: readonly number[]): { unwarned: number[]; empty: number[] } {
  const deg = (a: number): number => Math.round((wrap(a) * 180) / Math.PI);
  return {
    unwarned: fired.filter((f) => !warned.some((a) => near(a, f))).map(deg),
    empty: warned.filter((a) => !fired.some((f) => near(a, f))).map(deg),
  };
}
const TRUE = { unwarned: [], empty: [] };

// ---------- Running the sim ----------

const nothing = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
const fresh = (seed: string): RunState => {
  const run = newRun({ character: 'gunslinger', stake: 0, seed, daily: false, meta: loadMeta(nothing as never) });
  // The first boss's gentle game has fewer attacks to warn of.
  delete run.green;
  return run;
};

interface Fired { x: number; y: number; angle: number; speed: number; r: number; kind: Bullet['kind']; own: Bullet }

/** Everything the sim throws from here on, as it leaves. */
function watchShots(): Fired[] {
  const shots: Fired[] = [];
  const spawn = api.spawnBullet.bind(api);
  vi.spyOn(api, 'spawnBullet').mockImplementation((w, b) => {
    const own = spawn(w, b);
    shots.push({ x: b.x, y: b.y, angle: b.angle, speed: b.speed, r: own.r, kind: own.kind, own });
    return own;
  });
  return shots;
}
afterEach(() => vi.restoreAllMocks());

const idle = (w: World): FrameInput => ({
  moveX: 0, moveY: 0, aimX: w.player.x, aimY: w.player.y - 100, dash: false, toggle: [], best: false, clear: false, play: false, discard: false, sort: null,
});
/** The player stands where put, unhurt, with time at full speed. */
function hold(w: World, at: Vec): void {
  Object.assign(w.player, { x: at.x, y: at.y, vx: 0, vy: 0, hp: w.player.maxHp, invuln: 1 });
  w.burst = 1;
}
const SPOTS: readonly Vec[] = [{ x: 640, y: 620 }, { x: 330, y: 430 }, { x: 900, y: 250 }, { x: 420, y: 180 }, { x: 980, y: 590 }];

interface Attack {
  name: string;
  /** The boss as the attack left it: position and heading when the warning last showed. */
  from: Vec & { angle: number; r: number };
  warning: Stamp[];
  /** Everything this boss threw while the attack ran, and the step each came on. */
  shots: (Fired & { step: number })[];
  /** Where it came to rest, for attacks that move it. */
  end: Vec;
  /** The warning drawn on each step after the windup. */
  during: Stamp[][];
  phase: number;
}

function bossWorld(kind: BossKind, n: number): World {
  for (let i = 0; ; i++) {
    const run = fresh(`warn-${kind}-${n}-${i}`);
    run.act = kind === 'dealer' || kind === 'pilot' ? 1 : kind === 'snakeEyes' || kind === 'bookmaker' ? 2 : 3;
    if (kind === 'founder') run.beyond = { mode: 'upstairs', floor: 0, choosing: false, counted: { rooms: 0, kills: 0, flushes: 0, clean: 0, dealer: 0, contracts: 0 } };
    if (bossFor(run) === kind) {
      const w = createWorld(run, { id: 999, row: 6, col: 0, kind: 'boss', next: [] });
      w.obstacles = [];
      return w;
    }
  }
}

/** Fights one boss in one phase and collects each attack it makes, with the warning that went before. */
function attacks(kind: BossKind, phase: 0 | 1 | 2, seed: number): Attack[] {
  const w = bossWorld(kind, seed);
  const shots = watchShots();
  const views = new Map<number, Telegraphs>();
  const open = new Map<number, Attack>();
  const last = new Map<number, { warning: Stamp[]; from: Attack['from']; name: string }>();
  const names = new Map<number, string>();
  const done: Attack[] = [];
  const states = new Map<number, string>();
  let spot = 0;
  let moved = false;
  for (let f = 0; f < 60 * 150; f++) {
    for (const e of w.enemies) if (!e.boss) e.dead = true;
    const bosses = w.enemies.filter((e) => e.boss && !e.dead);
    for (const e of bosses) e.hp = e.maxHp * [1, 0.6, 0.25][phase]!;
    if (kind === 'snakeEyes' && phase === 2 && bosses.length === 2) bosses[1]!.dead = true;
    // Two dice can stand on one spot, and then nothing says which of them threw what.
    const still = bosses.every((e) => e.state !== 'fire' && e.state !== 'dash');
    if (still && bosses.length === 2 && Math.hypot(bosses[0]!.x - bosses[1]!.x, bosses[0]!.y - bosses[1]!.y) < 40) bosses[1]!.x += bosses[1]!.x > 640 ? -120 : 120;
    const winding = bosses.filter((e) => e.state === 'windup');
    // A sidestep in the last moment, after the boss has stopped following.
    // Not while anything is in the air: an attack that goes on follows the player, as it says it will.
    if (!moved && still && winding.some((e) => e.stateT < 0.12)) {
      moved = true;
      spot++;
    } else if (!winding.length) moved = false;
    hold(w, SPOTS[spot % SPOTS.length]!);

    const before = shots.length;
    w.events.length = 0;
    step(w, idle(w), DT);
    // Names are raised in the order the bosses take them up, which is their order on the table.
    const raised = w.events.flatMap((ev) => (ev.t === 'telegraph' && ev.kind.includes(':') ? [ev] : []));
    const began = w.enemies.filter((e) => e.boss && !e.dead && e.state === 'windup' && states.get(e.id) !== 'windup');
    for (const e of w.enemies) states.set(e.id, e.state);
    for (const e of w.enemies) {
      if (!e.boss || e.dead) continue;
      let view = views.get(e.id);
      if (!view) views.set(e.id, (view = new Telegraphs(atlas)));
      const own = raised[began.indexOf(e)];
      if (own) names.set(e.id, own.kind);
      for (const ev of w.events) {
        if (ev.t === 'telegraph' && (!ev.kind.includes(':') || ev === own)) view.event(ev, { ...w, enemies: [e] });
      }
      view.update({ ...w, enemies: [e] });
      const drawn = read(view);
      let attack = open.get(e.id);
      const take = (a: Attack): void => {
        // The ring at the end of a charge leaves on the step the state changes.
        for (const s of shots.slice(before)) {
          const loose = bosses.length === 1 && /dash|finish|current|heats|dealt|interest|wall|grid/.test(a.name);
          if (loose || Math.hypot(s.x - e.x, s.y - e.y) < 1) a.shots.push({ ...s, step: f });
        }
        a.end = { x: e.x, y: e.y };
      };
      if (e.state === 'windup') {
        if (attack) take(attack);
        if (attack) done.push(attack);
        open.delete(e.id);
        last.set(e.id, { warning: drawn, from: { x: e.x, y: e.y, angle: e.angle, r: e.r }, name: names.get(e.id)! });
        continue;
      }
      const warned = last.get(e.id);
      if (!attack && warned && (e.state === 'fire' || e.state === 'dash')) {
        open.set(e.id, (attack = { ...warned, shots: [], end: { x: e.x, y: e.y }, during: [], phase }));
        last.delete(e.id);
      }
      if (!attack) continue;
      take(attack);
      attack.during.push(drawn);
      if (e.state !== 'fire' && e.state !== 'dash') {
        done.push(attack);
        open.delete(e.id);
      }
    }
  }
  vi.restoreAllMocks();
  return done;
}

/** The shots of the first volley: all that left on the first step that threw any from the boss itself. */
function opening(a: Attack): Attack['shots'] {
  const own = a.shots.filter((s) => Math.hypot(s.x - a.from.x, s.y - a.from.y) < 1);
  return own.filter((s) => s.step === own[0]?.step);
}

// ---------- What each attack has to satisfy ----------

/** Every bearing of the first volley is marked, and every marked bearing has a shot down it. */
function firstVolley(a: Attack): void {
  expect(opening(a).length, a.name).toBeGreaterThan(0);
  expect(compare(marked(a.warning, a.from), opening(a).map((s) => s.angle)), `${a.name} phase ${a.phase}`).toEqual(TRUE);
}

/** A stream or a sweep: each run of shot starts and ends on a marked bearing, and nothing is marked that never comes. */
function sweep(a: Attack, groups: (s: Fired) => string): void {
  const warned = marked(a.warning, a.from);
  const all = a.shots.map((s) => s.angle);
  expect(compare(warned, all).empty, `${a.name}: marked with nothing coming`).toEqual([]);
  const mid = opening(a).reduce((sum, s) => sum + wrap(s.angle - a.from.angle), 0) / opening(a).length + a.from.angle;
  const runs = new Map<string, number[]>();
  for (const s of a.shots) runs.set(groups(s), [...(runs.get(groups(s)) ?? []), s.angle]);
  for (const [key, run] of runs) {
    // Unwrapped step by step, so a sweep through half a turn or more keeps its ends.
    let at = wrap(run[0]! - mid);
    const path = run.map((r) => (at += wrap(r - mid - at)));
    for (const end of [Math.min(...path), Math.max(...path)]) {
      expect(warned.some((b) => near(b, mid + end)), `${a.name}: ${key} reaches ${Math.round((end * 180) / Math.PI)} deg off centre`).toBe(true);
    }
  }
}

function charge(a: Attack): void {
  const cos = Math.cos(a.from.angle), sin = Math.sin(a.from.angle);
  const lanes = a.warning.filter((s) => s.key === 'px.white' && s.width > a.from.r);
  expect(lanes.length, a.name).toBeGreaterThan(0);
  // The far end of the last stretch of lane, less the body that leads it.
  const tips = lanes.map((s) => ({ x: s.x + Math.cos(s.angle) * (s.len - a.from.r), y: s.y + Math.sin(s.angle) * (s.len - a.from.r) }));
  const off = Math.min(...tips.map((t) => Math.hypot(t.x - a.end.x, t.y - a.end.y)));
  const gone = (a.end.x - a.from.x) * cos + (a.end.y - a.from.y) * sin;
  expect(off, `${a.name}: lane ends ${Math.round(off)}px from where it lands (${Math.round(gone)}px on)`).toBeLessThan(a.from.r * 0.5 + 12);
  const ring = a.shots.filter((s) => Math.hypot(s.x - a.end.x, s.y - a.end.y) < 12);
  expect(ring.length, a.name).toBeGreaterThan(0);
  const landing = tips.find((t) => Math.hypot(t.x - a.end.x, t.y - a.end.y) === off)!;
  expect(compare(marked(a.warning, landing), ring.map((s) => s.angle)), `${a.name}: ring on landing`).toEqual(TRUE);
}

function walls(a: Attack): void {
  const first = a.shots.filter((s) => s.kind === 'shard');
  expect(first.length, a.name).toBeGreaterThan(0);
  const wall = first.filter((s) => s.step === first[0]!.step);
  const upright = wall.every((s) => s.x === wall[0]!.x);
  const edge = upright ? wall[0]!.x : wall[0]!.y;
  const bar = a.warning.filter((s) => s.key === 'px.white' && s.width > 20 && s.tint === C.red && Math.abs((upright ? s.x : s.y) - edge) < 20 && near(s.angle, upright ? Math.PI / 2 : 0));
  expect(bar.length, `${a.name}: no mark on the edge the wall comes from (${upright ? 'x' : 'y'}=${edge})`).toBeGreaterThan(0);
}

function dealt(a: Attack): void {
  const cards = a.shots.filter((s) => s.speed === 0);
  const places = a.warning.filter((s) => s.key === 'px.ringThin' && s.r < 15);
  const unwarned = cards.filter((c) => !places.some((p) => Math.hypot(p.x - c.x, p.y - c.y) < 6));
  expect(unwarned.length, `${a.name} phase ${a.phase}: ${unwarned.length} of ${cards.length} cards hang where nothing was marked`).toBe(0);
  expect(places.length, `${a.name}: places marked`).toBe(cards.length);
  // As they are thrown, the place they close on is marked.
  const card = cards.find((c) => c.own.vx || c.own.vy)!;
  const marks = a.during.flat().filter((s) => s.key === 'px.ringThin' && s.r > 20);
  const miss = (m: Stamp): number => Math.abs((m.x - card.x) * Math.sin(card.own.angle) - (m.y - card.y) * Math.cos(card.own.angle));
  expect(marks.some((m) => miss(m) < 4), `${a.name}: no mark where the cards close`).toBe(true);
}

function interest(a: Attack): void {
  const first = a.shots.filter((s) => s.step === a.shots[0]!.step);
  const rings = a.warning.filter((s) => s.key === 'px.ringThin');
  expect(
    rings.some((m) => first.every((s) => Math.abs(Math.hypot(s.x - m.x, s.y - m.y) - m.r) < 4)),
    `${a.name}: no circle where the cards appear`,
  ).toBe(true);
}

function heats(a: Attack): void {
  const slugs = a.shots.filter((s) => s.step === a.shots[0]!.step);
  const lanes = a.warning.filter((s) => s.key === 'px.white' && s.width > 100);
  expect(lanes.length, a.name).toBe(4);
  for (const s of slugs) expect(lanes.some((l) => Math.abs(l.y - s.y) < l.width / 2), a.name).toBe(true);
}

/** The check for each attack by name; null for one that throws nothing itself. */
const CHECKS: Record<string, ((a: Attack) => void) | null> = {
  'dealer:fan': firstVolley, 'dealer:rings': firstVolley, 'dealer:dealt': dealt, 'dealer:summon': null,
  'dealer:riffle': (a) => sweep(a, (s) => {
    const centre = opening(a).reduce((sum, o) => sum + wrap(o.angle - a.from.angle), 0) / opening(a).length + a.from.angle;
    const rel = wrap(s.angle - centre);
    return Math.abs(rel) < 0.02 ? 'the middle card' : rel > 0 ? 'one flank' : 'the other flank';
  }),
  'snakeEyes:bite': (a) => sweep(a, () => 'the stream'),
  'snakeEyes:dash': charge, 'snakeEyes:trips': firstVolley, 'snakeEyes:cross': firstVolley, 'snakeEyes:five': firstVolley,
  'snakeEyes:boxcars': firstVolley, 'snakeEyes:snake': firstVolley,
  'house:edict': null, 'house:roulette': firstVolley, 'house:shuffle': firstVolley, 'house:summon': null, 'house:jackpot': firstVolley,
  'house:wall': (a) => { walls(a); if (a.phase > 0) firstVolley(a); },
  // The grid's lines are laid at places drawn as they fall; what can be told is which way they will go.
  'house:grid': (a) => {
    const launched = a.shots.filter((s) => s.own.vx || s.own.vy);
    const arrows = a.during.flat().filter((s) => s.key === 'px.chevron');
    expect(launched.length).toBeGreaterThan(0);
    for (const s of launched) expect(arrows.some((m) => near(m.angle, s.own.angle) && Math.hypot(m.x - s.x, m.y - s.y) < 30), a.name).toBe(true);
  },
  'pilot:current': walls, 'pilot:wheel': firstVolley, 'pilot:horn': firstVolley,
  'bookmaker:heats': heats, 'bookmaker:odds': firstVolley, 'bookmaker:finish': charge, 'bookmaker:runners': null,
  'founder:hands': (a) => sweep(a, (s) => s.kind), 'founder:interest': interest, 'founder:collect': firstVolley, 'founder:watch': firstVolley,
  'founder:edict': null, 'founder:summon': null,
};

const BOSSES: Record<BossKind, string> = {
  dealer: 'dealer:fan dealer:rings dealer:dealt dealer:riffle dealer:summon',
  pilot: 'pilot:current pilot:wheel pilot:horn',
  snakeEyes: 'snakeEyes:bite snakeEyes:dash snakeEyes:trips snakeEyes:cross snakeEyes:five snakeEyes:boxcars snakeEyes:snake',
  bookmaker: 'bookmaker:heats bookmaker:odds bookmaker:finish bookmaker:runners',
  house: 'house:edict house:roulette house:shuffle house:wall house:grid house:summon house:jackpot',
  founder: 'founder:hands founder:interest founder:collect founder:watch founder:edict founder:summon',
};

describe('boss warnings match the attacks', () => {
  const fights = new Map<string, Attack[]>();
  const fought = (kind: BossKind): Attack[] => {
    let list = fights.get(kind);
    if (list) return list;
    // The second hand is thrown over these and has lines of its own, checked below.
    const flick = BOSS.flick as Record<string, readonly number[]>;
    const was = { ...flick };
    for (const k of Object.keys(flick)) flick[k] = [0, 0, 0];
    fights.set(kind, (list = ([0, 1, 2] as const).flatMap((phase) => attacks(kind, phase, phase))));
    Object.assign(flick, was);
    return list;
  };

  it.each(['dealer', 'pilot', 'snakeEyes', 'bookmaker', 'house'] as const)('the second hand of %s goes down the lines drawn for it', (kind) => {
    const w = bossWorld(kind, 0);
    const shots = watchShots();
    const view = new Telegraphs(atlas);
    let thrown = 0;
    for (let f = 0; f < 60 * 30; f++) {
      for (const e of w.enemies) if (!e.boss) e.dead = true;
      const boss = w.enemies.find((e) => e.boss && !e.dead);
      // Snake Eyes has it once one of them is left.
      for (const e of w.enemies) if (e.boss && e !== boss) e.dead = true;
      if (boss) boss.hp = boss.maxHp * 0.25;
      hold(w, SPOTS[0]!);
      const before = shots.length;
      const due = boss?.data.flick ?? 0;
      // Its lines turn pale once they stop following.
      const drawn = due > 0 ? (view.update(w), marked(read(view), boss!, [C.red, C.redLight, C.bone])) : [];
      w.events.length = 0;
      step(w, idle(w), DT);
      // Walking up to the boss calls it off.
      if (!(due > 0 && boss!.data.flick! <= 0) || Math.hypot(boss!.x - w.player.x, boss!.y - w.player.y) < BOSS.second.clear) continue;
      const fan = [-1, 0, 1].map((i) => boss!.data.aim! + i * BOSS.second.step);
      for (const a of fan) {
        expect(drawn.some((b) => near(a, b)), `${kind}: no line along a card`).toBe(true);
        expect(shots.slice(before).some((s) => near(a, s.angle, 0.001)), `${kind}: no card along a line`).toBe(true);
      }
      thrown++;
    }
    expect(thrown).toBeGreaterThan(2);
  });
  for (const [kind, names] of Object.entries(BOSSES) as [BossKind, string][]) {
    for (const name of names.split(' ')) {
      it(name, () => {
        const seen = fought(kind).filter((a) => a.name === name);
        expect(seen.length, `${name} never came up`).toBeGreaterThan(0);
        const check = CHECKS[name];
        // An attack still in the air when the run stops has not shown everything yet.
        for (const a of seen) if (check) check(a);
        else expect(a.shots).toEqual([]);
      });
    }
  }
});

describe('two dice', () => {
  it('each keeps its own warning when they stand on the same spot', () => {
    const w = bossWorld('snakeEyes', 0);
    for (let f = 0; f < 600 && w.enemies.filter((e) => e.boss && e.state === 'windup').length < 2; f++) {
      hold(w, SPOTS[0]!);
      step(w, idle(w), DT);
    }
    const [a, b] = w.enemies.filter((e) => e.boss);
    Object.assign(a!, { angle: 0.1 });
    Object.assign(b!, { x: a!.x, y: a!.y, angle: 0.3 });
    // The cross on one die and boxcars on the other, raised from the same place one after the other.
    a!.data.pattern = 3;
    b!.data.pattern = 5;
    const view = new Telegraphs(atlas);
    for (const kind of ['snakeEyes:cross', 'snakeEyes:boxcars']) view.event({ t: 'telegraph', x: a!.x, y: a!.y, kind }, w);
    view.update(w);
    const arms = (n: number, from: number): number[] => Array.from({ length: n }, (_, i) => from + (i / n) * TAU);
    expect(compare(marked(read(view), a!), [...arms(6, 0.1), ...arms(7, 0.3)])).toEqual(TRUE);
  });
});

// ---------- The staff ----------

interface Staff { kind: EnemyKind; at: Vec; player?: Vec; elite?: boolean; mark?: boolean; stacks?: { x: number; y: number; r: number }[] }

/** One member of staff alone on the table: its first warning, then what it does. */
function one(o: Staff): Attack & { e: Enemy } {
  const run = fresh('warn-staff');
  const w = createWorld(run, { id: 1, row: 3, col: 0, kind: 'fight', next: [] });
  w.director.t = -1e9;
  w.obstacles = (o.stacks ?? []).map((s, i) => ({ id: 9000 + i, ...s, hp: 999, maxHp: 999, dead: false }));
  w.enemies = [];
  const e = api.spawnEnemy(w, o.kind, o.at.x, o.at.y, { elite: o.elite, spawnT: 0 });
  if (o.mark) e.data.mark = 1;
  const shots = watchShots();
  const view = new Telegraphs(atlas);
  const player = o.player ?? { x: o.at.x, y: o.at.y + 220 };
  let attack: (Attack & { e: Enemy }) | null = null;
  let warned: { warning: Stamp[]; from: Attack['from'] } | null = null;
  for (let f = 0; f < 60 * 20; f++) {
    hold(w, player);
    w.hand.drawBlocked = false;
    const before = shots.length;
    w.events.length = 0;
    step(w, idle(w), DT);
    view.update(w);
    const drawn = read(view);
    const winding = !e.dead && (e.state === 'windup' || e.state === 'aim');
    if (winding && !attack) {
      warned = { warning: drawn, from: { x: e.x, y: e.y, angle: e.angle, r: e.r } };
      continue;
    }
    if (!warned) continue;
    attack ??= { name: o.kind, ...warned, shots: [], end: { x: e.x, y: e.y }, during: [], phase: 0, e };
    attack.shots.push(...shots.slice(before).map((s) => ({ ...s, step: f })));
    attack.during.push(drawn);
    attack.end = { x: e.x, y: e.y };
    if (e.dead || !['fire', 'dash', 'lunge'].includes(e.state)) break;
  }
  vi.restoreAllMocks();
  return attack!;
}

describe('staff warnings match the attacks', () => {
  const middle = { x: 640, y: 300 };
  const aimedKinds: Staff[] = [
    { kind: 'croupier', at: middle, player: { x: 640, y: 600 } },
    { kind: 'croupier', at: middle, player: { x: 640, y: 600 }, elite: true },
    { kind: 'croupier', at: middle, player: { x: 640, y: 600 }, mark: true, elite: true },
    { kind: 'shill', at: middle },
    { kind: 'cooler', at: middle },
    { kind: 'roulette', at: middle },
    { kind: 'roulette', at: middle, elite: true },
  ];
  for (const s of aimedKinds) {
    it(`${s.kind}${s.elite ? ' elite' : ''}${s.mark ? ' marked' : ''}: bearings and count`, () => firstVolley(one(s)));
  }

  for (const s of [{ kind: 'ante', at: middle }, { kind: 'cherry', at: middle, player: { x: 640, y: 370 } }, { kind: 'cherry', at: middle, player: { x: 640, y: 370 }, elite: true }] as Staff[]) {
    it(`${s.kind}${s.elite ? ' elite' : ''}: shot all round on bearings drawn as it leaves`, () => {
      const a = one(s);
      expect(a.shots.length).toBeGreaterThan(8);
      // No bearing is claimed, and the count shown is the count thrown.
      expect(marked(a.warning, a.from)).toEqual([]);
      expect(a.warning.filter((m) => m.key === 'px.chevron').length).toBe(a.shots.length);
    });
  }

  const rushes: [string, Staff][] = [
    ['die', { kind: 'die', at: middle }],
    ['bouncer', { kind: 'bouncer', at: { x: 300, y: 300 }, player: { x: 700, y: 300 } }],
    ['shark', { kind: 'shark', at: middle }],
    ['die into the wall', { kind: 'die', at: { x: 160, y: 300 }, player: { x: 40, y: 300 } }],
    ['bouncer into a chip stack', { kind: 'bouncer', at: { x: 300, y: 300 }, player: { x: 700, y: 300 }, stacks: [{ x: 520, y: 300, r: 36 }] }],
  ];
  for (const [what, s] of rushes) it(`${what}: where it lands and what it throws there`, () => charge(one(s)));

  it('collector: the laser runs as far as the slug', () => {
    for (const stacks of [[], [{ x: 640, y: 450, r: 30 }]]) {
      const a = one({ kind: 'collector', at: { x: 640, y: 40 }, player: { x: 640, y: 660 }, stacks });
      const laser = a.warning.find((s) => s.key === 'px.white')!;
      const slug = a.shots[0]!;
      expect(near(laser.angle, slug.angle)).toBe(true);
      const travels = stacks.length ? stacks[0]!.y - stacks[0]!.r - slug.y : 800 - slug.y;
      expect(Math.abs(laser.len - travels), `laser ${Math.round(laser.len)}px, slug ${Math.round(travels)}px`).toBeLessThan(30);
    }
  });
});
