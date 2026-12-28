import type { PlayerStats, RunState } from '../shared/types';
import { BASE_STATS, TUNING } from '../sim/config';
import { lawById } from './laws';
import { viceById } from './vices';

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** BASE_STATS, plus the run's additive modifiers, then whatever the vices do to them. */
export function playerStats(run: RunState): PlayerStats {
  const s: PlayerStats = { ...BASE_STATS };
  for (const key of Object.keys(run.mods) as (keyof PlayerStats)[]) s[key] += run.mods[key] ?? 0;
  for (const v of run.vices) viceById(v.id)?.hooks.stats?.(s, v, run);
  for (const id of run.laws) lawById(id)?.stats?.(s);
  s.handSize = clamp(Math.round(s.handSize), 1, TUNING.hand.max);
  s.discards = Math.max(0, Math.round(s.discards));
  s.dashCharges = Math.max(1, Math.round(s.dashCharges));
  s.idleTime = clamp(s.idleTime, 0, 1);
  s.drawInterval = Math.max(0.15, s.drawInterval);
  s.dashRecharge = Math.max(0.3, s.dashRecharge);
  s.gunInterval = Math.max(0.08, s.gunInterval);
  s.goldMult = Math.max(0, s.goldMult);
  return s;
}
