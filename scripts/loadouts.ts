/**
 * Headless loadout harness: every sidearm x character x deck x side-grade x drink x grip.
 *   pnpm exec vite-node scripts/loadouts.ts --mode check [--from 0 --to 4704] [--jobs 4]
 *   pnpm exec vite-node scripts/loadouts.ts --mode balance --axis drink [--seeds 120] [--jobs 4]
 *   pnpm exec vite-node scripts/loadouts.ts --mode peaks [--seeds 40]
 *   pnpm exec vite-node scripts/loadouts.ts --mode gun --axis grip [--seeds 60]
 * gun plays no cards and cannot be hurt, and reports what the sidearm alone does in 30 world seconds (--axis as above).
 * --only <text,text> keeps the options whose name holds any of them, such as --axis deck --only gunslinger.
 * --axis vice fights the same rooms with no vice and with each vice alone, to see which never matter and which always win.
 * --from and --to slice the seeds of a long measurement, and --out writes the raw results to be put together.
 * check fights one room with every combination and fails on a crash, a NaN, a stuck room or a card lost or doubled.
 * balance changes one choice at a time over the same seeded rooms and loadouts, so the rows of a table are paired.
 * peaks reports what the pilot reaches in a room, to hold contract targets against.
 * replay --from <n> fights check number n again and prints the room every ten seconds.
 * The pilot is one simple policy: it kites at its sidearm's range, dashes late and throws the best hand it holds.
 * Its figures compare choices with each other; they say nothing about how hard the game is for a person.
 */
