// Vices: the relics that make a build. Data first: add an entry to VICES and it is live everywhere.
// Score hooks run for previews too, so they only read. Per-room memory lives in WeakMaps keyed by
// the World (it dies with the room); `self.n` is the one counter that is saved with the run.
import type { Card, HandScore, HandType, Rank, RunState, Suit, World } from '../shared/types';
import type { Rarity, ScoreCtx, ViceDef, ViceHooks } from '../sim/api';
import { TUNING } from '../sim/config';

/** Some are earned first: see run/contracts.ts. */
export type Vice = ViceDef;

export const VICE_PRICE: Record<Rarity, number> = { common: 40, uncommon: 65, rare: 95 };

const vice = (id: string, name: string, rarity: Rarity, icon: string, desc: string, hooks: ViceHooks): Vice =>
  ({ id, name, rarity, icon, desc, hooks, price: VICE_PRICE[rarity] });

// ---------- Helpers ----------

const cardChips = (r: Rank): number => (r === 14 ? 11 : Math.min(r, 10));
/** The foils Last Call is paid by, best last. */
const PAYING: readonly Card['foil'][] = ['lead', 'loaded', 'glass'];
const worth = (c: Card): number => (c.foil ? PAYING.indexOf(c.foil) + 2 : 0);
/** Highest rank; then a foil, one that pays first; then the older card. Never by where it lies in the hand. */
const highestKept = (held: readonly Card[]): Card | undefined =>
  held.reduce<Card | undefined>((best, c) =>
    (!best || (c.rank - best.rank || worth(c) - worth(best) || best.id - c.id) > 0 ? c : best), undefined);
/** A Straight Flush is both a Straight and a Flush, and a Royal is a Straight Flush. */
const isStraight = (t: HandType): boolean => t === 'straight' || t === 'straightFlush' || t === 'royal';
const isFlush = (t: HandType): boolean => t === 'flush' || t === 'straightFlush' || t === 'royal';
const isSuit = (c: Card, s: Suit): boolean => c.foil === 'wild' || c.suit === s;
/** A wild card is every suit at once, minus the one the House has banned. */
const suited = (c: ScoreCtx, s: Suit): number =>
  (c.world?.rule?.bannedSuit === s ? 0 : c.scoring.filter((x) => isSuit(x, s)).length);
const ranked = (c: ScoreCtx, lo: Rank, hi: Rank): number => c.scoring.filter((x) => x.rank >= lo && x.rank <= hi).length;

const distTo = (w: World, o: { x: number; y: number; r: number }): number =>
  Math.hypot(o.x - w.player.x, o.y - w.player.y) - o.r;
const enemyWithin = (w: World, d: number): boolean =>
  w.enemies.some((e) => !e.dead && e.spawnT <= 0 && distTo(w, e) <= d);
const moving = (w: World): boolean => Math.hypot(w.player.vx, w.player.vy) > 40;
const secondsSince = (w: World, m: WeakMap<World, number>): number => w.time - (m.get(w) ?? -Infinity);
const shout = (w: World, viceId: string, text?: string): void => {
  w.events.push(text === undefined ? { t: 'viceTriggered', viceId } : { t: 'viceTriggered', viceId, text });
};

/** Hush Money's push, in px per second at the start. */
const HUSH_SHOVE = 520;

export const HEARTS_THROWN = 5;
/** What each of Heart on Your Back's hearts deals for this hand, or 0 when it throws none. The preview shows it. */
export const heartDamage = (score: Pick<HandScore, 'scoring' | 'damage' | 'bannedSuit'>): number =>
  (score.bannedSuit !== 'H' && score.scoring.some((c) => isSuit(c, 'H')) ? Math.round(score.damage * 0.4) : 0);

