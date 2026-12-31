// Cloud saves joined to a running game. Nothing in the game imports this yet: the screens and the Puter store come
// next, and are to load it with a dynamic import, so that a build without cloud saves carries none of it.
import type { GameController } from '../game/contracts';
import type { World } from '../shared/types';
import type { Store } from './store';
import { CloudSync } from './sync';

export * from './store';
export * from './sync';
export type { Summary } from './side';

/** How often something put off is looked at again. */
const TICK = 30_000;

export function connect(
  game: GameController & { adopt(): void; readonly world: World | null; playingElsewhere?(): Promise<boolean> },
  o: { storage: Storage; store: Store; random(): string },
): CloudSync {
  const sync = new CloudSync({
    ...o,
    now: () => Date.now(),
    calm: () => game.screen.peek().id !== 'combat' || game.world?.status !== 'fighting',
    idle: () => game.screen.peek().id === 'title' && !game.practice.peek(),
    applied: () => game.adopt(),
    elsewhere: async () => !!await game.playingElsewhere?.(),
  });
  void sync.sync('launch');
  // A booked room, a purchase, the end of a run, the title: each moves one of these. Several in one go count once.
  let due = false;
  const poke = (): void => {
    if (due) return;
    due = true;
    setTimeout(() => { due = false; void sync.sync('auto'); }, 0);
  };
  game.screen.subscribe(poke);
  game.meta.subscribe(poke);
  game.rev.subscribe(poke);
  document.addEventListener('visibilitychange', () => void sync.sync(document.hidden ? 'auto' : 'launch'));
  setInterval(() => void sync.tick(), TICK);
  return sync;
}
