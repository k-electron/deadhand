import { useLayoutEffect, useRef } from 'preact/hooks';
import { ACES, lawById, lawChoices, markedDoors, reachable } from '../../run/run';
import { bossFor } from '../../sim/bosses';
import { TUNING } from '../../sim/config';
import { objectiveFor, type Objective } from '../../sim/director';
import { ENEMY_INFO } from '../../sim/enemies';
import type { MapNode, NodeKind, RunState } from '../../shared/types';
import { useUi } from '../context';
import { worthShowing } from '../disclose';
import { Cut } from '../glyphs';
import { Tip } from '../hints/screen';
import { Intro } from '../intro';
import { useHintMode } from '../hints/prefs';
import { Icon, NodeIcon } from '../icons';
import { Button, HpPips, Screen, Stat, ViceBar } from '../widgets';
import './late.css';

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

/** What a marked door is, in the words used wherever one is offered. */
const DOOR_TEXT = 'Staff from higher up the House: faster, quicker to strike, more of them, and a marked elite leads every wave. ' +
  'Win it for a vice of your choice, double gold and this act’s Ace. It is far above the usual fight: leave it until this act feels easy. ' +
  'Press the room itself to take the ordinary table instead.';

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

function Board({ run, marked }: { run: RunState; marked: ReadonlySet<number> }) {
  const { game, open: show } = useUi();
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
          // Spoken labels: where it is as well as what it is, so no two doors read alike.
          const across = nodes.filter((o) => o.row === n.row).length;
          const where = `row ${n.row + 1} of ${rows}${across > 1 ? `, ${n.col + 1} of ${across} from the left` : ''}`;
          const spoken = n.kind === 'boss' || goal ? `${name.replace(/\.$/, '')}, ${where}` : `${name}, ${where}. ${KINDS[n.kind][1]}`;
          const style = { left: `${p.x}%`, top: `${p.y}%` };
          const door = marked.has(n.id) && !visited.has(n.id) && (
            <button
              key={`door-${n.id}`} type="button" class={`marked-door${can ? ' open' : ''}`} style={style} data-door={n.id} aria-disabled={!can}
              aria-label={`Marked door, ${where}. Harder ${KINDS[n.kind][0].toLowerCase()} for this act’s Ace${can ? '' : '. Out of reach'}`} title="Marked door"
              onClick={() => { if (can) show({ id: 'confirm', title: 'Marked door', text: DOOR_TEXT, yes: 'Open it', onYes: () => game.chooseNode(n.id, true) }); }}
            >
              A
            </button>
          );
          const room = can ? (
            <button key={n.id} type="button" class={cls} style={style} data-node={n.id} data-autofocus aria-label={`Go to ${spoken}`} title={name} onClick={() => game.chooseNode(n.id)}>
              <NodeIcon kind={n.kind} />
              {tag}
            </button>
          ) : (
            <span key={n.id} class={cls} style={style} role="img" aria-label={here ? `You are here: ${spoken}` : spoken} title={name}>
              <NodeIcon kind={n.kind} />
              {tag}
              {here && <b aria-hidden="true">You</b>}
            </span>
          );
          return door ? [room, door] : room;
        })}
      </div>
    </div>
  );
}

/** After the House, before anything else: go on, or keep what you have. */
function Stairs({ run }: { run: RunState }) {
  const { game, open } = useUi();
  const aces = run.aces.length >= ACES;
  const best = game.meta.value.endless[run.character] ?? 0;
  return (
    <Screen name="stairs" title={aces ? 'The stairs' : 'Still seated'} sub="The House is beaten and paid. Nothing from here can take that back.">
      <div class="stairs-ways">
        {aces && (
          <button type="button" class="sheet way" data-autofocus onClick={() => game.climb('upstairs')}>
            <h2><Cut text="Go upstairs" /></h2>
            <p>Three Aces open the fourth floor. A short climb, rested to full, with your deck and vices. The man who built the place is at the top of it.</p>
          </button>
        )}
        <button type="button" class="sheet way" data-autofocus={!aces || undefined} onClick={() => game.climb('endless')}>
          <h2><Cut text="Stay at the table" /></h2>
          <p>Floor after floor with no end but yours. Before each one you take a new House law, and they stack. {best > 0 ? `Your best with this character: ${floors(best)}.` : 'No floor on file yet.'}</p>
        </button>
      </div>
      <div class="foot">
        <Button onClick={() => open({ id: 'confirm', title: 'Walk out', text: 'End the run here. The win is already yours; you cannot come back to this table.', yes: 'Walk out', onYes: () => game.abandonRun() })}>Walk out</Button>
      </div>
    </Screen>
  );
}

const floors = (n: number): string => `${n} ${n === 1 ? 'floor' : 'floors'}`;

/** A law is taken before an endless floor is walked, and stays for the rest of the run. */
function Laws({ run }: { run: RunState }) {
  const { game, open } = useUi();
  return (
    <Screen name="stairs" title={`Floor ${run.beyond!.floor + 1}`} sub={`Take one House law. It stays. ${ENEMY_INFO[bossFor(run)].name} waits at the top.`}>
      <div class="stairs-ways">
        {lawChoices(run).map((law, i) => (
          <button type="button" key={law.id} class="sheet way" data-law={law.id} data-autofocus={i === 0 || undefined} onClick={() => game.chooseLaw(law.id)}>
            <h2><Cut text={law.name} /></h2>
            <p class="cost">{law.cost}</p>
            <p class="gift">{law.gift}</p>
          </button>
        ))}
      </div>
      {run.laws.length > 0 && <LawList run={run} />}
      <div class="foot">
        <Button onClick={() => open({ id: 'deck' })}><Icon name="cards" /> Deck: {run.deck.length}</Button>
        <Button onClick={() => open({ id: 'confirm', title: 'Walk out', text: `Leave the table with ${floors(run.beyond!.floor)} cleared.`, yes: 'Walk out', onYes: () => game.abandonRun() })}>Walk out</Button>
      </div>
    </Screen>
  );
}

