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
| `src/sim/director.ts` (+ `crews.ts`) | waves, crews, arena layouts | `director: DirectorModule`, `layoutObstacles(w)` |
| `src/run/vices.ts` | relics | `VICES: ViceDef[]`, `viceById(id)` |
| `src/run/run.ts` (+ `map.ts`, `rewards.ts`, `shop.ts`, `events.ts`, `rest.ts`, `characters.ts`, `stakes.ts`, `perks.ts`, `stats.ts`) | run flow | see below |
| `src/run/sidearms.ts`, `decks.ts`, `bar.ts` | what a run can bring: data tables | `SIDEARMS`, `EXTRA_DECKS`, `SIDEGRADES`, `DRINKS`, `GRIPS`, `ROOMS`, `served(meta)`, `restoreRoom` |
| `src/run/contracts.ts` | the 48 contracts and what they unlock | `CONTRACTS`, `posted(meta)`, `judge(facts)`, `lockedFor(meta)`, `pinned`, `togglePin` |
| `src/run/tracker.ts` | facts about one room, read by contracts | `newRoom(w)`, `trackRoom(room, w, events)`, `closeRoom(room, w)` |
| `src/run/mastery.ts`, `story.ts` | character levels; who says what in the Parlour | `addMastery`, `ownsDeck`, `ownsSidegrade`; `nextLine`, `hear` |
| `src/run/laws.ts`, `weekly.ts` | House Laws of the endless floors; the week's seed, character and law | `LAWS`, `lawById`, `lawChoices`; `weekOf`, `weeklyTable` |
| `src/run/save.ts` | persistence | `newerStored, loadMeta, saveMeta, loadRun, saveRun, clearRun, loadSession, saveSession, claimRun, ownsRun, loadSettings, saveSettings` (take a `Storage`-like, tolerate corrupt data) |
| `src/run/profiles.ts` | two profiles on one device (docs/PROFILES.md) | `profileView(storage, id)`, `openProfiles(device)`, `activeProfile`, `profileSummary`, `switchProfile`, `resetProfile`, `writeBoth` |
| `src/render/` | Pixi scene | `createRenderer(host: HTMLElement, settings) -> Promise<GameRenderer>` |
| `src/audio/` | WebAudio synth | `createAudio(settings) -> GameAudio` |
| `src/ui/` | Preact screens and HUD | `mountUi(el, game: GameController)` |
| `src/game/` | controller, input, loop | `GameController` |
| `src/game/bindings.ts` | named actions and what is bound to them; one-handed presets. Pure: storage is handed in | `ACTIONS`, `Controls`, `loadControls`, `saveControls`, `unbound` |
| `src/game/pad.ts` | raw `Gamepad` snapshots into presses and sticks, with dead zones. No DOM | `PadReader`, `radialDeadzone` |

## Time
`step(world, input, realDt)`: the player moves in **real** time; everything else advances by `dt = realDt * world.timeScale`.
`timeScale` eases toward `lerp(stats.idleTime, 1, |velocity| / moveSpeed)`, is 1 during a dash or `burst`, and the whole step is
skipped while `hitstop > 0`. Substep if dt > 1/60. The controller clamps realDt to 1/20.

