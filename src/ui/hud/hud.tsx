import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { emptyPress } from '../../game/input';
import { useUi } from '../context';
import { emptyHandText } from '../disclose';
import { useHintMode } from '../hints/prefs';
import { LessonBar, LessonPanel } from '../tutorial/layer';
import { Toasts, Tutorial, useToasts } from './feed';
import { Actions, DrawPile, drawState, Hand, Preview, SortButtons } from './hand';
import { LightWords } from './light';
import { Purse, Vitals, WaveOrBoss } from './status';
import { Stick } from './stick';
import { useHud } from './use-hud';

export function Hud() {
  const { game } = useUi();
  const touch = game.touch.value;
  // Someone being coached has the unnamed meters named where they are (see ../hints/hints.css).
  const coached = useHintMode() === 'teach';
  const toasts = useToasts();
  const lesson = game.practice.value;
  // At the practice table a part is only there once the lesson has brought it in (see ../tutorial/tutorial.css).
  const taught = useHud(() => {
    const view = game.practice.peek()?.view;
    return view ? `${view.step}|${view.line ?? ''}|${view.shown.join(' ')}` : '';
  }, '').value;
  const [step, line, shown = ''] = taught.split('|');
  const practice = lesson ? ['practice', ...shown.split(' ').filter(Boolean).map((part) => `has-${part}`)] : [];
  // Whatever opened the fight, or resumed it, must not keep the keyboard.
  const paused = game.paused.value;
  useLayoutEffect(() => {
    if (!paused) (document.activeElement as HTMLElement | null)?.blur();
  }, [paused]);

  const told = useRef(0);
  useEffect(() => emptyPress.subscribe((n) => {
    const w = game.hud.peek()?.world;
    // Before the lesson has dealt, there is nothing to say about cards.
    if (!n || !w || performance.now() - told.current < 1500 || game.practice.peek()?.view.shown.includes('cards') === false) return;
    told.current = performance.now();
    const state = drawState(w);
    toasts.push({ text: emptyHandText(w.run.character, state === 'frozen' || state === 'empty' ? state : 'other'), tone: 'bad' });
  }), []);

  return (
    <div class={['hud', coached && 'coached', ...practice].filter(Boolean).join(' ')} data-step={lesson ? step : undefined} data-line={lesson ? line : undefined}>
      <div class="hud-top">
        <Vitals />
        <div class="hud-centre">
          <WaveOrBoss />
          {lesson && <><LessonBar /><LessonPanel /></>}
          <Toasts list={toasts.list} />
          {!lesson && <Tutorial />}
        </div>
        <Purse />
      </div>
      {touch && !game.paused.value && <Stick />}
      <LightWords />
      <div class="hud-bottom">
        <div class="preview-slot"><Preview /></div>
        <div class="table-row">
          <DrawPile />
          <div class="hand-column">
            <Hand onFull={() => toasts.push({ text: 'Five cards at most', tone: 'bad' })} />
          </div>
          <SortButtons />
          <Actions touch={touch} best={!lesson || shown.split(' ').includes('best')} />
        </div>
      </div>
    </div>
  );
}
