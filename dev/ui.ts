// UI harness: the real screens over a fake GameController. Open /dev/ui.html?screen=combat
// Screens: title setup perks codex board map reward shop rest event end won combat pause settings pick deck menu
// Flags: touch=1 boss=1 rule=1 tutorial=1 fresh=1 frozen=1 still=1
import { batch, signal } from '@preact/signals';
import type { GameController, HudFrame, Screen } from '../src/game/contracts';
import * as runApi from '../src/run/run';
import { loadMeta } from '../src/run/save';
import { VICES } from '../src/run/vices';
import { bestHand, scoreHand } from '../src/sim/hands';
import type { Card, CardPick, Enemy, GameEvent, MetaState, RunState, Settings, World } from '../src/shared/types';
import { mountUi } from '../src/ui';

const params = new URLSearchParams(location.search);
const flag = (name: string): boolean => params.get(name) === '1';
const which = params.get('screen') ?? 'title';
const log: string[] = [];
const note = (s: string): void => { log.push(s); };

const meta = signal<MetaState>({
  ...loadMeta({ getItem: () => null, setItem: () => {}, removeItem: () => {} }),
  markers: 34,
  perks: { nest_egg: 1, long_arms: 3 },
  characters: ['gunslinger', 'counter'],
  stakes: { gunslinger: 2 },
  seenVices: VICES.slice(0, 19).map((v) => v.id),
  runs: 7, wins: 1, bestAct: 3, bestHit: 4820,
  daily: {},
  tutorialDone: !flag('tutorial'),
});

const run = signal<RunState | null>(null);
const newRun = (): RunState => {
  const r = runApi.newRun({ character: 'gunslinger', stake: 1, seed: 'HARNESS', daily: false, meta: meta.value });
  r.gold = 96;
  r.hp = 4;
  r.blood = 7;
  r.vices = ['knuckles', 'rotgut', 'gravedigger', 'pawned_ring'].filter((id) => VICES.some((v) => v.id === id)).map((id) => ({ id, n: 2 }));
  r.deck[3]!.foil = 'gilded';
  r.deck[14]!.foil = 'loaded';
  r.deck[30]!.foil = 'glass';
  r.handLevels.pair = 2;
  return r;
};
run.value = newRun();

/** Walk two rows into the map so visited and reachable states both show. */
function walk(r: RunState, rows: number): void {
  for (let i = 0; i < rows; i++) runApi.enterNode(r, runApi.reachable(r)[0]!);
}
walk(run.value, 2);

const screen = signal<Screen>({ id: 'title' });
const rev = signal(0);
const settings = signal<Settings>({ master: 0.8, music: 0.6, sfx: 0.8, shake: 0.7, reducedMotion: false, bigSuits: false, damageNumbers: true, autoSort: 'rank' });
const hud = signal<HudFrame | null>(null);
const events = signal<readonly GameEvent[]>([]);
const paused = signal(false);
const touch = signal(flag('touch'));
const hasSavedRun = signal(!flag('fresh'));
const pick = signal<CardPick | null>(null);
const stick = { x: 0, y: 0 };

// ---------- Fake combat ----------

const card = (id: number, rank: Card['rank'], suit: Card['suit'], foil: Card['foil'] = null): Card => ({ id, rank, suit, foil });

function enemy(id: number, kind: Enemy['kind'], x: number, y: number, boss = false): Enemy {
  return {
    id, kind, boss, x, y, affixes: [], elite: false, vx: 0, vy: 0, r: boss ? 46 : 18, hp: boss ? 640 : 20, maxHp: boss ? 1000 : 20,
    spawnT: 0, state: 'chase', stateT: 0, stateLen: 1, angle: 0, flash: 0, burn: 0, slow: 0, shielded: false, gold: 1, data: {}, dead: false,
  };
}

