// What the player has had in front of them. Everything here reads state and events that already exist.
import type { Screen } from '../game/contracts';
import { viceById } from '../run/vices';
import { restOptions } from '../run/rest';
import { WEEKLY_AFTER } from '../run/weekly';
import type { Card, Codex, Enemy, GameEvent, HandType, MetaState, Offer, RunState, World } from '../shared/types';
import { objectiveFor } from '../sim/director';
import { entry } from './index';
import { marksIn } from './mark';

const HAND_ID: Record<HandType, string> = {
  high: 'high-card', pair: 'pair', twoPair: 'two-pair', three: 'three-of-a-kind', straight: 'straight', flush: 'flush',
  fullHouse: 'full-house', four: 'four-of-a-kind', straightFlush: 'straight-flush', royal: 'royal-flush', five: 'five-of-a-kind',
};
const OBJECTIVE_ID = { hold: 'hold', hunt: 'hunt', debt: 'debt-room' } as const;

const foil = (c: Card): string[] => (c.foil ? [c.foil] : []);

/** What a career already shows its player has met. It claims only what the record proves. */
export function proven(meta: MetaState): string[] {
  const out = new Set<string>();
  const add = (...ids: string[]): void => ids.forEach((id) => out.add(id));
  if (meta.runs > 0) add('markers', 'parlour', 'contracts', 'unlock', 'perks', 'bar', 'gunsmith', 'character-level', 'side-grade', 'alt-deck');
  if (meta.runs >= WEEKLY_AFTER) add('weekly', 'house-law');
  if (meta.history.some((r) => !r.won)) add('story-debt');
  if (Object.keys(meta.weekly).length) add('weekly', 'house-law');
  if (Object.keys(meta.daily).length) add('daily');
  if (meta.wins > 0) add('stake', 'foe:house');
  if (Object.keys(meta.stakes).length) add('stake');
  if (meta.upstairs > 0) add('stairs', 'foe:founder', 'ace-prize', 'marked-door');
  if (Object.keys(meta.endless).length) add('stairs', 'endless', 'house-law');
  for (const id of meta.seenVices) add(`vice:${id}`);
  for (const key of meta.unlocked) {
    const [kind, id] = key.split(':') as [string, string];
    if (kind === 'vice') add(`vice:${id}`);
    if (kind === 'foil') add(id);
    if (kind === 'sidearm') add(`gun:${id}`);
  }
  for (const id of meta.characters) add(`char:${id}`);
  for (const r of meta.history) {
    if (r.killer) add(`foe:${r.killer}`);
    if (r.stake > 0) add('stake');
    if (r.beyond) add('stairs');
  }
  return [...out].filter((id) => entry(id)?.known === 'met');
}

/** A career's first list. What it proves counts as read: nobody is handed eighty new marks. */
export function seed(meta: MetaState): Codex {
  const met = proven(meta);
  return { met, read: met };
}

function ofRun(run: RunState): string[] {
  return [
    `char:${run.character}`, `gun:${run.sidearm}`,
    ...run.vices.map((v) => `vice:${v.id}`),
    ...(run.aces.length ? ['ace-prize', 'marked-door'] : []),
    ...(run.stake > 0 ? ['stake'] : []),
    ...(run.daily ? ['daily'] : []),
    ...(run.weekly ? ['weekly'] : []),
    ...(run.laws.length ? ['house-law'] : []),
    ...(run.beyond ? ['stairs', ...(run.beyond.mode === 'endless' ? ['endless'] : [])] : []),
  ];
}

const ofOffer = (o: Offer): string[] =>
  o.kind === 'vice' ? (viceById(o.viceId) ? [`vice:${o.viceId}`, ...marksIn(viceById(o.viceId)!.desc)] : [])
    : o.kind === 'card' ? foil(o.card)
      : o.kind === 'trick' ? ['trick', 'hand-level', HAND_ID[o.hand]] : [];

