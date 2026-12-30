import { useSignal, useSignalEffect } from '@preact/signals';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { TUNING } from '../../sim/config';
import { biteDamage, HAND_SPECS, HOLE_BITES } from '../../sim/hands';
import { overtime } from '../../sim/director';
import { heartDamage, HEARTS_THROWN } from '../../run/vices';
import type { HandScore, World } from '../../shared/types';
import { CardBack, CardFace, cardLabel } from '../card';
import { useUi } from '../context';
import { HAND_DOES, SUIT_WORDS } from '../../codex';
import { Say } from '../describe';
import { suitsOf } from '../disclose';
import { Cut } from '../glyphs';
import { useHintMode } from '../hints/prefs';
import { Icon, SuitIcon } from '../icons';
import { aimState, cardCursor, cursorShown, device } from '../../game/input';
import { Key, playPrompt, prompt } from '../prompts';
import { press, useHud, useHudEffect } from './use-hud';
import './hand.css';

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
      // The Undertaker's cards come from kills; waiting on the deck is not what he should do.
      if (label.current) label.current.textContent = state === 'stalled' && w.run.character === 'undertaker' ? 'Kill to draw' : DRAW_LABEL[state];
    }
    shown.current = { state, step, left };
  });

  return (
    <div class="draw-pile" data-term="draw" ref={root}>
      <div class="pile">
        <CardBack />
        <b ref={count} aria-label="cards in draw pile" />
        <i class="edge" ref={fill} />
      </div>
      <span ref={label} />
    </div>
  );
}

/**
 * Cards slide to their new places as others come and go around them, and a new one arrives in its own. Transforms only,
 * so it costs a phone nothing. A press lands on what is seen, and a card arriving lies under the ones still moving off
 * its place.
 */