const HAND_BIT = {
  high: 0, pair: 1, twoPair: 2, three: 3, straight: 4, flush: 5, fullHouse: 6, four: 7, straightFlush: 8, royal: 9, five: 10,
} as const;
const bits = (n: number): number => {
  let count = 0;
  for (let v = n; v > 0; v >>= 1) count += v & 1;
  return count;
};

// ---------- Room memory ----------

const lastDash = new WeakMap<World, number>();
const lastHand = new WeakMap<World, number>();
const lastHighCard = new WeakMap<World, number>();
const lastHandDamage = new WeakMap<World, number>();
const sweat = new WeakMap<World, number>();
const stillSpeed = new WeakMap<World, number>();
const baseGun = new WeakMap<World, number>();
const wasHit = new WeakSet<World>();
const grazing = new WeakSet<object>();
const grazed = new WeakSet<object>();
const waltzed = new WeakMap<World, Set<number>>();

// ---------- Simple scoring (common) ----------

const COMMON: Vice[] = [
  vice('knuckles', 'Brass Knuckles', 'common', 'fist', '[pair|Pairs] and [two-pair|Two Pairs] get +8 [mult].', {
    score(c) { if (c.type === 'pair' || c.type === 'twoPair') c.mult += 8; },
  }),
  vice('sawed_off', 'Double Barrel', 'common', 'shell', '[three-of-a-kind|Three of a Kind] and [full-house|Full House] get +60 [chips] and +3 mult.', {
    score(c) { if (c.type === 'three' || c.type === 'fullHouse') { c.chips += 60; c.mult += 3; } },
  }),
  vice('razor', 'Straight Razor', 'common', 'knife', '[straight|Straights] and [flush|Flushes] get +50 [chips] and +5 mult.', {
    score(c) { if (isStraight(c.type) || isFlush(c.type)) { c.chips += 50; c.mult += 5; } },
  }),
  vice('rotgut', 'Rotgut', 'common', 'bottle', '+5 [mult] on every hand.', {
    score(c) { c.mult += 5; },
  }),
  vice('gravedigger', 'The Gravedigger', 'common', 'S', 'Each [scoring] [spades|Spade] gives +4 [mult].', {
    score(c) { c.mult += 4 * suited(c, 'S'); },
  }),
  vice('sweetheart', 'Sweetheart Deal', 'common', 'H',
    'Each [scoring] Heart gives +30 [chips]. If one does: +1 [mult] for each heart of health you have.', {
    score(c) {
      const n = suited(c, 'H');
      c.chips += 30 * n;
      if (n && c.world) c.mult += c.world.player.hp;
    },
  }),
  vice('pawned_ring', 'Pawned Ring', 'common', 'D',
    'Each [scoring] [diamonds|Diamond] gives +20 [chips] and +1 gold. Each one you score adds 1 chip to that for good, up to +80. Now +{n}.', {
    score(c, self) { const n = suited(c, 'D'); c.chips += (20 + self.n) * n; c.gold += n; },
    handPlayed(w, _api, score, self) {
      // A Diamond the House has banned scores nothing, so it adds nothing.
      if (w.rule?.bannedSuit !== 'D') self.n = Math.min(80, self.n + score.scoring.filter((x) => isSuit(x, 'D')).length);
    },
  }),
  vice('nightstick', 'Nightstick', 'common', 'C', 'Each [scoring] [clubs|Club] gives +4 [mult].', {
    score(c) { c.mult += 4 * suited(c, 'C'); },
  }),
  vice('court_bribe', 'Court Bribe', 'common', 'crown', 'Each [scoring] Jack, Queen or King gives +30 [chips], times the [act] number.', {
    score(c) { c.chips += 30 * (c.world?.run.act ?? 1) * ranked(c, 11, 13); },
  }),
  vice('boot_ace', 'Ace in the Boot', 'common', 'boot', 'If an Ace [scoring|scores]: +40 [chips] and +6 [mult].', {
    score(c) { if (ranked(c, 14, 14) > 0) { c.chips += 40; c.mult += 6; } },
  }),
  vice('small_fry', 'Small Fry', 'common', 'hook', 'Each [scoring] 2, 3, 4 or 5 gives +4 [mult].', {
    score(c) { c.mult += 4 * ranked(c, 2, 5); },
  }),
  vice('short_stack', 'Short Stack', 'common', 'coin', 'Play 3 cards or fewer: +40 [chips] and +10 [mult].', {
    score(c) { if (c.played.length <= 3) { c.chips += 40; c.mult += 10; } },
  }),
  vice('full_tilt', 'Full Tilt', 'common', 'card', 'Play exactly 5 cards: +60 [chips].', {
    score(c) { if (c.played.length === 5) c.chips += 60; },
  }),
  vice('skim', 'Skim the Take', 'common', 'coin', 'You earn 40% more [gold].', {
    stats(s) { s.goldMult += 0.4; },
  }),
  vice('hot_feet', 'Hot Feet', 'common', 'shoe', 'If you are moving when you play: +50 [chips] and +6 [mult].', {
    score(c) { if (c.world && moving(c.world)) { c.chips += 50; c.mult += 6; } },
  }),
];