## Run API (`src/run/run.ts`)
```ts
newRun(o: { character; stake; seed; daily; meta: MetaState; sidearm?; deckId?; sidegrade?; week? }): RunState
                                              // unowned choices fall back; no drink or grip on a daily
playerStats(run): PlayerStats                 // BASE_STATS + run.mods + vice stats hooks
reachable(run): number[]                      // node ids the player may choose now
enterNode(run, nodeId, door?): MapNode       // door: open the marked door beside it
markedDoors(run): number[]                    // fixed by seed and map
canGoUpstairs(run); openStairs(run); climb(run, 'upstairs' | 'endless'); chooseLaw(run, id)
rollRewards(run, node): { gold: number; choices: Offer[] }   // 3 choices, none after a boss-less treasure edge case
applyOffer(run, offer): { ok: boolean; reason?: string }     // reason when vice slots are full, etc.
describeOffer(run, offer): { title: string; text: string; icon: string; rarity?: Rarity }
rollShop(run): ShopState; buy(run, shop, i); buyRemoval(run, shop); rerollShop(run, shop); sellVice(run, i); moveVice(run, i, by); sellPrice(run, i)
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
`posted(meta)` is the board: six are up from the start, the rest arrive as runs are sat through.

## Saves (version 3)
Version 3 adds the run's door, Aces, floors past the House, House Laws and week, and the career's upstairs wins, endless
best and weekly bests. Version 1 and 2 saves upgrade on load (`tests/migrate.test.ts`, with a version 2 save made by the
version 2 code). A withdrawn perk drops out of `meta.perks` on load and its markers are handed back (`refundFor` in
`src/run/perks.ts`); the shape of the save is unchanged, so this needs no new version.

| Key | Holds |
|---|---|
| `deadhand.meta`, `deadhand.run` | the career and the run in progress |
| `deadhand.meta.bak`, `deadhand.run.bak` | second copies, read only when the first is there but unreadable |
| `deadhand.career` | the fields version 1 does not know, so an old tab writing `meta` cannot erase them |
| `deadhand.meta.v1`, `deadhand.meta.v2` | the career as it was before each upgrade |
| `deadhand.before.v<N>` | all progress as it was before upgrade steps ran on version N, to be got back by hand |
| `deadhand.notes` | what the player is to be told and has not closed yet, as `{ id, text }` |
| `deadhand.learned` | what has been explained, and as `note:<id>` the messages closed |
| `deadhand.ended` | receipts: what each of the newest 100 runs that are over paid |
| `deadhand.upgrading` | what an upgrade, a moved save or a cloud take is in the middle of writing (`writeTogether`) |
| `deadhand.sync`, `deadhand.sync.lease` | cloud saves: what was synced, and which tab is syncing. `on` here is the switch for both profiles |
| `deadhand.screen`, `deadhand.tab` | where a reload lands; which tab may write the run |
| `deadhand2.*` | Profile 2: its own of every key above and below that belongs to a profile (docs/PROFILES.md) |
| `deadhand.played`, `deadhand2.played` | when a run was last played in that profile, for the picker |
| `deadhand2.active` | the profile that is open, in sessionStorage for the tab and localStorage for the next visit |
| `deadhand2.both` | what a change to both profiles at once is in the middle of writing (`writeBoth`) |
| `deadhand.controls` | key and pad bindings, stick dead zone, swapped sticks (`src/game/bindings.ts`); not versioned: anything missing or unusable falls back to the default for that action |
| `deadhand.access` | text size and thumb side (`src/ui/comfort.tsx`); unreadable values fall back to the defaults |

**Adding a field** needs no step: give it a default where `loadMeta` or `loadRun` reads it. A field an older build would
drop to the player's loss needs a new version, so add a step with nothing but its `to`.

**Adding an upgrade step that resets something**, in `src/run/steps.ts`:
1. Append to `STEPS` an object whose `to` is one above `META_VERSION` (which then follows it by itself).
2. Say what starts again in `resets` (`'run'`, `'stakes'`, `'daily'`, `'weekly'`), and write a `message` in plain words.
3. To sell perks back, list each in `refundPerks` with what its levels cost today, copied out as numbers, not imported.
4. Never edit or remove a step once it has shipped; if the run's shape changed, `loadRun` must still read the old one.
5. In `tests/upgrade.test.ts`, run `upgrade` on a real save from the version before, twice, and check what is left.

`upgrade` (`src/run/upgrade.ts`) is the one function that runs steps: pure, over a bundle of the stored strings, in order
while the stored version is below `to`. Boot (`upgradeStored`, which first keeps the copy, then notes in
`deadhand.upgrading` what it is about to write, so that a start cut off half way is finished at the next) and a pasted
code use it, and
anything else that brings progress in must call it before reading or comparing. A blank career starts at the newest
version. A run closed by a step is paid as walking away pays, counts as no loss and shows as "Closed by an update".
A step's `message` stays on the title until the player closes it (`game.message`), once per career.

**Newer versions.** When the stored career or run says a higher version than this build's (`newerStored`), the controller
can write no `deadhand.` key but the device's own (settings, controls, access, hints): its storage is wrapped in `guard`,
which asks at every write, because another tab can upgrade the save mid-run. The title then offers only the update
(`catchUp` in `src/pwa.ts`) and Settings, and no code can be loaded over it. So a newer build must keep `meta` and `run`
as JSON with a numeric `version` at the top, and must raise it for any change that an older build would damage. Builds
from before the gate still remove a run they cannot read.

**Identity.** The controller gives each run a random `id` (never from its seed or rng); one saved without gets one when
continued. The history record holds it and `at` (epoch milliseconds, passed in). `settle` pays nothing for an id the
history already holds; the House and the floors above share one record. A saved screen belongs to the run with its id. Every booking also leaves a
receipt in `deadhand.ended` (the climb's under `id+`), which `settle` asks first: it is what lets two careers be joined
without paying one run twice.

`readBundle` (`src/run/bundle.ts`) judges a whole set of stored strings as `empty`, `ok`, `newer` or `damaged` without
guessing or throwing; use it, not `loadMeta`, on anything that did not come from this device's own storage.
`meta.daily` keeps the newest 400 days.

If the browser refuses storage, `main.ts` keeps the game in memory and the title screen says so.

**Cloud saves** are optional, and only in a build with a Puter app id: the engine is in `src/cloud/`, its screens in
`src/ui/cloud/`, and [CLOUD-SAVES.md](CLOUD-SAVES.md) says how it behaves. It reads the save through `readBundle` and `upgrade`, and replaces it through `applyBundle`.

## Installed app
A plain web page the browser can add to a home screen; no store, no wrapper. `vite.config.ts` writes `sw.js` from
`src/sw.template.js` with every file of the build. A new version downloads in the background and waits for the title
screen's button or the next launch. **Every deploy must contain an `sw.js`**: without one, old copies never leave.
If an offline copy goes bad, deploy a build made with `OFFLINE=off pnpm build` (`src/sw-off.js`), which removes them.
`src/pwa.ts` holds updates, installing and the wake lock; `src/run/transfer.ts` turns progress into a code.
`node scripts/pwa-check.cjs [dist]` tests all of it. New `deadhand.*` keys worth keeping go in `KEYS` in `transfer.ts`.

## Tools
`scripts/bot.ts` plays whole runs (balance by character and stake; `--doors`, `--climb`, `--endless`, `--week`). `scripts/loadouts.ts` fights single rooms with every
sidearm, deck, side-grade, drink, grip and vice (`--mode check`, `balance`, `gun`, `peaks`, `replay`). `scripts/e2e.cjs` drives a build.

## Practice table (tutorial)

"Learn to play" on the title runs a real fight on a throwaway run. The table is rigged from outside; the sim's one concession is `World.noCrit`, so that a picked hand lands exactly what its preview says.

- `src/tutorial/table.ts` makes the world (`newRun` with an empty career, no waves, no obstacles, an empty hand) and holds the verbs that rig it: order the deck, stand targets, hang shots. Cards are never put into the hand: they are dealt and drawn with the game's own `drawCards`, and `queue` makes the ones a step needs the next in line, so the count of cards left stays true. Targets arrive with the normal spawn fade and leave with the normal kill burst. They stand level with the player, never up where the words are, nor below where the panel has its other place.
- What else is rigged: the gun's shots bend to the die (none misses, so its health alone sets how long the gun step lasts), and a dash at the ring makes the ring harmless as it begins and, off a wall, is run whole from where it started.
- `src/tutorial/lesson.ts` is the list of steps (`STEPS`: walk, gun, pair, draw, vice, dash, swap, flush, end). For each: `enter` sets the table, `supply` puts back what was spent, `passed` says when it was done, `choose` picks the line and what to outline. Pure, so `tests/tutorial.test.ts` plays it.
- What it tells the screen (`View`): `line` is what to do; `result` is what the last step showed, alone for a beat and then kept until read and the next step begun; `aside` is a hurt line, which never replaces the instruction; `shown` lists the HUD parts brought in so far. What has not been brought in does nothing even by key: no dash charges or discards, and no cards before the deal.
- Lines that no act of the player's answers stay for a slow reader's time (`HOLD`); the test checks those constants against the words of every device. The gun step has two of them, and is not passed until the second has had its time.
- A wrong hand is answered by what is true of the hand left behind: walking is asked for only when what was wanted has to be drawn again.
- `src/ui/tutorial/words.ts` has the words per device; `teach.ts` says which Act 1 hints a passed step makes unnecessary; `layer.tsx` draws the bar, the panel, the ring to walk to, the reward and last card (its words are `lastCard` in `words.ts`), and the pause sheet.
- The words have one reading place (`LessonPanel`): a panel of fixed size under the bar, with a small row for `aside` (or `result`) over the instruction. New words take the old ones' place: the old fade out, then the new fade in, so two sentences are never printed over each other. It has one other place, low over the table, which it takes when the player (or, ranking lower, what the words are about) would be under it, with a delay both ways. That place is never taken over the player, and the choice waits for anyone still arriving. The travelling words of `FightHints` are for Act 1 only.
- Outlines and the enemy ring are shared by both (`src/ui/hints/marks.tsx`, `hints.css`): steady, with a glow that changes only in opacity, all on one clock. What is pinned to the table (the enemy ring, the ring to walk to) is written by a plain signal `effect`, in the same frame as the picture: `useHudEffect` runs a frame later.
- `shown` reaches the HUD as `has-*` classes (`tutorial.css`): a part not brought in keeps its place but is unseen, unpressable and unread, and `withhold` in the controller drops its keys. Toasts and the discard badge are off at this table.
- "Play for real" continues a saved run; with none, and no run finished, it starts the default first run at its map; otherwise it opens New Run.
- The controller holds it in `practice`. It never saves, books or judges anything while that is set, and leaving drops the run. The only things written are the ids of what was taught (`deadhand.learned`).

To change a step, edit its cases in `lesson.ts` and its lines in `words.ts`; a new step also needs a row in `TAUGHT` and in the test's `DO`. Then run `node scripts/tutorial.cjs <url>` (in parts: name the runs) and look at the pictures. It also checks every drawn frame: the panel never blanks or leaves its two places, no two sentences show at once, no outline blinks, the ring is round its enemy, and nothing it must not cover is under it.

## Renderer / audio / UI interfaces
Defined in `src/game/contracts.ts`.

## Rules for contributors
- Edit only the files you own. Need a contract change? Say so in your report; do not work around it with casts.
- No `any`, no unused exports, comments only where the *why* is not obvious.
- Tests are pragmatic: rules and invariants, not getters. Everything must pass `pnpm check` locally. CI is manual.
