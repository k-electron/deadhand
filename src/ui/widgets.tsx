import { createContext, type ComponentChildren } from 'preact';
import { useContext, useLayoutEffect, useRef } from 'preact/hooks';
import { sellPrice } from '../run/run';
import { viceById } from '../run/vices';
import type { OwnedVice, RunState } from '../shared/types';
import { useUi } from './context';
import { Cut } from './glyphs';
import { Icon, ViceIcon } from './icons';
import { focusFirst, topLayer } from './nav';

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
  name: string; title?: string; sub?: string; onBack?(): void; aside?: ComponentChildren; children: ComponentChildren;
  /** Kept in view under the rest, which scrolls above it rather than beneath it. */
  foot?: ComponentChildren;
}) {
  const ref = useLayerFocus();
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
      {foot ? <><div class="screen-body">{body}</div>{foot}</> : body}
    </div>
  );
}

/** What the app adds to the foot of a sheet a screen draws, such as more settings. */
export const ModalExtra = createContext<ComponentChildren>(null);

export function Modal({ title, onClose, class: cls, children }: {
  title: string; onClose?(): void; class?: string; children: ComponentChildren;
}) {
  const ref = useLayerFocus();
  const extra = useContext(ModalExtra);
  return (
    <div class="veil" ref={ref}>
      <div class={`sheet modal ${cls ?? ''}`} role="dialog" aria-modal="true" aria-label={title}>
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

export function Stat({ icon, value, label }: { icon: string; value: string | number; label: string }) {
  return (
    <div class={`stat stat-${icon}`}>
      <Icon name={icon} />
      <b>{value}</b>
      <span>{label}</span>
    </div>
  );
}

export function HpPips({ hp, max, label }: { hp: number; max: number; label?: string }) {
  return (
    <div class="pips" role="img" aria-label={label ?? `Health ${hp} of ${max}`}>
      {Array.from({ length: max }, (_, i) => <i key={i} class={i < hp ? 'on' : ''}><Icon name="heart" /></i>)}
    </div>
  );
}

export function viceText(owned: OwnedVice): string {
  return viceById(owned.id)?.desc.replace('{n}', String(owned.n)) ?? '';
}

/** The vice slots, with a tooltip on hover or focus. `onSell` adds sell buttons (shop only). */
export function ViceBar({ run, onSell, drop = 'up' }: { run: RunState; onSell?: ((i: number) => void) | undefined; drop?: 'up' | 'down' }) {
  return (
    <ul class={`vicebar drop-${drop}`} aria-label={`Vices, ${run.vices.length} of ${run.viceSlots} slots used`}>
      {Array.from({ length: Math.max(run.viceSlots, run.vices.length) }, (_, i) => {
        const owned = run.vices[i];
        const def = owned && viceById(owned.id);
        if (!owned || !def) return <li key={`empty${i}`} class="slot empty" aria-label="Empty vice slot" />;
        return (
          <li key={owned.id} class="slot">
            {/* iOS does not focus a tapped button, and focus is what shows the description on touch. */}
            <button type="button" class={`vice r-${def.rarity}`} aria-label={`${def.name}, ${def.rarity}. ${viceText(owned)}`} onClick={(e) => e.currentTarget.focus()}>
              <ViceIcon icon={def.icon} rarity={def.rarity} />
            </button>
            <div class="tip" role="tooltip">
              <strong>{def.name}</strong>
              <em>{def.rarity}</em>
              <p>{viceText(owned)}</p>
            </div>
            {onSell && (
              <Button class="sell" onClick={() => onSell(i)} label={`Sell ${def.name} for ${sellPrice(run, i)} gold`}>
                Sell {sellPrice(run, i)}g
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
