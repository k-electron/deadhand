# Two profiles

Every player has two profiles. Each has its own runs, markers, unlocks, Codex, tutorial state, hints and run in
progress. They are switched between, and reset, one without the other.

Five rules cover nearly every case:

1. **Profile 1 is the save as it always was**: the same names on the device, the same document in the cloud. Nothing is
   converted or moved. Profile 2 is new names beside it, which an older build neither reads nor erases.
2. **Each profile is a whole save of its own**, with its own sync state, run, Undo copy and receipts. Nothing is ever
   merged from one into the other. A profile here syncs only with the same profile in the account.
3. **Cloud save is one switch for both**, and Profile 1's sync state is where it is kept.
4. **The profile that is not open is treated as another tab would treat it**: the same engine, the same lease, the same
   "never over a run being played". It may never put a question on the screen. Its question waits until it is opened.
5. **A player with one profile in use reads what they read today.** Words name a profile only when both are in use, or
   the one they are about is Profile 2.

*In use* means: a finished run, a win, a marker, a run waiting, or a save that is newer or cannot be read
(`inUse` in `src/run/profiles.ts`). *Little* is the cloud engine's older word: nothing a player would miss (`side.ts`).

## Existing players

| Who | What happens on the first load |
|---|---|
| Plays on this device only | Their save is Profile 1. Profile 2 is empty. Nothing is written over. |
| Cloud save on, with or without a run in progress | The same. Profile 1 syncs as ever, no question. Profile 2 is looked for in the account (two requests) and not made. |
| Signed out, cloud off, or a reset waiting to go up | As before, for Profile 1. |
| One device updated, another not | The old one sees and syncs Profile 1 only. |
| New | Profile 1, empty. Nothing about profiles until a run is finished. |

If the release is taken back, Profile 1 is there as always. Profile 2 stays stored and out of reach until it returns.

## On the device (`src/run/profiles.ts`)

- Profile 1: `deadhand.<name>`. Profile 2: `deadhand2.<name>`. `profileView(base, id)` is a storage that maps the names,
  and lists only its own, so the rest of the game goes on asking for `deadhand.meta`.
- Shared, always under `deadhand.`: `settings`, `controls`, `access`, `probe`, `cloud`; and the three `puter.` keys
  (`SHARED` in `src/run/reset.ts`). Everything else belongs to a profile. A key nobody decided about fails a test.
- Which is open: `deadhand2.active`, in sessionStorage for this tab and in localStorage for the next visit. Missing or
  unreadable is Profile 1. A tab writes its note as it loads, so that a switch in another tab does not move it.
- A new Profile 2 takes over whether hints are on.
- Switching is done from Settings on the title screen and loads the page again, so nothing of one is in memory with the
  other. It is refused, with a reason, where the browser keeps nothing, and where the page could not be loaded again
  (offline, and no offline copy).
- Locks of a tab in a run: `deadhand.playing.<tab>` and `deadhand2.playing.<tab>`.
- Each profile is upgraded, guarded and finished (`writeTogether`) by itself. A newer save locks its own profile only.
- A change to both at once goes through `writeBoth`: one note, `deadhand2.both`, finished at the next start.
- `deadhand.played`: when a run was last played here. It is only for the picker and does not travel.

## In the cloud

- Profile 1: `save` and `save.before`, as today. Profile 2: `save.2` and `save.2.before`. The same document and engine.
- On or off is read from `deadhand.sync` for both. Signing in turns it on for both, Profile 1 first.
- **When.** The open profile syncs exactly as today. The other has one round at launch, after signing in, after "Keep
  both", after it was reset, and after "Sync now". The 30-second look at what was put off serves both, and sends
  nothing when nothing was. The cost is two requests a launch when nothing changed, and none on coming back to the page.
- **An empty Profile 2 is never uploaded and never asked about.** With little in it here and nothing in the account,
  nothing is done, whether or not it had ever been there. With a copy in the account, it is taken. Signed in to another account, it follows without a question.
- A Profile 2 that has met no account yet counts as linked to the account Profile 1 is linked to. So it is not sent to
  another account without being asked about.
- "Delete the cloud copy" removes all four keys and forgets both links.
- After a sign-in on the title with nothing in the open profile and something in the other, the picker opens: from the first
  button (instead of a run), from the title's card and from Cloud save.

## Keep both

"Which save do you want?" gets a third answer for Profile 1 when Profile 2 is little here **and** nothing or little in
the account. Both are checked when it is asked and again when it is answered.

