// Poker logic: what a set of cards is, and what it is worth.
import { chance, type HasRng } from '../shared/rng';
import type { Card, HandScore, HandType, PlayerStats, Rank, RunState, Suit, World } from '../shared/types';
import { playerStats } from '../run/run';
import { viceById } from '../run/vices';
import type { ScoreCtx, ViceHooks } from './api';
import { TUNING } from './config';

export interface HandSpec {
  name: string;
  /** Level 1 values, and what each Trick level adds. */
  chips: number; mult: number; levelChips: number; levelMult: number;
  /** The share of chips × mult that each projectile or blow of the attack deals. The player is shown it. */
  share: number;
  /** How many of them one hand makes, and the word for them. */
  hits: number; unit: string;
  attack: string;
}

const A = TUNING.attack;
/** A turret fires as it lands and then every interval; a sweeping beam crosses a target once a turn. */
const TURRET_SHOTS = Math.floor(A.fullHouse.dur / A.fullHouse.interval) + 1;
export const SWEEPS = Math.floor(A.straightFlush.dur * A.straightFlush.turnsPerSecond);
/** A black hole also bites this many times before it bursts. */
export const HOLE_BITES = Math.floor(A.five.dur / A.five.tick);
export const biteDamage = (hit: number): number => Math.max(1, Math.round(hit * A.five.tickScale));

export const HAND_SPECS: Record<HandType, HandSpec> = {
  high: { name: 'High Card', chips: 6, mult: 1, levelChips: 8, levelMult: 1, share: 0.65, hits: 1, unit: 'card', attack: 'One thrown card that pierces 1.' },
  pair: { name: 'Pair', chips: 12, mult: 2, levelChips: 10, levelMult: 1, share: 0.7, hits: 2, unit: 'cards', attack: 'Two homing cards.' },
  twoPair: { name: 'Two Pair', chips: 24, mult: 3, levelChips: 14, levelMult: 1, share: 0.4, hits: 4, unit: 'cards', attack: 'Four cards that ricochet between enemies.' },
  three: { name: 'Three of a Kind', chips: 32, mult: 4, levelChips: 16, levelMult: 1, share: 0.28, hits: A.three.pellets, unit: 'pellets', attack: 'A wide shotgun cone.' },
  straight: { name: 'Straight', chips: 44, mult: 6, levelChips: 20, levelMult: 2, share: 0.75, hits: 1, unit: 'beam', attack: 'A rail beam across the arena that pierces everything.' },
  flush: { name: 'Flush', chips: 46, mult: 6, levelChips: 18, levelMult: 2, share: 0.6, hits: 1, unit: 'blast', attack: 'An expanding nova that clears bullets.' },
  fullHouse: { name: 'Full House', chips: 54, mult: 7, levelChips: 22, levelMult: 2, share: 0.12, hits: TURRET_SHOTS, unit: 'shots', attack: 'Drops a House turret for 8 seconds.' },
  four: { name: 'Four of a Kind', chips: 70, mult: 10, levelChips: 26, levelMult: 3, share: 0.5, hits: A.four.count, unit: 'meteors', attack: 'Four meteors on the target area.' },
  straightFlush: { name: 'Straight Flush', chips: 120, mult: 14, levelChips: 36, levelMult: 4, share: 0.75, hits: SWEEPS, unit: 'passes', attack: 'A sweeping beam for 2.5 seconds.' },
  royal: { name: 'Royal Flush', chips: 160, mult: 20, levelChips: 45, levelMult: 5, share: 1.25, hits: 1, unit: 'strike', attack: 'Everything on screen is hit and bullets are wiped.' },
  five: { name: 'Five of a Kind', chips: 150, mult: 20, levelChips: 40, levelMult: 4, share: 1, hits: 1, unit: 'burst', attack: 'A black hole that drags enemies in, then bursts.' },
};

/** What one projectile or blow deals. Rounded here, once, so the number shown is the number that lands. */
export const hitOf = (chips: number, mult: number, share: number, damageMult: number): number =>
  Math.max(1, Math.round(Math.round(chips * mult * damageMult) * share));

/** Weakest first. */
export const HAND_ORDER: readonly HandType[] = [
  'high', 'pair', 'twoPair', 'three', 'straight', 'flush', 'fullHouse', 'four', 'straightFlush', 'royal', 'five',
];

export type HandRules = NonNullable<ViceHooks['rules']>;

export function mergedRules(run: RunState): HandRules {
  const out: HandRules = {};
  for (const v of run.vices) {
    const r = viceById(v.id)?.hooks.rules;
    if (!r) continue;
    out.shortFlush ||= r.shortFlush;
    out.shortStraight ||= r.shortStraight;
    out.gapStraight ||= r.gapStraight;
    out.twinSuits ||= r.twinSuits;
  }
  return out;
}

