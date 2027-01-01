import { computed, useComputed, useSignal, useSignalEffect } from '@preact/signals';
import { useEffect, useLayoutEffect } from 'preact/hooks';
import { useUi, type Overlay, type Ui } from './context';
import type { Screen } from '../game/contracts';
import { padName } from '../game/bindings';
import { capture, controls, device, listenPad, padStyle, type MenuCommand } from '../game/input';
import { Hud } from './hud/hud';
import { useCodexOpener } from './codex/door';
import { ComfortRows, comfort } from './comfort';
import { ControlsModal } from './controls';
import { Descriptions } from './describe';
import { focusFirst, moveFocus, topLayer, type Dir } from './nav';
import { CloudOverlay } from './cloud/gate';
import { AskModal, CloudMoment } from './cloud/invite';
import { AppButtons, InstallModal } from './install';
import { ProfilesModal, ProfilesRow } from './profiles';
import { useSystemBack } from './system-back';
import { ResetDone, ResetModal, ResetMoment, ResetRow } from './reset';
import { TransferModal } from './transfer';
import { ConfirmModal, DeckModal, MenuModal, PauseModal, PickModal, SettingsModal, ViceModal } from './screens/overlays';
import { Board } from './screens/board';
import { Parlour } from './screens/parlour';
import { Bar, Gunsmith } from './screens/upstairs';
import { Codex } from './screens/codex';
import { End } from './screens/end';
import { DoorModal, MapScreen } from './screens/map';
import { Perks } from './screens/perks';
import { EventScreen, Rest } from './screens/rooms';
import { Reward } from './screens/reward';
import { Setup } from './screens/setup';
import { Shop } from './screens/shop';
import { Title } from './screens/title';
import { tall, Turn } from './turn';
import { Unlocks } from './unlocks';
import { PracticePause, PracticeSheet } from './tutorial/layer';
import { Button, ModalExtra } from './widgets';

const ARROWS: Record<string, Dir> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };

/** One step out of wherever the menus are. */
function back(ui: Ui): void {
  const { game } = ui;
  const screen = game.screen.peek().id;
  // The Codex lies over even the picker, and steps back a page at a time.
  if (ui.overlays.peek().at(-1)?.id === 'codex') { ui.close(); return; }
  // The picker lies over everything else; backing out of it costs nothing while it has not been confirmed.
  if (game.pick.peek()) { game.cancelPick(); return; }
  if (ui.overlays.peek().length) ui.close();
  else if (game.paused.peek()) game.setPaused(false);
  // A reward in practice is stepped over to the pause menu; the last card is left for the title.
  else if (game.sheet.peek() === 'vice') game.setPaused(true);
  else if (game.sheet.peek() === 'end') game.endPractice();
  else if (screen === 'setup' || screen === 'parlour') game.goto('title');
  else if (screen === 'perks' || screen === 'codex' || screen === 'board' || screen === 'bar' || screen === 'gunsmith') game.goto('parlour');
  else if (screen === 'map') ui.open({ id: 'menu' });
}

