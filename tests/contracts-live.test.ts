// Every contract, earned the way a player earns it: through the controller, with real hands, dashes,
// discards, kills, hits, shops and run ends. The tests arrange the table (which cards are held, who
// stands where) and never touch a contract's progress or completion.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameAudio, GameRenderer } from '../src/game/contracts';
import { createController } from '../src/game/controller';
import { DRINKS, served, stocked } from '../src/run/bar';
import { CONTRACTS, lockedFor, posted } from '../src/run/contracts';
import { ownsDeck } from '../src/run/mastery';
import { foilsFor, rollCard, rollVice } from '../src/run/rewards';
import { newRun, ownsSidearm, reachable, rollEvent } from '../src/run/run';
import { loadMeta, saveMeta } from '../src/run/save';
import { api } from '../src/sim/combat';
import { director } from '../src/sim/director';
import { BOSS } from '../src/sim/enemyConfig';
import type { CharacterId, Enemy, Foil, MetaState, NodeKind, Rank, RunState, SidearmId, Suit, World } from '../src/shared/types';

vi.stubGlobal('window', { matchMedia: () => ({ matches: false }), addEventListener: () => {} });

const nothing = (): void => {};
const renderer: GameRenderer = {
  setWorld: nothing, frame: nothing, applySettings: nothing, resize: nothing,
  screenToWorld: (x, y) => ({ x, y }), worldToScreen: (x, y) => ({ x, y }),
};
const audio: GameAudio = { unlock: nothing, frame: nothing, ui: nothing, setScene: nothing, applySettings: nothing };

function memory(): Storage {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, v),
  };
}

/** Controlled fights end when the test says so; boss rooms run their real director. */
let finish = false;
const realStart = director.start;
const realUpdate = director.update;
beforeEach(() => {
  finish = false;
  vi.spyOn(director, 'start').mockImplementation((w, a) => {
    if (w.kind === 'boss') realStart(w, a);
    else w.director = {};
  });
  vi.spyOn(director, 'update').mockImplementation((w, a, dt) => (w.kind === 'boss' ? realUpdate(w, a, dt) : finish));
});
afterEach(() => vi.restoreAllMocks());

let tabs = 0;
const open = (storage: Storage) => createController({
  stage: { addEventListener: nothing } as unknown as HTMLElement,
  renderer, audio, storage,
  randomSeed: () => `T${++tabs}`,
  today: () => '2030-01-02',
});
type Game = ReturnType<typeof open>;

/** How many runs a player must have sat through before this contract is on the board. */
function postedAfter(id: string): number {
  const meta = loadMeta(memory());
  for (let played = 0; played < 200; played++) {
    meta.totals.played = played;
    if (posted(meta).some((x) => x.id === id)) return played;
  }
  throw new Error(`${id} is never posted`);
}

/** A player who has just seen `id` go up, with nothing done towards it. */
function arrive(id: string, patch: Partial<MetaState> = {}): { g: Game; storage: Storage; fired: string[] } {
  const storage = memory();
  saveMeta(storage, { ...loadMeta(storage), totals: { played: postedAfter(id) }, ...patch });
  const g = open(storage);
  /** What the player was told: a toast, or a line on the end screen for what only the end could settle. */
  const fired: string[] = [];
  g.unlocks.subscribe((list) => fired.push(...list.map((u) => u.id)));
  g.screen.subscribe((s) => { if (s.id === 'end') fired.push(...s.done.filter((x) => !fired.includes(x))); });
  return { g, storage, fired };
}

// ---------- Playing ----------

const run = (g: Game): RunState => g.run.value!;
const world = (g: Game): World => g.world!;

function frames(g: Game, n: number): void {
  for (let i = 0; i < n; i++) g.frame(0.05);
}

let seeds = 0;
function begin(g: Game, o: { character?: CharacterId; sidearm?: SidearmId; deckId?: string } = {}): void {
  g.startRun({ character: 'gunslinger', stake: 0, seed: `live${++seeds}`, ...o });
}