function useDealMotion(order: string, still: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  // Read while rendering, when the cards on the page are still where they were.
  const was = new Map<string, number>();
  for (const el of (ref.current?.children ?? []) as Iterable<HTMLElement>) was.set(el.dataset.card!, el.getBoundingClientRect().left);
  useLayoutEffect(() => {
    for (const el of (ref.current?.children ?? []) as Iterable<HTMLElement>) {
      for (const a of el.getAnimations()) if (a.id === 'slide') a.cancel();
      if (still) continue;
      const from = was.get(el.dataset.card!);
      if (from === undefined) {
        el.animate([{ transform: 'translate(-40px, 30px)', opacity: 0, zIndex: -1 }, { transform: 'none', opacity: 1, zIndex: -1 }], { duration: 200, easing: 'ease-out' });
        continue;
      }
      const dx = from - el.getBoundingClientRect().left;
      if (Math.abs(dx) >= 1) el.animate([{ transform: `translateX(${dx}px)` }, { transform: 'none' }], { id: 'slide', duration: 160, easing: 'ease-out' });
    }
  }, [order]);
  return ref;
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
  const hand = useDealMotion(world?.hand.cards.map((c) => c.id).join() ?? '', game.settings.value.reducedMotion);
  if (!world) return <div class="hand" />;
  const { cards, selected } = world.hand;
  const banned = world.rule?.bannedSuit;
  const pad = device.value === 'pad';
  const at = cursorShown.value ? Math.min(cardCursor.value, cards.length - 1) : -1;

  return (
    <div class={`hand${cards.length > 8 ? ' crowded' : ''}`} role="group" aria-label="Your hand" ref={hand}>
      {cards.map((card, i) => {
        const on = selected.includes(card.id);
        const out = card.suit === banned && card.foil !== 'wild';
        return (
          <button
            key={card.id}
            data-card={card.id}
            type="button"
            class={`hand-card${on ? ' on' : ''}${out ? ' banned' : ''}${i === at ? ' cursor' : ''}`}
            aria-pressed={on}
            aria-label={`${i + 1}: ${cardLabel(card)}${out ? ', suit banned' : ''}${i === at ? ', cursor' : ''}`}
            {...press(() => {
              if (!on && selected.length >= TUNING.hand.selectMax) onFull();
              else game.toggleCard(card.id);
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

/** Everything the preview says about a selection, with what only the room knows (last orders) worked in. */
function sumUp(w: World, score: HandScore) {
  const spec = HAND_SPECS[score.type];
  const late = overtime(w);
  const hit = Math.round(score.hit * late);
  const crit = Math.round(score.critHit * late);
  const hearts = w.run.vices.some((v) => v.id === 'heart_on_back') ? Math.round(heartDamage(score) * late) : 0;
  const bite = score.type === 'five' ? Math.round(biteDamage(score.hit) * late) : 0;
  return {
    spec, hit, crit, hearts, bite,
    burn: score.burn ? Math.round(score.hit * late * TUNING.damage.burnFraction) : 0,
    /** Multipliers on top of chips x mult, each written out. */
    factors: [spec.share, w.player.stats.damageMult, score.repeat ?? 1, late].filter((f, i) => i === 0 || f !== 1),
    times: `× ${spec.hits} ${spec.unit}${bite ? ` +${HOLE_BITES}×${num(bite)}` : ''}`,
  };
}

/** The Codex entry behind each suit's word. */
const SUIT_TERM = { S: 'spades', H: 'hearts', D: 'diamonds', C: 'clubs' } as const;

const factor = (f: number, i: number): string => (i === 0 ? `${Math.round(f * 100)}%` : String(Math.round(f * 100) / 100));

export function Preview() {
  const { game } = useUi();
  // A newcomer is given the names of the numbers, and what the hand does in place of the fine print.
  const teach = useHintMode() === 'teach';
  const key = useHud((w) => {
    const p = w.hand.preview;
    if (!p) return '';
    const banned = w.rule?.bannedHand === p.type;
    const s = sumUp(w, p);
    return [p.type, p.chips, p.mult, s.hit, s.crit, s.hearts, s.factors.join(), p.watched, p.critChance, p.gold, p.blood, w.hand.selected.join('.'), banned].join('|');
  }, '');
  if (!key.value) return null;
  const world = game.hud.peek()?.world;
  const score = world?.hand.preview;
  if (!world || !score) return null;
  const level = world.run.handLevels[score.type];
  const banned = world.rule?.bannedHand === score.type;
  const s = sumUp(world, score);
  const critChance = Math.round(score.critChance * 100);

  return (
    <div
      key={`${score.type}|${s.hit}`}
      class={`preview${banned ? ' banned' : ''}`}
      role="status"
      aria-label={`${s.spec.name}, level ${level}: ${num(score.chips)} chips times ${num(score.mult)}, times ${s.factors.map(factor).join(', times ')}, is ${num(s.hit)} damage a hit, ${s.spec.hits} ${s.spec.unit}${s.bite ? ` and ${HOLE_BITES} pulls of ${num(s.bite)}` : ''}. ${critChance}% to crit for ${num(s.crit)}${s.hearts ? `. Plus ${HEARTS_THROWN} hearts of ${num(s.hearts)}` : ''}${score.repeat ? `. ${score.watched ? 'The Pit Boss has seen that hand' : 'A High Card straight after a High Card'}: ${Math.round(score.repeat * 100)}%` : ''}${banned ? '. Banned by the House' : ''}`}
    >
      {/* The words here lie over the table and take no pointer: describe.tsx finds them by where they are. */}
      <div class="preview-name" aria-hidden="true">
        {teach ? <span class="preview-title"><Cut text={s.spec.name} /><span class="does">{HAND_DOES[score.type]}</span></span> : <Cut text={s.spec.name} />}
        <small>
          {banned ? <Say text="[house-rule|Banned by the House]" /> : (
            <>
              {score.repeat ? <b class="repeat"><Say text={score.watched ? '[foe:pitboss|Pit Boss] has seen it' : '[high-card-repeat|High Card again]'} />: {Math.round(score.repeat * 100)}% · </b> : null}
              {teach ? (
                <>
                  {level > 1 ? <><Say text="[hand-level|Lv]" quiet /> {level} · </> : ''}
                  {suitsOf(score.scoring).map((suit) => <span key={suit} class="suit-word term" data-term={SUIT_TERM[suit]}><SuitIcon suit={suit} />{SUIT_WORDS[suit]}</span>)}
                </>
              ) : (
                <>
                  <Say text="[hand-level|Lv]" quiet /> {level}
                  {critChance > 0 && <> · <Say text="[crit]" quiet /> {critChance}%: {num(s.crit)}</>}
                  {score.gold > 0 && <> · +{score.gold} <Say text="[gold]" quiet /></>}
                  {score.blood > 0 && <> · +{score.blood} <Say text="[blood]" quiet /></>}
                </>
              )}
              {!teach && s.burn > 0 && <> · <Say text="[burn|burns]" quiet /> +{num(s.burn)}</>}
              {s.hearts > 0 && ` · ${HEARTS_THROWN} hearts × ${num(s.hearts)}`}
            </>
          )}
        </small>
      </div>
      <div class="preview-sum" aria-hidden="true">
        <span class="chips" data-term="chips"><Cut text={num(score.chips)} />{teach && <small><Say text="[chips]" quiet /></small>}</span>
        <Cut text="×" class="times" />
        <span class="mult" data-term="mult"><Cut text={num(score.mult)} />{teach && <small><Say text="[mult]" quiet /></small>}</span>
        <span class="share" data-term="each-hit">{s.factors.map((f, i) => `× ${factor(f, i)}`).join(' ')}<small><Say text="[each-hit|each hit]" quiet /></small></span>
        {teach && <span class="equals">=</span>}
        <span class="total" data-term="damage"><b><Cut text={num(s.hit)} /></b><em>{teach ? 'damage ' : ''}{s.times}</em></span>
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

/**
 * Under a finger it acts on release, so the same press can be dragged out to aim: tap to throw at the nearest enemy,
 * drag and let go to throw that way, drag back to think better of it. Anything else acts on the press.
 */
function PlayButton({ touch, picked, best }: { touch: boolean; picked: number; best: boolean }) {
  const { game } = useUi();
  const held = useRef<{ id: number; x: number; y: number; width: number } | null>(null);
  const aim = aimState.value;
  const drop = (): void => {
    held.current = null;
    game.aimCancel();
  };
  useEffect(() => {
    // A turned phone leaves the start of the drag somewhere else on the glass.
    const turned = (): void => { if (held.current && window.innerWidth !== held.current.width) drop(); };
    window.addEventListener('resize', turned);
    return () => {
      window.removeEventListener('resize', turned);
      drop();
    };
  }, [game]);
  // A press the fight was paused under is over: lifting it later must not throw.
  useSignalEffect(() => { if (game.paused.value) held.current = null; });
  const lost = (e: PointerEvent): void => { if (held.current?.id === e.pointerId) drop(); };

  return (
    <button
      type="button"
      data-term="play" data-full
      class={`act play${picked ? ' ready' : ' idle'}${aim === 'off' ? '' : ` aiming ${aim}`}`}
      aria-label={picked || !best ? `Play hand (${prompt('play')})` : `Pick your best hand (${prompt('play')}). Press again to play it.`}
      onPointerDown={(e) => {
        e.preventDefault();
        if (e.pointerType !== 'touch') { if (e.button === 0) game.playHand(); return; }
        held.current ??= { id: e.pointerId, x: e.clientX, y: e.clientY, width: window.innerWidth };
      }}
      onPointerMove={(e) => {
        const h = held.current;
        if (h?.id === e.pointerId) game.aimDrag(e.clientX - h.x, e.clientY - h.y);
      }}
      onPointerUp={(e) => {
        if (held.current?.id !== e.pointerId) return;
        held.current = null;
        game.aimRelease();
      }}
      onPointerCancel={lost}
      onLostPointerCapture={lost}
      onClick={(e) => { if (e.detail === 0) game.playHand(); }}
    >
      <Cut text={aim === 'aim' ? 'Release' : aim === 'cancel' ? 'Cancel' : picked || touch || !best ? 'Play' : 'Play best'} />
      {/* With nothing picked the first press only picks: say so, or it reads as the button beside it. */}
      {!picked && !touch && best && aim === 'off' && <small aria-hidden="true">press twice</small>}
      <kbd aria-hidden="true">{playPrompt()}</kbd>
    </button>
  );
}

/** Real seconds the word of a discard come back stays up. */
const BACK_S = 4;

/** Desktop buttons with key hints, or the big thumb cluster on touch. Without `best`, Play only plays what is picked. */
export function Actions({ touch, best = true }: { touch: boolean; best?: boolean }) {
  const { game } = useUi();
  const picked = useHud((w) => w.hand.selected.length, 0).value;
  const discards = useHud((w) => w.hand.discardsLeft, 0).value;
  const noDiscard = picked === 0 || discards <= 0;
  // Discards come back unasked, by kills: it is said at the button, where the number changes.
  const got = useSignal(false);
  const held = useRef({ world: null as object | null, left: 0, until: 0 });
  useHudEffect((w) => {
    const h = held.current;
    if (h.world !== w) h.until = 0;
    // At the practice table they are handed out by the lesson, not earned by kills.
    else if (w.hand.discardsLeft > h.left && !game.practice.peek()) h.until = w.realTime + BACK_S;
    h.world = w;
    h.left = w.hand.discardsLeft;
    got.value = w.realTime < h.until;
  });
  return (
    <div class="actions" role="group" aria-label="Actions">
      <button type="button" class="act best" data-term="pick-best" data-full aria-label={`Pick best hand (${prompt('best')})`} {...press(() => game.bestHand())}>
        <Cut text="Pick best" /><Key action="best" />
      </button>
      <PlayButton touch={touch} picked={picked} best={best} />
      <button type="button" class={`act discard${noDiscard ? ' off' : ''}${got.value ? ' got' : ''}`} data-term="discard" data-full data-idle={noDiscard || undefined} aria-disabled={noDiscard || undefined} aria-label={`Discard picked cards, ${discards} left (${prompt('discard')})`} {...press(() => game.discardHand())}>
        <Cut text="Discard" /><b>{discards}</b><Key action="discard" />
        {got.value && <em class="back" aria-hidden="true">+1 for {TUNING.hand.killsPerDiscard} kills</em>}
      </button>
      {touch && (
        <button type="button" class="act dash" aria-label="Dash" {...press(() => game.dash())}>
          <Icon name="dash" /><Cut text="Dash" />
        </button>
      )}
    </div>
  );
}