// ---------- Style of play (uncommon) ----------

const STYLE: Vice[] = [
  vice('poker_face', 'Poker Face', 'uncommon', 'eye', 'If you are standing still when you play: x1.6 [mult].', {
    score(c) { if (c.world && !moving(c.world)) c.mult *= 1.6; },
  }),
  vice('quick_draw', 'Quick Draw', 'uncommon', 'hand', 'A hand played within 0.6 seconds of [game-time|game time] after a [dash] is always a [crit].', {
    dash(w) { lastDash.set(w, w.time); },
    score(c) { if (c.world && secondsSince(c.world, lastDash) <= 0.6) c.critChance = 1; },
  }),
  vice('getaway', 'Getaway Shoes', 'uncommon', 'shoe', '+1 [dash], and each one comes back in 25% less time.', {
    stats(s) { s.dashCharges += 1; s.dashRecharge *= 0.75; },
  }),
  vice('cold_sweat', 'Cold Sweat', 'uncommon', 'bullet',
    '+2 [mult] for each second of [game-time|game time] with an enemy shot within about 2 of your widths, up to +40. Resets each room. Now +{n} mult.', {
    roomStart(_w, _api, self) { self.n = 0; },
    tick(w, _api, dt, self) {
      if (!w.bullets.some((b) => !b.dead && distTo(w, b) <= 90)) return;
      const t = (sweat.get(w) ?? 0) + dt;
      sweat.set(w, t);
      self.n = Math.min(40, Math.floor(t * 2));
    },
    score(c, self) { c.mult += self.n; },
  }),
  vice('close_talker', 'Close Talker', 'uncommon', 'skull', 'If an enemy is within about 4 of your widths when you play: x1.75 [mult].', {
    score(c) { if (c.world && enemyWithin(c.world, 150)) c.mult *= 1.75; },
  }),
  vice('long_con', 'Long Con', 'uncommon', 'moon', 'If every enemy is over a third of the room’s height away when you play: +80 [chips] and +8 [mult].', {
    score(c) { if (c.world && !enemyWithin(c.world, 300)) { c.chips += 80; c.mult += 8; } },
  }),
  vice('cornered_rat', 'Cornered Rat', 'uncommon', 'wall', 'If you play within about 3 of your widths of the room’s edge: x1.6 [mult].', {
    score(c) {
      const w = c.world;
      if (!w) return;
      const { x, y } = w.player;
      if (Math.min(x, y, w.arena.w - x, w.arena.h - y) <= 110) c.mult *= 1.6;
    },
  }),
  vice('burn_evidence', 'Burn the Evidence', 'uncommon', 'flame',
    '[discard|Discards] explode all round you: damage is 8 times the [chips] of those cards, times the [act] number.', {
    discard(w, api, cards) {
      const value = cards.reduce((s, c) => s + cardChips(c.rank), 0);
      shout(w, 'burn_evidence');
      api.explode(w, w.player.x, w.player.y, 170, value * 8 * w.run.act, { knockback: 200, burn: true });
    },
  }),
  vice('sunk_cost', 'Sunk Cost', 'uncommon', 'anchor',
    '+3 [mult] for each card you [discard], up to +45. Resets each room. Now +{n} mult.', {
    roomStart(_w, _api, self) { self.n = 0; },
    discard(_w, _api, cards, self) { self.n = Math.min(45, self.n + 3 * cards.length); },
    score(c, self) { c.mult += self.n; },
  }),
  vice('marked_sleeve', 'Marked Sleeve', 'uncommon', 'glove', 'Start each room with +1 [discard]. Each discard draws 1 extra card.', {
    stats(s) { s.discards += 1; },
    discard(w, api) { api.drawCards(w, 1); },
  }),
  vice('slow_burn', 'Slow Burn', 'uncommon', 'cigar', '+2 [mult] for each second of [game-time|game time] since your last hand, up to +16.', {
    handPlayed(w) { lastHand.set(w, w.time); },
    score(c) {
      if (c.world) c.mult += Math.min(16, Math.floor((c.world.time - (lastHand.get(c.world) ?? 0)) * 2));
    },
  }),
  vice('deep_pockets', 'Deep Pockets', 'uncommon', 'pocket', 'You hold 1 more card, and get +1 [mult] for each card you do not play.', {
    stats(s) { s.handSize += 1; },
    score(c) { c.mult += c.held.length; },
  }),
  vice('itchy_fingers', 'Itchy Fingers', 'uncommon', 'hand', 'You wait 30% less for each new [draw|card].', {
    stats(s) { s.drawInterval *= 0.7; },
  }),
  vice('grudge', 'Grudge', 'uncommon', 'skull', 'After you are hit, your next hand gets x3 [mult].', {
    roomStart(_w, _api, self) { self.n = 0; },
    hurt(_w, _api, _amount, self) { self.n = 1; },
    score(c, self) { if (self.n > 0) c.mult *= 3; },
    handPlayed(_w, _api, _score, self) { self.n = 0; },
  }),
  vice('rabbit_foot', "Rabbit's Foot", 'uncommon', 'foot', 'The first hit you take in each room does nothing.', {
    roomStart(_w, _api, self) { self.n = 1; },
    hurt(w, _api, _amount, self) {
      if (self.n <= 0) return;
      self.n = 0;
      shout(w, 'rabbit_foot', 'Lucky');
      return false;
    },
  }),
  vice('hush_money', 'Hush Money', 'uncommon', 'coin',
    'Playing a hand destroys enemy shots near you (a third of the room’s height) and pushes back enemies close by.', {
    handPlayed(w, api) {
      const { x, y } = w.player;
      api.clearBullets(w, x, y, 280);
      for (const e of api.enemiesInRadius(w, x, y, 170)) {
        if (e.boss) continue;
        const k = HUSH_SHOVE / (Math.hypot(e.x - x, e.y - y) || 1);
        e.data.kbx = (e.data.kbx ?? 0) + (e.x - x) * k;
        e.data.kby = (e.data.kby ?? 0) + (e.y - y) * k;
      }
    },
  }),
  vice('fat_wallet', 'Fat Wallet', 'uncommon', 'coin', '+1 [mult] for every 10 [gold] you have, up to +25.', {
    score(c) { if (c.world) c.mult += Math.min(25, Math.floor((c.world.run.gold + c.world.goldEarned) / 10)); },
  }),
  vice('body_count', 'Body Count', 'uncommon', 'skull', 'Permanently +1 [mult] for every 8 enemies killed, up to +40. Kills so far: {n}.', {
    kill(_w, _api, _e, self) { self.n += 1; },
    score(c, self) { c.mult += Math.min(40, Math.floor(self.n / 8)); },
  }),
  vice('broken_record', 'Broken Record', 'uncommon', 'record', 'Play the same hand type as your last one this room: x1.8 [mult].', {
    roomStart(_w, _api, self) { self.n = 0; },
    handPlayed(_w, _api, score, self) { self.n = HAND_BIT[score.type] + 1; },
    score(c, self) { if (self.n === HAND_BIT[c.type] + 1) c.mult *= 1.8; },
  }),
  vice('variety_act', 'Variety Act', 'uncommon', 'mask', '+6 [mult] for each different hand type you have played this room.', {
    roomStart(_w, _api, self) { self.n = 0; },
    handPlayed(_w, _api, score, self) { self.n |= 1 << HAND_BIT[score.type]; },
    score(c, self) { c.mult += 6 * bits(self.n); },
  }),
  vice('last_call', 'Last Call', 'uncommon', 'glass',
    'The highest card you keep also [scoring|scores]: 2 times its [chips], +4 [mult], and any chips or mult from its foil.', {
    score(c) {
      const card = highestKept(c.held);
      if (!card) return;
      // As for a card played: one of a banned suit does not score, but its foil still works.
      if (card.foil === 'wild' || card.suit !== c.world?.rule?.bannedSuit) {
        c.chips += 2 * cardChips(card.rank);
        c.mult += 4;
      }
      c.chips += card.foil === 'lead' ? TUNING.score.leadChips : 0;
      c.mult += card.foil === 'loaded' ? TUNING.score.loadedMult : 0;
      if (card.foil === 'glass') c.mult *= TUNING.score.glassMult;
    },
  }),
  vice('powder_trail', 'Powder Trail', 'uncommon', 'bomb',
    'Killed enemies explode, hurting others nearby for 35% of the dead one’s full [health].', {
    kill(w, api, e) {
      api.explode(w, e.x, e.y, 100, Math.ceil(e.maxHp * 0.35), { knockback: 120 });
    },
  }),
  vice('transfusion', 'Transfusion', 'uncommon', 'H', '+2 [mult] for each [blood] you are holding (up to +24).', {
    score(c) { if (c.world) c.mult += 2 * Math.min(TUNING.blood.perHeal, c.world.player.blood); },
  }),
  vice('aces_eights', 'Aces and Eights', 'uncommon', 'S',
    'A [two-pair|Two Pair] holding Aces or 8s gets x2 [mult]. Holding both: +80 [chips] and x5 mult.', {
    score(c) {
      if (c.type !== 'twoPair') return;
      const held = [14, 8].filter((r) => c.scoring.some((x) => x.rank === r)).length;
      if (held === 2) { c.chips += 80; c.mult *= 5; } else if (held === 1) c.mult *= 2;
    },
  }),
  vice('hired_gun', 'Hired Gun', 'uncommon', 'bullet',
    'After you play a hand, [sidearm] shots deal 4% of that hand’s damage for the rest of the room, never less than normal. Sidearm strength and damage bonuses apply on top.', {
    handPlayed(w, _api, score) {
      const base = baseGun.get(w) ?? w.player.stats.gunDamage;
      baseGun.set(w, base);
      w.player.stats.gunDamage = Math.max(base, Math.round(score.damage * 0.04));
    },
  }),
  vice('hot_streak', 'Hot Streak', 'uncommon', 'flame',
    'x0.2 more [mult] for each fight won in a row without being hit (up to x3). A hit ends it at once. Streak: {n}.', {
    hurt(w) { wasHit.add(w); },
    roomEnd(w, self) { self.n = wasHit.has(w) ? 0 : self.n + 1; },
    score(c, self) { if (!c.world || !wasHit.has(c.world)) c.mult *= 1 + 0.2 * Math.min(10, self.n); },
  }),
];

