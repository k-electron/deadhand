// Persistence. Whatever is in storage, loading yields a usable value or null and never throws.
import type { Screen } from '../game/contracts';
import type {
  ActMap, Card, CardPick, CharacterId, Ended, EventChoice, EventOutcome, HandType, LawId, Loadout, MapNode, MetaState, NodeKind, Offer,
  Paid, PlayerStats, RunRecord, RunState, RunStats, Settings, ShopItem, Suit,
} from '../shared/types';
import { BASE_STATS } from '../sim/config';
import { BOSS_STATS, ENEMY_STATS } from '../sim/enemyConfig';
import { HAND_ORDER } from '../sim/hands';
import { CHARACTERS } from './characters';
import { CONTRACTS, grant, judge } from './contracts';
import { LAWS } from './laws';
import { PERKS, refundFor } from './perks';
import { FOILS, LATE_SLOTS } from './rewards';
import { SIDEARMS } from './sidearms';
import { MAX_STAKE } from './stakes';
import { STEPS } from './steps';
import { viceById } from './vices';
import { WEEK } from './weekly';

/** The three calls used; a whole `Storage` fits too. */
export type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> & Partial<Storage>;

export const KEY = {
  meta: 'deadhand.meta', run: 'deadhand.run', settings: 'deadhand.settings',
  /**
   * A second copy of what save version 2 added. A tab still running the old build rewrites the
   * progress without these fields; they come back from here.
   */
  career: 'deadhand.career',
  /** The progress exactly as an older version left it, kept in case an upgrade got something wrong. */
  backup: 'deadhand.meta.v1',
  backup2: 'deadhand.meta.v2',
  /** The room or reward the run is in the middle of. */
  screen: 'deadhand.screen',
  /** Which tab last started or continued the run; only that one may write it. */
  owner: 'deadhand.tab',
  /** Second copies, read only when the first is there but cannot be. */
  metaSpare: 'deadhand.meta.bak',
  runSpare: 'deadhand.run.bak',
  /** Terms met and read. A key of its own, so that a tab still running an older build cannot lose it. */
  codex: 'deadhand.codex',
  /** Explanations already given (written by the controller). */
  learned: 'deadhand.learned',
  /** What an upgrade has to tell the player and has not yet. */
  notes: 'deadhand.notes',
  /** Runs booked and what each paid. A key of its own, as for the Codex. */
  ended: 'deadhand.ended',
  /** When a run was last played here, for telling profiles apart. */
  played: 'deadhand.played',
  /**
   * Several keys being changed as one, by an upgrade, a moved save or a cloud save: finished at the next start if it was
   * cut off. See `writeTogether`.
   */
  upgrading: 'deadhand.upgrading',
};

// ---------- Changing several keys as one ----------

/** What to store under each key. Null takes the key away. */
export type Changes = Record<string, string | null>;
/** Those keys as they were and as they are to be. */
interface Journal { was: Changes; set: Changes }

/** What frees room goes first, so that nothing on the way takes more than the larger of before and after. */
function put(storage: StorageLike, to: Changes): void {
  const grows = ([k, v]: [string, string | null]): number => (v === null ? -k.length : v.length) - (storage.getItem(k)?.length ?? -k.length);
  const order = Object.entries(to).map((e) => [e, grows(e)] as const).sort((a, b) => a[1] - b[1]);
  for (const [[k, v]] of order) {
    if (v === null) storage.removeItem(k);
    else if (storage.getItem(k) !== v) storage.setItem(k, v);
  }
}

/**
 * Stores all of these or none: what is to be written is noted first, so that a page closed half way through is finished
 * at the next start. Throws when it could not be done, and then nothing is changed. `note` is where that is kept.
 */