import { execFileSync, spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { DRINKS, GRIPS } from '../src/run/bar';
import { CHARACTERS } from '../src/run/characters';
import { EXTRA_DECKS, standardDeck } from '../src/run/decks';
import { LEVEL_XP } from '../src/run/mastery';
import { newRun } from '../src/run/run';
import { loadMeta } from '../src/run/save';
import { SIDEARMS } from '../src/run/sidearms';
import { newRoom, trackRoom } from '../src/run/tracker';
import { VICES } from '../src/run/vices';
import { createWorld, finishRoom, step } from '../src/sim/combat';
import { objectiveOf } from '../src/sim/director';
import { bestHand, scoreHand } from '../src/sim/hands';
import type { CharacterId, FrameInput, MapNode, MetaState, RunState, SidearmId, World } from '../src/shared/types';

// ---------- Loadouts ----------

interface Loadout { sidearm: SidearmId; character: CharacterId; deckId: string; sidegrade: boolean; drink: string | null; grip: string | null; vice?: string | null }

const SIDES = SIDEARMS.map((g) => g.id);
const DECKS: readonly (readonly [CharacterId, string])[] = CHARACTERS.flatMap((c) =>
  [standardDeck(c.id), ...EXTRA_DECKS[c.id]].map((d) => [c.id, d.id] as const));
const POURS: readonly (string | null)[] = [null, ...DRINKS.map((d) => d.id)];
const FITS: readonly (string | null)[] = [null, ...GRIPS.map((g) => g.id)];

const COUNT = SIDES.length * DECKS.length * 2 * POURS.length * FITS.length;

function loadoutAt(i: number): Loadout {
  const take = <T>(list: readonly T[]): T => {
    const x = list[i % list.length]!;
    i = Math.floor(i / list.length);
    return x;
  };
  const sidearm = take(SIDES);
  const [character, deckId] = take(DECKS);
  return { sidearm, character, deckId, sidegrade: take([false, true]), drink: take(POURS), grip: take(FITS) };
}

function owner(drink: string | null, grip: string | null): MetaState {
  const meta = loadMeta({ getItem: () => null, setItem: () => {}, removeItem: () => {} });
  meta.characters = CHARACTERS.map((c) => c.id);
  meta.unlocked = [...SIDES.map((id) => `sidearm:${id}`), ...DRINKS.map((d) => `drink:${d.id}`), 'deck:pinochle', 'deck:shaved'];
  for (const c of meta.characters) meta.mastery[c] = LEVEL_XP.at(-1)!;
  meta.rooms = ['bar', 'gunsmith'];
  meta.drink = drink;
  meta.grip = grip;
  return meta;
}

// ---------- Rooms ----------

/** A spread of what a run asks for. Later rooms get the modest build a player would have by then. */
const ROOMS: readonly { name: string; act: 1 | 2 | 3; row: number; kind: MapNode['kind']; vices: string[]; level: number }[] = [
  { name: 'a1 fight', act: 1, row: 2, kind: 'fight', vices: [], level: 1 },
  { name: 'a1 elite', act: 1, row: 3, kind: 'elite', vices: ['rotgut'], level: 1 },
  { name: 'a1 boss', act: 1, row: 6, kind: 'boss', vices: ['rotgut', 'knuckles'], level: 2 },
  { name: 'a2 fight', act: 2, row: 2, kind: 'fight', vices: ['rotgut', 'knuckles', 'razor'], level: 2 },
  // Past LOADOUT_ROOMS: only the vice axis fights these, where later vices show.
  { name: 'a2 elite', act: 2, row: 3, kind: 'elite', vices: [], level: 2 },
  { name: 'a2 boss', act: 2, row: 6, kind: 'boss', vices: [], level: 3 },
  { name: 'a3 fight', act: 3, row: 3, kind: 'fight', vices: [], level: 3 },
];
const LOADOUT_ROOMS = 4;

function setUp(l: Loadout, room: number, seed: string): { run: RunState; node: MapNode } {
  const spec = ROOMS[room]!;
  const run = newRun({ ...l, stake: 0, seed, daily: false, meta: owner(l.drink, l.grip) });
  run.act = spec.act;
  // Measuring a vice, it is the only one there: not the room's usual build, nor the character's own.
  if (l.vice !== undefined) run.vices = l.vice ? [{ id: l.vice, n: 0 }] : [];
  else for (const id of spec.vices) if (!run.vices.some((v) => v.id === id)) run.vices.push({ id, n: 0 });
  for (const h of Object.keys(run.handLevels) as (keyof typeof run.handLevels)[]) run.handLevels[h] = spec.level;
  // Not on the map, so nothing else reads it; some seeds still draw a room objective, which the pilot plays.
  const node: MapNode = { id: 900 + room, row: spec.row, col: 0, kind: spec.kind, next: [] };
  run.nodeId = node.id;
  return { run, node };
}

// ---------- The pilot ----------

/** Where each sidearm likes to fight from, in px. */
const RANGE: Record<SidearmId, number> = { peacemaker: 230, sawedoff: 120, derringer: 240, rifle: 420, twins: 220, letter: 240 };
const DIRS = Array.from({ length: 16 }, (_, i) => ({ x: Math.cos((i * Math.PI) / 8), y: Math.sin((i * Math.PI) / 8) }));
const DT = 1 / 30;
/** Real seconds spent looking at the cards, standing still, before a hand that is not urgent. */
const PONDER = 0.4;

interface Pilot { key: string; best: number[]; ponder: number; wait: number; heading: number; x: number; y: number; snagged: number; turn: number }

function danger(w: World, x: number, y: number, t: number): number {
  let risk = 0;
  const r = w.player.r;
  for (const b of w.bullets) {
    for (const s of [t * 0.5, t]) {
      const gap = Math.hypot(b.x + b.vx * s - x, b.y + b.vy * s - y) - b.r - r;
      if (gap < 14) risk += 100;
      else if (gap < 45) risk += 45 - gap;
    }
  }
  for (const e of w.enemies) {
    if (e.dead || e.spawnT > 0.3) continue;
    const speed = e.state === 'dash' || e.state === 'lunge' ? 1 : 0.5;
    const gap = Math.hypot(e.x + e.vx * t * speed - x, e.y + e.vy * t * speed - y) - e.r - r;
    if (gap < 12) risk += 90;
    else if (gap < 90) risk += (90 - gap) * 0.6;
    if ((e.state === 'windup' || e.state === 'aim') && gap < 500) {
      // Keep out of the line a wind-up points down.
      const along = (x - e.x) * Math.cos(e.angle) + (y - e.y) * Math.sin(e.angle);
      const off = Math.abs((x - e.x) * Math.sin(e.angle) - (y - e.y) * Math.cos(e.angle));
      if (along > 0 && off < e.r + 40) risk += 40;
    }
  }
  return risk;
}

function steer(w: World, pilot: Pilot, input: FrameInput): number {
  const p = w.player;
  const foes = w.enemies.filter((e) => !e.dead && e.spawnT <= 0);
  let near = foes[0];
  for (const e of foes) if (Math.hypot(e.x - p.x, e.y - p.y) < Math.hypot(near!.x - p.x, near!.y - p.y)) near = e;
  near = foes.find((e) => e.data.mark) ?? near;
  // A Hold room is won from inside its light.
  const light = objectiveOf(w) === 'hold' ? { x: w.director.sx!, y: w.director.sy!, r: w.director.sr! } : null;
  const want = RANGE[w.run.sidearm];
  let best = { x: 0, y: 0, score: Infinity, risk: 0, i: 0 };
  DIRS.forEach((d, i) => {
    const x = Math.max(p.r, Math.min(w.arena.w - p.r, p.x + d.x * p.stats.moveSpeed * 0.25));
    const y = Math.max(p.r, Math.min(w.arena.h - p.r, p.y + d.y * p.stats.moveSpeed * 0.25));
    const risk = danger(w, x, y, 0.25);
    const edge = Math.max(0, 110 - x) + Math.max(0, 110 - y) + Math.max(0, x - w.arena.w + 110) + Math.max(0, y - w.arena.h + 110);
    let score = risk + edge * 0.6 - 6 * Math.cos((i - pilot.heading) * (Math.PI / 8));
    if (light) score += Math.max(0, Math.hypot(light.x - x, light.y - y) - light.r * 0.5) * 0.5;
    if (near) score += Math.abs(Math.hypot(near.x - x, near.y - y) - want) * 0.12;
    for (const o of w.obstacles) if (!o.dead && Math.hypot(o.x - x, o.y - y) < o.r + p.r + 4) score += 30;
    if (score < best.score) best = { x: d.x, y: d.y, score, risk, i };
  });
  pilot.heading = best.i;
  input.moveX = best.x;
  input.moveY = best.y;
  // Walking into a chip stack leaves the player standing, and the world with them: turn aside for a moment.
  pilot.snagged = Math.hypot(p.x - pilot.x, p.y - pilot.y) < 1 ? pilot.snagged + 1 : 0;
  pilot.x = p.x;
  pilot.y = p.y;
  if (pilot.snagged > 30) { pilot.snagged = 0; pilot.turn = 20; }
  if (pilot.turn > 0) {
    pilot.turn--;
    ({ x: input.moveX, y: input.moveY } = DIRS[(best.i + 6) % DIRS.length]!);
  }
  if (near) { input.aimX = near.x; input.aimY = near.y; }
  if (best.risk >= 90 && p.dashCharges > 0 && p.dashT <= 0) input.dash = true;
  return best.risk;
}

/** Picks cards. Returns true while still looking at them, which the pilot does standing still. */
function cards(w: World, pilot: Pilot, input: FrameInput, risk: number): boolean {
  const h = w.hand;
  const limit = Math.min(w.player.stats.handSize, 9);
  pilot.wait -= DT;
  if (pilot.ponder > 0) {
    pilot.ponder -= DT;
    if (pilot.ponder > 0) return risk < 30;
    if (h.selected.length) input.play = true;
    return false;
  }
  if (pilot.wait > 0 || h.cards.length < Math.min(5, limit) || !w.enemies.some((e) => !e.dead && e.spawnT <= 0)) return false;
  const key = `${h.cards.map((c) => c.id).join()}|${w.rule?.id ?? ''}`;
  if (key !== pilot.key) {
    pilot.key = key;
    pilot.best = bestHand(h.cards, w.run, w);
  }
  if (!pilot.best.length) return false;
  const played = h.cards.filter((c) => pilot.best.includes(c.id));
  const score = scoreHand(played, h.cards.filter((c) => !pilot.best.includes(c.id)), w.run, w, false);
  const weak = score.type === 'high' || score.type === 'pair';
  if (weak && h.cards.length < limit) return false;
  if (weak && h.discardsLeft > 0) {
    const out = h.cards.map((c, i) => ({ c, i })).filter(({ c }) => !pilot.best.includes(c.id)).sort((a, b) => a.c.rank - b.c.rank).slice(0, 5);
    input.clear = true;
    input.toggle = out.map(({ i }) => i);
    input.discard = true;
    pilot.wait = 0.4;
    return false;
  }
  input.clear = true;
  input.toggle = h.cards.map((c, i) => (pilot.best.includes(c.id) ? i : -1)).filter((i) => i >= 0);
  pilot.ponder = risk > 60 ? DT : PONDER;
  pilot.wait = 0.25;
  return false;
}

// ---------- One room ----------

interface Fight {
  cleared: boolean; stuck: boolean; lost: number; world: number; real: number; hands: number; gunKills: number; bestHit: number;
  multi: number; handsInRoom: number; dashes: number; damage: number;
  fault: string | null;
  /** Who was still standing when a room ran out of time. */
  left?: string;
}

/** What is wrong with the room, if anything. */
function fault(w: World): string | null {
  const p = w.player;
  const bad = (o: object, keys: string[]): string | null => keys.find((k) => !Number.isFinite((o as Record<string, number>)[k])) ?? null;
  const k = bad(p, ['x', 'y', 'vx', 'vy', 'hp', 'gunTimer', 'blood', 'dashCharges']);
  if (k) return `player.${k} is not a number`;
  if (bad(w, ['time', 'timeScale', 'goldEarned', 'burst', 'hitstop'])) return 'world is not a number';
  if (p.hp < 0 || p.hp > p.maxHp) return `hp ${p.hp} of ${p.maxHp}`;
  for (const [name, list, keys] of [
    ['enemy', w.enemies, ['x', 'y', 'hp']], ['shot', w.shots, ['x', 'y', 'damage']], ['bullet', w.bullets, ['x', 'y']],
    ['effect', w.effects, ['x', 'y', 'damage', 'r']],
  ] as const) {
    for (const item of list) if (bad(item, [...keys])) return `${name} is not a number`;
  }
  const h = w.hand;
  if (h.cards.length > 9) return `${h.cards.length} cards in hand`;
  const held = [...h.cards, ...h.draw, ...h.discard, ...h.returning.map((r) => r.card)].map((c) => c.id);
  if (new Set(held).size !== held.length) return 'a card is in two places';
  if (held.length !== w.run.deck.length) return `${held.length} cards on the table, ${w.run.deck.length} in the deck`;
  return null;
}

/** World seconds a gun-only fight is watched for. */
const GUN_TIME = 30;

function fight(l: Loadout, room: number, seed: string, trace?: (w: World) => void, gunOnly = false): Fight {
  const { run, node } = setUp(l, room, seed);
  const w = createWorld(run, node);
  const facts = newRoom(w);
  const pilot: Pilot = { key: '', best: [], ponder: 0, wait: 0, heading: 0, x: 0, y: 0, snagged: 0, turn: 0 };
  const hp = w.player.hp;
  let lost = 0;
  let damage = 0;
  let wrong = fault(w);
  let f = 0;
  const limit = (node.kind === 'boss' ? 480 : 240) / DT;
  for (; f < limit && w.status === 'fighting' && !wrong && !(gunOnly && w.time >= GUN_TIME); f++) {
    const input: FrameInput = { moveX: 0, moveY: 0, aimX: w.arena.w / 2, aimY: w.arena.h / 2, dash: false, toggle: [], best: false, clear: false, play: false, discard: false, sort: null };
    const risk = steer(w, pilot, input);
    if (gunOnly) w.player.invuln = 1;
    else if (cards(w, pilot, input, risk)) input.moveX = input.moveY = 0;
    step(w, input, DT);
    for (const e of w.events) {
      if (e.t === 'playerHit') lost += e.damage;
      if (e.t === 'hit') damage += e.damage;
    }
    if (w.events.length) trackRoom(facts, w, w.events);
    w.events = [];
    if (f % 15 === 0) wrong = fault(w);
    if (trace && f % (10 / DT) === 0) trace(w);
  }
  wrong ??= fault(w);
  const stuck = w.status === 'fighting' && !wrong && !gunOnly;
  const left = stuck
    ? `wave ${w.wave}/${w.waves}, hand ${w.hand.cards.length} draw ${w.hand.draw.length}, me ${w.player.x | 0},${w.player.y | 0}: `
      + w.enemies.map((e) => `${e.kind} ${e.hp | 0}hp ${e.state} @${e.x | 0},${e.y | 0}${e.shielded ? ' shielded' : ''}`).slice(0, 5).join('; ')
    : undefined;
  finishRoom(w);
  if (!Number.isFinite(run.hp) || !Number.isFinite(run.gold) || run.gold < 0) wrong ??= `run hp ${run.hp}, gold ${run.gold}`;
  return {
    cleared: w.status === 'cleared', stuck, lost: Math.min(lost, hp), world: w.time, real: w.realTime,
    hands: run.stats.handsPlayed, gunKills: run.tally.gunKills ?? 0, bestHit: run.stats.bestHit, multi: facts.bestMulti,
    handsInRoom: facts.hands.length, dashes: facts.dashes, damage: w.time ? damage / w.time : 0, fault: wrong, ...(left ? { left } : {}),
  };
}

// ---------- Jobs ----------

interface Task { tag: string; l: Loadout; room: number; seed: string; gunOnly?: boolean }
type Result = Fight & { tag: string; room: number; l: Loadout; seed: string };

const AXES = ['sidearm', 'deck', 'side', 'drink', 'grip', 'vice'] as const;
type Axis = (typeof AXES)[number];

/** The options of one axis, each as a change to a base loadout; `undefined` where it does not apply. */
function options(axis: Axis, base: Loadout): [string, Loadout | undefined][] {
  switch (axis) {
    case 'sidearm': return SIDES.map((id) => [id, { ...base, sidearm: id }]);
    case 'deck': return DECKS.map(([character, deckId]) => [`${character}/${deckId}`, { ...base, character, deckId, sidegrade: false }]);
    case 'side': return CHARACTERS.flatMap((c) => [false, true].map((sidegrade): [string, Loadout | undefined] =>
      [`${c.id} ${sidegrade ? 'on' : 'off'}`, base.character === c.id ? { ...base, sidegrade } : undefined]));
    case 'drink': return POURS.map((drink) => [drink ?? 'none', { ...base, drink }]);
    case 'grip': return FITS.map((grip) => [grip ?? 'none', { ...base, grip }]);
    case 'vice': return [null, ...VICES.map((v) => v.id)].map((vice) => [vice ?? 'none', { ...base, vice }]);
  }
}

/** Plain loadouts that differ from one seed to the next, so no option is judged on one character or gun. */
function baseAt(i: number): Loadout {
  return {
    sidearm: SIDES[i % SIDES.length]!, character: CHARACTERS[Math.floor(i / 2) % CHARACTERS.length]!.id,
    deckId: 'standard', sidegrade: false, drink: null, grip: null,
  };
}

function tasks(mode: string, axis: Axis, seeds: number, from: number, to: number, only: string): Task[] {
  if (mode === 'check') {
    return Array.from({ length: Math.min(to, COUNT) - from }, (_, k) => {
      const i = from + k;
      return { tag: 'check', l: loadoutAt(i), room: i % LOADOUT_ROOMS, seed: `check${i}` };
    });
  }
  const out: Task[] = [];
  for (let i = from; i < Math.min(seeds, to); i++) {
    const base = baseAt(i);
    const rows: [string, Loadout | undefined][] = mode === 'peaks' ? [['peaks', base]] : options(axis, base);
    for (const [tag, l] of rows) {
      if (!l || !only.split(',').some((o) => tag.includes(o))) continue;
      for (let room = 0; room < (axis === 'vice' && mode === 'balance' ? ROOMS.length : LOADOUT_ROOMS); room++) out.push({ tag, l, room, seed: `bal${i}`, gunOnly: mode === 'gun' });
    }
  }
  return out;
}

function work(list: Task[]): Result[] {
  return list.map(({ tag, l, room, seed, gunOnly }) => {
    try {
      return { tag, room, l, seed, ...fight(l, room, seed, undefined, gunOnly) };
    } catch (err) {
      return {
        tag, room, l, seed, cleared: false, stuck: false, lost: 0, world: 0, real: 0, hands: 0, gunKills: 0, bestHit: 0, multi: 0,
        handsInRoom: 0, dashes: 0, damage: 0, fault: `crash: ${err instanceof Error ? err.stack : String(err)}`,
      };
    }
  });
}

// ---------- Report ----------

const mean = (xs: number[]): number => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const quantile = (xs: number[], q: number): number => [...xs].sort((a, b) => a - b)[Math.floor(q * (xs.length - 1))] ?? 0;

function report(mode: string, results: Result[]): void {
  const faults = results.filter((r) => r.fault);
  const stuck = results.filter((r) => r.stuck);
  console.log(`${results.length} fights, ${faults.length} faults, ${stuck.length} stuck`);
  for (const r of [...faults, ...stuck].slice(0, 12)) console.log(`  ${r.fault ?? 'stuck'} :: ${r.seed} ${ROOMS[r.room]!.name} ${JSON.stringify(r.l)}${r.left ? ` :: ${r.left}` : ''}`);
  if (mode === 'check') {
    if (faults.length || stuck.length) process.exitCode = 1;
    return;
  }
  if (mode === 'peaks') {
    ROOMS.forEach((spec, room) => {
      const rows = results.filter((r) => r.room === room);
      const won = rows.filter((r) => r.cleared);
      const q = (f: (r: Result) => number): string => [0.1, 0.5, 0.9].map((p) => Math.round(quantile(won.map(f), p))).join('/');
      console.log(`${spec.name}: cleared ${won.length}/${rows.length} | p10/50/90: real s ${q((r) => r.real)}, hands ${q((r) => r.handsInRoom)}, best hit ${q((r) => r.bestHit)}, kills by one hand ${q((r) => r.multi)}, dashes ${q((r) => r.dashes)}`);
    });
    return;
  }
  if (mode === 'gun') {
    console.log('option                 n   damage/world s  kills by gun');
    for (const tag of new Set(results.map((r) => r.tag))) {
      const rows = results.filter((r) => r.tag === tag);
      console.log(`${tag.padEnd(20)} ${String(rows.length).padStart(4)}  ${mean(rows.map((r) => r.damage)).toFixed(1).padStart(14)}  ${mean(rows.map((r) => r.gunKills)).toFixed(1).padStart(12)}`);
    }
    return;
  }
  console.log('option                 n   cleared  hp lost  won in s  hands/min  gun kills');
  const tags = [...new Set(results.map((r) => r.tag))];
  for (const tag of tags) {
    const rows = results.filter((r) => r.tag === tag);
    // Time is over the rooms won only; how often they are won is its own column.
    const time = mean(rows.filter((r) => r.cleared).map((r) => r.world));
    console.log(`${tag.padEnd(20)} ${String(rows.length).padStart(4)}  ${(100 * mean(rows.map((r) => +r.cleared))).toFixed(1).padStart(6)}%  ${mean(rows.map((r) => r.lost)).toFixed(2).padStart(7)}  ${time.toFixed(1).padStart(7)}  ${mean(rows.map((r) => (r.world ? (60 * r.hands) / r.world : 0))).toFixed(1).padStart(9)}  ${mean(rows.map((r) => r.gunKills)).toFixed(1).padStart(9)}`);
  }
}

const arg = (name: string, fallback: string): string => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] ?? fallback : fallback;
};

