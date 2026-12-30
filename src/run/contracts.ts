// Contracts: specific goals, checked from run and room facts, each unlocking one named thing.
// The data is the whole feature: add an entry and the board, the pools and the saves pick it up.
import { plain } from '../codex/mark';
import type { HandType, MetaState, NodeKind, RunState } from '../shared/types';

/** What happened in the room being fought, gathered from its events. */
export interface RoomFacts {
  kind: NodeKind;
  act: 1 | 2 | 3;
  hands: HandType[];
  discards: number;
  bigDiscard: number;
  discardsLeft: number;
  hits: number;
  dashes: number;
  /** Most enemies killed by one hand. */
  bestMulti: number;
  multi: number;
  /** World time of the last hand. */
  handAt: number;
  /** The player's own seconds, hp and gold, kept current by the tracker. */
  seconds: number;
  hp: number;
  gold: number;
  cleared: boolean;
}

export interface Facts {
  meta: MetaState;
  run: RunState | null;
  room: RoomFacts | null;
  /** How the run ended, once it has. */
  end: 'won' | 'lost' | null;
}

type RewardKind = 'character' | 'sidearm' | 'vice' | 'event' | 'foil' | 'deck' | 'drink';
export type RewardKey = `${RewardKind}:${string}`;

/** What sort of thing a contract opens, as said to a player: `[marks]` and all. */
const KINDS: Record<RewardKind, string> = {
  character: 'a character', sidearm: 'a [sidearm|gun]', vice: 'a [vice]', event: 'an event', foil: 'a [foil|card foil]', deck: 'a deck', drink: 'a drink',
};
export const rewardKind = (x: Pick<Contract, 'reward'>): string => KINDS[x.reward.split(':')[0] as RewardKind];

export interface Contract {
  id: string;
  name: string;
  goal: string;
  /** The goal with its words marked, for where they can be asked about. */
  marked: string;
  reward: RewardKey;
  /** The thing unlocked, by name. */
  prize: string;
  markers: number;
  target: number;
  /** Progress toward the target; it is complete the moment it gets there. */
  value(f: Facts): number;
}

// ---------- Reading the facts ----------

const count = (f: Facts, key: string): number => f.run?.tally[key] ?? 0;
/** What this run has that the career totals do not yet: past the House, all up to it has been booked already. */
const unbooked = (f: Facts, key: 'kills' | 'flushes' | 'clean' | 'dealer', now: number): number =>
  now - (f.run?.beyond?.counted[key] ?? 0);
const career = (f: Facts, key: 'clean' | 'dealer'): number => (f.meta.totals[key] ?? 0) + unbooked(f, key, count(f, key));
const kills = (f: Facts): number => (f.meta.totals.kills ?? 0) + unbooked(f, 'kills', f.run?.stats.kills ?? 0);
/** 1 while this run is one sat through that the career has not counted. */
const unbookedRun = (f: Facts): number => (f.run && !f.run.beyond && played(f.run) ? 1 : 0);
const hands = (f: Facts, ...types: HandType[]): number => types.reduce((n, t) => n + (f.run?.stats.handCounts[t] ?? 0), 0);
const flushes = (f: Facts): number => hands(f, 'flush', 'straightFlush', 'royal');
const inRoom = (f: Facts, get: (r: RoomFacts) => number): number => (f.room ? get(f.room) : 0);
/** 1 when a room was just won and `ok` holds. */
const wonWith = (f: Facts, ok: (r: RoomFacts) => boolean): number => (f.room?.cleared && ok(f.room) ? 1 : 0);
const beatBoss = (f: Facts, ok: (r: RoomFacts) => boolean = () => true): number =>
  wonWith(f, (r) => r.kind === 'boss' && ok(r));
/** Whether the run in hand counts as one sat through: a fight won, or lost by dying. */
export const played = (run: RunState): boolean => run.stats.roomsCleared > 0 || run.hp <= 0;

const c = (
  id: string, name: string, goal: string, reward: RewardKey, prize: string, markers: number, target: number,
  value: (f: Facts) => number,
): Contract => ({ id, name, goal: plain(goal), marked: goal, reward, prize, markers, target, value });

