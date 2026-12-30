import type { Affix, Enemy, EnemyKind, MapNode, Obstacle, RunState, Vec, World } from '../shared/types';
import { chance, hashSeed, int, pick, random, range, shuffle, weighted } from '../shared/rng';
import type { CombatApi, DirectorModule } from './api';
import { AFFIXES, AI, BOSS, BOSS_STATS, CREW, DOOR, ELITE_PAIRS, ENEMY_STATS, OBJECTIVES, SCALE, WAVES, type PressedKind } from './enemyConfig';
import { CREWS, type Crew } from './crews';
import { bossFor, clamp, clearRule, lawRule, living, setRule, spawnAdd, spawnPoint, stepBlasts } from './bosses';

/** A circle [x, y, r] in px from the middle of the arena. */
type Stack = readonly [number, number, number];

/** A straight run of touching stacks from one end to the other: cover to fight round, too short to trap anyone. */
function wall(x1: number, y1: number, x2: number, y2: number, r: number): Stack[] {
  const n = Math.ceil(Math.hypot(x2 - x1, y2 - y1) / (r * 1.5));
  return Array.from({ length: n + 1 }, (_, i) => [x1 + ((x2 - x1) * i) / n, y1 + ((y2 - y1) * i) / n, r] as const);
}

/** Both halves of a layout that is the same turned upside down. */
const turned = (half: readonly Stack[]): Stack[] => [...half, ...half.map(([x, y, r]) => [-x, -y, r] as const)];

/**
 * Each asks something different of the player. Every one keeps the middle clear and leaves a way past every stack
 * that the largest of the staff fits through (tests/enemies.test.ts checks both).
 */
const LAYOUTS: readonly (readonly Stack[])[] = [
  // Open floor, then pillars to break line of sight.
  [],
  turned([[-360, -200, 42], [360, -200, 42]]),
  turned([[-320, 0, 55]]),
  turned([[0, -240, 48]]),
  turned([[-380, 0, 40], [0, -240, 32]]),
  // Gates: doors at the sides and in the middle of two walls.
  turned([...wall(-270, -250, -270, -120, 30), ...wall(-270, 120, -270, 250, 30)]),
  // Lanes: a long sight line down the middle, cover above and below it.
  turned(wall(-170, -170, 170, -170, 28)),
  // Slants: a diagonal screen on two corners, a pillar on the others.
  turned([...wall(-400, -220, -270, -130, 28), [300, -210, 40]]),
  // Scatter: small cover everywhere, nowhere safe for long.
  turned([[-400, -220, 32], [-230, 0, 28], [-400, 220, 32], [0, -300, 36], [-140, -180, 28]]),
];
/** What the opening rows are taught with: something to hide behind, and no walls to get round yet. */
const SIMPLE = [LAYOUTS[1]!, LAYOUTS[2]!, LAYOUTS[3]!, LAYOUTS[4]!, LAYOUTS[LAYOUTS.length - 1]!];

/** Fills w.obstacles with a layout for this room, either way round. Boss rooms stay mostly open. */
export function layoutObstacles(w: World): Obstacle[] {
  const layout = w.kind === 'boss' ? LAYOUTS[int(w, 0, 1)]! : pick(w, w.depth <= 2 ? SIMPLE : LAYOUTS);
  const flip = chance(w, 0.5) ? -1 : 1;
  w.obstacles = layout.map(([x, y, r]) => ({
    id: w.nextId++, x: w.arena.w / 2 + x * flip, y: w.arena.h / 2 + y, r, hp: r, maxHp: r, dead: false,
  }));
  return w.obstacles;
}

