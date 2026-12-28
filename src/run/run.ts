// The outer loop: start a run, walk the map, finish it. This module is the run layer's public face.
import { hashSeed } from '../shared/rng';
import type { CharacterId, HandType, MapNode, MetaState, RunState, SidearmId } from '../shared/types';
import { HAND_ORDER } from '../sim/hands';
import { served } from './bar';
import { characterById } from './characters';
import { judge, lockedFor, played } from './contracts';
import { deckOf, SIDEGRADES } from './decks';
import { addMastery, ownsDeck, ownsSidegrade, type MasteryGain } from './mastery';
import { generateMap } from './map';
import { PERKS } from './perks';
import { HISTORY_KEPT } from './save';
import { SIDEARMS, STARTING_SIDEARMS } from './sidearms';
import { healAfterStake, MAX_STAKE, STAKES } from './stakes';

export { CHARACTERS } from './characters';
export { buyPerk, PERKS } from './perks';
export { resolvePick, rest, restOptions } from './rest';
export { applyOffer, describeOffer, rollRewards } from './rewards';
export { buy, buyRemoval, rerollShop, rollShop, sellPrice, sellVice } from './shop';
export { chooseEvent, rollEvent } from './events';
export { STAKES } from './stakes';
export { playerStats } from './stats';
export { SIDEARMS, sidearmById } from './sidearms';

const VICE_SLOTS = 6;
const BOSS_BREATHER = 2;

export const ownsSidearm = (meta: MetaState, id: SidearmId): boolean =>
  STARTING_SIDEARMS.includes(id) || !!meta.unlocked?.includes(`sidearm:${id}`);

export function newRun(o: {
  character: CharacterId; stake: number; seed: string; daily: boolean; meta: MetaState; sidearm?: SidearmId;
  deckId?: string; sidegrade?: boolean;
}): RunState {
  const character = characterById(o.character);
  const stake = Math.min(MAX_STAKE, Math.max(0, Math.floor(o.stake) || 0));
  // A daily run is the same for everyone: house deck, no side-grade.
  const chosen = deckOf(character.id, !o.daily && o.deckId && ownsDeck(o.meta, character.id, o.deckId) ? o.deckId : 'standard');
  const sidegrade = !o.daily && !!o.sidegrade && ownsSidegrade(o.meta, character.id);
  const side = sidegrade ? SIDEGRADES[character.id] : null;
  const deck = chosen.build();
  const { drink, grip } = o.daily ? { drink: null, grip: null } : served(o.meta);
  const hp = character.hp - (stake >= 4 ? 1 : 0) + chosen.hp + (side?.hp ?? 0) + (drink?.hp ?? 0);
  const sidearm = SIDEARMS.find((g) => g.id === o.sidearm && ownsSidearm(o.meta, g.id))?.id ?? 'peacemaker';
  const run: RunState = {
    version: 2,
    sidearm,
    deckId: chosen.id,
    sidegrade,
    drink: drink?.id ?? null,
    grip: grip?.id ?? null,
    // A daily run is the same for everyone, so it draws from the whole of every pool.
    locked: o.daily ? [] : lockedFor(o.meta),
    tally: {},
    done: [],
    seed: o.seed,
    rng: hashSeed(o.seed),
    daily: o.daily,
    character: character.id,
    stake,
    act: 1,
    map: { act: 1, rows: 0, nodes: [] },
    nodeId: null,
    visited: [],
    hp, maxHp: hp,
    blood: 0,
    gold: 0,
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
  for (const perk of PERKS) {
    const level = Math.min(perk.costs.length, o.meta.perks[perk.id] ?? 0);
    if (level > 0) perk.apply(run, level);
  }
  return run;
}

export function reachable(run: RunState): number[] {
  if (run.nodeId === null) return run.map.nodes.filter((n) => n.row === 0).map((n) => n.id);
  return [...(run.map.nodes.find((n) => n.id === run.nodeId)?.next ?? [])];
}

export function enterNode(run: RunState, nodeId: number): MapNode {
  const node = run.map.nodes.find((n) => n.id === nodeId);
  if (!node || !reachable(run).includes(nodeId)) throw new Error(`node ${nodeId} is not reachable`);
  run.nodeId = nodeId;
  run.visited.push(nodeId);
  return node;
}

export function completeNode(run: RunState): 'continue' | 'nextAct' | 'victory' {
  if (run.map.nodes.find((n) => n.id === run.nodeId)?.kind !== 'boss') return 'continue';
  if (run.act === 3) return 'victory';
  run.act = run.act === 1 ? 2 : 3;
  run.map = generateMap(run, run.act, run.stake);
  run.nodeId = null;
  run.visited = [];
  run.hp = Math.min(run.maxHp, run.hp + healAfterStake(run, BOSS_BREATHER));
  return 'nextAct';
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

/** Books a finished run into the meta progress. Abandoning before the first room pays nothing. */
export function settle(run: RunState, meta: MetaState, won: boolean): Settlement {
  const rooms = (run.act - 1) * run.map.rows + run.visited.length;
  const earned = rooms === 0 ? 0 : 5 + 2 * rooms + 8 * (run.act - 1) + (won ? 40 : 0);
  const markers = Math.round(earned * (1 + 0.15 * run.stake));
  const unlocked: string[] = [];

  // Judged before the run joins the career totals, which the contracts add it to themselves.
  if (rooms > 0) judge({ meta, run, room: null, end: won ? 'won' : 'lost' });

  const sat = rooms > 0 && played(run);
  const mastery = sat ? addMastery(meta, run, won) : null;
  if (rooms > 0) {
    meta.history = [{
      character: run.character, sidearm: run.sidearm, stake: run.stake, won, daily: run.daily, act: run.act, rooms,
      bestHit: run.stats.bestHit, seed: run.seed, killer: won ? null : run.killedBy?.by ?? null,
    }, ...meta.history].slice(0, HISTORY_KEPT);
  }
  meta.markers += markers;
  meta.runs += 1;
  if (won) meta.wins += 1;
  if (rooms > 0) meta.bestAct = Math.max(meta.bestAct, run.act);
  meta.bestHit = Math.max(meta.bestHit, run.stats.bestHit);
  meta.seenVices = [...new Set([...meta.seenVices, ...run.vices.map((v) => v.id)])];
  const add = (key: string, n: number): void => { if (n > 0) meta.totals[key] = (meta.totals[key] ?? 0) + n; };
  if (sat) {
    add('played', 1);
    add('losses', won ? 0 : 1);
  }
  add('kills', run.stats.kills);
  add('flushes', (run.stats.handCounts.flush ?? 0) + (run.stats.handCounts.straightFlush ?? 0) + (run.stats.handCounts.royal ?? 0));
  add('clean', run.tally.clean ?? 0);
  add('dealer', run.tally.dealer ?? 0);
  if (run.daily) {
    const day = utcDate(run.seed);
    meta.daily[day] = Math.max(meta.daily[day] ?? 0, won ? rooms : Math.max(0, rooms - 1));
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
