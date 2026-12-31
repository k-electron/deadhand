// The outer loop: start a run, walk the map, finish it. This module is the run layer's public face.
import { hashSeed } from '../shared/rng';
import type { Beyond, CharacterId, HandType, LawId, MapNode, MetaState, Paid, RunRecord, RunState, SidearmId } from '../shared/types';
import { HAND_ORDER } from '../sim/hands';
import { markedDoors } from '../sim/director';
import { served } from './bar';
import { characterById } from './characters';
import { judge, lockedFor, played } from './contracts';
import { deckOf, SIDEGRADES } from './decks';
import { addMastery, ownsDeck, ownsSidegrade, xpFor, type MasteryGain } from './mastery';
import { lawChoices } from './laws';
import { beats, weeklyTable } from './weekly';
import { generateClimb, generateMap } from './map';
import { PERKS } from './perks';
import { HISTORY_KEPT, joinEnded } from './save';
import { SIDEARMS, STARTING_SIDEARMS } from './sidearms';
import { LATE_SLOTS } from './rewards';
import { healAfterStake, MAX_STAKE, STAKES } from './stakes';

export { CHARACTERS } from './characters';
export { buyPerk, PERKS } from './perks';
export { resolvePick, rest, restOptions } from './rest';
export { applyOffer, describeOffer, LATE_SLOTS, rollRewards } from './rewards';
export { buy, buyRemoval, moveVice, rerollShop, rollShop, sellPrice, sellVice } from './shop';
export { chooseEvent, refreshEvent, rollEvent } from './events';
export { STAKES } from './stakes';
export { playerStats } from './stats';
export { markedDoors } from '../sim/director';
export { LAWS, lawById, lawChoices } from './laws';
export { weekOf, weeklyTable } from './weekly';
export { SIDEARMS, sidearmById } from './sidearms';

export const VICE_SLOTS = 6;
export const BOSS_BREATHER = 2;
const WEEKS_KEPT = 30;
export const DAYS_KEPT = 400;
/** Marked doors to have won, one an act, for the stairs to open. */
export const ACES = 3;

export const ownsSidearm = (meta: MetaState, id: SidearmId): boolean =>
  STARTING_SIDEARMS.includes(id) || !!meta.unlocked?.includes(`sidearm:${id}`);

export function newRun(o: {
  character: CharacterId; stake: number; seed: string; daily: boolean; meta: MetaState; sidearm?: SidearmId;
  deckId?: string; sidegrade?: boolean;
  /** Plays that week's table: its character, seed and law, at stake 0, with nothing bought. */
  week?: string;
  /** Tells this run from every other. Made by the caller: it takes no part in the run's own luck. */
  id?: string;
}): RunState {
  const table = o.week ? weeklyTable(o.week) : null;
  const character = characterById(table?.character ?? o.character);
  const stake = table ? 0 : Math.min(MAX_STAKE, Math.max(0, Math.floor(o.stake) || 0));
  // A daily or weekly run is the same for everyone: house deck, no side-grade, nothing poured.
  const shared = o.daily || !!table;
  const chosen = deckOf(character.id, !shared && o.deckId && ownsDeck(o.meta, character.id, o.deckId) ? o.deckId : 'standard');
  const sidegrade = !shared && !!o.sidegrade && ownsSidegrade(o.meta, character.id);
  const side = sidegrade ? SIDEGRADES[character.id] : null;
  const deck = chosen.build();
  const { drink, grip } = shared ? { drink: null, grip: null } : served(o.meta);
  // Stake, side-grade and drink can together take more than a character has: one heart is the least anyone sits down with.
  const hp = Math.max(1, character.hp - (stake >= 4 ? 1 : 0) + chosen.hp + (side?.hp ?? 0) + (drink?.hp ?? 0));
  const sidearm = SIDEARMS.find((g) => !table && g.id === o.sidearm && ownsSidearm(o.meta, g.id))?.id ?? 'peacemaker';
  const seed = table?.seed ?? o.seed;
  const run: RunState = {
    version: 3,
    ...(o.id ? { id: o.id } : {}),
    door: null,
    aces: [],
    beyond: null,
    laws: table ? [table.law.id] : [],
    weekly: o.week ?? null,
    sidearm,
    deckId: chosen.id,
    sidegrade,
    drink: drink?.id ?? null,
    grip: grip?.id ?? null,
    // A daily run is the same for everyone, so it draws from the whole of every pool.
    locked: shared ? [] : lockedFor(o.meta),
    tally: {},
    done: [],
    seed,
    rng: hashSeed(seed),
    daily: o.daily,
    ...(!shared && stake === 0 && !o.meta.totals?.dealer && o.meta.bestAct <= 1 ? { green: true as const } : {}),
    character: character.id,
    stake,
    act: 1,
    map: { act: 1, rows: 0, nodes: [] },
    nodeId: null,
    visited: [],
    hp, maxHp: hp,
    blood: 0,
    gold: character.gold ?? 0,
    deck,
    nextCardId: deck.length + 1,
    vices: character.vices.map((id) => ({ id, n: 0 })),
    viceSlots: VICE_SLOTS,
    handLevels: Object.fromEntries(HAND_ORDER.map((h) => [h, 1])) as Record<HandType, number>,
    mods: { ...character.mods },
    removalsBought: 0,
    stats: {
      kills: 0, handsPlayed: 0, bestHit: 0, goldEarned: 0, damageTaken: 0, roomsCleared: 0,
      worldTime: 0, realTime: 0, handCounts: {},
    },
  };
  for (const mods of [chosen.mods, side?.mods, drink?.mods, grip?.mods, ...STAKES.slice(1, stake + 1).map((s) => s.mods)]) {
    for (const [key, n] of Object.entries(mods ?? {}) as [keyof RunState['mods'], number][]) {
      run.mods[key] = (run.mods[key] ?? 0) + n;
    }
  }
  // The map is drawn before perks, so a daily seed gives everyone the same rooms.
  run.map = generateMap(run, 1, stake);
  for (const perk of table ? [] : PERKS) {
    const level = Math.min(perk.costs.length, o.meta.perks[perk.id] ?? 0);
    if (level > 0) perk.apply(run, level);
  }
  return run;
}

