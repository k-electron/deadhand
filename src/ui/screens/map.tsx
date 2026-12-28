import { useLayoutEffect, useRef } from 'preact/hooks';
import { reachable } from '../../run/run';
import { bossFor } from '../../sim/bosses';
import { TUNING } from '../../sim/config';
import { objectiveFor, type Objective } from '../../sim/director';
import { ENEMY_INFO } from '../../sim/enemies';
import type { MapNode, NodeKind, RunState } from '../../shared/types';
import { useUi } from '../context';
import { Cut } from '../glyphs';
import { Icon, NodeIcon } from '../icons';
import { Button, HpPips, Screen, Stat, ViceBar } from '../widgets';

const KINDS: Record<NodeKind, [string, string]> = {
  fight: ['Fight', 'Gold and a reward'],
  elite: ['Elite', 'Harder. Gives a vice'],
  shop: ['Shop', 'Spend gold'],
  rest: ['Rest', 'Heal or fix a card'],
  event: ['Event', 'A choice with a price'],
  treasure: ['Treasure', 'A free reward'],
  boss: ['Boss', 'Ends the act'],
};
/** What a fight can ask besides winning it: the word on the map, and what it means. */
const OBJECTIVES: Record<Objective, [string, string]> = {
  hold: ['Hold', 'Stand in the spotlight until its count runs out.'],
  hunt: ['Hunt', 'Kill the marked croupier and the fight is won.'],
  debt: ['Debt', 'Stay alive until the count runs out.'],
};

/** Percent coordinates inside the board: row 0 at the bottom, the boss on top. */
function layout(nodes: MapNode[], rows: number): Map<number, { x: number; y: number }> {
  const width = new Map<number, number>();
  for (const n of nodes) width.set(n.row, (width.get(n.row) ?? 0) + 1);
  return new Map(nodes.map((n) => {
    const count = width.get(n.row)!;
    // A fixed wobble per node keeps the graph from looking like a spreadsheet.
    const wobble = count > 1 ? ((n.id * 37) % 7) - 3 : 0;
    return [n.id, { x: ((n.col + 0.5) / count) * 100 + wobble, y: 100 - ((n.row + 0.5) / rows) * 100 }];
  }));
}

function Board({ run }: { run: RunState }) {
  const { game } = useUi();
  const { nodes, rows } = run.map;
  const at = layout(nodes, rows);
  const open = new Set(reachable(run));
  const visited = new Set(run.visited);
  const scroller = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    scroller.current?.querySelector('.node.open')?.scrollIntoView({ block: 'center' });
  }, [run.nodeId, run.act]);

  return (
    <div class="board-scroll" ref={scroller}>
      <div class="board">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {nodes.flatMap((n) => n.next.map((to) => {
            const a = at.get(n.id)!;
            const b = at.get(to)!;
            const walked = visited.has(n.id) && visited.has(to);
            const next = n.id === run.nodeId && open.has(to);
            const mid = (a.y + b.y) / 2;
            return <path key={`${n.id}-${to}`} class={walked ? 'walked' : next ? 'next' : ''} d={`M${a.x} ${a.y}C${a.x} ${mid} ${b.x} ${mid} ${b.x} ${b.y}`} />;
          }))}
        </svg>
        {nodes.map((n) => {
          const p = at.get(n.id)!;
          const here = n.id === run.nodeId;
          const can = open.has(n.id);
          const cls = `node k-${n.kind}${can ? ' open' : ''}${here ? ' here' : ''}${visited.has(n.id) ? ' done' : ''}`;
          const goal = visited.has(n.id) ? null : objectiveFor(run, n);
          const name = n.kind === 'boss' ? `Boss: ${ENEMY_INFO[bossFor(run)].name}`
            : goal ? `${KINDS[n.kind][0]}. ${OBJECTIVES[goal][0]}: ${OBJECTIVES[goal][1]}` : KINDS[n.kind][0];
          const tag = goal && <em aria-hidden="true">{OBJECTIVES[goal][0]}</em>;
          const style = { left: `${p.x}%`, top: `${p.y}%` };
          return can ? (
            <button key={n.id} type="button" class={cls} style={style} data-node={n.id} data-autofocus aria-label={`Go to ${name}`} title={name} onClick={() => game.chooseNode(n.id)}>
              <NodeIcon kind={n.kind} />
              {tag}
            </button>
          ) : (
            <span key={n.id} class={cls} style={style} role="img" aria-label={here ? `You are here: ${name}` : name} title={name}>
              <NodeIcon kind={n.kind} />
              {tag}
              {here && <b aria-hidden="true">You</b>}
            </span>
          );
        })}
      </div>
    </div>
  );
}

export function MapScreen() {
  const { game, open } = useUi();
  void game.rev.value;
  const run = game.run.value;
  if (!run) return null;
  const perHeal = TUNING.blood.perHeal;
  // Every word written on this map, explained where all three kinds of player can read it.
  const goals = (Object.keys(OBJECTIVES) as Objective[])
    .filter((kind) => run.map.nodes.some((n) => !run.visited.includes(n.id) && objectiveFor(run, n) === kind));

  return (
    <Screen name="map">
      <aside class="sheet dossier" aria-label="Your run">
        <header>
          <h1><Cut text={`Act ${run.act}`} /></h1>
          <p>
            {run.nodeId !== null ? '' : run.act === 1 ? 'Pick a lit room. ' : 'A new table. '}
            {ENEMY_INFO[bossFor(run)].name} waits at the top.
          </p>
        </header>
        {goals.length > 0 && (
          <ul class="objective-key" aria-label="Fights with a catch">
            {goals.map((kind) => <li key={kind}><b>{OBJECTIVES[kind][0]}</b> {OBJECTIVES[kind][1]}</li>)}
          </ul>
        )}
        <div class="vitals">
          <HpPips hp={run.hp} max={run.maxHp} />
          <div class="blood-line">
            <span>Blood {run.blood}/{perHeal}</span>
            <i><b style={{ width: `${Math.min(100, (run.blood / perHeal) * 100)}%` }} /></i>
          </div>
        </div>
        <Stat icon="coin" value={run.gold} label="gold" />
        <Button class="deck-button" onClick={() => open({ id: 'deck' })}><Icon name="cards" /> Deck: {run.deck.length}</Button>
        <div class="dossier-vices">
          <h2>Vices {run.vices.length}/{run.viceSlots}</h2>
          <ViceBar run={run} drop="down" />
        </div>
        <Button class="menu-button" onClick={() => open({ id: 'menu' })}><Icon name="gear" /> Menu</Button>
      </aside>
      <Board run={run} />
      <ul class="legend" aria-label="Map legend">
        {(Object.keys(KINDS) as NodeKind[]).map((k) => (
          <li key={k} class={`k-${k}`}>
            <NodeIcon kind={k} />
            <b>{KINDS[k][0]}</b>
            <span>{KINDS[k][1]}</span>
          </li>
        ))}
      </ul>
    </Screen>
  );
}