const BUNDLE = `node_modules/.cache/deadhand-loadouts-${process.pid}.mjs`;

function inWorker(bundle: string, job: object): Promise<Result[]> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [bundle], { env: { ...process.env, LOADOUT_JOB: JSON.stringify(job) }, stdio: ['ignore', 'pipe', 'inherit'] });
    let text = '';
    child.stdout.on('data', (d) => (text += d));
    child.on('close', (code) => (code === 0 ? resolve(JSON.parse(text) as Result[]) : reject(new Error(`worker exited ${code}`))));
  });
}

interface Job { mode: string; axis: Axis; seeds: number; from: number; to: number; only: string; part: number; of: number }

function replay(i: number): void {
  const r = fight(loadoutAt(i), i % LOADOUT_ROOMS, `check${i}`, (w) => {
    const foes = w.enemies.map((e) => `${e.kind} ${e.hp | 0} ${e.state}${e.shielded ? ' shielded' : ''} @${e.x | 0},${e.y | 0}`).join('; ');
    console.log(`t ${w.time.toFixed(0)}s hp ${w.player.hp} @${w.player.x | 0},${w.player.y | 0} hands ${w.run.stats.handsPlayed} held ${w.hand.cards.length} | ${foes}`);
  });
  console.log(JSON.stringify({ ...loadoutAt(i), ...r }));
}

