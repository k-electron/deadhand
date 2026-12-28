# Hints for newcomers

Words are in `src/ui/disclose.ts` (`lessonText`, `INTRO`); when a fight says them in `src/ui/hints/rules.ts`; the
screens between fights in `src/ui/hints/screen-rules.ts`. `tests/hints.test.ts` holds the rules.

## What the player is taken to know
Basic Texas Hold'em (the owner's call): suits, court cards, what each hand is and which beats which. Nothing here
explains those. What is taught is what Hold'em cannot tell them: what each hand does here, that 1 to 5 cards can be
thrown at any moment, that one pair is worth throwing, what the suits do, chips × mult, discards, that moving draws
cards, no shared cards or betting or opponent's hand, and Five of a Kind. Of roguelikes and action games they are
taken to know nothing.

## Rules
- **Who:** a browser first seen with no finished run, for its next 3 runs. Anyone who arrives with runs behind them
  gets the game as it was. Settings: Hints On / Off, and Show the hints again. Off is
  silent everywhere.
- **Where:** one line at most, or words under an enemy, plus a dashed glow on the thing. In a fight it takes no
  layout, no click and no focus. It stands beside what it is about: under or over an enemy (with a point only where
  the point reaches it), over the column of buttons on a wide screen, else just above the hand and in line with what is
  lit, with room left for the preview of picked cards. Where something that matters is behind it, it moves, or is not
  drawn at all until the place is clear (its clock stands). It never lies over a button. `H`, a click of the left stick
  on a pad (where nothing else is bound to it), or a short still tap on it, waves it away (the tap still reaches
  whatever is under it; a walking thumb does not count). Dash lights its button on touch; with a key there is nothing
  to light.
- **Which enemy:** words that name one ring it, wherever they end up, and only an enemy drawn on screen is named.
- **Clocks:** real seconds, counted only while the words can be read: in a fight while it runs and they are drawn,
  between fights while the line is wholly on screen (`seen.ts`; below the fold or under a dialog does not count, and a
  line never seen is not remembered as told). So a line can be read
  while time stands still, and pausing costs nothing. Reading time is 1s + 0.28s a word (2.5 to 5s).
- **Leaving:** at once when the player does the thing; when the moment passes and it has been read; else after
  reading time + 6s (the first steps 20s).
- **Seen:** up for its reading time. Cut short, it may come back once. Never more than twice.
- **Limits:** 3 a room besides the first steps, 7s of quiet between, none in the first 2s of a room, and only
  Dash and "play a hand" may start while shots are close.
- **Act 1**, except the Shill and the Cooler, which may be met first in act 2.

## Names on the things themselves
No line is spent on these; they are there for as long as the player is coached, and cost the fight no room.

- Meters and counts say what they are: Blood, Dash, Auto gun, Gold, Vices, Enemy wave, cards left in the deck. A name
  that does not fit goes: with a boss up on a window of 900px or less, the coin says "gold" on its own.
- The preview of picked cards names `chips`, `mult` and `each hit`, puts `=` before the damage, and says in place of
  level and crit odds what the hand does and what its suits do.
- A vice or Trick ticket, on the reward screen and in the shop, says what it is under its own text. There is no line
  for either.
- The pause sheet: how this differs from Hold'em, what each hand does, the suits, and one-line meanings of damage,
  crit, blood, discard, gun, what hurts, wave, elite, vice, trick, foil, scoring, markers, aiming, moving (touch) and how to close a tip. Side by side with the buttons where the window is wide.

## What a newcomer should know by the end of Act 1

| Learn | Said when | Words (touch) | Leaves | Proof (never said once true) |
|---|---|---|---|---|
| Time moves when you do | first fight, no step for 1.5s | Time only moves when you do. Drag on the left to move. | on walking | walked 0.6 world s |
| 1 to 5 cards, any time | 4s without picking, no hand yet | Tap the outlined pair, then Play. 1 to 5 cards, anytime. | on picking two | played a hand |
| Playing | picked, not thrown, 3s | Your gun fires itself. Tap Play to attack with your cards. | on the throw | played a hand |
| One pair is worth it | two single cards running, a pair held 3s | Do not wait for a big hand: throw the outlined pair. | on playing it | played a match |
| Best button | 8s still, nothing picked | Unsure? Best picks your strongest cards for you. | on using it | used it |
| Discards | full hand, no pair (after the first room, only a pair), 2s; goes while a made hand is picked | Tap cards you can spare, then Discard for new ones. | on discarding | discarded |
| Drawing | hands thrown, 3 cards or fewer, stood 2.5s | New cards only arrive while you move. Keep walking. | on drawing | drew 6 walking |
| Dash | hurt once, a shot near, never dashed | Dash slips straight through enemy shots. Tap it in a pinch. | on dashing | dashed |
| Cards beat the gun | 4 close, 5+ cards, 7s no hand | Crowded? Play a hand: cards hit far harder than guns. | on a throw | threw in a crowd |
| Enemy tells | the same thing has hurt twice | e.g. A die stops, aims, then charges. Step off its line. | read | read |
| Shields | a Shill shielding for 2.5s | The circled Shill shields its friends. Kill it first. | on the kill | killed a Shill |
| Frozen draw | in a Cooler's chill 1.5s | The circled Cooler stops your draw. Step out of its chill. | on leaving | killed a Cooler |
| Elites | one on screen 2s; one next on the map | The circled enemy is an elite: tougher, with a nasty extra. | read | read |
| Boss | boss appears; it changes game | A boss. Watch each attack wind up, then step clear. | read | read |
| Chips × mult | picking a match 3s, after 2 hands | Chips × mult, then the percentage, gives the damage of each hit. | read | 3 kinds of match thrown |
| Foils | a foil held, or sold in a shop | A printed band marks a foil: a card with a bonus. | read | read |
| Undertaker, Daughter | their first fight | their rule | read | read |
| Shop, rest, event | that screen, after 2 to 3s | one line each | on the choice, or read | bought (shop) |
| Blood, Aces, markers | the screen where each first matters | one line each | with the screen | told once |
| Low health on the map | rest next, half health | Low on health? A candle room lets you heal. | on the choice | read |
| Dying | first death | Death starts you over. Markers buy lasting upgrades in the Parlour. | read | read |
