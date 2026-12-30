import { useSignal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useEffect } from 'preact/hooks';
import { plain } from '../../codex';
import { foilName, foilText } from '../../run/rewards';
import { ADDS_MULT, TIMES_MULT, viceById } from '../../run/vices';
import type { Card, CardPick, Settings, Suit } from '../../shared/types';
import { CardFace, cardLabel } from '../card';
import { CodexDoor } from '../codex/door';
import { PauseHands } from '../codex/pause';
import { useColumns } from '../columns';
import { useUi, type Overlay } from '../context';
import { describes, Say } from '../describe';
import { Cut } from '../glyphs';
import { ViceIcon } from '../icons';
import { KeyHelp } from '../prompts';
import { Button, Modal, viceText } from '../widgets';
import { Pinned } from './board';

const SUIT_ORDER: readonly Suit[] = ['S', 'H', 'C', 'D'];
const sorted = (deck: readonly Card[]): Card[] =>
  [...deck].sort((a, b) => SUIT_ORDER.indexOf(a.suit) - SUIT_ORDER.indexOf(b.suit) || b.rank - a.rank);
const SUIT_NAMES: Record<Suit, string> = { S: 'Spades', H: 'Hearts', C: 'Clubs', D: 'Diamonds' };

/** What there is to say about one card: its foil, and whether choosing it would change nothing. */
function aboutCard(card: Card, has: boolean) {
  return (
    <>
      <strong>{cardLabel(card).split(',')[0]}</strong>
      {card.foil && <><em>{foilName(card.foil)}</em><p>{plain(foilText(card.foil))}.</p></>}
      {has && <p>Has it already.</p>}
    </>
  );
}

/** The deck with a row to each suit, so that a card is where it is looked for. */
function Suits({ cards, children }: { cards: readonly Card[]; children(card: Card, first: boolean): ComponentChildren }) {
  const all = sorted(cards);
  const suits = SUIT_ORDER.map((suit) => [suit, all.filter((c) => c.suit === suit)] as const).filter(([, list]) => list.length);
  // One width for every suit, set by the longest.
  const grid = useColumns<HTMLUListElement>(Math.max(1, ...suits.map(([, list]) => list.length)));
  return (
    <ul class="deck-grid" ref={grid}>
      {suits.map(([suit, list]) => (
        <li key={suit}>
          <ul aria-label={SUIT_NAMES[suit]}>{list.map((c) => children(c, c === all[0]))}</ul>
        </li>
      ))}
    </ul>
  );
}

const SLIDERS = [['master', 'Master volume'], ['music', 'Music'], ['sfx', 'Sound effects'], ['shake', 'Screen shake']] as const;
const TOGGLES: [keyof Settings & ('reducedMotion' | 'bigSuits' | 'damageNumbers'), string, string?][] = [
  ['reducedMotion', 'Reduce motion', 'Also removes the flash on big hands.'],
  ['bigSuits', 'Big suit symbols'],
  ['damageNumbers', 'Damage numbers'],
];
const SORTS: readonly (readonly [Settings['autoSort'], string])[] = [['rank', 'By rank'], ['suit', 'By suit'], ['off', 'Off']];

export function SettingsModal() {
  const { game, close } = useUi();
  const s = game.settings.value;
  return (
    <Modal title="Settings" onClose={close} class="settings">
      {SLIDERS.map(([key, label], i) => (
        <label key={key} class="row slider">
          <span>{label}</span>
          <input
            type="range" min="0" max="1" step="0.05" value={s[key]} data-autofocus={i === 0 || undefined}
            aria-valuetext={`${Math.round(s[key] * 100)}%`}
            onInput={(e) => game.setSettings({ [key]: Number(e.currentTarget.value) })}
          />
          <output>{Math.round(s[key] * 100)}%</output>
        </label>
      ))}
      {TOGGLES.map(([key, label, note]) => (
        <label key={key} class="row toggle">
          <span>{label}{note && <small>{note}</small>}</span>
          <input type="checkbox" role="switch" checked={s[key]} onChange={(e) => { game.uiSound('click'); game.setSettings({ [key]: e.currentTarget.checked }); }} />
          <output>{s[key] ? 'On' : 'Off'}</output>
        </label>
      ))}
      <div class="comfort">
        <div class="opts" role="group" aria-label="Sort hand">
          <span>Sort hand</span>
          {SORTS.map(([value, text]) => (
            <button key={value} type="button" aria-pressed={s.autoSort === value} onClick={() => { game.uiSound('click'); game.setSettings({ autoSort: value }); }}>{text}</button>
          ))}
        </div>
      </div>
    </Modal>
  );
}

