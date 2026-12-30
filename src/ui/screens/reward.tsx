import { useEffect } from 'preact/hooks';
import { plain } from '../../codex';
import { describeOffer, LATE_SLOTS, markedDoors } from '../../run/run';
import type { Screen as ScreenState } from '../../game/contracts';
import { useUi } from '../context';
import { Say } from '../describe';
import { worthShowing } from '../disclose';
import { Cut } from '../glyphs';
import { Intro } from '../intro';
import { OfferFace } from '../offer';
import { Button, followMouse, Screen, ViceBar } from '../widgets';

export function Reward({ screen }: { screen: Extract<ScreenState, { id: 'reward' }> }) {
  const { game, overlays } = useUi();
  void game.rev.value;
  const run = game.run.value;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const n = Number(e.key);
      // Not from behind a sheet, such as a vice's.
      if (!e.repeat && !overlays.peek().length && n >= 1 && n <= 3) game.takeReward(n - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [game, overlays]);

  if (!run) return null;
  const full = run.vices.length >= run.viceSlots && screen.choices.some((c) => c.kind === 'vice');
  const offered = screen.choices.some((c) => c.kind === 'vice');
  const showVices = worthShowing(game.meta.value, game.learned.value, 'vices', offered || run.vices.length > 0);
  const behind = run.door !== null && run.door === run.nodeId;
  const ace = behind && !screen.spare;
  // All three newcomers who fought the ordinary way in believed they had won the door.
  const missed = run.door === null && run.nodeId !== null && !run.aces.includes(run.act) && markedDoors(run).includes(run.nodeId);
  // The act 2 boss also pays the seventh slot (see run/rewards.ts). Said in the head, which needs no room of its own.
  const widened = !run.beyond && run.act === 2 && run.viceSlots >= LATE_SLOTS && run.map.nodes.find((n) => n.id === run.nodeId)?.kind === 'boss';
  const paid = screen.gold > 0 ? `The room paid ${screen.gold} gold${widened ? ' and a seventh vice slot' : ''}.` : 'No charge.';
  return (
    <Screen name="reward" title="Take one" sub={paid}>
      {/* Winning behind a marked door has to be seen to pay: the Ace lands among the three. */}
      {ace && (
        <div class="ace-won" role="status">
          <span class="ace-slots" aria-hidden="true">
            {[1, 2, 3].map((act) => <i key={act} class={act === run.act ? 'new' : run.aces.includes(act) ? 'held' : ''}>A</i>)}
          </span>
          <p><Say text={`You won this act’s [ace-prize|Ace]. ${run.aces.length} of 3 held.`} /></p>
        </div>
      )}
      {behind && screen.spare && <p class="ace-missed" role="status">You already held this act’s Ace, so there is no second one.</p>}
      {missed && <p class="ace-missed" role="status">That was the ordinary fight, not the marked door: no Ace from this room.</p>}
      <div class="offers">
        {screen.choices.map((offer, i) => {
          const info = describeOffer(run, offer);
          return (
            <button
              key={i}
              type="button"
              class={`sheet offer kind-${offer.kind}${info.rarity ? ` r-${info.rarity}` : ''}`}
              data-autofocus={i === 0 || undefined}
              disabled={screen.taken}
              aria-label={`${info.title}. ${plain(info.text)}`}
              onClick={() => game.takeReward(i)}
              onPointerMove={followMouse}
            >
              <OfferFace offer={offer} info={info} />
              <kbd>{i + 1}</kbd>
            </button>
          );
        })}
      </div>
      {offered && <Intro id="vices" />}
      {screen.choices.some((c) => c.kind === 'trick') && <Intro id="trick" />}
      <p class="message" role="status">{screen.message ?? (full ? 'Your vice slots are full. Sell one below to take a vice.' : '')}</p>
      <div class="foot">
        {showVices && (
          <div class="foot-vices">
            <span><Say text="[vice|Vices]" /> {run.vices.length}/{run.viceSlots}</span>
            <ViceBar run={run} onSell={full ? (i) => game.sellVice(i) : undefined} movable />
          </div>
        )}
        <Button class="big" onClick={() => game.leave()}><Cut text={screen.taken ? 'Continue' : 'Skip reward'} /></Button>
      </div>
    </Screen>
  );
}