function LawList({ run }: { run: RunState }) {
  return (
    <ul class="law-list" aria-label="House laws in force">
      {run.laws.map((id) => { const law = lawById(id)!; return <li key={id}><b>{law.name}</b> {law.cost} {law.gift}</li>; })}
    </ul>
  );
}

export function MapScreen() {
  const { game, open } = useUi();
  void game.rev.value;
  const run = game.run.value;
  // Before the early returns: a hook must run every time.
  const coached = useHintMode() === 'teach';
  if (!run) return null;
  if (run.beyond?.mode === 'stairs') return <Stairs run={run} />;
  if (run.beyond?.choosing) return <Laws run={run} />;
  const perHeal = TUNING.blood.perHeal;
  const meta = game.meta.value;
  const learned = game.learned.value;
  const doors = markedDoors(run);
  const inReach = reachable(run).some((id) => doors.includes(id));
  // Until one is within reach, a first run is not shown doors it can do nothing about.
  const showDoors = worthShowing(meta, learned, 'aces', inReach || run.aces.length > 0 || doors.some((id) => run.visited.includes(id)));
  const showBlood = worthShowing(meta, learned, 'blood', run.blood > 0);
  const showVices = worthShowing(meta, learned, 'vices', run.vices.length > 0);
  const showAces = !run.beyond && showDoors;
  // Every word written on this map, explained where all three kinds of player can read it.
  const goals = (Object.keys(OBJECTIVES) as Objective[])
    .filter((kind) => run.map.nodes.some((n) => !run.visited.includes(n.id) && objectiveFor(run, n) === kind));

  return (
    <Screen name="map">
      <aside class="sheet dossier" aria-label="Your run">
        <header>
          <h1><Cut text={!run.beyond ? `Act ${run.act}` : run.beyond.mode === 'upstairs' ? 'Upstairs' : `Floor ${run.beyond.floor + 1}`} /></h1>
          <p>
            {run.nodeId !== null ? '' : run.act === 1 ? 'Pick a lit room. ' : 'A new table. '}
            {ENEMY_INFO[bossFor(run)].name} waits at the top.
          </p>
        </header>
        <div class="vitals">
          <HpPips hp={run.hp} max={run.maxHp} />
          <Stat icon="coin" value={run.gold} label="gold" />
          {showBlood && (
            <div class="blood-line">
              <span>Blood {run.blood}/{perHeal}</span>
              <i><b style={{ width: `${Math.min(100, (run.blood / perHeal) * 100)}%` }} /></i>
            </div>
          )}
        </div>
        {showVices && (
          <div class="dossier-vices">
            <h2>Vices {run.vices.length}/{run.viceSlots}</h2>
            <ViceBar run={run} />
          </div>
        )}
        {/* What needs reading gives way and scrolls; what needs pressing never moves off the panel. */}
        <div class="notes">
          <Tip at="map" />
          {showBlood && run.blood > 0 && <Intro id="blood" />}
          {showVices && run.vices.length > 0 && <Intro id="vices" />}
          {showAces && (
            <div class="aces" role="group" aria-label={`Aces held: ${run.aces.length} of ${ACES}`}>
              <p>
                <b>Aces {run.aces.length} of {ACES}.</b> {run.aces.length >= ACES ? 'Beat the House and the stairs go up.'
                  : run.aces.includes(run.act) ? 'This act’s Ace is yours.' : coached ? 'Optional: all three open a hidden act.' : 'All three open the stairs.'}
              </p>
              {run.aces.length < ACES && <Intro id="aces" />}
            </div>
          )}
          {run.laws.length > 0 && <LawList run={run} />}
          {goals.length > 0 && (
            <ul class="objective-key" aria-label="Fights with a catch">
              {goals.map((kind) => <li key={kind}><b>{OBJECTIVES[kind][0]}</b> {coached && kind === 'hunt' ? 'Kill the croupier under the gold arrow to win.' : OBJECTIVES[kind][1]}</li>)}
            </ul>
          )}
        </div>
        <div class="dossier-actions">
          <Button class="deck-button" onClick={() => open({ id: 'deck' })}><Icon name="cards" /> Deck: {run.deck.length}</Button>
          <Button class="menu-button" onClick={() => open({ id: 'menu' })}><Icon name="gear" /> Menu</Button>
        </div>
      </aside>
      <Board run={run} marked={new Set(showDoors ? doors : [])} />
      <ul class="legend" aria-label="Map legend">
        {(Object.keys(KINDS) as NodeKind[]).map((k) => (
          <li key={k} class={`k-${k}`}>
            <NodeIcon kind={k} />
            <b>{KINDS[k][0]}</b>
            <span>{k === 'boss' && run.beyond ? 'Ends the floor' : k === 'elite' && coached ? 'Harder. Better prize' : KINDS[k][1]}</span>
          </li>
        ))}
        {showDoors && !run.beyond && doors.length > 0 && (
          <li class="k-door"><i aria-hidden="true">A</i><b>Marked door</b><span>Much harder. Pays an Ace</span></li>
        )}
      </ul>
    </Screen>
  );
}
