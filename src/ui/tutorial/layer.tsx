// What the practice table adds to the fight screen: the one panel that says what to do, the ring to walk to, the way
// out, and its two sheets.
import { effect, useSignal } from '@preact/signals';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { viceById } from '../../run/vices';
import { device } from '../../game/input';
import { lens } from '../../render/aim-point';
import { PRACTICE_VICE, STEPS, type Line, type StepId, type View } from '../../tutorial/lesson';
import type { World } from '../../shared/types';
import { useAskFirst } from '../cloud/invite';
import { useUi } from '../context';
import { hintContext } from '../hints/fight';
import { EnemyRing, outline, useMarks } from '../hints/marks';
import { prefs } from '../hints/prefs';
import { useHudEffect } from '../hud/use-hud';
import { OfferFace } from '../offer';
import { Button, Modal } from '../widgets';
import { FINISHED, TAUGHT } from './teach';
import { lastCard, lessonWords } from './words';
import './tutorial.css';

/** A button over a fight: a second thumb gets no click from a browser, and a mouse must not leave focus behind. */
function Tap({ label, urge = false, onTap }: { label: string; urge?: boolean; onTap(): void }) {
  const { game } = useUi();
  const ref = useRef<HTMLButtonElement>(null);
  const go = (): void => { game.uiSound('click'); onTap(); };
  useEffect(() => { if (ref.current) outline(ref.current, urge); }, [urge]);
  return (
    <button
      ref={ref} type="button" class="btn quiet" onClick={go}
      onPointerDown={(e) => e.preventDefault()}
      onPointerUp={(e) => { if (e.pointerType === 'touch' && !e.isPrimary) go(); }}
    >
      {label}
    </button>
  );
}

/**
 * For what is pinned to the table: written as the frame that moved it is drawn. The HUD's own effects wait for the next
 * frame, and would leave a ring a step behind what it is round.
 */
function useFrameEffect(write: (w: World) => void): void {
  const { game } = useUi();
  const latest = useRef(write);
  latest.current = write;
  useEffect(() => effect(() => {
    const frame = game.hud.value;
    if (frame) latest.current(frame.world);
  }), []);
}

const EDGE = 14;

/** Where to walk, on the floor; off the screen it waits at the edge. */
function spotOnScreen(view: View, frame: DOMRect): { x: number; y: number; r: number } | null {
  const spot = view.spot;
  const to = lens.toScreen;
  if (!spot || !to) return null;
  const at = to(spot.x, spot.y);
  const r = Math.abs(to(spot.x + 40, spot.y).x - at.x);
  // Clear of the edge, so a waiting ring is not read as half gone.
  return {
    x: Math.max(r + EDGE, Math.min(frame.width - r - EDGE, at.x - frame.left)),
    y: Math.max(r + EDGE, Math.min(frame.height - r - EDGE, at.y - frame.top)),
    r,
  };
}

function Spot() {
  const { game } = useUi();
  const ref = useRef<HTMLElement>(null);
  useFrameEffect(() => {
    const el = ref.current;
    const view = game.practice.peek()?.view;
    const hud = el?.closest('.hud');
    if (!el) return;
    const at = view && hud && !game.sheet.peek() ? spotOnScreen(view, hud.getBoundingClientRect()) : null;
    outline(el, !!at);
    if (!at) return;
    el.style.width = el.style.height = `${Math.round(at.r * 2)}px`;
    el.style.translate = `${Math.round(at.x - at.r)}px ${Math.round(at.y - at.r)}px`;
  });
  return <i class="lesson-spot" ref={ref} aria-hidden="true" />;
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
  if (!lesson) return null;
  const { index, nudge } = lesson.view;
  return (
    <div class={game.sheet.value ? 'lesson-bar under' : 'lesson-bar'}>
      <span class="lesson-pips" role="img" aria-label={`Practice ${index + 1} of ${STEPS.length}`}>
        {STEPS.map((step, i) => <i key={step} class={i < index ? 'done' : i === index ? 'now' : ''} />)}
      </span>
      <Tap label="Skip step" urge={nudge === 2} onTap={() => game.skipStep()} />
      <Tap label="Leave" onTap={() => game.endPractice()} />
    </div>
  );
}