/**
 * What a screen shows, apart from the fight. `doors` says whether the map draws marked doors, which it keeps from a
 * first run until one is within reach.
 */
export function onScreen(s: Screen, run: RunState | null, doors = false): string[] {
  const out = run ? ofRun(run) : [];
  if (s.id === 'map' && run) {
    for (const n of run.map.nodes) {
      if (run.visited.includes(n.id)) continue;
      if (n.kind === 'elite') out.push('elite');
      const goal = objectiveFor(run, n);
      if (goal) out.push(OBJECTIVE_ID[goal]);
    }
    if (doors) out.push('marked-door', 'ace-prize');
  }
  if (s.id === 'reward') out.push(...s.choices.flatMap(ofOffer));
  if (s.id === 'shop') out.push('reroll', ...s.shop.items.flatMap((i) => ofOffer(i.offer)));
  if (s.id === 'rest' && run) out.push(...marksIn(...restOptions(run).map((o) => o.detail)));
  if (s.id === 'end') {
    if (!s.won) out.push('story-debt', ...(run?.killedBy?.by ? [`foe:${run.killedBy.by}`] : []));
    if (s.stairs) out.push('stairs');
  }
  return out;
}

function ofEnemy(e: Enemy): string[] {
  return [`foe:${e.kind}`, ...(e.elite && !e.boss ? ['elite', ...e.affixes] : []), ...(e.kind === 'shill' || e.shielded ? ['shield'] : [])];
}

function ofWorld(w: World): string[] {
  const rule = w.rule?.id ?? '';
  const goal = /^obj:(hold|hunt|debt)$/.exec(rule)?.[1] as keyof typeof OBJECTIVE_ID | undefined;
  return [
    ...(goal ? [OBJECTIVE_ID[goal]] : []),
    ...(rule === 'obj:lastorders' ? ['last-orders'] : []),
    ...(/^(ban|law)-/.test(rule) ? ['house-rule'] : []),
    ...(w.marked ? ['marked-door', 'ace-prize'] : []),
  ];
}

/** Events that can bring something new onto the table. Anything else costs one comparison. */
const BRINGS = new Set<GameEvent['t']>(['spawn', 'wave', 'rule', 'bossIntro', 'kill', 'draw', 'handPlayed']);

/** What a fight has put on screen with these events, or at its start when there are none yet. */
export function inFight(w: World, events: readonly GameEvent[] | null): string[] {
  if (events && !events.some((e) => BRINGS.has(e.t))) return [];
  const out = ofWorld(w);
  if (!events) out.push(...w.hand.cards.flatMap(foil));
  if (!events || events.some((e) => e.t === 'spawn' || e.t === 'bossIntro')) out.push(...w.enemies.flatMap(ofEnemy));
  for (const e of events ?? []) {
    if (e.t === 'draw') out.push(...foil(e.card));
    if (e.t === 'kill' && e.elite && w.pickups.some((k) => k.kind === 'heart' && !k.dead)) out.push('heart-pickup');
    if (e.t === 'handPlayed') out.push(HAND_ID[e.score.type], ...(e.score.repeat && !e.score.watched ? ['high-card-repeat'] : []));
  }
  return out;
}

/** The list with these added, or null when none of them is new. */
export function withMet(codex: Codex | undefined, ids: readonly string[]): Codex | null {
  const met = new Set(codex?.met);
  const fresh = ids.filter((id) => !met.has(id) && !!entry(id) && (met.add(id), true));
  return fresh.length ? { met: [...met], read: codex?.read ?? [] } : null;
}

/** The list with these marked as read, or null when nothing changes. */
export function withRead(codex: Codex | undefined, ids: readonly string[]): Codex | null {
  const read = new Set(codex?.read);
  const before = read.size;
  for (const id of ids) if (codex?.met.includes(id)) read.add(id);
  return read.size === before ? null : { met: codex!.met, read: [...read] };
}
