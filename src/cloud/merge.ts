// Two copies of one career that both moved on, and what they once shared. Pure.
//
// The rule the whole thing rests on: whatever a booked run adds to a career is noted against the run's id (`ended`),
// every other marker comes from a set (contracts, perks, rooms) or from mastery XP. So something that reached both
// copies can be told from something done twice, even when the shared copy given here is older than it should be.
import { ROOMS, type RoomId } from '../run/bar';
import { CONTRACTS, judge } from '../run/contracts';
import { addMastery } from '../run/mastery';
import { PERKS } from '../run/perks';
import { settle } from '../run/run';
import { ENDED_KEPT, HISTORY_KEPT, joinEnded, loadMeta, META_VERSION } from '../run/save';
import { beats } from '../run/weekly';
import { shelf } from '../run/bundle';
import type { CharacterId, Ended, MetaState, Paid, RunRecord, RunState } from '../shared/types';
import { runKey, stable, trivial, type Side } from './side';

const WEEKS_KEPT = 30;
const DAYS_KEPT = 400;

/** A purchase taken back because two copies spent the same markers. */
export interface Undone { kind: 'perk' | 'room'; id: string; level?: number; price: number }

export type Merged =
  /** Two different runs, both worth keeping: the player says which. */
  | { ask: true }
  | { side: Side; undone: Undone[] };

// ---------- Small joins ----------

const same = (a: unknown, b: unknown): boolean => stable(a) === stable(b);
/** The side that changed; `both` when both did. */
function three<T>(base: T, a: T, b: T, both: (a: T, b: T) => T): T {
  if (same(a, b) || same(b, base)) return a;
  return same(a, base) ? b : both(a, b);
}
const union = <T extends string>(...all: readonly (readonly T[] | undefined)[]): T[] => [...new Set(all.flatMap((x) => x ?? []))].sort();
function maxima<K extends string>(a: Partial<Record<K, number>>, b: Partial<Record<K, number>>): Partial<Record<K, number>> {
  const out: Partial<Record<K, number>> = { ...a };
  for (const [k, n] of Object.entries(b) as [K, number][]) out[k] = Math.max(out[k] ?? n, n);
  return out;
}
const keysOf = (...all: readonly object[]): string[] => union(...all.map((x) => Object.keys(x)));

// ---------- Markers ----------

/** What a career's purchases cost. */
export const spent = (m: Pick<MetaState, 'perks' | 'rooms'>): number =>
  PERKS.reduce((sum, p) => sum + p.costs.slice(0, m.perks[p.id] ?? 0).reduce((a, b) => a + b, 0), 0)
  + m.rooms.reduce((sum, r) => sum + (ROOMS[r as RoomId]?.cost ?? 0), 0);
/** Everything ever earned: the purse and what has gone out of it. */
const earned = (m: MetaState): number => m.markers + spent(m);
const contractPay = (id: string): number => CONTRACTS.find((c) => c.id === id)?.markers ?? 0;

let blank: MetaState | null = null;
/** What the levels up to this much XP have paid. */
function levelPay(xp: number): number {
  blank ??= loadMeta(shelf({}));
  const trial = { ...blank, markers: 0, mastery: {} };
  addMastery(trial, 'gunslinger', xp);
  return trial.markers;
}

/**
 * Of one run booked twice, what counts: the larger of each figure. Not one booking or the other, since the order in
 * which bookings meet must not matter.
 */
function booking(a: Ended, b: Ended, f: (x: number, y: number) => number): Ended {
  const paid: Paid = {};
  for (const k of union(Object.keys(a.paid), Object.keys(b.paid)) as (keyof Paid)[]) {
    const n = f(a.paid[k] ?? 0, b.paid[k] ?? 0);
    if (n) paid[k] = n;
  }
  return { id: a.id, character: a.character < b.character ? a.character : b.character, n: f(a.n, b.n), paid };
}

// ---------- The career ----------

type Counter = 'runs' | 'wins' | 'upstairs';
const COUNTERS: readonly Counter[] = ['runs', 'wins', 'upstairs'];
const TOTALS = ['played', 'losses', 'kills', 'flushes', 'clean', 'dealer'] as const;

/** Which of two different choices stands: the one made later, by the two devices' clocks. */
const later = (a: Side, b: Side) => <T>(x: T, y: T): T =>
  (a.at !== b.at ? (a.at > b.at ? x : y) : stable(x) >= stable(y) ? x : y);