const WEIGHT: Record<EnemyKind, number> = {
  chip: 5, die: 2.6, croupier: 2.8, cherry: 1.8, bouncer: 1.4, cutpurse: 0.6, shark: 1.8, roulette: 1.2, ante: 1.3, shill: 1.1,
  collector: 1.2, cooler: 0.8, usher: 0.25, pitboss: 0.15,
};
/** Most of one kind in a single wave, so no wave turns into an unreadable pile. */
const CAP: Partial<Record<EnemyKind, number>> = {
  die: 4, croupier: 4, cherry: 5, bouncer: 2, cutpurse: 1, shark: 3, roulette: 2, ante: 2, shill: 1, collector: 2, cooler: 1, usher: 1, pitboss: 1,
};
const ELITES: readonly EnemyKind[] = ['die', 'croupier', 'bouncer', 'shark', 'roulette', 'collector', 'ante'];
const KINDS = Object.keys(ENEMY_STATS) as EnemyKind[];

/** The depth of the room itself, whatever a marked door has let in. */
export const plainDepth = (w: World): number => w.depth - (w.marked ? DOOR.shift[w.run.act - 1]! : 0);

const unlocked = (w: World): EnemyKind[] => KINDS.filter((k) => ENEMY_STATS[k].depth <= w.depth);

/** Dice are held back in the very first room, then let in a few at a time. */
function capFor(w: World, kind: EnemyKind): number {
  if (kind === 'die' && w.depth === 1) return w.wave === w.waves ? 1 : 0;
  if (kind === 'die' && w.depth === 2) return 2;
  // These two change a rule of the game: a marked door does not bring them down early, and the cap counts
  // everyone still standing, not one wave.
  if (kind === 'usher' || kind === 'pitboss') {
    if (plainDepth(w) < ENEMY_STATS[kind].depth) return 0;
    return CAP[kind]! - w.enemies.filter((e) => !e.dead && e.kind === kind).length;
  }
  return CAP[kind] ?? Infinity;
}

function compose(w: World, budget: number): EnemyKind[] {
  const out: EnemyKind[] = [];
  const counts: Partial<Record<EnemyKind, number>> = {};
  let left = budget;
  // The last wave of the first room always brings its one die.
  if (w.depth === 1 && w.wave === w.waves) {
    out.push('die');
    counts.die = 1;
    left -= ENEMY_STATS.die.cost;
  }
  while (left >= 1) {
    const pool = unlocked(w).filter((k) => ENEMY_STATS[k].cost <= left && (counts[k] ?? 0) < capFor(w, k));
    const kind = weighted(w, pool.map((k) => [k, WEIGHT[k]] as const));
    counts[kind] = (counts[kind] ?? 0) + 1;
    left -= ENEMY_STATS[kind].cost;
    out.push(kind);
  }
  return out;
}

function affixesFor(w: World): Affix[] {
  const n = w.run.act === 1 ? 1 : w.run.act === 2 ? int(w, 1, 2) : 2;
  return shuffle(w, [...AFFIXES]).slice(0, n);
}

// ---------- Crews ----------

/** For the crew table's own checks. */
export { CAP as WAVE_CAP };

/** Threat points of a crew. Elites it is led by come free, as a lone elite does. */
const crewCost = (crew: Crew, elites: number): number =>
  crew.posts.reduce((sum, p) => sum + ENEMY_STATS[p.kind].cost * ((p.n ?? 1) - (p.rank && p.rank <= elites ? 1 : 0)), 0);

/**
 * The crew this wave is, if it is one: never in the first act or a Hold room, and never the same one twice in a room.
 * An elite room's elites always bring one, and so does every wave of a Debt after its first.
 */
function drawCrew(w: World, budget: number, elites: number): Crew | null {
  const act = w.run.act;
  if (act === 1 || plainDepth(w) < CREW.fromDepth || objectiveOf(w) === 'hold') return null;
  const due = elites > 0 || (objectiveOf(w) === 'debt' && w.director.sent! > 0);
  if (!due && !chance(w, CREW.chance[act - 1]!)) return null;
  // `capFor` keeps to one Usher and one Pit Boss on the floor: a crew that brings a second waits.
  const alone = (c: Crew): boolean => c.posts.every((p) => (p.kind !== 'usher' && p.kind !== 'pitboss') || capFor(w, p.kind) > 0);
  const open = CREWS.filter((c) => c.from <= plainDepth(w) && alone(c) && !w.director[`crew:${c.id}`] && crewCost(c, elites) <= budget);
  if (!open.length) return null;
  const crew = pick(w, open);
  w.director[`crew:${crew.id}`] = (w.director[`crew:${crew.id}`] ?? 0) + 1;
  return crew;
}

