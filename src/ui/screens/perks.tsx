import { PERKS } from '../../run/run';
import { useColumns } from '../columns';
import { useUi } from '../context';
import { Say } from '../describe';
import { Cut } from '../glyphs';
import { Button, Screen, Stat } from '../widgets';

export function Perks() {
  const { game } = useUi();
  const meta = game.meta.value;
  const grid = useColumns<HTMLUListElement>();
  return (
    <Screen
      name="perks"
      title="Ledger"
      sub={<Say text="[perks|Perks], paid in [markers]. Dying earns them too." />}
      onBack={() => game.goto('parlour')}
      aside={<Stat icon="token" value={meta.markers} label="markers" term="markers" />}
    >
      <ul class="perk-grid" ref={grid}>
        {PERKS.map((p, i) => {
          const level = meta.perks[p.id] ?? 0;
          const cost = p.costs[level];
          const short = cost !== undefined && meta.markers < cost;
          return (
            <li key={p.id} class={`sheet perk${level ? ' owned' : ''}`}>
              <h2><Cut text={p.name} /></h2>
              <p><Say text={p.text} /></p>
              <div class="levels" role="img" aria-label={`Level ${level} of ${p.costs.length}`}>
                {p.costs.map((_, n) => <i key={n} class={n < level ? 'on' : ''} />)}
              </div>
              {cost === undefined ? (
                <span class="stamp">Maxed</span>
              ) : (
                <Button
                  kind={short ? undefined : 'primary'}
                  off={short}
                  autofocus={i === 0}
                  onClick={() => game.buyPerk(p.id)}
                  label={`Buy ${p.name} for ${cost} markers${short ? ', not enough markers' : ''}`}
                >
                  {short ? 'Needs' : 'Buy:'} <span class="nowrap">{cost} markers</span>
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </Screen>
  );
}
