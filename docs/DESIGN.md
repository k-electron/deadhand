# DEADHAND: design

**Pitch.** You died at the card table. Win your soul back from the House. A top-down arena roguelike where
**time only moves when you move**, your attacks are **poker hands**, and you choose your route between fights.

**The central tension.** Standing still nearly freezes the world (4% speed), so you can think. But you only
*draw cards* as world time passes. To get a better hand you must move, and moving lets the bullets fly.
Protect this in every decision.

## Combat
- Player: hp in pips (start 6). 1s invulnerability after a hit. Dash with i-frames (2 charges, recharge in world time).
- A sidearm, one of six, autofires at the nearest enemy in world time (weak, constant). Hands are the real damage.
- Hand of 8 cards (max 9) from a real 52-card deck. Draw 1 card per 0.55s world time. Empty draw pile reshuffles the discards.
- After a hand the deal pauses for 1s of world time, so five cards played as one beat five thrown one by one.
- Select up to 5 cards, play them toward the cursor. Playing a hand forces a 0.22s burst of full-speed time.
- Discard selected cards: each room starts with 4 discard charges, +1 per 8 kills.
- "Best hand" key auto-selects the strongest hand available. No penalty; it keeps the game approachable.
- Score = (base chips + card chips + bonuses) x mult (x the run's damage multiplier), x2 on crit. Each projectile or
  blow deals the hand's share of that score, and nothing is hidden: the preview, the codex and every Trick show the
  share, the damage a hit and the number of hits. Numbers are meant to get silly by act 3.
- **No rattling off single cards:** from Act 2, a High Card thrown straight after a High Card in the same room deals
  half. The preview says so before the throw. The Needle lifts it.
  While a Pit Boss is standing the same goes for every kind of hand (see Enemies). The halves do not stack, and the Needle
  still lifts it for High Card only: its promise is that High Cards follow each other at full strength, whoever watches.

### Hands (chips x mult at level 1; each Trick level adds the bracket; share of the score each hit deals)
| Hand | Base | Each hit | Attack |
|---|---|---|---|
| High Card | 6 x1 (+8,+1) | 65% | One thrown card, pierces 1 |
| Pair | 12 x2 (+10,+1) | 70%, 2 | Two homing cards |
| Two Pair | 24 x3 (+14,+1) | 40%, 4 | Four cards that ricochet between enemies |
| Three of a Kind | 32 x4 (+16,+1) | 28% a pellet | Wide shotgun cone |
| Straight | 44 x6 (+20,+2) | 75% | Rail beam across the arena, pierces everything |
| Flush | 46 x6 (+18,+2) | 60% | Expanding nova around you, clears bullets |
| Full House | 54 x7 (+22,+2) | 12%, 27 shots | Drops a House turret for 8s |
| Four of a Kind | 70 x10 (+26,+3) | 50%, 4 | Four meteors on the target area |
| Straight Flush | 120 x14 (+36,+4) | 75%, 2 passes | Sweeping beam for 2.5s |
| Royal Flush | 160 x20 (+45,+5) | 125% | Everything on screen is hit, bullets wiped |
| Five of a Kind | 150 x20 (+40,+4) | 100% burst, and 8 pulls | Black hole that drags enemies in, then bursts |

The shares live in `HAND_SPECS`; `tests/preview.test.ts` holds every hand to the number shown.

### Suits (each *scoring* card)
- **Spades**: +8% crit chance for that hand.
- **Hearts**: +1 blood. At 12 blood, heal 1 hp.
- **Diamonds**: +1 gold.
- **Clubs**: +12% area/size and knockback, and burns.

### Card foils (enhancements)
Gilded (+3 gold when scored), Loaded (+4 mult), Lead (+30 chips), Wild (counts as every suit),
Glass (x2 mult, 1 in 4 to shatter permanently), Ghost (returns to hand 1s after being played).

## Enemies (the House staff)
chip (swarm chaser), die (telegraphed straight dash), croupier (throws slow cards), cherry (bomber, ring of bullets on
death), bouncer (tank, charge), cutpurse (steals gold, flees; kill to get it back double), shark (circles, lunges),
roulette (stationary spiral), shill (shields allies nearby), collector (sniper with a laser telegraph), ante (chip stack that
splits), cooler (aura that **stops your card draw**).
Two more work only act 3, and each turns one of the game's two rules on the player (marked doors never bring them down
early; at most one of each stands at a time; neither sits in a boss room):
- **Usher** (from the first row): carries a torch light. **Time runs in it** while the player stands still, so you cannot
  stop to think beside it, though new cards arrive while you stay. White-hot and red, never the gold of a Hold room.
