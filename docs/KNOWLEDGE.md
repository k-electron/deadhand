# Knowledge base: terms, explainers, Codex

One source for what every word means. `src/codex/` (pure, tested) holds it; the explainer and the Codex screen read it.

## Entries (`play.ts`: how a fight works. `world.ts`: rooms, enemies, vices, between runs)

`{ id, name, group, words?, short, long?, see?, known: 'start' | 'met', shroud?, act?, each?, tone? }`

- `known`: shown from the first minute, or only once met. Not yet met: **shrouded** (the `shroud` line stands in,
  with no name and no count) when it has one and its `act` has been reached, else **absent** (nothing at all).
- `words`: how the word appears in descriptions. A test fails if a description uses one unmarked.
- `short` and `long` may be functions of `Ctx` (`meta`, `run`, `met`). Take numbers from the game's constants.
- Wording: say what the thing is and does, not what it is not. Short plain sentences for someone new to such games
  who reads English as a second language. No slang, no px, no long dashes. `short`: 90 characters, one mark at most.
- "Contract" and "chips" are the player's words. Chips use `--chips` / `--chips-deep` (violet), money uses gold.

Add an entry: add the object, give it `known: 'met'` and a meeting in `discovery.ts` unless everyone may read it, run
`vitest run tests/codex.test.ts`.

## Marking a text

`[mult]` or `[vice|vices]` (`[id|shown words]`). Draw it with `<Say text={...} />` from `ui/describe`. Anywhere that
cannot hover (aria-label, canvas, a plain list) must use `plain(text)`, or the brackets are printed.
`define(id)` is the plain short line with no run behind it (`INTRO` and `BRIEF` in `ui/disclose.ts`).
Vice, foil, trick and rest descriptions in `src/run` are already marked.

`<Say quiet>` underlines only what is already known and does not count as meeting it (notes, Codex, live labels).

## The explainer (`ui/describe.tsx`, `ui/term.css`)

- Mouse: hover a word. A word inside the note opens under it. Finger: tap the word, or long-press a button or ticket
  to see all its words. Pad and arrow keys: focus on a ticket lists them.
- A press on a marked word never takes, buys or plays. A finger within 44px counts, except on the ticket's title,
  picture and price (`SOLID`), which stay the ticket's own.
- In a live fight nothing pauses or takes the pointer. HUD words are found by where they are (`.hud [data-term]`), so
  any `data-term` element in the HUD explains on hover and on a tap that is not on a button.

## Meeting things (`codex/discovery.ts`)

Saved as `meta.codex = { met, read }`, also under its own key `deadhand.codex` so an older tab cannot drop it, and
carried by transfer. Sources: `onScreen` (each screen), `inFight` (frames with news), `<Say>`, and `proven(meta)` to
seed an older save (only what its record shows, all read).

## For the Codex screen

- `const c = context(game.meta.value, game.run.value)`; `sections(c)` gives `{ group, title, rows }[]` in order.
  A row is `{ state: 'known', unread, id, name, short, long?, see }` or `{ state: 'shrouded', key, line }`.
- `tell(id, c)` is one entry, or null unless known. Draw `short` and `long` with `<Say quiet>`.
- `unread(game.meta.value)` for the badge; `game.readCodex(ids)` once seen.
- Set `codexOpener.value = (id) => ...` (from `ui/describe`): every note outside a live fight then offers
  "More in the Codex". It must work from reward, shop, map and pause without losing that screen.
- Start on plain ideas (`start`), never on the hand table or a formula.

## For marking up the rest

Use `<Say>` where text is printed, `plain()` where it is not, `describes()` for a thing with its own note.
Done: reward and shop tickets, vice notes, the fight's preview line. Not yet: title, setup (gun, deck, side-grade and
stake texts), map and its labels, HUD status (health, Blood, gold, discards, dash, wave, objective banner), rest and
event choices and outcome, end screen, Library, contracts board, parlour, perks, bar, gunsmith, pause (vice list,
contracts, word list, hand list), deck view, card foil notes, pick modal, unlock call-outs, hints and intro lines,
the combat feed.

Checks: `vitest`, and `node scripts/explainer.cjs <url>` (mouse, touch and a stand-in pad at three sizes).
