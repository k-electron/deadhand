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
- Discard selected cards: 4 discard charges per room, +1 per 8 kills.
- "Best hand" key auto-selects the strongest hand available. No penalty; it keeps the game approachable.
- Damage = (base chips + card chips + bonuses) x mult, x2 on crit. Numbers are meant to get silly by act 3.

### Hands (chips x mult at level 1; each Trick level adds the bracket)
| Hand | Base | Attack |
|---|---|---|
| High Card | 6 x1 (+8,+1) | One thrown card, pierces 1 |
| Pair | 12 x2 (+10,+1) | Two homing cards |
| Two Pair | 24 x3 (+14,+1) | Four cards that ricochet between enemies |
| Three of a Kind | 32 x4 (+16,+1) | Wide shotgun cone |
| Straight | 44 x6 (+20,+2) | Rail beam across the arena, pierces everything |
| Flush | 46 x6 (+18,+2) | Expanding nova around you, clears bullets |
| Full House | 54 x7 (+22,+2) | Drops a House turret for 8s |
| Four of a Kind | 70 x10 (+26,+3) | Four meteors on the target area |
| Straight Flush | 120 x14 (+36,+4) | Sweeping beam for 2.5s |
| Royal Flush | 160 x20 (+45,+5) | Everything on screen is hit, bullets wiped |
| Five of a Kind | 150 x20 (+40,+4) | Black hole that drags enemies in, then bursts |

Per-target damage is scaled per attack: see `HAND_SPECS`.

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
Elite affixes, Diablo style: swift, armoured, splitting, vampiric, volatile.
Every attack that can hurt you is telegraphed. Contact with an enemy costs 1 hp. The Daughter pays gold instead, while she can.

Bosses: act 1 **The Dealer** (deals fans and rings of cards), act 2 **Snake Eyes** (two linked dice; the rolled faces
choose the attack), act 3 **The House** (three phases; imposes House Rules such as "Hearts are banned"). Acts 1 and 2
each have a second boss, **The Pilot** (walls of current) and **The Bookmaker** (lanes), picked by the seed.

Room objectives: some fights from the fourth row of act 1 on ask to Hold the spotlight, Hunt the marked croupier or
survive a Debt of world time. The map says which before the room is chosen.

## Pacing
- The first act ramps from two gentle waves to four full ones. No hidden difficulty: enemies never scale with how well you play.
- The Dealer hands a little health back when he changes game.
- A boss left alone for 150s world time starts piling on staff.

## Marked doors and last orders
- Each act has up to two **marked doors**, one fight on the third row and one on the fifth, fixed by the seed and shown
  on the map as an ace beside the room. They are never forced: the room itself still gives the ordinary table. Behind
  the door: faster staff from higher up, three waves each led by a marked elite. It pays a vice of your choice, double
  gold and the act's **Ace**. The dialog says plainly that it is far above the usual fight.
- **Last orders:** after 195s of world time in one room, hands and vices hit 25% harder for each further second, and the
  table says so. It only shortens fights that had stalled. It depends on nothing but that room's clock, and it is off
  in the endless game.

## The fourth floor
Beat the House holding all three acts' Aces and the stairs open: the House's account is settled and paid there and
then, and the run goes on to a short fourth act and **The Founder**, who deals from the House's patterns and runs a
watch whose slugs keep their own time, so standing still does not stop them. Beating him is the true ending: the watch
stops, and the Clerk, Mags and Ott are paid off. Losing upstairs loses nothing already paid.

## Endless ("Stay at the table")
Any House win can instead go on floor by floor. Each floor takes a **House Law**, chosen from two, which stays for good
and changes a rule, each with a cost and a gift (enemies move when you stop for less, every hit costs two, one fewer
discard, every wave has an elite, the dead shoot, a suit is banned outright). Floor bosses rotate and their health
grows. The most floors cleared is kept.

## Weekly table
One seed, character and House Law for everyone, chosen from the player's own calendar week (ISO, Monday to Sunday). No
server. Stake 0, nothing bought, ends at the House. The best result of each week is kept (30 weeks).

## Run
3 acts. Each act is a branching map of 6 rows and then a boss: fight, elite, shop, rest, event, treasure.
After a fight: gold plus choose 1 of 3 (vice / trick / card, weighted). Elites always give a vice. 20-30 minutes a run.
- **Vices** (relics, max 6 slots; sell in shops): the build-defining part. 54, some locked behind contracts, plenty that change *how* you play.
- **Tricks**: level up one hand type.
- **Shop**: vices, tricks, foiled cards, card removal, healing, reroll. **Rest**: heal 2 or remove/duplicate/foil a card.
- **Characters**: Gunslinger (balanced), Card Counter (short deck: no 2-5, fewer hp), Widow (all hearts and spades),
  Cheat (starts with Wild cards, one fewer discard), and two who change the rules:
  - **Undertaker:** the deck barely deals (1 card per 1.6s). Kills draw a card; elites and bosses pay one for each
    slice of health taken off them; discards are replaced at once.
  - **Dealer's Daughter:** 3 health. A hit costs gold (40, plus 20 an act) instead of health while she can pay.
- **Stakes** 0-7: ascension modifiers, unlocked by winning.
- **Between runs** (`OUTER_LOOP.md`): contracts, mastery, decks and side-grades, sidearms, the Parlour.
- **Debts** (meta currency, "markers"): small permanent perks. Death always pays something.
- Daily run: fixed seed from the UTC date.

## Look and sound
Flat bold printed shapes, like a linocut poster. Near-black oxblood table `#140c0e`, bone `#efe6d2`, House red `#e0322b`,
gold `#e8b23a`. Enemies are always red-family; anything dangerous is red or white-hot; the player and cards are bone.
Suits: spade `#8fb7d9`, heart `#e8506a`, diamond `#e8b23a`, club `#6fbf73`. No purple neon.
When time stalls the scene drains toward monochrome bone-and-red and the music muffles; when you move, colour and
tempo return. Respect `prefers-reduced-motion` and provide a screen-shake slider.
