// Unlock pacing, checked against a model of a player who gets better: how often does a run bring
// something new? It drives the real contracts, mastery and saves with made-up room results.
// The model is shaped on `pnpm bot` (a novice dies around act 1 room 5); it is not data about people.
// PACING=1 prints the table.
import { describe, expect, it } from 'vitest';
import { restoreRoom } from '../src/run/bar';
import { judge, type RoomFacts } from '../src/run/contracts';
import { EXTRA_DECKS, SIDEGRADES } from '../src/run/decks';
import { newRun, settle } from '../src/run/run';
import { loadMeta } from '../src/run/save';
import { closeRoom } from '../src/run/tracker';
import { chance, int, range, type HasRng, weighted } from '../src/shared/rng';
import type { CharacterId, HandType, MetaState, World } from '../src/shared/types';

const PLAYERS = 200;
const RUNS = 40;

/** Where a run ends, as rooms walked out of 21, by how practised the player is. */
function reach(r: HasRng, n: number): number {
  if (n <= 5) return int(r, 3, chance(r, 0.2) ? 10 : 7);
  if (n <= 12) return int(r, 5, chance(r, 0.25) ? 14 : 10);
  if (n <= 22) return chance(r, 0.08) ? 22 : int(r, 7, 17);
  return chance(r, 0.25) ? 22 : int(r, 10, 21);
}

function hand(r: HasRng, skill: number): HandType {
  return weighted(r, [
    ['high', 50 - 30 * skill], ['pair', 26], ['twoPair', 8], ['three', 5], ['straight', 3 + 9 * skill], ['flush', 4 + 10 * skill],
    ['fullHouse', 2 + 4 * skill], ['four', 0.6], ['straightFlush', 0.15], ['royal', 0.02],
  ] as const);
}

function playRun(meta: MetaState, r: HasRng, n: number): string[] {
  const skill = Math.min(1, n / 30);
  const character: CharacterId = meta.characters[(n + int(r, 0, 1)) % meta.characters.length]!;
  const run = newRun({ character, stake: 0, seed: `p${r.rng}`, daily: false, meta });
  const total = reach(r, n);
  const won = total > 21;
  const walked = Math.min(21, total);
  for (let i = 0; i < walked; i++) {
    run.act = (1 + Math.floor(i / 7)) as 1 | 2 | 3;
    run.visited = Array.from({ length: (i % 7) + 1 }, (_, k) => k);
    const boss = i % 7 === 6;
    const kind = boss ? 'boss' : i % 7 > 2 && chance(r, 0.2) ? 'elite' : i > 0 && chance(r, 0.3) ? 'shop' : 'fight';
    if (run.vices.length < 5 && chance(r, 0.4)) run.vices.push({ id: `filler${i}`, n: 0 });
    if (kind === 'shop') {
      if (chance(r, 0.3)) run.tally.removed = (run.tally.removed ?? 0) + 1;
      continue;
    }
    const dies = !won && i === walked - 1;
    const hands = Array.from({ length: int(r, boss ? 8 : 3, boss ? 22 : 9) }, () => hand(r, skill));
    const discards = int(r, 0, 4);
    const thrown = Array.from({ length: discards }, () => int(r, 1, 5));
    const gold = int(r, 8, 24);
    run.gold = Math.max(0, run.gold + gold - (chance(r, 0.25) ? 50 : 0));
    const room: RoomFacts = {
      kind, act: run.act, hands, discards, bigDiscard: Math.max(0, ...thrown), discardsLeft: 4 - discards,
      hits: Math.floor(range(r, 0, 4.6 - 2.5 * skill)), dashes: chance(r, 0.04) ? 0 : int(r, 1, 6 + 8 * skill),
      bestMulti: chance(r, 0.02 + 0.03 * skill) ? 5 : int(r, 1, 3), multi: 0, handAt: 0,
      seconds: boss ? range(r, 60, 260 - 80 * skill) : range(r, 20, 90), hp: dies ? 0 : int(r, 1, 6), gold: run.gold, cleared: false,
    };
    for (const h of hands) run.stats.handCounts[h] = (run.stats.handCounts[h] ?? 0) + 1;
    run.stats.kills += int(r, 8, 18);
    run.stats.goldEarned += gold;
    run.stats.bestHit = Math.max(run.stats.bestHit, Math.round(range(r, 40, 150 + 850 * skill)));
    run.tally.hearts = (run.tally.hearts ?? 0) + Math.floor(hands.length * range(r, 0.1, 0.6));
    run.tally.discarded = (run.tally.discarded ?? 0) + thrown.reduce((a, b) => a + b, 0);
    run.tally.gunKills = (run.tally.gunKills ?? 0) + int(r, 0, 5);
    if (boss && chance(r, 0.06)) run.tally.bossHigh = 1;
    if (!dies) {
      closeRoom(room, { run } as World);
      run.stats.roomsCleared++;
    }
    judge({ meta, run, room, end: null });
  }
  run.hp = won ? 1 : 0;
  run.killedBy = won ? undefined : { how: 'touch', by: walked % 7 === 0 ? 'dealer' : 'chip' };
  const result = settle(run, meta, won);

  const fresh = [...result.done];
  const gain = result.mastery;
  if (gain) {
    const named = [...EXTRA_DECKS[gain.character].map((d) => d.name), `Side-grade: ${SIDEGRADES[gain.character].name}`];
    fresh.push(...gain.prizes.filter((p) => named.includes(p)));
  }
  fresh.push(...result.unlocked);
  for (const room of ['bar', 'gunsmith'] as const) if (restoreRoom(meta, room)) fresh.push(room);
  return fresh;
}

