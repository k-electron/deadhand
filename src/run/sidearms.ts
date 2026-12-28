// The six sidearms. Every number they use is in this table; sim/player.ts reads it.
import type { SidearmId } from '../shared/types';
import { TUNING } from '../sim/config';

export interface Sidearm {
  id: SidearmId;
  name: string;
  /** Exactly what it does. */
  desc: string;
  /** How it wants you to move. */
  tip: string;
  icon: string;
  /** Multiples of the sidearm damage and interval stats, so vices and perks still apply. */
  damage: number;
  interval: number;
  speed: number;
  range: number;
  radius: number;
  knockback: number;
  pierce: number;
  /** Shots per trigger pull, spread over `cone` radians. */
  pellets?: number;
  cone?: number;
  /** Every nth shot crits. */
  critEvery?: number;
  /** A kill closer than this draws a card. */
  drawWithin?: number;
  /** Damage multiple reached at `farAt` pixels of flight, growing from `damage` at none. */
  farDamage?: number;
  farAt?: number;
  /** How many enemies it shoots at once. */
  targets?: number;
  /** Volleys before a reload of `reload` intervals. */
  mag?: number;
  reload?: number;
  /** Fires a card from the discard pile; these are the suit effects. */
  cards?: { spadeCrit: number; heartBlood: number; diamondGold: number };
}

export const SIDEARMS: readonly Sidearm[] = [
  {
    id: 'peacemaker', name: 'Peacemaker', icon: 'bullet',
    desc: 'Steady single shots. Every 6th shot [crit|crits].', tip: 'Plays well anywhere.',
    damage: 0.9, interval: 1, ...TUNING.gun, pierce: 0, critEvery: 6,
  },
  {
    id: 'sawedoff', name: 'Sawed-off', icon: 'shell',
    desc: 'Slow 5-pellet blast with short reach. A kill within about 3 of your widths draws a card.', tip: 'Get in close.',
    damage: 0.8, interval: 2.4, speed: 640, range: 210, radius: 4, knockback: 110, pierce: 0,
    pellets: 5, cone: 0.55, drawWithin: 90,
  },
  {
    id: 'derringer', name: 'Derringer', icon: 'hand',
    desc: 'One heavy shot, then a long reload. Playing a hand reloads it at once.', tip: 'Keep moving and keep playing.',
    damage: 4.5, interval: 5, speed: 900, range: 430, radius: 7, knockback: 240, pierce: 0,
  },
  {
    id: 'rifle', name: 'Long Rifle', icon: 'needle',
    desc: 'Slow shots that pierce 3. The farther the enemy, the harder they hit: up to three times as hard from a third of the room away.', tip: 'Keep your distance.',
    damage: 1.3, interval: 3, speed: 1250, range: 900, radius: 4, knockback: 60, pierce: 3, farDamage: 4, farAt: 480,
  },
  {
    id: 'twins', name: 'Twin Snubs', icon: 'knife',
    desc: 'Fast weak shots at two enemies. Reload after 8 volleys; [dash|dashing] reloads both.', tip: 'Dash to reload in a crowd.',
    damage: 0.6, interval: 0.55, speed: 780, range: 440, radius: 3, knockback: 18, pierce: 0,
    targets: 2, mag: 8, reload: 7,
  },
  {
    id: 'letter', name: 'Dead Letter', icon: 'card',
    desc: 'Throws a random discard: higher cards hit harder. Spades may [crit], Clubs [burn], Heart kills give [blood], Diamond kills give gold.',
    tip: 'Discard and play to feed it.',
    damage: 1.1, interval: 1.15, speed: 640, range: 520, radius: 6, knockback: 50, pierce: 0,
    cards: { spadeCrit: 0.35, heartBlood: 1, diamondGold: 1 },
  },
];

export const sidearmById = (id: SidearmId): Sidearm => SIDEARMS.find((s) => s.id === id) ?? SIDEARMS[0]!;

/** Owned from the first run; the rest come from contracts. */
export const STARTING_SIDEARMS: readonly SidearmId[] = ['peacemaker', 'sawedoff'];
