import { plain } from '../codex';
import { createContext, type ComponentChildren } from 'preact';
import { useContext, useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { sellPrice } from '../run/run';
import { orderMatters, viceById } from '../run/vices';
import type { OwnedVice, RunState } from '../shared/types';
import { useUi } from './context';
import { describes, Say, shut } from './describe';
import { Cut } from './glyphs';
import { Icon, ViceIcon } from './icons';
import { focusFirst, topLayer } from './nav';
import { columns } from './place';

type ButtonProps = {
  children: ComponentChildren;
  onClick(): void;
  kind?: 'primary' | 'quiet';
  class?: string;
  /** Looks and reads as unavailable but stays focusable, so keyboard users can find out why. */
  off?: boolean;
  autofocus?: boolean;
  label?: string;
};

export function Button({ children, onClick, kind, class: cls, off, autofocus, label }: ButtonProps) {
  const { game } = useUi();
  return (
    <button
      type="button"
      class={['btn', kind, off && 'off', cls].filter(Boolean).join(' ')}
      aria-disabled={off || undefined}
      aria-label={label}
      data-autofocus={autofocus || undefined}
      onClick={() => {
        if (off) game.uiSound('deny');
        else { game.uiSound('click'); onClick(); }
      }}
    >
      {children}
    </button>
  );
}

/** A mouse moving over one of a set of choices takes the ring with it, so that two never look chosen. */
export function followMouse(e: PointerEvent): void {
  const to = e.currentTarget as HTMLElement;
  const from = document.activeElement;
  if (e.pointerType === 'mouse' && from !== to && from?.matches('.offer, .choice')) to.focus({ preventScroll: true });
}

/** Puts focus inside when it opens and hands it back when it closes. */
export function useLayerFocus() {
  const ref = useRef<HTMLDivElement>(null);
  const { game } = useUi();
  useLayoutEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    if (ref.current && !game.touch.peek()) focusFirst(ref.current);
    return () => {
      setTimeout(() => {
        const top = topLayer();
        // Nothing in the fight may hold focus: Space dashes, and would also click the button.
        if (!top || top.querySelector('.hud')) return;
        if (before?.isConnected && before !== document.body) before.focus({ preventScroll: true });
        else if (!game.touch.peek()) focusFirst(top);
      });
    };
  }, []);
  return ref;
}

export function Screen({ name, title, sub, onBack, aside, foot, children }: {
  name: string; title?: string; sub?: ComponentChildren; onBack?(): void; aside?: ComponentChildren; children: ComponentChildren;
  /** Kept in view under the rest, which scrolls above it rather than beneath it. */
  foot?: ComponentChildren;
}) {
  const ref = useLayerFocus();
  const scrolls = useMoreBelow();
  const body = (
    <div class="wrap">
      {title && (
        <header class="head">
          {onBack && (
            <Button kind="quiet" class="back" onClick={onBack} label="Back"><Icon name="back" /><span>Back</span></Button>
          )}
          <div class="head-title">
            <h1><Cut text={title} /></h1>
            {sub && <p class="sub">{sub}</p>}
          </div>
          {aside && <div class="head-aside">{aside}</div>}
        </header>
      )}
      {children}
    </div>
  );
  return (
    <div class={`screen screen-${name}${foot ? ' has-foot' : ''}`} ref={ref}>
      {foot ? <><div class="screen-body" ref={scrolls}>{body}</div>{foot}</> : body}
    </div>
  );
}

/** Says on a scrolled box whether there is more of it below what shows. */
export function useMoreBelow() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const look = (): void => { el.toggleAttribute('data-more', el.scrollHeight - el.scrollTop - el.clientHeight > 4); };
    const seen = new ResizeObserver(look);
    seen.observe(el);
    if (el.firstElementChild) seen.observe(el.firstElementChild);
    el.addEventListener('scroll', look, { passive: true });
    look();
    return () => { seen.disconnect(); el.removeEventListener('scroll', look); };
  }, []);
  return ref;
}