/** Posted from the first run: who else can sit down, and the goal of the whole game. */
const ALWAYS: Contract[] = [
  c('counter', 'Count the Room', 'Reach act 2.', 'character:counter', 'The Card Counter', 10, 2, (f) => f.run?.act ?? f.meta.bestAct),
  c('widow', 'Three of a Colour', 'Play 3 Flushes in one run.', 'character:widow', 'The Widow', 10, 3, flushes),
  c('cheat', 'Five Aces', 'Reach act 3.', 'character:cheat', 'The Cheat', 20, 3, (f) => f.run?.act ?? f.meta.bestAct),
  c('undertaker', 'Plots Sold', 'Kill 400 enemies, over any number of runs.', 'character:undertaker', 'The Undertaker', 20, 400,
    kills),
  c('heiress', 'Old Money', 'Earn 200 [gold] in one run.', 'character:heiress', 'The Dealer’s Daughter', 20, 200,
    (f) => f.run?.stats.goldEarned ?? 0),
  c('walkout', 'Walk Out', 'Win a run.', 'deck:shaved', 'Shaved Deck (Cheat)', 30, 1,
    (f) => (f.end === 'won' ? 1 : f.meta.wins > 0 ? 1 : 0)),
];

/**
 * Posted in this order, roughly easiest first, as the runs add up: see `posted`. A career goal goes up
 * early enough that it is still ahead of the player when they first see it.
 */