export function writeTogether(storage: StorageLike, changes: Changes, note = KEY.upgrading): void {
  if (!finishWrites(storage, note)) throw new Error('an earlier change could not be finished');
  const journal: Journal = { was: {}, set: {} };
  for (const [k, v] of Object.entries(changes)) {
    const old = storage.getItem(k);
    if (old === v) continue;
    journal.was[k] = old;
    journal.set[k] = v;
  }
  if (!Object.keys(journal.set).length) return;
  storage.setItem(note, JSON.stringify(journal));
  try {
    put(storage, journal.set);
  } catch (err) {
    // Put back as it was. If even that fails, the note stays and the next start finishes the job.
    try {
      put(storage, journal.was);
      storage.removeItem(note);
    } catch { /* kept for later */ }
    throw err;
  }
  try { storage.removeItem(note); } catch { /* found finished at the next start */ }
}

const isChanges = (v: unknown): v is Changes =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
  && Object.entries(v).every(([k, x]) => /^deadhand2?\./.test(k) && (x === null || typeof x === 'string'));

/**
 * Finishes a change that was cut off: forward, or back if there is no room to go forward. False when neither can be done
 * yet. To be called before progress is read. One that something else has written over since is not finished: what had
 * been done of it is taken back, and what was written meanwhile is left.
 */
export function finishWrites(storage: StorageLike, note = KEY.upgrading): boolean {
  try {
    const raw = storage.getItem(note);
    if (raw === null) return true;
    const { was, set } = obj(read(storage, note)) as Partial<Journal>;
    if (isChanges(was) && isChanges(set)) {
      const keys = Object.keys(set).filter((k) => was[k] !== undefined);
      const now = (k: string): string | null => storage.getItem(k);
      if (keys.every((k) => now(k) === was[k] || now(k) === set[k])) {
        try {
          put(storage, set);
        } catch {
          put(storage, was);
        }
      } else if (keys.some((k) => was[k] !== set[k] && now(k) === was[k])) {
        put(storage, Object.fromEntries(keys.filter((k) => now(k) === set[k]).map((k) => [k, was[k]!])));
      }
    }
    storage.removeItem(note);
    return true;
  } catch {
    return false;
  }
}

// ---------- Untrusted values ----------

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Obj) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const num = (v: unknown, fallback: number, lo = 0, hi = Number.MAX_SAFE_INTEGER): number =>
  (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback);
const whole = (v: unknown, fallback: number, lo = 0, hi?: number): number => Math.floor(num(v, fallback, lo, hi));
const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback);
const oneOf = <T extends string>(v: unknown, xs: readonly T[]): T | null => (xs.includes(v as T) ? (v as T) : null);

function read(storage: StorageLike, key: string): unknown {
  try {
    return JSON.parse(storage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}
/** Something is stored under `key`, readable or not. */
function present(storage: StorageLike, key: string): boolean {
  try { return storage.getItem(key) !== null; } catch { return false; }
}
function write(storage: StorageLike, key: string, value: unknown): void {
  // Private mode and full quotas throw; the game carries on unsaved.
  try { storage.setItem(key, JSON.stringify(value)); } catch { /* nothing to do */ }
}

// ---------- Versions ----------

/** The version a stored career or run says it is; 0 when it says nothing that can be read. */
export function versionIn(raw: string | null | undefined): number {
  try {
    const v = Number(obj(JSON.parse(raw ?? 'null')).version);
    return Number.isFinite(v) ? v : 0;
  } catch {
    return 0;
  }
}
const versionAt = (storage: StorageLike, key: string): number => {
  try { return versionIn(storage.getItem(key)); } catch { return 0; }
};

/** The progress stored here was written by a newer build than this one, which may therefore change none of it. */
export const newerStored = (storage: StorageLike): boolean =>
  versionAt(storage, KEY.meta) > META_VERSION || versionAt(storage, KEY.metaSpare) > META_VERSION
  || versionAt(storage, KEY.run) > RUN_VERSION || versionAt(storage, KEY.runSpare) > RUN_VERSION;

// ---------- Meta ----------

/** Goes up with each step in steps.ts, by itself. */
export const META_VERSION = Math.max(3, ...STEPS.map((step) => step.to));
export const RUN_VERSION = 3;
/** The version that added what the second copy in `career` holds. */
const CAREER_VERSION = 2;
export const HISTORY_KEPT = 30;
export const ENDED_KEPT = 100;
const PAID: readonly (keyof Paid)[] = ['markers', 'xp', 'runs', 'wins', 'played', 'losses', 'kills', 'flushes', 'clean', 'dealer', 'upstairs'];

const characterIds = CHARACTERS.map((c) => c.id);
const sidearmIds = SIDEARMS.map((g) => g.id);

/** Far more than any list here grows to: one that long did not come from the game, and would be slow to work with. */
const LISTED = 2000;
const strings = (v: unknown): string[] => [...new Set(list(v).filter((x): x is string => typeof x === 'string'))].slice(0, LISTED);
const counts = (v: unknown): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const [k, n] of Object.entries(obj(v)).slice(0, LISTED)) if (typeof n === 'number' && Number.isFinite(n)) out[k] = num(n, 0);
  return out;
};
const text = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const readId = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 && v.length <= 64 ? v : null);