/** The heading from the player under which the crew's posts fit on the table with the least shuffling. */
function muster(w: World, crew: Crew): number {
  const p = w.player;
  const m = 40;
  const turn = range(w, 0, Math.PI * 2);
  let best = turn;
  let least = Infinity;
  for (let i = 0; i < 12; i++) {
    const axis = turn + (i / 12) * Math.PI * 2;
    let off = 0;
    for (const post of crew.posts) {
      const x = p.x + Math.cos(axis + post.side) * post.far;
      const y = p.y + Math.sin(axis + post.side) * post.far;
      off += Math.hypot(Math.max(0, m - x, x - w.arena.w + m), Math.max(0, m - y, y - w.arena.h + m));
      // The screen is wide and the cards lie along its foot: a post far above or below the player is hard to read.
      off += Math.max(0, Math.abs(y - p.y) - CREW.reach);
      if (w.obstacles.some((o) => !o.dead && Math.hypot(o.x - x, o.y - y) < o.r + m)) off += m;
    }
    if (off < least) {
      least = off;
      best = axis;
    }
  }
  return best;
}

function spawnCrew(w: World, api: CombatApi, crew: Crew, elites: number): void {
  const axis = muster(w, crew);
  for (const post of crew.posts) {
    const n = post.n ?? 1;
    for (let i = 0; i < n && living(w) < WAVES.maxAlive; i++) {
      const elite = i === 0 && !!post.rank && post.rank <= elites;
      const a = axis + post.side;
      const off = (i - (n - 1) / 2) * (post.gap ?? 0);
      const at = spawnPoint(w, ENEMY_STATS[post.kind].r * (elite ? AI.elite.r : 1), {
        x: w.player.x + Math.cos(a) * post.far - Math.sin(a) * off,
        y: w.player.y + Math.sin(a) * post.far + Math.cos(a) * off,
      }, CREW.jitter);
      const affixes = elite ? [...pick(w, ELITE_PAIRS[post.kind]!)] : [];
      api.spawnEnemy(w, post.kind, at.x, at.y, { elite, affixes, spawnT: AI.spawnT });
    }
  }
}

