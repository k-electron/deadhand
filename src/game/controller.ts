import { batch, signal } from '@preact/signals';
import { hashSeed } from '../shared/rng';
import type { CardPick, EventOutcome, GameEvent, MapNode, MetaState, Offer, RunState, Settings, SortOrder, World, FrameInput } from '../shared/types';
import { createWorld, finishRoom, step } from '../sim/combat';
import { orderHand } from '../sim/handState';
import * as runApi from '../run/run';
import { cardName } from '../run/rewards';
import * as save from '../run/save';
import { closeNotes, guard, pendingNotes, upgradeStored } from '../run/upgrade';
import { completed, CONTRACTS, judge, togglePin, type Contract, type Facts, type RoomFacts } from '../run/contracts';
import { closeRoom, newRoom, trackRoom } from '../run/tracker';
import { restoreRoom } from '../run/bar';
import { hear } from '../run/story';
import { inFight as seenInFight, onScreen, proven, seed, withMet, withRead } from '../codex/discovery';
import { entry } from '../codex';
import { doorSighted, worthShowing } from '../ui/disclose';
import { baseOf, nameFor, profileOf } from '../run/profiles';
import type { GameAudio, GameController, GameRenderer, HudFrame, Screen, Unlock } from './contracts';
import { InputManager } from './input';
import { Lesson, type HudPart, type Sheet } from '../tutorial/lesson';

const MAX_DT = 1 / 20;
/** Real seconds the room stays on screen after it is decided. */
const LINGER = { cleared: 1.5, dead: 2.8 };
/** Menus, which have no run to lose when another tab takes it over. */
const MENUS: readonly Screen['id'][] = ['title', 'setup', 'perks', 'codex', 'board', 'parlour', 'bar', 'gunsmith', 'end'];
/** A lock each tab holds while it has a run on screen. A closed or crashed tab holds nothing. */
const PLAYING = 'deadhand.playing.';
const TAKEN = 'Your run is open in another tab. Press Continue to take it back.';
const UNSAVED = 'This browser can’t save right now, so anything new will be lost when the page closes.';
const NEWER = 'Your progress was saved by a newer version of Deadhand. This older copy has left it as it was. Update to play on.';
/** Explanations already given. Outside the career, which has its own versions to keep. */
const LEARNED = save.KEY.learned;
/** Tells one run from another. Not from the run's seed or its luck: two attempts at one seed are two runs. */
const newId = (): string => Array.from(crypto.getRandomValues(new Uint32Array(3)), (n) => n.toString(36).padStart(7, '0')).join('');