function readLoadout(v: unknown): Loadout {
  const l = obj(v);
  return {
    character: oneOf(l.character, characterIds) ?? 'gunslinger',
    sidearm: oneOf(l.sidearm, sidearmIds) ?? 'peacemaker',
    deckId: text(l.deckId) ?? 'standard',
    sidegrade: l.sidegrade === true,
  };
}

const LOSSES = ['touch', 'blast', 'pellet', 'card', 'shard', 'slug', 'walked', 'closed'] as const;

function readRecord(v: unknown): RunRecord | null {
  const r = obj(v);
  const character = oneOf(r.character, characterIds);
  if (!character) return null;
  const id = readId(r.id);
  return {
    character,
    sidearm: oneOf(r.sidearm, sidearmIds) ?? 'peacemaker',
    stake: whole(r.stake, 0, 0, MAX_STAKE),
    won: r.won === true,
    daily: r.daily === true,
    act: whole(r.act, 1, 1, 3),
    rooms: whole(r.rooms, 0),
    bestHit: num(r.bestHit, 0),
    seed: text(r.seed) ?? '',
    killer: typeof r.killer === 'string' && (Object.hasOwn(ENEMY_STATS, r.killer) || Object.hasOwn(BOSS_STATS, r.killer))
      ? (r.killer as RunRecord['killer']) : null,
    ...(oneOf(r.how, LOSSES) ? { how: oneOf(r.how, LOSSES)! } : {}),
    // With an id, 0 rooms past the House is kept too: it says that the climb has been booked.
    ...(whole(r.beyond, 0) || (id && r.beyond === 0) ? { beyond: whole(r.beyond, 0) } : {}),
    ...(r.weekly === true ? { weekly: true } : {}),
    ...(id ? { id } : {}),
    ...(whole(r.at, 0) ? { at: whole(r.at, 0) } : {}),
  };
}

function readEnded(v: unknown): Ended[] {
  const out: Ended[] = [];
  for (const raw of list(v)) {
    const e = obj(raw);
    const id = typeof e.id === 'string' && e.id.length > 0 && e.id.length <= 65 ? e.id : null;
    const character = oneOf(e.character, characterIds);
    if (!id || !character) continue;
    const paid: Paid = {};
    for (const k of PAID) {
      const n = whole(obj(e.paid)[k], 0);
      if (n) paid[k] = n;
    }
    out.push({ id, n: whole(e.n, 0), character, paid });
  }
  return out;
}

/** The newest booked runs of both lists, one entry an id: `fresh` speaks for an id that both hold. */
export function joinEnded(kept: readonly Ended[], fresh: readonly Ended[]): Ended[] {
  const by = new Map([...kept, ...fresh].map((e) => [e.id, e]));
  return [...by.values()].sort((a, b) => b.n - a.n || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).slice(0, ENDED_KEPT);
}

/** A career from before contracts that has not been rewritten yet. */
export function needsUpgrade(storage: StorageLike): boolean {
  const m = obj(read(storage, KEY.meta));
  return m.version === 1 && Number(m.runs) > 0 && read(storage, KEY.career) === null;
}

