// Every tuning number for enemies, bosses and waves. Units: px, world seconds, radians.
import type { Affix, BossKind, EnemyKind } from '../shared/types';

interface EnemyStats { r: number; hp: number; speed: number; /** Threat points against a wave budget. */ cost: number; /** First depth it can appear. */ depth: number }

export const ENEMY_STATS: Record<EnemyKind, EnemyStats> = {
  chip: { r: 13, hp: 18, speed: 128, cost: 1, depth: 1 },
  die: { r: 16, hp: 34, speed: 72, cost: 2, depth: 1 },
  croupier: { r: 18, hp: 40, speed: 95, cost: 3, depth: 3 },
  cherry: { r: 16, hp: 26, speed: 112, cost: 2.5, depth: 3 },
  bouncer: { r: 28, hp: 60, speed: 62, cost: 5, depth: 4 },
  cutpurse: { r: 14, hp: 42, speed: 225, cost: 3, depth: 4 },
  shark: { r: 17, hp: 46, speed: 170, cost: 4, depth: 5 },
  roulette: { r: 24, hp: 55, speed: 0, cost: 4.5, depth: 6 },
  ante: { r: 23, hp: 52, speed: 70, cost: 4, depth: 8 },
  shill: { r: 17, hp: 38, speed: 85, cost: 4, depth: 9 },
  collector: { r: 16, hp: 34, speed: 90, cost: 4, depth: 10 },
  cooler: { r: 20, hp: 55, speed: 78, cost: 5, depth: 11 },
};

export const SCALE = {
  /** Trash hp growth per map row, and the extra step on entering a new act. */
  hpPerDepth: 1.16,
  hpPerAct: 1.35,
  rowsPerAct: 7,
  hpPerStake: 0.1,
  countPerStake: 0.05,
  bulletPerStake: 0.025,
};

export const hpScale = (depth: number, stake: number): number =>
  SCALE.hpPerDepth ** Math.max(0, depth - 1) *
  SCALE.hpPerAct ** Math.floor(Math.max(0, depth - 1) / SCALE.rowsPerAct) *
  (1 + SCALE.hpPerStake * stake);

export const bulletScale = (stake: number): number => 1 + SCALE.bulletPerStake * stake;

/** Boss hp is set per act rather than by depth; only stakes raise it. */
export const BOSS_STATS: Record<BossKind, { r: number; hp: number; speed: number }> = {
  dealer: { r: 46, hp: 3200, speed: 80 },
  /** Per die. */
  snakeEyes: { r: 40, hp: 5500, speed: 90 },
  house: { r: 64, hp: 32000, speed: 45 },
};

export const AFFIXES: readonly Affix[] = ['swift', 'armoured', 'splitting', 'vampiric', 'volatile'];

export const AI = {
  spawnT: 0.7,
  spawnClear: 260,
  wallMargin: 2,
  avoidRange: 46,
  contact: 1,
  /** Chase aim-point wobble so swarms do not form a queue. */
  chaseOffset: 70,
  elite: { hp: 6, r: 1.3 },
  swift: 1.45,
  splitChips: 3,
  vampiric: { range: 300, healPerSecond: 0.02 },
  volatile: { delay: 0.6, radius: 110 },
  die: { trigger: 290, windup: 0.65, dash: 0.45, dashSpeed: 560, recover: 0.8 },
  croupier: { near: 260, far: 420, cooldown: 1.6, windup: 0.6, recover: 0.5, cards: 3, spread: 0.26, speed: 150, r: 9 },
  cherry: { trigger: 75, fuse: 0.65, ring: 14, ringSpeed: 165 },
  bouncer: { trigger: 340, windup: 0.85, charge: 0.9, chargeSpeed: 440, recover: 1, wallStun: 1.8 },
  cutpurse: { steal: 10, stealPerAct: 6, fleeSpeed: 200, fleeFor: 8 },
  shark: { orbit: 215, orbitFor: 2.2, windup: 0.6, lunge: 0.42, lungeSpeed: 540, recover: 0.9 },
  roulette: { idle: 1.2, windup: 0.8, fire: 2.6, recover: 1.6, arms: 3, interval: 0.17, turn: 1.3, speed: 145 },
  shill: { aura: 170, keep: 330 },
  collector: { keep: 470, cooldown: 1.4, aim: 0.85, lock: 0.25, recover: 1.6, speed: 700, r: 9 },
  ante: { cooldown: 3, windup: 0.7, recover: 0.8, ring: 8, ringSpeed: 140, chips: 4 },
  cooler: { aura: 190, keep: 130 },
};

export const BOSS = {
  telegraph: 0.8,
  introIdle: 1.2,
  /** Idle and recovery are multiplied by this in each successive phase. */
  phaseHaste: [1, 0.85, 0.7],
  idle: 0.9,
  recover: 1.5,
  phaseRecover: 2,
  phases: [0.66, 0.33],
  maxAdds: 8,
  addEvery: 16,
  addCount: 3,
  rule: { duration: 10, cooldown: 9 },
  snake: { signatureChance: 0.18, signatureEvery: 5, secondPhase: 0.5, enrageHaste: 0.6 },
};

export const WAVES = {
  maxAlive: 90,
  /** Threat points per wave: base + perDepth * depth. */
  budget: 13,
  budgetPerDepth: 2,
  maxBudget: 48,
  eliteBudget: 0.55,
  /** Next wave once this fraction of the last is left (and a short breather has passed), or after timeout. */
  remain: 0.2,
  breather: 1.5,
  timeout: 22,
  firstDelay: 0.3,
};