function mergeHistory(base: MetaState, a: MetaState, b: MetaState): RunRecord[] {
  const key = (r: RunRecord): string => r.id ?? stable(r);
  const rank = (r: RunRecord): string => stable([r.beyond ?? -1, r.won, r.rooms, stable(r)]);
  const was = new Map(base.history.map((r) => [key(r), r]));
  const out = new Map<string, { r: RunRecord; i: number }>();
  for (const list of [a.history, b.history]) {
    list.forEach((r, i) => {
      const k = key(r);
      const old = out.get(k);
      if (!old) { out.set(k, { r, i }); return; }
      // One record edited in place, as the climb does to the House's.
      const fuller = (x: RunRecord, y: RunRecord): RunRecord => (rank(x) >= rank(y) ? x : y);
      // One that neither started with, finished on both, has no "unchanged" side.
      const before = was.get(k);
      const kept = before ? three(before, old.r, r, fuller) : fuller(old.r, r);
      out.set(k, { r: kept, i: Math.min(old.i, i) });
    });
  }
  return [...out.values()]
    .sort((x, y) => (y.r.at ?? 0) - (x.r.at ?? 0) || x.i - y.i || (stable(x.r) < stable(y.r) ? -1 : 1))
    .slice(0, HISTORY_KEPT)
    .map((x) => x.r);
}

/** The career of the two. The purse may come out below zero: see `undo`. */
function mergeMeta(base: MetaState, a: Side, b: Side): MetaState {
  const [x, y] = [a.meta, b.meta];
  const pick = later(a, b);

  // Runs booked on both sides were paid to each: what is counted twice is taken off.
  const inBase = new Map((base.ended ?? []).map((e) => [e.id, e]));
  const inY = new Map((y.ended ?? []).map((e) => [e.id, e]));
  const twice: Paid = {};
  const twiceXp: Partial<Record<CharacterId, number>> = {};
  const kept = new Map<string, Ended>([...inY]);
  for (const mine of x.ended ?? []) {
    const theirs = inY.get(mine.id);
    if (!theirs) { kept.set(mine.id, mine); continue; }
    const keep = booking(mine, theirs, Math.max);
    kept.set(mine.id, keep);
    const was = inBase.get(mine.id);
    for (const k of union(Object.keys(mine.paid), Object.keys(theirs.paid)) as (keyof Paid)[]) {
      const over = (mine.paid[k] ?? 0) + (theirs.paid[k] ?? 0) - (was?.paid[k] ?? 0) - (keep.paid[k] ?? 0);
      if (k === 'xp') twiceXp[mine.character] = (twiceXp[mine.character] ?? 0) + over;
      else twice[k] = (twice[k] ?? 0) + over;
    }
  }

  /** Base plus both sides' changes, never below what either side already has. */
  const sum = (o: number, p: number, q: number, over = 0): number => Math.max(p, q, p + q - o - over);

  const mastery: MetaState['mastery'] = {};
  let pay = 0;
  for (const id of keysOf(x.mastery, y.mastery) as CharacterId[]) {
    const [o, p, q] = [base.mastery[id] ?? 0, x.mastery[id] ?? 0, y.mastery[id] ?? 0];
    const xp = sum(o, p, q, twiceXp[id]);
    if (xp) mastery[id] = xp;
    // Levels passed on both sides were paid twice; one passed only together is paid now.
    pay += levelPay(xp) - levelPay(p) - levelPay(q) + levelPay(o);
  }
  const totals: Record<string, number> = {};
  for (const k of keysOf(x.totals, y.totals)) {
    totals[k] = sum(base.totals[k] ?? 0, x.totals[k] ?? 0, y.totals[k] ?? 0, TOTALS.includes(k as never) ? twice[k as keyof Paid] : 0);
  }
  const counters = Object.fromEntries(COUNTERS.map((k) => [k, sum(base[k], x[k], y[k], twice[k])])) as Record<Counter, number>;

  const contracts = union(x.contracts, y.contracts);
  const had = new Set(base.contracts);
  const inX = new Set(x.contracts);
  const paidTwice = y.contracts.reduce((n, id) => n + (inX.has(id) && !had.has(id) ? contractPay(id) : 0), 0);
  const total = Math.max(earned(x), earned(y), earned(x) + earned(y) - earned(base) - paidTwice - (twice.markers ?? 0) + pay);

  const perks: Record<string, number> = {};
  for (const id of keysOf(x.perks, y.perks)) {
    const level = three(base.perks[id] ?? 0, x.perks[id] ?? 0, y.perks[id] ?? 0, Math.max);
    if (level) perks[id] = level;
  }
  /** Set members that can also be taken away: a removal on either side stands. */
  const items = (o: string[], p: string[], q: string[]): string[] =>
    union(p, q).filter((v) => three(o.includes(v), p.includes(v), q.includes(v), () => true));

  const progress: Record<string, number> = {};
  for (const [k, n] of Object.entries(maxima(x.progress, y.progress) as Record<string, number>)) {
    if (!contracts.includes(k)) progress[k] = n;
  }
  const weekly: MetaState['weekly'] = {};
  for (const week of keysOf(x.weekly, y.weekly).sort().reverse().slice(0, WEEKS_KEPT)) {
    const [p, q] = [x.weekly[week], y.weekly[week]];
    weekly[week] = !p || (q && (beats(q, p) || (!beats(p, q) && stable(q) > stable(p)))) ? q! : p;
  }
  const allDays = maxima(x.daily, y.daily) as Record<string, number>;
  const daily = Object.fromEntries(Object.keys(allDays).sort().slice(-DAYS_KEPT).map((d) => [d, allDays[d]!]));

  const rooms = items(base.rooms, x.rooms, y.rooms);
  const met = union(x.codex?.met, y.codex?.met);
  const read = union(x.codex?.read, y.codex?.read);
  const ended = joinEnded([], [...kept.values()]);

  const meta: MetaState = {
    version: META_VERSION,
    ...counters,
    markers: total - spent({ perks, rooms }),
    perks,
    rooms,
    mastery,
    totals,
    contracts,
    progress,
    unlocked: union(x.unlocked, y.unlocked),
    characters: union(x.characters, y.characters),
    seenVices: union(x.seenVices, y.seenVices),
    heard: items(base.heard, x.heard, y.heard),
    pinned: three(base.pinned, x.pinned, y.pinned, pick).filter((id) => !contracts.includes(id)),
    drink: three(base.drink, x.drink, y.drink, pick),
    grip: three(base.grip, x.grip, y.grip, pick),
    last: three(base.last, x.last, y.last, pick),
    history: mergeHistory(base, x, y),
    stakes: maxima(x.stakes, y.stakes),
    endless: maxima(x.endless, y.endless),
    bestAct: Math.max(x.bestAct, y.bestAct),
    bestHit: Math.max(x.bestHit, y.bestHit),
    daily,
    weekly,
    tutorialDone: x.tutorialDone || y.tutorialDone,
    ...(met.length || read.length ? { codex: { met, read } } : {}),
    ...(ended.length ? { ended } : {}),
  };
  return meta;
}