// ---------- Rule changers (rare) ----------

const RARE: Vice[] = [
  vice('stopped_watch', 'The Stopped Watch', 'rare', 'watch',
    'Time stops completely while you have 5 cards picked and stand still, and five-card hands get x1.5 [mult].', {
    score(c) { if (c.played.length === 5) c.mult *= 1.5; },
    roomStart(w) { stillSpeed.set(w, w.player.stats.idleTime); },
    tick(w) {
      const base = stillSpeed.get(w) ?? w.player.stats.idleTime;
      stillSpeed.set(w, base);
      w.player.stats.idleTime = w.hand.selected.length >= 5 ? 0 : base;
    },
  }),
  vice('borrowed_time', 'Borrowed Time', 'rare', 'watch', '[game-time|Game time] never slows below 30% speed, but every hand gets x2.5 [mult].', {
    stats(s) { s.idleTime = Math.max(s.idleTime, 0.3); },
    score(c) { c.mult *= 2.5; },
  }),
  vice('nine_fingers', 'Nine-Finger Nick', 'rare', 'hand', '[flush|Flushes] and [straight|Straights] need only 4 cards.', {
    rules: { shortFlush: true, shortStraight: true },
  }),
  vice('skeleton_key', 'Skeleton Key', 'rare', 'key', '[straight|Straights] may skip a rank between cards (3-5-6-8-9 counts). Straights get +4 [mult].', {
    rules: { gapStraight: true },
    score(c) { if (isStraight(c.type)) c.mult += 4; },
  }),
  vice('two_faced', 'Two-Faced Dealer', 'rare', 'mirror',
    'For [flush|Flushes], Hearts and Diamonds are one suit, and so are Spades and Clubs. Flushes get +30 [chips].', {
    rules: { twinSuits: true },
    score(c) { if (isFlush(c.type)) c.chips += 30; },
  }),
  vice('heart_on_back', 'Heart on Your Back', 'rare', 'H',
    'A hand with a [scoring] Heart also throws 5 small hearts that chase enemies, each doing 40% of the hand’s [chips] × [mult].', {
    handPlayed(w, api, score) {
      const damage = heartDamage(score);
      if (!damage) return;
      const shot = TUNING.attack.extra;
      for (let i = -(HEARTS_THROWN >> 1); i <= HEARTS_THROWN >> 1; i++) {
        api.spawnShot(w, {
          x: w.player.x, y: w.player.y, angle: w.player.aim + Math.PI + i * (Math.PI / 3), speed: shot.speed, r: shot.radius,
          life: shot.life, kind: 'homing', suit: 'H', pierce: 0, damage,
        });
      }
    },
  }),
  vice('empty_chair', 'The Empty Chair', 'rare', 'chair', 'x0.4 more [mult] for each empty [vice] slot.', {
    score(c) {
      const run = c.world?.run;
      if (run) c.mult *= 1 + 0.4 * Math.max(0, run.viceSlots - run.vices.length);
    },
  }),
  vice('cutthroat_waltz', 'Cutthroat Waltz', 'rare', 'knife',
    '[dash|Dashing] through an enemy cuts it for twice your last hand’s [chips] × [mult] (at least 100).', {
    handPlayed(w, _api, score) { lastHandDamage.set(w, score.damage); },
    dash(w) { waltzed.set(w, new Set()); },
    tick(w, api) {
      const hit = waltzed.get(w);
      if (!hit || w.player.dashT <= 0) return;
      for (const e of w.enemies) {
        if (e.dead || e.spawnT > 0 || hit.has(e.id) || distTo(w, e) > w.player.r + 14) continue;
        hit.add(e.id);
        api.damageEnemy(w, e, Math.max(100, 2 * (lastHandDamage.get(w) ?? 0)), { source: 'vice' });
      }
    },
  }),
  vice('loaded_dice', 'Loaded Dice', 'rare', 'dice', '+20% [crit] chance, and crits do 3 times the damage instead of 2 times.', {
    stats(s) { s.critMult += 1; },
    score(c) { c.critChance += 0.2; },
  }),
  vice('silk_glove', 'Silk Glove', 'rare', 'glove', 'Each enemy shot that only just misses you draws you a card.', {
    tick(w, api) {
      for (const b of w.bullets) {
        if (b.dead || grazed.has(b)) continue;
        const gap = distTo(w, b) - w.player.r;
        if (gap > 0 && gap < 28) grazing.add(b);
        else if (gap >= 28 && grazing.has(b)) {
          grazed.add(b);
          api.drawCards(w, 1);
        }
      }
    },
  }),
  vice('revolving_door', 'Revolving Door', 'rare', 'door', 'After you play a hand, draw 1 card for each [scoring] card past the second.', {
    handPlayed(w, api, score) { api.drawCards(w, Math.max(0, score.scoring.length - 2)); },
  }),
  vice('death_mark', 'Marked for Death', 'rare', 'skull', 'x0.5 more [mult] for each heart of [health] you are missing.', {
    score(c) { if (c.world) c.mult *= 1 + 0.5 * Math.max(0, c.world.player.maxHp - c.world.player.hp); },
  }),
  vice('needle', 'The Needle', 'rare', 'needle',
    '[high-card|High Cards] get +40 [chips] and +4 [mult] and can follow each other at full strength. A kill within 1 second of one adds 8 chips and 1 mult to them for the room. Now +{n}.', {
    roomStart(_w, _api, self) { self.n = 0; },
    handPlayed(w, _api, score) { if (score.type === 'high') lastHighCard.set(w, w.time); },
    kill(w, _api, _e, self) {
      if (secondsSince(w, lastHighCard) > 1) return;
      self.n += 1;
      shout(w, 'needle', `High Card +${self.n}`);
    },
    score(c, self) { if (c.type === 'high') { c.chips += 40 + 8 * self.n; c.mult += 4 + self.n; c.repeat = 1; } },
  }),
];

