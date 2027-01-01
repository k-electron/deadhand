import { useState } from 'preact/hooks';
import { catchUp } from '../../pwa';
import { characterById } from '../../run/characters';
import { inUse } from '../../run/profiles';
import { weekOf, weeklyTable } from '../../run/weekly';
import type { Card } from '../../shared/types';
import { CardBack, CardFace } from '../card';
import { FirstButtons, TitleCloud, useAskFirst } from '../cloud/invite';
import { CodexDoor } from '../codex/door';
import { useUi } from '../context';
import { newcomer, weeklyOpen, WEEKLY_AFTER } from '../disclose';
import { Say } from '../describe';
import { Cut } from '../glyphs';
import { InstallRow } from '../install';
import { other, ProfileButton, profiled } from '../profiles';
import { FINISHED } from '../tutorial/teach';
import '../tutorial/tutorial.css';
import { Button, Screen } from '../widgets';

/** Aces and eights, the hand you die holding. */
const DEAD_HAND: (Card | null)[] = [
  { id: 1, rank: 14, suit: 'S', foil: null },
  { id: 2, rank: 14, suit: 'C', foil: null },
  null,
  { id: 3, rank: 8, suit: 'S', foil: null },
  { id: 4, rank: 8, suit: 'C', foil: null },
];

const RAYS = Array.from({ length: 18 }, (_, i) => {
  const a = (i / 18) * Math.PI * 2;
  const b = a + Math.PI / 24;
  return `M0 0L${Math.cos(a) * 200} ${Math.sin(a) * 200}L${Math.cos(b) * 200} ${Math.sin(b) * 200}Z`;
}).join('');

/**
 * The menu when the progress here is from a newer version: the reason, and the way out. Nothing else is offered, since
 * nothing done from here could be kept.
 */
function Outdated() {
  const { game, open } = useUi();
  const [busy, setBusy] = useState(false);
  return (
    <>
      <p class="notice" role="alert">{game.notice.value}</p>
      <Button kind="primary" class="big" autofocus off={busy} onClick={() => { setBusy(true); void catchUp(); }}>
        <Cut text={busy ? 'Looking' : 'Update now'} />
      </Button>
      <p class="quiet-note">Still here afterwards? Go online, close every Deadhand tab, then open it again.</p>
      <Button onClick={() => open({ id: 'settings' })}>Settings</Button>
      {/* The other profile may well be playable. */}
      {inUse(other.value) && profiled(game.meta.value.runs) && <ProfileButton />}
    </>
  );
}

