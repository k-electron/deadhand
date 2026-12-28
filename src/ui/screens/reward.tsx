import { useEffect } from 'preact/hooks';
import { plain } from '../../codex';
import { describeOffer } from '../../run/run';
import type { Screen as ScreenState } from '../../game/contracts';
import { useUi } from '../context';
import { worthShowing } from '../disclose';
import { Cut } from '../glyphs';
import { Intro } from '../intro';
import { OfferFace } from '../offer';
import { Button, followMouse, Screen, ViceBar } from '../widgets';

export function Reward({ screen }: { screen: Extract<ScreenState, { id: 'reward' }> }) {
  const { game } = useUi();
  void game.rev.value;
  const run = game.run.value;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const n = Number(e.key);
      if (!e.repeat && n >= 1 && n <= 3) game.takeReward(n - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [game]);

  if (!run) return null;
  const full = run.vices.length >= run.viceSlots && screen.choices.some((c) => c.kind === 'vice');
  const paid = screen.gold > 0 ? `The room paid ${screen.gold} gold.` : 'No charge.';
  const offered = screen.choices.some((c) => c.kind === 'vice');
  const showVices = worthShowing(game.meta.value, game.learned.value, 'vices', offered || run.vices.length > 0);
  const ace = run.door !== null && run.door === run.nodeId ? ` The act’s Ace is yours: ${run.aces.length} of 3.` : '';
  return (
    <Screen name="reward" title="Take one" sub={paid + ace}>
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
            <span>Vices {run.vices.length}/{run.viceSlots}</span>
            <ViceBar run={run} onSell={full ? (i) => game.sellVice(i) : undefined} />
          </div>
        )}
        <Button class="big" onClick={() => game.leave()}><Cut text={screen.taken ? 'Continue' : 'Skip reward'} /></Button>
      </div>
    </Screen>
  );
}