/** The stored list, joined with `more`. Undefined while neither holds one. */
function codexIn(storage: StorageLike, more?: MetaState['codex']): MetaState['codex'] {
  const stored = read(storage, KEY.codex);
  if (stored === null && !more) return undefined;
  const join = (key: 'met' | 'read'): string[] => [...new Set([...strings(obj(stored)[key]), ...(more?.[key] ?? [])])].slice(0, 1000);
  return { met: join('met'), read: join('read') };
}

export function loadMeta(storage: StorageLike): MetaState {
  let m = obj(read(storage, KEY.meta));
  // Scrambled, not merely absent: take the second copy rather than start the career again.
  if (!Object.keys(m).length && present(storage, KEY.meta)) m = obj(read(storage, KEY.metaSpare));
  const perks: Record<string, number> = {};
  for (const p of PERKS) {
    const level = whole(obj(m.perks)[p.id], 0, 0, p.costs.length);
    if (level) perks[p.id] = level;
  }
  const characters = new Set<CharacterId>(['gunslinger']);
  for (const c of list(m.characters)) {
    const id = oneOf(c, characterIds);
    if (id) characters.add(id);
  }
  const stakes: MetaState['stakes'] = {};
  for (const id of characterIds) {
    const s = whole(obj(m.stakes)[id], 0, 0, MAX_STAKE);
    if (s) stakes[id] = s;
  }
  const daily: Record<string, number> = {};
  for (const [day, rooms] of Object.entries(obj(m.daily))) daily[day] = whole(rooms, 0);

  // A version 1 save carries none of what follows: take the second copy, if an old tab left one behind.
  const career = whole(m.version, 1, 1) >= CAREER_VERSION ? m : obj(read(storage, KEY.career));
  const mastery: MetaState['mastery'] = {};
  for (const id of characterIds) {
    const xp = whole(obj(career.mastery)[id], 0);
    if (xp) mastery[id] = xp;
  }
  const endless: MetaState['endless'] = {};
  for (const id of characterIds) {
    const floor = whole(obj(career.endless)[id], 0);
    if (floor) endless[id] = floor;
  }
  const weekly: MetaState['weekly'] = {};
  for (const [week, raw] of Object.entries(obj(career.weekly))) {
    const best = obj(raw);
    if (WEEK.test(week)) weekly[week] = { won: best.won === true, rooms: whole(best.rooms, 0), seconds: whole(best.seconds, 0) };
  }
  const meta: MetaState = {
    version: META_VERSION,
    markers: whole(m.markers, 0) + refundFor(obj(m.perks)),
    perks,
    characters: [...characters],
    stakes,
    seenVices: strings(m.seenVices),
    runs: whole(m.runs, 0),
    wins: whole(m.wins, 0),
    bestAct: whole(m.bestAct, 0, 0, 3),
    bestHit: num(m.bestHit, 0),
    daily,
    weekly,
    upstairs: whole(career.upstairs, 0),
    endless,
    tutorialDone: bool(m.tutorialDone, false),
    unlocked: strings(career.unlocked),
    contracts: strings(career.contracts),
    progress: counts(career.progress),
    pinned: strings(career.pinned).slice(0, 3),
    totals: counts(career.totals),
    mastery,
    rooms: strings(career.rooms),
    drink: text(career.drink),
    grip: text(career.grip),
    last: readLoadout(career.last),
    history: list(career.history).map(readRecord).filter((r): r is RunRecord => !!r).slice(0, HISTORY_KEPT),
    heard: strings(career.heard),
  };
  if (career !== m && !Object.keys(career).length) upgradeFromV1(meta);
  const codex = codexIn(storage);
  if (codex) meta.codex = codex;
  const ended = readEnded(read(storage, KEY.ended));
  if (ended.length) meta.ended = joinEnded([], ended);
  // Each of these follows from another, so damage to one list costs nothing.
  for (const x of CONTRACTS) if (meta.contracts.includes(x.id)) grant(meta, x.reward);
  for (const key of [...meta.unlocked]) {
    const id = oneOf(key.replace(/^character:/, ''), characterIds);
    if (id && key.startsWith('character:') && !meta.characters.includes(id)) meta.characters.push(id);
  }
  return meta;
}

