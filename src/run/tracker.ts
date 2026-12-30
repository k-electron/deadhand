// Turns a room's events into the facts contracts are judged on, and into the run's counters.
import type { GameEvent, World } from '../shared/types';
import type { RoomFacts } from './contracts';

/** A kill this long after a hand still belongs to it, in world seconds: the longest attack is a 2.5 s sweep. */
const HAND_REACH = 2.6;

export function newRoom(w: World): RoomFacts {
  return {
    kind: w.kind, act: w.run.act, hands: [], discards: 0, bigDiscard: 0, discardsLeft: w.hand.discardsLeft, hits: 0,
    dashes: 0, bestMulti: 0, multi: 0, handAt: -Infinity, seconds: 0, hp: w.player.hp, gold: w.run.gold, cleared: false,
  };
}

const bump = (tally: Record<string, number>, key: string, by = 1): void => { tally[key] = (tally[key] ?? 0) + by; };

/** Call once per frame that had events. */
export function trackRoom(room: RoomFacts, w: World, events: readonly GameEvent[]): void {
  const tally = w.run.tally;
  for (const e of events) {
    switch (e.t) {
      case 'handPlayed':
        room.hands.push(e.score.type);
        room.multi = 0;
        room.handAt = w.time;
        if (e.score.bannedSuit !== 'H') bump(tally, 'hearts', e.score.scoring.filter((c) => c.suit === 'H' || c.foil === 'wild').length);
        break;
      case 'kill':
        if (w.time - room.handAt > HAND_REACH) break;
        room.multi++;
        room.bestMulti = Math.max(room.bestMulti, room.multi);
        break;
      case 'discard':
        room.discards++;
        room.bigDiscard = Math.max(room.bigDiscard, e.count);
        bump(tally, 'discarded', e.count);
        break;
      case 'playerHit': room.hits++; break;
      case 'dash': room.dashes++; break;
      default: break;
    }
  }
  room.discardsLeft = w.hand.discardsLeft;
  // The clock stops with the last enemy, not when the coins have finished flying in.
  if (w.status !== 'cleared' || events.some((e) => e.t === 'cleared')) room.seconds = w.realTime;
  room.hp = w.player.hp;
  room.gold = w.run.gold + w.goldEarned;
}

/** Books a won room into the run's counters, once. */
export function closeRoom(room: RoomFacts, w: World): void {
  room.cleared = true;
  const tally = w.run.tally;
  if (room.hits === 0) {
    bump(tally, 'clean');
    bump(tally, 'streak');
    tally.streakBest = Math.max(tally.streakBest ?? 0, tally.streak!);
  } else tally.streak = 0;
  if (room.kind === 'elite') bump(tally, 'elites');
  // Whichever boss the seed put there; the key is older than the second one.
  if (room.kind === 'boss' && room.act === 1) bump(tally, 'dealer');
}