/** Turns the next room on the path into `kind` and walks in. */
function enter(g: Game, kind: NodeKind = 'fight'): void {
  finish = false;
  const r = run(g);
  if (!reachable(r).length) throw new Error('no way on');
  const id = reachable(r)[0]!;
  r.map.nodes.find((n) => n.id === id)!.kind = kind;
  g.chooseNode(id);
  if (g.world) world(g).obstacles = [];
}

/** The room is won: the director says so, the controller books it, and the reward is skipped or taken. */
function win(g: Game, take?: number): void {
  finish = true;
  frames(g, 80);
  if (g.screen.value.id !== 'reward') return;
  if (take === undefined) g.leave();
  else g.takeReward(take);
}

function fight(g: Game, during: (g: Game) => void = () => {}, kind: NodeKind = 'fight'): void {
  enter(g, kind);
  during(g);
  win(g);
}

function die(g: Game): void {
  const w = world(g);
  w.player.invuln = 0;
  api.hurtPlayer(w, 999, 0, 0);
  frames(g, 60);
}

const RANKS: Record<string, Rank> = { T: 10, J: 11, Q: 12, K: 13, A: 14 };
let nextCard = 50_000;
const cards = (spec: string, foil: Foil | null = null) =>
  spec.split(' ').map((s) => ({ id: nextCard++, rank: RANKS[s[0]!] ?? (Number(s[0]) as Rank), suit: s[1] as Suit, foil }));

function deal(g: Game, spec: string): void {
  const h = world(g).hand;
  h.cards = cards(spec);
  h.selected = [];
  spec.split(' ').forEach((_, i) => g.toggleCard(i));
  g.frame(1 / 60);
}

function play(g: Game, spec: string, settle = 3): void {
  deal(g, spec);
  g.playHand();
  frames(g, settle);
}

function discard(g: Game, spec: string): void {
  deal(g, spec);
  g.discardHand();
  frames(g, 2);
}

function foe(g: Game, dx: number, dy = 0, hp = 1e9, kind: 'chip' | 'dealer' = 'chip'): Enemy {
  const w = world(g);
  const e = api.spawnEnemy(w, kind, w.player.x + dx, w.player.y + dy, { spawnT: 0 });
  e.hp = e.maxHp = hp;
  e.gold = 0;
  return e;
}

const bosses = (g: Game): Enemy[] => world(g).enemies.filter((e) => e.boss && !e.dead);

/** Walks into the boss and takes it apart, unhurt. */
function boss(g: Game, during: (g: Game) => void = () => {}): void {
  enter(g, 'boss');
  const act = run(g).act;
  frames(g, 1);
  world(g).player.invuln = 999;
  frames(g, 30);
  during(g);
  for (let i = 0; i < 20 && g.world && bosses(g).length; i++) {
    for (const e of bosses(g)) { e.spawnT = 0; e.shielded = false; api.damageEnemy(world(g), e, 1e9); }
    frames(g, 5);
  }
  frames(g, 80);
  if (g.screen.value.id === 'reward') g.leave();
  if (act < 3 && run(g).act !== act + 1) throw new Error('the act did not turn');
}

const times = (n: number, f: (i: number) => void): void => { for (let i = 0; i < n; i++) f(i); };

/** Kills `n` weak enemies with blows from a hand, which is all a kill counter sees. */
function slaughter(g: Game, n: number): void {
  times(n, () => api.damageEnemy(world(g), foe(g, 300, 0, 1), 5));
  frames(g, 2);
}

// ---------- One scenario per contract ----------

const PAIR = '9S 9H';
const TWO_PAIR = 'JC JD 4S 4H';
const FLUSH = '2H 6H 9H JH KH';
const STRAIGHT = '5S 6H 7C 8D 9S';
const STRAIGHT_FLUSH = '9C TC JC QC KC';
const HIGH = 'AS';

