import { restOptions } from '../../run/run';
import type { Screen as ScreenState } from '../../game/contracts';
import type { EventChoice, EventOutcome, RunState } from '../../shared/types';
import { useUi } from '../context';
import { Say } from '../describe';
import { Cut } from '../glyphs';
import { Tip } from '../hints/screen';
import { Icon } from '../icons';
import { Button, followMouse, HpPips, Screen, Stat, useLayerFocus } from '../widgets';

function Status({ run }: { run: RunState }) {
  return (
    <div class="room-status">
      <HpPips hp={run.hp} max={run.maxHp} term="health" />
      <Stat icon="coin" value={run.gold} label="gold" term="gold" />
    </div>
  );
}

function Choices({ choices, onChoose }: { choices: EventChoice[]; onChoose(i: number): void }) {
  const { game } = useUi();
  const first = choices.findIndex((c) => !c.disabled);
  return (
    <ul class="choices">
      {choices.map((c, i) => (
        <li key={i}>
          <button
            type="button"
            class="sheet choice"
            data-autofocus={i === first || undefined}
            aria-disabled={c.disabled ? true : undefined}
            onClick={() => {
              if (c.disabled) game.uiSound('deny');
              else { game.uiSound('click'); onChoose(i); }
            }}
            onPointerMove={followMouse}
          >
            <strong><Cut text={c.label} /></strong>
            <span><Say text={c.detail} /></span>
            {c.disabled && <em><Icon name="lock" />{c.disabled}</em>}
          </button>
        </li>
      ))}
    </ul>
  );
}

function Outcome({ outcome }: { outcome: EventOutcome }) {
  const { game } = useUi();
  // The choices it replaces held focus, so take it again.
  const ref = useLayerFocus();
  return (
    <div class="outcome" ref={ref}>
      <p role="status"><Say text={outcome.text} /></p>
      <Button kind="primary" class="big" autofocus onClick={() => game.leave()}><Cut text="Continue" /></Button>
    </div>
  );
}

export function Rest({ screen }: { screen: Extract<ScreenState, { id: 'rest' }> }) {
  const { game } = useUi();
  void game.rev.value;
  const run = game.run.value;
  if (!run) return null;
  return (
    <Screen name="rest">
      <div class="room">
        <Icon name="rest" class="room-art" />
        <h1><Cut text="Rest" /></h1>
        <p class="story">A back room, a cot and a candle. You get one thing done.</p>
        <Tip at="rest" />
        <Status run={run} />
        {screen.outcome ? <Outcome outcome={screen.outcome} /> : <Choices choices={restOptions(run)} onChoose={(i) => game.restChoice(i)} />}
      </div>
    </Screen>
  );
}

export function EventScreen({ screen }: { screen: Extract<ScreenState, { id: 'event' }> }) {
  const { game } = useUi();
  void game.rev.value;
  const run = game.run.value;
  if (!run) return null;
  return (
    <Screen name="event">
      <div class="room">
        <Icon name="event" class="room-art" />
        <h1><Cut text={screen.event.title} /></h1>
        <p class="story">{screen.event.text}</p>
        <Tip at="event" />
        <Status run={run} />
        {screen.outcome ? <Outcome outcome={screen.outcome} /> : <Choices choices={screen.event.choices} onChoose={(i) => game.eventChoice(i)} />}
      </div>
    </Screen>
  );
}