/**
 * Takes back purchases until the purse is not below zero: only ones the shared copy did not have, the cheapest one that
 * covers what is short, else the dearest, one level at a time.
 */
function undo(meta: MetaState, base: MetaState): Undone[] {
  const out: Undone[] = [];
  const offers = (from: MetaState): Undone[] => [
    ...PERKS.flatMap((p): Undone[] => {
      const level = meta.perks[p.id] ?? 0;
      return level > (from.perks[p.id] ?? 0) ? [{ kind: 'perk', id: p.id, level, price: p.costs[level - 1]! }] : [];
    }),
    ...meta.rooms.filter((r) => !from.rooms.includes(r)).map((r): Undone => ({ kind: 'room', id: r, price: ROOMS[r as RoomId]?.cost ?? 0 })),
  ];
  while (meta.markers < 0) {
    const fresh = offers(base);
    const open = (fresh.length ? fresh : offers({ ...meta, perks: {}, rooms: [] }))
      .sort((p, q) => p.price - q.price || (p.id < q.id ? -1 : 1));
    const gone = open.find((o) => o.price >= -meta.markers) ?? open.at(-1);
    if (!gone) { meta.markers = 0; break; }
    if (gone.kind === 'room') meta.rooms = meta.rooms.filter((r) => r !== gone.id);
    else if (gone.level! > 1) meta.perks[gone.id] = gone.level! - 1;
    else delete meta.perks[gone.id];
    meta.markers += gone.price;
    out.push(gone);
  }
  return out;
}

// ---------- The run ----------

/** A run already booked. The climb is booked apart, so a run waiting at the stairs is not over. */
const over = (ended: readonly Ended[], run: RunState): boolean => ended.some((e) => e.id === (run.beyond ? `${run.id}+` : run.id));