export function DeckModal() {
  const { game, close } = useUi();
  void game.rev.value;
  const run = game.run.value;
  if (!run) return null;
  return (
    <Modal title={`Deck: ${run.deck.length}`} onClose={close} class="deck">
      <Suits cards={run.deck}>
        {(c) => (c.foil
          // A foil has something to say, so it can be reached by a pad or a finger to hear it.
          ? <li key={c.id} tabIndex={0} aria-label={cardLabel(c)} {...describes(aboutCard(c, false))}><CardFace card={c} /></li>
          : <li key={c.id} aria-label={cardLabel(c)} title={cardLabel(c)}><CardFace card={c} /></li>)}
      </Suits>
    </Modal>
  );
}

/** One vice up close, with its place among the others to change. Only opened where the order can matter. */
export function ViceModal({ vice }: { vice: string }) {
  const { game, close } = useUi();
  void game.rev.value;
  const run = game.run.value;
  const at = run?.vices.findIndex((v) => v.id === vice) ?? -1;
  const owned = run?.vices[at];
  const def = owned && viceById(owned.id);
  if (!run || !owned || !def) return null;
  const last = run.vices.length - 1;
  return (
    <Modal title={def.name} onClose={close} class="list vice-sheet">
      <p><Say text={viceText(owned)} /></p>
      <ol class="vice-order" aria-label="Your vices, left to right">
        {run.vices.map((v) => {
          const d = viceById(v.id);
          if (!d) return null;
          // What it does to the mult is what its place matters for.
          const sign = ADDS_MULT.has(v.id) ? '+' : TIMES_MULT.has(v.id) ? '×' : '';
          return (
            <li key={v.id} data-vice={v.id} class={`r-${d.rarity}${v.id === vice ? ' this' : ''}`} aria-current={v.id === vice || undefined} aria-label={d.name}>
              <ViceIcon icon={d.icon} rarity={d.rarity} />
              <b aria-hidden="true">{sign}</b>
            </li>
          );
        })}
      </ol>
      <p class="why">Vices work from left to right. Additions before multipliers hit harder.</p>
      <p class="place" role="status">Place {at + 1} of {last + 1}</p>
      <div class="vice-move">
        <Button off={at === 0} autofocus={at > 0} onClick={() => game.moveVice(at, -1)}>Earlier</Button>
        <Button off={at === last} autofocus={at === 0} onClick={() => game.moveVice(at, 1)}>Later</Button>
      </div>
    </Modal>
  );
}

const abandonPrompt = (abandon: () => void): Overlay => ({
  id: 'confirm', title: 'Abandon run', text: 'This run ends here. You keep any [markers] it earned.', yes: 'Abandon run', onYes: abandon,
});

export function MenuModal() {
  const { game, open, close } = useUi();
  return (
    <Modal title="Menu" onClose={close} class="list">
      <Button kind="primary" autofocus onClick={close}>Back to the map</Button>
      <CodexDoor note="What words and things mean" />
      <Button onClick={() => open({ id: 'settings' })}>Settings</Button>
      <Button onClick={() => game.goto('title')}>Save and quit to title</Button>
      <Button onClick={() => open(abandonPrompt(() => game.abandonRun()))}>Abandon run</Button>
    </Modal>
  );
}