const QUEUE: Contract[] = [
  c('spent', 'Nothing Left', 'Use every [discard] in one fight.', 'vice:sunk_cost', 'Sunk Cost', 6, 1,
    (f) => (f.room && f.room.discards > 0 && f.room.discardsLeft === 0 ? 1 : 0)),
  c('sore', 'Sore Loser', 'Lose a run.', 'vice:grudge', 'Grudge', 5, 1,
    (f) => (f.end === 'lost' && f.run && played(f.run) ? 1 : 0)),
  c('mixed', 'Mixed Bag', 'Play 4 different hand types in one fight.', 'vice:variety_act', 'Variety Act', 6, 4,
    (f) => inRoom(f, (r) => new Set(r.hands).size)),
  c('regular', 'A Regular', 'Play 3 [run|runs].', 'event:tailor', 'The Undertaker’s Tailor', 8, 3,
    (f) => (f.meta.totals.played ?? 0) + unbookedRun(f)),
  c('busy', 'Fast Talker', 'Play 6 hands in one fight.', 'sidearm:derringer', 'Derringer', 8, 6,
    (f) => inRoom(f, (r) => r.hands.length)),
  c('heads', 'Head Count', 'Kill 150 enemies, over any number of runs.', 'vice:body_count', 'Body Count', 8, 150,
    kills),
  c('lastword', 'Six Feet of Markers', 'Lose 6 runs.', 'drink:lastword', 'Last Word', 10, 6,
    (f) => (f.meta.totals.losses ?? 0) + (f.end === 'lost' && f.run && played(f.run) ? 1 : 0)),
  c('mail', 'Return to Sender', '[discard|Discard] 25 cards in one run.', 'sidearm:letter', 'Dead Letter', 10, 25,
    (f) => count(f, 'discarded')),
  c('feet', 'Light Feet', '[dash|Dash] 8 times in one fight.', 'sidearm:twins', 'Twin Snubs', 8, 8,
    (f) => inRoom(f, (r) => r.dashes)),
  c('slate', 'Clean Slate', '[discard|Discard] 5 cards at once.', 'vice:burn_evidence', 'Burn the Evidence', 6, 5,
    (f) => inRoom(f, (r) => r.bigDiscard)),
  c('untouched', 'Untouched', 'Win 4 fights without being hit, over any number of runs.', 'sidearm:rifle', 'Long Rifle', 10, 4,
    (f) => career(f, 'clean')),
  c('thrifty', 'Make Them Count', 'Win a fight with 3 hands or fewer.', 'vice:slow_burn', 'Slow Burn', 8, 1,
    (f) => wonWith(f, (r) => r.hands.length <= 3)),
  c('deadman', 'The Dead Man’s Hand', 'Play 4 Two Pairs in one run.', 'vice:aces_eights', 'Aces and Eights', 8, 4,
    (f) => hands(f, 'twoPair')),
  c('repeat', 'On Repeat', 'Play one hand type 5 times in one fight.', 'vice:broken_record', 'Broken Record', 8, 5,
    (f) => inRoom(f, (r) => Math.max(0, ...r.hands.map((h) => r.hands.filter((x) => x === h).length)))),
  c('thread', 'By a Thread', 'Win a fight with 2 health or less.', 'vice:cornered_rat', 'Cornered Rat', 8, 1,
    (f) => wonWith(f, (r) => r.hp <= 2)),
  c('singles', 'One at a Time', 'Play 6 High Cards in one run.', 'vice:last_call', 'Last Call', 8, 6,
    (f) => hands(f, 'high')),
  c('brisk', 'Quick Work', 'Win a fight in under 25 seconds of your own time.', 'drink:coffee', 'Black Coffee', 8, 1,
    (f) => wonWith(f, (r) => r.seconds < 25)),
  c('blind', 'Colour Blind', 'Play 15 Flushes, over any number of runs.', 'vice:two_faced', 'Two-Faced Dealer', 15, 15,
    (f) => (f.meta.totals.flushes ?? 0) + unbooked(f, 'flushes', flushes(f))),
  c('lastdeal', 'Last Deal', 'Beat the act 1 [boss] in 2 runs.', 'vice:stopped_watch', 'The Stopped Watch', 12, 2,
    (f) => career(f, 'dealer')),
  c('across', 'Across the Room', 'Play a Straight.', 'vice:long_con', 'Long Con', 10, 1,
    (f) => hands(f, 'straight', 'straightFlush', 'royal')),
  c('rooted', 'Stand Your Ground', 'Win a fight without [dash|dashing].', 'vice:cold_sweat', 'Cold Sweat', 8, 1,
    (f) => wonWith(f, (r) => r.dashes === 0)),
  c('chain', 'Chain Reaction', 'Kill 5 enemies with one hand.', 'vice:powder_trail', 'Powder Trail', 10, 5,
    (f) => inRoom(f, (r) => r.bestMulti)),
  c('pocket', 'Pocket Money', 'Earn 120 [gold] in one run.', 'event:monte', 'Three-Card Monte', 8, 120,
    (f) => f.run?.stats.goldEarned ?? 0),
  c('trouble', 'Regular Trouble', 'Beat the act 1 [boss] in 4 runs.', 'drink:absinthe', 'Absinthe', 12, 4,
    (f) => career(f, 'dealer')),
  c('scratch', 'Not a Scratch', 'Beat a [boss] and be hit no more than once.', 'vice:silk_glove', 'Silk Glove', 15, 1,
    (f) => beatBoss(f, (r) => r.hits <= 1)),
  c('dance', 'Dance Floor', 'Win an [elite] fight without being hit.', 'vice:cutthroat_waltz', 'Cutthroat Waltz', 15, 1,
    (f) => wonWith(f, (r) => r.kind === 'elite' && r.hits === 0)),
  c('rack', 'Full Pockets', 'Have 4 [vice|vices] at once.', 'event:notary', 'The Devil’s Notary', 10, 4,
    (f) => f.run?.vices.length ?? 0),
  c('habit', 'Known Habit', 'Play one hand type 25 times in one run.', 'event:bookie', 'The Bookie', 12, 25,
    (f) => Math.max(0, ...Object.values(f.run?.stats.handCounts ?? {}))),
  c('light', 'Travel Light', 'Beat a [boss] holding 2 [vice|vices] or fewer.', 'vice:empty_chair', 'The Empty Chair', 15, 1,
    (f) => beatBoss(f, () => (f.run?.vices.length ?? 9) <= 2)),
  c('bleeding', 'Bleeding Heart', 'Score 20 [hearts|Hearts] in one run.', 'vice:heart_on_back', 'Heart on Your Back', 10, 20,
    (f) => count(f, 'hearts')),
  c('elites', 'Staff Turnover', 'Win 2 [elite] fights in one run.', 'event:revolver', 'The Gentleman’s Game', 10, 2,
    (f) => count(f, 'elites')),
  c('envelope', 'Fat Envelope', 'Have 110 [gold] at once.', 'vice:fat_wallet', 'Fat Wallet', 8, 110,
    (f) => f.room?.gold ?? f.run?.gold ?? 0),
  c('hired', 'Let the Gun Work', 'Make 30 kills with your [sidearm] in one run.', 'vice:hired_gun', 'Hired Gun', 10, 30,
    (f) => count(f, 'gunKills')),
  c('heater', 'On a Heater', 'Win 3 fights in a row without being hit.', 'vice:hot_streak', 'Hot Streak', 12, 3,
    (f) => count(f, 'streakBest')),
  c('snake', 'Double or Nothing', 'Beat the act 2 [boss].', 'foil:ghost', 'Ghost cards', 15, 1,
    (f) => beatBoss(f, (r) => r.act === 2)),
  c('clock', 'Against the Clock', 'Beat a [boss] within 75 seconds of your own time.', 'vice:borrowed_time', 'Borrowed Time', 15, 1,
    (f) => beatBoss(f, (r) => r.seconds <= 75)),
  c('longnight', 'The Long Night', 'Clear 12 rooms in one run.', 'deck:pinochle', 'Pinochle Deck (Gunslinger)', 12, 12,
    (f) => f.run?.stats.roomsCleared ?? 0),
  c('sharp', 'The Sharp End', 'Make the killing hit on a [boss] with a [high-card|High Card].', 'vice:needle', 'The Needle', 15, 1,
    (f) => count(f, 'bossHigh')),
  c('bignumber', 'A Big Number', 'Deal 600 [damage] in one hit.', 'foil:glass', 'Glass cards', 12, 600,
    (f) => f.run?.stats.bestHit ?? f.meta.bestHit),
  c('cuts', 'Thinning the Herd', 'Remove 3 cards from your deck in one run.', 'event:marked_deck', 'The Marked Deck', 12, 3,
    (f) => count(f, 'removed')),
  c('potters', 'Deep Work', 'As the Undertaker, reach act 3.', 'deck:potters', 'Potter’s Field (Undertaker)', 15, 3,
    (f) => (f.run?.character === 'undertaker' ? f.run.act : 0)),
  c('dowry', 'Come Into Money', 'As the Dealer’s Daughter, have 200 [gold] at once.', 'deck:dowry', 'The Dowry (Daughter)', 15, 200,
    (f) => (f.run?.character === 'heiress' ? f.room?.gold ?? f.run.gold : 0)),
];

