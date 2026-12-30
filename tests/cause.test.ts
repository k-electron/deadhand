import { describe, expect, it } from 'vitest';
import type { Enemy, GameEvent, HitKind } from '../src/shared/types';
import { isBoss } from '../src/sim/bosses';
import { BOSS_STATS, ENEMY_STATS } from '../src/sim/enemyConfig';
import { ENEMY_INFO } from '../src/sim/enemies';
import { causeOfDeath, howToDeal, mostLost, runHeadline } from '../src/ui/cause';
import { gather } from '../src/ui/hints/facts';
import { noDeeds } from '../src/ui/hints/rules';

type Kind = Enemy['kind'];
const KINDS = [...Object.keys(ENEMY_STATS), ...Object.keys(BOSS_STATS)] as Kind[];
const HOWS: HitKind[] = ['touch', 'blast', 'pellet', 'card', 'shard', 'slug'];
const ALL = HOWS.flatMap((how) => [...KINDS, null].map((by) => ({ how, by })));

describe('how a death reads', () => {
  it('is a sentence for every how and by, with its article', () => {
    for (const killedBy of ALL) {
      const said = `Killed by ${causeOfDeath(killedBy)}`;
      expect(said).toMatch(/^Killed by (a |an |the |Snake Eyes)/);
      expect(said).not.toMatch(/undefined|null|\bThe\b|\ba [AEIOUaeiou]|\ban [^AEIOUaeiou]|(a|an|the) Snake/);
      // Short enough for a line or two on a phone.
      expect(said.length).toBeLessThanOrEqual(48);
      expect(howToDeal(killedBy).length).toBeGreaterThan(20);
      expect(howToDeal(killedBy).length).toBeLessThanOrEqual(80);
    }
  });

  it('names the shot before the one who fired it', () => {
    expect(causeOfDeath({ how: 'slug', by: 'collector' })).toBe('a slug from a Collector');
    expect(causeOfDeath({ how: 'card', by: 'dealer' })).toBe('a card from the Dealer');
    expect(causeOfDeath({ how: 'shard', by: 'snakeEyes' })).toBe('a shard from Snake Eyes');
    expect(causeOfDeath({ how: 'touch', by: 'ante' })).toBe('an Ante');
    expect(causeOfDeath({ how: 'blast', by: 'die' })).toBe('the blast from a dead Die');
  });

  it('does not call a Pit Boss’s chip the blast of a corpse', () => {
    expect(causeOfDeath({ how: 'blast', by: 'pitboss' })).toBe('a heavy chip from a Pit Boss');
    expect(howToDeal({ how: 'blast', by: 'pitboss' })).toContain('circle');
  });

  it('claims nothing an old record does not know', () => {
    expect(causeOfDeath({ how: 'pellet', by: null })).toBe('a stray shot');
    expect(causeOfDeath({ how: 'touch', by: null })).toBe('the staff');
    // A boss never blows up: its name on a blast only says who else was in the room.
    expect(causeOfDeath({ how: 'blast', by: 'house' })).toBe('an explosion');
    expect(causeOfDeath(undefined)).toBeNull();
  });

  it('advises on what did it, not on who did it', () => {
    expect(howToDeal({ how: 'blast', by: 'croupier' })).toContain('corpse');
    expect(howToDeal({ how: 'pellet', by: 'chip' })).toContain('Last words');
    expect(howToDeal({ how: 'touch', by: 'collector' })).toContain('Walking into');
    expect(howToDeal({ how: 'slug', by: 'collector' })).toBe(ENEMY_INFO.collector.hint);
  });

  it('heads a run on file the same way, with or without how it happened', () => {
    const record = { seed: 's', character: 'gunslinger', sidearm: 'peacemaker', stake: 0, won: false, act: 1, rooms: 1, bestHit: 0, date: '', daily: false } as const;
    expect(runHeadline({ ...record, how: 'slug', killer: 'founder' })).toBe('Killed by a slug from the Founder');
    expect(runHeadline({ ...record, killer: 'chip' })).toBe('Killed by a Chip');
    expect(runHeadline({ ...record, won: true, how: 'touch', killer: 'pilot' })).toBe('Beat the House, then killed by the Pilot');
  });
});

describe('who took the most health', () => {
  it('lists the two worst', () => {
    expect(mostLost({ die: 3, chip: 5, ante: 1 }, 'collector')).toBe('Most health lost to: Chip 5, Die 3');
    expect(mostLost({ chip: 5 }, null)).toBe('Most health lost to: Chip 5');
    expect(mostLost({ collector: 4, chip: 2 }, 'collector')).toBe('Most health lost to: Collector 4, Chip 2');
  });

  it('says nothing when it has nothing to add', () => {
    expect(mostLost(undefined, 'chip')).toBeNull();
    expect(mostLost({}, null)).toBeNull();
    expect(mostLost({ chip: 6 }, 'chip')).toBeNull();
    expect(mostLost({ die: 0.2 }, 'chip')).toBeNull();
  });
});

describe('what the hints are told hit you', () => {
  const hurt = (how: HitKind, kind: Kind | null): string => {
    const d = noDeeds();
    const by = kind && { id: 1, kind, x: 0, y: 0, elite: false };
    const hit: GameEvent = { t: 'playerHit', x: 0, y: 0, damage: 1, how, by, fromX: 0, fromY: 0 };
    gather(d, [hit]);
    return d.hurt[0]!;
  };

  it('is the one that did it, under the keys the rules know', () => {
    for (const kind of KINDS) expect(hurt('touch', kind)).toBe(isBoss(kind) ? 'boss' : kind);
    expect(hurt('slug', 'collector')).toBe('collector');
    expect(hurt('blast', 'die')).toBe('blast');
    expect(hurt('blast', 'pitboss')).toBe('pitboss');
    expect(hurt('card', null)).toBe('shot');
    // A chip throws nothing of its own: that is Last words.
    expect(hurt('pellet', 'chip')).toBe('shot');
  });
});
