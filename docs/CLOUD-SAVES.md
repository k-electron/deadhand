# Cloud saves (optional, by way of the player's own Puter account)

The save on the device is the save. The cloud holds a copy, so that another device can pick it up. Play never waits
for it, nothing in a fight touches it, and without it the game is exactly what it was.

**Built:** the engine and the Puter store (`src/cloud/`) and the screens (`src/ui/cloud/`). All of it shows only in a
build with an app id (`VITE_PUTER_APP`); without one the game is exactly as before.

## Ground rules
1. Off until the player turns it on, which the game asks them to do up front (see "Asking the player"). No call is made
   to Puter before they press a button that signs in (inside puter.com it is on, since the player is signed in there; see
   "Where it runs"). The engine makes no call and writes nothing until `start()`.
2. What a player chooses away, or what a question replaces, is kept and can be put back (`deadhand.before-move`, as in
   "Move your save"). A routine take or merge loses nothing and leaves that copy alone, so Undo goes back to before the
   last choice, not before the last sync.
3. "I could not read it" is never "there is nothing there". Empty, damaged and newer are told apart, and only a clear
   answer is acted on.
4. Whatever is unknown stops syncing with a plain reason; it never guesses and never interrupts play.
5. Hidden entirely while the build has no app id (`VITE_PUTER_APP`), and the store reports `wrong-app` if Puter says we
   are another app than that one, since data is kept per app and the wrong one would split saves.

## The document
One key for each profile (docs/PROFILES.md) in the player's key-value store, `save` for Profile 1 and `save.2` for
Profile 2: gzip+base64 of
`{ format: 1, schema, career, epoch, seen: { device: n }, ids: { device: id }, by, at, bundle }` (`src/cloud/doc.ts`).
- `bundle` is what "Move your save" carries, less what belongs to a device (settings, controls, access, hints).
  `deadhand.ended` in it lists the newest 100 runs that are over: id, what each paid, and a sequence number.
- `career`: made when a save is first uploaded. Two saves with the same career share a past.
- `seen`: a version vector. Each device counts its own uploads. `ids` holds the random id of each device's last one. A
  document includes a write if its count for that device is higher, or the same with the same id.
