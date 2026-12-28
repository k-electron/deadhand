import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { emptyPress } from '../../game/input';
import { useUi } from '../context';
import { Toasts, Tutorial, useToasts } from './feed';
import { Actions, DrawPile, drawState, Hand, Preview, SortButtons } from './hand';
import { Purse, Vitals, WaveOrBoss } from './status';
import { Stick } from './stick';

const EMPTY_HAND: Partial<Record<ReturnType<typeof drawState>, string>> = { frozen: 'No cards. The draw is frozen', empty: 'No cards left' };

export function Hud() {
  const { game } = useUi();
  const touch = game.touch.value;
  const toasts = useToasts();
  // Whatever opened the fight, or resumed it, must not keep the keyboard.
  const paused = game.paused.value;
  useLayoutEffect(() => {
    if (!paused) (document.activeElement as HTMLElement | null)?.blur();
  }, [paused]);

  const told = useRef(0);
  useEffect(() => emptyPress.subscribe((n) => {
    const w = game.hud.peek()?.world;
    if (!n || !w || performance.now() - told.current < 1500) return;
    told.current = performance.now();
    toasts.push({ text: EMPTY_HAND[drawState(w)] ?? 'No cards yet. Move to draw', tone: 'bad' });
  }), []);

  return (
    <div class="hud">
      <div class="hud-top">
        <Vitals />
        <div class="hud-centre">
          <WaveOrBoss />
          <Toasts list={toasts.list} />
          <Tutorial />
        </div>
        <Purse />
      </div>
      {touch && !game.paused.value && <Stick />}
      <div class="hud-bottom">
        <div class="preview-slot"><Preview /></div>
        <div class="table-row">
          <DrawPile />
          <div class="hand-column">
            <Hand onFull={() => toasts.push({ text: 'Five cards at most', tone: 'bad' })} />
          </div>
          <SortButtons />
          <Actions touch={touch} />
        </div>
      </div>
    </div>
  );
}
