// Offers: what can be won or bought, how it is described and what taking it does.
import { chance, int, pick, weighted } from '../shared/rng';
import type { Card, Foil, HandType, MapNode, Offer, Rank, RunState, Suit } from '../shared/types';
import type { Rarity } from '../sim/api';
import { TUNING } from '../sim/config';
import { DOOR } from '../sim/enemyConfig';
import { HAND_ORDER, HAND_SPECS } from '../sim/hands';
import { playerStats } from './stats';
import { deckOf } from './decks';
import { VICES, viceById } from './vices';

export const FOILS: readonly Foil[] = ['gilded', 'loaded', 'lead', 'wild', 'glass', 'ghost'];

/** The foils this run may roll. */
export const foilsFor = (run: RunState): Foil[] => FOILS.filter((f) => !run.locked.includes(`foil:${f}`));

export const foilName = (f: Foil): string => f[0]!.toUpperCase() + f.slice(1);

export function foilText(f: Foil): string {
  const s = TUNING.score;
  switch (f) {
    case 'gilded': return `+${s.gildedGold} gold when scored`;
    case 'loaded': return `+${s.loadedMult} mult when scored`;
    case 'lead': return `+${s.leadChips} chips when scored`;
    case 'wild': return 'counts as every suit';
    case 'glass': return `x${s.glassMult} mult, 1 in ${Math.round(1 / s.glassShatter)} to shatter for good`;
    case 'ghost': return `returns to your hand ${TUNING.hand.ghostReturn}s after being played`;
  }
}

const RANK_NAMES: Partial<Record<Rank, string>> = { 11: 'Jack', 12: 'Queen', 13: 'King', 14: 'Ace' };
const SUIT_NAMES: Record<Suit, string> = { S: 'Spades', H: 'Hearts', D: 'Diamonds', C: 'Clubs' };
export const cardName = (c: Card): string => `${RANK_NAMES[c.rank] ?? c.rank} of ${SUIT_NAMES[c.suit]}`;

export type RarityWeights = Record<Rarity, number>;

export function viceWeights(run: RunState, source: 'normal' | 'elite' | 'boss'): RarityWeights {
  if (source === 'boss') return { common: 0, uncommon: 40, rare: 60 };
  if (source === 'elite') return { common: 34, uncommon: 46, rare: 14 + 6 * run.act };
  return [
    { common: 66, uncommon: 28, rare: 6 },
    { common: 52, uncommon: 36, rare: 12 },
    { common: 40, uncommon: 42, rare: 18 },
  ][run.act - 1]!;
}

/** A vice the player does not own and has not been offered yet, or null when the pool is dry. */
export function rollVice(run: RunState, weights: RarityWeights, taken: Set<string>): string | null {
  const pool = VICES.filter((v) => !run.locked.includes(`vice:${v.id}`) && !taken.has(v.id) && !run.vices.some((o) => o.id === v.id));
  const tiers = (['common', 'uncommon', 'rare'] as const)
    .filter((r) => weights[r] > 0 && pool.some((v) => v.rarity === r))
    .map((r) => [r, weights[r]] as const);
  if (tiers.length === 0) return null;
  const rarity = weighted(run, tiers);
  const id = pick(run, pool.filter((v) => v.rarity === rarity)).id;
  taken.add(id);
  return id;
}

const TRICK_WEIGHTS: Record<HandType, number> = {
  high: 7, pair: 14, twoPair: 12, three: 12, straight: 9, flush: 9, fullHouse: 8, four: 5, straightFlush: 2, royal: 1, five: 1,
};

/** Leans toward the hands this run actually plays. */
export function rollTrick(run: RunState): HandType {
  const counts = run.stats.handCounts;
  const total = Math.max(1, HAND_ORDER.reduce((s, h) => s + (counts[h] ?? 0), 0));
  return weighted(run, HAND_ORDER.map((h) => [h, TRICK_WEIGHTS[h] + (40 * (counts[h] ?? 0)) / total] as const));
}

/** Always foiled or a high card, never outside what the character's deck is built from. */
export function rollCard(run: RunState): Card {
  const base = deckOf(run.character, run.deckId).build();
  const suits = [...new Set(base.map((c) => c.suit))];
  const ranks = [...new Set(base.map((c) => c.rank))].sort((a, b) => a - b);
  const foil = chance(run, 0.7) ? pick(run, foilsFor(run)) : null;
  const rank = pick(run, foil ? ranks : ranks.slice(-4));
  return { id: 0, rank, suit: pick(run, suits), foil };
}

const offerKey = (o: Offer): string => {
  switch (o.kind) {
    case 'vice': return `v:${o.viceId}`;
    case 'trick': return `t:${o.hand}`;
    case 'card': return `c:${o.card.rank}${o.card.suit}${o.card.foil}`;
    default: return o.kind;
  }
};

type Slot = 'vice' | 'trick' | 'card' | 'any';

