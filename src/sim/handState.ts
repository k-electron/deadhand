// The player's cards: dealing, drawing, selecting, playing and discarding.
import { shuffle, type HasRng } from '../shared/rng';
import type { Card, FrameInput, HandState, PlayerStats, RunState, SortOrder, World } from '../shared/types';
import { viceById } from '../run/vices';
import type { CombatApi, ViceHooks } from './api';
import { performHand } from './attacks';
import { TUNING } from './config';
import { bestHand, HAND_SPECS, scoreHand } from './hands';
import { sidearmHandPlayed } from './player';

/** Calls `f` for every owned vice, in the order they sit in the slots. */
export function eachVice(w: World, f: (hooks: ViceHooks, self: { n: number }) => void): void {
  for (const v of w.run.vices) {
    const hooks = viceById(v.id)?.hooks;
    if (hooks) f(hooks, v);
  }
}

const handLimit = (stats: PlayerStats): number => Math.min(stats.handSize, TUNING.hand.max);

export function createHand(run: RunState, stats: PlayerStats, rng: HasRng): HandState {
  const draw = shuffle(rng, run.deck.map((c) => ({ ...c })));
  const cards = draw.splice(0, handLimit(stats));
  return {
    cards, order: null, dealt: cards.map((c) => c.id), selected: [], draw, discard: [], returning: [], drawTimer: 0, drawBlocked: false,
    discardsLeft: stats.discards, discardKills: 0, preview: null,
  };
}

function sortCards(cards: Card[], by: SortOrder): void {
  const suits = 'SHCD';
  const bySuit = by === 'suit';
  cards.sort((a, b) =>
    (bySuit ? suits.indexOf(a.suit) - suits.indexOf(b.suit) : 0) || b.rank - a.rank || suits.indexOf(a.suit) - suits.indexOf(b.suit));
}

/** Holds the hand in `order` from now on, sorting it at once; null leaves every card where it is. */
export function orderHand(h: HandState, order: SortOrder | null): void {
  h.order = order;
  if (order) sortCards(h.cards, order);
}

/** A card comes to hand, drawn or returned. */
function receive(h: HandState, card: Card): void {
  h.cards.push(card);
  h.dealt = [...h.dealt.filter((id) => id !== card.id), card.id];
  if (h.order) sortCards(h.cards, h.order);
}

/** Draws up to `n` cards, past the normal hand size but never past the maximum. */
export function drawCards(w: World, n: number): void {
  const h = w.hand;
  for (let i = 0; i < n && h.cards.length < TUNING.hand.max; i++) {
    if (h.draw.length === 0) {
      if (h.discard.length === 0) return;
      h.draw = shuffle(w, h.discard);
      h.discard = [];
      w.events.push({ t: 'reshuffle' });
    }
    const card = h.draw.pop()!;
    receive(h, card);
    w.events.push({ t: 'draw', card });
  }
}

export function updateDraw(w: World, dt: number): void {
  const h = w.hand;
  for (let i = h.returning.length - 1; i >= 0; i--) {
    const r = h.returning[i]!;
    r.t -= dt;
    if (r.t > 0) continue;
    h.returning.splice(i, 1);
    if (h.cards.length < TUNING.hand.max) {
      receive(h, r.card);
      w.events.push({ t: 'draw', card: r.card });
    } else h.discard.push(r.card);
  }

  if (h.drawBlocked) return;
  const stats = w.player.stats;
  if (h.cards.length >= handLimit(stats) || h.draw.length + h.discard.length === 0) {
    h.drawTimer = Math.min(h.drawTimer, 0);
    return;
  }
  h.drawTimer += dt;
  if (h.drawTimer >= stats.drawInterval) {
    h.drawTimer -= stats.drawInterval;
    drawCards(w, 1);
  }
}

/**
 * The picked cards as they are played and discarded. In a hand kept in order that is the order they came to it, so
 * that sorting changes neither what is drawn later nor which glass card a roll breaks.
 */
function selectedCards(w: World): Card[] {
  const h = w.hand;
  const picked = h.cards.filter((c) => h.selected.includes(c.id));
  return h.order ? picked.sort((a, b) => h.dealt.indexOf(a.id) - h.dealt.indexOf(b.id)) : picked;
}