- `epoch` goes up when progress is deliberately replaced (a wipe, a save moved here and then sent, a first link over the
  cloud's). A higher epoch wins over any merge.
- `schema` is the save version inside. A higher one, or a higher `format`, is `newer` and is left alone.

The document comes from outside the game. It is damaged if it unpacks past 4 MB (unpacking stops there), nests past 32
levels, or a field has the wrong type; lists in it are cut at 2,000 entries as they are read.

A career with every list full packs to under 50,000 characters. Writes over 200,000 are refused; Puter takes 399 KB.

A second key, `save.before` (`save.2.before`), keeps the previous document when it is about to be replaced for good: an
epoch going up, a first link over it, a damaged one, or one written by an older version.

## On the device
- `deadhand.sync` (versioned `v: 1`; a higher one is left alone): device id, account, career, epoch, own counter and the
  ids of its last 32 writes, state, and the bases. A base is a state this device and the cloud have both held:
  `{ seen, ids, bundle }`. The last three are kept, plus `sent`: what was last uploaded and not yet known to have
  arrived. Read field by field, so a damaged one costs at most a stand-in base. It never travels with a save code.
- A cloud copy put in place, a code loaded, an undo and an upgrade each change several keys. All of them go through
  `writeTogether` (`src/run/save.ts`): what is to be written is noted in `deadhand.upgrading` first, so a page closed
  half way is finished at the next start (or undone, if there is no room), before anything reads progress. The sync state
  is part of the same change. `deadhand.moved` counts the player's own moves.
- `deadhand.sync.lease`: one tab syncs at a time. A lease left behind by a closed tab runs out after a minute.
- A tab with a run on screen holds a Web Lock (`deadhand.playing.<tab>`). No other tab replaces that run while it does.
- Profile 2 has all of these under `deadhand2.`: its own sync state, lease, Undo copy and lock.

## Two profiles
Every tab has two engines, one for each profile, each on its profile's view of the storage with a store of its own
(`connect`, `src/cloud/index.ts`). A document only ever goes to the profile it came from; the one exception is "Keep
both", below.

- **One switch.** On or off is `on` in `deadhand.sync`, for both (`cloudOn` in `src/run/reset.ts`). What an older build
  changes there, turning it off included, holds for Profile 2 too.
- **The profile that is not open** is treated as another tab would treat it. It has a round at launch after the open
  one's, after signing in, after Sync now, after it was reset and after "Keep both"; the 30-second look serves both. It
  reads progress again through `otherApplied`, not `game.adopt()`, and waits while a tab holds its run's lock. A question
  of its own stays in its `status` until that profile is opened.
- **An empty Profile 2** (`little`, here and with nothing in the account) is never uploaded, made or asked about. Signed
  in to another account it follows without a question; what is owed to the other account stays owed.
- A Profile 2 that has met no account yet takes the account of `deadhand.sync`, so that another account is asked about
  it too.
- **Keep both** is a fourth answer to `first` for Profile 1, offered when Profile 2 is little here and in the account (or
  not there). `save.2` is read only then, and a read that fails fails the round. The cloud's save becomes Profile 1 here
  and this device's becomes Profile 2, in one change (`writeBoth`), with its sync state blank so that it is not asked
  about again. Nothing of Profile 1 is written in the cloud; Profile 2 goes up in its own round.

## One sync
1. Read the document. Validate it. Upgrade it, the local save and the bases with the same upgrade steps. A run that a
   step would close is left out of a base first: each side closed it from wherever it had got to, and the larger receipt
   counts once (otherwise the smaller could be taken for the only one, and markers lost).
2. If it includes `sent`, that becomes a base. If its id for this device is one this device never wrote, a copy of this
   browser is writing under the same name: take a new name, and trust only bases the copy has not written past. Take
   the newest base that the document covers. If none does but the career and epoch are ours (a read older than all we
   remember), a stand-in base is made from what both sides hold.
3. Compare content, never counters (an old tab counts nothing).
   - neither changed since the base: nothing to do
   - only here: upload
   - only there: take it, but only on the title, and never over a run another tab has on screen; it waits
   - both: merge (below), save here, upload
4. Upload: raise own counter, give the write a new id, remember it as `sent`, write. A reply that is lost, a stale read or two devices writing at
   once all come out in a later round, because `seen` shows whose write is missing, and that device still has its base and
   its own changes.

There is no compare-and-swap in Puter's store and reads can be stale. The scheme does not need either.

## Merging two saves with a common base (`src/cloud/merge.ts`)

| What | Rule |
|---|---|
| Runs, wins, upstairs wins, totals, mastery | base + both changes; what one run paid twice is taken off once, by its receipt |
| Markers | earned on both sides, less what one run, contract or mastery level paid twice, plus levels only the two together reach, less the price of everything owned. Earned never drops below either side's |
| Overspent | two devices spent the same markers: the cheapest purchase new since the base that covers it is sold back, else the dearest, until it balances, and the player is told |
| Perk levels | the changed side; the higher if both changed |
| Contracts, unlocks, characters, vices met, Codex | joined; goal progress is the higher, and dropped once done |
| Rooms, "heard" lines | three-way per item, so that a removal stands |
| Pins, drink, grip, last setup | the changed side; the later of the two if both changed |
| History | joined by run id, newest first, 30 kept |
| Stakes, bests, endless, daily and weekly boards | the better of each |
| Upgrade messages | joined, less those closed on either side |
| Receipts | joined by id, the larger of each figure, newest 100 |

Runs in progress: the same run on both, the one further on; a run with a receipt is gone, and the device that held it is
told; a run that never got past its first door gives way; two different runs: ask which to keep, and the other is settled
once as walked away from, exactly as starting a new run does.

Merging gives the same result whichever side is which, and repeating it adds nothing. Devices end equal because they all
take the one cloud copy. Which of two rival purchases is the one sold back can depend on the order devices arrive in.

## First link (no shared career)
| here | cloud | what happens |
|---|---|---|
| progress | empty | upload |
| nothing | progress | take it |
| only the tutorial or less | progress | take it, joining what has been explained and met |
| progress | only the tutorial or less | keep ours, joining the same, and upload |
| the same | the same | nothing to ask |
| progress | progress | ask. The one not chosen is kept as the copy that can be put back; what was unlocked, met and read is joined from both, markers are not. With Profile 2 free, "Keep both" gives up neither and joins nothing |
| anything | damaged, newer | change nothing, say which, offer what can be done |

"The tutorial or less": no run finished, no perk or room bought, no run past its first door.

## Questions
Nothing changes until one is answered, and an answer to a question that has gone out of date asks again.

| Kind | When | Choices |
|---|---|---|
| `first` | two careers meet | `here`, `cloud`, `stop`; with Profile 2 free, `both` first |
| `runs` | two different runs in progress | `here`, `cloud`, `stop` |
| `account` | another account is signed in | `theirs`, `bring`, `stop` |
| `moved` | a code was loaded here, or a move undone, while linked | `replace`, `cloud`, `stop` |
| `gone` | the cloud copy is no longer there (after a second read a minute later) | `upload`, `stop` |
| `damaged` | the cloud copy cannot be read | `replace`, `stop` |

`stop` turns syncing off and touches neither copy.

## Schema upgrades
The same steps run for the device, the cloud, a base and an imported code (see "Saves" in ARCHITECTURE.md). An upgrade
that resets raises the version, so an older build does not read a newer copy; it says that the game needs updating and
syncs nothing. An older build that reads a stale copy can still write over the newer one, since the store cannot refuse
it: the next newer device upgrades what it finds, merges and puts it back. A build that finds an older cloud save upgrades
it before comparing. The message about a reset stays until it is closed, and once closed travels with the career, so a
device that has synced since does not show it.

## Accounts
The sync state is tied to one account. Another account signing in: ask; never merged by itself. Signing out keeps the
save here and stops syncing; the same account later goes on from where it was. Guests on puter.com lose their
data when the session ends, so the screens say so (`account.guest`) and do not call it safe.

Turning it off: "Turn cloud save off" (keeps both copies) and "Delete the cloud copy" (removes all four keys, `save` last,
and both profiles' links; another linked device is then asked, it does not write the copy back). An older build deletes
`save` and `save.before` only.

## When it syncs
At launch and when the page comes back into view; on progress (a room booked, a purchase, the end of a run, the title);
when the page is hidden (a small write that may fail); and by the button. Changes made elsewhere are read at launch, on
coming back into view, by the button, and whenever this device has something to send. At most one write every two minutes
except by the button or an answer, none if nothing changed. Failures back off: 1, 5, 30 minutes (at once 30 when the
allowance is spent). Never during a fight. An empty cloud where there was one is read again before it is believed.

## For the screens
- `connect(game, { base, profile, store(id), random, otherApplied })` in `src/cloud/index.ts`: load it with a dynamic
  import. It returns `Clouds`: `first` and `second` (a `CloudSync` each), `open` and `other` (the same two by which is on
  screen), and `start()`, `stop()`, `signedOut()`, `remove()` for both at once.
- `status`: `off`, `working`, `saved(at)`, `waiting(reason)`, `ask(question)`, `stopped(reason)`. `account`: who.
- `start()`, `sync('button')`, `stop()`, `remove()`, `signedOut()`. The screens use those of `Clouds` where it means both.
- **Reset progress** (`src/run/reset.ts`) erases every copy here and leaves a mark, `reset:career:id` in `deadhand.learned`, that older builds carry on: the clean save goes up over both cloud copies at a much higher epoch (when the account is next signed in, if not now; never over another account), and a device that reads the mark takes it and keeps no Undo copy. Someone not signed in is left with no answer to the cloud question, so is asked as someone new.
- `remove()` answers false, having deleted nothing, if it could not, if another tab is syncing, or if another account is
  signed in (which is then asked about). `status.waiting` with `play`: a cloud copy is waiting for the title, here or in
  another tab.
- `question.answer(choice)`; `question.here` and `question.cloud` summarise each side.

## Asking the player
Playing with cloud save is the main way in; playing on one device is there, plainly worded, and smaller. `rules.ts` holds
who is asked what and the words, `invite.tsx` draws it.

| Who | What they meet |
|---|---|
| New: nothing saved here, no answer yet, signed out | The title's first button is **Sign in and play**, with a line saying it is free, that Puter is a separate company and that progress can be picked up on any device. Under it, **Play on this device only**. "Learn to play" needs no answer. Daily run and the lesson's "Play for real" put the same question first, once a visit |
| Local: something saved here, or chose this device; cloud save off | A card on the title, on **every load** (not on each return to it), with their runs, wins and markers, **Move to the cloud** and **Not now**. It is part of the page, not over it: Continue or Play keep their place and the focus. After "Not now" the quiet **Keep your progress safe** stays in its place |
| Local, at the end of a run | A card under the result for a first finished run, a first win or a new character, unless they said "Not now" this visit. It never has the focus |
| Signed out: cloud save on, session over | The title's card, saying **Sign in again to keep saving to the cloud** |
| Signed in, or opened inside Puter | Nothing. The usual title |

- "Turn cloud save off" does not silence the card: its words then say that new progress stays on this device.
- "Play on this device only" is remembered in `puter.deadhand.choice` (a key no save carries). It is an answer, so they
  count as local from then on.
- Nobody is locked out. Play is the first button, as ever, when offline, when the window is refused or cannot open (a
  controller), when sign-in times out, when the chunk fails or takes more than two seconds, when the browser keeps nothing
  and when the save is from a newer version. A closed window goes back to the same choice. No button is swapped while a
  finger or key is down.
- After a sign-in from the first button the game goes on to the run that was wanted, unless a save came down (they get
  their own title), a question has to be answered, or the answer took more than eight seconds.
- A sign-in that ends in a copy shows a short note: saved, and how to pick it up elsewhere.
- One offer at a time: while cloud save has something to offer, the title does not also offer "Add to home screen" (it
  stays in Settings). "Move progress" and "Add to home screen" carry a line pointing to cloud save.
- `ON_IOS_APP` (in `rules.ts`) is true: an iPhone or iPad home-screen app is asked as everyone else is.

## The screens (`src/ui/cloud/`)
- The first load carries `gate.tsx` and what asks the player (`invite.tsx`, `rules.ts`, `visit.ts`), so that nothing
  moves when the rest arrives. The rest is one chunk, fetched when cloud saves are on, when Puter opened the game, when
  the row in Settings shows, or when something is offered, and before any button that signs in is enabled. Fetching it
  sends nothing to Puter. A chunk that cannot be fetched leaves the game as it is.
- **Settings, Cloud save**, beside Move progress and like it only from the title: sign in, the state in words, the
  account, Sync now, Sign out, turn off, and delete the cloud copy.
- **A sign on the title** while cloud saves are on: saved, or not and why. Nothing shows in a fight.
- **The question**, one design for all six kinds: the two sides side by side, what each choice does to the other, and
  "Decide later". It is opened from the sign, or at once after the player's own sign-in or Sync now. A copy is promised
  only where the engine keeps one for the player (the one "Undo the last move" puts back).
- Turning it off is remembered (`deadhand.cloud`), so that opening from Puter does not turn it on again.
- `src/cloud/peek.ts` reads what the screens show beyond `Summary`: unlocked characters, the last run's end, and
  Puter's code for a refusal (`email_confirmation_required`).
- Upgrade messages and "sold back" notices show on the title (`game.message`, `closeMessage`).

## Known limits
- Receipts cover 100 runs. When one side has booked more than that since the last shared copy and there is no such copy
  left, runs both have may be counted twice (markers, runs, totals given, not taken). A run's older unfinished copy could
  also come back. A run booked after the newest both have is never taken for a shared one.
- A build from before receipts settles runs without them, so a run finished on it and on another can pay twice.
- A copy of a browser profile is noticed once either one reads the other's write. Until then they share a name, and what
  both did since the copy is joined from a stand-in base.
- A browser without Web Locks (Safari before 15.4) cannot tell that another tab is playing: the tab on the title can
  replace that run, which then stops being that tab's, as after loading a code.
- A take that waits for another tab is decided again later; an answer given to a question meanwhile is asked again.
- Undo holds one copy. Two choices in a row keep only the save from before the second.
- `deadhand.sync` holds up to four copies of the career.
- The store must time its own calls out: the engine waits as long as it does.
- A page that closes as a round starts would leave its tab lease behind for a minute; the screens drop it (`live.ts`).
- `remove()` does not say why it kept the copy; the screens read the lease and the account to tell (`live.ts`).

## Where it runs
- The website and the home-screen app: a tap signs in through Puter's window. In an iPhone or iPad home-screen app, whose
  save is apart from Safari's, a sign-in that fails or times out also offers "Move progress".
- Seen to work on real devices: signing in and saving in a desktop browser, signing in from an iPhone home-screen app, and
  opening the game from Puter's Apps list. An iPad home-screen app and Google sign-in have not been tried.
- puter.com: the app loads the same address, so it is the same app and the same data. The launch address carries the
  player's token: it is taken out of the address bar at once and never logged or stored by us beyond the token it signs in with.
- Never change the app's address once saves exist: Puter keeps data by address, and changing it can remove data.

## Talking to Puter
Puter's library is not used. Sign-in opens Puter's window itself (`signin.ts`), and reading and writing goes through one
small file (`puter.ts`), an implementation of `Store` (`src/cloud/store.ts`), with plain requests and its own time limits:
the library opens windows by itself when a session has expired, the network is down or the allowance is spent, which must
never happen in a game. Errors come out as one of: `offline`, `signed-out`,
`allowance-spent`, `refused`, `damaged`, `wrong-app`. A read that fails is an error, never "nothing there".

## Tests
`tests/cloud-chaos.test.ts` plays seeded devices through a store that is offline, stale, lossy and out of allowance, and
checks the end against its own account of what was paid (`CLOUD_LONG=1` for hundreds of worlds).
`cloud-journeys`, `cloud-merge`, `cloud-store`, `cloud-upgrade` and `cloud-controller` hold the cases one by one,
`cloud-cut` closes the page at every write, and `cloud-attack` holds the hostile ones. `cloud-profiles` has one test for
each way two profiles and one account can meet, through `connect` itself. `node scripts/cloud-tabs-check.cjs`
runs the engine in a real browser with a pretend store (two devices, two tabs, hidden, offline, a count of requests,
and a tab on each profile).
Who is asked, and the words, are tested in `tests/cloud-rules.test.ts`. The screens are checked in a browser against a
pretend Puter by `scripts/cloud-check.cjs`. The other browser checks start on a fresh profile and press "Play on this
device only" where it shows (`scripts/device-only.cjs`).