export function reachable(run: RunState): number[] {
  if (run.nodeId === null) return run.map.nodes.filter((n) => n.row === 0).map((n) => n.id);
  return [...(run.map.nodes.find((n) => n.id === run.nodeId)?.next ?? [])];
}

/** `door` takes a marked room's harder way in; it does nothing anywhere else. */
export function enterNode(run: RunState, nodeId: number, door = false): MapNode {
  const node = run.map.nodes.find((n) => n.id === nodeId);
  if (!node || !reachable(run).includes(nodeId)) throw new Error(`node ${nodeId} is not reachable`);
  run.door = door && markedDoors(run).includes(nodeId) ? nodeId : null;
  run.nodeId = nodeId;
  run.visited.push(nodeId);
  return node;
}

export function completeNode(run: RunState): 'continue' | 'nextAct' | 'victory' {
  if (run.map.nodes.find((n) => n.id === run.nodeId)?.kind !== 'boss') return 'continue';
  if (run.beyond) {
    run.beyond.floor++;
    if (run.beyond.mode !== 'endless') return 'victory';
    newFloor(run, run.beyond);
    run.hp = Math.min(run.maxHp, run.hp + healAfterStake(run, BOSS_BREATHER));
    return 'nextAct';
  }
  if (run.act === 3) return 'victory';
  run.act = run.act === 1 ? 2 : 3;
  // Paid with the reward already, unless that was saved by a version that did not know of it.
  if (run.act === 3) run.viceSlots = Math.max(run.viceSlots, LATE_SLOTS);
  run.map = generateMap(run, run.act, run.stake);
  run.nodeId = null;
  run.door = null;
  run.visited = [];
  run.hp = Math.min(run.maxHp, run.hp + healAfterStake(run, BOSS_BREATHER));
  return 'nextAct';
}

/** The fourth floor opens to a run that beats the House holding every Ace. */
export const canGoUpstairs = (run: RunState): boolean => !run.beyond && !run.weekly && run.act === 3 && run.aces.length >= ACES;

/** Call once a House win has been settled: the run waits at the stairs rather than ending. */
export function openStairs(run: RunState): void {
  const hands = run.stats.handCounts;
  run.beyond = {
    mode: 'stairs',
    floor: 0,
    choosing: false,
    counted: {
      rooms: run.stats.roomsCleared, kills: run.stats.kills,
      flushes: (hands.flush ?? 0) + (hands.straightFlush ?? 0) + (hands.royal ?? 0),
      clean: run.tally.clean ?? 0, dealer: run.tally.dealer ?? 0, contracts: run.done.length,
    },
  };
  run.nodeId = null;
  run.door = null;
  run.visited = [];
}

/** A floor past the House: a new map and, in endless play, a law to pick before walking it. */
function newFloor(run: RunState, beyond: Beyond): void {
  run.map = generateClimb(run);
  run.nodeId = null;
  run.door = null;
  run.visited = [];
  beyond.choosing = beyond.mode === 'endless' && lawChoices(run).length > 0;
}

