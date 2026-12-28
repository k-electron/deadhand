/**
 * Headless balance bot: plays whole runs with simple policies and prints where they end.
 *   npm run bot -- --runs 40 --policy smart --character gunslinger --stake 0
 * Policies: gun (never plays a hand), mash (best hand on cooldown), smart (waits, discards, aims at clusters).
 */
import { createWorld, finishRoom, step } from '../src/sim/combat';
import * as runApi from '../src/run/run';
import { loadMeta } from '../src/run/save';
import { HAND_ORDER } from '../src/sim/hands';
import type { CharacterId, Enemy, FrameInput, MapNode, Offer, RunState, World } from '../src/shared/types';

type Policy = 'gun' | 'mash' | 'smart';
const arg = (name: string, fallback: string): string => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] ?? fallback : fallback;
};
const RUNS = Number(arg('runs', '30'));
const POLICIES = arg('policy', 'gun,mash,smart').split(',') as Policy[];
const CHARACTER = arg('character', 'gunslinger') as CharacterId;
const STAKE = Number(arg('stake', '0'));
const PREFIX = arg('seed', 'bot');
const DT = 1 / 60;
/** Decisions are made this often, so the bot has human-like reaction time. */
const THINK = 6;
const ROOM_LIMIT = 60 * 60 * 6;

const freshMeta = () => loadMeta({ getItem: () => null, setItem: () => {}, removeItem: () => {}, clear: () => {}, key: () => null, length: 0 });
const DIRS = Array.from({ length: 16 }, (_, i) => ({ x: Math.cos((i * Math.PI) / 8), y: Math.sin((i * Math.PI) / 8) }));

function danger(w: World, x: number, y: number, t: number): number {
  let d = 0;
  for (const b of w.bullets) {
    const dist = Math.hypot(b.x + b.vx * t - x, b.y + b.vy * t - y) - b.r - w.player.r;
    if (dist < 46) d += (46 - Math.max(dist, -10)) * 3;
  }
  for (const e of w.enemies) {
    if (e.dead) continue;
    const dist = Math.hypot(e.x + e.vx * t - x, e.y + e.vy * t - y) - e.r - w.player.r;
    if (dist < 110) d += (110 - Math.max(dist, -10)) * (e.state === 'dash' || e.state === 'lunge' ? 2.5 : 1.1);
  }
  for (const o of w.obstacles) if (!o.dead && Math.hypot(o.x - x, o.y - y) < o.r + w.player.r + 4) d += 60;
  const m = 70;
  d += Math.max(0, m - x) + Math.max(0, m - y) + Math.max(0, x - w.arena.w + m) + Math.max(0, y - w.arena.h + m);
  return d;
}

function chooseMove(w: World): { x: number; y: number; risk: number } {
  const p = w.player;
  const v = p.stats.moveSpeed;
  let best = { x: 0, y: 0, risk: Infinity };
  for (const dir of DIRS) {
    let risk = 0;
    for (const t of [0.12, 0.28, 0.5]) risk += danger(w, p.x + dir.x * v * t, p.y + dir.y * v * t, t);
    for (const k of w.pickups) if (!k.dead && Math.hypot(k.x - p.x, k.y - p.y) < 300) risk -= 6 * ((k.x - p.x) * dir.x + (k.y - p.y) * dir.y) / 300;
    risk -= 3 * (((w.arena.w / 2 - p.x) * dir.x + (w.arena.h / 2 - p.y) * dir.y) / 800);
    if (risk < best.risk) best = { ...dir, risk };
  }
  return best;
}

function clusterTarget(w: World): Enemy | null {
  const live = w.enemies.filter((e) => !e.dead && e.spawnT <= 0);
  let best: Enemy | null = null; let bestScore = -1;
  for (const e of live) {
    let s = e.boss ? 6 : e.elite ? 3 : 1;
    for (const o of live) if (Math.hypot(o.x - e.x, o.y - e.y) < 150) s += 1;
    s -= Math.hypot(e.x - w.player.x, e.y - w.player.y) / 500;
    if (s > bestScore) { bestScore = s; best = e; }
  }
  return best;
}