/** New words take the old ones' place where they stand, one fading in as the other fades out. */
function put(box: HTMLElement, text: string, tick: boolean): void {
  const key = `${tick ? '+' : ''}${text}`;
  if (box.dataset.said === key) return;
  box.dataset.said = key;
  const now = box.lastElementChild;
  while (box.firstElementChild && box.firstElementChild !== now) box.firstElementChild.remove();
  now?.classList.replace('is', 'was');
  const next = document.createElement('span');
  next.className = tick ? 'is ticked' : 'is';
  const words = document.createElement('span');
  words.textContent = text;
  next.append(words);
  box.append(next);
}

const STUCK = 'Stuck? Skip step moves you on.';
/** Real seconds something has to be under the panel before it goes to its other place, and clear before it returns. */
const LEAVE_AFTER = 0.35;
const RETURN_AFTER = 1.2;
/** This few enemies are each what the words are about; a crowd is all over the table, wherever the words stand. */
const FEW = 3;
/** The player is drawn a good deal larger than the body that is hit: this much of them, in table units, is them. */
const DRAWN = 34;
/** An edge this far into the panel's place, in pixels, hides nothing that matters. */
const GRAZE = 3;
/** What a sum takes above the bottom of its slot, on a short screen and a tall one, with a little air. */
const SUM_SHORT = 52;
const SUM_TALL = 62;

interface Box { left: number; top: number; right: number; bottom: number }

/**
 * What a panel drawn in `box` would hide: 2 the player, 1 what the words are about or a thumb on the stick, 0 nothing
 * that matters.
 */
function hides(w: World, view: View, frame: DOMRect, stick: Box | undefined, box: Box): 0 | 1 | 2 {
  const to = lens.toScreen;
  if (!to) return 0;
  const zoom = Math.abs(to(w.player.x + 100, w.player.y).x - to(w.player.x, w.player.y).x) / 100;
  const under = (x: number, y: number, r: number): boolean =>
    x + r > box.left + GRAZE && x - r < box.right - GRAZE && y + r > box.top + GRAZE && y - r < box.bottom - GRAZE;
  const seen = (o: { x: number; y: number; r: number }): boolean => {
    const at = to(o.x, o.y);
    return under(at.x, at.y, o.r * zoom);
  };
  if (seen({ x: w.player.x, y: w.player.y, r: DRAWN })) return 2;
  const spot = spotOnScreen(view, frame);
  // An edge of the ring under it still reads as a ring: its middle half is what must be seen.
  if (spot && under(spot.x + frame.left, spot.y + frame.top, spot.r / 2)) return 1;
  if (stick && stick.right > box.left && stick.left < box.right && stick.bottom > box.top && stick.top < box.bottom) return 1;
  const alive = w.enemies.filter((e) => !e.dead);
  return alive.some((e) => (e.id === view.marks.foe || alive.length <= FEW) && seen(e)) ? 1 : 0;
}

/**
 * The one place the lesson speaks from: at the top, under the way out, always as wide and as tall. The small row over
 * the instruction is for what was just learned, or what has just happened to the player. It has one other place, low
 * over the table, for when it would hide the player or what it is talking about.
 */