const SUITS: readonly Suit[] = ['S', 'H', 'D', 'C'];
const TWIN: Record<Suit, Suit> = { S: 'C', C: 'S', H: 'D', D: 'H' };

const countsAs = (c: Card, suit: Suit, rules: HandRules): boolean =>
  c.foil === 'wild' || c.suit === suit || (!!rules.twinSuits && c.suit === TWIN[suit]);

/** Ranks of the best run of at least `size` distinct ranks, or null. Ace also counts as 1. */
function findRun(cards: Card[], size: number, gap: number): Rank[] | null {
  if (cards.length < size) return null;
  let mask = 0;
  for (const c of cards) mask |= 1 << c.rank;
  if (mask & (1 << 14)) mask |= 1 << 1;
  let best: number[] | null = null;
  let cur: number[] = [];
  for (let v = 1; v <= 14; v++) {
    if (!(mask & (1 << v))) continue;
    if (cur.length && v - cur[cur.length - 1]! > gap) cur = [];
    cur.push(v);
    if (cur.length >= size && (!best || cur.length >= best.length)) best = cur.slice();
  }
  return best && best.map((v) => (v === 1 ? 14 : v) as Rank);
}

export function evaluate(cards: Card[], rules: HandRules = {}): { type: HandType; scoring: Card[] } {
  if (cards.length === 0) return { type: 'high', scoring: [] };

  // Rank groups, biggest first, then highest rank first.
  const groups: Card[][] = [];
  for (const c of cards) {
    const g = groups.find((x) => x[0]!.rank === c.rank);
    if (g) g.push(c);
    else groups.push([c]);
  }
  groups.sort((a, b) => b.length - a.length || b[0]!.rank - a[0]!.rank);
  const n0 = groups[0]!.length;
  const n1 = groups[1]?.length ?? 0;

  if (n0 >= 5) return { type: 'five', scoring: groups[0]!.slice() };

  const flushSize = rules.shortFlush ? 4 : 5;
  const straightSize = rules.shortStraight ? 4 : 5;
  const gap = rules.gapStraight ? 2 : 1;

  let flush: Card[] | null = null;
  let straightFlush: Card[] | null = null;
  if (cards.length >= flushSize) {
    for (const s of SUITS) {
      const suited = cards.filter((c) => countsAs(c, s, rules));
      if (suited.length < flushSize) continue;
      flush ??= suited;
      const run = findRun(suited, Math.max(flushSize, straightSize), gap);
      if (!run) continue;
      const scoring = suited.filter((c) => run.includes(c.rank));
      if (run.includes(14) && run.every((r) => r >= 10)) return { type: 'royal', scoring };
      straightFlush ??= scoring;
    }
  }
  if (straightFlush) return { type: 'straightFlush', scoring: straightFlush };
  if (n0 === 4) return { type: 'four', scoring: groups[0]!.slice() };
  if (n0 === 3 && n1 >= 2) return { type: 'fullHouse', scoring: [...groups[0]!, ...groups[1]!] };
  if (flush) return { type: 'flush', scoring: flush };
  const run = findRun(cards, straightSize, gap);
  if (run) return { type: 'straight', scoring: cards.filter((c) => run.includes(c.rank)) };
  if (n0 === 3) return { type: 'three', scoring: groups[0]!.slice() };
  if (n0 === 2 && n1 === 2) return { type: 'twoPair', scoring: [...groups[0]!, ...groups[1]!] };
  if (n0 === 2) return { type: 'pair', scoring: groups[0]!.slice() };
  return { type: 'high', scoring: [groups[0]![0]!] };
}

/** Whether a deck holds the cards for this kind of hand at all, under the run's rules. */
export function deckCanMake(type: HandType, deck: Card[], rules: HandRules): boolean {
  const size = rules.shortStraight ? 4 : 5;
  const gap = rules.gapStraight ? 2 : 1;
  const bySuit = (): Card[][] => SUITS.map((s) => deck.filter((c) => countsAs(c, s, rules)));
  const suitedSize = Math.max(size, rules.shortFlush ? 4 : 5);
  switch (type) {
    case 'five': return deck.some((c) => deck.filter((o) => o.rank === c.rank).length >= 5);
    case 'straight': return !!findRun(deck, size, gap);
    case 'straightFlush': return bySuit().some((cards) => !!findRun(cards, suitedSize, gap));
    case 'royal': return bySuit().some((cards) => !!findRun(cards.filter((c) => c.rank >= 10), suitedSize, gap));
    default: return true;
  }
}

const cardChips = (rank: Rank): number => (rank === 14 ? 11 : Math.min(rank, 10));

interface ScoreEnv { rules: HandRules; stats: PlayerStats }

const scoreEnv = (run: RunState, world: World | null): ScoreEnv => ({
  rules: mergedRules(run),
  stats: world?.player.stats ?? playerStats(run),
});