/**
 * Version 1 to 2: contracts now gate part of the pools, so whatever this player already had access
 * to is granted outright. What their record proves is then paid like any finished contract.
 */
function upgradeFromV1(meta: MetaState): void {
  if (meta.runs === 0 && meta.seenVices.length === 0 && meta.characters.length === 1) return;
  for (const x of CONTRACTS) {
    const [kind, id] = x.reward.split(':') as [string, string];
    const offered = kind === 'vice' && meta.seenVices.includes(id);
    const met = meta.runs > 0 && (kind === 'event' || kind === 'foil');
    const seated = kind === 'character' && meta.characters.includes(id as CharacterId);
    if (offered || met || seated) grant(meta, x.reward);
    if (seated) meta.contracts.push(x.id);
  }
  meta.totals = { played: meta.runs, losses: Math.max(0, meta.runs - meta.wins) };
  // The whole board, posted or not: what the record already proves is theirs.
  judge({ meta, run: null, room: null, end: null }, CONTRACTS);
}

export function saveMeta(storage: StorageLike, meta: MetaState): void {
  // Written by a newer build than this one: leave it alone.
  if (versionAt(storage, KEY.meta) > META_VERSION) return;
  const stored = obj(read(storage, KEY.meta));
  if (stored.version === 1 && read(storage, KEY.backup) === null) write(storage, KEY.backup, stored);
  if (stored.version === 2 && read(storage, KEY.backup2) === null) write(storage, KEY.backup2, stored);
  const { ended, ...career } = meta;
  // Only ever added to, as the Codex is. Before the career, so that no run is counted and not listed.
  if (ended) write(storage, KEY.ended, joinEnded(readEnded(read(storage, KEY.ended)), ended));
  write(storage, KEY.meta, career);
  write(storage, KEY.metaSpare, career);
  // Only ever added to: a copy read a while ago must not take back what another tab has met since.
  if (meta.codex) write(storage, KEY.codex, codexIn(storage, meta.codex));
  const { unlocked, contracts, progress, pinned, totals, mastery, rooms, drink, grip, last, history, heard, upstairs, endless, weekly } = meta;
  write(storage, KEY.career, { unlocked, contracts, progress, pinned, totals, mastery, rooms, drink, grip, last, history, heard, upstairs, endless, weekly });
}

// ---------- Settings ----------

export function loadSettings(storage: StorageLike): Settings {
  const s = obj(read(storage, KEY.settings));
  return {
    master: num(s.master, 0.8, 0, 1),
    music: num(s.music, 0.6, 0, 1),
    sfx: num(s.sfx, 0.8, 0, 1),
    shake: num(s.shake, 1, 0, 1),
    reducedMotion: bool(s.reducedMotion, false),
    bigSuits: bool(s.bigSuits, false),
    damageNumbers: bool(s.damageNumbers, true),
    autoSort: oneOf(s.autoSort, ['rank', 'suit', 'off'] as const) ?? 'rank',
  };
}
export const saveSettings = (storage: StorageLike, settings: Settings): void => write(storage, KEY.settings, settings);

// ---------- Run ----------

const SUITS: readonly Suit[] = ['S', 'H', 'D', 'C'];
const KINDS: readonly NodeKind[] = ['fight', 'elite', 'shop', 'rest', 'event', 'treasure', 'boss'];
const STAT_KEYS = Object.keys(BASE_STATS) as (keyof PlayerStats)[];

function readCard(v: unknown): Card | null {
  const c = obj(v);
  const suit = oneOf(c.suit, SUITS);
  const rank = whole(c.rank, 0, 0, 99);
  const id = whole(c.id, 0);
  if (!suit || rank < 2 || rank > 14 || id < 1) return null;
  return { id, rank: rank as Card['rank'], suit, foil: oneOf(c.foil, FOILS) };
}

