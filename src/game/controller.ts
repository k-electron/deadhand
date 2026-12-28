import { batch, signal } from '@preact/signals';
import { hashSeed } from '../shared/rng';
import type { CardPick, CharacterId, GameEvent, MetaState, Offer, RunState, Settings, World } from '../shared/types';
import { createWorld, finishRoom, step } from '../sim/combat';
import * as runApi from '../run/run';
import * as save from '../run/save';
import type { GameAudio, GameController, GameRenderer, HudFrame, Screen } from './contracts';
import { InputManager } from './input';

const MAX_DT = 1 / 20;
/** Real seconds the room stays on screen after it is decided. */
const LINGER = { cleared: 1.5, dead: 2 };
const SCREEN_KEY = 'deadhand.screen';
/** Screens worth restoring after a reload. Combat restarts from the map instead. */
const RESTORABLE: readonly Screen['id'][] = ['reward', 'shop', 'rest', 'event'];

const isCombatNode = (k: string): boolean => k === 'fight' || k === 'elite' || k === 'boss';

export function createController(deps: {
  stage: HTMLElement;
  renderer: GameRenderer;
  audio: GameAudio;
  storage: Storage;
  /** Clock and entropy are injected so the run layer stays pure. */
  randomSeed(): string;
  today(): string;
}): GameController & { frame(realDt: number): void; readonly world: World | null } {
  const { renderer, audio, storage } = deps;
  const screen = signal<Screen>({ id: 'title' });
  const run = signal<RunState | null>(null);
  const rev = signal(0);
  const meta = signal<MetaState>(save.loadMeta(storage));
  const settings = signal<Settings>(save.loadSettings(storage));
  const hud = signal<HudFrame | null>(null);
  const events = signal<readonly GameEvent[]>([]);
  const paused = signal(false);
  const touch = signal(window.matchMedia('(pointer: coarse)').matches);
  const hasSavedRun = signal(save.loadRun(storage) !== null);
  const pick = signal<CardPick | null>(null);

  let world: World | null = null;
  let linger = 0;
  let tick = 0;

  const input = new InputManager(deps.stage, {
    active: () => screen.value.id === 'combat' && !paused.value,
    onPause: () => api.setPaused(true),
    onTouch: (t) => { if (touch.value !== t) touch.value = t; },
  });

  const go = (s: Screen): void => {
    screen.value = s;
    if (s.id !== 'combat' && world) { world = null; hud.value = null; renderer.setWorld(null); }
    const kind = s.id;
    audio.setScene(kind === 'map' || kind === 'reward' || kind === 'rest' || kind === 'event' ? 'map' : kind === 'shop' ? 'shop' : kind === 'end' ? 'end' : 'menu');
    if (RESTORABLE.includes(kind)) persistScreen();
    else if (kind === 'map') forgetScreen();
  };
  const persistScreen = (): void => {
    try { storage.setItem(SCREEN_KEY, JSON.stringify({ screen: screen.value, pick: pick.value })); } catch { /* storage full or blocked */ }
  };
  const forgetScreen = (): void => { try { storage.removeItem(SCREEN_KEY); } catch { /* blocked */ } };

  const persist = (): void => {
    rev.value++;
    if (run.value) { save.saveRun(storage, run.value); hasSavedRun.value = true; }
    if (RESTORABLE.includes(screen.value.id)) persistScreen();
  };
  const saveMeta = (): void => { save.saveMeta(storage, meta.value); meta.value = { ...meta.value }; };
  const noteVices = (offers: readonly Offer[]): void => {
    const seen = new Set(meta.value.seenVices);
    const before = seen.size;
    for (const o of offers) if (o.kind === 'vice') seen.add(o.viceId);
    if (seen.size > before) { meta.value.seenVices = [...seen]; saveMeta(); }
  };

  const endRun = (won: boolean): void => {
    const r = run.value;
    if (!r) return;
    const result = runApi.settle(r, meta.value, won);
    saveMeta();
    save.clearRun(storage);
    forgetScreen();
    hasSavedRun.value = false;
    rev.value++;
    audio.ui(won ? 'victory' : 'defeat');
    go({ id: 'end', won, ...result });
  };

  /** Marks the node done and moves on. */
  const advance = (): void => {
    const r = run.value;
    if (!r) return;
    if (runApi.completeNode(r) === 'victory') { endRun(true); return; }
    go({ id: 'map' });
    persist();
  };

  const showReward = (r: RunState): void => {
    const node = r.map.nodes.find((n) => n.id === r.nodeId)!;
    const { gold, choices } = runApi.rollRewards(r, node);
    r.gold += gold;
    r.stats.goldEarned += gold;
    noteVices(choices);
    go({ id: 'reward', gold, choices, taken: false });
    persist();
  };

  const roomOver = (w: World): void => {
    const r = run.value!;
    finishRoom(w);
    if (w.status === 'dead') { endRun(false); return; }
    if (!meta.value.tutorialDone) { meta.value.tutorialDone = true; saveMeta(); }
    if (w.kind === 'boss' && r.act === 3) { advance(); return; }
    audio.ui('reward');
    showReward(r);
  };

  const outcome = (o: { text: string; pick?: CardPick }): void => {
    if (o.pick) pick.value = { ...o.pick };
    const s = screen.value;
    if (s.id === 'rest') screen.value = { ...s, outcome: o };
    if (s.id === 'event') screen.value = { ...s, outcome: o };
    const r = run.value;
    if (r && r.hp <= 0) { endRun(false); return; }
    persist();
  };

  const inFight = (f: () => void) => (): void => { if (screen.value.id === 'combat' && !paused.value) f(); };

  const api: ReturnType<typeof createController> = {
    screen, run, rev, meta, settings, hud, events, paused, touch, hasSavedRun, pick,
    get world() { return world; },

    goto(id) { pick.value = null; paused.value = false; go({ id }); },
    startRun({ character, stake, seed, daily }: { character: CharacterId; stake: number; seed?: string; daily?: boolean }) {
      const s = daily ? `daily-${deps.today()}` : seed?.trim() || deps.randomSeed();
      pick.value = null;
      run.value = runApi.newRun({ character, stake, seed: s, daily: !!daily, meta: meta.value });
      go({ id: 'map' });
      persist();
    },
    continueRun() {
      const r = save.loadRun(storage);
      if (!r) { hasSavedRun.value = false; return; }
      run.value = r;
      rev.value++;
      let restored: { screen: Screen; pick: CardPick | null } | null = null;
      try { restored = JSON.parse(storage.getItem(SCREEN_KEY) ?? 'null'); } catch { /* fall back to the map */ }
      if (restored && RESTORABLE.includes(restored.screen?.id)) { pick.value = restored.pick; go(restored.screen); }
      else { pick.value = null; go({ id: 'map' }); }
    },
    abandonRun() { paused.value = false; pick.value = null; endRun(false); },

    chooseNode(id) {
      const r = run.value;
      if (!r || screen.value.id !== 'map' || !runApi.reachable(r).includes(id)) return;
      const node = runApi.enterNode(r, id);
      if (isCombatNode(node.kind)) {
        // Not saved yet: a reload during the fight returns to the map before this choice.
        rev.value++;
        world = createWorld(r, node);
        linger = 0;
        input.reset();
        paused.value = false;
        renderer.setWorld(world);
        screen.value = { id: 'combat' };
        audio.setScene(node.kind as 'fight' | 'elite' | 'boss');
      } else if (node.kind === 'treasure') showReward(r);
      else if (node.kind === 'shop') {
        const shop = runApi.rollShop(r);
        noteVices(shop.items.map((i) => i.offer));
        go({ id: 'shop', shop });
        persist();
      } else if (node.kind === 'rest') { go({ id: 'rest' }); persist(); }
      else { go({ id: 'event', event: runApi.rollEvent(r) }); persist(); }
    },
    takeReward(i) {
      const r = run.value; const s = screen.value;
      if (!r || s.id !== 'reward' || s.taken || !s.choices[i]) return;
      const res = runApi.applyOffer(r, s.choices[i]);
      if (!res.ok) { audio.ui('deny'); screen.value = { ...s, message: res.reason }; return; }
      audio.ui('reward');
      screen.value = { ...s, taken: true, message: undefined };
      persist();
      advance();
    },
    leave() {
      if (!RESTORABLE.includes(screen.value.id) || pick.value) return;
      advance();
    },
    buy(i) {
      const r = run.value; const s = screen.value;
      if (!r || s.id !== 'shop') return;
      const res = runApi.buy(r, s.shop, i);
      audio.ui(res.ok ? 'buy' : 'deny');
      screen.value = { ...s, shop: { ...s.shop }, message: res.reason };
      persist();
    },
    reroll() {
      const r = run.value; const s = screen.value;
      if (!r || s.id !== 'shop') return;
      const res = runApi.rerollShop(r, s.shop);
      audio.ui(res.ok ? 'card' : 'deny');
      noteVices(s.shop.items.map((x) => x.offer));
      screen.value = { ...s, shop: { ...s.shop }, message: res.reason };
      persist();
    },
    buyRemoval() {
      const r = run.value; const s = screen.value;
      if (!r || s.id !== 'shop') return;
      const res = runApi.buyRemoval(r, s.shop);
      audio.ui(res.ok ? 'buy' : 'deny');
      if (res.ok) pick.value = { action: 'remove', count: 1 };
      screen.value = { ...s, shop: { ...s.shop }, message: res.reason };
      persist();
    },
    sellVice(i) {
      const r = run.value;
      if (!r || world) return;
      runApi.sellVice(r, i);
      audio.ui('buy');
      persist();
    },
    restChoice(i) {
      const r = run.value; const s = screen.value;
      if (r && s.id === 'rest' && !s.outcome) outcome(runApi.rest(r, i));
    },
    eventChoice(i) {
      const r = run.value; const s = screen.value;
      if (r && s.id === 'event' && !s.outcome) outcome(runApi.chooseEvent(r, s.event, i));
    },
    pickCard(cardId) {
      const r = run.value; const p = pick.value;
      if (!r || !p) return;
      runApi.resolvePick(r, p, cardId);
      audio.ui('card');
      pick.value = p.count > 1 ? { ...p, count: p.count - 1 } : null;
      persist();
    },
    buyPerk(id) {
      audio.ui(runApi.buyPerk(meta.value, id) ? 'buy' : 'deny');
      saveMeta();
    },
    setPaused(p) { if (screen.value.id === 'combat') { paused.value = p; input.reset(); } },
    setSettings(patch) {
      settings.value = { ...settings.value, ...patch };
      save.saveSettings(storage, settings.value);
      renderer.applySettings(settings.value);
      audio.applySettings(settings.value);
    },
    uiSound: (s) => audio.ui(s),

    toggleCard: (i) => inFight(() => input.queueToggle(i))(),
    playHand: inFight(() => input.queue('play')),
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
      if (w && !paused.value) {
        step(w, input.frame(w, renderer, touch.value), dt);
        if (w.events.length) { frameEvents = w.events; w.events = []; }
      }
      renderer.frame(w, frameEvents, dt);
      audio.frame(paused.value ? null : w, frameEvents, dt);
      if (!w) return;
      batch(() => {
        hud.value = { world: w, tick: ++tick };
        if (frameEvents.length) events.value = frameEvents;
      });
      if (w.status !== 'fighting' && !paused.value) {
        linger += dt;
        if (linger >= LINGER[w.status]) roomOver(w);
      }
    },
  };

  renderer.applySettings(settings.value);
  audio.applySettings(settings.value);
  audio.setScene('menu');
  renderer.setWorld(null);
  return api;
}

export const seedFromNumbers = (a: number, b: number): string =>
  (hashSeed(`${a}:${b}`) >>> 0).toString(36).toUpperCase().padStart(7, '0');
