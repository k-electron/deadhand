import { int } from '../shared/rng';
import type { Offer, RunState, ShopItem, ShopState } from '../shared/types';
import { applyOffer, idleVice, rollCard, rollTrick, rollVice, viceWeights } from './rewards';
import { priceFactor } from './stakes';
import { VICE_PRICE, viceById } from './vices';

export const MIN_DECK = 10;

const PRICE = { trick: 35, card: 25, heal: 30 };
/** The first reroll of a shop's stock, and what each one adds to the next. */
export const REROLL = { price: 10, step: 5 };
const SHOP_HEAL = 2;

type Result = { ok: boolean; reason?: string };

/** Why buying this would get the player nothing, or cannot be done at all; null when it can be bought. */
export function unsellable(run: RunState, offer: Offer): string | null {
  if (offer.kind === 'heal') return run.hp >= run.maxHp ? 'You are at full health.' : null;
  if (offer.kind !== 'vice') return null;
  if (run.vices.some((v) => v.id === offer.viceId)) return 'You already have it.';
  if (run.vices.length >= run.viceSlots) return 'No empty vice slot. Sell one first.';
  return idleVice(run, offer.viceId);
}

const priced = (run: RunState, base: number): number => Math.round(base * priceFactor(run));

const item = (run: RunState, offer: Offer, base: number): ShopItem =>
  ({ offer, price: priced(run, base) + int(run, -3, 3), sold: false });

function stock(run: RunState): ShopItem[] {
  const items: ShopItem[] = [];
  const taken = new Set<string>();
  const vices = int(run, 2, 3);
  for (let i = 0; i < vices; i++) {
    const viceId = rollVice(run, viceWeights(run, 'normal'), taken);
    if (viceId) items.push(item(run, { kind: 'vice', viceId }, VICE_PRICE[viceById(viceId)!.rarity]));
  }
  const first = rollTrick(run);
  let second = rollTrick(run);
  while (second === first) second = rollTrick(run);
  for (const hand of [first, second]) items.push(item(run, { kind: 'trick', hand }, PRICE.trick));
  for (let i = 0; i < 2; i++) items.push(item(run, { kind: 'card', card: rollCard(run) }, PRICE.card));
  items.push(item(run, { kind: 'heal', amount: SHOP_HEAL }, PRICE.heal));
  return items;
}

export function rollShop(run: RunState): ShopState {
  return {
    items: stock(run),
    removalPrice: priced(run, 30 + 15 * run.removalsBought),
    removalUsed: false,
    rerollPrice: priced(run, REROLL.price),
  };
}

export function buy(run: RunState, shop: ShopState, i: number): Result {
  const it = shop.items[i];
  if (!it) return { ok: false, reason: 'Nothing there.' };
  if (it.sold) return { ok: false, reason: 'Already sold.' };
  const why = unsellable(run, it.offer);
  if (why) return { ok: false, reason: why };
  if (run.gold < it.price) return { ok: false, reason: 'Not enough gold.' };
  const applied = applyOffer(run, it.offer);
  if (!applied.ok) return applied;
  run.gold -= it.price;
  it.sold = true;
  return { ok: true };
}

export function rerollShop(run: RunState, shop: ShopState): Result {
  if (run.gold < shop.rerollPrice) return { ok: false, reason: 'Not enough gold.' };
  run.gold -= shop.rerollPrice;
  shop.rerollPrice += priced(run, REROLL.step);
  const healed = shop.items.some((it) => it.offer.kind === 'heal' && it.sold);
  shop.items = stock(run);
  for (const it of shop.items) if (it.offer.kind === 'heal') it.sold = healed;
  return { ok: true };
}

/** Pays for a card removal; the caller then resolves the pick. */
export function buyRemoval(run: RunState, shop: ShopState): Result {
  if (shop.removalUsed) return { ok: false, reason: 'One removal per visit.' };
  if (run.deck.length <= MIN_DECK) return { ok: false, reason: 'Your deck is too thin to cut.' };
  if (run.gold < shop.removalPrice) return { ok: false, reason: 'Not enough gold.' };
  run.gold -= shop.removalPrice;
  run.removalsBought += 1;
  shop.removalUsed = true;
  return { ok: true };
}

export function sellPrice(run: RunState, i: number): number {
  const owned = run.vices[i];
  return owned ? Math.floor((viceById(owned.id)?.price ?? 0) / 2) : 0;
}

export function sellVice(run: RunState, i: number): void {
  if (!run.vices[i]) return;
  run.gold += sellPrice(run, i);
  run.vices.splice(i, 1);
}

/** Moves a vice one place earlier or later. The object goes whole, so its counter goes with it. */
export function moveVice(run: RunState, i: number, by: -1 | 1): boolean {
  const a = run.vices[i];
  const b = run.vices[i + by];
  if (!a || !b) return false;
  run.vices[i] = b;
  run.vices[i + by] = a;
  return true;
}