function playRoom(run: RunState, node: MapNode, policy: Policy): World {
  const w = createWorld(run, node);
  let move = { x: 0, y: 0, risk: 0 };
  for (let f = 0; f < ROOM_LIMIT && w.status === 'fighting'; f++) {
    const input: FrameInput = { moveX: 0, moveY: 0, aimX: w.arena.w / 2, aimY: w.arena.h / 2, dash: false, toggle: [], best: false, clear: false, play: false, discard: false, sort: null };
    const target = clusterTarget(w);
    if (target) { input.aimX = target.x; input.aimY = target.y; }
    if (f % THINK === 0) {
      move = chooseMove(w);
      if (move.risk > 260 && w.player.dashCharges > 0 && w.player.dashT <= 0) input.dash = true;
      if (policy !== 'gun' && target) {
        const h = w.hand;
        if (h.selected.length && h.preview) {
          const rank = HAND_ORDER.indexOf(h.preview.type);
          const full = h.cards.length >= w.player.stats.handSize;
          const pressed = move.risk > 160 || w.enemies.length > 25;
          const three = HAND_ORDER.indexOf('three');
          const used = new Set(h.preview.scoring.map((c) => c.id));
          const junk = h.cards.map((c, i) => ({ i, c })).filter(({ c }) => !used.has(c.id)).sort((a, b) => a.c.rank - b.c.rank).map(({ i }) => i);
          if (policy === 'mash') input.play = true;
          else if (rank > three || (rank > 0 && pressed) || (rank >= HAND_ORDER.indexOf('twoPair') && h.cards.length >= 6)) input.play = true;
          else if (full && h.discardsLeft > 0) {
            input.clear = true;
            input.toggle = junk.slice(0, 5);
            input.discard = true;
          } else if (full) {
            // Cycle the worst cards along with the hand.
            input.toggle = junk.filter((i) => !h.selected.includes(h.cards[i]!.id)).slice(0, 5 - h.selected.length);
            input.play = true;
          } else input.clear = true;
        } else if (h.cards.length >= (policy === 'mash' ? 3 : 5)) input.best = true;
      }
    }
    input.moveX = move.x; input.moveY = move.y;
    step(w, input, DT);
    w.events.length = 0;
  }
  finishRoom(w);
  return w;
}

function offerValue(run: RunState, o: Offer): number {
  switch (o.kind) {
    case 'vice': return run.vices.length < run.viceSlots ? 100 : 0;
    case 'maxHp': return 60;
    case 'heal': return run.hp <= run.maxHp / 2 ? 90 : 5;
    case 'trick': return 50 + (['pair', 'twoPair', 'three', 'flush', 'straight', 'fullHouse'].includes(o.hand) ? 10 : 0);
    case 'card': return 30;
    case 'gold': return 20;
  }
}

interface Result { won: boolean; act: number; row: number; rooms: number; realTime: number; markers: number; cause: string }

