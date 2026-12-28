// The Codex: what every word means, filling in as things are met. It lies over whatever screen it was opened from,
// one layer to a page (front, topic, entry), so going back finds each page, and the game, as it was left.
import { useEffect, useState } from 'preact/hooks';
import { context, GROUPS, plain, sections, tell, unread, type Group } from '../../codex';
import { characterById } from '../../run/characters';
import { HISTORY_KEPT } from '../../run/save';
import { sidearmById } from '../../run/sidearms';
import { viceById } from '../../run/vices';
import { HAND_SPECS } from '../../sim/hands';
import type { HandType } from '../../shared/types';
import { runHeadline } from '../cause';
import { closeCodex, openCodex } from '../codex/door';
import { blanks, parts, sample, search, type CodexView, type Known } from '../codex/model';
import { Cards, HAND_OF, Picture } from '../codex/pictures';
import { useColumns } from '../columns';
import { useUi } from '../context';
import { Say } from '../describe';
import { Button, Screen } from '../widgets';
import '../codex/codex.css';

/** Each topic's picture is of something anybody may see. */
const TOPIC_PICTURE: Record<Group, string> = {
  start: 'time', cards: 'hand', damage: 'chips', hands: 'pair', suits: 'spades', health: 'health', vices: 'vice',
  map: 'fight', floor: 'warning', enemies: 'staff', people: 'gun:peacemaker', between: 'run', upstairs: 'act',
};

function useCodex() {
  const { game } = useUi();
  void game.rev.value;
  return context(game.meta.value, game.run.value);
}

/** One entry in a list: enough to answer the question without opening it. */
function Row({ row, fresh, first }: { row: Known; fresh: boolean; first?: boolean }) {
  const ui = useUi();
  const hand = HAND_OF[row.id];
  return (
    <li>
      <button type="button" class={`sheet codex-row${hand ? ' of-cards' : ''}`} data-entry={row.id} data-autofocus={first || undefined} onClick={() => openCodex(ui, row.id)}>
        {hand ? <Cards hand={hand} /> : <Picture id={row.id} />}
        <span class="codex-row-name">{row.name}{fresh && <em class="codex-new">New</em>}</span>
        <span class="codex-row-short">{plain(row.short)}</span>
      </button>
    </li>
  );
}

function List({ rows, fresh, first }: { rows: readonly Known[]; fresh: ReadonlySet<string>; first?: boolean }) {
  const grid = useColumns<HTMLUListElement>();
  return (
    <ul class="codex-list" ref={grid}>
      {rows.map((row, i) => <Row key={row.id} row={row} fresh={fresh.has(row.id)} first={!!first && i === 0} />)}
    </ul>
  );
}

function Topics() {
  const ui = useUi();
  const { game } = ui;
  const c = useCodex();
  const fresh = new Set(unread(c.meta));
  const grid = useColumns<HTMLUListElement>();
  const go = (view: CodexView) => (): void => ui.open({ id: 'codex', view });
  const runs = game.meta.value.history.length;
  return (
    <ul class="codex-topics" ref={grid}>
      {sections(c).map((s, i) => {
        const n = s.rows.filter((r) => r.state === 'known' && fresh.has(r.id)).length;
        return (
          <li key={s.group}>
            <button type="button" class="sheet codex-topic" data-topic={s.group} data-autofocus={i === 0 || undefined} onClick={go({ k: 'section', group: s.group })}>
              <Picture id={TOPIC_PICTURE[s.group]} />
              <b>{s.title}</b>
              <small>{sample(s)}</small>
              {n > 0 && <em class="codex-new">{n} new</em>}
            </button>
          </li>
        );
      })}
      <li>
        <button type="button" class="sheet codex-topic" data-topic="runs" onClick={go({ k: 'runs' })}>
          <Picture id="run" />
          <b>Your past runs</b>
          <small>{runs ? `${runs} kept` : 'None finished yet'}</small>
        </button>
      </li>
    </ul>
  );
}

function Front() {
  const ui = useUi();
  const c = useCodex();
  const [query, setQuery] = useState('');
  const asked = query.trim().length >= 2;
  const found = asked ? search(c, query) : [];
  return (
    <>
      <label class="codex-find">
        <span>Find a word</span>
        <input
          type="search" value={query} autocomplete="off" autocapitalize="off" spellcheck={false} enterKeyHint="search"
          onInput={(e) => setQuery(e.currentTarget.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && found[0]) openCodex(ui, found[0].id); }}
        />
      </label>
      {!asked ? <Topics />
        : found.length ? <List rows={found} fresh={new Set(unread(c.meta))} />
          : <p class="note" role="status">No entry has that word yet. Some turn up as you play.</p>}
    </>
  );
}

/** What was new when a page was opened keeps its mark while the page is up; the door's count drops at once. */
function useReading(ids: readonly string[]): ReadonlySet<string> {
  const { game } = useUi();
  const [fresh] = useState(() => new Set(unread(game.meta.peek())));
  useEffect(() => { game.readCodex(ids); }, [game, ids.join()]);
  return fresh;
}

