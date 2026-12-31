import { HAND_ORDER, HAND_SPECS } from '../../sim/hands';
import type { Screen as ScreenState } from '../../game/contracts';
import type { RunState } from '../../shared/types';
import { characterById } from '../../run/characters';
import { rewardKind, contractById } from '../../run/contracts';
import { LEVEL_XP, MAX_LEVEL } from '../../run/mastery';
import { ACES } from '../../run/run';
import './late.css';
import { useUi } from '../context';
import { Cut } from '../glyphs';
import { causeOfDeath, howToDeal, mostLost } from '../cause';
import { EndCard } from '../cloud/invite';
import { EnemyArt } from '../codex/art';
import { Tip } from '../hints/screen';
import { plain } from '../../codex';
import { Say } from '../describe';
import { Intro } from '../intro';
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

/** Several levels at once: what opened, once each, and the markers added up. */
function prizeLine(prizes: readonly string[]): string {
  let markers = 0;
  const rest: string[] = [];
  for (const prize of prizes) {
    const n = /^(\d+) markers$/.exec(prize)?.[1];
    if (n) markers += Number(n);
    else if (!rest.includes(prize)) rest.push(prize);
  }
  return [...rest, ...(markers ? [`${markers} markers`] : [])].join(', ');
}

/** How far up the tower the run got, in words. */
function reached(run: RunState): string {
  const room = run.visited.length;
  if (run.beyond) {
    if (run.beyond.mode === 'endless') return `Floor ${run.beyond.floor + 1}, ${run.beyond.floor} cleared`;
    return room === 0 ? 'The House, then the stairs' : `Upstairs, room ${room} of ${run.map.rows}`;
  }
  if (room === 0) return `Act ${run.act} of 3, before the first room`;
  return room >= run.map.rows ? `Act ${run.act} of 3, the boss` : `Act ${run.act} of 3, room ${room} of ${run.map.rows}`;
}

function wonStory(screen: Extract<ScreenState, { id: 'end' }>, run: RunState | null): string {
  if (screen.won) {
    // The weekly table ends at the House whatever is held, so no stair is promised there.
    if (run?.weekly) return `Soul returned, slightly used. This week’s table is beaten: ${clock(run.stats.worldTime)} in fights.${run.aces.length >= ACES ? ' Three Aces, but the weekly table has no stairs.' : ''}`;
    if (run && run.aces.length >= ACES) return 'Soul returned. Three Aces in your pocket, and behind the counter there is a stair nobody mentioned.';
    const held = run ? ` The stairs stayed shut: ${run.aces.length} of ${ACES} Aces, won behind marked doors.` : '';
    return `Soul returned, slightly used. Do not sit down again.${held}`;
  }
  if (run?.beyond?.mode === 'endless') return `You had already walked out, and sat back down for ${run.beyond.floor} more ${run.beyond.floor === 1 ? 'floor' : 'floors'}. The table remembers that.`;
  return run?.beyond ? 'You had already walked out. You came back up. The House has a long memory for that.' : 'Your [story-debt|debt] is still on the table. It can be bought down.';
}

/** What the three downstairs get when the man upstairs is done. */
function Ending() {
  return (
    <div class="ending">
      <p class="story">The old man winds it once more, and it does not go. Somewhere below, a clock strikes for the first time in this building.</p>
      <p class="story">The Clerk rules a line under the last page and finds, for once, that it balances.</p>
      <p class="story">Mags pours the Founder’s tab out on the floor and calls it paid.</p>
      <p class="story">Ott turns the watch over, checks his own work on it, and keeps it against the bill.</p>
    </div>
  );
}

/** Who did it, what to do about them, and who else cost the most: the first thing read after a death. */
function Killer({ run }: { run: RunState }) {
  const { killedBy } = run;
  if (!killedBy) return <section class="killer"><div><h2><Cut text="You walked away" /></h2></div></section>;
  const lost = mostLost(run.stats.hurtBy, killedBy.by);
  return (
    <section class="killer">
      {killedBy.by && <span class="killer-pic"><EnemyArt kind={killedBy.by} /></span>}
      <div>
        <h2><Cut text={`Killed by ${causeOfDeath(killedBy)}`} /></h2>
        <p>{howToDeal(killedBy)}</p>
        {lost && <p class="killer-tally">{lost}</p>}
      </div>
    </section>
  );
}