function fakeWorld(r: RunState): World {
  const stats = runApi.playerStats(r);
  const cards = [card(101, 14, 'S'), card(102, 13, 'H', 'gilded'), card(103, 13, 'D'), card(104, 10, 'C', 'glass'), card(105, 9, 'S', 'loaded'), card(106, 7, 'H', 'wild'), card(107, 4, 'C')];
  const extra = Number(params.get('cards') ?? 7) - 7;
  for (let i = 0; i < extra; i++) cards.push(card(108 + i, (2 + i) as Card['rank'], 'D', i ? 'ghost' : 'lead'));
  const boss = flag('boss');
  return {
    run: r, status: 'fighting', time: 0, realTime: 0, timeScale: 1, burst: 0, hitstop: 0,
    arena: { w: 1280, h: 800 }, kind: boss ? 'boss' : 'fight', depth: 3, obstacles: [],
    player: { x: 640, y: 400, vx: 0, vy: 0, r: 13, aim: 0, hp: r.hp, maxHp: r.maxHp, invuln: 0, dashT: 0, dashX: 0, dashY: 0, dashCharges: 1, dashTimer: 1.2, gunTimer: 0, blood: r.blood, stats },
    hand: { cards, order: null, dealt: [], selected: [], draw: r.deck.slice(0, 31), discard: [], returning: [], drawTimer: 0.33, drawBlocked: flag('frozen'), discardsLeft: 3, discardKills: 0, preview: null },
    enemies: boss ? [enemy(1, 'dealer', 640, 200, true)] : [enemy(1, 'chip', 420, 260), enemy(2, 'die', 830, 300), enemy(3, 'croupier', 760, 520)],
    bullets: [], shots: [], effects: [], pickups: [], wave: boss ? 1 : 2, waves: boss ? 1 : 4, director: {},
    rule: flag('rule') ? { id: 'no_hearts', name: 'No Hearts', text: 'Hearts do not count.', t: 9, bannedSuit: 'H' } : null,
    rng: 1, nextId: 200, kills: 3, goldEarned: 12, events: [],
  };
}

let world: World | null = null;
let tick = 0;
function refresh(w: World): void {
  const h = w.hand;
  const played = h.cards.filter((c) => h.selected.includes(c.id));
  h.preview = played.length ? scoreHand(played, h.cards.filter((c) => !played.includes(c)), w.run, w, false) : null;
}
const emit = (...list: GameEvent[]): void => { events.value = list; };
const publish = (): void => { if (world) hud.value = { world, tick: ++tick }; };

let last = performance.now();
function loop(now: number): void {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const w = world;
  if (w && screen.value.id === 'combat' && !paused.value) {
    const moving = Math.hypot(stick.x, stick.y);
    w.timeScale = flag('still') ? 0.04 : Math.max(0.04, flag('tutorial') ? moving : 1);
    w.player.vx = stick.x * 270;
    w.player.vy = stick.y * 270;
    w.time += dt * w.timeScale;
    // Frozen in screenshots unless asked to run, so bars are at a known point.
    if (flag('run')) w.hand.drawTimer = (w.hand.drawTimer + dt * w.timeScale) % w.player.stats.drawInterval;
    publish();
  }
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

const keys = new Set<string>();
window.addEventListener('keydown', (e) => {
  if (screen.value.id !== 'combat' || paused.value) return;
  keys.add(e.code);
  const digit = /^Digit([1-9])$/.exec(e.code);
  if (digit) game.toggleCard(Number(digit[1]) - 1);
  else if (e.code === 'KeyE') game.bestHand();
  else if (e.code === 'KeyF') game.playHand();
  else if (e.code === 'KeyQ') game.discardHand();
  else if (e.code === 'Space') game.dash();
  else if (e.code === 'Escape') game.setPaused(true);
  stick.x = Number(keys.has('KeyD')) - Number(keys.has('KeyA'));
  stick.y = Number(keys.has('KeyS')) - Number(keys.has('KeyW'));
});
window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
  stick.x = Number(keys.has('KeyD')) - Number(keys.has('KeyA'));
  stick.y = Number(keys.has('KeyS')) - Number(keys.has('KeyW'));
});

