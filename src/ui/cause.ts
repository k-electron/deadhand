// The words for how a run ended, shared by the end screen and the Runs list so they cannot disagree.
import { ENEMY_INFO } from '../sim/enemies';
import type { RunRecord, RunState } from '../shared/types';

const SHOT = { pellet: 'a stray shot', card: 'a thrown card', shard: 'a flying shard', slug: 'a sniper’s slug', blast: 'an explosion' } as const;

export function causeOfDeath(killedBy: RunState['killedBy']): string | null {
  if (!killedBy) return null;
  const name = killedBy.by ? ENEMY_INFO[killedBy.by]?.name ?? null : null;
  const article = name && !name.startsWith('The ') && name !== 'Snake Eyes' ? (/^[AEIOU]/.test(name) ? 'an ' : 'a ') : '';
  if (killedBy.how === 'touch') return name ? `${article}${name}` : 'the staff';
  return name ? `${SHOT[killedBy.how]} from ${name}` : SHOT[killedBy.how];
}

/** The first line of a run on file. A loss recorded before `how` was kept may have been either, so it says neither. */
export function runHeadline(r: RunRecord): string {
  const struck = r.how && r.how !== 'walked' ? `killed by ${causeOfDeath({ how: r.how, by: r.killer })}` : null;
  if (r.won) return struck ? `Beat the House, then ${struck}` : 'Walked out';
  if (struck) return `K${struck.slice(1)}`;
  if (r.how === 'walked') return 'Walked away';
  return r.killer ? `Killed by ${ENEMY_INFO[r.killer]?.name ?? 'something unrecorded'}` : 'Run lost';
}
