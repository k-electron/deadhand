import type { ReadonlySignal } from '@preact/signals';
import type { MasteryGain } from '../run/mastery';
import type { Lesson, Sheet } from '../tutorial/lesson';
import type {
  CardPick, CharacterId, EventOutcome, EventView, GameEvent, LawId, MetaState, Offer, RunState, Settings, ShopState, SidearmId, Vec, World,
} from '../shared/types';

export interface GameRenderer {
  /** Called when a room begins or ends (null shows the idle table behind menus). */
  setWorld(w: World | null): void;
  /** Draw one frame. realDt drives camera and particles that ignore world time. */
  frame(w: World | null, events: readonly GameEvent[], realDt: number): void;
  screenToWorld(x: number, y: number): Vec;
  worldToScreen(x: number, y: number): Vec;
  applySettings(s: Settings): void;
  resize(): void;
}

export interface GameAudio {
  /** Must be called from a user gesture before anything is heard. */
  unlock(): void;
  /** Once per frame. timeScale muffles and slows the music. */
  frame(w: World | null, events: readonly GameEvent[], realDt: number): void;
  ui(sound: 'hover' | 'click' | 'deny' | 'buy' | 'reward' | 'card' | 'victory' | 'defeat'): void;
  /** `act` is the run's, so that a screen outside a fight sounds like where the player is. */
  setScene(scene: 'menu' | 'map' | 'fight' | 'elite' | 'boss' | 'shop' | 'end', act?: number): void;
  applySettings(s: Settings): void;
}

export type Screen =
  | { id: 'title' }
  | { id: 'setup' }
  | { id: 'perks' }
  | { id: 'codex' }
  | { id: 'board' }
  | { id: 'parlour' }
  | { id: 'bar' }
  | { id: 'gunsmith' }
  | { id: 'map' }
  | { id: 'combat' }
  | { id: 'reward'; gold: number; choices: Offer[]; taken: boolean; message?: string; /** Won behind a marked door in an act whose Ace was already held. */ spare?: boolean }
  | { id: 'shop'; shop: ShopState; message?: string }
  | { id: 'rest'; outcome?: EventOutcome }
  | { id: 'event'; event: EventView; outcome?: EventOutcome }
  | { id: 'end'; won: boolean; markers: number; unlocked: string[]; done: string[]; mastery?: MasteryGain | null; stairs?: boolean };

/** A contract just completed, for the toast. */
export interface Unlock { id: string; name: string; prize: string; markers: number }

/** What combat HUD components read each frame. A fresh object per frame; keep components cheap. */
export interface HudFrame { world: World; tick: number }

/** The UI reads signals and calls actions. It never mutates run, world or meta itself. */
export interface GameController {
  screen: ReadonlySignal<Screen>;
  run: ReadonlySignal<RunState | null>;
  /** Bumped after every run mutation, since run is mutated in place. Read it to subscribe. */
  rev: ReadonlySignal<number>;
  meta: ReadonlySignal<MetaState>;
  settings: ReadonlySignal<Settings>;
  hud: ReadonlySignal<HudFrame | null>;
  /** Recent events for HUD toasts; replaced each frame that has any. */
  events: ReadonlySignal<readonly GameEvent[]>;
  paused: ReadonlySignal<boolean>;
  touch: ReadonlySignal<boolean>;
  hasSavedRun: ReadonlySignal<boolean>;
  /** Why the player was sent back to the title, e.g. the run moved to another tab. */
  notice: ReadonlySignal<string | null>;
  /** Something the player is told until they close it, such as what an upgrade reset. */
  message: ReadonlySignal<string | null>;
  closeMessage(): void;
  /** The progress stored here is from a newer version than this one: nothing can be played or kept until it updates. */
  outdated: ReadonlySignal<boolean>;
  /** Card pick waiting for the player, shown as a modal deck picker over the current screen. */
  pick: ReadonlySignal<CardPick | null>;
  /**
   * The run as it will stand if the pending pick is confirmed: what it costs is paid then, and until then it can be
   * cancelled. Null when there is nothing left to back out of, as for a pick saved already paid for.
   */
  draft: ReadonlySignal<RunState | null>;

  /** One-off explanations already given, so none is given twice. */
  learned: ReadonlySignal<ReadonlySet<string>>;
  /** Notes that these terms have just been on screen. */
  meet(ids: readonly string[]): void;
  /** Takes the new mark off these Codex entries. */
  readCodex(ids: readonly string[]): void;
  learn(id: string): void;

  /** The practice lesson on the table, or null. It is played on a throwaway run and nothing of it is saved. */
  practice: ReadonlySignal<Lesson | null>;
  /** A choice the lesson has stopped the table for. */
  sheet: ReadonlySignal<Sheet | null>;
  startPractice(): void;
  skipStep(): void;
  takePracticeReward(): void;
  /** Leaves practice for the title, or with `play` for the real game. */
  endPractice(play?: boolean): void;

  /** Contracts completed by the last thing that happened; replaced, never appended to. */
  unlocks: ReadonlySignal<readonly Unlock[]>;

  goto(id: 'title' | 'setup' | 'perks' | 'codex' | 'board' | 'parlour' | 'bar' | 'gunsmith'): void;
  pinContract(id: string): void;
  restoreRoom(id: 'bar' | 'gunsmith'): void;
  pour(drink: string | null): void;
  fitGrip(grip: string | null): void;
  /** Marks a line of the Parlour's talk as said. */
  hear(line: string): void;
  startRun(o: { character: CharacterId; stake: number; seed?: string; daily?: boolean; /** The weekly table of the player's own calendar week. */ weekly?: boolean; sidearm?: SidearmId; deckId?: string; sidegrade?: boolean }): void;
  continueRun(): void;
  abandonRun(): void;
  /** Goes on after the House falls: up to the fourth floor, or on at the table. */
  climb(way: 'upstairs' | 'endless'): void;
  /** Picks the House law an endless floor is played under. */
  chooseLaw(id: LawId): void;
  /** `door` opens a marked room's harder way in. */
  chooseNode(id: number, door?: boolean): void;
  takeReward(index: number): void;
  /** Leaves reward, shop, rest or event for the map (or the next act, or the end screen). */
  leave(): void;
  buy(index: number): void;
  reroll(): void;
  buyRemoval(): void;
  sellVice(index: number): void;
  /** Moves a vice one place earlier or later in the order they work in. Outside a fight only. */
  moveVice(index: number, by: -1 | 1): void;
  restChoice(index: number): void;
  eventChoice(index: number): void;
  pickCard(cardId: number): void;
  cancelPick(): void;
  buyPerk(id: string): void;
  setPaused(p: boolean): void;
  setSettings(patch: Partial<Settings>): void;
  uiSound(s: Parameters<GameAudio['ui']>[0]): void;

  /** Combat actions from clicks and taps; merged into the next FrameInput. */
  /** By card id, so a press means the card that was under it. */
  toggleCard(id: number): void;
  playHand(): void;
  /** A finger on Play has moved this far, in screen pixels, from where it came down. */
  aimDrag(x: number, y: number): void;
  /** The finger lifted: play, throw where it dragged, or nothing if it came back. */
  aimRelease(): void;
  aimCancel(): void;
  discardHand(): void;
  bestHand(): void;
  clearSelection(): void;
  sortHand(by: 'rank' | 'suit'): void;
  dash(): void;
  /** Touch stick, each -1..1. */
  setStick(x: number, y: number): void;
}
