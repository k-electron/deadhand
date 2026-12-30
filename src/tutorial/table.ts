// The practice table: a real World on a throwaway run, and the verbs that rig it. Nothing here is saved.
// The fight itself is the ordinary one; only the order of the deck and who stands where is scripted.
import { newRun } from '../run/run';
import { loadMeta } from '../run/save';
import type { Bullet, Card, Enemy, EnemyKind, Vec, World } from '../shared/types';
import { api, createWorld } from '../sim/combat';
import { AI } from '../sim/enemyConfig';

/** A card by name: rank then suit, as in '9S' or 'KC'. */
export type CardName = `${'2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | 'T' | 'J' | 'Q' | 'K' | 'A'}${'S' | 'H' | 'D' | 'C'}`;
const RANKS = '23456789TJQKA';
export const nameOf = (c: Pick<Card, 'rank' | 'suit'>): CardName => `${RANKS[c.rank - 2]}${c.suit}` as CardName;

/** A career with nothing in it: the practice run takes no perk, drink or unlock from the player's own. */
const blank = () => loadMeta({ getItem: () => null, setItem: () => {}, removeItem: () => {} });

/** The hand starts empty: `top` is the deck from the top, to be dealt and drawn from as the lesson goes. */
export function createPractice(top: readonly CardName[]): World {
  const run = newRun({ character: 'gunslinger', stake: 0, seed: 'PRACTICE', daily: false, meta: blank() });
  const node = run.map.nodes.find((n) => n.row === 0 && n.kind === 'fight') ?? run.map.nodes[0]!;
  run.nodeId = node.id;
  const w = createWorld(run, node);
  w.obstacles = [];
  // What a picked hand says it will do is what it does: no lucky blows here.
  w.noCrit = true;
  // No waves of its own, and never "cleared": the room ends when the lesson does.
  w.waves = 1;
  w.director = { t: -1e12, last: 0 };
  const all = [...w.hand.cards, ...w.hand.draw];
  const first = top.map((name) => all.find((c) => nameOf(c) === name)!);
  w.hand.cards = [];
  w.hand.dealt = [];
  // The draw takes from the end.
  w.hand.draw = [...all.filter((c) => !first.includes(c)), ...first.reverse()];
  return w;
}

/** The first two kings to be had: from the hand, else the ones drawn soonest. */
export function kings(w: World): CardName[] {
  const h = w.hand;
  return [...h.cards, ...[...h.draw].reverse(), ...h.discard, ...h.returning.map((r) => r.card)]
    .filter((c) => c.rank === 13).slice(0, 2).map(nameOf);
}

/**
 * Makes the cards of `names` that are not in the hand the next ones drawn, so only drawing brings them. With `room`,
 * a hand too full to take them puts aside cards not in `keep`. How many are left to draw does not change.
 */
export function queue(w: World, names: readonly CardName[], keep: readonly CardName[], room: boolean): void {
  const h = w.hand;
  const short = names.filter((n) => !h.cards.some((c) => nameOf(c) === n));
  if (!short.length) return;
  const size = w.player.stats.handSize;
  for (let i = h.cards.length - 1; room && i >= 0 && h.cards.length > size - short.length; i--) {
    const c = h.cards[i]!;
    if (keep.includes(nameOf(c))) continue;
    h.cards.splice(i, 1);
    h.selected = h.selected.filter((id) => id !== c.id);
    h.discard.push(c);
  }
  const top = h.draw.slice(-short.length).map(nameOf);
  if (short.every((n) => top.includes(n))) return;
  const found: Card[] = [];
  for (const name of short) {
    let at = h.draw.findIndex((c) => nameOf(c) === name);
    if (at >= 0) { found.push(...h.draw.splice(at, 1)); continue; }
    at = h.discard.findIndex((c) => nameOf(c) === name);
    const card = at >= 0 ? h.discard.splice(at, 1)[0]
      : h.returning.splice(h.returning.findIndex((r) => nameOf(r.card) === name), 1)[0]?.card;
    if (!card) continue;
    found.push(card);
    // One goes the other way, so the count stays.
    if (h.draw.length) h.discard.push(h.draw.shift()!);
  }
  h.draw.push(...found.reverse());
}

export const inside = (w: World, p: Vec, edge = 40): Vec => ({
  x: Math.max(edge, Math.min(w.arena.w - edge, p.x)),
  y: Math.max(edge, Math.min(w.arena.h - edge, p.y)),
});

/** A member of staff who stands where put, unless let free: something to shoot at. */
export interface Target {
  id: number;
  at: Vec;
  state: string;
  free?: boolean;
  /** Where it is gliding to, when it has been moved. */
  to?: Vec;
}

/** Arrives as anyone does in a fight, faint for a moment before it is solid. */
export function place(w: World, kind: EnemyKind, at: Vec, health: number): Target {
  const p = inside(w, at);
  const e = api.spawnEnemy(w, kind, p.x, p.y, { spawnT: AI.spawnT });
  e.hp = e.maxHp = health;
  e.gold = 0;
  return { id: e.id, at: p, state: e.state };
}

export const standing = (w: World, t: Target): Enemy | undefined => w.enemies.find((e) => e.id === t.id && !e.dead);

/** Holds the targets to their marks, unhurried and harmless but for their bodies. */
export function pin(w: World, targets: readonly Target[]): void {
  for (const t of targets) {
    const e = standing(w, t);
    if (!e) continue;
    e.data.cd = 99;
    e.data.kbx = e.data.kby = 0;
    if (t.free) continue;
    e.x = t.at.x;
    e.y = t.at.y;
    e.vx = e.vy = 0;
    e.state = t.state;
  }
}

/** Takes them off the table with the burst the game gives anyone who goes, without their counting as kills. */
export function dismiss(w: World, targets: readonly Target[]): void {
  for (const t of targets) {
    const e = standing(w, t);
    if (!e) continue;
    e.dead = true;
    w.events.push({ t: 'kill', x: e.x, y: e.y, kind: e.kind, elite: false, boss: false });
  }
}

export function shot(w: World, at: Vec, angle: number, speed: number): Bullet {
  return api.spawnBullet(w, { x: at.x, y: at.y, angle, speed, life: 600 });
}