export function End({ screen }: { screen: Extract<ScreenState, { id: 'end' }> }) {
  const { game } = useUi();
  const run = game.run.value;
  const s = run?.stats;
  // The fourth floor cleared: the true ending.
  const ended = screen.won && !screen.stairs && run?.beyond?.mode === 'upstairs';
  // A death is headed by who did it, and the best hit goes down among the rest.
  const lost = !screen.won && !!run;
  const rows: [string, string | number][] = run && s ? [
    ...(lost ? [['Best hit', s.bestHit]] as [string, number][] : []),
    ['Reached', ended ? 'The top of the House' : screen.won ? 'All three acts' : reached(run)],
    ['Best hand', bestHandPlayed(run)],
    ['Favourite hand', favourite(run)],
    ['Rooms cleared', s.roomsCleared],
    ['Kills', s.kills],
    ['Hands played', s.handsPlayed],
    ['Gold earned', s.goldEarned],
    ['Damage taken', s.damageTaken],
    ['[game-time|Game time]', clock(s.worldTime)],
    ['Your time', clock(s.realTime)],
    ['[seed|Seed]', run.seed],
  ] : [];
  const meta = game.meta.value;
  // The first run levels nobody up, and XP means nothing yet.
  const mastery = screen.mastery && !(meta.runs <= 1 && screen.mastery.to === screen.mastery.from) ? screen.mastery : null;
  const sidegrade = !!mastery && mastery.to > mastery.from && mastery.prizes.some((x) => x.startsWith('Side-grade'));
  const again = (): void => { if (run) game.startRun({ character: run.character, stake: run.stake, weekly: !!run.weekly }); };

  return (
    <Screen name={screen.won ? 'end won' : 'end lost'} foot={(<>
      {/* Between the news and the buttons: it covers neither, and is never where the ring starts. */}
      {import.meta.env.VITE_PUTER_APP && <EndCard screen={screen} at="foot" />}
      <div class="end-actions">
        {screen.stairs && <Button kind="primary" class="big" autofocus onClick={() => game.continueRun()}><Cut text={run && run.aces.length >= ACES ? 'To the stairs' : 'Keep playing'} /></Button>}
        <Button kind={screen.stairs ? undefined : 'primary'} class="big" autofocus={!screen.stairs} onClick={again}><Cut text="Play again" /></Button>
        <Button onClick={() => game.goto('setup')}>{meta.characters.length > 1 ? 'Change character' : 'Change sidearm'}</Button>
        <Button onClick={() => game.goto('parlour')}>The Parlour</Button>
        <Button onClick={() => game.goto('title')}>Title</Button>
      </div>
    </>)}>
      <div class="obituary">
        <h1><Cut text={ended ? 'The watch stops' : screen.won ? 'You walked out' : run?.beyond ? 'The stairs keep you' : 'The House keeps you'} /></h1>
        {ended ? <Ending /> : <p class="story"><Say text={wonStory(screen, run)} /></p>}
        <div class="sheet receipt">
          {lost && <Killer run={run} />}
          {s && !lost && (
            <div class="headline-stat">
              <span>Best hit</span>
              <b><Cut text={s.bestHit} /></b>
            </div>
          )}
          <div class="news">
            <Tip at="end" />
            {screen.done.length > 0 && (
              <section class="done-list" aria-label="Contracts completed">
                <h2>Contracts completed</h2>
                <Intro id="contracts" />
                <ul>
                  {screen.done.map((id) => {
                    const x = contractById(id);
                    return x && <li key={id}><b>{x.name}</b><span>Unlocked {plain(rewardKind(x))}: {x.prize}. +{x.markers} markers.</span></li>;
                  })}
                </ul>
              </section>
            )}
            {mastery && (
              <p class="mastery-gain">
                <b><Say text={`${characterById(mastery.character).name}: +${mastery.gained} [character-level|XP].`} /></b>{' '}
                {mastery.to > mastery.from
                  ? `Reached level ${mastery.to}. You get ${prizeLine(mastery.prizes)}.`
                  : mastery.to < MAX_LEVEL
                    ? `Level ${mastery.to}, ${mastery.xp} of ${LEVEL_XP[mastery.to]} XP.`
                    : 'Mastered.'}
              </p>
            )}
            {sidegrade && <Intro id="sidegrade" />}
            {run && run.vices.length > 0 && (
              <div class="held-vices">
                <h2><Say text="[vice|Vices] you held" /></h2>
                <ViceBar run={run} held />
              </div>
            )}
            <div class="earned">
              <p><b><Cut text={`+${screen.markers}`} /></b> <Say text="[markers] earned" /></p>
              {screen.unlocked.map((u) => <span key={u} class="stamp">{u} unlocked</span>)}
            </div>
            {screen.markers > 0 && <Intro id="markers" />}
            {/* A phone on its side has no room between: there it ends this column, under what the run gave. Only one of the two shows. */}
            {import.meta.env.VITE_PUTER_APP && <EndCard screen={screen} at="news" />}
            {screen.unlocked.some((u) => u.startsWith('Stake')) && <Intro id="stake" />}
          </div>
          <dl>
            {rows.map(([k, v]) => <div key={k}><dt><Say text={k} /></dt><dd>{v}</dd></div>)}
          </dl>
        </div>
      </div>
    </Screen>
  );
}