const SCENARIOS: Record<string, (g: Game) => void> = {
  counter: (g) => { begin(g); boss(g); },
  widow: (g) => { begin(g); fight(g, () => times(3, () => play(g, FLUSH))); },
  cheat: (g) => { begin(g); boss(g); boss(g); },
  walkout: (g) => { begin(g); boss(g); boss(g); boss(g); },
  undertaker: (g) => { begin(g); fight(g, () => slaughter(g, 200)); fight(g, () => slaughter(g, 200)); },
  heiress: (g) => { begin(g); times(12, () => { if (run(g).stats.goldEarned < 200) fight(g, () => {}, 'elite'); }); },
  potters: (g) => { begin(g, { character: 'undertaker' }); boss(g); boss(g); },
  dowry: (g) => { begin(g, { character: 'heiress' }); times(8, () => { if (run(g).gold < 200) fight(g, () => {}, 'elite'); }); },
  spent: (g) => { begin(g); fight(g, () => times(4, () => discard(g, '2S'))); },
  sore: (g) => { begin(g); fight(g); enter(g); die(g); },
  mixed: (g) => { begin(g); fight(g, () => [HIGH, PAIR, TWO_PAIR, '7S 7H 7C'].forEach((h) => play(g, h))); },
  regular: (g) => { times(2, () => { begin(g); fight(g); enter(g); die(g); }); },
  busy: (g) => { begin(g); fight(g, () => times(6, () => play(g, HIGH))); },
  heads: (g) => { begin(g); fight(g, () => slaughter(g, 80)); fight(g, () => slaughter(g, 70)); },
  lastword: (g) => { times(6, () => { begin(g); enter(g); die(g); }); },
  mail: (g) => { begin(g); times(2, () => fight(g, () => times(4, () => discard(g, '2S 3S 4D 5C 7H')))); },
  feet: (g) => {
    begin(g);
    fight(g, () => times(8, (i) => {
      // Keep walking, so the world runs and the charge comes back.
      g.setStick(i % 2 ? 1 : -1, 0);
      frames(g, 60);
      g.dash();
      frames(g, 6);
    }));
    g.setStick(0, 0);
  },
  slate: (g) => { begin(g); fight(g, () => discard(g, '2S 3S 4D 5C 7H')); },
  untouched: (g) => { begin(g); times(4, () => fight(g)); },
  thrifty: (g) => { begin(g); fight(g); },
  deadman: (g) => { begin(g); fight(g, () => times(4, () => play(g, TWO_PAIR))); },
  repeat: (g) => { begin(g); fight(g, () => times(5, () => play(g, PAIR))); },
  thread: (g) => {
    begin(g);
    fight(g, () => {
      const w = world(g);
      w.player.invuln = 0;
      api.hurtPlayer(w, w.player.hp - 2, 0, 0);
      frames(g, 20);
    });
  },
  singles: (g) => { begin(g); fight(g, () => times(6, () => play(g, HIGH))); },
  brisk: (g) => { begin(g); fight(g); },
  blind: (g) => { times(2, () => { begin(g); fight(g, () => times(8, () => play(g, FLUSH))); enter(g); die(g); }); },
  lastdeal: (g) => { times(2, () => { begin(g); boss(g); g.abandonRun(); }); },
  across: (g) => { begin(g); fight(g, () => play(g, STRAIGHT)); },
  rooted: (g) => { begin(g); fight(g); },
  chain: (g) => {
    begin(g);
    fight(g, () => {
      world(g).player.gunTimer = 99;
      times(5, (i) => foe(g, 120, (i - 2) * 30, 5));
      play(g, FLUSH, 20);
    });
  },
  pocket: (g) => { begin(g); times(6, () => { if (run(g).stats.goldEarned < 120) fight(g, () => {}, 'elite'); }); },
  trouble: (g) => { times(4, () => { begin(g); boss(g); g.abandonRun(); }); },
  scratch: (g) => { begin(g); boss(g); },
  dance: (g) => { begin(g); fight(g, () => {}, 'elite'); },
  rack: (g) => {
    begin(g);
    times(6, () => {
      if (run(g).vices.length >= 4) return;
      enter(g, 'elite');
      finish = true;
      frames(g, 80);
      const s = g.screen.value;
      if (s.id !== 'reward') throw new Error('no reward');
      g.takeReward(s.choices.findIndex((c) => c.kind === 'vice'));
    });
  },
  habit: (g) => { begin(g); times(2, () => fight(g, () => times(13, () => play(g, HIGH)))); },
  light: (g) => { begin(g); boss(g); },
  bleeding: (g) => { begin(g); fight(g, () => times(4, () => play(g, FLUSH))); },
  elites: (g) => { begin(g); times(2, () => fight(g, () => {}, 'elite')); },
  envelope: (g) => { begin(g); times(6, () => { if (run(g).gold < 110) fight(g, () => {}, 'elite'); }); },
  hired: (g) => {
    begin(g);
    fight(g, () => times(30, (i) => {
      // Walking, or the clock all but stops and the gun with it.
      g.setStick(i % 2 ? 1 : -1, 0);
      foe(g, i % 2 ? 90 : -90, 0, 1);
      frames(g, 12);
    }));
    g.setStick(0, 0);
  },
  heater: (g) => { begin(g); times(3, () => fight(g)); },
  snake: (g) => { begin(g); boss(g); boss(g); },
  clock: (g) => { begin(g); boss(g); },
  longnight: (g) => { begin(g); times(5, () => fight(g)); boss(g); times(5, () => fight(g)); boss(g); },
  sharp: (g) => {
    begin(g);
    boss(g, () => {
      const [dealer] = bosses(g);
      world(g).player.gunTimer = 99;
      dealer!.spawnT = 0;
      dealer!.shielded = false;
      dealer!.hp = 1;
      dealer!.x = world(g).player.x + 110;
      dealer!.y = world(g).player.y;
      play(g, HIGH, 10);
    });
  },
  bignumber: (g) => {
    begin(g);
    fight(g, () => {
      foe(g, 150);
      play(g, STRAIGHT_FLUSH, 60);
    });
  },
  cuts: (g) => {
    begin(g);
    times(3, () => {
      enter(g, 'rest');
      g.restChoice(1);
      g.pickCard(run(g).deck[0]!.id);
      g.leave();
    });
  },
};