function readMap(v: unknown, act: 1 | 2 | 3): ActMap | null {
  const m = obj(v);
  const nodes: MapNode[] = [];
  for (const raw of list(m.nodes)) {
    const n = obj(raw);
    const kind = oneOf(n.kind, KINDS);
    if (!kind) return null;
    nodes.push({
      id: whole(n.id, -1, -1), row: whole(n.row, 0), col: whole(n.col, 0), kind,
      next: list(n.next).map((x) => whole(x, -1, -1)),
    });
  }
  const ids = new Set(nodes.map((n) => n.id));
  if (m.act !== act || ids.size !== nodes.length || !nodes.some((n) => n.kind === 'boss')) return null;
  if (nodes.some((n) => n.next.some((x) => !ids.has(x)) || (n.kind !== 'boss' && n.next.length === 0))) return null;
  return { act, rows: whole(m.rows, 7, 1), nodes };
}

function readStats(v: unknown): RunStats {
  const s = obj(v);
  const handCounts: RunStats['handCounts'] = {};
  for (const h of HAND_ORDER) {
    const n = whole(obj(s.handCounts)[h], 0);
    if (n) handCounts[h] = n;
  }
  const hurtBy: NonNullable<RunStats['hurtBy']> = {};
  for (const k of Object.keys({ ...ENEMY_STATS, ...BOSS_STATS }) as (keyof typeof hurtBy)[]) {
    const n = num(obj(s.hurtBy)[k], 0);
    if (n > 0) hurtBy[k] = n;
  }
  return {
    kills: whole(s.kills, 0), handsPlayed: whole(s.handsPlayed, 0), bestHit: num(s.bestHit, 0),
    goldEarned: num(s.goldEarned, 0), damageTaken: num(s.damageTaken, 0), roomsCleared: whole(s.roomsCleared, 0),
    worldTime: num(s.worldTime, 0), realTime: num(s.realTime, 0), handCounts,
    ...(Object.keys(hurtBy).length ? { hurtBy } : {}),
  };
}

function readBeyond(v: unknown): RunState['beyond'] {
  const b = obj(v);
  const mode = oneOf(b.mode, ['stairs', 'upstairs', 'endless'] as const);
  if (!mode) return null;
  const c = obj(b.counted);
  return {
    mode, floor: whole(b.floor, 0), choosing: b.choosing === true,
    counted: {
      rooms: whole(c.rooms, 0), kills: whole(c.kills, 0), flushes: whole(c.flushes, 0),
      clean: whole(c.clean, 0), dealer: whole(c.dealer, 0), contracts: whole(c.contracts, 0),
    },
  };
}

