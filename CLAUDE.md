# Deadhand
Browser roguelike: time moves when you move, attacks are poker hands. Read `docs/DESIGN.md` for intent and `docs/ARCHITECTURE.md` for module ownership and contracts.

- Use **pnpm**, never npm or npx (`pnpm exec`, `pnpm dlx`).
- `pnpm dev` / `pnpm check` (types, tests, build). Run `check` locally before pushing; GitHub CI is manual on purpose.
- Every commit's author and committer is the owner: `git config user.name k-electron` and `git config user.email 7101641+k-electron@users.noreply.github.com`. Set both in a fresh clone before committing.
- Render does not auto-deploy. Deploy at milestones only, never per commit.
- `src/sim` and `src/run` stay pure: no DOM, no Pixi, no Math.random, no Date. Use `shared/rng.ts`.
- Tuning numbers live in `src/sim/config.ts` and `src/sim/enemyConfig.ts`. Check balance with `pnpm bot`.
- Search with `rg` and `ast-grep`, not by reading whole directories.

## Skills and effort
Load the matching skill from `~/.claude/skills/<name>/SKILL.md` before working in an area, and follow its checks:
combat feel `game-feel`, `physics-tuning`, `input-systems`, `camera-systems`; enemies `game-ai`, `ai-behavior-trees-utility-ai`;
cards and vices `card-game`; runs and meta `roguelike`, `rpg`, `save-systems`; maps and rooms `procedural-gen`, `level-design`;
visuals `pixijs-rendering`, `game-visuals`, `shader-programming`; UI `game-ui-ux`; sound `audio-design`;
frame rate `performance-optimization`; browser checks `web-game-playtest`.

Improvement work follows `game-loop` at **Overdrive** effort (16 passes per milestone). One pass is one change, replayed
and then kept or discarded with evidence. The lead records passes in the journal (`game_loop.py status` from this folder).
Subagents: play the build, make one focused change, replay the same situation and a different one, and report evidence.
