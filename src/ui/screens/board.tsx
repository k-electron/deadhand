import { CONTRACTS, isDone, pinned, posted, rewardKind, type Contract } from '../../run/contracts';
import { useColumns } from '../columns';
import { useUi } from '../context';
import { Say } from '../describe';
import { Cut } from '../glyphs';
import { Icon } from '../icons';
import { Button, Screen, Stat } from '../widgets';

/** How far along a contract is, counting what the run in hand has done. */
function useProgress(): (x: Contract) => number {
  const { game } = useUi();
  const meta = game.meta.value;
  void game.rev.value;
  const run = game.screen.value.id === 'combat' || game.screen.value.id === 'map' ? game.run.value : null;
  return (x) => Math.min(x.target, Math.max(meta.progress[x.id] ?? 0, run ? x.value({ meta, run, room: null, end: null }) : 0));
}

/** Contracts counted as the furthest act reached, where "1 of 2" would say nothing. */
const BY_ACT = new Set(['counter', 'cheat', 'potters']);
const howFar = (x: Contract, at: number): string =>
  (BY_ACT.has(x.id) ? `Furthest so far: ${at ? `act ${at}` : 'none'}` : `${at} of ${x.target}`);

function Bar({ x, at }: { x: Contract; at: number }) {
  if (x.target === 1) return <p class="progress-none">Not done yet</p>;
  return (
    <div class="progress" role="progressbar" aria-label={`${x.name} progress`} aria-valuemin={0} aria-valuemax={x.target} aria-valuenow={at} aria-valuetext={howFar(x, at)}>
      <i style={{ transform: `scaleX(${at / x.target})` }} />
      <span>{howFar(x, at)}</span>
    </div>
  );
}

/** The three in view, for the pause menu. */
export function Pinned() {
  const { game } = useUi();
  const progress = useProgress();
  const three = pinned(game.meta.value);
  if (!three.length) return null;
  return (
    <ul class="pinned-mini" aria-label="Pinned contracts">
      {three.map((x) => (
        <li key={x.id}>
          <b>{x.name}</b>
          <span>{x.goal}{x.target > 1 ? ` ${howFar(x, progress(x))}.` : ''}</span>
        </li>
      ))}
      <li class="pinned-note">Unpinned contracts count too.</li>
    </ul>
  );
}

export function Board() {
  const { game } = useUi();
  const meta = game.meta.value;
  const progress = useProgress();
  const three = pinned(meta);
  const up = posted(meta);
  const rest = up.filter((x) => !isDone(meta, x.id) && !three.includes(x));
  const done = CONTRACTS.filter((x) => isDone(meta, x.id));
  const waiting = CONTRACTS.filter((x) => !up.includes(x) && !isDone(meta, x.id)).length;
  const restGrid = useColumns<HTMLUListElement>();
  const doneGrid = useColumns<HTMLUListElement>();

  /** The three in view are filled in for you until you choose; choosing one keeps it there. */
  const pinLabel = (x: Contract, on: boolean): string =>
    (meta.pinned.includes(x.id) ? 'Unpin' : on ? 'Keep here' : 'Pin');

  const card = (x: Contract, on: boolean, first: boolean) => (
    <li key={x.id} class={`sheet contract${on ? ' pinned' : ''}`}>
      <h2><Cut text={x.name} /></h2>
      <p class="goal"><Say text={x.marked} /></p>
      <Bar x={x} at={progress(x)} />
      <p class="prize">
        <Icon name="lock" />
        <span><Say text={`Unlocks ${rewardKind(x)}: ${x.prize}${meta.unlocked.includes(x.reward) ? ' (already yours)' : ''}. +${x.markers} markers.`} /></span>
      </p>
      <Button
        kind="quiet"
        autofocus={first}
        onClick={() => game.pinContract(x.id)}
        label={`${pinLabel(x, on)} ${x.name}`}
      >
        {pinLabel(x, on)}
      </Button>
    </li>
  );

  return (
    <Screen
      name="board"
      title="Contracts"
      sub={<Say text="Optional goals, met just by playing. All of them count, pinned or not. Each pays [markers]." />}
      onBack={() => game.goto('parlour')}
      aside={<Stat icon="star" value={`${done.length}/${CONTRACTS.length}`} label="done" term="contracts" />}
    >
      {three.length > 0 && <ul class="contract-grid pinned-three" aria-label="Pinned">{three.map((x, i) => card(x, true, i === 0))}</ul>}
      {rest.length > 0 && (
        <>
          <h2 class="board-head">Also up</h2>
          <ul class="contract-grid" ref={restGrid}>{rest.map((x) => card(x, false, false))}</ul>
        </>
      )}
      {waiting > 0 && <p class="note">{waiting} more to come. They go up as you play.</p>}
      {done.length > 0 && (
        <>
          <h2 class="board-head">Done</h2>
          <ul class="done-grid" ref={doneGrid}>
            {done.map((x) => <li key={x.id} tabIndex={0}><b>{x.name}</b><span><Say text={`Unlocked ${rewardKind(x)}: ${x.prize}`} quiet /></span></li>)}
          </ul>
        </>
      )}
    </Screen>
  );
}