function spawnWave(w: World, api: CombatApi): void {
  w.wave++;
  const elite = w.kind === 'elite';
  const depth = plainDepth(w) + (w.marked ? DOOR.budgetShift : 0);
  const full = Math.min(WAVES.maxBudget, WAVES.budget + WAVES.budgetPerDepth * depth) * WAVES.actBudget[w.run.act - 1]!;
  let budget = (WAVES.opening[depth - 1]?.[1] ?? full) * (1 + SCALE.countPerStake * w.run.stake);
  if (w.marked) budget *= DOOR.budget[w.run.act - 1]!;
  // The endless floors are hard enough on their own: their elite rooms stay as they were.
  const endless = w.run.beyond?.mode === 'endless';
  if (elite) budget *= WAVES.eliteBudget[endless ? 0 : w.run.act - 1]!;
  const objective = objectiveOf(w);
  if (objective) budget *= OBJECTIVES[objective].budget[w.run.act - 1]!;
  const before = living(w);
  // The second elite arrives with the second wave, deep enough into the run. A marked door sends one every time.
  const elites = w.marked || w.run.laws.includes('company') || (elite && (w.wave === 1 || (w.wave === 2 && w.depth >= 8)));
  // From act 2 an elite room's elites come at the head of a crew, two of them on the first wave of act 3.
  const ranks = elite && elites && w.run.act > 1 && !endless ? (w.run.act === 3 && w.wave === 1 ? 2 : 1) : 0;
  const crew = elite && endless ? null : drawCrew(w, budget, ranks);
  if (elites && !(crew && ranks)) {
    const kind = pick(w, ELITES.filter((k) => ENEMY_STATS[k].depth <= w.depth));
    spawnAdd(w, api, kind, ENEMY_STATS[kind].r * AI.elite.r, undefined, affixesFor(w));
  }
  let anchor: Vec | undefined;
  const turn = range(w, 0, Math.PI * 2);
  let rest: EnemyKind[];
  if (crew) {
    spawnCrew(w, api, crew, ranks);
    const cap = (w.marked ? CREW.doorChips : CREW.chips)[w.run.act - 1]!;
    rest = Array<EnemyKind>(Math.min(Math.floor(budget - crewCost(crew, ranks)), cap)).fill('chip');
  } else rest = compose(w, budget);
  rest.slice(0, WAVES.maxAlive - living(w)).forEach((kind, i) => {
    // Knots of four, each on its own side of the player.
    if (i % 4 === 0) {
      const a = turn + (i / 4) * 2.4;
      const r = range(w, ...WAVES.ring);
      anchor = spawnPoint(w, 30, { x: w.player.x + Math.cos(a) * r, y: w.player.y + Math.sin(a) * r }, 70);
    }
    spawnAdd(w, api, kind, ENEMY_STATS[kind].r, anchor);
  });
  w.director.last = living(w) - before;
  w.director.t = 0;
  w.events.push({ t: 'wave', wave: w.wave, waves: w.waves });
}

// ---------- Marked doors and last orders ----------

/**
 * The marked doors of this act: one fight on each of `DOOR.rows`, fixed by the seed and the map, so the map can show
 * them beforehand. A plain fight is preferred to one with an objective.
 */
export function markedDoors(run: Pick<RunState, 'seed' | 'act' | 'map' | 'beyond'>): number[] {
  if (run.beyond) return [];
  return DOOR.rows.flatMap((row) => {
    const fights = run.map.nodes.filter((n) => n.row === row && n.kind === 'fight');
    const plain = fights.filter((n) => !objectiveFor(run, n));
    const from = plain.length ? plain : fights;
    return from.length ? [from[int({ rng: hashSeed(`${run.seed}:${run.act}:${row}:door`) }, 0, from.length - 1)]!.id] : [];
  });
}

/** How much harder hands and vices hit by now: 1 until last orders are called, long after any room should be over. */
export const overtime = (w: World): number =>
  (w.run.beyond?.mode === 'endless' ? 1 : 1 + BOSS.overtime.perSecond * Math.max(0, w.time - BOSS.overtime.from));

/** Says so on the table, unless a House Rule has the floor. */
function lastOrders(w: World): void {
  const bonus = Math.floor((overtime(w) - 1) * 10) * 10;
  if (bonus <= 0 || w.rule?.bannedSuit || w.rule?.bannedHand) return;
  const text = `Your hands now hit ${w.kind === 'boss' ? 'the boss for ' : ''}${bonus}% ${w.kind === 'boss' ? 'more' : 'harder'}.`;
  if (w.rule?.text === text) return;
  const first = w.rule?.id !== 'obj:lastorders';
  w.rule = { id: 'obj:lastorders', name: 'Last orders', text, t: 0 };
  if (first) w.events.push({ t: 'rule', rule: w.rule });
}

// ---------- Objectives ----------