/** How far along a copy of one run is. Only for choosing between two copies that both moved. */
function further(a: Side, b: Side): Side {
  const depth = (s: Side): number[] => {
    const r = s.run!;
    return [r.beyond ? 1 : 0, r.beyond?.floor ?? 0, r.act, r.visited.length, r.stats.roomsCleared, r.stats.realTime, r.stats.worldTime, s.at];
  };
  const [p, q] = [depth(a), depth(b)];
  const i = p.findIndex((n, k) => n !== q[k]);
  return i < 0 ? (runKey(a) >= runKey(b) ? a : b) : p[i]! > q[i]! ? a : b;
}

type Choice = { from: Side | null } | { ask: true } | { drop: 'a' | 'b'; from: Side };

function chooseRun(base: Side, a: Side, b: Side, ended: readonly Ended[], keep?: 'a' | 'b'): Choice {
  const live = (s: Side): Side | null => (s.run && !over(ended, s.run) ? s : null);
  const [p, q] = [live(a), live(b)];
  if (runKey(a) === runKey(b)) return { from: p };
  if (runKey(a) === runKey(base)) return { from: q };
  if (runKey(b) === runKey(base)) return { from: p };
  if (!p || !q) return { from: p ?? q };
  const [r, s] = [p.run!, q.run!];
  if (r.id === s.id) return { from: further(p, q) };
  if (trivial(r) !== trivial(s)) return { from: trivial(r) ? q : p };
  if (trivial(r)) return { from: further(p, q) };
  if (!keep) return { ask: true };
  return keep === 'a' ? { drop: 'b', from: p } : { drop: 'a', from: q };
}

/** Walks away from a run on the side that holds it, as starting a new run there would. */
function walkAway(side: Side, at: number): Side {
  const meta = structuredClone(side.meta);
  settle(structuredClone(side.run!), meta, false, { at });
  return { ...side, meta, run: null, screen: null };
}

// ---------- The merge ----------

/**
 * Merges `a` and `b`, given what both once held. Giving them the other way round gives the same result. `keep` answers
 * the question of two different runs: the other is walked away from, once.
 */
export function merge(base: Side, a: Side, b: Side, keep?: 'a' | 'b'): Merged {
  const ended = [...(a.meta.ended ?? []), ...(b.meta.ended ?? [])];
  const run = chooseRun(base, a, b, ended, keep);
  if ('ask' in run) return { ask: true };
  const at = Math.max(a.at, b.at);
  if ('drop' in run) {
    if (run.drop === 'a') a = walkAway(a, at);
    else b = walkAway(b, at);
  }
  const from = run.from;
  const meta = mergeMeta(base.meta, a, b);
  // Goals that only the two together reach, such as a count of kills.
  judge({ meta, run: null, room: null, end: null });
  const undone = undo(meta, base.meta);
  const notes = new Map([...a.notes, ...b.notes].map((n) => [n.id, n]));
  const learned = union(a.learned, b.learned);
  const side: Side = {
    meta,
    run: from?.run ?? null,
    screen: from?.screen ?? null,
    learned,
    notes: [...notes.values()].filter((n) => !learned.includes(`note:${n.id}`)).sort((p, q) => (p.id < q.id ? -1 : 1)),
    at,
  };
  return { side, undone };
}

// ---------- Without a shared copy ----------

/**
 * `m` less what it does not share with `other`: the bookings and contracts only it has, and where both booked one run
 * and were paid differently, what it has above the lesser of each figure.
 */
