// The outer loop: start a run, walk the map, finish it. This module is the run layer's public face.
import { hashSeed } from '../shared/rng';
import type { CharacterId, HandType, MapNode, MetaState, RunState } from '../shared/types';
import { HAND_ORDER } from '../sim/hands';
import { characterById, CHARACTERS } from './characters';
import { generateMap } from './map';
import { PERKS } from './perks';
import { healAfterStake, MAX_STAKE, STAKES } from './stakes';

export { CHARACTERS } from './characters';
export { buyPerk, PERKS } from './perks';
export { resolvePick, rest, restOptions } from './rest';
export { applyOffer, describeOffer, rollRewards } from './rewards';
export { buy, buyRemoval, rerollShop, rollShop, sellPrice, sellVice } from './shop';
export { chooseEvent, rollEvent } from './events';
export { STAKES } from './stakes';
export { playerStats } from './stats';

const VICE_SLOTS = 6;
const BOSS_BREATHER = 2;

export function newRun(o: { character: CharacterId; stake: number; seed: string; daily: boolean; meta: MetaState }): RunState {
  const character = characterById(o.character);
  const stake = Math.min(MAX_STAKE, Math.max(0, Math.floor(o.stake) || 0));
  const deck = character.deck();
  const hp = character.hp - (stake >= 4 ? 1 : 0);
  const run: RunState = {
    version: 1,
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
  for (const s of STAKES.slice(1, stake + 1)) {
    for (const key of Object.keys(s.mods ?? {}) as (keyof NonNullable<typeof s.mods>)[]) {
      run.mods[key] = (run.mods[key] ?? 0) + s.mods![key]!;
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

/** Books a finished run into the meta progress. Abandoning before the first room pays nothing. */
export function settle(run: RunState, meta: MetaState, won: boolean): { markers: number; unlocked: string[] } {
  const rooms = (run.act - 1) * run.map.rows + run.visited.length;
  const earned = rooms === 0 ? 0 : 5 + 2 * rooms + 8 * (run.act - 1) + (won ? 40 : 0);
  const markers = Math.round(earned * (1 + 0.15 * run.stake));
  const unlocked: string[] = [];

  meta.markers += markers;
  meta.runs += 1;
  if (won) meta.wins += 1;
  if (rooms > 0) meta.bestAct = Math.max(meta.bestAct, run.act);
  meta.bestHit = Math.max(meta.bestHit, run.stats.bestHit);
  meta.seenVices = [...new Set([...meta.seenVices, ...run.vices.map((v) => v.id)])];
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
  for (const c of CHARACTERS) {
    if (meta.characters.includes(c.id) || !c.feat(run, won)) continue;
    meta.characters.push(c.id);
    unlocked.push(c.name);
  }
  return { markers, unlocked };
}