function readLearned(storage: Storage): ReadonlySet<string> {
  try {
    const v: unknown = JSON.parse(storage.getItem(LEARNED) ?? '[]');
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

const PICKED: Record<CardPick['action'], string> = { remove: 'Removed', duplicate: 'Copied', foil: 'Foiled' };

const isCombatNode = (k: string): boolean => k === 'fight' || k === 'elite' || k === 'boss';

export function createController(deps: {
  stage: HTMLElement;
  renderer: GameRenderer;
  audio: GameAudio;
  storage: Storage;
  /** Clock and entropy are injected so the run layer stays pure. */
  randomSeed(): string;
  today(): string;
}): GameController & {
  frame(realDt: number): void;
  /** Another tab wrote to storage (`key` is null when it cleared everything). */
  sync(key: string | null): void;
  /** The page is hidden or closing, and may not come back. */
  leaving(): void;
  /** Progress was replaced under a game that is on the title (by a cloud save): read it again. */
  adopt(): void;
  /** Another tab has the stored run on screen: it is not to be replaced. */
  playingElsewhere(): Promise<boolean>;
  readonly world: World | null;
} {
  const { renderer, audio } = deps;
  // Nothing below reaches the real storage but through the gate, bar the upgrade itself.
  const storage = guard(deps.storage);
  const tab = deps.randomSeed();
  /** The name of the lock of a tab in a run, which says which profile: Profile 1's is what it always was. */
  const playing = nameFor(profileOf(deps.storage), PLAYING);
  const screen = signal<Screen>({ id: 'title' });
  const run = signal<RunState | null>(null);
  const rev = signal(0);
  const upgraded = save.needsUpgrade(storage);
  const stuck = !upgradeStored(deps.storage);
  /** Set while what is stored is from a newer version than this: then there is nothing to do here but update. */
  const outdated = signal(save.newerStored(storage));
  const meta = signal<MetaState>(save.loadMeta(storage));
  const settings = signal<Settings>(save.loadSettings(storage));
  const hud = signal<HudFrame | null>(null);
  const events = signal<readonly GameEvent[]>([]);
  const paused = signal(false);
  const touch = signal(window.matchMedia('(pointer: coarse)').matches);
  const hasSavedRun = signal(save.loadRun(storage) !== null);
  // main.ts hands over a stand-in held in memory when the browser refuses its own storage.
  const blocked = ((): boolean => {
    try { return !!window.localStorage && baseOf(deps.storage) !== window.localStorage; } catch { return true; }
  })();
  const notice = signal<string | null>(blocked || stuck ? UNSAVED : null);
  if (upgraded) {
    save.saveMeta(storage, meta.peek());
    const paid = meta.peek().contracts.length;
    if (!blocked) notice.value = `New: contracts and sidearms. Everything you had is still yours${paid ? `, and ${paid} contracts you had already met are paid` : ''}.`;
  }
  if (outdated.peek()) notice.value = NEWER;
  /** What stays on the title until it is closed, such as what an upgrade did. */
  const message = signal<string | null>(null);
  let shown: string[] = [];
  const readMessage = (): void => {
    const notes = pendingNotes(storage);
    shown = notes.map((n) => n.id);
    message.value = notes.map((n) => n.text).join(' ') || null;
  };
  readMessage();
  const pick = signal<CardPick | null>(null);
  const draft = signal<RunState | null>(null);
  /** Where confirming the pick leads. Nothing about it is stored, so a reload costs and gives nothing. */
  let drafted: { screen: Screen; done: string[] } | null = null;
  const dropPick = (): void => {
    drafted = null;
    draft.value = null;
    pick.value = null;
  };
  /** Tries something that ends in a card pick on a copy of the run, which the confirm then makes real. */
  const offerPick = (trial: RunState, p: CardPick, then: Screen): void => {
    drafted = { screen: then, done: [] };
    draft.value = trial;
    pick.value = { ...p };
    audio.ui('click');
  };
  const unlocks = signal<readonly Unlock[]>([]);
  /** The practice lesson being played. Nothing about it is ever stored. */
  const practice = signal<Lesson | null>(null);
  const sheet = signal<Sheet | null>(null);
  const learned = signal(readLearned(storage));

  let world: World | null = null;
  let room: RoomFacts | null = null;
  let linger = 0;
  let tick = 0;
  /** Set once the room's result is booked: shows it when the linger is over. */
  let reveal: (() => void) | null = null;

  const input = new InputManager(deps.stage, {
    active: () => screen.value.id === 'combat' && !paused.value && !sheet.value,
    onPause: () => api.setPaused(true),
    onTouch: (t) => { if (touch.value !== t) touch.value = t; },
  });

  /** The order the hand is held in, or null when it is left as dealt. */
  const sortOrder = (): SortOrder | null => {
    const by = settings.peek().autoSort;
    return by === 'off' ? null : by;
  };
  /** Sorts the hand on the table as the setting asks, at once. */
  const sortTable = (): void => {
    if (!world) return;
    orderHand(world.hand, sortOrder());
    input.follow(world);
  };

  const remember = (s: Screen): void => {
    const r = run.value;
    if (r && (s.id === 'combat' || s.id === 'reward' || s.id === 'shop' || s.id === 'rest' || s.id === 'event')) {
      save.saveSession(storage, r, s, drafted ? null : pick.value);
    }
  };
  /** Drops the practice table, and the run that was only ever for it. */
  const clearPractice = (): void => {
    if (!practice.peek()) return;
    practice.value = null;
    sheet.value = null;
    run.value = null;
    world = null;
    hud.value = null;
    renderer.setWorld(null);
  };
  const go = (s: Screen): void => {
    if (s.id !== 'combat') clearPractice();
    screen.value = s;
    if (s.id !== 'combat' && world) { world = null; reveal = null; hud.value = null; renderer.setWorld(null); }
    const kind = s.id;
    audio.setScene(kind === 'map' || kind === 'reward' || kind === 'rest' || kind === 'event' ? 'map' : kind === 'shop' ? 'shop' : kind === 'end' ? 'end' : 'menu', run.value?.act);
    if (kind === 'map') save.clearSession(storage);
    else remember(s);
  };

  /** An open event is told again from the run, so what a choice says is what it does. */
  const retold = (r: RunState, s: Screen): Screen =>
    (s.id === 'event' && !s.outcome ? { ...s, event: runApi.refreshEvent(r, s.event) } : s);

  const persist = (): void => {
    rev.value++;
    if (run.value) {
      // Shops, events and rewards complete contracts too: gold, vices, cuts.
      if (screen.value.id !== 'combat') judgeNow({ run: run.value, room: null, end: null });
      // After judging: what was just unlocked may change the offer.
      screen.value = retold(run.value, screen.value);
      save.saveRun(storage, run.value);
      save.stampPlayed(storage);
      hasSavedRun.value = true;
    }
    remember(screen.value);
  };
  /** Read before writing, so a second tab's markers and unlocks are not overwritten. */
  const updateMeta = <T,>(change: (m: MetaState) => T): T => {
    // Another tab may have closed half way through writing.
    save.finishWrites(deps.storage);
    const fresh = save.loadMeta(storage);
    const result = change(fresh);
    save.saveMeta(storage, fresh);
    meta.value = fresh;
    return result;
  };
  const announce = (done: readonly Contract[]): void => {
    if (!done.length) return;
    unlocks.value = done.map(({ id, name, prize, markers }) => ({ id, name, prize, markers }));
    audio.ui('reward');
  };
  /** Judges contracts on the run as it stands, writing only when something is completed or `always`. */
  const judgeNow = (facts: Omit<Facts, 'meta'>, always = false): void => {
    if (!always && !completed({ ...facts, meta: meta.value }).length) return;
    const done = updateMeta((m) => judge({ ...facts, meta: m }));
    announce(done);
    if (done.length && screen.value.id === 'combat') keepInStoredRun(done);
  };
  /**
   * The stored run is the one from before this fight, and a reload replays from it: what was earned
   * mid-fight has to be in it too. Nothing else from the fight is.
   */
  const keepInStoredRun = (done: readonly Contract[]): void => {
    const stored = save.ownsRun(storage, tab) ? save.loadRun(storage) : null;
    if (!stored) return;
    const rewards: readonly string[] = done.map((x) => x.reward);
    stored.locked = stored.locked.filter((key) => !rewards.includes(key));
    stored.done.push(...done.map((x) => x.id).filter((id) => !stored.done.includes(id)));
    save.saveRun(storage, stored);
  };
  const noteVices = (offers: readonly Offer[]): void => {
    const ids = offers.flatMap((o) => (o.kind === 'vice' ? [o.viceId] : []));
    if (ids.length) updateMeta((m) => { m.seenVices = [...new Set([...m.seenVices, ...ids])]; });
  };

  /** The list as last read, so that nothing is written for what is already on it. */
  let listed: { of: MetaState; met: Set<string> } | null = null;
  const meet = (ids: readonly string[]): void => {
    // Nothing at the practice table is ever kept.
    if (!ids.length || practice.peek()) return;
    const now = meta.peek();
    if (listed?.of !== now) listed = { of: now, met: new Set(now.codex?.met) };
    if (ids.every((id) => listed!.met.has(id) || !entry(id))) return;
    updateMeta((m) => { m.codex = withMet(m.codex ?? seed(m), ids) ?? m.codex; });
  };
  /** Whether the map draws this run's marked doors: see ui/screens/map.tsx. */
  const doorsShown = (r: RunState): boolean => {
    const doors = runApi.markedDoors(r);
    return worthShowing(meta.peek(), learned.peek(), 'aces', r.aces.length > 0 || doorSighted(r, doors));
  };
  const lookAround = (): void => {
    const s = screen.peek();
    const r = run.peek();
    meet([
      ...proven(meta.peek()),
      ...onScreen(s, r, s.id === 'map' && !!r && doorsShown(r)),
      ...(s.id === 'combat' && world ? seenInFight(world, null) : []),
    ]);
  };

  /** Lets go of the run without writing it: another tab is playing it now. */
  const yieldRun = (): void => {
    run.value = null;
    dropPick();
    paused.value = false;
    meta.value = save.loadMeta(storage);
    hasSavedRun.value = save.loadRun(storage) !== null;
    notice.value = TAKEN;
    go({ id: 'title' });
  };
  /** Looks again, and if a newer version has written here since, clears the table: nothing more can be kept. */
  const stale = (): boolean => {
    save.finishWrites(deps.storage);
    outdated.value = save.newerStored(storage);
    if (!outdated.value) {
      if (notice.peek() === NEWER) notice.value = null;
      return false;
    }
    run.value = null;
    dropPick();
    paused.value = false;
    meta.value = save.loadMeta(storage);
    notice.value = NEWER;
    go({ id: 'title' });
    return true;
  };
  /** The run, if this tab may still change it. */
  const held = (): RunState | null => {
    if (stale()) return null;
    if (!run.value || save.ownsRun(storage, tab)) return run.value;
    yieldRun();
    return null;
  };

  /** Pays out a finished run and drops its save, at once; returns the end screen. */
  const bookEnd = (r: RunState, won: boolean): Screen => {
    const result = updateMeta((m) => runApi.settle(r, m, won, { at: Date.now() }));
    save.clearRun(storage);
    save.clearSession(storage);
    hasSavedRun.value = false;
    rev.value++;
    return { id: 'end', won, ...result };
  };
  /** Pays for the House at once, but keeps the run: it is waiting at the foot of the stairs. */
  const bookStairs = (r: RunState): Screen => {
    const result = updateMeta((m) => runApi.settle(r, m, true, { at: Date.now() }));
    runApi.openStairs(r);
    save.saveRun(storage, r);
    save.clearSession(storage);
    rev.value++;
    return { id: 'end', won: true, stairs: true, ...result };
  };
  const showEnd = (s: Screen, won: boolean): void => { audio.ui(won ? 'victory' : 'defeat'); go(s); };

  /** Marks the node done and moves on. */
  const advance = (): void => {
    const r = run.value;
    if (!r) return;
    if (runApi.completeNode(r) === 'victory') { showEnd(bookEnd(r, true), true); return; }
    go({ id: 'map' });
    persist();
  };

  /** Rolls and pays the room's reward and saves it; returns the screen to show. */
  const bookReward = (r: RunState, spare = false): Screen => {
    const node = r.map.nodes.find((n) => n.id === r.nodeId)!;
    const { gold, choices } = runApi.rollRewards(r, node);
    r.gold += gold;
    r.stats.goldEarned += gold;
    noteVices(choices);
    const reward: Screen = { id: 'reward', gold, choices, taken: false, ...(spare ? { spare } : {}) };
    save.saveRun(storage, r);
    save.saveSession(storage, r, reward, null);
    rev.value++;
    return reward;
  };

  /**
   * Books a decided room the moment it is decided, so a reload while it is still on screen can
   * neither undo a death nor replay a reward.
   */
  const bookRoom = (w: World): (() => void) => {
    const r = held();
    if (!r) return () => {};
    // A marked door won in an act whose Ace was already held: the reward screen must not call it won.
    const spare = w.marked && r.aces.includes(r.act);
    finishRoom(w);
    // Now part of run.gold, and the HUD adds the two together.
    w.goldEarned = 0;
    if (room) {
      if (w.status === 'cleared') closeRoom(room, w);
      room.gold = r.gold;
      // Before any reward is rolled, so what was just earned can turn up in it.
      judgeNow({ run: r, room, end: null }, true);
    }
    if (w.status === 'dead') { const end = bookEnd(r, false); return () => showEnd(end, false); }
    if (!meta.value.tutorialDone) updateMeta((m) => { m.tutorialDone = true; });
    // The last boss of the House, or of the floor above it. Endless bosses pay out like any other.
    if (w.kind === 'boss' && r.act === 3 && r.beyond?.mode !== 'endless') {
      // A weekly run ends at the House, so that every showing is measured the same.
      const house = !r.beyond && !r.weekly;
      runApi.completeNode(r);
      // The House is not the end of a run: it can go on from here.
      const end = house ? bookStairs(r) : bookEnd(r, true);
      return () => showEnd(end, true);
    }
    const reward = bookReward(r, spare);
    return () => { audio.ui('reward'); go(reward); };
  };

  const startFight = (r: RunState, node: MapNode, restored: boolean): void => {
    world = createWorld(r, node);
    room = newRoom(world);
    linger = 0;
    reveal = null;
    input.reset();
    sortTable();
    // A restored room waits, so nothing lands before the player has looked.
    paused.value = restored;
    renderer.setWorld(world);
    screen.value = { id: 'combat' };
    audio.setScene(node.kind as 'fight' | 'elite' | 'boss', r.act);
  };

  /** Takes a rest or event choice. One that asks for a card is not paid for until the card is confirmed. */
  const choose = (r: RunState, apply: (on: RunState) => EventOutcome): void => {
    const trial = structuredClone(r);
    const o = apply(trial);
    const s = screen.value;
    if (o.pick) { offerPick(trial, o.pick, s.id === 'rest' || s.id === 'event' ? { ...s, outcome: o } : s); return; }
    Object.assign(r, trial);
    outcome(o);
  };

  const outcome = (o: EventOutcome): void => {
    const s = screen.value;
    if (s.id === 'rest') screen.value = { ...s, outcome: o };
    if (s.id === 'event') screen.value = { ...s, outcome: o };
    const r = run.value;
    if (r && r.hp <= 0) { showEnd(bookEnd(r, false), false); return; }
    persist();
  };

  const inFight = (f: () => void) => (): void => { if (screen.value.id === 'combat' && !paused.value && !sheet.value) f(); };

  const api: ReturnType<typeof createController> = {
    screen, run, rev, meta, settings, hud, events, paused, touch, hasSavedRun, notice, message, outdated, pick, draft, unlocks,
    learned, practice, sheet,
    get world() { return world; },

    meet,
    readCodex(ids) {
      const codex = meta.peek().codex;
      if (withRead(codex, ids)) updateMeta((m) => { m.codex = withRead(m.codex, ids) ?? m.codex; });
    },
    startPractice() {
      if (screen.value.id !== 'title') return;
      dropPick();
      notice.value = null;
      paused.value = false;
      const lesson = new Lesson();
      run.value = lesson.world.run;
      world = lesson.world;
      room = null;
      reveal = null;
      linger = 0;
      input.reset();
      sortTable();
      renderer.setWorld(world);
      practice.value = lesson;
      rev.value++;
      screen.value = { id: 'combat' };
      audio.setScene('fight');
    },
    skipStep() {
      const lesson = practice.peek();
      if (!lesson) return;
      paused.value = false;
      input.reset();
      lesson.skip();
      sheet.value = lesson.sheet;
      rev.value++;
    },
    takePracticeReward() {
      const lesson = practice.peek();
      if (!lesson) return;
      input.reset();
      lesson.take();
      sheet.value = lesson.sheet;
      audio.ui('reward');
      rev.value++;
    },
    endPractice(play) {
      if (!practice.peek()) return;
      paused.value = false;
      api.goto('title');
      if (!play) return;
      // A run already waiting is the one to play. Someone who has finished none goes straight to the map of a plain
      // first run: the choice of a new one is all words they have not met.
      if (hasSavedRun.value) api.continueRun();
      else if (meta.value.runs === 0) api.startRun({ character: 'gunslinger', sidearm: 'peacemaker', stake: 0 });
      else api.goto('setup');
    },

    learn(id) {
      if (learned.peek().has(id)) return;
      // Read first, so another tab's are kept.
      const next = new Set([...readLearned(storage), ...learned.peek(), id]);
      learned.value = next;
      try { storage.setItem(LEARNED, JSON.stringify([...next])); } catch { /* told again next visit */ }
    },

    closeMessage() {
      closeNotes(storage, shown);
      learned.value = readLearned(storage);
      readMessage();
    },

    goto(id) {
      if (stale()) return;
      dropPick();
      paused.value = false;
      meta.value = save.loadMeta(storage);
      hasSavedRun.value = save.loadRun(storage) !== null;
      if (id === 'title' && blocked) notice.value = UNSAVED;
      go({ id });
    },
    startRun({ character, stake, seed, daily, weekly, sidearm, deckId, sidegrade }: Parameters<GameController['startRun']>[0]) {
      if (stale()) return;
      const now = new Date();
      const week = weekly ? runApi.weekOf(now.getFullYear(), now.getMonth() + 1, now.getDate()) : undefined;
      const s = daily ? `daily-${deps.today()}` : seed?.trim() || deps.randomSeed();
      // A run walked away from pays out like an abandoned one.
      const old = save.loadRun(storage);
      if (old && old.visited.length + old.act > 1) {
        // Stored first, so that booking it can never be done twice over.
        if (!old.id) { old.id = newId(); save.saveRun(storage, old); }
        announce(updateMeta((m) => {
          const had = new Set(m.contracts);
          runApi.settle(old, m, false, { at: Date.now() });
          return CONTRACTS.filter((x) => m.contracts.includes(x.id) && !had.has(x.id));
        }));
      }
      save.claimRun(storage, tab);
      meta.value = save.loadMeta(storage);
      notice.value = null;
      dropPick();
      paused.value = false;
      const last = meta.value.last;
      // What is not said is what was brought last time; a deck and side-grade belong to their character.
      const same = last.character === character;
      const loadout = {
        character, sidearm: sidearm ?? last.sidearm,
        deckId: deckId ?? (same ? last.deckId : 'standard'),
        sidegrade: sidegrade ?? (same && last.sidegrade),
      };
      // Written for a daily too: a career is what says which version the run beside it was saved by.
      updateMeta((m) => { if (!daily && !week) m.last = loadout; });
      run.value = runApi.newRun({ ...loadout, stake, seed: s, daily: !!daily, week, meta: meta.value, sidearm: daily ? 'peacemaker' : loadout.sidearm, id: newId() });
      go({ id: 'map' });
      persist();
    },
    continueRun() {
      if (stale()) return;
      const r = save.loadRun(storage);
      notice.value = null;
      if (!r) { hasSavedRun.value = false; return; }
      save.claimRun(storage, tab);
      meta.value = save.loadMeta(storage);
      run.value = r;
      rev.value++;
      const node = r.map.nodes.find((n) => n.id === r.nodeId);
      const session = save.loadSession(storage, r);
      // Saved before runs had ids. The screen is read first, so that one carrying an id is not turned away.
      if (!r.id) {
        r.id = newId();
        save.saveRun(storage, r);
        if (session) save.saveSession(storage, r, session.screen, session.pick);
      }
      dropPick();
      // Only a pick paid for before it was chosen is ever stored.
      pick.value = session?.pick ?? null;
      if (session && session.screen.id !== 'combat') go(retold(r, session.screen));
      // The room was entered and never decided (or a boss room with nothing to fall back on): play it.
      else if (node && isCombatNode(node.kind) && (session || node.kind === 'boss')) startFight(r, node, true);
      else if (node && runApi.reachable(r).length === 0) advance();
      else go({ id: 'map' });
    },
    abandonRun() {
      const r = held();
      // A decided room has already been booked.
      if (!r || reveal) return;
      paused.value = false;
      dropPick();
      // Walking away from the stairs loses nothing: the House is already beaten and paid.
      if (r.beyond?.mode === 'stairs') { bookEnd(r, false); api.goto('title'); return; }
      showEnd(bookEnd(r, false), false);
    },
    climb(way) {
      const r = held();
      if (!r || screen.value.id !== 'map' || r.beyond?.mode !== 'stairs') return;
      runApi.climb(r, way);
      audio.ui('reward');
      persist();
    },

    chooseLaw(id) {
      const r = held();
      if (!r || screen.value.id !== 'map' || !r.beyond?.choosing) return;
      runApi.chooseLaw(r, id);
      audio.ui('card');
      persist();
    },

    chooseNode(id, door) {
      const r = held();
      if (!r || screen.value.id !== 'map' || r.beyond?.choosing || r.beyond?.mode === 'stairs' || !runApi.reachable(r).includes(id)) return;
      const node = runApi.enterNode(r, id, door);
      if (isCombatNode(node.kind)) {
        // Saved as entered, so a reload replays this room instead of picking another path.
        pick.value = null;
        save.saveRun(storage, r);
        save.saveSession(storage, r, { id: 'combat' }, null);
        rev.value++;
        startFight(r, node, false);
      } else if (node.kind === 'treasure') { go(bookReward(r)); }
      else if (node.kind === 'shop') {
        const shop = runApi.rollShop(r);
        noteVices(shop.items.map((i) => i.offer));
        go({ id: 'shop', shop });
        persist();
      } else if (node.kind === 'rest') { go({ id: 'rest' }); persist(); }
      else { go({ id: 'event', event: runApi.rollEvent(r) }); persist(); }
    },
    takeReward(i) {
      const s = screen.value;
      if (s.id !== 'reward' || s.taken || !s.choices[i]) return;
      const r = held();
      if (!r) return;
      const res = runApi.applyOffer(r, s.choices[i]);
      if (!res.ok) { audio.ui('deny'); screen.value = { ...s, message: res.reason }; return; }
      audio.ui('reward');
      screen.value = { ...s, taken: true, message: undefined };
      advance();
    },
    leave() {
      const id = screen.value.id;
      if ((id !== 'reward' && id !== 'shop' && id !== 'rest' && id !== 'event') || pick.value || !held()) return;
      advance();
    },
    buy(i) {
      const s = screen.value;
      const r = held();
      if (!r || s.id !== 'shop') return;
      const res = runApi.buy(r, s.shop, i);
      audio.ui(res.ok ? 'buy' : 'deny');
      screen.value = { ...s, shop: { ...s.shop }, message: res.reason };
      persist();
    },
    reroll() {
      const s = screen.value;
      const r = held();
      if (!r || s.id !== 'shop') return;
      const res = runApi.rerollShop(r, s.shop);
      audio.ui(res.ok ? 'card' : 'deny');
      noteVices(s.shop.items.map((x) => x.offer));
      screen.value = { ...s, shop: { ...s.shop }, message: res.reason };
      persist();
    },
    buyRemoval() {
      const s = screen.value;
      const r = held();
      if (!r || s.id !== 'shop') return;
      const trial = structuredClone(r);
      const shop = structuredClone(s.shop);
      const res = runApi.buyRemoval(trial, shop);
      if (res.ok) { offerPick(trial, { action: 'remove', count: 1 }, { id: 'shop', shop }); return; }
      audio.ui('deny');
      screen.value = { ...s, message: res.reason };
    },
    sellVice(i) {
      const r = held();
      if (!r || world) return;
      runApi.sellVice(r, i);
      audio.ui('buy');
      // Any "no empty slot" message no longer applies.
      const s = screen.value;
      if (s.id === 'reward' || s.id === 'shop') screen.value = { ...s, message: undefined };
      persist();
    },
    moveVice(i, by) {
      const r = held();
      if (!r || world || !runApi.moveVice(r, i, by)) return;
      audio.ui('click');
      persist();
    },
    restChoice(i) {
      const s = screen.value;
      const r = held();
      if (r && s.id === 'rest' && !s.outcome && !pick.value) choose(r, (on) => runApi.rest(on, i));
    },
    eventChoice(i) {
      const s = screen.value;
      const r = held();
      if (r && s.id === 'event' && !s.outcome && !pick.value) choose(r, (on) => runApi.chooseEvent(on, s.event, i));
    },
    pickCard(cardId) {
      const p = pick.value;
      const r = held();
      if (!r || !p) return;
      const on = draft.value ?? r;
      const card = on.deck.find((c) => c.id === cardId);
      // Paying to put on a card the foil it already wears would buy nothing.
      if (!card || (p.action === 'foil' && p.foil && card.foil === p.foil)) return;
      const done = `${PICKED[p.action]} ${cardName(card)}.`;
      runApi.resolvePick(on, p, cardId);
      audio.ui('card');
      drafted?.done.push(done);
      if (p.count > 1) {
        pick.value = { ...p, count: p.count - 1 };
        if (!drafted) persist();
        return;
      }
      const confirmed = drafted;
      drafted = null;
      draft.value = null;
      pick.value = null;
      if (confirmed) {
        Object.assign(r, on);
        const said = confirmed.done.join(' ');
        const s = confirmed.screen;
        screen.value = s.id === 'shop' ? { ...s, message: said } : s.id === 'rest' || s.id === 'event' ? { ...s, outcome: { text: said } } : s;
      }
      persist();
    },
    cancelPick() {
      if (!draft.value) return;
      dropPick();
      audio.ui('click');
    },
    pinContract(id) {
      updateMeta((m) => togglePin(m, id));
      audio.ui('click');
    },
    restoreRoom(id) {
      audio.ui(updateMeta((m) => restoreRoom(m, id)) ? 'buy' : 'deny');
    },
    pour(drink) { updateMeta((m) => { m.drink = drink; }); },
    fitGrip(grip) { updateMeta((m) => { m.grip = grip; }); },
    hear(line) { updateMeta((m) => hear(m, line)); },
    buyPerk(id) {
      audio.ui(updateMeta((m) => runApi.buyPerk(m, id)) ? 'buy' : 'deny');
    },
    setPaused(p) {
      // Once a room is decided there is nothing left to pause, and nothing to abandon.
      if (screen.value.id !== 'combat' || (p && world?.status !== 'fighting')) return;
      paused.value = p;
      input.reset();
    },
    setSettings(patch) {
      settings.value = { ...settings.value, ...patch };
      save.saveSettings(storage, settings.value);
      renderer.applySettings(settings.value);
      audio.applySettings(settings.value);
      sortTable();
    },
    uiSound: (s) => audio.ui(s),

    // A room already won is booked now rather than when the coins land. `reveal` keeps it from being booked twice.
    leaving() {
      if (screen.value.id === 'combat' && world?.status === 'cleared' && !reveal && !practice.peek()) reveal = bookRoom(world);
    },

    sync(key) {
      // Another tab is in the middle of changing several keys: there is nothing whole to read until it says it is done.
      if (deps.storage.getItem(save.KEY.upgrading) !== null) return;
      // Another tab may have brought in progress from before a step, such as with a code.
      upgradeStored(deps.storage);
      if (!practice.peek() && stale()) return;
      if (run.value && !practice.peek() && !MENUS.includes(screen.value.id) && !save.ownsRun(storage, tab)) { yieldRun(); return; }
      meta.value = save.loadMeta(storage);
      readMessage();
      // The end of a change of several keys stands for all of them: their own news may have come while it was under way.
      const all = key === save.KEY.upgrading;
      if (all || key === LEARNED) learned.value = readLearned(storage);
      if (MENUS.includes(screen.value.id)) hasSavedRun.value = save.loadRun(storage) !== null;
      if (all || key === 'deadhand.settings') {
        settings.value = save.loadSettings(storage);
        renderer.applySettings(settings.value);
        audio.applySettings(settings.value);
        sortTable();
      }
    },

    adopt() {
      if (screen.value.id !== 'title' || practice.peek()) return;
      run.value = null;
      dropPick();
      meta.value = save.loadMeta(storage);
      learned.value = readLearned(storage);
      hasSavedRun.value = save.loadRun(storage) !== null;
      readMessage();
      rev.value++;
    },

    async playingElsewhere() {
      const owner = save.runOwner(storage);
      if (owner === null || owner === tab || !navigator.locks) return false;
      const { held: has = [], pending = [] } = await navigator.locks.query();
      return [...has, ...pending].some((l) => l.name === playing + owner);
    },

    toggleCard: (id) => inFight(() => input.queueToggle(id))(),
    playHand: inFight(() => input.queue('play')),
    aimDrag: (x, y) => inFight(() => input.aimDrag(x, y))(),
    aimRelease: inFight(() => input.aimRelease()),
    aimCancel: () => input.aimCancel(),
    discardHand: inFight(() => input.queue('discard')),
    bestHand: inFight(() => input.queue('best')),
    clearSelection: inFight(() => input.queue('clear')),
    sortHand: (by) => inFight(() => input.queueSort(by))(),
    dash: inFight(() => input.queue('dash')),
    setStick: (x, y) => input.setStick(x, y),

    frame(rawDt) {
      const dt = Math.min(rawDt, MAX_DT);
      const w = world;
      let frameEvents: readonly GameEvent[] = [];
      const lesson = practice.peek();
      const held = paused.value || sheet.value !== null;
      if (w && !held) {
        lesson?.before();
        const pressed = input.frame(w, renderer, touch.value);
        if (lesson) withhold(pressed, lesson.view.shown);
        step(w, pressed, dt);
        // With the hand kept in order, pressing a sort changes the order kept, for good.
        if (pressed.sort && sortOrder() && pressed.sort !== sortOrder()) api.setSettings({ autoSort: pressed.sort });
        if (w.events.length) {
          frameEvents = w.events;
          w.events = [];
          meet(seenInFight(w, frameEvents));
          if (room && !reveal) {
            trackRoom(room, w, frameEvents);
            judgeNow({ run: w.run, room, end: null });
          }
        }
        if (lesson) {
          lesson.after(frameEvents, dt);
          sheet.value = lesson.sheet;
        }
        // A card may have been dealt in beside the cursor, or taken from beside it.
        input.follow(w);
      }
      renderer.frame(w, frameEvents, dt);
      audio.frame(held ? null : w, frameEvents, dt);
      if (!w) return;
      batch(() => {
        hud.value = { world: w, tick: ++tick };
        if (frameEvents.length) events.value = frameEvents;
      });
      // The practice table is never booked: it pays nothing and costs nothing.
      if (w.status !== 'fighting' && !paused.value && !lesson) {
        linger += dt;
        // A death is booked at once; a win waits for the coins to finish flying in.
        if (!reveal && (w.status === 'dead' || linger >= LINGER.cleared || !w.pickups.some((k) => !k.dead))) reveal = bookRoom(w);
        if (reveal && linger >= LINGER[w.status]) reveal();
      }
    },
  };

  renderer.applySettings(settings.value);
  audio.applySettings(settings.value);
  audio.setScene('menu');
  renderer.setWorld(null);
  // A career from before the Codex starts with what its record proves, all of it already read.
  if (!meta.peek().codex && proven(meta.peek()).length) updateMeta((m) => { m.codex = seed(m); });
  screen.subscribe(lookAround);
  let letGo: (() => void) | null = null;
  screen.subscribe((s) => {
    const inRun = !MENUS.includes(s.id) && !practice.peek();
    if (inRun === !!letGo || typeof navigator === 'undefined' || !navigator.locks) return;
    if (!inRun) { letGo!(); letGo = null; return; }
    const done = new Promise<void>((resolve) => { letGo = resolve; });
    void navigator.locks.request(playing + tab, () => done).catch(() => {});
  });
  // What changes in place (a reroll, a vice bought) only says so through `rev`.
  rev.subscribe(lookAround);
  return api;
}

/**
 * At the practice table a button or a card that has not been brought in yet takes no key or pad press either. Sorting
 * is never brought in, and would change the player's own setting.
 */
function withhold(pressed: FrameInput, shown: readonly HudPart[]): void {
  if (!shown.includes('dash')) pressed.dash = false;
  if (!shown.includes('discard')) pressed.discard = false;
  if (!shown.includes('best')) pressed.best = false;
  if (!shown.includes('cards')) {
    pressed.play = false;
    pressed.toggle = [];
    delete pressed.toggleIds;
  }
  pressed.sort = null;
}

export const seedFromNumbers = (a: number, b: number): string =>
  (hashSeed(`${a}:${b}`) >>> 0).toString(36).toUpperCase().padStart(7, '0');
