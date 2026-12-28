// The two restored rooms. Both are one choice from a short list, kept until you change it.
import { DRINKS, GRIPS, served, stocked, type Pour } from '../../run/bar';
import { contractFor } from '../../run/contracts';
import { useColumns } from '../columns';
import { useUi } from '../context';
import { Say } from '../describe';
import { Cut } from '../glyphs';
import { Screen } from '../widgets';
import { Says } from './parlour';

function Choices({ label, list, chosen, how, none, onPick }: {
  label: string; list: readonly Pour[]; chosen: string | null; how(p: Pour): string | null; none: string; onPick(id: string | null): void;
}) {
  const { game } = useUi();
  const grid = useColumns<HTMLUListElement>();
  const row = (id: string | null, name: string, up: string, down: string, lock: string | null) => (
    <li key={id ?? 'none'}>
      <button
        type="button"
        class={`sheet pour${chosen === id ? ' on' : ''}${lock ? ' locked' : ''}`}
        aria-pressed={chosen === id}
        aria-disabled={lock ? true : undefined}
        data-autofocus={chosen === id || undefined}
        onClick={() => {
          if (lock) { game.uiSound('deny'); return; }
          game.uiSound('card');
          onPick(id);
        }}
      >
        <h2><Cut text={name} /></h2>
        {lock ? <p><b>Not stocked.</b> <span><Say text={lock} /></span></p> : (
          <p>{up && <span class="up"><Say text={up} /></span>}{down && <span class="down"><Say text={down} /></span>}</p>
        )}
      </button>
    </li>
  );
  return (
    <ul class="pour-grid" aria-label={label} ref={grid}>
      {row(null, none, '', '', null)}
      {list.map((p) => row(p.id, p.name, p.up, p.down, how(p)))}
    </ul>
  );
}

export function Bar() {
  const { game } = useUi();
  const meta = game.meta.value;
  return (
    <Screen name="bar" title="The Bar" sub={<Say text="Poured at the start of every [run] until you change it. Not on [daily] runs." />} onBack={() => game.goto('parlour')}>
      <Says who="mags" />
      <Choices
        label="Drinks" list={DRINKS} chosen={served(meta).drink?.id ?? null} none="No drink"
        how={(p) => (stocked(meta, p) ? null : `[contracts|Contract]: ${contractFor(`drink:${p.id}`)!.marked}`)}
        onPick={(id) => game.pour(id)}
      />
    </Screen>
  );
}

export function Gunsmith() {
  const { game } = useUi();
  const meta = game.meta.value;
  return (
    <Screen name="gunsmith" title="Gunsmith" sub={<Say text="Fitted to whichever [sidearm] you carry. Not on [daily] runs." />} onBack={() => game.goto('parlour')}>
      <Says who="ott" />
      <Choices
        label="Grips" list={GRIPS} chosen={served(meta).grip?.id ?? null} none="Stock grip"
        how={() => null} onPick={(id) => game.fitGrip(id)}
      />
    </Screen>
  );
}