// ---------- Where the reward turns up ----------

function appears(g: Game, reward: string): boolean {
  const meta = g.meta.value;
  const [kind, id] = reward.split(':') as [string, string];
  const fresh = (): RunState => newRun({ character: 'gunslinger', stake: 0, seed: 'where', daily: false, meta });
  switch (kind) {
    case 'character': return meta.characters.includes(id as CharacterId);
    case 'sidearm': return ownsSidearm(meta, id as SidearmId);
    case 'vice': {
      const r = fresh();
      const taken = () => new Set<string>();
      for (let i = 0; i < 3000; i++) if (rollVice(r, { common: 1, uncommon: 1, rare: 1 }, taken()) === id) return true;
      return false;
    }
    case 'event': {
      for (let i = 0; i < 200; i++) {
        const r = newRun({ character: 'gunslinger', stake: 0, seed: `ev${i}`, daily: false, meta });
        r.visited = [reachable(r)[0]!];
        r.map.nodes.find((n) => n.id === r.visited[0])!.kind = 'event';
        if (rollEvent(r).id === id) return true;
      }
      return false;
    }
    case 'foil': {
      const r = fresh();
      if (!foilsFor(r).includes(id as Foil)) return false;
      for (let i = 0; i < 500; i++) if (rollCard(r).foil === id) return true;
      return false;
    }
    case 'deck': {
      const owners: Record<string, CharacterId> = { shaved: 'cheat', potters: 'undertaker', dowry: 'heiress' };
      const who = owners[id] ?? 'gunslinger';
      const owner = { ...meta, characters: [...meta.characters, who] };
      return ownsDeck(meta, who, id)
        && newRun({ character: who, stake: 0, seed: 'd', daily: false, meta: owner, deckId: id }).deckId === id;
    }
    case 'drink': {
      const drink = DRINKS.find((d) => d.id === id)!;
      return stocked(meta, drink) && served({ ...meta, rooms: ['bar'], drink: id }).drink?.id === id;
    }
    default: return false;
  }
}