/** Leaves the foot of the stairs, rested: up to the Founder, or back to the table for as long as it lasts. */
export function climb(run: RunState, way: 'upstairs' | 'endless'): void {
  if (run.beyond?.mode !== 'stairs') return;
  if (way === 'upstairs' && run.aces.length < ACES) return;
  run.beyond.mode = way;
  newFloor(run, run.beyond);
  run.hp = run.maxHp;
}

export function chooseLaw(run: RunState, id: LawId): void {
  if (!run.beyond?.choosing || !lawChoices(run).some((l) => l.id === id)) return;
  run.laws.push(id);
  run.beyond.choosing = false;
}

const utcDate = (seed: string): string => /\d{4}-\d{2}-\d{2}/.exec(seed)?.[0] ?? seed;

export interface Settlement {
  markers: number;
  /** New things that are not contracts, such as a stake. */
  unlocked: string[];
  /** Contract ids completed over the whole run. */
  done: string[];
  /** Null when the run was walked away from before anything happened. */
  mastery: MasteryGain | null;
}

export interface Booking {
  /** When it is booked, in epoch milliseconds, for the history. */
  at?: number;
  /** The game is closing the run, not the player: it pays the same but counts as no loss. */
  closed?: boolean;
}

/** What a run that was booked already is worth. */
const nothing = (): Settlement => ({ markers: 0, unlocked: [], done: [], mastery: null });

const booked = (meta: MetaState, id: string): boolean => !!meta.ended?.some((e) => e.id === id);
/** Notes what booking added. A run from before ids cannot be told from another, and is not noted. */
function note(meta: MetaState, run: RunState, part: '' | '+', paid: Paid): void {
  if (!run.id) return;
  const n = 1 + Math.max(0, ...(meta.ended ?? []).map((e) => e.n));
  const kept = Object.fromEntries(Object.entries(paid).filter(([, v]) => v > 0));
  meta.ended = joinEnded(meta.ended ?? [], [{ id: run.id + part, n, character: run.character, paid: kept }]);
}

/** How a lost run was lost. A death has a blow behind it; leaving is leaving with health still in hand. */
function lossOf(run: RunState): Pick<RunRecord, 'how'> {
  if (run.killedBy) return { how: run.killedBy.how };
  return run.hp > 0 ? { how: 'walked' } : {};
}

/**
 * Books a finished run into the meta progress. Walking out before a fight is won pays nothing, and neither does a run
 * whose id the history already holds.
 */
export function settle(run: RunState, meta: MetaState, won: boolean, o: Booking = {}): Settlement {
  if (run.beyond) return settleBeyond(run, meta, won, o);
  if (run.id && (booked(meta, run.id) || meta.history.some((r) => r.id === run.id))) return nothing();
  const rooms = (run.act - 1) * run.map.rows + run.visited.length;
  const sat = rooms > 0 && played(run);
  const earned = sat ? 5 + 2 * rooms + 8 * (run.act - 1) + (won ? 40 : 0) : 0;
  const markers = Math.round(earned * (1 + 0.15 * run.stake));
  const unlocked: string[] = [];

  // Judged before the run joins the career totals, which the contracts add it to themselves.
  if (rooms > 0) judge({ meta, run, room: null, end: won ? 'won' : o.closed ? null : 'lost' });

  const mastery = sat ? addMastery(meta, run.character, xpFor(run, won)) : null;
  if (rooms > 0) {
    meta.history = [{
      character: run.character, sidearm: run.sidearm, stake: run.stake, won, daily: run.daily, act: run.act, rooms,
      bestHit: run.stats.bestHit, seed: run.seed, killer: won ? null : run.killedBy?.by ?? null,
      ...(won ? {} : o.closed ? { how: 'closed' as const } : lossOf(run)),
      ...(run.weekly ? { weekly: true } : {}),
      ...(run.id ? { id: run.id } : {}),
      ...(o.at ? { at: o.at } : {}),
    }, ...meta.history].slice(0, HISTORY_KEPT);
  }
  meta.markers += markers;
  meta.runs += 1;
  if (won) meta.wins += 1;
  if (rooms > 0) meta.bestAct = Math.max(meta.bestAct, run.act);
  meta.bestHit = Math.max(meta.bestHit, run.stats.bestHit);
  meta.seenVices = [...new Set([...meta.seenVices, ...run.vices.map((v) => v.id)])];
  const paid: Paid = {
    markers, xp: mastery?.gained ?? 0, runs: 1, wins: won ? 1 : 0, played: sat ? 1 : 0, losses: sat && !won && !o.closed ? 1 : 0,
    kills: run.stats.kills,
    flushes: (run.stats.handCounts.flush ?? 0) + (run.stats.handCounts.straightFlush ?? 0) + (run.stats.handCounts.royal ?? 0),
    clean: run.tally.clean ?? 0, dealer: run.tally.dealer ?? 0,
  };
  note(meta, run, '', paid);
  const add = (key: 'played' | 'losses' | 'kills' | 'flushes' | 'clean' | 'dealer'): void => {
    const n = paid[key] ?? 0;
    if (n > 0) meta.totals[key] = (meta.totals[key] ?? 0) + n;
  };
  for (const key of ['played', 'losses', 'kills', 'flushes', 'clean', 'dealer'] as const) add(key);
  if (run.weekly && rooms > 0) {
    const showing = { won, rooms: run.stats.roomsCleared, seconds: Math.round(run.stats.worldTime) };
    if (beats(showing, meta.weekly[run.weekly])) meta.weekly[run.weekly] = showing;
    // The last few months of tables are plenty.
    meta.weekly = Object.fromEntries(Object.entries(meta.weekly).sort(([a], [b]) => b.localeCompare(a)).slice(0, WEEKS_KEPT));
  }
  if (run.daily) {
    const day = utcDate(run.seed);
    meta.daily[day] = Math.max(meta.daily[day] ?? 0, won ? rooms : Math.max(0, rooms - 1));
    // Only today's is ever shown; this keeps a career from growing for ever.
    const days = Object.keys(meta.daily).sort().slice(0, -DAYS_KEPT);
    for (const old of days) delete meta.daily[old];
  }
  if (won) {
    const next = Math.min(MAX_STAKE, run.stake + 1);
    if (next > (meta.stakes[run.character] ?? 0)) {
      meta.stakes[run.character] = next;
      unlocked.push(`Stake ${next}: ${STAKES[next]!.name}`);
    }
  }
  return { markers, unlocked, done: [...run.done], mastery };
}

