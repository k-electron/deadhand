// The ways in: one opener for every button and note, and the button itself with its count of new entries.
import { useEffect } from 'preact/hooks';
import { context, tell, unread } from '../../codex';
import { useUi, type Ui } from '../context';
import { codexOpener } from '../describe';
import { Button } from '../widgets';

/** Where the focus was when the Codex first opened, for leaving it all at once. */
let from: HTMLElement | null = null;

const top = (ui: Ui) => ui.overlays.peek().at(-1);

/**
 * Lays the Codex over whatever is there, at an entry or at the front. From inside itself it goes one layer
 * deeper, so Back, Escape and a pad's back step out one page at a time and each page is found as it was left.
 */
export function openCodex(ui: Ui, id?: string): void {
  const { game } = ui;
  const known = id !== undefined && tell(id, context(game.meta.peek(), game.run.peek())) !== null;
  const now = top(ui);
  if (now?.id === 'codex') {
    if (!known || (now.view.k === 'entry' && now.view.id === id)) return;
  } else {
    from = document.activeElement as HTMLElement | null;
  }
  ui.open({ id: 'codex', view: known ? { k: 'entry', id: id! } : { k: 'home' } });
}

/** Puts every page of the Codex away. */
export function closeCodex(ui: Ui): void {
  ui.game.uiSound('click');
  ui.overlays.value = ui.overlays.peek().filter((o) => o.id !== 'codex');
  const back = from;
  // After the layers have handed the focus back among themselves.
  requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => {
    if (back?.isConnected && back !== document.body) back.focus({ preventScroll: true });
  })));
}

/** Offers "More in the Codex" on every note, and lets the map's button open it. */
export function useCodexOpener(): void {
  const ui = useUi();
  useEffect(() => {
    codexOpener.value = (id?: string) => openCodex(ui, id);
    return () => { codexOpener.value = null; };
  }, [ui]);
}

/** The Codex's button, carrying a quiet count of what is new in it. */
export function CodexDoor({ kind, class: cls, note }: { kind?: 'primary' | 'quiet'; class?: string; note?: string }) {
  const ui = useUi();
  const fresh = unread(ui.game.meta.value).length;
  return (
    <Button
      {...(kind ? { kind } : {})}
      class={`codex-door${cls ? ` ${cls}` : ''}`}
      label={fresh ? `Codex, ${fresh} new` : 'Codex'}
      onClick={() => openCodex(ui)}
    >
      <span>Codex</span>
      {fresh > 0 && <b class="codex-count">{fresh}<i> new</i></b>}
      {note && <small>{note}</small>}
    </Button>
  );
}