function scoreWith(env: ScoreEnv, played: Card[], held: Card[], run: RunState, world: World | null, live: boolean, rng: HasRng): HandScore {
  const { type, scoring } = evaluate(played, env.rules);
  const spec = HAND_SPECS[type];
  const t = TUNING.score;
  const level = (run.handLevels[type] ?? 1) - 1;
  const banned = world?.rule?.bannedSuit;
  const counted = banned ? scoring.filter((c) => c.foil === 'wild' || c.suit !== banned) : scoring;

  // Two of a kind running: single cards from act 2, and any hand at all while a Pit Boss is watching.
  const last = world?.hand?.last;
  const seen = last === type && !!world?.enemies?.some((e) => e.kind === 'pitboss' && !e.dead && e.spawnT <= 0);
  const rattled = type === 'high' && last === 'high' && run.act >= t.repeatFromAct;

  const ctx: ScoreCtx = {
    type, played, held, scoring: counted, world, live,
    chips: spec.chips + level * spec.levelChips,
    mult: spec.mult + level * spec.levelMult,
    critChance: t.baseCrit, area: 1, knockback: 1, burn: false, gold: 0, blood: 0,
    repeat: seen || rattled ? t.repeatHigh : 1,
  };

  let glass = 1;
  for (const c of counted) {
    ctx.chips += cardChips(c.rank);
    for (const s of SUITS) {
      // A wild card is every suit at once, minus the one the House has banned.
      if (s === banned || (c.foil !== 'wild' && c.suit !== s)) continue;
      if (s === 'S') ctx.critChance += t.spadeCrit;
      else if (s === 'H') ctx.blood += t.heartBlood;
      else if (s === 'D') ctx.gold += t.diamondGold;
      else {
        ctx.area += t.clubArea;
        ctx.knockback += t.clubKnockback;
        ctx.burn = true;
      }
    }
  }
  // Foils still work on a card whose suit is banned.
  for (const c of scoring) {
    if (c.foil === 'lead') ctx.chips += t.leadChips;
    else if (c.foil === 'loaded') ctx.mult += t.loadedMult;
    else if (c.foil === 'gilded') ctx.gold += t.gildedGold;
    else if (c.foil === 'glass') glass *= t.glassMult;
  }
  ctx.mult *= glass;

  for (const v of run.vices) viceById(v.id)?.hooks.score?.(ctx, v);

  const shattered: number[] = [];
  if (live) {
    for (const c of scoring) if (c.foil === 'glass' && chance(rng, t.glassShatter)) shattered.push(c.id);
  }

  const scale = env.stats.damageMult * ctx.repeat;
  const damage = Math.round(ctx.chips * ctx.mult * scale);
  const hit = hitOf(ctx.chips, ctx.mult, spec.share, scale);

  return {
    type,
    scoring,
    ...(banned ? { bannedSuit: banned } : {}),
    chips: ctx.chips,
    mult: ctx.mult,
    damage,
    hit,
    critHit: Math.round(hit * env.stats.critMult),
    ...(ctx.repeat === 1 ? {} : { repeat: ctx.repeat, ...(seen ? { watched: true } : {}) }),
    critChance: world?.noCrit ? 0 : Math.min(1, ctx.critChance),
    area: ctx.area * env.stats.areaMult,
    knockback: ctx.knockback,
    burn: ctx.burn,
    gold: ctx.gold,
    blood: ctx.blood,
    shattered,
  };
}

export function scoreHand(
  played: Card[], held: Card[], run: RunState, world: World | null, live: boolean, rngOwner?: HasRng,
): HandScore {
  return scoreWith(scoreEnv(run, world), played, held, run, world, live, rngOwner ?? world ?? run);
}

/** Ids of the 1-5 cards with the highest expected damage; ties keep more cards in hand. */
export function bestHand(cards: Card[], run: RunState, world: World | null): number[] {
  const env = scoreEnv(run, world);
  const needHeld = run.vices.some((v) => viceById(v.id)?.hooks.score);
  const banned = world?.rule?.bannedHand;
  const n = Math.min(cards.length, TUNING.hand.max);
  const played: Card[] = [];
  let best: number[] = [];
  let bestValue = -1;
  for (let mask = 1; mask < 1 << n; mask++) {
    played.length = 0;
    for (let i = 0; i < n; i++) if (mask & (1 << i)) played.push(cards[i]!);
    if (played.length > TUNING.hand.selectMax) continue;
    const held = needHeld ? cards.filter((c) => !played.includes(c)) : [];
    const s = scoreWith(env, played, held, run, world, false, run);
    if (s.type === banned) continue;
    const value = s.damage * (1 + s.critChance * (env.stats.critMult - 1));
    if (value > bestValue || (value === bestValue && played.length < best.length)) {
      bestValue = value;
      best = played.map((c) => c.id);
    }
  }
  return best;
}
