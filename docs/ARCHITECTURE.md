# Architecture

Strict one-way flow: `shared` <- `sim` / `run` <- `game` -> `render`, `ui`, `audio`.
`sim` and `run` are pure TypeScript: no DOM, no Pixi, no `Math.random`, no `Date`. They run headless in Node for tests and bots.

| Path | Owns | Exports |
|---|---|---|
| `src/shared/types.ts`, `src/shared/rng.ts`, `src/sim/api.ts` | contracts (lead only) | |
| `src/sim/hands.ts` | poker logic | `HAND_SPECS`, `HAND_ORDER`, `evaluate(cards, rules?) -> {type, scoring}`, `scoreHand(played, held, run, world, live, rngOwner?) -> HandScore`, `bestHand(cards, run, world) -> number[]` (ids), `mergedRules(run)` |
| `src/sim/config.ts` | all tuning numbers for player and world | `BASE_STATS`, `TUNING` |
| `src/sim/combat.ts` (+ `attacks.ts`, `player.ts`, `handState.ts`, `collide.ts`) | the world | `createWorld(run, node) -> World`, `step(world, input, realDt)`, `api: CombatApi`, `finishRoom(world)` (writes hp, gold, blood, stats, shattered cards back to the run) |
| `src/sim/enemies.ts` (+ `bosses.ts`, `enemyConfig.ts`) | AI | `enemies: EnemyModule`, `ENEMY_INFO: Record<kind,{name,hint}>` |
| `src/sim/director.ts` | waves, arena layouts | `director: DirectorModule`, `layoutObstacles(w)` |
| `src/run/vices.ts` | relics | `VICES: ViceDef[]`, `viceById(id)` |
| `src/run/run.ts` (+ `map.ts`, `rewards.ts`, `shop.ts`, `events.ts`, `rest.ts`, `characters.ts`, `stakes.ts`, `perks.ts`, `stats.ts`) | run flow | see below |
| `src/run/sidearms.ts`, `decks.ts`, `bar.ts` | what a run can bring: data tables | `SIDEARMS`, `EXTRA_DECKS`, `SIDEGRADES`, `DRINKS`, `GRIPS`, `ROOMS`, `served(meta)`, `restoreRoom` |
| `src/run/contracts.ts` | the 44 contracts and what they unlock | `CONTRACTS`, `posted(meta)`, `judge(facts)`, `lockedFor(meta)`, `pinned`, `togglePin` |
| `src/run/tracker.ts` | facts about one room, read by contracts | `newRoom(w)`, `trackRoom(room, w, events)`, `closeRoom(room, w)` |
| `src/run/mastery.ts`, `story.ts` | character levels; who says what in the Parlour | `addMastery`, `ownsDeck`, `ownsSidegrade`; `nextLine`, `hear` |
| `src/run/save.ts` | persistence | `loadMeta, saveMeta, loadRun, saveRun, clearRun, loadSession, saveSession, claimRun, ownsRun, loadSettings, saveSettings` (take a `Storage`-like, tolerate corrupt data) |
| `src/render/` | Pixi scene | `createRenderer(host: HTMLElement, settings) -> Promise<GameRenderer>` |
| `src/audio/` | WebAudio synth | `createAudio(settings) -> GameAudio` |
| `src/ui/` | Preact screens and HUD | `mountUi(el, game: GameController)` |
| `src/game/` | controller, input, loop | `GameController` |

## Time
`step(world, input, realDt)`: the player moves in **real** time; everything else advances by `dt = realDt * world.timeScale`.
`timeScale` eases toward `lerp(stats.idleTime, 1, |velocity| / moveSpeed)`, is 1 during a dash or `burst`, and the whole step is
skipped while `hitstop > 0`. Substep if dt > 1/60. The controller clamps realDt to 1/20.

## Run API (`src/run/run.ts`)
```ts
newRun(o: { character; stake; seed; daily; meta: MetaState; sidearm?; deckId?; sidegrade? }): RunState
                                              // unowned choices fall back; no drink or grip on a daily
playerStats(run): PlayerStats                 // BASE_STATS + run.mods + vice stats hooks
reachable(run): number[]                      // node ids the player may choose now
enterNode(run, nodeId): MapNode
rollRewards(run, node): { gold: number; choices: Offer[] }   // 3 choices, none after a boss-less treasure edge case
applyOffer(run, offer): { ok: boolean; reason?: string }     // reason when vice slots are full, etc.
describeOffer(run, offer): { title: string; text: string; icon: string; rarity?: Rarity }
rollShop(run): ShopState; buy(run, shop, i); buyRemoval(run, shop); rerollShop(run, shop); sellVice(run, i); sellPrice(run, i)
restOptions(run): EventChoice[]; rest(run, i): EventOutcome
rollEvent(run): EventView; chooseEvent(run, ev, i): EventOutcome
resolvePick(run, pick, cardId): void          // one card at a time
completeNode(run): 'continue' | 'nextAct' | 'victory'
settle(run, meta, won): { markers, unlocked, done, mastery }  // mutates meta
PERKS, buyPerk(meta, id), CHARACTERS, STAKES
```
All mutate `run` in place and draw from `run.rng`, so a seed replays exactly.

## Contracts
A contract is a goal, a target and a `value(facts)`. Facts are the career (`meta`), the run, the room just fought and how
the run ended. The controller judges after every frame with events, when a room is booked, on every other change to a run,
and once more in `settle`. A contract earned mid-fight is also written into the stored run, so a reload keeps it.
`posted(meta)` is the board: four are up from the start, the rest arrive as runs are sat through.

## Saves (version 2)
| Key | Holds |
|---|---|
| `deadhand.meta`, `deadhand.run` | the career and the run in progress |
| `deadhand.meta.bak`, `deadhand.run.bak` | second copies, read only when the first is there but unreadable |
| `deadhand.career` | the fields version 1 does not know, so an old tab writing `meta` cannot erase them |
| `deadhand.meta.v1` | the career as it was before the upgrade |
| `deadhand.screen`, `deadhand.tab` | where a reload lands; which tab may write the run |

A save from a newer version is read but never overwritten. If the browser refuses storage, `main.ts` keeps the game in
memory and the title screen says so.

## Tools
`scripts/bot.ts` plays whole runs (balance by character and stake). `scripts/loadouts.ts` fights single rooms with every
sidearm, deck, side-grade, drink and grip (`--mode check`, `balance`, `gun`, `peaks`, `replay`). `scripts/e2e.cjs` drives a build.

## Renderer / audio / UI interfaces
Defined in `src/game/contracts.ts`.

## Rules for contributors
- Edit only the files you own. Need a contract change? Say so in your report; do not work around it with casts.
- No `any`, no unused exports, comments only where the *why* is not obvious.
- Tests are pragmatic: rules and invariants, not getters. Everything must pass `pnpm check` locally. CI is manual.