- **Pit Boss** (from the second row): while it lives, **the same kind of hand twice running does half damage**. It marks
  the spot where you stand and drops a heavy chip there about a second later.
Elite affixes, Diablo style: swift, armoured, splitting, vampiric, volatile.
Every attack that can hurt you is telegraphed. Contact with an enemy costs 1 hp. The Daughter pays gold instead, while she can.

Bosses: act 1 **The Dealer** (deals fans and rings of cards), act 2 **Snake Eyes** (two linked dice; the rolled faces
choose the attack), act 3 **The House** (three phases; imposes House Rules such as "Hearts are banned", each for ten
seconds; under the House colours law a House Rule takes the law's ban's place until it ends). Acts 1 and 2
each have a second boss, **The Pilot** (walls of current) and **The Bookmaker** (lanes), picked by the seed.

**How a boss presses** (every boss but the Founder, who has his own tricks; numbers in `BOSS`). Phase 1 is one pattern at
a time with long breaths. In later phases the pauses shorten (`press.haste`), the shot quickens (`press.speed`), and the
boss calls in staff on a clock (`staff`): chips and a few dice, always clear of the player. In the last phase it also has
a **second hand** (`flick`): a three-card fan thrown over whatever else it is doing. Thin aim lines show it 0.8s ahead
and turn pale when they stop following, 0.3s before it leaves. The House uses it from phase 2. Phases begin at two thirds
and one third of a boss's health; the act 1 bosses change sooner, at three quarters and under half, so that a fight
which is soon over still has its hard part.

**Crews.** From the third row of act 2, some waves are not drawn at random but sent as a crew (`src/sim/crews.ts`):
named staff standing where they make one problem together, such as a shill and two collectors behind a bouncer, or a
roulette on either hand with sharks between. About 4 waves in 10 in act 2 and 2 in 3 in act 3, never the same crew
twice in a room, and never in a Hold room. **Elite rooms** past act 1 are harder than the plain fight beside them: the
elite arrives at the head of a crew, with two affixes that suit it, and act 3 sends two elites at once. The endless floors are hard enough and keep the lone elite in a small wave.

Room objectives: some fights from the fourth row of act 1 on ask to Hold the spotlight, Hunt the marked croupier or
survive a Debt of world time. The map says which before the room is chosen. From act 2 the Hunt's mark is joined by a
guard each time it slips away, and from its third row every wave of a Debt after the first is a crew.

## Pacing
- The first act ramps from two gentle waves to four full ones. No hidden difficulty: enemies never scale with how well you play.
  One exception, told in the Codex: until the first act's boss has been beaten once, at stake 0 and outside daily and weekly
  runs, it plays a gentle game (`run.green`, `BOSS.first`): no crowds, no quickening, and 6 health back at each change.
- After that it hands 1 health back each time it changes game.
- A competent player should take about a minute over an act 1 boss, a minute and a half to two over act 2's, and two
  to two and a half over the House. The first boss opens slowly, so a beginner has time to read it, and fills up after.
- The aim is for a boss to cost about as much health as that act's Ace room, or a little more.
- A boss left alone for 150s world time starts piling on staff.

## Marked doors and last orders
- Each act has up to two **marked doors**, one fight on the third row and one on the fifth, fixed by the seed and shown
  on the map as an ace beside the room. They are never forced: the room itself still gives the ordinary table. Behind
  the door: faster staff from higher up, three waves each led by a marked elite. The waves are a little smaller than the
  height they come from would send (`DOOR.budget`, and fewer chips with a crew), so they can still be read. It pays a vice of your choice, double
  gold and the act's **Ace**. The dialog says plainly that it is far above the usual fight.