function Topic({ group }: { group: Group }) {
  const c = useCodex();
  const section = sections(c).find((s) => s.group === group);
  const under = section ? parts(section) : [];
  const fresh = useReading(under.flatMap((p) => p.rows.map((r) => r.id)));
  const unmet = section ? blanks(section) : [];
  const grid = useColumns<HTMLUListElement>();
  return (
    <>
      {under.map((p, i) => (
        <section key={p.heading ?? ''} class="codex-part">
          {p.heading && <h2>{p.heading}</h2>}
          <List rows={p.rows} fresh={fresh} first={i === 0} />
        </section>
      ))}
      {unmet.length > 0 && (
        <section class="codex-part">
          <h2>Not met yet</h2>
          <ul class="codex-list" ref={grid}>
            {unmet.map((line) => (
              <li key={line} class="codex-blank" tabIndex={0}>
                <span class="codex-pic" aria-hidden="true">?</span>
                <span class="codex-row-name">Something not met yet</span>
                <span class="codex-row-short">{line}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/** A hand's arithmetic, kept behind a button: what it does comes first, in words. */
function Numbers({ hand, long }: { hand: HandType; long: string }) {
  const { game } = useUi();
  const [open, setOpen] = useState(false);
  const spec = HAND_SPECS[hand];
  const level = game.run.value?.handLevels[hand] ?? 1;
  return (
    <div class="codex-numbers">
      <button type="button" class="btn quiet" aria-expanded={open} onClick={() => { game.uiSound('click'); setOpen(!open); }}>
        {open ? 'Hide the numbers' : 'Show the numbers'}
      </button>
      {open && (
        <>
          <p class="codex-score">
            <span class="codex-box chips">{spec.chips + (level - 1) * spec.levelChips}</span> chips ×
            <span class="codex-box mult">{spec.mult + (level - 1) * spec.levelMult}</span> mult
          </p>
          <p><Say text={long} quiet /></p>
        </>
      )}
    </div>
  );
}

function Entry({ id, direct }: { id: string; direct: boolean }) {
  const ui = useUi();
  const c = useCodex();
  const told = tell(id, c);
  useReading(told ? [id] : []);
  if (!told) return <p class="note">That has not turned up yet.</p>;
  const hand = HAND_OF[id];
  const vice = id.startsWith('vice:') ? viceById(id.slice(5)) : undefined;
  return (
    <>
      <article class="sheet codex-entry" data-entry={id}>
        <header>
          {!hand && <Picture id={id} />}
          <div>
            <h2>{told.name}</h2>
            {vice && <p class="codex-kind">{vice.rarity} vice</p>}
          </div>
        </header>
        {hand && <Cards hand={hand} />}
        <p class="codex-short"><Say text={told.short} quiet /></p>
        {told.long && !hand && <p><Say text={told.long} quiet /></p>}
        {hand && told.long && <Numbers hand={hand} long={told.long} />}
        {told.see.length > 0 && (
          <nav class="codex-see" aria-label="Related entries">
            <h3>Related</h3>
            {told.see.map((other) => (
              <Button key={other.id} kind="quiet" onClick={() => openCodex(ui, other.id)}>{other.name}</Button>
            ))}
          </nav>
        )}
      </article>
      {direct && (
        <Button class="codex-up" onClick={() => ui.open({ id: 'codex', view: { k: 'section', group: told.group } })}>
          All of: {GROUPS[told.group]}
        </Button>
      )}
    </>
  );
}

function Runs() {
  const { game } = useUi();
  const history = game.meta.value.history;
  const grid = useColumns<HTMLOListElement>();
  if (!history.length) return <p class="note">Your next run will be the first kept here. The last {HISTORY_KEPT} are kept.</p>;
  return (
    <ol class="run-log" ref={grid}>
      {history.map((r, i) => (
        <li key={i} tabIndex={0} data-autofocus={i === 0 || undefined}>
          <b>{runHeadline(r)}</b>
          <span>{characterById(r.character).name}, {sidearmById(r.sidearm).name}{r.stake ? `, stake ${r.stake}` : ''}{r.daily ? ', daily' : ''}{r.weekly ? ', weekly' : ''}{r.beyond ? `, ${r.beyond} rooms past the House` : ''}.</span>
          <span>Act {r.act}, {r.rooms} {r.rooms === 1 ? 'room' : 'rooms'}. Best hit {r.bestHit}. Seed {r.seed}</span>
        </li>
      ))}
    </ol>
  );
}

export function Codex({ view = { k: 'home' } }: { view?: CodexView }) {
  const ui = useUi();
  const { game } = ui;
  const c = useCodex();
  const open = ui.overlays.value.filter((o) => o.id === 'codex');
  const laid = open.length > 0;
  // A number typed here must not reach the screen underneath: the reward screen takes a prize on 1, 2 or 3.
  useEffect(() => {
    if (!laid) return;
    const hold = (e: KeyboardEvent): void => { if (/^[0-9]$/.test(e.key)) e.stopPropagation(); };
    window.addEventListener('keydown', hold, true);
    return () => window.removeEventListener('keydown', hold, true);
  }, [laid]);
  const sub = view.k === 'section' ? GROUPS[view.group]
    : view.k === 'runs' ? 'Your past runs'
      : view.k === 'entry' ? GROUPS[tell(view.id, c)?.group ?? 'start']
        : 'What words and things mean. More fills in as you play.';
  return (
    <Screen
      name={`codex codex-at-${view.k}`}
      title="Codex"
      sub={sub}
      // The game's own route has nothing under it, so from there Back goes to the Parlour.
      onBack={laid ? () => ui.close() : () => game.goto('parlour')}
      aside={open.length > 1 ? <Button kind="quiet" class="codex-close" onClick={() => closeCodex(ui)}>Close</Button> : undefined}
    >
      {view.k === 'home' ? <Front />
        : view.k === 'section' ? <Topic group={view.group} />
          : view.k === 'entry' ? <Entry key={view.id} id={view.id} direct={open.length === 1} />
            : <Runs />}
    </Screen>
  );
}
