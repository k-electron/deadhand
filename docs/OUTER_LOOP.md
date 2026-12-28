# The outer loop

Principle: unlocks add **new ways to play** before bigger numbers. A run, won or lost, moves at least one of these
forward: a contract, a mastery level, markers, a line from the Parlour.

The numbers are in data tables under `src/run` (`sidearms.ts`, `decks.ts`, `bar.ts`, `mastery.ts`, `contracts.ts`).

## Sidearms (change the moment loop)
Chosen before a run. Peacemaker and Sawed-off are owned from the start; the other four come from contracts.

| Sidearm | Autofire | Twist |
|---|---|---|
| Peacemaker | Steady single shots | Every 6th shot crits |
| Sawed-off | 5 pellets, short reach, slow | A kill close by draws a card |
| Derringer | One heavy shot, long reload | Playing a hand reloads it |
| Long Rifle | Slow, pierces 3 | Damage grows with distance |
| Twin Snubs | Fast, weak, two targets | 8 volleys, then reload; dashing reloads |
| Dead Letter | Throws a random discard | Higher cards hit harder; suits have effects |

The daily run always uses the Peacemaker, with no drink or grip.

## Characters
Gunslinger (52 cards), Card Counter (no 2s to 5s, 1 extra card, 5 health), Widow (two of every Heart and Spade, starts
with Transfusion), Cheat (7s are Wild, 1 fewer discard), Undertaker (cards come from kills) and the Dealer's Daughter
(gold is her health). All but the Gunslinger come from a contract.

Mastery runs from 1 to 10 per character. XP comes from rooms, acts, contracts and winning, so a lost run still pays.
Levels 3 and 7 open a second and third starting deck, level 5 a side-grade, the rest pay markers. The Gunslinger's
Pinochle Deck, the Cheat's Shaved Deck, the Undertaker's Potter's Field and the Daughter's Dowry come from contracts.

## Contracts: 48
Specific goals checked against what happened in the run. Each unlocks one named thing: a vice, event, foil, sidearm,
character, deck or drink, and pays markers. Count the Room, Three of a Colour, Five Aces, Plots Sold, Old Money and Walk
Out are up from the first run. The other 42 are posted in order, roughly easiest first: three at once, then one per run sat through up to
12, then one every other run. Only posted contracts can be completed. Three are pinned.

No contract depends on which boss of an act the seed brings.

## The Parlour (hub)
Contracts, Library and Ledger (markers for small perks) are open from the start. Two rooms are restored with markers:

- **The Bar** (12): one drink for the run, with a price. Three are stocked; three more come from contracts.
- **The Gunsmith** (45): one grip that changes how the sidearm fires.

The Clerk, Mags and Ott say one line per visit. Lines answer to what has happened (first loss, a boss beaten, killed
three times by the same one) and do not repeat until all have been heard.

## Room objectives
Some fight rooms ask for more than clearing: **Hold** (stand in the spotlight, where time runs even when you do not),
**Hunt** (kill the marked croupier), **Debt** (survive a count that only runs while time does). The map names them.

## Not built yet
Ideas, not promises: more characters (Clockmaker, Twins); more rooms (Stage, Counting
Room, Chapel, Cellar) and bonuses for neighbouring rooms; alternate acts with their own tables and hazards (of those,
only the second bosses exist: the Pilot in act 1 and the Bookmaker in act 2, picked by the seed); a Heist objective.

## Measuring it
`scripts/loadouts.ts` compares loadouts room by room; `scripts/bot.ts` plays whole runs. Unlock pacing target: something
new every 1-2 runs for the first 20 runs, then every 3-4 until about 40. It has not been measured with real players.