function simulate(seed: number): { news: string[][]; meta: MetaState } {
  const r: HasRng = { rng: seed };
  const meta = loadMeta({ getItem: () => null, setItem: () => {}, removeItem: () => {} });
  return { news: Array.from({ length: RUNS }, (_, i) => playRun(meta, r, i + 1)), meta };
}

/** The longest stretch of runs ending in something new, within runs `from` to `to`. */
function longestWait(news: string[][], from: number, to: number): number {
  let wait = 0;
  let worst = 0;
  for (let i = 0; i < to; i++) {
    wait++;
    if (i + 1 >= from) worst = Math.max(worst, wait);
    if (news[i]!.length) wait = 0;
  }
  return worst;
}

const quantile = (xs: number[], q: number): number => [...xs].sort((a, b) => a - b)[Math.floor(q * (xs.length - 1))]!;

describe('unlock pacing', () => {
  const players = Array.from({ length: PLAYERS }, (_, i) => simulate(1000 + i * 7919));
  const column = (run: number, get: (p: (typeof players)[number]) => number): number[] => players.map(get);

  it.runIf(process.env.PACING)('prints the table', () => {
    const rows = Array.from({ length: RUNS }, (_, i) => {
      const counts = column(i, (p) => p.news[i]!.length);
      const soFar = column(i, (p) => p.news.slice(0, i + 1).flat().length);
      const some = players.filter((p) => p.news[i]!.length).length;
      return `run ${String(i + 1).padStart(2)}  new (median) ${quantile(counts, 0.5)}  any ${Math.round((100 * some) / PLAYERS)}%  total (median) ${quantile(soFar, 0.5)}`;
    });
    console.log(rows.join('\n'));
    for (const [a, b] of [[1, 20], [21, 40]] as const) {
      const waits = players.map((p) => longestWait(p.news, a, b));
      console.log(`runs ${a}-${b}: longest wait median ${quantile(waits, 0.5)}, 90th ${quantile(waits, 0.9)}`);
    }
    const left = players.map((p) => 44 - p.meta.contracts.length);
    console.log(`contracts still open after ${RUNS} runs: median ${quantile(left, 0.5)}`);
  });

  it('brings something new every 1-2 runs for the first twenty', () => {
    const waits = players.map((p) => longestWait(p.news, 1, 20));
    expect(quantile(waits, 0.5)).toBeLessThanOrEqual(2);
    expect(quantile(waits, 0.9)).toBeLessThanOrEqual(3);
  });

  it('brings something new every 3-4 runs up to forty, with some left over', () => {
    const waits = players.map((p) => longestWait(p.news, 21, 40));
    expect(quantile(waits, 0.5)).toBeLessThanOrEqual(4);
    expect(quantile(players.map((p) => p.meta.contracts.length), 0.5)).toBeGreaterThanOrEqual(30);
  });
});
