// Persistence. Whatever is in storage, loading yields a usable value or null and never throws.
import type {
  ActMap, Card, CharacterId, HandType, MapNode, MetaState, NodeKind, PlayerStats, RunState, RunStats, Settings, Suit,
} from '../shared/types';
import { BASE_STATS } from '../sim/config';
import { HAND_ORDER } from '../sim/hands';
import { CHARACTERS } from './characters';
import { PERKS } from './perks';
import { FOILS } from './rewards';
import { MAX_STAKE } from './stakes';
import { viceById } from './vices';

/** The three calls used; a whole `Storage` fits too. */
export type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> & Partial<Storage>;

const KEY = { meta: 'deadhand.meta', run: 'deadhand.run', settings: 'deadhand.settings' };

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
function write(storage: StorageLike, key: string, value: unknown): void {
  // Private mode and full quotas throw; the game carries on unsaved.
  try { storage.setItem(key, JSON.stringify(value)); } catch { /* nothing to do */ }
}

// ---------- Meta ----------

const characterIds = CHARACTERS.map((c) => c.id);

export function loadMeta(storage: StorageLike): MetaState {
  const m = obj(read(storage, KEY.meta));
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
  return {
    version: 1,
    markers: whole(m.markers, 0),
    perks,
    characters: [...characters],
    stakes,
    seenVices: [...new Set(list(m.seenVices).filter((v): v is string => typeof v === 'string'))],
    runs: whole(m.runs, 0),
    wins: whole(m.wins, 0),
    bestAct: whole(m.bestAct, 0, 0, 3),
    bestHit: num(m.bestHit, 0),
    daily,
    tutorialDone: bool(m.tutorialDone, false),
  };
}
export const saveMeta = (storage: StorageLike, meta: MetaState): void => write(storage, KEY.meta, meta);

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
  return {
    kills: whole(s.kills, 0), handsPlayed: whole(s.handsPlayed, 0), bestHit: num(s.bestHit, 0),
    goldEarned: num(s.goldEarned, 0), damageTaken: num(s.damageTaken, 0), roomsCleared: whole(s.roomsCleared, 0),
    worldTime: num(s.worldTime, 0), realTime: num(s.realTime, 0), handCounts,
  };
}

export function loadRun(storage: StorageLike): RunState | null {
  const r = obj(read(storage, KEY.run));
  const character = oneOf(r.character, characterIds);
  const act = r.act === 1 || r.act === 2 || r.act === 3 ? r.act : null;
  if (r.version !== 1 || !character || !act || typeof r.seed !== 'string' || typeof r.rng !== 'number') return null;
  const map = readMap(r.map, act);
  const deck = list(r.deck).map(readCard);
  if (!map || deck.length === 0 || deck.some((c) => !c)) return null;
  const cards = deck as Card[];
  if (new Set(cards.map((c) => c.id)).size !== cards.length) return null;
  const ids = new Set(map.nodes.map((n) => n.id));
  const nodeId = typeof r.nodeId === 'number' && ids.has(r.nodeId) ? r.nodeId : null;
  if (r.nodeId !== null && nodeId === null) return null;

  const viceSlots = whole(r.viceSlots, 6, 1, 20);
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
  return {
    version: 1,
    seed: r.seed,
    rng: num(r.rng, 0, -0x80000000, 0x7fffffff) | 0,
    daily: bool(r.daily, false),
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
export const saveRun = (storage: StorageLike, run: RunState): void => write(storage, KEY.run, run);
export function clearRun(storage: StorageLike): void {
  try { storage.removeItem(KEY.run); } catch { /* blocked storage */ }
}