function rollSlot(run: RunState, slot: Slot, weights: RarityWeights, taken: Set<string>): Offer {
  const kind = slot === 'any' ? weighted(run, [['vice', 35], ['trick', 35], ['card', 30]] as const) : slot;
  if (kind === 'vice') {
    const viceId = rollVice(run, weights, taken);
    if (viceId) return { kind: 'vice', viceId };
  }
  if (kind === 'card') return { kind: 'card', card: rollCard(run) };
  return { kind: 'trick', hand: rollTrick(run) };
}

/** Rolls the spoils of a room. The gold is returned, not added: the caller pays it out. */
export function rollRewards(run: RunState, node: MapNode): { gold: number; choices: Offer[] } {
  let base: number;
  let slots: Slot[];
  let weights = viceWeights(run, 'normal');
  switch (node.kind) {
    case 'elite':
      base = int(run, 28, 36);
      slots = ['vice', 'vice', weighted(run, [['trick', 1], ['card', 1]] as const)];
      weights = viceWeights(run, 'elite');
      break;
    case 'boss':
      base = 60;
      slots = ['vice', 'vice', 'vice'];
      weights = viceWeights(run, 'boss');
      break;
    case 'treasure':
      base = int(run, 20, 30);
      slots = ['vice', 'vice', 'any'];
      weights = viceWeights(run, 'elite');
      break;
    default:
      base = int(run, 14, 20);
      slots = ['any', 'any', 'any'];
  }
  // Behind a marked door: a vice to choose, a better one than usual, and more gold.
  if (run.door === node.id) {
    base *= DOOR.gold;
    slots = ['vice', 'vice', 'vice'];
    weights = viceWeights(run, 'elite');
  }
  const gold = Math.max(0, Math.round(base * (1 + 0.25 * (run.act - 1)) * playerStats(run).goldMult));

  const taken = new Set<string>();
  const seen = new Set<string>();
  const choices: Offer[] = [];
  for (const slot of slots) {
    let offer = rollSlot(run, slot, weights, taken);
    for (let tries = 0; tries < 20 && seen.has(offerKey(offer)); tries++) offer = rollSlot(run, 'any', weights, taken);
    seen.add(offerKey(offer));
    choices.push(offer);
  }
  return { gold, choices };
}

export function applyOffer(run: RunState, offer: Offer): { ok: boolean; reason?: string } {
  switch (offer.kind) {
    case 'vice':
      if (!viceById(offer.viceId)) return { ok: false, reason: 'No such vice.' };
      if (run.vices.some((v) => v.id === offer.viceId)) return { ok: false, reason: 'You already have that vice.' };
      if (run.vices.length >= run.viceSlots) return { ok: false, reason: 'No empty vice slot. Sell a vice first.' };
      run.vices.push({ id: offer.viceId, n: 0 });
      break;
    case 'trick':
      run.handLevels[offer.hand] += 1;
      break;
    case 'card':
      run.deck.push({ ...offer.card, id: run.nextCardId++ });
      break;
    case 'gold':
      run.gold += Math.max(0, offer.amount);
      run.stats.goldEarned += Math.max(0, offer.amount);
      break;
    case 'heal':
      if (run.hp >= run.maxHp) return { ok: false, reason: 'You are already at full health.' };
      run.hp = Math.min(run.maxHp, run.hp + offer.amount);
      break;
    case 'maxHp':
      run.maxHp += offer.amount;
      run.hp += offer.amount;
      break;
  }
  return { ok: true };
}

export function describeOffer(run: RunState, offer: Offer): { title: string; text: string; icon: string; rarity?: Rarity } {
  switch (offer.kind) {
    case 'vice': {
      const v = viceById(offer.viceId);
      if (!v) return { title: 'Unknown', text: '', icon: 'card' };
      const n = run.vices.find((o) => o.id === v.id)?.n ?? 0;
      return { title: v.name, text: v.desc.replace('{n}', String(n)), icon: v.icon, rarity: v.rarity };
    }
    case 'trick': {
      const spec = HAND_SPECS[offer.hand];
      const level = run.handLevels[offer.hand];
      return {
        title: `${spec.name} Trick`,
        text: `${spec.name} level ${level} to ${level + 1}: +${spec.levelChips} chips, +${spec.levelMult} mult.`,
        icon: 'card',
      };
    }
    case 'card': {
      const { card } = offer;
      const foil = card.foil ? `${foilName(card.foil)}: ${foilText(card.foil)}.` : 'A plain high card.';
      return { title: cardName(card), text: `Add to your deck. ${foil}`, icon: card.suit };
    }
    case 'gold': return { title: `${offer.amount} Gold`, text: 'Money up front.', icon: 'coin' };
    case 'heal': return { title: 'Patch Up', text: `Heal ${offer.amount} health.`, icon: 'heart' };
    case 'maxHp': return { title: 'Thicker Skin', text: `+${offer.amount} maximum health.`, icon: 'heart' };
  }
}
