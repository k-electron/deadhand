import { HAND_ORDER, HAND_SPECS } from '../../sim/hands';
import { ENEMY_INFO } from '../../sim/enemies';
import type { Screen as ScreenState } from '../../game/contracts';
import type { RunState } from '../../shared/types';
import { characterById } from '../../run/characters';
import { contractById } from '../../run/contracts';
import { LEVEL_XP, MAX_LEVEL } from '../../run/mastery';
import { useUi } from '../context';
import { Cut } from '../glyphs';
import { Button, Screen, ViceBar } from '../widgets';

const clock = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

function favourite(run: RunState): string {
  let best = '';
  let most = 0;
  for (const hand of HAND_ORDER) {
    const n = run.stats.handCounts[hand] ?? 0;
    if (n > most) { most = n; best = `${HAND_SPECS[hand].name} ×${n}`; }
  }
  return best || 'None';
}

/** The strongest hand type played this run; HAND_ORDER runs weakest first. */
function bestHandPlayed(run: RunState): string {
  const best = [...HAND_ORDER].reverse().find((h) => (run.stats.handCounts[h] ?? 0) > 0);
  return best ? HAND_SPECS[best].name : 'None';
}

const SHOT = { pellet: 'a stray shot', card: 'a thrown card', shard: 'a flying shard', slug: 'a sniper’s slug', blast: 'an explosion' } as const;

function causeOfDeath({ killedBy }: RunState): string | null {
  if (!killedBy) return null;
  const name = killedBy.by ? ENEMY_INFO[killedBy.by].name : null;
  const article = name && !name.startsWith('The ') && name !== 'Snake Eyes' ? (/^[AEIOU]/.test(name) ? 'an ' : 'a ') : '';
  if (killedBy.how === 'touch') return name ? `${article}${name}` : 'the staff';
  return name ? `${SHOT[killedBy.how]} from ${name}` : SHOT[killedBy.how];
}

/** How far up the tower the run got, in words. */
function reached(run: RunState): string {
  const room = run.visited.length;
  if (room === 0) return `Act ${run.act} of 3, before the first room`;
  return room >= run.map.rows ? `Act ${run.act} of 3, the boss` : `Act ${run.act} of 3, room ${room} of ${run.map.rows}`;
}

export function End({ screen }: { screen: Extract<ScreenState, { id: 'end' }> }) {
  const { game } = useUi();
  const run = game.run.value;
  const s = run?.stats;
  const killer = !screen.won && run ? causeOfDeath(run) : null;
  const rows: [string, string | number][] = run && s ? [
    ['Reached', screen.won ? 'All three acts' : reached(run)],
    ...(screen.won ? [] : [['Killed by', killer ?? 'You walked away']] as [string, string][]),
    ['Best hand', bestHandPlayed(run)],
    ['Favourite hand', favourite(run)],
    ['Rooms cleared', s.roomsCleared],
    ['Kills', s.kills],
    ['Hands played', s.handsPlayed],
    ['Gold earned', s.goldEarned],
    ['Damage taken', s.damageTaken],
    ['World time', clock(s.worldTime)],
    ['Your time', clock(s.realTime)],
    ['Seed', run.seed],
  ] : [];
  const again = (): void => { if (run) game.startRun({ character: run.character, stake: run.stake }); };

  return (
    <Screen name={screen.won ? 'end won' : 'end lost'}>
      <div class="obituary">
        <h1><Cut text={screen.won ? 'You walked out' : 'The House keeps you'} /></h1>
        <p class="story">{screen.won ? 'Soul returned, slightly used. Do not sit down again.' : 'Your marker is still on the table. It can be bought down.'}</p>
        <div class="sheet receipt">
          {s && (
            <div class="headline-stat">
              <span>Best hit</span>
              <b><Cut text={s.bestHit} /></b>
            </div>
          )}
          {screen.done.length > 0 && (
            <section class="done-list" aria-label="Contracts completed">
              <h2>Contracts completed</h2>
              <ul>
                {screen.done.map((id) => {
                  const x = contractById(id);
                  return x && <li key={id}><b>{x.name}</b><span>Unlocked {x.prize}. +{x.markers} markers.</span></li>;
                })}
              </ul>
            </section>
          )}
          {screen.mastery && (
            <p class="mastery-gain">
              <b>{characterById(screen.mastery.character).name}: +{screen.mastery.gained} XP.</b>{' '}
              {screen.mastery.to > screen.mastery.from
                ? `Level ${screen.mastery.to}. ${screen.mastery.prizes.join(', ')}.`
                : screen.mastery.to < MAX_LEVEL
                  ? `Level ${screen.mastery.to}, ${screen.mastery.xp} of ${LEVEL_XP[screen.mastery.to]} XP.`
                  : 'Mastered.'}
            </p>
          )}
          <dl>
            {rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
          </dl>
          {run && run.vices.length > 0 && <ViceBar run={run} />}
          <div class="earned">
            <p><b><Cut text={`+${screen.markers}`} /></b> markers earned</p>
            {screen.unlocked.map((u) => <span key={u} class="stamp">Unlocked: {u}</span>)}
          </div>
        </div>
        <div class="end-actions">
          <Button kind="primary" class="big" autofocus onClick={again}><Cut text="Play again" /></Button>
          <Button onClick={() => game.goto('setup')}>Change character</Button>
          <Button onClick={() => game.goto('parlour')}>The Parlour</Button>
          <Button onClick={() => game.goto('title')}>Title</Button>
        </div>
      </div>
    </Screen>
  );
}
