// Cloud saves joined to a running game. The screens load it with a dynamic import, so that a build without cloud
// saves carries none of it.
import type { GameController } from '../game/contracts';
import { nameFor, profileView, type ProfileId } from '../run/profiles';
import { runOwner } from '../run/save';
import type { World } from '../shared/types';
import type { Store } from './store';
import { CloudSync, STATE_KEY } from './sync';

export * from './store';
export * from './sync';
export type { Summary } from './side';

/** How often something put off is looked at again. */
const TICK = 30_000;

/** One engine for each profile, in every tab. Both are on or off together, as Profile 1's says. */
export interface Clouds {
  first: CloudSync;
  second: CloudSync;
  /** The same two, by which is on screen. */
  open: CloudSync;
  other: CloudSync;
  /** What the player does with both at once. Profile 1 goes first. */
  start(): Promise<void>;
  stop(): void;
  signedOut(): void;
  /** Removes the copies of both from the account and forgets both links. False if it could not: then nothing has changed. */
  remove(): Promise<boolean>;
}

export function connect(
  game: GameController & { adopt(): void; readonly world: World | null; playingElsewhere?(): Promise<boolean> },
  o: {
    base: Storage;
    profile: ProfileId;
    /** A new store on each call: two engines on one store would each unsettle the other's sign-in. */
    store(id: ProfileId): Store;
    random(): string;
    /** Progress of the profile that is not open was replaced. */
    otherApplied(): void;
  },
): Clouds {
  /** Another tab has that profile's run on screen. This tab cannot be in it: it is on the other one. */
  const playing = (id: ProfileId) => async (): Promise<boolean> => {
    const owner = runOwner(profileView(o.base, id));
    if (owner === null || typeof navigator === 'undefined' || !navigator.locks) return false;
    const name = nameFor(id, 'deadhand.playing.') + owner;
    const { held = [], pending = [] } = await navigator.locks.query();
    return [...held, ...pending].some((l) => l.name === name);
  };
  const deps = (id: ProfileId) => ({
    storage: profileView(o.base, id),
    store: o.store(id),
    now: () => Date.now(),
    random: o.random,
    calm: () => game.screen.peek().id !== 'combat' || game.world?.status !== 'fighting',
    ...(id === o.profile ? {
      idle: () => game.screen.peek().id === 'title' && !game.practice.peek(),
      applied: () => game.adopt(),
      elsewhere: async () => !!await game.playingElsewhere?.(),
    } : { idle: () => true, applied: o.otherApplied, elsewhere: playing(id) }),
  });
  const first: CloudSync = new CloudSync({
    ...deps(1),
    second: {
      storage: profileView(o.base, 2),
      read: () => o.store(2).read(),
      elsewhere: playing(2),
      filled: () => { o.otherApplied(); void second.sync('launch'); },
    },
  });
  const second: CloudSync = new CloudSync({ ...deps(2), first: o.base });
  const [open, other] = o.profile === 2 ? [second, first] : [first, second];
  void open.sync('launch').then(() => other.sync('launch'));
  // A booked room, a purchase, the end of a run, the title: each moves one of these. Several in one go count once.
  let due = false;
  const poke = (): void => {
    if (due) return;
    due = true;
    setTimeout(() => { due = false; void open.sync('auto'); }, 0);
  };
  game.screen.subscribe(poke);
  game.meta.subscribe(poke);
  game.rev.subscribe(poke);
  document.addEventListener('visibilitychange', () => void open.sync(document.hidden ? 'auto' : 'launch'));
  setInterval(() => { void open.tick(); void other.tick(); }, TICK);
  const account = (): string => {
    try {
      return (JSON.parse(o.base.getItem(STATE_KEY) ?? 'null') as { account?: string } | null)?.account ?? '';
    } catch {
      return '';
    }
  };
  return {
    first, second, open, other,
    start: async () => {
      await first.start();
      await second.start();
    },
    stop: () => { first.stop(); second.stop(); },
    signedOut: () => { first.signedOut(); second.signedOut(); },
    remove: () => {
      const was = account();
      // Not while Profile 2 is in the middle of a round either: it would write its copy back.
      return second.alone(async () => {
        const gone = await first.remove();
        if (gone) second.forget(was);
        return gone;
      });
    },
  };
}