describe('every contract, earned in play', () => {
  it('has a scenario for each, and no spare ones', () => {
    expect(Object.keys(SCENARIOS).sort()).toEqual(CONTRACTS.map((x) => x.id).sort());
  });

  it.each(CONTRACTS.map((x) => [x.id, x] as const))('%s', (id, contract) => {
    const { g, fired } = arrive(id);
    const locked = lockedFor(g.meta.value).includes(contract.reward);
    expect(g.meta.value.contracts).not.toContain(id);
    if (!contract.reward.startsWith('vice:') && !contract.reward.startsWith('event:') && !contract.reward.startsWith('foil:')) {
      expect(appears(g, contract.reward), 'already there before it was earned').toBe(false);
    } else expect(locked).toBe(true);

    SCENARIOS[id]!(g);

    expect(g.meta.value.contracts, `${id} at ${g.meta.value.progress[id] ?? 0} of ${contract.target}`).toContain(id);
    expect(g.meta.value.unlocked).toContain(contract.reward);
    expect(appears(g, contract.reward), contract.reward).toBe(true);
    expect(fired.filter((x) => x === id)).toHaveLength(1);
    // Doing it all again pays nothing a second time.
    SCENARIOS[id]!(g);
    expect(fired.filter((x) => x === id)).toHaveLength(1);
    expect(g.meta.value.contracts.filter((x) => x === id)).toHaveLength(1);
  });
});

describe('with the second boss of an act in play', () => {
  const BOSS_CONTRACTS = ['counter', 'cheat', 'walkout', 'lastdeal', 'trouble', 'scratch', 'light', 'snake', 'clock', 'sharp'];
  const was = BOSS.alternates;
  afterEach(() => { BOSS.alternates = was; });

  it.each([1, 2])('earns every boss contract whichever boss the seed brings (%s)', (offset) => {
    BOSS.alternates = true;
    const met = new Set<string>();
    for (const id of BOSS_CONTRACTS) {
      seeds = offset * 100 + BOSS_CONTRACTS.indexOf(id) * 7;
      const { g } = arrive(id);
      g.events.subscribe((list) => { for (const e of list) if (e.t === 'bossIntro') met.add(e.kind); });
      SCENARIOS[id]!(g);
      expect(g.meta.value.contracts, id).toContain(id);
    }
    expect([...met]).toEqual(expect.arrayContaining(['pilot', 'bookmaker']));
  });
});

describe('earned in the middle of a fight', () => {
  it('stays earned, and in the pool, when the page is reloaded before the fight ends', () => {
    const { g, storage } = arrive('spent');
    begin(g);
    enter(g);
    expect(run(g).locked).toContain('vice:sunk_cost');
    times(4, () => discard(g, '2S'));
    expect(g.meta.value.contracts).toContain('spent');
    const again = open(storage);
    again.continueRun();
    expect(run(again).locked).not.toContain('vice:sunk_cost');
    expect(run(again).done).toContain('spent');
    // The room itself starts over: nothing else from it was kept.
    expect(run(again).stats.handsPlayed).toBe(0);
    expect(run(again).tally.discarded ?? 0).toBe(0);
  });
});

describe('the clock a timed contract reads', () => {
  it('stops with the last enemy, not while the coins fly in', () => {
    const { g } = arrive('brisk');
    begin(g);
    enter(g);
    g.setStick(1, 0);
    // 24.5 seconds of the player's own time, then the last enemy falls with coins still on the floor.
    frames(g, 490);
    g.setStick(0, 0);
    finish = true;
    world(g).pickups.push({ id: 9999, kind: 'gold', value: 1, x: 40, y: 40, vx: 0, vy: 0, life: 30, dead: false });
    frames(g, 80);
    expect(g.meta.value.contracts).toContain('brisk');
  });
});