function without(m: MetaState, other: MetaState): MetaState {
  const theirs = new Map((other.ended ?? []).map((e) => [e.id, e]));
  // Older than the oldest of a full list: dropped from it for room, not missing from it.
  const floor = (other.ended?.length ?? 0) >= ENDED_KEPT ? Math.min(...other.ended!.map((e) => e.n)) : 0;
  // Booked after the newest that both have is this one's own, however far behind the other's count it is. Taking it
  // for one dropped would leave it out of what is added, and lose it.
  const together = Math.max(0, ...(m.ended ?? []).filter((e) => theirs.has(e.id)).map((e) => e.n));
  const out = structuredClone(m);
  let total = earned(m);
  const less = (n: number, what: number): number => Math.max(0, n - what);
  out.ended = [];
  for (const mine of m.ended ?? []) {
    const also = theirs.get(mine.id);
    if (!also && mine.n < floor && mine.n <= together) continue;
    const shared = also ? booking(mine, also, Math.min) : null;
    if (shared) out.ended.push(shared);
    const own = (k: keyof Paid): number => less(mine.paid[k] ?? 0, shared?.paid[k] ?? 0);
    total -= own('markers');
    for (const k of COUNTERS) out[k] = less(out[k], own(k));
    for (const k of TOTALS) if (out.totals[k] !== undefined) out.totals[k] = less(out.totals[k]!, own(k));
    out.mastery[mine.character] = less(out.mastery[mine.character] ?? 0, own('xp'));
  }
  for (const id of keysOf(m.mastery) as CharacterId[]) total -= levelPay(m.mastery[id] ?? 0) - levelPay(out.mastery[id] ?? 0);
  out.contracts = m.contracts.filter((id) => other.contracts.includes(id));
  for (const id of m.contracts) if (!other.contracts.includes(id)) total -= contractPay(id);
  out.markers = total - spent(out);
  return out;
}

/**
 * A stand-in for the shared copy when none is known to be one, as after a read of an old document. It is worked out
 * from the bookings, so that only what one side did on its own is added to the other.
 */
export function common(a: Side, b: Side): Side {
  const [p, q] = [without(a.meta, b.meta), without(b.meta, a.meta)];
  const least = <K extends string>(x: Partial<Record<K, number>>, y: Partial<Record<K, number>>): Partial<Record<K, number>> => {
    const out: Partial<Record<K, number>> = {};
    for (const k of Object.keys(x) as K[]) if (y[k] !== undefined) out[k] = Math.min(x[k]!, y[k]!);
    return out;
  };
  const both = (x: readonly string[], y: readonly string[]): string[] => x.filter((v) => y.includes(v));
  const meta: MetaState = {
    ...p,
    runs: Math.min(p.runs, q.runs), wins: Math.min(p.wins, q.wins), upstairs: Math.min(p.upstairs, q.upstairs),
    totals: least(p.totals, q.totals) as Record<string, number>,
    mastery: least(p.mastery, q.mastery),
    perks: least(p.perks, q.perks) as Record<string, number>,
    rooms: both(p.rooms, q.rooms),
    heard: both(p.heard, q.heard),
    contracts: both(p.contracts, q.contracts),
    history: p.history.filter((r) => q.history.some((s) => stable(r) === stable(s))),
    // Unlike either side, so that each choice counts as made on both and the later one stands.
    pinned: ['?'], drink: '?', grip: '?', last: { ...p.last, deckId: '?' },
  };
  meta.markers = Math.min(earned(p), earned(q)) - spent(meta);
  return { meta, run: null, screen: null, learned: both(a.learned, b.learned), notes: [], at: 0 };
}

/**
 * For two careers with no shared past, or a tutorial beside a career: `into` keeps its markers, purchases, counts and
 * run, and takes from `from` what was unlocked, met, read and done best.
 */
export function join(into: Side, from: Side): Side {
  const [m, o] = [into.meta, from.meta];
  const contracts = union(m.contracts, o.contracts);
  const progress = Object.fromEntries(Object.entries(m.progress).filter(([k]) => !contracts.includes(k)));
  const met = union(m.codex?.met, o.codex?.met);
  const read = union(m.codex?.read, o.codex?.read);
  const meta: MetaState = {
    ...m,
    // No pay: these markers were earned, and perhaps spent, in the other career.
    contracts,
    progress,
    pinned: m.pinned.filter((id) => !contracts.includes(id)),
    unlocked: union(m.unlocked, o.unlocked),
    characters: union(m.characters, o.characters),
    seenVices: union(m.seenVices, o.seenVices),
    stakes: maxima(m.stakes, o.stakes),
    endless: maxima(m.endless, o.endless),
    bestAct: Math.max(m.bestAct, o.bestAct),
    bestHit: Math.max(m.bestHit, o.bestHit),
    daily: maxima(m.daily, o.daily) as Record<string, number>,
    tutorialDone: m.tutorialDone || o.tutorialDone,
    ...(met.length || read.length ? { codex: { met, read } } : {}),
  };
  const learned = union(into.learned, from.learned);
  const notes = new Map([...from.notes, ...into.notes].map((n) => [n.id, n]));
  return { ...into, meta, learned, notes: [...notes.values()].filter((n) => !learned.includes(`note:${n.id}`)) };
}
