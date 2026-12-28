# Deadhand
Browser roguelike: time moves when you move, attacks are poker hands. Read `docs/DESIGN.md` for intent and `docs/ARCHITECTURE.md` for module ownership and contracts.

- `npm run dev` / `npm run check` (types, tests, build). Run `check` locally before pushing; GitHub CI is manual on purpose.
- Render does not auto-deploy. Deploy at milestones only, never per commit.
- `src/sim` and `src/run` stay pure: no DOM, no Pixi, no Math.random, no Date. Use `shared/rng.ts`.
- Tuning numbers live in `src/sim/config.ts` and `src/sim/enemyConfig.ts`. Check balance with `npm run bot`.
- Search with `rg` and `ast-grep`, not by reading whole directories.
