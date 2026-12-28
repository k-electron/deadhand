// What the practice table adds to the fight screen: the words, the ring to walk to, the way out, and its two sheets.
import { useEffect, useRef } from 'preact/hooks';
import { viceById } from '../../run/vices';
import { device } from '../../game/input';
import { lens } from '../../render/aim-point';
import { PRACTICE_VICE, STEPS } from '../../tutorial/lesson';
import { useUi } from '../context';
import { FightHints, hintContext, type Script } from '../hints/fight';
import { prefs } from '../hints/prefs';
import { useHudEffect } from '../hud/use-hud';
import { OfferFace } from '../offer';
import { Button, Modal } from '../widgets';
import { FINISHED, TAUGHT } from './teach';
import { lessonWords } from './words';
import './tutorial.css';

/** A button over a fight: a second thumb gets no click from a browser, and a mouse must not leave focus behind. */
function Tap({ label, class: cls, onTap }: { label: string; class?: string; onTap(): void }) {
  const { game } = useUi();
  const go = (): void => { game.uiSound('click'); onTap(); };
  return (
    <button
      type="button" class={`btn quiet${cls ? ` ${cls}` : ''}`} onClick={go}
      onPointerDown={(e) => e.preventDefault()}
      onPointerUp={(e) => { if (e.pointerType === 'touch' && !e.isPrimary) go(); }}
    >
      {label}
    </button>
  );
}

const EDGE = 14;

/** Where to walk, on the floor; off the screen it waits at the edge. */
function Spot() {
  const { game } = useUi();
  const ref = useRef<HTMLElement>(null);
  useHudEffect(() => {
    const el = ref.current;
    const spot = game.practice.peek()?.view.spot;
    const hud = el?.closest('.hud');
    const to = lens.toScreen;
    if (!el) return;
    el.hidden = !spot || !hud || !to;
    if (!spot || !hud || !to) return;
    const frame = hud.getBoundingClientRect();
    const at = to(spot.x, spot.y);
    const r = Math.abs(to(spot.x + 40, spot.y).x - at.x);
    // Clear of the edge, so a waiting ring is not read as half gone.
    const x = Math.max(r + EDGE, Math.min(frame.width - r - EDGE, at.x - frame.left));
    const y = Math.max(r + EDGE, Math.min(frame.height - r - EDGE, at.y - frame.top));
    el.style.width = el.style.height = `${Math.round(r * 2)}px`;
    el.style.translate = `${Math.round(x - r)}px ${Math.round(y - r)}px`;
  });
  return <i class="lesson-spot" ref={ref} aria-hidden="true" hidden />;
}

export function LessonBar() {
  const { game } = useUi();
  void game.hud.value;
  const lesson = game.practice.value;
  // What has been done is told to the hints as it happens, so leaving half way loses none of it.
  const told = useRef(0);
  useEffect(() => {
    if (!lesson || lesson.taught.size === told.current) return;
    told.current = lesson.taught.size;
    for (const step of lesson.taught) for (const key of TAUGHT[step]) learnHint(game, key);
  });
  if (!lesson || game.sheet.value) return null;
  const { index, nudge } = lesson.view;
  return (
    <>
      <Spot />
      <div class="lesson-bar">
        <span>Practice {index + 1} of {STEPS.length}</span>
        <Tap label="Skip step" class={nudge === 2 ? 'urge' : ''} onTap={() => game.skipStep()} />
        <Tap label="Leave" onTap={() => game.endPractice()} />
      </div>
      {nudge === 2 && <p class="lesson-stuck" role="status">Stuck? Skip step moves you on.</p>}
    </>
  );
}

function learnHint(game: ReturnType<typeof useUi>['game'], key: string): void {
  game.learn(`c${prefs.peek().round}:x:${key}`);
}

export function LessonWords() {
  const { game } = useUi();
  void game.hud.value;
  const view = game.practice.value?.view;
  const script: Script = (w) => {
    const view = game.practice.peek()?.view;
    if (!view?.line || game.sheet.peek()) return { shown: null, said: '' };
    return { shown: { key: `lesson:${view.step}`, marks: view.marks }, said: lessonWords(view.line, hintContext(game, w.hand.cards.length)) };
  };
  return (
    <div class="lesson-words" data-nudge={view?.nudge} data-step={view?.step} data-line={view?.line}>
      <FightHints script={script} />
    </div>
  );
}

/** Presses still on their way from the fight must not answer a sheet the moment it opens. */
function useArmed(ms: number): () => boolean {
  const since = useRef(performance.now());
  return () => performance.now() - since.current > ms;
}

function ViceReward() {
  const { game } = useUi();
  const armed = useArmed(600);
  const vice = viceById(PRACTICE_VICE)!;
  const info = { title: vice.name, text: vice.desc, icon: vice.icon, rarity: vice.rarity };
  // A pad has no way onto a word, so it is told nothing about them.
  const read = game.touch.value ? 'Tap' : device.value === 'pad' ? null : 'Hover over';
  return (
    <Modal title="A reward" class="list lesson-sheet">
      <p class="lesson-why">Winning a fight pays a reward.</p>
      {/* Not itself the button: its dotted words are there to be tried, and trying one must not take it. */}
      <div class={`sheet offer kind-vice r-${vice.rarity}`}>
        <OfferFace offer={{ kind: 'vice', viceId: vice.id }} info={info} />
      </div>
      <p class="lesson-small">Mult multiplies your hit: this adds 8 to it.</p>
      {read && <p class="lesson-small lesson-dotted">{read} a dotted word to see what it means.</p>}
      <Button kind="primary" class="big" autofocus onClick={() => { if (armed()) game.takePracticeReward(); }}>Take it</Button>
      <div class="lesson-ways">
        <Button kind="quiet" onClick={() => game.skipStep()}>Skip step</Button>
        <Button kind="quiet" onClick={() => game.endPractice()}>Leave</Button>
      </div>
    </Modal>
  );
}

function LastCard() {
  const { game } = useUi();
  const armed = useArmed(1000);
  // Reaching it is finishing, whichever way it is then left.
  useEffect(() => {
    for (const key of TAUGHT.end) learnHint(game, key);
    game.learn(FINISHED);
  }, []);
  const leave = (play: boolean) => (): void => { if (armed()) game.endPractice(play); };
  return (
    <Modal title="How a run goes" class="list lesson-sheet">
      <ul class="lesson-run">
        <li>A run is one game. Die, and you start again.</li>
        <li>Pick your path on a map of fights and shops.</li>
        <li>There are 3 acts. A boss ends each one.</li>
        <li>Gold is spent in shops during a run. Markers are kept after it.</li>
      </ul>
      <Button kind="primary" class="big" autofocus onClick={leave(true)}>
        Play for real
        {game.hasSavedRun.value && <small>continues your saved run</small>}
      </Button>
      <Button class="big" onClick={leave(false)}>Back to title</Button>
    </Modal>
  );
}

export function PracticeSheet() {
  const { game } = useUi();
  return game.sheet.value === 'vice' ? <ViceReward /> : <LastCard />;
}

export function PracticePause() {
  const { game } = useUi();
  return (
    <Modal title="Practice paused" class="list pause">
      <Button kind="primary" autofocus onClick={() => game.setPaused(false)}>Keep going</Button>
      {game.sheet.value !== 'end' && <Button onClick={() => game.skipStep()}>Skip this step</Button>}
      <Button onClick={() => game.endPractice()}>Leave the tutorial</Button>
      <p class="lesson-small">Nothing here counts. Your saved run is as you left it.</p>
    </Modal>
  );
}