export function refreshPreview(w: World): void {
  const h = w.hand;
  if (h.selected.length > 0) h.selected = h.selected.filter((id) => h.cards.some((c) => c.id === id));
  const played = selectedCards(w);
  h.preview = played.length
    ? scoreHand(played, h.cards.filter((c) => !h.selected.includes(c.id)), w.run, w, false)
    : null;
}

function select(w: World, ids: number[]): void {
  const h = w.hand;
  h.cards.forEach((c, index) => {
    const on = ids.includes(c.id);
    if (on !== h.selected.includes(c.id)) w.events.push({ t: 'select', index, on });
  });
  h.selected = ids;
}

/** Sorting and selection: they never advance the world, so they work even during hit-stop. */
export function applySelection(w: World, input: FrameInput): void {
  const h = w.hand;
  if (input.sort) {
    if (h.order) h.order = input.sort;
    sortCards(h.cards, input.sort);
  }
  if (input.clear) select(w, []);
  const pressed = (input.toggleIds ?? []).map((id) => h.cards.find((c) => c.id === id));
  for (const card of [...pressed, ...input.toggle.map((i) => h.cards[i])]) {
    if (!card) continue;
    if (h.selected.includes(card.id)) select(w, h.selected.filter((id) => id !== card.id));
    else if (h.selected.length < TUNING.hand.selectMax) select(w, [...h.selected, card.id]);
  }
  if (input.best) {
    const best = bestHand(h.cards, w.run, w);
    const same = best.length === h.selected.length && best.every((id) => h.selected.includes(id));
    select(w, same ? [] : best);
  }
}

export function playSelected(w: World, api: CombatApi, aim: { x: number; y: number }): void {
  const h = w.hand;
  const played = selectedCards(w);
  if (played.length === 0) return;
  const held = h.cards.filter((c) => !h.selected.includes(c.id));
  // Check the ban on a dry run so a denied hand costs no dice.
  const rule = w.rule;
  if (rule?.bannedHand) {
    const dry = scoreHand(played, held, w.run, w, false);
    if (dry.type === rule.bannedHand) {
      w.events.push({ t: 'handDenied', reason: `${rule.name}: ${HAND_SPECS[dry.type].name} is banned` });
      return;
    }
  }
  const score = scoreHand(played, held, w.run, w, true);

  h.cards = held;
  h.selected = [];
  h.drawTimer = -TUNING.hand.playPause;
  h.last = score.type;
  for (const card of played) {
    if (score.shattered.includes(card.id)) {
      w.run.deck = w.run.deck.filter((c) => c.id !== card.id);
      w.events.push({ t: 'shatter', card });
    } else if (card.foil === 'ghost') h.returning.push({ card, t: TUNING.hand.ghostReturn });
    else h.discard.push(card);
  }

  const p = w.player;
  const stats = w.run.stats;
  stats.handsPlayed++;
  stats.handCounts[score.type] = (stats.handCounts[score.type] ?? 0) + 1;
  w.burst = Math.max(w.burst, TUNING.burst);
  w.events.push({ t: 'handPlayed', score, x: p.x, y: p.y, angle: p.aim });
  p.blood += score.blood;
  if (score.gold > 0) api.addGold(w, score.gold, p.x, p.y);
  sidearmHandPlayed(w);
  performHand(w, api, score, aim);
  eachVice(w, (hooks, self) => hooks.handPlayed?.(w, api, score, self));
}

export function discardSelected(w: World, api: CombatApi): void {
  const h = w.hand;
  const cards = selectedCards(w);
  if (cards.length === 0 || h.discardsLeft <= 0) return;
  h.discardsLeft--;
  h.cards = h.cards.filter((c) => !h.selected.includes(c.id));
  h.selected = [];
  h.discard.push(...cards);
  w.events.push({ t: 'discard', count: cards.length });
  // He digs them straight back up: his deck is too slow to wait on.
  if (w.run.character === 'undertaker') drawCards(w, cards.length);
  eachVice(w, (hooks, self) => hooks.discard?.(w, api, cards, self));
}