- The cloud's save becomes Profile 1 here, as it is everywhere else. This device's becomes Profile 2, run included.
- It waits while another tab is playing either profile's run.
- It is one local change, all of it or none. After it there is no question left, so a page closed at any moment comes
  back to either the question or both saves. Nothing has been sent yet: Profile 2 goes up in its own round.
- Neither is joined with anything, and nothing is set aside, since nothing was given up.
- Done on two devices: the first to arrive has Profile 2. The other is asked again, with two answers. If they cross, the
  later one's Profile 2 gets the question itself. No save is lost in either case.

## Every combination

"Here" and "account" count the profiles in use; one means Profile 1. **Q1** is "Which save do you want?" with Keep both,
**Q2** the same without it, **QA** "A different Puter account", **QG** "The cloud copy is gone" (asked only after a second look a
minute later). A question about the profile that is not open shows in the line under "Profiles" in Settings and as a
line in the picker, and is put when that profile is opened.

| Here / account | Never linked (first sign-in) | Linked to this account | Linked to another account |
|---|---|---|---|
| 0 / 0 | A blank Profile 1 goes up. Sees "Saved". | Nothing to do. | Profile 1: QA, as today. Profile 2: nothing. |
| 0 / 1 | Profile 1 comes down. Sees their numbers on the title. | The same, no question. | Profile 1: QA. Profile 2: nothing. |
| 0 / 2 | Both come down. Title of Profile 1; Settings leads to the other. | The same. | Profile 1: QA. Profile 2 comes down, no question. |
| 1 / 0 | Profile 1 goes up. | Profile 1: QG, if it had ever been there; else it goes up. | Profile 1: QA (no save there yet). |
| 1 / 1 | **Q1.** Keep both: cloud's is Profile 1, this device's is Profile 2, and goes up. | Merged, as today. | Profile 1: QA. |
| 1 / 2 | **Q2** for Profile 1. Profile 2 comes down. | Profile 1 merged. Profile 2 comes down. | Profile 1: QA. Profile 2 comes down. |
| 2 / 0 | Both go up, no question. | QG for each that had been there; one that had not goes up. | QA for each, in its own time. |
| 2 / 1 | Profile 1: **Q2**. Profile 2 goes up. | Profile 1 merged. Profile 2 goes up, or QG if it had been there. | QA for each. |
| 2 / 2 | **Q2** for each, in its own time. | Each merged by itself. | QA for each. |

- **Only Profile 2 in use**, here or there: Profile 1 is the empty one in its row, and is uploaded blank as today. On a new
  device, signing in opens the picker.
- Two runs in progress within one profile: "Which run do you finish?", as today. A run in each profile is no question.
- **Signed out, or cloud save off**: nothing is sent or asked. Both are played and kept here, and go on from there later.
- **Offline**: the same, and each goes up by itself. Switching works offline wherever the game has its offline copy.
- **A newer save in one** stops that one only. The other is played and synced, and can be reached from the "Update now" title.

## Reset

- For one profile. The other is not read for it, written or sent. The open one from Settings or the picker; the other from
  the picker, without leaving the page.
- As today: every copy here goes, the cloud copy is replaced, other devices take it. Where that has to wait, each profile
  remembers its own.
- While the other profile is in use the player is not someone new: cloud save stays on if it was on, signed in or not, and
  nobody is asked again whether to sign in.
- An older build's "Reset progress" is of Profile 1 alone.

## A code from Move progress

Holds one profile and replaces the open one. The other is not touched. Loading Profile 1's code into Profile 2 makes two
saves with the same start; they go their own ways, and no marker moves between them.

## On screen

- The title screen has nothing of profiles, apart from the words of the cloud card where they speak of both.
- Settings, opened from the title: a row "Profiles" above the progress rows, with "Profile 1 is open" under it, or
  "Profile 2 needs your choice" when the other has a question. It is there from the first finished run, or when the other
  profile is in use, and in Settings from the "Update now" title when the other is in use. It opens the picker.
- The picker: two cards with numbers, the run waiting, when last played, and anything cloud save needs. Play or Start on
  the one not open, "Playing now" on the one that is, Reset on each in use.
- An empty one opens as the game does for a new player, tutorial offered, without asking again about signing in.

## Known limits

- Three saves do not fit in two places: with Profile 2 in use, a first link still gives one up (set aside for Undo).
- "Delete the cloud copy" in an older build leaves Profile 2's copy in the account.
- An older build resetting while signed out turns cloud save off for both, until the next sign-in.
- Undoing a move, or loading a code, brings the sound and control settings that were kept with it, for both profiles.
- On an older build, and after a rollback, Profile 2 cannot be seen.
- Resetting Profile 2 while signed out, with nothing in Profile 1, leaves cloud save on. The title then asks them to sign in again
  rather than greeting them as new.