/** What the app adds to the foot of a sheet a screen draws, such as more settings. */
export const ModalExtra = createContext<ComponentChildren>(null);

export function Modal({ title, onClose, class: cls, children }: {
  title: string; onClose?(): void; class?: string; children: ComponentChildren;
}) {
  const ref = useLayerFocus();
  const extra = useContext(ModalExtra);
  const scrolls = useMoreBelow();
  return (
    <div class="veil" ref={ref}>
      <div ref={scrolls} class={`sheet modal ${cls ?? ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <header class="modal-head">
          <h2><Cut text={title} /></h2>
          {onClose && <Button kind="quiet" class="close" onClick={onClose} label="Close">Close</Button>}
        </header>
        {children}
        {extra}
      </div>
    </div>
  );
}

/** `term` is the Codex entry that a hover or a tap on the figure explains. */
export function Stat({ icon, value, label, term }: { icon: string; value: string | number; label: string; term?: string }) {
  return (
    <div class={`stat stat-${icon}`} data-term={term}>
      <Icon name={icon} />
      <b>{value}</b>
      <span>{label}</span>
    </div>
  );
}

export function HpPips({ hp, max, label, term }: { hp: number; max: number; label?: string; term?: string }) {
  return (
    // Eight across; more than that break into two even rows.
    <div class="pips" data-term={term} role="img" aria-label={label ?? `Health ${hp} of ${max}`} style={{ '--pips': columns(max, 8) }}>
      {Array.from({ length: max }, (_, i) => <i key={i} class={i < hp ? 'on' : ''}><Icon name="heart" /></i>)}
    </div>
  );
}

export function viceText(owned: OwnedVice): string {
  return viceById(owned.id)?.desc.replace('{n}', String(owned.n)) ?? '';
}

/**
 * The vice slots, each described on hover, focus or a tap. `onSell` adds sell buttons; `held` leaves out empty slots.
 * With `movable`, and only where their order can change a score, a press opens the vice to be moved.
 */
export function ViceBar({ run, onSell, held, movable }: { run: RunState; onSell?: ((i: number) => void) | undefined; held?: boolean; movable?: boolean }) {
  const { open } = useUi();
  const moves = !!movable && orderMatters(run);
  const slots = held ? run.vices.length : Math.max(run.viceSlots, run.vices.length);
  return (
    // Where they do not all go across, they go in two even rows (see screens.css).
    <ul class="vicebar" aria-label={`Vices, ${run.vices.length} of ${run.viceSlots} slots used`} style={{ '--all': slots, '--half': columns(slots, Math.ceil(slots / 2)) }}>
      {Array.from({ length: slots }, (_, i) => {
        const owned = run.vices[i];
        const def = owned && viceById(owned.id);
        if (!owned || !def) return <li key={`empty${i}`} class="slot empty" aria-label="Empty vice slot" />;
        return (
          // With a button under it, the note is placed against the two together, so it never lies on one to clear the other.
          <li key={owned.id} class="slot" data-tip-box={onSell ? true : undefined}>
            {/* iOS does not focus a tapped button, and focus is what holds the description open on touch. */}
            <button
              type="button" class={`vice r-${def.rarity}`} aria-label={`${def.name}, ${def.rarity}. ${plain(viceText(owned))}${moves ? ' Press to move it.' : ''}`}
              onClick={(e) => {
                if (moves) { shut(); open({ id: 'vice', vice: owned.id }); } else e.currentTarget.focus();
              }}
              {...describes(<><strong>{def.name}</strong><em>{def.rarity}</em><p><Say text={viceText(owned)} /></p>{moves && <p class="press">Press to move it.</p>}</>)}
            >
              <ViceIcon icon={def.icon} rarity={def.rarity} />
            </button>
            {onSell && (
              <Button class="sell" onClick={() => onSell(i)} label={`Sell ${def.name} for ${sellPrice(run, i)} gold`}>
                Sell <span class="nowrap">{sellPrice(run, i)} gold</span>
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
