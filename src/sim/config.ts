// Every tuning number for the player, hands and the world. Units: px, seconds, radians.
// Times are world seconds unless the name says otherwise.
import type { PlayerStats } from '../shared/types';

export const BASE_STATS: PlayerStats = {
  moveSpeed: 270,
  handSize: 7,
  drawInterval: 0.55,
  discards: 3,
  dashCharges: 2,
  dashRecharge: 2.4,
  gunDamage: 5,
  gunInterval: 0.34,
  idleTime: 0.04,
  pickupRadius: 80,
  damageMult: 1,
  goldMult: 1,
  critMult: 2,
  areaMult: 1,
};

export const TUNING = {
  arena: { w: 1280, h: 800 },
  maxStep: 1 / 60,
  timeEaseRate: 18,
  burst: 0.22,
  hitstop: { bigKill: 0.05, playerHit: 0.12, bossKill: 0.25, max: 0.3, bigRadius: 20 },
  player: {
    radius: 13,
    /** Real seconds from rest to full speed. */
    accelTime: 0.08,
    invuln: 1,
    dashTime: 0.16,
    dashSpeed: 900,
    /** The hurtbox is this fraction of the body, to forgive near misses. */
    hurtScale: 0.75,
  },
  gun: { speed: 720, range: 520, radius: 4, knockback: 30 },
  hand: {
    max: 9,
    selectMax: 5,
    ghostReturn: 1,
    /** The deal pauses this long after a hand, so many tiny hands draw fewer cards than one big one. */
    playPause: 0.6,
    killsPerDiscard: 12,
  },
  score: {
    baseCrit: 0.05,
    spadeCrit: 0.08,
    clubArea: 0.12,
    clubKnockback: 0.12,
    heartBlood: 1,
    diamondGold: 1,
    gildedGold: 3,
    loadedMult: 4,
    leadChips: 30,
    glassMult: 2,
    glassShatter: 0.25,
  },
  blood: { perHeal: 12 },
  damage: {
    armourGun: 0.5,
    armourOther: 0.8,
    shielded: 0.4,
    flash: 0.09,
    burnTime: 3,
    /** Fraction of the triggering hit dealt again over the burn. */
    burnFraction: 0.3,
    burnTick: 0.25,
    /** For burn applied without a hit to derive it from. */
    burnDps: 6,
    knockbackRadius: 12,
    /** How fast knockback velocity dies away, per second. */
    knockbackDecay: 9,
    slowDecay: 0.6,
    slowStrength: 0.6,
  },
  obstacle: { gunDamage: 1, bulletDamage: 1 },
  separation: { cell: 64, strength: 0.5 },
  pickup: { life: 30, speed: 520, vacuumSpeed: 900, collect: 8, drag: 6, scatter: 130, heartHeal: 1, eliteHeart: 0.25, maxCoins: 5 },
  attack: {
    /** Distance in front of the player where hand projectiles appear. */
    muzzle: 18,
    high: { speed: 780, radius: 9, pierce: 1, life: 1.4, knockback: 220 },
    pair: { speed: 560, radius: 8, life: 2.2, spread: 0.45, turn: 7, knockback: 160 },
    twoPair: { speed: 640, radius: 8, life: 2.6, spread: 0.3, bounces: 3, seek: 340, knockback: 130 },
    three: { pellets: 9, speed: 700, radius: 6, life: 0.55, cone: 0.85, knockback: 170, pierce: 0 },
    straight: { halfWidth: 22, dur: 0.28, knockback: 260 },
    flush: { radius: 250, dur: 0.45, knockback: 420 },
    fullHouse: { dur: 8, interval: 0.3, speed: 700, range: 460, radius: 5, offset: 46, knockback: 50 },
    four: { count: 4, fall: 0.55, stagger: 0.16, radius: 82, scatter: 70, linger: 0.25, knockback: 300 },
    straightFlush: { dur: 2.5, halfWidth: 20, turnsPerSecond: 0.8, knockback: 180 },
    royal: { radius: 1600, dur: 0.6, knockback: 300 },
    five: { dur: 2.2, radius: 300, core: 40, pull: 330, tick: 0.25, tickScale: 0.05, burstRadius: 220, knockback: 500 },
    blastDur: 0.3,
    extra: { speed: 700, radius: 6, life: 1.2 },
  },
  bullet: { life: 8, radius: 7, margin: 40 },
} as const;
