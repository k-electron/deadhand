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
| `src/run/run.ts` (+ `map.ts`, `rewards.ts`, `shop.ts`, `events.ts`, `characters.ts`, `stakes.ts`, `perks.ts`) | run flow | see below |
| `src/run/save.ts` | persistence | `loadMeta, saveMeta, loadRun, saveRun, clearRun, loadSettings, saveSettings` (take a `Storage`-like, tolerate corrupt data) |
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
newRun(o: { character: CharacterId; stake: number; seed: string; daily: boolean; meta: MetaState }): RunState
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
settle(run, meta, won): { markers: number; unlocked: string[] }  // mutates meta
PERKS, buyPerk(meta, id), CHARACTERS, STAKES
```
All mutate `run` in place and draw from `run.rng`, so a seed replays exactly.

## Renderer / audio / UI interfaces
Defined in `src/game/contracts.ts`.

## Rules for contributors
- Edit only the files you own. Need a contract change? Say so in your report; do not work around it with casts.
- No `any`, no unused exports, comments only where the *why* is not obvious.
- Tests are pragmatic: rules and invariants, not getters. Everything must pass `npm run check` locally. CI is manual.