export function loadRun(storage: StorageLike): RunState | null {
  let r = obj(read(storage, KEY.run));
  // As for the meta. A finished run is removed outright, so the spare never brings one back.
  if (!Object.keys(r).length && present(storage, KEY.run)) r = obj(read(storage, KEY.runSpare));
  const character = oneOf(r.character, characterIds);
  const act = r.act === 1 || r.act === 2 || r.act === 3 ? r.act : null;
  // Version 1 runs resume as they were: the plain gun's nearest heir, their own deck, the full pools.
  // Version 2 runs have opened no doors and hold no aces; the doors themselves are read off the map.
  if (![1, 2, RUN_VERSION].includes(r.version as number) || !character || !act || typeof r.seed !== 'string' || typeof r.rng !== 'number') return null;
  const map = readMap(r.map, act);
  const deck = list(r.deck).map(readCard);
  if (!map || deck.length === 0 || deck.some((c) => !c)) return null;
  const cards = deck as Card[];
  if (new Set(cards.map((c) => c.id)).size !== cards.length) return null;
  const ids = new Set(map.nodes.map((n) => n.id));
  const nodeId = typeof r.nodeId === 'number' && ids.has(r.nodeId) ? r.nodeId : null;
  if (r.nodeId !== null && nodeId === null) return null;

  // Runs already in the last act when the seventh slot came in have earned it too.
  const viceSlots = Math.max(whole(r.viceSlots, 6, 1, 20), act === 3 ? LATE_SLOTS : 1);
  const vices: RunState['vices'] = [];
  for (const raw of list(r.vices)) {
    const v = obj(raw);
    // A vice that no longer exists is dropped rather than losing the run.
    if (typeof v.id !== 'string' || !viceById(v.id) || vices.some((o) => o.id === v.id)) continue;
    vices.push({ id: v.id, n: num(v.n, 0, -Number.MAX_SAFE_INTEGER) });
  }
  const mods: Partial<PlayerStats> = {};
  for (const k of STAT_KEYS) {
    const v = obj(r.mods)[k];
    if (typeof v === 'number' && Number.isFinite(v)) mods[k] = v;
  }
  const maxHp = whole(r.maxHp, 6, 1, 99);
  const runId = readId(r.id);
  return {
    version: 3,
    ...(runId ? { id: runId } : {}),
    door: nodeId !== null && r.door === nodeId ? nodeId : null,
    aces: [...new Set(list(r.aces).filter((x): x is number => x === 1 || x === 2 || x === 3))],
    beyond: act === 3 ? readBeyond(r.beyond) : null,
    laws: strings(r.laws).filter((id): id is LawId => LAWS.some((l) => l.id === id)),
    sidearm: oneOf(r.sidearm, sidearmIds) ?? 'peacemaker',
    deckId: text(r.deckId) ?? 'standard',
    sidegrade: r.sidegrade === true,
    drink: text(r.drink),
    grip: text(r.grip),
    locked: strings(r.locked),
    tally: counts(r.tally),
    done: strings(r.done),
    seed: r.seed,
    rng: num(r.rng, 0, -0x80000000, 0x7fffffff) | 0,
    daily: bool(r.daily, false),
    ...(r.green === true ? { green: true as const } : {}),
    weekly: typeof r.weekly === 'string' && WEEK.test(r.weekly) ? r.weekly : null,
    character,
    stake: whole(r.stake, 0, 0, MAX_STAKE),
    act,
    map,
    nodeId,
    visited: list(r.visited).filter((x): x is number => typeof x === 'number' && ids.has(x)),
    hp: whole(r.hp, maxHp, 1, maxHp),
    maxHp,
    blood: whole(r.blood, 0),
    gold: whole(r.gold, 0),
    deck: cards,
    nextCardId: Math.max(whole(r.nextCardId, 1, 1), ...cards.map((c) => c.id + 1)),
    vices: vices.slice(0, viceSlots),
    viceSlots,
    handLevels: Object.fromEntries(HAND_ORDER.map((h) => [h, whole(obj(r.handLevels)[h], 1, 1)])) as Record<HandType, number>,
    mods,
    removalsBought: whole(r.removalsBought, 0),
    stats: readStats(r.stats),
  };
}
export function saveRun(storage: StorageLike, run: RunState): void {
  write(storage, KEY.run, run);
  write(storage, KEY.runSpare, run);
}
export function clearRun(storage: StorageLike): void {
  try {
    storage.removeItem(KEY.run);
    storage.removeItem(KEY.runSpare);
  } catch { /* blocked storage */ }
}

// ---------- The screen in progress ----------

/** Screens a reload returns to. `combat` means the room was entered but not yet decided. */
export type SavedScreen = Extract<Screen, { id: 'combat' | 'reward' | 'shop' | 'rest' | 'event' }>;
export interface SavedSession { screen: SavedScreen; pick: CardPick | null }

const where = (run: RunState): string => `${run.seed}|${run.act}|${run.nodeId}`;

const str = (v: unknown): v is string => typeof v === 'string';
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function readOffer(v: unknown): Offer | null {
  const o = obj(v);
  switch (o.kind) {
    case 'vice': return str(o.viceId) && viceById(o.viceId) ? { kind: 'vice', viceId: o.viceId } : null;
    case 'trick': { const hand = oneOf(o.hand, HAND_ORDER); return hand ? { kind: 'trick', hand } : null; }
    case 'card': {
      const card = readCard({ ...obj(o.card), id: 1 });
      return card ? { kind: 'card', card: { ...card, id: 0 } } : null;
    }
    case 'gold': case 'heal': case 'maxHp': return finite(o.amount) ? { kind: o.kind, amount: o.amount } : null;
    default: return null;
  }
}

