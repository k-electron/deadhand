import { useSignal } from '@preact/signals';
import { characterById } from '../../run/characters';
import { contractFor, posted } from '../../run/contracts';
import { HISTORY_KEPT } from '../../run/save';
import { sidearmById } from '../../run/sidearms';
import { VICES } from '../../run/vices';
import { ENEMY_INFO } from '../../sim/enemies';
import { TUNING } from '../../sim/config';
import { biteDamage, HAND_ORDER, HAND_SPECS, HOLE_BITES, hitOf } from '../../sim/hands';
import { playerStats } from '../../run/stats';
import type { Card, HandType, Rank, Suit } from '../../shared/types';
import { CardFace } from '../card';
import { useColumns } from '../columns';
import { useUi } from '../context';
import { Cut } from '../glyphs';
import { Icon, SuitIcon, ViceIcon } from '../icons';
import { Screen } from '../widgets';

const EXAMPLES: Record<HandType, string> = {
  high: 'AS',
  pair: 'KH KS',
  twoPair: 'JC JD 4S 4H',
  three: '9S 9H 9C',
  straight: '5S 6H 7C 8D 9S',
  flush: '2H 6H 9H JH KH',
  fullHouse: 'QS QH QD 3C 3S',
  four: '7S 7H 7C 7D',
  straightFlush: '5C 6C 7C 8C 9C',
  royal: 'TS JS QS KS AS',
  five: 'AS AH AD AC AS',
};
const FACES: Record<string, Rank> = { T: 10, J: 11, Q: 12, K: 13, A: 14 };
const example = (hand: HandType): Card[] =>
  EXAMPLES[hand].split(' ').map((s, id) => ({ id, rank: FACES[s[0]!] ?? (Number(s[0]) as Rank), suit: s[1] as Suit, foil: null }));

const SUIT_HELP: [Suit, string][] = [
  ['S', '+8% crit chance'],
  ['H', '+1 blood; 12 blood heals 1'],
  ['D', '+1 gold'],
  ['C', 'Bigger hits that burn'],
];

function Hands() {
  const { game } = useUi();
  const run = game.run.value;
  const levels = run?.handLevels;
  const damageMult = run ? playerStats(run).damageMult : 1;
  return (
    <>
      <p class="note">(Hand chips + card chips) × mult, then each hit takes its hand’s share of that: the number is what one enemy loses, or less through armour or a shield. A crit multiplies it by {run ? Math.round(playerStats(run).critMult * 10) / 10 : 2}.</p>
      <ul class="suit-help" aria-label="What each scoring suit does">
        {SUIT_HELP.map(([suit, text]) => <li key={suit}><SuitIcon suit={suit} />{text}</li>)}
      </ul>
      <ol class="hand-list">
        {HAND_ORDER.map((hand) => {
          const spec = HAND_SPECS[hand];
          const level = levels?.[hand] ?? 1;
          const chips = spec.chips + (level - 1) * spec.levelChips;
          const mult = spec.mult + (level - 1) * spec.levelMult;
          const share = `${Math.round(spec.share * 100)}%`;
          const hit = hitOf(chips, mult, spec.share, damageMult);
          return (
            <li key={hand} class="sheet hand-row" tabIndex={0}>
              <h2><Cut text={spec.name} /></h2>
              <span class="example" aria-hidden="true">{example(hand).map((c) => <CardFace key={c.id} card={c} />)}</span>
              <span class="score">
                <b class="chips"><Cut text={chips} /></b>
                <Cut text="×" />
                <b class="mult"><Cut text={mult} /></b>
              </span>
              <p>
                {spec.attack}
                <small>
                  Each hit is {share} of chips × mult{damageMult === 1 ? '' : ` × ${Math.round(damageMult * 100) / 100}`}; {spec.hits} {spec.unit}
                  {hand === 'five' ? ` and ${HOLE_BITES} pulls of ${biteDamage(hit)}` : ''}.
                  {hand === 'high' && ` From Act ${TUNING.score.repeatFromAct}, one thrown straight after another High Card deals ${Math.round(TUNING.score.repeatHigh * 100)}%: play something else in between, or hold the Needle.`}
                  {' '}Level {level}: {hit} a hit before cards and vices. Each Trick adds +{spec.levelChips} chips, +{spec.levelMult} mult.
                </small>
              </p>
            </li>
          );
        })}
      </ol>
    </>
  );
}

