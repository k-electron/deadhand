// Reads what the hints need from the World and its events. It only looks: nothing here changes a fight.
import { bestHand, evaluate, mergedRules } from '../../sim/hands';
import { TUNING } from '../../sim/config';
import { lens } from '../../render/aim-point';
import type { Card, Enemy, GameEvent, HandType, World } from '../../shared/types';
import type { Deeds, Facts } from './rules';

/** World units: how near counts as crowding, as a shot to get out of, and as too busy for words. */
const CROWD = 230;
const THREAT = 150;
const DANGER = 80;
/** An enemy further off than this may be off a phone's screen: words about it would point at nothing. */
const SIGHT = 300;

const within = (w: World, x: number, y: number, r: number): boolean => (x - w.player.x) ** 2 + (y - w.player.y) ** 2 < r * r;

/** Drawn inside the window, so words can point at it. Without a renderer (tests) distance alone decides. */
function onScreen(x: number, y: number): boolean {
  if (!lens.toScreen || typeof window === 'undefined') return true;
  const at = lens.toScreen(x, y);
  return at.x > 8 && at.x < window.innerWidth - 8 && at.y > 8 && at.y < window.innerHeight - 8;
}

interface Hand { key: string; type: HandType; at: number[] }
let last: Hand = { key: '', type: 'high', at: [] };

/** The strongest hand held, as positions. Worked out again only when the cards change. */
function strongest(w: World): Hand {
  const cards = w.hand.cards;
  const key = `${w.run.seed}|${w.run.vices.length}|${w.rule?.id ?? ''}|${cards.map((c) => `${c.id}.${c.foil ?? ''}`).join()}`;
  if (key === last.key) return last;
  const ids = bestHand(cards, w.run, w);
  const picked: Card[] = cards.filter((c) => ids.includes(c.id));
  const { type, scoring } = evaluate(picked, mergedRules(w.run));
  // Only the cards that make the hand: a kicker is not worth lighting up.
  last = { key, type, at: scoring.map((c) => cards.findIndex((x) => x.id === c.id)).filter((i) => i >= 0) };
  return last;
}

/** Positions of the two highest cards that share a rank. */
export function pairOf(cards: readonly Pick<Card, 'rank'>[]): number[] | null {
  let found: number[] | null = null;
  cards.forEach((c, i) => {
    const j = cards.findIndex((o, k) => k > i && o.rank === c.rank);
    if (j >= 0 && (!found || c.rank > cards[found[0]!]!.rank)) found = [i, j];
  });
  return found;
}

export function facts(w: World, dt: number, stalled: boolean): Facts {
  const p = w.player;
  const h = w.hand;
  const moving = Math.hypot(p.vx, p.vy) > 60;
  let crowd = 0;
  let threat = false;
  let danger = false;
  let shill: number | null = null;
  let elite: number | null = null;
  let cooler: number | null = null;
  let boss: number | null = null;
  const foes: Record<string, number> = {};
  for (const e of w.enemies) {
    if (e.dead || e.spawnT > 0) continue;
    if (within(w, e.x, e.y, CROWD)) crowd++;
    if (within(w, e.x, e.y, DANGER + e.r)) threat = danger = true;
    const seen = within(w, e.x, e.y, SIGHT) && onScreen(e.x, e.y);
    if (seen) foes[e.kind] ??= e.id;
    if (e.boss) boss ??= e.id;
    else if (e.elite && seen) elite ??= e.id;
    if (e.shielded && seen) {
      const by = w.enemies.find((o) => o.id === e.data.shieldBy && !o.dead);
      if (by) shill ??= by.id;
    }
    if (e.kind === 'cooler' && within(w, e.x, e.y, (e.data.aura ?? 0) + 4)) cooler ??= e.id;
  }
  for (const b of w.bullets) {
    if (b.dead || !within(w, b.x, b.y, THREAT)) continue;
    threat = true;
    if (within(w, b.x, b.y, DANGER)) danger = true;
  }
  if (p.invuln > 0) danger = true;
  const best = strongest(w);
  // The one card worth throwing alone, the same as Pick best takes.
  let highest = best.type === 'high' ? best.at[0] ?? 0 : 0;
  if (best.type !== 'high') h.cards.forEach((c, i) => { if (c.rank > h.cards[highest]!.rank) highest = i; });
  return {
    dt,
    stride: moving ? dt * w.timeScale : 0,
    room: `${w.run.seed}:${w.run.act}:${w.run.nodeId}`,
    run: w.run.seed,
    act: w.run.beyond ? 9 : w.run.act,
    cleared: w.run.stats.roomsCleared,
    character: w.run.character,
    moving,
    cards: h.cards.length,
    full: h.cards.length >= Math.min(p.stats.handSize, TUNING.hand.max),
    stalled,
    frozen: h.drawBlocked,
    best: { type: best.type, at: best.at },
    highest,
    pair: pairOf(h.cards),
    picked: h.cards.map((c, i) => (h.selected.includes(c.id) ? i : -1)).filter((i) => i >= 0),
    pickedType: h.preview?.type ?? null,
    foils: h.cards.map((c, i) => (c.foil ? i : -1)).filter((i) => i >= 0),
    discards: h.discardsLeft,
    dashes: p.dashCharges,
    hp: p.hp,
    maxHp: p.maxHp,
    crowd,
    threat,
    danger,
    shill, elite, cooler, boss,
    foes,
  };
}

/** What hit them: a body they are touching, a blast, the boss's shot or anyone's. */
function cause(w: World, events: readonly GameEvent[]): string {
  if (events.some((e) => e.t === 'explosion' && e.hostile)) return 'blast';
  // The hit leaves a mark where it came from: an enemy's own spot when it was its body.
  const from = w.effects.filter((f) => f.data.hurt).sort((a, b) => b.id - a.id)[0];
  const touching = (e: Enemy): boolean =>
    !e.dead && e.spawnT <= 0 && !!from && Math.hypot(e.x - from.x, e.y - from.y) < 4;
  const by = w.enemies.find(touching);
  if (by) return by.boss ? 'boss' : by.kind;
  return w.enemies.some((e) => e.boss && !e.dead) ? 'boss' : 'shot';
}

/** Adds a frame's events to what has been done since the last look. */
export function gather(d: Deeds, w: World, events: readonly GameEvent[]): void {
  let picks = 0;
  for (const e of events) {
    if (e.t === 'handPlayed') d.played.push(e.score.type);
    else if (e.t === 'discard') d.discarded = true;
    else if (e.t === 'dash') d.dashed = true;
    else if (e.t === 'draw') d.drew++;
    else if (e.t === 'playerHit') d.hurt.push(cause(w, events));
    else if (e.t === 'kill') d.killed.push(e.kind);
    else if (e.t === 'bossPhase') d.phased = true;
    else if (e.t === 'heal') d.healed = true;
    else if (e.t === 'select' && e.on) picks++;
  }
  // A finger picks one card a frame; several at once is the Best button.
  if (picks > 1) d.bested = true;
}
