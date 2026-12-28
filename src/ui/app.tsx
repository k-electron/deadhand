import { useComputed, useSignal, useSignalEffect } from '@preact/signals';
import { useEffect, useLayoutEffect } from 'preact/hooks';
import { useUi, type Overlay, type Ui } from './context';
import type { Screen } from '../game/contracts';
import { Hud } from './hud/hud';
import { moveFocus, topLayer, type Dir } from './nav';
import { ConfirmModal, DeckModal, MenuModal, PauseModal, PickModal, SettingsModal } from './screens/overlays';
import { Board } from './screens/board';
import { Parlour } from './screens/parlour';
import { Bar, Gunsmith } from './screens/upstairs';
import { Codex } from './screens/codex';
import { End } from './screens/end';
import { MapScreen } from './screens/map';
import { Perks } from './screens/perks';
import { EventScreen, Rest } from './screens/rooms';
import { Reward } from './screens/reward';
import { Setup } from './screens/setup';
import { Shop } from './screens/shop';
import { Title } from './screens/title';
import { Unlocks } from './unlocks';

const ARROWS: Record<string, Dir> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };

function onKey(ui: Ui, e: KeyboardEvent): void {
  const { game } = ui;
  const screen = game.screen.peek().id;
  const layered = ui.overlays.peek().length > 0 || game.paused.peek() || game.pick.peek() !== null;
  // Mid-fight the keyboard belongs to the game's own input.
  if (screen === 'combat' && !layered) return;

  if (e.key === 'Escape' || (e.code === 'KeyP' && screen === 'combat')) {
    // Stops the game's listener from pausing again the moment we resume.
    e.stopPropagation();
    e.preventDefault();
    if (e.repeat || game.pick.peek()) return;
    if (ui.overlays.peek().length) ui.close();
    else if (game.paused.peek()) game.setPaused(false);
    else if (screen === 'setup' || screen === 'parlour') game.goto('title');
    else if (screen === 'perks' || screen === 'codex' || screen === 'board' || screen === 'bar' || screen === 'gunsmith') game.goto('parlour');
    else if (screen === 'map') ui.open({ id: 'menu' });
    return;
  }

  const dir = ARROWS[e.key];
  if (!dir || e.ctrlKey || e.metaKey || e.altKey) return;
  const target = e.target;
  if (target instanceof HTMLInputElement && (target.type === 'range' || target.type === 'text') && (dir === 'left' || dir === 'right')) return;
  const top = topLayer();
  if (!top) return;
  e.preventDefault();
  moveFocus(top, dir);
}

/** How long a new screen ignores presses, so the click or key that ended the last one cannot act on it. */
const SETTLE_MS: Partial<Record<Screen['id'], number>> = { reward: 650, end: 750, map: 300, shop: 300, rest: 300, event: 300 };
/** Keys that press things. Held down, they never carry from one screen to the next. */
const PRESS_KEY = /^(Enter| |[1-9])$/;

function useInputGuard(): boolean {
  const { game } = useUi();
  const guarding = useSignal(false);
  useLayoutEffect(() => {
    let last = game.screen.peek().id;
    let until = 0;
    let timer = 0;
    let frame = 0;
    const stop = (e: Event): void => { e.preventDefault(); e.stopImmediatePropagation(); };
    const onKey = (e: KeyboardEvent): void => {
      if (!PRESS_KEY.test(e.key) || game.screen.peek().id === 'combat') return;
      if (e.repeat || performance.now() < until) stop(e);
    };
    const onClick = (e: Event): void => { if (performance.now() < until) stop(e); };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', onKey, true);
    window.addEventListener('click', onClick, true);
    const unsubscribe = game.screen.subscribe((s) => {
      if (s.id === last) return;
      last = s.id;
      const ms = SETTLE_MS[s.id] ?? 0;
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      until = ms ? Infinity : 0;
      guarding.value = ms > 0;
      if (!ms) return;
      // The wait starts once the screen has been painted, however long that takes.
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          until = performance.now() + ms;
          timer = window.setTimeout(() => { guarding.value = false; }, ms);
        });
      });
    });
    return () => {
      unsubscribe();
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keyup', onKey, true);
      window.removeEventListener('click', onClick, true);
    };
  }, [game]);
  return guarding.value;
}

function ScreenView() {
  const { game } = useUi();
  const s = game.screen.value;
  switch (s.id) {
    case 'title': return <Title />;
    case 'setup': return <Setup />;
    case 'perks': return <Perks />;
    case 'codex': return <Codex />;
    case 'board': return <Board />;
    case 'parlour': return <Parlour />;
    case 'bar': return <Bar />;
    case 'gunsmith': return <Gunsmith />;
    case 'map': return <MapScreen />;
    case 'combat': return <Hud />;
    case 'reward': return <Reward screen={s} />;
    case 'shop': return <Shop screen={s} />;
    case 'rest': return <Rest screen={s} />;
    case 'event': return <EventScreen screen={s} />;
    case 'end': return <End screen={s} />;
  }
}

function OverlayView({ overlay }: { overlay: Overlay }) {
  switch (overlay.id) {
    case 'settings': return <SettingsModal />;
    case 'deck': return <DeckModal />;
    case 'menu': return <MenuModal />;
    case 'confirm': return <ConfirmModal {...overlay} />;
  }
}

export function App() {
  const ui = useUi();
  const { game } = ui;
  const screenId = useComputed(() => game.screen.value.id);
  const settings = game.settings.value;
  const guarding = useInputGuard();

  useSignalEffect(() => {
    void screenId.value;
    ui.closeAll();
  });

  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey(ui, e);
    window.addEventListener('keydown', listener, true);
    return () => window.removeEventListener('keydown', listener, true);
  }, [ui]);

  const layers = [{ key: `screen-${screenId.value}`, node: <ScreenView /> }];
  if (game.paused.value && screenId.value === 'combat') layers.push({ key: 'pause', node: <PauseModal /> });
  ui.overlays.value.forEach((o, i) => layers.push({ key: `${o.id}-${i}`, node: <OverlayView overlay={o} /> }));
  if (game.pick.value) layers.push({ key: 'pick', node: <PickModal pick={game.pick.value} /> });

  const root = ['deadhand', settings.reducedMotion && 'rm', settings.bigSuits && 'big-suits', game.touch.value && 'touch', guarding && 'guarding'];
  return (
    <div class={root.filter(Boolean).join(' ')}>
      {layers.map((l, i) => (
        <div key={l.key} class="layer" inert={i < layers.length - 1}>{l.node}</div>
      ))}
      <Unlocks />
    </div>
  );
}
