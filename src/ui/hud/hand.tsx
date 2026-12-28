import { useRef } from 'preact/hooks';
import { TUNING } from '../../sim/config';
import { HAND_SPECS } from '../../sim/hands';
import type { World } from '../../shared/types';
import { CardBack, CardFace, cardLabel } from '../card';
import { useUi } from '../context';
import { Cut } from '../glyphs';
import { Icon } from '../icons';
import { cardCursor, cursorShown, device } from '../../game/input';
import { Key, playPrompt, prompt } from '../prompts';
import { press, useHud, useHudEffect } from './use-hud';

const num = (n: number): string => (Number.isInteger(n) ? n.toLocaleString('en-US') : n.toFixed(1));

const DRAW_LABEL = {
  drawing: 'Drawing',
  stalled: 'Move to draw',
  frozen: 'Draw frozen',
  full: 'Hand full',
  empty: 'No cards left',
} as const;

export function drawState(w: World): keyof typeof DRAW_LABEL {
  const h = w.hand;
  if (h.drawBlocked) return 'frozen';
  if (h.cards.length >= Math.min(w.player.stats.handSize, TUNING.hand.max)) return 'full';
  if (h.draw.length + h.discard.length === 0) return 'empty';
  // Below this the next card is effectively not coming.
  return w.timeScale < 0.2 ? 'stalled' : 'drawing';
}

export function DrawPile() {
  const root = useRef<HTMLDivElement>(null);
  const fill = useRef<HTMLElement>(null);
  const count = useRef<HTMLElement>(null);
  const label = useRef<HTMLElement>(null);
  const shown = useRef({ state: '', step: -1, left: -1 });

  useHudEffect((w) => {
    const state = drawState(w);
    const left = w.hand.draw.length;
    const step = state === 'full' || state === 'empty' ? 0 : Math.round((w.hand.drawTimer / w.player.stats.drawInterval) * 40);
    const was = shown.current;
    if (!root.current) return;
    if (step !== was.step && fill.current) fill.current.style.setProperty('--p', String(Math.min(1, step / 40)));
    if (left !== was.left && count.current) count.current.textContent = String(left);
    if (state !== was.state) {
      root.current.dataset.state = state;
      if (label.current) label.current.textContent = DRAW_LABEL[state];
    }
    shown.current = { state, step, left };
  });

  return (
    <div class="draw-pile" ref={root}>
      <div class="pile">
        <CardBack />
        <b ref={count} aria-label="cards in draw pile" />
        <i class="edge" ref={fill} />
      </div>
      <span ref={label} />
    </div>
  );
}

export function Hand({ onFull }: { onFull(): void }) {
  const { game } = useUi();
  const key = useHud((w) => {
    const h = w.hand;
    const banned = w.rule?.bannedSuit ?? '';
    return `${banned}|${h.cards.map((c) => `${c.id}.${c.foil ?? ''}.${h.selected.includes(c.id) ? 1 : 0}`).join()}`;
  }, '');
  void key.value;
  const world = game.hud.peek()?.world;
  if (!world) return <div class="hand" />;
  const { cards, selected } = world.hand;
  const banned = world.rule?.bannedSuit;
  const pad = device.value === 'pad';
  const at = cursorShown.value ? Math.min(cardCursor.value, cards.length - 1) : -1;

  return (
    <div class={`hand${cards.length > 8 ? ' crowded' : ''}`} role="group" aria-label="Your hand">
      {cards.map((card, i) => {
        const on = selected.includes(card.id);
        const out = card.suit === banned && card.foil !== 'wild';
        return (
          <button
            key={card.id}
            type="button"
            class={`hand-card${on ? ' on' : ''}${out ? ' banned' : ''}${i === at ? ' cursor' : ''}`}
            aria-pressed={on}
            aria-label={`${i + 1}: ${cardLabel(card)}${out ? ', suit banned' : ''}${i === at ? ', cursor' : ''}`}
            {...press(() => {
              if (!on && selected.length >= TUNING.hand.selectMax) onFull();
              else game.toggleCard(i);
            })}
          >
            <CardFace card={card} />
            {pad ? i === at && <Key action="cardToggle" /> : <kbd aria-hidden="true">{i + 1}</kbd>}
          </button>
        );
      })}
    </div>
  );
}