export const VICES: Vice[] = [...COMMON, ...STYLE, ...RARE];

// ---------- Order ----------

// Vices work left to right, so an addition to the mult counts for more before a multiplication than after it.
// tests/late-build.test.ts holds these two lists to what the hooks do.

/** Vices that add to the mult. */
export const ADDS_MULT: ReadonlySet<string> = new Set([
  'knuckles', 'sawed_off', 'razor', 'rotgut', 'gravedigger', 'nightstick', 'boot_ace', 'small_fry', 'short_stack', 'hot_feet',
  'long_con', 'cold_sweat', 'sunk_cost', 'slow_burn', 'deep_pockets', 'fat_wallet', 'body_count', 'variety_act', 'last_call',
  'transfusion', 'skeleton_key', 'needle', 'sweetheart',
]);
/** Vices that multiply it. Last Call does too, when the card it is paid by is Glass. */
export const TIMES_MULT: ReadonlySet<string> = new Set([
  'poker_face', 'close_talker', 'cornered_rat', 'grudge', 'broken_record', 'hot_streak', 'stopped_watch', 'borrowed_time',
  'empty_chair', 'death_mark', 'aces_eights',
]);

/** Whether moving a vice could ever change a score: one held adds to the mult and another multiplies it. */
export function orderMatters(run: Pick<RunState, 'vices' | 'deck'>): boolean {
  const glass = run.deck.some((c) => c.foil === 'glass');
  const times = (id: string): boolean => TIMES_MULT.has(id) || (glass && id === 'last_call');
  return run.vices.some((a) => ADDS_MULT.has(a.id) && run.vices.some((b) => b.id !== a.id && times(b.id)));
}

let byId: Map<string, Vice> | null = null;
export function viceById(id: string): Vice | undefined {
  byId ??= new Map(VICES.map((v) => [v.id, v]));
  return byId.get(id);
}
