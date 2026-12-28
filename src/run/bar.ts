// The Parlour's two shut rooms and what they sell: a drink that lasts the run, a grip for the sidearm.
import type { MetaState, PlayerStats } from '../shared/types';

export type RoomId = 'bar' | 'gunsmith';
export const ROOMS: Record<RoomId, { name: string; cost: number; opens: string }> = {
  bar: { name: 'The Bar', cost: 25, opens: 'One drink that lasts the whole run.' },
  gunsmith: { name: 'The Gunsmith', cost: 45, opens: 'A grip that changes how your sidearm handles.' },
};

export interface Pour {
  id: string;
  name: string;
  up: string;
  down: string;
  /** Change to starting health. */
  hp: number;
  mods: Partial<PlayerStats>;
  /** Stocked only once its contract is done. */
  contract?: boolean;
}

export const DRINKS: readonly Pour[] = [
  { id: 'rye', name: 'Rye', up: '2 more health.', down: 'Draws 20% slower.', hp: 2, mods: { drawInterval: 0.11 } },
  { id: 'gin', name: 'Mother’s Ruin', up: 'All damage up 25%.', down: '1 less health.', hp: -1, mods: { damageMult: 0.25 } },
  { id: 'usual', name: 'The Usual', up: '40% more gold.', down: '1 fewer dash.', hp: 0, mods: { goldMult: 0.4, dashCharges: -1 } },
  { id: 'coffee', name: 'Black Coffee', up: 'Draws 20% faster.', down: 'The clock runs on while you stand.', hp: 0, mods: { drawInterval: -0.11, idleTime: 0.08 }, contract: true },
  { id: 'absinthe', name: 'Absinthe', up: 'Critical hits do far more.', down: 'Hold 1 card fewer.', hp: 0, mods: { critMult: 1, handSize: -1 }, contract: true },
  { id: 'lastword', name: 'Last Word', up: 'Hands reach 30% wider.', down: '1 fewer discard.', hp: 0, mods: { areaMult: 0.3, discards: -1 }, contract: true },
];

export const GRIPS: readonly Pour[] = [
  { id: 'hair', name: 'Hair Trigger', up: 'Sidearm fires faster.', down: 'Each shot hits softer.', hp: 0, mods: { gunInterval: -0.06, gunDamage: -0.8 } },
  { id: 'heavy', name: 'Heavy Load', up: 'Each shot hits much harder.', down: 'Sidearm fires slower.', hp: 0, mods: { gunDamage: 2, gunInterval: 0.1 } },
  { id: 'feather', name: 'Feather Frame', up: 'You move faster.', down: 'Each shot hits softer.', hp: 0, mods: { moveSpeed: 25, gunDamage: -1.2 } },
];

export const isOpen = (meta: MetaState, room: RoomId): boolean => !!meta.rooms?.includes(room);
export const stocked = (meta: MetaState, drink: Pour): boolean => !drink.contract || !!meta.unlocked?.includes(`drink:${drink.id}`);

/** What a new run is served: only from a room that has been restored. */
export function served(meta: MetaState): { drink: Pour | null; grip: Pour | null } {
  const drink = isOpen(meta, 'bar') ? DRINKS.find((d) => d.id === meta.drink && stocked(meta, d)) : undefined;
  const grip = isOpen(meta, 'gunsmith') ? GRIPS.find((g) => g.id === meta.grip) : undefined;
  return { drink: drink ?? null, grip: grip ?? null };
}

export function restoreRoom(meta: MetaState, room: RoomId): boolean {
  if (isOpen(meta, room) || meta.markers < ROOMS[room].cost) return false;
  meta.markers -= ROOMS[room].cost;
  meta.rooms.push(room);
  return true;
}