export function Preview() {
  const { game } = useUi();
  const key = useHud((w) => {
    const p = w.hand.preview;
    if (!p) return '';
    const banned = w.rule?.bannedHand === p.type;
    return [p.type, p.chips, p.mult, p.damage, p.critChance, p.gold, p.blood, w.hand.selected.join('.'), banned].join('|');
  }, '');
  if (!key.value) return null;
  const world = game.hud.peek()?.world;
  const score = world?.hand.preview;
  if (!world || !score) return null;
  const level = world.run.handLevels[score.type];
  const banned = world.rule?.bannedHand === score.type;
  const name = HAND_SPECS[score.type].name;

  return (
    <div
      key={`${score.type}|${score.damage}`}
      class={`preview${banned ? ' banned' : ''}`}
      role="status"
      aria-label={`${name}, level ${level}: ${num(score.chips)} chips times ${num(score.mult)} is ${num(score.damage)} damage${banned ? '. Banned by the House' : ''}`}
    >
      <div class="preview-name" aria-hidden="true">
        <Cut text={name} />
        <small>
          {banned ? 'Banned by the House' : (
            <>
              Lv {level} · crit {Math.round(score.critChance * 100)}%
              {score.gold > 0 && ` · +${score.gold} gold`}
              {score.blood > 0 && ` · +${score.blood} blood`}
              {score.burn && ' · burns'}
            </>
          )}
        </small>
      </div>
      <div class="preview-sum" aria-hidden="true">
        <span class="chips"><Cut text={num(score.chips)} /></span>
        <Cut text="×" class="times" />
        <span class="mult"><Cut text={num(score.mult)} /></span>
        <span class="total"><Cut text={num(score.damage)} /><small>damage</small></span>
      </div>
    </div>
  );
}

export function SortButtons() {
  const { game } = useUi();
  return (
    <div class="sort" role="group" aria-label="Sort hand">
      <button type="button" aria-label={`Sort by rank (${prompt('sortRank')})`} {...press(() => game.sortHand('rank'))}>Rank<Key action="sortRank" /></button>
      <button type="button" aria-label={`Sort by suit (${prompt('sortSuit')})`} {...press(() => game.sortHand('suit'))}>Suit<Key action="sortSuit" /></button>
    </div>
  );
}

/** Desktop buttons with key hints, or the big thumb cluster on touch. */
export function Actions({ touch }: { touch: boolean }) {
  const { game } = useUi();
  const picked = useHud((w) => w.hand.selected.length, 0).value;
  const discards = useHud((w) => w.hand.discardsLeft, 0).value;
  const noDiscard = picked === 0 || discards <= 0;
  return (
    <div class="actions" role="group" aria-label="Actions">
      <button type="button" class="act best" aria-label={`Pick best hand (${prompt('best')})`} {...press(() => game.bestHand())}>
        <Cut text={touch ? 'Best' : 'Best hand'} /><Key action="best" />
      </button>
      <button type="button" class={`act play${picked ? ' ready' : ' idle'}`} aria-label={picked ? `Play hand (${prompt('play')})` : `Pick your best hand (${prompt('play')}). Press again to play it.`} {...press(() => game.playHand())}>
        <Cut text={picked || touch ? 'Play' : 'Pick best'} /><kbd aria-hidden="true">{playPrompt()}</kbd>
      </button>
      <button type="button" class={`act discard${noDiscard ? ' off' : ''}`} aria-disabled={noDiscard || undefined} aria-label={`Discard picked cards, ${discards} left (${prompt('discard')})`} {...press(() => game.discardHand())}>
        <Cut text="Discard" /><b>{discards}</b><Key action="discard" />
      </button>
      {touch && (
        <button type="button" class="act dash" aria-label="Dash" {...press(() => game.dash())}>
          <Icon name="dash" /><Cut text="Dash" />
        </button>
      )}
    </div>
  );
}