export function Title() {
  const { game, open } = useUi();
  const saved = game.hasSavedRun.value;
  const meta = game.meta.value;
  const today = new Date().toISOString().slice(0, 10);
  const best = meta.daily[today];
  const now = new Date();
  const week = weekOf(now.getFullYear(), now.getMonth() + 1, now.getDate());
  const table = weeklyTable(week);
  const host = characterById(table.character).name;
  const showing = meta.weekly[week];
  const weekly = weeklyOpen(meta);
  // Offered up front to someone who has finished no run and not been through it; kept, small, for everyone else.
  const offerLesson = meta.runs === 0 && !game.learned.value.has(FINISHED);
  const lesson = () => game.startPractice();
  // Someone who has not said whether to sign in is asked before a run starts.
  const askFirst = import.meta.env.VITE_PUTER_APP ? useAskFirst() : (then: () => void) => then();
  const play = (
    <Button kind={saved ? undefined : 'primary'} class="big" autofocus={!saved} onClick={() => game.goto('setup')}>
      <Cut text={saved ? 'New run' : 'Play'} />
    </Button>
  );

  // Side by side, so that the whole menu still shows with everything else on it.
  const usual = saved ? (
    <div class="menu-row">
      <Button kind="primary" class="big" autofocus onClick={() => game.continueRun()}><Cut text="Continue" /></Button>
      {play}
    </div>
  ) : play;

  return (
    <Screen name="title">
      <svg class="rays" viewBox="-100 -100 200 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><path d={RAYS} /></svg>
      <div class="poster">
        <div class="masthead">
          <p class="kicker">You died at the card table</p>
          <h1 class="wordmark"><Cut text="Dead" /><Cut text="Hand" /></h1>
          <p class="tagline">Time only moves when you move.</p>
          <div class="fan" aria-hidden="true">
            {DEAD_HAND.map((card, i) => <span key={i} class="fan-card">{card ? <CardFace card={card} /> : <CardBack />}</span>)}
          </div>
          {import.meta.env.VITE_PUTER_APP && <TitleCloud />}
        </div>
        <nav class="sheet menu" aria-label="Main menu">
          {game.outdated.value ? <Outdated /> : <>
          {game.notice.value && <p class="notice" role="alert">{game.notice.value}</p>}
          {game.message.value && (
            // In one row, so that the menu under it still fits a phone on its side.
            <div class="told">
              <p class="notice" role="alert">{game.message.value}</p>
              <Button onClick={() => game.closeMessage()}>Got it</Button>
            </div>
          )}
          {import.meta.env.VITE_PUTER_APP ? <FirstButtons usual={usual} /> : usual}
          {offerLesson && (
            <Button class="big learn" onClick={lesson}>
              <Cut text="Learn to play" />
              <small>About 2 minutes of practice</small>
            </Button>
          )}
          <Button
            class="big daily"
            onClick={() => {
              const start = () => game.startRun({ character: 'gunslinger', stake: 0, daily: true });
              if (saved) open({ id: 'confirm', title: 'Daily run', text: 'Your saved run will be abandoned.', yes: 'Start daily', onYes: start });
              else askFirst(start);
            }}
          >
            <Cut text="Daily run" />
            <small>{best === undefined ? `Same seed for everyone. ${today}` : `Today's best: ${best} rooms`}</small>
          </Button>
          <Button
            class="big daily weekly"
            off={!weekly}
            onClick={() => open({
              id: 'confirm', title: `Weekly table, ${week}`, yes: 'Sit down',
              text: `This week everyone plays ${host} on one seed, under ${table.law.name}. ${table.law.cost} ${table.law.gift} ` +
                `Stake 0, nothing bought.${saved ? ' Your saved run will be abandoned.' : ''}`,
              onYes: () => game.startRun({ character: table.character, stake: 0, weekly: true }),
            })}
          >
            <Cut text="Weekly table" />
            <small>
              {!weekly ? `Opens after ${WEEKLY_AFTER} runs. ${meta.runs} so far.`
                : showing ? `Your best: ${showing.won ? 'walked out' : `${showing.rooms} rooms`}. ${host}, ${table.law.name}` : `${host}, ${table.law.name}`}
            </small>
          </Button>
          <div class={offerLesson ? 'menu-row' : 'menu-row four'}>
            <Button onClick={() => game.goto('parlour')}>The Parlour</Button>
            <CodexDoor />
            <Button onClick={() => open({ id: 'settings' })}>Settings</Button>
            {!offerLesson && <Button class="learn-again" onClick={lesson}>Learn to play</Button>}
          </div>
          <InstallRow />
          {profiled(meta.runs) ? (
            <div class="record profiled">
              <ProfileButton />
              <span class="tally">
                {newcomer(meta) ? <span>No finished runs yet</span> : (
                  <>
                    <span>Runs <b>{meta.runs}</b></span>
                    <span>Wins <b>{meta.wins}</b></span>
                    {meta.markers > 0 && <span><b>{meta.markers}</b> <Say text={`[markers|${meta.markers === 1 ? 'marker' : 'markers'}]`} /></span>}
                  </>
                )}
              </span>
            </div>
          ) : !newcomer(meta) && (
            <p class="record">
              <span>Runs <b>{meta.runs}</b></span>
              <span>Wins <b>{meta.wins}</b></span>
              {meta.markers > 0 && <span><b>{meta.markers}</b> <Say text={`[markers|${meta.markers === 1 ? 'marker' : 'markers'}] for upgrades in the Parlour`} /></span>}
            </p>
          )}
          </>}
        </nav>
      </div>
    </Screen>
  );
}