export function PauseModal() {
  const { game, open } = useUi();
  const run = game.run.value;
  // The sheet lists the pinned contracts, so the word has been seen and the Codex may explain it.
  useEffect(() => { if (run) game.meet(['contracts']); }, [game, !run]);
  return (
    <Modal title="Paused" class="list pause">
      <Button kind="primary" autofocus onClick={() => game.setPaused(false)}>Resume</Button>
      {/* High up and in words: a pause button looks as if it only pauses. */}
      <CodexDoor note="What words and things mean" />
      <Button onClick={() => open({ id: 'deck' })}>View deck</Button>
      <Button onClick={() => open({ id: 'settings' })}>Settings</Button>
      <Button onClick={() => open(abandonPrompt(() => game.abandonRun()))}>Abandon run</Button>
      <PauseHands />
      {!game.touch.value && <KeyHelp />}
      {run && <Pinned />}
      {run && run.vices.length > 0 && (
        <ul class="vice-list">
          {run.vices.map((v) => {
            const def = viceById(v.id);
            if (!def) return null;
            return <li key={v.id}><ViceIcon icon={def.icon} rarity={def.rarity} /><b>{def.name}</b><span><Say text={viceText(v)} /></span></li>;
          })}
        </ul>
      )}
    </Modal>
  );
}

export function ConfirmModal({ title, text, yes, onYes }: Extract<Overlay, { id: 'confirm' }>) {
  const { close, closeAll } = useUi();
  return (
    <Modal title={title} class="list confirm">
      <p><Say text={text} /></p>
      <Button autofocus onClick={close}>Cancel</Button>
      <Button kind="primary" onClick={() => { closeAll(); onYes(); }}>{yes}</Button>
    </Modal>
  );
}

const PICK = {
  remove: ['Remove a card', 'Remove'],
  duplicate: ['Copy a card', 'Copy'],
  foil: ['Foil a card', 'Foil'],
} as const;

export function PickModal({ pick }: { pick: CardPick }) {
  const { game } = useUi();
  void game.rev.value;
  const chosen = useSignal<number | null>(null);
  const real = game.run.value;
  const draft = game.draft.value;
  const run = draft ?? real;
  if (!run || !real) return null;
  // Called what the choice that opened it was called.
  const [title, verb] = pick.action === 'foil' && game.screen.value.id === 'rest' ? ['Touch up a card', 'Foil'] : PICK[pick.action];
  const card = run.deck.find((c) => c.id === chosen.value);
  /** Has this foil already, so choosing it would change nothing. */
  const same = (c: Card): boolean => pick.action === 'foil' && !!pick.foil && c.foil === pick.foil;
  const cost = draft ? [
    real.gold > draft.gold && `${real.gold - draft.gold} gold`,
    real.hp > draft.hp && `${real.hp - draft.hp} health`,
    real.maxHp > draft.maxHp && `${real.maxHp - draft.maxHp} maximum health`,
  ].filter(Boolean).join(' and ') : '';
  return (
    <Modal title={title} class="deck pick">
      <p class="note">
        {pick.foil && <>{foilName(pick.foil)}: <Say text={foilText(pick.foil)} />. </>}
        {pick.count > 1 ? `${pick.count} left to choose.` : 'Choose one.'}
        {cost && ` Costs ${cost}, paid when you confirm.`}
      </p>
      <Suits cards={run.deck}>
        {(c, first) => (
          <li key={c.id}>
            <button
              type="button" class={`card-button${chosen.value === c.id ? ' on' : ''}`} aria-pressed={chosen.value === c.id} aria-disabled={same(c) || undefined}
              aria-label={`${cardLabel(c)}${same(c) ? ', has it already' : ''}`} title={c.foil || same(c) ? undefined : cardLabel(c)} data-autofocus={first || undefined}
              {...(c.foil || same(c) ? describes(aboutCard(c, same(c))) : {})}
              onClick={() => {
                if (same(c)) { game.uiSound('deny'); return; }
                game.uiSound('card');
                chosen.value = c.id;
              }}
            >
              <CardFace card={c} />
            </button>
          </li>
        )}
      </Suits>
      <div class="pick-foot">
        {draft && <Button class="big cancel-pick" onClick={() => game.cancelPick()}><Cut text="Cancel" /></Button>}
        <Button
          kind={card ? 'primary' : undefined}
          class="big confirm-pick"
          off={!card}
          onClick={() => { if (card) { chosen.value = null; game.pickCard(card.id); } }}
        >
          <Cut text={card ? `${verb} ${cardLabel(card).split(',')[0]!}` : 'Choose a card'} />
        </Button>
      </div>
    </Modal>
  );
}