export type Objective = 'hold' | 'hunt' | 'debt';
/** As stored in w.director.objective; 0 is a room that only wants clearing. */
const OBJECTIVE_IDS: readonly (Objective | null)[] = [null, 'hold', 'hunt', 'debt'];
const BANNERS: Record<Objective, { name: string; text: (left: number) => string }> = {
  hold: { name: 'Hold the light', text: (left) => `Stand in the light. Time does not stop there, even when you stand still. ${left}s to go.` },
  hunt: { name: 'Hunt the mark', text: () => 'Kill the croupier under the gold arrow. It slips away twice before you can finish it.' },
  debt: { name: 'Survive the count', text: (left) => `Stay alive. Standing still all but stops the count. ${left}s to go.` },
};

/** What a room asks for besides clearing it. Fixed by the seed and the room, so a map may show it beforehand. */
export function objectiveFor(run: Pick<RunState, 'seed' | 'act'>, node: Pick<MapNode, 'id' | 'row' | 'kind'>): Objective | null {
  if (node.kind !== 'fight' || (run.act === 1 && node.row < OBJECTIVES.fromRow)) return null;
  const seed = { rng: hashSeed(`${run.seed}:${run.act}:${node.id}:objective`) };
  return random(seed) < OBJECTIVES.chance ? OBJECTIVE_IDS[int(seed, 1, 3)]! : null;
}

export const objectiveOf = (w: World): Objective | null => OBJECTIVE_IDS[w.director.objective ?? 0]!;

/** True while the player stands in the spotlight of a Hold room. */
export const inHoldLight = (w: World): boolean =>
  w.status === 'fighting' && objectiveOf(w) === 'hold' && Math.hypot(w.player.x - w.director.sx!, w.player.y - w.director.sy!) < w.director.sr!;

/** The Usher whose torch the player stands in, if any. */
export const torchOn = (w: World): Enemy | undefined =>
  w.status === 'fighting'
    ? w.enemies.find((e) => e.kind === 'usher' && !e.dead && e.spawnT <= 0 && Math.hypot(w.player.x - e.x, w.player.y - e.y) < AI.usher.light)
    : undefined;

/** True where time does not wait for the player: the Hold light, or an Usher's. */
export const spotlit = (w: World): boolean => inHoldLight(w) || !!torchOn(w);

/** Puts the light somewhere open, a short walk from the player. */
function moveLight(w: World): void {
  const t = OBJECTIVES.hold;
  const p = w.player;
  let best = { x: w.arena.w / 2, y: w.arena.h / 2 };
  for (let i = 0; i < 40; i++) {
    const at = { x: range(w, t.margin, w.arena.w - t.margin), y: range(w, t.margin, w.arena.h - t.margin) };
    const d = Math.hypot(at.x - p.x, at.y - p.y);
    if (d < t.near || d > t.far || w.obstacles.some((o) => !o.dead && Math.hypot(o.x - at.x, o.y - at.y) < o.r + 40)) continue;
    best = at;
    break;
  }
  w.director.sx = best.x;
  w.director.sy = best.y;
}

function banner(w: World): void {
  const kind = objectiveOf(w)!;
  const left = Math.max(0, Math.ceil(w.director.goal! - w.director.held!));
  const { name, text } = BANNERS[kind];
  // A law's banned suit stays banned under the banner, and the banner goes on saying so.
  const law = lawRule(w.run);
  // The law comes first: the HUD reads the count off the end of the line.
  const line = law ? `${law.text} ${text(left)}` : text(left);
  if (w.rule?.text === line) return;
  const first = w.rule?.id !== `obj:${kind}`;
  w.rule = { id: `obj:${kind}`, name, text: line, t: left, ...(law?.bannedSuit ? { bannedSuit: law.bannedSuit } : {}) };
  // Announced once; after that only the count changes.
  if (first) w.events.push({ t: 'rule', rule: w.rule });
}

function spawnMark(w: World, api: CombatApi): void {
  const p = spawnPoint(w, ENEMY_STATS.croupier.r * AI.elite.r, { x: w.arena.w - w.player.x, y: w.arena.h - w.player.y });
  const mark = api.spawnEnemy(w, 'croupier', p.x, p.y, { elite: true, hpScale: OBJECTIVES.hunt.hp, spawnT: AI.spawnT });
  mark.data.mark = 1;
  mark.data.slips = w.director.slips = OBJECTIVES.hunt.legs - 1;
  w.director.mark = mark.id;
}

