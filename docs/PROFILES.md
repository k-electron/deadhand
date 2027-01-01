# Two profiles

Every player has two profiles. Each has its own runs, markers, unlocks, Codex, tutorial state, hints and run in
progress. They are switched between, and reset, one without the other.

## Existing players

**Profile 1 is the save as it is today: the same keys on the device, the same document in the cloud.** Nothing is
converted, copied or moved, so there is no step that can fail, and a build from before profiles goes on reading and
writing exactly Profile 1. Profile 2 is new keys beside it, which such a build neither reads nor erases.

| Who | What happens on the first load |
|---|---|
| Plays on this device only | Their save is Profile 1. Profile 2 is empty. |
| Cloud save on | The same, and the cloud document is Profile 1's. No upload, no question. |
| Cloud save on, run in progress | Continue is there as before. |
| Signed out, cloud off, or a reset waiting to go up | As before, for Profile 1 alone. |
| One device updated, another not | The old one sees Profile 1 only, and syncs it as ever. |
| New | Profile 1, empty. Nothing about profiles on the first screen. |

## On the device

- Profile 1: `deadhand.<name>`. Profile 2: `deadhand2.<name>`. The prefix is not `deadhand.` on purpose: the reset of a
  build from before profiles erases every `deadhand.` key it does not know.
- A profile is a view of the storage (`src/run/profiles.ts`): the code goes on asking for `deadhand.meta`, and the view
  reads and writes the right key. It lists only its own keys, so that a reset, an export and a wipe see one profile.
- Shared by both, always under `deadhand.`: `settings`, `controls`, `access`, `probe`, `cloud` (cloud save turned off).
  Everything else belongs to a profile, `hints`, `sync`, `sync.lease`, `tab`, `upgrading` and `before-move` included.
  A new Profile 2 takes over whether hints are on. A key nobody decided about fails a test.
- Which is open: `deadhand2.active` for the next visit, and sessionStorage for this tab, so that a reload stays where it
  was and two tabs can have one each. Unreadable or missing means Profile 1.
- Switching is done from the title and loads the page again. Nothing of one profile is in memory when the other opens.
- The locks that say a tab is in a run name the profile, so that a run in one does not hold up the other.
- Each is upgraded, guarded and finished (`writeTogether`) by itself. One from a newer version locks that profile only.

## In the cloud

- Profile 1: `save` and `save.before`, as today. Profile 2: `save.2` and `save.2.before`. Same document, same engine, its
  own sync state. Merging never crosses profiles.
- Signing in, signing out, turning cloud save on or off and "Delete the cloud copy" are for both.
- The open profile syncs as it does today. The other has a round at launch and after signing in, and after it was reset:
  no timer, no polling, one read when nothing changed. It is never touched while a tab has it open.
- An empty Profile 2 is not uploaded. One that is empty here and not in the cloud is fetched, so that it is there to open.
- A question about the profile that is not open waits until that profile is opened. The picker says so.

## Someone who has not moved to the cloud yet

Signing in works as today for Profile 1. Where there is progress both here and in the account, "Which save do you want?"
gets a third answer when Profile 2 is empty in both places: **Keep both**. The cloud's save stays Profile 1, and this
device's becomes Profile 2. Nobody then has to give up either. It is all or nothing, across both sets of keys. Where
Profile 2 is in use in either place, the question is as it was.

With progress in both profiles here and none in the account, both go up. With both in both places, each is asked about
when it is opened.

## Reset

"Reset progress" is for one profile, says which, and shows that profile's numbers. The other is not read, written or
sent. It can be started for either from the picker, and for the open one from Settings.

## On screen

- Title: a small button naming the open profile, once there is progress in either. It opens the picker.
- The picker: two cards, each with runs, wins, markers, characters, whether a run is waiting, and when it was last
  played. "Play" on the other, "Playing now" on the open one, "Start" on an empty one, and Reset on each that has
  something to reset.
- Opening an empty one starts as a new player does, tutorial offered. Signed in with cloud save on, it is on for it too.