export const CONTRACTS: readonly Contract[] = [...ALWAYS, ...QUEUE];
/** Queue entries posted before the first run. */
export const FIRST_POSTED = 3;
/** Then one more after each of this many runs, and after every other run from there on. */
const EARLY_RUNS = 12;

export const contractById = (id: string): Contract | undefined => CONTRACTS.find((x) => x.id === id);
export const contractFor = (reward: string): Contract | undefined => CONTRACTS.find((x) => x.reward === reward);

/** The contracts on the board, done or not. The list only ever grows, with runs sat through. */
export function posted(meta: MetaState): Contract[] {
  const runs = meta.totals.played ?? 0;
  const up = FIRST_POSTED + Math.min(runs, EARLY_RUNS) + Math.floor(Math.max(0, runs - EARLY_RUNS) / 2);
  return [...ALWAYS, ...QUEUE.slice(0, up)];
}

export const isDone = (meta: MetaState, id: string): boolean => meta.contracts.includes(id);

/** The three kept in view: the player's choices first, then the easiest still open. */
export function pinned(meta: MetaState): Contract[] {
  const open = posted(meta).filter((x) => !isDone(meta, x.id));
  const chosen = meta.pinned.map((id) => open.find((x) => x.id === id)).filter((x): x is Contract => !!x);
  return [...chosen, ...open.filter((x) => !chosen.includes(x))].slice(0, 3);
}

/** Pins or unpins. A fourth pin pushes out the oldest. */
export function togglePin(meta: MetaState, id: string): void {
  if (meta.pinned.includes(id)) meta.pinned = meta.pinned.filter((x) => x !== id);
  else meta.pinned = [id, ...meta.pinned.filter((x) => !isDone(meta, x))].slice(0, 3);
}

/** How far along a contract is. Read from the career even between runs: one posted today counts what was done before it. */
export const progressOf = (x: Contract, meta: MetaState, run: RunState | null): number =>
  Math.min(x.target, Math.max(meta.progress[x.id] ?? 0, x.value({ meta, run, room: null, end: null })));

/** The open contracts these facts complete, without changing anything. */
export const completed = (facts: Facts): Contract[] =>
  posted(facts.meta).filter((x) => !isDone(facts.meta, x.id) && x.value(facts) >= x.target);

/**
 * Records progress and pays out whatever is complete: the thing goes into the pool at once, this run
 * included, and the markers into the purse.
 */
export function judge(facts: Facts, board: readonly Contract[] = posted(facts.meta)): Contract[] {
  const { meta, run } = facts;
  const done: Contract[] = [];
  for (const x of board) {
    if (isDone(meta, x.id)) continue;
    const value = Math.min(x.target, x.value(facts));
    if (value > (meta.progress[x.id] ?? 0)) meta.progress[x.id] = value;
    if (value < x.target) continue;
    meta.contracts.push(x.id);
    delete meta.progress[x.id];
    meta.markers += x.markers;
    grant(meta, x.reward);
    if (run) {
      run.locked = run.locked.filter((key) => key !== x.reward);
      run.done.push(x.id);
    }
    done.push(x);
  }
  return done;
}

export function grant(meta: MetaState, reward: RewardKey): void {
  if (!meta.unlocked.includes(reward)) meta.unlocked.push(reward);
  const [kind, id] = reward.split(':');
  if (kind === 'character') {
    const who = id as MetaState['characters'][number];
    if (!meta.characters.includes(who)) meta.characters.push(who);
  }
}

/** Reward keys that pools must leave out for this player. Characters and sidearms are not pools. */
export function lockedFor(meta: MetaState): string[] {
  return CONTRACTS.map((x) => x.reward)
    .filter((key) => /^(vice|event|foil):/.test(key) && !meta.unlocked?.includes(key));
}