/** Each time the mark slips away, someone turns up between you and where it has gone. */
function guardMark(w: World, api: CombatApi): void {
  const mark = w.enemies.find((e) => e.id === w.director.mark && !e.dead);
  if (!mark || !(mark.data.slips! < w.director.slips!)) return;
  w.director.slips = mark.data.slips!;
  const p = w.player;
  const a = Math.atan2(mark.y - p.y, mark.x - p.x);
  const out = clamp(Math.hypot(mark.x - p.x, mark.y - p.y) - 100, AI.spawnClear + 20, 420);
  OBJECTIVES.hunt.guard[w.run.act - 1]!.forEach((kind, i) => {
    if (living(w) >= WAVES.maxAlive) return;
    const b = a + i * 0.5;
    const at = spawnPoint(w, ENEMY_STATS[kind].r, { x: p.x + Math.cos(b) * out, y: p.y + Math.sin(b) * out }, CREW.jitter);
    api.spawnEnemy(w, kind, at.x, at.y, { spawnT: AI.spawnT });
  });
}

function objectiveRoom(w: World, api: CombatApi, dt: number): boolean {
  const kind = objectiveOf(w)!;
  const d = w.director;
  const alive = living(w);
  d.t! += dt;
  const thinned = alive <= Math.floor(d.last! * WAVES.remain) && d.t! >= WAVES.breather;
  const due = d.sent === 0 ? d.t! >= WAVES.firstDelay : thinned || d.t! >= OBJECTIVES.timeout;
  if (due && d.sent! < OBJECTIVES.waves && alive < OBJECTIVES.crowd) {
    // The wave counter stays at one of one: how long the room lasts is up to the objective.
    w.wave = 0;
    spawnWave(w, api);
    if (kind === 'hunt' && d.sent === 0) spawnMark(w, api);
    d.sent!++;
  }
  if (d.sent === 0) return false;

  if (kind === 'hunt') guardMark(w, api);
  if (kind === 'debt') d.held! += dt;
  else if (kind === 'hold' && inHoldLight(w)) {
    d.held! += dt;
    if (d.held! >= d.moveAt! && d.held! < d.goal! - 2) {
      d.moveAt! += OBJECTIVES.hold.move;
      moveLight(w);
    }
  }
  const done = kind === 'hunt' ? !w.enemies.some((e) => e.id === d.mark && !e.dead) : d.held! >= d.goal!;
  if (!done) {
    banner(w);
    return false;
  }
  // The table is satisfied: whoever is left walks out.
  for (const e of w.enemies) e.dead = true;
  clearRule(w);
  return true;
}

function spawnBoss(w: World, api: CombatApi): void {
  const kind = bossFor(w.run);
  const xs = kind === 'snakeEyes' ? [0.28, 0.72] : [0.5];
  const made = xs.map((fx) => {
    const p = spawnPoint(w, BOSS_STATS[kind].r, { x: w.arena.w * fx, y: w.arena.h * 0.16 }, 50);
    return api.spawnEnemy(w, kind, p.x, p.y, { spawnT: AI.spawnT });
  });
  if (made.length === 2) {
    made[0]!.data.partner = made[1]!.id;
    made[1]!.data.partner = made[0]!.id;
  }
  w.wave = w.waves;
  w.events.push({ t: 'bossIntro', kind });
  w.events.push({ t: 'wave', wave: 1, waves: 1 });
}