export function LessonPanel() {
  const { game } = useUi();
  const panel = useRef<HTMLDivElement>(null);
  const over = useRef<HTMLParagraphElement>(null);
  const main = useRef<HTMLParagraphElement>(null);
  const flash = useRef<HTMLElement>(null);
  const said = useSignal('');
  const marks = useMarks();
  const passed = useRef<Line | null>(null);
  const place = useRef({ at: false, away: false, since: null as number | null, by: 0 });

  /** A step done is felt: a sound, and a light over the panel; more of both for the last one. */
  const celebrate = (step: StepId): void => {
    const big = step === 'flush';
    game.uiSound(big ? 'reward' : 'buy');
    if (game.settings.peek().reducedMotion || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    flash.current?.animate([{ opacity: 0 }, { opacity: big ? 1 : .7, offset: .15 }, { opacity: 0 }], { duration: big ? 1100 : 500, easing: 'ease-out' });
  };

  const move = (w: World, view: View, hud: Element, el: HTMLElement): void => {
    const p = place.current;
    const frame = hud.getBoundingClientRect();
    const home = el.parentElement!.getBoundingClientRect();
    // Low over the table, above where the sum of a picked hand stands. Measured up from the bottom of its slot, which
    // stays put, by as much as the sum is tall: the place is the same whether there is one or not.
    const sum = hud.querySelector('.preview-slot')?.getBoundingClientRect();
    let floor = (sum?.height ? sum.bottom : frame.bottom - 130) - (frame.height <= 560 ? SUM_SHORT : SUM_TALL);
    // And over the buttons, where a narrow screen has them reach in under it.
    const acts = hud.querySelector('.actions')?.getBoundingClientRect();
    if (acts?.height && acts.left < home.right && acts.right > home.left) floor = Math.min(floor, acts.top - 6);
    const by = Math.max(0, Math.round(floor - home.bottom));
    const away: Box = { left: home.left, right: home.right, top: home.top + by, bottom: home.bottom + by };
    // Coming back asks for a little air, so that something at the very edge cannot send it to and fro.
    const air = p.at && p.away ? 10 : 0;
    const wide = { left: home.left - air, right: home.right + air, top: home.top - air, bottom: home.bottom + air };
    const stick = hud.querySelector('.stick.live')?.getBoundingClientRect();
    const hid = (box: Box): number => hides(w, view, frame, stick, box);
    // It goes where less is hidden, and comes back when its own place is clear or the other one has become the worse.
    // Nowhere else to go on a screen with no room between.
    let want = false;
    let worse = false;
    if (by > home.height / 2) {
      const here = hid(p.away ? wide : home);
      const there = hid(away);
      // Its other place is never taken, nor kept, over the player.
      want = p.away ? there < 2 && here > 0 && here >= there : here > there;
      worse = p.away && (there > here || there === 2);
      // Whoever is still arriving is not yet where they will be: the place is chosen once they are there. Only the
      // player, covered, cannot wait.
      if (w.enemies.some((e) => !e.dead && e.spawnT > 0) && (p.away ? there : here) < 2) want = p.away;
    }
    // As it first appears it stands where it belongs, without having to travel there.
    if (!lens.toScreen) return;
    const first = !p.at;
    p.at = true;
    if (want === p.away) p.since = null;
    else {
      p.since ??= w.realTime;
      // What is being covered is uncovered as soon as it was covered; a place merely come free waits longer.
      if (first || w.realTime - p.since >= (want || worse ? LEAVE_AFTER : RETURN_AFTER)) {
        p.away = want;
        p.since = null;
      }
    }
    const to = p.away ? by : 0;
    if (to === p.by) return;
    p.by = to;
    el.style.transition = first ? 'none' : '';
    el.style.translate = `0 ${to}px`;
  };

  const write = (w: World, placed: boolean): void => {
    const sheet = game.sheet.peek();
    const lesson = game.practice.peek();
    const el = panel.current;
    const hud = el?.closest('.hud');
    if (!lesson || !el || !hud || !over.current || !main.current) return;
    const view = lesson.view;
    marks.light(hud, w, sheet ? null : view.marks);
    // The words stay as they are under a sheet, so that they are there the moment it goes.
    if (sheet) return;
    el.dataset.step = view.step;
    el.dataset.line = view.line ?? '';
    el.dataset.nudge = String(view.nudge);
    const c = hintContext(game, w.hand.cards.length);
    const words = (line: Line): string => lessonWords(line, c);
    // What was learned stands alone at first; then it moves up and the next thing to do takes its place. Once up it
    // stays up, even while there is nothing to ask, as while a thrown hand is in the air.
    const news = view.result !== passed.current;
    const alone = !view.line && !!view.result && (news || main.current.dataset.said === `+${words(view.result)}`);
    const now = view.line ?? (alone ? view.result : null);
    if (now) put(main.current, words(now), !view.line);
    const learned = !view.aside && !alone && !!view.result;
    const small = view.aside ? words(view.aside) : learned ? words(view.result!) : view.nudge === 2 ? STUCK : '';
    put(over.current, small, learned);
    const say = [view.aside || view.nudge === 2 || (news && view.line) ? small : '', now ? words(now) : ''].filter(Boolean).join(' ');
    if (news) {
      passed.current = view.result;
      const step = view.result?.replace(/-done$/, '') as StepId | undefined;
      if (step && lesson.taught.has(step)) celebrate(step);
      said.value = say;
    } else if (now && words(now) !== said.peek() && !said.peek().endsWith(words(now))) said.value = say;
    else if (view.aside && !said.peek().startsWith(small)) said.value = say;
    if (placed) move(w, view, hud, el);
  };
  useHudEffect((w) => write(w, true));
  useFrameEffect((w) => {
    const hud = panel.current?.closest('.hud');
    const lesson = game.practice.peek();
    if (hud && lesson) marks.circle(w, hud, game.sheet.peek() ? undefined : lesson.view.marks.foe);
  });
  // The words are there when the table first shows. Where they stand waits for the first frame, which knows where
  // the player is on screen.
  useLayoutEffect(() => {
    const lesson = game.practice.peek();
    if (lesson) write(lesson.world, false);
  }, []);

  return (
    <>
      <Spot />
      <EnemyRing marks={marks} />
      <div class="lesson-slot">
        {/* Hidden in the same render that puts a sheet up or takes it away: an effect would be a frame behind it. */}
        <div class={game.sheet.value ? 'lesson-panel under' : 'lesson-panel'} ref={panel} aria-hidden="true">
          <p class="lesson-over" ref={over} />
          <p class="lesson-main" ref={main} />
          <i class="lesson-flash" ref={flash} />
        </div>
      </div>
      <p class="coach-live" role="status">{said}</p>
    </>
  );
}

function learnHint(game: ReturnType<typeof useUi>['game'], key: string): void {
  game.learn(`c${prefs.peek().round}:x:${key}`);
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
    <Modal title="A reward" class="list lesson-sheet lesson-vice">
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
  const askFirst = import.meta.env.VITE_PUTER_APP ? useAskFirst() : null;
  const leave = (play: boolean) => (): void => {
    if (!armed()) return;
    // A first run: someone who has not said whether to sign in is asked on the title, and then goes to it.
    if (play && askFirst && !game.hasSavedRun.peek() && game.meta.peek().runs === 0) {
      game.endPractice();
      askFirst(() => game.startRun({ character: 'gunslinger', sidearm: 'peacemaker', stake: 0 }));
    } else game.endPractice(play);
  };
  const card = lastCard(game.practice.peek()?.taught.has('flush') ?? false);
  return (
    <Modal title="You're ready" class="list lesson-sheet lesson-end">
      <p class="lesson-warm">{card.warm}</p>
      <ul class="lesson-run">
        {card.lines.map((line) => <li key={line}>{line}</li>)}
      </ul>
      <Button kind="primary" class="big" autofocus onClick={leave(true)}>
        Play for real
        {game.hasSavedRun.value && <small>continues your saved run</small>}
      </Button>
      <Button kind="quiet" onClick={leave(false)}>Back to title</Button>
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