function drawStage(on: boolean): void {
  const host = document.getElementById('stage')!;
  if (!on) { host.innerHTML = ''; return; }
  const felt = Array.from({ length: 12 }, (_, i) => `<path d="M${i * 120} 0V800" stroke="#24141a" stroke-width="2"/>`).join('');
  const foes = (world?.enemies ?? []).map((e) => `<circle cx="${e.x}" cy="${e.y}" r="${e.r}" fill="#e0322b" stroke="#140c0e" stroke-width="4"/>`).join('');
  host.innerHTML = `<svg viewBox="0 0 1280 800" preserveAspectRatio="xMidYMid slice"><rect width="1280" height="800" fill="#1b1013"/>${felt}<rect x="40" y="40" width="1200" height="720" fill="none" stroke="#3d2a2f" stroke-width="6"/>${foes}<circle cx="640" cy="400" r="15" fill="#efe6d2"/></svg>`;
}

function show(s: Screen): void {
  screen.value = s;
  if (s.id !== 'combat') { world = null; hud.value = null; drawStage(false); }
}

function startCombat(): void {
  world = fakeWorld(run.value ?? newRun());
  show({ id: 'combat' });
  drawStage(true);
  publish();
}

const game: GameController = {
  screen, run, rev, meta, settings, hud, events, paused, touch, hasSavedRun, notice: signal(null), message: signal(null), closeMessage: () => {}, outdated: signal(false), pick, unlocks: signal([]), learned: signal(new Set<string>()),
  learn() {},
  meet() {},
  readCodex() {},
  practice: signal(null), sheet: signal(null), startPractice() { note('startPractice'); }, skipStep() {}, takePracticeReward() {}, endPractice() {},
  draft: signal(null), cancelPick() { pick.value = null; },
  pinContract(id) { note(`pin ${id}`); },
  restoreRoom(id) { note(`restore ${id}`); },
  pour(id) { note(`pour ${id}`); },
  fitGrip(id) { note(`grip ${id}`); },
  hear() {},
  goto(id) { pick.value = null; paused.value = false; show({ id }); },
  startRun(o) { note(`startRun ${JSON.stringify(o)}`); run.value = runApi.newRun({ ...o, seed: o.seed ?? 'HARNESS', daily: !!o.daily, meta: meta.value }); rev.value++; show({ id: 'map' }); },
  continueRun() { show({ id: 'map' }); },
  abandonRun() { paused.value = false; show({ id: 'end', won: false, markers: 9, unlocked: [], done: [] }); },
  climb() { show({ id: 'map' }); },
  chooseLaw() { rev.value++; },
  chooseNode(id) { note(`chooseNode ${id}`); startCombat(); },
  takeReward(i) { note(`takeReward ${i}`); show({ id: 'map' }); },
  leave() { note('leave'); show({ id: 'map' }); },
  buy(i) {
    const s = screen.value;
    if (s.id !== 'shop') return;
    const res = runApi.buy(run.value!, s.shop, i);
    screen.value = { ...s, message: res.reason };
    rev.value++;
  },
  reroll() {
    const s = screen.value;
    if (s.id !== 'shop') return;
    const res = runApi.rerollShop(run.value!, s.shop);
    screen.value = { ...s, message: res.reason };
    rev.value++;
  },
  buyRemoval() { note('buyRemoval'); pick.value = { action: 'remove', count: 1 }; },
  sellVice(i) { runApi.sellVice(run.value!, i); rev.value++; },
  moveVice(i, by) { if (runApi.moveVice(run.value!, i, by)) rev.value++; },
  restChoice(i) {
    const s = screen.value;
    if (s.id !== 'rest') return;
    const outcome = runApi.rest(run.value!, i);
    screen.value = { ...s, outcome };
    if (outcome.pick) pick.value = outcome.pick;
    rev.value++;
  },
  eventChoice(i) {
    const s = screen.value;
    if (s.id !== 'event') return;
    const outcome = runApi.chooseEvent(run.value!, s.event, i);
    screen.value = { ...s, outcome };
    if (outcome.pick) pick.value = outcome.pick;
    rev.value++;
  },
  pickCard(id) {
    const p = pick.value!;
    runApi.resolvePick(run.value!, p, id);
    pick.value = p.count > 1 ? { ...p, count: p.count - 1 } : null;
    rev.value++;
  },
  buyPerk(id) { runApi.buyPerk(meta.value, id); meta.value = { ...meta.value }; },
  setPaused(p) { if (screen.value.id === 'combat') paused.value = p; },
  setSettings(patch) { settings.value = { ...settings.value, ...patch }; },
  uiSound(s) { note(`sound ${s}`); },
  toggleCard(i) {
    note(`toggleCard ${i}`);
    const c = world?.hand.cards[i];
    if (!world || !c) return;
    const sel = world.hand.selected;
    if (sel.includes(c.id)) world.hand.selected = sel.filter((id) => id !== c.id);
    else if (sel.length < 5) world.hand.selected = [...sel, c.id];
    refresh(world);
    publish();
  },
  playHand() {
    note('playHand');
    if (!world) return;
    const score = world.hand.preview;
    if (!score) { game.bestHand(); return; }
    world.hand.cards = world.hand.cards.filter((c) => !world!.hand.selected.includes(c.id));
    world.hand.selected = [];
    refresh(world);
    batch(() => { publish(); emit({ t: 'handPlayed', score, x: 640, y: 400, angle: 0 }); });
  },
  discardHand() {
    note('discardHand');
    if (!world || !world.hand.selected.length || world.hand.discardsLeft <= 0) return;
    world.hand.discardsLeft--;
    world.hand.cards = world.hand.cards.filter((c) => !world!.hand.selected.includes(c.id));
    world.hand.selected = [];
    refresh(world);
    publish();
  },
  bestHand() {
    note('bestHand');
    if (!world) return;
    world.hand.selected = bestHand(world.hand.cards, world.run, world);
    refresh(world);
    publish();
  },
  clearSelection() { if (world) { world.hand.selected = []; refresh(world); publish(); } },
  sortHand(by) {
    if (!world) return;
    world.hand.cards.sort((a, b) => (by === 'rank' ? b.rank - a.rank : a.suit.localeCompare(b.suit)));
    publish();
  },
  aimDrag() {},
  aimRelease() { game.playHand(); },
  aimCancel() {},
  dash() { note('dash'); emit({ t: 'dash', x: 640, y: 400, dx: 1, dy: 0 }); },
  setStick(x, y) { stick.x = x; stick.y = y; },
};

