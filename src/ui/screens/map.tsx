import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { context, plain, tell, unread } from '../../codex';
import { ACES, lawById, lawChoices, markedDoors, reachable } from '../../run/run';
import { bossFor } from '../../sim/bosses';
import { TUNING } from '../../sim/config';
import { DOOR } from '../../sim/enemyConfig';
import { objectiveFor, type Objective } from '../../sim/director';
import { ENEMY_INFO } from '../../sim/enemies';
import type { MapNode, NodeKind, RunState } from '../../shared/types';
import { useUi } from '../context';
import { codexOpener, describes, Say } from '../describe';
import { doorSighted, worthShowing } from '../disclose';
import { Cut } from '../glyphs';
import { Tip } from '../hints/screen';
import { Intro } from '../intro';
import { useHintMode } from '../hints/prefs';
import { Icon, NodeIcon } from '../icons';
import { Button, HpPips, Modal, Screen, Stat, useMoreBelow, ViceBar } from '../widgets';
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
  hold: ['Hold', 'Stand in the light until its count ends. Time does not stop in the light.'],
  hunt: ['Hunt', 'Kill the croupier under the gold arrow to win.'],
  debt: ['Survive', 'Stay alive until the count runs out.'],
};
/** The Codex entry each objective is explained by. */
const GOAL_TERM: Record<Objective, string> = { hold: 'hold', hunt: 'hunt', debt: 'debt-room' };
/** What the ordinary fight behind a marked door pays. */
const ordinary = (kind: NodeKind): string => (kind === 'elite' ? 'Gives a vice and gold.' : 'Gives gold and one reward.');

/** An act’s Ace is won once. A second marked door in the act still opens, for the rest of what it pays. */
const holds = (run: RunState): boolean => run.aces.includes(run.act);
const GOLD = DOOR.gold === 2 ? 'double' : `${DOOR.gold} times the`;

/** What a marked door is, in the words used wherever one is offered. */
const doorText = (held: boolean): string =>
  'Staff from higher up the House: faster, quicker to strike, more of them, and a marked elite leads every wave. ' +
  (held ? `Win it for a vice of your choice and ${GOLD} gold. No Ace: you already hold this act’s. ` : `Win it for a vice of your choice, ${GOLD} gold and this act’s Ace. `) +
  'It is far above the usual fight: leave it until this act feels easy.';

/** Real milliseconds: the longest the two halves of a double click are usually apart. */
const DOUBLE_PRESS = 500;

