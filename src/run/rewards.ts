// Offers: what can be won or bought, how it is described and what taking it does.
import { int, pick, weighted } from '../shared/rng';
import type { Card, Foil, HandType, MapNode, Offer, Rank, RunState, Suit } from '../shared/types';
import type { Rarity } from '../sim/api';
import { TUNING } from '../sim/config';
import { DOOR } from '../sim/enemyConfig';
import { HAND_ORDER, HAND_SPECS, hitOf } from '../sim/hands';
import { playerStats } from './stats';
import { deckOf } from './decks';
import { VICES, viceById } from './vices';

/** The vice slots a run has from the moment the act 2 boss is beaten: one more than it starts with. */
export const LATE_SLOTS = 7;

export const FOILS: readonly Foil[] = ['gilded', 'loaded', 'lead', 'wild', 'glass', 'ghost'];

/** The foils this run may roll. */
export const foilsFor = (run: RunState): Foil[] => FOILS.filter((f) => !run.locked.includes(`foil:${f}`));

export const foilName = (f: Foil): string => f[0]!.toUpperCase() + f.slice(1);

export function foilText(f: Foil): string {
  const s = TUNING.score;
  switch (f) {
    case 'gilded': return `+${s.gildedGold} [gold] when [scoring|scored]`;
    case 'loaded': return `+${s.loadedMult} [mult] when [scoring|scored]`;
    case 'lead': return `+${s.leadChips} [chips] when [scoring|scored]`;
    case 'wild': return 'counts as every suit';
    case 'glass': return `x${s.glassMult} [mult] when [scoring|scored], and a 1 in ${Math.round(1 / s.glassShatter)} chance it breaks for good`;
    case 'ghost': return `comes back to your hand ${TUNING.hand.ghostReturn} second after you play it`;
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

const suit = (s: Suit) => (c: Card): boolean => c.suit === s || c.foil === 'wild';

/** Vices that work off certain cards: with none of them in the deck they would sit idle. A Wild card is every suit. */
const NEEDS: Readonly<Record<string, readonly [string, (c: Card) => boolean]>> = {
  gravedigger: ['No card of yours is a Spade.', suit('S')],
  sweetheart: ['No card of yours is a Heart.', suit('H')],
  heart_on_back: ['No card of yours is a Heart.', suit('H')],
  transfusion: ['No card of yours is a Heart.', suit('H')],
  pawned_ring: ['No card of yours is a Diamond.', suit('D')],
  nightstick: ['No card of yours is a Club.', suit('C')],
  court_bribe: ['You have no Jacks, Queens or Kings.', (c) => c.rank >= 11 && c.rank <= 13],
  boot_ace: ['You have no Aces.', (c) => c.rank === 14],
  aces_eights: ['You have no Aces or 8s.', (c) => c.rank === 14 || c.rank === 8],
  small_fry: ['You have no 2s, 3s, 4s or 5s.', (c) => c.rank <= 5],
};

const DISCARDERS = ['burn_evidence', 'sunk_cost'];

/** Why this vice could do nothing for this run, or null when it can work. Nobody is offered one that cannot. */
export function idleVice(run: RunState, id: string): string | null {
  const need = NEEDS[id];
  if (need && !run.deck.some(need[1])) return need[0];
  if (DISCARDERS.includes(id) && playerStats(run).discards === 0) return 'You have no discards for it to work on.';
  if (id === 'empty_chair' && run.vices.length >= run.viceSlots - 1) return 'It would fill your last empty slot.';
  return null;
}

/** A vice the player does not own, has not been offered yet and could use, or null when the pool is dry. */
export function rollVice(run: RunState, weights: RarityWeights, taken: Set<string>): string | null {
  const pool = VICES.filter((v) => !run.locked.includes(`vice:${v.id}`) && !taken.has(v.id) && !run.vices.some((o) => o.id === v.id)
    && !idleVice(run, v.id));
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
  // No Trick for five of a kind while the deck cannot make one.
  const five = run.deck.some((c) => run.deck.filter((o) => o.rank === c.rank).length >= 5);
  return weighted(run, HAND_ORDER.filter((h) => five || h !== 'five').map((h) => [h, TRICK_WEIGHTS[h] + (40 * (counts[h] ?? 0)) / total] as const));
}

/** Always foiled, since a plain card only thins the deck's odds; never outside what the character's deck is built from. */
export function rollCard(run: RunState): Card {
  const base = deckOf(run.character, run.deckId).build();
  const suits = [...new Set(base.map((c) => c.suit))];
  const ranks = [...new Set(base.map((c) => c.rank))].sort((a, b) => a - b);
  const foil = pick(run, foilsFor(run)) ?? null;
  return { id: 0, rank: pick(run, ranks), suit: pick(run, suits), foil };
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
  // The act 2 boss also pays a seventh vice slot, before the choices are rolled, so one of them can go straight in.
  if (node.kind === 'boss' && run.act === 2 && !run.beyond) run.viceSlots = Math.max(run.viceSlots, LATE_SLOTS);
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
      const damageMult = playerStats(run).damageMult;
      const hit = (l: number): number =>
        hitOf(spec.chips + (l - 1) * spec.levelChips, spec.mult + (l - 1) * spec.levelMult, spec.share, damageMult);
      return {
        title: `${spec.name} Trick`,
        text: `[hand-level|Level] ${level} to ${level + 1}: ${hit(level)} to ${hit(level + 1)} a hit, ${spec.hits} ${spec.unit}. The [chips] on your cards add more.`,
        icon: 'card',
      };
    }
    case 'card': {
      const { card } = offer;
      // A reward saved by an older build may still hold a plain card.
      const foil = card.foil ? ` [${card.foil}|${foilName(card.foil)} foil]: ${foilText(card.foil)}.` : '';
      return { title: cardName(card), text: `Add to your deck.${foil}`, icon: card.suit };
    }
    case 'gold': return { title: `${offer.amount} Gold`, text: '[gold|Money] up front.', icon: 'coin' };
    case 'heal': return { title: 'Patch Up', text: `Heal ${offer.amount} [health].`, icon: 'heart' };
    case 'maxHp': return { title: 'Thicker Skin', text: `+${offer.amount} maximum [health].`, icon: 'heart' };
  }
}