/**
 * What a run earns after the House, on top of what was booked when it fell. It is the same run: it does not count
 * again as a run, a win or a loss.
 */
function settleBeyond(run: RunState, meta: MetaState, won: boolean, o: Booking): Settlement {
  const { mode, floor, counted } = run.beyond!;
  const rooms = run.stats.roomsCleared - counted.rooms;
  if (run.id && booked(meta, `${run.id}+`)) return nothing();
  if (rooms <= 0 && run.visited.length === 0) {
    // Walked away from the stairs: nothing to pay, but the run is over.
    note(meta, run, '+', {});
    return nothing();
  }
  // The record of the House win, which the climb adds to. One from before ids can only be the newest.
  const [newest] = meta.history;
  const record = (run.id ? meta.history.find((r) => r.id === run.id) : undefined)
    ?? (newest && newest.seed === run.seed && newest.character === run.character && !(newest.id && run.id) ? newest : undefined);
  if (run.id && record?.id === run.id && record.beyond !== undefined) return nothing();
  const founder = won && mode === 'upstairs';
  const markers = Math.round((3 * rooms + (founder ? 60 : 0)) * (1 + 0.15 * run.stake));
  const unlocked: string[] = [];
  judge({ meta, run, room: null, end: null });
  const mastery = addMastery(meta, run.character, rooms * 10 + (founder ? 200 : 0));
  meta.markers += markers;
  meta.bestHit = Math.max(meta.bestHit, run.stats.bestHit);
  meta.seenVices = [...new Set([...meta.seenVices, ...run.vices.map((v) => v.id)])];
  const add = (key: string, n: number): void => { if (n > 0) meta.totals[key] = (meta.totals[key] ?? 0) + n; };
  const hands = run.stats.handCounts;
  const more = {
    kills: run.stats.kills - counted.kills,
    flushes: (hands.flush ?? 0) + (hands.straightFlush ?? 0) + (hands.royal ?? 0) - counted.flushes,
    clean: (run.tally.clean ?? 0) - counted.clean,
    dealer: (run.tally.dealer ?? 0) - counted.dealer,
  };
  for (const [key, n] of Object.entries(more)) add(key, n);
  note(meta, run, '+', { ...more, markers, xp: mastery.gained, upstairs: founder ? 1 : 0 });
  if (founder) {
    if (meta.upstairs === 0) unlocked.push('The true ending');
    meta.upstairs += 1;
  }
  if (mode === 'endless') meta.endless[run.character] = Math.max(meta.endless[run.character] ?? 0, floor);
  if (record) {
    record.beyond = rooms;
    if (!won && !o.closed) {
      record.killer = run.killedBy?.by ?? null;
      Object.assign(record, lossOf(run));
    }
  }
  return { markers, unlocked, done: run.done.slice(counted.contracts), mastery };
}