async function main(): Promise<void> {
  if (arg('mode', '') === 'replay') return replay(Number(arg('from', '0')));
  const jobs = Math.max(1, Number(arg('jobs', '4')));
  const job = {
    mode: arg('mode', 'check'), axis: arg('axis', 'drink') as Axis, seeds: Number(arg('seeds', '60')),
    from: Number(arg('from', '0')), to: Number(arg('to', String(COUNT))), only: arg('only', ''),
  };
  if (!AXES.includes(job.axis)) throw new Error(`--axis is one of ${AXES.join(', ')}`);
  execFileSync('node_modules/.bin/rolldown', ['scripts/loadouts.ts', '--file', BUNDLE, '--platform', 'node', '--format', 'esm'], { stdio: 'ignore' });
  const started = performance.now();
  try {
    const parts = await Promise.all(Array.from({ length: jobs }, (_, part) => inWorker(BUNDLE, { ...job, part, of: jobs })));
    console.log(`== ${job.mode}${job.mode === 'balance' ? ` ${job.axis}` : ''} (${COUNT} combinations exist) in ${((performance.now() - started) / 1000).toFixed(1)}s`);
    const out = arg('out', '');
    if (out) writeFileSync(out, JSON.stringify(parts.flat()));
    report(job.mode, parts.flat());
  } finally {
    execFileSync('rm', ['-f', BUNDLE]);
  }
}

const own = process.env.LOADOUT_JOB;
if (own) {
  const { mode, axis, seeds, from, to, only, part, of } = JSON.parse(own) as Job;
  process.stdout.write(JSON.stringify(work(tasks(mode, axis, seeds, from, to, only).filter((_, i) => i % of === part))));
} else void main();
