import { useLayoutEffect } from 'preact/hooks';
import { useUi } from '../context';
import { Toasts, Tutorial, useToasts } from './feed';
import { Actions, DrawPile, Hand, Preview, SortButtons } from './hand';
import { Purse, Vitals, WaveOrBoss } from './status';
import { Stick } from './stick';

export function Hud() {
  const { game } = useUi();
  const touch = game.touch.value;
  const toasts = useToasts();
  // Whatever opened the fight, or resumed it, must not keep the keyboard.
  const paused = game.paused.value;
  useLayoutEffect(() => {
    if (!paused) (document.activeElement as HTMLElement | null)?.blur();
  }, [paused]);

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