- One Ace an act: with it in hand, the act's other door still opens for the vice and gold, and says it holds no Ace.
- Every act has a door some way from the start leads to; which way you go decides whether you pass one. A first run is
  shown the doors from the moment one is a step away, and they stay; later runs see them from the start of the act.
- The double press that opens the room can never take the door. The weekly table ends at the House: no stairs.
- **Last orders:** after 195s of world time in one room, hands and vices hit 25% harder for each further second, and the
  table says so. It only shortens fights that had stalled. It depends on nothing but that room's clock, and it is off
  in the endless game.

## The fourth floor
Beat the House holding all three acts' Aces and the stairs open: the House's account is settled and paid there and
then, and the run goes on to a short fourth act and **The Founder**, who deals from the House's patterns and runs a
watch whose slugs keep their own time, so standing still does not stop them. His shot is faster than the House's, he
barely pauses between patterns, and a ring of cards closes round the player on a clock of its own, more often each
phase, over whatever else he is doing. He is meant to be the hardest fight in the game. Beating him is the true ending: the watch
stops, and the Clerk, Mags and Ott are paid off. Losing upstairs loses nothing already paid.

## Endless ("Stay at the table")
Any House win can instead go on floor by floor. Each floor takes a **House Law**, chosen from two, which stays for good
and changes a rule, each with a cost and a gift (enemies move when you stop for less, every hit costs two, one discard
at the start of a room, every wave has an elite, the dead shoot, a suit is banned outright). Floor bosses rotate and their health
grows. The most floors cleared is kept.

## Weekly table
One seed, character and House Law for everyone, chosen from the player's own calendar week (ISO, Monday to Sunday). No
server. Stake 0, nothing bought, ends at the House. The best result of each week is kept (30 weeks).

## Run
3 acts. Each act is a branching map of 6 rows and then a boss: fight, elite, shop, rest, event, treasure. Paths step
one column at a time and never cross, so most rooms offer two or three ways on; the kinds are dealt so that those
usually differ. Elites sit on the third and fifth rows and are never the only way forward.
After a fight: gold plus choose 1 of 3 (vice / trick / card, weighted). Elites always give a vice. 20-30 minutes a run.
- **Vices** (relics, max 6 slots, 7 once the act 2 boss is beaten; sell in shops): the build-defining part. 54, some locked behind contracts, plenty that change *how* you play.
  They work left to right, so an addition to the mult counts for more before a multiplication; outside a fight each can be moved earlier or later.
- **Tricks**: level up one hand type.
- **Shop**: vices, tricks, foiled cards, card removal, healing, reroll. **Rest**: pick one of heal 2, remove a card, foil one or, from act 2, copy one (foil and all).
- **Characters**: Gunslinger (balanced), Card Counter (short deck: no 2-5, fewer hp), Widow (all hearts and spades),
  Cheat (starts with Wild cards, one fewer discard), and two who change the rules:
  - **Undertaker:** the deck barely deals (1 card per 1.6s). Kills draw a card; elites and bosses pay one for each
    slice of health taken off them (every 8% of a boss); discards are replaced at once.
  - **Dealer's Daughter:** 3 health. A hit costs gold (40, plus 20 an act) instead of health while she can pay.
- **Stakes** 0-7: ascension modifiers, unlocked by winning.
- **Between runs** (`OUTER_LOOP.md`): contracts, mastery, decks and side-grades, sidearms, the Parlour.
- **Debts** (meta currency, "markers"): small permanent perks. Death always pays something; walking out before a fight is won pays nothing.
- Daily run: fixed seed from the UTC date.

## Look and sound
Flat bold printed shapes, like a linocut poster. Near-black oxblood table `#140c0e`, bone `#efe6d2`, House red `#e0322b`,
gold `#e8b23a`. Enemies are always red-family; anything dangerous is red or white-hot; the player and cards are bone.
Suits: spade `#8fb7d9`, heart `#e8506a`, diamond `#e8b23a`, club `#6fbf73`. No purple neon.
When time stalls the scene drains toward monochrome bone-and-red and the music muffles; when you move, colour and
tempo return. Respect `prefers-reduced-motion` and provide a screen-shake slider.