function onKey(ui: Ui, e: KeyboardEvent): void {
  const { game } = ui;
  const screen = game.screen.peek().id;
  const layered = ui.overlays.peek().length > 0 || game.paused.peek() || game.pick.peek() !== null || game.sheet.peek() !== null;
  // Mid-fight the keyboard belongs to the game's own input, and while rebinding, to the rebinding.
  if ((screen === 'combat' && !layered) || capture.peek()) return;

  // A letter typed into the Codex's search is not the pause key.
  if (e.key === 'Escape' || (controls.peek().keys.pause.includes(e.code) && screen === 'combat' && !(e.target instanceof HTMLInputElement))) {
    // Stops the game's listener from pausing again the moment we resume.
    e.stopPropagation();
    e.preventDefault();
    if (!e.repeat) back(ui);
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

/** The pad does in the menus what arrows, Enter and Escape do. */
function onPad(ui: Ui, command: MenuCommand): void {
  // Behind the turn screen there is nothing to see, so nothing to press.
  if (tall.peek()) return;
  const top = topLayer();
  if (command === 'back') return back(ui);
  if (command === 'start') {
    const { game } = ui;
    if (ui.overlays.peek().length || game.paused.peek() || game.sheet.peek() || game.screen.peek().id === 'map') back(ui);
    return;
  }
  if (!top) return;
  const at = document.activeElement as HTMLElement | null;
  const inside = !!at && top.contains(at);
  if (command === 'confirm') {
    if (inside) at.click();
    else focusFirst(top);
  } else if (inside && at instanceof HTMLInputElement && at.type === 'range' && (command === 'left' || command === 'right')) {
    if (command === 'left') at.stepDown();
    else at.stepUp();
    at.dispatchEvent(new Event('input', { bubbles: true }));
  } else {
    moveFocus(top, command);
  }
}

/** The right stick reads on through long lists and text that focus alone would not reach. */
function scrollTop(amount: number): void {
  const top = topLayer();
  const box = top && [...top.querySelectorAll<HTMLElement>('.deck-grid, .board-scroll, .notes, .modal, .screen-body, .screen')]
    .find((el) => el.scrollHeight > el.clientHeight + 4);
  box?.scrollBy(0, amount * 14);
}

/** How long a new screen ignores presses, so the click or key that ended the last one cannot act on it. */
const SETTLE_MS: Partial<Record<Screen['id'], number>> = { reward: 650, end: 750, map: 300, shop: 300, rest: 300, event: 300 };
/** Someone still hammering the last screen's button starts the wait again, up to this long in all. */
const SETTLE_MOST_MS = 2000;
/** Keys that press things. Held down, they never carry from one screen to the next. */
const PRESS_KEY = /^(Enter| |[1-9])$/;

function useInputGuard(): boolean {
  const { game } = useUi();
  const guarding = useSignal(false);
  useLayoutEffect(() => {
    let last: string = game.screen.peek().id;
    let until = 0;
    let ms = 0;
    let latest = 0;
    let timer = 0;
    let frame = 0;
    const stop = (e: Event): void => { e.preventDefault(); e.stopImmediatePropagation(); };
    const onKey = (e: KeyboardEvent): void => {
      if (!PRESS_KEY.test(e.key) || game.screen.peek().id === 'combat') return;
      if (e.repeat || performance.now() < until) stop(e);
      if (e.type === 'keydown' && !e.repeat) again();
    };
    const wait = (): void => {
      until = Math.min(performance.now() + ms, latest);
      clearTimeout(timer);
      timer = window.setTimeout(() => { guarding.value = false; }, until - performance.now());
    };
    const again = (): void => { if (until !== Infinity && performance.now() < until) wait(); };
    const onClick = (e: Event): void => {
      if (performance.now() >= until) return;
      stop(e);
      again();
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', onKey, true);
    window.addEventListener('click', onClick, true);
    // The stairs and the laws are drawn in the map's place, so a second press could take one unread.
    const where = computed(() => {
      const { id } = game.screen.value;
      void game.rev.value;
      const up = game.run.value?.beyond;
      return { id, at: id === 'map' && up ? `${id} ${up.mode} ${up.floor} ${up.choosing}` : id };
    });
    const unsubscribe = where.subscribe((s) => {
      if (s.at === last) return;
      last = s.at;
      ms = SETTLE_MS[s.id] ?? 0;
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      until = ms ? Infinity : 0;
      guarding.value = ms > 0;
      if (!ms) return;
      // The wait starts once the screen has been painted, however long that takes.
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          latest = performance.now() + SETTLE_MOST_MS;
          wait();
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

function SettingsExtra() {
  const { open } = useUi();
  return (
    <>
      <ComfortRows />
      <ProfilesRow />
      <div class="settings-more">
        <Button onClick={() => open({ id: 'controls' })}>Controls</Button>
        <AppButtons />
      </div>
      <ResetRow />
    </>
  );
}

function OverlayView({ overlay }: { overlay: Overlay }) {
  switch (overlay.id) {
    case 'settings': return <ModalExtra.Provider value={<SettingsExtra />}><SettingsModal /></ModalExtra.Provider>;
    case 'deck': return <DeckModal />;
    case 'menu': return <MenuModal />;
    case 'confirm': return <ConfirmModal {...overlay} />;
    case 'controls': return <ControlsModal />;
    case 'install': return <InstallModal />;
    case 'transfer': return <TransferModal />;
    case 'profiles': return <ProfilesModal />;
    case 'reset': return <ResetModal profile={overlay.profile} />;
    case 'reset-done': return <ResetDone profile={overlay.profile} />;
    case 'cloud': case 'choice': case 'cloud-delete': return import.meta.env.VITE_PUTER_APP ? <CloudOverlay which={overlay.id} /> : null;
    case 'cloud-ask': return import.meta.env.VITE_PUTER_APP ? <AskModal then={overlay.then} /> : null;
    case 'codex': return <Codex view={overlay.view} />;
    case 'door': return <DoorModal node={overlay.node} />;
    case 'vice': return <ViceModal vice={overlay.vice} />;
  }
}

export function App() {
  const ui = useUi();
  const { game } = ui;
  const screenId = useComputed(() => game.screen.value.id);
  const settings = game.settings.value;
  const guarding = useInputGuard();
  useSystemBack(ui, back);
  useCodexOpener();

  useSignalEffect(() => {
    // The question put as the lesson is left is opened while the screen changes under it, and stays.
    if (screenId.value === 'title' && ui.overlays.peek().every((o) => o.id === 'cloud-ask')) return;
    ui.closeAll();
  });

  useEffect(() => listenPad({
    command: (c) => onPad(ui, c),
    scroll: scrollTop,
  }), [ui]);

  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey(ui, e);
    window.addEventListener('keydown', listener, true);
    return () => window.removeEventListener('keydown', listener, true);
  }, [ui]);

  const layers = [{ key: `screen-${screenId.value}`, node: <ScreenView /> }];
  if (game.sheet.value) layers.push({ key: 'sheet', node: <PracticeSheet /> });
  if (game.paused.value && screenId.value === 'combat') {
    layers.push({ key: 'pause', node: game.practice.value ? <PracticePause /> : <PauseModal /> });
  }
  const over = ui.overlays.value.map((o, i) => ({ key: `${o.id}-${i}`, node: <OverlayView overlay={o} />, book: o.id === 'codex' }));
  layers.push(...over.filter((l) => !l.book));
  if (game.pick.value) layers.push({ key: 'pick', node: <PickModal pick={game.pick.value} /> });
  // Opened from a word on the picker, the Codex has to lie over it.
  layers.push(...over.filter((l) => l.book));

  const pad = device.value === 'pad';
  const { text, thumb } = comfort.value;
  const root = ['deadhand', settings.reducedMotion && 'rm', settings.bigSuits && 'big-suits', game.touch.value && 'touch', pad && 'pad', guarding && 'guarding', text && `text-${text}`, thumb !== 'both' && `thumb-${thumb}`];
  const menu = screenId.value !== 'combat' || layers.length > 1;
  return (
    <div class={root.filter(Boolean).join(' ')}>
      {layers.map((l, i) => (
        <div key={l.key} class="layer" inert={i < layers.length - 1 || tall.value}>{l.node}</div>
      ))}
      <Descriptions />
      <Unlocks />
      <ResetMoment />
      {import.meta.env.VITE_PUTER_APP && <CloudMoment />}
      <Turn />
      {pad && menu && <p class="pad-hint" aria-hidden="true"><kbd>{padName(0, padStyle.value)}</kbd> Select <kbd>{padName(1, padStyle.value)}</kbd> Back</p>}
    </div>
  );
}
