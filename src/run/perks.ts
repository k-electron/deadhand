// Debts: small permanent perks bought with markers. `apply` runs once, when a run starts.
import { pick } from '../shared/rng';
import type { MetaState, PlayerStats, RunState } from '../shared/types';
import { BASE_STATS } from '../sim/config';
import { idleVice } from './rewards';
import { VICES } from './vices';

export interface Perk {
  id: string;
  name: string;
  /** What one level does. */
  text: string;
  /** Marker price of each level; the length is the maximum level. */
  costs: number[];
  apply(run: RunState, level: number): void;
}

const addMod = (run: RunState, key: keyof PlayerStats, amount: number): void => {
  run.mods[key] = (run.mods[key] ?? 0) + amount;
};

export const PERKS: readonly Perk[] = [
  {
    id: 'nest_egg', name: 'Nest Egg', text: 'Start each run with 25 gold more.', costs: [6, 14, 28],
    apply(run, level) { run.gold += 25 * level; },
  },
  {
    id: 'long_arms', name: 'Long Arms', text: 'Pick things up from 25% further away.', costs: [6, 12, 20],
    apply(run, level) { addMod(run, 'pickupRadius', BASE_STATS.pickupRadius * 0.25 * level); },
  },
  {
    id: 'light_feet', name: 'Light Feet', text: 'Move 4% faster.', costs: [8, 18, 32],
    apply(run, level) { addMod(run, 'moveSpeed', BASE_STATS.moveSpeed * 0.04 * level); },
  },
  {
    id: 'quick_heels', name: 'Quick Heels', text: '[dash|Dashes] recharge 7% faster.', costs: [10, 22, 36],
    apply(run, level) { addMod(run, 'dashRecharge', -BASE_STATS.dashRecharge * 0.07 * level); },
  },
  {
    id: 'thick_hide', name: 'Thick Hide', text: '+1 maximum health.', costs: [15, 45],
    apply(run, level) { run.maxHp += level; run.hp += level; },
  },
  {
    id: 'spare_card', name: 'Spare Sleeve', text: 'Start each room with +1 [discard].', costs: [20, 50],
    apply(run, level) { addMod(run, 'discards', level); },
  },
  {
    id: 'killer_instinct', name: 'Killer Instinct', text: '[crit|Crits] deal 10% more of the base damage.', costs: [12, 26, 44],
    apply(run, level) { addMod(run, 'critMult', 0.1 * level); },
  },
  {
    id: 'old_flame', name: 'Old Flame', text: 'Start each run with a random common [vice].', costs: [40],
    apply(run) {
      const pool = VICES.filter((v) => v.rarity === 'common' && !run.locked.includes(`vice:${v.id}`) && !run.vices.some((o) => o.id === v.id)
        && !idleVice(run, v.id));
      if (pool.length && run.vices.length < run.viceSlots) run.vices.push({ id: pick(run, pool).id, n: 0 });
    },
  },
];

/** Perks no longer sold, and what each of their levels cost: whoever bought one gets the markers back. */
const WITHDRAWN: Record<string, readonly number[]> = { deep_breath: [14, 34] };

/** Markers owed for the withdrawn perks a save still owns. Saving drops them, so it is paid once. */
export const refundFor = (owned: Record<string, unknown>): number =>
  Object.entries(WITHDRAWN).reduce((sum, [id, costs]) => {
    const level = owned[id];
    return sum + (typeof level === 'number' ? costs.slice(0, Math.max(0, Math.floor(level))).reduce((a, b) => a + b, 0) : 0);
  }, 0);

export function buyPerk(meta: MetaState, id: string): boolean {
  const perk = PERKS.find((p) => p.id === id);
  if (!perk) return false;
  const level = meta.perks[id] ?? 0;
  const cost = perk.costs[level];
  if (cost === undefined || meta.markers < cost) return false;
  meta.markers -= cost;
  meta.perks[id] = level + 1;
  return true;
}