/** Who the boss in the room sends for, and how often, in the phase it has reached. `own`: from `BOSS.staff`. */
function staffFor(w: World): { own: boolean; every: number; send: readonly EnemyKind[] } {
  const bosses = w.enemies.filter((e) => e.boss && !e.dead);
  const own = bosses[0]!.data.gentle ? undefined : BOSS.staff[bosses[0]!.kind as PressedKind];
  if (own) return { own: true, ...own[Math.max(...bosses.map((e) => e.data.phase ?? 0))]! };
  const act = w.run.act - 1;
  const send = Array.from({ length: BOSS.addCount[act]! }, (_, i): EnemyKind => (act > 0 && i === 0 ? 'die' : 'chip'));
  return { own: false, every: BOSS.addEvery[act]!, send };
}

function bossRoom(w: World, api: CombatApi, dt: number): boolean {
  if (!w.enemies.some((e) => e.boss && !e.dead)) {
    // The table folds: whatever staff is left walks out with the boss.
    for (const e of w.enemies) e.dead = true;
    clearRule(w);
    return true;
  }
  lastOrders(w);
  w.director.t = (w.director.t ?? 0) + dt;
  const staff = staffFor(w);
  const late = Math.max(0, Math.ceil((w.time - BOSS.patience) / BOSS.addEvery[w.run.act - 1]!));
  if (w.director.t >= staff.every) {
    w.director.t = 0;
    // A call is sent only once some of the last have gone. A boss out of patience sends regardless, but one with
    // staff of its own adds only the extra: a whole call on top of a whole call would bury the table.
    const short = w.enemies.filter((e) => !e.boss && !e.dead).length < staff.send.length + late;
    const count = short || (late > 0 && !staff.own) ? staff.send.length + late : late;
    for (let i = 0; i < count; i++) spawnAdd(w, api, staff.send[i] ?? 'chip', 16);
  }
  return false;
}

export const director: DirectorModule = {
  start(w, api) {
    w.director = { t: 0, last: 0, purse: int(w, ...AI.gold.purse) };
    w.wave = 0;
    if (w.kind === 'boss') {
      w.waves = 1;
      spawnBoss(w, api);
      return;
    }
    w.waves = w.marked ? DOOR.waves : WAVES.opening[w.depth - 1]?.[0] ?? (w.kind === 'elite' ? WAVES.eliteCount : WAVES.count);
    // A marked door asks only that the room be cleared.
    const kind = w.marked ? null : objectiveFor(w.run, { id: w.run.nodeId ?? -1, row: (w.depth - 1) % SCALE.rowsPerAct, kind: w.kind });
    if (!kind) return;
    w.waves = 1;
    Object.assign(w.director, {
      objective: OBJECTIVE_IDS.indexOf(kind), sent: 0, held: 0,
      goal: kind === 'hunt' ? 0 : OBJECTIVES[kind].goal[w.run.act - 1]!,
    });
    if (kind === 'hold') {
      Object.assign(w.director, { sr: OBJECTIVES.hold.r, moveAt: OBJECTIVES.hold.move });
      moveLight(w);
    }
  },

  update(w, api, dt) {
    const pending = stepBlasts(w, api, dt);
    if (w.kind === 'boss') return bossRoom(w, api, dt);
    if (w.director.objective) return objectiveRoom(w, api, dt);
    if (w.marked && !w.rule) {
      const text = w.run.aces.includes(w.run.act) ? 'You already hold this act’s Ace.' : 'This is the Ace room. Clear it and the Ace is yours.';
      setRule(w, { id: 'obj:door', name: 'Marked door', text, t: 0 });
    }
    // Elites that mend faster than a thin hand can cut would otherwise hold a player here for good.
    lastOrders(w);
    const alive = living(w);
    w.director.t! += dt;
    if (w.wave >= w.waves) return alive === 0 && !pending;
    const t = w.director.t!;
    const thinned = alive <= Math.floor(w.director.last! * WAVES.remain) && t >= WAVES.breather;
    if (w.wave === 0 ? t >= WAVES.firstDelay : thinned || t >= WAVES.timeout) spawnWave(w, api);
    return false;
  },
};