function readPick(v: unknown): CardPick | null {
  const p = obj(v);
  const action = oneOf(p.action, ['remove', 'duplicate', 'foil'] as const);
  const count = whole(p.count, 0, 0, 5);
  if (!action || count < 1) return null;
  const foil = oneOf(p.foil, FOILS);
  return foil ? { action, count, foil } : { action, count };
}

const readOutcome = (v: unknown): EventOutcome | undefined => {
  const text = obj(v).text;
  return str(text) ? { text } : undefined;
};

function readChoices(v: unknown): EventChoice[] | null {
  const out: EventChoice[] = [];
  for (const raw of list(v)) {
    const { label, detail, disabled } = obj(raw);
    if (!str(label) || !str(detail)) return null;
    out.push(str(disabled) ? { label, detail, disabled } : { label, detail });
  }
  return out.length ? out : null;
}

function readScreen(v: unknown): SavedScreen | null {
  const s = obj(v);
  switch (s.id) {
    case 'combat': return { id: 'combat' };
    case 'rest': {
      const outcome = readOutcome(s.outcome);
      return outcome ? { id: 'rest', outcome } : { id: 'rest' };
    }
    case 'reward': {
      const choices = list(s.choices).map(readOffer);
      if (!choices.length || choices.some((c) => !c) || s.taken === true) return null;
      return { id: 'reward', gold: whole(s.gold, 0), choices: choices as Offer[], taken: false, ...(s.spare === true ? { spare: true } : {}) };
    }
    case 'shop': {
      const shop = obj(s.shop);
      const items: ShopItem[] = [];
      for (const raw of list(shop.items)) {
        const it = obj(raw);
        const offer = readOffer(it.offer);
        if (!offer || !finite(it.price)) return null;
        items.push({ offer, price: it.price, sold: it.sold === true });
      }
      if (!items.length || !finite(shop.removalPrice) || !finite(shop.rerollPrice)) return null;
      return {
        id: 'shop',
        shop: { items, removalPrice: shop.removalPrice, rerollPrice: shop.rerollPrice, removalUsed: shop.removalUsed === true },
      };
    }
    case 'event': {
      const e = obj(s.event);
      const choices = readChoices(e.choices);
      if (!str(e.id) || !str(e.title) || !str(e.text) || !choices) return null;
      const event = { id: e.id, title: e.title, text: e.text, choices };
      const outcome = readOutcome(s.outcome);
      return outcome ? { id: 'event', event, outcome } : { id: 'event', event };
    }
    default: return null;
  }
}

export function saveSession(storage: StorageLike, run: RunState, screen: SavedScreen, pick: CardPick | null): void {
  write(storage, KEY.screen, { at: where(run), ...(run.id ? { id: run.id } : {}), screen, pick });
}
/** The saved screen, or null if there is none that belongs to this run's current room. */
export function loadSession(storage: StorageLike, run: RunState): SavedSession | null {
  const s = obj(read(storage, KEY.screen));
  if (s.at !== undefined && s.at !== where(run)) return null;
  // Two attempts at one seed stand in the same room; the id, where both have one, tells them apart.
  if (typeof s.id === 'string' && run.id && s.id !== run.id) return null;
  const screen = readScreen(s.screen);
  return screen ? { screen, pick: readPick(s.pick) } : null;
}
export function clearSession(storage: StorageLike): void {
  try { storage.removeItem(KEY.screen); } catch { /* blocked storage */ }
}

// ---------- Two tabs ----------

export const stampPlayed = (storage: StorageLike): void => write(storage, KEY.played, Date.now());
export const claimRun = (storage: StorageLike, tab: string): void => write(storage, KEY.owner, tab);
export function ownsRun(storage: StorageLike, tab: string): boolean {
  const owner = read(storage, KEY.owner);
  return owner === null || owner === tab;
}
export function runOwner(storage: StorageLike): string | null {
  const owner = read(storage, KEY.owner);
  return typeof owner === 'string' ? owner : null;
}