mountUi(document.getElementById('ui')!, game);

const r = run.value;
switch (which) {
  case 'setup': case 'perks': case 'codex': case 'board': case 'parlour': case 'bar': case 'gunsmith': show({ id: which }); break;
  case 'map': show({ id: 'map' }); break;
  case 'reward': {
    const node = r.map.nodes.find((n) => n.id === r.nodeId)!;
    const { choices } = runApi.rollRewards(r, { ...node, kind: 'elite' });
    choices.splice(1, 2, { kind: 'trick', hand: 'flush' }, { kind: 'card', card: card(999, 12, 'H', 'ghost') });
    show({ id: 'reward', gold: 23, choices, taken: false });
    break;
  }
  case 'shop': r.gold = 74; show({ id: 'shop', shop: runApi.rollShop(r) }); break;
  case 'rest': show({ id: 'rest' }); break;
  case 'event': show({ id: 'event', event: runApi.rollEvent(r) }); break;
  case 'end': case 'won':
    r.stats = { kills: 214, handsPlayed: 63, bestHit: 4820, goldEarned: 388, damageTaken: 11, roomsCleared: 14, worldTime: 512, realTime: 1490, handCounts: { pair: 21, flush: 9 } };
    r.act = which === 'won' ? 3 : 2;
    show({ id: 'end', won: which === 'won', markers: 47, unlocked: which === 'won' ? ['Stake 2: House Prices'] : [], done: ['widow', 'spent'] });
    break;
  case 'combat': case 'pause':
    startCombat();
    if (which === 'pause') paused.value = true;
    break;
  case 'pick': show({ id: 'rest' }); pick.value = { action: 'foil', foil: 'gilded', count: 1 }; break;
  case 'settings': case 'deck': case 'menu':
    if (which !== 'settings') show({ id: 'map' });
    // Opened the way a player would, so focus handling is exercised too.
    requestAnimationFrame(() => {
      const label = which === 'settings' ? 'Settings' : which === 'deck' ? 'Deck:' : 'Menu';
      [...document.querySelectorAll('button')].find((b) => b.textContent!.trim().startsWith(label))?.click();
    });
    break;
}

Object.assign(window, {
  harness: {
    game, log,
    get world() { return world; },
    emit,
  },
});
