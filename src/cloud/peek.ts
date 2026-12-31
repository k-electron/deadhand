// What the screens want to know and the engine does not say: why a call was turned down, and what a player would
// recognise about each side of a question beyond the counts in `Summary`. It only looks.
import { STEPS } from '../run/steps';
import { loadMeta, loadRun, type StorageLike } from '../run/save';
import { upgrade } from '../run/upgrade';
import type { CharacterId, MetaState, RunState } from '../shared/types';
import { decodeDoc } from './doc';
import { sideOf } from './side';
import { StoreError, type Store } from './store';

export interface Watched extends Store {
  /** What the last read returned; undefined before one. */
  raw(): string | null | undefined;
  /** Puter's code for the last call that failed; empty after one that worked. */
  code(): string;
}

/** The store, unchanged, with note taken of what came back. */
export function watched(inner: Store): Watched {
  let last: string | null | undefined;
  let code = '';
  const note = async <T>(call: Promise<T>): Promise<T> => {
    try {
      const value = await call;
      code = '';
      return value;
    } catch (err) {
      code = err instanceof StoreError ? err.message : '';
      throw err;
    }
  };
  return {
    who: () => note(inner.who()),
    read: () => note(inner.read()).then((raw) => (last = raw)),
    write: (doc) => note(inner.write(doc)),
    writeBefore: (doc) => note(inner.writeBefore(doc)),
    remove: () => note(inner.remove()),
    raw: () => last,
    code: () => code,
  };
}

export interface Facts {
  characters: CharacterId[];
  /** When the newest finished run ended, in epoch milliseconds; 0 when none says. */
  lastRun: number;
  /** The run in progress, if any: who, how far, and the rooms cleared. */
  run: { character: CharacterId; where: string; rooms: number } | null;
}

const facts = (meta: MetaState, run: RunState | null): Facts => ({
  characters: meta.characters,
  lastRun: meta.history[0]?.at ?? 0,
  run: run && {
    character: run.character,
    where: !run.beyond ? `act ${run.act}` : run.beyond.mode === 'upstairs' ? 'upstairs' : `floor ${run.beyond.floor + 1}`,
    rooms: run.stats.roomsCleared,
  },
});

export const factsHere = (storage: StorageLike): Facts => facts(loadMeta(storage), loadRun(storage));

/** Null for a copy that is absent or cannot be read. */
export async function factsIn(raw: string | null | undefined): Promise<Facts | null> {
  if (typeof raw !== 'string') return null;
  const read = await decodeDoc(raw, Math.max(3, ...STEPS.map((s) => s.to)));
  if (read.state !== 'ok') return null;
  const side = sideOf(upgrade(read.doc.bundle, STEPS), read.doc.at);
  return facts(side.meta, side.run);
}
