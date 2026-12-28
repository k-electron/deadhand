# Roadmap: crawl, walk, run

Target: a full game with tens of hours in it, not a 15-minute demo. Each stage has a gate. Do not start stacking the
next stage's systems until the gate is met, because more content cannot rescue a fight that isn't fun.

## The loops
| Loop | Length | What you do | Why again |
|---|---|---|---|
| Moment | 2-5 s | Move to draw, stop to think, play a hand | The hand you're one card short of |
| Room | 1-2 min | Survive waves, choose when to spend | Fewer hits, better reward |
| Act | 8-10 min | Route, shop, build, boss | The build is nearly there |
| Run | 25-35 min | Three acts, one identity | A different build next time |
| Career | tens of hours | Characters, stakes, contracts, unlocks, mastery, story | New ways to play, not just bigger numbers |

## Crawl: one great room, one complete run
Core combat, 12 enemies, 3 bosses, 36+ vices, map, shop, events, saves, 4 characters.
**Gate:** a full run works start to finish in a real browser with no errors; a bot that ignores hands loses in act 1;
a sensible bot sometimes wins; thoughtful play clearly beats mashing "best hand".

## Walk: an outer loop worth returning to
- The Parlour (hub between runs): characters to talk to, story that advances on wins *and* losses.
- Contracts: 30+ specific goals that unlock vices, foils, characters and decks into the pool.
- Per-character mastery tracks that unlock new starting decks and side-grade abilities.
- Stakes 0-7, run history, codex completion.
- More characters with truly different rules, and alternative acts so routes differ between runs.
**Gate:** unlocks keep arriving for 15+ hours of play by the bot-derived time model; no strategy wins most often everywhere.

## Run: depth and polish
- Fourth act and true ending, endless mode past the House, weekly rule-twisted challenges, daily run.
- Alternate bosses per act, room objectives beyond "kill everything" (hold, hunt, escape, heist), rare rooms and secrets.
- Synergy pass over all vices, balance from thousands of bot runs, performance, accessibility, gamepad.
**Gate:** a fresh reviewer finds nothing that feels unfinished.

## Which skill drives which pass
Status is what an agent has actually opened, not what is planned.
| Pass | Skills | Status |
|---|---|---|
| Combat feel | game-feel, input-systems, physics-tuning, camera-systems, web-game-playtest, game-loop | done |
| Balance | card-game, roguelike, game-loop | done |
| Full-run QA | web-game-playtest, game-ui-ux, save-systems, game-loop | done |
| Visuals | game-visuals, shader-programming, create-game-assets, performance-optimization, web-game-playtest | done |
| Rooms and routes | level-design, procedural-gen, game-loop | done |
| Smarter enemies and bosses | ai-behavior-trees-utility-ai, game-ai, game-loop | done |
| Outer loop: sidearms, mastery, contracts | rpg, roguelike, save-systems, prototype-fast | done |
| Late game: marked doors, fourth floor, endless, weekly, two characters, vice pass | roguelike, card-game, game-ai, save-systems, web-game-playtest, game-loop | built and checked by bots; not yet played by people |
| Music and mix review | audio-design | after the first deploy, with the player's feedback |
