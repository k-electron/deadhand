// The practice table: a real World on a throwaway run, and the verbs that rig it. Nothing here is saved.
// The fight itself is the ordinary one; only what is dealt and who stands where is scripted.
import { newRun } from '../run/run';
import { loadMeta } from '../run/save';
import type { Card, Enemy, EnemyKind, Vec, World } from '../shared/types';
import { api, createWorld } from '../sim/combat';

/** A card by name: rank then suit, as in '9S' or 'KC'. */
export type CardName = `${'2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | 'T' | 'J' | 'Q' | 'K' | 'A'}${'S' | 'H' | 'D' | 'C'}`;
const RANKS = '23456789TJQKA';
export const nameOf = (c: Pick<Card, 'rank' | 'suit'>): CardName => `${RANKS[c.rank - 2]}${c.suit}` as CardName;

const HAND_SIZE = 8;

/** A career with nothing in it: the practice run takes no perk, drink or unlock from the player's own. */
const blank = () => loadMeta({ getItem: () => null, setItem: () => {}, removeItem: () => {} });

export function createPractice(opening: readonly CardName[]): World {
  const run = newRun({ character: 'gunslinger', stake: 0, seed: 'PRACTICE', daily: false, meta: blank() });
  const node = run.map.nodes.find((n) => n.row === 0 && n.kind === 'fight') ?? run.map.nodes[0]!;
  run.nodeId = node.id;
  const w = createWorld(run, node);
  w.obstacles = [];
  // No waves of its own, and never "cleared": the room ends when the lesson does.
  w.waves = 1;
  w.director = { t: -1e12, last: 0 };
  const all = [...w.hand.cards, ...w.hand.draw];
  const cards = opening.map((name) => all.find((c) => nameOf(c) === name)!);
  w.hand.cards = cards;
  w.hand.draw = all.filter((c) => !cards.includes(c));
  return w;
}

/** Takes the card out of the pile it is in, if it is not in the hand. */
function pull(w: World, name: CardName): Card | null {
  const h = w.hand;
  for (const pile of [h.draw, h.discard]) {
    const i = pile.findIndex((c) => nameOf(c) === name);
    if (i >= 0) return pile.splice(i, 1)[0]!;
  }
  const i = h.returning.findIndex((r) => nameOf(r.card) === name);
  return i >= 0 ? h.returning.splice(i, 1)[0]!.card : null;
}

const announce = (w: World, card: Card): void => { w.events.push({ t: 'draw', card }); };

/**
 * Puts each of `names` in the hand. A full hand gives up its last card that is neither wanted nor picked,
 * whose place the new one takes.
 */
export function deal(w: World, names: readonly CardName[]): void {
  const h = w.hand;
  for (const name of names) {
    if (h.cards.some((c) => nameOf(c) === name)) continue;
    const card = pull(w, name);
    if (!card) continue;
    let out = -1;
    if (h.cards.length >= HAND_SIZE) {
      for (let i = h.cards.length - 1; i >= 0 && out < 0; i--) {
        const c = h.cards[i]!;
        if (!names.includes(nameOf(c)) && !h.selected.includes(c.id)) out = i;
      }
    }
    if (out >= 0) h.draw.unshift(...h.cards.splice(out, 1, card));
    else h.cards.push(card);
    announce(w, card);
  }
}

/** Replaces the hand. Only used while the table is out of sight. */
export function redeal(w: World, names: readonly CardName[]): void {
  const h = w.hand;
  h.draw.unshift(...h.cards);
  h.cards = [];
  h.selected = [];
  for (const name of names) {
    const card = pull(w, name);
    if (card) h.cards.push(card);
  }
}

/** Makes `names` the next cards drawn, in this order. */
export function stack(w: World, names: readonly CardName[]): void {
  const found = names.map((n) => pull(w, n)).filter((c): c is Card => !!c);
  // The draw takes from the end.
  w.hand.draw.push(...found.reverse());
}

/** Makes room for `n` draws by putting back cards that are not in `keep`. */
export function makeRoom(w: World, n: number, keep: readonly CardName[]): void {
  const h = w.hand;
  for (let i = h.cards.length - 1; i >= 0 && h.cards.length > HAND_SIZE - n; i--) {
    const c = h.cards[i]!;
    if (keep.includes(nameOf(c))) continue;
    h.cards.splice(i, 1);
    h.selected = h.selected.filter((id) => id !== c.id);
    h.draw.unshift(c);
  }
}

const inside = (w: World, p: Vec, edge = 40): Vec => ({
  x: Math.max(edge, Math.min(w.arena.w - edge, p.x)),
  y: Math.max(edge, Math.min(w.arena.h - edge, p.y)),
});

/** A member of staff who stands where put and never attacks: something to shoot at. */
export interface Target { id: number; at: Vec; state: string }

export function place(w: World, kind: EnemyKind, at: Vec, health: number): Target {
  const p = inside(w, at);
  const e = api.spawnEnemy(w, kind, p.x, p.y, { spawnT: 0 });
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
    e.x = t.at.x;
    e.y = t.at.y;
    e.vx = e.vy = 0;
    e.state = t.state;
    e.data.cd = 99;
    e.data.kbx = e.data.kby = 0;
  }
}

/** Takes them off the table without their counting as kills. */
export function dismiss(w: World, targets: readonly Target[]): void {
  for (const t of targets) {
    const e = standing(w, t);
    if (e) e.dead = true;
  }
}

export function shot(w: World, at: Vec, angle: number, speed: number): void {
  api.spawnBullet(w, { x: at.x, y: at.y, angle, speed, life: 600 });
}
