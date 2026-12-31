// The words for how a run ended, shared by the end screen and the Runs list so they cannot disagree.
import { isBoss } from '../sim/bosses';
import { ENEMY_INFO } from '../sim/enemies';
import type { HitKind, RunRecord, RunState, RunStats } from '../shared/types';

type Kind = keyof typeof ENEMY_INFO;
type Shot = Exclude<HitKind, 'touch' | 'blast'>;

const SHOT: Record<Shot, string> = { pellet: 'shot', card: 'card', shard: 'shard', slug: 'slug' };
/** A blow with nobody's name on it, as runs on file from before every hit had one. */
const NAMELESS: Record<HitKind, string> = {
  touch: 'the staff', pellet: 'a stray shot', card: 'a thrown card', shard: 'a flying shard', slug: 'a fast slug', blast: 'an explosion',
};

/** The name as it reads mid-sentence: "a Chip", "an Ante", "the Dealer", "Snake Eyes". */
function called(kind: Kind): string {
  const { name } = ENEMY_INFO[kind];
  if (name.startsWith('The ')) return `the ${name.slice(4)}`;
  if (kind === 'snakeEyes') return name;
  return `${/^[AEIOU]/.test(name) ? 'an' : 'a'} ${name}`;
}

/** The one blast that comes from the living: the chip a Pit Boss drops. Any other is a volatile corpse. */
export const thrown = (by: Kind | null): boolean => by === 'pitboss';

export function causeOfDeath(killedBy: RunState['killedBy']): string | null {
  if (!killedBy) return null;
  const { how } = killedBy;
  const by = killedBy.by && ENEMY_INFO[killedBy.by] ? killedBy.by : null;
  // No boss blows up. A boss's name on a blast is an old record naming who else was in the room.
  if (!by || (how === 'blast' && isBoss(by))) return NAMELESS[how];
  if (how === 'touch') return called(by);
  if (how === 'blast') return thrown(by) ? `a heavy chip from ${called(by)}` : `the blast from a dead ${ENEMY_INFO[by].name}`;
  return `a ${SHOT[how]} from ${called(by)}`;
}

/** The staff who never fire a plain shot of their own: one of theirs is what Last words fires as they fall. */
const NO_PELLETS: ReadonlySet<Kind> = new Set<Kind>(['chip', 'croupier', 'bouncer', 'cutpurse', 'shark', 'collector', 'pitboss']);
export const partingShot = (how: HitKind, by: Kind): boolean => how === 'pellet' && NO_PELLETS.has(by);

/** Those whose way of fighting is to run into you, so that their own hint answers a touch. */
const RUSHES: ReadonlySet<Kind> = new Set<Kind>(['chip', 'die', 'cherry', 'bouncer', 'shark', 'snakeEyes', 'bookmaker']);

/** One line on not dying that way again. */
export function howToDeal({ how, by }: NonNullable<RunState['killedBy']>): string {
  if (how === 'blast' && !thrown(by)) return 'Volatile staff blow up a moment after they die. Walk away from the corpse.';
  if (by && partingShot(how, by)) return 'Under Last words, falling staff fire four shots. Stay off the diagonals.';
  if (how === 'touch' && !(by && RUSHES.has(by))) return 'Walking into any of the staff costs health. Keep a gap.';
  return (by && ENEMY_INFO[by]?.hint) || 'Walk round the shots, or dash through them.';
}

/** Who took the most health over the run; null when that would only repeat who struck last. */
export function mostLost(hurtBy: RunStats['hurtBy'], killer: Kind | null): string | null {
  const worst = (Object.entries(hurtBy ?? {}) as [Kind, number][])
    .map(([kind, n]) => [kind, Math.round(n)] as const)
    .filter(([kind, n]) => n > 0 && ENEMY_INFO[kind])
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2);
  if (!worst.length || (worst.length === 1 && worst[0]![0] === killer)) return null;
  return `Most health lost to: ${worst.map(([kind, n]) => `${ENEMY_INFO[kind].name} ${n}`).join(', ')}`;
}

/** The first line of a run on file. A loss recorded before `how` was kept may have been either, so it says neither. */
export function runHeadline(r: RunRecord): string {
  if (r.how === 'closed') return 'Closed by an update';
  const struck = r.how && r.how !== 'walked' ? `killed by ${causeOfDeath({ how: r.how, by: r.killer })}` : null;
  if (r.won) return struck ? `Beat the House, then ${struck}` : 'Walked out';
  if (struck) return `K${struck.slice(1)}`;
  if (r.how === 'walked') return 'Walked away';
  return r.killer ? `Killed by ${ENEMY_INFO[r.killer] ? called(r.killer) : 'something unrecorded'}` : 'Run lost';
}
