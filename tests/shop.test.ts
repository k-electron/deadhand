// The shop takes no gold for something that would do nothing, and says why.
import { describe, expect, it } from 'vitest';
import { newRun, rollShop } from '../src/run/run';
import { loadMeta, type StorageLike } from '../src/run/save';
import { buy, unsellable } from '../src/run/shop';
import { VICES } from '../src/run/vices';
import type { CharacterId, Offer, RunState } from '../src/shared/types';

const memory = (): StorageLike => {
  const data = new Map<string, string>();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
};
function start(character: CharacterId = 'gunslinger'): RunState {
  const meta = loadMeta(memory());
  const run = newRun({ character, stake: 0, seed: 'shop', daily: false, meta });
  run.gold = 500;
  return run;
}
const vice = (viceId: string): Offer => ({ kind: 'vice', viceId });
function selling(run: RunState, offer: Offer) {
  const shop = rollShop(run);
  shop.items = [{ offer, price: 30, sold: false }];
  return { shop, result: buy(run, shop, 0) };
}

describe('the shop', () => {
  it('will not sell healing at full health, and will once it is needed', () => {
    const run = start();
    const full = selling(run, { kind: 'heal', amount: 2 });
    expect(full.result).toEqual({ ok: false, reason: 'You are at full health.' });
    expect(run.gold).toBe(500);
    expect(full.shop.items[0]!.sold).toBe(false);
    run.hp -= 1;
    expect(selling(run, { kind: 'heal', amount: 2 }).result.ok).toBe(true);
    expect(run.hp).toBe(run.maxHp);
    expect(run.gold).toBe(470);
  });

  it('will not sell a vice that no card of yours can set off, unless a card is Wild', () => {
    const run = start('widow');
    expect(selling(run, vice('nightstick')).result).toEqual({ ok: false, reason: 'No card of yours is a Club.' });
    expect(run.gold).toBe(500);
    expect(unsellable(run, vice('gravedigger'))).toBeNull();
    run.deck[0]!.foil = 'wild';
    expect(unsellable(run, vice('nightstick'))).toBeNull();
  });

  it('knows a short deck has no low cards', () => {
    expect(unsellable(start('counter'), vice('small_fry'))).toMatch(/no 2s/);
    expect(unsellable(start(), vice('small_fry'))).toBeNull();
  });

  it('will not fill the last slot with the vice that pays for empty ones', () => {
    const run = start();
    run.vices = VICES.filter((v) => v.id !== 'empty_chair').slice(0, run.viceSlots - 1).map((v) => ({ id: v.id, n: 0 }));
    expect(unsellable(run, vice('empty_chair'))).toBeTruthy();
    run.vices.pop();
    expect(unsellable(run, vice('empty_chair'))).toBeNull();
  });

  it('will not sell a vice for discards to someone with none', () => {
    const run = start();
    expect(unsellable(run, vice('sunk_cost'))).toBeNull();
    run.mods.discards = -9;
    expect(unsellable(run, vice('sunk_cost'))).toMatch(/no discards/);
    expect(unsellable(run, vice('burn_evidence'))).toMatch(/no discards/);
  });

  it('every card-bound rule names a vice that exists', () => {
    const run = start();
    run.deck = [];
    const bound = VICES.filter((v) => unsellable(run, vice(v.id)) !== null).map((v) => v.id).sort();
    expect(bound).toEqual(['aces_eights', 'boot_ace', 'court_bribe', 'gravedigger', 'heart_on_back', 'nightstick', 'pawned_ring', 'small_fry', 'sweetheart', 'transfusion']);
  });
});