function Vices() {
  const { game } = useUi();
  const meta = game.meta.value;
  const seen = new Set(meta.seenVices);
  const up = posted(meta);
  /** The contract that still stands between the player and this vice. */
  const lock = (id: string) => (meta.unlocked.includes(`vice:${id}`) ? undefined : contractFor(`vice:${id}`));
  const grid = useColumns<HTMLUListElement>();
  return (
    <>
      <p class="note">
        {VICES.filter((v) => seen.has(v.id)).length} of {VICES.length} seen. A vice appears here once it has been offered to you.
        Some must be earned on the contracts board first.
      </p>
      <ul class="vice-grid" ref={grid}>
        {VICES.map((v) => seen.has(v.id) ? (
          <li key={v.id} class={`sheet entry r-${v.rarity}`} tabIndex={0}>
            <ViceIcon icon={v.icon} rarity={v.rarity} />
            <h2>{v.name}</h2>
            <em>{v.rarity}</em>
            <p>{v.desc.replace('{n}', '0')}</p>
          </li>
        ) : lock(v.id) ? (
          <li key={v.id} class="entry unseen locked-vice" tabIndex={0}>
            <Icon name="lock" />
            <p><b>{v.name}</b>{up.includes(lock(v.id)!) ? `Contract: ${lock(v.id)!.goal}` : 'Its contract is not up yet.'}</p>
          </li>
        ) : (
          <li key={v.id} class="entry unseen" aria-label="Vice not yet seen"><Icon name="lock" /></li>
        ))}
      </ul>
    </>
  );
}

const BOSSES = new Set(['dealer', 'pilot', 'snakeEyes', 'bookmaker', 'house', 'founder']);

function Enemies() {
  const { game } = useUi();
  const { upstairs, history } = game.meta.value;
  // Nobody is told about the man upstairs before they have met him.
  const met = upstairs > 0 || history.some((r) => r.beyond !== undefined);
  const grid = useColumns<HTMLUListElement>();
  return (
    <ul class="enemy-grid" ref={grid}>
      {Object.entries(ENEMY_INFO).filter(([kind]) => kind !== 'founder' || met).map(([kind, info]) => (
        <li key={kind} class={`sheet entry${BOSSES.has(kind) ? ' boss' : ''}`} tabIndex={0}>
          <Icon name={BOSSES.has(kind) ? 'boss' : 'skull'} />
          <h2>{info.name}</h2>
          {BOSSES.has(kind) && <em>Boss</em>}
          <p>{info.hint}</p>
        </li>
      ))}
    </ul>
  );
}

const TABS = ['Hands', 'Vices', 'Enemies', 'Runs'] as const;

function Runs() {
  const { game } = useUi();
  const history = game.meta.value.history;
  const grid = useColumns<HTMLOListElement>();
  if (!history.length) return <p class="note">Your next run will be the first on file. The last {HISTORY_KEPT} are kept here.</p>;
  return (
    <ol class="run-log" ref={grid}>
      {history.map((r, i) => (
        <li key={i} tabIndex={0}>
          <b>{r.won ? 'Walked out' : r.killer ? `Killed by ${ENEMY_INFO[r.killer]?.name ?? 'something unrecorded'}` : 'Walked away'}</b>
          <span>{characterById(r.character).name}, {sidearmById(r.sidearm).name}, stake {r.stake}{r.daily ? ', daily' : ''}{r.weekly ? ', weekly' : ''}{r.beyond ? `, ${r.beyond} rooms past the House` : ''}.</span>
          <span>Act {r.act}, {r.rooms} {r.rooms === 1 ? 'room' : 'rooms'}. Best hit {r.bestHit}. Seed {r.seed}</span>
        </li>
      ))}
    </ol>
  );
}

export function Codex() {
  const { game } = useUi();
  const tab = useSignal<(typeof TABS)[number]>('Hands');
  return (
    <Screen name="codex" title="Library" onBack={() => game.goto('parlour')}>
      <div class="tabs" role="tablist" aria-label="Library section">
        {TABS.map((t, i) => (
          <button
            key={t}
            type="button"
            role="tab"
            class={`btn${tab.value === t ? ' on' : ''}`}
            aria-selected={tab.value === t}
            data-autofocus={i === 0 || undefined}
            onClick={() => { game.uiSound('click'); tab.value = t; }}
          >
            {t}
          </button>
        ))}
      </div>
      <div role="tabpanel" aria-label={tab.value}>
        {tab.value === 'Hands' ? <Hands /> : tab.value === 'Vices' ? <Vices /> : tab.value === 'Runs' ? <Runs /> : <Enemies />}
      </div>
    </Screen>
  );
}