/** Asked when a room with a marked door in reach is pressed: the newcomer cannot know the A is a second way in. */
export function DoorModal({ node }: { node: number }) {
  const { game, close, closeAll } = useUi();
  const run = game.run.value;
  const n = run?.map.nodes.find((o) => o.id === node);
  // The marked door's choice can open under the pointer: a double click on the room must not walk through it.
  const opened = useRef(performance.now());
  if (!run || !n) return null;
  const goal = objectiveFor(run, n);
  const held = holds(run);
  const go = (marked: boolean): void => { closeAll(); game.chooseNode(node, marked); };
  return (
    <Modal title="Which fight?" class="list confirm door-ask">
      <p>This room has two ways in. The ordinary fight is still here.</p>
      <button type="button" class="sheet choice" data-autofocus onClick={() => go(false)}>
        <strong>Ordinary fight</strong>
        <span>{ordinary(n.kind)}{held ? '' : ' No Ace.'}{goal ? ` ${OBJECTIVES[goal][1]}` : ''}</span>
      </button>
      <button type="button" class="sheet choice marked" data-door-go onClick={() => { if (performance.now() - opened.current > DOUBLE_PRESS) go(true); }}>
        <strong><i class="ace-token" aria-hidden="true">A</i> Marked door (much harder)</strong>
        <span>A second, harder way into the same room. {held ? `Gives a vice of your choice and ${GOLD} gold. No Ace: you already hold this act’s.` : `Gives this act’s Ace, a vice of your choice and ${GOLD} gold.`}</span>
      </button>
      <Button onClick={close}>Cancel</Button>
    </Modal>
  );
}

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
  const known = context(game.meta.value, run);
  const scroller = useRef<HTMLDivElement>(null);

  // Opens on the rooms in reach, and comes back to them when the frame changes size, as when a phone is turned.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const look = (): void => {
      el.toggleAttribute('data-above', el.scrollTop > 4);
      el.toggleAttribute('data-below', el.scrollHeight - el.scrollTop - el.clientHeight > 4);
    };
    const centre = (): void => { el.querySelector('.node.open')?.scrollIntoView({ block: 'center' }); look(); };
    centre();
    const seen = new ResizeObserver(centre);
    seen.observe(el);
    el.addEventListener('scroll', look, { passive: true });
    return () => { seen.disconnect(); el.removeEventListener('scroll', look); };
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
          // The one room where the game's first rule is turned round says so on the map itself.
          const tag = goal && <em aria-hidden="true">{OBJECTIVES[goal][0]}{goal === 'hold' && <small>time runs</small>}</em>;
          // Spoken labels: where it is as well as what it is, so no two doors read alike.
          const across = nodes.filter((o) => o.row === n.row).length;
          const where = `row ${n.row + 1} of ${rows}${across > 1 ? `, ${n.col + 1} of ${across} from the left` : ''}`;
          const spoken = n.kind === 'boss' || goal ? `${name.replace(/\.$/, '')}, ${where}` : `${name}, ${where}. ${KINDS[n.kind][1]}`;
          const style = { left: `${p.x}%`, top: `${p.y}%` };
          const door = marked.has(n.id) && !visited.has(n.id) && (
            <button
              key={`door-${n.id}`} type="button" class={`marked-door${can ? ' open' : ''}`} style={style} data-door={n.id} aria-disabled={!can}
              aria-label={`Marked door, ${where}. Harder ${KINDS[n.kind][0].toLowerCase()} for ${holds(run) ? 'better pay' : 'this act’s Ace'}${can ? '' : '. Out of reach'}`}
              {...describes(<><strong>Marked door</strong><p>A second, harder way into this room. The ordinary fight is still there. {holds(run) ? 'You already hold this act’s Ace: it pays a vice of your choice and more gold.' : 'Prize: this act’s Ace.'}{can ? '' : ' Out of reach from here.'}</p></>)}
              onClick={() => { if (can) show({ id: 'confirm', title: 'Marked door', text: doorText(holds(run)), yes: 'Open it', onYes: () => game.chooseNode(n.id, true) }); }}
            >
              A
            </button>
          );
          const asks = marked.has(n.id) && !visited.has(n.id);
          // What the room is, for a mouse or a tap that only wants to know.
          const terms = [n.kind, ...(goal ? [GOAL_TERM[goal]] : [])];
          const note = (
            <>
              <strong>{n.kind === 'boss' ? name : KINDS[n.kind][0]}</strong>
              <p>{n.kind === 'elite' ? 'Harder. Winning gives a vice. ' : ''}{plain(tell(n.kind, known)?.short ?? KINDS[n.kind][1])}</p>
              {goal && <p><b>{OBJECTIVES[goal][0]}.</b> {OBJECTIVES[goal][1]}</p>}
              {asks && <p>The red A is a second, harder way into this room, for {holds(run) ? 'better pay' : 'an Ace'}. The ordinary fight is still here.</p>}
              {!can && !visited.has(n.id) && <p><em>Not in reach yet.</em></p>}
            </>
          );
          // A tap on a lit room goes in; only a long press asks, so its note must not open on the tap.
          const { onPointerUp: _, ...hover } = describes(note);
          // The other rooms take no focus, so they answer a mouse and a finger only, and are no stop for keys or a pad.
          const { 'data-describes': _d, onFocus: _f, onBlur: _b, ...asked } = describes(note);
          const room = can ? (
            <button
              key={n.id} type="button" class={cls} style={style} data-node={n.id} data-autofocus aria-label={`Go to ${spoken}`} {...hover}
              onClick={() => (asks ? show({ id: 'door', node: n.id }) : game.chooseNode(n.id))}
            >
              <NodeIcon kind={n.kind} />
              {terms.map((t) => <i key={t} hidden data-term={t} />)}
              {tag}
            </button>
          ) : (
            <span key={n.id} class={cls} style={style} role="img" aria-label={here ? `You are here: ${spoken}` : spoken} {...asked}>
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

/** Its own component, so that the mark for more below is set up whenever the panel is drawn. */
function Notes({ children }: { children: ComponentChildren }) {
  return <div class="notes" ref={useMoreBelow()}>{children}</div>;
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
  // Until one has been within reach, a first run is not shown doors it can do nothing about.
  const showDoors = worthShowing(meta, learned, 'aces', run.aces.length > 0 || doorSighted(run, doors));
  const showBlood = worthShowing(meta, learned, 'blood', run.blood > 0);
  const showVices = worthShowing(meta, learned, 'vices', run.vices.length > 0);
  const showAces = !run.beyond && showDoors;
  // Every word written on this map, explained where all three kinds of player can read it.
  const goals = (Object.keys(OBJECTIVES) as Objective[])
    .filter((kind) => run.map.nodes.some((n) => !run.visited.includes(n.id) && objectiveFor(run, n) === kind));
  const fresh = unread(meta).length;
  // What three Aces open is said only to someone who has found out.
  const stairsKnown = !!tell('stairs', context(meta, run));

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
          <HpPips hp={run.hp} max={run.maxHp} term="health" />
          <Stat icon="coin" value={run.gold} label="gold" term="gold" />
          {showBlood && (
            <div class="blood-line" data-term="blood">
              <span><Say text="[blood|Blood]" /> {run.blood}/{perHeal}</span>
              <i><b style={{ width: `${Math.min(100, (run.blood / perHeal) * 100)}%` }} /></i>
            </div>
          )}
        </div>
        {showVices && (
          <div class="dossier-vices">
            <h2><Say text="[vice|Vices]" /> {run.vices.length}/{run.viceSlots}</h2>
            <ViceBar run={run} movable />
          </div>
        )}
        {/* What needs reading gives way and scrolls; what needs pressing never moves off the panel. */}
        <Notes>
          <Tip at="map" />
          {showBlood && run.blood > 0 && <Intro id="blood" />}
          {showVices && run.vices.length > 0 && <Intro id="vices" />}
          {showAces && (
            <div class="aces" role="group" aria-label={`Aces held: ${run.aces.length} of ${ACES}`}>
              <p>
                <b><Say text="[ace-prize|Aces]" /> {run.aces.length} of {ACES}.</b> {run.weekly ? `${holds(run) ? 'This act’s Ace is yours.' : 'Optional: one an act.'} The weekly table has no stairs.`
                  : run.aces.length >= ACES ? 'Beat the House and the stairs go up.'
                  : holds(run) ? 'This act’s Ace is yours.' : stairsKnown ? 'All three open the stairs.' : 'Optional: one an act.'}
              </p>
              {/* With a door in reach the plain fact comes first: its room has the ordinary fight too. */}
              {run.aces.length < ACES && (inReach ? <p class="door-line">Red A: a second, harder way into that room.{holds(run) ? ' No second Ace there.' : ''} The ordinary fight is still there.</p> : <Intro id="aces" />)}
            </div>
          )}
          {run.laws.length > 0 && <LawList run={run} />}
          {goals.length > 0 && (
            <ul class="objective-key" aria-label="Fights with a catch">
              {goals.map((kind) => <li key={kind} data-term={GOAL_TERM[kind]}><b class="term" data-term={GOAL_TERM[kind]}>{OBJECTIVES[kind][0]}</b> {OBJECTIVES[kind][1]}</li>)}
            </ul>
          )}
        </Notes>
        <div class="dossier-actions">
          <Button class="deck-button" onClick={() => open({ id: 'deck' })}><Icon name="cards" /> Deck: {run.deck.length}</Button>
          {codexOpener.value && (
            <Button class="codex-door" label={fresh ? `Codex, ${fresh} new` : 'Codex'} onClick={() => codexOpener.value?.()}>
              Codex{fresh > 0 && <b class="codex-count">{fresh}<i> new</i></b>}
            </Button>
          )}
          <Button class="menu-button" onClick={() => open({ id: 'menu' })}><Icon name="gear" /> Menu</Button>
        </div>
      </aside>
      <Board run={run} marked={new Set(showDoors ? doors : [])} />
      <ul class="legend" aria-label="Map legend">
        {(Object.keys(KINDS) as NodeKind[]).map((k) => (
          <li key={k} class={`k-${k}`} data-term={k}>
            <NodeIcon kind={k} />
            <b>{KINDS[k][0]}</b>
            <span>{k === 'boss' && run.beyond ? 'Ends the floor' : k === 'elite' && coached ? 'Harder. Better prize' : KINDS[k][1]}</span>
          </li>
        ))}
        {showDoors && !run.beyond && doors.length > 0 && (
          <li class="k-door" data-term="marked-door"><i aria-hidden="true">A</i><b>Marked door</b><span>{holds(run) ? 'Much harder. Pays better' : 'Much harder. Pays an Ace'}</span></li>
        )}
      </ul>
    </Screen>
  );
}
