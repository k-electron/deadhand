import { HAND_ORDER, HAND_SPECS } from '../../sim/hands';
import type { Screen as ScreenState } from '../../game/contracts';
import type { RunState } from '../../shared/types';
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

export function End({ screen }: { screen: Extract<ScreenState, { id: 'end' }> }) {
  const { game } = useUi();
  const run = game.run.value;
  const s = run?.stats;
  const rows: [string, string | number][] = run && s ? [
    ['Act reached', run.act],
    ['Rooms cleared', s.roomsCleared],
    ['Kills', s.kills],
    ['Hands played', s.handsPlayed],
    ['Favourite hand', favourite(run)],
    ['Gold earned', s.goldEarned],
    ['Damage taken', s.damageTaken],
    ['World time', clock(s.worldTime)],
    ['Your time', clock(s.realTime)],
    ['Seed', run.seed],
  ] : [];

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
          <Button kind="primary" class="big" autofocus onClick={() => game.goto('setup')}><Cut text="New run" /></Button>
          <Button onClick={() => game.goto('perks')}>Spend markers</Button>
          <Button onClick={() => game.goto('title')}>Title</Button>
        </div>
      </div>
    </Screen>
  );
}