function playRun(seed: string, policy: Policy, log: RoomLog[]): Result {
  const meta = freshMeta();
  const run = runApi.newRun({ character: CHARACTER, stake: STAKE, seed, daily: false, meta });
  const settlePick = (o: { pick?: { action: 'remove' | 'duplicate' | 'foil'; count: number } }): void => {
    for (let i = 0; o.pick && i < o.pick.count; i++) {
      const sorted = [...run.deck].sort((a, b) => a.rank - b.rank);
      const card = o.pick.action === 'remove' ? sorted[0] : sorted[sorted.length - 1];
      if (card) runApi.resolvePick(run, o.pick, card.id);
    }
  };
  for (;;) {
    const options = runApi.reachable(run).map((id) => run.map.nodes.find((n) => n.id === id)!);
    const want = (n: MapNode): number =>
      n.kind === 'rest' ? (run.hp <= run.maxHp / 2 ? 9 : 3) : n.kind === 'treasure' ? 8 : n.kind === 'shop' ? (run.gold > 60 ? 7 : 2)
        : n.kind === 'elite' ? (run.hp >= run.maxHp - 1 ? 6 : 0) : n.kind === 'event' ? 5 : 4;
    const pickNode = options.sort((a, b) => want(b) - want(a))[0]!;
    const node = runApi.enterNode(run, pickNode.id);
    if (node.kind === 'fight' || node.kind === 'elite' || node.kind === 'boss') {
      const before = run.hp;
      const w = playRoom(run, node, policy);
      log.push({ depth: w.depth, kind: node.kind, lost: before - run.hp, world: w.time, real: w.realTime, died: w.status !== 'cleared', stuck: w.status === 'fighting' });
      if (w.status !== 'cleared') {
        return { won: false, act: run.act, row: node.row, rooms: run.stats.roomsCleared, realTime: run.stats.realTime, markers: runApi.settle(run, meta, false).markers, cause: w.status === 'fighting' ? 'stuck' : node.kind };
      }
      if (node.kind !== 'boss' || run.act !== 3) {
        const { gold, choices } = runApi.rollRewards(run, node);
        run.gold += gold;
        const best = [...choices].sort((a, b) => offerValue(run, b) - offerValue(run, a))[0];
        if (best) runApi.applyOffer(run, best);
      }
    } else if (node.kind === 'treasure') {
      const { gold, choices } = runApi.rollRewards(run, node);
      run.gold += gold;
      if (choices[0]) runApi.applyOffer(run, choices[0]);
    } else if (node.kind === 'shop') {
      const shop = runApi.rollShop(run);
      shop.items.map((item, i) => ({ i, v: offerValue(run, item.offer) })).sort((a, b) => b.v - a.v)
        .forEach(({ i, v }) => { if (v >= 50 && run.gold >= shop.items[i]!.price) runApi.buy(run, shop, i); });
    } else if (node.kind === 'rest') {
      settlePick(runApi.rest(run, run.hp <= run.maxHp - 2 ? 0 : 1));
    } else {
      const ev = runApi.rollEvent(run);
      const i = ev.choices.findLastIndex((c) => !c.disabled);
      settlePick(runApi.chooseEvent(run, ev, i));
      if (run.hp <= 0) return { won: false, act: run.act, row: node.row, rooms: run.stats.roomsCleared, realTime: run.stats.realTime, markers: 0, cause: 'event' };
    }
    if (runApi.completeNode(run) === 'victory') {
      return { won: true, act: 3, row: 7, rooms: run.stats.roomsCleared, realTime: run.stats.realTime, markers: runApi.settle(run, meta, true).markers, cause: '-' };
    }
  }
}

interface RoomLog { depth: number; kind: string; lost: number; world: number; real: number; died: boolean; stuck: boolean }
const mean = (xs: number[]): number => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

for (const policy of POLICIES) {
  const log: RoomLog[] = [];
  const started = performance.now();
  const results = Array.from({ length: RUNS }, (_, i) => playRun(`${PREFIX}-${i}`, policy, log));
  const share = (f: (r: Result) => boolean): string => `${Math.round((100 * results.filter(f).length) / RUNS)}%`;
  console.log(`\n== ${policy} x${RUNS} (${CHARACTER}, stake ${STAKE}) in ${((performance.now() - started) / 1000).toFixed(1)}s`);
  console.log(`won ${share((r) => r.won)} | died act1 ${share((r) => !r.won && r.act === 1)} act2 ${share((r) => !r.won && r.act === 2)} act3 ${share((r) => !r.won && r.act === 3)} | stuck ${share((r) => r.cause === 'stuck')}`);
  console.log(`rooms ${mean(results.map((r) => r.rooms)).toFixed(1)} | fight minutes ${(mean(results.map((r) => r.realTime)) / 60).toFixed(1)} | markers ${mean(results.map((r) => r.markers)).toFixed(0)}`);
  const depths = [...new Set(log.map((l) => l.depth))].sort((a, b) => a - b);
  for (const d of depths) {
    const rows = log.filter((l) => l.depth === d);
    console.log(`  depth ${String(d).padStart(2)}  n=${String(rows.length).padStart(3)}  hp lost ${mean(rows.map((l) => l.lost)).toFixed(1)}  died ${String(Math.round(100 * mean(rows.map((l) => (l.died ? 1 : 0))))).padStart(3)}%  ${mean(rows.map((l) => l.world)).toFixed(0)}s world  ${mean(rows.map((l) => l.real)).toFixed(0)}s real`);
  }
}
