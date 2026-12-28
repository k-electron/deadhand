import { useComputed, useSignalEffect } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import { useUi, type Overlay, type Ui } from './context';
import { Hud } from './hud/hud';
import { moveFocus, topLayer, type Dir } from './nav';
import { ConfirmModal, DeckModal, MenuModal, PauseModal, PickModal, SettingsModal } from './screens/overlays';
import { Codex } from './screens/codex';
import { End } from './screens/end';
import { MapScreen } from './screens/map';
import { Perks } from './screens/perks';
import { EventScreen, Rest } from './screens/rooms';
import { Reward } from './screens/reward';
import { Setup } from './screens/setup';
import { Shop } from './screens/shop';
import { Title } from './screens/title';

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
    else if (screen === 'setup' || screen === 'perks' || screen === 'codex') game.goto('title');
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

function ScreenView() {
  const { game } = useUi();
  const s = game.screen.value;
  switch (s.id) {
    case 'title': return <Title />;
    case 'setup': return <Setup />;
    case 'perks': return <Perks />;
    case 'codex': return <Codex />;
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

  const root = ['deadhand', settings.reducedMotion && 'rm', settings.bigSuits && 'big-suits', game.touch.value && 'touch'];
  return (
    <div class={root.filter(Boolean).join(' ')}>
      {layers.map((l, i) => (
        <div key={l.key} class="layer" inert={i < layers.length - 1}>{l.node}</div>
      ))}
    </div>
  );
}
