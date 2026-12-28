import { useSignal } from '@preact/signals';
import { foilName, foilText } from '../../run/rewards';
import { viceById } from '../../run/vices';
import type { Card, CardPick, Settings, Suit } from '../../shared/types';
import { CardFace, cardLabel } from '../card';
import { useUi, type Overlay } from '../context';
import { HandLadder } from '../hints/ladder';
import { Cut } from '../glyphs';
import { ViceIcon } from '../icons';
import { KeyHelp } from '../prompts';
import { Button, Modal, viceText } from '../widgets';
import { Pinned } from './board';

const SUIT_ORDER: readonly Suit[] = ['S', 'H', 'C', 'D'];
const sorted = (deck: readonly Card[]): Card[] =>
  [...deck].sort((a, b) => SUIT_ORDER.indexOf(a.suit) - SUIT_ORDER.indexOf(b.suit) || b.rank - a.rank);

const SLIDERS = [['master', 'Master volume'], ['music', 'Music'], ['sfx', 'Sound effects'], ['shake', 'Screen shake']] as const;
const TOGGLES: [keyof Settings & ('reducedMotion' | 'bigSuits' | 'damageNumbers'), string][] = [
  ['reducedMotion', 'Reduce motion'],
  ['bigSuits', 'Big suit symbols'],
  ['damageNumbers', 'Damage numbers'],
];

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
      {TOGGLES.map(([key, label]) => (
        <label key={key} class="row toggle">
          <span>{label}</span>
          <input type="checkbox" role="switch" checked={s[key]} onChange={(e) => { game.uiSound('click'); game.setSettings({ [key]: e.currentTarget.checked }); }} />
          <output>{s[key] ? 'On' : 'Off'}</output>
        </label>
      ))}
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
      <ul class="deck-grid">
        {sorted(run.deck).map((c) => (
          <li key={c.id} aria-label={cardLabel(c)} title={cardLabel(c)}><CardFace card={c} /></li>
        ))}
      </ul>
    </Modal>
  );
}

const abandonPrompt = (abandon: () => void): Overlay => ({
  id: 'confirm', title: 'Abandon run', text: 'This run ends here. You keep any markers it earned.', yes: 'Abandon run', onYes: abandon,
});

export function MenuModal() {
  const { game, open, close } = useUi();
  return (
    <Modal title="Menu" onClose={close} class="list">
      <Button kind="primary" autofocus onClick={close}>Back to the map</Button>
      <Button onClick={() => open({ id: 'settings' })}>Settings</Button>
      <Button onClick={() => game.goto('title')}>Save and quit to title</Button>
      <Button onClick={() => open(abandonPrompt(() => game.abandonRun()))}>Abandon run</Button>
    </Modal>
  );
}

export function PauseModal() {
  const { game, open } = useUi();
  const run = game.run.value;
  return (
    <Modal title="Paused" class="list pause">
      <Button kind="primary" autofocus onClick={() => game.setPaused(false)}>Resume</Button>
      <Button onClick={() => open({ id: 'deck' })}>View deck</Button>
      <Button onClick={() => open({ id: 'settings' })}>Settings</Button>
      <Button onClick={() => open(abandonPrompt(() => game.abandonRun()))}>Abandon run</Button>
      <HandLadder />
      {!game.touch.value && <KeyHelp />}
      {run && <Pinned />}
      {run && run.vices.length > 0 && (
        <ul class="vice-list">
          {run.vices.map((v) => {
            const def = viceById(v.id);
            if (!def) return null;
            return <li key={v.id}><ViceIcon icon={def.icon} rarity={def.rarity} /><b>{def.name}</b><span>{viceText(v)}</span></li>;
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
      <p>{text}</p>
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
  const [title, verb] = PICK[pick.action];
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
        {pick.foil ? `${foilName(pick.foil)}: ${foilText(pick.foil)}. ` : ''}
        {pick.count > 1 ? `${pick.count} left to choose.` : 'Choose one.'}
        {cost && ` Costs ${cost}, paid when you confirm.`}
      </p>
      <ul class="deck-grid">
        {sorted(run.deck).map((c, i) => (
          <li key={c.id}>
            <button
              type="button" class={`card-button${chosen.value === c.id ? ' on' : ''}`} aria-pressed={chosen.value === c.id} aria-disabled={same(c) || undefined}
              aria-label={`${cardLabel(c)}${same(c) ? ', has it already' : ''}`} title={same(c) ? 'Has it already' : cardLabel(c)} data-autofocus={i === 0 || undefined}
              onClick={() => {
                if (same(c)) { game.uiSound('deny'); return; }
                game.uiSound('card');
                chosen.value = c.id;
              }}
            >
              <CardFace card={c} />
            </button>
          </li>
        ))}
      </ul>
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
