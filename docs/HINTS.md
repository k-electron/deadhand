# Hints for newcomers

Words are in `src/ui/disclose.ts` (`lessonText`, `INTRO`); when a fight says them in `src/ui/hints/rules.ts`; the
screens between fights in `src/ui/hints/screen-rules.ts`. `tests/hints.test.ts` holds the rules.

## Rules
- **Who:** a browser first seen with no finished run, for its next 3 runs. Anyone who arrives with runs behind them
  gets the game as it was. Settings: Hints On / Off, and Show the hints again. Off is
  silent everywhere.
- **Where:** one line at most, or words under an enemy, plus a dashed glow on the thing. In a fight it takes no
  layout, no click and no focus; it drops its box and fades when something that matters is behind it. A label that is crowded under its
  enemy takes the usual place instead, and it never lies over a button. `H`, or a short still tap on it,
  waves it away (the tap still reaches whatever is under it; a walking thumb does not count). A pad has no spare button: its hints leave by themselves.
- **Clocks:** real seconds, counted only while the fight runs and the words are not faint. So a line can be read
  while time stands still, and pausing costs nothing. Reading time is 1s + 0.28s a word (2.5 to 5s).
- **Leaving:** at once when the player does the thing; when the moment passes and it has been read; else after
  reading time + 6s (the first steps 20s).
- **Seen:** up for its reading time. Cut short, it may come back once. Never more than twice.
- **Limits:** 3 a room besides the first steps, 7s of quiet between, none in the first 2s of a room, and only
  Dash and "play a hand" may start while shots are close.
- **Act 1**, except the Shill and the Cooler, which may be met first in act 2.

## What a newcomer should know by the end of Act 1

| Learn | Said when | Words (touch) | Leaves | Proof (never said once true) |
|---|---|---|---|---|
| Time moves when you do | first fight, no step for 1.5s | Time only moves when you do. Drag on the left to move. | on walking | walked 0.6 world s |
| A pair | 4s without picking, no hand yet | Matching cards make a pair. Tap the outlined two. | on picking two | played a hand |
| Playing | picked, not thrown, 3s | Your gun fires itself. Tap Play to throw your cards. | on the throw | played a hand |
| Matching beats single | two single cards running, a pair held 3s | The two outlined cards match: together they hit far harder. | on playing it | played a match |
| Flush, straight | held 5s, never thrown | Five of one suit is a flush: a blast around you. | read, or thrown | threw one |
| Best button | 8s still, nothing picked | Unsure? Best picks your strongest cards for you. | on using it | used it |
| Discards | full hand, no pair (after the first room, only a pair), 2s | Weak cards? Tap the worst ones, then Discard them. | on discarding | discarded |
| Drawing | hands thrown, 3 cards or fewer, stood 2.5s | New cards only arrive while you move. Keep walking. | on drawing | drew 6 walking |
| Dash | hurt once, a shot near, never dashed | Dash slips straight through bullets. Tap it in a pinch. | on dashing | dashed |
| Cards beat the gun | 4 close, 5+ cards, 7s no hand | Crowded? Play a hand: cards hit far harder than guns. | on a throw | threw in a crowd |
| Enemy tells | the same thing has hurt twice | e.g. A die stops, aims, then charges. Step off its line. | read | read |
| Shields | a Shill shielding for 2.5s | This Shill shields its friends. Take it out first. | on the kill | killed a Shill |
| Frozen draw | in a Cooler's chill 1.5s | The Cooler stops your draw. Step out of its chill. | on leaving | killed a Cooler |
| Elites | one on the field 2s; one next on the map | A gold outline means elite: tougher, with a nasty extra. | read | read |
| Boss | boss appears; it changes game | A boss. Watch each attack wind up, then step clear. | read | read |
| Blood | some banked while hurt | Hearts you score fill this. At 12, you heal 1. | read | read |
| Chips × mult | picking a match 3s, after 2 hands | Gold times red, then the share: that is your damage. | read | 3 kinds of match thrown |
| Suits | two picked 3s, third room on | Spades crit, Hearts heal, Diamonds pay gold, Clubs burn. | read | read |
| Which hands win | 3 hands thrown, idle 4s | Rarer hands hit harder. Pause to see which wins. (list is on the pause sheet) | read | 3 kinds of match thrown |
| Foils | a foil held or offered | A printed band marks a foil: a card with a bonus. | read | read |
| Undertaker, Daughter | their first fight | their rule | read | read |
| Rewards, shop, rest, event | that screen, after 2 to 3s | one line each | on the choice, or read | bought (shop) |
| Low health on the map | rest next, half health | Low on health? A candle room lets you heal. | on the choice | read |
| Dying | first death | Dying is part of it. Spend markers in the Parlour. | read | read |
